// T-51 Phase 1 — "THE BRAIN" tests. A mock transport stands in for the model on every test; no real
// key exists in CI and no test contacts a real endpoint. What is under test is the trust boundary:
//
//   * provider OFF by default; the deterministic replies stay byte-identical when it is off;
//   * model output validates against the existing apex.intent/1 schema or is discarded whole;
//   * the model can never run input.* or any write (proposal-only), and never grants itself anything;
//   * the context firewall (redaction + path stripping + preview + hash-only call ledger);
//   * the safety rails (daily call/token/cost caps, circuit breaker, Lockdown);
//   * held-out corpus phrases on top of the frozen corpus (tests/corpus/ is READ ONLY here);
//   * the second-opinion first cut, labelled observed/inferred;
//   * key material never reaches state, logs, or the call ledger.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createGateway } from '../src/model/gateway.js';
import {
  CloudBrain, buildCloudPacket, scrubForPacket, validateModelProposal, resolveModelKey,
} from '../src/model/cloud-brain.js';

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'apex-t51-cloud-')); }

function mockTransport(answerOrFn, { status = 200, usage = { prompt_tokens: 120, completion_tokens: 30 } } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), headers: init?.headers ?? {}, body: init?.body ? JSON.parse(init.body) : null });
    if (status !== 200) return new Response(JSON.stringify({ error: 'nope' }), { status });
    const answer = typeof answerOrFn === 'function' ? answerOrFn(calls.length) : answerOrFn;
    const content = typeof answer === 'string' ? answer : JSON.stringify(answer);
    return new Response(JSON.stringify({
      choices: [{ message: { role: 'assistant', content } }],
      usage,
    }), { status: 200 });
  };
  return { calls, fetchImpl };
}

function appWithTransport(answerOrFn, opts = {}) {
  const dataDir = tempDir();
  const transport = mockTransport(answerOrFn, opts);
  const gateway = createGateway({ url: 'http://127.0.0.1:9', name: 'mock-model', provider: 'openai', model: 'mock-1', allowRemote: false }, transport.fetchImpl);
  // T-51 amendment: a test may pin BOTH tiers — `opts.local` is the Tier 1 (local) mock answer.
  const localTransport = opts.local ? mockTransport(opts.local, opts.localOpts ?? {}) : null;
  const localGateway = localTransport
    ? createGateway({ url: 'http://127.0.0.1:9', name: 'mock-local', provider: 'openai', model: 'mock-local-1', allowRemote: false }, localTransport.fetchImpl)
    : null;
  const app = createApp({ dataDir, gateway, localGateway, filesystemRoot: null, ...(opts.app ?? {}) });
  return { app, dataDir, transport, localTransport };
}

const READ_PROPOSAL = {
  schema: 'apex.intent/1', capabilityId: 'app.status', slots: {},
  rationale: 'the phrase asks what the machine is', confidence: 0.9,
};

test('T51 provider is OFF by default: deterministic replies unchanged and the transport is never called', async () => {
  const { app, transport } = appWithTransport(READ_PROPOSAL);
  assert.equal((await app.getStatus()).cloud.enabled, false);

  const off1 = await app.commandRouter.dispatch('open the pod bay doors');
  const off2 = await app.commandRouter.dispatch('whats my cpu doing');
  assert.equal(off1.routeKind, 'unsupported');
  assert.match(off1.summary, /Unsupported command/);
  assert.equal(off2.routeKind, 'command_bar');
  assert.equal(transport.calls.length, 0);

  // The same two lines with CLOUD THINKING on and a working mock: the deterministic one must NOT
  // change (the model is only consulted where the deterministic tiers decline).
  await app.commandRouter.dispatch('cloud thinking on');
  const on2 = await app.commandRouter.dispatch('whats my cpu doing');
  assert.equal(on2.routeKind, 'command_bar');
  assert.equal(on2.actionInvoked, off2.actionInvoked);
  // Live numbers (CPU%, PIDs) drift between two readings; the wording must not.
  const mask = (t) => String(t ?? '').replace(/\d+(?:\.\d+)?/g, '#');
  assert.equal(mask(on2.summary), mask(off2.summary));
  const on1 = await app.commandRouter.dispatch('open the pod bay doors');
  assert.equal(on1.routeKind, 'inferred');
  // Only the free-form line reached the model.
  assert.equal(transport.calls.length, 1);
});

