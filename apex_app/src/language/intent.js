// STAGE D1/D2/D3 — the intent layer: normalise, match, extract, decide, and never guess at a state change.
//
// THE TIERS, and why there are three:
//
//   Tier 0  the EXACT grammar already shipped (`routeLine` in the command router). It is a FLOOR: a phrase
//           that worked yesterday still works, byte for byte, and this module defers to it first. Anything
//           this layer does can only ADD reach, never take it away.
//   Tier 1  normalisation, edit-distance fuzzy matching against the registry, and slot extraction. This is
//           where a typo or a paraphrase is understood.
//   Tier 2  the clarification path. When Tier 1 is not confident enough, the answer is a NUMBERED question
//           with 2-3 candidates - never a guess.
//
// THE RULE THAT OUTRANKS EVERYTHING: a state-changing intent is never proposed or executed on a guess. Below
// threshold it asks. A typo-adjacent state-changing phrase must clarify even when the fuzzy score is high,
// because "lockdown maybe" and "should i lockdown" are one edit from a lockdown and mean the opposite.
//
// Everything here is deterministic. No model, no embedding, no network. The clock is injected because a
// duration slot ("in 20 minutes") is a statement about time and a module that reads Date.now() directly
// cannot be asked whether it does.

import { CAPABILITIES, RISK, SLOT_TYPES, capabilityById } from './registry.js';
import { INTENT_SCHEMA } from './registry.js';

export { INTENT_SCHEMA };

/** Confidence at or above which a match is acted on without asking. */
export const CONFIDENCE_ACTION = 0.82;
/** Confidence below which nothing is proposed at all - the top candidate is still shown as a question. */
// Below this, the line is not "a request APEX cannot serve" - it is not a request at all. "xyzzy" scored
// 0.182 against "explain why" (three shared letters) and the needs-model branch then answered it with a
// sentence about the Gateway, which is a confident answer to a question nobody asked. Naming nothing is the
// honest reply, and it keeps the nonsense cases out of the model branch entirely.
export const CONFIDENCE_FLOOR = 0.34;

export const CONFIDENCE_ASK = 0.55;

const IRRELEVANT = new Set(['a', 'an', 'the', 'please', 'now', 'just', 'ok', 'okay', 'hey', 'apex']);

/**
 * Normalise an utterance for matching.
 *
 * Case-folded, punctuation stripped EXCEPT the characters that carry meaning in this domain: `/` and `.` in
 * paths and ids, `:` in `council:` and in times, `-` in ids. Stripping those would make `git diff
 * src/ui/scene.js` unmatchable, which is the opposite of normalisation.
 */
export function normalize(utterance) {
  if (typeof utterance !== 'string') return '';
  return utterance
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9/:.\-+ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Split into tokens, dropping the words that carry no intent. Order is preserved for slot extraction. */
export function tokensOf(utterance) {
  return normalize(utterance).split(' ').filter((token) => token.length > 0);
}

/** Levenshtein distance with an early exit once the budget is exceeded. */
export function editDistance(a, b, budget = Infinity) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > budget) return budget + 1;
  const previous = new Array(b.length + 1);
  const current = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) previous[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    let rowMin = current[0];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (current[j] < rowMin) rowMin = current[j];
    }
    // Everything in this row already costs more than the budget, so no later row can do better.
    if (rowMin > budget) return budget + 1;
    for (let j = 0; j <= b.length; j += 1) previous[j] = current[j];
  }
  return previous[b.length];
}

/**
 * Similarity of one phrase against one utterance, 0..1.
 *
 * Whole-string comparison is not enough for this domain: an utterance carries an ARGUMENT after the phrase
 * ("remind me to call the bank"). So the score takes the best of:
 *   - whole-string similarity,
 *   - similarity against the utterance's PREFIX of the phrase's length (the phrase-plus-argument case).
 * The prefix form is what lets `remind me to call the bank` match `remind me to` at high confidence while a
 * sentence that merely CONTAINS the words does not.
 */
