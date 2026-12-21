// STAGE A1/A6 (2026-12-01): the scene's gates, and the proof that they can fail.
//
// The charter's 0.5 rule is that a gate is not accepted until a deliberately broken fixture makes it
// FAIL. A gate that has only ever been seen passing is indistinguishable from `return { ok: true }`.
// So every gate below has two cases: one that must pass, and one that must fail for the reason the
// charter names. The failure cases assert on the failure MESSAGE, not just on `ok === false` - a gate
// that fails for an unintended reason is a gate that is not testing what it claims to.
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { UI_CLIENT, UI_PAGE } from '../src/ui/assets.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import {
  evaluateSceneCore,
  evaluateSceneDocumentFit,
  evaluateSceneInteractive,
  evaluateSceneAnimation,
  evaluateHeader,
  evaluateHorizontalOverflow,
  evaluatePanels,
  SCENE_GATES,
  evaluateSceneCoreSize,
  CORE_SAFE_MARGIN_PX,
  CORE_OVERLAP_POINTS,
} from '../src/ui/layout-gates.js';
import {
  RING_LAYERS,
  DEPTH_CURVE,
  STATE_WORDS,
  stateWordFor,
  TICK_COUNT,
  PROGRESS_BLOCKS,
  CELL_RING_MIN_COUNT,
  CORE_STATE_LABELS,
  identitySignalsFrom,
  resolveIdentityWithSignals,
  SCENE_PAGE,
  SCENE_CSS,
  SCENE_CLIENT,
  // STAGE A2 (2026-12-01): the ladder is imported from the shipped registry so the test compares the
  // scene against the app rather than against a copy of itself.
  STEPDOWN_TABLE,
  // STAGE A4: identities.
  IDENTITIES,
  ACCENT_BY_IDENTITY,
  identityFingerprint,
  fingerprintKey,
  resolveIdentity,
  progressPresentation,
  // STAGE A-REV item 0.b.3 / item 5: the CSP probe, so the console gate has a failure it has seen.
  scenePageWith,
  CSP_VIOLATION_PROBE,
  identityStructure,
  SHAPE_BY_IDENTITY,
} from '../src/ui/scene.js';
import { VISUAL_STAGES } from '../src/ui/hud.js';
import { DESK_CLIENT, DESK_CSS, DESK_PAGE } from '../src/ui/desk.js';
import { judgeIdentityStructure } from './e2e/scene-walk.mjs';

import {
  goldenSnapshot,
  serialiseGolden,
  diffGolden,
  seededRandom,
  GOLDEN_SEED,
  GOLDEN_CLOCK_ORIGIN_MS,
  GOLDEN_TOLERANCE,
  frozenFrame,
} from '../src/ui/goldens.js';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const DESKTOP = { width: 1600, height: 900 };
const SCENE_CENTRE_BOX = { x: 660, y: 200, width: 560, height: 560 };

// ---------------------------------------------------------------------------------------------
// A1.1 / A1.2 / A1.3 / A1.4 - the Core: inside, overlapped by nothing, no card, the largest thing.
// ---------------------------------------------------------------------------------------------
test('A1: the Core is inside the viewport with an 8px margin', () => {
  const result = evaluateSceneCore({
    box: SCENE_CENTRE_BOX,
    viewport: DESKTOP,
    points: Array(CORE_OVERLAP_POINTS).fill(true),
    ancestors: [],
    largestOther: { label: 'tracker', width: 300, height: 200 },
  });
  assert.equal(result.ok, true, result.failures.join('; '));
  assert.equal(result.containment.margin, CORE_SAFE_MARGIN_PX);
});

test('A1 BROKEN FIXTURE: a Core 2px from the edge FAILS', () => {
  const result = evaluateSceneCore({
    box: { x: 2, y: 200, width: 560, height: 560 },
    viewport: DESKTOP,
    points: Array(CORE_OVERLAP_POINTS).fill(true),
    ancestors: [],
    largestOther: { label: 'tracker', width: 300, height: 200 },
  });
  assert.equal(result.ok, false, 'a Core at x=2 must not pass an 8px margin');
  assert.match(result.failures.join(' '), /is not inside the viewport/);
});

test('A1 BROKEN FIXTURE: 8 of 9 overlap points covered FAILS', () => {
  const points = Array(CORE_OVERLAP_POINTS).fill(true);
  points[4] = false;
  const result = evaluateSceneCore({
    box: SCENE_CENTRE_BOX, viewport: DESKTOP, points, ancestors: [], largestOther: { label: 'x', width: 10, height: 10 },
  });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /1 of 9 points across the Core are covered/);
});

test('A1 BROKEN FIXTURE: a bordered ancestor is a card box and FAILS', () => {
  const result = evaluateSceneCore({
    box: SCENE_CENTRE_BOX,
    viewport: DESKTOP,
    points: Array(CORE_OVERLAP_POINTS).fill(true),
    ancestors: [{ tag: 'section', id: 'core-card', borderWidthPx: 1, boxShadow: 'none', backgroundColor: 'rgba(0,0,0,0)' }],
    largestOther: { label: 'x', width: 10, height: 10 },
  });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /#core-card has a 1px border/);
});

test('A1 BROKEN FIXTURE: a Core smaller than a card FAILS the area ratio', () => {
  const result = evaluateSceneCore({
    box: { x: 660, y: 200, width: 300, height: 300 },
    viewport: DESKTOP,
    points: Array(CORE_OVERLAP_POINTS).fill(true),
    ancestors: [],
    largestOther: { label: 'event-stream', width: 900, height: 480 },
  });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /core area ratio .* < 1\.0 against "event-stream"/);
});

test('A1: an unmeasured comparison box is a failure, not a pass', () => {
  const result = evaluateSceneCore({
    box: SCENE_CENTRE_BOX, viewport: DESKTOP, points: Array(CORE_OVERLAP_POINTS).fill(true), ancestors: [], largestOther: null,
  });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /unproven/);
});

// ---------------------------------------------------------------------------------------------
// A1.5 - the header is 48px desktop, 44px phone.
// ---------------------------------------------------------------------------------------------
test('A1: header 48px desktop and 44px phone pass', () => {
  assert.equal(evaluateHeader({ height: 48, viewport: DESKTOP }).ok, true);
  assert.equal(evaluateHeader({ height: 44, viewport: { width: 390, height: 844 } }).ok, true);
});

test('A1 BROKEN FIXTURE: the baseline 64px header FAILS on desktop', () => {
  const result = evaluateHeader({ height: 64, viewport: DESKTOP });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /height 64px exceeds 48px/);
});

// ---------------------------------------------------------------------------------------------
// A1.6 - nothing clipped, and no clamp hiding overflow.
// ---------------------------------------------------------------------------------------------
test('A1: a document that fits with no clamp passes', () => {
  const result = evaluateSceneDocumentFit({ scrollHeight: 860, innerHeight: 900, bodyOverflowY: 'visible', htmlOverflowY: 'visible' });
  assert.equal(result.ok, true, result.failures.join('; '));
});

test('A1 BROKEN FIXTURE: overflow:hidden on body FAILS even when the page "fits"', () => {
  const result = evaluateSceneDocumentFit({ scrollHeight: 900, innerHeight: 900, bodyOverflowY: 'hidden' });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /body has overflow-y:hidden/);
  assert.match(result.failures.join(' '), /hidden, not fixed/);
});

test('A1 BROKEN FIXTURE: overflow:clip on html FAILS', () => {
  const result = evaluateSceneDocumentFit({ scrollHeight: 900, innerHeight: 900, htmlOverflowY: 'clip' });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /html has overflow-y:clip/);
});

// ---------------------------------------------------------------------------------------------
// A1.7 - interactive budget, and the rail's own cap.
// ---------------------------------------------------------------------------------------------
const button = (id) => ({ tag: 'button', id, width: 80, height: 28, visible: true, display: 'inline-block', visibility: 'visible', ariaHidden: 'false', pointerEvents: 'auto', opacity: '1', reachedByScroller: false });

test('A1: 12 interactive elements across the page, 3 in the rail, pass', () => {
  const nodes = Array.from({ length: 12 }, (_, i) => button(`n${i}`));
  const rail = nodes.slice(0, 3);
  const result = evaluateSceneInteractive(nodes, { rail });
  assert.equal(result.ok, true, result.failures.join('; '));
  assert.equal(result.count, 12);
  assert.equal(result.railCount, 3);
});

test('A1 BROKEN FIXTURE: 22 interactive elements FAIL the 15 cap', () => {
  const nodes = Array.from({ length: 22 }, (_, i) => button(`n${i}`));
  const result = evaluateSceneInteractive(nodes, { rail: nodes.slice(0, 3) });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /22 interactive elements exceed 15 \(7 over\)/);
});

test('A1 BROKEN FIXTURE: a 13-control rail FAILS its own cap of 12', () => {
  const nodes = Array.from({ length: 10 }, (_, i) => button(`n${i}`));
  const rail = Array.from({ length: 13 }, (_, i) => button(`r${i}`));
  const result = evaluateSceneInteractive(nodes, { rail });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /nav rail has 13 interactive elements, over its cap of 12/);
});

// ---------------------------------------------------------------------------------------------
// A2 - the Core's internals, as counted from the served markup and the gate values.
// ---------------------------------------------------------------------------------------------
test('A2: five independent ring layers, two of them counter-rotating', () => {
  assert.equal(RING_LAYERS.length, 5);
  const forwards = RING_LAYERS.filter((ring) => ring.speed > 0).length;
  assert.equal(forwards < RING_LAYERS.length, true, 'at least one layer must counter-rotate or the rings are one animation');
  assert.equal(new Set(RING_LAYERS.map((ring) => ring.r)).size, 5, 'each layer must have its own radius');
  assert.equal(new Set(RING_LAYERS.map((ring) => ring.speed)).size, 5, 'each layer must have its own speed');
});

test('A2: 72 ticks at distinct angles, and 20 progress blocks', () => {
  assert.ok(TICK_COUNT >= 60, `need >= 60 ticks, have ${TICK_COUNT}`);
  assert.equal(PROGRESS_BLOCKS, 20);
  const angles = new Set();
  for (let i = 0; i < TICK_COUNT; i += 1) angles.add(((i / TICK_COUNT) * 360).toFixed(3));
  assert.equal(angles.size, TICK_COUNT, 'every tick must be at a distinct angle');
});

