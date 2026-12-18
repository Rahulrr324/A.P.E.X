// T-52: `apex model bench` unit tests. Mock transports stand in for every provider; numbers are
// labelled simulated and no test contacts a real endpoint. The score formula and the ranking are
// pinned here so the label on a real run can never change the arithmetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { benchProvider, runBench, loadBench, renderBench, BENCH_SCHEMA } from '../src/model/bench.js';

function mockGateway({ ttftMs = 100, latencyMs = 1000, completionTokens = 20, text = '{"ok":true,"n":1}', throws = false, transportSource = 'simulated', isConfigured = true, calls = [] } = {}) {
  return {
    transportSource,
    isConfigured: () => isConfigured,
    complete: async (args) => {
      calls.push(args.requestId);
      if (throws) throw new Error('ECONNREFUSED');
      return {
        ok: true,
        text,
        usage: { prompt_tokens: 30, completion_tokens: completionTokens },
        ttftMs,
        latencyMs,
      };
    },
  };
}

test('T52 bench: a provider is measured - ttft, tokens per second, json validity - and labelled simulated', async () => {
  const result = await benchProvider(
    { name: 'p1', tier: 'local', model: 'm1', gateway: mockGateway({ ttftMs: 100, latencyMs: 1000, completionTokens: 20 }) },
    { samples: 3, jsonAttempts: 2 },
  );
  assert.equal(result.name, 'p1');
  assert.equal(result.ttftMs, 100);
  assert.equal(result.tokensPerSec, 20);
  assert.equal(result.jsonValidity, 1);
  assert.equal(result.source, 'simulated');
  // score = 0.35*(1 - 100/2000) + 0.35*(20/50) + 0.30*1 = 0.3325 + 0.14 + 0.30 = 0.7725 -> 0.773
  assert.equal(result.score, 0.773);
  assert.equal(result.ok, true);
});

test('T52 bench: the label is real-run only when the transport is real', async () => {
  const result = await benchProvider(
    { name: 'p1', tier: 'cloud', model: 'm1', gateway: mockGateway({ transportSource: 'real-run' }) },
    { samples: 1, jsonAttempts: 1 },
  );
  assert.equal(result.source, 'real-run');
});

test('T52 bench: an unconfigured or failing provider scores 0 and reads unavailable - never estimated', async () => {
  const dead = await benchProvider(
    { name: 'dead', tier: 'local', model: 'm', gateway: mockGateway({ isConfigured: false }) },
    { samples: 2, jsonAttempts: 1 },
  );
  assert.equal(dead.score, 0);
  assert.equal(dead.ok, false);
  assert.equal(dead.reason, 'not-configured');
  assert.equal(dead.ttftMs, null);
  assert.equal(dead.tokensPerSec, null);
  assert.equal(dead.jsonValidity, null);

  const broken = await benchProvider(
    { name: 'broken', tier: 'local', model: 'm', gateway: mockGateway({ throws: true }) },
    { samples: 2, jsonAttempts: 1 },
  );
  assert.equal(broken.score, 0);
  assert.equal(broken.ok, false);
  assert.equal(broken.ttftMs, null);
});

test('T52 bench: json validity is measured as a ratio, not assumed', async () => {
  let n = 0;
  const gateway = {
    transportSource: 'simulated',
    isConfigured: () => true,
    complete: async () => {
      n += 1;
      // The json probes are the last `jsonAttempts` calls; answer one valid, one invalid.
      const text = n <= 2 ? '{"ok":true}' : (n === 3 ? '{"ok":true}' : 'not json at all');
      return { ok: true, text, usage: { completion_tokens: 10 }, ttftMs: 50, latencyMs: 500 };
    },
  };
  const result = await benchProvider({ name: 'p', tier: 'local', model: 'm', gateway }, { samples: 2, jsonAttempts: 2 });
  assert.equal(result.jsonValidity, 0.5);
});

test('T52 bench: results are ranked by measured score and saved under the user profile, never the repo', async (t) => {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-bench-'));
  t.after(() => fs.rmSync(profileDir, { recursive: true, force: true }));
  const doc = await runBench({
    providers: [
      { name: 'slow', tier: 'cloud', model: 's', gateway: mockGateway({ ttftMs: 1500, latencyMs: 4000, completionTokens: 20 }) },
      { name: 'fast', tier: 'local', model: 'f', gateway: mockGateway({ ttftMs: 80, latencyMs: 800, completionTokens: 24 }) },
    ],
    samples: 2,
    jsonAttempts: 1,
    profileDir,
    now: () => new Date('2026-11-19T10:00:00Z'),
  });
  assert.equal(doc.schema, BENCH_SCHEMA);
  assert.deepEqual(doc.ranked, ['fast', 'slow']);
  assert.equal(doc.source, 'simulated');
  assert.equal(doc.file, path.join(profileDir, 'model-bench.json'));
  assert.equal(doc.runAt, '2026-11-19T10:00:00.000Z');
  // The saved file is under the profile dir and loads back with the same ranking.
  const loaded = loadBench(profileDir);
  assert.deepEqual(loaded.ranked, ['fast', 'slow']);
  const text = renderBench(doc);
  assert.match(text, /#1 fast \(local, f, simulated\)/);
  assert.match(text, /model bench  simulated/);
});

test('T52 bench: a run over mixed transports says so instead of claiming real', async (t) => {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-bench-'));
  t.after(() => fs.rmSync(profileDir, { recursive: true, force: true }));
  const doc = await runBench({
    providers: [
      { name: 'a', tier: 'local', model: 'm', gateway: mockGateway({}) },
      { name: 'b', tier: 'cloud', model: 'm', gateway: mockGateway({ transportSource: 'real-run' }) },
    ],
    samples: 1,
    jsonAttempts: 1,
    profileDir,
  });
  assert.equal(doc.source, 'mixed');
});
