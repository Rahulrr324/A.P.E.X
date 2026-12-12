// STAGE D - D4: the reply surface.
//
// A parsed intent is not an answer. This module turns one into the sentence the owner actually reads, and the
// rules it enforces are the ones that make APEX feel like an instrument rather than a chatbot:
//
//   1. EVERY reply carries a TONE TAG, and some tags FORBID wit. An alert, an approval request, an error and a
//      degraded notice are all moments where the owner needs a fact, not a personality. The generator below
//      cannot emit a quip in those contexts because it never draws a template tagged `wit` for them at all.
//   2. EVERY factual reply carries an EVIDENCE LINK - the route or artefact the claim came from. A sentence
//      with no evidence is an opinion, and APEX is not entitled to opinions about the owner's machine.
//   3. CHOICE IS SEEDED, NOT RANDOM. Three variants per reply type stop the interface sounding like a broken
//      record, but an unseeded `Math.random()` would make the test suite non-deterministic and make a bug
//      impossible to reproduce from a screenshot. The seed is an argument, defaulting to a hash of the input.
//   4. APEX NEVER FAKES INTELLIGENCE. A request that needs a model says so, names what it CAN do, and points at
//      the Gateway. It does not improvise a poem badly and call it help.

import { createHash } from 'node:crypto';

import { capabilityById, RISK } from './registry.js';

export const REPLY_SCHEMA = 'apex.reply/1';

// Tone tags. `wit` is a MODIFIER that the guard below refuses in serious contexts; the rest are the context.
export const TONE = Object.freeze({
  NEUTRAL: 'neutral',
  ALERT: 'alert',
  APPROVAL: 'approval',
  ERROR: 'error',
  DEGRADED: 'degraded',
  LOCKDOWN: 'lockdown',
  WIT: 'wit',
});

// A reply type is the SHAPE of the answer, not its subject.
export const REPLY_TYPE = Object.freeze({
  READ_RESULT: 'read-result',
  ACTION_DONE: 'action-done',
  ACTION_PROPOSED: 'action-proposed',
  CLARIFY: 'clarify',
  CONFIRM: 'confirm',
  REFUSED: 'refused',
  NEEDS_MODEL: 'needs-model',
  NOT_HERE: 'not-here',
  NOTHING_TO_UNDO: 'nothing-to-undo',
  NOTHING_TO_REPEAT: 'nothing-to-repeat',
  ALERT: 'alert',
  ERROR: 'error',
  DEGRADED: 'degraded',
  LOCKDOWN: 'lockdown',
  LOCKDOWN_PROPOSED: 'lockdown-proposed',
});

// THE CONTEXTS IN WHICH WIT IS BANNED.
//
// Exported so the test can assert the ban against the same list the generator uses - a private list would let
// the two drift, and the test would then be measuring nothing.
export const SERIOUS_CONTEXTS = Object.freeze([
  TONE.ALERT, TONE.APPROVAL, TONE.ERROR, TONE.DEGRADED, TONE.LOCKDOWN,
]);

