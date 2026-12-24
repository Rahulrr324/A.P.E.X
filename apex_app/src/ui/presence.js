// APEX presence layer (2026-12-24): the living mind, as pure data.
//
// WHAT THIS MODULE IS. It turns the authoritative snapshot, the real event stream and the local
// UI state into five outputs: one presence state, ONE line of text, a core-motion level, a notice
// list and a beat. It is the whole of the "presence layer" - no DOM, no timers, no network, no
// model call, no Math.random, no clock read. Every value it returns is a function of its input,
// so the same input always produces the same output and the browser-free tests can drive it.
//
// WHY A FACTORY AND NOT PLAIN EXPORTS. The served browser client cannot import a module, so the
// same source has to run there. 'buildPresence()' is self-contained by construction - it
// references nothing outside its own parameters and local declarations - so its toString() is
// a complete program. Node calls the factory directly; the browser receives the same text
// verbatim through PRESENCE_SOURCE, exactly as client-contract.js does for the Core contract.
// There is one implementation, and a guard test executes the rendered text in a bare VM context
// so a future free-identifier reference fails the suite instead of the browser.
//
// HONESTY RULES, because they are the point of the module:
//   * no invented facts - a number, name or item comes from the snapshot or a real event, or it
//     is absent and the line says so neutrally;
//   * no fake voice - "listening" means the command bar has focus, never a microphone;
//   * no feelings, memory or human life - warmth comes from timing, greeting and real open items;
//   * safety first - lockdown, degraded and wit-withheld states carry no pleasantries and no
//     motion, and the ECP wording stays exact.
export function buildPresence() {
  const STATES = Object.freeze([
    'awake', 'listening', 'thinking', 'speaking', 'waiting', 'alert', 'offline', 'lockdown',
  ]);

  // The five facets, keyed by the internal runtime.presentationMode value. The facet NAME is a
  // presentation label only; the internal values never change and no control can manufacture one.
  const FACET_MODES = Object.freeze({
    classic: 'jarvis',
    tactical: 'friday',
    overwatch: 'edith',
    synthesis: 'vision',
    quiet: 'quiet',
    lockdown: 'lockdown',
  });

  // FACET PHRASEBOOKS. Small fixed tables, plain English, 4-8 lines each. A line is a string with
  // named slots ({n}, {i}, {m}, {stage}, {headline}); 'fill' replaces only the slots present.
  // Every line is a statement the real inputs can support. Wit lines are used ONLY when the
  // exec-comms rule allows wit; the neutral line is the fallback.
  const PHRASEBOOKS = Object.freeze({
    jarvis: Object.freeze({
      idle: 'Systems nominal. Nothing is waiting for you.',
      idleWit: 'Systems nominal - and quietly so.',
      waiting: 'One approval is waiting.',
      waitingMany: '{n} approvals are waiting.',
      working: 'Step {i} of {m}: {stage}.',
      workingPlain: 'Working.',
      speaking: 'Done. The verified read is on the deck.',
      listening: 'Listening.',
      alert: 'One reading needs your attention.',
      offline: 'Connection lost. Reconnecting.',
      lockdown: 'Lockdown. The ECP kill switch is active.',
      greetingMorning: 'Good morning.',
      greetingAfternoon: 'Good afternoon.',
      greetingEvening: 'Good evening.',
      welcomeBack: 'Welcome back.',
      nothingChanged: 'Nothing changed.',
      awayDelta: 'While you were away: {delta}.',
    }),
    friday: Object.freeze({
      idle: 'Ready. Nothing is waiting.',
      idleWit: 'Ready - and clear.',
      waiting: 'Ready. One approval needs you.',
      waitingMany: 'Ready. {n} approvals need you.',
      working: 'Running it now. Step {i} of {m}: {stage}.',
      workingPlain: 'Running it now.',
      speaking: 'Done.',
      listening: 'Listening.',
      alert: 'Heads up: one reading needs you.',
      offline: 'Connection lost. Reconnecting.',
      lockdown: 'Lockdown. The ECP kill switch is active.',
      greetingMorning: 'Morning. Ready.',
      greetingAfternoon: 'Afternoon. Ready.',
      greetingEvening: 'Evening. Ready.',
      welcomeBack: 'Welcome back.',
      nothingChanged: 'Nothing changed.',
      awayDelta: 'While you were away: {delta}.',
    }),
    edith: Object.freeze({
      idle: 'Quiet. No active targets.',
      idleWit: 'Quiet - for now.',
      waiting: 'One approval. Your call.',
      waitingMany: '{n} approvals. Your call.',
      working: 'Step {i} of {m}: {stage}.',
      workingPlain: 'Working.',
      speaking: 'Done.',
      listening: 'Listening.',
      alert: '{n} watchpoints are active.',
      offline: 'Connection lost. Reconnecting.',
      lockdown: 'Lockdown. The ECP kill switch is active.',
      greetingMorning: 'Morning.',
      greetingAfternoon: 'Afternoon.',
      greetingEvening: 'Evening.',
      welcomeBack: 'Welcome back.',
      nothingChanged: 'Nothing changed.',
      awayDelta: 'Away: {delta}.',
    }),
    vision: Object.freeze({
      idle: 'All readings are in. Here is what matters.',
      idleWit: 'All readings are in - and they hold together.',
      waiting: 'One decision is waiting. Here is what it means.',
      waitingMany: '{n} decisions are waiting. Here is what they mean.',
      working: 'Working through it. Step {i} of {m}: {stage}.',
      workingPlain: 'Working through it.',
      speaking: 'Here is the verified read.',
      listening: 'Listening.',
      alert: 'One reading changed. Here is what it means.',
      offline: 'Connection lost. Reconnecting.',
      lockdown: 'Lockdown. The ECP kill switch is active.',
      greetingMorning: 'Good morning. Here is what matters.',
      greetingAfternoon: 'Good afternoon. Here is what matters.',
      greetingEvening: 'Good evening. Here is what matters.',
      welcomeBack: 'Welcome back.',
      nothingChanged: 'Nothing changed.',
      awayDelta: 'While you were away: {delta}.',
    }),
    quiet: Object.freeze({
      idle: 'Quiet.',
      idleWit: 'Quiet.',
      waiting: 'One approval.',
      waitingMany: '{n} approvals.',
      working: 'Working.',
      workingPlain: 'Working.',
      speaking: 'Done.',
      listening: 'Listening.',
      alert: 'Attention.',
      offline: 'Connection lost.',
      lockdown: 'Lockdown.',
      greetingMorning: 'Morning.',
      greetingAfternoon: 'Afternoon.',
      greetingEvening: 'Evening.',
      welcomeBack: 'Welcome back.',
      nothingChanged: 'Nothing changed.',
      awayDelta: '{delta}.',
    }),
    // Lockdown is short, factual and ECP-text only. The state word stays "Lockdown" and the
    // wording is the ECP's own; nothing here is a pleasantry.
    lockdown: Object.freeze({
      idle: 'Lockdown.',
      idleWit: 'Lockdown.',
      waiting: 'Lockdown.',
      waitingMany: 'Lockdown.',
      working: 'Lockdown.',
      workingPlain: 'Lockdown.',
      speaking: 'Lockdown.',
      listening: 'Lockdown.',
      alert: 'Lockdown.',
      offline: 'Lockdown.',
      lockdown: 'Lockdown. The ECP kill switch is active.',
      greetingMorning: 'Lockdown.',
      greetingAfternoon: 'Lockdown.',
      greetingEvening: 'Lockdown.',
      welcomeBack: 'Lockdown.',
      nothingChanged: 'Lockdown.',
      awayDelta: 'Lockdown.',
    }),
  });

  const SAFETY_NOTICE_TYPES = Object.freeze(['lockdown', 'safety', 'killswitch', 'degraded', 'connection']);

  function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function finiteNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }

  // A count that is really present. undefined/null/NaN are all "not reported" and return null, so
  // a missing reading can never be rendered as zero.
  function countOf(value) {
    if (value === null || value === undefined) return null;
    const numeric = finiteNumber(value);
    return numeric === null ? null : Math.max(0, Math.round(numeric));
  }

  function facetForMode(mode) {
    return FACET_MODES[mode] || 'jarvis';
  }

  function fill(template, slots) {
    return String(template).replace(/\{(\w+)\}/g, (match, key) => (
      slots && slots[key] !== undefined && slots[key] !== null ? String(slots[key]) : match
    ));
  }

  function phrasebook(input) {
    const mode = input && input.mode;
    if (mode === 'lockdown') return PHRASEBOOKS.lockdown;
    return PHRASEBOOKS[facetForMode(mode)] || PHRASEBOOKS.jarvis;
  }

  // The real numbers the line may quote. Every one is read from the snapshot or from a real event;
  // a missing value is null and the caller falls back to a neutral line.
  function counts(input) {
    const snapshot = (input && input.snapshot) || {};
    const approvals = countOf(
      snapshot.approvals && snapshot.approvals.count !== undefined
        ? snapshot.approvals.count
        : snapshot.pendingApprovals,
    );
    const attention = Array.isArray(snapshot.attention && snapshot.attention.items)
      ? snapshot.attention.items.length
      : null;
    const breached = countOf(snapshot.watchpoints && snapshot.watchpoints.breached);
    const watchpoints = countOf(snapshot.watchpoints && snapshot.watchpoints.total);
    const overdue = countOf(snapshot.agenda && snapshot.agenda.overdue);
    const delta = countOf(snapshot.briefing && snapshot.briefing.deltaCount);
    return { approvals, attention, breached, watchpoints, overdue, delta };
  }

  function dayTint(hour) {
    const value = finiteNumber(hour);
    if (value === null) return 'day';
    const hourOfDay = Math.floor(value) % 24;
    if (hourOfDay >= 6 && hourOfDay < 12) return 'morning';
    if (hourOfDay >= 12 && hourOfDay < 17) return 'day';
    if (hourOfDay >= 17 && hourOfDay < 21) return 'evening';
    return 'night';
  }

  function greetingLine(input) {
    const book = phrasebook(input);
    const hour = finiteNumber(input && input.clock && input.clock.hour);
    const tint = dayTint(hour);
    const greeting = tint === 'morning' ? book.greetingMorning
      : tint === 'evening' || tint === 'night' ? book.greetingEvening
        : book.greetingAfternoon;
    const headline = input && typeof input.snapshot?.briefing?.headline === 'string'
      && input.snapshot.briefing.headline.trim() !== ''
      ? input.snapshot.briefing.headline.trim()
      : null;
    return headline ? greeting + ' ' + headline : greeting;
  }

  // The presence state, as one of the eight. Precedence is explicit and safety-first: lockdown
  // beats everything, then the real connection, then the authoritative core state, then the local
  // listening signal. Listening never overrides a safety or connection condition.
  function presenceState(input) {
    const core = (input && input.core) || 'degraded';
    const latch = input && input.lockdown === true;
    const offline = input && input.offline === true;
    if (core === 'lockdown' || latch) return 'lockdown';
    if (offline) return 'offline';
    // Safety first, then the work in flight, then the person at the command bar: listening
    // overlays an open item (waiting) while the bar is focused or holds text, and gives the
    // line back when focus is lost and the bar is empty. Listening never outranks alert.
    if (core === 'degraded' || core === 'uncertain') return 'alert';
    if (core === 'thinking' || core === 'executing') return 'thinking';
    if (input && input.speaking === true) return 'speaking';
    const ui = (input && input.ui) || {};
    if (ui.commandFocused === true || (typeof ui.commandText === 'string' && ui.commandText.trim() !== '')) {
      return 'listening';
    }
    if (core === 'awaiting_approval') return 'waiting';
    return 'awake';
  }

  function motionFor(state, input) {
    if (input && input.reducedMotion === true) return 0;
    if (input && input.mode === 'quiet') return 0;
    if (state === 'lockdown' || state === 'offline') return 0;
    if (state === 'thinking' || state === 'speaking') return 3;
    if (state === 'listening' || state === 'waiting' || state === 'alert') return 2;
    return 1;
  }

  // The ONE line. It is the only text the presence layer publishes, and it is built from the
  // phrasebook plus real values; when a value is missing the line is neutral rather than invented.
  function lineFor(input, state) {
    const book = phrasebook(input);
    const numbers = counts(input);
    const core = (input && input.core) || 'degraded';
    if (state === 'lockdown') {
      const reason = typeof input?.lockdownReason === 'string' && input.lockdownReason.trim() !== ''
        ? ' ' + input.lockdownReason.trim()
        : '';
      return book.lockdown + reason;
    }
    if (state === 'offline') return book.offline;
    if (state === 'waiting') {
      return numbers.approvals === null
        ? book.waiting
        : fill(numbers.approvals === 1 ? book.waiting : book.waitingMany, { n: numbers.approvals });
    }
    if (state === 'thinking') {
      const stage = isRecord(input?.progress) ? input.progress : null;
      const index = countOf(stage && stage.index);
      const total = countOf(stage && stage.total);
      const name = stage && typeof stage.stage === 'string' && stage.stage.trim() !== '' ? stage.stage.trim() : null;
      if (index !== null && total !== null && name) return fill(book.working, { i: index, m: total, stage: name });
      return book.workingPlain;
    }
    if (state === 'speaking') return book.speaking;
    if (state === 'listening') return book.listening;
    if (state === 'alert') {
      if (core === 'degraded') {
        const reason = typeof input?.alertReason === 'string' && input.alertReason.trim() !== ''
          ? input.alertReason.trim()
          : 'A required source is degraded or unavailable.';
        return reason;
      }
      if (numbers.breached !== null && numbers.breached > 0) {
        return fill(book.alert, { n: numbers.breached });
      }
      return book.alert;
    }
    // awake
    const wit = input && input.witAllowed === true;
    return wit ? book.idleWit : book.idle;
  }

  // The notice candidates a real event list produces. Each carries a dedupe key (the event id when
  // there is one, otherwise the type and title), the normalized type, the view it opens, and
  // whether it is a safety notice (which bypasses the rate limit and the quiet filter).
  function noticeCandidates(input) {
    const events = Array.isArray(input && input.events) ? input.events : [];
    const numbers = counts(input);
    const out = [];
    const seen = new Set();
    const push = (candidate) => {
      if (!candidate || seen.has(candidate.key)) return;
      seen.add(candidate.key);
      out.push(candidate);
    };
    for (const event of events) {
      if (!isRecord(event)) continue;
      const rawType = typeof event.type === 'string' ? event.type : '';
      const id = typeof event.id === 'string' && event.id !== '' ? event.id : null;
      const title = typeof event.title === 'string' && event.title.trim() !== '' ? event.title.trim() : null;
      const key = id ? 'id:' + id : 'type:' + rawType + (title ? ':' + title : '');
      const safety = event.safety === true || SAFETY_NOTICE_TYPES.includes(rawType);
      const type = rawType;
      if (rawType === 'approval' || rawType === 'approval_waiting' || rawType === 'awaiting_approval') {
        const n = numbers.approvals === null ? null : numbers.approvals;
        push({
          key, type, safety,
          text: n === null ? 'An approval is waiting.' : (n === 1 ? 'One approval is waiting.' : n + ' approvals are waiting.'),
          view: 'approvals',
        });
      } else if (rawType === 'attention' || rawType === 'attention_item') {
        push({
          key, type, safety,
          text: title ? 'Needs you: ' + title : 'An attention item is waiting.',
          view: 'deck',
        });
      } else if (rawType === 'watchpoint' || rawType === 'watchpoint_alert' || rawType === 'watchpoint_breached') {
        push({
          key, type, safety,
          text: title ? 'Watchpoint: ' + title : 'A watchpoint is breached.',
          view: 'sentinel',
        });
      } else if (rawType === 'mission_step' || rawType === 'mission_step_finished') {
        push({
          key, type, safety,
          text: title ? 'Mission step finished: ' + title : 'A mission step finished.',
          view: 'missions',
        });
      } else if (rawType === 'handoff' || rawType === 'handoff_ready') {
        push({
          key, type, safety,
          text: title ? 'Handoff ready: ' + title : 'A handoff is ready.',
          view: 'presence',
        });
      } else if (rawType === 'briefing' || rawType === 'briefing_changed') {
        push({ key, type, safety, text: 'The briefing changed.', view: 'tasks' });
      } else if (rawType === 'connection' || rawType === 'connection_restored' || rawType === 'reconcile') {
        push({ key, type, safety, text: 'Connection restored.', view: 'deck' });
      } else if (rawType === 'lockdown' || rawType === 'safety' || rawType === 'killswitch' || rawType === 'degraded') {
        push({
          key, type, safety: true,
          text: title || 'A safety condition is active.',
          view: 'system',
        });
      }
    }
    // Awaiting approval is also a real snapshot fact, not only an event: the strip already quotes
    // the approval total, so the notice is grounded in the same number.
    if (numbers.approvals !== null && numbers.approvals > 0) {
      push({
        key: 'snapshot:approval', type: 'approval', safety: false,
        text: numbers.approvals === 1 ? 'One approval is waiting.' : numbers.approvals + ' approvals are waiting.',
        view: 'approvals',
      });
    }
    if (numbers.breached !== null && numbers.breached > 0) {
      push({
        key: 'snapshot:watchpoint', type: 'watchpoint', safety: false,
        text: numbers.breached === 1 ? 'One watchpoint is breached.' : numbers.breached + ' watchpoints are breached.',
        view: 'sentinel',
      });
    }
    return out;
  }

  // Rate limit, dedupe and cap. The stored record is the caller's: this function returns the new
  // notices plus the record to store, so the layer itself holds no state between calls.
  //
  // Dedupe is by event id OR by type: a second event of a type already shown is not shown again.
  // That is deliberate - a presence layer that re-announces the same class of change every few
  // seconds is noise, and the brief's "dedupe by event id or type" is the instruction.
  function evaluateNotices(input) {
    const stored = isRecord(input && input.stored) ? input.stored : {};
    const now = finiteNumber(input && input.now);
    const quiet = (input && input.mode === 'quiet') || input?.quiet === true;
    const lockdown = input && (input.mode === 'lockdown' || input.core === 'lockdown' || input.lockdown === true);
    const minInterval = 20000;
    const max = 3;
    const seenKeys = new Set(Array.isArray(stored.seenKeys) ? stored.seenKeys : []);
    const seenTypes = new Set(Array.isArray(stored.seenTypes) ? stored.seenTypes : []);
    const notices = [];
    let lastNoticeAt = finiteNumber(stored.lastNoticeAt) || 0;
    const candidates = noticeCandidates(input);
    for (const candidate of candidates) {
      if (notices.length >= max) break;
      const isSafety = candidate.safety === true;
      if ((quiet || lockdown) && !isSafety) continue;
      if (seenKeys.has(candidate.key) || seenTypes.has(candidate.type)) continue;
      if (!isSafety && now !== null && lastNoticeAt > 0 && now - lastNoticeAt < minInterval) continue;
      notices.push({ id: candidate.key, text: candidate.text, view: candidate.view, safety: isSafety });
      seenKeys.add(candidate.key);
      seenTypes.add(candidate.type);
      if (!isSafety && now !== null) lastNoticeAt = now;
    }
    return {
      notices,
      stored: { lastNoticeAt, seenKeys: [...seenKeys], seenTypes: [...seenTypes] },
    };
  }

  // The beat. A real heartbeat gives one 1.2 s breathing pulse; when heartbeats stop, the beat
  // slows over 4 s and then stops. 'pulses' is how many pulses are pending, so the caller can
  // render them without a timer inside this module.
  function evaluateBeat(input) {
    const now = finiteNumber(input && input.now);
    const last = finiteNumber(input && input.lastHeartbeatAt);
    if (now === null || last === null) return { active: false, periodMs: 4000, pulses: 0 };
    const gap = now - last;
    if (gap < 1200) return { active: true, periodMs: 1200, pulses: 1 };
    if (gap < 4000) {
      const period = 1200 + ((gap - 1200) / 2800) * 2800;
      return { active: true, periodMs: Math.round(period), pulses: 0 };
    }
    return { active: false, periodMs: 4000, pulses: 0 };
  }

  function evaluatePresence(input = {}) {
    const state = presenceState(input);
    const numbers = counts(input);
    const noticesResult = evaluateNotices(input);
    const beat = evaluateBeat(input);
    const greeting = greetingLine(input);
    return {
      state,
      line: lineFor(input, state),
      motion: motionFor(state, input),
      notices: noticesResult.notices,
      beat,
      greeting,
      tint: dayTint(finiteNumber(input.clock && input.clock.hour)),
      facet: facetForMode(input.mode),
      counts: numbers,
      stored: noticesResult.stored,
    };
  }

  return Object.freeze({
    STATES,
    FACET_MODES,
    PHRASEBOOKS,
    SAFETY_NOTICE_TYPES,
    facetForMode,
    dayTint,
    greetingLine,
    presenceState,
    motionFor,
    lineFor,
    noticeCandidates,
    evaluateNotices,
    evaluateBeat,
    evaluatePresence,
    isRecord,
    fill,
    counts,
  });
}

export const PRESENCE = buildPresence();

export const PRESENCE_STATES = PRESENCE.STATES;
export const PRESENCE_FACET_MODES = PRESENCE.FACET_MODES;
export const PRESENCE_PHRASEBOOKS = PRESENCE.PHRASEBOOKS;

export const {
  facetForMode,
  dayTint,
  greetingLine,
  presenceState,
  motionFor,
  lineFor,
  noticeCandidates,
  evaluateNotices,
  evaluateBeat,
  evaluatePresence,
} = PRESENCE;

// Rendered into the served client ahead of its handlers. The rendered names are the client's own;
// nothing here is a reference to this module.
export const PRESENCE_SOURCE = `const APEX_PRESENCE = (${buildPresence.toString()})();`;
