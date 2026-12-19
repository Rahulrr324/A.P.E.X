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
import { classifyPrivacy, stripPrivacyPrefix, DEFAULT_PRIVACY_MARKERS } from './privacy.js';
import { ProviderPool } from './provider-pool.js';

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

// T-51 amendment — the tiered router's fixed copy. The policy words are shown to the owner in
// describe() so the routing they are told about is the routing the tests pin.
const OFF_TEXT = 'CLOUD THINKING is off. Nothing was sent to a model.';
const LOCKDOWN_TEXT = 'APEX is in Lockdown: no model calls are made. Nothing was run.';
const BREAKER_TEXT = 'The model link is paused after repeated failures. Nothing was run.';
const OFFLINE_TEXT = 'The machine is offline and no local model is answering. Nothing was run.';
const NOT_CONFIGURED_TEXT = 'The model tiers are on but not configured yet. Nothing was run.';
export const DEFAULT_LOCAL_FIRST_PURPOSES = ['classify', 'rewrite'];
export const ROUTING_POLICY_TEXT = 'private or offline -> local, then deterministic; otherwise cloud, then local, then deterministic';


export class CloudBrain {
  constructor({
    dataDir = null,
    gateway,
    localGateway = null,
    providers = null,
    pool = null,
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
    offline = false,
    offlineCooldownMs = 60_000,
    privacyMarkers = DEFAULT_PRIVACY_MARKERS,
    localFirstPurposes = DEFAULT_LOCAL_FIRST_PURPOSES,
  } = {}) {
    if (!providers && !pool && (!gateway || typeof gateway.complete !== 'function')) {
      throw new TypeError('CloudBrain requires a gateway with complete(), or a provider pool');
    }
    this.dataDir = dataDir;
    // Two providers, one pipeline. `gateway` is the Tier 2 (cloud) provider and `localGateway` is the
    // Tier 1 (local) one; both are ordinary ModelGateway instances, and every call through either is
    // the same proposal-only request pipeline below. Tier 0 (deterministic) is what runs when neither
    // model tier answers — it needs no gateway and is untouched by this module.
    this.gateway = gateway;
    this.localGateway = localGateway;
    // T-52: the providers behind the tiers. With no pool configured, the two fixed gateways above
    // become the two default pool entries, so the T-51 wiring is exactly the one-entry-per-tier
    // special case. A pool entry carries its own gateway, trust pin, quota limits, capabilities
    // and priority; rotation, per-provider breakers and health probes live in the pool.
    this.pool = pool ?? new ProviderPool({
      providers: providers ?? [
        { name: 'local', tier: 'local', trust: 'local', keyEnv: null, model: 'local', rpmLimit: null, dailyLimit: null, capabilities: { json: true, stream: false }, priority: 0, gateway: localGateway },
        { name: 'cloud', tier: 'cloud', trust: 'cloud', keyEnv: null, model: 'cloud', rpmLimit: null, dailyLimit: null, capabilities: { json: true, stream: false }, priority: 0, gateway },
      ],
      dataDir,
      now,
    });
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
    this.offlineConfigured = offline === true;
    this.offlineUntil = 0;
    this.offlineCooldownMs = Number.isFinite(offlineCooldownMs) ? offlineCooldownMs : 60_000;
    // Owner markers EXTEND the defaults; nothing on the default list can be removed by config.
    const extraMarkers = Array.isArray(privacyMarkers) ? privacyMarkers.map((m) => String(m)) : [];
    this.privacyMarkers = [...new Set([...DEFAULT_PRIVACY_MARKERS, ...extraMarkers])];
    this.localFirstPurposes = [...new Set([...(Array.isArray(localFirstPurposes) ? localFirstPurposes.map((m) => String(m)) : []), ...DEFAULT_LOCAL_FIRST_PURPOSES])];
    this.tiers = {
      cloud: { enabled: false, breaker: { failures: 0, openUntil: 0 } },
      local: { enabled: false, breaker: { failures: 0, openUntil: 0 } },
    };
    this.latency = {
      cloud: { samples: 0, sumTtft: 0, sumTotal: 0, lastTtftMs: null, lastTotalMs: null },
      local: { samples: 0, sumTtft: 0, sumTotal: 0, lastTtftMs: null, lastTotalMs: null },
    };
    this.privacyMode = 'off';
    const state = this.#loadState();
    if (state) {
      this.tiers.cloud.enabled = state.cloud?.enabled === true || state.enabled === true;
      this.tiers.local.enabled = state.local?.enabled === true;
      this.privacyMode = state.privacyMode === 'on' ? 'on' : 'off';
    }
    this.budget = this.#loadBudget();
    this.keyCache = undefined;
  }

