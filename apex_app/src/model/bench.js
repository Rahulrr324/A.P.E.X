// T-52: `apex model bench` - measure each provider and rank them by measured score.
//
// The bench sends a few small prompts to every provider in the owner's pool and records what the
// transport actually did: time to first token, tokens per second, and whether the provider's
// answers parse as JSON. Every number is labelled with its source: 'simulated' when the transport
// is a mock (CI), 'real-run' only when the real network stack ran. Nothing here starts or
// downloads anything - the bench only talks to endpoints the owner already runs.
//
// The composite score (weights stated once, here):
//   score = 0.35 * ttftScore + 0.35 * tpsScore + 0.30 * jsonScore
//     ttftScore = clamp01(1 - medianTtft / 2000ms)
//     tpsScore  = clamp01(medianTokensPerSec / 50)
//     jsonScore = validJsonAnswers / jsonAttempts
// A provider that cannot answer at all is scored 0 and ranked last, never estimated.
import fs from 'node:fs';
import path from 'node:path';
import { defaultPoolDir } from './provider-pool.js';

export const BENCH_SCHEMA = 'apex.model.bench/1';
export const BENCH_FILE = 'model-bench.json';

const TTFT_WEIGHT = 0.35;
const TPS_WEIGHT = 0.35;
const JSON_WEIGHT = 0.30;
const TTFT_FULL_MS = 2000;
const TPS_FULL = 50;

export const BENCH_PROMPT = 'Reply with exactly this JSON and nothing else: {"ok":true,"n":1}';

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function median(values) {
  const nums = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : Math.round((nums[mid - 1] + nums[mid]) / 2);
}

function finiteOrNull(v) {
  return Number.isFinite(v) ? v : null;
}

/**
 * Bench one provider: `samples` measured calls plus `jsonAttempts` JSON-format calls.
 * The provider is { name, tier, model, gateway } where gateway is a ModelGateway (or a mock with
 * complete()/isConfigured()/transportSource).
 */
export async function benchProvider(provider, { samples = 3, jsonAttempts = 2, timeoutMs = 30_000 } = {}) {
  const base = {
    name: provider.name,
    tier: provider.tier ?? 'local',
    model: provider.model ?? null,
    source: provider.gateway?.transportSource === 'real-run' ? 'real-run' : 'simulated',
  };
  if (!provider.gateway || typeof provider.gateway.complete !== 'function' || provider.gateway.isConfigured?.() === false) {
    return {
      ...base,
      samples: 0,
      ttftMs: null,
      tokensPerSec: null,
      jsonValidity: null,
      score: 0,
      ok: false,
      reason: 'not-configured',
    };
  }

  const ttfts = [];
  const tps = [];
  let usageSeen = false;
  for (let i = 0; i < samples; i += 1) {
    try {
      const res = await provider.gateway.complete({
        system: 'You are a benchmark probe. Answer briefly.',
        prompt: BENCH_PROMPT,
        timeoutMs,
        requestId: `bench-${i}-${provider.name}`,
      });
      if (!res || res.ok !== true) continue;
      const ttft = finiteOrNull(res.ttftMs) ?? finiteOrNull(res.latencyMs);
      if (ttft !== null) ttfts.push(ttft);
      const totalMs = finiteOrNull(res.latencyMs) ?? ttft;
      const completionTokens = res.usage && Number.isFinite(res.usage.completion_tokens) ? res.usage.completion_tokens : null;
      if (completionTokens !== null && Number.isFinite(totalMs) && totalMs > 0) {
        usageSeen = true;
        tps.push((completionTokens / (totalMs / 1000)));
      }
    } catch {
      // a failed sample is simply not a measurement; the provider can still score on the rest
    }
  }

  let valid = 0;
  let attempted = 0;
  for (let i = 0; i < jsonAttempts; i += 1) {
    try {
      const res = await provider.gateway.complete({
        system: 'Reply with a single JSON object and nothing else.',
        prompt: BENCH_PROMPT,
        timeoutMs,
        requestId: `bench-json-${i}-${provider.name}`,
      });
      attempted += 1;
      if (res && res.ok === true) {
        try {
          const parsed = JSON.parse(res.text);
          if (parsed && typeof parsed === 'object') valid += 1;
        } catch {
          // not JSON - counted as invalid, which is what this probe measures
        }
      }
    } catch {
      attempted += 1;
    }
  }

  const ttftMs = median(ttfts);
  const tokensPerSec = median(tps);
  const jsonValidity = attempted > 0 ? valid / attempted : null;
  const ttftScore = ttftMs === null ? 0 : clamp01(1 - ttftMs / TTFT_FULL_MS);
  const tpsScore = tokensPerSec === null ? 0 : clamp01(tokensPerSec / TPS_FULL);
  const jsonScore = jsonValidity === null ? 0 : jsonValidity;
  const score = TTFT_WEIGHT * ttftScore + TPS_WEIGHT * tpsScore + JSON_WEIGHT * jsonScore;

  return {
    ...base,
    samples: ttfts.length,
    ttftMs,
    tokensPerSec: tokensPerSec === null ? null : Math.round(tokensPerSec * 10) / 10,
    jsonValidity,
    usageSeen,
    score: Math.round(score * 1000) / 1000,
    ok: ttfts.length > 0 || valid > 0,
    reason: null,
    source: base.source,
  };
}

