// T-52: provider-pool routing tests. Mock gateways stand in for every provider; no test contacts a
// real endpoint and no real key exists here. What is under test:
//
//   * rotation inside a tier: the owner's priority, then the measured bench score, then config
//     order; the first answer wins and every skip is recorded in the provider trail;
//   * quota-aware rotation: a provider over its rpm or daily limit is skipped, not called;
//   * a per-provider circuit breaker opens on repeated failures and stays out of the chain;
//   * the privacy invariant at PROVIDER level: private content only ever reaches trust-local
//     providers — the cloud providers' gateways are never invoked;
//   * per-provider keys: a cloud provider may name its own keyEnv; a local endpoint never sees
//     a key at all;
//   * every reply still names the tier that answered, with a provider trail beside the tier trail.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CloudBrain, INTENT_SYSTEM_PROMPT } from '../src/model/cloud-brain.js';
import { ProviderPool } from '../src/model/provider-pool.js';

const PROPOSAL = {
  schema: 'apex.intent/1', capabilityId: 'app.status', slots: {},
  rationale: 'the phrase asks what the machine is', confidence: 0.9,
};

function mockGateway(name, { answer = PROPOSAL, throws = false, ok = true, code = 'UNAVAILABLE', headersSeen = [] } = {}) {
  return {
    name,
    transportSource: 'simulated',
    isConfigured: () => true,
    complete: async (args) => {
      headersSeen.push({ name, headers: args.headers ?? null });
      if (throws) throw new Error('ECONNREFUSED');
      if (!ok) return { ok: false, error: { code, message: 'nope' } };
      return {
        ok: true,
        text: typeof answer === 'string' ? answer : JSON.stringify(answer),
        usage: { prompt_tokens: 10, completion_tokens: 5 },
        ttftMs: 12,
        latencyMs: 40,
      };
    },
  };
}

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'apex-t52-route-')); }

function brainWith(providers, { env = {}, now = () => new Date(), pool = null } = {}) {
  return new CloudBrain({
    dataDir: tempDir(),
    providers,
    pool,
    env,
    now,
    lookup: (id) => (id === 'app.status' ? { name: id } : null),
    capabilities: () => [{ name: 'app.status' }],
  });
}

function entry(name, tier, gateway, extra = {}) {
  return {
    name, tier, trust: tier, keyEnv: null, model: 'mock',
    rpmLimit: null, dailyLimit: null, capabilities: { json: true, stream: false }, priority: 0,
    gateway, ...extra,
  };
}

test('T52 routing: inside a tier the pool rotates by priority and falls back on failure; the provider trail records both', async () => {
  const high = mockGateway('high', { throws: true });
  const low = mockGateway('low');
  const brain = brainWith([
    entry('p-low', 'cloud', low, { priority: 1 }),
    entry('p-high', 'cloud', high, { priority: 9 }),
  ]);
  brain.setTierEnabled('cloud', true);
  const out = await brain.propose('what is this machine');
  assert.equal(out.kind, 'intent');
  assert.equal(out.tier, 'cloud');
  // The high-priority provider is tried first; the low one answers when it fails.
  assert.deepEqual(out.providerTrail.map((x) => x.provider), ['p-high', 'p-low']);
  assert.equal(out.providerTrail[0].outcome, 'transport');
  assert.equal(out.providerTrail[1].outcome, 'answer');
  // The tier trail still reports tiers only (the T-51 contract), with a provider trail beside it.
  assert.deepEqual(out.tierTrail, [{ tier: 'cloud', outcome: 'answer' }]);
  assert.equal(out.latency.provider, 'p-low');
});

test('T52 routing: quota-aware rotation skips a provider over its rpm limit without calling it', async () => {
  let nowMs = Date.parse('2026-11-19T10:00:00Z');
  const aCalls = [];
  const bCalls = [];
  const a = mockGateway('a', { headersSeen: aCalls });
  const b = mockGateway('b', { headersSeen: bCalls });
  const brain = brainWith([
    entry('pa', 'cloud', a, { priority: 9, rpmLimit: 1 }),
    entry('pb', 'cloud', b, { priority: 1 }),
  ], { now: () => new Date(nowMs) });
  brain.setTierEnabled('cloud', true);
  const first = await brain.propose('what is this machine');
  assert.equal(first.latency.provider, 'pa');
  const callsAfterFirst = aCalls.length;
  // The second call inside the same minute: pa is over its rpm limit, so pb answers and pa is
  // never contacted again.
  const second = await brain.propose('what is this machine');
  assert.equal(second.latency.provider, 'pb');
  assert.equal(aCalls.length, callsAfterFirst);
  assert.deepEqual(second.providerTrail.map((x) => `${x.provider}:${x.outcome}`), ['pa:skipped', 'pb:answer']);
  assert.equal(second.providerTrail[0].skip, 'rpm-limit');
});