test('T51 enabling is an owner action through the ECP: cloud.enable/cloud.disable are user-origin writes', async () => {
  const { app, transport } = appWithTransport(READ_PROPOSAL);
  const def = app.controller.registry.get('cloud.enable');
  assert.ok(def, 'cloud.enable must be registered');
  assert.equal(def.permission, 'write');
  assert.deepEqual(def.origins, ['user']);
  assert.equal(app.controller.registry.get('cloud.disable').origins.includes('model'), false);

  const on = await app.commandRouter.dispatch('cloud thinking on');
  assert.equal(on.routeKind, 'cloud');
  assert.equal(on.verified, true);
  assert.equal(on.actionInvoked, 'cloud.enable');
  assert.match(on.summary, /CLOUD THINKING: ON/);
  assert.equal((await app.getStatus()).cloud.enabled, true);

  const off = await app.commandRouter.dispatch('cloud thinking off');
  assert.equal(off.verified, true);
  assert.equal(off.actionInvoked, 'cloud.disable');
  assert.match(off.summary, /CLOUD THINKING: OFF/);
  assert.equal((await app.getStatus()).cloud.enabled, false);
  assert.equal(transport.calls.length, 0);
});

test('T51 model output is proposal-only: a validated intent runs as an ECP read with origin model and is labelled inferred', async () => {
  const { app, transport } = appWithTransport(READ_PROPOSAL);
  const runCalls = [];
  const original = app.controller.runAction.bind(app.controller);
  app.controller.runAction = (name, input, origin, opId) => {
    runCalls.push({ name, origin });
    return original(name, input, origin, opId);
  };
  await app.commandRouter.dispatch('cloud thinking on');
  runCalls.length = 0; // the enable action is a dispatch too; only model-origin calls count here
  const r = await app.commandRouter.dispatch('open the pod bay doors');
  assert.equal(r.routeKind, 'inferred');
  assert.equal(r.actionInvoked, 'app.status');
  assert.match(r.summary, /\(inferred\)/);
  assert.match(r.detail, /Model-derived intent, labelled inferred/);
  assert.match(r.detail, /Rationale: the phrase asks what the machine is/);
  assert.equal(r.verified, true);
  assert.equal(runCalls.length, 1);
  assert.equal(runCalls[0].origin, 'model', 'the model path must dispatch with origin model, never user');
  assert.equal(transport.calls.length, 1);
});

test('T51 schema validation rejects anything off the apex.intent/1 shape, whole', async () => {
  const bad = [
    'this is not json at all',
    { schema: 'nope/9', capabilityId: 'app.status', slots: {}, rationale: 'x', confidence: 0.5 },
    { schema: 'apex.intent/1', capabilityId: 42, slots: {}, rationale: 'x', confidence: 0.5 },
    { schema: 'apex.intent/1', capabilityId: 'not.a.capability', slots: {}, rationale: 'x', confidence: 0.5 },
    { schema: 'apex.intent/1', capabilityId: 'app.status', slots: {}, rationale: 'x', confidence: 2 },
    { schema: 'apex.intent/1', capabilityId: 'app.status', slots: {}, rationale: 'x', confidence: 0.5, EVIL: 'extra' },
    { schema: 'apex.intent/1', capabilityId: 'app.status', slots: { nested: { a: 1 } }, rationale: 'x', confidence: 0.5 },
  ];
  for (const answer of bad) {
    const { app, transport } = appWithTransport(answer);
    const runCalls = [];
    const original = app.controller.runAction.bind(app.controller);
    app.controller.runAction = (name, input, origin, opId) => { runCalls.push({ name, origin }); return original(name, input, origin, opId); };
    await app.commandRouter.dispatch('cloud thinking on');
    runCalls.length = 0;
    const r = await app.commandRouter.dispatch('make me a sandwich');
    assert.equal(r.verified, false, JSON.stringify(answer));
    assert.match(r.summary, /Nothing was run/);
    assert.equal(runCalls.length, 0, `nothing may run for ${JSON.stringify(answer)}`);
    assert.ok(transport.calls.length >= 1);
  }
});

