// T-52: `apex doctor model` - the owner's model setup assistant.
//
// What it does, in order: detect an already-running Ollama on loopback (localhost:11434/v1), list
// the models it serves, run the bench against the providers that would be configured, write the
// user-profile pool config, and print the exact `ollama pull <model>` lines for the owner to run.
//
// What it NEVER does: download a model, start a server, or touch the repository. The probe is one
// GET to a loopback endpoint the owner runs; everything else is local file work under the user
// profile. The suggestions for the owner's 4GB VRAM laptop are stated as suggestions - a 3-4B Q4
// model for general use with context 4096 and keep_alive on, a 1-2B model for classification -
// and the owner runs the pull lines themselves.
import fs from 'node:fs';
import { loadProviderPool, saveProviderPool, validateProvider, defaultPoolDir } from '../model/provider-pool.js';
import { runBench } from '../model/bench.js';

export const MODEL_DOCTOR_SCHEMA = 'apex.doctor.model/1';

export const OLLAMA_V1 = 'http://127.0.0.1:11434/v1';

// Suggested defaults for the owner's hardware (i5-12450H, RTX 2050 4GB, 24GB RAM).
export const SUGGESTED_MODELS = Object.freeze([
  Object.freeze({
    role: 'general', model: 'llama3.2:3b', quant: 'Q4',
    why: 'a 3-4B Q4 model fits 4GB VRAM for general answers',
  }),
  Object.freeze({
    role: 'classification', model: 'qwen2.5:1.5b', quant: 'Q4',
    why: 'a 1-2B model is enough for classification and short rewrites',
  }),
]);

export const SUGGESTED_SETTINGS = Object.freeze([
  'context 4096 (OLLAMA_CONTEXT_LENGTH=4096 when starting Ollama)',
  'keep_alive on (the model stays loaded between requests)',
]);

function nameFor(model) {
  return `ollama-${String(model).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)}`;
}

