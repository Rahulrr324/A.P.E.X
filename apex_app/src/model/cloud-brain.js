// T-51 Phase 1 — "THE BRAIN": the model output is a PROPOSAL, never an authority.
//
// WHAT THIS MODULE IS. The only place a cloud model is ever consulted. Everything deterministic keeps
// working with this module absent, disabled, or failing. The trust boundary, stated once:
//
//   * The model's only accepted output shape is an intent proposal that validates against the existing
//     `apex.intent/1` schema: { schema, capabilityId, slots, rationale, confidence }. Anything else is
//     discarded whole. A validated proposal is then handed to the router, which dispatches it through
//     the ECP with origin 'model' — exactly the authorization every other proposal gets. The model can
//     never grant permission, raise autonomy, run a write, or call input.*: those are decided by the
//     control plane and by the executability check in the router, not by anything the model says.
//   * The context firewall: what is sent is a minimal, redacted packet (the owner's phrase, a short
//     recent-turn summary, the available capability names). No file contents, tokens, secrets, or
//     paths leave the machine unless the owner allows paths for that call. The owner can preview the
//     exact packet on request (preview()), and every call logs only a SHA-256 hash of what was sent.
//   * The safety rails: per-day call/token/cost caps, a timeout, a circuit breaker, and Lockdown.
//     Lockdown blocks all model calls. The transport only retries when nothing was received
//     (UNREACHABLE / INTERRUPTED) — never after an answer exists.
//   * The key never enters this repo, any log, or any audit record. It is read at call time from the
//     APEX_MODEL_API_KEY env var (or the env var named by APEX_MODEL_KEY_ENV) or from Windows
//     Credential Manager (target `apex/model-api-key`), and is passed only as the Authorization
//     header of the HTTPS request. Status reports the key's SOURCE kind, never the key.
//
// Voice: plain and calm, as the deterministic tiers already speak. No wit in alerts, errors,
// approvals or lockdown — the honest states below are deliberately flat.
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { redactSecrets } from '../security/secrets.js';

/** The context-firewall packet. Its schema tag is the audit contract for "what was sent". */
export const CLOUD_PACKET_SCHEMA = 'apex.cloud.packet/1';
/** The EXISTING intent schema. Model output must validate against it, fields exactly as declared. */
export const CLOUD_INTENT_SCHEMA = 'apex.intent/1';
/** The call ledger's schema. It stores hashes, never content. */
export const CLOUD_CALL_LEDGER_SCHEMA = 'apex.cloud.call-ledger/1';

const MAX_PHRASE_CHARS = 300;
const MAX_TURN_CHARS = 160;
const MAX_TURNS = 6;
const MAX_CAPABILITIES = 40;
const MAX_SLOTS = 8;
const MAX_SLOT_KEY = 32;
const MAX_SLOT_VALUE_CHARS = 200;
const MAX_RATIONALE_CHARS = 500;
const MAX_VIEWPOINTS = 3;

const CONTROL_CHARS_GLOBAL = /[\u0000-\u001f\u007f]/g;
// Filesystem-path shaped tokens (POSIX trees, Windows drives). The firewall strips them from the
// packet by default; the owner may allow paths for a single call, in which case only secrets are
// removed. This is intentionally blunt: an /api link in a reply is treated as a path and stripped too,
// because the packet has no need for either.
const PATH_TOKEN_RE = /(?:[A-Za-z]:[\\/]|\/)(?:[\w.+-]+[\\/])+[\w.+-]+/g;

export const DAY_MS = 24 * 60 * 60 * 1000;

function dayOf(date) {
  return date.toISOString().slice(0, 10);
}

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Redact secrets, strip control chars and (unless allowed) path-shaped tokens, and bound the length. */
export function scrubForPacket(text, { allowPaths = false, maxLength = MAX_PHRASE_CHARS } = {}) {
  let s = String(text ?? '');
  s = redactSecrets(s);
  if (!allowPaths) s = s.replace(PATH_TOKEN_RE, '[path]');
  s = s.replace(CONTROL_CHARS_GLOBAL, ' ').replace(/\s+/g, ' ').trim();
  return s.length > maxLength ? `${s.slice(0, maxLength - 3)}...` : s;
}

