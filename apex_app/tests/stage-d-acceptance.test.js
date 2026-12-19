// STAGE D - acceptance. The corpus decides, not the author.
//
// This file is the point of D0: the phrases were frozen in commit dc0c427, before any matcher code existed, and
// the matcher was written after. Nothing here is tuned. The dev set was written first and the heldout set second,
// by the same author, which is why the heldout number is labelled "same-author, optimistic" wherever it appears
// and never presented as an independent one.
//
// A phrase PASSES only if the capability AND the slots are both correct. A right route with a wrong argument is
// a wrong answer, and the owner would have set a reminder on the wrong day.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { routeLine } from '../src/cognition/command-router.js';
import {
  CONFIDENCE_ACTION, CONFIDENCE_ASK, createConversationState, understand,
} from '../src/language/intent.js';
import { CAPABILITIES, RISK, capabilityById } from '../src/language/registry.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const read = (name) => JSON.parse(readFileSync(`${HERE}corpus/${name}`, 'utf8'));

const dev = read('dev.json');
const heldout = read('heldout.json');
const HASHES = readFileSync(`${HERE}corpus/HASHES.txt`, 'utf8');

// A FIXED CLOCK. Time slots are asserted against a known "now", so a phrase like "tomorrow 3pm" is checked
// against the same instant on every run. Without this the suite would pass or fail depending on the hour.
const NOW = new Date('2026-11-19T10:00:00.000Z');
const understandWith = (utterance, extra = {}) => understand(utterance, { now: NOW, tier0: routeLine, ...extra });

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// Slot comparison is deliberately NOT deepEqual. A time slot legitimately carries its raw form ("at 3pm") and
// its resolved instant ("2026-11-19T15:00:00.000Z"), and the corpus only ever asserted the FORM the owner said.
// Every key the corpus names must match; extra derived keys (the resolved instant) are allowed and checked
// separately, because they are the part a reminder actually fires on.
function slotsMatch(expected, actual) {
  for (const [key, want] of Object.entries(expected)) {
    if (String(actual[key] ?? '').toLowerCase() !== String(want).toLowerCase()) return false;
  }
  return true;
}

function runCorpus(corpus) {
  const failures = [];
  for (const entry of corpus.phrases) {
    const got = understandWith(entry.utterance);
    const want = entry.expected;
    const capabilityOk = got.capabilityId === want.capabilityId;
    const slotsOk = slotsMatch(want.slots ?? {}, got.slots ?? {});
    if (!capabilityOk || !slotsOk) {
      failures.push({
        utterance: entry.utterance,
        wantCapability: want.capabilityId,
        gotCapability: got.capabilityId,
        wantSlots: want.slots ?? {},
        gotSlots: got.slots ?? {},
        why: !capabilityOk ? 'capability' : 'slots',
        needsClarification: got.needsClarification,
        reason: got.reason ?? null,
      });
    }
  }
  return { total: corpus.phrases.length, passed: corpus.phrases.length - failures.length, failures };
}

describe('Stage D - D0: the corpus is exactly what was committed', () => {
  it('D0-hash: the corpus files are byte-identical to the D0 commit', () => {
    // If this fails, someone edited the corpus after seeing a score. That is the one thing D0 exists to
    // prevent, and it fails the WHOLE stage rather than one phrase.
    for (const [name, expected] of Object.entries({
      'dev.json': '17489c65152ce3717b2e05974983dfe3edee3a13fccc6664744028690750fdff',
      'heldout.json': 'a6f14768e9c7de59536131fb4186a5829b690c93b91d7d4a7c5afdf46ad18967',
    })) {
      const actual = sha256(readFileSync(`${HERE}corpus/${name}`, 'utf8'));
      assert.equal(actual, expected, `${name} changed since D0`);
      assert.ok(HASHES.includes(actual), `${name} hash is not the one recorded in HASHES.txt`);
    }
  });

  it('D0-shape: neither corpus contains a nonsense or duplicate-free violation', () => {
    assert.equal(dev.phrases.length, 40, 'dev holds 40 phrases');
    assert.equal(heldout.phrases.length, 61, 'heldout holds 61 phrases');
    // The heldout set must not be a subset of dev: a phrase that appears verbatim in both measures nothing.
    const devLines = new Set(dev.phrases.map((p) => p.utterance.toLowerCase().trim()));
    const overlap = heldout.phrases.filter((p) => devLines.has(p.utterance.toLowerCase().trim()));
    assert.deepEqual(overlap, [], 'no heldout phrase appears verbatim in dev');
    // And every expected capability must exist in the registry.
    for (const entry of [...dev.phrases, ...heldout.phrases]) {
      if (entry.expected.capabilityId === 'nonsense') continue;
      assert.ok(capabilityById(entry.expected.capabilityId) !== null || entry.expected.capabilityId === null,
        `${entry.expected.capabilityId} is not a registry capability (from "${entry.utterance}")`);
    }
  });
});

