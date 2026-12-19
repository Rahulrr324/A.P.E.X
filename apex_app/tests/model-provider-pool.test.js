// T-52: the owner's model provider pool - unit tests.
//
// The pool is the T-52 replacement for T-51's fixed two-endpoint wiring. These tests pin the
// rules that make it safe: the config lives under the user profile and never the repository,
// trust is enforced against tier (a cloud provider can never receive private content), quota and
// breaker state gate rotation, and nothing in this module ever starts or downloads anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PROVIDER_POOL_SCHEMA, ProviderPool, validateProvider, validatePool,
  loadProviderPool, saveProviderPool, poolFilePath, defaultPoolDir,
} from '../src/model/provider-pool.js';

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-pool-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const LOCAL = {
  name: 'ollama-main', tier: 'local', trust: 'local',
  baseUrl: 'http://127.0.0.1:11434/v1', keyEnv: null, model: 'llama3.2:3b',
  rpmLimit: 120, dailyLimit: 5000, capabilities: { json: true, stream: true }, priority: 10,
};
const CLOUD = {
  name: 'free-api-1', tier: 'cloud', trust: 'cloud',
  baseUrl: 'https://api.example.com/v1', keyEnv: 'EXAMPLE_API_KEY', model: 'some-model',
  rpmLimit: 30, dailyLimit: 500, capabilities: { json: true, stream: false }, priority: 5,
};

