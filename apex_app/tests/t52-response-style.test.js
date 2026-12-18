// T-52: response-style tests - streaming transport and chunk delivery.
//
// What is under test: the gateway's SSE streaming path (real deltas in order, real time to first
// token), the fallback for providers that do not stream (a finished answer replayed as chunks
// labelled simulated - never presented as live generation), and the brain's onChunk plumbing that
// carries those chunks through the proposal pipeline. Mock transports only; no test contacts a
// real endpoint.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ModelGateway, OpenAICompatibleBackend, createGateway } from '../src/model/gateway.js';
import { StreamChunkType, chunksFromResult } from '../src/model/streaming.js';
import { CloudBrain } from '../src/model/cloud-brain.js';

const PROPOSAL = {
  schema: 'apex.intent/1', capabilityId: 'app.status', slots: {},
  rationale: 'the phrase asks what the machine is', confidence: 0.9,
};

function sseFetch(events, { calls = [] } = {}) {
  return async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const encoder = new TextEncoder();
    let i = 0;
    const reader = {
      async read() {
        if (i >= events.length) return { done: true, value: undefined };
        const chunk = encoder.encode(events[i]);
        i += 1;
        return { done: false, value: chunk };
      },
    };
    return { ok: true, status: 200, body: { getReader: () => reader } };
  };
}

test('T52 streaming: SSE deltas arrive in order through onChunk and the time to first token is measured', async () => {
  const calls = [];
  const fetchImpl = sseFetch([
    'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":" there"}}]}\n\n',
    'data: [DONE]\n\n',
  ], { calls });
  const backend = new OpenAICompatibleBackend({ baseUrl: 'http://127.0.0.1:8080', model: 'm', fetchImpl });
  const gateway = new ModelGateway({ backend, timeoutMs: 5000, transportSource: 'simulated' });
  const seen = [];
  const result = await gateway.stream({ system: 'sys', prompt: 'hi' }, (chunk) => seen.push(chunk));
  assert.equal(result.ok, true);
  assert.equal(result.text, 'Hello there');
  assert.equal(result.streamed, true);
  assert.equal(Number.isFinite(result.ttftMs), true);
  assert.deepEqual(seen.map((c) => c.type), [StreamChunkType.TEXT, StreamChunkType.TEXT, StreamChunkType.TEXT]);
  assert.deepEqual(seen.map((c) => c.text), ['Hel', 'lo', ' there']);
  // The request asked for a streamed completion.
  assert.equal(calls[0].body.stream, true);
});

test('T52 streaming: a provider without streaming gets its finished answer replayed as chunks labelled simulated', async () => {
  // A backend with no streamComplete() - the Ollama native shape and every mock transport.
  const gateway = new ModelGateway({
    backend: {
      name: 'plain', provider: 'openai', configured: true,
      describe: () => ({}),
      complete: async () => ({
        ok: true, text: 'finished answer', backend: 'plain', provider: 'openai', model: 'm',
        usage: { prompt_tokens: 5, completion_tokens: 3 }, ttftMs: 20, latencyMs: 60,
      }),
    },
    timeoutMs: 5000,
    transportSource: 'simulated',
  });
  const seen = [];
  const result = await gateway.stream({ system: 's', prompt: 'p' }, (chunk) => seen.push(chunk));
  assert.equal(result.ok, true);
  assert.equal(result.streamed, false);
  assert.equal(result.text, 'finished answer');
  assert.ok(seen.length > 0);
  for (const chunk of seen) {
    // A replayed answer never claims to be live generation.
    assert.equal(chunk.simulated, true);
  }
});

test('T52 streaming: chunksFromResult adapts a finished result into the same chunk vocabulary', async () => {
  const chunks = [];
  for await (const chunk of chunksFromResult({ ok: true, text: 'a short answer', usage: { completion_tokens: 2 } })) chunks.push(chunk);
  assert.ok(chunks.some((c) => c.type === StreamChunkType.TEXT));
  assert.ok(chunks.every((c) => c.simulated === true));
  assert.ok(chunks.some((c) => c.type === StreamChunkType.DONE));
});

test('T52 streaming: the brain carries provider deltas through onChunk when the provider declares stream', async () => {
  const raw = JSON.stringify(PROPOSAL);
  const events = [];
  // Deliver the proposal JSON as three SSE deltas - the brain must reassemble the full answer.
  for (let i = 0; i < raw.length; i += 12) {
    events.push(`data: {"choices":[{"delta":{"content": ${JSON.stringify(raw.slice(i, i + 12))}}}]}\n\n`);
  }
  events.push('data: [DONE]\n\n');
  const fetchImpl = sseFetch(events);
  const backend = new OpenAICompatibleBackend({ baseUrl: 'http://127.0.0.1:8080', model: 'm', fetchImpl });
  const gateway = new ModelGateway({ backend, timeoutMs: 5000, transportSource: 'simulated' });
  const brain = new CloudBrain({
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'apex-t52-stream-')),
    providers: [{
      name: 'streamer', tier: 'cloud', trust: 'cloud', keyEnv: null, model: 'm',
      rpmLimit: null, dailyLimit: null, capabilities: { json: true, stream: true }, priority: 0, gateway,
    }],
    lookup: (id) => (id === 'app.status' ? { name: id } : null),
    capabilities: () => [{ name: 'app.status' }],
  });
  brain.setTierEnabled('cloud', true);
  const seen = [];
  const out = await brain.propose('what is this machine', { onChunk: (chunk) => seen.push(chunk) });
  assert.equal(out.kind, 'intent');
  assert.equal(out.tier, 'cloud');
  // The deltas were delivered as they arrived (more than one chunk for a streamed answer).
  assert.ok(seen.filter((c) => c.type === StreamChunkType.TEXT).length > 1);
  const joined = seen.filter((c) => c.type === StreamChunkType.TEXT).map((c) => c.text).join('');
  assert.equal(joined, raw);
});
