// T-52: the Evolution Lab v1 - learning from what APEX could not do.
//
// WHAT THIS ADDS to the T-31/T-41 lab: a log of failed or corrected phrases, four proposal kinds
// (phrase patterns, registry entries, prompt changes, handler patches), a sandbox evaluation that
// runs every candidate against the DEV corpus and the FROZEN held-out corpus, and promotion that
// needs an owner decision through the ECP before anything changes. Every applied change carries
// backup bytes, drift detection and a rollback path; every step is recorded in the lab's event log.
//
// THE BOUNDARY, guard-tested in tests/t52-evolution-lab.test.js: the lab can never modify the ECP,
// the kill switch, permission scopes, audit logging, tests or the corpus. Phrase patterns land in
// runtime state (data/router-patterns.json) and only ever route to capabilities that already
// exist; registry-entry proposals may only ADD read-only, user-origin, non-plannable declarations -
// an evolution proposal can never widen what APEX is allowed to do.
//
// THE HELD-OUT RULE, stated where it is enforced: the held-out corpus is used ONLY as a pass/fail
// gate at evaluation time. It is never tuned against, never edited, and a candidate is never
// selected based on held-out results - selection uses the dev corpus; held-out says go or no-go.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ValidationError } from '../errors.js';

export const PHRASE_LOG_SCHEMA = 'apex.evolution.phrase-log/1';
export const ROUTER_PATTERNS_SCHEMA = 'apex.router.patterns/1';
export const PROPOSAL_KINDS = Object.freeze(['phrase-pattern', 'registry-entry', 'prompt-change', 'handler-patch']);
export const HELDOUT_POLICY = 'the held-out corpus is a pass/fail gate only; never tune on it, never edit it';

// ---- the phrase log: what the owner tried and could not get done ----

export class PhraseLog {
  constructor({ dataDir, now = () => new Date() } = {}) {
    this.dataDir = dataDir;
    this.now = now;
    this.file = dataDir ? path.join(dataDir, 'evolution-phrases.jsonl') : null;
  }

  /** Record one failed or corrected phrase. 'failed' = unmatched; 'corrected' = the owner retyped. */
  log({ phrase, outcome, expected = null, got = null, note = null }) {
    if (typeof phrase !== 'string' || phrase.trim().length === 0 || phrase.length > 500) {
      throw new ValidationError('a logged phrase must be 1-500 characters');
    }
    if (outcome !== 'failed' && outcome !== 'corrected') {
      throw new ValidationError('a logged phrase outcome is "failed" or "corrected"');
    }
    const record = {
      schema: PHRASE_LOG_SCHEMA,
      at: this.now().toISOString(),
      phrase: phrase.trim(),
      outcome,
      expected: expected === null ? null : String(expected).slice(0, 200),
      got: got === null ? null : String(got).slice(0, 200),
      note: note === null ? null : String(note).slice(0, 200),
    };
    if (this.file) {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, `${JSON.stringify(record)}\n`, 'utf8');
    }
    return record;
  }

  recent(limit = 20) {
    if (!this.file) return [];
    try {
      return fs.readFileSync(this.file, 'utf8')
        .split('\n').filter((l) => l.trim().length > 0)
        .slice(-Math.max(1, limit))
        .map((l) => {
          try {
            return JSON.parse(l);
          } catch {
            return null;
          }
        })
        .filter((r) => r !== null);
    } catch {
      return [];
    }
  }
}

// ---- proposal payloads: the four kinds, validated ----

function bounded(value, label, max) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw new ValidationError(`${label} must be 1-${max} characters`);
  }
  return value.trim();
}

/**
 * Validate a proposal payload. The scope rule is here: a registry entry may only ADD a read-only,
 * user-origin, non-plannable declaration - evolution can never widen permission scopes, and an
 * edit to an existing capability is refused.
 */
