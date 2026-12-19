// T-52: the owner's model provider pool.
//
// The fixed two-endpoint wiring of T-51 (one local gateway, one cloud gateway) becomes a POOL of
// providers the owner lists in a config file under the USER PROFILE - never the repository, so a
// provider list can never be committed by accident and the repo stays free of endpoint and key
// material. Each entry declares:
//
//   name        - unique, what the trail and the HUD show
//   baseUrl     - an OpenAI-compatible endpoint; loopback http for tier "local", https for "cloud"
//   keyEnv      - the NAME of the environment variable that holds the key (never the key itself);
//                 the cloud tier also keeps the existing Windows Credential Manager fallback
//   model       - the model the provider serves
//   tier        - "local" or "cloud"
//   trust       - "local" (private content may be sent) or "cloud" (never private). The two
//                 values are enforced against the tier: a cloud-tier provider cannot claim
//                 local trust, and a local-trust provider must be a loopback local endpoint.
//   rpmLimit    - requests per minute allowed (null = unlimited)
//   dailyLimit  - requests per day allowed (null = unlimited)
//   capabilities- { json, stream }: what this endpoint can do
//   priority    - an integer; HIGHER priority is tried first within a tier
//
// The pool enforces, per provider: quota-aware rotation (rpm window + daily counter), a circuit
// breaker, and a health probe (`healthCheck`, a GET of the provider's /models listing). Nothing
// here ever starts or downloads anything: probes go to endpoints the owner already runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ValidationError } from '../errors.js';
import { CONTROL_CHARS } from '../util.js';

export const PROVIDER_POOL_SCHEMA = 'apex.model.providers/1';
export const PROVIDER_POOL_FILE = 'model-providers.json';
export const PROVIDER_USAGE_FILE = 'model-provider-usage.json';

export const TIER_LOCAL = 'local';
export const TIER_CLOUD = 'cloud';
export const TRUST_LOCAL = 'local';
export const TRUST_CLOUD = 'cloud';

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const MAX_MODEL = 200;

const DEFAULT_RPM = 60;
const DEFAULT_DAILY = 1000;
export const BREAKER = Object.freeze({ threshold: 3, cooldownMs: 60_000 });
export const RPM_WINDOW_MS = 60_000;

/** The default pool directory: under the user profile, never the repository. */
export function defaultPoolDir(profileDir = null) {
  return profileDir ?? path.join(os.homedir(), '.apex');
}

function plainText(value, label, max) {
  if (typeof value !== 'string') throw new ValidationError(`${label} must be text`, 'INVALID_CONFIG');
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max || CONTROL_CHARS.test(trimmed)) {
    throw new ValidationError(`${label} must be 1-${max} characters without control characters`, 'INVALID_CONFIG');
  }
  return trimmed;
}

function intOrNull(value, label, min, max) {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`${label} must be an integer in ${min}..${max} or null`, 'INVALID_CONFIG');
  }
  return value;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/**
 * Validate one provider entry. Returns the normalized entry (no gateway attached yet).
 * Every refusal is a startup-style ValidationError naming the field.
 */