// ---- THE TEMPLATES ---------------------------------------------------------------------------------------
//
// Three or more per reply type. `{...}` placeholders are filled from the reply's own data; a template whose
// placeholders cannot all be filled is never chosen, so a missing slot produces a different sentence rather
// than a sentence with a hole in it.
//
// `tone: 'wit'` marks a variant that may only appear in a relaxed context. The generator filters these out
// before drawing, which is why the ban is structural rather than a check someone has to remember.
export const TEMPLATES = Object.freeze({
  [REPLY_TYPE.READ_RESULT]: [
    { id: 'rr-1', text: '{title}: {summary}', tone: TONE.NEUTRAL, needs: ['title', 'summary'] },
    { id: 'rr-2', text: '{title} - {summary}', tone: TONE.NEUTRAL, needs: ['title', 'summary'] },
    { id: 'rr-3', text: 'Fresh reading. {summary}', tone: TONE.NEUTRAL, needs: ['summary'] },
  ],
  [REPLY_TYPE.ACTION_DONE]: [
    { id: 'ad-1', text: 'Done: {title}.', tone: TONE.NEUTRAL, needs: ['title'] },
    { id: 'ad-2', text: '{title}. That is done.', tone: TONE.NEUTRAL, needs: ['title'] },
    { id: 'ad-3', text: 'Ran {title}; nothing else changed.', tone: TONE.NEUTRAL, needs: ['title'] },
  ],
  // THE TRUTHFUL SHAPE FOR A PARSED ACTION. `replyForIntent` has no executor: it is given an intent and asked
  // for a sentence, and the sentence must match the state of the world at the moment it is shown. The first
  // version routed a resolved reminder to ACTION_DONE, which said "Done: Add a commitment." for a reminder
  // nothing had created. That is precisely the fake the charter forbids - a claim of work with no work behind
  // it. ACTION_DONE is reserved for a caller that has actually run the thing and can say so.
  [REPLY_TYPE.ACTION_PROPOSED]: [
    { id: 'apro-1', text: 'Ready to run {title}. Say go.', tone: TONE.NEUTRAL, needs: ['title'] },
    { id: 'apro-2', text: '{title} - parsed and waiting on you.', tone: TONE.NEUTRAL, needs: ['title'] },
    { id: 'apro-3', text: 'I will run {title} as soon as you confirm.', tone: TONE.NEUTRAL, needs: ['title'] },
  ],
  [REPLY_TYPE.CLARIFY]: [
    { id: 'cl-1', text: 'I am not sure which you meant. {question}', tone: TONE.NEUTRAL, needs: ['question'] },
    { id: 'cl-2', text: 'That could be more than one thing. {question}', tone: TONE.NEUTRAL, needs: ['question'] },
    { id: 'cl-3', text: 'Before I act: {question}', tone: TONE.NEUTRAL, needs: ['question'] },
  ],
  [REPLY_TYPE.CONFIRM]: [
    { id: 'cf-1', text: 'Did you mean {candidate}? Nothing has run.', tone: TONE.NEUTRAL, needs: ['candidate'] },
    { id: 'cf-2', text: 'That is one letter from {candidate}. Confirm and I will run it.', tone: TONE.NEUTRAL, needs: ['candidate'] },
    { id: 'cf-3', text: 'Closest reading is {candidate}. Say yes to run it.', tone: TONE.NEUTRAL, needs: ['candidate'] },
  ],
  [REPLY_TYPE.REFUSED]: [
    { id: 'rf-1', text: 'I will not do that: {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
    { id: 'rf-2', text: 'Refused. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
    { id: 'rf-3', text: 'Not doing that. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
  ],
  // A FOLLOW-UP WITH NO REFERENT. "undo that" when nothing has run is not a line APEX failed to parse - it is a
  // request with nothing behind it, and saying "nothing in the registry matches that" would send the owner looking
  // for a synonym when the answer is that there is nothing to undo. These are the honest replies.
  [REPLY_TYPE.NOTHING_TO_UNDO]: [
    { id: 'nu-1', text: 'There is nothing to undo. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
    { id: 'nu-2', text: 'Nothing to undo. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
    { id: 'nu-3', text: 'I have nothing to take back. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
  ],
  [REPLY_TYPE.NOTHING_TO_REPEAT]: [
    { id: 'nr-1', text: 'There is nothing to repeat yet. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
    { id: 'nr-2', text: 'Nothing has run, so there is nothing to do again. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
    { id: 'nr-3', text: 'I have no previous operation to repeat. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
  ],
  [REPLY_TYPE.NOT_HERE]: [
    { id: 'nh-1', text: 'That is not something I can run yet. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
    { id: 'nh-2', text: 'Nothing in the registry matches that closely. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
    { id: 'nh-3', text: 'I would be guessing, so I will not. {reason}', tone: TONE.NEUTRAL, needs: ['reason'] },
  ],
  // ITEM 5 (STAGE D CLOSURE): A REPLY THAT MENTIONS A MODEL MUST SAY THE CAPABILITY IS "NOT AVAILABLE YET".
  //
  // The Gateway is Stage G; it does not exist. The earlier wording said "needs the Gateway", which reads as a
  // missing dependency the owner could go and switch on. It is not built yet, and a reply that implies otherwise
  // is the same class of dishonesty as claiming work that did not happen. Each template states the absence in
  // those words, names what APEX CAN do now, and never suggests the capability is one setting away.
  [REPLY_TYPE.NEEDS_MODEL]: [
    { id: 'nm-1', text: 'That capability is not available yet: it needs a model, and the Gateway that would provide one is a later stage and is not built. What works now is sensing the host, reading the repository, the briefing, and the playbooks.', tone: TONE.NEUTRAL },
    { id: 'nm-2', text: 'Not available yet. I have no model connected and the Gateway is not built, so this one has to wait for Stage G. Today I can sense, read, brief and run playbooks.', tone: TONE.NEUTRAL },
    { id: 'nm-3', text: 'I cannot do that, and it is not a setting: the model capability is not available yet because the Gateway has not been built. What I can do without it is sense, read, brief and run playbooks.', tone: TONE.NEUTRAL },
  ],
  [REPLY_TYPE.ALERT]: [
    { id: 'al-1', text: 'Alert: {summary}', tone: TONE.ALERT, needs: ['summary'] },
    { id: 'al-2', text: '{summary} - flagged now.', tone: TONE.ALERT, needs: ['summary'] },
    { id: 'al-3', text: 'Attention: {summary}', tone: TONE.ALERT, needs: ['summary'] },
  ],
  [REPLY_TYPE.APPROVAL]: [
    { id: 'ap-1', text: '{title} is waiting on your approval.', tone: TONE.APPROVAL, needs: ['title'] },
    { id: 'ap-2', text: 'Approval needed: {title}.', tone: TONE.APPROVAL, needs: ['title'] },
    { id: 'ap-3', text: '{title} needs a yes before it runs.', tone: TONE.APPROVAL, needs: ['title'] },
  ],
  [REPLY_TYPE.ERROR]: [
    { id: 'er-1', text: 'That failed: {reason}', tone: TONE.ERROR, needs: ['reason'] },
    { id: 'er-2', text: 'Error. {reason}', tone: TONE.ERROR, needs: ['reason'] },
    { id: 'er-3', text: 'It did not go through. {reason}', tone: TONE.ERROR, needs: ['reason'] },
  ],
  [REPLY_TYPE.DEGRADED]: [
    { id: 'dg-1', text: 'Running degraded: {reason}', tone: TONE.DEGRADED, needs: ['reason'] },
    { id: 'dg-2', text: 'Partial reading. {reason}', tone: TONE.DEGRADED, needs: ['reason'] },
    { id: 'dg-3', text: 'Some of this is unavailable: {reason}', tone: TONE.DEGRADED, needs: ['reason'] },
  ],
  // The lockdown reply is split the same way ACTION_DONE is: 'lockdown' is the STATE (latched, a fact the
  // caller observed from the daemon), 'lockdown-proposed' is the parsed request that has not yet run. Saying
  // "Executive lockdown engaged" for a line the owner typed into a parser would be a false report about the
  // most consequential act in the system.
  [REPLY_TYPE.LOCKDOWN]: [
    { id: 'ld-1', text: 'Lockdown is latched. {reason}', tone: TONE.LOCKDOWN, needs: ['reason'] },
    { id: 'ld-2', text: 'Executive lockdown is in force. {reason}', tone: TONE.LOCKDOWN, needs: ['reason'] },
    { id: 'ld-3', text: 'Locked down. {reason}', tone: TONE.LOCKDOWN, needs: ['reason'] },
  ],
  [REPLY_TYPE.LOCKDOWN_PROPOSED]: [
    { id: 'ldp-1', text: 'That will latch lockdown and stop everything in flight. Say go.', tone: TONE.LOCKDOWN },
    { id: 'ldp-2', text: 'Ready to engage executive lockdown. It is not reversible from here. Confirm.', tone: TONE.LOCKDOWN },
    { id: 'ldp-3', text: 'Lockdown is armed, not engaged. Confirm to latch it.', tone: TONE.LOCKDOWN },
  ],
});

// Wit variants, kept in their own table so the serious paths cannot reach them by accident. These are the only
// templates that may carry `tone: 'wit'`, and `generateReply` never draws from this table when the context is
// serious.
export const WIT_TEMPLATES = Object.freeze({
  [REPLY_TYPE.ACTION_DONE]: [
    { id: 'ad-w1', text: 'Done: {title}. Try not to undo it immediately.', tone: TONE.WIT, needs: ['title'] },
    { id: 'ad-w2', text: '{title} - handled.', tone: TONE.WIT, needs: ['title'] },
  ],
  [REPLY_TYPE.READ_RESULT]: [
    { id: 'rr-w1', text: '{title}: {summary}. Nobody panic.', tone: TONE.WIT, needs: ['title', 'summary'] },
  ],
  [REPLY_TYPE.CLARIFY]: [
    { id: 'cl-w1', text: 'Two readings, one me. {question}', tone: TONE.WIT, needs: ['question'] },
  ],
});

/** Seeded index: the same input always draws the same variant, so a screenshot is reproducible and a failing
 * test fails the same way twice. FNV-1a, because a cryptographic hash here would be ceremony. */
export function seededIndex(seed, length) {
  const text = String(seed ?? '');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % length;
}

function sentenceCase(value) {
  const text = String(value);
  if (text.length === 0) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function fill(template, data) {
  // A `reason` is frequently spliced after a full stop, so it is capitalised on the way in. Doing it here
  // rather than in each template means a new template cannot reintroduce "engaged. the safety latch...".
  let missing = false;
  const text = template.text.replace(/\{(\w+)\}/g, (_, key) => {
    const value = data[key];
    if (value === undefined || value === null || String(value).length === 0) { missing = true; return ''; }
    return key === 'reason' ? sentenceCase(value) : String(value);
  });
  return missing ? null : text;
}

/** Which serious context, if any, does this reply belong to? A lockdown is also an alert-shaped moment. */
export function contextOf(replyType, capability = null) {
  if (replyType === REPLY_TYPE.ALERT) return TONE.ALERT;
  if (replyType === REPLY_TYPE.APPROVAL) return TONE.APPROVAL;
  if (replyType === REPLY_TYPE.ERROR) return TONE.ERROR;
  if (replyType === REPLY_TYPE.DEGRADED) return TONE.DEGRADED;
  if (replyType === REPLY_TYPE.LOCKDOWN || replyType === REPLY_TYPE.LOCKDOWN_PROPOSED) return TONE.LOCKDOWN;
  if (capability !== null && capability.capabilityId === 'safety.lockdown') return TONE.LOCKDOWN;
  return null;
}

export function isSerious(context) {
  return SERIOUS_CONTEXTS.includes(context);
}

/**
 * Build the reply the owner reads.
 *
 * @param {object} replyType  one of REPLY_TYPE
 * @param {object} data       placeholder values, plus `evidence` (a route or artefact) and `seed`
 * @param {object} options    `capability` sharpens the context check; `allowWit` is the caller's opt-in
 * @returns {object} apex.reply/1
 */
export function generateReply(replyType, data = {}, { capability = null, allowWit = true, seed = null } = {}) {
  const context = contextOf(replyType, capability);
  const serious = isSerious(context);
  const pool = TEMPLATES[replyType];
  if (pool === undefined) throw new Error(`unknown reply type: ${replyType}`);

  // Drawing order is deterministic given the seed: the candidates are filtered by fillability first, so a
  // missing placeholder cannot change which index is chosen.
  const drawSeed = seed ?? `${replyType}|${data.summary ?? ''}|${data.title ?? ''}|${data.reason ?? ''}|${data.question ?? ''}`;

  const plain = pool.map((t) => ({ template: t, text: fill(t, data) })).filter((c) => c.text !== null);
  const witty = (!serious && allowWit && WIT_TEMPLATES[replyType] !== undefined)
    ? WIT_TEMPLATES[replyType].map((t) => ({ template: t, text: fill(t, data) })).filter((c) => c.text !== null)
    : [];
  const choices = [...plain, ...witty];

  if (choices.length === 0) {
    // Every template needed a value that was not supplied. Say so rather than emit an empty string.
    return Object.freeze({
      schema: REPLY_SCHEMA,
      type: replyType,
      tone: serious ? context : TONE.NEUTRAL,
      text: 'I do not have enough to say anything useful about that.',
      evidence: data.evidence ?? null,
      templateId: null,
      seed: drawSeed,
      witSuppressed: serious,
    });
  }

  const pick = choices[seededIndex(drawSeed, choices.length)];
  return Object.freeze({
    schema: REPLY_SCHEMA,
    type: replyType,
    tone: serious ? context : pick.template.tone,
    text: pick.text,
    // EVERY factual reply carries its evidence. The template cannot supply it, so it is attached here.
    evidence: data.evidence ?? null,
    templateId: pick.template.id,
    seed: drawSeed,
    // Recorded explicitly so a test (and a reader) can see that wit was considered and withheld.
    witSuppressed: serious,
  });
}

/**
 * The honest reply for a request that needs a model. Kept as its own function because D4 names it as a
 * requirement rather than a template: it must say what APEX can do NOW and that this needs the Gateway.
 */
export function needsModelReply(utterance, { seed = null } = {}) {
  return generateReply(REPLY_TYPE.NEEDS_MODEL, {
    evidence: null,
    seed: seed ?? `needs-model|${utterance ?? ''}`,
  }, { allowWit: false });
}

/**
 * Turn an `apex.intent/1` into the reply to show. This is the junction D4 exists for: every route through
 * `understand()` lands here, so the tone rules apply everywhere rather than in the places someone remembered.
 */
export function replyForIntent(intent, data = {}, options = {}) {
  const capability = intent?.capabilityId ? capabilityById(intent.capabilityId) : null;

  if (intent?.intent === 'needs-model') {
    return needsModelReply(intent.utterance, { seed: options.seed ?? null });
  }

  // A FOLLOW-UP IS ANSWERED AS A FOLLOW-UP. Checked before the generic "no capability" branch, because "undo
  // that" with nothing recorded is not an unknown command - it is a known command with nothing to act on, and
  // those are different sentences to the owner.
  if (intent?.intent === 'follow-up' && (intent?.capabilityId === null || intent?.capabilityId === undefined)) {
    const undo = /\bundo\b/i.test(String(intent?.utterance ?? '')) || intent?.resolvedFrom?.kind === 'undo';
    return generateReply(undo ? REPLY_TYPE.NOTHING_TO_UNDO : REPLY_TYPE.NOTHING_TO_REPEAT, {
      reason: intent?.reason ?? 'nothing has run in this conversation',
      evidence: null,
    }, { seed: options.seed ?? null });
  }

  if (intent?.capabilityId === null || intent?.capabilityId === undefined) {
    if (intent?.needsClarification === true) {
      const shape = intent.clarificationShape ?? (intent.candidates?.length > 1 ? 'choose' : 'confirm');
      if (shape === 'none' || (intent.candidates?.length ?? 0) === 0) {
        return generateReply(REPLY_TYPE.NOT_HERE, {
          reason: 'I could not tell what you meant, and guessing is not something I do with your machine.',
          evidence: null,
        }, { seed: options.seed ?? null });
      }
      if (shape === 'confirm') {
        const candidate = capabilityById(intent.candidates[0].capabilityId);
        return generateReply(REPLY_TYPE.CONFIRM, {
          candidate: candidate?.title ?? intent.candidates[0].capabilityId,
          evidence: null,
        }, { seed: options.seed ?? null });
      }
      const lines = intent.candidates
        .map((c, i) => `${i + 1}. ${capabilityById(c.capabilityId)?.title ?? c.capabilityId}`)
        .join('\n');
      return generateReply(REPLY_TYPE.CLARIFY, {
        question: `Which of these did you mean?\n${lines}`,
        evidence: null,
      }, { seed: options.seed ?? null });
    }
    return generateReply(REPLY_TYPE.REFUSED, {
      reason: intent?.reason ?? 'no intent was resolved',
      evidence: null,
    }, { seed: options.seed ?? null });
  }

  // A state-changing capability that resolved cleanly STILL never claims it ran: the reply reports what was
  // proposed. Execution belongs to the caller, and the sentence has to match the truth at the moment it is made.
  const stateChanging = capability !== null && capability.risk !== RISK.READ;
  // PROPOSED, never DONE. Nothing here executes, so the sentence says what is about to happen, not what did.
  const replyType = capability?.capabilityId === 'safety.lockdown'
    ? REPLY_TYPE.LOCKDOWN_PROPOSED
    : (stateChanging ? REPLY_TYPE.ACTION_PROPOSED : REPLY_TYPE.READ_RESULT);

  return generateReply(replyType, {
    title: capability?.title ?? intent.capabilityId,
    summary: data.summary ?? intent.capabilityId,
    reason: data.reason ?? 'it is the most consequential act available and it is not reversible',
    evidence: data.evidence ?? capability?.evidence ?? null,
    ...data,
  }, { capability, seed: options.seed ?? null, allowWit: options.allowWit ?? !stateChanging });
}
