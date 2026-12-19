// STAGE D - D4: the reply surface. Tone discipline, evidence, seeding, and the refusal to fake intelligence.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { routeLine } from '../src/cognition/command-router.js';
import { understand } from '../src/language/intent.js';
import {
  REPLY_SCHEMA, REPLY_TYPE, SERIOUS_CONTEXTS, TEMPLATES, TONE, WIT_TEMPLATES,
  contextOf, generateReply, isSerious, needsModelReply, replyForIntent, seededIndex,
} from '../src/language/replies.js';

const NOW = new Date('2026-11-19T10:00:00.000Z');
const parse = (line) => understand(line, { now: NOW, tier0: routeLine });

// Every reply type the module defines, as a value list. Used to sweep the whole surface rather than the
// handful of cases a hand-written test would cover.
const ALL_TYPES = Object.values(REPLY_TYPE);

describe('Stage D - D4: every reply type has at least three real variants', () => {
  it('D4-variants: each reply type defines 3+ templates with unique ids', () => {
    for (const type of ALL_TYPES) {
      const pool = TEMPLATES[type];
      assert.ok(Array.isArray(pool), `${type} has no templates`);
      assert.ok(pool.length >= 3, `${type} has only ${pool.length} templates`);
      const ids = pool.map((t) => t.id);
      assert.equal(new Set(ids).size, ids.length, `${type} has duplicate template ids`);
    }
  });

  it('D4-variants-distinct: the templates for a type are not the same sentence', () => {
    // Three templates that all read the same would satisfy a count and nothing else.
    for (const type of ALL_TYPES) {
      const texts = TEMPLATES[type].map((t) => t.text);
      assert.equal(new Set(texts).size, texts.length, `${type} has duplicate template text`);
    }
  });

  it('D4-seeded: the same seed always draws the same variant, and different seeds reach different ones', () => {
    const data = { title: 'Sense the host', summary: '4 open items' };
    const first = generateReply(REPLY_TYPE.READ_RESULT, data, { seed: 'a-fixed-seed' });
    const again = generateReply(REPLY_TYPE.READ_RESULT, data, { seed: 'a-fixed-seed' });
    assert.equal(first.text, again.text, 'the same seed produced different text');
    assert.equal(first.templateId, again.templateId);

    // And the variants are actually reachable: several seeds must produce more than one distinct template.
    const seen = new Set();
    for (let i = 0; i < 40; i += 1) {
      seen.add(generateReply(REPLY_TYPE.READ_RESULT, data, { seed: `seed-${i}` }).templateId);
    }
    assert.ok(seen.size >= 3, `only ${seen.size} of 3 variants were ever reachable`);
  });

  it('D4-seeded-stable: seededIndex is deterministic and in range', () => {
    for (const seed of ['', 'a', 'longer-seed-value', 'ünïcode']) {
      const a = seededIndex(seed, 7);
      assert.equal(a, seededIndex(seed, 7));
      assert.ok(a >= 0 && a < 7);
    }
  });
});

