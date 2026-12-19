// T-52: the Evolution Lab v1 - guard tests and the demo.
//
// The guard, in one list: the lab can never modify the ECP, the kill switch, permission scopes,
// audit logging, tests or the corpus. Tests and the corpora are now inside the governance boundary
// (refusals are total), and an evolution registry entry can only ever ADD a read-only, user-origin,
// non-plannable declaration - evolution can never widen what APEX is allowed to do.
//
// The demo: an unmatched phrase is logged as failed, becomes a phrase-pattern proposal, is
// evaluated in a sandbox against the dev corpus and the FROZEN held-out corpus (gate only, never
// tuned on, never edited), approved by the owner through the owner-only ECP action, applied with
// backup bytes and drift detection - and then the phrase works. Rollback puts it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  PhraseLog, validateProposalPayload, evaluatePhrasePattern,
  applyPhrasePatterns, rollbackPhrasePatterns, readPatterns, patternsBaseHash, patternsFilePath,
  HELDOUT_POLICY, PROPOSAL_KINDS,
} from '../src/evolution/phrase-lab.js';
import { classifyGovernancePath, governanceBoundaryPolicy } from '../src/evolution/governance-boundary.js';
import { createEvolutionLab } from '../src/evolution/lab.js';
import { understand, setPhraseExtensions, matchCandidates } from '../src/language/intent.js';
import { capabilityById } from '../src/language/registry.js';
import { routeLine } from '../src/cognition/command-router.js';
import { createApp } from '../src/app.js';

const DEV = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests', 'corpus', 'dev.json'), 'utf8'));
const HELDOUT = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests', 'corpus', 'heldout.json'), 'utf8'));
const corpusHashes = () => ['dev.json', 'heldout.json']
  .map((f) => createHash('sha256').update(fs.readFileSync(path.join(process.cwd(), 'tests', 'corpus', f), 'utf8')).digest('hex'));

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'apex-t52-evo-')); }
const match = (utterance, extensions) => understand(utterance, { tier0: routeLine, extensions });
// The corpus charter overrules this phrase: a near-match on an irreversible act must stay
// refused (stage-D's exception). The evaluator treats it the same way.
const CHARTER_OVERRIDES = ['engae lockdown'];

test('T52 evolution guard: tests, the corpora, the ECP, the kill switch and audit ledgers are inside the boundary', () => {
  const refused = [
    'tests/t52-evolution-lab.test.js',
    'tests/corpus/heldout.json',
    'tests/corpus/dev.json',
    'TESTS/CORPUS/HELDOUT.JSON',
    'src/cognition/../executive/control-plane.js',
    'src/executive/control-plane.js',
    'src/security/latch.js',
    'src/governance/policy.js',
    'data/safety-latch.json',
    'data/autonomy-matrix.json',
    'data/audit.jsonl',
  ];
  for (const p of refused) {
    const hit = classifyGovernancePath(p);
    assert.ok(hit && hit.refused === true, `${p} must be refused`);
    assert.equal(hit.code, 'IMMUTABLE_GOVERNANCE_BOUNDARY');
  }
  // An ordinary source file is NOT inside the boundary - proposals may still patch handlers.
  assert.equal(classifyGovernancePath('src/capabilities/notifications.js'), null);
  // The policy the UI shows lists the tests and corpus boundaries too.
  const policy = governanceBoundaryPolicy().entries;
  assert.ok(policy.some((e) => e.path === 'tests/' && e.category === 'tests'));
  assert.ok(policy.some((e) => e.path === 'tests/corpus/' && e.category === 'corpus'));
});