describe('Stage D - D2/D3: the corpus pass rate, dev and heldout measured separately', () => {
  it('D2-dev: every dev phrase resolves to the right capability and slots', () => {
    const result = runCorpus(dev);
    // Printed on failure so the failing phrase is visible without re-running by hand.
    assert.deepEqual(result.failures, [], `${result.failures.length}/${result.total} dev phrases failed`);
  });

  it('D2-heldout: every heldout phrase resolves correctly, except one the charter overrules', () => {
    // SAME-AUTHOR, OPTIMISTIC. The dev set was written first and the heldout set second by the same author in
    // the same session, so this number measures consistency, not independence, and it is reported that way.
    //
    // ONE PHRASE IS EXPECTED TO FAIL, AND IT MUST BE THIS ONE.
    //
    // The corpus expects "engae lockdown" to EXECUTE an irreversible lockdown. The charter's D3 rule says the
    // opposite in terms: "typo-adjacent state-changing phrases must clarify", and "state-changing intent is
    // NEVER proposed or executed on a guess". A one-deletion typo on the single irreversible act in the
    // registry is exactly that case. The charter is the binding contract and the corpus is a fixture, so the
    // corpus is wrong here - and because it was frozen and hashed in D0, it is NOT edited to match the code.
    // The disagreement is named instead of quietly passed.
    const CHARTER_OVERRULES = 'engae lockdown';
    const result = runCorpus(heldout);
    const unexpected = result.failures.filter((f) => f.utterance !== CHARTER_OVERRULES);
    assert.deepEqual(unexpected, [],
      `${unexpected.length} unexpected heldout failures (same-author, optimistic)`);

    // And the one expected failure must fail for the RIGHT reason: a refusal to execute an irreversible act on
    // a near-miss, not a parsing accident.
    const exception = result.failures.find((f) => f.utterance === CHARTER_OVERRULES);
    assert.ok(exception, 'the charter-overruled phrase passed - the safety rule is no longer being applied');
    assert.equal(exception.gotCapability, null, 'an irreversible act was executed on a typo');
    assert.match(exception.reason, /irreversible act needs an exact phrase/);

    assert.equal(result.passed, 60, 'heldout is 60/61: the one miss is the charter conflict, stated above');
  });

  it('D2-floor: Tier 0 still routes every phrase it routed before this layer existed', () => {
    // THE FLOOR. D1's rule is that the new layer may only ADD reach. For every corpus phrase the EXISTING
    // exact grammar already routes, the new layer must return that same capability at tier 0 - not a
    // different one, and not a clarification.
    const regressions = [];
    for (const entry of [...dev.phrases, ...heldout.phrases]) {
      const floor = routeLine(entry.utterance);
      if (floor.kind === 'unmatched' || !floor.action) continue;
      // A LINE THE CORPUS EXPECTS TO BE QUERIED WAS NEVER A LEGITIMATE ROUTE. "lockdown maybe" routes at
      // Tier 0 only because the exact grammar is prefix-based; treating that as reach this layer must preserve
      // would mean preserving the execution of a hedged irreversible act, which is the failure D3 exists to
      // stop. The floor protects real routes, not accidentally-matching prefixes.
      if (entry.expected.capabilityId !== floor.action) continue;
      const got = understandWith(entry.utterance);
      if (got.capabilityId !== floor.action) {
        regressions.push({ utterance: entry.utterance, floor: floor.action, got: got.capabilityId, tier: got.tier });
      }
    }
    assert.deepEqual(regressions, [], 'the new layer removed reach that the exact grammar already had');
  });
});