/**
 * THE CONTEXT FIREWALL. Builds exactly what would be sent — nothing else is ever included, and the
 * hash of this object is what the call ledger records.
 */
export function buildCloudPacket({ phrase, turns = [], capabilities = [], allowPaths = false, purpose = 'intent' }) {
  return {
    schema: CLOUD_PACKET_SCHEMA,
    purpose,
    phrase: scrubForPacket(phrase, { allowPaths, maxLength: MAX_PHRASE_CHARS }),
    recentTurns: turns.slice(-MAX_TURNS).map((t) => scrubForPacket(`${t?.role ?? 'turn'}: ${t?.text ?? ''}`, { allowPaths, maxLength: MAX_TURN_CHARS })),
    capabilities: capabilities.slice(0, MAX_CAPABILITIES).map((c) => ({
      name: String(c?.name ?? ''),
      title: scrubForPacket(c?.title ?? c?.name ?? '', { allowPaths: true, maxLength: 80 }),
      permission: c?.permission === 'read' ? 'read' : 'write',
    })),
  };
}

export function packetHash(packet) {
  return createHash('sha256').update(JSON.stringify(packet)).digest('hex');
}

// ---- proposal validation (against the existing intent schema) -----------------

/**
 * Strict validation of one model proposal. Returns { ok: true, proposal } with exactly the declared
 * fields, or { ok: false, problems }. Anything that does not validate is discarded whole by the
 * caller — there is no partial acceptance and no repair.
 *
 * lookup(name) must return the capability definition for a registered name (or null).
 */
export function validateModelProposal(value, lookup) {
  const problems = [];
  if (!plainObject(value)) return { ok: false, problems: ['the proposal is not an object'] };
  const allowed = ['schema', 'capabilityId', 'slots', 'rationale', 'confidence'];
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) problems.push(`unexpected field: ${key}`);
  }
  if (value.schema !== CLOUD_INTENT_SCHEMA) problems.push(`schema must be ${CLOUD_INTENT_SCHEMA}`);
  if (typeof value.capabilityId !== 'string' || value.capabilityId.length === 0 || value.capabilityId.length > 128) {
    problems.push('capabilityId must be a non-empty registered capability name');
  } else if (typeof lookup !== 'function' || !lookup(value.capabilityId)) {
    problems.push(`capabilityId "${value.capabilityId}" is not a registered capability`);
  }
  const slots = value.slots;
  if (!plainObject(slots)) {
    problems.push('slots must be an object');
  } else {
    const keys = Object.keys(slots);
    if (keys.length > MAX_SLOTS) problems.push(`at most ${MAX_SLOTS} slots are allowed`);
    for (const key of keys) {
      if (!/^[a-z][A-Za-z0-9_]{0,31}$/.test(key)) problems.push(`slot name "${key}" is not a plain identifier`);
      const v = slots[key];
      const okValue = v === null || typeof v === 'boolean'
        || (typeof v === 'number' && Number.isFinite(v))
        || (typeof v === 'string' && v.length <= MAX_SLOT_VALUE_CHARS && !CONTROL_CHARS_GLOBAL.test(v));
      if (!okValue) problems.push(`slot "${key}" must be a bounded scalar`);
    }
  }
  if (typeof value.rationale !== 'string' || value.rationale.trim().length === 0 || value.rationale.length > MAX_RATIONALE_CHARS) {
    problems.push(`rationale must be 1-${MAX_RATIONALE_CHARS} plain characters`);
  }
  if (typeof value.confidence !== 'number' || !Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1) {
    problems.push('confidence must be a number in [0,1]');
  }
  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    proposal: {
      schema: CLOUD_INTENT_SCHEMA,
      capabilityId: value.capabilityId,
      slots: { ...value.slots },
      rationale: value.rationale.trim(),
      confidence: value.confidence,
    },
  };
}

