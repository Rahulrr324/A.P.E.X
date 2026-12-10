// STAGE D CLOSURE - the live understanding gate.
//
// Stage D built `understand()` and `replyForIntent()` and then nothing called them. The command bar still posted
// to `/api/command/dispatch`, the router called `routeLine()` directly, and a line like "lockdown maybe" - which
// the exact grammar matches by PREFIX - executed an irreversible lockdown. A safety rule that exists only in a
// module nothing imports is not a safety rule; it is a comment.
//
// This module is the junction. `dispatch()` consults it BEFORE routing, so every typed line passes the D3 gate:
//
//   * a clear read or a clean exact phrase  -> proceed exactly as before (Tier 0 stays the floor, so reach is
//                                              not reduced and no receipt changes shape for a line that worked);
//   * a state-changing line that is hedged, interrogative, typo-adjacent or low-confidence -> CLARIFY, execute
//                                              nothing, and return numbered choices the owner can answer by digit;
//   * a needs-model line                    -> say it is not available yet (no fake intelligence);
//   * an answer of "1"/"2"/"3"              -> resolve the pending question, then dispatch the chosen line.
//
// The pending question lives in the gate, not in the browser, so answering by number works from the bar, from a
// script, or from the HTTP endpoint without the client having to remember anything.

import { routeLine } from './command-router.js';
import {
  CAPABILITIES, RISK, capabilityById,
} from '../language/registry.js';
import { understand } from '../language/intent.js';
import { REPLY_SCHEMA, TONE, needsModelReply, replyForIntent } from '../language/replies.js';

export const UNDERSTANDING_SCHEMA = 'apex.command.understanding/1';

// A pending clarification expires, exactly as conversation state does. Five minutes is long enough for the owner
// to read a numbered list and type a digit, and short enough that a stale menu cannot be answered by accident
// minutes later after the world moved.
export const PENDING_TTL_MS = 5 * 60 * 1000;