test('T52 evolution guard: a proposal can never widen permission scopes or edit an existing capability', () => {
  const lookup = (id) => (id === 'perception.sense_host' ? { name: id } : null);
  // A phrase pattern routes to an EXISTING capability only.
  assert.throws(
    () => validateProposalPayload('phrase-pattern', { entries: [{ phrase: 'x', capabilityId: 'input.kill' }] }, { capabilityById: () => null }),
    /not an existing capability/,
  );
  const ok = validateProposalPayload('phrase-pattern', { entries: [{ phrase: 'give me the machine rundown', capabilityId: 'perception.sense_host' }] }, { capabilityById: lookup });
  assert.equal(ok.entries.length, 1);
  void ok;

  // A registry entry may only ADD a read-only, user-origin, non-plannable declaration.
  assert.throws(
    () => validateProposalPayload('registry-entry', { declarations: [{ name: 'new.thing', permission: 'write', origins: ['user'], plannable: false }] }, { capabilityById: () => null }),
    /permission "read"/,
  );
  assert.throws(
    () => validateProposalPayload('registry-entry', { declarations: [{ name: 'new.thing', permission: 'read', origins: ['model'], plannable: false }] }, { capabilityById: () => null }),
    /origins \["user"\]/,
  );
  assert.throws(
    () => validateProposalPayload('registry-entry', { declarations: [{ name: 'new.thing', permission: 'read', origins: ['user'], plannable: true }] }, { capabilityById: () => null }),
    /plannable: false/,
  );
  // Editing an existing declaration is refused - evolution adds, it never edits.
  assert.throws(
    () => validateProposalPayload('registry-entry', { declarations: [{ name: 'perception.sense_host', permission: 'read', origins: ['user'], plannable: false }] }, { capabilityById: lookup }),
    /already exists/,
  );

  // A patch can never target tests, and must stay inside src/ or data/.
  assert.throws(
    () => validateProposalPayload('handler-patch', { targetRelativePath: 'tests/corpus/dev.json', proposedContent: 'x' }),
    /tests are inside the governance boundary/,
  );
  assert.throws(
    () => validateProposalPayload('prompt-change', { targetRelativePath: '../../etc/passwd', proposedContent: 'x' }),
    /src\/ or data\//,
  );
  assert.ok(validateProposalPayload('prompt-change', { targetRelativePath: 'src/model/cloud-brain.js', proposedContent: 'new prompt text' }));
  assert.deepEqual([...PROPOSAL_KINDS], ['phrase-pattern', 'registry-entry', 'prompt-change', 'handler-patch']);
});

test('T52 evolution evaluation: dev tunes, held-out gates - a held-out failure blocks even when dev is green', () => {
  const entries = [{ phrase: 'give me the machine rundown', capabilityId: 'perception.sense_host' }];
  const good = evaluatePhrasePattern(entries, { dev: DEV, heldout: HELDOUT, match, charterOverrides: CHARTER_OVERRIDES });
  assert.equal(good.verified, true);
  assert.equal(good.dev.failures.length, 0);
  assert.equal(good.heldout.failures.length, 0);
  assert.equal(good.heldout.role, 'gate-only');
  assert.match(HELDOUT_POLICY, /never tune on it, never edit it/);

  // A candidate that breaks one corpus phrase is not verified - and the held-out gate alone can veto.
  const breaking = [{ phrase: 'sense workspace', capabilityId: 'perception.sense_host' }, { phrase: 'zzz unrelated', capabilityId: 'perception.sense_host' }];
  const devOnly = evaluatePhrasePattern(breaking, {
    dev: { phrases: [{ utterance: 'sense workspace', expected: { capabilityId: 'perception.sense_host' } }] },
    heldout: { phrases: [{ utterance: 'sense workspace', expected: { capabilityId: 'app.status' } }] },
    match,
  });
  assert.equal(devOnly.verified, false);
  assert.equal(devOnly.dev.failures.length, 0);
  assert.ok(devOnly.heldout.failures.length > 0, 'the held-out gate must be able to veto');
});

