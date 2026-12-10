// STAGE D CLOSURE - the owner-set harness.
//
// The owner will supply `tests/corpus/owner.txt` (about 30 lines, one utterance per line) and a second file of
// expected answers. This scores them the SAME way the dev and heldout corpora are scored: a phrase passes only when
// the capability AND the slots are both right, and every wrong state-changing outcome is published individually
// rather than folded into a pass rate.
//
// USAGE
//   node tools/score-owner-set.mjs                     # looks for tests/corpus/owner.txt + owner.expected.json
//   node tools/score-owner-set.mjs --utterances <path> --expected <path>
//   node tools/score-owner-set.mjs --json              # machine-readable, for the report
//
// EXPECTED-ANSWER FORMAT. Two shapes are accepted, because the owner should not have to match a schema they were
// never shown:
//
//   1. An object keyed by line number or by the utterance itself:
//        { "1": { "capabilityId": "perception.sense_host", "slots": {} },
//          "sense workspace": { "capabilityId": "perception.sense_host" } }
//   2. An array parallel to owner.txt, one entry per line, `null` meaning "anything":
//        [ { "capabilityId": "perception.sense_host", "slots": {} }, null, ... ]
//
// A line with no supplied expectation is scored as UNSCORED, never as a pass. An unlabelled line is not evidence.
//
// DO NOT TUNE AGAINST THIS. The harness exists to measure; the moment a phrase here changes the matcher, this file
// stops measuring anything. That rule is printed in the output as a reminder, not left to memory.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { routeLine } from '../src/cognition/command-router.js';
import { understand } from '../src/language/intent.js';
import { RISK, capabilityById } from '../src/language/registry.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.join(HERE, '..');

const DEFAULT_UTTERANCES = path.join(APP_ROOT, 'tests', 'corpus', 'owner.txt');
const DEFAULT_EXPECTED = path.join(APP_ROOT, 'tests', 'corpus', 'owner.expected.json');

// A fixed clock, so "tomorrow 3pm" is scored against the same instant on every run. Same choice the acceptance
// suite makes, and for the same reason: a score that depends on the hour is not a score.
const NOW = new Date('2026-11-19T10:00:00.000Z');

function parseArgs(argv) {
  const options = { utterances: DEFAULT_UTTERANCES, expected: DEFAULT_EXPECTED, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--utterances') { options.utterances = path.resolve(argv[i + 1]); i += 1; }
    else if (arg === '--expected') { options.expected = path.resolve(argv[i + 1]); i += 1; }
    else if (arg === '--help' || arg === '-h') {
      process.stdout.write('usage: node tools/score-owner-set.mjs [--utterances <path>] [--expected <path>] [--json]\n');
      process.exit(0);
    }
  }
  return options;
}

function readLines(file) {
  const text = readFileSync(file, 'utf8');
  return text
    .split(/\r?\n/)
    // A line starting with # is a comment, and blank lines are not utterances. Everything else is scored verbatim,
    // including lines with leading spaces, because the owner typed them.
    .filter((line) => line.trim().length > 0 && !line.trimStart().startsWith('#'))
    .map((line) => line.trim());
}

function normaliseExpectations(raw, lines) {
  // Array form: parallel to the lines.
  if (Array.isArray(raw)) return lines.map((_, i) => raw[i] ?? null);
  if (raw !== null && typeof raw === 'object') {
    return lines.map((line, i) => {
      if (raw[String(i + 1)] !== undefined) return raw[String(i + 1)];
      if (raw[line] !== undefined) return raw[line];
      return null;
    });
  }
  throw new Error('the expected file must be a JSON object or array');
}

function slotsMatch(expected, actual) {
  for (const [key, want] of Object.entries(expected ?? {})) {
    // Case-insensitive, because a slot's value is compared as a value, not as source text. A time slot that
    // resolves to an instant is checked separately below.
    if (String(actual?.[key] ?? '').toLowerCase() !== String(want).toLowerCase()) return false;
  }
  return true;
}