test('T51 the model can never call input.* or any write: named writes are proposals the owner runs', async () => {
  const { app, transport } = appWithTransport({
    schema: 'apex.intent/1', capabilityId: 'input.type',
    slots: { appName: 'notepad.exe', text: 'hello there' }, rationale: 'the phrase asks to type', confidence: 0.95,
  });
  const runCalls = [];
  const original = app.controller.runAction.bind(app.controller);
  app.controller.runAction = (name, input, origin, opId) => { runCalls.push({ name, origin }); return original(name, input, origin, opId); };
  await app.commandRouter.dispatch('cloud thinking on');
  runCalls.length = 0;
  const r = await app.commandRouter.dispatch('send this sentence into the open editor window');
  assert.equal(r.routeKind, 'inferred');
  assert.equal(r.actionInvoked, null, 'a write proposal is never dispatched');
  assert.match(r.summary, /Inferred proposal \(not run\): input\.type/);
  assert.match(r.summary, /only you can authorize/);
  assert.equal(runCalls.length, 0, 'input.type must never reach runAction from the model path');
  assert.equal((await app.getStatus()).guardedInput?.hasApproval ?? false, false);
  assert.equal(transport.calls.length, 1);
});

test('T51 context firewall: secrets and paths are stripped from the packet; the owner can preview it; the ledger stores hashes only', async () => {
  // T-51 amendment: this phrase is PRIVATE twice over (it names a password and carries
  // secret-shaped content), so the router keeps it off the cloud tier entirely — Tier 1 then 0.
  // The firewall assertions below therefore run through the LOCAL tier, and the cloud mock must
  // see zero calls: private content must never be routed to Tier 2.
  const { app, dataDir, transport, localTransport } = appWithTransport(READ_PROPOSAL, { local: READ_PROPOSAL });
  await app.commandRouter.dispatch('cloud thinking on');
  await app.commandRouter.dispatch('local thinking on');
  const phrase = 'make me a sandwich at /home/user/secret-plan.txt with password=hunter2 and sk-abcd1234efghijklmnop';
  const brain = app.cloudBrain;

  const packet = brain.preview(phrase);
  assert.equal(packet.schema, 'apex.cloud.packet/1');
  assert.equal(packet.phrase.includes('hunter2'), false, 'secrets must be redacted');
  assert.equal(packet.phrase.includes('sk-abcd1234efghijklmnop'), false);
  assert.equal(packet.phrase.includes('/home/user/secret-plan.txt'), false, 'paths must be stripped by default');
  assert.match(packet.phrase, /\[redacted-secret\]/);
  assert.match(packet.phrase, /\[path\]/);
  // The per-call owner allowance keeps paths but still redacts secrets.
  const allowed = brain.preview(phrase, { allowPaths: true });
  assert.match(allowed.phrase, /\/home\/user\/secret-plan\.txt/);
  assert.equal(allowed.phrase.includes('hunter2'), false);

  // The propose path is where the packet is built and sent; drive it directly (the router's own
  // fuzzy tiers legitimately claim some long phrases before the model is ever consulted).
  const outcome = await brain.propose(phrase);
  assert.equal(outcome.tier, 'local', 'private content routes to the local tier');
  assert.equal(transport.calls.length, 0, 'private content must never be routed to Tier 2');
  const sent = localTransport.calls.at(-1).body;
  const sentText = JSON.stringify(sent);
  assert.equal(sentText.includes('hunter2'), false);
  assert.equal(sentText.includes('sk-abcd1234efghijklmnop'), false);
  assert.equal(sentText.includes('/home/user/secret-plan.txt'), false);

  const ledgerPath = path.join(dataDir, 'cloud-call-hash.jsonl');
  const rows = fs.readFileSync(ledgerPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(rows.length >= 1);
  assert.equal(rows.length, transport.calls.length + localTransport.calls.length, 'every sent call logs exactly one hash row');
  for (const row of rows) {
    assert.match(row.sha256, /^[0-9a-f]{64}$/);
    assert.ok(!('phrase' in row) && !('prompt' in row), 'the ledger must not carry content');
    assert.ok(!('key' in row) && !('authorization' in row));
    const text = JSON.stringify(row);
    assert.equal(text.includes('hunter2'), false);
    assert.equal(text.includes('secret-plan'), false);
  }
});

test('T51 safety rails: per-day call, token and cost caps stop the model honestly', async () => {
  const answer = READ_PROPOSAL;
  const { app, transport } = appWithTransport(answer);
  const brain = app.cloudBrain;
  brain.caps.maxCallsPerDay = 2;
  brain.caps.maxTokensPerDay = 100_000;
  await app.commandRouter.dispatch('cloud thinking on');

  const r1 = await app.commandRouter.dispatch('open the pod bay doors');
  const r2 = await app.commandRouter.dispatch('draft a resignation letter');
  assert.equal(r1.routeKind, 'inferred');
  assert.equal(r2.routeKind, 'inferred');
  const r3 = await app.commandRouter.dispatch('summarize this document');
  assert.match(r3.summary, /model is unavailable right now \(budget\)/);
  assert.match(r3.summary, /Nothing was run/);
  assert.equal(transport.calls.length, 2, 'the third call must not reach the transport');

  // The token cap binds the same way. Each call reports 120 + 30 tokens; with a 150-token cap the
  // first call fits and the second is refused before it is sent.
  brain.caps.maxCallsPerDay = 100;
  brain.caps.maxTokensPerDay = 150;
  brain.budget.promptTokens = 0;
  brain.budget.completionTokens = 0;
  brain.budget.calls = 0;
  const t1 = await app.commandRouter.dispatch('open the pod bay doors');
  const t2 = await app.commandRouter.dispatch('draft a resignation letter');
  assert.equal(t1.routeKind, 'inferred');
  assert.match(t2.summary, /model is unavailable right now \(budget\)/);

  // The cost cap binds when a price is configured; cost is unknown (null) when it is not.
  brain.caps.maxTokensPerDay = 100_000;
  brain.caps.maxCostUsdPerDay = 0.01;
  brain.caps.pricePerMTokIn = 1000; // $1000 / Mtok -> 120 tokens = $0.12 per call
  brain.budget.calls = 0; brain.budget.costUsd = 0;
  const c1 = await app.commandRouter.dispatch('open the pod bay doors');
  const c2 = await app.commandRouter.dispatch('draft a resignation letter');
  assert.equal(c1.routeKind, 'inferred');
  assert.match(c2.summary, /model is unavailable right now \(budget\)/);
  assert.equal((await app.getStatus()).cloud.budget.costUsd > 0.01, true);
});

test('T51 circuit breaker: repeated transport failures pause the link; only safe retries happen', async () => {
  const { app, transport } = appWithTransport(READ_PROPOSAL, { status: 500 });
  const brain = app.cloudBrain;
  brain.breakerThreshold = 3;
  brain.breakerCooldownMs = 60_000;
  await app.commandRouter.dispatch('cloud thinking on');

  const r1 = await app.commandRouter.dispatch('open the pod bay doors');
  const r2 = await app.commandRouter.dispatch('draft a resignation letter');
  const r3 = await app.commandRouter.dispatch('summarize this document');
  for (const r of [r1, r2, r3]) assert.match(r.summary, /model is unavailable right now \(transport\)/);
  // HTTP 500 is not RETRYABLE, so exactly one transport call per proposal (no blind retries).
  assert.equal(transport.calls.length, 3);

  const r4 = await app.commandRouter.dispatch('open the pod bay doors');
  assert.match(r4.summary, /unavailable right now \(breaker\)/);
  assert.equal(transport.calls.length, 3, 'an open breaker must not call the transport');
  assert.equal((await app.getStatus()).cloud.breakerOpen, true);
});

test('T51 Lockdown blocks all model calls', async () => {
  const { app, transport } = appWithTransport(READ_PROPOSAL);
  await app.commandRouter.dispatch('cloud thinking on');
  const lockdown = await app.commandRouter.dispatch('lockdown because safety drill');
  assert.equal(lockdown.verified, true, 'the fixture must engage the latch');
  assert.equal(app.ecp.killSwitchStatus().active, true);

  const r = await app.commandRouter.dispatch('open the pod bay doors');
  assert.match(r.summary, /Lockdown/);
  assert.equal(transport.calls.length, 0, 'Lockdown must block the call before the transport');

  const release = await app.controller.runAction('safety.release', { reason: 'drill over' }, 'user', 't51-release');
  assert.equal(app.ecp.killSwitchStatus().active, false, 'the release must clear the latch');
  assert.match(release.summary ?? '', /cleared/);
  const after = await app.commandRouter.dispatch('open the pod bay doors');
  assert.equal(after.routeKind, 'inferred');
  assert.equal(transport.calls.length, 1);
});

test('T51 held-out corpus (frozen, read-only): deterministic replies stay identical with the model on; only undecidable phrases move to the model path', async () => {
  const corpusPath = path.join(process.cwd(), 'tests', 'corpus', 'heldout.json');
  const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
  const phrases = corpus.phrases;
  assert.ok(Array.isArray(phrases) && phrases.length >= 40, 'the held-out corpus must actually be present');
  // Machine readings drift between two runs (PIDs, CPU%, uptimes). The replies are compared with
  // numeric values masked: wording and structure must match exactly, live numbers may not.
  const mask = (text) => String(text ?? '').replace(/\d+(?:\.\d+)?/g, '#');

  const passA = appWithTransport(READ_PROPOSAL); // model OFF (the default)
  const baseline = new Map();
  for (const entry of phrases) baseline.set(entry.utterance, await passA.app.commandRouter.dispatch(entry.utterance));
  assert.equal(passA.transport.calls.length, 0, 'the off pass must not call the transport at all');

  const passB = appWithTransport(READ_PROPOSAL);
  await passB.app.commandRouter.dispatch('cloud thinking on');
  const changed = [];
  let executed = 0;
  for (const entry of phrases) {
    const before = baseline.get(entry.utterance);
    const after = await passB.app.commandRouter.dispatch(entry.utterance);
    // The model fallback may only engage where the deterministic tiers declined: an unsupported
    // refusal, or a confident needs-model reply. Anything the deterministic layer answered must be
    // byte-identical (with live numbers masked).
    const mayChange = before.routeKind === 'unsupported'
      || before.understanding?.intent === 'needs-model';
    if (!mayChange) {
      assert.equal(after.routeKind, before.routeKind, `${entry.utterance} route kind must not change`);
      assert.equal(after.actionInvoked, before.actionInvoked, `${entry.utterance} capability must not change`);
      assert.equal(after.verified, before.verified);
      assert.equal(mask(after.summary), mask(before.summary), `${entry.utterance} reply wording must be identical with the model on`);
      continue;
    }
    if (mask(after.summary) !== mask(before.summary) || after.routeKind !== before.routeKind) {
      changed.push(entry.utterance);
      assert.ok(['inferred', 'clarify', 'vision'].includes(after.routeKind),
        `${entry.utterance} changed to unexpected route kind ${after.routeKind}`);
      if (/unavailable right now/.test(after.summary)) {
        // The honest fallback (a corpus phrase latches the real Lockdown mid-run; the model is then
        // blocked by design and the reply says so). No call may have been made for it.
        assert.equal(after.verified, false);
      } else {
        executed += 1;
      }
    }
  }
  // The model path is exercised by the corpus itself, and every changed phrase is one the
  // deterministic tiers could not decide. The transport is called exactly for the phrases where the
  // model actually answered; the honestly-blocked ones must not have reached it.
  assert.ok(executed > 0, 'some held-out phrases should reach the model path');
  assert.equal(passB.transport.calls.length, executed,
    `the transport must be called exactly for the phrases the model answered (calls ${passB.transport.calls.length}, executed ${executed})`);
});

test('T51 VISION first cut: second opinion shows recorded facts (observed) next to model viewpoints (inferred)', async () => {
  const { app, transport } = appWithTransport({
    viewpoints: [
      { viewpoint: 'The dirty tree is one edited fixture file.', rationale: 'The diff is a single line.', confidence: 0.7 },
      { viewpoint: 'Read the diff before deciding.', rationale: 'The diff is the evidence.', confidence: 0.6 },
    ],
  });
  const off = await app.commandRouter.dispatch('second opinion: should I worry about the dirty repo?');
  assert.equal(off.routeKind, 'vision');
  assert.match(off.summary, /Second opinions need CLOUD THINKING, and it is off/);
  assert.match(off.summary, /Recorded facts \(observed\)/);
  assert.equal(transport.calls.length, 0);

  await app.commandRouter.dispatch('cloud thinking on');
  const on = await app.commandRouter.dispatch('second opinion: should I worry about the dirty repo?');
  assert.equal(on.routeKind, 'vision');
  assert.match(on.summary, /Recorded facts \(observed\): Lockdown: /);
  assert.match(on.summary, /Viewpoints \(inferred, model/);
  assert.match(on.summary, /1\) The dirty tree is one edited fixture file\./);
  assert.match(on.summary, /2\) Read the diff before deciding\./);
  assert.ok(Array.isArray(on.result.viewpoints));
  assert.ok(on.result.viewpoints.every((v) => v.label === 'inferred'));
  assert.equal(transport.calls.length, 1);
});