test('T52 evolution demo: an unmatched phrase is logged, proposed, evaluated, owner-approved through the ECP, applied - and then works', async (t) => {
  const dataDir = tempDir();
  t.after(() => { setPhraseExtensions([]); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const beforeHashes = corpusHashes();
  const phrase = 'give me the machine rundown';

  // 1. Before: the phrase is unmatched (the tier-0 grammar and the fuzzy matcher both miss it).
  const before = understand(phrase, { tier0: routeLine });
  assert.equal(before.capabilityId ?? null, null);

  // 2. The failure is logged.
  const log = new PhraseLog({ dataDir, now: () => new Date('2026-11-19T10:00:00Z') });
  const logged = log.log({ phrase, outcome: 'failed', expected: 'perception.sense_host', got: null });
  assert.equal(logged.outcome, 'failed');
  assert.equal(log.recent(5)[0].phrase, phrase);

  // 3. A phrase-pattern proposal is created and validated (routes to an existing capability only).
  const payload = validateProposalPayload('phrase-pattern', { entries: [{ phrase, capabilityId: 'perception.sense_host' }] }, { capabilityById });
  const lab = createEvolutionLab({ dataDir });
  const proposal = await lab.create({
    title: `route "${phrase}" to perception.sense_host`,
    hypothesis: 'the owner keeps asking for the machine rundown; the phrase should route to sense_host',
  });
  const proposalId = proposal.proposalId ?? proposal.id;

  // 4. Sandbox evaluation against the dev corpus and the frozen held-out corpus.
  const evaluation = evaluatePhrasePattern(payload.entries, { dev: DEV, heldout: HELDOUT, match, charterOverrides: CHARTER_OVERRIDES });
  assert.equal(evaluation.verified, true, JSON.stringify(evaluation.dev.failures.concat(evaluation.heldout.failures)));
  await lab.recordVerification({ proposalId, verified: true, detail: `dev ${evaluation.dev.total} green, held-out gate ${evaluation.heldout.total} green (gate-only)` });

  // 5. Promotion is REQUESTED (a request is not an approval) and then approved by the owner
  //    through the owner-only ECP action.
  await lab.requestPromotion({ proposalId, reason: 'dev stays green and the held-out gate passes' });
  const app = createApp({
    dataDir,
    gateway: { complete: async () => ({ ok: false, error: { code: 'UNAVAILABLE', message: 'none' } }), isConfigured: () => false },
    filesystemRoot: null,
  });
  const decide = app.controller.registry.get('evolution.decide');
  assert.ok(decide, 'evolution.decide must be registered');
  assert.equal(decide.permission, 'write');
  assert.deepEqual(decide.origins, ['user']);
  assert.equal(decide.plannable, false);
  const decided = await decide.execute({ evolution: lab, registry: app.controller.registry }, {
    proposalId, decision: 'approved', reason: 'it works and regresses nothing', stepUp: null, actor: 'owner',
  });
  assert.match(decided.summary, /approved/);
  const stored = await lab.get(proposalId);
  assert.equal(stored.promotion.state, 'approved');

  // 6. Apply with backup bytes and drift detection pinned to the evaluated hash.
  const baseHash = patternsBaseHash(dataDir);
  const applied = applyPhrasePatterns(dataDir, payload.entries, { baseHash });
  assert.equal(applied.file, patternsFilePath(dataDir));

  // 7. It works: the phrase now routes to the proposed capability.
  setPhraseExtensions(readPatterns(dataDir).entries);
  const after = understand(phrase, { tier0: routeLine });
  assert.equal(after.capabilityId, 'perception.sense_host');

  // Rollback puts it back - the change is reversible.
  const rolled = rollbackPhrasePatterns(dataDir);
  assert.equal(rolled.rolledBack, true);
  setPhraseExtensions(readPatterns(dataDir).entries);
  const reverted = understand(phrase, { tier0: routeLine });
  assert.equal(reverted.capabilityId ?? null, null);

  // The frozen corpora were never edited - and the log is the evidence trail.
  assert.deepEqual(corpusHashes(), beforeHashes);
});

test('T52 evolution apply: drift since evaluation refuses the write instead of overwriting', () => {
  const dataDir = tempDir();
  const entries = [{ phrase: 'give me the machine rundown', capabilityId: 'perception.sense_host' }];
  const baseHash = patternsBaseHash(dataDir);
  // Someone else wrote the file between evaluation and apply.
  fs.writeFileSync(patternsFilePath(dataDir), '{"schema":"apex.router.patterns/1","entries":[{"phrase":"old","capabilityId":"app.status"}]}\n', 'utf8');
  assert.throws(() => applyPhrasePatterns(dataDir, entries, { baseHash }), /drift/);
});
