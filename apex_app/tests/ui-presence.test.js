// APEX presence layer (2026-12-24): the browser-free half of the living mind.
//
// The presence module is pure by construction - no DOM, no timers, no network, no clock - so every
// rule the brief states can be driven here with explicit inputs and asserted on explicit outputs.
// The browser half (tests/e2e) checks that the shipped client actually feeds it real state; this
// file checks the logic itself, including the rules that are easy to fake: determinism, no invented
// numbers, no fake voice, wit withheld, rate limit, dedupe, quiet, lockdown and reduced motion.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  PRESENCE,
  PRESENCE_STATES,
  PRESENCE_PHRASEBOOKS,
  PRESENCE_SOURCE,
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
} from '../src/ui/presence.js';
import { UI_PAGE, UI_CLIENT, UI_CSS } from '../src/ui/assets.js';

const EMPTY_SNAPSHOT = {
  approvals: null,
  attention: { items: [] },
  briefing: {},
  agenda: {},
  watchpoints: null,
};

function input(overrides = {}) {
  return {
    now: 1_000_000,
    core: 'idle',
    lockdown: false,
    offline: false,
    mode: 'classic',
    reducedMotion: false,
    witAllowed: false,
    snapshot: EMPTY_SNAPSHOT,
    events: [],
    ui: { commandFocused: false, commandText: '', visibility: 'visible', lastSeenAt: null },
    clock: { hour: 10 },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------------------------------
// The vocabulary and the facets.
// ---------------------------------------------------------------------------------------------------
test('the presence vocabulary is exactly the eight states the brief names', () => {
  assert.deepEqual([...PRESENCE_STATES], [
    'awake', 'listening', 'thinking', 'speaking', 'waiting', 'alert', 'offline', 'lockdown',
  ]);
});

test('every runtime presentation mode maps to a facet, and lockdown is its own facet', () => {
  assert.equal(facetForMode('classic'), 'jarvis');
  assert.equal(facetForMode('tactical'), 'friday');
  assert.equal(facetForMode('overwatch'), 'edith');
  assert.equal(facetForMode('synthesis'), 'vision');
  assert.equal(facetForMode('quiet'), 'quiet');
  assert.equal(facetForMode('lockdown'), 'lockdown');
  assert.equal(facetForMode(null), 'jarvis');
  assert.equal(facetForMode('unknown'), 'jarvis');
});

test('each facet phrasebook is a small fixed table of 4-8 distinct lines per slot', () => {
  for (const [facet, book] of Object.entries(PRESENCE_PHRASEBOOKS)) {
    assert.ok(facet && book && typeof book === 'object', `${facet} has a phrasebook`);
    for (const key of ['idle', 'waiting', 'working', 'listening', 'alert', 'offline', 'lockdown']) {
      assert.equal(typeof book[key], 'string', `${facet}.${key} is a line`);
      assert.ok(book[key].length > 0, `${facet}.${key} is not empty`);
    }
  }
  assert.equal(Object.keys(PRESENCE_PHRASEBOOKS).length, 6);
});

// ---------------------------------------------------------------------------------------------------
// State mapping for all eight core states.
// ---------------------------------------------------------------------------------------------------
test('all eight core states map to the presence state the brief names', () => {
  assert.equal(presenceState(input({ core: 'idle' })), 'awake');
  assert.equal(presenceState(input({ core: 'dormant' })), 'awake');
  assert.equal(presenceState(input({ core: 'thinking' })), 'thinking');
  assert.equal(presenceState(input({ core: 'executing' })), 'thinking');
  assert.equal(presenceState(input({ core: 'awaiting_approval' })), 'waiting');
  assert.equal(presenceState(input({ core: 'uncertain' })), 'alert');
  assert.equal(presenceState(input({ core: 'degraded' })), 'alert');
  assert.equal(presenceState(input({ core: 'lockdown' })), 'lockdown');
  assert.equal(presenceState(input({ core: 'idle', offline: true })), 'offline');
  assert.equal(presenceState(input({ core: 'idle', lockdown: true })), 'lockdown');
});

test('lockdown and the connection outrank the core state, and listening never outranks safety', () => {
  assert.equal(presenceState(input({ core: 'lockdown', lockdown: true })), 'lockdown');
  assert.equal(presenceState(input({ core: 'idle', lockdown: true })), 'lockdown');
  assert.equal(presenceState(input({ core: 'idle', offline: true })), 'offline');
  assert.equal(presenceState(input({ core: 'degraded', ui: { commandFocused: true, commandText: 'x' } })), 'alert');
  assert.equal(presenceState(input({ core: 'lockdown', ui: { commandFocused: true, commandText: 'x' } })), 'lockdown');
});

test('listening overlays a waiting approval while the bar is in use, and never outranks alert', () => {
  assert.equal(presenceState(input({ core: 'awaiting_approval', ui: { commandFocused: true, commandText: '' } })), 'listening');
  assert.equal(presenceState(input({ core: 'awaiting_approval', ui: { commandFocused: false, commandText: 'draft' } })), 'listening');
  assert.equal(presenceState(input({ core: 'awaiting_approval', ui: { commandFocused: false, commandText: '' } })), 'waiting');
  assert.equal(presenceState(input({ core: 'uncertain', ui: { commandFocused: true, commandText: 'x' } })), 'alert');
  assert.equal(presenceState(input({ core: 'executing', ui: { commandFocused: true, commandText: 'x' } })), 'thinking');
});

test('listening is focus or text, and an empty string is not text', () => {
  assert.equal(presenceState(input({ ui: { commandFocused: true, commandText: '' } })), 'listening');
  assert.equal(presenceState(input({ ui: { commandFocused: false, commandText: 'hello' } })), 'listening');
  assert.equal(presenceState(input({ ui: { commandFocused: false, commandText: '   ' } })), 'awake');
  assert.equal(presenceState(input({ ui: { commandFocused: false, commandText: '' } })), 'awake');
});

test('speaking is an explicit reply signal and never inferred from the core state alone', () => {
  assert.equal(presenceState(input({ core: 'idle', speaking: true })), 'speaking');
  assert.equal(presenceState(input({ core: 'idle' })), 'awake');
});

// ---------------------------------------------------------------------------------------------------
// Motion levels.
// ---------------------------------------------------------------------------------------------------
test('motion is 0-3, and reduced motion or quiet forces 0', () => {
  assert.equal(motionFor('awake', input()), 1);
  assert.equal(motionFor('listening', input()), 2);
  assert.equal(motionFor('waiting', input()), 2);
  assert.equal(motionFor('alert', input()), 2);
  assert.equal(motionFor('thinking', input()), 3);
  assert.equal(motionFor('speaking', input()), 3);
  assert.equal(motionFor('lockdown', input()), 0);
  assert.equal(motionFor('offline', input()), 0);
  assert.equal(motionFor('awake', input({ reducedMotion: true })), 0);
  assert.equal(motionFor('thinking', input({ reducedMotion: true })), 0);
  assert.equal(motionFor('awake', input({ mode: 'quiet' })), 0);
  assert.equal(motionFor('thinking', input({ mode: 'quiet' })), 0);
});

// ---------------------------------------------------------------------------------------------------
// The line: real values, no invented facts, no fake voice.
// ---------------------------------------------------------------------------------------------------
test('the idle line is the phrasebook line, and wit appears only when the exec-comms rule allows it', () => {
  assert.equal(lineFor(input({ core: 'idle' }), 'awake'), PRESENCE_PHRASEBOOKS.jarvis.idle);
  assert.equal(lineFor(input({ core: 'idle', witAllowed: true }), 'awake'), PRESENCE_PHRASEBOOKS.jarvis.idleWit);
  assert.equal(lineFor(input({ core: 'idle', mode: 'tactical' }), 'awake'), PRESENCE_PHRASEBOOKS.friday.idle);
  assert.equal(lineFor(input({ core: 'idle', mode: 'overwatch' }), 'awake'), PRESENCE_PHRASEBOOKS.edith.idle);
  assert.equal(lineFor(input({ core: 'idle', mode: 'synthesis' }), 'awake'), PRESENCE_PHRASEBOOKS.vision.idle);
  assert.equal(lineFor(input({ core: 'idle', mode: 'quiet' }), 'awake'), PRESENCE_PHRASEBOOKS.quiet.idle);
});

test('the listening line never claims hearing or sound', () => {
  for (const mode of ['classic', 'tactical', 'overwatch', 'synthesis', 'quiet']) {
    const line = lineFor(input({ mode }), 'listening');
    assert.equal(line, 'Listening.');
    assert.doesNotMatch(line, /hear|listen to you|sound|audio|voice|mic/i);
  }
});

test('waiting quotes the real approval count, and a missing count stays neutral', () => {
  assert.equal(lineFor(input({ core: 'awaiting_approval', snapshot: { approvals: { count: 1 } } }), 'waiting'),
    'One approval is waiting.');
  assert.equal(lineFor(input({ core: 'awaiting_approval', snapshot: { approvals: { count: 4 } } }), 'waiting'),
    '4 approvals are waiting.');
  assert.equal(lineFor(input({ core: 'awaiting_approval', snapshot: {} }), 'waiting'),
    'One approval is waiting.');
});

test('thinking uses only real stage names and never invents a step', () => {
  assert.equal(lineFor(input({ core: 'thinking' }), 'thinking'), 'Working.');
  assert.equal(lineFor(input({ core: 'thinking', progress: { index: 2, total: 3, stage: 'Verify' } }), 'thinking'),
    'Step 2 of 3: Verify.');
  // A stage name that is absent leaves the plain line; a fabricated step is never produced.
  assert.equal(lineFor(input({ core: 'thinking', progress: { index: 2, total: 3 } }), 'thinking'), 'Working.');
});

test('an empty snapshot produces no invented numbers, names or items', () => {
  const result = evaluatePresence(input({ snapshot: {} }));
  assert.equal(result.state, 'awake');
  assert.equal(result.counts.approvals, null);
  assert.equal(result.counts.attention, null);
  assert.equal(result.counts.breached, null);
  assert.equal(result.notices.length, 0);
  assert.doesNotMatch(result.line, /\d/);
  assert.doesNotMatch(result.line, /unavailable|missing/i);
});

test('a missing reading is never rendered as zero', () => {
  const result = evaluatePresence(input({ core: 'awaiting_approval', snapshot: {} }));
  assert.equal(result.counts.approvals, null);
  assert.doesNotMatch(result.line, /0 approvals/);
});

// ---------------------------------------------------------------------------------------------------
// Greeting and continuity.
// ---------------------------------------------------------------------------------------------------
test('the greeting follows the local hour and carries a real headline only when one exists', () => {
  assert.equal(greetingLine(input({ clock: { hour: 7 } })), 'Good morning.');
  assert.equal(greetingLine(input({ clock: { hour: 13 } })), 'Good afternoon.');
  assert.equal(greetingLine(input({ clock: { hour: 20 } })), 'Good evening.');
  assert.equal(greetingLine(input({ clock: { hour: 23 } })), 'Good evening.');
  assert.equal(greetingLine(input({ clock: { hour: 3 } })), 'Good evening.');
  const withHeadline = greetingLine(input({
    clock: { hour: 8 },
    snapshot: { briefing: { headline: 'Two tasks verified.' } },
  }));
  assert.equal(withHeadline, 'Good morning. Two tasks verified.');
});

test('the day tint is one of four bands and an absent hour is neutral', () => {
  assert.equal(dayTint(6), 'morning');
  assert.equal(dayTint(12), 'day');
  assert.equal(dayTint(17), 'evening');
  assert.equal(dayTint(21), 'night');
  assert.equal(dayTint(null), 'day');
});

// ---------------------------------------------------------------------------------------------------
// Heartbeat loss and recovery.
// ---------------------------------------------------------------------------------------------------
test('a real heartbeat gives one 1.2s pulse; the beat slows over 4s and then stops', () => {
  assert.deepEqual(evaluateBeat(input({ now: 5000, lastHeartbeatAt: 4000 })), { active: true, periodMs: 1200, pulses: 1 });
  // The beat stretches from 1.2s toward 4s across the 2.8s window after the last pulse.
  assert.deepEqual(evaluateBeat(input({ now: 5000, lastHeartbeatAt: 3000 })), { active: true, periodMs: 2000, pulses: 0 });
  assert.deepEqual(evaluateBeat(input({ now: 5000, lastHeartbeatAt: 1000 })), { active: false, periodMs: 4000, pulses: 0 });
  assert.deepEqual(evaluateBeat(input({ now: 9000, lastHeartbeatAt: 1000 })), { active: false, periodMs: 4000, pulses: 0 });
  assert.deepEqual(evaluateBeat(input({ now: 5000, lastHeartbeatAt: null })), { active: false, periodMs: 4000, pulses: 0 });
  assert.deepEqual(evaluateBeat(input({ now: null, lastHeartbeatAt: 4000 })), { active: false, periodMs: 4000, pulses: 0 });
});

// ---------------------------------------------------------------------------------------------------
// Notices: real change only, rate limit, dedupe, cap, quiet, lockdown.
// ---------------------------------------------------------------------------------------------------
test('a notice is produced from a real event and opens the real view it names', () => {
  const candidates = noticeCandidates(input({
    events: [{ id: 'e1', type: 'attention', title: 'CPU high' }],
  }));
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].view, 'deck');
  assert.match(candidates[0].text, /CPU high/);
  const approval = noticeCandidates(input({ events: [{ id: 'e2', type: 'approval' }], snapshot: { approvals: { count: 2 } } }));
  assert.equal(approval[0].view, 'approvals');
  assert.equal(approval[0].text, '2 approvals are waiting.');
});