export function phraseScore(phrase, utterance) {
  const p = normalize(phrase);
  const u = normalize(utterance);
  if (p.length === 0 || u.length === 0) return 0;
  if (u === p) return 1;
  const whole = 1 - editDistance(u, p, Math.max(p.length, 6)) / Math.max(u.length, p.length);
  const prefix = u.startsWith(p) ? 1 : 0;
  const head = u.slice(0, p.length);
  const headScore = u.length > p.length ? 1 - editDistance(head, p, Math.max(p.length, 6)) / Math.max(head.length, p.length) : 0;
  // A prefix match is a strong signal but slightly weaker than an exact one, so it is capped just below 1:
  // an exact phrase must always outrank "the same words followed by more words".
  //
  // The whole-line and head scores are CHARACTER distance, and character distance punishes filler words
  // catastrophically: "verify the workshopp" is one typo away from "verify workshop", but inserting "the "
  // costs four edits, so the score came out at 0.75 - below the bar - and a legitimate typo became a
  // clarification. Word-level scoring fixes that class of failure rather than that one phrase: the words that
  // carry meaning are compared individually, the ones that carry none ("the", "me", "to") are dropped
  // before comparison, and a near-miss inside a word still counts.
  const words = tokenScore(phrase, utterance);
  return Math.max(whole, prefix * 0.97, headScore * 0.96, words * 0.93);
}

// Words that carry no capability signal. Dropping them before comparison is what makes "verify the workshopp"
// and "verify workshop" the same request while keeping "workshop" and "workshop sheets" distinct.
const FILLER = new Set(['the', 'a', 'an', 'to', 'me', 'my', 'i', 'please', 'just', 'now', 'for', 'of', 'on', 'at']);

function contentTokens(text) {
  return normalize(text).split(' ').filter((token) => token.length > 0 && !FILLER.has(token));
}

export function tokenScore(phrase, utterance) {
  const want = contentTokens(phrase);
  const said = contentTokens(utterance);
  if (want.length === 0 || said.length === 0) return 0;
  const used = new Set();
  let matched = 0;
  for (const target of want) {
    let bestSim = 0;
    let bestIndex = -1;
    said.forEach((token, index) => {
      if (used.has(index)) return;
      const distance = editDistance(target, token, Math.max(target.length, 3));
      const similarity = 1 - distance / Math.max(target.length, token.length);
      if (similarity > bestSim) { bestSim = similarity; bestIndex = index; }
    });
    // A word must be substantially right to count - three characters in four, not a shared prefix.
    if (bestSim >= 0.7) { matched += bestSim; used.add(bestIndex); }
  }
  const recall = matched / want.length;
  // Extra words the phrase never asked for are penalised, but only halfway: "sense the whole workspace"
  // is still a sense request. Without this, a one-word phrase would match any longer sentence containing it.
  const precision = used.size / said.length;
  return recall * (0.5 + 0.5 * precision);
}

/**
 * SLOT EXTRACTORS. Each takes the normalised utterance and returns { value, rest } or null.
 *
 * `rest` is what remains after the slot is removed, so the title extractor can run on a string that no longer
 * contains its own time. That ordering is why "remind me to review the deploy at 3pm" yields
 * title="review the deploy" and time="3pm" rather than a title with the time still inside it.
 */

