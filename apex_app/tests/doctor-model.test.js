// T-52: `apex doctor model` unit tests. The probe speaks to a mock fetch, the config is written to
// a temp profile dir, and the bench runs on mock gateways. What is under test: the tool detects,
// lists, benches, writes the user-profile config and prints exact pull lines - and never downloads
// or starts anything, and never probes anything but loopback.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { probeOllama, collectModelDoctor, renderModelDoctor, OLLAMA_V1 } from '../src/system/doctor-model.js';
import { loadProviderPool, poolFilePath } from '../src/model/provider-pool.js';

function tmpProfile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-doctor-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function ollamaFetch(models, { calls = [] } = {}) {
  return async (url) => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => ({ data: models.map((id) => ({ id })) }) };
  };
}

test('T52 doctor model: the probe reads a running Ollama listing and refuses anything but loopback', async () => {
  const calls = [];
  const detection = await probeOllama({ fetchImpl: ollamaFetch(['llama3.2:3b', 'qwen2.5:1.5b'], { calls }) });
  assert.equal(detection.reachable, true);
  assert.deepEqual(detection.models, ['llama3.2:3b', 'qwen2.5:1.5b']);
  assert.equal(calls[0], `${OLLAMA_V1}/models`);

  const down = await probeOllama({ fetchImpl: async () => { throw new Error('ECONNREFUSED'); } });
  assert.equal(down.reachable, false);
  assert.equal(down.status, 'unavailable');

  const remote = await probeOllama({ fetchImpl: ollamaFetch([]), baseUrl: 'http://192.168.1.5:11434/v1' });
  assert.equal(remote.reachable, false);
  assert.equal(remote.status, 'refused-non-loopback');
});

test('T52 doctor model: a dry run writes nothing but shows the exact pull lines and additions', async (t) => {
  const profileDir = tmpProfile(t);
  const report = await collectModelDoctor({
    profileDir,
    fetchImpl: ollamaFetch(['llama3.2:3b']),
    now: () => new Date('2026-11-19T10:00:00Z'),
    write: false,
    fsImpl: fs,
  });
  assert.equal(report.ollama.reachable, true);
  assert.deepEqual(report.ollama.models, ['llama3.2:3b']);
  // llama3.2:3b is installed, so only the classification model is suggested - as an exact line.
  assert.deepEqual(report.pull, ['ollama pull qwen2.5:1.5b']);
  assert.equal(report.written, false);
  assert.equal(fs.existsSync(poolFilePath(profileDir)), false);
  assert.deepEqual(report.pool.additions.map((x) => x.name), ['ollama-llama3.2-3b']);
  const text = renderModelDoctor(report);
  assert.match(text, /OLLAMA REACHABLE/);
  assert.match(text, /ollama pull qwen2\.5:1\.5b/);
  assert.match(text, /No model was downloaded and nothing was started/);
});

test('T52 doctor model: with --write the pool config lands under the user profile and keeps existing entries', async (t) => {
  const profileDir = tmpProfile(t);
  // An owner-configured cloud provider already exists and must survive the merge untouched.
  fs.writeFileSync(poolFilePath(profileDir), JSON.stringify({
    schema: 'apex.model.providers/1',
    providers: [{
      name: 'free-api', tier: 'cloud', trust: 'cloud', baseUrl: 'https://api.example.com/v1',
      keyEnv: 'FREE_KEY', model: 'free-model', rpmLimit: 30, dailyLimit: 500,
      capabilities: { json: true, stream: false }, priority: 5,
    }],
  }, null, 2), 'utf8');
  const report = await collectModelDoctor({
    profileDir,
    fetchImpl: ollamaFetch(['llama3.2:3b', 'qwen2.5:1.5b']),
    write: true,
    fsImpl: fs,
  });
  assert.equal(report.written, true);
  assert.equal(report.writtenFile, poolFilePath(profileDir));
  const pool = loadProviderPool(profileDir);
  assert.deepEqual(pool.providers.map((p) => p.name).sort(), ['free-api', 'ollama-llama3.2-3b', 'ollama-qwen2.5-1.5b']);
  const cloud = pool.providers.find((p) => p.name === 'free-api');
  assert.equal(cloud.keyEnv, 'FREE_KEY');
  const local = pool.providers.find((p) => p.name === 'ollama-llama3.2-3b');
  assert.equal(local.tier, 'local');
  assert.equal(local.trust, 'local');
  assert.equal(local.keyEnv, null);
  // With both suggested models installed, no pulls are suggested.
  assert.deepEqual(report.pull, []);
});

test('T52 doctor model: the bench runs over the merged providers and is labelled simulated for mocks', async (t) => {
  const profileDir = tmpProfile(t);
  const report = await collectModelDoctor({
    profileDir,
    fetchImpl: ollamaFetch(['llama3.2:3b']),
    write: true,
    fsImpl: fs,
    gatewayFactory: (p) => ({
      transportSource: 'simulated',
      isConfigured: () => true,
      complete: async () => ({
        ok: true, text: '{"ok":true}', usage: { completion_tokens: 15 }, ttftMs: 90, latencyMs: 700,
      }),
    }),
    now: () => new Date('2026-11-19T10:00:00Z'),
  });
  assert.equal(report.bench.source, 'simulated');
  assert.ok(report.bench.ranked.includes('ollama-llama3.2-3b'));
  assert.equal(report.bench.results.find((r) => r.name === 'ollama-llama3.2-3b').ttftMs, 90);
  const text = renderModelDoctor(report);
  assert.match(text, /bench:/);
  assert.match(text, /simulated/);
});

test('T52 doctor model: with Ollama not running the report still writes the pool as-is and says nothing was started', async (t) => {
  const profileDir = tmpProfile(t);
  const report = await collectModelDoctor({
    profileDir,
    fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
    write: true,
    fsImpl: fs,
  });
  assert.equal(report.ollama.reachable, false);
  assert.deepEqual(report.pull, ['ollama pull llama3.2:3b', 'ollama pull qwen2.5:1.5b']);
  assert.equal(report.written, false);
  assert.match(report.note, /No model was downloaded/);
});