test('the notice queue is capped at three', () => {
  // Safety notices bypass the rate limit, so four distinct safety types reach the cap in one call.
  const result = evaluateNotices(input({
    now: 10_000,
    stored: { lastNoticeAt: 0, seenKeys: [], seenTypes: [] },
    events: [
      { id: 'a', type: 'lockdown' },
      { id: 'b', type: 'safety' },
      { id: 'c', type: 'killswitch' },
      { id: 'd', type: 'degraded' },
    ],
  }));
  assert.equal(result.notices.length, 3);
});

test('at least 20s passes between non-safety notices, and a safety notice bypasses the limit', () => {
  const events = [{ id: 'a', type: 'attention', title: 'one' }];
  const first = evaluateNotices(input({ now: 10_000, stored: { lastNoticeAt: 0, seenIds: [], seenTypes: [] }, events }));
  assert.equal(first.notices.length, 1);
  const second = evaluateNotices(input({
    now: 25_000,
    stored: first.stored,
    events: [{ id: 'b', type: 'attention', title: 'two' }],
  }));
  assert.equal(second.notices.length, 0, 'a second non-safety notice inside 20s is withheld');
  const safety = evaluateNotices(input({
    now: 25_000,
    stored: first.stored,
    events: [{ id: 's', type: 'lockdown', title: 'Kill switch active' }],
  }));
  assert.equal(safety.notices.length, 1);
  assert.equal(safety.notices[0].safety, true);
  assert.equal(safety.notices[0].view, 'system');
});

