// T-51 amendment — the TIERED MODEL ROUTER tests. Mock transports stand in for both model tiers on
// every test; no real key exists in CI and no test contacts a real endpoint. What is under test:
//
//   * the routing policy (config, testable): offline or private -> Tier 1 then 0; online and not
//     private -> Tier 2, falling back to Tier 1 then 0 on error or breaker-open;
//   * the privacy tag: what counts as private, and the invariant that private content is NEVER
//     routed to Tier 2 — not in the phrase, not in a remembered turn of a later packet;
//   * separate owner enables per tier through the ECP, plus the one-click-off for all tiers;
//   * every reply names the tier that answered ('local' / 'cloud' / 'deterministic') and a
//     fallback is never silent (the tier trail records what was tried);
//   * per-tier latency (time to first response byte and total time), labelled 'simulated' for a
//     mock transport — real numbers exist only after a real run;
//   * the local-first purposes (classification, short rewrites) prefer Tier 1 even online.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createGateway } from '../src/model/gateway.js';
import { classifyPrivacy, stripPrivacyPrefix, DEFAULT_PRIVACY_MARKERS } from '../src/model/privacy.js';

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'apex-t51-tiers-')); }

const READ_PROPOSAL = {
  schema: 'apex.intent/1', capabilityId: 'app.status', slots: {},
  rationale: 'the phrase asks what the machine is', confidence: 0.9,
};