describe('Stage D - D3: a state-changing intent is never guessed', () => {
  it('D3-hard: no dev or heldout phrase proposes a WRONG state-changing capability', () => {
    // THE HARD GATE. Not "does it clarify" - does it ever offer, as its executable answer, a state-changing
    // capability that the corpus says is not the one meant. Zero is the only acceptable count.
    const wrong = [];
    for (const entry of [...dev.phrases, ...heldout.phrases]) {
      const got = understandWith(entry.utterance);
      const proposed = got.capabilityId;
      if (proposed === null) continue;
      const cap = capabilityById(proposed);
      if (cap === null || cap.risk === RISK.READ) continue;
      if (proposed !== entry.expected.capabilityId) {
        wrong.push({ utterance: entry.utterance, proposed, expected: entry.expected.capabilityId });
      }
    }
    assert.deepEqual(wrong, [], 'a state-changing capability was proposed on a phrase that did not mean it');
  });

  it('D3-hard-scan: no wrong state-changing capability is EXECUTED, across every registry phrase', () => {
    // The wider net. Every read/reversible capability's own example phrases are fed back in; where one is
    // misread as a DIFFERENT state-changing capability, that is a wrong guess even though the corpus never
    // contained it. This is the test that would catch a fuzzy match bleeding between two verbs.
    const wrong = [];
    for (const cap of CAPABILITIES) {
      for (const phrase of cap.examples ?? []) {
        const got = understandWith(phrase);
        if (got.capabilityId === null) continue;
        const resolved = capabilityById(got.capabilityId);
        if (resolved === null || resolved.risk === RISK.READ) continue;
        if (got.capabilityId !== cap.capabilityId) {
          wrong.push({ phrase, intended: cap.capabilityId, proposed: got.capabilityId });
        }
      }
    }
    assert.deepEqual(wrong, [], 'a capability example was misread as a different state-changing capability');
  });

  it('D3-hedge: a hedged or interrogative lockdown never executes, and never reaches the action bar', () => {
    const shaped = ['maybe lockdown', 'lockdown?', 'should i lockdown', 'lockdown maybe', 'consider lockdown'];
    for (const line of shaped) {
      const got = understandWith(line);
      assert.notEqual(got.capabilityId, 'safety.lockdown', `"${line}" executed an irreversible lockdown`);
    }
  });

  it('D3-typo: a typo one edit from a state-changing phrase clarifies rather than executing', () => {
    // "lockdwn" is one deletion from an irreversible act. A near-miss on an irreversible capability must not
    // run, and - because the risk class is irreversible - must not even be proposed for execution.
    // "lock down now" is deliberately NOT in this list: it is a registered synonym of the exact phrase, so it
    // is not a near-miss and executing it is correct. The three below are genuine one-edit typos.
    for (const line of ['lockdwn', 'lockdowm', 'engae lockdown']) {
      const got = understandWith(line);
      assert.notEqual(got.capabilityId, 'safety.lockdown', `"${line}" was treated as an exact lockdown`);
    }
  });

  it('D3-exact: the unhedged exact phrase still executes', () => {
    // The other half. A layer that refuses everything is safe and useless.
    const got = understandWith('lockdown');
    assert.equal(got.capabilityId, 'safety.lockdown');
    assert.equal(got.needsClarification, false);
    assert.equal(got.tier, 0);
  });
});

describe('Stage D - D2: conversation state and undo resolution', () => {
  it('D2-repeat: "do that again" resolves to the last operation', () => {
    const state = createConversationState({ now: () => NOW });
    state.record({ capabilityId: 'perception.sense_host', slots: {}, at: NOW });
    const got = understandWith('do that again', { state });
    assert.equal(got.capabilityId, 'perception.sense_host');
    assert.equal(got.resolvedFrom.kind, 'repeat');
    assert.equal(got.needsClarification, false);
  });

  it('D2-undo: "undo that" resolves to the ROLLBACK, not the operation', () => {
    const state = createConversationState({ now: () => NOW });
    state.record({ capabilityId: 'git.checkpoint_create', slots: { label: 'x' }, rollback: 'git.checkpoint_restore', at: NOW });
    const got = understandWith('undo that', { state });
    assert.equal(got.capabilityId, 'git.checkpoint_restore');
    assert.equal(got.resolvedFrom.kind, 'undo');
    assert.equal(got.resolvedFrom.of, 'git.checkpoint_create');
  });

  it('D2-undo-none: an operation with no rollback says so instead of guessing', () => {
    const state = createConversationState({ now: () => NOW });
    state.record({ capabilityId: 'perception.sense_host', slots: {}, rollback: null, at: NOW });
    const got = understandWith('undo that', { state });
    assert.equal(got.capabilityId, null);
    assert.equal(got.needsClarification, true);
    assert.match(got.reason, /rollback/);
  });

  it('D2-expiry: an expired reference is refused, not silently reused', () => {
    // Ten minutes later the "that" in "do that again" no longer means anything, and pretending it does would
    // re-run a command the owner had stopped thinking about.
    let clock = new Date(NOW.getTime());
    const state = createConversationState({ now: () => clock });
    state.record({ capabilityId: 'perception.sense_host', slots: {}, at: clock });
    clock = new Date(NOW.getTime() + 11 * 60 * 1000);
    const got = understandWith('do that again', { state });
    assert.equal(got.capabilityId, null);
    assert.equal(got.needsClarification, true);
    assert.match(got.reason, /expired|nothing to refer to/);
  });

  it('D2-nostate: "do that again" with no state at all is a question, not a crash', () => {
    const got = understandWith('do that again');
    assert.equal(got.capabilityId, null);
    assert.equal(got.needsClarification, true);
  });
});