describe('Stage D - D4: wit is structurally banned in serious contexts', () => {
  it('D4-wit-ban: no serious context can ever draw a template tagged wit', () => {
    // THE TEST THE CHARTER ASKS FOR. It is a sweep, not a spot check: every serious context crossed with every
    // reply type that belongs to it, over enough seeds to reach every variant.
    const seriousPairs = [
      [REPLY_TYPE.ALERT, 'System load is above the line'],
      [REPLY_TYPE.APPROVAL, 'A playbook is waiting'],
      [REPLY_TYPE.ERROR, 'the daemon did not answer'],
      [REPLY_TYPE.DEGRADED, 'the toast surface is unavailable'],
      [REPLY_TYPE.LOCKDOWN, 'the latch was set by the owner'],
      [REPLY_TYPE.LOCKDOWN_PROPOSED, 'armed'],
    ];
    const offenders = [];
    for (const [type, summary] of seriousPairs) {
      for (let i = 0; i < 60; i += 1) {
        const reply = generateReply(type, {
          title: 'A thing', summary, reason: 'a stated cause', question: 'which one?', candidate: 'X',
        }, { seed: `seed-${i}` });
        assert.equal(reply.tone === TONE.WIT, false, `${type} emitted wit tone`);
        assert.equal(reply.witSuppressed, true, `${type} did not record that wit was suppressed`);
        const witIds = new Set((WIT_TEMPLATES[type] ?? []).map((t) => t.id));
        if (witIds.has(reply.templateId)) offenders.push({ type, templateId: reply.templateId });
      }
    }
    assert.deepEqual(offenders, [], 'a wit template was drawn in a serious context');
  });

  it('D4-wit-ban-context: the serious list itself contains exactly the charter contexts', () => {
    for (const context of [TONE.ALERT, TONE.APPROVAL, TONE.ERROR, TONE.DEGRADED, TONE.LOCKDOWN]) {
      assert.ok(SERIOUS_CONTEXTS.includes(context), `${context} is not treated as serious`);
      assert.equal(isSerious(context), true);
    }
    assert.equal(isSerious(TONE.NEUTRAL), false, 'a neutral reply must be allowed to be dry');
  });

  it('D4-wit-ban-lockdown-capability: a resolved lockdown is serious even via the read path', () => {
    // contextOf has a second rule: the capability itself can make a reply serious, not only its type.
    assert.equal(contextOf(REPLY_TYPE.LOCKDOWN, { capabilityId: 'safety.lockdown' }), TONE.LOCKDOWN);
    assert.equal(contextOf(REPLY_TYPE.READ_RESULT, { capabilityId: 'safety.lockdown' }), TONE.LOCKDOWN);
  });

  it('D4-wit-allowed: a relaxed context CAN use wit, or the ban would be meaningless', () => {
    // If wit were never reachable, the ban test above would pass trivially. This proves the ban is doing work.
    const ids = new Set();
    for (let i = 0; i < 60; i += 1) {
      ids.add(generateReply(REPLY_TYPE.ACTION_DONE, { title: 'Take a reading' }, { seed: `s-${i}` }).templateId);
    }
    const witIds = WIT_TEMPLATES[REPLY_TYPE.ACTION_DONE].map((t) => t.id);
    assert.ok(witIds.some((id) => ids.has(id)), 'no wit variant was reachable even where it is allowed');
  });

  it('D4-wit-opt-out: allowWit:false removes every wit variant regardless of context', () => {
    for (let i = 0; i < 60; i += 1) {
      const reply = generateReply(REPLY_TYPE.ACTION_DONE, { title: 'X' }, { seed: `s-${i}`, allowWit: false });
      assert.notEqual(reply.tone, TONE.WIT);
      assert.equal(reply.witSuppressed, false, 'wit was not requested, so nothing was suppressed');
    }
  });
});

describe('Stage D - D4: every factual reply carries its evidence', () => {
  it('D4-evidence: a read reply carries the route the claim came from', () => {
    const reply = replyForIntent(parse('sense workspace'), { summary: '4 open items' });
    assert.equal(reply.type, REPLY_TYPE.READ_RESULT);
    assert.ok(typeof reply.evidence === 'string' && reply.evidence.startsWith('/api/'), 'no evidence link');
  });

  it('D4-evidence-registry: the evidence comes from the registry, not from the template', () => {
    // A capability with no evidence route must produce a reply with no evidence, rather than an invented one.
    const reply = replyForIntent(parse('git diff README.md'), {});
    assert.equal(reply.evidence, '/api/git');
  });

  it('D4-evidence-none: a capability that declares no evidence does not get a fabricated one', () => {
    // `model.required` is the case that declares `evidence: null`; its reply must not pretend otherwise.
    const reply = needsModelReply('write me a poem');
    assert.equal(reply.evidence, null, 'the needs-model reply invented an evidence link');
  });

  it('D4-evidence-schema: every generated reply carries the schema tag and a tone', () => {
    for (const type of ALL_TYPES) {
      const reply = generateReply(type, {
        title: 'T', summary: 'S', reason: 'R', question: 'Q', candidate: 'C',
      }, { seed: 'fixed' });
      assert.equal(reply.schema, REPLY_SCHEMA);
      assert.ok(typeof reply.tone === 'string' && reply.tone.length > 0, `${type} has no tone`);
      assert.ok(typeof reply.text === 'string' && reply.text.length > 0, `${type} has no text`);
    }
  });
});