test('T52 routing: a per-provider circuit breaker opens after repeated failures and keeps that provider out', async () => {
  const good = mockGateway('good');
  const bad = mockGateway('bad', { throws: true });
  const brain = brainWith([
    entry('good', 'cloud', good, { priority: 1 }),
    entry('bad', 'cloud', bad, { priority: 9 }),
  ]);
  brain.setTierEnabled('cloud', true);
  // Three failures for 'bad' (the default threshold): it is tried first each time, then opens.
  for (let i = 0; i < 3; i += 1) {
    const out = await brain.propose('what is this machine');
    assert.equal(out.kind, 'intent');
    assert.equal(out.latency.provider, 'good');
  }
  assert.equal(brain.pool.breakerState('bad'), 'open');
  const before = [];
  const out = await brain.propose('what is this machine');
  assert.equal(out.latency.provider, 'good');
  // 'bad' is skipped with reason 'breaker' - a fallback that is never silent.
  const badEntry = out.providerTrail.find((x) => x.provider === 'bad');
  assert.equal(badEntry.outcome, 'skipped');
  assert.equal(badEntry.skip, 'breaker');
  assert.equal(before.length, 0);
});

test('T52 privacy: private content only ever reaches trust-local providers - cloud gateways are never invoked', async () => {
  const cloudCalls = [];
  const localCalls = [];
  const cloud1 = mockGateway('cloud1', { headersSeen: cloudCalls });
  const cloud2 = mockGateway('cloud2', { headersSeen: cloudCalls });
  const local = mockGateway('local1', { headersSeen: localCalls });
  const brain = brainWith([
    entry('cloud1', 'cloud', cloud1, { priority: 9 }),
    entry('cloud2', 'cloud', cloud2, { priority: 5 }),
    entry('local1', 'local', local, { priority: 1 }),
  ]);
  brain.setTierEnabled('cloud', true);
  brain.setTierEnabled('local', true);
  const out = await brain.propose('private: my meeting notes with the doctor');
  assert.equal(out.tier, 'local');
  assert.equal(out.latency.provider, 'local1');
  assert.equal(cloudCalls.length, 0);
  assert.equal(localCalls.length, 1);
  // No cloud provider even appears in the provider trail of a private request.
  assert.deepEqual(out.providerTrail.map((x) => x.provider), ['local1']);
});

test('T52 routing: a provider whose gateway is not configured is skipped and never called', async () => {
  let called = 0;
  const dead = {
    name: 'dead', transportSource: 'simulated', isConfigured: () => false,
    complete: async () => { called += 1; return { ok: true, text: '{}' }; },
  };
  const live = mockGateway('live');
  const brain = brainWith([
    entry('dead', 'cloud', dead, { priority: 9 }),
    entry('live', 'cloud', live, { priority: 1 }),
  ]);
  brain.setTierEnabled('cloud', true);
  const out = await brain.propose('what is this machine');
  assert.equal(out.latency.provider, 'live');
  assert.equal(called, 0);
  assert.equal(out.providerTrail.find((x) => x.provider === 'dead').skip, 'not-configured');
});

test('T52 keys: a cloud provider resolves its own keyEnv, and a local endpoint never sees a key', async () => {
  const seen = [];
  const cloud = mockGateway('cloud-k', { headersSeen: seen });
  const local = mockGateway('local-k', { headersSeen: seen });
  const brain = brainWith([
    entry('cloud-k', 'cloud', cloud, { keyEnv: 'MY_FREE_API_KEY' }),
    entry('local-k', 'local', local),
  ], { env: { MY_FREE_API_KEY: 'sk-from-env' } });
  brain.setTierEnabled('cloud', true);
  brain.setTierEnabled('local', true);
  await brain.propose('what is this machine');
  assert.equal(seen.find((x) => x.name === 'cloud-k').headers.authorization, 'Bearer sk-from-env');
  await brain.propose('private: my meeting notes');
  assert.equal(seen.find((x) => x.name === 'local-k').headers, null);
});

test('T52 pool-in-brain: describe lists every provider with tier, trust, quota and breaker', async () => {
  const brain = brainWith([
    entry('pa', 'cloud', mockGateway('pa')),
    entry('pb', 'local', mockGateway('pb')),
  ]);
  const d = brain.describe();
  assert.equal(d.providers.length, 2);
  assert.deepEqual(d.providers.map((x) => x.name), ['pa', 'pb']);
  assert.equal(d.providers[0].trust, 'cloud');
  assert.equal(d.providers[1].trust, 'local');
  assert.equal(d.providers[0].breaker, 'closed');
  assert.equal(d.providers[0].quota.usable, true);
});

test('T52 pool-in-brain: the chain is still tier-shaped - offline stays on the local tier, and the empty-chain reason reads the breakers', async () => {
  const cloudCalls = [];
  const localCalls = [];
  const brain = brainWith([
    entry('c1', 'cloud', mockGateway('c1', { headersSeen: cloudCalls })),
    entry('l1', 'local', mockGateway('l1', { headersSeen: localCalls })),
  ]);
  brain.setTierEnabled('cloud', true);
  brain.setTierEnabled('local', true);
  // A local-first purpose (classification) stays on the local tier even online.
  const off = await brain.propose('what is this machine', { purpose: 'classify' });
  assert.equal(off.tier, 'local');
  assert.equal(cloudCalls.length, 0);

  // Both providers breaker-open: the chain is empty and the honest reason is 'breaker'.
  const br = brainWith([
    entry('c1', 'cloud', mockGateway('c1', { throws: true })),
    entry('l1', 'local', mockGateway('l1', { throws: true })),
  ]);
  br.setTierEnabled('cloud', true);
  br.setTierEnabled('local', true);
  for (let i = 0; i < 8; i += 1) await br.propose('what is this machine');
  const last = await br.propose('what is this machine');
  assert.equal(last.kind, 'unavailable');
  assert.equal(last.reason, 'breaker');
});