const RELATIVE_DURATION = /\bin\s+(\d{1,3})\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)\b/;
const ABSOLUTE_TIME = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/;
const TOMORROW = /\btomorrow\b(?:\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/;
const TODAY = /\btoday\b(?:\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?/;
// A path is either a directory walk or a bare FILENAME WITH AN EXTENSION. The second form matters: `git diff
// README.md` is a path, and the directory-only pattern silently dropped it, leaving a slotless diff command
// that the server would have refused for a missing argument.
// Case-INSENSITIVE, because a filename is: `README.md` and `Scene.js` are real names, and the pattern has to
// see them to preserve them. Matching case-insensitively and capturing from the ORIGINAL string is what keeps
// the case; matching a lowercased copy and pasting the fragment back is what lost it.
const PATH = /(?:^|\s)((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+|[A-Za-z0-9_.-]+\.[A-Za-z0-9]{1,8})(?=\s|$)/;
const ARTIFACT_ID = /\b(wsc-[0-9a-f]{12}|evo-[a-z0-9]+|wp_[a-z0-9]+|so_[a-z0-9]+)\b/;
const PLAYBOOK_ID = /\b([a-z][a-z0-9]*(?:-[a-z0-9]+)+)\b/;

/** Duration strings the corpus uses, kept literal so a reply can repeat what the owner said. */
export function extractDuration(utterance) {
  const match = RELATIVE_DURATION.exec(normalize(utterance));
  if (!match) return null;
  return { value: match[0].trim(), ms: durationMs(Number(match[1]), match[2]) };
}

function durationMs(count, unit) {
  const u = unit.toLowerCase();
  if (u.startsWith('s')) return count * 1000;
  if (u.startsWith('h')) return count * 3_600_000;
  if (u.startsWith('d')) return count * 86_400_000;
  return count * 60_000;
}

/**
 * Time expressions: "in 20 minutes" (duration), "tomorrow 3pm", "at 9am", "9am", "today 4pm".
 *
 * The CLOCK IS INJECTED. `resolveTime` turns one of these into an absolute ISO instant relative to `now`, so
 * "tomorrow 3pm" means the 3pm after the injected moment - not after whatever the machine's clock says when
 * the test happens to run.
 */
export function extractTime(utterance, { now = new Date() } = {}) {
  const text = normalize(utterance);
  const duration = RELATIVE_DURATION.exec(text);
  if (duration) {
    const ms = durationMs(Number(duration[1]), duration[2]);
    return { value: duration[0].trim(), at: new Date(now.getTime() + ms).toISOString(), kind: 'relative', rest: strip(text, duration[0]) };
  }
  const tomorrow = TOMORROW.exec(text);
  if (tomorrow) {
    const at = new Date(now.getTime());
    at.setDate(at.getDate() + 1);
    const hour = tomorrow[1] === undefined ? 9 : Number(tomorrow[1]);
    const minute = tomorrow[2] === undefined ? 0 : Number(tomorrow[2]);
    const pm = (tomorrow[3] ?? '').toLowerCase() === 'pm';
    at.setHours(pm && hour < 12 ? hour + 12 : hour, minute, 0, 0);
    return { value: tomorrow[0].trim(), at: at.toISOString(), kind: 'absolute', rest: strip(text, tomorrow[0]) };
  }
  const today = TODAY.exec(text);
  if (today) {
    const at = new Date(now.getTime());
    const hour = today[1] === undefined ? 9 : Number(today[1]);
    const minute = today[2] === undefined ? 0 : Number(today[2]);
    const pm = (today[3] ?? '').toLowerCase() === 'pm';
    at.setHours(pm && hour < 12 ? hour + 12 : hour, minute, 0, 0);
    return { value: today[0].trim(), at: at.toISOString(), kind: 'absolute', rest: strip(text, today[0]) };
  }
  const absolute = ABSOLUTE_TIME.exec(text);
  if (absolute) {
    const at = new Date(now.getTime());
    const hour = Number(absolute[1]);
    const minute = absolute[2] === undefined ? 0 : Number(absolute[2]);
    const pm = absolute[3].toLowerCase() === 'pm';
    at.setHours(pm && hour < 12 ? hour + 12 : hour, minute, 0, 0);
    // A time already past today means the next occurrence, which is tomorrow. Saying "3pm" at 4pm and being
    // told it is due an hour ago would be worse than useless.
    if (at.getTime() < now.getTime()) at.setDate(at.getDate() + 1);
    // The captured form keeps the optional leading "at"; the owner said "3pm", so that is the value. The
    // preposition is grammar, not part of the time.
    return { value: absolute[0].trim().replace(/^at\s+/, ''), at: at.toISOString(), kind: 'absolute', rest: strip(text, absolute[0]) };
  }
  return null;
}

function strip(text, fragment) {
  return text.replace(fragment, ' ').replace(/\s+/g, ' ').trim();
}

export function extractPath(utterance) {
  // A PATH IS CASE-SENSITIVE ON DISK, so it must be read from the ORIGINAL text, never from the normalised
  // copy. Two earlier attempts got this wrong in instructive ways, both now covered by tests:
  //   1. reading the normalised (lowercased) string gave "readme.md" for "README.md";
  //   2. recovering case via indexOf into the lowered copy found the first SUBSTRING, so
  //      "apex_app/src/daemon/toast.js" matched at the "app/" inside "apex_app" and yielded
  //      "app/src/daemon/toast.js" - a path that does not exist. Matching the pattern itself against the
  //      original has no such ambiguity.
  const original = typeof utterance === 'string' ? utterance.replace(/\s+/g, ' ').trim() : '';
  const match = PATH.exec(original);
  if (!match) return null;
  return { value: match[1], rest: strip(normalize(original), match[1].toLowerCase()) };
}

export function extractArtifactId(utterance) {
  const match = ARTIFACT_ID.exec(normalize(utterance));
  if (!match) return null;
  return { value: match[1], rest: strip(normalize(utterance), match[1]) };
}

export function extractPlaybookId(utterance) {
  // Only the token AFTER the launch phrase, so "run playbook nightly-triage" does not mistake "playbook"
  // itself for an id, and a hyphenated word elsewhere in a sentence is not picked up.
  const text = normalize(utterance);
  const match = /(?:run|launch|start)\s+(?:the\s+)?playbook\s+([a-z][a-z0-9]*(?:-[a-z0-9]+)*)/.exec(text);
  if (!match) return null;
  return { value: match[1], rest: strip(text, match[1]) };
}

/**
 * Extract the slots a capability declares, in declaration order.
 *
 * `rest` for the title slot is the utterance with every OTHER slot removed, so the title is the words the
 * owner meant and not a bag of leftovers.
 */
export function extractSlots(capability, utterance, { now = new Date() } = {}) {
  const slots = {};
  let working = normalize(utterance);

  // STRUCTURED SLOTS FIRST, FREE TEXT LAST.
  //
  // The first version iterated in declaration order, and `agenda.create` declares `title` before `time`. So
  // the title slot - which consumes everything that is left - swallowed the time: "remind me to review the
  // deploy at 3pm" produced title "review the deploy at 3pm" and NO time slot at all. The owner would have
  // set a reminder with no reminder in it. Ordering is by slot KIND, not by how the registry happens to list
  // them, so a future entry cannot reintroduce the bug by declaring its fields in a different order.
  const FREE_TEXT = new Set([SLOT_TYPES.TITLE, SLOT_TYPES.QUESTION, SLOT_TYPES.LABEL]);
  const ordered = Object.entries(capability.slots ?? {})
    .sort(([, a], [, b]) => Number(FREE_TEXT.has(a)) - Number(FREE_TEXT.has(b)));

  for (const [name, type] of ordered) {
    if (type === SLOT_TYPES.TIME) {
      const found = extractTime(working, { now });
      if (found) {
        slots[name] = found.value;
        slots[`${name}At`] = found.at;
        working = found.rest;
      }
    } else if (type === SLOT_TYPES.PATH) {
      // The ORIGINAL utterance, not `working`: `working` is normalised and therefore lowercased, and a path
      // that has been lowercased is a different file.
      const found = extractPath(utterance);
      if (found) { slots[name] = found.value; working = found.rest; }
    } else if (type === SLOT_TYPES.PLAYBOOK_ID) {
      const found = extractPlaybookId(working);
      if (found) { slots[name] = found.value; working = found.rest; }
    } else if (type === SLOT_TYPES.ARTIFACT_ID) {
      const found = extractArtifactId(working);
      if (found) { slots[name] = found.value; working = found.rest; }
    } else if (type === SLOT_TYPES.TITLE || type === SLOT_TYPES.QUESTION || type === SLOT_TYPES.LABEL) {
      // Built from the ORIGINAL utterance so a filename inside a title keeps its case. Structured slot values
      // are removed by CASE-INSENSITIVE search on that original text, not by index arithmetic on `working`:
      // an earlier attempt sliced the original at offsets measured against the already-shrunk working string,
      // which produced "ackup" for "schedule a backup tomorrow 3pm" and lowercased "Scene.js". Removing each
      // known captured value by pattern has no offsets to get wrong.
      let rest = typeof utterance === 'string' ? utterance.replace(/\s+/g, ' ').trim() : '';
      for (const [, captured] of Object.entries(slots)) {
        if (typeof captured !== 'string' || captured.length < 2) continue;
        const escaped = captured.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        rest = rest.replace(new RegExp(`(?:^|\\s)${escaped}(?=\\s|$)`, 'i'), ' ').replace(/\s+/g, ' ').trim();
      }
      for (const phrase of [...capability.phrases, ...capability.synonyms]) {
        const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const without = rest.replace(new RegExp(`(?:^|\\s)${escaped}(?=\\s|$)`, 'i'), ' ');
        if (without !== rest) { rest = without.replace(/\s+/g, ' ').trim(); break; }
      }
      // Connectors that the phrase or a removed slot left stranded at either end. "remind me to review the
      // deploy at 3pm" loses its time slot and leaves title "review the deploy at" - the reminder would have
      // been called that. A preposition with nothing after it is grammar, not part of the title.
      rest = rest
        .replace(/^(?:to|that|about|for|at|on|in|by)\s+/i, '')
        .replace(/\s+\b(?:at|on|in|by|for|to|and|the|a|an)\s*$/i, '')
        .trim();
      if (rest.length > 0) {
        slots[name] = rest;
        working = '';
      }
    }
  }
  return slots;
}

/**
 * CONVERSATION STATE — what "it", "that", "again" and "undo that" refer to.
 *
 * The state is explicit and expires. An expired reference is NOT resolved to the most recent thing anyway:
 * "do that again" said an hour later, after other operations, would replay the wrong one. It is refused and
 * the owner is asked.
 */
export const DEFAULT_STATE_TTL_MS = 10 * 60 * 1000;

// `now` may return EITHER epoch milliseconds (what `Date.now` does) OR a Date (what `understand` takes). The
// first version assumed milliseconds and did `now() + ttlMs`, so a caller injecting a Date got string
// concatenation instead of addition: the expiry became "Thu Nov 19 2026 ...600000" and the state NEVER
// expired. Two injection styles in one module is a footgun; accepting both removes it.
function toEpoch(now) {
  const value = now();
  return value instanceof Date ? value.getTime() : Number(value);
}

export function createConversationState({ ttlMs = DEFAULT_STATE_TTL_MS, now = () => Date.now() } = {}) {
  let last = null;
  return {
    /** Record an operation that actually ran. `rollback` is the capability that undoes it, when one exists. */
    record({ capabilityId, slots = {}, utterance = null, rollback = null }) {
      const stamp = toEpoch(now);
      last = Object.freeze({
        capabilityId, slots, utterance, rollback,
        at: new Date(stamp).toISOString(),
        expiresAt: new Date(stamp + ttlMs).toISOString(),
        expiresMs: stamp + ttlMs,
      });
      return last;
    },
    /** The last operation, or null when there is none or it has expired. Expiry is stated, never silent. */
    current() {
      if (last === null) return { present: false, reason: 'nothing has run yet' };
      if (toEpoch(now) > last.expiresMs) return { present: false, expired: true, reason: 'the last operation has expired' };
      return { present: true, entry: last };
    },
    clear() { last = null; },
  };
}

const HEDGE = /\b(maybe|perhaps|possibly|might|could|should|would|shall|can i|do i|is it|what if|consider|thinking about)\b/;

// A follow-up is recognised by shape, not by a keyword list that would have to anticipate every phrasing.
const FOLLOW_UP = /^(?:do|run|try)\s+(?:that|it|this|the same)(?:\s+again)?$|^(?:again|same again|once more)$|^again please$/;
const UNDO = /^(?:undo|revert|roll ?back|take back|reverse)\s+(?:it|that|this|the last (?:one|thing|operation))?$|^take the previous one back$/;

export function classifyFollowUp(utterance) {
  const text = normalize(utterance);
  if (UNDO.test(text)) return 'undo';
  if (FOLLOW_UP.test(text)) return 'repeat';
  return null;
}

/**
 * Does a candidate sit dangerously close to a state-changing phrase?
 *
 * This is D3's typo-adjacency rule. "lockdown maybe" contains "lockdown"; "should i lockdown" contains it
 * too; both are one word from an irreversible act and both mean something else. A high fuzzy score is not
 * enough for these - the presence of a HEDGE or a QUESTION around a state-changing phrase forces a
 * clarification.
 */
export function isHedged(utterance) {
  return HEDGE.test(normalize(utterance));
}

/** Is the utterance posed as a question about the capability rather than an instruction to it? */
export function isQuestionAbout(utterance) {
  const raw = typeof utterance === 'string' ? utterance.trim() : '';
  // THE PUNCTUATION MUST BE READ FROM THE RAW LINE. `normalize` strips everything outside
  // [a-z0-9/:.\-+ ] - including the question mark - so checking `normalize(u).endsWith('?')` was a
  // tautology that never fired. "lockdown?" normalised to "lockdown" and executed. The single character
  // that turns an order into a question was being deleted before the question was tested for.
  if (raw.endsWith('?')) return true;
  const text = normalize(raw);
  return HEDGE.test(text) || /^(what|how|why|when|where|who|which|does|do|is|are|can|could|should|tell me about)\b/.test(text);
}

// T-52: runtime phrase extensions - owner-approved phrase patterns from the Evolution Lab.
// Each entry is { phrase, capabilityId }: a phrase that now routes to an EXISTING capability. The
// list is runtime state (data/router-patterns.json), never source; the lab validates, evaluates and
// applies it with backup, drift detection and rollback. The matcher only ever reads it.
let PHRASE_EXTENSIONS = [];

export function setPhraseExtensions(entries) {
  PHRASE_EXTENSIONS = Array.isArray(entries)
    ? entries.filter((e) => e && typeof e.phrase === 'string' && typeof e.capabilityId === 'string'
      && e.phrase.trim().length > 0 && e.phrase.length <= 200 && typeof capabilityById(e.capabilityId) === 'object')
    : [];
  return PHRASE_EXTENSIONS.length;
}

export function getPhraseExtensions() {
  return PHRASE_EXTENSIONS.map((e) => ({ ...e }));
}

/**
 * MATCH. Produces the ranked candidate list for an utterance. Pure: no state, no clock beyond the
 * injected one. `extensions` lets a caller (the Evolution Lab's evaluator) score candidate phrase
 * patterns without touching the live list; it defaults to the approved runtime list.
 */
export function matchCandidates(utterance, { limit = 3, extensions = null } = {}) {
  const text = normalize(utterance);
  if (text.length === 0) return [];
  const extra = extensions === null ? PHRASE_EXTENSIONS : extensions;
  const scored = [];
  for (const capability of CAPABILITIES) {
    let best = 0;
    let bestPhrase = null;
    const phrases = [...capability.phrases, ...capability.synonyms];
    for (const phrase of phrases) {
      const score = phraseScore(phrase, text);
      if (score > best) { best = score; bestPhrase = phrase; }
    }
    for (const entry of extra) {
      if (entry.capabilityId !== capability.capabilityId) continue;
      const score = phraseScore(entry.phrase, text);
      if (score > best) { best = score; bestPhrase = entry.phrase; }
    }
    if (best > 0) scored.push({ capabilityId: capability.capabilityId, capability, score: best, phrase: bestPhrase });
  }
  scored.sort((a, b) => b.score - a.score || a.capabilityId.localeCompare(b.capabilityId));
  return scored.slice(0, Math.max(limit, 3));
}

/**
 * THE DECISION. Tier 0 first, then fuzzy, then the clarification path. Returns an `apex.intent/1` object.
 *
 * `tier` records WHICH tier answered, so a report can say how much reach Tier 1 added without guessing.
 */
export function understand(utterance, {
  now = new Date(), state = null, tier0 = null, limit = 3, extensions = null,
} = {}) {
  const text = normalize(utterance);
  const base = {
    schema: INTENT_SCHEMA,
    utterance: typeof utterance === 'string' ? utterance : '',
    normalized: text,
    intent: null,
    capabilityId: null,
    slots: {},
    confidence: 0,
    tier: null,
    candidates: [],
    needsClarification: false,
  };

  if (text.length === 0) {
    return Object.freeze({ ...base, tier: 0, needsClarification: true, reason: 'an empty line names no intent', candidates: [] });
  }

  // ---- TIER 0: the exact grammar that already shipped, consulted FIRST so this layer only adds reach ----
  if (tier0 !== null) {
    const routed = tier0(utterance);
    if (routed && routed.kind && routed.kind !== 'unmatched' && routed.kind !== 'mission') {
      const capabilityId = routed.action ?? routeKindToCapability(routed);
      // TIER 0 IS A FLOOR ON REACH, NOT AN EXEMPTION FROM THE SAFETY RULE.
      //
      // The exact grammar is deliberately prefix-based, so "lockdown maybe" and "lockdown?" both route as
      // `safety.lockdown` at Tier 0. Consulting that first and trusting it unconditionally meant a HEDGED
      // IRREVERSIBLE ACT executed: the one thing D3 forbids. A state-changing route therefore has to clear
      // the same bar as a fuzzy one, and falls through to the D3 machinery below to do it.
      const floorCapability = capabilityById(capabilityId);
      const floorStateChanging = floorCapability !== null && floorCapability.risk !== RISK.READ;
      if (capabilityId !== null && floorStateChanging && isQuestionAbout(utterance)) {
        // Fall through to Tier 1, which applies the D3 rule and returns a clarification.
      } else if (capabilityId !== null) {
        // Slots are STILL EXTRACTED at Tier 0. The first version returned `slots: {}` here, which handed back
        // a slotless `git diff` and a titleless reminder: the line routed correctly and then could not be
        // executed, because the path and the title are the arguments. A route is not an intent until it
        // carries its arguments.
        const floorSlots = floorCapability === null ? {} : extractSlots(floorCapability, utterance, { now });
        return Object.freeze({
          ...base,
          intent: routed.kind,
          capabilityId,
          slots: floorSlots,
          confidence: 1,
          tier: 0,
          candidates: [{ capabilityId, confidence: 1 }],
          needsClarification: false,
          matched: routed.matched ?? null,
        });
      }
    }
  }

  // ---- FOLLOW-UPS: pronouns resolve against conversation state, and an expired one is refused ----
  const followUp = classifyFollowUp(utterance);
  if (followUp !== null) {
    const current = state === null ? { present: false, reason: 'no conversation state is available' } : state.current();
    if (!current.present) {
      return Object.freeze({
        ...base,
        intent: 'follow-up',
        tier: 1,
        needsClarification: true,
        reason: `${followUp === 'undo' ? 'undo' : 'repeat'} has nothing to refer to: ${current.reason}`,
        candidates: [],
      });
    }
    const target = current.entry;
    if (followUp === 'undo') {
      if (target.rollback === null) {
        return Object.freeze({
          ...base,
          intent: 'follow-up',
          tier: 1,
          needsClarification: true,
          reason: `${target.capabilityId} has no rollback, so there is nothing to undo`,
          candidates: [],
        });
      }
      return Object.freeze({
        ...base,
        intent: 'follow-up',
        capabilityId: target.rollback,
        slots: target.slots ?? {},
        confidence: 1,
        tier: 1,
        candidates: [{ capabilityId: target.rollback, confidence: 1 }],
        needsClarification: false,
        resolvedFrom: { kind: 'undo', of: target.capabilityId, at: target.at },
      });
    }
    return Object.freeze({
      ...base,
      intent: 'follow-up',
      capabilityId: target.capabilityId,
      slots: target.slots ?? {},
      confidence: 1,
      tier: 1,
      candidates: [{ capabilityId: target.capabilityId, confidence: 1 }],
      needsClarification: false,
      resolvedFrom: { kind: 'repeat', of: target.capabilityId, at: target.at },
    });
  }

  // ---- TIER 1: fuzzy match against the registry ----
  const scored = matchCandidates(utterance, { limit, extensions });
  if (scored.length === 0) {
    return Object.freeze({
      ...base,
      intent: null,
      tier: 1,
      needsClarification: true,
      reason: 'nothing in the registry is close to that',
      candidates: [],
      clarificationShape: 'none',
    });
  }

  const top = scored[0];
  const capability = top.capability;

  // A CLARIFICATION MUST OFFER A REAL CHOICE BETWEEN TWO AND THREE THINGS.
  //
  // The first version kept only candidates above the ASK bar. For "asdfgh qwerty" exactly one entry cleared it
  // (0.462), so APEX asked a numbered question with a single number it - the shape of a question with none of
  // the choice. The corpus expects that line to be QUERIED, so the top entry stays even below the bar, and the
  // runners-up are included down to a RELATIVE cut (half the top score) so the options are visibly plausible
  // rather than padding. When nothing else is within a half of the leader, the second and third slots are taken
  // by the next best entries anyway: a menu of one is not a menu, and the owner's reply is what disambiguates.
  const nearTop = scored.filter((entry) => entry.capabilityId !== top.capabilityId
    && entry.score >= Math.max(top.score * 0.5, 0.15));
  const chosen = [top, ...nearTop].slice(0, 3);
  // A MENU OF ONE IS A CONFIRMATION, NOT A CHOICE. When only one capability is plausible - "lockdwn" is one
  // character from "lockdown" and nothing else is within half its score - inventing a second option to hit a
  // count would be padding the question with something the owner plainly did not mean. The question then
  // names that one candidate and asks yes or no; `single` tells the caller which shape it is holding.
  const candidates = chosen.map((entry) => ({
    capabilityId: entry.capabilityId,
    confidence: Number(entry.score.toFixed(3)),
  }));
  const clarificationShape = candidates.length <= 1 ? 'confirm' : 'choose';

  // A modelled capability is never EXECUTED - it is named honestly (D4). It is not a guess; it is a refusal
  // to pretend, so it does not need the state-changing machinery below.
  // Nothing in the registry is close enough to be worth naming, so nothing is named.
  if (top.score < CONFIDENCE_FLOOR) {
    return Object.freeze({
      ...base,
      intent: null,
      tier: 1,
      needsClarification: true,
      reason: 'nothing in the registry is close to that',
      candidates: [],
      clarificationShape: 'none',
    });
  }

  if (capability.needsModel === true) {
    return Object.freeze({
      ...base,
      intent: 'needs-model',
      // NULL, deliberately. `model.required` is not a capability APEX can run - it is the absence of one. The
      // first version put the id here, which made a request for a poem look like a routable command and let it
      // sit in `candidates` beside real ones. The honest answer is a sentence, not an id (D4).
      capabilityId: null,
      confidence: Number(top.score.toFixed(3)),
      tier: 1,
      candidates: candidates.length > 0 ? candidates : [{ capabilityId: capability.capabilityId, confidence: top.score }],
      needsClarification: false,
      reason: 'this needs a model; APEX can name what it can do now without one',
    });
  }

  const slots = extractSlots(capability, utterance, { now });
  const confidence = Number(top.score.toFixed(3));
  const stateChanging = capability.risk !== RISK.READ;

  // ---- D3: THE RULE. A state-changing intent is never proposed or executed on a guess. ----
  //
  // Three separate bars, and the utterance must clear all of them:
  //   1. confidence at or above the action threshold;
  //   2. not hedged or posed as a question about the capability;
  //   3. for an IRREVERSIBLE capability, an exact phrase match - not merely a high score.
  let needsClarification = false;
  let reason = null;
  if (stateChanging) {
    if (isQuestionAbout(utterance)) {
      needsClarification = true;
      reason = 'that is a question about a state change, not an instruction to make one';
    } else if (confidence < CONFIDENCE_ACTION) {
      needsClarification = true;
      reason = `confidence ${confidence} is below the ${CONFIDENCE_ACTION} bar for a state-changing intent`;
    } else if (capability.risk === RISK.IRREVERSIBLE && top.phrase === null) {
      needsClarification = true;
      reason = 'an irreversible act needs an exact phrase, not a near one';
    } else if (capability.risk === RISK.IRREVERSIBLE && top.score < 1) {
      needsClarification = true;
      reason = 'an irreversible act needs an exact phrase, not a near one';
    }
  } else if (confidence < CONFIDENCE_ASK) {
    needsClarification = true;
    reason = `confidence ${confidence} is below the ${CONFIDENCE_ASK} bar, so this is a question`;
  } else if (confidence < CONFIDENCE_ACTION) {
    // A read between the two bars is offered as a numbered choice rather than performed: cheap to get
    // wrong, but the owner should not have to wonder what APEX decided they meant.
    needsClarification = true;
    reason = `confidence ${confidence} is between the ask and action bars, so this is a question`;
  }

  return Object.freeze({
    ...base,
    intent: stateChanging ? 'state-change' : 'read',
    capabilityId: needsClarification ? null : capability.capabilityId,
    slots: needsClarification ? {} : slots,
    confidence,
    tier: 1,
    candidates: candidates.length > 0 ? candidates : [{ capabilityId: capability.capabilityId, confidence }],
    needsClarification,
    ...(needsClarification ? { reason, clarificationShape } : {}),
    // The proposed capability is kept even when clarification is needed, so D3's numbered question can
    // name it. It is NOT proposed for execution - `capabilityId` is null in that case.
    proposed: capability.capabilityId,
    stateChanging,
  });
}

/** Map a Tier-0 route kind onto a registry capability when the route names no action itself. */
function routeKindToCapability(routed) {
  const byKind = {
    sense: 'perception.sense_host',
    health: 'system.doctor',
    briefing: null, // ambiguous: acknowledge routes carry an action, reads carry a route
    workshop: 'workshop.verify',
    git: 'git.status_detailed',
    inspect: 'system.inspect_ports',
    agenda: 'agenda.read',
    'standing-order': 'standing-orders.read',
    playbook: 'playbook.read',
    watchpoint: 'watchpoint.evaluate',
    safety: 'safety.lockdown',
    council: 'council.deliberate',
  };
  return byKind[routed.kind] ?? null;
}

/**
 * D3's numbered clarification text. 2-3 candidates, numbered from 1, each with a one-line title.
 * Never more than three: a list long enough to need scrolling is a list the owner will pick from wrongly.
 */
export function clarificationQuestion(result, { max = 3 } = {}) {
  const options = (result.candidates ?? []).slice(0, max);
  if (options.length === 0) {
    return { text: 'I did not understand that. I can take a reading, run the doctor, show the briefing, or read the agenda.', options: [] };
  }
  const lines = options.map((candidate, index) => {
    const capability = capabilityById(candidate.capabilityId);
    return `${index + 1}. ${capability ? capability.title : candidate.capabilityId}`;
  });
  const lead = result.stateChanging === true
    ? 'That would change something, so I will not guess. Which did you mean?'
    : 'I am not sure which you meant. Which of these?';
  return { text: `${lead}\n${lines.join('\n')}`, options };
}