describe('Stage D - D4: APEX never fakes intelligence', () => {
  it('D4-needs-model: a model-needing request says what APEX can do NOW and names the Gateway', () => {
    const reply = needsModelReply('write me a poem about the sea');
    assert.match(reply.text, /Gateway/i, 'the reply does not name the Gateway');
    // STAGE D CLOSURE ITEM 5: the capability must be described as NOT AVAILABLE YET.
    //
    // "needs the Gateway" reads as a missing dependency the owner could go and switch on. The Gateway is Stage G
    // and does not exist, so the reply has to say the capability is absent, not merely unconfigured. Every variant
    // is checked, not just the one this seed draws, or a rewording of the other two could slip past.
    for (let i = 0; i < 12; i += 1) {
      const variant = needsModelReply('write me a poem about the sea', { seed: `seed-${i}` });
      assert.match(variant.text, /not available yet/i,
        `a needs-model variant does not say "not available yet": ${variant.text}`);
    }
    // And it must not imply the capability exists today.
    assert.doesNotMatch(reply.text, /\bneeds the Gateway\b/i,
      'the reply still frames the Gateway as a missing setting rather than an unbuilt stage');
    // It must name real capabilities it does have. Checking for the verbs that exist in the registry rather
    // than for a magic phrase, so rewording the sentence does not silently break the promise.
    assert.match(reply.text, /sense|read|brief|playbook/i, 'the reply does not say what APEX can do now');
    assert.equal(reply.witSuppressed, false, 'this reply is not a serious-context reply, it is an honest one');
  });

  it('D4-needs-model-honest: it never claims to have done the thing', () => {
    const reply = needsModelReply('book me a flight to tokyo');
    assert.doesNotMatch(reply.text, /\bdone\b|\bbooked\b|\bhere is (?:your|the) poem\b/i,
      'the reply implied the work was performed');
  });

  it('D4-needs-model-no-id: a needs-model intent carries no capability id', () => {
    // `model.required` is the absence of a capability. Returning its id made a request for a poem look like a
    // command the router could dispatch.
    const intent = parse('write me a poem about the sea');
    assert.equal(intent.intent, 'needs-model');
    assert.equal(intent.capabilityId, null);
  });

  it('D4-nothing-close: a nonsense line is answered, not guessed at', () => {
    const reply = replyForIntent(parse('xyzzy'), {});
    assert.equal(reply.type, REPLY_TYPE.NOT_HERE);
    assert.doesNotMatch(reply.text, /\bsensing\b|\bbriefing\b/i, 'it pretended to have a reading');
  });
});

describe('Stage D - D4: the reply never reports work that has not happened', () => {
  it('D4-proposed: a parsed reminder is offered, never reported as done', () => {
    const reply = replyForIntent(parse('remind me to call the bank'), {});
    assert.equal(reply.type, REPLY_TYPE.ACTION_PROPOSED);
    assert.doesNotMatch(reply.text, /^Done/i, 'it claimed the reminder was created');
    assert.doesNotMatch(reply.text, /\bcreated\b|\badded\b/i, 'it claimed to have written the commitment');
  });

  it('D4-lockdown-proposed: a typed lockdown is armed, never described as engaged', () => {
    const reply = replyForIntent(parse('lockdown'), {});
    assert.equal(reply.type, REPLY_TYPE.LOCKDOWN_PROPOSED);
    assert.equal(reply.tone, TONE.LOCKDOWN, 'a lockdown reply must be serious');
    assert.doesNotMatch(reply.text, /is (?:now )?(?:latched|engaged)/i, 'it reported a lockdown that never ran');
  });

  it('D4-done-reserved: ACTION_DONE is still available for a caller that really ran something', () => {
    // The honest shape must remain reachable, or "never claim work" would degrade into "never confirm work".
    const reply = generateReply(REPLY_TYPE.ACTION_DONE, { title: 'Take a reading', evidence: '/api/health' },
      { seed: 'fixed' });
    assert.equal(reply.type, REPLY_TYPE.ACTION_DONE);
    assert.ok(reply.text.length > 0);
  });
});

describe('Stage D - D4: replies are generated for real intents, not just fixtures', () => {
  it('D4-integration: every corpus phrase produces a well-formed reply without throwing', () => {
    // The sweep that matters. A template with a placeholder nobody supplies, or a reply type missing from a
    // branch, would survive hand-picked examples and fail on the wrong corpus line at two in the morning.
    for (const name of ['dev.json', 'heldout.json']) {
      const corpus = JSON.parse(readFileSync(new URL(`./corpus/${name}`, import.meta.url), 'utf8'));
      for (const entry of corpus.phrases) {
        const intent = parse(entry.utterance);
        const reply = replyForIntent(intent, { summary: 'a summary', reason: 'a reason' });
        assert.equal(reply.schema, REPLY_SCHEMA, `${name}: ${entry.utterance}`);
        assert.ok(reply.text.length > 0, `${name}: "${entry.utterance}" produced an empty reply`);
        // No template may leak an unfilled placeholder.
        assert.doesNotMatch(reply.text, /\{\w+\}/, `${name}: "${entry.utterance}" leaked a placeholder`);
        // And no serious reply may carry wit.
        if (isSerious(reply.tone)) assert.notEqual(reply.tone, TONE.WIT, `${name}: "${entry.utterance}"`);
      }
    }
  });

  it('D4-integration-deterministic: the same phrase draws the same reply twice', () => {
    // No Math.random anywhere in the path: a reply that changes between renders is a bug the owner would see
    // as flicker, and one a test could never pin down.
    const intent = parse('sense workspace');
    const first = replyForIntent(intent, { summary: 'same' });
    const second = replyForIntent(intent, { summary: 'same' });
    assert.equal(first.text, second.text);
    assert.equal(first.templateId, second.templateId);
  });
});