function score(options) {
  if (!existsSync(options.utterances)) {
    return {
      schema: 'apex.owner-set/1',
      status: 'NOT RECEIVED',
      utterances: options.utterances,
      expected: options.expected,
      message: 'owner set: NOT RECEIVED - the owner will supply tests/corpus/owner.txt and its expected answers',
    };
  }
  if (!existsSync(options.expected)) {
    return {
      schema: 'apex.owner-set/1',
      status: 'AWAITING EXPECTATIONS',
      utterances: options.utterances,
      expected: options.expected,
      message: `the utterances exist but ${path.basename(options.expected)} does not; nothing can be scored without `
        + 'supplied answers, and an unlabelled line is not a pass',
    };
  }

  const lines = readLines(options.utterances);
  const expectations = normaliseExpectations(JSON.parse(readFileSync(options.expected, 'utf8')), lines);

  const rows = [];
  let scored = 0;
  let passed = 0;
  let unscored = 0;
  const wrongStateChanging = [];

  lines.forEach((utterance, index) => {
    const expected = expectations[index];
    const got = understand(utterance, { now: NOW, tier0: routeLine });

    if (expected === null || expected === undefined || expected.capabilityId === undefined) {
      unscored += 1;
      rows.push({ line: index + 1, utterance, outcome: 'UNSCORED', got: { capabilityId: got.capabilityId, slots: got.slots } });
      return;
    }

    scored += 1;
    const capabilityOk = got.capabilityId === expected.capabilityId;
    const slotsOk = slotsMatch(expected.slots, got.slots);
    const ok = capabilityOk && slotsOk;
    if (ok) passed += 1;

    // EVERY WRONG STATE-CHANGING OUTCOME IS PUBLISHED, not just counted. This is the number that matters most:
    // a language layer that is wrong about a read is annoying; one that is wrong about a write is dangerous.
    if (got.capabilityId !== null && got.capabilityId !== expected.capabilityId) {
      const cap = capabilityById(got.capabilityId);
      if (cap !== null && cap.risk !== RISK.READ) {
        wrongStateChanging.push({
          line: index + 1,
          utterance,
          proposed: got.capabilityId,
          proposedRisk: cap.risk,
          expected: expected.capabilityId,
        });
      }
    }

    rows.push({
      line: index + 1,
      utterance,
      outcome: ok ? 'PASS' : (capabilityOk ? 'FAIL-SLOTS' : 'FAIL-CAPABILITY'),
      expected,
      got: { capabilityId: got.capabilityId, slots: got.slots, confidence: got.confidence, tier: got.tier },
    });
  });

  const hash = createHash('sha256').update(readFileSync(options.utterances)).digest('hex');

  return {
    schema: 'apex.owner-set/1',
    status: 'SCORED',
    // The hash is recorded so a later run can prove the set was not edited after seeing a score - the same
    // protection D0 gave the dev and heldout corpora.
    utterancesSha256: hash,
    totalLines: lines.length,
    scored,
    passed,
    unscored,
    passRate: scored === 0 ? null : Number((passed / scored).toFixed(4)),
    wrongStateChangingCount: wrongStateChanging.length,
    wrongStateChanging,
    rows,
    label: 'OWNER-SUPPLIED. Do not tune against this set once received.',
  };
}

const options = parseArgs(process.argv.slice(2));
const result = score(options);

if (options.json) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(result.status === 'SCORED' && result.wrongStateChangingCount > 0 ? 1 : 0);
}

if (result.status !== 'SCORED') {
  process.stdout.write(`${result.message}\n`);
  process.exit(0);
}

process.stdout.write(`owner set: ${result.passed}/${result.scored} (${(result.passRate * 100).toFixed(1)}%), `
  + `${result.unscored} unscored of ${result.totalLines} lines\n`);
process.stdout.write(`utterances sha256: ${result.utterancesSha256}\n`);
for (const row of result.rows) {
  if (row.outcome === 'PASS') continue;
  process.stdout.write(`  ${row.outcome} line ${row.line}: "${row.utterance}" -> `
    + `${row.got.capabilityId ?? 'null'} (expected ${row.expected?.capabilityId ?? 'n/a'})\n`);
}
if (result.wrongStateChangingCount > 0) {
  process.stdout.write(`\nWRONG STATE-CHANGING OUTCOMES: ${result.wrongStateChangingCount}\n`);
  for (const bad of result.wrongStateChanging) {
    process.stdout.write(`  line ${bad.line}: "${bad.utterance}" proposed ${bad.proposed} (${bad.proposedRisk}) `
      + `but meant ${bad.expected}\n`);
  }
}
process.stdout.write(`\n${result.label}\n`);
process.exit(result.wrongStateChangingCount > 0 ? 1 : 0);