// Digits and words, because both are what people type. "1", "1.", "one", and "option 2" all mean what they say.
const ANSWER = /^\s*(?:option\s+|#)?([1-9])\s*\.?\s*$/i;
const NUMBER_WORD = Object.freeze({ one: '1', two: '2', three: '3' });

function answerIndex(rawLine) {
  const match = ANSWER.exec(rawLine);
  if (match) return Number(match[1]);
  const word = NUMBER_WORD[String(rawLine ?? '').trim().toLowerCase()];
  return word === undefined ? null : Number(word);
}

/**
 * Build the gate. It holds at most ONE pending question - the bar is a single owner typing one line at a time,
 * and a queue of half-answered menus would be a way to lose track of what is about to run.
 */
export function createUnderstandingGate({ now = () => Date.now(), ttlMs = PENDING_TTL_MS } = {}) {
  let pending = null;

  const clock = () => (now() instanceof Date ? now().getTime() : Number(now()));

  function expiry() {
    if (pending === null) return null;
    if (clock() > pending.expiresMs) { pending = null; return null; }
    return pending;
  }

  /**
   * Inspect a line without dispatching it.
   *
   * @returns {{proceed: boolean, line?: string, clarification?: object, understanding: object}}
   *   `proceed: true` means the caller should route the line exactly as it always did.
   *   `proceed: false` means the reply is already decided and nothing may be executed.
   */
  function inspect(rawLine) {
    const line = typeof rawLine === 'string' ? rawLine.trim() : '';

    // ---- AN ANSWER TO A PENDING QUESTION ----
    const index = answerIndex(line);
    const open = expiry();
    if (index !== null && open !== null) {
      const chosen = open.options[index - 1];
      pending = null;
      if (chosen === undefined) {
        // A digit outside the menu is not an answer. The question stays open so the owner can try again, and the
        // reply says how many options there were rather than silently ignoring the line.
        pending = open;
        return {
          proceed: false,
          understanding: Object.freeze({ schema: UNDERSTANDING_SCHEMA, kind: 'answer-out-of-range', utterance: line }),
          reply: {
            schema: REPLY_SCHEMA,
            type: 'clarify',
            tone: open.serious ? open.tone : TONE.NEUTRAL,
            text: `There ${open.options.length === 1 ? 'is 1 option' : `are ${open.options.length} options`}. Choose ${open.options.map((_, i) => i + 1).join(', ')}.`,
            evidence: null,
            options: open.options.map((option, i) => ({ number: i + 1, label: option.label, capabilityId: option.capabilityId })),
            pending: true,
          },
        };
      }
      // THE CHOSEN LINE IS INSPECTED AGAIN. Answering "1" resolves WHICH intent was meant; it does not grant
      // permission to execute something that would still need confirming. For an irreversible capability the
      // confirmation is the point, so it returns one more question rather than running.
      const resolved = inspect(chosen.line, { fromAnswer: true });
      if (resolved.proceed === false) return resolved;
      return { ...resolved, answeredFrom: open.id };
    }

    const route = routeLine(line);
    const understanding = understand(line, { tier0: routeLine, now: new Date(clock()) });
    const cap = understanding.capabilityId === null ? null : capabilityById(understanding.capabilityId);

    // ---- THE SCOPE OF THIS GATE, STATED PLAINLY ----
    //
    // The gate exists to stop a STATE-CHANGING GUESS and to answer a FOLLOW-UP with nothing behind it. It is not
    // a second router. The first version of this file blocked every line `understand()` did not name, which also
    // blocked `mode cinematic`, `toggle overlay`, `show playbooks` and the T-29 pipeline fallback - lines that
    // carry no capability at all and were routed correctly before this stage. That is reach REMOVED, which the
    // charter forbids outright, and six existing tests caught it.
    //
    // So the boundary is drawn by what the line could DO, not by whether the registry recognises it:
    //
    //   * a state-changing capability that D3 would not clear  -> BLOCK, clarify;
    //   * a follow-up ("undo that") with no referent          -> BLOCK, say so honestly;
    //   * everything else                                     -> PROCEED to routeLine, exactly as before.
    //
    // A `needs-model` answer does NOT block a line the router would route. The T-29 pipeline is the component
    // Stage C made responsible for unmatched lines and it is not a model; replacing it here would be Stage D
    // changing another stage's behaviour, not adding reach.

    const routedKind = route.kind;
    const routedReal = routedKind !== 'unmatched' && routedKind !== 'mission';
    const stateChangingProposal = understanding.stateChanging === true
      || (cap !== null && cap.risk !== RISK.READ);

    // ---- A STATE-CHANGING GUESS IS STOPPED ----
    //
    // Covers both shapes: a route the exact grammar would take (prefix-matching "lockdown maybe") and a fuzzy
    // proposal it would not ("lockdwn"). Either way, if D3 did not clear it, nothing executes.
    if (stateChangingProposal && (understanding.needsClarification === true || understanding.capabilityId === null)) {
      const reply = replyForIntent(understanding, {});
      const options = (understanding.candidates ?? []).map((candidate) => {
        const definition = capabilityById(candidate.capabilityId);
        return {
          number: 0,
          label: definition?.title ?? candidate.capabilityId,
          capabilityId: candidate.capabilityId,
          line: definition?.phrases?.[0] ?? candidate.capabilityId,
        };
      }).map((option, i) => ({ ...option, number: i + 1 }));
      if (options.length > 0) {
        pending = {
          id: `ask-${clock()}`,
          options,
          askedAt: new Date(clock()).toISOString(),
          expiresMs: clock() + ttlMs,
          serious: true,
          tone: TONE.APPROVAL,
          line,
        };
      }
      return { proceed: false, understanding, reply: { ...reply, options, pending: options.length > 0 } };
    }

    // ---- A FOLLOW-UP WITH NOTHING TO REFER TO ----
    if (understanding.intent === 'follow-up' && understanding.capabilityId === null) {
      // No menu. "undo that" with nothing recorded has no candidate to offer, and offering the three nearest
      // capability names would invite the owner to answer a question they did not ask.
      return { proceed: false, understanding, reply: { ...replyForIntent(understanding, {}), options: [], pending: false } };
    }

    // ---- A CONFIDENT NEEDS-MODEL ANSWER, ONLY WHERE NOTHING ELSE WOULD ANSWER ----
    //
    // Item 5 of the closure: a reply that mentions a model must say the capability is not available yet. That
    // applies to the line the registry recognises as a model request AND that the router has no route for. When
    // the router DOES route it, the router wins - that is the floor.
    // A MODEL LINE IS NOT INTERCEPTED HERE, AND THAT IS DELIBERATE.
    //
    // `routeLine` sends every unmatched line to the T-29 pipeline (`ROUTE_KIND.MISSION`), so "not routed" never
    // happens - and `summarise the workspace notes` is pinned by an existing test to reach that pipeline and
    // invoke `cognition.run`. The pipeline is deterministic and was made the one component responsible for
    // interpreting an unmatched line in Stage C. Intercepting here would take a route away from it to add
    // nothing, which is exactly the reach-removal the charter forbids.
    //
    // What the closure DOES require is the WORDING: any reply that mentions a model must say the capability is
    // not available yet (Stage G owns the Gateway). That is enforced in `src/language/replies.js` and asserted by
    // `D4-needs-model` / `D5-needs-model-wording`. This branch is kept, unreachable by default, so a caller that
    // configures a router with no pipeline still gets the honest answer instead of silence.
    if (routedKind === 'unmatched' && understanding.intent === 'needs-model' && understanding.confidence >= 0.82) {
      return { proceed: false, understanding, reply: { ...needsModelReply(line), pending: false } };
    }

    return { proceed: true, line, route, understanding };
  }

  return Object.freeze({
    schema: UNDERSTANDING_SCHEMA,
    inspect,
    /** The question the owner still has open, for a UI that wants to redraw it after a refresh. */
    pending: () => expiry(),
    clear: () => { pending = null; },
    /** Exposed for the help palette: the registry is the single source of what the bar can name. */
    capabilities: () => CAPABILITIES.map((cap) => ({
      capabilityId: cap.capabilityId,
      title: cap.title,
      risk: cap.risk,
      needsModel: cap.needsModel === true,
      evidence: cap.evidence,
      phrases: [...cap.phrases],
      synonyms: [...cap.synonyms],
    })),
  });
}