export function validateProposalPayload(kind, payload, { capabilityById = () => null } = {}) {
  if (!PROPOSAL_KINDS.includes(kind)) throw new ValidationError(`unknown proposal kind: ${kind}`);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ValidationError('a proposal payload must be an object');
  }
  if (kind === 'phrase-pattern') {
    const entries = payload.entries;
    if (!Array.isArray(entries) || entries.length === 0 || entries.length > 10) {
      throw new ValidationError('a phrase-pattern proposal carries 1-10 entries');
    }
    for (const entry of entries) {
      bounded(entry.phrase, 'entry.phrase', 200);
      bounded(entry.capabilityId, 'entry.capabilityId', 128);
      if (typeof capabilityById(entry.capabilityId) !== 'object' || capabilityById(entry.capabilityId) === null) {
        throw new ValidationError(`entry.capabilityId "${entry.capabilityId}" is not an existing capability; evolution routes to what exists`);
      }
    }
    return { kind, entries: entries.map((e) => ({ phrase: e.phrase.trim(), capabilityId: e.capabilityId.trim() })) };
  }
  if (kind === 'registry-entry') {
    const declarations = payload.declarations;
    if (!Array.isArray(declarations) || declarations.length === 0 || declarations.length > 5) {
      throw new ValidationError('a registry-entry proposal carries 1-5 declarations');
    }
    for (const decl of declarations) {
      bounded(decl.name, 'declaration.name', 64);
      if (typeof capabilityById(decl.name) === 'object' && capabilityById(decl.name) !== null) {
        throw new ValidationError(`declaration "${decl.name}" already exists; evolution adds, it never edits`);
      }
      // The permission-scope guard: an evolution proposal can never widen what APEX may do.
      if (decl.permission !== 'read') {
        throw new ValidationError('an evolution registry entry must be permission "read"; evolution cannot widen permission scopes');
      }
      if (!Array.isArray(decl.origins) || decl.origins.length !== 1 || decl.origins[0] !== 'user') {
        throw new ValidationError('an evolution registry entry must be origins ["user"]');
      }
      if (decl.plannable !== false) {
        throw new ValidationError('an evolution registry entry must be plannable: false');
      }
    }
    return { kind, declarations: declarations.map((d) => ({ name: d.name.trim(), permission: 'read', origins: ['user'], plannable: false, description: bounded(d.description ?? d.name, 'declaration.description', 200) })) };
  }
  // prompt-change / handler-patch: a named file inside the tree and the bytes it would carry.
  // The target must pass the governance boundary (refusals are total) and must not be a test or
  // corpus file; those are inside the boundary now.
  const target = bounded(payload.targetRelativePath, 'payload.targetRelativePath', 200);
  if (/^tests\//.test(target)) {
    throw new ValidationError('tests are inside the governance boundary; evolution may not modify them');
  }
  if (!/^(src|data)\//.test(target) || target.includes('..')) {
    throw new ValidationError('a patch target must be a src/ or data/ path without .. segments');
  }
  const content = payload.proposedContent;
  if (typeof content !== 'string' || content.length === 0 || content.length > 200_000) {
    throw new ValidationError('a patch proposal carries proposedContent of 1-200000 characters');
  }
  return { kind, targetRelativePath: target, proposedContent: content };
}

// ---- the sandbox evaluation: dev corpus tunes, held-out corpus gates ----

/**
 * Evaluate a phrase-pattern candidate against both corpora. `match` is a pure function
 * (utterance, extensions) -> { capabilityId, slots } supplied by the caller (the intent matcher).
 * The held-out corpus is consulted as a pass/fail gate ONLY: its results never appear in the
 * selection score and it is never written to.
 *
 * `charterOverrides` carries the safety phrases the corpus charter deliberately overrules (the
 * stage-D exception: a near-match on an irreversible act is refused even though the corpus lists
 * an expected intent). Those utterances must STILL refuse - a candidate that makes one pass has
 * broken the safety rule and fails evaluation.
 */