/** Probe an already-running Ollama's OpenAI-compatible /models listing. Loopback only. */
export async function probeOllama({ fetchImpl = globalThis.fetch, baseUrl = OLLAMA_V1, timeoutMs = 2000 } = {}) {
  const url = new URL(`${baseUrl}/models`);
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost' && url.hostname !== '::1') {
    return { reachable: false, baseUrl, models: [], status: 'refused-non-loopback' };
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url.toString(), { method: 'GET', ...(controller ? { signal: controller.signal } : {}) });
    if (!res || res.ok !== true) return { reachable: false, baseUrl, models: [], status: res ? String(res.status) : 'unavailable' };
    const body = await res.json();
    const models = Array.isArray(body?.data)
      ? body.data.map((m) => (m && typeof m.id === 'string' ? m.id : null)).filter((m) => m !== null).slice(0, 50)
      : [];
    return { reachable: true, baseUrl, models, status: String(res.status) };
  } catch {
    return { reachable: false, baseUrl, models: [], status: 'unavailable' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * The full doctor flow. Returns a report the CLI renders. `write` controls the config write;
 * with write=false the report still shows exactly what would be written. The bench is run only
 * against providers that are reachable or already configured - never against a guess.
 */
export async function collectModelDoctor({
  profileDir = null,
  fetchImpl = globalThis.fetch,
  env = process.env,
  now = () => new Date(),
  write = false,
  gatewayFactory = null,
  benchImpl = runBench,
  fsImpl = fs,
  probe = probeOllama,
  ollamaBaseUrl = OLLAMA_V1,
} = {}) {
  const detection = await probe({ fetchImpl, baseUrl: ollamaBaseUrl });
  const existing = loadProviderPool(profileDir, { fsImpl });

  // Suggested pull lines: only for models that are not already installed and not already in the
  // pool. The lines are exact and ready to run - the owner runs them; this tool never does.
  const installed = new Set(detection.models.map((m) => m.toLowerCase()));
  const pooledModels = new Set(existing.providers.map((p) => p.model.toLowerCase()));
  const pull = SUGGESTED_MODELS
    .filter((s) => !installed.has(s.model.toLowerCase()) && !pooledModels.has(s.model.toLowerCase()))
    .map((s) => `ollama pull ${s.model}`);

  // The provider entries this doctor would configure: one per detected model, plus anything the
  // owner already has (never removed, never edited in place).
  const detectedEntries = detection.reachable
    ? detection.models.map((m, i) => validateProvider({
      name: nameFor(m),
      tier: 'local',
      trust: 'local',
      baseUrl: ollamaBaseUrl,
      keyEnv: null,
      model: m,
      rpmLimit: 60,
      dailyLimit: 2000,
      capabilities: { json: true, stream: true },
      priority: 10 - Math.min(i, 9),
    }, i))
    : [];
  const existingNames = new Set(existing.providers.map((p) => p.name));
  const additions = detectedEntries.filter((e) => !existingNames.has(e.name));
  const merged = [...existing.providers, ...additions];

  // The bench runs over the merged list; when a gateway factory is available (the CLI builds real
  // gateways; tests inject mocks), each provider is measured and the ranking is recorded.
  let bench = null;
  if (gatewayFactory && merged.length > 0) {
    const benchProviders = merged.map((p) => ({ ...p, gateway: gatewayFactory(p) }));
    bench = await benchImpl({
      providers: benchProviders,
      samples: 2,
      jsonAttempts: 1,
      profileDir,
      fsImpl,
      now,
      save: true,
    });
  }

  let file = null;
  let written = false;
  if (write && merged.length > 0) {
    file = saveProviderPool(profileDir, { schema: 'apex.model.providers/1', providers: merged }, { fsImpl, now });
    written = true;
  }

  return {
    schema: MODEL_DOCTOR_SCHEMA,
    at: now().toISOString(),
    ollama: {
      reachable: detection.reachable,
      baseUrl: detection.baseUrl,
      models: detection.models,
      status: detection.status,
    },
    settings: [...SUGGESTED_SETTINGS],
    pull,
    pool: {
      file: existing.file ?? `${defaultPoolDir(profileDir)}/model-providers.json`,
      existing: existing.providers.map((p) => ({ name: p.name, model: p.model, tier: p.tier })),
      additions: additions.map((p) => ({ name: p.name, model: p.model, tier: p.tier })),
    },
    bench,
    written,
    writtenFile: file,
    // The report never claims more than it did: no model was downloaded and nothing was started.
    note: 'No model was downloaded and nothing was started; run the ollama pull lines yourself when you want those models.',
  };
}

/** Human-readable doctor report. */
export function renderModelDoctor(report) {
  const lines = [];
  lines.push(`apex doctor model  ${report.ollama.reachable ? 'OLLAMA REACHABLE' : 'OLLAMA NOT REACHABLE'}  (${report.ollama.baseUrl}, ${report.ollama.status})`);
  if (report.ollama.reachable) {
    lines.push(`  installed models (${report.ollama.models.length}): ${report.ollama.models.length > 0 ? report.ollama.models.join(', ') : 'none'}`);
  }
  lines.push('  suggested settings:');
  for (const s of report.settings) lines.push(`    - ${s}`);
  if (report.pull.length > 0) {
    lines.push('  suggested pulls (run these yourself):');
    for (const p of report.pull) lines.push(`    ${p}`);
  } else {
    lines.push('  no pulls suggested: the suggested models are already installed or configured');
  }
  lines.push(`  pool config: ${report.written ? `written to ${report.writtenFile}` : `not written (dry run); would write ${report.pool.file}`}`);
  for (const p of report.pool.additions) lines.push(`    + ${p.name} (${p.model}, ${p.tier})`);
  if (report.bench) {
    lines.push('  bench:');
    const rank = new Map(report.bench.ranked.map((n, i) => [n, i + 1]));
    for (const r of report.bench.results) {
      const ttft = r.ttftMs === null ? 'unavailable' : `${r.ttftMs}ms`;
      const tps = r.tokensPerSec === null ? 'unavailable' : `${r.tokensPerSec} tok/s`;
      lines.push(`    #${rank.get(r.name)} ${r.name} (${r.source})  ttft ${ttft}  ${tps}  json ${r.jsonValidity === null ? 'unavailable' : Math.round(r.jsonValidity * 100) + '%'}  score ${r.score}`);
    }
  }
  lines.push(`  ${report.note}`);
  return lines.join('\n');
}