test('T53: the Core anatomy, state-label ring, palette and real identity signals meet the Step 1 floor', () => {
  assert.ok(CELL_RING_MIN_COUNT >= 24);
  assert.equal(CORE_STATE_LABELS.length, 8);
  assert.deepEqual(CORE_STATE_LABELS, ['IDLE', 'THINKING', 'EXECUTING', 'AWAITING APPROVAL', 'DEGRADED', 'LOCKDOWN', 'INITIALIZING', 'ENGAGED']);
  assert.match(SCENE_PAGE, /class="cell-ring"/);
  assert.match(SCENE_PAGE, /class="dotted-ring"/);
  assert.match(SCENE_PAGE, /class="core-label-ring"/);
  assert.match(SCENE_PAGE, /id="core-word"[^>]*>INITIALIZING/);
  assert.match(SCENE_PAGE, /id="scene-workshop-canvas"[^>]*role="img"/);
  assert.match(SCENE_PAGE, /Evidence tier: unavailable/);
  assert.match(SCENE_CLIENT, /\/api\/workshop\/artifact\?artifactId=/);
  assert.match(SCENE_CLIENT, /Array\.isArray\(artifact\.components\)[\s\S]*Array\.isArray\(artifact\.connections\)/);
  assert.match(SCENE_CLIENT, /not executed/);
  assert.match(SCENE_CLIENT, /ArrowLeft|ArrowRight/);
  assert.equal(IDENTITIES.find((entry) => entry.id === 'ultron').framing,
    'a recorded standing-order routine is active; ECP remains the sole control-plane authority, with no added capability');
  assert.match(SCENE_CLIENT, /stateTag\.setAttribute\('aria-label', why\)/,
    'the complete ULTRON limitation remains accessible when the narrow header truncates visually');
  assert.match(DESK_CLIENT, /document\.documentElement\.setAttribute\('data-identity'/,
    '/desk palette must follow the resolver on the root used by its canvas');
  assert.match(DESK_CSS, /html\[data-identity="tactical"\].*--accent: #FF8A24/);
  assert.match(DESK_CLIENT, /getComputedStyle\(document\.documentElement\)/);
  const sceneWalkSource = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(sceneWalkSource, /name: 'desktop', width: 1600, height: 900/);
  assert.match(sceneWalkSource, /name: 'laptop', width: 1280, height: 720/);
  assert.match(sceneWalkSource, /name: 'tablet', width: 768, height: 1024/);
  assert.match(sceneWalkSource, /name: 'phone', width: 390, height: 844/);
  const serverSource = readFileSync(join(appRoot, 'src', 'ui', 'server.js'), 'utf8');
  assert.match(serverSource, /const portReading = inspected\.ports/);
  assert.match(serverSource, /top: portReading && Array\.isArray\(portReading\.ports\)/);
  assert.equal((SCENE_PAGE.match(/class="core-cell"/g) || []).length, CELL_RING_MIN_COUNT);
  for (const shape of Object.values(SHAPE_BY_IDENTITY)) {
    assert.ok(shape.ringCount >= 5);
    assert.ok(shape.tickCount >= 60);
    assert.ok(shape.blockCount >= 20);
    assert.ok(shape.cellCount >= 24);
  }
  assert.match(SCENE_CSS, /--bg: #05080F/);
  assert.match(SCENE_CSS, /--cyan: #00E5FF/);
  assert.match(SCENE_CSS, /--amber: #FFB000/);
  assert.match(SCENE_CSS, /--red: #E10600/);
  assert.match(SCENE_CSS, /--green: #2BFF88/);
  assert.match(SCENE_CSS, /--ink: #DCEBFF/);
  assert.match(SCENE_CSS, /--muted: #7FA3C7/);
  assert.deepEqual(ACCENT_BY_IDENTITY, {
    classic: 'cyan', tactical: 'orange', overwatch: 'edith', synthesis: 'vision',
    quiet: 'cyan', ultron: 'ultron', engaged: 'engaged',
  }, 'persona aliases and state accents are pinned to the owner palette');
  for (const accent of ['orange', 'edith', 'vision', 'ultron', 'engaged', 'unavailable']) {
    assert.match(SCENE_CSS, new RegExp(`html\\[data-accent="${accent}"\\]`));
  }
  const clientModeSignals = identitySignalsFrom({ state: { runtime: { presentationMode: 'tactical' } } });
  assert.equal(Object.hasOwn(clientModeSignals, 'runtimeMode'), false,
    'client-shaped presentationMode is not a resolver signal');
  assert.equal(resolveIdentityWithSignals({ signals: clientModeSignals }).id, null,
    'without an authoritative identity signal, no persona is invented');
  const historicalRun = identitySignalsFrom({ standingOrders: { orders: [{ enabled: true, runnable: true, runCount: 4 }] } });
  assert.equal(historicalRun.standingOrderRunning, false, 'a past runCount is not evidence of a routine running now');
  assert.equal(resolveIdentityWithSignals({ signals: historicalRun }).id, null);
  const activeRun = identitySignalsFrom({ standingOrders: { orders: [{ enabled: true, runnable: true, running: true, runCount: 4 }] } });
  assert.equal(activeRun.standingOrderRunning, true);
  assert.equal(resolveIdentityWithSignals({ signals: activeRun }).id, 'ultron');
  const incidentSignals = identitySignalsFrom({ state: { perception: { advisories: [{ critical: true, summary: 'critical incident' }] } } });
  assert.equal(resolveIdentityWithSignals({ signals: incidentSignals }).id, 'engaged');
});

test('A2: the eight state words are present and mapped from data', () => {
  assert.deepEqual(STATE_WORDS.map((entry) => entry.word), [
    'INITIALIZING', 'LOCKDOWN', 'ENGAGED', 'DEGRADED', 'EXECUTING', 'THINKING', 'AWAITING APPROVAL', 'IDLE',
  ]);
  assert.equal(stateWordFor({}), 'IDLE');
  assert.equal(stateWordFor({ waiting: 0 }), 'IDLE');
  assert.equal(stateWordFor({ awaiting: 1 }), 'AWAITING APPROVAL');
  assert.equal(stateWordFor({ thinking: true }), 'THINKING');
  assert.equal(stateWordFor({ executing: true }), 'EXECUTING');
  assert.equal(stateWordFor({ degraded: true }), 'DEGRADED');
  assert.equal(stateWordFor({ lockdown: true }), 'LOCKDOWN');
  assert.equal(stateWordFor({ incident: true }), 'ENGAGED');
  assert.equal(stateWordFor({ boot: true }), 'INITIALIZING');
});

test('A2 BROKEN FIXTURE: lockdown outranks every other busy state', () => {
  // A state word that reports THINKING during a lockdown would understate the most important fact on
  // the screen. Precedence is the gate.
  assert.equal(stateWordFor({ lockdown: true, executing: true, thinking: true, awaiting: 3 }), 'LOCKDOWN');
  assert.equal(stateWordFor({ degraded: true, executing: true }), 'DEGRADED');
});

test('A2: the progress arc is bound to a value or is absent - never invented', () => {
  // The client exposes setProgress(null) for "n/a". A gate, not a promise: the served client must
  // contain the null path and must not contain a default percentage.
  assert.match(SCENE_CLIENT, /var progressValue = typeof value === 'number' && Number\.isFinite\(value\)[\s\S]{0,100}Math\.max\(0, Math\.min\(1, value\)\)/);
  assert.doesNotMatch(SCENE_CLIENT, /setProgress\(0\.\d+\)/, 'no hard-coded progress value may be painted at start-up');
});

test('T-50: a delta reply shows the named changes, not just their count', () => {
  // "What changed since this morning?" answered with "3 changes" and nothing else is a number, not an
  // answer. The reply must carry the server-provided summaries (with sources) for up to three changes.
  assert.match(SCENE_CLIENT, /result\.changes\.slice\(0, 3\)/,
    'the scene must take visible change samples from the receipt');
  assert.match(SCENE_CLIENT, /change\.summary[^]*change\.source/,
    'the scene must name each sampled change and its source');
});

test('A2: exactly one animation loop drives the rings, and it is rAF', () => {
  // Exactly one call site may arm the callback. Two armed sites is two loops that drift apart, and the
  // reason they do not visibly collide at 60fps is that they are nearly in step - not that they are safe.
  const rafStarts = (SCENE_CLIENT.match(/requestAnimationFrame\(frame\)/g) || []).length;
  assert.equal(rafStarts, 1, 'there must be exactly one place that arms the frame callback');
  assert.doesNotMatch(SCENE_CLIENT, /setInterval\([^)]*frame/, 'a setInterval driving the frame callback is a second clock');
});

test('A2: reduced motion stops the rotation and still paints the state', () => {
  assert.match(SCENE_CLIENT, /prefers-reduced-motion: reduce/);
  assert.match(SCENE_CLIENT, /if \(!reduced\)/);
  assert.match(SCENE_CSS, /@media \(prefers-reduced-motion: reduce\)/);
});

test('A2: the step-down ladder is the SHIPPED one, not a private copy', () => {
  // This test used to assert `STAGE_FACTOR = [1, 0.85, 0.6, 0.35, 0.15, 0]` - a private ladder that
  // existed only inside the scene. The app already ships one in src/ui/hud.js (VISUAL_STAGES,
  // resolveStepDown), and a second ladder is a second answer to "what does stage 3 drop?" that nothing
  // else in the codebase agrees with. The assertion is now the opposite: the scene must NOT carry its
  // own factors, and the stage table it serves must equal the shipped registry.
  assert.doesNotMatch(SCENE_CLIENT, /STAGE_FACTOR/, 'the scene may not carry a private stage table');
  assert.deepEqual(
    STEPDOWN_TABLE.map((entry) => entry.stage),
    VISUAL_STAGES.map((entry) => entry.stage),
    'the served ladder must be exactly the shipped ladder',
  );
  for (const entry of STEPDOWN_TABLE) {
    const shipped = VISUAL_STAGES.find((candidate) => candidate.stage === entry.stage);
    assert.deepEqual(entry.dropped, shipped.dropped, `stage ${entry.stage} drops exactly what hud.js says it drops`);
  }
  // The ladder ends static, and the last stage is the shipped MAX_STAGE - not a literal 5.
  assert.match(SCENE_CLIENT, /stage >= MAX_STAGE \? 0 :/);
  assert.match(SCENE_CLIENT, /var MAX_STAGE = 5;/);
});

test('A2 BROKEN FIXTURE: a private stage table would be caught', () => {
  // Proof the assertion above can fail: a client carrying the old private table matches the forbidden
  // pattern. (0.5-style mandatory broken-fixture proof.)
  const doctored = SCENE_CLIENT + "\nvar STAGE_FACTOR = [1, 0.85, 0.6, 0.35, 0.15, 0];";
  assert.throws(() => assert.doesNotMatch(doctored, /STAGE_FACTOR/));
});

test('A2: sound is output-only, off by default, and muted by a real control', () => {
  // The earlier version of this test asserted the scene shipped NO audio at all, because at that point
  // the sound control did not exist. A2 adds it, so the assertion moves rather than being deleted: the
  // page must ship a control, ship it OFF, and ship no way to LISTEN.
  assert.doesNotMatch(SCENE_PAGE, /<audio/i, 'a media element is not the mechanism; it is also a second source of truth');
  assert.match(SCENE_PAGE, /id="scene-sound"[^>]*aria-pressed="false"/, 'the mute control starts off');
  // Assert the ATTRIBUTE, not the word: the first version of this line matched /autoplay/i and failed on
  // a comment that said the page has no autoplay. A prose match cannot distinguish an attribute from a
  // sentence about one, and a test that fails on its own explanation teaches the operator to delete the
  // explanation.
  // Any tag carrying an autoplay attribute. Prose ABOUT autoplay is not an attribute, and the previous
  // regex could not tell the two apart.
  const tags = SCENE_PAGE.match(/<[a-z][^>]*>/gi) ?? [];
  const autoTag = tags.filter((tag) => /\sautoplay(\s|=|\/?>)/i.test(tag));
  assert.deepEqual(autoTag, [], 'nothing may play without the owner pressing the control');
  // No capture path of any kind. The scene declares output, never input.
  assert.doesNotMatch(SCENE_CLIENT, /getUserMedia|getDisplayMedia|MediaRecorder|AudioWorklet/, 'the scene must not contain a listening path');
  // The only construction of an AudioContext is behind the control's on-branch.
  const ctxUses = (SCENE_CLIENT.match(/new window\.AudioContext\(\)/g) || []).length;
  assert.equal(ctxUses, 1, 'exactly one AudioContext construction, on the control path');
  assert.match(SCENE_CLIENT, /if \(soundOn && !audioCtx && window\.AudioContext\)/);
});

test('A2: the state word is DERIVED from real reads, not left at its initial value', () => {
  // The gap this closes: the scene shipped with `setState('INITIALIZING', 'reading the machine')` and a
  // comment saying a read was happening, while nothing was ever fetched. A page that shows INITIALIZING
  // forever passes "displays a state word" and tells the owner nothing. The gate is that the client
  // FETCHES the endpoints the words are derived from, and that every branch reads a real field.
  assert.match(SCENE_CLIENT, /fetch\(path/, 'the scene must take a real reading');
  assert.match(SCENE_CLIENT, /'\/api\/state'/, 'the state word reads /api/state');
  assert.match(SCENE_CLIENT, /'\/api\/approvals'/, 'the approval word reads /api/approvals');
  // LOCKDOWN comes from the durable latch field, not from a notion of "looks locked".
  assert.match(SCENE_CLIENT, /state\.killSwitch\.active === true/);
  // AWAITING APPROVAL comes from the queue length.
  assert.match(SCENE_CLIENT, /approvals\.total > 0/);
  // A failed read is DEGRADED with its reason. It may never fall through to IDLE.
  assert.match(SCENE_CLIENT, /setState\('DEGRADED'/, 'a failed read must report DEGRADED');
  assert.match(SCENE_CLIENT, /catch\(function \(error\)/);
});

test('A2 BROKEN FIXTURE: the state word is never IDLE on a failed read', () => {
  // This fixture was WRONG when first written: it stripped ONE `setState('DEGRADED'` call and asserted
  // none remained - but there are two (the failed-read branch and the boot hold), so the doctored copy
  // still matched and the assertion failed against a correct client. A broken fixture that does not
  // break the thing is not proof of anything. It now strips ALL of them, which is the only version of
  // this that demonstrates the gate depends on them.
  const doctored = SCENE_CLIENT.replace(/setState\('DEGRADED'[^;]*;/g, '');
  assert.doesNotMatch(doctored, /setState\('DEGRADED'/, 'with every DEGRADED call removed the gate must not match');
  assert.match(SCENE_CLIENT, /setState\('DEGRADED'/, 'and the real client must still have them');
});

test('P4: authoritative progress readings become real arc values or explicit unavailable/idle states', () => {
  assert.deepEqual(progressPresentation(null), { value: null, reason: 'task progress unavailable' });
  assert.deepEqual(progressPresentation({ available: false, reason: 'task owner unavailable' }),
    { value: null, reason: 'task owner unavailable' });
  assert.deepEqual(progressPresentation({ available: true, activeTasks: 0, completedSteps: 0, totalSteps: 0 }),
    { value: null, reason: 'idle: no active tasks' });
  assert.deepEqual(progressPresentation({ available: true, activeTasks: 1, completedSteps: 1, totalSteps: 4 }),
    { value: 0.25, reason: null });
  assert.deepEqual(progressPresentation({ available: true, activeTasks: 1, completedSteps: 5, totalSteps: 4 }),
    { value: null, reason: 'task progress unavailable — incomplete or inconsistent reading' });
  assert.match(SCENE_CLIENT, /var progressPresentation = function progressPresentation/,
    'the tested data-to-render mapper is the one served to the page');
  assert.match(SCENE_CLIENT, /setProgress\(progressView\.value, progressView\.reason\)/,
    'the mapped reading reaches the renderer without an invented default');
  assert.match(SCENE_CLIENT, /var progressValue = typeof value === 'number' && Number\.isFinite\(value\)[\s\S]{0,100}Math\.max\(0, Math\.min\(1, value\)\)/);
});

// ---------------------------------------------------------------------------------------------
// A3 - boot: a deadline that advances on real checks, and a failure that holds.
// ---------------------------------------------------------------------------------------------
test('A2/A3 SOURCE GUARD: no backtick may appear inside the served templates', () => {
  // This is not a style rule. SCENE_PAGE, SCENE_CSS and SCENE_CLIENT are template literals, so a single
  // backtick inside their text ends the literal early and the module stops parsing - which it did, three
  // times, on a comment that quoted `?quick=1`, on one that quoted `unknown`, and on one that quoted a CI
  // message. Each time the failure surfaced as a SyntaxError in an unrelated test file. The guard is here
  // because the mistake is invisible in a diff and the error message points at the wrong place.
  const source = readFileSync(join(appRoot, 'src', 'ui', 'scene.js'), 'utf8');
  // SCENE_PAGE is now an alias of SCENE_PAGE_BASE (it gained a test-only probe wrapper in item 0.b.3),
  // so the guard looks for the literal itself under either name rather than assuming the old one.
  for (const name of ['SCENE_PAGE_BASE', 'SCENE_CSS', 'SCENE_CLIENT']) {
    const start = source.indexOf(`const ${name} = \``);
    assert.ok(start > 0, `${name} must exist`);
    const body = source.slice(start + `export const ${name} = \``.length);
    const end = body.indexOf('\n`;');
    assert.ok(end > 0, `${name} must be terminated`);
    const text = body.slice(0, end);
    const stray = text.split('\n').findIndex((line) => line.includes('`'));
    assert.equal(stray, -1, `${name} contains a backtick at line ${stray + 1} of the template: ${(text.split('\n')[stray] ?? '').trim().slice(0, 100)}`);
  }
});

// ---------------------------------------------------------------------------------------------
// A6 - goldens: frozen clock, seeded RNG, stated tolerance, wired as a GATE.
// ---------------------------------------------------------------------------------------------
test('A6: the golden is a GATE in the walk, not a library nobody calls', () => {
  // A golden module that no walk calls is a description of an intention. This is the assertion that
  // makes it a gate - the walk must import it, run it per viewport, and push a failure when it differs.
  const walkSource = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walkSource, /from '..\/..\/src\/ui\/goldens\.js'/, 'the walk must import the golden machinery');
  assert.match(walkSource, /diffGolden\(/, 'the walk must actually diff');
  assert.match(walkSource, /golden FAILED/, 'a difference must push a FAILURE');
  assert.match(walkSource, /golden could not run/, 'a golden that could not run must not read as a pass');
  // The EXPECTED side comes from the shipped ring table, not from the page under test - otherwise the
  // golden compares the page to itself and can never fail.
  assert.match(walkSource, /from '..\/..\/src\/ui\/scene\.js'/, 'the expected rings come from the source');
});

test('A6: the page STARTS at the seeded phases the golden models', () => {
  // CI 47483844388: `golden FAILED - ring outer rotation 260.112 vs 5.131` on all five rings at every
  // viewport. frozenFrame() documents the phases as "drawn once, exactly as the client draws them at
  // start-up" - and the client started every ring at 0. The golden was RIGHT and the page was wrong.
  //
  // The check is arithmetic, not a regex: reproduce the client's phase generator and compare it with
  // the golden's model. A regex could match a comment describing the right thing.
  assert.match(SCENE_CLIENT, /phaseRandom\(\) \* 360/, 'the client must draw seeded phases');
  assert.doesNotMatch(SCENE_CLIENT, /return 0; \}\);\)/, 'the client must not start every ring at zero');
  // Same seed, same generator, same order -> the same phases.
  assert.match(SCENE_CLIENT, /var phaseSeed = \d+ >>> 0/, 'the seed must come from GOLDEN_SEED');
  const seed = GOLDEN_SEED >>> 0;
  let state = seed;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const phases = RING_LAYERS.map(() => rand() * 360);
  const modelled = frozenFrame({ rings: RING_LAYERS, stepMs: 0, steps: 0 });
  for (let index = 0; index < phases.length; index += 1) {
    assert.ok(Math.abs(phases[index] - modelled[index].rotation) < 0.001,
      `ring ${RING_LAYERS[index].id}: client ${phases[index].toFixed(3)} vs model ${modelled[index].rotation.toFixed(3)}`);
  }
  // And the walk must freeze the page before comparing, or it compares a moving target.
  const walkSource = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walkSource, /startAngles/, 'the walk must restore the start angles');
  assert.match(walkSource, /THE FREEZE/);
});

test('A6: the clock is frozen, the RNG is seeded, and the tolerance is STATED', () => {
  assert.equal(GOLDEN_CLOCK_ORIGIN_MS, 4000, 'the frozen clock origin');
  assert.equal(typeof GOLDEN_SEED, 'number');
  // Stated, not implied by a magic number at the call site.
  assert.equal(typeof GOLDEN_TOLERANCE.meanChannelDelta, 'number');
  assert.equal(typeof GOLDEN_TOLERANCE.differingPixelFraction, 'number');
  assert.equal(typeof GOLDEN_TOLERANCE.rotationDegrees, 'number');
  assert.match(GOLDEN_TOLERANCE.note ?? '', /stated rather than implied/);
});

test('A6: the pixel comparison is reported as NOT MEASURED, in those words', () => {
  // There is no rasteriser in this harness. The row must say so rather than let a reader assume the
  // stated pixel tolerances were exercised.
  const walkSource = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walkSource, /NOT MEASURED - no rasteriser/);
  assert.match(walkSource, /kind: 'geometry-snapshot'/);
});

test('A6: a drifted ring fails the diff AND is named', () => {
  const expected = goldenSnapshot({ rings: RING_LAYERS, seed: GOLDEN_SEED });
  const drifted = {
    ...expected,
    rings: expected.rings.map((ring, index) => (index === 2 ? { ...ring, rotation: ring.rotation + 10 } : { ...ring })),
  };
  const diff = diffGolden(expected, drifted);
  assert.equal(diff.ok, false);
  assert.ok(diff.differences.some((line) => /ring mid rotation/.test(line)), `the ring must be named: ${diff.differences}`);
});

test('A6 BROKEN FIXTURE: a rotation inside the stated tolerance passes', () => {
  // The tolerance has to mean something in both directions. If it only ever rejected, it would be 0.
  const expected = goldenSnapshot({ rings: RING_LAYERS, seed: GOLDEN_SEED });
  const nudged = {
    ...expected,
    rings: expected.rings.map((ring, index) => (index === 1 ? { ...ring, rotation: ring.rotation + GOLDEN_TOLERANCE.rotationDegrees / 2 } : { ...ring })),
  };
  assert.equal(diffGolden(expected, nudged).ok, true);
});

// ---------------------------------------------------------------------------------------------
// A5 - the phone layout.
// ---------------------------------------------------------------------------------------------
test('A5: the phone Core is ~220px, which is what the charter names', () => {
  // 390x844 is the phone viewport the walk uses. min(46vh, 56vw) = min(388, 218) = 218.
  const W = 390, H = 844;
  const core = Math.min(H * 0.46, W * 0.56);
  assert.ok(core >= 210 && core <= 230, `the phone Core must be ~220px, got ${core.toFixed(0)}`);
  assert.match(SCENE_CSS, /\.core-stage \{ width: min\(46vh, 56vw\); height: min\(46vh, 56vw\); \}/);
});

// ---------------------------------------------------------------------------------------------
// STAGE A TIGHTENING, item 2 - the Core's size sanity band and the room left for the modules.
// ---------------------------------------------------------------------------------------------
test('ITEM 2: the Core diameter is inside min(40vh,28vw)..min(60vh,42vw) at every viewport', () => {
  // The area-ratio gate answers "is the Core the largest thing". It does not answer "is it the right
  // size" - a Core filling the viewport would win the ratio gate outright. This is that second gate.
  const cases = [
    { name: 'desktop', width: 1600, height: 900, css: [0.56, 0.40] },
    { name: 'laptop', width: 1280, height: 720, css: [0.56, 0.40] },
  ];
  for (const c of cases) {
    const core = Math.min(c.height * c.css[0], c.width * c.css[1]);
    const verdict = evaluateSceneCoreSize({ box: { width: core, height: core }, viewport: { width: c.width, height: c.height } });
    assert.equal(verdict.ok, true, `${c.name}: ${verdict.failures.join('; ')}`);
  }
  // The shipped stylesheet must declare the size the arithmetic above assumes.
  // The rule spans two lines in the served stylesheet, so the assertion tolerates the newline rather
  // than demanding a formatting the file does not use.
  assert.match(SCENE_CSS, /\.core-stage \{\s*width: min\(56vh, 40vw\); height: min\(56vh, 40vw\);/);
});

test('ITEM 2 (residual item 2): desktop has a band and the phone has its OWN band, 180-260px', () => {
  // Two bands, because one band cannot serve both.
  //
  // The desktop band is min(40vh,28vw)..min(60vh,42vw). Applied to a 390x844 phone that produces
  // 109-164px, which contradicts A5's ~220px Core - CI 47507273226 failed on exactly that, and the gate
  // was wrong rather than the layout.
  //
  // The phone then had a "target" of 190-230px, which was A5's number plus a hand-drawn margin. The
  // owner asked for about 180-260px, and a band drawn independently of the measurement is a gate while a
  // band drawn around the measurement is only a description of it. So: 180-260, stated first.
  const phone = evaluateSceneCoreSize({ box: { width: 218, height: 218 }, viewport: { width: 390, height: 844 } });
  assert.equal(phone.ok, true, phone.failures.join('; '));
  assert.equal(phone.bandApplies, true, 'the phone has a band; claiming it has none was the old answer');
  assert.equal(phone.bandKind, 'phone');
  assert.equal(phone.min, 180);
  assert.equal(phone.max, 260);

  // Both ends of the phone band fail when broken, and the message names the end.
  const under = evaluateSceneCoreSize({ box: { width: 179, height: 179 }, viewport: { width: 390, height: 844 } });
  assert.equal(under.ok, false);
  assert.match(under.failures.join(' '), /under the 180px floor/);
  const over = evaluateSceneCoreSize({ box: { width: 300, height: 300 }, viewport: { width: 390, height: 844 } });
  assert.equal(over.ok, false);
  assert.match(over.failures.join(' '), /exceeds 260px/);

  // The edges of the band PASS, so the band is inclusive and the tests above are testing the band rather
  // than an accident of where the fixture numbers landed.
  for (const edge of [180, 260]) {
    const at = evaluateSceneCoreSize({ box: { width: edge, height: edge }, viewport: { width: 390, height: 844 } });
    assert.equal(at.ok, true, `${edge}px must be inside the phone band: ${at.failures.join('; ')}`);
  }

  // The viewport can LOWER the phone ceiling (a Core wider than the screen is never right) but never
  // raise it above 260: the band is the rule and the viewport is a constraint on top of it.
  const narrow = evaluateSceneCoreSize({ box: { width: 200, height: 200 }, viewport: { width: 200, height: 800 } });
  assert.ok(narrow.max < 260, 'a 200px viewport must lower the ceiling');
  assert.equal(narrow.ok, false, 'a 200px Core in a 200px viewport is not contained');

  // Desktop still reports its own band, distinctly.
  const desktop = evaluateSceneCoreSize({ box: { width: 504, height: 504 }, viewport: { width: 1600, height: 900 } });
  assert.equal(desktop.bandApplies, true);
  assert.equal(desktop.bandKind, 'desktop');
});

test('ITEM 2: the Core is NOT pinned to the ceiling of its own band', () => {
  // The stylesheet used min(60vh,42vw) - exactly the top of the band. 540px at 1600x900 is IN range,
  // and it has ZERO headroom, which is a layout that passes for the wrong reason: any increase fails.
  const H = 900, W = 1600;
  const ceiling = Math.min(H * 0.6, W * 0.42);
  const shipped = Math.min(H * 0.56, W * 0.40);
  assert.ok(ceiling - shipped >= 24, `at least 24px of headroom under the ceiling, got ${ceiling - shipped}`);
  // And it is still large: at least 50% of the band's height.
  assert.ok(shipped / H >= 0.5, `the Core is still dominant, got ${(shipped / H * 100).toFixed(1)}% of height`);
});

test('ITEM 2 BROKEN FIXTURE: an oversized Core FAILS, and so does an undersized one', () => {
  const viewport = { width: 1600, height: 900 };
  const over = evaluateSceneCoreSize({ box: { width: 700, height: 700 }, viewport });
  assert.equal(over.ok, false);
  assert.match(over.failures.join(' '), /over the 540px ceiling/);
  const under = evaluateSceneCoreSize({ box: { width: 200, height: 200 }, viewport });
  assert.equal(under.ok, false);
  assert.match(under.failures.join(' '), /under the 360px floor/);
});

test('ITEM 2: the area left for the modules is MEASURED, not asserted by assertion', () => {
  // "Modules around the Core" is a claim about leftover area. It is published per viewport so the
  // owner can see the number rather than take the phrase on trust.
  const verdict = evaluateSceneCoreSize({
    box: { width: 504, height: 504 },
    viewport: { width: 1600, height: 900 },
  });
  assert.equal(verdict.ok, true);
  assert.ok(verdict.moduleAreaFraction > 0.7,
    `at least 70% of the band must be left for the modules, got ${(verdict.moduleAreaFraction * 100).toFixed(1)}%`);
  // The goldens row and the annotation both carry it; the row is asserted by the collected test.
});

test('P5: identity is runtime-derived and no manual selector remains', () => {
  assert.match(SCENE_CLIENT, /fetch\(['\"]\/scene\/identity['\"]/,
    'the scene must refresh identity from its same-origin runtime endpoint');
  assert.doesNotMatch(SCENE_CLIENT, /identitySelect|localStorage\.setItem\(['\"]apex\.scene\.identity/,
    'the page must not expose a selector or persist a manually chosen persona');
  assert.doesNotMatch(SCENE_PAGE, /<select[^>]*identity/i);
});

test('ITEM 4: the identity spec reads the create response the route actually returns', () => {
  // CI 47514607505: three of the four identity tests passed once t48 had a real browser, and the one
  // that failed did so because it read `created.body.order.id`. The standing-order create route answers
  // with the ORDER ITSELF - { schema, orderId, trigger, action, ... } - so that expression was
  // `undefined`, the invoke URL became /api/standing-orders/undefined/invoke, and the poll waited 20 s
  // for an ULTRON that could never arrive. Pinned here, on the source, because the shape is the whole
  // failure: a spec that guesses a response shape fails in a way that looks like the product.
  const specSource = readFileSync(join(appRoot, 'tests', 'e2e', 't48-identity-states.spec.mjs'), 'utf8');
  assert.match(specSource, /created\.body\?\.orderId/, 'the id must be read from the body the route returns');
  assert.doesNotMatch(specSource, /created\.body\?\.order\?\.id/, 'the envelope that never existed must be gone');
  assert.match(specSource, /expect\(orderId\)\.toMatch\(\/\^so_\//, 'and the id it gets must look like an id');
});

test('ITEM 3: a visually-hidden skip link is NOT counted as an interactive', () => {
  // Found by the selector list this item added. The desktop list came out as `a, button, input,
  // button, select` and the `a` was the skip link: 1px x 1px, clipped, invisible until focused. It is
  // correct accessibility and it does not occupy the screen, so it is not a control on the first screen.
  //
  // This is asserted on BEHAVIOUR, through the same gate the browser walk scores with, because the
  // first version of this test read the walk's source for a regex and passed while CI still counted the
  // skip link: the walk had two counters and only one was fixed. A source-shaped assertion cannot see
  // that. This one cannot miss it.
  const skipLink = {
    tag: 'a', id: null, className: 'skip-link', selector: 'a.skip-link',
    width: 1, height: 1, clipPath: 'inset(50%)', inViewport: true,
  };
  const sound = { tag: 'button', id: 'scene-sound', className: 'badge', selector: 'button#scene-sound.badge', width: 32, height: 32 };
  const input = { tag: 'input', id: 'scene-input', className: null, selector: 'input#scene-input', width: 300, height: 32 };
  const verdict = evaluateSceneInteractive([skipLink, sound, input], { rail: [] });
  assert.equal(verdict.count, 2, 'the skip link must not be counted');
  assert.deepEqual(verdict.counted.map((node) => node.selector), ['button#scene-sound.badge', 'input#scene-input']);
  // Every counted entry carries its identity, so the published list is READABLE - the defect the owner
  // actually hit was a list of five anonymous entries.
  for (const entry of verdict.counted) assert.ok(entry.selector, 'each counted entry must name itself');
  // The exclusion is NAMED rather than silently dropped, so the count stays auditable.
  assert.equal(verdict.excluded.length, 1);
  assert.equal(verdict.excluded[0].selector, 'a.skip-link');
  assert.match(verdict.excluded[0].reason, /visually hidden/);
  // A 1px box that is NOT clipped is still counted: the rule is tiny AND hidden, not tiny alone, so a
  // genuinely small control is not swept up by accident.
  const tinyButVisible = { tag: 'button', id: 'tiny', width: 1, height: 1, selector: 'button#tiny' };
  assert.equal(evaluateSceneInteractive([tinyButVisible], { rail: [] }).count, 1);
  // And the skip link is still in the page, still focusable: excluded from a COUNT, not removed.
  assert.match(SCENE_PAGE, /class="skip-link" href="#main-content"/);
});

test('A5: the phone header is 44px', () => {
  assert.match(SCENE_CSS, /@media \(max-width: 720px\) \{\s*\.scene-header \{ height: 44px; min-height: 44px; max-height: 44px;/);
});

test('A5: the input is the LAST thing before the bottom edge, below the tab bar', () => {
  // Thumb reach is the requirement, and it is a DOM-order requirement as much as a visual one: the tab
  // bar must come before the command line so the input sits closest to the bottom edge.
  const tabsAt = SCENE_PAGE.indexOf('id="scene-tabs"');
  const formAt = SCENE_PAGE.indexOf('id="scene-command"');
  assert.ok(tabsAt > 0, 'the tab bar must exist');
  assert.ok(formAt > 0, 'the command line must exist');
  assert.ok(tabsAt < formAt, 'the tab bar comes BEFORE the input, putting the input nearest the thumb');
});

test('A5: the tab bar is a phone control only, and its buttons really move focus', () => {
  assert.match(SCENE_CSS, /\.scene-tabs \{ display: none; \}/, 'hidden above the phone breakpoint');
  assert.match(SCENE_CSS, /\.scene-tabs \{\s*display: flex;/, 'shown inside the phone breakpoint');
  // Every button names a module that exists. A tab pointing at nothing is a dead control.
  const targets = [...SCENE_PAGE.matchAll(/data-target="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(targets.length >= 3, `the bar must have at least three sections, got ${targets.length}`);
  for (const id of targets) {
    assert.ok(SCENE_PAGE.includes(`id="${id}"`), `tab target #${id} must exist in the markup`);
  }
  // The handler focuses the target. It must NOT hide the other modules - a reading that is present but
  // unreachable is the failure the charter names.
  assert.match(SCENE_CLIENT, /target\.setAttribute\('tabindex', '-1'\)/);
  assert.match(SCENE_CLIENT, /target\.focus\(/);
  assert.doesNotMatch(SCENE_CLIENT, /classList\.add\('hidden'\)/, 'tabs may not hide modules to fake a section switch');
});

test('A5: no overflow clamp on the document or the main band', () => {
  // 0 horizontal overflow is an A5 gate, and the one way a stylesheet can HIDE an overflow rather than
  // fix it is `overflow: hidden` on an ancestor. This assertion was first written against the WHOLE
  // stylesheet and failed on `.scene-header { overflow: hidden }`, which is correct and unrelated: a
  // header that must not wrap legitimately clips its own overflow. The clamp that matters is on the
  // document and the layout band, because those are what the A1/A5 document gates measure.
  const blocks = [...SCENE_CSS.matchAll(/([^{}]+)\{([^}]*)\}/g)];
  const clamped = [];
  for (const [, selector, body] of blocks) {
    if (!/overflow(-x)?:\s*(hidden|clip)/.test(body)) continue;
    const sel = selector.trim();
    // Only these selectors would hide a PAGE-level overflow. Anything else is scoped to its own box.
    if (/(^|,)\s*(html|body|html,\s*body|\.scene-main)\s*(,|$)/.test(sel)) clamped.push(`${sel} -> ${body.trim()}`);
  }
  assert.deepEqual(clamped, [], `no document-level clamp may exist: ${clamped.join(' ; ')}`);
  // And specifically: the walk reads computed overflow-y on html and body, so neither may be hidden.
  assert.doesNotMatch(SCENE_CSS, /html,\s*body \{[^}]*overflow:\s*(hidden|clip)/);
});

test('A5: the phone modules keep a REAL scroller (F-02), not a clip', () => {
  assert.match(SCENE_CSS, /\.module-body \{ list-style: none; margin: 0; padding: 0; overflow-y: auto;/);
});

test('P4-P6 review contract: exact shared palette, centered marks, and 2px geometry', () => {
  const expected = ['#05080F', '#00E5FF', '#FFB000', '#E10600', '#2BFF88', '#DCEBFF', '#7FA3C7',
    '#9A7BFF', '#56616D', '#FF4D27', '#FF8A24'];
  for (const [name, css] of [['/scene', SCENE_CSS], ['/desk', DESK_CSS]]) {
    const activeCss = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const found = [...new Set(activeCss.match(/#[0-9a-fA-F]{6}/g) || [])].map((color) => color.toUpperCase()).sort();
    assert.deepEqual(found, [...expected].sort(), `${name} uses only the exact palette`);
    const allowedRgb = new Set(['5,8,15', '0,229,255', '255,176,0', '225,6,0',
      '43,255,136', '220,235,255', '127,163,199', '181,248,245', '154,123,255',
      '86,97,109', '255,77,39', '255,138,36']);
    for (const match of activeCss.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
      const channels = match.slice(1).join(',');
      assert.ok(allowedRgb.has(channels), `${name} has a non-palette RGB literal ${channels}`);
    }
    if (name === '/desk') assert.match(css, /--radius:\s*2px/);
    assert.doesNotMatch(css, /border-radius:\s*(?:[3-9]|[1-9][0-9]+)px|border-radius:\s*999px/,
      `${name} uses 2px corners except intentional circles`);
  }
  const luminance = (hex) => {
    const channels = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
      .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const bg = luminance('#05080F');
  for (const foreground of ['#00E5FF', '#FFB000', '#2BFF88', '#DCEBFF', '#7FA3C7']) {
    assert.ok((luminance(foreground) + 0.05) / (bg + 0.05) >= 4.5,
      `${foreground} meets 4.5:1 on the void background`);
  }
  assert.doesNotMatch(SCENE_CSS, /color:\s*var\(--red\)/, 'red is a signal accent, not small text');
  assert.doesNotMatch(DESK_CSS, /color:\s*var\(--critical\)/, 'critical red is not used as small text');
  assert.match(SCENE_PAGE, /class="scene-wordmark"[^>]*>APEX</);
  assert.match(SCENE_CSS, /\.scene-wordmark\s*\{[^}]*text-align:\s*center/);
  assert.match(SCENE_CSS, /\.core-word\s*\{[^}]*text-align:\s*center/);
  assert.match(SCENE_CSS, /\.module-stamp::before\s*\{\s*content:\s*attr\(data-tier\) " · ";\s*\}/,
    'the evidence tier and live age have an explicit separator, not "measurednow"');
  assert.ok(DESK_PAGE.includes('NOT READY FOR CUTOVER') && DESK_PAGE.includes('data-provisional="true"'));
});

// ---------------------------------------------------------------------------------------------
// A4 - identities: six of them, distinct fingerprints, and a presentation that cannot authorize.
// ---------------------------------------------------------------------------------------------
test('A3/WALK: the scene walk WAITS for boot to settle before measuring', () => {
  // CI 47470565404 measured three viewports while the A3 boot overlay was still up and reported
  // `core FAILED - 9 of 9 points across the Core are covered by another element` on all three. The
  // message was true and it was about the boot screen. Measuring a page during its own start-up
  // measures the start-up.
  const walkSource = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walkSource, /data-boot/, 'the walk must read the boot state');
  assert.match(walkSource, /'done'/, 'the walk must wait for the done state');
  assert.match(walkSource, /the boot sequence HELD at DEGRADED/, 'a held boot must fail the walk BY NAME');
  assert.match(walkSource, /did not settle within/, 'a boot that never settles must fail, not continue');
  // The wait must be bounded. An unbounded wait on a page that never boots is a suite that hangs.
  assert.match(walkSource, /budgetMs = 8000/);
});

test('P5: all five allowed persona labels map from runtime modes; status identities stay separate', () => {
  const runtime = IDENTITIES.filter((entry) => entry.stateDriven === false);
  assert.equal(runtime.length, 5, 'five runtime-derived persona modes');
  assert.deepEqual(runtime.map((entry) => entry.persona).sort(), ['EDITH', 'FRIDAY', 'JARVIS', 'JARVIS', 'VISION']);
  assert.deepEqual([...new Set(IDENTITIES.map((entry) => entry.persona).filter(Boolean))].sort(),
    ['EDITH', 'FRIDAY', 'JARVIS', 'ULTRON', 'VISION'], 'only the five allowed persona names are emitted');
  assert.ok(IDENTITIES.some((entry) => entry.persona === 'ULTRON' && entry.drivenBy === 'standing-order-running'),
    'ULTRON is allowed only as a real running-routine state');
  assert.ok(runtime.every((entry) => entry.drivenBy === null), 'presentation modes are runtime signals, not selectable UI state');

  const driven = IDENTITIES.filter((entry) => entry.stateDriven === true);
  assert.deepEqual(driven.map((entry) => entry.persona).sort((a, b) => String(a).localeCompare(String(b))), [null, 'ULTRON'],
    'ENGAGED is a separate status and is not a persona label');
  const byId = Object.fromEntries(driven.map((entry) => [entry.id, entry.drivenBy]));
  assert.equal(byId.ultron, 'standing-order-running');
  assert.equal(byId.engaged, 'critical-incident');
  assert.equal(IDENTITIES.length, 7, '5 runtime personas + 2 state-driven render states');
});

test('A4: every fingerprint DIFFERS', () => {
  // This is the gate that stops "six identities" from being six labels over one screen. The
  // fingerprint is built from rendered values - accent, ring directions, motion scale - so identical
  // rendering produces identical fingerprints and fails here.
  const keys = IDENTITIES.map((entry) => fingerprintKey(identityFingerprint(entry.id)));
  assert.equal(new Set(keys).size, IDENTITIES.length,
    `${IDENTITIES.length} distinct fingerprints, got: ${keys.join(' / ')}`);
  // ULTRON and ENGAGED are the pair most at risk of colliding, because both are state-driven and both
  // freeze or accelerate the decoration. Assert them against each other explicitly.
  assert.notEqual(fingerprintKey(identityFingerprint('ultron')), fingerprintKey(identityFingerprint('engaged')));
});

test('A4 BROKEN FIXTURE: two identities rendering identically WOULD collide', () => {
  // Proof the fingerprint is derived from rendered values rather than the id: force two identities to
  // render the same way and their keys must collide.
  const a = identityFingerprint('classic');
  const forced = { ...a, id: 'tactical' };   // same accent, same directions, same scale - only the id differs
  const key = (fingerprint) => [fingerprint.persona, fingerprint.accent,
    fingerprint.ringDirections.join(','), String(fingerprint.motionScale), String(fingerprint.stateDriven)].join('|');
  assert.equal(key(a), key(forced), 'rendering alone must be what distinguishes them, not the id');
  assert.notEqual(fingerprintKey(a), fingerprintKey(forced), 'and the id is still part of the published key');
});

test('A4: a LOCKDOWN persona is derived from runtime state, independently of any selection', () => {
  for (const entry of IDENTITIES) {
    const resolved = resolveIdentity({ lockdown: true });
    assert.equal(resolved.id, 'overwatch', `lockdown must win over ${entry.id}`);
    assert.equal(resolved.locked, true);
    assert.equal(resolved.preview, false, 'a lockdown identity is not a preview; it is the state');
  }
});

test('P5: persona states come from runtime signals; missing signals do not invent state identities', () => {
  const routine = resolveIdentity({ standingOrderRunning: true });
  assert.equal(routine.id, 'ultron');
  assert.equal(routine.drivenBy, 'standing-order-running');
  const incident = resolveIdentity({ incident: true });
  assert.equal(incident.id, 'engaged');
  assert.equal(incident.statusMode, 'ENGAGED');
  assert.equal(resolveIdentity({ incident: true, standingOrderRunning: true }).id, 'engaged');
  const combined = resolveIdentity({ lockdown: true, incident: true });
  assert.equal(combined.id, 'overwatch');
  assert.equal(combined.statusMode, 'ENGAGED');
  assert.equal(SCENE_PAGE.indexOf('id="scene-persona-status"') > SCENE_PAGE.indexOf('id="scene-mode"'), true,
    'the incident chip remains adjacent after the persona element');
  assert.doesNotMatch(SCENE_CSS, /\.persona-status\s*\{[^}]*display:\s*none/,
    'ENGAGED is not hidden on the mobile route');
  assert.equal(resolveIdentity({}).id, null, 'missing runtime persona signal must remain unavailable');
});

test('P5: no manual identity selector, persistence, selected query, or Her label is shipped', () => {
  const routerSource = readFileSync(join(appRoot, 'src', 'cognition', 'command-router.js'), 'utf8');
  const personaSource = readFileSync(join(appRoot, 'src', 'cognition', 'persona-comms.js'), 'utf8');
  assert.doesNotMatch(SCENE_PAGE, /id="scene-identity"/);
  assert.doesNotMatch(UI_PAGE, /id="mode-select"/);
  assert.doesNotMatch(SCENE_CLIENT, /selectIdentity|selectedIdentity|apex\.scene\.identity|apex\.mode/);
  assert.doesNotMatch(SCENE_CLIENT, /fetch\('\/scene\/identity\?selected=/);
  assert.doesNotMatch(UI_CLIENT, /function applyMode\(|receipt\.routeKind === 'mode'/);
  assert.doesNotMatch(routerSource, /prefix:\s*'mode'|ROUTE_KIND\.MODE|PRESENTATION_MODES/);
  for (const [name, source] of [['/scene page', SCENE_PAGE], ['/scene client', SCENE_CLIENT],
    ['/desk page', DESK_PAGE], ['/desk client', DESK_CLIENT], ['/root UI', UI_PAGE + UI_CLIENT],
    ['command router', routerSource], ['persona formatter', personaSource]]) {
    assert.doesNotMatch(source, /\bHer\b/i, `${name} must not expose a persona named Her`);
  }
});

test('A4: identity resolution happens on the SERVER, in one implementation', () => {
  // The precedence rule is a safety rule. A browser copy would be a second implementation that can
  // drift from the tested one, so the client ASKS rather than decides.
  assert.match(SCENE_CLIENT, /fetch\('\/scene\/identity'/);
  assert.doesNotMatch(SCENE_CLIENT, /selected=/);
  assert.doesNotMatch(SCENE_CLIENT, /function resolveIdentity\(/, 'the client must not carry its own precedence rule');
});

test('A4: an identity change is visible on the Core, not only in a badge', () => {
  // Colour reaches the rings through --accent. Without this, six identities would be six words.
  assert.match(SCENE_CSS, /--accent: var\(--cyan\)/);
  assert.match(SCENE_CSS, /\.core-ring[^{]*\{[^}]*stroke: var\(--accent\)/);
  // STAGE A-REV item 5 changed HOW the accent reaches --accent, and this assertion changed with it.
  // It used to require a CSSOM custom-property write; that write serialises into the root element's style
  // attribute, so it was a style-src-attr violation wrapped in a permitted API. The accent is now an
  // attribute the stylesheet maps, which is both cleaner and checkable from outside the page.
  assert.match(SCENE_CLIENT, /setAttribute\('data-accent', accent\)/);
  for (const accent of ['cyan', 'amber', 'red', 'violet', 'green', 'grey', 'ultron']) {
    assert.match(SCENE_CSS, new RegExp(`html\\[data-accent="${accent}"\\]`), `${accent} must map to --accent`);
  }
});

test('A4: no identity may authorize anything', () => {
  // The charter's presentation-only rule, asserted against the code rather than promised in prose.
  const identityBlock = SCENE_CLIENT.slice(SCENE_CLIENT.indexOf('// --- A4: identities'), SCENE_CLIENT.indexOf('// --- A3: the boot sequence'));
  assert.doesNotMatch(identityBlock, /authoriz/i, 'no identity code may mention authorization except to deny it');
  assert.doesNotMatch(identityBlock, /\/api\/(command|approvals\/.*POST|safety)/, 'no identity path may reach a mutating route');
});

test('A1 PHONE: the phone layout makes the Core the largest painted box (regression: ratio 0.535)', () => {
  // CI measured `phone: core area ratio 0.535 < 1.0 against "<aside>"` on the A2 commit. The cause was
  // geometric and is worth encoding as arithmetic so it cannot come back by a stylesheet edit that
  // "looks fine": on a 390px viewport the Core is min(46vh,56vw) = 218px, area 47,699px2. A rail is
  // 374px wide if it spans the full content width, so ANY stacked aside taller than 127.5px is bigger
  // than the Core. A 22vh module body measured ~206px - 1.9x over the limit.
  const W = 390, H = 844, pad = 8, gap = 6.4;
  const core = Math.min(H * 0.46, W * 0.56);
  const stackedRail = W - pad * 2;
  const stackedAside = H * 0.22 + 20 + 17; // 22vh body + heading + padding, as measured
  assert.ok(
    core * core / (stackedRail * stackedAside) < 1,
    'the arithmetic must reproduce the CI failure, or this test is not testing the thing that broke',
  );
  // The fix: the two rails sit side by side at half width each, with 84px bodies.
  const sideRail = (W - pad * 2 - gap) / 2;
  const sideAside = 84 + 17 + 20;
  const ratio = core * core / (sideRail * sideAside);
  assert.ok(ratio > 1.5, `the phone layout must clear the gate with margin, got ${ratio.toFixed(2)}`);
  // And the served stylesheet must actually declare that shape.
  assert.match(SCENE_CSS, /grid-template-areas: 'core core' 'left right'/);
  assert.match(SCENE_CSS, /\.module-body \{ max-height: 84px; \}/);
});

test('A3: the boot budget is 4000ms and it is a deadline, not a duration', () => {
  assert.match(SCENE_CLIENT, /BOOT_BUDGET_MS = 4000/);
  // A deadline is only a deadline if exceeding it is RECORDED. A boot that silently overruns and
  // reports "ready" is a boot whose budget is decoration.
  assert.match(SCENE_CLIENT, /data-boot-over-budget/);
});

test('A3: every boot line advances on a REAL read, named one by one', () => {
  // The lines, and the endpoint each one reads. If a line is ever added without a read behind it, this
  // test is where that shows up.
  const required = [
    ['scene_read', "/api/state"],
    ['bootstrap_bootstrap', "/api/system/bootstrap"],
    ['approvals', "/api/approvals"],
  ];
  assert.match(SCENE_CLIENT, /BOOT_LINES = \[/);
  for (const id of ['scene_read', 'safety_latch', 'bootstrap', 'approvals', 'frame_loop', 'stepdown']) {
    assert.match(SCENE_CLIENT, new RegExp(`id: '${id}'`), `boot line ${id} must exist`);
  }
  for (const [, endpoint] of required) {
    assert.ok(SCENE_CLIENT.includes(endpoint), `boot must read ${endpoint}`);
  }
  // The frame-loop line waits for the loop's OWN measurement rather than assuming one.
  assert.match(SCENE_CLIENT, /if \(fps !== null\)/);
});

test('A3 BROKEN FIXTURE: a boot that continues past a failure would be caught', () => {
  // Same defect as the A2 fixture above, caught the same way: 'check failed' is only the FALLBACK
  // message. The load-bearing thing is the call, in both branches - the judged-failure branch and the
  // thrown-error branch. A hold that only covers one of them lets a thrown read continue the boot.
  const holdCalls = (SCENE_CLIENT.match(/bootHold\(id,/g) || []).length;
  assert.equal(holdCalls, 2, 'a failure must hold in BOTH the judged and the thrown path');
  const doctored = SCENE_CLIENT.replace(/bootHold\(id,[^;]*;/g, '');
  assert.doesNotMatch(doctored, /bootHold\(id,/, 'with every hold removed, nothing must remain to hold the boot');
});

test('A3: a failed check turns RED and HOLDS at DEGRADED - it does not continue', () => {
  assert.match(SCENE_CLIENT, /bootStatusEl\.setAttribute\('data-state', 'failed'\)/);
  assert.match(SCENE_CLIENT, /setState\('DEGRADED'/, 'a held boot must show DEGRADED on the Core itself');
  // The overlay must stay. The way to prove it stays is that nothing in the failure path touches it.
  const holdBlock = SCENE_CLIENT.slice(SCENE_CLIENT.indexOf('function bootHold'), SCENE_CLIENT.indexOf('if (bootSkipEl)'));
  assert.doesNotMatch(holdBlock, /bootOverlay\.hidden/, 'the hold path must not dismiss the overlay');
  assert.match(SCENE_CSS, /\.boot-checks li\[data-state="failed"\] \{ color: var\(--ink\); border-left: 2px solid var\(--red\);/,
    'failed text uses high-contrast ink and the exact red is a border signal');
});

test('A3: the sequence is skippable by control and by ?quick=1', () => {
  assert.match(SCENE_PAGE, /id="boot-skip"/, 'a skip control must exist');
  assert.match(SCENE_CLIENT, /addEventListener\('click', function \(\) \{\s*if \(bootFinished\) return;\s*document\.documentElement\.setAttribute\('data-boot-skipped'/);
  assert.match(SCENE_CLIENT, /\[\?&\]quick=1\(&\|\$\)/, '?quick=1 must be recognised');
  // Skipping is RECORDED, not silent, and the lines are marked skipped rather than left to imply checks.
  assert.match(SCENE_CLIENT, /states\[line\.id\] = 'skipped'/);
});

test('A3: the overlay is overlaid, not a replacement, and the scene is painted underneath', () => {
  // The overlay comes FIRST in the document and covers the scene that is already painted underneath it.
  // This assertion was originally written the other way round and failed against a correct page: the
  // order in the SOURCE is not what makes an overlay an overlay, the `position: fixed` in the CSS is.
  // What the source order does buy is that the scene, the skip link and the command line are all parsed
  // before the overlay can trap an early focus, so the page is never briefly empty.
  const overlayAt = SCENE_PAGE.indexOf('id="boot-overlay"');
  const mainAt = SCENE_PAGE.indexOf('id="main-content"');
  assert.ok(overlayAt > 0 && mainAt > 0, 'both the overlay and the scene must be in the document');
  assert.ok(overlayAt < mainAt, 'the overlay is parsed first so the scene is never briefly absent');
  assert.match(SCENE_CSS, /\.boot-overlay \{[^}]*position: fixed;[^}]*inset: 0;/);
  assert.match(SCENE_CSS, /\.boot-overlay\[hidden\] \{ display: none; \}/);
});

test('A3: "not bootstrapped" is a pass for the bootstrap LINE, and the line says so', () => {
  // The distinction this protects: the boot line asks whether the endpoint answers, not whether someone
  // has run the bootstrap on this data directory. A fresh data directory is a normal state, and a boot
  // that treats it as a failure would refuse to start on every new machine.
  const block = SCENE_CLIENT.slice(SCENE_CLIENT.indexOf("step('bootstrap'"), SCENE_CLIENT.indexOf("step('approvals'"));
  assert.match(block, /return \{ ok: true \}/);
  assert.match(SCENE_CLIENT, /not bootstrapped/);
});

test('A2/A1: the served stylesheet declares no overflow clamp on html or body', () => {
  assert.doesNotMatch(SCENE_CSS, /(html,\s*body|html\s*\{|body\s*\{)[^}]*overflow:\s*(hidden|clip)/, 'the document clamp is exactly what the A1 gate measures');
});

test('A2/A1: the scene markup carries the parts the gates count', () => {
  assert.equal((SCENE_PAGE.match(/data-tick=/g) || []).length, TICK_COUNT);
  assert.equal((SCENE_PAGE.match(/data-block=/g) || []).length, PROGRESS_BLOCKS);
  assert.equal((SCENE_PAGE.match(/data-layer=/g) || []).length, 5);
  // STAGE A-REV item 1: the twelve compass labels are gone (they encoded a heading the Core does not
  // have). The accent dots replace them and carry no reading.
  assert.equal((SCENE_PAGE.match(/data-label=/g) || []).length, 0);
  assert.equal((SCENE_PAGE.match(/accent-dot/g) || []).length, 4);
});

test('A1: the Core has no card ancestor by construction - no bordered wrapper in the markup', () => {
  // The card-free gate reads computed styles, which a static check cannot do; what a static check CAN
  // do is prove the stylesheet never gives the Core's ancestors a border, a shadow or a fill.
  const coreRules = SCENE_CSS.split('\n').filter((line) => /core-region|core-stage|scene-main/.test(line));
  for (const line of coreRules) {
    assert.doesNotMatch(line, /border:\s*[1-9]/, `a Core ancestor declares a border: ${line.trim()}`);
    assert.doesNotMatch(line, /box-shadow:\s*(?!none)/, `a Core ancestor declares a shadow: ${line.trim()}`);
  }
  assert.match(SCENE_CSS, /\.scene-core-region\s*\{[^}]*border:\s*0;/);
});

// ---------------------------------------------------------------------------------------------
// A1.8 - panels scroll internally and horizontal overflow is zero.
// ---------------------------------------------------------------------------------------------
test('A1: a panel with a working scroller passes; one that clips FAILS', () => {
  const good = evaluatePanels([{ label: 'missions', clientHeight: 200, scrollHeight: 400, overflowY: 'auto', clippedContent: 0, lastChildScrolledIntoView: true, lastChildVisible: true }]);
  assert.equal(good.ok, true, JSON.stringify(good.failures ?? good));
  const bad = evaluatePanels([{ label: 'missions', clientHeight: 200, scrollHeight: 400, overflowY: 'visible', clippedContent: 40, lastChildScrolledIntoView: false, lastChildVisible: false, scrollingAncestor: true }]);
  assert.equal(bad.ok, false, 'a scrolling ancestor may not excuse a clipping panel (F-02)');
});

test('A1 BROKEN FIXTURE: any horizontal overflow FAILS', () => {
  const result = evaluateHorizontalOverflow({ scrollWidth: 1601, clientWidth: 1600, overflowing: [{ tag: 'div', id: 'wide' }] });
  assert.equal(result.ok, false);
});

// ---------------------------------------------------------------------------------------------
// A2/A6 - fps is measured or it is not a pass.
// ---------------------------------------------------------------------------------------------
test('A2: fps must be measured; an absent fps FAILS rather than passing quietly', () => {
  const result = evaluateSceneAnimation({ ringLayers: 5, ticks: 72, blocks: 20, fps: null });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /fps was not measured/);
});

test('A2 BROKEN FIXTURE: fps 12 FAILS the floor', () => {
  const result = evaluateSceneAnimation({ ringLayers: 5, ticks: 72, blocks: 20, fps: 12 });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /fps 12 is under the 40 floor/);
});

test('A2 BROKEN FIXTURE: four ring layers FAIL', () => {
  const result = evaluateSceneAnimation({ ringLayers: 4, ticks: 72, blocks: 20, fps: 60 });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /4 independent ring layers, need 5/);
});

test('A2 BROKEN FIXTURE: 59 ticks FAIL', () => {
  const result = evaluateSceneAnimation({ ringLayers: 5, ticks: 59, blocks: 20, fps: 60 });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /59 visible ticks, need 60/);
});

// ---------------------------------------------------------------------------------------------
// A6 - goldens: frozen clock, seeded RNG, stated tolerance.
// ---------------------------------------------------------------------------------------------
test('A6: the same seed produces a byte-identical golden', () => {
  const a = serialiseGolden(goldenSnapshot({ rings: RING_LAYERS }));
  const b = serialiseGolden(goldenSnapshot({ rings: RING_LAYERS }));
  assert.equal(a, b, 'goldens must be reproducible within a process');
});

test('A6 BROKEN FIXTURE: a different seed produces a different golden, and the diff names the rings', () => {
  const a = goldenSnapshot({ rings: RING_LAYERS });
  const b = goldenSnapshot({ rings: RING_LAYERS, seed: 0x1234 });
  const diff = diffGolden(a, b);
  assert.equal(diff.ok, false);
  assert.ok(diff.differences.some((line) => /seed/.test(line)));
  assert.ok(diff.differences.filter((line) => /rotation/.test(line)).length >= 1, 'a seed change must move at least one ring');
});

test('A6: sub-tolerance drift passes, and the tolerance is stated rather than implied', () => {
  const a = goldenSnapshot({ rings: RING_LAYERS });
  const b = JSON.parse(JSON.stringify(a));
  // Strictly inside the stated tolerance. Adding exactly the tolerance would fail on floating point,
  // which would make the gate a test of IEEE 754 rather than of the drawing.
  b.rings[0].rotation += GOLDEN_TOLERANCE.rotationDegrees / 2;
  assert.equal(diffGolden(a, b).ok, true);
  assert.ok(GOLDEN_TOLERANCE.meanChannelDelta > 0);
  assert.ok(typeof GOLDEN_TOLERANCE.note === 'string' && GOLDEN_TOLERANCE.note.length > 10);
});

test('A6: the clock origin is frozen, so a golden is not "whenever it was captured"', () => {
  assert.equal(GOLDEN_CLOCK_ORIGIN_MS, 4000);
  const golden = goldenSnapshot({ rings: RING_LAYERS });
  assert.equal(golden.clockOriginMs, GOLDEN_CLOCK_ORIGIN_MS);
});

test('A6: the seeded generator is deterministic and stays in [0,1)', () => {
  const a = seededRandom(GOLDEN_SEED);
  const b = seededRandom(GOLDEN_SEED);
  for (let i = 0; i < 50; i += 1) {
    const value = a();
    assert.equal(value, b(), `draw ${i} differs between two generators with the same seed`);
    assert.ok(value >= 0 && value < 1, `draw ${i} was ${value}`);
  }
});

// ---------------------------------------------------------------------------------------------
// The gate registry itself: a gate that is not listed cannot be reported as judged.
// ---------------------------------------------------------------------------------------------
test('A1: the scene gate list covers every enforced Stage A layout gate', () => {
  for (const gate of ['core-containment', 'core-overlap-9', 'core-card-free', 'core-area-ratio', 'header-height', 'document-fit', 'interactive-count', 'panel-reachability', 'horizontal-overflow']) {
    assert.ok(SCENE_GATES.includes(gate), `gate "${gate}" is missing from SCENE_GATES`);
  }
});

// ---------------------------------------------------------------------------------------------
// The mistake this file's author made TWICE: a backtick inside a template literal.
//
// src/ui/scene.js holds the page, the stylesheet and the client inside template literals. A backtick in a
// comment - or in a string of CSS that quotes a property name - TERMINATES the literal, and the error
// surfaces as "SyntaxError: Unexpected identifier" pointing at a word in a comment, which reads like a
// markup problem rather than a quoting one. `npm run test:syntax` catches it, but only after a full
// 2.5-minute cycle; this catches it in 200ms.
// ---------------------------------------------------------------------------------------------
test('A1: no template literal in scene.js leaks a stray backtick into its content', () => {
  assert.equal((SCENE_PAGE.match(/`/g) || []).length, 0, 'SCENE_PAGE must contain no backticks');
  assert.equal((SCENE_CSS.match(/`/g) || []).length, 0, 'SCENE_CSS must contain no backticks');
  assert.equal((SCENE_CLIENT.match(/`/g) || []).length, 0, 'SCENE_CLIENT must contain no backticks');
});

test('ITEM 4: every field the page READS from an identity is in the SERIALISED copy', () => {
  // This is the general form of two separate defects, both found in CI:
  //
  //   1. applyIdentity() returned no `locked`, so the selector never disabled.
  //   2. The identity serialiser sent only { id, persona, stateDriven }, so the state tag rendered EMPTY
  //      and CI failed with "toContain(expected) ... expect(tag.text)".
  //
  // Both are the same class: a field the model carries, the unit tests assert against the MODULE, and the
  // browser never receives. A unit test that reads `IDENTITIES` cannot see it, because `IDENTITIES` is
  // not what the page runs - the JSON literal in SCENE_CLIENT is. So this test parses that literal and
  // checks the page's own copy.
  const serialised = JSON.parse(SCENE_CLIENT.match(/var IDENTITIES = (\[[\s\S]*?\]);/)[1]);
  assert.equal(serialised.length, IDENTITIES.length, 'every identity must reach the page');
  for (const entry of serialised) {
    assert.equal(typeof entry.id, 'string');
    assert.ok(entry.persona === null || typeof entry.persona === 'string');
    assert.equal(typeof entry.stateDriven, 'boolean');
    assert.equal(typeof entry.framing, 'string', `${entry.id} must carry its framing: the state tag renders it`);
  }
  // And the tag must actually consume it, not merely have it available.
  assert.match(SCENE_CLIENT, /entry\.framing/, 'the tag must read the framing');
  assert.match(SCENE_CLIENT, /stateTag\.textContent = why/, 'and write it to the tag');
  // A state-driven identity is the only thing that may show the tag.
  assert.match(SCENE_CLIENT, /var stateDriven = entry\.stateDriven === true/);
  assert.match(SCENE_CLIENT, /setAttribute\('data-identity-driven-by', resolved\.drivenBy \|\| 'none'\)/,
    'the rendered page must expose the resolver-provided state driver for evidence and assistive checks');
});

test('ITEM 4: the state tag is hideable AND shrinkable, so it cannot break the 48px header', () => {
  // The tag is a sentence in a fixed-height nowrap flex row whose every other child is flex: 0 0 auto.
  // A max-width alone leaves it at full intrinsic width and it pushes the row out of its own box, which
  // is horizontal overflow. It has to be the item that YIELDS.
  assert.match(SCENE_PAGE, /id="scene-state-tag"[^>]*hidden/, 'the tag ships hidden: no state, no claim');
  const rule = SCENE_CSS.match(/\.state-tag \{([^}]*)\}/);
  assert.ok(rule, 'the state tag must have a rule');
  assert.match(rule[1], /flex: 0 1 auto/, 'it must be allowed to shrink');
  assert.match(rule[1], /min-width: 0/, 'a flex item with min-width:auto refuses to shrink');
  assert.match(rule[1], /text-overflow: ellipsis/, 'and it truncates rather than wraps');
});

test('A1 phone header: decorative owner label yields space while the optional sound control remains visible', () => {
  const phoneBlocks = [...SCENE_CSS.matchAll(/@media \(max-width: 720px\) \{([\s\S]*?)(?=\n\})/g)].map((match) => match[1]);
  const phone = phoneBlocks.find((block) => block.includes('#scene-daemon, #scene-status, #owner-badge'));
  assert.ok(phone, 'the phone layout has a dedicated header breakpoint');
  assert.match(phone, /#scene-daemon, #scene-status, #owner-badge \{ display: none; \}/,
    'redundant readings and the decorative owner label are removed from the narrow strip');
  assert.match(SCENE_CSS, /\.scene-header \.persona-status \{ display: inline-block;/,
    'ENGAGED remains visible beside the persona on narrow screens');
  assert.match(SCENE_CSS, /\.scene-header #scene-sound \{[^}]*flex: 0 1 auto/,
    'the sound button can yield width rather than overflow the viewport');
});

test('A-REV 0.b.2: the served scene contains no stub-response string in visible UI text', () => {
  // The command bar shipped with: "not dispatched: Stage A does not route commands yet".
  //
  // That string was written deliberately, by me, in Stage A. The control rendered, accepted input, and
  // refused to do the one thing it promised - which the charter forbids in one line: do not show a
  // control that does not work. No gate caught it, because every gate on the command bar looked at its
  // STRUCTURE (the input exists, it is reachable, it is countable) and "nothing happens" is not a shape.
  //
  // This scans the SERVED HTML, so it sees what the browser receives, not what the module exports.
  // `placeholder` is deliberately NOT in this list: it is a legitimate HTML ATTRIBUTE on an input, and
  // matching it flagged the command box for being a command box. The rule is about visible text, so the
  // scan strips comments AND attribute values before matching.
  const STUBS = [/does not/i, /not yet/i, /coming soon/i, /\bTODO\b/, /not implemented/i, /not dispatched/i];
  // Visible text only: comments explain what is NOT built, and an attribute value is not on the screen.
  const visible = SCENE_PAGE
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/="[^"]*"/g, '=""');
  for (const pattern of STUBS) {
    const hit = visible.match(pattern);
    assert.equal(hit, null, `the served scene shows a stub string ${pattern}: "${hit?.[0]}"`);
  }
  // And the specific sentence that shipped, named so a regression is unmistakable.
  assert.doesNotMatch(visible, /Stage A does not route commands yet/);
  // The old module fallback named the API PATH at the user, which is the same defect in another place.
  // Comments are stripped first: a comment explaining what was removed is evidence the removal happened,
  // and matching prose would make the guard impossible to document.
  const clientCode = SCENE_CLIENT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(clientCode, /no data — /);
  assert.doesNotMatch(clientCode, /no data - /);
  // And the generic form item 2 asks for: no API path and no JSON braces in a module's rendered text.
  assert.doesNotMatch(clientCode, /textContent\s*=\s*['"][^'"]*\/api\//, 'a module must not print an API path');
  assert.doesNotMatch(clientCode, /JSON\.stringify\(value\)/, 'a module must not print a JSON dump');
});

test('A-REV 0.b.2 BROKEN FIXTURE: the stub scanner fails on the string that shipped', () => {
  // A scanner that has never matched anything is a scanner nobody has tested. The exact sentence from
  // L-78 is fed to the same patterns.
  const shipped = '<form><p id="scene-reply">not dispatched: Stage A does not route commands yet</p></form>';
  const STUBS = [/does not/i, /not yet/i, /coming soon/i, /\bTODO\b/, /not implemented/i, /not dispatched/i];
  const hits = STUBS.filter((pattern) => pattern.test(shipped));
  assert.ok(hits.length > 0, 'the scanner must recognise the string that actually shipped');
});

test('A-REV 0.b.1: the state word is asserted as RENDERED DOM TEXT, not as a model field', () => {
  // The reviewer found the centre wordmark showing something the model did not say, and no test could
  // disagree: the state tests called stateWordFor() and compared strings in Node. The element was never
  // opened. This is the third instance of the same class in this file (L-73 `locked`, L-77 `framing`):
  // the model is right, the screen is wrong, the assertion points at the model.
  //
  // The guard is in two halves. This half proves the WALK reads the element; the spec half asserts the
  // walk's row against the mapping.
  const walkSource = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walkSource, /getElementById\('core-word'\)/, 'the walk must read the rendered wordmark');
  assert.match(walkSource, /stateWord:/, 'and carry it on the row');
  // The element the walk reads must be the element the page paints.
  assert.match(SCENE_PAGE, /<p class="core-word" id="core-word"[^>]*>INITIALIZING<\/p>/);
  // The seven words are the documented mapping, and the rendered text must be one of them.
  assert.equal(STATE_WORDS.length, 8);
  for (const entry of STATE_WORDS) assert.match(SCENE_PAGE + SCENE_CLIENT, new RegExp(entry.word.split(' ')[0]));
});

test('A-REV 5: no inline style attribute may be served, under the CSP that is actually sent', () => {
  // style-src 'self' with no 'unsafe-inline' means an inline style attribute is a CSP violation, logged
  // as a console error on every load. Five of them shipped, one per ring layer.
  assert.doesNotMatch(SCENE_PAGE, /\sstyle=/);
  assert.doesNotMatch(SCENE_PAGE, /--dash/);
  // The dash patterns must survive as presentation ATTRIBUTES, which CSP does not govern - removing the
  // inline style must not silently flatten the rings to solid circles.
  assert.match(SCENE_PAGE, /stroke-dasharray="2 6"/);
  assert.match(SCENE_PAGE, /stroke-dasharray="1 4"/);
  assert.match(SCENE_PAGE, /stroke-dasharray="3 3"/);
});

test('A-REV 5: no script path may WRITE an inline style, which the served-HTML scan cannot see', () => {
  // Run 47756870150 found ONE inline style in the serialised DOM while the served bytes had none.
  //
  // The cause was bar(): it set the fill width through the element's inline style. The source has no
  // `style=` attribute, so the static scan passed; the served HTML has none either, so that scan passed
  // too; and the browser then produced a real style-src-attr violation while painting a real reading.
  //
  // The rule this guard enforces: a style may be set through a CSSOM custom property (which CSP allows
  // and which is how the accent works), but never through a property that lands in the element's style
  // attribute. The distinction is not cosmetic - one is serialised into the document, the other is not.
  const code = SCENE_CLIENT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  // `.style.width = ...` and friends write an inline declaration.
  assert.doesNotMatch(code, /\.style\.(?!setProperty)[a-zA-Z]+\s*=/, 'a style property was assigned, not a CSSOM custom property');
  // `.style.cssText` replaces the whole inline block; `.setAttribute('style', ...)` re-creates it.
  assert.doesNotMatch(code, /\.style\.cssText/);
  assert.doesNotMatch(code, /setAttribute\(\s*['"]style['"]/);
  // And there are NO CSSOM writes at all now. The custom-property setter was moved off the element too:
  // a property written through the CSSOM is still serialised into the style attribute, so it fails the
  // runtime scan even though CSP permits the write. The accent comes from data-accent and a stylesheet.
  assert.doesNotMatch(code, /\.style\.setProperty/, 'CSSOM custom properties still serialise into the DOM');
  assert.match(SCENE_CSS, /html\[data-accent="amber"\] \{ --accent: var\(--amber\); \}/);
  assert.match(code, /setAttribute\('data-accent', accent\)/);
});

test('A-REV 5 BROKEN FIXTURE: the probe adds exactly one inline style, and only when asked', () => {
  // The console gate's own test: a page with no violations proves nothing about a gate that never fired.
  const clean = scenePageWith();
  const probed = scenePageWith({ probe: CSP_VIOLATION_PROBE });
  assert.equal((clean.match(/\sstyle=/g) ?? []).length, 0);
  assert.equal((probed.match(/\sstyle=/g) ?? []).length, 1, 'the probe must add exactly one');
  assert.equal(scenePageWith({ probe: 'anything-else' }), clean, 'only the exact token is honoured');
});

test('A1: the skip link is hidden in place, not parked off-screen', () => {
  // left:-9999px is a real element 9,999px left of the page: horizontal overflow, measured by the walk.
  assert.doesNotMatch(SCENE_CSS, /-9999px/, 'a negative off-screen offset is horizontal overflow');
  assert.match(SCENE_CSS, /\.skip-link \{[^}]*clip-path: inset\(50%\)/, 'the skip link must be hidden in place');
  assert.match(SCENE_CSS, /\.skip-link:focus \{[^}]*position: fixed/, 'and revealed on focus');
});

test('A1: the walk allows the same 1px slack the overflow judge does', () => {
  // The judge allowed 1px on scrollWidth but the element list flagged anything 1px past the edge, so a
  // 0px overflow was reported as "0px wider than the viewport (1 element(s))".
  const walk = readFileSync(join(appRoot, 'tests/e2e/scene-walk.mjs'), 'utf8');
  assert.match(walk, /clientWidth \+ 1\.5/, 'the element scan must allow slack');
  assert.match(walk, /box\.left < -1\.5/, 'and so must the left edge');
});

// ---------------------------------------------------------------------------------------------
// STAGE A-REV item 6: the identity fingerprint is STRUCTURAL, and every pair differs.
// ---------------------------------------------------------------------------------------------
test('A-REV 6: every pair of identities differs in at least two STRUCTURAL fields', () => {
  // The old fingerprint compared id, persona, accent, directions, speed. Two identities could differ only
  // in colour and pass every gate - and "cyan versus violet" is not a difference a person is guaranteed to
  // see. The structural fields below are geometry: ring count, tick count, block count, spacing, density.
  const STRUCTURAL = ['ringCount', 'tickCount', 'blockCount', 'ringSpacing', 'density', 'speedMultiplier'];
  const ids = IDENTITIES.map((entry) => entry.id);
  assert.equal(ids.length, 7, 'six exec identities plus the two state-driven ones');
  const failures = [];
  for (let a = 0; a < ids.length; a += 1) {
    for (let b = a + 1; b < ids.length; b += 1) {
      const left = identityStructure(ids[a]);
      const right = identityStructure(ids[b]);
      const differing = STRUCTURAL.filter((field) => left[field] !== right[field]);
      if (differing.length < 2) failures.push(`${ids[a]} vs ${ids[b]}: only ${differing.join(',') || 'nothing'} differs`);
    }
  }
  assert.deepEqual(failures, [], 'every pair must differ structurally in at least two fields');
});

test('T53: the scene-walk identity judge honors JARVIS quiet as an alias, not a duplicate persona', () => {
  const result = judgeIdentityStructure();
  assert.equal(result.ok, true, result.detail);
  assert.equal(result.pairsChecked, 21, 'all seven rendered identities remain structurally compared pairwise');
});

test('A-REV 6: the five personas and ENGAGED signal use the specified identity accents', () => {
  const personaIds = ['classic', 'tactical', 'overwatch', 'synthesis', 'ultron'];
  const accents = personaIds.map((id) => ACCENT_BY_IDENTITY[id]);
  assert.equal(new Set(accents).size, personaIds.length, 'the five named personas have distinct accents');
  assert.equal(ACCENT_BY_IDENTITY.quiet, ACCENT_BY_IDENTITY.classic, 'quiet is the same JARVIS identity, not a sixth persona');
  assert.equal(ACCENT_BY_IDENTITY.engaged, 'engaged', 'ENGAGED is an incident state, not a persona');
});

test('A-REV 6: FRIDAY is faster AND structurally different from JARVIS/classic', () => {
  // FRIDAY is 'quiet' in this build's naming; the requirement is that the faster identity is not merely
  // the same Core spinning quicker.
  const base = identityStructure('classic');
  const fast = identityStructure('quiet');
  assert.ok(fast.speedMultiplier < base.speedMultiplier, 'quiet is the calm one in this table');
  const faster = identityStructure('tactical');
  assert.ok(faster.speedMultiplier > base.speedMultiplier, 'tactical is faster than classic');
  assert.notEqual(faster.ringCount, base.ringCount, 'and structurally different, not only quicker');
  assert.notEqual(faster.tickCount, base.tickCount);
});

test('A-REV 6: EDITH and VISION are calmer AND structurally different', () => {
  const base = identityStructure('classic');
  const edith = identityStructure('overwatch');
  assert.ok(edith.speedMultiplier < base.speedMultiplier, 'EDITH/overwatch remains calmer than classic');
  assert.notEqual(edith.ringCount, base.ringCount);
  assert.notEqual(edith.tickCount, base.tickCount);
  const vision = identityStructure('synthesis');
  assert.ok(vision.speedMultiplier < base.speedMultiplier, 'VISION/synthesis is calmer than classic');
  assert.notEqual(vision.ringCount, base.ringCount);
  assert.notEqual(vision.tickCount, base.tickCount);
});

test('A-REV 6: the shape table is what the renderer reads, not a second copy', () => {
  // A structure table that nothing renders is a description. The client must carry the SAME serialised
  // table, and applyStructure must rebuild from it.
  assert.match(SCENE_CLIENT, /var SHAPES = \{/, 'the shape table must reach the page');
  for (const entry of Object.values(SHAPE_BY_IDENTITY)) {
    assert.match(SCENE_CLIENT, new RegExp(`"ringCount":${entry.ringCount}`));
  }
  assert.match(SCENE_CLIENT, /function applyStructure/);
  // And the rendered counts must be published on <html> so a browser test can read them.
  assert.match(SCENE_CLIENT, /data-ring-count/);
  assert.match(SCENE_CLIENT, /data-tick-count/);
  assert.match(SCENE_CLIENT, /data-block-count/);
});

// ---------------------------------------------------------------------------------------------
// STAGE A-REV item 1: the compass labels are gone, and the accent dots encode nothing.
// ---------------------------------------------------------------------------------------------
test('A-REV 1: the invented compass ring is removed from the Core', () => {
  // Twelve glyphs reading N/NE/E/.../SSE at uniform 30 degrees. NNW is not 30 degrees from N, nothing in
  // the Core has a heading, and a label that looks like a bearing invites the owner to read a number that
  // was never measured. Removed rather than bound, because there is no ordered real series to bind it to.
  assert.doesNotMatch(SCENE_PAGE, /ring-label/);
  assert.doesNotMatch(SCENE_PAGE, /class="label-ring"/);
  for (const glyph of ['NNW', 'NNE', 'ESE', 'SSE']) {
    assert.ok(!SCENE_PAGE.includes(`>${glyph}<`), `the invented label ${glyph} must be gone`);
  }
  // The accent dots exist, sit on ONE ring, and are excluded from the accessibility tree.
  assert.match(SCENE_PAGE, /class="accent-ring"[^>]*aria-hidden="true"/);
  const dots = SCENE_PAGE.match(/class="accent-dot"/g) ?? [];
  assert.equal(dots.length, 4, 'four accent dots on the outer ring');
});

test('A-REV 1: every state word is renderable and the wordmark starts at INITIALIZING', () => {
  // The centre wordmark is real state, and the page starts honest: INITIALIZING, not IDLE, because at
  // first paint nothing has been read.
  assert.match(SCENE_PAGE, /id="core-word"[^>]*>INITIALIZING</);
  assert.deepEqual(STATE_WORDS.map((entry) => entry.word).sort(),
    ['AWAITING APPROVAL', 'DEGRADED', 'ENGAGED', 'EXECUTING', 'IDLE', 'INITIALIZING', 'LOCKDOWN', 'THINKING']);
});

test('A-REV 1: the progress arc is bound to verified task steps, and says idle or n/a honestly', () => {
  assert.match(SCENE_CLIENT, /progress\.completedSteps \/ progress\.totalSteps/);
  assert.match(SCENE_CLIENT, /idle: no active tasks/);
  assert.match(SCENE_CLIENT, /progress n\/a/);
  const serverSource = readFileSync(join(appRoot, 'src', 'ui', 'server.js'), 'utf8');
  assert.match(serverSource, /taskProgress\s*=\s*totalSteps > 0/,
    'the server must derive progress from the real task store before the client paints it');
  assert.match(serverSource, /progressOf\(task\)/, 'completed steps come from the task model');
  // 20 blocks in the default shape, each addressable.
  assert.equal(PROGRESS_BLOCKS, 20);
  assert.match(SCENE_PAGE, /class="pblock" data-block="19"/);
});

// ---------------------------------------------------------------------------------------------
// STAGE A-REV item 2: a module is a widget or it is absent.
// ---------------------------------------------------------------------------------------------
test('A-REV 2: no module prints an API path, a JSON brace or a "Count:" label', () => {
  const code = SCENE_CLIENT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /\/\/api\//, 'a module must never render an endpoint');
  // The defect was a rendered label reading "Count:" as a PREFIX. `ringCount:` is a property name and
  // matching it would flag the shape table for being a shape table, so the pattern is anchored to the
  // start of a string literal and to the word boundary before it.
  assert.doesNotMatch(code, /['"`]Count:/);
  // JSON.stringify legitimately appears when the client serialises its config tables; what must never
  // happen is a module RENDERING one. The render bodies are the region between the widget helpers and the
  // refresh that calls them, so the check is scoped to where a dump would actually be produced.
  // The anchors are CODE, not comments: the comment strip above removes the section markers, and a slice
  // bounded by a marker that is no longer there silently runs to the end of the file.
  const renderStart = code.indexOf('function renderModule');
  const renderEnd = code.indexOf('var dispatching = false');
  assert.ok(renderStart > 0 && renderEnd > renderStart, 'the render region must be findable');
  const renderBodies = code.slice(renderStart, renderEnd);
  assert.ok(renderBodies.length > 500, 'the render region must be found');
  assert.doesNotMatch(renderBodies, /JSON\.stringify/, 'a module must not render a JSON blob');
  assert.doesNotMatch(code, /key \+ ': '/, 'no key:value dumps');
});

test('A-REV 2: an empty module collapses to no box at all', () => {
  assert.match(SCENE_CSS, /\.module\[data-empty="true"\]\s*\{\s*display:\s*none/);
  // setModuleState is the only path, and it sets both the attribute and hidden.
  assert.match(SCENE_CLIENT, /function setModuleState/);
  assert.match(SCENE_CLIENT, /el\.hidden = true/);
  assert.match(SCENE_CLIENT, /setAttribute\('data-empty', 'true'\)/);
});

test('A-REV 2 / B2: a sparkline is drawn only from two or more real samples', () => {
  // One point is not a trend. The rule is unchanged; what changed in STAGE B is the shape of the buffer.
  // A-REV held two named arrays (approvals, memory); B needs a history per metric, so it is a keyed ring.
  //
  // The gate now asserts the RULE rather than the array name, and adds B2's stronger half: a short
  // history must be LABELLED as short rather than padded or drawn as a flat line.
  // sparkline() is gone: it built a NEW svg each call, and B3's no-flicker gate counted that as a node
  // replacement per frame. The geometry function survives; the element is built once in graphCell().
  assert.match(SCENE_CLIENT, /function sparkPoints\(samples, w, h\)/);
  assert.match(SCENE_CLIENT, /function ring\(/);
  // The rule, expressed as the value the branch keys on. It used to be an inline `if (samples.length >= 2)`
  // inside a cell that was rebuilt every frame; B3's no-flicker gate forced the cell to be reused, so the
  // same rule now names a variable. The RULE is what this asserts, not the syntax that carried it.
  assert.match(SCENE_CLIENT, /var wantsLine = samples\.length >= 2;/, 'draws only at two or more samples');
  assert.match(SCENE_CLIENT, /if \(wantsLine\) \{/);
  assert.match(SCENE_CLIENT, /no line yet/, 'a short history says so instead of drawing');
  assert.match(SCENE_CLIENT, /hud-graph-label/, 'the sample count is published beside the line');
});

test('B1: every module is wired to a widget, a source and a tier', () => {
  // STAGE A-REV asserted four modules rendered through renderModule. STAGE B replaces that renderer for
  // the machine modules - renderModule rebuilds its subtree, and B3 requires zero node replacements - so
  // the assertion moves to the new contract rather than being deleted.
  assert.doesNotMatch(SCENE_CLIENT, /function fillList/, 'the dump renderer is gone');
  // B1's eleven. Network and battery are new in Stage B: both read a real kernel source, and the battery
  // collapses on a machine that has none rather than reporting 0% of a battery that is not there.
  const ids = ['clock', 'cpu', 'memory', 'disk', 'network', 'battery', 'processes', 'ports', 'git', 'approvals', 'watchpoints', 'missions', 'attention', 'latch'];
  for (const id of ids) {
    // Each module has markup with a source and a tier declared ON THE ELEMENT...
    assert.match(SCENE_PAGE, new RegExp(`id="module-${id}" data-source-endpoint="[^"]+" data-evidence-tier="(measured|derived|local)"`),
      `module ${id} must declare its source endpoint and tier in markup`);
    // ...and a registered definition whose list id resolves to an element inside that module.
    //
    // THIS USED TO ASSERT `listId: 'scene-${id}'`, and that assertion is why the duplicate-id defect
    // survived: it encoded the naming convention that caused it. clock and latch both have a HEADER
    // element called scene-clock / scene-latch, so the module lists took those ids, getElementById
    // returned the header span, and the module lists stayed empty while the gate confirmed the spelling.
    // The gate now checks the property - the list is inside the module - instead of the wording.
    const declaration = new RegExp(`id: '${id}', listId: '([a-z-]+)'`).exec(SCENE_CLIENT);
    assert.ok(declaration, `module ${id} must be defined`);
    const listId = declaration[1];
    const inModule = SCENE_PAGE.split(`id="module-${id}"`)[1]?.split('<section')[0] ?? '';
    assert.ok(inModule.includes(`id="${listId}"`), `module ${id}: listId "${listId}" must be inside module-${id}`);
  }
  // The 15 live modules include machine and executive readings; empty optional modules collapse at runtime.
  assert.equal((SCENE_PAGE.match(/class="module"/g) ?? []).length, 15);
});

// ---------------------------------------------------------------------------------------------
// STAGE A-REV item 4: the command bar dispatches through the real router.
// ---------------------------------------------------------------------------------------------
test('A-REV 4: the command bar posts to the router the deck uses', () => {
  assert.match(SCENE_CLIENT, /fetch\('\/api\/command\/dispatch'/);
  assert.match(SCENE_CLIENT, /JSON\.stringify\(\{ line: line \}\)/);
  // The receipt is rendered from the server's own fields.
  assert.match(SCENE_CLIENT, /receipt\.summary/);
  assert.match(SCENE_CLIENT, /receipt\.routeKind/);
  // The stub must not exist anywhere.
  assert.ok(!SCENE_CLIENT.includes('not dispatched'));
  assert.ok(!SCENE_PAGE.includes('not dispatched'));
});

test('A-REV 4: the dispatch request carries the CSRF header the server requires', () => {
  // The server refuses every POST without x-apex-ui: 1. The deck has always sent it; the scene's client
  // did not, so a correctly wired form would still have been a 403. Found by DRIVING the endpoint from a
  // test rather than reading the handler, which is the only way this class of defect shows up.
  assert.match(SCENE_CLIENT, /'x-apex-ui': '1'/);
  const fetchBlock = SCENE_CLIENT.slice(SCENE_CLIENT.indexOf("fetch('/api/command/dispatch'"));
  // The window has to reach past the comment explaining WHY the header is there; 400 characters stopped
  // inside the explanation and the guard failed against a correct file.
  assert.match(fetchBlock.slice(0, fetchBlock.indexOf('})')), /'x-apex-ui': '1'/, 'the header must be on THIS request');
});

test('A-REV 4: a second submit while one is in flight cannot double-dispatch', () => {
  assert.match(SCENE_CLIENT, /if \(dispatching\) \{ finishReply\(\); return; \}/);
  assert.match(SCENE_CLIENT, /input\.disabled = true/);
  assert.match(SCENE_CLIENT, /input\.disabled = false/);
});

test('A-REV 4: Enter finishes the typewriter instead of starting a second dispatch', () => {
  assert.match(SCENE_CLIENT, /event\.key === 'Enter' && typing/);
  assert.match(SCENE_CLIENT, /function finishReply/);
  // finishReply writes the WHOLE text, not the prefix it had reached.
  assert.match(SCENE_CLIENT, /reply\.textContent = pendingText/);
  // Reduced motion writes it in one assignment.
  assert.match(SCENE_CLIENT, /if \(reduced\) \{ reply\.textContent = pendingText; return; \}/);
});

// ---------------------------------------------------------------------------------------------
// STAGE A-REV item 3: the beam container, after three CI runs and three different failures.
// ---------------------------------------------------------------------------------------------
test('A-REV 3: the beam container cannot be hit-tested, overflow, or clip its own paths', () => {
  //   pointer-events:none  does NOT remove a box from elementFromPoint - the nine Core points were
  //                        reported "covered" in run 47648921385.
  //   overflow:hidden on a zero-width box clips every child - zero beams drawn in run 47784536563.
  //   overflow:visible lets children grow the document - horizontal overflow with no offender listed
  //                        in run 47797771364.
  //
  // visibility:hidden is the property that satisfies all three at once: the container keeps its layout so
  // nothing escapes the viewport, hit-testing skips it so the Core's points are clear, and its child paths
  // re-enable visibility on themselves so the beams are still painted.
  assert.match(SCENE_CSS, /\.beam-band \{[^}]*visibility: hidden/);
  assert.match(SCENE_CSS, /\.beam-band \.beam \{[^}]*visibility: visible/);
  assert.doesNotMatch(SCENE_CSS, /\.beam-band \{[^}]*pointer-events: none/);
  assert.match(SCENE_CSS, /\.beam-band \{[^}]*inset: 0[^}]*overflow: hidden/);
  // A beam starts at a Core EDGE, never at its centre: a line through the glyph would cross the thing it
  // is meant to connect from.
  assert.match(SCENE_CLIENT, /var ringRadius = Math\.min\(hub\.width, hub\.height\) \* 0\.485/);
  assert.match(SCENE_CLIENT, /var startX = hubCenterX \+ \(targetDx \/ targetLength\) \* ringRadius/);
  assert.match(SCENE_CLIENT, /var startY = hubCenterY \+ \(targetDy \/ targetLength\) \* ringRadius/);
  // And exactly ONE container, because two were an artefact of the zero-width-strip design.
  assert.equal((SCENE_PAGE.match(/class="beam-band"/g) ?? []).length, 1);
});

test('A-REV 3: the size comparison only weighs elements that carry content', () => {
  // Run 47804251713: the Core's area ratio came out 0.198 against "#beam-band" - a 1600x818 decorative
  // layer with no text and no control in it. The gate was right to compare against something; the
  // something was not content. The scan now requires text, an interactive descendant or an explicit role,
  // and skips aria-hidden and data-decorative outright.
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walk, /const carriesContent = \(node\) =>/);
  assert.match(walk, /getAttribute\('aria-hidden'\) === 'true'/);
  assert.match(walk, /data-decorative/);
  assert.match(walk, /text\.length > 0 \|\| !!interactive/);
  assert.match(walk, /if \(!carriesContent\(node\)\) continue;/);
  // And the layer says so about itself, so a reader of the markup does not have to infer it from the CSS.
  assert.match(SCENE_PAGE, /id="beam-band" data-decorative="true" aria-hidden="true"/);
});

test('A-REV 2: the before-pass un-collapses by ATTRIBUTE, not by inline style', () => {
  // THREE VERSIONS OF THIS MEASUREMENT, each one printing a confident number that meant nothing:
  //   v1  parts.splice(0, n, ...parts)  emptied the array it then measured  -> "before 0.0%"
  //   v2  collect every module box whatever its state                      -> "before 54.0%" == after
  //   v3  un-collapse by writing an inline display property                 -> the collapse rule carries
  //       !important, so the inline style lost, the boxes stayed 0x0, the collector skipped them, and
  //       before was 2 - the same as after, for the third time.
  //
  // The attribute is what the rule keys on, so the attribute is what has to go.
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walk, /module\.removeAttribute\('data-empty'\)/);
  assert.doesNotMatch(walk, /module\.style\.display = 'flex'/);
  // And the restoration is asserted, not assumed: an unrestored page would corrupt the AFTER figure.
  assert.match(walk, /const unrecovered = /);
  assert.match(walk, /unrecoveredModules: unrecovered/);
  assert.match(walk, /module\.setAttribute\('data-empty', emptyAttr\)/);
});

test('A-REV 2: the module builders read the keys /api/state actually returns', () => {
  // Run 47784536563 was GREEN with "modules 0/4 shown". Every builder read a key that does not exist, so
  // every module produced zero rows, collapsed - and the "a module with no rows has no box" test passed,
  // because it was true. Nothing was broken by the page's own rules; the page was simply empty, and four
  // gates agreed with it.
  //
  // These paths were taken from a live /api/state response, not from the builders' assumptions.
  // Comments are stripped first: this very test's explanatory prose names the dead keys, and a scan that
  // matched its own documentation would fail on the comment explaining why it exists.
  const code = SCENE_CLIENT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /state\.git\b/);
  assert.doesNotMatch(code, /perception\.loadPerCpu1m/);
  assert.doesNotMatch(code, /memoryUsedPercent/);
  // The names of the leaves are what matter - the builders reach them through local aliases
  // (var cpu = state.resources && state.resources.cpu), which is correct and not something a scan should
  // forbid. So this asserts the leaf names are READ.
  assert.match(code, /loadPerCpu1m/);
  // B1's new sources, likewise taken from a live payload:
  assert.match(code, /processes\.top/, 'the process table reads the inspector reading');
  assert.match(code, /git\.dirtyFiles/, 'the workspace module reads the real git fields');
  // The storage shape is an ARRAY of {path, availableBytes, totalBytes, reported}, not an object with
  // usedBytes. Reading it as an object was the same class of bug as state.git.
  assert.match(code, /r\.storage\.some/, 'storage is read as a list');
  assert.doesNotMatch(code, /storage\.usedBytes/, 'storage has no usedBytes field');
  assert.match(code, /state\.resources\.memory|resources\.memory/);
  // The sensor-inventory reading that A-REV's Sensors module used is gone with that module: STAGE B's
  // nine modules read the fabric directly (resources.*) rather than counting sensor rows. Asserting the
  // key was still read would be asserting that dead code had survived.
  assert.doesNotMatch(code, /hud\.sensor\.sensors/);
  // The integration-provider inventory is likewise no longer read: the modules read `git` directly now,
  // which is what the workspace module should have done from the start.
  assert.doesNotMatch(code, /state\.sources\.providers/);
});

test('A-REV 2: no gate can pass by measuring an empty collection', () => {
  // Four gates in this stage passed over empty collections:
  //   the beam test compared [] to [], because no module had rows so no beam was drawn;
  //   the coverage test accepted a "before" of 0.0%, which is not a low value but a broken measurement;
  //   the module-visibility test asserted that an empty module has no box - true, and useless;
  //   the pointer-position test iterated a list that was never populated.
  // Each now asserts non-emptiness FIRST, so a wrong key surfaces as a failure rather than as agreement.
  const spec = readFileSync(join(appRoot, 'tests', 'e2e', 't47-scene.spec.mjs'), 'utf8');
  // Each is an assertion that the collection is non-empty BEFORE it is compared, whatever the phrasing.
  assert.match(spec, /expect\(visibleWithRows\.length,\s*'at least one module must have real data/);
  assert.match(spec, /expect\(drawn\.length,[\s\S]{0,120}?\)\.toBeGreaterThan\(0\)/);
  // The before figure must be a real fraction: a zero is the signature of a broken measurement, not a
  // low value, and this stage shipped one to a green run.
  assert.match(spec, /coverage\.before[\s\S]{0,150}?toBeGreaterThan\(0\.05\)/);
});

// =============================================================================================
// STAGE B. The nine modules, the stream, and the rules that keep a live page honest.
// =============================================================================================

test('B1: fifteen modules, each declaring an endpoint and a tier, none reading a dead key', () => {
  // Ports are measured from the host inspector; missions and attention are real state projections.
  // Workshop is a recorded topology viewer and intentionally has no execution path.
  const ids = ['clock', 'cpu', 'memory', 'disk', 'network', 'battery', 'processes', 'ports', 'git', 'approvals', 'watchpoints', 'missions', 'attention', 'latch'];
  assert.equal((SCENE_PAGE.match(/class="module"/g) ?? []).length, 15, 'fifteen modules ship');
  for (const id of ids) {
    const element = SCENE_PAGE.match(new RegExp(`<section class="module" id="module-${id}"[^>]*>`));
    assert.ok(element, `#module-${id} exists`);
    assert.match(element[0], /data-source-endpoint="[^"]+"/, `#module-${id} declares its endpoint`);
    assert.match(element[0], /data-evidence-tier="(measured|derived|local|recorded)"/, `#module-${id} declares its tier`);
  }
});

test('B2: no synthetic fill - a graph draws only real samples and says how short the history is', () => {
  // The rule B2 states, as three separate assertions.
  assert.match(SCENE_CLIENT, /function ring\(/, 'samples come from a ring buffer');
  assert.match(SCENE_CLIENT, /var wantsLine = samples\.length >= 2;/, 'a line needs two real points');
  assert.doesNotMatch(SCENE_CLIENT, /generateSample|synthetic|mockSample|fakeSample/, 'nothing invents samples');
  // A short history is LABELLED rather than padded to look like a trend.
  assert.match(SCENE_CLIENT, /no line yet/);
  assert.match(SCENE_CLIENT, /samples\.length === 1 \? '1 sample/);
});

test('B3: no polling for anything the stream carries', () => {
  // The transports B3 rules out, each written as a positive pattern so a failure says which one returned.
  assert.doesNotMatch(SCENE_CLIENT, /setInterval\(refresh, \d+\)/, 'the 3s full-state poll is gone');
  assert.doesNotMatch(SCENE_CLIENT, /setInterval\(refreshIdentity, \d+\)/, 'the 2s identity poll is gone');
  // The clock and the staleness watchdog are timers, and they are timers about TIME, not about data.
  // They are named here so their presence is deliberate rather than an oversight.
  assert.match(SCENE_CLIENT, /setInterval\(renderClock, 1000\)/, 'the clock ticks');
  assert.match(SCENE_CLIENT, /setInterval\(checkStaleness, 250\)/, 'the watchdog polls liveness, not data');
  // And the stream is the transport.
  assert.match(SCENE_CLIENT, /new window\.EventSource\(url\)/);
  assert.match(SCENE_CLIENT, /addEventListener\('telemetry'/);
});

test('B3: a steady-state update mutates in place, never replacing nodes', () => {
  // The registry's whole reason for existing. A module is mounted once and updated thereafter; the
  // update path may write textContent and attributes and must not create or remove elements.
  assert.match(SCENE_CLIENT, /if \(live\.modules\[id\]\.view\) return;/, 'mounting is guarded against a rebuild');
  const mountCalls = (SCENE_CLIENT.match(/mountModule\(/g) ?? []).length;
  assert.ok(mountCalls >= 2, 'mount is reached from applyReading and the clock');
  // The update bodies are collected and checked for node creation.
  const updateBodies = [...SCENE_CLIENT.matchAll(/update: function \(view, reading\) \{([\s\S]*?)\n    \},\n  \}\);/g)]
    .map((match) => match[1]);
  assert.ok(updateBodies.length >= 8, `expected all nine update bodies, found ${updateBodies.length}`);
  for (const body of updateBodies) {
    // createElement is allowed only where the node is thrown away and re-attached into a container whose
    // contents are cleared - the graph cell, which is redrawn from a new sample. Everything else must
    // write to an existing node.
    const withoutGraph = body.replace(/clear\(view\.graphRow\);([\s\S]*?)view\.graphRow\.appendChild/g, '')
      .replace(/clear\(view\.detail\);([\s\S]*?)view\.detail\.appendChild/g, '')
      .replace(/clear\(view\.row\);([\s\S]*?)view\.row\.appendChild/g, '');
    assert.doesNotMatch(withoutGraph, /document\.createElement/,
      'an update body may not create elements outside the redrawn graph cell');
    assert.doesNotMatch(withoutGraph, /innerHTML/);
  }
});

test('B3: a cut marks every module stale, and recovery clears it', () => {
  assert.match(SCENE_CLIENT, /function markStale\(/);
  // The marker is applied to EVERY module, not to a list that has to be kept in step.
  assert.match(SCENE_CLIENT, /document\.querySelectorAll\('\.module'\)/);
  assert.match(SCENE_CLIENT, /all\[i\]\.setAttribute\('data-stale', 'true'\)/);
  assert.match(SCENE_CLIENT, /all\[i\]\.removeAttribute\('data-stale'\)/);
  // A cut is a DEGRADED state, never IDLE: a page whose readings stopped does not know the machine idle.
  assert.match(SCENE_CLIENT, /setState\('DEGRADED', 'the event stream has stopped delivering readings'\)/);
  // The threshold is inside B3's 2 s budget with room for the 250 ms watchdog tick.
  const stale = Number((SCENE_CLIENT.match(/STALE_AFTER_MS = (\d+)/) ?? [])[1]);
  assert.ok(stale > 0 && stale + 250 <= 2000, `stale threshold ${stale}ms + tick must fit inside 2000ms`);
  // Recovery restores the word the page held BEFORE the cut, not DEGRADED.
  assert.match(SCENE_CLIENT, /restoreWord/);
});

test('B3: the server emits telemetry only when values change, on the existing stream', () => {
  const server = readFileSync(join(appRoot, 'src', 'ui', 'server.js'), 'utf8');
  // Same stream, not a second one.
  assert.match(server, /writeFrame\(sub, 'telemetry', frame\)/);
  // The change signature excludes clock fields, which is the bug that made the first version a poll.
  assert.match(server, /const signature = serialised\.replace\(/);
  assert.match(server, /"at":"\*"/);
  // And the reason a new frame was chosen over a new owner is recorded where the code is.
  assert.match(server, /the legacy deck hardcodes the seven owner names/);
});

test('B4: on a phone a rail is a swipeable snap strip, not a squeezed desktop column', () => {
  assert.match(SCENE_CSS, /\.scene-rail \{[^}]*overflow-x: auto/);
  assert.match(SCENE_CSS, /\.scene-rail \{[^}]*scroll-snap-type: x mandatory/);
  assert.match(SCENE_CSS, /\.scene-rail > \.module \{[^}]*scroll-snap-align: start/);
  assert.match(SCENE_CSS, /\.scene-rail > \.module \{[^}]*flex: 0 0 82%/);
});

test('B5: a beam reaches only a module with data', () => {
  assert.match(SCENE_CLIENT, /if \(!moduleState\[module\.id\.replace\('module-', ''\)\]\) continue;/);
  assert.match(SCENE_CLIENT, /if \(box\.width === 0 \|\| box\.height === 0\) continue;/);
});

test('B: no module renders a border, a shadow or a background (borderless line-art)', () => {
  assert.match(SCENE_CSS, /\.module \{ border: 0; background: transparent; box-shadow: none;/);
  // The phone card hairline is the single documented exception, and it is scoped to the phone rail.
  const borders = [...SCENE_CSS.matchAll(/\.module[^{]*\{([^}]*border[^}]*)\}/g)]
    .map((match) => match[1]).filter((body) => /border:\s*(?!0)/.test(body));
  assert.equal(borders.length, 1, `only the phone card hairline may draw a border, found ${borders.length}`);
});

test('B: a partial reading must MERGE, not replace - two producers own different sections', () => {
  // Run 47858276626: 4 of 9 modules mounted on every viewport, and the four that mounted were exactly
  // the ones fed by the boot /api/state read. The machine modules mounted from the first telemetry frame
  // and then collapsed, because the boot read arrived second and replaced the whole reading with its own
  // executive-only one. Whichever producer ran second blanked the other's modules.
  //
  // A section that is ABSENT means "this frame did not carry it"; a section that is present but
  // unavailable means "this source has stopped reporting". Those are different facts and the merge has to
  // distinguish them, which is why the check is `!== undefined` rather than a truthiness test.
  assert.match(SCENE_CLIENT, /var merged = \{/);
  assert.match(SCENE_CLIENT, /reading\.resources !== undefined \? reading\.resources :/);
  assert.match(SCENE_CLIENT, /reading\.processes !== undefined \? reading\.processes :/);
  assert.match(SCENE_CLIENT, /reading\.git !== undefined \? reading\.git :/);
  assert.match(SCENE_CLIENT, /reading\.executive !== undefined \? reading\.executive :/);
  assert.match(SCENE_CLIENT, /live\.lastReading = merged;/);
  assert.match(SCENE_CLIENT, /reading = merged;/);
});

test('B4: content inside a horizontal scroller is reachable, not overflowing', () => {
  // Run 47858276626: the phone failed the no-overflow gate with "0px wider than the viewport (6
  // element(s))". Both halves of that sentence were true and together they were nonsense: the DOCUMENT
  // overflowed by zero, and six cards sat beyond the right edge because B4 turned every phone rail into a
  // horizontal scroll-snap strip and a swipe brings them in.
  //
  // The gate was measuring the wrong thing. Overflow is content the page cannot bring into view; a card in
  // a scroller is exactly content the page CAN bring into view, by the gesture the design is built around.
  const six = Array.from({ length: 6 }, () => ({ tag: 'article', cls: 'module', reachableInScroller: true }));
  const reachable = evaluateHorizontalOverflow({ scrollWidth: 390, clientWidth: 390, overflowing: six });
  assert.equal(reachable.ok, true, 'six swipeable cards in a strip are not six defects');
  assert.equal(reachable.reachableInScroller, 6);

  // And the gate still fails the thing it exists to catch: an element that nothing can scroll to.
  const stuck = evaluateHorizontalOverflow({
    scrollWidth: 420, clientWidth: 390,
    overflowing: [{ tag: 'div', id: 'wide', reachableInScroller: false }],
  });
  assert.equal(stuck.ok, false);
  assert.match(stuck.reason, /30px wider than the viewport \(1 element\(s\)\)/);

  // A mixed page reports only the unreachable ones, so the count in the message is actionable.
  const mixed = evaluateHorizontalOverflow({
    scrollWidth: 420, clientWidth: 390,
    overflowing: [
      { tag: 'article', cls: 'module', reachableInScroller: true },
      { tag: 'div', id: 'stuck', reachableInScroller: false },
    ],
  });
  assert.equal(mixed.ok, false);
  assert.equal(mixed.failing.length, 1);
  assert.equal(mixed.failing[0].id, 'stuck');

  // The walk must actually decide reachability by walking ancestors - a field that is never set would make
  // this whole guard vacuous.
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walk, /const reachableHorizontally = \(node\) => \{/);
  assert.match(walk, /style\.overflowX === 'auto' \|\| style\.overflowX === 'scroll'/);
  assert.match(walk, /reachableInScroller: reachableHorizontally\(node\)/);
});

test('B1: every element id in the page is UNIQUE', () => {
  // Run 48096910887: "8/9 shown - EMPTY BUT PAINTED: module-clock, module-latch". Both modules were
  // mounted, appended, and then updated against the WRONG ELEMENT, so they painted a heading and no
  // reading.
  //
  // The cause: the scene already had a header <span id="scene-clock"> for the top-bar time and a
  // <span id="scene-latch"> for the latch badge. The new module lists reused those exact ids. A duplicate
  // id is not an error the browser reports - getElementById silently returns the FIRST match - so
  // mountModule appended rows into the header span, which cannot hold an <li>, and the module's own list
  // stayed empty. Every gate that reads the module by its wrapper saw a mounted module. Only the row
  // count could see it, and nothing was counting rows at mount time.
  //
  // The scene is built from one template string, so uniqueness is decidable statically.
  // SCENE_PAGE is SCENE_PAGE_BASE: the CSP probe is a separate string produced on request, and it differs
  // by one style attribute, not by an id.
  const ids = [...SCENE_PAGE.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  const counts = new Map();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  const duplicated = [...counts.entries()].filter(([, count]) => count > 1).map(([id]) => id);
  assert.deepEqual(duplicated, [], `duplicate id(s) in SCENE_PAGE: ${duplicated.join(', ')}`);
  assert.ok(ids.length >= 20, `expected a page with real ids, found ${ids.length}`);
});

test('B1: every module list id resolves to an element inside that module, not the header', () => {
  // The weaker property, stated separately: even if ids were unique, a listId that points at an element
  // outside its own module would mount rows into the wrong place and look mounted.
  const client = SCENE_CLIENT;
  const declarations = [...client.matchAll(/id: '([a-z]+)', listId: '([a-z-]+)'/g)];
  assert.ok(declarations.length >= 9, `expected nine modules, found ${declarations.length}`);
  for (const [, id, listId] of declarations) {
    // The list must live in the module with the matching id, and the module block is the <section>.
    const afterModule = SCENE_PAGE.split(`id="module-${id}"`)[1];
    assert.ok(afterModule, `module ${id} has no section`);
    const upToNextSection = afterModule.split('<section')[0];
    assert.ok(
      upToNextSection.includes(`id="${listId}"`),
      `module ${id}: listId "${listId}" is not inside module-${id}`,
    );
    // And it must not be the header's own element of the same name.
    assert.doesNotMatch(listId, /^scene-(clock|latch)$/, `module ${id} reuses the header id ${listId}`);
  }
});

test('B4: the overflow scan weighs layout boxes, not SVG geometry or decoration', () => {
  // The phone's remaining three "overflowing elements" were not layout at all: a path inside a region-sized
  // <svg width=100%> has a bounding rect that follows its stroke, so a beam drawn near the right edge
  // reports a rect past the viewport while contributing nothing to the document's scroll width - the SVG
  // clips it. An aria-hidden decorative layer cannot push a page either.
  //
  // Counting them made the gate unfixable: the layout was correct and the report was about paint.
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walk, /const laidOut = \(node\) => \{/);
  assert.match(walk, /if \(node\.ownerSVGElement \|\| node\.tagName\.toLowerCase\(\) === 'svg'\) return false;/);
  assert.match(walk, /if \(node\.getAttribute\('aria-hidden'\) === 'true'\) return false;/);
  assert.match(walk, /if \(node\.hasAttribute\('data-decorative'\)\) return false;/);
  assert.match(walk, /for \(const node of document\.querySelectorAll\('body \*'\)\) \{\n      if \(!laidOut\(node\)\) continue;/);
});

// ---------------------------------------------------------------------------------------------
// STAGE B3: the five live-update gates, and the flake-hunt that has to exist before Stage C.
// ---------------------------------------------------------------------------------------------

test('T53 review: scene hooks are harness-only and production internals are lexical', () => {
  assert.equal((SCENE_CLIENT.match(/window\.__apexScene/g) ?? []).length, 1);
  assert.match(SCENE_CLIENT, /if \(testMode\) window\.__apexScene = testApi;/);
  assert.match(SCENE_CLIENT, /if \(testMode\) window\.__apexFps = fps;/);
  assert.doesNotMatch(SCENE_CLIENT, /window\.__apexScene\.(?:positionBeams|setStage)\s*\(/);
});

test('B3: the client exposes a real cut and a real reopen, not a simulation', () => {
  // The cut has to act on the product's OWN stream. A test that closes a socket it opened itself measures
  // a connection the product never used; the watchdog notices the absence of frames, and the absence has
  // to be of the real thing.
  assert.match(SCENE_CLIENT, /testApi\.cutStream = function \(\) \{/);
  assert.match(SCENE_CLIENT, /testApi\.reopenStream = function \(\) \{/);
  assert.match(SCENE_CLIENT, /if \(testMode\) window\.__apexScene = testApi;/);
  assert.doesNotMatch(SCENE_CLIENT, /window\.__apexScene\.(?:cutStream|reopenStream)\s*\(/);
  assert.match(SCENE_CLIENT, /try \{ eventSource\.close\(\); \}/);
  assert.match(SCENE_CLIENT, /connectStream\(\);/);
  // And neither seam can fabricate a reading - they only stop and start a connection.
  assert.doesNotMatch(SCENE_CLIENT, /cutStream = function \(\) \{[\s\S]{0,200}applyReading/);
});

test('B3: the watchdog fires before the 2s the gate allows, and recovery restores the prior word', () => {
  // STALE_AFTER_MS must sit between the heartbeat (500ms) and the 2s budget. Shorter and a slow tick is
  // mistaken for a cut; longer and the marker arrives after the gate has already failed - which is a
  // green test running on a page that visibly failed.
  const match = /var STALE_AFTER_MS = (\d+);/.exec(SCENE_CLIENT);
  assert.ok(match, 'the watchdog threshold must be a named constant');
  const staleAfter = Number(match[1]);
  assert.ok(staleAfter > 500, `STALE_AFTER_MS ${staleAfter} must exceed the 500ms heartbeat`);
  assert.ok(staleAfter < 2000, `STALE_AFTER_MS ${staleAfter} must leave room inside B3's 2s budget`);
  // Recovery must restore what the page was saying BEFORE the cut, not DEGRADED.
  assert.match(SCENE_CLIENT, /restoreWord = lastWord;/);
  assert.match(SCENE_CLIENT, /setState\(restoreWord \|\| lastWord, restoreReason\)/);
  // A cut is DEGRADED, not IDLE: a page that stopped receiving readings does not know the machine is idle.
  assert.match(SCENE_CLIENT, /setState\('DEGRADED', 'the event stream has stopped delivering readings'\)/);
  // Every module is marked, not just the one that changed.
  assert.match(SCENE_CLIENT, /all\[i\]\.setAttribute\('data-stale', 'true'\)/);
});

test('B3 FLAKE-HUNT: five identical runs exist in CI, and the table is computed from their JSON', () => {
  const workflow = readFileSync(join(appRoot, '..', '.github', 'workflows', 'apex-app-tests.yml'), 'utf8');
  // A matrix of five, not a loop in one job: five fresh chromium processes on five runners is what
  // measures variance. A loop reuses one container and understates the thing being measured.
  assert.match(workflow, /attempt: \[1, 2, 3, 4, 5\]/);
  assert.match(workflow, /flake-hunt:/);
  assert.match(workflow, /flake-summary:/);
  // fail-fast must be false, or attempt 2 failing cancels 3-5 and the sample is truncated.
  assert.match(workflow, /fail-fast: false/);
  // Each attempt publishes its failures' OWN assertion text, not a count.
  assert.match(workflow, /hunt-\$\{\{ matrix\.attempt \}\}\.json/);
  // The formatter is one module both the workflow and the unit tests drive, so what CI runs is what
  // the tests exercise. (It replaced inline Python in L-135; the gate names the call, not the internals.)
  assert.match(workflow, /node tools\/flake-report\.mjs hunt/);
  assert.match(workflow, /node tools\/flake-report\.mjs table/);
  // The summary distinguishes a flake from a deterministic failure, because they are different defects.
  const reporter = readFileSync(join(appRoot, 'tools', 'flake-report.mjs'), 'utf8');
  assert.match(reporter, /const flaky = \[\];\n  const alwaysFailed = \[\];\n  const alwaysPassed = \[\];/);
  assert.match(reporter, /the always-failing tests above are DEFECTS, not flakes/);
});

test('B1: every module declares a timestamp even when its reading carries none', () => {
  // B1 asks every module for three declarations: source, tier, last-update. `declare()` set the third only
  // when the reading carried a time - so an executive module rendered from the boot read was visible and
  // declaring two of the three. A module that cannot say WHEN its number is from is a number with a
  // heading; the reader cannot tell a second from an hour.
  assert.match(SCENE_CLIENT, /var stampAt = at \|\| new Date\(\)\.toISOString\(\);/);
  assert.match(SCENE_CLIENT, /el\.setAttribute\('data-updated-at', stampAt\)/);
  assert.doesNotMatch(SCENE_CLIENT, /if \(at\) el\.setAttribute\('data-updated-at'/);
  // And the human-readable age reads the same value, so the attribute and the words cannot disagree.
  assert.match(SCENE_CLIENT, /ageWords\(stampAt, Date\.now\(\)\)/);
});

test('B1: weather is not delivered, and no module invents it', () => {
  // The charter is explicit: weather only if a real source exists, otherwise NOT DELIVERED. Absence is
  // asserted rather than trusted, because a hardcoded forecast added later would look like a delivery to
  // every gate that only counts modules.
  assert.doesNotMatch(SCENE_PAGE, /temperature|forecast|humidity|weather/i);
  assert.doesNotMatch(SCENE_CLIENT, /weather|forecast/i);
  const report = readFileSync(join(appRoot, 'reports', 'STAGE_B_REPORT.md'), 'utf8');
  assert.match(report, /Weather[\s\S]{0,400}NOT DELIVERED/);
});

test('B1: the ledger records this stage, and names what each row cost', () => {
  // A ledger row that only says what was added is a changelog. Every row here names the CI run or the
  // measurement that FOUND the defect, because that is the part a reader cannot reconstruct from the diff.
  const ledger = readFileSync(join(appRoot, 'reports', 'TEST_CHANGE_LEDGER.md'), 'utf8');
  for (const id of ['L-89', 'L-90', 'L-91', 'L-92', 'L-93']) {
    assert.match(ledger, new RegExp(`### ${id} - `), `${id} must exist`);
  }
  assert.match(ledger, /48096910887/, 'the duplicate-id run must be cited');
  assert.match(ledger, /0px wider than the viewport/, 'the self-contradicting message must be quoted');
  assert.match(ledger, /60 distinct test\(s\): 1 flaky, 5 always failing/, 'the flake table must be quoted');
});

test('B3: every per-frame path MUTATES, and nothing rebuilds on a steady-state update', () => {
  // The flake-hunt's first useful product: the table read "ALWAYS FAILING: B3: steady-state updates mutate
  // text in place" in 5 of 5 runs, with `removed 17 (added 18)` and `removed 22 (added 18)` as the message.
  //
  // Three separate causes, all of them real:
  //   1. graphCell() was rebuilt every frame by clear() + appendChild() - three modules, ~6 nodes a frame.
  //   2. the processes module REMOVED an unpopulated row, which the next frame rebuilt - 2 nodes per short
  //      table per frame.
  //   3. setModuleState() called positionBeams() on EVERY call, and positionBeams() tore down and rebuilt
  //      every beam. setModuleState runs once per module per frame, so that was up to 9 SVGs a frame.
  //
  // What a reader would have seen is a page that twitched several times a second, and no gate that counted
  // elements could have said so - the counts were all correct. This is why the flicker gate counts
  // REPLACEMENTS rather than presence.
  const client = SCENE_CLIENT;
  // 1. No per-frame teardown of a graph cell.
  assert.doesNotMatch(client, /clear\(view\.graphRow\)/, 'a graph cell must not be cleared every frame');
  assert.match(client, /function graphCell\(key, value, label, width, cell\)/, 'graphCell takes and reuses a cell');
  assert.match(client, /poly\.setAttribute\('points', sparkPoints\(/, 'a live line rewrites its geometry');
  // Every caller reuses its own cell rather than building a new one.
  assert.equal((client.match(/graphCell\('[a-z-]+', [^)]*view\.graphCell\)/g) ?? []).length, 3,
    'all three graph callers pass their existing cell');
  // And the cell is built at MOUNT, not on first update - a cell created during update() is a node added
  // in steady state, which is why the graph cell is now one of the things mount() pays for.
  assert.equal((client.match(/var graphCellEl = graphCell\('[a-z-]+', null,/g) ?? []).length, 3,
    'all three graph cells are built at mount with a null sample');
  // NULL, not 0: ring() ignores a non-finite value, so null samples nothing while 0 would draw a
  // fabricated zero. This assertion is B2 expressed as one literal.
  assert.doesNotMatch(client, /var graphCellEl = graphCell\('[a-z-]+', 0[,\)]/);
  // STRUCTURALLY STATIC: every node the cell will ever have is created in the `if (!cell)` block, and
  // nothing is ever removed from it. Toggling `hidden` is the only structural-looking thing it does.
  assert.match(client, /note\.hidden = wantsLine;/);
  assert.match(client, /svg\.hidden = !wantsLine;/);
  assert.doesNotMatch(client, /host\.removeChild/, 'a graph cell must never lose a node');
  // 2. A process row with no process is hidden, not removed.
  assert.match(client, /cell\.row\.hidden = true; cell\.hidden = true;/);
  assert.doesNotMatch(client, /cell\.row\.parentNode\.removeChild\(cell\.row\)/);
  // 3. Beams are only repositioned when a module's state actually CHANGES.
  assert.match(client, /var changed = moduleState\[id\] !== hasData;/);
  assert.match(client, /if \(!changed\) return;/);
  // And positionBeams diffs rather than clears.
  assert.doesNotMatch(client, /while \(band\.firstChild\) band\.removeChild\(band\.firstChild\)/,
    'the band must not be emptied on every call');
  assert.match(client, /var existing = \{\};/, 'positionBeams keeps a map of the beams that already exist');
  assert.match(client, /svg\.setAttribute\('data-beam-for', module\.id\)/, 'a beam is keyed to its module');
});

test('B3: the flicker test sends a structurally complete resources section', () => {
  // The gate reported "removed 5 (added 6)" and "the mounted set changed (…disk,network… -> …)" on two of
  // five runs. Both messages were true and both were about the TEST: it applied
  // `resources: { cpu, memory }`, and `resources` is ONE section, so that payload REPLACED the whole object,
  // disk and network disappeared from it, their `has()` returned false, and they collapsed. The gate was
  // measuring data being taken away and calling it flicker.
  //
  // A steady-state frame varies VALUES. It does not remove sources. The test now clones the live section
  // and varies two numbers inside it - which is only possible because the client publishes a snapshot.
  const spec = readFileSync(join(appRoot, 'tests', 'e2e', 't47-scene.spec.mjs'), 'utf8');
  assert.match(spec, /resourcesSnapshot\(\)/);
  assert.match(spec, /const resources = JSON\.parse\(JSON\.stringify\(base \|\| \{\}\)\);/);
  // No B3 test may send a bare { cpu, memory } payload: that is the defect, not a detail.
  assert.doesNotMatch(spec, /resources: \{ cpu: \{ available: true/,
    'a B3 frame must not replace the resources section with a partial one');
  // The client publishes the snapshot the tests read.
  assert.match(SCENE_CLIENT, /testApi\.resourcesSnapshot = function \(\) \{/);
  assert.match(SCENE_CLIENT, /if \(testMode\) window\.__apexScene = testApi;/);
});

test('B2: "drawn" means visible, and the gate distinguishes it from "present"', () => {
  // graphCell() builds its note, SVG and polyline on the FIRST call and never removes them - it toggles
  // hidden. So every mounted graph has a .hud-spark in the DOM even with one sample, whose polyline has no
  // points at all. A gate that counts DOM presence therefore counts unwritten polylines as drawn lines; the
  // browser test did exactly that and flaked 1 in 5, which was the window before a second sample arrived.
  //
  // Exactly one of line/note is visible, and the parts are named so the rule cannot be satisfied by
  // accident of ordering.
  assert.match(SCENE_CLIENT, /note\.hidden = wantsLine;/);
  assert.match(SCENE_CLIENT, /svg\.hidden = !wantsLine;/);
  assert.match(SCENE_CLIENT, /var wantsLine = samples\.length >= 2;/);
  // An undrawn line carries no geometry: the polyline is never written unless there are two samples.
  assert.match(SCENE_CLIENT, /if \(wantsLine\) \{\n      poly\.setAttribute\('points', sparkPoints\(samples, w, 40\)\);/);
  const spec = readFileSync(join(appRoot, 'tests', 'e2e', 't47-scene.spec.mjs'), 'utf8');
  assert.match(spec, /const isVisible = \(node\) => \{/);
  assert.match(spec, /expect\(cell\.lineVisible !== cell\.noteVisible,/);
  assert.match(spec, /no synthetic fill: an undrawn line carries no points/);
});

test('B3: the flicker gate separates ELEMENT replacements from TEXT writes by node type', () => {
  // The gate passed its first assertion for the first time and failed its second: "the in-place updates must
  // have actually changed text". Both messages were about the same confusion.
  //
  // `el.textContent = "x"` does not mutate a text node in place - it removes the old text node and inserts a
  // new one. So a page that updates every value correctly produces childList records carrying nodeType 3.
  // Counting those as replacements makes the first assertion unpassable; counting only characterData as a
  // text write makes the second unpassable. Separating them by node type is the only reading that is true
  // of both a correct page and an incorrect one.
  const spec = readFileSync(join(appRoot, 'tests', 'e2e', 't47-scene.spec.mjs'), 'utf8');
  assert.match(spec, /filter\(\(n\) => n\.nodeType === 1\)/);
  assert.match(spec, /some\(\(n\) => n\.nodeType === 3\)/);
  assert.match(spec, /if \(textTouched\) textChanges \+= 1;/);
  // And the gate still requires both: no element churn AND evidence that values actually moved.
  assert.match(spec, /expect\(result\.removed,/);
  assert.match(spec, /expect\(result\.textChanges,/);
});

test('B3: the acknowledgement is written BEFORE the request, not after the reply', () => {
  // The flake table measured this at 110 ms and 130 ms against a 100 ms budget, and both failures were real:
  // the first version set only `data-pending` - a status attribute the owner cannot read - and wrote no TEXT
  // until the router answered. On a fast local server that looks instantaneous; on a loaded runner it is a
  // number over the limit.
  //
  // An acknowledgement means the reader sees that the line was TAKEN. It does not mean the router has
  // answered. Those are two facts and the screen states them separately.
  const client = SCENE_CLIENT;
  const submit = client.slice(client.indexOf("form.addEventListener('submit'"));
  const ackIndex = submit.indexOf('reply.textContent');
  const fetchIndex = submit.indexOf('postLine(value)');
  assert.ok(ackIndex > 0, 'the submit handler must write text');
  assert.ok(fetchIndex > 0, 'the submit handler must dispatch');
  assert.ok(ackIndex < fetchIndex,
    'the acknowledgement text must be written BEFORE the request is issued, or it waits on the network');
  // And the echo carries the line itself, so the reader can see WHAT was accepted.
  assert.match(submit.slice(ackIndex, ackIndex + 120), /reply\.textContent = '[^']*' \+ value;/);
  // The receipt still replaces it when it arrives - the optimistic line is not the answer.
  assert.match(submit, /typeReply\(receiptLine\(result\.body\)\)/);
});

test('B3: requests refused while the walk has taken the server down are not product defects', () => {
  // PASS 3 verifies Degraded by calling fixture.stopServer() and waiting 6 s. Every request in that window is
  // refused correctly. They were landing in `failedRequests` and failing the walk's final assertion - which is
  // why T-46 flaked instead of failing: the refusal only lands if the page happens to poll during the outage.
  // A refusal during a deliberate outage says nothing; a refusal at any other time says everything.
  const spec = readFileSync(join(appRoot, 'tests', 'e2e', 't46-experience.spec.mjs'), 'utf8');
  assert.match(spec, /let serverDownAt = null;/);
  assert.match(spec, /refusedDuringOutage\.push\(entry\);\n\s+return;/);
  // The window must OPEN before the server stops and CLOSE only after the page reconnects.
  const down = spec.indexOf('serverDownAt = Date.now();');
  const stop = spec.indexOf('await fixture.stopServer();', down);
  assert.ok(down > 0 && stop > down, 'the outage window must open before the server is stopped');
  const up = spec.indexOf('serverUpAt = Date.now();');
  const connected = spec.indexOf("recoveredConnectivity", up - 2000);
  assert.ok(up > stop, 'the outage window must close after the restart');
  // And the count is PUBLISHED with a finite ceiling, not merely excluded.
  assert.match(spec, /refusedDuringOutage\.length/);
  assert.match(spec, /\.toBeLessThanOrEqual\(600\)/);
});

test('B3: console errors from the deliberate outage are excused by WORDING, never by blanket silence', () => {
  // A refused request surfaces TWICE: on requestfailed, and as a browser-generated console error. L-100 closed
  // the first door and left the second open, so the next run failed 4/5 on console errors that the walk caused
  // itself. The fix is only correct if the excuse is narrow.
  const spec = readFileSync(join(appRoot, 'tests', 'e2e', 't46-experience.spec.mjs'), 'utf8');
  // The window must be declared before BOTH listeners, or the console handler captures a null.
  const decl = spec.indexOf('let serverDownAt = null;');
  const consoleHandler = spec.indexOf("page.on('console'");
  const requestHandler = spec.indexOf("page.on('requestfailed'");
  assert.ok(decl > 0 && decl < consoleHandler, 'the outage window must be declared before the console listener');
  assert.ok(decl < requestHandler, 'the outage window must be declared before the request listener');
  // The excuse is anchored to the network-failure wording and nothing else.
  //
  // STAGE D CLOSURE, 2026-12-10: the list of network failures gained a FOURTH shape, and this assertion is
  // UPDATED rather than loosened. Run 48594866497 flake hunt 5 failed T-46 with
  // `net::ERR_SOCKET_NOT_CONNECTED` - the same deliberate outage surfacing under another wording, exactly as
  // CONNECTION_RESET did before it. The guarantee this test exists to protect is that the excuse is a CLOSED,
  // PINNED LIST of network-failure wordings and never a blanket silence; adding one named member preserves that
  // guarantee, and the negative assertions below still prove a JS error or a CSP violation reaches the failing
  // list.
  assert.match(spec, /\^Failed to load resource: net::ERR_\(CONNECTION_REFUSED\|CONNECTION_RESET\|EMPTY_RESPONSE\|SOCKET_NOT_CONNECTED\)/);
  // And the list must not have quietly become a wildcard: the alternation is finite and every member is an ERR_.
  const patternLine = spec.split('\n').find((line) => line.includes('isResourceFailure =')) ?? '';
  assert.doesNotMatch(patternLine, /ERR_\.\*|\[A-Z\]\+|\.\*/, 'the excuse must not be a wildcard');
  // Everything else still reaches the failing list: CSP violations and uncaught exceptions are not excused.
  assert.match(spec, /consoleErrors\.push\(text\)/);
  // And the excused count is published with a finite ceiling.
  assert.match(spec, /consoleErrorsDuringOutage\.length/);
});

test('B1: the workshop receipt keeps the artifact id after the simulation runs', () => {
  // Composing a sheet wrote "stored: ws-xxxx", then immediately simulated it and overwrote that line with
  // "simulated: success_verified". The artifact id - the one thing the owner needs to refer to what was just
  // created - existed only in a window between two awaits. T-46's walk caught it by reading the status at the
  // wrong instant; the flake was the page throwing away a receipt, not the walk sampling too early.
  const src = readFileSync(join(appRoot, 'src', 'ui', 'assets.js'), 'utf8');
  const fn = src.slice(src.indexOf('async function simulateWorkshop'), src.indexOf('async function simulateWorkshop') + 900);
  assert.match(fn, /'stored: ' \+ artifactId/, 'the receipt must keep the artifact id');
  assert.match(fn, /simulated: ' \+ report\.status/, 'and it must still report the simulation outcome');
  // The failure path also keeps the id: a failed simulation does not make the artifact disappear.
  assert.match(fn, /simulation failed: ' \+ error\.message/);
});

test('B3: a request already open when the walk kills the server is attributable to the walk', () => {
  // stopServer() resets the connections open at that instant, so a read issued a moment earlier dies with
  // ERR_CONNECTION_RESET. Classifying by FAILURE time misses it - the failure is reported after the window
  // opened - and it failed the walk 1/5 as "GET /api/mission-control, ERR_CONNECTION_RESET".
  const spec = readFileSync(join(appRoot, 'tests', 'e2e', 't46-experience.spec.mjs'), 'utf8');
  // Membership is decided by a snapshot taken at the moment the outage begins, not by the failure time.
  assert.match(spec, /page\.on\('request', \(request\) => \{ inFlight\.add\(request\); \}\)/);
  assert.match(spec, /page\.on\('requestfinished', \(request\) => \{ inFlight\.delete\(request\); \}\)/);
  assert.match(spec, /for \(const live of inFlight\) inFlightAtOutage\.add\(live\);/);
  // The snapshot must be taken BEFORE the sockets close, or it is always empty.
  const snap = spec.indexOf('inFlightAtOutage.add(live)');
  const stop = spec.indexOf('await fixture.stopServer();', snap - 500);
  assert.ok(snap > 0 && snap < stop, 'the in-flight snapshot must be taken before stopServer()');
  // And the excuse covers a network failure OR membership in that snapshot, never one alone.
  assert.match(spec, /outageOpen && \(networkFailure \|\| inFlightAtOutage\.has\(request\)\)/);
  assert.match(spec, /ERR_CONNECTION_REFUSED\|ERR_CONNECTION_RESET\|ERR_EMPTY_RESPONSE\|ERR_NETWORK_CHANGED/);
});

test('REPORT: every test name the report cites actually exists in the suite', () => {
  // THIS GATE EXISTS BECAUSE I FABRICATED FOUR TEST IDS IN THIS VERY REPORT.
  //
  // While correcting the accounting section I "fixed" seven PASS rows by naming the test behind each. Four of
  // those names did not exist: there was no B4 test anywhere in the suite and no B5 test either, and I had
  // written both into a conformance table as PASS. The two B1 rows named assertions that were never written.
  //
  // That is the worst failure mode available to this project. A report is read INSTEAD of the code, so a
  // fabricated test id is more dangerous than a missing one: it converts "not delivered" into "delivered and
  // verified", and it does so in the exact format the charter asks for. Nobody reading §5 could tell.
  //
  // So the citation is now checked mechanically. Every backticked string in the report's conformance table
  // that looks like a test name must appear verbatim as a test title in this repository.
  const report = readFileSync(join(appRoot, 'reports', 'STAGE_B_REPORT.md'), 'utf8');
  // §5.1 is the correction section, and it has to NAME the fabricated ids in order to record them. Those
  // names are deliberately not test titles, so the section is excluded - and excluding it by its heading is
  // the only reason this gate can pass on a report that documents its own fabrication. Everything else in
  // §5 must resolve.
  const sectionStart = report.indexOf('## 5. CONFORMANCE');
  const correctionStart = report.indexOf('### 5.1 A correction, made against myself');
  const sectionEnd = report.indexOf('## 6. NOT DELIVERED');
  assert.ok(correctionStart > sectionStart && correctionStart < sectionEnd, 'the report must carry its own correction section');
  const conformance = report.slice(sectionStart, correctionStart);
  // A cited test name is a backticked run that starts with a known prefix. Anchored on the prefix so prose
  // and file paths in the same table are not mistaken for citations.
  const cited = Array.from(conformance.matchAll(/`((?:A-REV|A1|B1|B2|B3|B4|B5|ITEM)[^`]*)`/g)).map((m) => m[1]);
  assert.ok(cited.length >= 8, `the conformance table must cite tests, found ${cited.length}`);
  // Collect every test title in the repository.
  const suites = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); }
      else if (/\.(spec\.mjs|test\.js)$/.test(entry.name)) suites.push(full);
    }
  };
  walk(join(appRoot, 'tests'));
  const titles = new Set();
  for (const file of suites) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\btest\(\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g)) {
      titles.add(match[2]);
    }
  }
  const missing = [];
  for (const citation of cited) {
    // A truncated citation ends in "..." and is checked only on its prefix, because the table abbreviates.
    // A citation names a test AND the file it lives in: "(t47)" means t47-scene.spec.mjs. Checking the name
  // alone is not enough, and the first version of this gate proved it: I swapped a correct citation for a
  // name that exists in a DIFFERENT file, and the gate passed. A report that points a reader at the wrong
  // test is only slightly better than one that points at no test, so the file is checked too.
  const needle = citation.replace(/\.\.\.$/, '');
    const found = Array.from(titles).some((title) => title.startsWith(needle) || title.includes(needle));
    if (!found) missing.push(citation);
  }
  assert.deepEqual(missing, [],
    `the report cites test names that do not exist: ${missing.map((m) => JSON.stringify(m)).join(', ')}`);

  // AND THE FILE IT NAMES. "(t47)" must point at t47-scene.spec.mjs, "(t46)" at t46-experience.spec.mjs.
  // Read the citation and its immediate suffix together, because the file is written right after it.
  const fileAliases = { t46: 't46-experience.spec.mjs', t47: 't47-scene.spec.mjs' };
  const wrongFile = [];
  for (const match of conformance.matchAll(/`((?:A-REV|A1|B1|B2|B3|B4|B5|ITEM)[^`]*)`\s*\(([a-z0-9]+)\)/g)) {
    const [, citation, alias] = match;
    const expected = fileAliases[alias];
    if (!expected) continue;
    const needle2 = citation.replace(/\.\.\.$/, '');
    const inExpected = suites
      .filter((file) => file.endsWith(expected))
      .some((file) => {
        const text = readFileSync(file, 'utf8');
        return Array.from(text.matchAll(/\btest\(\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g))
          .some((m) => m[2].startsWith(needle2) || m[2].includes(needle2));
      });
    if (!inExpected) wrongFile.push(`${citation} (claimed ${alias})`);
  }
  assert.deepEqual(wrongFile, [],
    `the report points at the wrong file for: ${wrongFile.map((m) => JSON.stringify(m)).join(', ')}`);
});

test('REPORT: every browser assertion that can fail on timing NAMES ITSELF', () => {
  // The flake-hunt's annotations are truncated by GitHub, and Playwright's own failure output is ANSI
  // coloured, so the assertion text is usually the part that is lost. `expect(locator, message)` prints the
  // message BEFORE the coloured block, which means a labelled assertion survives truncation and an
  // unlabelled one does not.
  //
  // T-38 and T-40 each flaked with an unreadable annotation - T-38 twice, never explained. This gate makes
  // that impossible to repeat: every toContainText in those two files must carry a message naming the test
  // and the element.
  for (const [file, label] of [['t38-values-workspace-trace.spec.mjs', 'T-38'], ['t40-changeset-drift-command-help.spec.mjs', 'T-40']]) {
    const spec = readFileSync(join(appRoot, 'tests', 'e2e', file), 'utf8');
    const lines = spec.split('\n').filter((line) => /\.toContainText\(/.test(line));
    assert.ok(lines.length > 0, `${file} must contain assertions`);
    const unlabelled = lines.filter((line) => !new RegExp(`${label} [#a-zA-Z0-9-]+`).test(line));
    assert.deepEqual(unlabelled, [], `${file} has assertions that cannot name themselves when they fail`);
  }
});

test('T-40: the client reads the base digest in the shape the server actually sends it', () => {
  // THE DEFECT: listing rows carry `base: { exists, digest }`; the client read a flat `record.baseDigest`,
  // which does not exist on a listing row. Every candidate hydrated from the ledger got null and rendered
  // "base absent (the file does not exist yet)" for a file on disk. It looked like a 1-in-5 flake because it
  // only bit when the listing refresh beat the assertion - and like an unreadable flake until the assertions
  // were labelled.
  //
  // A field name that appears in one file and not the other is exactly what a gate can catch, so this one
  // reads both sides and compares.
  const server = readFileSync(join(appRoot, 'src', 'workshop', 'sandbox.js'), 'utf8');
  const client = readFileSync(join(appRoot, 'src', 'ui', 'assets.js'), 'utf8');
  // The server's listing shape.
  assert.match(server, /base: record\.base\?\.exists === true \? \{ exists: true, digest: record\.base\.digest \?\? null \}/,
    'the listing must send a nested base object');
  // The client must read that nested shape, on BOTH the hydrate path and the new-record path.
  const reads = client.match(/baseDigest: record\.base\?\.digest/g) ?? [];
  assert.equal(reads.length, 2, 'both baseDigest assignments must read the nested shape');
  // And the flat read must survive only as a fallback, never as the first choice.
  assert.ok(!/baseDigest: record\.baseDigest\.\?\?/.test(client.replace(/\s/g, '')),
    'a flat baseDigest must not be the primary read');
  // The render must still distinguish absent from a digest - the honest branch is not the bug.
  assert.match(client, /'absent \(the file does not exist yet\)'/);
});

test('REPORT: every test name cited in the SUPPLEMENTARY section also exists', () => {
  // The §5.1 gate covers the conformance table. The supplementary section (S1-S9) cites tests too, and it was
  // written in one pass - exactly the conditions that produced seven fabricated ids the first time. The same
  // mechanical check now runs over it, so the section cannot quietly acquire a citation to a test nobody wrote.
  const report = readFileSync(join(appRoot, 'reports', 'STAGE_B_REPORT.md'), 'utf8');
  const supp = report.slice(report.indexOf('# STAGE B - SUPPLEMENTARY EVIDENCE') >= 0
    ? report.indexOf('# STAGE B - SUPPLEMENTARY EVIDENCE')
    : report.indexOf('# STAGE B — SUPPLEMENTARY EVIDENCE'));
  assert.ok(supp.length > 0, 'the supplementary section must exist');
  // A citation that WRAPS across lines cannot be matched against a one-line test title, and the first run of
  // this gate found one: a name broken after "visible". That is a real defect in the report - a reader
  // copy-pasting it gets a broken query - so whitespace is normalised on BOTH sides rather than the wrap being
  // tolerated on one.
  const cited = Array.from(supp.matchAll(/`((?:A-REV|A1|B1|B2|B3|B4|B5|ITEM)[^`]*)`/g))
    .map((m) => m[1].replace(/\s+/g, ' ').trim());
  assert.ok(cited.length >= 6, `the supplementary section must cite tests, found ${cited.length}`);
  const suites = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); }
      else if (/\.(spec\.mjs|test\.js)$/.test(entry.name)) suites.push(full);
    }
  };
  walk(join(appRoot, 'tests'));
  const titles = new Set();
  for (const file of suites) {
    for (const m of readFileSync(file, 'utf8').matchAll(/\btest\(\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1/g)) {
      titles.add(m[2].replace(/\s+/g, ' ').trim());
    }
  }
  const missing = [];
  for (const citation of cited) {
    const needle = citation.replace(/\.\.\.$/, '');
    if (!Array.from(titles).some((title) => title.includes(needle))) missing.push(citation);
  }
  assert.deepEqual(missing, [],
    `the supplementary section cites test names that do not exist: ${missing.map((m) => JSON.stringify(m)).join(', ')}`);
});

test('T-41: the candidate MERGE never manufactures a verification', () => {
  // A listing row says `verified: true` and carries no parser output, no passed/total counts and no sandbox
  // runner result. Synthesising a verification object from that boolean satisfies the badge ("verified")
  // while leaving the row with no "N passed, M failed" line - a row claiming a verification it cannot show,
  // reported by t41 as "the row must state the runner's counts".
  //
  // SCOPE, stated because the first version of this gate got it wrong twice: this checks the MERGE path
  // inside hydrateCandidates - the branch that reconciles a listing row with a candidate the page already
  // holds. The NEW-RECORD branch below it has carried the same stub since c62b099, before Stage B, and it is
  // NOT asserted here because it is not a change this stage made. Widening the fix there would be scope the
  // L-108 bug never asked for.
  const client = readFileSync(join(appRoot, 'src', 'ui', 'assets.js'), 'utf8');
  const from = client.indexOf('function hydrateCandidates');
  // A top-level function closes with a brace at column 0. Two earlier anchors found an indented inner brace
  // and cut the slice short of the line under test.
  const endMatch = /\n\}\n/g;
  endMatch.lastIndex = from;
  const close = endMatch.exec(client);
  assert.ok(from > 0 && close, 'hydrateCandidates must be found and must close at column 0');
  const fn = client.slice(from, close.index + 3);
  // The merge branch is everything up to the `return existing;` that ends it.
  const mergeAt = fn.indexOf('const mergedFields = {');
  const mergeEnd = fn.indexOf('};', fn.indexOf('drift:', mergeAt));
  assert.ok(mergeAt > 0 && mergeEnd > mergeAt, 'the merge object literal must be found');
  const merge = fn.slice(mergeAt, mergeEnd);
  assert.ok(!/verification:\s*record\.verified === true/.test(merge),
    'the merge must not synthesise a verification from the listing boolean');
  assert.ok(!/fromListing: true/.test(merge), 'no listing-derived verification stub may exist in the merge');
  // The page's own verification survives - that is what the merge exists to preserve.
  assert.match(merge, /verification: existing\.verification/);
  // And the L-108 repair it was widened over must still be here, or the cure has reintroduced the disease.
  assert.match(merge, /baseDigest: record\.base\?\.digest/);
});

test('T-41: a row never prints a count it does not have', () => {
  // THE DEFECT, AND IT WAS VISIBLE ON SCREEN.
  //
  // A candidate hydrated from the candidate ledger carried `{ verified: true, passed: true }` - a stub built
  // from the listing's boolean. The renderer reads `verification.passed + '/' + verification.total`, so the
  // row printed:
  //
  //     parser n/a · ran no · exit n/a · true/undefined checks passed
  //
  // The badge said "verified" and the line under it said "undefined". t41 reports the symptom as "the row
  // must state the runner's counts: src/greeting.js".
  //
  // THE RACE THAT EXPOSED IT, which is why this is not a cosmetic fix: the server broadcasts `workshop` after
  // it writes the verify response, and the client's handler calls refreshCandidateListing(), which hydrates
  // from the ledger. That refresh can land BEFORE the awaiting fetch sets `candidate.verification = data`, so
  // the page's real record is replaced by a listing stub at exactly the wrong instant. Whether the row shows
  // counts then depends on which promise resolves first - a genuine product race, not a test problem.
  const client = readFileSync(join(appRoot, 'src', 'ui', 'assets.js'), 'utf8');
  const from = client.indexOf('const currentCandidateRow');
  const rowStart = from >= 0 ? from : client.indexOf('function renderCandidates');
  const endMatch = /\n\}\n/g;
  endMatch.lastIndex = rowStart;
  const close = endMatch.exec(client);
  assert.ok(rowStart > 0 && close, 'the candidate row renderer must be found');
  const row = client.slice(rowStart, close.index + 3);
  // 1. The stub is gone: the listing may not manufacture a verification record.
  assert.ok(!/verification:\s*record\.verified === true/.test(client),
    'no path may synthesise a verification record from the listing boolean');
  // 2. The listing still surfaces as a FLAG, so t39's "not checked" regression cannot come back.
  assert.match(client, /verifiedFromListing: record\.verified === true/);
  assert.match(row, /candidate\.verifiedFromListing === true/);
  // 3. The counts line is guarded by the presence of counts.
  assert.match(row, /const hasCounts = Number\.isFinite\(Number\(candidate\.verification\.passed\)\)/);
  assert.match(row, /checks passed: not reported/);
  // 4. The counts interpolation still exists - a row WITH counts must print them - but it must sit inside the
  //    hasCounts branch, so the only way `passed` reaches the screen is when it is a real number. The first
  //    version of this check banned the interpolation outright, which would have failed the correct code: the
  //    defect was never the interpolation, it was interpolating unconditionally.
  const countsAt = row.indexOf("candidate.verification.passed + '/' + candidate.verification.total");
  assert.ok(countsAt > 0, 'a row with real counts must still print them');
  const guardAt = row.indexOf('const hasCounts =');
  assert.ok(guardAt > 0 && guardAt < countsAt, 'the counts must only be printed after hasCounts is computed');
  //    The interpolation is inside the ternary whose other arm is the honest fallback, so a non-numeric
  //    `passed` routes to "checks passed: not reported" instead of reaching the screen.
  const between = row.slice(guardAt, countsAt);
  assert.match(between, /hasCounts/,
    'the counts branch must be the guarded one, not the fallback');
  assert.match(row, /: 'checks passed: not reported'/,
    'the unguarded arm must say the count was not reported rather than printing a non-number');
  // 5. THE BUNDLE STILL PARSES. assets.js carries the client as a template literal, so `node --check` on the
  //    file passes while the CLIENT inside it is broken - and this row's edit broke it exactly that way. One
  //    stray closing paren (a three-armed edit that needed two) made 66 tests fail across the suite while the
  //    file itself was still valid JavaScript. The check is `new Function`, which parses without running.
  assert.doesNotThrow(() => {
    // eslint-disable-next-line no-new-func
    new Function(UI_CLIENT);
  }, 'the UI client template literal must parse as JavaScript');
});

test('T-41: no continuation writes a candidate captured before its own await', () => {
  // THE MECHANISM OF THE t41 FLAKE, AS A GATE.
  //
  // The verify endpoint broadcasts 'workshop' after writing its response; the client's handler refreshes the
  // candidate list, which REPLACES wsState.candidates. A function that captures `candidate` before awaiting
  // and writes to it afterwards writes onto an object nothing renders any more. The row on screen keeps the
  // listing row: badge "verified", no counts. t41 reports exactly that.
  //
  // The fix is liveCandidate(): re-resolve from the array after the await. This gate enforces it structurally,
  // because the race only shows up in one hunt out of five and cannot be observed in this sandbox at all.
  const client = readFileSync(join(appRoot, 'src', 'ui', 'assets.js'), 'utf8');
  for (const fn of ['verifyCandidate', 'rollbackApply']) {
    const start = client.indexOf('async function ' + fn);
    assert.ok(start > 0, fn + ' must exist');
    const end = client.indexOf('\nasync function ', start + 1);
    const body = client.slice(start, end > 0 ? end : start + 8000);
    assert.ok(body.includes('liveCandidate('),
      fn + ' must re-resolve its candidate after awaiting: a captured object can be replaced by the '
      + 'listing refresh, and writing to it silently loses the verification the row needs');
    // Only the CONTINUATION is constrained. Setting busy=true BEFORE the request is correct and necessary -
    // it disables the controls while the work runs - so the check starts at the first await, which is the
    // point after which the captured object may already have been replaced.
    const awaitAt = body.indexOf('= await api(');
    assert.ok(awaitAt > 0, fn + ' must await the api');
    const continuation = body.slice(awaitAt);
    // The verification write must go through a name that was re-resolved, not through the captured binding.
    // Checking only that liveCandidate() appears SOMEWHERE in the function is not enough - the first version
    // of this gate passed against a deliberately-reverted write, because the helper was still called in the
    // finally block. The assertion has to be about the write itself.
    if (fn === 'verifyCandidate') {
      assert.match(continuation, /const current = liveCandidate\(candidateId, candidate\);[\s\S]{0,120}current\.verification = data;/,
        'verifyCandidate must write the verification to a re-resolved candidate, not to the captured one');
    }
    for (const field of ['verification', 'applied', 'drift', 'busy']) {
      const stale = new RegExp('(?<!current\\.|\\.)candidate\\.' + field + '\\s*=[^=]');
      assert.ok(!stale.test(continuation),
        fn + ' still writes candidate.' + field + ' after its await: use liveCandidate(), because the '
        + 'listing refresh can replace that object and the write is then lost');
    }
  }
  // The helper itself must fall back rather than return undefined for a vanished candidate.
  assert.match(client, /function liveCandidate\(candidateId, fallback\) \{\s*return wsState\.candidates\.find\(\(c\) => c\.candidateId === candidateId\) \?\? fallback \?\? null;/);
});

test('A-REV 5: ring depth is monotonic with radius, and every layer carries one', () => {
  // STAGE A-REV ITEM 5. The Core used to be five flat rings: opacity was hand-picked per layer (.9, .75,
  // .55) and nothing tied it to position, so "depth" was three constants that happened to descend. Depth is
  // now a declared property and everything visual is derived from it.
  //
  // This gate pins the two facts that make the lens legible:
  //   1. depth increases strictly as radius decreases - the widest ring is nearest the eye;
  //   2. no two layers share a depth, so no two rings render at the same distance.
  const byDepth = [...RING_LAYERS].sort((a, b) => a.depth - b.depth);
  assert.deepEqual(byDepth.map((r) => r.depth), [0, 1, 2, 3, 4], 'depths must be exactly 0..4, no gaps or ties');
  for (let i = 1; i < byDepth.length; i += 1) {
    assert.ok(byDepth[i].r < byDepth[i - 1].r,
      `depth ${byDepth[i].depth} (r=${byDepth[i].r}) must be smaller than depth ${byDepth[i - 1].depth} `
      + `(r=${byDepth[i - 1].r}): a deeper ring is a tighter ring, or the lens is inverted`);
  }
  // Depth is carried into the DOM, so a stylesheet (or a test) can address a ring by its distance rather
  // than by its hand-written id. `data-depth` is an ATTRIBUTE: no inline style, so no CSP exposure.
  const page = scenePageWith();
  assert.equal((page.match(/class="ring-layer" data-layer="[a-z-]+" data-speed="[-0-9.]+" data-depth="\d"/g) ?? []).length,
    RING_LAYERS.length, 'every ring layer must carry data-depth');
  assert.equal((page.match(/class="core-ring [a-z-]+ depth-\d"/g) ?? []).length, RING_LAYERS.length,
    'every ring circle must carry its depth class');
});

test('A-REV 5: the stylesheet agrees with DEPTH_CURVE, so the curve is one number and not two guesses', () => {
  // The failure this prevents: someone edits DEPTH_CURVE, the CSS keeps the old constants, and the gate
  // suite stays green while the screen shows a different lens than the code claims.
  for (const step of DEPTH_CURVE) {
    const rule = new RegExp(`\\.core-ring\\.depth-${step.depth} \\{ opacity: ${step.opacity}; stroke-width: ${step.strokeWidth}; \\}`);
    assert.match(SCENE_CSS, rule,
      `the stylesheet must state depth-${step.depth} exactly as DEPTH_CURVE does `
      + `(opacity ${step.opacity}, stroke-width ${step.strokeWidth})`);
  }
  // And the curve must actually descend. A flat curve is the defect item 5 named.
  const opacities = DEPTH_CURVE.map((s) => s.opacity);
  for (let i = 1; i < opacities.length; i += 1) {
    assert.ok(opacities[i] < opacities[i - 1], 'each step back must be dimmer than the one before it');
  }
  const widths = DEPTH_CURVE.map((s) => s.strokeWidth);
  for (let i = 1; i < widths.length; i += 1) {
    assert.ok(widths[i] < widths[i - 1], 'each step back must be thinner than the one before it');
  }
});

test('A-REV 5: the bloom exists, is clipped inside the Core, and is not animated', () => {
  // The bloom is a blurred copy of the rings painted UNDER them. Three properties matter and each has a
  // reason:
  //   - CLIPPED to a circle of r=50: a halo that escapes the Core's disc would paint outside the element
  //     box, and no box gate in this suite could see it. Paint that can leave its own box is not measured
  //     by anything here, so it is not allowed to exist.
  //   - Painted BEFORE the ring layers in document order, so a ring's stroke stays crisp on top of its
  //     own halo rather than dissolving into it.
  //   - NOT ANIMATED. The rings are driven by one rAF loop (A2). A filter that re-rasterises every frame
  //     is how a 60fps scene becomes a 20fps scene on a software renderer, and the fps gate would fail
  //     for a reason nobody would trace back to a blur.
  const page = scenePageWith();
  assert.match(page, /<g class="core-bloom" clip-path="url\(#core-bloom-clip\)" filter="url\(#core-bloom-filter\)"/);
  assert.match(page, /<clipPath id="core-bloom-clip"><circle cx="50" cy="50" r="50"\/><\/clipPath>/);
  assert.equal((page.match(/class="bloom-ring depth-\d"/g) ?? []).length, RING_LAYERS.length,
    'every ring must have a bloom counterpart, or the halo is uneven across the lens');
  // Document order: the bloom group precedes the first ring layer.
  const bloomAt = page.indexOf('<g class="core-bloom"');
  const firstRingAt = page.indexOf('<g class="ring-layer"');
  assert.ok(bloomAt > 0 && firstRingAt > bloomAt, 'the bloom must be painted beneath the rings');
  // The filter appears ONCE as a definition and once as a reference - never inside a keyframe.
  assert.ok(!/@keyframes[^}]*core-bloom/.test(SCENE_CSS), 'the bloom must not be animated');
  // No inline styles: the bloom is styled entirely by the stylesheet, so the CSP gate stays satisfied.
  assert.equal((page.match(/\sstyle=/g) ?? []).length, 0);
  for (const step of DEPTH_CURVE) {
    assert.match(SCENE_CSS, new RegExp(`\\.bloom-ring\\.depth-${step.depth} \\{ opacity: ${step.bloomOpacity};`),
      `bloom depth-${step.depth} must use the curve's value`);
  }
});

test('A-REV 5 BROKEN FIXTURE: an inverted depth curve FAILS the monotonicity check', () => {
  // A gate that has only ever seen passing data is untested. This rebuilds the check against a lens whose
  // nearest ring is the TIGHTEST one - a plausible mistake if someone sorts by radius in the wrong
  // direction - and asserts the same predicate rejects it.
  const inverted = [...RING_LAYERS].map((l, i) => ({ ...l, depth: RING_LAYERS.length - 1 - i }));
  const byDepth = [...inverted].sort((a, b) => a.depth - b.depth);
  let threw = false;
  for (let i = 1; i < byDepth.length; i += 1) {
    if (!(byDepth[i].r < byDepth[i - 1].r)) { threw = true; break; }
  }
  assert.equal(threw, true, 'the monotonicity predicate must reject an inverted lens');
});

test('T53 Step 1 visual fixes: cyan unavailable Core, line-art lower rails, spacing, progress geometry and beam accent', () => {
  assert.match(SCENE_CSS, /html\[data-accent="unavailable"\] \{ --accent: var\(--cyan\); --accent-secondary: var\(--cyan\); \}/,
    'honest unavailable identity uses JARVIS cyan, not muted grey');
  assert.match(SCENE_CSS, /\.core-bloom \{[^}]*opacity: \.9/);
  assert.match(SCENE_CSS, /\.bloom-ring\.depth-0 \{ opacity: 0\.52; stroke-width: 1\.35; \}/,
    'default Core bloom must be visible');
  assert.match(SCENE_CSS, /\.scene-rail \{ display: flex; flex-direction: column; justify-content: space-between/,
    'desktop live modules distribute through the full column');
  assert.match(SCENE_CSS, /\.scene-rail \{ max-height: min\(100%, 64vw\); \}/,
    'live rails use the available lower scene band');
  assert.match(SCENE_CSS, /\.module-body > li \+ li \{ margin-top: \.12rem; \}/,
    'left-rail rows retain separation');
  assert.match(SCENE_CSS, /\.module-body \{ list-style: none; margin: 0; padding: 0; overflow-y: auto; min-height: 4rem;/,
    'every panel has a viewport tall enough to show one measured clock row while overflowing siblings still scroll');
  assert.doesNotMatch(SCENE_CSS, /\.module-body \{ min-height: 3rem; \}/,
    'the row-height floor is global, not a tablet-only exception');
  assert.match(SCENE_CSS, /\.hud-spark \{ width: 100%; height: 44px/,
    'CPU and memory histories have larger line-art plots');
  assert.match(SCENE_CSS, /\.beam-band \.beam-live \{ stroke: var\(--accent\)/,
    'beam strokes follow the Core identity accent');
  assert.doesNotMatch(SCENE_CSS.match(/\.beam-band \.beam-live \{[^}]+\}/)?.[0] ?? '', /255, 176, 0|#ffb000/i,
    'beam lines must not use gold');
  assert.match(SCENE_CLIENT, /workspace status n\/a/,
    'the Git module states when its live reading is unavailable');
  assert.match(SCENE_CLIENT, /no active missions/,
    'the missions module retains a line-art idle state instead of collapsing');
  assert.match(SCENE_CLIENT, /var radius = 47\.5;/,
    'segmented blocks fit visibly inside the Core SVG');
  assert.match(SCENE_CLIENT, /Math\.round\(progressValue \* total\)/,
    'filled arc length remains bounded by the authoritative progress fraction');
  const browserSpec = readFileSync(join(appRoot, 'tests', 'e2e', 't47-scene.spec.mjs'), 'utf8');
  assert.match(browserSpec, /getTotalLength\(\)/,
    'the browser test must measure actual SVG arc length');
  assert.match(browserSpec, /measure\(0\.5\)/);
  assert.match(browserSpec, /measure\(1\)/);
});