test('T52 pool: a provider entry validates and normalizes; refusals name the field', () => {
  const p = validateProvider(LOCAL, 0);
  assert.equal(p.name, 'ollama-main');
  assert.equal(p.baseUrl, 'http://127.0.0.1:11434/v1');
  assert.equal(p.trust, 'local');

  // Trust is pinned against tier: a cloud-tier provider can never claim local trust.
  assert.throws(() => validateProvider({ ...CLOUD, trust: 'local' }, 0), /trust "cloud"/);
  assert.throws(() => validateProvider({ ...LOCAL, trust: 'cloud' }, 0), /trust "local"/);
  // A local-tier provider must be loopback http; a cloud-tier provider must be https and not loopback.
  assert.throws(() => validateProvider({ ...LOCAL, baseUrl: 'https://127.0.0.1:11434/v1' }, 0), /http \(loopback/);
  assert.throws(() => validateProvider({ ...LOCAL, baseUrl: 'http://192.168.1.5:11434/v1' }, 0), /loopback/);
  assert.throws(() => validateProvider({ ...CLOUD, baseUrl: 'http://api.example.com/v1' }, 0), /https/);
  assert.throws(() => validateProvider({ ...CLOUD, baseUrl: 'https://127.0.0.1:11434/v1' }, 0), /not be loopback/);
  // keyEnv is a NAME, never a value.
  assert.throws(() => validateProvider({ ...CLOUD, keyEnv: 'sk-secret-value' }, 0), /variable NAME/);
  assert.throws(() => validateProvider({ ...LOCAL, rpmLimit: 0 }, 0), /rpmLimit/);
  assert.throws(() => validateProvider({ ...LOCAL, name: 'bad name!' }, 0), /name/);
});

test('T52 pool: the document validates as a whole; names are unique; schema is pinned', () => {
  const pool = validatePool({ schema: PROVIDER_POOL_SCHEMA, providers: [LOCAL, CLOUD] });
  assert.equal(pool.providers.length, 2);
  assert.throws(() => validatePool({ schema: 'x/1', providers: [] }), /schema/);
  assert.throws(() => validatePool({ schema: PROVIDER_POOL_SCHEMA, providers: [LOCAL, { ...CLOUD, name: LOCAL.name }] }), /duplicate/);
});

test('T52 pool: the config file lives under the user profile, never the repository', (t) => {
  const dir = tmpDir(t);
  assert.equal(poolFilePath(dir), path.join(dir, 'model-providers.json'));
  assert.equal(defaultPoolDir(), path.join(os.homedir(), '.apex'));
  // The default path is under the profile and does not mention the repo layout at all.
  assert.match(defaultPoolDir(), new RegExp(`^${os.homedir().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.ok(!defaultPoolDir().includes('A.P.E.X'));

  const saved = saveProviderPool(dir, { schema: PROVIDER_POOL_SCHEMA, providers: [LOCAL] });
  assert.equal(saved, poolFilePath(dir));
  const loaded = loadProviderPool(dir);
  assert.equal(loaded.loaded, true);
  assert.equal(loaded.providers[0].name, 'ollama-main');

  // A missing file is an empty pool; a malformed file is a named startup error.
  const empty = loadProviderPool(path.join(dir, 'nobody'));
  assert.equal(empty.loaded, false);
  assert.deepEqual(empty.providers, []);
  fs.writeFileSync(poolFilePath(dir), '{not json', 'utf8');
  assert.throws(() => loadProviderPool(dir), /not valid JSON/);
});

test('T52 pool: quota-aware rotation skips a provider over its rpm or daily limit', (t) => {
  const dir = tmpDir(t);
  let nowMs = Date.parse('2026-11-19T10:00:00Z');
  const now = () => new Date(nowMs);
  const pool = new ProviderPool({
    providers: [{ ...LOCAL, rpmLimit: 2, dailyLimit: 3 }, { ...CLOUD, name: 'second', priority: 1 }],
    now, dataDir: dir,
  });
  assert.equal(pool.quotaState('ollama-main').usable, true);
  pool.noteCall('ollama-main');
  pool.noteCall('ollama-main');
  // rpm window full -> skipped with reason; the other provider is untouched.
  assert.equal(pool.quotaState('ollama-main').usable, false);
  assert.equal(pool.quotaState('ollama-main').reason, 'rpm-limit');
  const c1 = pool.candidates(['local']);
  assert.equal(c1[0].usable, false);
  assert.equal(c1[0].skip, 'rpm-limit');

  // The window slides: a minute later rpm frees up; the daily counter keeps counting.
  nowMs += 61_000;
  assert.equal(pool.quotaState('ollama-main').usable, true);
  pool.noteCall('ollama-main');
  assert.equal(pool.quotaState('ollama-main').callsToday, 3);
  assert.equal(pool.quotaState('ollama-main').usable, false);
  assert.equal(pool.quotaState('ollama-main').reason, 'daily-limit');

  // A new day resets the daily counter (and the persisted file follows).
  nowMs += 24 * 60 * 60 * 1000;
  assert.equal(pool.quotaState('ollama-main').callsToday, 0);
});

test('T52 pool: a per-provider circuit breaker opens, half-opens after the cooldown, closes on success', () => {
  let nowMs = Date.parse('2026-11-19T10:00:00Z');
  const pool = new ProviderPool({
    providers: [{ ...LOCAL, gateway: { complete: async () => ({ ok: true }), isConfigured: () => true } }],
    now: () => new Date(nowMs),
    breaker: { threshold: 2, cooldownMs: 1000 },
  });
  pool.noteFailure('ollama-main');
  assert.equal(pool.breakerState('ollama-main'), 'closed');
  pool.noteFailure('ollama-main');
  assert.equal(pool.breakerState('ollama-main'), 'open');
  assert.equal(pool.candidates(['local'])[0].skip, 'breaker');
  nowMs += 1001;
  assert.equal(pool.breakerState('ollama-main'), 'half-open');
  assert.equal(pool.candidates(['local'])[0].usable, true);
  pool.noteSuccess('ollama-main');
  assert.equal(pool.breakerState('ollama-main'), 'closed');
});

test('T52 pool: candidates walk the tier order by priority, then bench score, then config order', () => {
  const mk = (name, tier, priority, extra = {}) => ({
    ...LOCAL, name, tier, trust: tier, priority, baseUrl: tier === 'local' ? 'http://127.0.0.1:11434/v1' : 'https://api.example.com/v1',
    gateway: { complete: async () => ({ ok: true }), isConfigured: () => true }, ...extra,
  });
  // Distinct priorities: the owner's priority dominates, tier order first.
  const pool = new ProviderPool({
    providers: [mk('p-low', 'local', 1), mk('p-high', 'local', 9), mk('p-mid', 'local', 5), mk('c-1', 'cloud', 3)],
  });
  let c = pool.candidates(['cloud', 'local']).filter((x) => x.usable);
  assert.deepEqual(c.map((x) => x.name), ['c-1', 'p-high', 'p-mid', 'p-low']);
  // Equal priorities: a bench score orders, and with no scores at all the config order holds.
  const tied = new ProviderPool({ providers: [mk('p-low', 'local', 5), mk('p-high', 'local', 5), mk('p-mid', 'local', 5)] });
  assert.deepEqual(tied.candidates(['local']).map((x) => x.name), ['p-low', 'p-high', 'p-mid']);
  tied.setBenchScore('p-high', 0.9);
  tied.setBenchScore('p-mid', 0.5);
  tied.setBenchScore('p-low', 0.1);
  assert.deepEqual(tied.candidates(['local']).map((x) => x.name), ['p-high', 'p-mid', 'p-low']);
  // A gateway that is not configured is skipped with a reason, never called.
  const pool2 = new ProviderPool({ providers: [mk('dead', 'local', 1, { gateway: { complete: async () => ({ ok: true }), isConfigured: () => false } })] });
  assert.equal(pool2.candidates(['local'])[0].skip, 'not-configured');
});

test('T52 pool: the health probe reads a provider models listing and never sends a key to a local endpoint', async (t) => {
  const dir = tmpDir(t);
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, headers: init.headers ?? {} });
    return { ok: true, status: 200, json: async () => ({ data: [{ id: 'llama3.2:3b' }, { id: 'qwen2.5:1.5b' }] }) };
  };
  const pool = new ProviderPool({
    providers: [LOCAL, CLOUD],
    fetchImpl,
    env: { EXAMPLE_API_KEY: 'sk-test' },
    dataDir: dir,
  });
  const localHealth = await pool.healthCheck('ollama-main');
  assert.equal(localHealth.reachable, true);
  assert.deepEqual(localHealth.models, ['llama3.2:3b', 'qwen2.5:1.5b']);
  assert.deepEqual(seen[0].headers, {});
  assert.equal(seen[0].url, 'http://127.0.0.1:11434/v1/models');

  const cloudHealth = await pool.healthCheck('free-api-1');
  assert.equal(cloudHealth.reachable, true);
  assert.equal(seen[1].headers.authorization, 'Bearer sk-test');

  // An unreachable provider reads "unavailable", never a guessed state.
  const poolDown = new ProviderPool({ providers: [LOCAL], fetchImpl: async () => { throw new Error('ECONNREFUSED'); } });
  const down = await poolDown.healthCheck('ollama-main');
  assert.equal(down.reachable, false);
  assert.equal(down.status, 'unavailable');
});

test('T52 pool: describe reports every provider with its breaker, quota and bench score', () => {
  const pool = new ProviderPool({ providers: [LOCAL, CLOUD] });
  pool.setBenchScore('ollama-main', 0.75);
  const d = pool.describe();
  assert.equal(d.length, 2);
  const local = d.find((x) => x.name === 'ollama-main');
  assert.equal(local.tier, 'local');
  assert.equal(local.trust, 'local');
  assert.equal(local.benchScore, 0.75);
  assert.equal(local.breaker, 'closed');
  assert.equal(local.quota.usable, true);
  const cloud = d.find((x) => x.name === 'free-api-1');
  assert.equal(cloud.trust, 'cloud');
  assert.equal(cloud.benchScore, null);
});