// ---- API key resolution (env var or Windows Credential Manager; never logged) -----------------

const CREDMAN_TARGET = 'apex/model-api-key';

const CREDMAN_SCRIPT = `
$src = @'
using System;
using System.Runtime.InteropServices;
public class ApexCredReader {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public int Flags; public int Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
    public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, int type, int flags, out IntPtr credPtr);
  [DllImport("advapi32.dll")]
  public static extern void CredFree(IntPtr buffer);
}
'@
Add-Type -TypeDefinition $src
$ptr = [IntPtr]::Zero
if ([ApexCredReader]::CredRead('${CREDMAN_TARGET}', 1, 0, [ref]$ptr)) {
  $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][ApexCredReader+CREDENTIAL])
  $bytes = New-Object byte[] $cred.CredentialBlobSize
  [Runtime.InteropServices.Marshal]::Copy($cred.CredentialBlob, $bytes, 0, $cred.CredentialBlobSize)
  [ApexCredReader]::CredFree($ptr)
  [Console]::Out.Write([Text.Encoding]::Unicode.GetString($bytes))
}
`;

// Reads the owner's own `apex/model-api-key` entry from Windows Credential Manager. The script is
// FIXED: no caller text reaches any argument position (the target is the literal above), there is a
// hard timeout, no shell, and every failure becomes `null` rather than an exception. The key it
// returns goes only into the Authorization header of the model request and is never stored or logged.
export function readWindowsCredential() {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', CREDMAN_SCRIPT], {
      timeout: 5000,
      windowsHide: true,
      encoding: 'utf8',
    });
    const key = String(out ?? '').trim();
    return key.length > 0 ? key : null;
  } catch {
    return null;
  }
}

/**
 * Resolution order: env var (APEX_MODEL_API_KEY, or the var APEX_MODEL_KEY_ENV names), then Windows
 * Credential Manager. Returns { key, source } with source 'env' | 'windows-credential-manager' | null.
 * The key itself is returned to the caller for the Authorization header only — it is never stored,
 * logged, or placed in any status object.
 */
export function resolveModelKey({ env = process.env, platform = process.platform, readCredential = readWindowsCredential } = {}) {
  const named = typeof env.APEX_MODEL_KEY_ENV === 'string' && env.APEX_MODEL_KEY_ENV.length > 0 ? env.APEX_MODEL_KEY_ENV : 'APEX_MODEL_API_KEY';
  const fromNamed = typeof env[named] === 'string' && env[named].length > 0;
  if (fromNamed) return { key: env[named], source: 'env' };
  const fallback = typeof env.APEX_MODEL_API_KEY === 'string' && env.APEX_MODEL_API_KEY.length > 0;
  if (fallback) return { key: env.APEX_MODEL_API_KEY, source: 'env' };
  if (platform === 'win32') {
    const key = typeof readCredential === 'function' ? readCredential(CREDMAN_TARGET) : null;
    if (typeof key === 'string' && key.length > 0) return { key, source: 'windows-credential-manager' };
  }
  return { key: null, source: null };
}

// ---- prompts -----------------------------------------------------------------

export const INTENT_SYSTEM_PROMPT = [
  'You are the planning model inside APEX, an owner-operated assistant on the owner\'s own machine.',
  'You receive one JSON packet: the owner\'s phrase, a short summary of recent turns, and the capability names that exist.',
  'Decide whether the phrase maps to exactly one capability from the packet.',
  'Answer with exactly one JSON object and nothing else, in this shape:',
  '{"schema":"apex.intent/1","capabilityId":"<a capability name from the packet>","slots":{},"rationale":"<one plain sentence>","confidence":0.0}',
  'If more than one capability fits, or none clearly fits, answer instead:',
  '{"kind":"clarify","question":"<one short question>","options":[{"capabilityId":"<name>","slots":{},"rationale":"<why>","confidence":0.5}]}',
  'Rules: capability names must come from the packet; slots are flat scalars (strings, numbers, booleans); never propose capabilities not listed; never claim to have run anything; do not grant permissions or change settings; plain calm wording, no wit; confidence is your probability that this is the right call.',
].join('\n');