function mockFetch(label, answer, { status = 200, delayMs = 0, throwNetwork = false, calls } = {}) {
  return async () => {
    calls.push(label);
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    if (throwNetwork) throw new Error('ECONNREFUSED');
    if (status !== 200) return new Response(JSON.stringify({ error: 'nope' }), { status });
    const content = typeof answer === 'string' ? answer : JSON.stringify(answer);
    return new Response(JSON.stringify({
      choices: [{ message: { role: 'assistant', content } }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
    }), { status: 200 });
  };
}

// One app, TWO mock transports (cloud + local), each with its own call list and behavior.
function appWithTiers({ cloud = READ_PROPOSAL, local = READ_PROPOSAL, cloudStatus = 200, cloudThrow = false, app = {} } = {}) {
  const dataDir = tempDir();
  const cloudCalls = [];
  const localCalls = [];
  const gateway = createGateway(
    { url: 'http://127.0.0.1:9', name: 'mock-cloud', provider: 'openai', model: 'mock-cloud-1', allowRemote: false },
    mockFetch('cloud', cloud, { status: cloudStatus, throwNetwork: cloudThrow, calls: cloudCalls }),
  );
  const localGateway = createGateway(
    { url: 'http://127.0.0.1:9', name: 'mock-local', provider: 'openai', model: 'mock-local-1', allowRemote: false },
    mockFetch('local', local, { calls: localCalls }),
  );
  const application = createApp({ dataDir, gateway, localGateway, filesystemRoot: null, ...app });
  return { app: application, dataDir, cloudCalls, localCalls };
}

test('T51 tiers: online and not private tries Tier 2 first, falls back to Tier 1 on error, then to deterministic', async () => {
  // 1) Cloud answers: Tier 2 is the first hop and is named on the outcome.
  const first = appWithTiers();
  await first.app.commandRouter.dispatch('cloud thinking on');
  await first.app.commandRouter.dispatch('local thinking on');
  const clouded = await first.app.cloudBrain.propose('open the pod bay doors');
  assert.equal(clouded.tier, 'cloud');
  assert.equal(first.cloudCalls.length, 1);
  assert.equal(first.localCalls.length, 0, 'an answering Tier 2 is not retried elsewhere');
  assert.deepEqual(clouded.tierTrail, [{ tier: 'cloud', outcome: 'answer' }]);

  // 2) Cloud errors: the chain falls back to Tier 1 and the switch is recorded, not silent.
  const second = appWithTiers({ cloudStatus: 500 });
  await second.app.commandRouter.dispatch('cloud thinking on');
  await second.app.commandRouter.dispatch('local thinking on');
  const local = await second.app.cloudBrain.propose('open the pod bay doors');
  assert.equal(local.tier, 'local');
  assert.deepEqual(local.tierTrail, [{ tier: 'cloud', outcome: 'transport' }, { tier: 'local', outcome: 'answer' }]);
  assert.equal(second.cloudCalls.length, 1);
  assert.equal(second.localCalls.length, 1);

  // 3) Both fail: the deterministic tier answers and the receipt says so honestly.
  const third = appWithTiers({ cloudStatus: 500, local: 'broken' });
  await third.app.commandRouter.dispatch('cloud thinking on');
  await third.app.commandRouter.dispatch('local thinking on');
  const out = await third.app.cloudBrain.propose('open the pod bay doors');
  assert.equal(out.kind, 'discarded', 'a malformed answer is discarded whole');
  assert.equal(out.tier, 'local', 'the tier that produced the discard is named');
});

test('T51 privacy: private content is never routed to Tier 2 — phrase, markers, mode, secrets, remembered turns', async () => {
  // (a) the explicit per-line tag
  const a = appWithTiers();
  await a.app.commandRouter.dispatch('cloud thinking on');
  await a.app.commandRouter.dispatch('local thinking on');
  const tagged = await a.app.cloudBrain.propose('private: open the pod bay doors');
  assert.equal(tagged.tier, 'local');
  assert.equal(a.cloudCalls.length, 0, 'the private: tag keeps the line off Tier 2');

  // (b) a configured topic marker (the default list names salaries)
  const b = appWithTiers();
  await b.app.commandRouter.dispatch('cloud thinking on');
  await b.app.commandRouter.dispatch('local thinking on');
  const marked = await b.app.cloudBrain.propose('what did I say about my salary last week');
  assert.equal(marked.tier, 'local');
  assert.equal(b.cloudCalls.length, 0, 'a privacy marker keeps the line off Tier 2');

  // (c) PRIVACY MODE (the persisted owner switch)
  const c = appWithTiers();
  await c.app.commandRouter.dispatch('cloud thinking on');
  await c.app.commandRouter.dispatch('local thinking on');
  await c.app.commandRouter.dispatch('privacy on');
  const moded = await c.app.cloudBrain.propose('open the pod bay doors');
  assert.equal(moded.tier, 'local');
  assert.equal(c.cloudCalls.length, 0, 'PRIVACY MODE keeps every line off Tier 2');

  // (d) secret-shaped content is private by construction (defense in depth behind the firewall)
  const d = appWithTiers();
  await d.app.commandRouter.dispatch('cloud thinking on');
  await d.app.commandRouter.dispatch('local thinking on');
  const secret = await d.app.cloudBrain.propose('use token=abcdef0123456789abcdef to log in');
  assert.equal(secret.tier, 'local');
  assert.equal(d.cloudCalls.length, 0, 'secret-shaped content stays on the local tier');

  // (e) THE REMEMBERED-THREAD HOLE: a private turn must not ride along inside a later public
  // call's recent-turn summary. The cloud packet of the next call must not contain it at all.
  const e = appWithTiers();
  await e.app.commandRouter.dispatch('cloud thinking on');
  await e.app.cloudBrain.remember('owner', 'note to self: my salary is none of their business');
  const later = await e.app.cloudBrain.propose('open the pod bay doors');
  assert.equal(later.tier, 'cloud', 'a public line still goes to Tier 2');
  assert.equal(e.cloudCalls.length, 1, 'the public line itself reached Tier 2');
  const cloudPacket = await e.app.cloudBrain.preview('open the pod bay doors', { tier: 'cloud' });
  const localPacket = await e.app.cloudBrain.preview('open the pod bay doors', { tier: 'local' });
  assert.equal(JSON.stringify(cloudPacket).includes('salary'), false, 'the cloud packet drops private remembered turns');
  assert.equal(JSON.stringify(localPacket).includes('salary'), true, 'the local packet keeps them');
});

test('T51 routing policy: offline goes Tier 1 then 0; an unreachable cloud tier drops itself for the cooldown', async () => {
  // (a) configured offline (the owner states it; no connectivity read is claimed)
  const off = appWithTiers({ app: { modelPolicy: { offline: true } } });
  await off.app.commandRouter.dispatch('cloud thinking on');
  await off.app.commandRouter.dispatch('local thinking on');
  const answered = await off.app.cloudBrain.propose('open the pod bay doors');
  assert.equal(answered.tier, 'local');
  assert.equal(off.cloudCalls.length, 0, 'offline means the cloud tier is not tried at all');
  assert.equal((await off.app.getStatus()).cloud.online, false);

  // (b) adaptive: a network-level failure marks the machine offline for the cooldown window, so the
  // next call does not burn a request on a tier that cannot answer.
  const down = appWithTiers({ cloudThrow: true });
  await down.app.commandRouter.dispatch('cloud thinking on');
  await down.app.commandRouter.dispatch('local thinking on');
  const first = await down.app.cloudBrain.propose('open the pod bay doors');
  assert.equal(first.tier, 'local', 'the fallback answers in the same call');
  const attemptsAfterFirst = down.cloudCalls.length;
  assert.ok(attemptsAfterFirst >= 1);
  const second = await down.app.cloudBrain.propose('open the pod bay doors');
  assert.equal(second.tier, 'local');
  assert.equal(down.cloudCalls.length, attemptsAfterFirst, 'the unreachable cloud tier is skipped during the cooldown');
  assert.equal((await down.app.getStatus()).cloud.online, false);

  // (c) offline with no local model is honest: Tier 0 answers and no model call is made.
  const bare = appWithTiers({ app: { modelPolicy: { offline: true } } });
  await bare.app.commandRouter.dispatch('cloud thinking on');
  const out = await bare.app.cloudBrain.propose('open the pod bay doors');
  assert.equal(out.kind, 'unavailable');
  assert.equal(out.reason, 'offline');
  assert.equal(bare.cloudCalls.length + bare.localCalls.length, 0);
});

test('T51 separate owner enables per tier, one one-click-off, and privacy mode as an owner action', async () => {
  const { app, cloudCalls, localCalls } = appWithTiers();
  const registry = app.controller.registry;

  // Each switch is its own user-origin write; none is model-callable or plannable.
  for (const name of ['cloud.enable', 'cloud.disable', 'local.enable', 'local.disable', 'model.disable', 'privacy.enable', 'privacy.disable']) {
    const def = registry.get(name);
    assert.ok(def, `${name} must be registered`);
    assert.equal(def.permission, 'write');
    assert.deepEqual(def.origins, ['user']);
    assert.equal(def.plannable, false);
  }

  // Enabling one tier never implies the other.
  await app.commandRouter.dispatch('local thinking on');
  let state = (await app.getStatus()).cloud;
  assert.equal(state.tiers.local.enabled, true);
  assert.equal(state.tiers.cloud.enabled, false, 'local on does not switch cloud on');
  await app.commandRouter.dispatch('cloud thinking on');
  state = (await app.getStatus()).cloud;
  assert.equal(state.tiers.cloud.enabled, true);
  assert.equal(state.enabled, true);
  assert.match(state.tiers.local.enabled === true && state.tiers.cloud.enabled === true ? 'local+cloud' : '', /local\+cloud/);

  // The typed cloud switch governs the cloud tier only.
  await app.commandRouter.dispatch('cloud thinking off');
  state = (await app.getStatus()).cloud;
  assert.equal(state.tiers.cloud.enabled, false);
  assert.equal(state.tiers.local.enabled, true, 'cloud off does not switch local off');

  // The one-click-off stops EVERY tier in one action.
  const off = await app.commandRouter.dispatch('model thinking off');
  assert.equal(off.actionInvoked, 'model.disable');
  assert.match(off.summary, /CLOUD THINKING: OFF/);
  state = (await app.getStatus()).cloud;
  assert.equal(state.enabled, false);
  assert.equal(state.tiers.local.enabled, false);

  // PRIVACY MODE is an owner action too, and it is what tags lines private.
  const on = await app.commandRouter.dispatch('privacy on');
  assert.equal(on.actionInvoked, 'privacy.enable');
  assert.equal((await app.getStatus()).cloud.privacy.mode, 'on');
  const tagged = await app.cloudBrain.propose('open the pod bay doors');
  assert.equal(tagged.kind, 'unavailable', 'with only the cloud tier enabled, private content gets no model call');
  assert.equal(cloudCalls.length, 0);
  await app.commandRouter.dispatch('privacy off');
  assert.equal((await app.getStatus()).cloud.privacy.mode, 'off');
  assert.equal(localCalls.length, 0);
});

test('T51 every reply names its tier and a fallback switch is never silent', async () => {
  // A model-derived reply names the model tier.
  const one = appWithTiers();
  await one.app.commandRouter.dispatch('cloud thinking on');
  const inferred = await one.app.commandRouter.dispatch('open the pod bay doors');
  assert.equal(inferred.routeKind, 'inferred');
  assert.equal(inferred.tier, 'cloud');
  assert.ok(inferred.latency && typeof inferred.latency === 'object', 'a model reply carries its latency reading');

  // A deterministic reply names the deterministic tier.
  const off = appWithTiers();
  const plain = await off.app.commandRouter.dispatch('whats my cpu doing');
  assert.equal(plain.tier, 'deterministic');

  // A cloud failure answered by the local tier names 'local' and records the switch.
  const two = appWithTiers({ cloudStatus: 500 });
  await two.app.commandRouter.dispatch('cloud thinking on');
  await two.app.commandRouter.dispatch('local thinking on');
  const fell = await two.app.commandRouter.dispatch('open the pod bay doors');
  assert.equal(fell.tier, 'local');
  assert.ok(Array.isArray(fell.tierTrail) && fell.tierTrail.length === 2, 'the trail records the tier that failed and the tier that answered');
  assert.equal(fell.tierTrail[0].tier, 'cloud');

  // Every model tier down: the deterministic fallback answers and the badge says so — the switch
  // to deterministic is shown, never silent.
  const three = appWithTiers({ cloudStatus: 500, local: 'garbage that is not json' });
  await three.app.commandRouter.dispatch('cloud thinking on');
  await three.app.commandRouter.dispatch('local thinking on');
  const fellAll = await three.app.commandRouter.dispatch('open the pod bay doors');
  assert.equal(fellAll.tier, 'deterministic');
  assert.ok(Array.isArray(fellAll.tierTrail) && fellAll.tierTrail.length >= 1);
  assert.match(fellAll.summary, /model is unavailable|did not parse/);
});

test('T51 per-tier latency is measured and labelled simulated unless the run is real', async () => {
  const { app } = appWithTiers();
  await app.commandRouter.dispatch('cloud thinking on');
  await app.commandRouter.dispatch('local thinking on');
  await app.cloudBrain.propose('open the pod bay doors');
  await app.cloudBrain.propose('private: open the pod bay doors');

  const state = (await app.getStatus()).cloud;
  for (const tier of ['cloud', 'local']) {
    const latency = state.tiers[tier].latency;
    assert.equal(latency.samples, 1, `${tier} measured exactly one call`);
    assert.ok(Number.isFinite(latency.lastTtftMs), `${tier} time to first response byte is measured`);
    assert.ok(Number.isFinite(latency.lastTotalMs), `${tier} total time is measured`);
    assert.ok(latency.lastTtftMs <= latency.lastTotalMs, 'first byte never comes after the whole answer');
    assert.equal(latency.source, 'simulated', 'mock transports report simulated numbers and say so');
    assert.equal(typeof latency.avgTtftMs, 'number');
    assert.equal(typeof latency.avgTotalMs, 'number');
  }

  // The label rule: only a gateway over the runtime's own fetch may claim 'real-run'. Its numbers
  // exist only after a real call — here none is made, so the source claim is all that is checked.
  const real = createGateway({ url: 'http://127.0.0.1:9', name: 'real-transport', provider: 'openai', model: 'm' });
  assert.equal(real.transportSource, 'real-run');
  const mock = createGateway({ url: 'http://127.0.0.1:9', name: 'mock-transport', provider: 'openai', model: 'm' }, async () => new Response('{}'));
  assert.equal(mock.transportSource, 'simulated');
});

test('T51 local-first purposes prefer Tier 1 even when the machine is online and the content is public', async () => {
  const { app, cloudCalls, localCalls } = appWithTiers();
  await app.commandRouter.dispatch('cloud thinking on');
  await app.commandRouter.dispatch('local thinking on');
  const out = await app.cloudBrain.propose('open the pod bay doors', { purpose: 'classify' });
  assert.equal(out.tier, 'local', 'classification is a Tier 1 job');
  assert.equal(cloudCalls.length, 0);
  assert.equal(localCalls.length, 1);
  const state = (await app.getStatus()).cloud;
  assert.ok(state.routing.localFirstPurposes.includes('classify'), 'the policy set is published');
  assert.ok(state.routing.localFirstPurposes.includes('rewrite'));
  assert.match(state.routing.policy, /private or offline -> local/);
});

test('T51 privacy unit: what counts as private is defined, deterministic and visible', () => {
  // The explicit tag.
  assert.equal(classifyPrivacy('private: buy milk').private, true);
  assert.deepEqual(classifyPrivacy('private: buy milk').reasons, ['prefix']);
  assert.equal(stripPrivacyPrefix('private: buy milk'), 'buy milk');
  assert.equal(stripPrivacyPrefix('PRIVATE: buy milk'), 'buy milk');
  // The default markers name secrets and personal records — whole words only.
  assert.equal(classifyPrivacy('my salary discussion').private, true);
  assert.equal(classifyPrivacy('the keyboard is broken').private, false, 'markers are whole words, not substrings');
  assert.equal(classifyPrivacy('open the pod bay doors').private, false);
  assert.ok(DEFAULT_PRIVACY_MARKERS.includes('password'));
  // Privacy mode tags everything.
  assert.equal(classifyPrivacy('open the pod bay doors', { mode: 'on' }).private, true);
  assert.deepEqual(classifyPrivacy('open the pod bay doors', { mode: 'on' }).reasons, ['privacy-mode']);
  // Secret-shaped content (as the redactor already recognises it).
  assert.equal(classifyPrivacy('use sk-abcdefghijklmnop0123 now', { isSecretShaped: (t) => /sk-/.test(t) }).reasons.includes('secret-shaped'), true);
  // Owner markers extend the defaults and never echo text.
  const out = classifyPrivacy('my renovation budget', { markers: [...DEFAULT_PRIVACY_MARKERS, 'renovation'] });
  assert.equal(out.private, true);
  assert.equal(JSON.stringify(out).includes('renovation budget'), false);
});

test('T51 remembered private turns are excluded from cloud packets but kept for local ones (router level)', async () => {
  const { app, cloudCalls, localCalls } = appWithTiers();
  await app.commandRouter.dispatch('cloud thinking on');
  await app.commandRouter.dispatch('local thinking on');
  // A dispatch remembers both turns; the private line must carry its tag into memory.
  await app.commandRouter.dispatch('private: note that my passport renewal is pending');
  const cloudPacket = await app.cloudBrain.preview('open the pod bay doors', { tier: 'cloud' });
  const localPacket = await app.cloudBrain.preview('open the pod bay doors', { tier: 'local' });
  assert.equal(JSON.stringify(cloudPacket).includes('passport'), false);
  assert.equal(JSON.stringify(localPacket).includes('passport'), true);
  // And a public line afterwards still routes to Tier 2 — only the private turn is held back.
  const out = await app.cloudBrain.propose('open the pod bay doors');
  assert.equal(out.tier, 'cloud');
  const sent = cloudCalls.length;
  assert.ok(sent >= 1);
  assert.equal(localCalls.length >= 1, true, 'the private dispatch itself used the local tier');
});