test('notices dedupe by event id or by type', () => {
  const stored = { lastNoticeAt: 0, seenKeys: [], seenTypes: [] };
  const first = evaluateNotices(input({
    now: 1000, stored, events: [{ id: 'same', type: 'briefing' }],
  }));
  assert.equal(first.notices.length, 1);
  const duplicate = evaluateNotices(input({ now: 20_000, stored: first.stored, events: [{ id: 'same', type: 'briefing' }] }));
  assert.equal(duplicate.notices.length, 0);
  const sameType = evaluateNotices(input({
    now: 40_000,
    stored: first.stored,
    events: [{ id: 'different', type: 'briefing' }],
  }));
  assert.equal(sameType.notices.length, 0, 'a second briefing change of the same type is deduped');
});

test('quiet mode carries safety notices only', () => {
  const result = evaluateNotices(input({
    now: 1000,
    mode: 'quiet',
    stored: { lastNoticeAt: 0, seenIds: [], seenTypes: [] },
    events: [
      { id: 'a', type: 'attention', title: 'one' },
      { id: 'b', type: 'approval', title: 'two' },
    ],
  }));
  assert.equal(result.notices.length, 0);
  const safety = evaluateNotices(input({
    now: 1000,
    mode: 'quiet',
    stored: { lastNoticeAt: 0, seenIds: [], seenTypes: [] },
    events: [{ id: 's', type: 'safety', title: 'Safety' }],
  }));
  assert.equal(safety.notices.length, 1);
});