export const OPINION_SYSTEM_PROMPT = [
  'You are a second-opinion model inside APEX. You receive a JSON packet with the owner\'s question and recorded facts from the workstation.',
  'Give 2 to 3 short independent viewpoints on the question.',
  'Answer with exactly one JSON object and nothing else:',
  '{"viewpoints":[{"viewpoint":"<the opinion>","rationale":"<why>","confidence":0.0}]}',
  'The viewpoints are advisory only. Plain calm wording, no wit. Never state that an action has been taken.',
].join('\n');

function parseJsonAnswer(text) {
  const raw = String(text ?? '').trim();
  if (raw.length === 0) return null;
  try {
    return JSON.parse(raw);
  } catch {
    // Some models fence or preface their JSON. Take the first balanced object; anything else fails.
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

// ---- the brain ---------------------------------------------------------------

const DEFAULT_CAPS = {
  maxCallsPerDay: 20,
  maxTokensPerDay: 20_000,
  maxCostUsdPerDay: 1.0,
  // Price per 1M tokens. 0 means "price not configured": cost stays unavailable and the cost cap
  // does not bind; the token and call caps still bind. An honest unknown, not a fake zero.
  pricePerMTokIn: 0,
  pricePerMTokOut: 0,
};

const DEFAULT_BREAKER = { threshold: 3, cooldownMs: 60_000 };

export class CloudBrain {
  constructor({
    dataDir = null,
    gateway,
    killSwitch = () => false,
    capabilities = () => [],
    lookup = () => null,
    now = () => new Date(),
    caps = {},
    breaker = {},
    timeoutMs = 20_000,
    sessionTurns = MAX_TURNS,
    env = process.env,
    platform = process.platform,
    readCredential = readWindowsCredential,
  } = {}) {
    if (!gateway || typeof gateway.complete !== 'function') throw new TypeError('CloudBrain requires a gateway with complete()');
    this.dataDir = dataDir;
    this.gateway = gateway;
    this.killSwitch = typeof killSwitch === 'function' ? killSwitch : () => false;
    this.capabilities = typeof capabilities === 'function' ? capabilities : () => [];
    this.lookup = typeof lookup === 'function' ? lookup : () => null;
    this.now = now;
    this.caps = { ...DEFAULT_CAPS, ...caps };
    this.breakerThreshold = breaker.threshold ?? DEFAULT_BREAKER.threshold;
    this.breakerCooldownMs = breaker.cooldownMs ?? DEFAULT_BREAKER.cooldownMs;
    this.timeoutMs = timeoutMs;
    this.sessionTurns = sessionTurns;
    this.env = env;
    this.platform = platform;
    this.readCredential = readCredential;
    this.turns = [];
    this.breakerState = { failures: 0, openUntil: 0 };
    this.enabledFlag = this.#loadEnabled();
    this.budget = this.#loadBudget();
    this.keyCache = undefined;
  }

  // ---- persistence (the data dir is owner-local state; nothing here is a log of content) ----

  #enabledPath() { return this.dataDir ? `${this.dataDir}/cloud-thinking.json` : null; }
  #budgetPath() { return this.dataDir ? `${this.dataDir}/cloud-budget.json` : null; }
  #ledgerPath() { return this.dataDir ? `${this.dataDir}/cloud-call-hash.jsonl` : null; }

  #readJson(file) {
    if (!file) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  }

  #writeJson(file, value) {
    if (!file) return;
    try {
      fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    } catch {
      // State could not be persisted this turn; the in-memory flag still governs behaviour and the
      // next successful write re-syncs. Never crash the owner's request over a state file.
    }
  }

  #loadEnabled() {
    const state = this.#readJson(this.#enabledPath());
    return state?.enabled === true;
  }

  #loadBudget() {
    const today = dayOf(this.now());
    const state = this.#readJson(this.#budgetPath());
    if (!state || state.day !== today) return { day: today, calls: 0, promptTokens: 0, completionTokens: 0, costUsd: 0 };
    return {
      day: today,
      calls: Number.isFinite(state.calls) ? state.calls : 0,
      promptTokens: Number.isFinite(state.promptTokens) ? state.promptTokens : 0,
      completionTokens: Number.isFinite(state.completionTokens) ? state.completionTokens : 0,
      costUsd: Number.isFinite(state.costUsd) ? state.costUsd : 0,
    };
  }

  #rollBudgetIfNeeded() {
    const today = dayOf(this.now());
    if (this.budget.day !== today) {
      this.budget = { day: today, calls: 0, promptTokens: 0, completionTokens: 0, costUsd: 0 };
    }
  }

  // ---- owner switch (the ECP action sets this; the HUD only reads it) ----

  enabled() { return this.enabledFlag === true; }

  setEnabled(enabled, by = 'owner') {
    this.enabledFlag = enabled === true;
    this.#writeJson(this.#enabledPath(), {
      schema: 'apex.cloud.thinking-state/1',
      enabled: this.enabledFlag,
      updatedBy: String(by).slice(0, 40),
      updatedAt: this.now().toISOString(),
    });
    return { enabled: this.enabledFlag };
  }

  // ---- session memory (bounded, redacted; used only inside the packet) ----

  remember(role, text) {
    this.turns.push({ role: role === 'apex' ? 'apex' : 'owner', text: scrubForPacket(text, { allowPaths: true, maxLength: MAX_TURN_CHARS }) });
    while (this.turns.length > this.sessionTurns) this.turns.shift();
  }

  // ---- the firewall preview: exactly what would be sent, sent nowhere ----

  preview(phrase, { allowPaths = false, purpose = 'intent' } = {}) {
    return buildCloudPacket({
      phrase,
      turns: this.turns,
      capabilities: this.capabilities(),
      allowPaths,
      purpose,
    });
  }

  // ---- status (never contains key material) ----

  describe() {
    this.#rollBudgetIfNeeded();
    let keySource = null;
    try {
      const resolved = this.#resolveKey();
      keySource = resolved.source;
    } catch {
      keySource = null;
    }
    const priceConfigured = this.caps.pricePerMTokIn > 0 || this.caps.pricePerMTokOut > 0;
    return {
      enabled: this.enabled(),
      configured: this.gateway.isConfigured?.() === true,
      keySource,
      lockdown: this.killSwitch() === true,
      breakerOpen: this.now().getTime() < this.breakerState.openUntil,
      budget: {
        day: this.budget.day,
        calls: this.budget.calls,
        promptTokens: this.budget.promptTokens,
        completionTokens: this.budget.completionTokens,
        costUsd: priceConfigured ? this.budget.costUsd : null,
        caps: {
          maxCallsPerDay: this.caps.maxCallsPerDay,
          maxTokensPerDay: this.caps.maxTokensPerDay,
          maxCostUsdPerDay: this.caps.maxCostUsdPerDay,
        },
      },
      sessionTurns: this.turns.length,
    };
  }

  #resolveKey() {
    if (this.keyCache !== undefined) return this.keyCache;
    this.keyCache = resolveModelKey({ env: this.env, platform: this.platform, readCredential: this.readCredential });
    return this.keyCache;
  }

  // ---- the safety rails ----

  #breakerOpen() {
    return this.now().getTime() < this.breakerState.openUntil;
  }

  #noteFailure() {
    this.breakerState.failures += 1;
    if (this.breakerState.failures >= this.breakerThreshold) {
      this.breakerState.openUntil = this.now().getTime() + this.breakerCooldownMs;
    }
  }

  #noteSuccess() {
    this.breakerState.failures = 0;
    this.breakerState.openUntil = 0;
  }

  #budgetExhausted() {
    const b = this.budget;
    if (b.calls >= this.caps.maxCallsPerDay) return 'the daily call cap is reached';
    if (b.promptTokens + b.completionTokens >= this.caps.maxTokensPerDay) return 'the daily token cap is reached';
    const priceConfigured = this.caps.pricePerMTokIn > 0 || this.caps.pricePerMTokOut > 0;
    if (priceConfigured && b.costUsd >= this.caps.maxCostUsdPerDay) return 'the daily cost cap is reached';
    return null;
  }

  #noteUsage(usage) {
    this.budget.calls += 1;
    const promptTokens = Number.isFinite(usage?.promptTokens) ? usage.promptTokens : 0;
    const completionTokens = Number.isFinite(usage?.completionTokens) ? usage.completionTokens : 0;
    this.budget.promptTokens += promptTokens;
    this.budget.completionTokens += completionTokens;
    if (this.caps.pricePerMTokIn > 0 || this.caps.pricePerMTokOut > 0) {
      this.budget.costUsd += (promptTokens / 1e6) * this.caps.pricePerMTokIn + (completionTokens / 1e6) * this.caps.pricePerMTokOut;
    }
    this.#writeJson(this.#budgetPath(), this.budget);
  }

  #logCall(hash, bytes, purpose, outcome) {
    if (!this.dataDir) return;
    try {
      fs.appendFileSync(this.#ledgerPath(), `${JSON.stringify({
        schema: CLOUD_CALL_LEDGER_SCHEMA,
        at: this.now().toISOString(),
        sha256: hash,
        bytes,
        purpose,
        outcome,
      })}\n`, 'utf8');
    } catch {
      // The hash ledger is best-effort on disk; the call itself is already gated by the caps.
    }
  }

  // ---- the single request pipeline every model call goes through ----

  async #call({ system, packet, purpose }) {
    if (!this.enabled()) {
      return { kind: 'unavailable', reason: 'off', text: 'CLOUD THINKING is off. Nothing was sent to a model.' };
    }
    if (this.killSwitch() === true) {
      return { kind: 'unavailable', reason: 'lockdown', text: 'APEX is in Lockdown: no model calls are made. Nothing was run.' };
    }
    if (this.#breakerOpen()) {
      return { kind: 'unavailable', reason: 'breaker', text: 'The model link is paused after repeated failures. Nothing was run.' };
    }
    const exhausted = this.#budgetExhausted();
    if (exhausted) {
      return { kind: 'unavailable', reason: 'budget', text: `The model's daily budget is used up (${exhausted}). Nothing was run.` };
    }

    const body = JSON.stringify(packet);
    const hash = packetHash(packet);
    this.#logCall(hash, body.length, purpose, 'sent');

    const resolved = this.#resolveKey();
    const headers = resolved.key ? { authorization: `Bearer ${resolved.key}` } : {};

    let result;
    try {
      result = await this.gateway.complete({
        system,
        prompt: body,
        timeoutMs: this.timeoutMs,
        requestId: `cloud-${randomUUID()}`,
        headers,
      });
    } catch {
      this.#noteFailure();
      this.#logCall(hash, body.length, purpose, 'transport-error');
      return { kind: 'unavailable', reason: 'transport', text: 'The link failed before an answer arrived. Nothing was run.' };
    }

    if (!result || result.ok !== true) {
      // The transport only retries UNREACHABLE/INTERRUPTED (nothing received); an answer is never
      // re-requested. A failure after that single safe retry is a breaker failure.
      this.#noteFailure();
      const code = result?.error?.code ?? 'UNAVAILABLE';
      this.#logCall(hash, body.length, purpose, `failed:${code}`);
      return {
        kind: 'unavailable',
        reason: 'transport',
        text: 'The link produced no usable answer. Nothing was run.',
        code,
      };
    }

    this.#noteUsage(result.usage);
    const parsed = parseJsonAnswer(result.text);
    if (parsed === null) {
      this.#noteFailure();
      this.#logCall(hash, body.length, purpose, 'malformed');
      return { kind: 'discarded', text: 'The model\'s answer did not parse, so it was discarded. Nothing was run.' };
    }
    return { kind: 'answer', answer: parsed, hash, usage: result.usage ?? null };
  }

  // ---- intent proposals (the JARVIS path) ----

  async propose(phrase, { allowPaths = false } = {}) {
    const packet = this.preview(phrase, { allowPaths, purpose: 'intent' });
    const out = await this.#call({ system: INTENT_SYSTEM_PROMPT, packet, purpose: 'intent' });
    if (out.kind !== 'answer') return out;

    const answer = out.answer;
    if (plainObject(answer) && answer.kind === 'clarify') {
      const options = [];
      if (Array.isArray(answer.options)) {
        for (const raw of answer.options.slice(0, 5)) {
          const v = validateModelProposal(raw, this.lookup);
          if (v.ok) options.push(v.proposal);
        }
      }
      if (options.length === 0) {
        this.#noteFailure();
        return { kind: 'discarded', text: 'The model\'s clarification had no usable options, so it was discarded. Nothing was run.' };
      }
      return {
        kind: 'clarify',
        question: typeof answer.question === 'string' && answer.question.trim().length > 0
          ? scrubForPacket(answer.question, { maxLength: 200 })
          : 'Which of these did you mean?',
        options,
      };
    }

    const v = validateModelProposal(answer, this.lookup);
    if (!v.ok) {
      this.#noteFailure();
      return {
        kind: 'discarded',
        text: 'The model\'s suggestion did not validate against the intent schema, so it was discarded. Nothing was run.',
        problems: v.problems,
      };
    }
    this.#noteSuccess();
    return { kind: 'intent', proposal: v.proposal, usage: out.usage };
  }

  // ---- VISION first cut: the second opinion ----

  async askOpinions(question, facts = {}, { allowPaths = false } = {}) {
    const packet = {
      ...this.preview(question, { allowPaths, purpose: 'opinions' }),
      facts: plainObject(facts)
        ? Object.fromEntries(Object.entries(facts).slice(0, 12).map(([k, v]) => [String(k).slice(0, 40), scrubForPacket(v, { allowPaths, maxLength: 120 })]))
        : {},
    };
    const out = await this.#call({ system: OPINION_SYSTEM_PROMPT, packet, purpose: 'opinions' });
    if (out.kind !== 'answer') return out;

    const answer = out.answer;
    const viewpoints = [];
    if (plainObject(answer) && Array.isArray(answer.viewpoints)) {
      for (const raw of answer.viewpoints.slice(0, MAX_VIEWPOINTS)) {
        if (!plainObject(raw)) continue;
        const viewpoint = typeof raw.viewpoint === 'string' ? scrubForPacket(raw.viewpoint, { maxLength: 240 }) : '';
        if (viewpoint.length === 0) continue;
        viewpoints.push({
          viewpoint,
          rationale: typeof raw.rationale === 'string' ? scrubForPacket(raw.rationale, { maxLength: 240 }) : '',
          confidence: typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) && raw.confidence >= 0 && raw.confidence <= 1
            ? raw.confidence
            : null,
        });
      }
    }
    if (viewpoints.length === 0) {
      this.#noteFailure();
      return { kind: 'discarded', text: 'The model returned no usable viewpoints, so the answer was discarded.' };
    }
    this.#noteSuccess();
    return { kind: 'opinions', viewpoints };
  }
}