  // ---- persistence (the data dir is owner-local state; nothing here is a log of content) ----

  #statePath() { return this.dataDir ? `${this.dataDir}/cloud-thinking.json` : null; }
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

  #loadState() {
    return this.#readJson(this.#statePath());
  }

  #saveState(by) {
    this.#writeJson(this.#statePath(), {
      schema: 'apex.cloud.thinking-state/2',
      cloud: { enabled: this.tiers.cloud.enabled },
      local: { enabled: this.tiers.local.enabled },
      privacyMode: this.privacyMode,
      updatedBy: String(by).slice(0, 40),
      updatedAt: this.now().toISOString(),
    });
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

  // ---- owner switches (ECP actions set these; the HUD only reads them) ----

  /** Umbrella reading: model thinking is active when ANY tier is enabled. */
  enabled() {
    return this.tiers.cloud.enabled === true || this.tiers.local.enabled === true;
  }

  /** Per-tier owner switch. Each tier is a separate owner action through the ECP. */
  setTierEnabled(tier, enabled, by = 'owner') {
    const name = tier === 'local' ? 'local' : 'cloud';
    this.tiers[name].enabled = enabled === true;
    this.#saveState(by);
    return { tier: name, tierEnabled: this.tiers[name].enabled, enabled: this.enabled() };
  }

  /** Back-compat: the original single switch maps to the cloud tier. */
  setEnabled(enabled, by = 'owner') {
    return { enabled: this.enabled(), ...this.setTierEnabled('cloud', enabled, by) };
  }

  /** PRIVACY MODE (persisted, off by default): while on, every line stays on the local tier. */
  setPrivacyMode(mode, by = 'owner') {
    this.privacyMode = mode === 'on' ? 'on' : 'off';
    this.#saveState(by);
    return { privacyMode: this.privacyMode };
  }

  /** What counts as private for one line — the tag and its machine-readable reasons. */
  privacyTagsFor(text) {
    return classifyPrivacy(text, {
      mode: this.privacyMode,
      markers: this.privacyMarkers,
      isSecretShaped: (t) => redactSecrets(t) !== t,
    });
  }

  // ---- session memory (bounded, redacted; used only inside the packet) ----

  remember(role, text) {
    const raw = String(text ?? '');
    const { private: isPrivate } = this.privacyTagsFor(raw);
    this.turns.push({
      role: role === 'apex' ? 'apex' : 'owner',
      text: scrubForPacket(raw, { allowPaths: true, maxLength: MAX_TURN_CHARS }),
      // A private turn is kept out of every cloud-bound packet (see preview()); otherwise a later
      // public call would carry it along in the recent-turn summary. That is the invariant.
      private: isPrivate,
    });
    while (this.turns.length > this.sessionTurns) this.turns.shift();
  }

  // ---- the firewall preview: exactly what would be sent, sent nowhere ----

  /**
   * `tier` selects which tier's packet to preview: the cloud tier's packet NEVER contains private
   * turns. Default 'cloud' — the strictest, i.e. what may leave the machine.
   */
  preview(phrase, { allowPaths = false, purpose = 'intent', tier = 'cloud' } = {}) {
    const turns = tier === 'local' ? this.turns : this.turns.filter((t) => t.private !== true);
    return buildCloudPacket({
      phrase,
      turns,
      capabilities: this.capabilities(),
      allowPaths,
      purpose,
    });
  }

  // ---- status (never contains key material) ----

  #latencyReading(tier) {
    // The label comes from the transport that actually serves the tier: the pool's provider
    // gateways first, then the fixed gateways of the T-51 wiring.
    const pooled = this.pool.entries.find((e) => e.tier === tier && e.gateway);
    const gw = pooled?.gateway ?? (tier === 'cloud' ? this.gateway : this.localGateway);
    const source = gw?.transportSource === 'real-run' ? 'real-run' : 'simulated';
    const l = this.latency[tier];
    return {
      samples: l.samples,
      lastTtftMs: l.lastTtftMs,
      lastTotalMs: l.lastTotalMs,
      avgTtftMs: l.samples > 0 ? Math.round(l.sumTtft / l.samples) : null,
      avgTotalMs: l.samples > 0 ? Math.round(l.sumTotal / l.samples) : null,
      // Simulated numbers come from a mock transport and say so; real numbers exist only after a
      // real run over the real network stack.
      source,
    };
  }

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
      configured: this.gateway?.isConfigured?.() === true,
      keySource,
      lockdown: this.killSwitch() === true,
      breakerOpen: this.#breakerOpen('cloud'),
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
      // T-51 amendment — the tiered router's own reading. Per-tier enablement, per-tier breaker and
      // per-tier latency (time to first response byte and total time), plus the inputs the routing
      // policy reads: connectivity, the privacy policy, and the policy text itself.
      tiers: {
        cloud: {
          enabled: this.tiers.cloud.enabled,
          configured: this.gateway?.isConfigured?.() === true,
          keySource,
          breakerOpen: this.#breakerOpen('cloud'),
          latency: this.#latencyReading('cloud'),
        },
        local: {
          enabled: this.tiers.local.enabled,
          configured: this.localGateway ? this.localGateway.isConfigured?.() === true : false,
          breakerOpen: this.#breakerOpen('local'),
          latency: this.#latencyReading('local'),
        },
      },
      // T-52: the provider pool behind the tiers - names, trust pins, quotas, per-provider
      // breakers and bench scores. Never contains key material.
      providers: this.pool.describe(),
      online: !this.#offlineNow(),
      offlineReason: this.offlineConfigured ? 'configured' : (this.#offlineNow() ? 'recent-unreachable' : null),
      privacy: {
        mode: this.privacyMode,
        prefix: 'private:',
        markers: this.privacyMarkers.map((m) => String(m)).slice(0, 40),
      },
      routing: {
        policy: ROUTING_POLICY_TEXT,
        localFirstPurposes: this.localFirstPurposes.map((m) => String(m)).slice(0, 12),
      },
    };
  }

  #resolveKey() {
    if (this.keyCache !== undefined) return this.keyCache;
    this.keyCache = resolveModelKey({ env: this.env, platform: this.platform, readCredential: this.readCredential });
    return this.keyCache;
  }

  // ---- the safety rails ----

  #breakerOpen(tier) {
    return this.now().getTime() < this.tiers[tier].breaker.openUntil;
  }

  #noteFailure(tier) {
    const b = this.tiers[tier].breaker;
    b.failures += 1;
    if (b.failures >= this.breakerThreshold) {
      b.openUntil = this.now().getTime() + this.breakerCooldownMs;
    }
  }

  #noteSuccess(tier) {
    const b = this.tiers[tier].breaker;
    b.failures = 0;
    b.openUntil = 0;
  }

  #offlineNow() {
    return this.offlineConfigured === true || this.now().getTime() < this.offlineUntil;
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

  #logCall(hash, bytes, purpose, outcome, tier) {
    if (!this.dataDir) return;
    try {
      fs.appendFileSync(this.#ledgerPath(), `${JSON.stringify({
        schema: CLOUD_CALL_LEDGER_SCHEMA,
        at: this.now().toISOString(),
        sha256: hash,
        bytes,
        purpose,
        outcome,
        tier,
      })}\n`, 'utf8');
    } catch {
      // The hash ledger is best-effort on disk; the call itself is already gated by the caps.
    }
  }

  #recordLatency(tier, ttftMs, totalMs) {
    const l = this.latency[tier];
    l.samples += 1;
    if (Number.isFinite(ttftMs)) { l.sumTtft += ttftMs; l.lastTtftMs = ttftMs; }
    if (Number.isFinite(totalMs)) { l.sumTotal += totalMs; l.lastTotalMs = totalMs; }
  }

  // ---- the routing policy (config, testable) ----

  #usable(tier) {
    const t = this.tiers[tier];
    return t.enabled === true
      && !this.#breakerOpen(tier)
      && this.pool.candidates([tier]).some((c) => c.usable);
  }

  /**
   * The tier chain, decided BEFORE any call: private or offline content never includes the cloud
   * tier at all (the invariant), a local-first purpose (classification, short rewrites) prefers
   * Tier 1, and everything else tries Tier 2 then Tier 1. Tier 0 (deterministic) is what the
   * caller falls back to when this chain is empty or nothing in it answers.
   */
  #planChain({ purpose, privacy }) {
    const localFirst = this.localFirstPurposes.includes(String(purpose ?? ''));
    if (privacy?.private === true || this.#offlineNow() || localFirst) {
      return this.#usable('local') ? ['local'] : [];
    }
    const chain = [];
    if (this.#usable('cloud')) chain.push('cloud');
    if (this.#usable('local')) chain.push('local');
    return chain;
  }

  #emptyChainReason() {
    if (this.#breakerOpen('cloud') || this.#breakerOpen('local')) return 'breaker';
    // A tier can also be empty because every provider behind it is breaker-open: that is still
    // the breaker, not "not configured".
    const anyProviderOpen = this.pool.entries.some((e) => this.pool.breakerState(e.name) === 'open');
    if (anyProviderOpen) return 'breaker';
    if (this.#offlineNow()) return 'offline';
    return 'not-configured';
  }

  // ---- one request through one provider (the pipeline every model call goes through) ----

  async #callProvider(candidate, { system, packet, purpose, onChunk = null }) {
    const tier = candidate.tier;
    const gw = candidate.gateway;
    const body = JSON.stringify(packet);
    const hash = packetHash(packet);
    this.#logCall(hash, body.length, purpose, 'sent', tier);
    this.pool.noteCall(candidate.name);

    // The key belongs to the CLOUD tier only: it is the owner's cloud credential, read at call
    // time and passed only as the Authorization header. A local endpoint never sees it. When the
    // provider names its own keyEnv, that variable is the source for this provider alone.
    let headers = null;
    if (tier === 'cloud') {
      const resolved = candidate.keyEnv
        ? { key: this.env?.[candidate.keyEnv] ?? null, source: candidate.keyEnv ? 'env' : null }
        : this.#resolveKey();
      headers = resolved.key ? { authorization: `Bearer ${resolved.key}` } : {};
    }

    let result;
    try {
      // T-52: when the provider declares the stream capability and the gateway streams, the answer
      // arrives as deltas - the time to first token is then a real observation. Otherwise the same
      // request runs through complete() and its finished answer arrives as one piece. The proposal
      // pipeline is identical either way.
      const request = {
        system,
        prompt: body,
        timeoutMs: this.timeoutMs,
        requestId: `cloud-${randomUUID()}`,
        ...(headers ? { headers } : {}),
      };
      if (onChunk && candidate.capabilities?.stream === true && typeof gw.stream === 'function') {
        result = await gw.stream(request, onChunk);
      } else {
        result = await gw.complete(request);
      }
    } catch {
      this.pool.noteFailure(candidate.name);
      this.#noteFailure(tier);
      this.#logCall(hash, body.length, purpose, 'transport-error', tier);
      return {
        kind: 'unavailable', reason: 'transport', tier, provider: candidate.name,
        text: 'The link failed before an answer arrived. Nothing was run.',
        ttftMs: null, totalMs: null,
      };
    }

    this.#recordLatency(tier, result?.ttftMs, result?.latencyMs);
    const callLatency = {
      tier,
      provider: candidate.name,
      ttftMs: Number.isFinite(result?.ttftMs) ? result.ttftMs : null,
      totalMs: Number.isFinite(result?.latencyMs) ? result.latencyMs : null,
      source: gw?.transportSource === 'real-run' ? 'real-run' : 'simulated',
    };

    if (!result || result.ok !== true) {
      // The transport only retries UNREACHABLE/INTERRUPTED (nothing received); an answer is never
      // re-requested. A failure after that single safe retry is a breaker failure.
      this.pool.noteFailure(candidate.name);
      this.#noteFailure(tier);
      const code = result?.error?.code ?? 'UNAVAILABLE';
      this.#logCall(hash, body.length, purpose, `failed:${code}`, tier);
      // No network to the cloud tier is the machine's OFFLINE signal: the cloud tier is dropped
      // from the chain for the cooldown window instead of being retried into every request.
      if (tier === 'cloud' && code === 'UNREACHABLE') {
        this.offlineUntil = this.now().getTime() + this.offlineCooldownMs;
      }
      return {
        kind: 'unavailable', reason: 'transport', tier, provider: candidate.name, code,
        text: 'The link produced no usable answer. Nothing was run.',
        latency: callLatency, ttftMs: callLatency.ttftMs, totalMs: callLatency.totalMs,
      };
    }

    this.pool.noteSuccess(candidate.name);
    this.#noteUsage(result.usage);
    const parsed = parseJsonAnswer(result.text);
    if (parsed === null) {
      this.#noteFailure(tier);
      this.#logCall(hash, body.length, purpose, 'malformed', tier);
      return {
        kind: 'discarded', tier, provider: candidate.name,
        text: 'The model\'s answer did not parse, so it was discarded. Nothing was run.',
        latency: callLatency, ttftMs: callLatency.ttftMs, totalMs: callLatency.totalMs,
      };
    }
    return {
      kind: 'answer', answer: parsed, hash, usage: result.usage ?? null, tier, provider: candidate.name,
      latency: callLatency, ttftMs: callLatency.ttftMs, totalMs: callLatency.totalMs,
    };
  }

  /**
   * One tier = the ordered providers behind it. Rotation is the pool's (priority, then measured
   * bench score, then config order), quota and breaker skips are recorded in the trail, and a
   * malformed-JSON discard continues to the next provider exactly as it continued to the next
   * tier. The first answer wins.
   */
  async #callTier(tier, args) {
    const candidates = this.pool.candidates([tier]);
    const attempts = [];
    let last = null;
    for (const candidate of candidates) {
      if (!candidate.usable) {
        attempts.push({ provider: candidate.name, tier, outcome: 'skipped', skip: candidate.skip ?? 'not-configured' });
        last = {
          kind: 'unavailable', reason: candidate.skip ?? 'not-configured', tier, provider: candidate.name,
          text: 'The link produced no usable answer. Nothing was run.',
        };
        continue;
      }
      const out = await this.#callProvider(candidate, args);
      attempts.push({ provider: candidate.name, tier, outcome: out.kind === 'answer' ? 'answer' : (out.reason ?? out.kind) });
      if (out.kind === 'answer') return { ...out, providerAttempts: attempts };
      last = out;
    }
    return { ...(last ?? {
      kind: 'unavailable', reason: 'not-configured', tier,
      text: 'The link produced no usable answer. Nothing was run.',
    }), providerAttempts: attempts };
  }

  // ---- the tier chain run: Tier 2 then Tier 1 (or Tier 1 only), Tier 0 outside ----

  async #call({ system, purpose, phrase, allowPaths = false, extras = null, privacy = null, onChunk = null }) {
    if (!this.enabled()) {
      return { kind: 'unavailable', reason: 'off', text: OFF_TEXT, tierTrail: [] };
    }
    if (this.killSwitch() === true) {
      return { kind: 'unavailable', reason: 'lockdown', text: LOCKDOWN_TEXT, tierTrail: [] };
    }
    const exhausted = this.#budgetExhausted();
    if (exhausted) {
      return { kind: 'unavailable', reason: 'budget', text: `The model's daily budget is used up (${exhausted}). Nothing was run.`, tierTrail: [] };
    }

    // The caller may carry the tag from an earlier classification (the command router strips the
    // explicit `private:` prefix before routing, so the tag travels separately). Otherwise classify
    // here: session mode, configured markers and secret-shaped content are policy of this module.
    const tag = privacy && typeof privacy === 'object' ? privacy : this.privacyTagsFor(phrase);
    const chain = this.#planChain({ purpose, privacy: tag });
    const trail = [];
    const providerTrail = [];
    let last = null;
    for (const tier of chain) {
      // The packet is built PER TIER: the cloud tier's packet drops private turns, so no private
      // content is ever routed to Tier 2 — not even inside another line's summary.
      const packet = this.preview(phrase, { allowPaths, purpose, tier });
      const out = await this.#callTier(tier, {
        system,
        packet: extras ? { ...packet, ...extras } : packet,
        purpose,
        onChunk,
      });
      trail.push({ tier, outcome: out.kind === 'answer' ? 'answer' : (out.reason ?? out.kind) });
      // The provider trail records who was tried, who answered and who was skipped (quota, breaker,
      // config): a fallback is never silent, at either level.
      if (Array.isArray(out.providerAttempts)) {
        for (const a of out.providerAttempts) providerTrail.push(a);
      } else {
        providerTrail.push({ provider: out.provider ?? null, tier, outcome: out.kind === 'answer' ? 'answer' : (out.reason ?? out.kind) });
      }
      if (out.kind === 'answer') {
        return { ...out, tierTrail: trail, providerTrail };
      }
      last = { ...out, tierTrail: trail, providerTrail };
    }
    if (chain.length === 0) {
      const reason = this.#emptyChainReason();
      const text = reason === 'breaker' ? BREAKER_TEXT
        : reason === 'offline' ? OFFLINE_TEXT
          : NOT_CONFIGURED_TEXT;
      return { kind: 'unavailable', reason, text, tierTrail: trail, providerTrail };
    }
    return last;
  }

  // ---- intent proposals (the JARVIS path) ----

  async propose(phrase, { allowPaths = false, privacy = null, purpose = 'intent', onChunk = null } = {}) {
    // `purpose` is a ROUTING tag: a call tagged 'classify' or 'rewrite' (the local-first purposes)
    // prefers the Tier 1 local model even when the machine is online and the content is public.
    const out = await this.#call({ system: INTENT_SYSTEM_PROMPT, purpose, phrase, allowPaths, privacy, onChunk });
    if (out.kind !== 'answer') return out;

    const answer = out.answer;
    const tier = out.tier;
    if (plainObject(answer) && answer.kind === 'clarify') {
      const options = [];
      if (Array.isArray(answer.options)) {
        for (const raw of answer.options.slice(0, 5)) {
          const v = validateModelProposal(raw, this.lookup);
          if (v.ok) options.push(v.proposal);
        }
      }
      if (options.length === 0) {
        this.#noteFailure(tier);
        return { kind: 'discarded', tier, tierTrail: out.tierTrail, providerTrail: out.providerTrail, text: 'The model\'s clarification had no usable options, so it was discarded. Nothing was run.' };
      }
      return {
        kind: 'clarify',
        tier, tierTrail: out.tierTrail, providerTrail: out.providerTrail, latency: out.latency,
        question: typeof answer.question === 'string' && answer.question.trim().length > 0
          ? scrubForPacket(answer.question, { maxLength: 200 })
          : 'Which of these did you mean?',
        options,
      };
    }

    const v = validateModelProposal(answer, this.lookup);
    if (!v.ok) {
      this.#noteFailure(tier);
      return {
        kind: 'discarded',
        tier, tierTrail: out.tierTrail, providerTrail: out.providerTrail, latency: out.latency,
        text: 'The model\'s suggestion did not validate against the intent schema, so it was discarded. Nothing was run.',
        problems: v.problems,
      };
    }
    this.#noteSuccess(tier);
    return { kind: 'intent', proposal: v.proposal, usage: out.usage, tier, tierTrail: out.tierTrail, providerTrail: out.providerTrail, latency: out.latency };
  }

  // ---- VISION first cut: the second opinion ----

  async askOpinions(question, facts = {}, { allowPaths = false, privacy = null } = {}) {
    const extras = {
      facts: plainObject(facts)
        ? Object.fromEntries(Object.entries(facts).slice(0, 12).map(([k, v]) => [String(k).slice(0, 40), scrubForPacket(v, { allowPaths, maxLength: 120 })]))
        : {},
    };
    const out = await this.#call({ system: OPINION_SYSTEM_PROMPT, purpose: 'opinions', phrase: question, allowPaths, extras, privacy });
    if (out.kind !== 'answer') return out;

    const answer = out.answer;
    const tier = out.tier;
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
      this.#noteFailure(tier);
      return { kind: 'discarded', tier, tierTrail: out.tierTrail, providerTrail: out.providerTrail, text: 'The model returned no usable viewpoints, so the answer was discarded.' };
    }
    this.#noteSuccess(tier);
    return { kind: 'opinions', viewpoints, tier, tierTrail: out.tierTrail, providerTrail: out.providerTrail, latency: out.latency };
  }
}