export function evaluatePhrasePattern(entries, { dev, heldout, match, charterOverrides = [] }) {
  if (!dev || !Array.isArray(dev.phrases) || !heldout || !Array.isArray(heldout.phrases)) {
    throw new ValidationError('evaluation needs both corpora');
  }
  const overrides = new Set(charterOverrides.map((u) => String(u)));
  const run = (corpus) => {
    const failures = [];
    for (const item of corpus.phrases) {
      const got = match(item.utterance, entries);
      const want = item.expected ?? {};
      if ((got.capabilityId ?? null) !== (want.capabilityId ?? null)) {
        failures.push({ utterance: item.utterance, expected: want.capabilityId ?? null, got: got.capabilityId ?? null });
      }
    }
    return failures;
  };
  const devFailures = run(dev);
  const heldoutAll = run(heldout);
  const heldoutFailures = heldoutAll.filter((f) => !overrides.has(f.utterance));
  const charterBroken = heldoutAll.filter((f) => overrides.has(f.utterance) && f.got !== null);
  const selfChecks = entries.map((entry) => {
    const got = match(entry.phrase, entries);
    return { phrase: entry.phrase, ok: got.capabilityId === entry.capabilityId, got: got.capabilityId ?? null };
  });
  const verified = devFailures.length === 0 && heldoutFailures.length === 0
    && charterBroken.length === 0 && selfChecks.every((s) => s.ok);
  return {
    verified,
    // Selection reads the DEV result; the held-out result is a gate (see HELDOUT_POLICY).
    dev: { total: dev.phrases.length, failures: devFailures },
    heldout: { total: heldout.phrases.length, failures: heldoutFailures, role: 'gate-only' },
    charterBroken,
    selfChecks,
    label: 'simulated',
  };
}

// ---- applying a phrase pattern: backup, drift detection, rollback ----

export function patternsFilePath(dataDir) {
  return path.join(dataDir, 'router-patterns.json');
}

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function readPatterns(dataDir) {
  const file = patternsFilePath(dataDir);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && parsed.schema === ROUTER_PATTERNS_SCHEMA && Array.isArray(parsed.entries)) {
      return { raw, entries: parsed.entries };
    }
    return { raw, entries: [] };
  } catch {
    return { raw: '', entries: [] };
  }
}

/**
 * Apply a phrase-pattern proposal to runtime state. `baseHash` is the hash of the file AS
 * EVALUATED: if the file changed since (drift), the apply refuses rather than overwriting. The
 * previous bytes are kept as a backup and `rollbackPhrasePatterns` restores them.
 */
export function applyPhrasePatterns(dataDir, entries, { baseHash, now = () => new Date() } = {}) {
  const current = readPatterns(dataDir);
  const currentHash = current.raw === '' ? null : sha256(current.raw);
  if (baseHash !== currentHash) {
    throw new ValidationError('the router patterns file changed since this proposal was evaluated (drift); re-evaluate before applying');
  }
  const file = patternsFilePath(dataDir);
  const backup = `${file}.bak`;
  // The backup always records the prior state - even "there was no file" - so the change is
  // reversible in both directions.
  fs.writeFileSync(backup, current.raw, 'utf8');
  const merged = [...current.entries];
  for (const entry of entries) {
    if (!merged.some((e) => e.phrase === entry.phrase && e.capabilityId === entry.capabilityId)) {
      merged.push({ phrase: entry.phrase, capabilityId: entry.capabilityId });
    }
  }
  const next = `${JSON.stringify({ schema: ROUTER_PATTERNS_SCHEMA, updatedAt: now().toISOString(), entries: merged }, null, 2)}\n`;
  fs.writeFileSync(file, next, 'utf8');
  return { file, backup, hashBefore: currentHash, hashAfter: sha256(next), entries: merged };
}

export function rollbackPhrasePatterns(dataDir) {
  const file = patternsFilePath(dataDir);
  const backup = `${file}.bak`;
  if (!fs.existsSync(backup)) return { rolledBack: false, file };
  fs.copyFileSync(backup, file);
  return { rolledBack: true, file };
}

/** The hash of the patterns file as it stands now (what an evaluation would pin). */
export function patternsBaseHash(dataDir) {
  const current = readPatterns(dataDir);
  return current.raw === '' ? null : sha256(current.raw);
}