/**
 * Run the bench across a provider list and rank by measured score. Results are saved under the
 * user profile (never the repository) as `model-bench.json`.
 */
export async function runBench({
  providers = [],
  samples = 3,
  jsonAttempts = 2,
  timeoutMs = 30_000,
  profileDir = null,
  fsImpl = fs,
  now = () => new Date(),
  save = true,
} = {}) {
  const results = [];
  for (const provider of providers) {
    results.push(await benchProvider(provider, { samples, jsonAttempts, timeoutMs }));
  }
  // Rank: measured score desc; a provider that could not answer sorts last. Ties keep config order.
  const ranked = results
    .map((r, i) => ({ ...r, order: i }))
    .sort((a, b) => (b.score - a.score) || (a.order - b.order))
    .map((r) => r.name);
  const document = {
    schema: BENCH_SCHEMA,
    runAt: now().toISOString(),
    samples,
    jsonAttempts,
    results: results.map(({ order, ...r }) => r),
    ranked,
    // The label is per result; this is the label of the run as a whole (mixed only if a pool mixes
    // mock and real transports, which the report states plainly).
    source: results.every((r) => r.source === 'real-run') ? 'real-run'
      : results.every((r) => r.source === 'simulated') ? 'simulated'
        : 'mixed',
  };
  let file = null;
  if (save) {
    file = path.join(defaultPoolDir(profileDir), BENCH_FILE);
    try {
      fsImpl.mkdirSync(path.dirname(file), { recursive: true });
      fsImpl.writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    } catch {
      file = null;
    }
  }
  return { ...document, file };
}

/** Load saved bench results (used to order the pool's rotation). */
export function loadBench(profileDir = null, { fsImpl = fs } = {}) {
  const file = path.join(defaultPoolDir(profileDir), BENCH_FILE);
  try {
    const raw = JSON.parse(fsImpl.readFileSync(file, 'utf8'));
    if (!raw || raw.schema !== BENCH_SCHEMA || !Array.isArray(raw.results)) return null;
    return raw;
  } catch {
    return null;
  }
}

/** Human-readable bench report: one line per provider, ranked. */
export function renderBench(doc) {
  const lines = [];
  lines.push(`model bench  ${doc.source}${doc.file ? `  saved: ${doc.file}` : ''}`);
  const rank = new Map(doc.ranked.map((name, i) => [name, i + 1]));
  for (const r of doc.results) {
    const ttft = r.ttftMs === null ? 'unavailable' : `${r.ttftMs}ms`;
    const tps = r.tokensPerSec === null ? 'unavailable' : `${r.tokensPerSec} tok/s`;
    const json = r.jsonValidity === null ? 'unavailable' : `${Math.round(r.jsonValidity * 100)}%`;
    lines.push(`  #${rank.get(r.name)} ${r.name} (${r.tier}, ${r.model ?? 'unavailable'}, ${r.source})  ttft ${ttft}  ${tps}  json ${json}  score ${r.score}`);
    if (r.reason) lines.push(`       ${r.reason}`);
  }
  return lines.join('\n');
}