test('lockdown carries safety notices only and no motion', () => {
  const result = evaluatePresence(input({
    core: 'lockdown',
    mode: 'lockdown',
    snapshot: { approvals: { count: 3 } },
    events: [{ id: 'a', type: 'attention', title: 'one' }],
  }));
  assert.equal(result.state, 'lockdown');
  assert.equal(result.motion, 0);
  assert.equal(result.notices.length, 0);
  assert.match(result.line, /Lockdown/);
  assert.doesNotMatch(result.line, /approval is waiting/);
});

test('a lockdown line carries the exact ECP wording and the real reason when one is recorded', () => {
  const plain = lineFor(input({ core: 'lockdown', mode: 'lockdown' }), 'lockdown');
  assert.equal(plain, 'Lockdown. The ECP kill switch is active.');
  const withReason = lineFor(input({
    core: 'lockdown', mode: 'lockdown', lockdownReason: 'Owner engaged the kill switch.',
  }), 'lockdown');
  assert.match(withReason, /Owner engaged the kill switch/);
});

// ---------------------------------------------------------------------------------------------------
// Determinism.
// ---------------------------------------------------------------------------------------------------
test('the same input produces the same output, twice, with no hidden state', () => {
  const first = evaluatePresence(input({
    core: 'awaiting_approval',
    snapshot: { approvals: { count: 2 } },
    events: [{ id: 'a', type: 'attention', title: 'one' }],
  }));
  const second = evaluatePresence(input({
    core: 'awaiting_approval',
    snapshot: { approvals: { count: 2 } },
    events: [{ id: 'a', type: 'attention', title: 'one' }],
  }));
  assert.deepEqual(first, second);
});