export function validateProvider(raw, index = 0) {
  const label = `providers[${index}]`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError(`${label} must be an object`, 'INVALID_CONFIG');
  }
  const name = plainText(raw.name, `${label}.name`, 64);
  if (!NAME_RE.test(name)) {
    throw new ValidationError(`${label}.name must be letters, digits, dot, underscore or dash`, 'INVALID_CONFIG');
  }
  const tier = String(raw.tier ?? '').trim();
  if (tier !== TIER_LOCAL && tier !== TIER_CLOUD) {
    throw new ValidationError(`${label}.tier must be "local" or "cloud"`, 'INVALID_CONFIG');
  }
  const trust = String(raw.trust ?? '').trim();
  if (trust !== TRUST_LOCAL && trust !== TRUST_CLOUD) {
    throw new ValidationError(`${label}.trust must be "local" or "cloud"`, 'INVALID_CONFIG');
  }
  // The trust pin: private content may only ever reach a local-trust provider, and local trust
  // requires a loopback local endpoint. A cloud-tier provider can never claim local trust.
  if (tier === TIER_CLOUD && trust !== TRUST_CLOUD) {
    throw new ValidationError(`${label}: a cloud-tier provider must have trust "cloud" (never private)`, 'INVALID_CONFIG');
  }
  if (tier === TIER_LOCAL && trust !== TRUST_LOCAL) {
    throw new ValidationError(`${label}: a local-tier provider must have trust "local"`, 'INVALID_CONFIG');
  }

  const baseUrlRaw = plainText(raw.baseUrl, `${label}.baseUrl`, 500);
  let url;
  try {
    url = new URL(baseUrlRaw);
  } catch {
    throw new ValidationError(`${label}.baseUrl must be a valid URL`, 'INVALID_CONFIG');
  }
  if (tier === TIER_LOCAL) {
    if (url.protocol !== 'http:') {
      throw new ValidationError(`${label}.baseUrl: a local-tier provider must use http (loopback only)`, 'INVALID_CONFIG');
    }
    if (!LOOPBACK_HOSTS.has(url.hostname)) {
      throw new ValidationError(`${label}.baseUrl: a local-tier provider must be loopback (127.0.0.1, localhost or ::1)`, 'INVALID_CONFIG');
    }
  } else {
    if (url.protocol !== 'https:') {
      throw new ValidationError(`${label}.baseUrl: a cloud-tier provider must use https`, 'INVALID_CONFIG');
    }
    if (LOOPBACK_HOSTS.has(url.hostname)) {
      throw new ValidationError(`${label}.baseUrl: a cloud-tier provider must not be loopback`, 'INVALID_CONFIG');
    }
  }

  const keyEnv = raw.keyEnv === null || raw.keyEnv === undefined ? null : String(raw.keyEnv).trim();
  if (keyEnv !== null && !ENV_NAME_RE.test(keyEnv)) {
    throw new ValidationError(`${label}.keyEnv must be an environment variable NAME (letters, digits, underscore)`, 'INVALID_CONFIG');
  }

  const model = plainText(raw.model, `${label}.model`, MAX_MODEL);
  const rpmLimit = raw.rpmLimit === null || raw.rpmLimit === undefined
    ? DEFAULT_RPM
    : intOrNull(raw.rpmLimit, `${label}.rpmLimit`, 1, 100_000);
  const dailyLimit = raw.dailyLimit === null || raw.dailyLimit === undefined
    ? DEFAULT_DAILY
    : intOrNull(raw.dailyLimit, `${label}.dailyLimit`, 1, 10_000_000);

  const capsRaw = raw.capabilities && typeof raw.capabilities === 'object' && !Array.isArray(raw.capabilities)
    ? raw.capabilities
    : {};
  const capabilities = {
    json: capsRaw.json === true,
    stream: capsRaw.stream === true,
  };

  const priority = raw.priority === null || raw.priority === undefined
    ? 0
    : intOrNull(raw.priority, `${label}.priority`, 0, 1000);

  return { name, tier, trust, baseUrl: url.origin + (url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '')), keyEnv, model, rpmLimit, dailyLimit, capabilities, priority };
}

/** Validate a whole pool document. Providers must have unique names. */
export function validatePool(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError('the provider pool must be an object', 'INVALID_CONFIG');
  }
  if (raw.schema !== PROVIDER_POOL_SCHEMA) {
    throw new ValidationError(`the provider pool schema must be ${PROVIDER_POOL_SCHEMA}`, 'INVALID_CONFIG');
  }
  if (!Array.isArray(raw.providers)) {
    throw new ValidationError('the provider pool needs a providers array', 'INVALID_CONFIG');
  }
  if (raw.providers.length > 32) {
    throw new ValidationError('the provider pool may list at most 32 providers', 'INVALID_CONFIG');
  }
  const seen = new Set();
  const providers = raw.providers.map((entry, i) => {
    const p = validateProvider(entry, i);
    if (seen.has(p.name)) throw new ValidationError(`duplicate provider name: ${p.name}`, 'INVALID_CONFIG');
    seen.add(p.name);
    return p;
  });
  return { schema: PROVIDER_POOL_SCHEMA, providers };
}

export function poolFilePath(profileDir = null) {
  return path.join(defaultPoolDir(profileDir), PROVIDER_POOL_FILE);
}

/**
 * Load the pool from the user profile. A missing file is an EMPTY pool (nothing configured), not
 * an error; a malformed file is a startup error naming the problem. The path is fixed to the
 * profile directory - there is no way to point the loader at the repository.
 */
export function loadProviderPool(profileDir = null, { fsImpl = fs } = {}) {
  const file = poolFilePath(profileDir);
  let raw;
  try {
    raw = fsImpl.readFileSync(file, 'utf8');
  } catch {
    return { schema: PROVIDER_POOL_SCHEMA, providers: [], file, loaded: false };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ValidationError(`the provider pool at ${file} is not valid JSON`, 'INVALID_CONFIG');
  }
  const pool = validatePool(parsed);
  return { ...pool, file, loaded: true };
}