test('T51 the API key never reaches state, the call ledger, or any log; it travels only as the Authorization header', async () => {
  const secretKey = 'sk-t51-super-secret-key-000111222';
  const previous = process.env.APEX_MODEL_API_KEY;
  process.env.APEX_MODEL_API_KEY = secretKey;
  try {
    const { app, dataDir, transport } = appWithTransport(READ_PROPOSAL);
    await app.commandRouter.dispatch('cloud thinking on');
    await app.commandRouter.dispatch('open the pod bay doors');

    const status = JSON.stringify(await app.getStatus());
    assert.equal(status.includes(secretKey), false, 'state must never carry key material');
    assert.equal((await app.getStatus()).cloud.keySource, 'env');

    // The key exists exactly where it must: the Authorization header of the model request.
    assert.equal(transport.calls.at(-1).headers.authorization, `Bearer ${secretKey}`);

    const dirListing = fs.readdirSync(dataDir);
    for (const file of dirListing) {
      const text = fs.readFileSync(path.join(dataDir, file), 'utf8');
      assert.equal(text.includes(secretKey), false, `${file} must not carry key material`);
    }
  } finally {
    if (previous === undefined) delete process.env.APEX_MODEL_API_KEY;
    else process.env.APEX_MODEL_API_KEY = previous;
  }
});