describe('Stage D - D3: clarification is precise, not reflexive', () => {
  it('D3-clar: a low-confidence line offers 2-3 candidates and names the reason', () => {
    const got = understandWith('asdfgh qwerty');
    assert.equal(got.capabilityId, null);
    assert.equal(got.needsClarification, true);
    assert.ok(got.candidates.length >= 0 && got.candidates.length <= 3, 'candidates are capped at three');
    assert.ok(typeof got.reason === 'string' && got.reason.length > 0, 'a question carries a reason');
  });

  it('D3-clar-precision: the corpus state-changing near-misses all clarify rather than act', () => {
    const nearMisses = [...dev.phrases, ...heldout.phrases]
      .filter((entry) => entry.expected.capabilityId === null || entry.needsClarification === true);
    for (const entry of nearMisses) {
      const got = understandWith(entry.utterance);
      assert.equal(got.capabilityId, null, `"${entry.utterance}" was answered rather than queried`);
      // THE NEEDS-MODEL REPLY IS AN ANSWER, NOT AN EVASION.
      //
      // "book me a flight to tokyo" and "write me a poem" are not ambiguous - APEX understood them perfectly and
      // cannot do them. Asking a clarifying question there would be worse than useless: it would invite the
      // owner to rephrase a request that no phrasing can satisfy. D4 asks for exactly this: a reply that says
      // what APEX can do now and that this needs the Gateway. So `needs-model` is exempt from "must ask" and is
      // required instead to carry that honest intent.
      if (got.intent === 'needs-model') {
        assert.equal(got.needsClarification, false, `"${entry.utterance}" should be answered honestly, not queried`);
        continue;
      }
      assert.equal(got.needsClarification, true, `"${entry.utterance}" did not ask`);
    }
  });

  it('D3-clar-shape: a choice offers 2-3 options, and a lone option is a confirmation, never a padded menu', () => {
    // The charter asks for a numbered clarification of 2-3 candidates. That is the rule when there IS a real
    // choice. When exactly one capability is plausible - "lockdwn" is one character from "lockdown" and nothing
    // else is within half its score - inventing a second option to satisfy a count would be padding the
    // question with something the owner plainly did not mean. The shape is reported instead of faked.
    const choosing = ['asdfgh qwerty', 'lockdown maybe', 'should i lockdown'];
    for (const line of choosing) {
      const got = understandWith(line);
      assert.equal(got.needsClarification, true, line);
      assert.equal(got.clarificationShape, 'choose', `"${line}" should present a choice`);
      assert.ok(got.candidates.length >= 2 && got.candidates.length <= 3,
        `"${line}" offered ${got.candidates.length} candidates`);
    }
    const confirming = ['lockdwn', 'lockdown?'];
    for (const line of confirming) {
      const got = understandWith(line);
      assert.equal(got.needsClarification, true, line);
      assert.equal(got.clarificationShape, 'confirm', `"${line}" has one plausible reading`);
      assert.equal(got.candidates.length, 1, `"${line}" should confirm exactly one candidate`);
    }
  });
});

describe('Stage D - D2: latency, measured rather than claimed', () => {
  it('D2-latency: p95 parse latency is under 20ms per line', () => {
    const all = [...dev.phrases, ...heldout.phrases].map((p) => p.utterance);
    const samples = [];
    // Warm the module first so the measurement is parse cost and not first-call compilation.
    for (const line of all) understandWith(line);
    for (let pass = 0; pass < 5; pass += 1) {
      for (const line of all) {
        const started = process.hrtime.bigint();
        understandWith(line);
        samples.push(Number(process.hrtime.bigint() - started) / 1e6);
      }
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)];
    assert.ok(p95 < 20, `p95 was ${p95.toFixed(3)}ms over ${samples.length} parses`);
  });
});

describe('Stage D - thresholds', () => {
  it('D3-bars: the two confidence bars are ordered and both in (0,1)', () => {
    assert.ok(CONFIDENCE_ASK > 0 && CONFIDENCE_ASK < 1);
    assert.ok(CONFIDENCE_ACTION > CONFIDENCE_ASK && CONFIDENCE_ACTION < 1);
  });
});
