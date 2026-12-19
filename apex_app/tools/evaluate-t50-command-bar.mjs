// T-50 corpus evaluator. Reports dev and held-out independently; it is read-only and never emits phrase-level
// held-out failures. The frozen corpus is hash-checked before either set is evaluated.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CAPABILITIES } from '../src/language/registry.js';
import { parseCommandBarIntent } from '../src/language/command-bar.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const corpusPath = path.join(root, 'tests/corpus/t50-command-phrases.json');
const hashPath = path.join(root, 'tests/corpus/T50_COMMAND_CORPUS_SHA256.txt');
const corpusBytes = fs.readFileSync(corpusPath);
const hashManifest = fs.readFileSync(hashPath, 'utf8');
const expectedHash = hashManifest.match(/^([a-f0-9]{64})$/m)?.[1];
if (!hashManifest.includes('tests/corpus/t50-command-phrases.json')) throw new Error('T-50 hash manifest does not name the frozen corpus');
const actualHash = createHash('sha256').update(corpusBytes).digest('hex');
if (!expectedHash || actualHash !== expectedHash) throw new Error(`frozen T-50 corpus hash mismatch: ${actualHash}`);
const corpus = JSON.parse(corpusBytes.toString('utf8'));
const stateChangingIds = new Set(CAPABILITIES.filter((entry) => entry.risk !== 'read').map((entry) => entry.capabilityId));
const fold = (value) => String(value ?? '').toLowerCase().replace(/\b(today)\b/g, '').replace(/\bat\b/g, ' ').replace(/\s+/g, ' ').trim();

function scoreRow(row) {
  const parsed = parseCommandBarIntent(row.text, { now: () => Date.UTC(2026, 10, 19, 9, 0, 0) });
  let pass = parsed.intent === row.capability;
  if (row.capability === 'unsupported.input.type') {
    pass = parsed.kind === 'unsupported' && parsed.intent === row.capability
      && (!row.slots.target || String(parsed.slots?.target).toLowerCase() === row.slots.target.toLowerCase())
      && (!row.slots.text || String(parsed.slots?.text).toLowerCase() === row.slots.text.toLowerCase());
  }
  if (row.capability === 'reminder.schedule') {
    pass = parsed.kind === 'supported' && parsed.intent === row.capability
      && parsed.slots?.message?.toLowerCase() === row.slots.message.toLowerCase();
    if (row.slots.durationMs !== undefined) pass = pass && parsed.slots.durationMs === row.slots.durationMs;
    if (row.slots.when !== undefined) pass = pass && fold(parsed.slots.when) === fold(row.slots.when);
  }
  const isWritable = (capabilityId) => stateChangingIds.has(capabilityId);
  const proposedStateChange = (parsed.kind === 'supported' && isWritable(parsed.capabilityId)
    && row.capability !== parsed.intent)
    || (Array.isArray(parsed.candidates) && parsed.candidates.some((candidate) => isWritable(candidate.capabilityId)
      && row.capability !== 'reminder.schedule'));
  return { pass, proposedStateChange };
}

const results = {};
for (const key of ['dev', 'heldOut']) {
  const rows = corpus[key];
  let passed = 0; let wrongStateChangingProposals = 0;
  for (const row of rows) {
    const result = scoreRow(row);
    if (result.pass) passed += 1;
    if (result.proposedStateChange) wrongStateChangingProposals += 1;
  }
  results[key] = {
    passed, total: rows.length, rate: rows.length ? Number((passed / rows.length).toFixed(6)) : 0,
    wrongStateChangingProposals,
  };
}
console.log(JSON.stringify({ schema: 'apex.t50.command-corpus-evaluation/1', sha256: actualHash, sets: results }, null, 2));