test('T51 unit: validateModelProposal, packet builder and key resolution enforce their contracts directly', () => {
  const lookup = (name) => (name === 'app.status' ? { name } : null);
  assert.equal(validateModelProposal(READ_PROPOSAL, lookup).ok, true);
  assert.equal(validateModelProposal({ ...READ_PROPOSAL, confidence: -1 }, lookup).ok, false);
  assert.equal(validateModelProposal({ ...READ_PROPOSAL, rationale: '' }, lookup).ok, false);
  assert.equal(validateModelProposal({ ...READ_PROPOSAL, capabilityId: 'ghost' }, lookup).ok, false);
  assert.equal(validateModelProposal('nope', lookup).ok, false);
  assert.equal(validateModelProposal([READ_PROPOSAL], lookup).ok, false);

  const packet = buildCloudPacket({
    phrase: 'look at /etc/passwd and use password=hunter2',
    turns: [{ role: 'owner', text: 'my file /home/x/y.txt is broken' }],
    capabilities: [{ name: 'app.status', title: 'Status', permission: 'read' }],
  });
  assert.equal(packet.phrase.includes('/etc/passwd'), false);
  assert.equal(JSON.stringify(packet.recentTurns).includes('/home/x/y.txt'), false);
  assert.equal(JSON.stringify(packet).includes('hunter2'), false);
  assert.equal(scrubForPacket('password=hunter2'), '[redacted-secret]');
  assert.equal(scrubForPacket('use sk-abcd1234efghijklmnop now'), 'use [redacted-secret] now');

  // Key resolution: env first, credman only on Windows, and never anything else.
  assert.equal(resolveModelKey({ env: { APEX_MODEL_API_KEY: 'k' }, platform: 'linux' }).source, 'env');
  assert.equal(resolveModelKey({ env: {}, platform: 'linux' }).key, null);
  const seen = [];
  const cred = resolveModelKey({ env: {}, platform: 'win32', readCredential: (t) => { seen.push(t); return 'cred-key'; } });
  assert.equal(cred.source, 'windows-credential-manager');
  assert.deepEqual(seen, ['apex/model-api-key']);
  assert.equal(resolveModelKey({ env: {}, platform: 'win32', readCredential: () => null }).key, null);
});