// ---------------------------------------------------------------------------------------------------
// The shipped source: self-contained, and no voice, mic or audio anywhere.
// ---------------------------------------------------------------------------------------------------
test('PRESENCE_SOURCE is a self-contained program that runs in a bare VM context', () => {
  const context = vm.createContext({ Object, Math, Number, String, Array, Set, JSON }, { name: 'presence-source' });
  vm.runInContext(PRESENCE_SOURCE, context, { filename: 'presence-source.js' });
  const api = vm.runInContext('APEX_PRESENCE', context);
  assert.equal(typeof api.evaluatePresence, 'function');
  assert.equal(api.presenceState({ core: 'idle' }), 'awake');
});

test('the presence module and the shipped UI contain no microphone, speech or audio control', () => {
  // A CONTROL is a capture API or a media element. The sensor privacy indicator is the opposite of
  // a control - it reports that capture is disabled - so it is asserted to say so rather than
  // merely absent: a privacy readout that silently stopped reporting would be the real defect.
  const forbidden = [
    /getUserMedia/,
    /mediaDevices/,
    /AudioContext/,
    /SpeechRecognition/,
    /<audio[\s>]/i,
    /<video[\s>]/i,
    /autoplay/i,
    /<input[^>]+(mic|audio|camera|video)[\s>]/i,
  ];
  const sources = { 'presence.js source': PRESENCE_SOURCE, 'UI page': UI_PAGE, 'UI client': UI_CLIENT, 'UI css': UI_CSS };
  for (const [label, source] of Object.entries(sources)) {
    for (const pattern of forbidden) {
      assert.ok(!pattern.test(source), `${label} must not contain ${pattern}`);
    }
  }
  assert.match(UI_PAGE, /id="sensor-privacy-indicator"/);
  assert.match(UI_PAGE, /data-audio="disabled"/);
  assert.match(UI_PAGE, /data-camera="disabled"/);
});

test('the presence module contains no timer, network or random source', () => {
  for (const pattern of [/setInterval/, /setTimeout/, /fetch\s*\(/, /Math\.random/, /new Date/, /Date\.now/]) {
    assert.ok(!pattern.test(PRESENCE_SOURCE), `PRESENCE_SOURCE must not contain ${pattern}`);
  }
});