/** Write the pool back to the user profile (used by `apex doctor model --write`). */
export function saveProviderPool(profileDir = null, pool, { fsImpl = fs, now = () => new Date() } = {}) {
  const validated = validatePool(pool);
  const file = poolFilePath(profileDir);
  fsImpl.mkdirSync(path.dirname(file), { recursive: true });
  fsImpl.writeFileSync(file, `${JSON.stringify({ schema: PROVIDER_POOL_SCHEMA, updatedAt: now().toISOString(), providers: validated.providers }, null, 2)}\n`, 'utf8');
  return file;
}

// ---- quota state (rpm window in memory, daily counter persisted) ----

function dayOf(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * The pool: ordered, quota-aware, breaker-guarded provider entries. Each entry is a validated
 * provider record plus a `gateway` (a ModelGateway or any object with complete()/isConfigured()).
 * The pool never calls anything itself except `healthCheck` (a GET of the provider's /models).
 */
export class ProviderPool {
  constructor({
    providers = [],
    now = () => new Date(),
    dataDir = null,
    fsImpl = fs,
    fetchImpl = globalThis.fetch,
    env = process.env,
    breaker = BREAKER,
  } = {}) {
    this.now = now;
    this.dataDir = dataDir;
    this.fsImpl = fsImpl;
    this.fetchImpl = fetchImpl;
    this.env = env;
    this.breakerThreshold = breaker.threshold ?? BREAKER.threshold;
    this.breakerCooldownMs = breaker.cooldownMs ?? BREAKER.cooldownMs;
    this.entries = providers.map((p, i) => ({
      ...p,
      order: i,
      gateway: p.gateway ?? null,
      breaker: { failures: 0, openUntil: 0 },
      recentCalls: [],
    }));
    const names = this.entries.map((e) => e.name);
    if (new Set(names).size !== names.length) throw new ValidationError('duplicate provider name in pool', 'INVALID_CONFIG');
    this.usage = this.#loadUsage();
    this.benchScores = new Map();
  }

  #usagePath() { return this.dataDir ? path.join(this.dataDir, PROVIDER_USAGE_FILE) : null; }

  #loadUsage() {
    const today = dayOf(this.now());
    const file = this.#usagePath();
    if (!file) return { day: today, providers: {} };
    try {
      const raw = JSON.parse(this.fsImpl.readFileSync(file, 'utf8'));
      if (!raw || raw.day !== today) return { day: today, providers: {} };
      return { day: today, providers: raw.providers && typeof raw.providers === 'object' ? raw.providers : {} };
    } catch {
      return { day: today, providers: {} };
    }
  }

  #saveUsage() {
    const file = this.#usagePath();
    if (!file) return;
    try {
      this.fsImpl.mkdirSync(path.dirname(file), { recursive: true });
      this.fsImpl.writeFileSync(file, `${JSON.stringify(this.usage, null, 2)}\n`, 'utf8');
    } catch {
      // quota state could not be persisted this turn; the in-memory counters still govern
    }
  }

  #rollDay() {
    const today = dayOf(this.now());
    if (this.usage.day !== today) {
      this.usage = { day: today, providers: {} };
      this.#saveUsage();
    }
  }

  byName(name) {
    return this.entries.find((e) => e.name === name) ?? null;
  }

  /** Record one request against a provider's rpm window and daily counter. */
  noteCall(name) {
    this.#rollDay();
    const entry = this.byName(name);
    if (!entry) return;
    const t = this.now().getTime();
    entry.recentCalls = entry.recentCalls.filter((ts) => t - ts < RPM_WINDOW_MS);
    entry.recentCalls.push(t);
    const usage = this.usage.providers[name] ?? { calls: 0 };
    usage.calls += 1;
    this.usage.providers[name] = usage;
    this.#saveUsage();
  }

  /** Quota reading: is this provider currently within its rpm and daily limits? */
  quotaState(name) {
    this.#rollDay();
    const entry = this.byName(name);
    if (!entry) return { usable: false, reason: 'unknown' };
    const t = this.now().getTime();
    const recent = entry.recentCalls.filter((ts) => t - ts < RPM_WINDOW_MS);
    const callsToday = this.usage.providers[name]?.calls ?? 0;
    if (entry.dailyLimit !== null && callsToday >= entry.dailyLimit) {
      return { usable: false, reason: 'daily-limit', callsToday, dailyLimit: entry.dailyLimit };
    }
    if (entry.rpmLimit !== null && recent.length >= entry.rpmLimit) {
      return { usable: false, reason: 'rpm-limit', recent: recent.length, rpmLimit: entry.rpmLimit };
    }
    return { usable: true, reason: null, callsToday, recent: recent.length };
  }

  /** Circuit breaker state for one provider. */
  breakerState(name, at = this.now().getTime()) {
    const entry = this.byName(name);
    if (!entry) return 'closed';
    const b = entry.breaker;
    if (b.openUntil > at) return 'open';
    if (b.openUntil > 0 && b.openUntil <= at) return 'half-open';
    return 'closed';
  }

  noteFailure(name) {
    const entry = this.byName(name);
    if (!entry) return;
    entry.breaker.failures += 1;
    if (entry.breaker.failures >= this.breakerThreshold) {
      entry.breaker.openUntil = this.now().getTime() + this.breakerCooldownMs;
      entry.breaker.failures = 0;
    }
  }

  noteSuccess(name) {
    const entry = this.byName(name);
    if (!entry) return;
    entry.breaker.failures = 0;
    entry.breaker.openUntil = 0;
  }

  /** Bench scores (0..1, higher is better) recorded by `apex model bench`, used for ordering. */
  setBenchScore(name, score) {
    if (!Number.isFinite(score)) return;
    this.benchScores.set(name, Math.max(0, Math.min(1, score)));
  }

  /**
   * Ordered, usable candidates. `tiers` is the tier order to walk (e.g. ['cloud','local'] or
   * ['local']). Within a tier: priority desc, then bench score desc, then config order. Providers
   * that are breaker-open or over quota are skipped (a skip is a trail note, not an error).
   */
  candidates(tiers) {
    const wanted = Array.isArray(tiers) ? tiers : [];
    const out = [];
    for (const tier of wanted) {
      const group = this.entries
        .filter((e) => e.tier === tier)
        .sort((a, b) => (b.priority - a.priority)
          || ((this.benchScores.get(b.name) ?? -1) - (this.benchScores.get(a.name) ?? -1))
          || (a.order - b.order));
      for (const entry of group) {
        const breaker = this.breakerState(entry.name);
        if (breaker === 'open') {
          out.push({ ...entry, usable: false, skip: 'breaker' });
          continue;
        }
        const quota = this.quotaState(entry.name);
        if (!quota.usable) {
          out.push({ ...entry, usable: false, skip: quota.reason });
          continue;
        }
        const configured = entry.gateway && typeof entry.gateway.complete === 'function'
          && entry.gateway.isConfigured?.() !== false;
        if (!configured) {
          out.push({ ...entry, usable: false, skip: 'not-configured' });
          continue;
        }
        out.push({ ...entry, usable: true, skip: null });
      }
    }
    return out;
  }

  /**
   * Health probe: a GET of the provider's /models listing with a short timeout. This only ever
   * contacts an endpoint the owner configured and started; it never starts or downloads anything.
   * Returns { reachable, models, status } - unknown values read "unavailable".
   */
  async healthCheck(name, { timeoutMs = 2000, signal = null } = {}) {
    const entry = this.byName(name);
    if (!entry) return { reachable: false, models: [], status: 'unavailable' };
    const url = `${entry.baseUrl}/models`;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const headers = {};
      if (entry.tier === TIER_CLOUD) {
        const key = entry.keyEnv ? (this.env?.[entry.keyEnv] ?? null) : null;
        if (key) headers.authorization = `Bearer ${key}`;
      }
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers,
        ...(controller ? { signal: controller.signal } : {}),
        ...(signal ? { signal } : {}),
      });
      if (!res || res.ok !== true) return { reachable: false, models: [], status: res ? String(res.status) : 'unavailable' };
      let body = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      const models = body && Array.isArray(body.data)
        ? body.data.map((m) => (m && typeof m.id === 'string' ? m.id : null)).filter((m) => m !== null).slice(0, 50)
        : [];
      return { reachable: true, models, status: String(res.status) };
    } catch {
      return { reachable: false, models: [], status: 'unavailable' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  describe() {
    return this.entries.map((e) => ({
      name: e.name,
      tier: e.tier,
      trust: e.trust,
      model: e.model,
      priority: e.priority,
      capabilities: { ...e.capabilities },
      rpmLimit: e.rpmLimit,
      dailyLimit: e.dailyLimit,
      breaker: this.breakerState(e.name),
      quota: this.quotaState(e.name),
      benchScore: this.benchScores.has(e.name) ? this.benchScores.get(e.name) : null,
    }));
  }
}
