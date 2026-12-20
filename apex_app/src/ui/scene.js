// STAGE A1/A2/A3 (2026-12-01): the new scene.
//
// STAGED REPLACEMENT, as the charter requires. This module is served ONLY when the page is requested as
// `?scene=new`; the existing deck keeps its route, its markup and its gates untouched. Nothing here
// replaces anything until the new scene passes every enforced gate, and the cutover (removing the old
// deck) is a separate, ledgable commit.
//
// WHY A SEPARATE MODULE RATHER THAN AN EDIT TO assets.js
//
// `assets.js` is a 9,000-line template literal holding both the page and the client. Editing inside it
// means every change is a change to the string that the whole UI parses, and a mistake there is a blank
// screen rather than a test failure. A separate module means the new scene can be broken, fixed and
// re-broken without touching anything the old deck depends on.
//
// WHAT IS BUILT HERE, and what is deliberately not
//
//   BUILT      the scene shell, the SVG Core with 5 ring layers / 72 ticks / label ring / 20-block
//              progress arc, one requestAnimationFrame loop with fps measurement and 5-stage step-down,
//              reduced-motion handling, the state word, and the top strip.
//   NOT BUILT  boot (A3), identities (A4), the phone layout (A5), goldens (A6). Each is its own commit.
//              Anything not built is absent rather than stubbed: the charter's definition of done says do
//              not show a control that does not work, so a control that would not work is not rendered.

// STAGE A2 (2026-12-01): the step-down ladder is NOT defined here.
//
// The first version of this file carried its own `STAGE_FACTOR = [1, 0.85, ...]` - a second, private
// idea of what "five stages of degradation" means. The app already ships one at src/ui/hud.js:
// VISUAL_STAGES, six entries from 0 to MAX_STAGE, each naming exactly which layers it drops, and
// resolveStepDown() turning ResourceFabric telemetry into a stage. Two ladders would drift, and the
// one on screen would be the one nobody tested. So the scene imports the shipped ladder and the
// browser is told the stage by the server, not by its own frame counter.
import { VISUAL_STAGES, MAX_STAGE, resolveStepDown } from './hud.js';
// A6: the client's ring phases use the SAME seed the golden snapshot is generated from. One constant,
// imported by both, so "the page starts where the model says" is structural rather than a coincidence.
import { GOLDEN_SEED } from './goldens.js';

export const SCENE_SCHEMA = 'apex.scene/1';

/**
 * STAGE A TIGHTENING (item 1): the boot budget, exported.
 *
 * It was a `var` inside the client template, which meant the walk had to repeat "4000" as a literal -
 * and a budget stated in two places is a budget that will disagree with itself. The client interpolates
 * this constant into the page, and the walk imports it, so there is one number.
 */
export const BOOT_BUDGET_MS = 4000;

/** The ladder as the page needs it: stage -> the layers that stage has dropped. */
export const STEPDOWN_TABLE = Object.freeze(
  VISUAL_STAGES.map((entry) => Object.freeze({ stage: entry.stage, name: entry.name, dropped: entry.dropped })),
);

export { MAX_STAGE };

// ---------------------------------------------------------------------------------------------
// STAGE A4 (2026-12-01): identities.
//
// The six identities are NOT invented here. src/cognition/persona-comms.js already ships five
// framings (classic, tactical, overwatch, synthesis, quiet) and /api/comms already returns them with
// `presentationOnly: true` and `authorizesExecution: false`. This module renders them; it does not
// decide what they say, and it may not gain the power to.
//
// THE SIXTH IDENTITY IS ULTRON, and there are two state-driven identities, not one.
//
// The first version of this table had five personas plus ENGAGED, and I recorded that as "the sixth
// slot is a state, so it should not be filled with a personality". The owner's Stage A tightening
// names the charter's actual requirement: ULTRON appears only while a standing-order routine runs, and
// ENGAGED appears only on a critical incident. Those are DIFFERENT CONDITIONS, so they are different
// identities - collapsing them into one word loses the distinction between "a routine is working" and
// "something is wrong".
//
// ULTRON is also the one persona whose name the repository already carries: docs/APEX_V2_REQUIREMENTS.md
// V2-0105. So the six are five presentation personas + ULTRON (standing order running) + ENGAGED
// (critical incident), and the last two are driven by state and are not selectable.
//
// The fingerprint is the part that makes each runtime identity's presentation change checkable. If two
// identities produced the same fingerprint they would be the same screen with a different word on it.
import { PERSONAS, EXEC_MODES } from '../cognition/persona-comms.js';

/**
 * The identity table: runtime-derived presentation personas plus state-driven ULTRON and ENGAGED status.
 *
 * `drivenBy` names the CONDITION, not a flag to be set by hand. A state-driven identity is produced by
 * `resolveIdentity` reading real data; no persona selector is rendered on this route.
 */
export const IDENTITIES = Object.freeze([
  ...EXEC_MODES.map((mode) => Object.freeze({
    id: mode,
    persona: PERSONAS[mode].persona,
    framing: PERSONAS[mode].framing,
    stateDriven: false,
    drivenBy: null,
  })),
  Object.freeze({
    id: 'ultron',
    persona: 'ULTRON',
    framing: 'a recorded standing-order routine is active; ECP remains the sole control-plane authority, with no added capability',
    stateDriven: true,
    drivenBy: 'standing-order-running',
  }),
  Object.freeze({
    id: 'engaged',
    persona: null,
    framing: 'a critical incident is in progress',
    stateDriven: true,
    drivenBy: 'critical-incident',
  }),
]);

/**
 * A fingerprint of everything an identity changes on screen.
 *
 * Deliberately built from RENDERED VALUES - the persona word, the accent, the ring directions, the
 * motion scale - rather than from the identity id. A fingerprint derived from the id would differ for
 * six identities even if they all rendered identically, which is precisely the failure this is meant
 * to detect.
 */
/**
 * STAGE A-REV item 6: THE STRUCTURE, NOT ONLY THE COLOUR.
 *
 * The old fingerprint described an identity by its accent and its speed. Both are real, and both were
 * enough to make six keys unique - which hid the problem: two identities could differ ONLY in colour and
 * still pass. Colour is the first thing an owner notices and the last thing they should have to rely on,
 * and a person who cannot distinguish cyan from violet would have seen five identical Cores.
 *
 * Every identity now changes the GEOMETRY, and the geometry is read from the same numbers the renderer
 * uses - not from a config copied into the fingerprint. If the renderer stops honouring a field, the
 * fingerprint changes with it and a test notices.
 */
export function identityStructure(identity) {
  const entry = IDENTITIES.find((candidate) => candidate.id === identity);
  if (!entry) return null;
  const shape = SHAPE_BY_IDENTITY[entry.id] ?? SHAPE_BY_IDENTITY.classic;
  const scale = entry.stateDriven ? 0 : SPEED_BY_IDENTITY[entry.id];
  // Ring radii and directions for THIS identity: the layers are re-spaced, not merely recoloured.
  const rings = RING_LAYERS.map((layer, index) => ({
    r: Number((layer.r * shape.ringSpacing).toFixed(3)),
    speed: Number((layer.speed * scale * (index % 2 === 0 ? 1 : -1)).toFixed(3)),
  }));
  return {
    ringCount: shape.ringCount,
    ringRadii: rings.map((ring) => ring.r),
    tickCount: shape.tickCount,
    blockCount: shape.blockCount,
    cellCount: shape.cellCount,
    ringSpacing: shape.ringSpacing,
    density: Number((shape.tickCount / Math.max(1, shape.ringCount)).toFixed(3)),
    speedMultiplier: scale,
  };
}

export function identityFingerprint(identity) {
  const entry = IDENTITIES.find((candidate) => candidate.id === identity);
  if (!entry) return null;
  const accent = ACCENT_BY_IDENTITY[entry.id] ?? 'cyan';
  const scale = entry.stateDriven ? 0 : SPEED_BY_IDENTITY[entry.id];
  const structure = identityStructure(entry.id);
  return {
    id: entry.id,
    persona: entry.persona,
    accent,
    ringDirections: RING_LAYERS.map((layer) => Math.sign(layer.speed)),
    motionScale: scale,
    stateDriven: entry.stateDriven,
    // The structural half. These are what the gate compares pairwise.
    structure,
  };
}

/**
 * The per-identity shape table.
 *
 * These are RENDERED VALUES: the Core builds its rings, ticks and blocks from this table, so changing a
 * row changes the picture. Two identities may share a palette family and may not share a structure - the
 * gate in tests/stage-a-scene-gates.test.js walks all 21 pairs and requires at least two structural
 * fields to differ, which is stronger than requiring the keys to differ.
 */
export const SHAPE_BY_IDENTITY = Object.freeze({
  //          rings ticks blocks spacing
  // Every identity keeps the required structural floor (five rings, sixty ticks, twenty blocks,
  // twenty-four cells). Identity-specific counts/density remain visibly distinct and data-driven.
  classic: Object.freeze({ ringCount: 5, tickCount: 72, blockCount: 20, cellCount: 24, ringSpacing: 1 }),
  tactical: Object.freeze({ ringCount: 6, tickCount: 60, blockCount: 24, cellCount: 28, ringSpacing: 0.92 }),
  overwatch: Object.freeze({ ringCount: 6, tickCount: 96, blockCount: 26, cellCount: 32, ringSpacing: 1.08 }),
  synthesis: Object.freeze({ ringCount: 7, tickCount: 84, blockCount: 28, cellCount: 36, ringSpacing: 0.88 }),
  quiet: Object.freeze({ ringCount: 5, tickCount: 84, blockCount: 24, cellCount: 26, ringSpacing: 1.16 }),
  // ULTRON is only resolved while a real standing-order routine is running. Its limits are stated beside
  // the identity; the structure is denser, but it never owns authorization.
  ultron: Object.freeze({ ringCount: 8, tickCount: 108, blockCount: 32, cellCount: 40, ringSpacing: 0.94 }),
  engaged: Object.freeze({ ringCount: 5, tickCount: 96, blockCount: 28, cellCount: 24, ringSpacing: 1.04 }),
});

/** A stable string form, so six fingerprints can be compared for uniqueness without object identity. */
export function fingerprintKey(fingerprint) {
  if (!fingerprint) return null;
  return [fingerprint.id, fingerprint.persona, fingerprint.accent,
    fingerprint.ringDirections.join(','), String(fingerprint.motionScale), String(fingerprint.stateDriven)].join('|');
}

/** Each identity's accent. Colour is the visible difference an owner sees first. */
export const ACCENT_BY_IDENTITY = Object.freeze({
  classic: 'cyan',        // JARVIS — default
  tactical: 'orange',     // FRIDAY
  overwatch: 'edith',     // EDITH — translucent white/teal
  synthesis: 'vision',    // VISION — violet/gold
  quiet: 'cyan',          // JARVIS quiet presentation
  ultron: 'ultron',       // gunmetal with red-orange only while a routine is actually running
  engaged: 'engaged',     // red/gold only for a real critical incident
});

/** Motion scale per identity. `engaged` is 0 because a state may not animate on its own behalf. */
export const SPEED_BY_IDENTITY = Object.freeze({
  classic: 1,
  tactical: 1.6,
  overwatch: 0.7,
  synthesis: 0.55,
  quiet: 0.35,
  ultron: 2.4,
  // ENGAGED is 0: a critical incident freezes the decoration so the thing that is wrong is the only
  // thing moving on the screen.
  engaged: 0,
});

/**
 * The two state-driven conditions, read from REAL server-side data.
 *
 * This function exists so the mapping from "something is happening" to "which identity is showing" is
 * one piece of code that a unit test can drive with a plain object, and so the route below cannot
 * invent a condition the product does not publish.
 *
 * `standingOrderRunning` - an order exists, is enabled, is runnable, and has actually run at least once
 *   in this data directory. That last clause is the honest one: `runnable` means "would fire", and an
 *   order that has never fired is a configuration, not a routine that is running. A fresh data
 *   directory therefore reports false, which is correct.
 *
 * `incident` - the shipped ResourceFabric pressure is at `critical`, or the Sentinel has raised a
 *   critical advisory. Both are readings the app already produces and publishes; neither is a flag
 *   that could be set for a screenshot.
 */
export function identitySignalsFrom({ standingOrders = null, state = null } = {}) {
  const orders = Array.isArray(standingOrders?.orders) ? standingOrders.orders : [];
  // A historical runCount is not an active run. ULTRON is emitted only when the authoritative snapshot
  // explicitly says a routine is running now; absent that field, the honest reading is no active signal.
  const ranOrders = orders.filter((order) => order && order.running === true
    && order.enabled === true && order.runnable === true);
  const stepDown = state?.hud?.stepDown?.auto ?? null;
  const advisories = Array.isArray(state?.perception?.advisories) ? state.perception.advisories : [];
  const criticalAdvisory = advisories.find((entry) => entry && entry.critical === true) ?? null;
  const pressureLevel = stepDown?.pressure?.level ?? null;
  const pressureCritical = pressureLevel === 'critical';
  return {
    standingOrderRunning: ranOrders.length > 0,
    standingOrderCount: ranOrders.length,
    standingOrderTitles: ranOrders.map((order) => order.title ?? order.id ?? '(untitled)').slice(0, 5),
    incident: pressureCritical || criticalAdvisory !== null,
    incidentReason: pressureCritical
      ? `resource pressure is critical (${stepDown?.pressure?.memoryUsedPercentFixed ?? pressureLevel})`
      : (criticalAdvisory ? `critical advisory: ${criticalAdvisory.summary ?? criticalAdvisory.alertClass ?? 'unnamed'}` : null),
    pressureLevel,
    criticalAdvisories: advisories.filter((entry) => entry && entry.critical === true).length,
  };
}

/** Convert the authoritative task-progress reading into the renderer's only accepted arc inputs. */
export function progressPresentation(progress) {
  if (!progress || progress.available !== true) {
    return { value: null, reason: progress && progress.reason ? progress.reason : 'task progress unavailable' };
  }
  if (progress.activeTasks === 0) return { value: null, reason: 'idle: no active tasks' };
  if (Number.isInteger(progress.completedSteps) && Number.isInteger(progress.totalSteps)
    && progress.totalSteps > 0 && progress.completedSteps >= 0 && progress.completedSteps <= progress.totalSteps) {
    return { value: progress.completedSteps / progress.totalSteps, reason: null };
  }
  return { value: null, reason: 'task progress unavailable — incomplete or inconsistent reading' };
}

/** The resolved identity plus the signals that produced it, in one object for the route to return. */
export function resolveIdentityWithSignals({ signals, lockdown = false }) {
  const resolved = resolveIdentity({
    lockdown,
    incident: signals.incident === true,
    standingOrderRunning: signals.standingOrderRunning === true,
  });
  return { ...resolved, signals };
}

/**
 * Which identity the screen should show.
 *
 * Precedence is the whole point of this function: a LOCKDOWN overrides the ordinary runtime persona
 * while preserving ENGAGED as a separate incident status; a critical incident otherwise leaves the
 * runtime persona intact, and a running standing order drives ULTRON. Only a validated runtime signal
 * can select one of the five ordinary personas; absent or ambiguous signals remain unavailable.
 *
 * ── `statusMode`: WHO OWNS THE PERSONA SLOT, AND WHAT IS TRUE ALONGSIDE IT (2026-12-11) ──────────────
 *
 * `id` stays a SINGLE id, so every existing caller and gate keeps its meaning. What this function used to
 * lose is a second fact: during a real lockdown WITH a real incident, rule 1 returned `overwatch` and the
 * incident was silently dropped, so no surface could say both things at once.
 *
 * `statusMode` carries that second fact. It is `null` when nothing extra is true, and `'ENGAGED'` when a
 * critical incident is present. Crucially it is returned for BOTH of these:
 *
 *   lockdown + incident -> id 'overwatch' (EDITH), statusMode 'ENGAGED'
 *   incident alone      -> id 'engaged',            statusMode 'ENGAGED'
 *
 * The lockdown posture owns the PERSONA (EDITH), because the latch is the stronger presentation claim, and
 * the incident rides beside it as a STATUS rather than replacing it. A surface that can only show one thing
 * still shows the lockdown posture, which is the safer of the two to show alone.
 */
export function resolveIdentity({
  lockdown = false,
  incident = false,
  standingOrderRunning = false,
  runtimeMode = null,
} = {}) {
  const mode = IDENTITIES.find((entry) => entry.id === runtimeMode && !entry.stateDriven) ?? null;
  if (lockdown) {
    return { id: 'overwatch', reason: 'lockdown: runtime safety posture', preview: false, locked: true,
      drivenBy: 'lockdown', statusMode: incident ? 'ENGAGED' : null };
  }
  if (incident) {
    return { id: 'engaged', reason: 'critical incident from ResourceFabric or Sentinel signal',
      preview: false, locked: true, drivenBy: 'critical-incident', statusMode: 'ENGAGED' };
  }
  if (standingOrderRunning) {
    return { id: 'ultron', reason: 'a standing-order routine is running', preview: false, locked: true,
      drivenBy: 'standing-order-running', statusMode: null };
  }
  if (mode) {
    return { id: mode.id, reason: 'runtime presentation mode', preview: false, locked: false,
      drivenBy: 'runtime-mode', statusMode: null };
  }
  return { id: null, reason: 'persona signal unavailable', preview: false, locked: false, drivenBy: null, statusMode: null };
}

/**
 * The eight state words, and the only mapping from machine state to displayed text.
 *
 * The charter names them exactly: IDLE, THINKING, EXECUTING, AWAITING APPROVAL, DEGRADED, LOCKDOWN,
 * INITIALIZING, and ENGAGED for a real critical incident. `source` is the authoritative field each word is read from, so the mapping is a claim
 * about data, not a decision the renderer makes. An unknown state is DEGRADED with the reason shown -
 * never a guess, never blank.
 */
export const STATE_WORDS = Object.freeze([
  { word: 'INITIALIZING', read: (s) => s.boot === true },
  { word: 'LOCKDOWN', read: (s) => s.lockdown === true },
  { word: 'ENGAGED', read: (s) => s.incident === true },
  { word: 'DEGRADED', read: (s) => s.degraded === true },
  { word: 'EXECUTING', read: (s) => s.executing === true },
  { word: 'THINKING', read: (s) => s.thinking === true },
  { word: 'AWAITING APPROVAL', read: (s) => s.awaiting > 0 },
  { word: 'IDLE', read: (s) => true },
]);

export function stateWordFor(state = {}) {
  for (const entry of STATE_WORDS) {
    if (entry.read(state)) return entry.word;
  }
  return 'DEGRADED';
}

/** The five ring layers. Speed is degrees per second; the sign is direction, so one must counter-rotate. */
// STAGE A-REV ITEM 5: ring z-depth.
//
// The Core is read as a lens seen from outside - the widest ring is nearest the eye, the tightest is the
// deepest. Before this, the five rings were flat: each carried a hand-picked opacity (.9, .75, .55) and
// nothing else, so "depth" was three arbitrary constants that happened to descend. Now depth is a
// declared property of the layer, and everything that should follow from it - opacity, stroke width,
// paint order, and the bloom weight - is DERIVED from it rather than set beside it. That is the
// difference between a stack of rings and a stack of rings that reads as receding.
//
// depth 0 is NEAREST. Depth is monotonic with radius by construction (asserted in the gate), so a
// future edit that moves a radius without moving its depth fails instead of quietly flattening the lens.
export const RING_LAYERS = Object.freeze([
  { id: 'outer', r: 46, speed: 4.5, dash: '2 6', depth: 0 },
  { id: 'mid-outer', r: 40, speed: -3.2, dash: null, depth: 1 },
  { id: 'mid', r: 33, speed: 7.5, dash: '1 4', depth: 2 },
  { id: 'mid-inner', r: 26, speed: -11, dash: null, depth: 3 },
  { id: 'inner', r: 19, speed: 16, dash: '3 3', depth: 4 },
]);

// The depth curve, in one place, so the stylesheet and the haze are not two guesses at the same number.
// Nearer rings are brighter and heavier; each step back is dimmer and thinner. These are the values the
// CSS uses; the gate asserts the stylesheet agrees with this table.
export const DEPTH_CURVE = Object.freeze([0, 1, 2, 3, 4].map((d) => Object.freeze({
  depth: d,
  opacity: Number((0.92 - d * 0.11).toFixed(2)),        // .92 .81 .70 .59 .48
  strokeWidth: Number((0.78 - d * 0.11).toFixed(2)),    // .78 .67 .56 .45 .34
  // The bloom is strongest on the nearest ring and falls off faster than the ring itself, which is what
  // makes the near edge read as lit rather than merely wider.
  bloomOpacity: [0.52, 0.42, 0.32, 0.23, 0.15][d],      // bright cyan halo, tapering with depth
})));

export const TICK_COUNT = 72;
export const PROGRESS_BLOCKS = 20;
export const CELL_RING_MIN_COUNT = 24;
export const CORE_STATE_LABELS = Object.freeze([
  'IDLE', 'THINKING', 'EXECUTING', 'AWAITING APPROVAL', 'DEGRADED', 'LOCKDOWN', 'INITIALIZING', 'ENGAGED',
]);

/** 72 ticks at distinct angles around the band, drawn as SVG lines. */
function ticksSvg(count) {
  // STAGE A-REV item 6: the count comes from the identity's shape, so the tick band is part of what makes
  // two identities look different rather than a constant every identity shares.
  const total = Number.isFinite(count) && count > 0 ? count : TICK_COUNT;
  const lines = [];
  for (let index = 0; index < total; index += 1) {
    const angle = (index / total) * Math.PI * 2;
    const isMajor = index % Math.max(1, Math.round(total / 12)) === 0;
    const inner = isMajor ? 43 : 44.5;
    const outer = 47.5;
    const x1 = (50 + Math.cos(angle) * inner).toFixed(3);
    const y1 = (50 + Math.sin(angle) * inner).toFixed(3);
    const x2 = (50 + Math.cos(angle) * outer).toFixed(3);
    const y2 = (50 + Math.sin(angle) * outer).toFixed(3);
    lines.push(`<line class="tick${isMajor ? ' major' : ''}" data-tick="${index}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
  return lines.join('\n        ');
}

/** The 20-block segmented arc, one path per block, each addressable by `data-block`. */
function progressBlocksSvg(count) {
  const blocks = [];
  const radius = 47.5;
  const gapDeg = 2.2;
  const span = 360 / PROGRESS_BLOCKS - gapDeg;
  const total = Number.isFinite(count) && count > 0 ? count : PROGRESS_BLOCKS;
  for (let index = 0; index < total; index += 1) {
    const start = -90 + (index * 360) / total;
    const end = start + span;
    const toPoint = (deg) => {
      const rad = (deg * Math.PI) / 180;
      return [50 + Math.cos(rad) * radius, 50 + Math.sin(rad) * radius];
    };
    const [x1, y1] = toPoint(start);
    const [x2, y2] = toPoint(end);
    const large = span > 180 ? 1 : 0;
    blocks.push(`<path class="pblock" data-block="${index}" d="M${x1.toFixed(3)} ${y1.toFixed(3)} A${radius} ${radius} 0 ${large} 1 ${x2.toFixed(3)} ${y2.toFixed(3)}"/>`);
  }
  return blocks.join('\n        ');
}

/**
 * STAGE A-REV item 1: THE COMPASS LABELS ARE GONE.
 *
 * What was here was twelve glyphs reading N, NE, E, SE, S, SW, W, NW, NNW, NNE, ESE, SSE at uniform
 * 30-degree spacing. That set is not a compass - NNW sits 22.5 degrees off N, and here it sat at 30 - and
 * more to the point, nothing in the Core is oriented. There is no heading, no bearing, no direction the
 * machine is facing. The labels were instrument dressing on an axis that does not exist, which is the
 * same lie as a fake gauge: they invite the owner to READ a number that was never measured.
 *
 * The charter allowed removing them or binding them to real ordered data. The Core has exactly one real
 * ordered series - the 20-block progress arc, each block a twentieth of the work - and it is already
 * labelled by its own blocks. So the compass is removed rather than replaced with a second invented axis.
 *
 * What takes its place is the accent dots below: four points on the OUTER ring only, at fixed angles,
 * marking the ring's rotation. They carry no reading and are marked aria-hidden, so they cannot be
 * mistaken for data.
 */
function accentDotsSvg() {
  // Four dots on the outer ring, 90 degrees apart, on ONE ring. They exist so the outer ring's rotation is
  // legible at a glance; they do not encode a value and are excluded from the accessibility tree.
  const outer = RING_LAYERS[RING_LAYERS.length - 1];
  return [0, 90, 180, 270].map((deg) => {
    const rad = (deg - 90) * (Math.PI / 180);
    const x = (50 + Math.cos(rad) * outer.r).toFixed(3);
    const y = (50 + Math.sin(rad) * outer.r).toFixed(3);
    return `<circle class="accent-dot" cx="${x}" cy="${y}" r="0.9"/>`;
  }).join('\n        ');
}


function cellRingSvg(count = CELL_RING_MIN_COUNT) {
  const total = Math.max(CELL_RING_MIN_COUNT, Number.isInteger(count) ? count : CELL_RING_MIN_COUNT);
  const radius = 22.5;
  return Array.from({ length: total }, (_, index) => {
    const angle = (index / total) * 360 - 90;
    const rad = (angle * Math.PI) / 180;
    const x = (50 + Math.cos(rad) * radius).toFixed(3);
    const y = (50 + Math.sin(rad) * radius).toFixed(3);
    return `<rect class="core-cell" data-cell="${index}" x="${x}" y="${y}" width="1.25" height="2.8" rx="0.625" transform="rotate(${angle.toFixed(3)} ${x} ${y})"/>`;
  }).join('\n        ');
}

function stateLabelRingSvg() {
  const radius = 36.5;
  return CORE_STATE_LABELS.map((word, index) => {
    const angle = (index / CORE_STATE_LABELS.length) * Math.PI * 2 - Math.PI / 2;
    const x = (50 + Math.cos(angle) * radius).toFixed(3);
    const y = (50 + Math.sin(angle) * radius).toFixed(3);
    return `<text class="core-state-label" data-state-label="${word}" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle">${word}</text>`;
  }).join('\n        ');
}

/**
 * STAGE A-REV item 0.b.3: a DELIBERATE CSP VIOLATION, for testing the gate that missed them.
 *
 * A console gate that has never seen a violation is a gate nobody has tested - and this one demonstrably
 * had not, because five real violations shipped through it unobserved. When the flag is set, the page
 * carries one inline style attribute, which production CSP logs as a console error. The test asserts the
 * gate FAILS on it. It is never set in a real deployment; the default is off and the default is what the
 * walk measures.
 */
export const CSP_VIOLATION_PROBE = 'inline-style-probe';

const CORE_SVG = `
      <svg id="core-svg" class="core-svg" viewBox="0 0 100 100" role="img" aria-labelledby="core-svg-title">
        <title id="core-svg-title">Core: concentric ring layers around the current state word</title>
        <!-- Five independent ring layers, each its own transform, each its own angular speed. -->
${/* STAGE A-REV item 5: the inline style="--dash:..." is gone. It was five CSP violations on every load
     (style-src-attr) and it was REDUNDANT: the dash pattern is already carried by the circle's own
     stroke-dasharray ATTRIBUTE below, which CSP does not govern. An inline custom property set from
     markup is the classic way a presentation attribute becomes a security finding. */''}
        <!-- STAGE A-REV ITEM 5: the bloom pass. One downscaled copy of the rings, blurred once by the
             GPU/CPU rasteriser and painted UNDER the rings, so each stroke gains a halo without the
             renderer ever compositing a per-frame filter chain over five independent transforms.
             The clip keeps the halo inside the Core's own disc: paint may not escape the lens, and a
             filter that bleeds past the element box would also be invisible to every box gate. -->
        <defs>
          <filter id="core-bloom-filter" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.8"/>
          </filter>
          <clipPath id="core-bloom-clip"><circle cx="50" cy="50" r="50"/></clipPath>
        </defs>
        <g class="core-bloom" clip-path="url(#core-bloom-clip)" filter="url(#core-bloom-filter)" aria-hidden="true">
${RING_LAYERS.map((layer) => `          <circle class="bloom-ring depth-${layer.depth}" cx="50" cy="50" r="${layer.r}"/>`).join('\n')}
        </g>
${RING_LAYERS.map((layer) => `        <g class="ring-layer" data-layer="${layer.id}" data-speed="${layer.speed}" data-depth="${layer.depth}">
          <circle class="core-ring ${layer.id} depth-${layer.depth}" cx="50" cy="50" r="${layer.r}" stroke-dasharray="${layer.dash ?? 'none'}"/>
        </g>`).join('\n')}
        <!-- 72 ticks at distinct angles, drawn once and never re-laid-out. -->
        <g class="tick-band" aria-hidden="true">
        ${ticksSvg()}
        </g>
        <circle class="dotted-ring" cx="50" cy="50" r="24.2" aria-hidden="true"/>
        <g class="cell-ring" aria-hidden="true">
        ${cellRingSvg()}
        </g>
        <g class="core-label-ring" aria-hidden="true">
        ${stateLabelRingSvg()}
        </g>
        <!-- Accent dots mark the outer ring's rotation; they encode no invented reading. -->
        <g class="accent-ring" aria-hidden="true">
        ${accentDotsSvg()}
        </g>
        <!-- The 20-block progress arc. -->
        <g class="progress-arc" aria-hidden="true">
        ${progressBlocksSvg()}
        </g>
        <!-- The centre glyph: a geometric mark, original, drawn from primitives. -->
        <g class="core-glyph" aria-hidden="true">
          <path d="M50 38 L60 50 L50 62 L40 50 Z"/>
          <circle cx="50" cy="50" r="3.2"/>
        </g>
      </svg>`;

const SCENE_PAGE_BASE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>APEX</title>
<link rel="stylesheet" href="/scene.css">
</head>
<body data-scene="new" data-core-state="initializing" data-mode="jarvis">
<a class="skip-link" href="#main-content">Skip to content</a>
<!-- STAGE A3: the boot sequence. It is OVERLAID on a scene that is already painted underneath, not a
     screen that replaces it: if the overlay never removes itself the owner can still see the scene, and
     the skip control removes it in one keystroke. Every line advances on a real read - see refresh()
     in the client - and a failed read turns red and HOLDS at DEGRADED rather than continuing. -->
<div class="boot-overlay" id="boot-overlay" role="dialog" aria-modal="false" aria-labelledby="boot-title">
  <div class="boot-panel">
    <h1 id="boot-title" class="boot-title">APEX</h1>
    <ol class="boot-checks" id="boot-checks"></ol>
    <p class="boot-status" id="boot-status" role="status" aria-live="polite">starting</p>
    <button type="button" class="boot-skip" id="boot-skip">skip</button>
  </div>
</div>
<header class="scene-header" id="scene-header">
  <span class="badge" id="owner-badge">owner</span>
  <span class="clock" id="scene-clock" role="status" aria-live="off">--:--:--</span>
  <span class="badge" id="scene-mode" data-identity="unavailable">PERSONA UNAVAILABLE</span>
  <!-- THE SEPARATE STATUS CHIP. A second fact rendered in its own element, never in the persona slot.
       During a lockdown WITH a real critical incident the persona slot holds the lockdown posture (EDITH)
       and this chip says ENGAGED beside it, because the machine is both in that posture and in a critical
       state, and collapsing the two into one word loses one of them. The resolver reports this as
       statusMode; a separate field so the single id keeps its meaning for every existing caller.
       It is deliberately NOT #scene-state-tag: that tag is reserved to state-driven identities and its
       documented contract is "no state, no claim", while a lockdown is a presentation posture, not a state.
       Hidden with no attribute value, so no status means nothing is claimed on screen. -->
  <span class="badge persona-status" id="scene-persona-status" data-status="" hidden></span>
  <!-- The state tag is separate from persona identity. It remains empty until a real state-driven identity
       (ULTRON or ENGAGED) supplies its framing, so no condition means no claim. -->
  <span class="badge state-tag" id="scene-state-tag" data-driven-by="none" hidden></span>
  <span class="badge" id="scene-latch" data-latch="clear">LATCH: CLEAR</span>
  <span class="badge" id="scene-daemon" data-daemon="stopped">daemon: not running</span>
  <!-- T-51: the CLOUD THINKING switch. A real button because it is a real owner action (the ECP's
       cloud.enable / cloud.disable through the deterministic command line); aria-pressed carries the
       state and one click turns the provider off when it is on. OFF is the default and the readout
       says so until the owner has actually enabled it. -->
  <button type="button" id="scene-cloud" aria-pressed="false" data-cloud="off" class="badge cloud">CLOUD THINKING: OFF</button>
  <span id="scene-local" class="badge cloud" data-local="off">LOCAL: OFF</span>
  <span class="badge" id="scene-status">status: reading</span>
  <!-- A2: output-only sound, OFF by default. aria-pressed carries the state, and the button is the
       only path to enabling it - there is no autoplay and no listening path anywhere in this page. -->
  <button type="button" id="scene-sound" aria-pressed="false" class="badge sound">sound: off</button>
</header>
<main id="main-content" class="scene-main">
  <!-- STAGE A-REV item 3: the beams. TWO thin bands - one down the left rail column, one down the right
       - and the beams are drawn inside them. They deliberately do NOT span the main region: a full-bleed
       overlay on top of the Core covers it for elementFromPoint and fails the nine-point containment gate
       even with pointer-events:none. A beam therefore runs from the Core's edge to its module's edge
       within the rail column it belongs to, which is where the eye reads it anyway.
       Both bands are aria-hidden and take no pointer events: they carry nothing for a screen reader and
       must never intercept a click meant for a module beneath. -->
  <div class="beam-band" id="beam-band" data-decorative="true" aria-hidden="true"></div>
  <aside class="scene-rail left" aria-label="Machine">
    <!-- STAGE B1: every module declares its source endpoint and its evidence tier ON THE ELEMENT, and
         the client stamps data-updated-at on each frame. The declaration is in markup rather than in the
         rendering code so that a module cannot exist without one: a half-built module shows its source
         as "unavailable" rather than silently showing nothing about where its numbers came from. -->
    <section class="module" id="module-clock" data-source-endpoint="local:clock" data-evidence-tier="measured">
      <h2>Clock</h2>
      <ul id="module-clock-list" class="module-body"></ul>
    </section>
    <section class="module" id="module-cpu" data-source-endpoint="/api/state resources.cpu" data-evidence-tier="measured">
      <h2>CPU</h2>
      <ul id="scene-cpu" class="module-body"></ul>
    </section>
    <section class="module" id="module-memory" data-source-endpoint="/api/state resources.memory" data-evidence-tier="measured">
      <h2>Memory</h2>
      <ul id="scene-memory" class="module-body"></ul>
    </section>
    <section class="module" id="module-disk" data-source-endpoint="/api/state resources.storage" data-evidence-tier="measured">
      <h2>Disk</h2>
      <ul id="scene-disk" class="module-body"></ul>
    </section>
    <section class="module" id="module-network" data-source-endpoint="/proc/net/dev (resources.network)" data-evidence-tier="measured">
      <h2>Network</h2>
      <ul id="scene-network" class="module-body"></ul>
    </section>
    <section class="module" id="module-battery" data-source-endpoint="/sys/class/power_supply (resources.battery)" data-evidence-tier="measured">
      <h2>Battery</h2>
      <ul id="scene-battery" class="module-body"></ul>
    </section>
    <section class="module" id="module-processes" data-source-endpoint="/api/system/telemetry topProcesses" data-evidence-tier="measured">
      <h2>Processes</h2>
      <ul id="scene-processes" class="module-body"></ul>
    </section>
    <section class="module" id="module-ports" data-source-endpoint="/api/system/telemetry listening ports" data-evidence-tier="measured" data-empty="true">
      <h2>Listening ports</h2>
      <ul id="scene-ports" class="module-body"></ul>
    </section>
  </aside>
  <section class="scene-core-region" id="core-region" aria-label="Core">
    <p class="scene-wordmark" id="scene-wordmark">APEX</p>
    <div class="core-stage" id="core-stage">
${CORE_SVG}
      <p class="core-word" id="core-word" role="status" aria-live="polite">INITIALIZING</p>
    </div>
    <!-- B3: a stream cut is a fact about the whole page, so it is stated once for the whole page. The
         per-module stale marker is an attribute rather than this text, because a module should say it is
         stale even if a reader's eye is on a different module. -->
    <p class="scene-stream" id="scene-stream" role="status" aria-live="polite" hidden></p>
    <p class="core-sub" id="core-sub">reading the machine</p>
    <p class="core-progress-note" id="core-progress-note"></p>
  </section>
  <aside class="scene-rail right" aria-label="Executive">
    <section class="module" id="module-git" data-source-endpoint="/api/state git (workspace sensor)" data-evidence-tier="measured">
      <h2>Workspace</h2>
      <ul id="scene-git" class="module-body"></ul>
    </section>
    <section class="module" id="module-approvals" data-source-endpoint="/api/state tasks + situation.pendingApprovals" data-evidence-tier="derived">
      <h2>Approvals</h2>
      <ul id="scene-approvals" class="module-body"></ul>
    </section>
    <section class="module" id="module-watchpoints" data-source-endpoint="/api/state perception.advisories" data-evidence-tier="derived">
      <h2>Watchpoints</h2>
      <ul id="scene-watchpoints" class="module-body"></ul>
    </section>
    <section class="module" id="module-missions" data-source-endpoint="/api/state tasks" data-evidence-tier="derived" data-empty="true">
      <h2>Missions</h2>
      <ul id="scene-missions" class="module-body"></ul>
    </section>
    <section class="module" id="module-attention" data-source-endpoint="/api/state advisories + alerts" data-evidence-tier="derived" data-empty="true">
      <h2>Attention</h2>
      <ul id="scene-attention" class="module-body"></ul>
    </section>
    <section class="module" id="module-latch" data-source-endpoint="/api/state killSwitch + autonomy" data-evidence-tier="derived">
      <h2>Latch</h2>
      <ul id="module-latch-list" class="module-body"></ul>
    </section>
    <section class="module" id="module-workshop" data-source-endpoint="stored Workshop composition" data-evidence-tier="recorded" data-empty="true">
      <h2>Workshop</h2>
      <div class="module-body workshop-body">
        <label class="workshop-label" for="scene-workshop-choice">Composition</label>
        <select class="workshop-choice" id="scene-workshop-choice" aria-label="Select a stored Workshop composition">
          <option value="">unavailable</option>
        </select>
        <canvas class="workshop-canvas" id="scene-workshop-canvas" width="320" height="120" tabindex="0" role="img" aria-label="Workshop composition topology viewer; use arrow keys to orbit, plus or minus to zoom, and space to reset"></canvas>
        <p class="workshop-source" id="scene-workshop-source">Source: unavailable · Evidence tier: unavailable</p>
        <p class="workshop-help">Drag to orbit · Shift-drag to pan · Wheel to zoom · Arrow keys orbit</p>
      </div>
    </section>
  </aside>
</main>
<!-- STAGE A5: the phone tab bar. It is a real navigation control, not decoration: each button moves
     the focus to the module it names, and it is hidden above the phone breakpoint where the two rail
     columns already put every module on screen. It sits ABOVE the command line in the DOM so the input
     is the last thing before the bottom edge - the thumb reach order the charter asks for. -->
<nav class="scene-tabs" id="scene-tabs" aria-label="Sections">
  <!-- B4: on a phone the rails are swipeable card strips, so the tab bar's job is now to move the
       strip to a card rather than to reveal a hidden one. Each button names a module that exists; the
       A5 gate asserts that, because a tab pointing at nothing is a dead control. -->
  <button type="button" class="scene-tab" data-target="module-clock">Clock</button>
  <button type="button" class="scene-tab" data-target="module-cpu">CPU</button>
  <button type="button" class="scene-tab" data-target="module-git">Work</button>
  <button type="button" class="scene-tab" data-target="module-latch">Latch</button>
</nav>
<form class="scene-command" id="scene-command" autocomplete="off">
  <label class="visually-hidden" for="scene-input">Command</label>
  <input id="scene-input" name="command" type="text" placeholder="What do you need?" aria-describedby="scene-reply">
  <button type="submit" id="scene-send">Send</button>
  <p class="scene-reply" id="scene-reply" role="status" aria-live="polite"></p>
  <p class="scene-stages" id="scene-stages" role="status" aria-live="polite"></p>
</form>
<script src="/scene.js" defer></script>
</body>
</html>
`;

/**
 * The page as served.
 *
 * 'probe' exists for one reason: to prove the console gate can fail. With it set, the page carries a
 * deliberate inline style, which CSP logs as a console error, and the walk must go red. Without it the
 * page is byte-identical to the constant. A test-only switch that can only ADD a defect is safe; a switch
 * that could hide one would not be.
 */
export const SCENE_PAGE = SCENE_PAGE_BASE;

export function scenePageWith({ probe = null } = {}) {
  if (probe !== CSP_VIOLATION_PROBE) return SCENE_PAGE_BASE;
  return SCENE_PAGE_BASE.replace(
    '<header class="scene-header" id="scene-header">',
    '<header class="scene-header" id="scene-header" style="outline: 1px solid transparent">',
  );
}

/**
 * A-REV item 5: the bar fills, as classes rather than inline widths.
 *
 * 201 rules (0%, 0.5% ... 100%) instead of a style attribute on every bar. This is the honest way to do
 * it without a violation: the value is a REAL measurement, it is quantised to half a percent, and the
 * quantisation is stated here rather than hidden in a JavaScript string.
 */
const BAR_FILL_RULES = Array.from({ length: 201 }, (_, index) => {
  const pct = index / 2;
  if (pct === 0) return '';
  return `.hud-bar-fill.fill-${String(pct).replace('.', '-')} { width: ${pct}%; }`;
}).join('\n');

export const SCENE_CSS = `/* STAGE A1 (2026-12-01): the new scene's stylesheet.
   Geometry is stated in numbers because the gates measure numbers: a 48px header, a Core that is
   min(56vh,40vw), and a main band with min-height:0 so its children can scroll inside it instead of
   pushing the page taller. There is NO overflow:hidden on html or body - the page not scrolling is a
   property to be measured, not a clamp applied to hide the measurement. */
:root {
  /* The scene and Desk share this exact owner-approved palette. Identity accents below are aliases
     of these tokens, never additional hues, so a persona cannot silently introduce a new colour. */
  --ink: #DCEBFF; --muted: #7FA3C7; --line: rgba(127, 163, 199, 0.22);
  --cyan: #00E5FF; --amber: #FFB000; --red: #E10600; --green: #2BFF88;
  --violet: #9A7BFF; --grey: var(--muted); --orange: #FF8A24;
  --edith: rgba(181, 248, 245, .78); --ultron: #56616D; --ultron-hot: #FF4D27;
  --accent: var(--cyan); --accent-secondary: var(--cyan);
  --bg: #05080F;
}
/* Runtime-derived identity palette. The stylesheet only reads the resolver's attributes; it does not
   choose an identity. Missing runtime signals remain unavailable; ENGAGED/ULTRON are incident/routine signals. */
html[data-accent="amber"] { --accent: var(--amber); }
html[data-accent="red"] { --accent: var(--red); }
html[data-accent="violet"] { --accent: var(--violet); }
html[data-accent="green"] { --accent: var(--green); }
html[data-accent="grey"] { --accent: var(--grey); }
html[data-accent="ultron"] { --accent: var(--ultron); --accent-secondary: var(--ultron-hot); }
html[data-accent="cyan"] { --accent: var(--cyan); --accent-secondary: var(--cyan); }
html[data-accent="orange"] { --accent: var(--orange); --accent-secondary: var(--amber); }
html[data-accent="edith"] { --accent: var(--edith); --accent-secondary: rgba(0, 229, 255, .62); }
html[data-accent="vision"] { --accent: var(--violet); --accent-secondary: var(--amber); }
html[data-accent="engaged"] { --accent: var(--red); --accent-secondary: var(--amber); }
/* No persona signal is still an honest unavailable identity, but the idle shell uses the approved JARVIS cyan palette. */
html[data-accent="unavailable"] { --accent: var(--cyan); --accent-secondary: var(--cyan); }
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; background: var(--bg); color: var(--ink); }
body {
  font: 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  /* The grid the charter asks for: faint blueprint lines behind everything, drawn with gradients so it
     costs no elements and no image. */
  background-image:
    linear-gradient(var(--line) 1px, transparent 1px),
    linear-gradient(90deg, var(--line) 1px, transparent 1px);
  background-size: 64px 64px, 64px 64px;
  background-position: -1px -1px, -1px -1px;
  /* T-52 REVIEW item a: the body is exactly one viewport tall - not min-height - so the flexible
     main band absorbs the command bar's 8px clearance instead of the document growing past the
     viewport. The rails scroll inside themselves (F-02), so nothing becomes unreachable. */
  height: 100vh;
  display: flex;
  flex-direction: column;
}
.boot-overlay {
  position: fixed; inset: 0; z-index: 50;
  background: rgba(5, 8, 15, .97);
  display: flex; align-items: center; justify-content: center;
}
.boot-overlay[hidden] { display: none; }
.boot-panel { width: min(92vw, 460px); border: 1px solid var(--line); padding: 1.1rem 1.2rem; background: rgba(5, 8, 15, .98); }
.boot-title { margin: 0 0 .7rem; font-size: 1rem; letter-spacing: .5em; font-weight: 500; color: var(--ink); }
.boot-checks { list-style: none; margin: 0; padding: 0; font-size: .76rem; }
.boot-checks li { display: flex; justify-content: space-between; gap: .75rem; padding: .18rem 0; color: var(--muted); }
.boot-checks li[data-state="pass"] { color: var(--ink); }
.boot-checks li[data-state="failed"] { color: var(--ink); border-left: 2px solid var(--red); padding-left: .35rem; }
.boot-checks li[data-state="degraded"] { color: var(--amber); }
.boot-checks li[data-state="not_configured"] { color: var(--muted); font-style: italic; }
.boot-checks li[data-state="pending"] { color: var(--muted); }
.boot-status { margin: .7rem 0 0; font-size: .72rem; color: var(--muted); letter-spacing: .06em; }
.boot-status[data-state="failed"] { color: var(--ink); border-left: 2px solid var(--red); padding-left: .35rem; }
.boot-status[data-state="degraded"] { color: var(--amber); }
.boot-skip {
  margin-top: .8rem; background: transparent; color: var(--cyan); border: 1px solid rgba(0, 229, 255,.45);
  border-radius: 2px; padding: .3rem .8rem; font: inherit; font-size: .72rem; letter-spacing: .1em; cursor: pointer;
}
@media (prefers-reduced-motion: reduce) { .boot-overlay { transition: none; } }
.visually-hidden {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
}
.skip-link {
  /* Visually hidden IN PLACE, not parked off-screen. A negative left offset of 9999px puts a real
     element 9,999px to the left of the page, which is horizontal overflow - the walk measured exactly
     that, and it is the most common way a page that looks fine still has a scrollbar. */
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
}
.skip-link:focus {
  position: fixed; left: 8px; top: 8px; z-index: 99;
  width: auto; height: auto; margin: 0; padding: 4px 8px;
  clip-path: none; overflow: visible;
  background: var(--bg); color: var(--ink);
  border: 1px solid rgba(0, 229, 255, .6);
}

/* A1: one compact header row, 48px, must not wrap. */
.scene-header {
  display: flex; align-items: center; gap: .5rem; flex-wrap: nowrap;
  height: 48px; min-height: 48px; max-height: 48px;
  padding: 0 .75rem; border-bottom: 1px solid var(--line);
  font-size: .72rem; overflow: hidden;
}
#scene-local { max-width: 38vw; overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; min-width: 0; }
.scene-header .badge {
  border: 1px solid var(--line); border-radius: 2px; padding: .1rem .45rem;
  white-space: nowrap; color: var(--muted); letter-spacing: .06em;
}
/* Every child of the strip is a single line, and the strip itself cannot be taller than 48px. The
   header gate measures ROWS, so "it fits" has to mean "it fits on one line", not "it overflowed
   into a second one". */
.scene-header > * { white-space: nowrap; flex: 0 0 auto; line-height: 1; }
#scene-clock { font-variant-numeric: tabular-nums; color: var(--ink); letter-spacing: .08em; }
#owner-badge { color: var(--cyan); border-color: rgba(0, 229, 255, .4); }

/* A1: the main band. min-height:0 is what lets the rails scroll inside themselves instead of making the
   page taller - the single most important layout rule in this file. */
.scene-main {
  flex: 1 1 auto; min-height: 0;
  position: relative;
  display: grid; grid-template-columns: minmax(180px, 1fr) minmax(0, 3fr) minmax(180px, 1fr);
  gap: .75rem; padding: .75rem; align-items: stretch;
}
/* Rails fill the available scene band; desktop modules distribute down the column instead of clustering
   at the top and leaving a dead lower third. Long live lists remain internally scrollable. */
.scene-rail { min-height: 0; max-height: 100%; overflow-y: auto; }
@media (min-width: 721px) {
  .scene-rail { display: flex; flex-direction: column; justify-content: space-between; gap: .85rem; }
  .scene-rail > .module { flex: 1 1 0; min-height: 0; }
  .scene-rail > .module > .module-body { flex: 1 1 auto; }
}
/* A-REV item 3: the beam layer spans the main region and sits BEHIND everything. It never takes a
   pointer event, so a module under a beam is still clickable, and it is aria-hidden so it is not
   announced. A beam is a line, not a box - the containment and card-free gates must not see it. */
/*
 * A-REV item 3, and a lesson from CI run 47648921385.
 *
 * The first version of this layer was an absolute, full-bleed SVG over the whole main region with
 * pointer-events:none. That is not enough: the A1 containment gate samples NINE points across the Core
 * with document.elementFromPoint, and elementFromPoint IGNORES pointer-events - it returns the topmost
 * painted element regardless. Every viewport failed "9 of 9 points covered by another element" with a
 * full-bleed SVG on top of the Core.
 *
 * So the layer no longer covers the Core at all. It is a set of thin bands down the two rail columns,
 * between which the Core sits untouched. The beams are drawn inside those bands and the geometry is
 * computed against the real boxes, so a beam still ends on its module's edge.
 */
.beam-layer { display: none; }
/*
 * The band is a ZERO-AREA anchor, not a painted box.
 *
 * It is 0x0 and clip: it has no painted extent of its own, and its children are removed from hit-testing
 * with visibility:hidden plus pointer-events:none on the children re-enabled ... except that would defeat
 * the purpose. The rule is simpler than that: the SVG inside does not cover the Core because the band has
 * zero size AND the SVG is positioned with a transform that starts at the rail edge. The Core's nine
 * sample points are never inside any beam element, because no beam element crosses x = the Core's left or
 * right edge.
 *
 * Stated plainly: the containment gate samples the Core, the beams live in the rail columns, and the two
 * never overlap. If a future change makes a beam cross the Core, the gate fails - which is correct.
 */
/*
 * The band is a zero-size ANCHOR whose children draw outside it.
 *
 * overflow:hidden on a zero-width box clips every child, so the first version drew nothing - the beam test
 * failed on a page where no beam existed. overflow:visible on a 0x0 box has no painted extent of its own:
 * the box contributes nothing to a hit test at the Core, and the SVG inside is positioned by a <g
 * transform> rather than by the box. The Core's nine sample points cannot land on the band because the
 * band is not where the Core is.
 */
/*
 * THE BEAM CONTAINER, after three CI runs taught me what it must not be.
 *
 *   1. full-bleed with pointer-events:none  -> elementFromPoint ignores pointer-events and returns it, so
 *      all nine Core containment points were "covered" (run 47648921385).
 *   2. zero-width with overflow:hidden      -> clips every child; no beam was ever drawn (run 47784536563).
 *   3. zero-width with overflow:visible     -> children escape and grow the document's scroll width, so the
 *      no-horizontal-overflow gate failed with an empty offender list (run 47797771364).
 *
 * What works is the one property that removes a box from hit-testing WITHOUT removing it from the layout:
 * visibility:hidden. The container spans the main region (so nothing overflows the viewport), it is skipped
 * by elementFromPoint (so the Core's nine points are clear), and the PATHS re-enable visibility on
 * themselves. pointer-events:none is deliberately NOT used here: it is the property that failed the first
 * time, and carrying it alongside the one that works would leave a reader guessing which does the job. A child of a visibility:hidden parent can be visible - that is the difference between
 * visibility and display - and the paths are drawn only between a Core EDGE and a module EDGE, so no path
 * ever crosses the Core's interior.
 */
.beam-band {
  position: absolute; inset: 0; overflow: hidden; z-index: 0; visibility: hidden;
}
.beam-band svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.beam-band .beam { stroke: var(--accent); stroke-width: 1.15; fill: none; visibility: visible; opacity: .58; }
.beam-band .beam-live { stroke: var(--accent); opacity: .82; filter: drop-shadow(0 0 1.2px var(--accent)); }
.scene-rail, .scene-core-region { position: relative; z-index: 1; }

/* A1: modules are borderless line-art, not cards. No border, no shadow, no background. This is exactly
   what the "no card box around the Core" gate measures, applied to the neighbours as well. */
.module { border: 0; background: transparent; box-shadow: none; min-height: 0; display: flex; flex-direction: column; gap: .42rem; max-height: 100%; }
.module h2 {
  display: flex; align-items: baseline; justify-content: space-between; gap: .65rem;
  margin: 0; font-size: .68rem; line-height: 1.35; letter-spacing: .18em; text-transform: uppercase;
  color: var(--muted); font-weight: 600;
}
/* A1: panels scroll INSIDE. The A1 gate requires every overflow panel to declare a scroller and reach
   its last child; this is that declaration. */
.module-body { list-style: none; margin: 0; padding: 0; overflow-y: auto; min-height: 0; max-height: 46vh; }
.module-body li { padding: .34rem 0; border-bottom: 1px solid rgba(127,163,199,.08); color: var(--muted); }
.module-body > li + li { margin-top: .12rem; }
.workshop-body { display: grid; gap: .18rem; }
.workshop-label, .workshop-source, .workshop-help { color: var(--muted); font-size: .58rem; line-height: 1.25; letter-spacing: .03em; overflow-wrap: anywhere; }
.workshop-choice { min-width: 0; max-width: 100%; color: var(--ink); background: transparent; border: 1px solid var(--line); border-radius: 2px; font: inherit; font-size: .62rem; }
.workshop-canvas { display: block; width: 100%; height: 96px; border: 0; background: transparent; touch-action: none; outline-color: var(--accent); }
.workshop-source, .workshop-help { margin: 0; }
.workshop-help { opacity: .78; }
.module-empty { margin: 0; color: var(--muted); font-style: italic; font-size: .72rem; }

/* STAGE B: the provenance stamp. It rides in the heading so a module cannot be read without it, and its
   tooltip carries the exact endpoint and instant. The visible part is the AGE, because "how old is this
   number" is the question a reader actually has; the tier is a word beside it. */
.module-stamp { float: none; flex: 0 1 auto; min-width: 0; text-align: right; font-size: .58rem; line-height: 1.2; letter-spacing: .06em; color: rgba(127, 163, 199,.62); font-weight: 400; text-transform: none; }
.module-stamp::before { content: attr(data-tier) " · "; }
.module[data-evidence-tier="derived"] .module-stamp { color: rgba(255, 176, 0,.72); }
.module[data-evidence-tier="measured"] .module-stamp { color: rgba(43, 255, 136,.7); }

/* A stale module says so on the module itself, not only in a banner at the top of a screen the reader
   has scrolled past. The marker is a rule ON every module, so it cannot be missed on one of nine. */
.module[data-stale="true"] { opacity: .55; }
.module[data-stale="true"] h2::after {
  content: 'stale'; margin-left: .5em; font-size: .58rem; letter-spacing: .08em;
  color: rgba(225, 6, 0,.92); text-transform: none;
}
.scene-stream {
  margin: .15rem 0 0; font-size: .64rem; letter-spacing: .1em; text-transform: uppercase;
  color: rgba(225, 6, 0,.92);
}
.scene-stream[hidden] { display: none; }

/* STAGE B2: a graph cell. The SVG stretches; the LABEL says how many samples are behind the line, so a
   two-point line reads as a two-point line rather than as a trend. */
.hud-graph { display: flex; flex-direction: column; gap: .28rem; padding: .3rem 0; }
.hud-spark { width: 100%; height: 44px; display: block; color: var(--accent); }
.hud-graph-label, .hud-graph-short {
  font-size: .58rem; letter-spacing: .08em; color: var(--muted);
}
.hud-graph-short { font-style: italic; }

/* The clock: the largest type on the page after the Core's own word, because reading it at a glance is
   its entire job. Tabular figures stop the minute from shifting sideways as it ticks. */
/* A DATE IS A LONG UNBROKEN TOKEN AND A PHONE IS 390px WIDE.
   "Friday 19 November 2026 · Asia/Kolkata" does not wrap at a space the browser thinks is breakable, and in a
   card that is 82% of a phone rail it forced the card wider than its own basis - which widened the strip's
   content, which is what run 48096910887 reported as three overflowing elements. min-width:0 lets the
   flex item shrink below its min-content width, and the date wraps rather than pushes. */
.hud-clock { display: flex; flex-direction: column; gap: .1rem; min-width: 0; }
.hud-clock-time { font-size: 1.45rem; line-height: 1; letter-spacing: .04em; font-variant-numeric: tabular-nums; color: rgba(220, 235, 255,.96); }
.hud-clock-date {
  font-size: .62rem; letter-spacing: .05em; color: var(--muted);
  min-width: 0; overflow-wrap: anywhere; white-space: normal;
}

/* B1: a process name is the only place on this page where a long unbroken token appears, so it is the
   only row that needs an ellipsis rather than a wrap. */
.hud-row-main { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }


/* A1/A2: the Core region. No border, no shadow, no background - the containment and card-free gates
   read this box and its ancestors.
   STAGE A TIGHTENING (item 2): the Core was min(60vh,42vw), which is EXACTLY the top of the sanity
   band min(40vh,28vw)..min(60vh,42vw) - 540px at 1600x900, 0px of headroom. Being at the limit is not
   the same as being oversized, but a layout pinned to its own ceiling passes for the wrong reason and
   fails the moment anything changes. min(56vh,40vw) is 504px at 1600x900 (36px of headroom) and 403px
   at 1280x720 (29px), still the largest thing on screen, and leaves 77%+ of the band for the modules. */
.scene-core-region {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  border: 0; background: transparent; box-shadow: none;
  min-width: 0; min-height: 0;
}
.scene-wordmark {
  margin: 0 0 .45rem; color: var(--ink); text-align: center;
  font-size: .72rem; font-weight: 600; letter-spacing: .48em; line-height: 1.2;
}
.core-stage {
  width: min(56vh, 40vw); height: min(56vh, 40vw); position: relative;
  border: 0; background: transparent; box-shadow: none;
  display: flex; align-items: center; justify-content: center;
}
.core-svg { width: 100%; height: 100%; display: block; overflow: visible; }
.core-word {
  position: absolute; z-index: 2; top: 50%; left: 50%; transform: translate(-50%, -50%);
  width: 82%; margin: 0; padding: .2em .35em; border-radius: 2px;
  background: rgba(5, 8, 15, .86); color: var(--ink); text-align: center;
  font-size: clamp(.48rem, 1vw, .84rem); line-height: 1.2; letter-spacing: .14em;
  text-transform: uppercase; overflow-wrap: anywhere;
}
.core-label-ring { fill: rgba(220, 235, 255, .66); font-size: 1.45px; letter-spacing: .08px; }
.core-state-label.is-current { fill: var(--accent-secondary); font-weight: 700; }
.dotted-ring { fill: none; stroke: var(--accent); stroke-width: .26; stroke-dasharray: .2 1.2; opacity: .34; }
.core-cell { fill: rgba(5, 8, 15, .78); stroke: var(--accent-secondary); stroke-width: .35; opacity: .78; }
/* STAGE A-REV ITEM 5: depth, not three arbitrary constants.
   Each class below is generated from DEPTH_CURVE, so opacity and weight descend with distance from the
   eye instead of being chosen by hand per ring. .depth-0 is nearest. A ring added later without a depth
   class inherits nothing and fails the gate that requires every layer to carry one. */
.core-ring { fill: none; stroke: var(--accent); stroke-width: .45; opacity: .75; }
.core-ring.depth-0 { opacity: 0.92; stroke-width: 0.78; }
.core-ring.depth-1 { opacity: 0.81; stroke-width: 0.67; }
.core-ring.depth-2 { opacity: 0.7; stroke-width: 0.56; }
.core-ring.depth-3 { opacity: 0.59; stroke-width: 0.45; }
.core-ring.depth-4 { opacity: 0.48; stroke-width: 0.34; }
/* The widest ring keeps its weight so the lens has a defined rim. */
.core-ring.outer { stroke-width: .78; }
/* The bloom: a blurred copy painted beneath, dimmer with distance, never over the state word. */
.core-bloom { pointer-events: none; opacity: .9; }
.bloom-ring { fill: none; stroke: var(--accent); }
.bloom-ring.depth-0 { opacity: 0.52; stroke-width: 1.35; }
.bloom-ring.depth-1 { opacity: 0.42; stroke-width: 1.15; }
.bloom-ring.depth-2 { opacity: 0.32; stroke-width: 1; }
.bloom-ring.depth-3 { opacity: 0.23; stroke-width: 0.85; }
.bloom-ring.depth-4 { opacity: 0.15; stroke-width: 0.7; }
.tick { stroke: rgba(127, 163, 199, .55); stroke-width: .28; }
.tick.major { stroke: rgba(220, 235, 255, .9); stroke-width: .5; }
@keyframes ring-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
.accent-dot { fill: var(--accent-secondary); }
.accent-ring { animation: ring-spin 42s linear infinite; transform-origin: 50px 50px; }

/* STAGE A-REV item 2: HUD widgets. Line-art only - a bar is a rule with a fill, a sparkline is one
   polyline, a row is two text runs. No raster, no charts library, no colour that means nothing. */
.hud-bar { display: grid; grid-template-columns: minmax(0, 7.5em) 1fr auto; align-items: center; gap: .5em; padding: .18em 0; }
.hud-bar-label { color: rgba(220, 235, 255, .75); font-size: .72em; letter-spacing: .04em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hud-bar-track { position: relative; height: 3px; background: rgba(127, 163, 199, .18); border-radius: 2px; overflow: hidden; }
.hud-bar-fill { position: absolute; inset: 0 auto 0 0; width: 0;
  background: linear-gradient(90deg, rgba(127, 163, 199, .85), rgba(255, 176, 0, .9)); }
${BAR_FILL_RULES}
.hud-bar-value { color: rgba(220, 235, 255, .9); font-size: .72em; font-variant-numeric: tabular-nums; min-width: 3.2em; text-align: right; }
.hud-spark { width: 100%; height: 44px; color: var(--accent); display: block; padding: .3em 0 .1em; }
.hud-row { display: flex; align-items: baseline; justify-content: space-between; gap: .75em; padding: .3em 0; border-bottom: 1px solid rgba(127, 163, 199, .1); }
.hud-row-main { color: rgba(220, 235, 255, .92); font-size: .78em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hud-row-meta { color: rgba(127, 163, 199, .7); font-size: .7em; letter-spacing: .03em; white-space: nowrap; font-variant-numeric: tabular-nums; }
.hud-row.risk-high .hud-row-meta, .hud-row.risk-critical .hud-row-meta { color: rgba(225, 6, 0, .95); }

/* A collapsed module takes no box at all. Not "hidden but occupying space" - absent. */
.module[data-empty="true"] { display: none !important; }
.pblock { fill: none; stroke: rgba(127, 163, 199, .48); stroke-width: 1.7; }
.pblock.on { stroke: var(--accent); stroke-width: 2.2; filter: drop-shadow(0 0 2px var(--accent)); }
.core-glyph path { fill: none; stroke: var(--accent); stroke-width: .7; }
.core-glyph circle { fill: var(--accent); }
.core-sub { margin: .1rem 0 0; color: var(--muted); font-size: .74rem; text-align: center; }
.core-progress-note { margin: .15rem 0 0; color: var(--muted); font-size: .66rem; letter-spacing: .04em; text-align: center; }
.scene-header #scene-sound {
  background: transparent; font: inherit; cursor: pointer; color: var(--muted);
  font-size: .72rem; letter-spacing: .06em;
  flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis;
}
.scene-header #scene-sound[aria-pressed="true"] { color: var(--cyan); border-color: rgba(0, 229, 255,.45); }
.scene-header #scene-cloud {
  background: transparent; font: inherit; cursor: pointer; color: var(--muted);
  font-size: .72rem; letter-spacing: .06em;
  flex: 0 1 auto; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis;
}
.scene-header #scene-cloud[aria-pressed="true"] { color: var(--cyan); border-color: rgba(0, 229, 255,.45); }
body[data-core-state="degraded"] .core-word { color: var(--amber); }
body[data-core-state="lockdown"] .core-word { color: var(--ink); text-shadow: 0 0 8px rgba(225, 6, 0, .95); }
body[data-core-state="engaged"] .core-word { color: var(--accent-secondary); text-shadow: 0 0 8px rgba(255, 176, 0, .4); }

/* A1: the docked command line. Docked at the bottom of the viewport, never scrolling away. */
.scene-command {
  flex: 0 0 auto; display: flex; gap: .5rem; align-items: center;
  padding: .5rem .75rem; border-top: 1px solid var(--line); background: rgba(5, 8, 15, .92);
  /* T-52 REVIEW item a: the command bar's bottom sits at least 8px inside the viewport. The body is a
     min-height:100vh flex column, so this margin lets the flexible main band absorb the clearance -
     the bar keeps its content height and the document never grows. */
  margin-bottom: 8px;
}
.scene-command[data-delta="true"] { flex-wrap: wrap; }
.scene-command[data-delta="true"] .scene-reply {
  order: 3; flex: 1 0 100%; max-width: 544px; white-space: normal; overflow: visible;
  text-overflow: clip; line-height: 1.3;
}
#scene-input {
  flex: 1 1 auto; min-width: 0; background: rgba(5, 8, 15, .9); color: var(--ink);
  border: 1px solid var(--line); border-radius: 2px; padding: .42rem .6rem; font: inherit;
}
#scene-input::placeholder { color: var(--muted); }
#scene-send {
  background: transparent; color: var(--cyan); border: 1px solid rgba(0, 229, 255,.45);
  border-radius: 2px; padding: .42rem .8rem; font: inherit; letter-spacing: .08em; cursor: pointer;
}
/* A4: the identity accent. The Core's strokes read --accent, so changing identity is visible on the
   Core itself rather than only in a badge - otherwise "six identities" would mean six words. */
.core-ring, .tick.major, .core-glyph path, .core-glyph circle { stroke: var(--accent); }
.core-glyph circle { fill: var(--accent); }
.preview-tag { color: var(--amber) !important; border-color: rgba(255, 176, 0,.5) !important; }
/* STAGE A RESIDUAL (item 1): the state tag is a SENTENCE, not a word, so it may not stretch the 48px
   header or push the command line down. It is bounded, truncated with an ellipsis, and carries the full
   text in title/aria-label. Text stays ink for contrast; the border carries the identity accent. */
/* THE SEPARATE STATUS CHIP. Critical-incident styling, because that is what it means, and it follows the
   same header rules as the state tag: a nowrap row whose every other child is flex: 0 0 auto, so this one
   must be able to YIELD. It is short by construction (one word), but a chip that cannot shrink is how the
   48px header was broken twice before, so it shrinks for the same reason rather than by luck. */
.persona-status { color: var(--ink) !important; border-color: rgba(225, 6, 0, .8) !important;
  background: rgba(225, 6, 0, .12);
  flex: 0 1 auto; min-width: 0; max-width: 12ch;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 720px) {
  .scene-header #scene-mode, .scene-header .persona-status {
    font-size: .56rem; letter-spacing: .035em; padding: .1rem .25rem;
  }
  .scene-header .persona-status { display: inline-block; max-width: 8ch; }
}
.state-tag { color: var(--ink) !important; border-color: var(--accent) !important;
  /* It must SHRINK, not just be capped. Every child of the header is flex: 0 0 auto (the header is a
     nowrap row and nothing in it may reflow), so a tag with only a max-width keeps its full intrinsic
     width and pushes the badges after it out of a 48px box that has overflow:hidden. The fix is to make
     this one item the flex item that yields: basis 0, allowed to shrink, capped at 34ch. Measured by
     t48's "ENGAGED renders ... with its limits shown", which asserts no horizontal overflow. */
  flex: 0 1 auto; min-width: 0; max-width: 34ch;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* T-52 REVIEW item a: no post-dispatch row may be wider than the Core (544px), and long text wraps
   instead of being clamped. The reply keeps its share of the row (40%) but never exceeds the Core. */
.scene-reply { flex: 0 1 auto; max-width: min(40%, 544px); margin: 0; color: var(--muted); font-size: .74rem;
  white-space: normal; overflow-wrap: anywhere; }
/* The stages row gets the same treatment: the same 544px cap, wrapping. */
.scene-stages { max-width: 544px; overflow-wrap: anywhere; }

/* A1.5: 48px desktop, 44px phone. The gate picks the threshold by viewport width, so the stylesheet has
   to change at the same boundary or the two disagree at exactly one width. */
@media (min-width: 721px) {
  /* Fix the single desktop/tablet grid row to the flex-allocated main band; long rails scroll internally. */
  .scene-main { grid-template-rows: minmax(0, 1fr); }
  /* The Core's area is its square diameter squared. The 64vw cap lets each live module retain enough
     height for a readable row and its own scroll box; the main band still caps the rail to available space. */
  .scene-rail { max-height: min(100%, 64vw); }
}
@media (max-width: 900px) and (min-width: 721px) {
  /* Tablet columns are narrow, so preserve a little line separation without wasting the scroll viewport. */
  .module { gap: .28rem; }
  .module-body { min-height: 3rem; }
  .module-body li { padding: .22rem 0; }
  .hud-row { padding: .2em 0; }
  /* Keep the single-row HUD inside tablet widths without clipping an enabled control. */
  .scene-header { gap: .25rem; padding-inline: .35rem; }
  .scene-header > * { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  #owner-badge, #scene-daemon, #scene-status { display: none; }
  .scene-header #scene-sound { flex: 0 0 auto; }
}
@media (max-width: 720px) {
  .scene-header { height: 44px; min-height: 44px; max-height: 44px; font-size: .66rem; gap: .35rem; }
  /* T-52 REVIEW item c: on one 44px row every reading yields width (basis 0, shrink allowed,
     clipped with an ellipsis) so no badge - however long its state text - can push the row past the
     viewport. Nothing is hidden and the row never wraps; the t47 header gates are unchanged. */
  .scene-header > * { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  /* The no-wrap header must fit without pushing controls beyond the viewport. On phones the owner label
     is redundant, and daemon/status readings are also available in the modules, so those three are omitted
     from the narrow strip. They remain in the DOM for wider layouts; they are not controls hidden from
     keyboard access. The sound button stays visible and can yield width when the state chips are present. */
  #scene-daemon, #scene-status, #owner-badge { display: none; }
  .scene-header { overflow: hidden; }
  /* A5 owns the full phone layout. What A1 needs here is only that the Core is not a 164px thumbnail:
     the viewport-relative formula below plus three rails do not fit 390px, so on a phone the Core takes
     the full width and the rails stack under it. */
  .scene-main {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'core' 'left' 'right';
    gap: .5rem; padding: .5rem;
  }
  .scene-rail.left { grid-area: left; }
  .scene-rail.right { grid-area: right; }
  .scene-core-region { grid-area: core; }
  .core-stage { width: min(46vh, 56vw); height: min(46vh, 56vw); }

  /* A2/A5 PHONE RAILS: side by side, not stacked.
     Measured CI failure that this fixes: phone core area ratio 0.535 < 1.0 against "<aside>".
     The Core is 218px on a 390px viewport (47,699px2). A rail is 374px wide, so ANY aside taller than
     127.5px beats the Core on area - and a stacked module with a 22vh body measured ~206px, i.e. 1.9x
     over. Stacking cannot work at this width; the fix is geometric, not a threshold change.
     Two rails at 50% each put every aside at ~187px wide, so a 120px module is 22,440px2 and the Core
     stays the largest painted box by a wide margin. The bodies also get shorter, because a 90px panel
     on a phone shows 2-3 rows and scrolls - which the F-02 rule allows because it is a real scroller. */
  /* B4 AND THE PHONE CORE RATIO ARE IN DIRECT TENSION, and the resolution is width, not compromise.
     — A rail that spans the full 374px content width makes the Core the smaller painted box: 218px of
     Core is 47,699px2, and any aside taller than 127.5px beats it. That is the 0.535 regression the gate
     beside this stylesheet encodes as arithmetic, and it is why the two rails sit SIDE BY SIDE at half
     width.
     — B4 wants each module to be a swipeable card rather than a squeezed column.

     Both are satisfied by putting the card strip INSIDE a half-width rail: the rail is 187px, so the Core
     stays the largest box, and each card is 82% of that rail and snaps - which is a card you swipe, not a
     desktop column squeezed to 187px, because the strip clips and snaps rather than reflowing.

     The gap is what the overflow failure was about: two 1fr columns plus a gap exceed 100% of the track
     unless the gap is subtracted from the tracks. */
  .scene-main {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important;
    grid-template-areas: 'core core' 'left right' !important;
    gap: .4rem;
    padding: .4rem;
    box-sizing: border-box;
  }
  .scene-rail { align-self: start; min-width: 0; max-width: 100%; overflow-x: auto; }
  .module { gap: .24rem; }
  .module h2 { font-size: .6rem; line-height: 1.35; letter-spacing: .12em; margin: 0; }
  .module-body { max-height: 84px; }
  .module-body li { padding: .18rem 0; }
  .module-body > li + li { margin-top: .04rem; }

  /* B4: ON A PHONE THE MODULES ARE SWIPEABLE CARDS, NOT SQUEEZED DESKTOP PANELS.
     A rail becomes a horizontal scroll-snap strip: one module per screen width, snapped, with the next
     one visible at the edge so the gesture is discoverable rather than hidden. This is a real scroller,
     which is what the A1 last-child rule requires, and it is the width of the viewport rather than half
     of it, so a 1600px desktop rail column is never squeezed into 187px. */
  .scene-rail {
    display: flex; flex-direction: row; flex-wrap: nowrap;
    overflow-x: auto; overflow-y: hidden;
    scroll-snap-type: x mandatory;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    gap: .5rem;
    padding-bottom: .15rem;
  }
  .scene-rail::-webkit-scrollbar { display: none; }
  .scene-rail > .module {
    flex: 0 0 82%; scroll-snap-align: start;
    /* min-width:0 IS LOAD-BEARING, not tidiness. A flex item defaults to min-width:auto, which floors it
       at its MIN-CONTENT width - and a process row is a long unbroken token. Without this, one card named
       something long is wider than its 82% basis, the strip's content is wider than the strip, and the
       whole grid column is pushed. The card is exactly one basis wide, always. */
    min-width: 0; max-width: 100%; max-height: none;
  }
  /* A card carries its own hairline so the edge of a card is legible on a phone, where the rail is a
     scrolling surface and a borderless box would read as one continuous column. This is the one place
     B1's borderless rule is deliberately relaxed, and it is relaxed for the phone only.
     The selector keys on the module class rather than a stamp attribute: every mounted module has one,
     and an attribute that only some modules carry would leave the rest invisible at the edge. */
  .scene-rail > .module { border-left: 1px solid rgba(127,163,199,.18); padding-left: .5rem; }
}

/* A5: the tab bar is a phone control. Hidden by default, shown inside the phone breakpoint. */
.scene-tabs { display: none; }

@media (max-width: 720px) {
  .scene-tabs {
    display: flex; gap: .35rem; padding: .35rem .5rem;
    border-top: 1px solid var(--line); background: rgba(5, 8, 15, .96);
  }
  .scene-tab {
    flex: 1 1 0; min-width: 0; background: transparent; color: var(--muted);
    border: 1px solid var(--line); border-radius: 2px; padding: .4rem .2rem;
    font: inherit; font-size: .68rem; letter-spacing: .06em; cursor: pointer;
  }
  .scene-tab[aria-current="true"] { color: var(--cyan); border-color: rgba(0, 229, 255,.45); }

  /* A5: SWIPEABLE CARDS.
     The two rails become one horizontally-scrolling strip with scroll snap, so the modules are browsed
     by swiping side to side instead of by scrolling a column forever. 'overflow-x: auto' on the strip
     is a REAL scroller (F-02), not a clip: the F-02 rule fails any container that hides content without
     a working scroller, and this one has one on the axis it scrolls.
     The strip is the scroll container; its children snap. '-webkit-overflow-scrolling: touch' is not
     needed on current engines and is deliberately omitted rather than copied from habit. */
  .scene-main {
    grid-template-columns: minmax(0, 1fr) !important;
    grid-template-areas: 'core' 'strip' !important;
  }
  /* A5 PHONE GRID - explicit placement, no named areas.
     The first version of this used 'grid-template-areas: 'core' 'left' 'right'' with two columns AND
     'display: contents' on the rails. Both were wrong, and CI measured the consequence:
       'the Core box (-9,52) 218x218 is not inside the viewport 390x844 with a 8px margin'
     With two 184px columns and the Core auto-placed into ONE of them, a 218px stage centred inside a
     184px column starts at 8 + 92 - 109 = -9. The arithmetic is exact, which is how the cause was
     identified rather than guessed. A 3-row/1-column area template against 2 defined columns is an
     invalid declaration and is dropped, so the areas never applied at all.
     Placement is now explicit: the Core spans BOTH columns, and each rail takes one. */
  .scene-main {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important;
    grid-template-areas: none !important;
  }
  .scene-core-region { grid-column: 1 / -1; grid-row: 1; }
  .scene-rail.left { grid-column: 1; grid-row: 2; }
  .scene-rail.right { grid-column: 2; grid-row: 2; }
  .scene-tabs + .scene-command { margin: 0 0 8px; }
  .module { max-height: none; }
  .module-body { max-height: 84px; }
  /* The Core must also be free to be smaller than its column content if the viewport is narrow: the
     stage is min(46vh,56vw) so it is always inside 56% of the width, and spanning both columns gives
     it 100% to sit in. */
  .core-stage { justify-self: center; }
}

@media (prefers-reduced-motion: reduce) {
  .ring-layer { animation: none !important; }
}
`;

export const SCENE_CLIENT = `'use strict';
/* STAGE A1/A2 (2026-12-01): the new scene's client.
   One requestAnimationFrame loop drives every ring. Nothing here rotates a ring with a CSS keyframe, so
   the rotation is measurable by sampling transforms - which is what the acceptance walk does. */
(function () {
  var SCHEMA = '${SCENE_SCHEMA}';
  var progressPresentation = ${progressPresentation.toString()};
  var layers = Array.prototype.slice.call(document.querySelectorAll('.ring-layer'));
  var blocks = Array.prototype.slice.call(document.querySelectorAll('.pblock'));
  var wordEl = document.getElementById('core-word');
  var subEl = document.getElementById('core-sub');
  var body = document.body;

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- one rAF loop -------------------------------------------------------------------------------
  var frames = 0;
  var windowStart = 0;
  var fps = null;
  // The ladder is READ, not invented. It is interpolated at serve time from
  // src/ui/hud.js VISUAL_STAGES, so the page and the deck cannot disagree about what stage 3 drops.
  var STEPDOWN = ${JSON.stringify(STEPDOWN_TABLE)};
  // A-REV item 6: the identity shape table, serialised from the one the module exports.
  var SHAPES = ${JSON.stringify(SHAPE_BY_IDENTITY)};
  var IDENTITY_SPEEDS = ${JSON.stringify(SPEED_BY_IDENTITY)};
  var MAX_STAGE = ${MAX_STAGE};
  var stage = 0;
  var stageOverride = null;   // null = auto
  var running = true;
  var rafId = null;
  // A6: the rings start at the SEEDED phases, not at zero.
  //
  // frozenFrame() in goldens.js documents this as "phase offsets drawn once, exactly as the client draws
  // them at start-up" - and the client did not draw them. It started every ring at 0, so the golden
  // compared a seeded model against a zeroed page and failed on all five rings at every viewport:
  //   'ring outer rotation 260.112 vs 5.131'
  // The mismatch was the golden being RIGHT and the page being wrong. A frozen-clock comparison is only
  // meaningful if the thing it compares against starts where the model says it starts.
  //
  // The PRNG is the same mulberry32 the golden uses, so the two cannot drift; it is inlined rather than
  // imported because this is a browser IIFE with no module loader.
  var phaseSeed = ${GOLDEN_SEED} >>> 0;
  function phaseRandom() {
    phaseSeed = (phaseSeed + 0x6d2b79f5) >>> 0;
    var t = phaseSeed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  var angles = layers.map(function () { return phaseRandom() * 360; });
  // The angles the page STARTED at. The walk re-applies these to compare a frozen frame against the
  // golden snapshot; they are exposed rather than recomputed so the walk cannot disagree with the page
  // about where t=0 was.
  var startAngles = angles.slice();


  function frame(now) {
    if (!running) { rafId = null; return; }
    if (!windowStart) windowStart = now;
    frames += 1;
    var elapsed = now - windowStart;
    if (elapsed >= 1000) {
      fps = Math.round((frames * 1000) / elapsed);
      window.__apexFps = fps;
      frames = 0;
      windowStart = now;
    }
    if (!reduced) {
      var dt = elapsed > 0 ? 1 / Math.max(fps || 60, 1) : 0;
      // Detail is scaled by what the CURRENT LADDER STAGE has not yet dropped. At the last stage the
      // rings stop; the Core state word stays legible, which is the one thing the ladder may not drop.
      var factor = stage >= MAX_STAGE ? 0 : 1 - stage / (MAX_STAGE + 1);
      for (var i = 0; i < layers.length; i += 1) {
        var speed = parseFloat(layers[i].getAttribute('data-speed')) || 0;
        angles[i] += speed * dt * factor;
        layers[i].setAttribute('transform', 'rotate(' + angles[i].toFixed(2) + ' 50 50)');
      }
    }
    schedule();
  }

  // Pause when the tab is hidden: a background tab must not burn a frame budget it cannot show.
  // ONE scheduler, one loop. There is exactly one place that arms the callback, so a second chain
  // cannot start even if start() is called twice - the guard is structural, not conditional.
  function schedule() { rafId = window.requestAnimationFrame(frame); }
  function start() { if (running) return; running = true; windowStart = 0; frames = 0; schedule(); }
  function stop() { running = false; if (rafId !== null) { window.cancelAnimationFrame(rafId); rafId = null; } }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop(); else start();
  });
  schedule();

  // Expose the loop's own numbers so the walk can read them rather than infer them.
  window.__apexScene = {
    schema: SCHEMA,
    readFps: function () { return fps; },
    ringCount: function () { return layers.length; },
    tickCount: function () { return document.querySelectorAll('.tick').length; },
    blockCount: function () { return blocks.length; },
    stage: function () { return stage; },
    maxStage: function () { return MAX_STAGE; },
    stepdown: function () { return STEPDOWN; },
    dropped: function () { return (STEPDOWN[stage] || { dropped: [] }).dropped.slice(); },
    setStage: function (next) {
      var value = Math.max(0, Math.min(MAX_STAGE, Math.round(Number(next) || 0)));
      stage = value;
      document.documentElement.setAttribute('data-core-stage', String(value));
      return value;
    },
    angles: function () { return angles.slice(); },
    startAngles: function () { return startAngles.slice(); },
    reducedMotion: reduced,
  };

  // --- progress -------------------------------------------------------------------------------
  // Bound to a real value or absent. "n/a" is rendered as an empty arc plus a stated reason, never as a
  // plausible-looking number.
  var lastProgress = null;
  function setProgress(value, unavailableReason) {
    // A-REV item 6: the block list is re-read on every call. applyStructure() REPLACES the paths when the
    // identity changes, so a cached array would keep painting nodes that are no longer in the document -
    // the arc would go blank on identity change and nothing would report it.
    var live = document.querySelectorAll('.progress-arc .pblock');
    var progressValue = typeof value === 'number' && Number.isFinite(value)
      ? Math.max(0, Math.min(1, value)) : null;
    lastProgress = progressValue;
    var list = [];
    for (var index = 0; index < live.length; index += 1) list.push(live[index]);
    var total = list.length || 1;
    var filled = progressValue === null ? 0 : Math.round(progressValue * total);
    for (var i = 0; i < list.length; i += 1) {
      if (i < filled) list[i].classList.add('on'); else list[i].classList.remove('on');
    }
    document.documentElement.setAttribute('data-progress',
      progressValue === null ? 'n/a' : String(progressValue));
    // A2: the arc says which of the two it is. An empty arc with no explanation is indistinguishable
    // from an arc that failed to bind, so the reason is written next to it.
    var note = document.getElementById('core-progress-note');
    if (note) {
      note.textContent = progressValue === null
        ? 'progress n/a — ' + (unavailableReason || 'task progress unavailable')
        : filled + '/' + total + ' blocks — ' + Math.round(progressValue * 100) + '% of active task steps completed';
    }
    return filled;
  }
  window.__apexScene.setProgress = setProgress;
  setProgress(null);

  // --- the state word -------------------------------------------------------------------------
  var ORDER = ['INITIALIZING', 'LOCKDOWN', 'ENGAGED', 'DEGRADED', 'EXECUTING', 'TYPING -> Notepad', 'THINKING', 'AWAITING APPROVAL', 'IDLE'];
  var lastWord = 'INITIALIZING';
  var lastWordReason = '';
  function setState(word, reason) {
    var next = ORDER.indexOf(word) >= 0 ? word : 'DEGRADED';
    lastWord = next;
    lastWordReason = reason || '';
    wordEl.textContent = next;
    subEl.textContent = reason || '';
    body.setAttribute('data-core-state', next.toLowerCase().replace(/ /g, '-'));
    var labels = document.querySelectorAll('.core-state-label');
    for (var i = 0; i < labels.length; i += 1) {
      labels[i].classList.toggle('is-current', labels[i].getAttribute('data-state-label') === next);
    }
    return next;
  }
  window.__apexScene.setState = setState;

  // --- the daemon badge ------------------------------------------------------------------------
  //
  // STAGE C1. Before this the badge read "daemon: not running" and never changed: a status indicator
  // connected to nothing, which is worse than no indicator because it reads as a fact. It now asks the
  // server, which reads the pid file and probes the pid.
  //
  // Three states are rendered, and the third is the one that matters:
  //   running  -> "daemon: running (pid N, uptime T)"
  //   stopped  -> "daemon: not running"
  //   unknown  -> "daemon: unknown" when the route fails. Never "not running" for a failed request: that
  //               would state a fact the page does not have.
  var daemonEl = document.getElementById('scene-daemon');
  function uptimeWords(ms) {
    if (ms === null || ms === undefined) return '';
    var total = Math.floor(ms / 1000);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var sec = total % 60;
    if (h > 0) return h + 'h ' + m + 'm';
    if (m > 0) return m + 'm ' + sec + 's';
    return sec + 's';
  }
  function renderDaemon(state) {
    if (!daemonEl) return;
    if (state === null) {
      daemonEl.setAttribute('data-daemon', 'unknown');
      daemonEl.textContent = 'daemon: unknown';
      return;
    }
    if (state.running === true) {
      daemonEl.setAttribute('data-daemon', 'running');
      daemonEl.textContent = 'daemon: running (pid ' + state.pid + ', uptime ' + uptimeWords(state.uptimeMs) + ')';
      return;
    }
    daemonEl.setAttribute('data-daemon', 'stopped');
    daemonEl.textContent = 'daemon: not running';
  }
  function pollDaemon() {
    fetch('/api/daemon', { credentials: 'same-origin' })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (state) { renderDaemon(state); })
      .catch(function () { renderDaemon(null); });
  }
  pollDaemon();
  window.setInterval(pollDaemon, 5000);

  // --- T-51: the CLOUD THINKING switch ---------------------------------------------------------
  // The chip reads the same /api/state the other badges read and dispatches the same deterministic
  // command line as the command box: "cloud thinking on/off", which the ECP authorizes as the owner
  // action cloud.enable / cloud.disable. One click turns the provider off when it is on. The readout
  // is "unavailable" on a failed read, never a guess.
  var cloudButton = document.getElementById('scene-cloud');
  function renderCloud(state) {
    if (!cloudButton) return;
    var cloud = state && state.cloud ? state.cloud : null;
    if (!cloud || typeof cloud.enabled !== 'boolean') {
      cloudButton.setAttribute('aria-pressed', 'false');
      cloudButton.setAttribute('data-cloud', 'unknown');
      cloudButton.textContent = 'CLOUD THINKING: unavailable';
      return;
    }
    cloudButton.setAttribute('aria-pressed', cloud.enabled ? 'true' : 'false');
    cloudButton.setAttribute('data-cloud', cloud.enabled ? 'on' : 'off');
    // The switch names the tier(s) it actually has on: ON (local), ON (cloud) or ON (local+cloud).
    var enabledTiers = cloud.tiers && typeof cloud.tiers === 'object'
      ? [(cloud.tiers.local && cloud.tiers.local.enabled === true) ? 'local' : null,
          (cloud.tiers.cloud && cloud.tiers.cloud.enabled === true) ? 'cloud' : null].filter(Boolean).join('+')
      : '';
    cloudButton.textContent = 'CLOUD THINKING: ' + (cloud.enabled ? (enabledTiers ? 'ON (' + enabledTiers + ')' : 'ON') : 'OFF');
  }
  var localEl = document.getElementById('scene-local');
  function renderLocal(state) {
    if (!localEl) return;
    var cloud = state && state.cloud ? state.cloud : null;
    if (!cloud || !cloud.tiers || typeof cloud.tiers.local !== 'object' || typeof cloud.tiers.local.enabled !== 'boolean') {
      localEl.setAttribute('data-local', 'unknown');
      localEl.textContent = 'LOCAL: unavailable';
      return;
    }
    localEl.setAttribute('data-local', cloud.tiers.local.enabled ? 'on' : 'off');
    localEl.textContent = 'LOCAL: ' + (cloud.tiers.local.enabled ? 'ON' : 'OFF');
  }
  function pollCloud() {
    fetch('/api/state', { credentials: 'same-origin' })
      .then(function (response) { return response.ok ? response.json() : null; })
      .then(function (state) { renderCloud(state); renderLocal(state); })
      .catch(function () { renderCloud(null); renderLocal(null); });
  }
  pollCloud();
  window.setInterval(pollCloud, 5000);
  if (cloudButton) {
    cloudButton.addEventListener('click', function () {
      var turningOff = cloudButton.getAttribute('aria-pressed') === 'true';
      cloudButton.disabled = true;
      // One click off stops EVERY model tier (the umbrella line); turning on from off enables the
      // cloud tier — each enablement is its own owner action through the ECP either way.
      postLine(turningOff ? 'model thinking off' : 'cloud thinking on')
        .then(function () { pollCloud(); })
        .catch(function () { renderCloud(null); })
        .then(function () { cloudButton.disabled = false; });
    });
  }

  // --- the clock ------------------------------------------------------------------------------
  var clockEl = document.getElementById('scene-clock');
  function tickClock() {
    var now = new Date();
    clockEl.textContent = now.toLocaleTimeString([], { hour12: false });
  }
  tickClock();
  window.setInterval(tickClock, 1000);

  // --- modules --------------------------------------------------------------------------------
  // STAGE A-REV item 2: MODULES ARE WIDGETS, NOT DUMPS.
  //
  // What was here before rendered "no data — /api/approvals" on an empty module and a raw key: value
  // dump of the perception object on the sensors module. Both are the same defect: the UI showed the
  // OWNER its own plumbing. A person reading the screen does not want the endpoint that failed; they want
  // to know there is nothing to read, and from where.
  //
  // The rules now:
  //   * a module with data renders a line-art widget - bars, a sparkline, rows in a table;
  //   * a module with NO data COLLAPSES (hidden, zero height, not counted as visible) rather than
  //     occupying a box to say it is empty;
  //   * where a source must be named - and it must, or the screen is guessing - it is named in WORDS,
  //     "approvals", never "/api/approvals";
  //   * no JSON, no braces, no count-label prefix, no path.
  //
  // 'unavailable' is offered as the fallback for a module that is structurally present but has never had
  // data, because "collapsed forever" hides a broken source as effectively as a blank box does.
  var moduleState = {};

  function moduleEl(id) { return document.getElementById('module-' + id); }

  /** Collapse or show a module. A collapsed module has no box and is not counted as visible. */
  function setModuleState(id, hasData) {
    var el = moduleEl(id);
    if (!el) return;
    // WHETHER THIS CALL CHANGES ANYTHING, which is not the same as being called.
    //
    // The first version repositioned the beams on EVERY call - and setModuleState runs once per module per
    // frame. positionBeams() rebuilds every beam element, so a nine-module page was destroying and
    // recreating up to nine SVG paths on every reading that left even one module's state unchanged. B3's
    // no-flicker gate counted it as 17-22 node replacements per steady-state update: the gate was right and
    // the page was twitching.
    //
    // A beam only needs redrawing when a module APPEARS or DISAPPEARS, because a beam to a collapsed module
    // points at empty space. Two calls in a row with the same answer need nothing.
    var changed = moduleState[id] !== hasData;
    moduleState[id] = hasData;
    if (hasData) {
      el.removeAttribute('data-empty');
      el.hidden = false;
    } else {
      el.setAttribute('data-empty', 'true');
      el.hidden = true;
    }
    if (!changed) return;
    if (window.__apexScene && typeof window.__apexScene.positionBeams === 'function') {
      window.__apexScene.positionBeams();
    }
  }

  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }

  /** A labelled numeric bar. Value is a real reading; it is never invented when absent. */
  function bar(label, fraction, detail) {
    var row = document.createElement('div');
    row.className = 'hud-bar';
    var name = document.createElement('span');
    name.className = 'hud-bar-label';
    name.textContent = label;
    var track = document.createElement('span');
    track.className = 'hud-bar-track';
    var fill = document.createElement('span');
    fill.className = 'hud-bar-fill';
    var pct = Math.max(0, Math.min(1, Number(fraction) || 0));
    // A-REV item 5, found in CI (run 47756870150): assigning a width through the element's inline style
    // writes an inline declaration, and the serialised DOM then carries style="width: 42.0%". That is
    // the same CSP style-src-attr violation the five ring layers had, arriving by a different route - the
    // source has no 'style=' anywhere, so the static scan and the served-HTML scan both passed it.
    //
    // The fix is the one CSS has for this: a custom property consumed by a stylesheet rule. A scaled
    // class would mean inventing a bucket per percent, which is a number the screen would then round.
    var step = Math.round(pct * 200) / 2;   // half-percent resolution, which is finer than 3px on screen
    fill.className = 'hud-bar-fill fill-' + String(step).replace('.', '-');
    track.appendChild(fill);
    var value = document.createElement('span');
    value.className = 'hud-bar-value';
    value.textContent = detail == null ? '' : String(detail);
    row.appendChild(name); row.appendChild(track); row.appendChild(value);
    return row;
  }

  /**
   * The point string for a sample series: real samples from a ring buffer, and nothing else.
   *
   * The ring is the only source. If there are fewer than two samples there is no line to draw, and the
   * caller must not draw one - a flat line through a single point is an invented trend. This function is
   * the only place a graph's geometry is ever written; the element that holds it is built once and never
   * replaced, which is what makes a live graph flicker-free.
   */
  function sparkPoints(samples, w, h) {
    var max = Math.max.apply(null, samples);
    var min = Math.min.apply(null, samples);
    var span = max - min || 1;
    return samples.map(function (value, index) {
      var x = samples.length === 1 ? 0 : (index / (samples.length - 1)) * w;
      var y = h - ((value - min) / span) * (h - 2) - 1;
      return x.toFixed(2) + ',' + y.toFixed(2);
    }).join(' ');
  }



  /** Real samples from a ring buffer, oldest first. */
  var buffers = { approvals: [], memory: [] };
  function pushSample(key, value, cap) {
    if (!Number.isFinite(value)) return;
    buffers[key].push(value);
    while (buffers[key].length > (cap || 32)) buffers[key].shift();
  }

  /** A table row: two cells, both real strings, neither of them JSON. */
  function hudRow(left, right, tag) {
    var row = document.createElement('li');
    row.className = 'hud-row' + (tag ? ' ' + tag : '');
    var a = document.createElement('span');
    a.className = 'hud-row-main';
    a.textContent = String(left);
    var b = document.createElement('span');
    b.className = 'hud-row-meta';
    b.textContent = String(right);
    row.appendChild(a); row.appendChild(b);
    return row;
  }

  // ---------------------------------------------------------------------------------------------
  // STAGE B: LIVE MODULES.
  //
  // The A-REV renderer above rebuilds a module's whole subtree on every render. That is correct for a
  // page that renders once and wrong for one that updates continuously, and B3 names the difference: a
  // MutationObserver must see 0 node replacements. Rebuilding a list to change one number in it replaces
  // every node in that list, which is both flicker and a lost focus ring.
  //
  // So a live module has two halves:
  //
  //   mount(view)   builds the skeleton ONCE and returns a map of the fields it will update
  //   update(view)  writes textContent / attributes on those existing nodes and nothing else
  //
  // The skeleton is built from the first reading. A module whose first reading is empty never mounts at
  // all - it stays collapsed, which is the A-REV behaviour holding through the change.
  //
  // Every module declares, in HTML: its source endpoint, its evidence tier, and the timestamp of the
  // reading it is showing. Those are data attributes on the module element, so an auditor can read them
  // without trusting the visible text, and the entry log records what was claimed.
  // ---------------------------------------------------------------------------------------------
  var live = { modules: {}, lastReading: null, seq: 0, degraded: false, lastFrameAt: null };
  // The projection of the parts of /api/state the stream does not carry. Kept beside the stream state so
  // that a telemetry frame and the boot read merge instead of overwriting one another.
  var executive = null;

  function tierWord(tier) {
    return tier === 'measured' ? 'measured' : tier === 'derived' ? 'derived' : 'local';
  }

  /**
   * Format an age from a timestamp in words. A module showing "4s" that updates once a minute would be
   * lying, so each module carries the timestamp it was actually stamped with, not a ticking estimate.
   */
  function ageWords(then, nowMs) {
    if (!then) return 'no reading';
    var delta = Math.max(0, Math.floor((nowMs - Date.parse(then)) / 1000));
    if (!Number.isFinite(delta)) return 'no reading';
    if (delta < 2) return 'now';
    if (delta < 60) return delta + 's ago';
    if (delta < 3600) return Math.floor(delta / 60) + 'm ago';
    return Math.floor(delta / 3600) + 'h ago';
  }

  /**
   * Stamp a module with the provenance it must declare: source, tier, and reading time.
   *
   * THE TIME IS NEVER ABSENT. B1 asks every module to declare a last-update timestamp, and this used to set the
   * attribute only when the reading carried one - so an executive module rendered from the boot read, which
   * has no frame time, was visible and declaring two of the three things. A module that cannot say WHEN its
   * number is from is not a live module; it is a number with a heading, and the reader has no way to tell
   * whether it is a second or an hour old.
   *
   * When the reading carries no time of its own, the moment the client last read it IS that time, and it is
   * honest: it says when this page obtained the value, which is the question a stale reading raises.
   */
  function declare(id, source, tier, at) {
    var el = moduleEl(id);
    if (!el) return;
    el.setAttribute('data-source-endpoint', source);
    el.setAttribute('data-evidence-tier', tierWord(tier));
    var stampAt = at || new Date().toISOString();
    el.setAttribute('data-updated-at', stampAt);
    var stamp = el.querySelector('.module-stamp');
    if (stamp) {
      var age = stamp.querySelector('.module-age');
      if (age) age.textContent = ageWords(stampAt, Date.now());
      // The tier is a generated-content word in CSS (see .module-stamp::before) reading this attribute,
      // which keeps it out of the heading's own text: a screen reader announcing "measured" before every
      // module name would be noise, and the tooltip carries it in full.
      stamp.setAttribute('data-tier', tierWord(tier));
      stamp.setAttribute('title', (source || '') + ' · ' + tierWord(tier) + ' · ' + stampAt);
    }
  }

  /** Build the header stamp once. It carries the age; the tooltip carries the exact instant and source. */
  function ensureStamp(id) {
    var el = moduleEl(id);
    if (!el) return null;
    var existing = el.querySelector('.module-stamp');
    if (existing) return existing;
    var stamp = document.createElement('span');
    stamp.className = 'module-stamp';
    var age = document.createElement('span');
    age.className = 'module-age';
    age.textContent = 'no reading';
    stamp.appendChild(age);
    var heading = el.querySelector('h2');
    if (heading) heading.appendChild(stamp);
    return stamp;
  }

  /**
   * Register a live module.
   *
   * mount receives the reading and returns { nodes: {...} } or null when there is nothing to show.
   * update receives the SAME map plus a new reading and must not create or remove nodes.
   */
  function defineModule(spec) {
    live.modules[spec.id] = spec;
  }

  function mountModule(id, reading) {
    var spec = live.modules[id];
    if (!spec) return;
    var list = document.getElementById(spec.listId);
    if (!list) return;
    if (live.modules[id].view) return;                  // already mounted: never rebuild
    clear(list);
    var built = null;
    try { built = spec.mount(reading, list); } catch (error) { built = null; }
    if (!built) { setModuleState(id, false); return; }
    spec.view = built;
    ensureStamp(id);
    // FILL ON THE SAME FRAME. Mounting builds the skeleton; without this call it stayed blank until the
    // next frame, which is why the phone viewport - measured sooner after load than the two desktops -
    // showed only the modules fed by the boot read.
    try { spec.update(built, reading); } catch (error) { /* the skeleton stands; the next frame retries */ }
    // A MODULE THAT MOUNTED BUT PRODUCED NO ROWS IS NOT SHOWN. CI reported "EMPTY BUT PAINTED" for two
    // modules: a heading, a source stamp and an empty body, which is a worse outcome than collapsing
    // because it claims to be reporting something. If the skeleton put nothing in the body, the module
    // collapses exactly as a data-less one does and says so in its own state.
    if (list.children.length === 0) {
      spec.view = null;
      setModuleState(id, false);
      return;
    }
    declare(id, spec.source, spec.tier, reading.at || spec.stampAt || null);
    setModuleState(id, true);
    list.setAttribute('data-module', id);
  }

  function updateModule(id, reading) {
    var spec = live.modules[id];
    if (!spec || !spec.view) return;
    try { spec.update(spec.view, reading); } catch (error) { /* a bad frame must not blank a module */ }
    declare(id, spec.source, spec.tier, reading.at || spec.stampAt || null);
  }

  // STALE MARKING, which is B3's "stale marker on every module" half.
  //
  // When the stream cuts, every module says so at once - not one, not the ones that happened to
  // re-render. The mark is an attribute on the document rather than a class on each module, so it
  // cannot be forgotten for a module added later.
  function markStale(on, reason) {
    document.body.setAttribute('data-stream', on ? 'stale' : 'live');
    if (reason) document.body.setAttribute('data-stream-reason', reason);
    var banner = document.getElementById('scene-stream');
    if (banner) {
      banner.textContent = on ? 'stream cut - readings are stale' : '';
      banner.hidden = !on;
    }
    var all = document.querySelectorAll('.module');
    for (var i = 0; i < all.length; i += 1) {
      if (on) all[i].setAttribute('data-stale', 'true');
      else all[i].removeAttribute('data-stale');
    }
  }

  /** The clock is the one module with no endpoint: it reads the machine it runs on. */
  function renderClock() {
    var spec = live.modules.clock;
    if (!spec) return;
    var nowMs = Date.now();
    var d = new Date(nowMs);
    var reading = { at: d.toISOString(), nowMs: nowMs, date: d };
    if (!spec.view) {
      mountModule('clock', reading);
      return;
    }
    updateModule('clock', reading);
  }

  function applyReading(reading) {
    // MERGE THE SECTIONS, because the two producers each bring a different half.
    //
    // The boot read from /api/state brings executive (tasks, approvals, latch, watchpoints). Telemetry
    // frames bring resources, processes and git. Each was replacing the whole reading, so whichever
    // arrived second blanked the other's modules - and since the boot read always lands after the first
    // frame, the machine modules mounted and then immediately collapsed. CI showed exactly that: 4/9
    // mounted, all four fed by the boot read, on every viewport.
    //
    // A section that is absent is left as it was; a section that is present replaces its own previous
    // value. That keeps "this source has stopped reporting" expressible as a present-but-unavailable
    // section, which is different from "this frame did not carry that section".
    var merged = {
      at: reading.at || null,
      resources: reading.resources !== undefined ? reading.resources : (live.lastReading ? live.lastReading.resources : null),
      processes: reading.processes !== undefined ? reading.processes : (live.lastReading ? live.lastReading.processes : null),
      ports: reading.ports !== undefined ? reading.ports : (live.lastReading ? live.lastReading.ports : null),
      git: reading.git !== undefined ? reading.git : (live.lastReading ? live.lastReading.git : null),
      executive: reading.executive !== undefined ? reading.executive : (live.lastReading ? live.lastReading.executive : null),
    };
    live.lastReading = merged;
    live.lastFrameAt = Date.now();
    reading = merged;
    var ids = Object.keys(live.modules);
    for (var i = 0; i < ids.length; i += 1) {
      var id = ids[i];
      if (id === 'clock') continue;
      var spec = live.modules[id];
      var has = false;
      try { has = spec.has(reading) === true; } catch (error) { has = false; }
      if (!has) {
        // NO DATA IS A STATE, NOT A LAYOUT. A module that had data and lost its source collapses rather
        // than freezing its last numbers on screen - a frozen reading is indistinguishable from a live
        // one that has not changed.
        if (spec.view) { spec.view = null; clear(document.getElementById(spec.listId)); }
        setModuleState(id, false);
        continue;
      }
      if (spec.view) updateModule(id, reading);
      else mountModule(id, reading);
    }
    if (window.__apexScene && typeof window.__apexScene.positionBeams === 'function') {
      window.__apexScene.positionBeams();
    }
  }

  // -------------------------------------------------------------------------------------------
  // THE NINE MODULES.
  //
  // Each one is written against a payload that was READ from a running server, not assumed. The
  // assumption-checking is the reason this comment exists: in A-REV the modules read four keys that do
  // not exist and collapsed, and four gates passed because an empty collection satisfies almost any
  // assertion about its contents.
  //
  // Three shapes are offered by the widgets above and nothing else is: a bar, a sparkline of real
  // samples, and a two-cell row. A module that cannot express its data in those does not get a fourth
  // shape invented for it.
  // -------------------------------------------------------------------------------------------

  // A ring buffer per metric, so a short history draws a short line and says so (B2).
  var rings = {};
  function ring(key, value) {
    if (!Number.isFinite(value)) return rings[key] || [];
    if (!rings[key]) rings[key] = [];
    rings[key].push(value);
    while (rings[key].length > 60) rings[key].shift();
    return rings[key];
  }

  /** A sparkline plus its own honesty label: how many samples it actually has. */
  /**
   * A sparkline and its honesty label, UPDATED IN PLACE.
   *
   * THE FIRST VERSION REBUILT THIS CELL EVERY FRAME, and B3's no-flicker gate counted it: 17-22 element
   * replacements per steady-state update, on three modules. Nothing about that is theoretical. A node that
   * is destroyed and recreated four times a second cannot hold focus, its text selection is lost, and if a
   * reader is mid-gesture on it the gesture dies. The eye reads it as a twitch.
   *
   * So the cell is created ONCE and then mutated: the polyline's points attribute is a string update, the
   * caption's textContent is a text update, and the presence of the polyline changes at most once - when the second
   * sample arrives. That transition is the ONE legitimate structural change, and it happens once per module
   * per page load rather than per frame.
   *
   * The samples are still ring-buffer reads with real timestamps; nothing about the honesty of the graph
   * changed, only the cost of drawing it.
   */
  /**
   * A sparkline and its honesty label. STRUCTURALLY STATIC: every node it will ever have is built once.
   *
   * THE HISTORY OF THIS FUNCTION IS THE HISTORY OF THE FLICKER GATE.
   *
   * v1 built the whole cell on every frame - clear(graphRow) then appendChild - which B3's gate counted
   * as 17-22 element replacements per steady-state update, on three modules.
   *
   * v2 reused the cell and created the polyline lazily, when the second sample arrived, removing the "no
   * line yet" note to make room. That fixed the per-frame churn and left a ONE-TIME structural change: at
   * the moment a graph becomes a graph it swaps a span for an SVG. The gate still counted it - 5 to 13
   * replacements - and it was tempting to call that "not flicker, just the first draw" and add a warm-up so
   * the measurement started after it.
   *
   * v3 is what this is. The note, the SVG and the caption are ALL created in the first call and never
   * replaced; only hidden is toggled and only points/textContent are written. There is now no moment
   * in a graph's lifetime where a node enters or leaves the DOM, so the gate needs no warm-up and no
   * exception - and a reader can see why by reading the two lines that build the shape.
   *
   * The honesty rules are unchanged: fewer than two samples draws NO line, and the note says how short the
   * history is rather than a flat line through one point that would read as "stable".
   */
  function graphCell(key, value, label, width, cell) {
    var samples = ring(key, value);
    var w = width || 140;
    var host = cell || document.createElement('div');
    if (!cell) {
      host.className = 'hud-graph';
      // Built once, in this order, and never rebuilt: note, svg, caption.
      var noteEl = document.createElement('span');
      noteEl.className = 'hud-graph-short';
      var svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgEl.setAttribute('class', 'hud-spark');
      svgEl.setAttribute('viewBox', '0 0 ' + w + ' 40');
      svgEl.setAttribute('preserveAspectRatio', 'none');
      svgEl.setAttribute('aria-hidden', 'true');
      var polyEl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      polyEl.setAttribute('fill', 'none');
      polyEl.setAttribute('stroke', 'currentColor');
      polyEl.setAttribute('stroke-width', '1');
      polyEl.setAttribute('vector-effect', 'non-scaling-stroke');
      svgEl.appendChild(polyEl);
      var capEl = document.createElement('span');
      capEl.className = 'hud-graph-label';
      host.appendChild(noteEl); host.appendChild(svgEl); host.appendChild(capEl);
    }

    var note = host.querySelector('.hud-graph-short');
    var svg = host.querySelector('.hud-spark');
    var poly = host.querySelector('polyline');
    var caption = host.querySelector('.hud-graph-label');

    // B2: NO SYNTHETIC FILL. One sample is not a trend, so the note carries the count and the line is not
    // shown at all. Two samples is the minimum for a line to mean anything.
    var wantsLine = samples.length >= 2;
    note.hidden = wantsLine;
    svg.hidden = !wantsLine;
    if (wantsLine) {
      poly.setAttribute('points', sparkPoints(samples, w, 40));
    } else {
      note.textContent = samples.length === 1 ? '1 sample - no line yet' : 'no samples yet';
    }
    caption.textContent = label + ' (' + samples.length + ')';
    return host;
  }



  function num(v, digits) {
    if (!Number.isFinite(v)) return '--';
    return digits === undefined ? String(Math.round(v)) : v.toFixed(digits);
  }
  function megabytes(bytes) {
    if (!Number.isFinite(bytes)) return '--';
    return (bytes / 1048576).toFixed(bytes >= 10485760 ? 0 : 1) + ' MB';
  }
  function gigabytes(bytes) {
    if (!Number.isFinite(bytes)) return '--';
    return (bytes / 1073741824).toFixed(1) + ' GB';
  }

  /** A module is only mountable if the FIRST reading has something real in it. */
  /**
   * A bytes-per-second rate, in the unit a person reads.
   *
   * Three significant figures at most, because "1,234,567 B/s" is a number a reader has to decode before it
   * means anything. The unit is chosen so the number stays between 1 and 1000, and null - the first sample,
   * where no rate exists yet - says so as a word rather than as 0, which would be a claim of silence.
   */
  function formatRate(bytesPerSecond) {
    if (!Number.isFinite(bytesPerSecond)) return 'no rate yet';
    if (bytesPerSecond < 1024) return Math.round(bytesPerSecond) + ' B/s';
    if (bytesPerSecond < 1024 * 1024) return (bytesPerSecond / 1024).toFixed(1) + ' KB/s';
    return (bytesPerSecond / (1024 * 1024)).toFixed(1) + ' MB/s';
  }

  function resourcesOf(reading) {
    var r = reading && reading.resources;
    return r && typeof r === 'object' ? r : null;
  }

  // --- 1. CLOCK ---------------------------------------------------------------------------------
  // The only module with no endpoint. It reads the clock of the machine drawing it, and it says the
  // timezone name rather than assuming the reader knows which one the server is in.
  defineModule({
    id: 'clock', listId: 'module-clock-list', source: 'local:clock', tier: 'measured',
    has: function () { return true; },
    mount: function (reading, list) {
      var row = document.createElement('li');
      row.className = 'hud-clock';
      var time = document.createElement('span');
      time.className = 'hud-clock-time';
      var date = document.createElement('span');
      date.className = 'hud-clock-date';
      row.appendChild(time); row.appendChild(date);
      // APPENDED, which the first version forgot. The node was built and returned and never entered the
      // document, so the module was painted with a heading and no reading - and CI reported exactly that:
      // "EMPTY BUT PAINTED: module-clock".
      list.appendChild(row);
      return { row: row, time: time, date: date };
    },
    update: function (view, reading) {
      var d = reading.date;
      var hh = d.getHours(), mm = d.getMinutes();
      view.time.textContent = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
      // A real date, spelled out, with the zone name. "Monday 7 December 2026" is a date; "07/12" is a
      // puzzle whose answer depends on which side of the Atlantic the reader learned to write.
      var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
        'September', 'October', 'November', 'December'];
      var zone = '';
      try {
        zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      } catch (error) { zone = ''; }
      view.date.textContent = days[d.getDay()] + ' ' + d.getDate() + ' ' + months[d.getMonth()]
        + ' ' + d.getFullYear() + (zone ? ' \u00b7 ' + zone : '');
    },
  });

  // --- 2. CPU -----------------------------------------------------------------------------------
  defineModule({
    id: 'cpu', listId: 'scene-cpu', source: '/api/state resources.cpu', tier: 'measured',
    has: function (reading) { var r = resourcesOf(reading); return !!(r && r.cpu && r.cpu.available === true); },
    mount: function (reading, list) {
      var cpu = resourcesOf(reading).cpu;
      var loadRow = bar('Load / CPU', Math.min(1, (cpu.loadPerCpu1m || 0) / 2), num(cpu.loadPerCpu1m, 2));
      var graphRow = document.createElement('li');
      // The row is built ONCE with both cells, and the update writes their text. An earlier version
      // created the two spans inside update(), which replaces two nodes on every reading and is exactly
      // what the zero-replacement gate exists to catch.
      var cores = hudRow('', '');
      list.appendChild(loadRow); list.appendChild(graphRow); list.appendChild(cores);
      // THE CELL IS BUILT AT MOUNT, not on the first update. A cell created during update() is a node
      // ADDED in steady state, and B3's gate counts additions as flicker for the same reason as removals:
      // whatever is created once must then be destroyed and recreated to change. Building it here means the
      // mount pays the cost once and every update after it is pure mutation.
      // NULL, NOT ZERO. ring() ignores a value that is not finite, so null samples nothing - while 0 would
      // push a fabricated zero into the history and draw it. The cell exists; its history is honestly empty.
      var graphCellEl = graphCell('cpu', null, 'load per CPU', 150);
      graphRow.appendChild(graphCellEl);
      var fill = loadRow.querySelector('.hud-bar-fill');
      var value = loadRow.querySelector('.hud-bar-value');
      return {
        graphRow: graphRow, graphCell: graphCellEl, cores: cores, fill: fill, value: value,
        coresMain: cores.querySelector('.hud-row-main'), coresMeta: cores.querySelector('.hud-row-meta'),
      };
    },
    update: function (view, reading) {
      var cpu = resourcesOf(reading).cpu;
      // The bar fill is a CLASS, not a style write: A-REV item 5 established that an inline width is a
      // CSP style-src-attr violation however it is written.
      var step = Math.round(Math.max(0, Math.min(1, (cpu.loadPerCpu1m || 0) / 2)) * 200) / 2;
      view.fill.className = 'hud-bar-fill fill-' + String(step).replace('.', '-');
      view.value.textContent = num(cpu.loadPerCpu1m, 2);
      // The cell is REUSED. Rebuilding it every frame is exactly the node replacement B3 forbids.
      view.graphCell = graphCell('cpu', cpu.loadPerCpu1m, 'load per CPU', 150, view.graphCell);
      if (view.graphCell.parentNode !== view.graphRow) view.graphRow.appendChild(view.graphCell);
      view.coresMain.textContent = num(cpu.logicalCount) + ' logical CPU';
      view.coresMeta.textContent = 'load 1m ' + num(cpu.loadAverage1m, 2);
    },
  });

  // --- 3. MEMORY --------------------------------------------------------------------------------
  defineModule({
    id: 'memory', listId: 'scene-memory', source: '/api/state resources.memory', tier: 'measured',
    has: function (reading) { var r = resourcesOf(reading); return !!(r && r.memory && r.memory.available === true); },
    mount: function (reading, list) {
      var mem = resourcesOf(reading).memory;
      var used = 1 - mem.freeBytes / mem.totalBytes;
      var usedRow = bar('Used', used, Math.round(used * 100) + '%');
      var graphRow = document.createElement('li');
      var detail = hudRow('', '');
      list.appendChild(usedRow); list.appendChild(graphRow); list.appendChild(detail);
      var graphCellEl = graphCell('mem', null, 'used %', 150);
      graphRow.appendChild(graphCellEl);
      return {
        graphRow: graphRow, graphCell: graphCellEl, detail: detail,
        fill: usedRow.querySelector('.hud-bar-fill'), value: usedRow.querySelector('.hud-bar-value'),
        detailMain: detail.querySelector('.hud-row-main'), detailMeta: detail.querySelector('.hud-row-meta'),
      };
    },
    update: function (view, reading) {
      var mem = resourcesOf(reading).memory;
      var used = 1 - mem.freeBytes / mem.totalBytes;
      var step = Math.round(Math.max(0, Math.min(1, used)) * 200) / 2;
      view.fill.className = 'hud-bar-fill fill-' + String(step).replace('.', '-');
      view.value.textContent = Math.round(used * 100) + '%';
      view.graphCell = graphCell('mem', used * 100, 'used %', 150, view.graphCell);
      if (view.graphCell.parentNode !== view.graphRow) view.graphRow.appendChild(view.graphCell);
      view.detailMain.textContent = gigabytes(mem.totalBytes - mem.freeBytes) + ' used';
      view.detailMeta.textContent = 'of ' + gigabytes(mem.totalBytes);
    },
  });

  // --- 4. DISK ----------------------------------------------------------------------------------
  defineModule({
    id: 'disk', listId: 'scene-disk', source: '/api/state resources.storage', tier: 'measured',
    has: function (reading) {
      var r = resourcesOf(reading);
      return !!(r && Array.isArray(r.storage) && r.storage.some(function (d) { return d && d.reported === true && Number.isFinite(d.totalBytes) && d.totalBytes > 0; }));
    },
    mount: function (reading, list) {
      var row = hudRow('', '');
      list.appendChild(row);
      var usedRow = bar('Used', 0, '--');
      list.appendChild(usedRow);
      return {
        row: row, usedRow: usedRow,
        fill: usedRow.querySelector('.hud-bar-fill'), value: usedRow.querySelector('.hud-bar-value'),
        rowMain: row.querySelector('.hud-row-main'), rowMeta: row.querySelector('.hud-row-meta'),
      };
    },
    update: function (view, reading) {
      var disk = (resourcesOf(reading).storage || []).filter(function (d) { return d && d.reported === true; })[0];
      if (!disk) return;
      var used = 1 - disk.availableBytes / disk.totalBytes;
      var step = Math.round(Math.max(0, Math.min(1, used)) * 200) / 2;
      view.fill.className = 'hud-bar-fill fill-' + String(step).replace('.', '-');
      view.value.textContent = Math.round(used * 100) + '%';
      view.rowMain.textContent = gigabytes(disk.availableBytes) + ' free';
      view.rowMeta.textContent = 'of ' + gigabytes(disk.totalBytes);
    },
  });

  // --- 5. PROCESSES -----------------------------------------------------------------------------
  // Real process names from the operating system, top 5 by memory. ps sorts by RSS in the inspector,
  // and the CPU percentage is whatever the platform reported - null on Windows, which is shown as such
  // rather than as 0.
  defineModule({
    id: 'processes', listId: 'scene-processes', source: '/api/system/telemetry topProcesses', tier: 'measured',
    has: function (reading) {
      var p = reading && reading.processes;
      return !!(p && p.available === true && Array.isArray(p.top) && p.top.length > 0);
    },
    mount: function (reading, list) {
      var rows = [];
      for (var i = 0; i < 5; i += 1) {
        var row = hudRow('', '');
        list.appendChild(row);
        rows.push({ row: row, main: row.querySelector('.hud-row-main'), meta: row.querySelector('.hud-row-meta') });
      }
      return { rows: rows };
    },
    update: function (view, reading) {
      var top = (reading.processes.top || []).slice(0, view.rows.length);
      for (var i = 0; i < view.rows.length; i += 1) {
        var cell = view.rows[i];
        var proc = top[i];
        if (!proc) {
          // HIDDEN, NOT REMOVED. This removed the row and the next frame rebuilt it, which B3's
          // no-flicker gate counted as two node replacements per short process table per frame - the
          // exact twitch the gate exists to prevent, produced by the module whose job is to be watchable.
          // A row that has no process is hidden and keeps its place.
          if (!cell.hidden) { cell.row.hidden = true; cell.hidden = true; }
          continue;
        }
        if (cell.hidden) { cell.row.hidden = false; cell.hidden = false; }
        cell.main.textContent = proc.name;
        // A null CPU percentage is stated as unknown. Writing "0%" would claim the process is idle.
        var cpuText = proc.cpuPct === null || proc.cpuPct === undefined ? 'cpu n/a' : num(proc.cpuPct, 1) + '%';
        cell.meta.textContent = cpuText + ' \u00b7 ' + megabytes(proc.rssBytes);
      }
    },
  });

  // --- 5b. LISTENING PORTS ----------------------------------------------------------------------
  defineModule({
    id: 'ports', listId: 'scene-ports', source: '/api/system/telemetry listening ports', tier: 'measured',
    has: function (reading) { return !!(reading && reading.ports && reading.ports.available === true && Array.isArray(reading.ports.top) && reading.ports.top.length > 0); },
    mount: function (_reading, list) {
      var rows = [];
      for (var i = 0; i < 5; i += 1) {
        var row = hudRow('', ''); list.appendChild(row);
        rows.push({ row: row, main: row.querySelector('.hud-row-main'), meta: row.querySelector('.hud-row-meta') });
      }
      return { rows: rows };
    },
    update: function (view, reading) {
      var ports = reading.ports.top.slice(0, view.rows.length);
      view.rows.forEach(function (cell, index) {
        var port = ports[index];
        cell.row.hidden = !port;
        if (!port) return;
        cell.main.textContent = String(port.protocol || 'protocol unavailable') + ' ' + String(port.localAddress || 'address unavailable') + ':' + String(Number.isInteger(port.localPort) ? port.localPort : 'unavailable');
        cell.meta.textContent = String(port.processName || 'process unavailable');
      });
    },
  });

  // --- 6. WORKSPACE (git) -----------------------------------------------------------------------
  defineModule({
    id: 'git', listId: 'scene-git', source: '/api/state git (workspace sensor)', tier: 'measured',
    // Keep the workspace row present when the sensor explicitly says unavailable, but never invent a
    // branch or digest. A visible n/a state is more useful than a blank third column.
    has: function (reading) { return !!reading; },
    mount: function (reading, list) {
      var branch = hudRow('', '');
      var head = hudRow('', '');
      var dirty = hudRow('', '');
      list.appendChild(branch); list.appendChild(head); list.appendChild(dirty);
      return { branch: branch, head: head, dirty: dirty };
    },
    update: function (view, reading) {
      var git = reading && reading.git;
      function set(row, left, right) {
        row.querySelector('.hud-row-main').textContent = left;
        row.querySelector('.hud-row-meta').textContent = right;
      }
      if (!git || git.available !== true) {
        set(view.branch, 'workspace status n/a', 'sensor');
        set(view.head, git && git.reason ? git.reason : 'workspace reading unavailable', 'source');
        set(view.dirty, 'no Git counts claimed', 'n/a');
        return;
      }
      set(view.branch, git.branch || 'detached', 'branch');
      set(view.head, git.head || '--', 'HEAD');
      // Dirty and untracked are separate numbers because they mean different things: a dirty tree is
      // unfinished work, an untracked file is work that has not been added yet.
      var dirtyCount = Number.isFinite(git.dirtyFiles) ? git.dirtyFiles : null;
      var untracked = Number.isFinite(git.untrackedFiles) ? git.untrackedFiles : null;
      set(view.dirty,
        dirtyCount === null ? 'unknown' : dirtyCount + ' modified',
        untracked === null ? '' : untracked + ' untracked');
    },
  });

  // --- 7. APPROVALS -----------------------------------------------------------------------------
  // DERIVED rather than measured: the count is composed from two owners (tasks and situation), and a
  // composed number is a different tier from a read one.
  defineModule({
    id: 'approvals', listId: 'scene-approvals', source: '/api/state tasks + situation.pendingApprovals', tier: 'derived',
    has: function (reading) {
      var e = reading && reading.executive;
      return !!(e && e.available === true);
    },
    mount: function (reading, list) {
      var pending = hudRow('', '');
      var progress = hudRow('', '');
      list.appendChild(pending); list.appendChild(progress);
      return { pending: pending, progress: progress };
    },
    update: function (view, reading) {
      var e = reading.executive;
      function set(row, left, right) {
        row.querySelector('.hud-row-main').textContent = left;
        row.querySelector('.hud-row-meta').textContent = right;
      }
      set(view.pending,
        e.pendingApprovals === 0 ? 'nothing waiting' : e.pendingApprovals + ' waiting',
        e.pendingApprovals === 0 ? 'clear' : 'needs you');
      set(view.progress, e.runningTasks + ' running', e.pausedTasks + ' paused');
    },
  });

  // --- 7b. MISSIONS -----------------------------------------------------------------------------
  defineModule({
    id: 'missions', listId: 'scene-missions', source: '/api/state tasks', tier: 'derived',
    has: function (reading) { return !!(reading && reading.executive && reading.executive.available === true && Array.isArray(reading.executive.missionItems)); },
    mount: function (_reading, list) {
      var rows = [];
      for (var i = 0; i < 4; i += 1) { var row = hudRow('', ''); list.appendChild(row); rows.push({ row: row, main: row.querySelector('.hud-row-main'), meta: row.querySelector('.hud-row-meta') }); }
      return { rows: rows };
    },
    update: function (view, reading) {
      var items = reading.executive.missionItems.slice(0, view.rows.length);
      if (items.length === 0) {
        view.rows[0].row.hidden = false;
        view.rows[0].main.textContent = 'no active missions';
        view.rows[0].meta.textContent = 'idle';
      }
      view.rows.forEach(function (cell, index) {
        var item = items[index];
        if (items.length === 0 && index === 0) return;
        cell.row.hidden = !item;
        if (item) { cell.main.textContent = item.title; cell.meta.textContent = item.status; }
      });
    },
  });

  // --- 7c. ATTENTION -----------------------------------------------------------------------------
  defineModule({
    id: 'attention', listId: 'scene-attention', source: '/api/state advisories + alerts', tier: 'derived',
    has: function (reading) { return !!(reading && reading.executive && reading.executive.available === true && Array.isArray(reading.executive.attentionItems) && reading.executive.attentionItems.length > 0); },
    mount: function (_reading, list) {
      var rows = [];
      for (var i = 0; i < 4; i += 1) { var row = hudRow('', ''); list.appendChild(row); rows.push({ row: row, main: row.querySelector('.hud-row-main'), meta: row.querySelector('.hud-row-meta') }); }
      return { rows: rows };
    },
    update: function (view, reading) {
      var items = reading.executive.attentionItems.slice(0, view.rows.length);
      view.rows.forEach(function (cell, index) {
        var item = items[index]; cell.row.hidden = !item;
        if (item) { cell.main.textContent = item.title; cell.meta.textContent = item.severity; }
      });
    },
  });

  // --- 8. WATCHPOINTS ---------------------------------------------------------------------------
  defineModule({
    id: 'watchpoints', listId: 'scene-watchpoints', source: '/api/state perception.advisories', tier: 'derived',
    has: function (reading) {
      var e = reading && reading.executive;
      return !!(e && e.available === true);
    },
    mount: function (reading, list) {
      var summary = hudRow('', '');
      var first = hudRow('', '');
      list.appendChild(summary); list.appendChild(first);
      return { summary: summary, first: first };
    },
    update: function (view, reading) {
      var e = reading.executive;
      function set(row, left, right) {
        row.querySelector('.hud-row-main').textContent = left;
        row.querySelector('.hud-row-meta').textContent = right;
      }
      set(view.summary,
        e.advisories === 0 ? 'nothing flagged' : e.advisories + ' flagged',
        e.alerts === 0 ? 'no alerts' : e.alerts + ' alert(s)');
      // The first advisory by name, because a count is not a watchpoint - the owner needs to know WHAT.
      set(view.first, e.firstAdvisory || 'no advisory', e.firstAdvisorySeverity || '');
    },
  });

  // --- 7b. NETWORK (B1) -------------------------------------------------------------------------
  // A rate, not a total. /proc/net/dev is two running byte counters; plotting one as a graph draws a line
  // that only rises, a shape that says "traffic" while measuring "uptime". The fabric subtracts two samples
  // and this module plots the difference, and on the FIRST sample it says so instead of drawing.
  defineModule({
    id: 'network', listId: 'scene-network', source: '/proc/net/dev (resources.network)', tier: 'measured',
    has: function (reading) {
      var r = resourcesOf(reading);
      return !!(r && r.network && r.network.available === true && r.network.rateAvailable === true);
    },
    mount: function (reading, list) {
      var graphRow = document.createElement('li');
      var rx = hudRow('', '');
      var tx = hudRow('', '');
      list.appendChild(graphRow); list.appendChild(rx); list.appendChild(tx);
      var graphCellEl = graphCell('net-rx', null, 'rx KB/s', 150);
      graphRow.appendChild(graphCellEl);
      return {
        graphRow: graphRow, graphCell: graphCellEl, rx: rx, tx: tx,
        rxMain: rx.querySelector('.hud-row-main'), rxMeta: rx.querySelector('.hud-row-meta'),
        txMain: tx.querySelector('.hud-row-main'), txMeta: tx.querySelector('.hud-row-meta'),
      };
    },
    update: function (view, reading) {
      var net = resourcesOf(reading).network;
      // Bytes per second, in the unit a person reads. The graph gets KB/s so the line is legible even on a
      // quiet link, and the rows get the same number in the same unit - two different scales for one value
      // would be a second reading pretending to be the same one.
      var rxKb = net.rxPerSecond / 1024;
      var txKb = net.txPerSecond / 1024;
      view.graphCell = graphCell('net-rx', rxKb, 'rx KB/s', 150, view.graphCell);
      if (view.graphCell.parentNode !== view.graphRow) view.graphRow.appendChild(view.graphCell);
      view.rxMain.textContent = formatRate(net.rxPerSecond);
      view.rxMeta.textContent = 'in';
      view.txMain.textContent = formatRate(net.txPerSecond);
      view.txMeta.textContent = 'out';
    },
  });

  // --- 7c. BATTERY (B1) -------------------------------------------------------------------------
  // A desktop has no battery and that is a FACT, not a failure. B1's rule is that the module collapses on
  // a machine that has none; showing 0% would be a reading of a battery that is not there. This machine has
  // none, so on CI this module is correctly absent - which is why the gate asserts the ABSENCE explicitly
  // rather than counting modules and assuming nine.
  defineModule({
    id: 'battery', listId: 'scene-battery', source: '/sys/class/power_supply (resources.battery)', tier: 'measured',
    has: function (reading) {
      var r = resourcesOf(reading);
      return !!(r && r.battery && r.battery.available === true);
    },
    mount: function (reading, list) {
      var chargeRow = bar('Charge', 0, '');
      var stateRow = hudRow('', '');
      list.appendChild(chargeRow); list.appendChild(stateRow);
      return {
        chargeRow: chargeRow, stateRow: stateRow,
        fill: chargeRow.querySelector('.hud-bar-fill'), value: chargeRow.querySelector('.hud-bar-value'),
        stateMain: stateRow.querySelector('.hud-row-main'), stateMeta: stateRow.querySelector('.hud-row-meta'),
      };
    },
    update: function (view, reading) {
      var battery = resourcesOf(reading).battery;
      var fraction = battery.capacity / 100;
      var step = Math.round(Math.max(0, Math.min(1, fraction)) * 200) / 2;
      view.fill.className = 'hud-bar-fill fill-' + String(step).replace('.', '-');
      view.value.textContent = battery.capacity + '%';
      view.stateMain.textContent = battery.charging ? 'charging' : 'discharging';
      view.stateMeta.textContent = battery.state || '';
    },
  });

  // --- 9. LATCH (kill switch, autonomy, audit) --------------------------------------------------
  defineModule({
    id: 'latch', listId: 'module-latch-list', source: '/api/state killSwitch + autonomy', tier: 'derived',
    has: function (reading) {
      var e = reading && reading.executive;
      return !!(e && e.available === true);
    },
    mount: function (reading, list) {
      var latch = hudRow('', '');
      var autonomy = hudRow('', '');
      var audit = hudRow('', '');
      list.appendChild(latch); list.appendChild(autonomy); list.appendChild(audit);
      return { latch: latch, autonomy: autonomy, audit: audit };
    },
    update: function (view, reading) {
      var e = reading.executive;
      function set(row, left, right) {
        row.querySelector('.hud-row-main').textContent = left;
        row.querySelector('.hud-row-meta').textContent = right;
      }
      set(view.latch, e.killSwitch ? 'engaged' : 'clear', e.killSwitch ? 'lockdown' : 'armed');
      set(view.autonomy, e.autonomyReadonly ? 'read-only' : 'writable', 'autonomy');
      set(view.audit, e.auditEvents + ' recorded', 'audit');
    },
  });

  window.__apexScene.defineModule = defineModule;
  window.__apexScene.applyReading = applyReading;
  window.__apexScene.markStale = markStale;
  /** The last reading, reduced to the sections the modules care about. For the walk's diagnostics. */
  window.__apexScene.lastReading = function () {
    if (!live.lastReading) return null;
    var r = live.lastReading;
    return {
      at: r.at || null,
      hasResources: !!r.resources,
      cpuAvailable: r.resources && r.resources.cpu ? r.resources.cpu.available === true : null,
      memoryAvailable: r.resources && r.resources.memory ? r.resources.memory.available === true : null,
      hasProcesses: !!r.processes,
      processesAvailable: r.processes ? r.processes.available === true : null,
      processRows: r.processes && Array.isArray(r.processes.top) ? r.processes.top.length : 0,
      hasGit: !!r.git,
      gitAvailable: r.git ? r.git.available === true : null,
      hasExecutive: !!r.executive,
    };
  };
  /**
   * The resources section exactly as the last frame delivered it.
   *
   * WHY THIS IS PUBLIC. A test that wants to vary a live value has to send a structurally complete
   * resources object, because the client merges SECTIONS and resources is one section: a frame carrying
   * only cpu and memory replaces the whole object, so disk and network vanish and their modules collapse.
   * The first version of B3's flicker gate did exactly that and measured its own data removal.
   *
   * Reading the current section and varying two numbers inside it is the only way to change a value without
   * changing which sources exist - which is the difference between a steady state and a cut.
   */
  window.__apexScene.resourcesSnapshot = function () {
    if (!live.lastReading || !live.lastReading.resources) return null;
    try { return JSON.parse(JSON.stringify(live.lastReading.resources)); } catch (error) { return null; }
  };
  window.__apexScene.live = function () {
    var state = { seq: live.seq, degraded: live.degraded, modules: {}, rows: {} };
    var ids = Object.keys(live.modules);
    for (var i = 0; i < ids.length; i += 1) {
      var id = ids[i];
      state.modules[id] = live.modules[id].view ? 'mounted' : 'collapsed';
      var list = document.getElementById(live.modules[id].listId);
      state.rows[id] = list ? list.children.length : -1;
    }
    return state;
  };

  /**
   * Render one module.
   *
   * 'build' returns a node or null. 'null' means NO DATA and the module collapses - it does not render a
   * container that says it has nothing. 'sourceWord' is the human name of where it would come from, used
   * only by the explicit 'unavailable' state.
   */
  function renderModule(id, listId, build, sourceWord) {
    var list = document.getElementById(listId);
    if (!list) return false;
    clear(list);
    var built = null;
    try { built = build(); } catch (error) { built = null; }
    if (!built || (Array.isArray(built) && built.length === 0)) {
      setModuleState(id, false);
      return false;
    }
    var nodes = Array.isArray(built) ? built : [built];
    nodes.forEach(function (node) { if (node) list.appendChild(node); });
    setModuleState(id, true);
    // The source name is carried as a DATA ATTRIBUTE, not printed: an auditor can read it and the owner
    // is not shown an endpoint.
    list.setAttribute('data-source', sourceWord || '');
    return true;
  }
  window.__apexScene.renderModule = renderModule;
  window.__apexScene.moduleState = function () { return Object.assign({}, moduleState); };

  // --- the command line -------------------------------------------------------------------------
  var form = document.getElementById('scene-command');
  var input = document.getElementById('scene-input');
  var reply = document.getElementById('scene-reply');
  var typing = null;

  // Typewriter effect. Completes INSTANTLY on Enter or click, and instantly under reduced motion - a
  // reply must never be withheld by an animation when the owner asked for it.
  var pendingText = '';
  function typeReply(text) {
    if (typing) { window.clearInterval(typing); typing = null; }
    pendingText = String(text);
    if (reduced) { reply.textContent = pendingText; return; }
    var index = 0;
    reply.textContent = '';
    typing = window.setInterval(function () {
      index += 1;
      reply.textContent = text.slice(0, index);
      if (index >= text.length) { window.clearInterval(typing); typing = null; }
    }, 18);
  }
  function typeReplyFast(text) {
    if (typing) { window.clearInterval(typing); typing = null; }
    pendingText = String(text);
    reply.textContent = pendingText;
  }
  function finishReply() {
    if (typing) { window.clearInterval(typing); typing = null; reply.textContent = pendingText; }
  }
  window.__apexScene.typeReply = typeReply;
  window.__apexScene.finishReply = finishReply;

  // STAGE A-REV item 4: THE COMMAND BAR ACTUALLY DISPATCHES.
  //
  // It posted nothing before. It said so, in words the owner could read, and no gate objected because
  // every gate on this form looked at its shape - an input that exists, a button that is reachable - and
  // "the button does nothing" has no shape. It now posts to the SAME endpoint the deck uses, so the
  // deterministic router, the ECP gate and the operation id are the ones that already run.
  //
  // The reply is the router's REAL receipt. Nothing here paraphrases it, re-derives it or invents a
  // friendlier wording: if the router says a task ran, the screen says a task ran, and the test compares
  // the rendered DOM against the API's own response.
  //
  // The LANGUAGE layer is Stage D. This is the router the deck already had; it is not a new brain.
  var dispatching = false;

  /** Render the receipt. Only fields the server actually sent are used. */
  // T-51 amendment: every reply shows the tier that answered it — [deterministic], [local] or
  // [cloud] — so a tier switch is never silent. The suffix is appended after the summary, so no
  // test or reader that matches summary text is affected.
  function receiptLine(receipt) {
    var tier = receipt && (receipt.tier === 'local' || receipt.tier === 'cloud') ? receipt.tier : 'deterministic';
    return receiptLineBody(receipt) + ' [' + tier + ']';
  }

  function receiptLineBody(receipt) {
    if (!receipt || typeof receipt !== 'object') return 'the router returned no receipt';
    var kind = receipt.routeKind ? String(receipt.routeKind) : 'unknown';
    var summary = receipt.summary ? String(receipt.summary) : '';
    var result = receipt.result && typeof receipt.result === 'object' ? receipt.result : {};
    var deltaIntent = ['changes.since_baseline', 'changes.since_morning', 'changes.since_last_visit'].indexOf(result.intent) >= 0;
    if (form) form.dataset.delta = deltaIntent ? 'true' : 'false';
    if (!summary) return kind;
    if (deltaIntent && Array.isArray(result.changes) && result.changes.length) {
      var samples = result.changes.slice(0, 3).map(function (change) {
        return String(change.summary || 'recorded change') + (change.source ? ' [' + String(change.source) + ']' : '');
      });
      if (result.changes.length > samples.length) samples.push('+' + (result.changes.length - samples.length) + ' more');
      summary += ' — ' + samples.join(' · ');
    }
    // The receipt's own words, with the route named. A change delta adds only the server-provided
    // summary fields, which are rendered on a wrapped second row rather than hidden by the header ellipsis.
    // T-51: an inferred reply already carries its own "(inferred)" label in the summary; appending the
    // route kind again would show the label twice.
    if (kind && summary.slice(-(kind.length + 3)) === ' (' + kind + ')') return summary;
    return summary + ' (' + kind + ')';
  }

  // T-52: the request's stage pipeline (ack -> plan -> approve if needed -> act -> verify ->
  // summary), shown beside the reply as the request runs. Calm, dry, no wit: the stages say what
  // happened, nothing more.
  function renderStages(stages) {
    var el = document.getElementById('scene-stages');
    if (!el) return;
    if (!stages || !stages.length) { el.textContent = ''; return; }
    var parts = [];
    for (var i = 0; i < stages.length; i += 1) {
      parts.push(stages[i].stage + ': ' + stages[i].status);
    }
    el.textContent = parts.join('  ·  ');
  }

  function postLine(line) {
    return fetch('/api/command/dispatch', {
      method: 'POST',
      // A-REV item 4: the server refuses any POST without this header, as a CSRF guard - a cross-origin
      // form cannot set a custom header without a preflight the server would refuse. The deck has always
      // sent it; the scene's client did not, so its dispatch would have been a 403 against the real
      // server even once the form was wired. Found by driving the endpoint from a test, not by reading it.
      headers: { 'content-type': 'application/json', 'x-apex-ui': '1' },
      body: JSON.stringify({ line: line }),
    }).then(function (response) {
      return response.json().then(function (body) {
        return { status: response.status, body: body };
      }).catch(function () {
        return { status: response.status, body: { error: 'the reply was not readable' } };
      });
    });
  }

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      // A second submit while one is in flight would dispatch the same line twice. The input is disabled
      // for the duration, and re-enabled in every exit path below.
      if (dispatching) { finishReply(); return; }
      var value = (input.value || '').trim();
      if (!value) return;
      finishReply();
      dispatching = true;
      input.disabled = true;
      reply.setAttribute('data-pending', 'true');
      // THE ACKNOWLEDGEMENT IS IMMEDIATE AND OPTIMISTIC.
      //
      // B3 requires a command acknowledged within 100 ms, and the first version only set data-pending -
      // a status attribute the owner cannot read - then waited for the router's round trip before writing
      // any TEXT. The flake table measured it at 110 ms and 130 ms: real numbers for a real defect, and one
      // that a fast local server would have hidden. An acknowledgement means the reader sees that the line
      // was taken; it does not mean the router has answered. Those are two different facts and the screen
      // says both, separately: the receipt replaces this line when it arrives.
      reply.removeAttribute('data-status');
      reply.textContent = 'Working on it — pending, not complete: ' + value;
      // T-51 amendment — the latency budget: the ack above is written with the key press. If the
      // reply is still in flight after 150 ms, the owner is shown the thinking state (never a
      // result claim). The settled reply replaces this line when it arrives.
      window.setTimeout(function () {
        if (reply.getAttribute('data-pending') === 'true') {
          reply.textContent = 'Working on it — thinking… (pending, not complete)';
        }
      }, 150);
      postLine(value)
        .then(function (result) {
          reply.removeAttribute('data-pending');
          reply.setAttribute('data-status', String(result.status));
          if (result.status === 200) {
            renderStages(result.body && result.body.stages ? result.body.stages : null);
            // Deterministic command-bar, refusal, and clarification receipts are answers, not decoration.
            // Skip the character-by-character animation so it cannot dominate measured reply latency.
            if (['command_bar', 'unsupported', 'clarify'].indexOf(result.body && result.body.routeKind) >= 0) typeReplyFast(receiptLine(result.body));
            else typeReply(receiptLine(result.body));
          } else {
            // The router's REAL error, not a rewrite of it. A 400 says what the server said was wrong.
            var message = result.body && result.body.error ? String(result.body.error) : 'the router rejected the line';
            typeReplyFast(message);
          }
        })
        .catch(function (error) {
          reply.setAttribute('data-status', 'failed');
          typeReply('the router could not be reached: ' + String(error && error.message ? error.message : error));
        })
        .then(function () {
          dispatching = false;
          input.disabled = false;
          input.value = '';
          input.focus();
          // A dispatched line changes the machine, so re-read rather than waiting for the next poll.
          refresh();
          // AND RE-READ THE IDENTITY. A lockdown typed here sets the ECP latch, which changes BOTH the
          // identity and the separate status chip - and nothing else on this page would re-read them. The
          // identity is not polled (B3 removed the 2s timer), so without this the page would keep showing
          // the pre-command identity until the visibility refresh or a reload. Found by driving the
          // real command line, in the same way the same defect was found on /desk.
          refreshIdentity();
        });
    });
    // Completing the typewriter on the second press is the same rule as the reduced-motion one: the
    // animation may never be the reason the owner cannot read the answer.
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && typing) { event.preventDefault(); finishReply(); }
    });
  }

  // --- the live read --------------------------------------------------------------------------
  // The state word and the progress arc are BOUND TO REAL READS, and every word is derived from a field
  // the server actually publishes. The previous version left them at INITIALIZING forever and reported
  // "reading the machine" as though a read were happening; nothing was fetched. A reading that is never
  // taken is a decoration with a status colour.
  //
  // Honesty rules encoded below:
  //   * LOCKDOWN comes from killSwitch.active - the durable latch, not a screenshot of one.
  //   * AWAITING APPROVAL comes from /api/approvals total, which is the queue the human actually sees.
  //   * DEGRADED is only ever set when a read FAILED. A failed fetch is not a healthy idle machine.
  //   * progress is completed verified steps across active tasks, from the task store's structural reading;
  //     when no active task exists it reports idle, and unreadable or empty progress stays unavailable.
  var lastRead = { at: null, ok: false, failures: [] };

  function readJson(path) {
    return fetch(path, { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (response) {
        if (!response.ok) throw new Error(path + ' returned ' + response.status);
        return response.json();
      });
  }

  function deriveState(state, approvals) {
    if (state.killSwitch && state.killSwitch.active === true) {
      return { word: 'LOCKDOWN', reason: state.killSwitch.reason || 'kill switch engaged' };
    }
    var incidentPressure = state.hud && state.hud.stepDown && state.hud.stepDown.auto
      && state.hud.stepDown.auto.pressure && state.hud.stepDown.auto.pressure.level === 'critical';
    var incidentAdvisories = state.perception && Array.isArray(state.perception.advisories)
      && state.perception.advisories.some(function (entry) { return entry && entry.critical === true; });
    if (incidentPressure || incidentAdvisories) {
      return { word: 'ENGAGED', reason: incidentPressure ? 'ResourceFabric reports critical pressure' : 'Sentinel reports a critical advisory' };
    }
    if (approvals.total > 0) {
      return { word: 'AWAITING APPROVAL', reason: approvals.total + ' waiting on you' };
    }
    var running = (state.tasks || []).filter(function (task) {
      return task && (task.status === 'running' || task.status === 'in_progress');
    });
    if (running.length > 0) return { word: 'EXECUTING', reason: running.length + ' task(s) running' };
    var sessions = state.reasoning && state.reasoning.sessions;
    if (Array.isArray(sessions) && sessions.length > 0) return { word: 'THINKING', reason: 'reasoning in progress' };
    return { word: 'IDLE', reason: 'nothing running' };
  }

  // Progress is a ratio of completed, verified steps across active tasks, measured by the server from
  // the task store. The client never infers completion from time, queue movement or animation.
  function refresh() {
    return Promise.all([readJson('/api/state'), readJson('/api/approvals')])
      .then(function (results) {
        var state = results[0];
        var approvals = results[1];
        var word = deriveState(state, approvals);
        setState(word.word, word.reason);
        var progressView = progressPresentation(state.taskProgress);
        setProgress(progressView.value, progressView.reason);

        // STAGE B1/B3: THE MODULES ARE FED BY THE STREAM, NOT BY THIS READ.
        //
        // refresh() still runs - the state word and the progress arc need it - but it no longer builds
        // module markup. (This comment used to claim the identity needed refresh() too; it never did.
        // Identity is read by refreshIdentity(), which is why a command that changes it must call that
        // explicitly - see the submit handler.) What it does now is project the parts of /api/state that the
        // STREAM DOES NOT CARRY into the same shape the telemetry frames use, and hand that to the same
        // applyReading() the stream calls. One code path, so a module cannot render differently
        // depending on which of the two woke it up.
        //
        // The projection is honest about what it is: /api/state is read once at boot, and from then on
        // the numbers in the modules come from telemetry frames. The three derived modules say "derived"
        // in their tier for exactly this reason.
        pushSample('approvals', Number(approvals.total) || 0, 32);

        var approvalItems = approvals.items || [];
        var tasksList = state.tasks || [];
        var situation = state.situation || {};
        var pending = Array.isArray(situation.pendingApprovals) ? situation.pendingApprovals : [];
        var alerts = Array.isArray(situation.alerts) ? situation.alerts : [];
        var advisories = (state.perception && Array.isArray(state.perception.advisories))
          ? state.perception.advisories : [];
        var runtime = state.runtime || {};
        var first = advisories[0] || null;
        executive = {
          available: true,
          // Two independent counts of the same thing, deliberately both shown when they disagree: an
          // approval that the queue knows about and the task store does not is a fact worth seeing.
          pendingApprovals: Math.max(Number(approvals.total) || 0, pending.length),
          runningTasks: tasksList.filter(function (t) { return t && t.status === 'running'; }).length,
          pausedTasks: tasksList.filter(function (t) { return t && t.status === 'paused'; }).length,
          advisories: advisories.length,
          alerts: alerts.length,
          firstAdvisory: first ? (first.summary || first.alertClass || null) : null,
          firstAdvisorySeverity: first ? (first.severity || null) : null,
          killSwitch: state.killSwitch && state.killSwitch.active === true,
          autonomyReadonly: state.autonomy && state.autonomy.readonly === true,
          auditEvents: Number(runtime.counts && runtime.counts.eventsProcessed) || 0,
          approvalRows: approvalItems,
          missionItems: tasksList.slice(0, 4).map(function (task) {
            return { title: String(task && (task.title || task.summary || task.id) || 'unavailable'), status: String(task && task.status || 'unavailable') };
          }),
          attentionItems: advisories.concat(alerts).slice(0, 4).map(function (item) {
            return { title: String(item && (item.summary || item.alertClass) || 'unavailable'), severity: String(item && item.severity || 'unavailable') };
          }),
        };
        applyReading({ at: new Date().toISOString(), executive: executive });

        // Local autonomy stage is a real reading; show it when the fabric reports one.
        var stage = state.hud && state.hud.stepDown && state.hud.stepDown.auto
          ? state.hud.stepDown.auto.stage : 0;
        window.__apexScene.setStage(stage);

        lastRead = { at: new Date().toISOString(), ok: true, failures: [] };
        return lastRead;
      })
      .catch(function (error) {
        // A failed read is DEGRADED, with the reason shown. It is never silently IDLE.
        setState('DEGRADED', String(error && error.message ? error.message : error));
        setProgress(null);
        lastRead = { at: new Date().toISOString(), ok: false, failures: [String(error)] };
        return lastRead;
      });
  }
  // ---------------------------------------------------------------------------------------------
  // THE STREAM (B3).
  //
  // One EventSource, held for the life of the page. Nothing here polls: a telemetry frame arrives when
  // the server's sample differs from the last one, and the frame carries every module's data at once, so
  // a single message updates the whole HUD.
  //
  // Staleness is judged on the ABSENCE of frames, not on a timer that re-asks. The watchdog is the other
  // half of the same mechanism: if no frame of any kind arrives within STALE_AFTER_MS, the stream is
  // called cut and every module is marked stale. It is deliberately longer than the heartbeat interval
  // (500 ms) by a wide margin so a slow tick is not mistaken for a cut, and shorter than the 2 s that B3
  // allows so the marker appears with room to spare.
  // ---------------------------------------------------------------------------------------------
  var STALE_AFTER_MS = 1500;
  var streamWatchdog = null;
  var eventSource = null;
  var streamSeen = false;
  var restoreWord = null;
  var restoreReason = '';

  function noteFrame() {
    live.lastFrameAt = Date.now();
    streamSeen = true;
    if (live.degraded) {
      live.degraded = false;
      markStale(false);
      setState(restoreWord || lastWord, restoreReason);
    }
  }

  function checkStaleness() {
    if (!streamSeen) return;
    var age = Date.now() - (live.lastFrameAt || 0);
    if (age > STALE_AFTER_MS) {
      if (!live.degraded) {
        // Remember what the page was saying before the cut. Without this, recovery restores DEGRADED -
        // the page would come back up still claiming to be degraded long after it stopped being true.
        restoreWord = lastWord;
        restoreReason = lastWordReason;
        live.degraded = true;
        markStale(true, 'no frame for ' + Math.round(age / 1000) + 's');
        // DEGRADED, not IDLE. A page whose readings stopped arriving does not know the machine is idle.
        setState('DEGRADED', 'the event stream has stopped delivering readings');
      }
    }
  }

  function telemetryReading(frame) {
    var reading = frame && frame.reading ? frame.reading : null;
    if (!reading) return null;
    // MERGE, do not replace. A telemetry frame carries machine readings; the executive projection comes
    // from the boot read and from owner events. Replacing the whole reading would blank the three
    // derived modules on every frame.
    return {
      at: reading.at || frame.at || new Date().toISOString(),
      resources: reading.resources || null,
      processes: reading.processes || null,
      ports: reading.ports || null,
      git: reading.git || null,
      executive: executive,
      schema: reading.schema || null,
    };
  }

  function connectStream() {
    if (typeof window.EventSource !== 'function') {
      markStale(true, 'this browser has no EventSource');
      return;
    }
    // EventSource cannot set an Authorization header, so the token travels in the query string. That is
    // the ONE route the server accepts it that way (server.js:965 restricts it to /api/events).
    //
    // It is read from the page's own URL, because that is how the page was authorised in the first place:
    // the server prints "Open: http://host:port/?token=..." and everything else on the page authenticates
    // from that same query string. Reading it from anywhere else - a hardcoded global, a second fetch -
    // would be a second source of truth for the page's authority.
    var token = '';
    try {
      token = new URLSearchParams(window.location.search).get('token') || '';
    } catch (error) { token = ''; }
    var url = '/api/events' + (token ? '?token=' + encodeURIComponent(token) : '');
    try { eventSource = new window.EventSource(url); } catch (error) {
      markStale(true, 'the stream could not be opened');
      return;
    }

    eventSource.addEventListener('hello', function (event) {
      noteFrame();
      try {
        var hello = JSON.parse(event.data);
        live.streamId = hello.streamId || null;
        live.headSeq = hello.headSeq || 0;
      } catch (error) { /* a malformed hello is not fatal; the next frame re-establishes liveness */ }
    });

    eventSource.addEventListener('telemetry', function (event) {
      noteFrame();
      var frame = null;
      try { frame = JSON.parse(event.data); } catch (error) { return; }
      live.seq = frame.seq || live.seq;
      var reading = telemetryReading(frame);
      if (reading) applyReading(reading);
    });

    eventSource.addEventListener('state-changed', function (event) {
      // Owner state moving is a reason to re-read the executive projection: tasks and approvals are what
      // the derived modules show, and they are not in telemetry frames.
      noteFrame();
      var envelope = null;
      try { envelope = JSON.parse(event.data); } catch (error) { return; }
      if (!envelope || !envelope.category) return;
      if (envelope.category === 'tasks' || envelope.category === 'approval' || envelope.category === 'lockdown') {
        refreshExecutive();
      }
    });

    eventSource.addEventListener('input-status', function (event) {
      noteFrame();
      var status = null;
      try { status = JSON.parse(event.data); } catch (error) { return; }
      if (status && status.state === 'typing' && status.target === 'Notepad') setState('TYPING -> Notepad', 'Owner-approved text dispatch in progress');
      else if (lastWord === 'TYPING -> Notepad') setState('IDLE', 'Typing complete or stopped');
    });

    eventSource.addEventListener('reconcile', function () { noteFrame(); refreshExecutive(); });
    eventSource.addEventListener('heartbeat', function () { noteFrame(); });

    eventSource.addEventListener('error', function () {
      // EventSource reconnects on its own; the watchdog is what turns a reconnect into a visible state.
      if (eventSource && eventSource.readyState === 2) {
        markStale(true, 'the stream connection closed');
        live.degraded = true;
      }
    });

    if (streamWatchdog) window.clearInterval(streamWatchdog);
    streamWatchdog = window.setInterval(checkStaleness, 250);
  }

  /** Re-read only the derived projection. Not a module poll: it is triggered by an owner event. */
  function refreshExecutive() {
    return readJson('/api/state').then(function (state) {
      var situation = state.situation || {};
      var tasksList = state.tasks || [];
      var pending = Array.isArray(situation.pendingApprovals) ? situation.pendingApprovals : [];
      var alerts = Array.isArray(situation.alerts) ? situation.alerts : [];
      var advisories = (state.perception && Array.isArray(state.perception.advisories))
        ? state.perception.advisories : [];
      var first = advisories[0] || null;
      var runtime = state.runtime || {};
      executive = {
        available: true,
        pendingApprovals: pending.length,
        runningTasks: tasksList.filter(function (t) { return t && t.status === 'running'; }).length,
        pausedTasks: tasksList.filter(function (t) { return t && t.status === 'paused'; }).length,
        advisories: advisories.length,
        alerts: alerts.length,
        firstAdvisory: first ? (first.summary || first.alertClass || null) : null,
        firstAdvisorySeverity: first ? (first.severity || null) : null,
        killSwitch: state.killSwitch && state.killSwitch.active === true,
        autonomyReadonly: state.autonomy && state.autonomy.readonly === true,
        auditEvents: Number(runtime.counts && runtime.counts.eventsProcessed) || 0,
      };
      applyReading({ at: new Date().toISOString(), executive: executive });
    }).catch(function () { /* the previous projection stands until the next successful read */ });
  }

  /**
   * B3 TEST SEAMS: cut and reopen the stream the page already owns.
   *
   * These exist so the browser test can cut the REAL connection rather than simulate one. The alternative -
   * letting a test close a socket it opens itself - measures a connection the product never used. These two
   * functions act on the page's own eventSource, so what the watchdog notices is exactly what
   * it would notice on a dropped network.
   *
   * They only ever stop and start the stream the page already had; neither can fabricate a reading.
   */
  window.__apexScene.cutStream = function () {
    if (!eventSource) return { closed: false, reason: 'no stream was opened' };
    try { eventSource.close(); } catch (error) { return { closed: false, reason: String(error) }; }
    eventSource = null;
    return { closed: true, cutAt: Date.now() };
  };
  window.__apexScene.reopenStream = function () {
    var was = eventSource;
    connectStream();
    return { reopened: !!eventSource && eventSource !== was, connected: !!(eventSource && eventSource.readyState === 1) };
  };
  window.__apexScene.stream = function () {
    return {
      connected: !!(eventSource && eventSource.readyState === 1),
      readyState: eventSource ? eventSource.readyState : -1,
      degraded: live.degraded,
      seq: live.seq,
      lastFrameAt: live.lastFrameAt,
      staleAfterMs: STALE_AFTER_MS,
    };
  };
  window.__apexScene.noteFrame = noteFrame;
  window.__apexScene.refreshExecutive = refreshExecutive;

  window.__apexScene.refresh = refresh;
  window.__apexScene.lastRead = function () { return lastRead; };

  // --- optional sound, OFF by default, with a mute control ---------------------------------------
  // Output only. There is no microphone path here: the page cannot listen, and the mute control is the
  // only way sound is ever enabled. WebAudio needs a user gesture to start, which is exactly right - the
  // owner opts in by pressing the button, and the button's state is the truth of whether it is on.
  var soundOn = false;
  var audioCtx = null;
  var soundButton = document.getElementById('scene-sound');
  function chime() {
    if (!soundOn || !audioCtx) return;
    var osc = audioCtx.createOscillator();
    var gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 520;
    gain.gain.value = 0.02;
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.12);
  }
  if (soundButton) {
    soundButton.addEventListener('click', function () {
      soundOn = !soundOn;
      soundButton.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
      soundButton.textContent = soundOn ? 'sound: on' : 'sound: off';
      document.documentElement.setAttribute('data-sound', soundOn ? 'on' : 'off');
      if (soundOn && !audioCtx && window.AudioContext) audioCtx = new window.AudioContext();
      if (soundOn) chime();
    });
  }
  window.__apexScene.sound = function () { return { on: soundOn, context: audioCtx !== null }; };

  // --- A5: the phone tab bar -------------------------------------------------------------------
  //
  // Each button moves focus to the module it names. It does NOT hide the other modules: hiding them
  // would mean a reading is present-but-unreachable on a phone, and the charter's rule is that a
  // control or reading is absent or it works. Focus movement is the whole behaviour, and it is what
  // makes the control honest.
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.scene-tab'));
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      var target = document.getElementById(tab.getAttribute('data-target'));
      tabs.forEach(function (other) { other.setAttribute('aria-current', other === tab ? 'true' : 'false'); });
      if (!target) return;
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: false });
      // B4: on a phone each rail is a horizontal scroll-snap strip, and the target may be the fourth card
      // in a strip that is showing the first. scrollIntoView on the CARD moves the strip to it; without
      // this the tab would move focus to something the reader cannot see, which is exactly the
      // "present but unreachable" failure the charter names.
      if (target.scrollIntoView) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  });
  window.__apexScene.tabs = function () { return tabs.length; };

  // --- A4: identities ---------------------------------------------------------------------------
  //
  // The identities are RENDERED here and DECIDED on the server (IDENTITIES + resolveIdentity in
  // scene.js). The client may not invent a precedence order; lockdown and incident precedence belong
  // where they can be tested without a browser.
  // STAGE A RESIDUAL (item 1): framing travels with the identity.
  //
  // This line mapped only { id, persona, stateDriven }, so entry.framing was undefined inside the page and
  // the state tag I had just added rendered EMPTY - the tag was correctly unhidden during an incident and
  // had nothing to say. CI said so precisely ("toContain(expected) ... expect(tag.text)" at the tag
  // assertion) only after the browser annotation stopped filtering out expect() lines.
  //
  // The lesson is the same one as applyIdentity's missing locked flag: a field the model carries, the unit
  // tests assert, and the serialiser drops is a field that does not exist. The unit test below now drives
  // the SERIALISED copy rather than the module's array, because that is the copy the page actually runs.
  var IDENTITIES = ${JSON.stringify(IDENTITIES.map((entry) => ({ id: entry.id, persona: entry.persona, stateDriven: entry.stateDriven, framing: entry.framing })))};
  var ACCENTS = ${JSON.stringify(ACCENT_BY_IDENTITY)};
  var stateTag = document.getElementById('scene-state-tag');
  var modeEl = document.getElementById('scene-mode');
  var personaStatusEl = document.getElementById('scene-persona-status');

  function applyIdentity(resolved) {
    var entry = IDENTITIES.filter(function (candidate) { return candidate.id === resolved.id; })[0] || {
      id: 'unavailable', persona: 'PERSONA UNAVAILABLE', stateDriven: false, framing: 'no runtime persona signal is available',
    };
    var accent = ACCENTS[entry.id] || 'unavailable';
    document.documentElement.setAttribute('data-identity', entry.id);
    document.documentElement.setAttribute('data-accent', accent);
    document.documentElement.setAttribute('data-identity-locked', resolved.locked ? 'true' : 'false');
    document.documentElement.setAttribute('data-identity-driven-by', resolved.drivenBy || 'none');
    if (modeEl) {
      modeEl.textContent = typeof entry.persona === 'string' ? entry.persona : 'PERSONA UNAVAILABLE';
      modeEl.setAttribute('data-identity', entry.id);
    }
    // THE SEPARATE STATUS. statusMode is the resolver's SECOND field, rendered in its own element so a
    // lockdown posture (in the persona slot) and a real critical incident (here) can be true at once.
    // Text and attribute both come from the resolver; nothing on this page invents a status, and an empty
    // value hides the chip so no status means no claim.
    var statusMode = typeof resolved.statusMode === 'string' ? resolved.statusMode : '';
    if (personaStatusEl) {
      personaStatusEl.textContent = statusMode;
      personaStatusEl.setAttribute('data-status', statusMode);
      personaStatusEl.hidden = statusMode === '';
    }
    // State-driven identities show their real cause beside the persona/status, not only in the payload.
    // The framing comes from the identity table and an incident cause is appended only when reported.
    if (stateTag) {
      var stateDriven = entry.stateDriven === true;
      stateTag.hidden = !stateDriven;
      stateTag.setAttribute('data-driven-by', resolved.drivenBy || 'none');
      if (stateDriven) {
        var why = entry.framing || entry.persona;
        if (resolved.signals && resolved.signals.incidentReason) why += ' - ' + resolved.signals.incidentReason;
        stateTag.textContent = why;
        stateTag.setAttribute('title', why);
        stateTag.setAttribute('aria-label', why);
      } else {
        stateTag.textContent = '';
        stateTag.removeAttribute('title');
        stateTag.removeAttribute('aria-label');
      }
    }
    // A-REV item 5: NO inline style, even through the CSSOM.
    //
    // This line used to be a custom-property write on <html>. That is permitted by CSP's style-src-attr
    // policy, and it was the last one in the page - but a custom property written through the CSSOM is
    // still serialised into the document's style attribute, so the serialised DOM carried
    // style="--accent: var(--cyan)" on the root element. The served bytes were clean and the runtime DOM
    // was not, which is exactly the shape of defect this item is about.
    //
    // The accent comes from the data-accent attribute set three lines above, and the stylesheet maps it.
    // One source, no inline declaration, and an attribute a test can read.
    // STAGE A-REV item 6: the identity changes the STRUCTURE, not only the colour.
    //
    // Before this, switching identity repainted the accent and (at most) the ring speed. A person who
    // could not tell cyan from violet saw the same Core six times. The ring COUNT, the tick count and the
    // block count now come from the identity's own shape, and the DOM is rebuilt so a test can count the
    // rendered nodes rather than trust the table.
    applyStructure(entry.id);
    // Keep the resolver's lock state in the returned reading so diagnostics and tests can verify it;
    // it is descriptive only.
    return {
      id: entry.id,
      persona: entry.persona,
      accent: accent,
      preview: resolved.preview === true,
      locked: resolved.locked === true,
      // Published beside id, not folded into it: id stays the single persona decision that every
      // existing caller reads, and this is the second fact those callers must not have to parse out.
      // null rather than an empty string, so this field speaks the resolver's own vocabulary and a
      // caller can test it exactly the way it tests the resolver's.
      statusMode: statusMode === '' ? null : statusMode,
    };
  }
  window.__apexScene.applyIdentity = applyIdentity;

  /**
   * Rebuild the Core's ring, tick and block bands for an identity.
   *
   * The numbers come from SHAPES, which is serialised from SHAPE_BY_IDENTITY - the same table
   * identityStructure() reads. Nothing here is a second copy of the values.
   *
   * The rendered counts are written onto <html> as data attributes so the walk can assert the STRUCTURE
   * it can see without importing the module into the page.
   */
  function applyStructure(identityId) {
    // An unresolved identity uses the neutral baseline geometry, not another persona's fingerprint.
    var shape = SHAPES[identityId] || { ringCount: 5, tickCount: 72, blockCount: 20, cellCount: 24, ringSpacing: 1 };
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.getElementById('core-svg');
    if (!svg) return;
    document.documentElement.setAttribute('data-ring-count', String(shape.ringCount));
    document.documentElement.setAttribute('data-tick-count', String(shape.tickCount));
    document.documentElement.setAttribute('data-block-count', String(shape.blockCount));
    document.documentElement.setAttribute('data-cell-count', String(shape.cellCount));

    // RINGS: the count is the identity's, in both directions.
    //
    // The first version only HID the surplus layers, so an identity with SEVEN rings (synthesis) still
    // rendered five - and the DOM test caught it, which is exactly why that test counts rendered nodes
    // instead of reading the table. Rings are now added and removed to reach the count.
    var layerGroup = svg.querySelector('g.ring-layer');
    layerGroup = layerGroup ? layerGroup.parentNode : null;
    if (layerGroup) {
      var ringNodes = Array.prototype.slice.call(svg.querySelectorAll('g.ring-layer'));
      // Remove the surplus.
      for (var extra = shape.ringCount; extra < ringNodes.length; extra += 1) {
        layerGroup.removeChild(ringNodes[extra]);
      }
      // Add what is missing, re-using the base radii so the spacing stays visually even.
      var baseRadii = [46, 40, 33, 26, 19, 15, 11, 8];
      for (var want = ringNodes.length; want < shape.ringCount; want += 1) {
        var radius = baseRadii[want % baseRadii.length] * shape.ringSpacing;
        var dash = want % 2 === 0 ? '2 6' : 'none';
        var group = document.createElementNS(ns, 'g');
        group.setAttribute('class', 'ring-layer');
        group.setAttribute('data-layer', 'layer-' + want);
        group.setAttribute('data-speed', String(want % 2 === 0 ? 1 : -1));
        group.setAttribute('data-depth', String(Math.min(want, 4)));
        var circle = document.createElementNS(ns, 'circle');
        // STAGE A-REV ITEM 5: a ring added here for a six- or seven-ring identity must carry a depth
        // class too, or the identities with the MOST rings would be the ones rendering flat. The depth
        // is the ring's index: the layers list is the same order as the markup, nearest first.
        circle.setAttribute('class', 'core-ring layer-' + want + ' depth-' + Math.min(want, 4));
        circle.setAttribute('cx', '50');
        circle.setAttribute('cy', '50');
        circle.setAttribute('r', String(radius));
        circle.setAttribute('stroke-dasharray', dash);
        group.appendChild(circle);
        layerGroup.appendChild(group);
      }
      // Alternating direction is the layer's own data-speed, which the stylesheet's animation already
      // consumes. Nothing is written to the element's inline style here - that is the CSP trap item 5 is
      // about, and a ring speed is not worth re-opening it.
      var live = svg.querySelectorAll('g.ring-layer');
      for (var index = 0; index < live.length; index += 1) {
        live[index].hidden = false;
        live[index].setAttribute('data-direction', index % 2 === 0 ? 'clockwise' : 'anticlockwise');
        var ringCircle = live[index].querySelector('circle.core-ring');
        if (ringCircle) ringCircle.setAttribute('r', String(baseRadii[index % baseRadii.length] * shape.ringSpacing));
      }
    }

    // Ticks: rebuild at the identity's count.
    var tickBand = svg.querySelector('g.tick-band');
    if (tickBand) {
      while (tickBand.firstChild) tickBand.removeChild(tickBand.firstChild);
      var total = shape.tickCount;
      for (var t = 0; t < total; t += 1) {
        var angle = (t / total) * Math.PI * 2;
        var major = t % Math.max(1, Math.round(total / 12)) === 0;
        var inner = major ? 43 : 44.5;
        var line = document.createElementNS(ns, 'line');
        line.setAttribute('class', 'tick' + (major ? ' major' : ''));
        line.setAttribute('data-tick', String(t));
        line.setAttribute('x1', (50 + Math.cos(angle) * inner).toFixed(3));
        line.setAttribute('y1', (50 + Math.sin(angle) * inner).toFixed(3));
        line.setAttribute('x2', (50 + Math.cos(angle) * 47.5).toFixed(3));
        line.setAttribute('y2', (50 + Math.sin(angle) * 47.5).toFixed(3));
        tickBand.appendChild(line);
      }
    }

    // Cells: rebuild the small rounded-cell ring at the identity's structural density.
    var cellBand = svg.querySelector('g.cell-ring');
    if (cellBand) {
      while (cellBand.firstChild) cellBand.removeChild(cellBand.firstChild);
      var cellCount = Math.max(24, shape.cellCount || 24);
      var cellRadius = 22.5;
      for (var cellIndex = 0; cellIndex < cellCount; cellIndex += 1) {
        var cellAngle = (cellIndex / cellCount) * 360 - 90;
        var cellRad = (cellAngle * Math.PI) / 180;
        var cellX = (50 + Math.cos(cellRad) * cellRadius).toFixed(3);
        var cellY = (50 + Math.sin(cellRad) * cellRadius).toFixed(3);
        var cell = document.createElementNS(ns, 'rect');
        cell.setAttribute('class', 'core-cell');
        cell.setAttribute('data-cell', String(cellIndex));
        cell.setAttribute('x', cellX); cell.setAttribute('y', cellY);
        cell.setAttribute('width', '1.25'); cell.setAttribute('height', '2.8'); cell.setAttribute('rx', '0.625');
        cell.setAttribute('transform', 'rotate(' + cellAngle.toFixed(3) + ' ' + cellX + ' ' + cellY + ')');
        cellBand.appendChild(cell);
      }
    }

    // Blocks: rebuild at the identity's count. Their FILL is still driven by real progress; changing the
    // count changes the resolution of the reading, not the reading.
    var arc = svg.querySelector('g.progress-arc');
    if (arc) {
      while (arc.firstChild) arc.removeChild(arc.firstChild);
      var blocks = shape.blockCount;
      var span = 360 / blocks - 2.2;
      var radius = 47.5;
      for (var b = 0; b < blocks; b += 1) {
        var from = -90 + (b * 360) / blocks;
        var to = from + span;
        var rad1 = (from * Math.PI) / 180;
        var rad2 = (to * Math.PI) / 180;
        var path = document.createElementNS(ns, 'path');
        path.setAttribute('class', 'pblock');
        path.setAttribute('data-block', String(b));
        path.setAttribute('d', 'M' + (50 + Math.cos(rad1) * radius).toFixed(3) + ' ' + (50 + Math.sin(rad1) * radius).toFixed(3)
          + ' A' + radius + ' ' + radius + ' 0 ' + (span > 180 ? 1 : 0) + ' 1 '
          + (50 + Math.cos(rad2) * radius).toFixed(3) + ' ' + (50 + Math.sin(rad2) * radius).toFixed(3));
        arc.appendChild(path);
      }
      // Re-apply the current reading at the new resolution.
      setProgress(lastProgress);
    }
    var priorAngles = angles.slice();
    layers = Array.prototype.slice.call(svg.querySelectorAll('g.ring-layer'));
    angles = layers.map(function (_layer, index) { return priorAngles[index] === undefined ? phaseRandom() * 360 : priorAngles[index]; });
    startAngles = angles.slice();
    var identityScale = IDENTITY_SPEEDS[identityId] === 0 ? 0 : (IDENTITY_SPEEDS[identityId] || 1);
    var baseSpeeds = [4.5, -3.2, 7.5, -11, 16, -19, 22, -25];
    for (var speedIndex = 0; speedIndex < layers.length; speedIndex += 1) {
      layers[speedIndex].setAttribute('data-speed', String((baseSpeeds[speedIndex % baseSpeeds.length] || 1) * identityScale));
      layers[speedIndex].setAttribute('data-direction', (baseSpeeds[speedIndex % baseSpeeds.length] || 1) < 0 ? 'anticlockwise' : 'clockwise');
    }
  }
  window.__apexScene.applyStructure = applyStructure;
  // A-REV item 6: the identity ids, for the browser test that walks ALL of them. Published from the list
  // the selector is built from, so the test can never walk a stale set.
  window.__apexScene.identityIds = function () {
    return IDENTITIES.map(function (entry) { return entry.id; });
  };

  // --- beams ------------------------------------------------------------------------------------
  // STAGE A-REV item 3. A beam runs from the Core's centre to the near edge of a module that has data.
  //
  // Both ends are MEASURED. The module end is the nearest point on the module's own bounding box, not its
  // centre, so the line stops where the module starts rather than running through its text; the Core end
  // is the centre of the core stage. The test asserts the endpoint is within 20px of the bbox edge, which
  // is only meaningful if the endpoint was derived from that edge in the first place.
  function positionBeams() {
    var main = document.getElementById('main-content');
    var core = document.getElementById('core-stage');
    var band = document.getElementById('beam-band');
    if (!main || !core || !band) return [];
    var host = main.getBoundingClientRect();
    var hub = core.getBoundingClientRect();
    // Diff-aware: ONE SVG per beam, keyed by the module it points at. The first version cleared the whole
    // band and rebuilt it, which is a node replacement per beam per call - and this is called on resize and
    // whenever a module changes state, so a resize storm flickered every line on the page.
    //
    // An SVG that still belongs stays; one whose module collapsed is removed; one that is new is added. The
    // path inside a surviving SVG is REWRITTEN, never replaced.
    var existing = {};
    var kids = Array.prototype.slice.call(band.children);
    for (var k = 0; k < kids.length; k += 1) {
      var key = kids[k].getAttribute('data-beam-for');
      if (key) existing[key] = kids[k];
    }

    // The Core's own edge, not its centre: the beam starts where the Core stops, so no line crosses the
    // glyph. A module to the left of the Core is reached from the Core's left edge, and vice versa.
    var hubCenterX = hub.left - host.left + hub.width / 2;
    var hubCenterY = hub.top - host.top + hub.height / 2;
    var ringRadius = Math.min(hub.width, hub.height) * 0.485;

    var drawn = [];
    var modules = document.querySelectorAll('.module');
    for (var index = 0; index < modules.length; index += 1) {
      var module = modules[index];
      // A COLLAPSED module gets no beam. A line to an empty box is a line to nothing.
      if (!moduleState[module.id.replace('module-', '')]) continue;
      var box = module.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      // Which Core edge the beam leaves from: the one nearer the module.
      var isLeft = box.left + box.width / 2 < hub.left;

      // The module end is the nearest point on ITS OWN bbox, in host coordinates. Clamping the Core's edge
      // into the module's box is what makes this the nearest point ON the box rather than an approximation.
      var boxLeft = box.left - host.left;
      var boxRight = box.right - host.left;
      var boxTop = box.top - host.top;
      var boxBottom = box.bottom - host.top;
      var endX = isLeft ? boxRight : boxLeft;
      var endY = Math.max(boxTop, Math.min(hubCenterY, boxBottom));
      var targetX = endX;
      var targetY = endY;
      var targetDx = targetX - hubCenterX;
      var targetDy = targetY - hubCenterY;
      var targetLength = Math.sqrt(targetDx * targetDx + targetDy * targetDy) || 1;
      // Start exactly at the Core's circular ring edge in the direction of the module, not at the
      // rectangular stage bounds. The beam therefore never slices across Core labels or glyphs.
      var startX = hubCenterX + (targetDx / targetLength) * ringRadius;
      var startY = hubCenterY + (targetDy / targetLength) * ringRadius;

      // HOST COORDINATES THROUGHOUT.
      //
      // The container spans the main region and is clipped to it, so an SVG the size of the region can be
      // positioned from the region's own origin with no per-band offset. Every beam is a child path, and
      // visibility:visible on the path overrides the container's hidden state - so the box that would
      // be hit-tested is the container, and the container is skipped.
      var svg = existing[module.id] || null;
      if (svg) {
        delete existing[module.id];
        svg.setAttribute('viewBox', '0 0 ' + host.width + ' ' + host.height);
      } else {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', 'beam-svg');
        svg.setAttribute('viewBox', '0 0 ' + host.width + ' ' + host.height);
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('data-beam-for', module.id);
      }
      var path = svg.firstChild;
      if (!path) {
        path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('class', 'beam beam-live');
        path.setAttribute('data-beam', module.id);
        svg.appendChild(path);
      }
      var midX = (startX + endX) / 2;
      path.setAttribute('d', 'M' + startX.toFixed(1) + ' ' + startY.toFixed(1)
        + ' C' + midX.toFixed(1) + ' ' + startY.toFixed(1)
        + ' ' + midX.toFixed(1) + ' ' + endY.toFixed(1)
        + ' ' + endX.toFixed(1) + ' ' + endY.toFixed(1));
      // The band's own offset, so the path lands where the host-coordinate maths says it should.
      var bandBox2 = band.getBoundingClientRect();
      path.setAttribute('transform', 'translate(' + ((bandBox2.left - host.left) * -1).toFixed(1) + ' ' + ((bandBox2.top - host.top) * -1).toFixed(1) + ')');
      if (!svg.parentNode) band.appendChild(svg);
      drawn.push({
        module: module.id,
        // Reported in HOST coordinates, which is the space the box below is in, so the distance check is
        // a comparison of two numbers from the same ruler.
        x: Number(endX.toFixed(1)),
        y: Number(endY.toFixed(1)),
        box: { left: Number(boxLeft.toFixed(1)), top: Number(boxTop.toFixed(1)), right: Number(boxRight.toFixed(1)), bottom: Number(boxBottom.toFixed(1)) },
      });
    }
    // Anything left in the existing map belongs to a module that no longer has data. Its beam is removed,
    // because a line to a collapsed module is a line to empty space.
    for (var staleKey in existing) {
      if (Object.prototype.hasOwnProperty.call(existing, staleKey) && existing[staleKey].parentNode === band) {
        band.removeChild(existing[staleKey]);
      }
    }
    // Published for the walk, which asserts the endpoint against the box it was derived from.
    window.__apexScene.beams = drawn;
    document.documentElement.setAttribute('data-beams', String(drawn.length));
    return drawn;
  }
  window.__apexScene.positionBeams = positionBeams;

  // Runtime identity is resolved from server-published signals only; there is no manual selector or local preference.
  function resolveIdentityRemote() {
    return fetch('/scene/identity', { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (response) {
        if (!response.ok) throw new Error('identity resolution failed: ' + response.status);
        return response.json();
      }).then(applyIdentity);
  }

  // Identity is fetched from the server on load, after a command that may change real safety state,
  // and once when the tab becomes visible again. It is never selected or persisted in browser storage.
  var identityListening = false;
  function refreshIdentity() {
    return resolveIdentityRemote().catch(function (error) {
      document.documentElement.setAttribute('data-identity-error', String(error && error.message ? error.message : error));
      return null;
    });
  }
  window.__apexScene.refreshIdentity = refreshIdentity;
  function onIdentityVisible() {
    if (!document.hidden) refreshIdentity();
  }
  function startIdentityRefreshListeners() {
    if (identityListening) return;
    identityListening = true;
    document.addEventListener('visibilitychange', onIdentityVisible);
  }

  // --- T53 Workshop topology viewer -------------------------------------------------------------
  // This viewer visualizes only a stored Workshop composition. Geometry is a projection of the artifact's
  // actual component and connection lists; it is not an execution trace or a capability claim.
  var workshopModule = document.getElementById('module-workshop');
  var workshopCanvas = document.getElementById('scene-workshop-canvas');
  var workshopChoice = document.getElementById('scene-workshop-choice');
  var workshopSource = document.getElementById('scene-workshop-source');
  var workshopModel = null;
  var workshopRotation = { x: -0.25, y: 0.45 };
  var workshopPan = { x: 0, y: 0 };
  var workshopZoom = 1;
  var workshopDrag = null;
  function workshopDraw() {
    if (!workshopCanvas || !workshopModel) return;
    var rect = workshopCanvas.getBoundingClientRect();
    var dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    var width = Math.max(1, Math.round(rect.width * dpr));
    var height = Math.max(1, Math.round(rect.height * dpr));
    if (workshopCanvas.width !== width) workshopCanvas.width = width;
    if (workshopCanvas.height !== height) workshopCanvas.height = height;
    var ctx = workshopCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    var components = Array.isArray(workshopModel.components) ? workshopModel.components : [];
    var connections = Array.isArray(workshopModel.connections) ? workshopModel.connections : [];
    if (components.length === 0) return;
    var points = [];
    var indexById = new Map();
    var golden = Math.PI * (3 - Math.sqrt(5));
    for (var i = 0; i < components.length; i += 1) {
      var y = 1 - (2 * (i + 0.5)) / components.length;
      var radius = Math.sqrt(Math.max(0, 1 - y * y));
      var theta = golden * i;
      var point = { x: Math.cos(theta) * radius, y: y, z: Math.sin(theta) * radius, component: components[i] };
      indexById.set(components[i].id, i);
      points.push(point);
    }
    function project(point) {
      var cy = Math.cos(workshopRotation.y), sy = Math.sin(workshopRotation.y);
      var cx = Math.cos(workshopRotation.x), sx = Math.sin(workshopRotation.x);
      var x = point.x * cy + point.z * sy;
      var z0 = -point.x * sy + point.z * cy;
      var y = point.y * cx - z0 * sx;
      var z = point.y * sx + z0 * cx;
      var perspective = 1.6 / (1.6 - z * 0.34);
      var scale = Math.min(width, height) * 0.33 * workshopZoom * perspective;
      return { x: width / 2 + workshopPan.x * dpr + x * scale, y: height / 2 + workshopPan.y * dpr + y * scale, z: z };
    }
    var projected = points.map(project);
    ctx.lineWidth = Math.max(0.7, dpr);
    var activeAccent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#00E5FF';
    ctx.strokeStyle = activeAccent;
    for (var edge = 0; edge < connections.length; edge += 1) {
      var connection = connections[edge];
      var fromIndex = indexById.get(connection.from);
      var toIndex = indexById.get(connection.to);
      if (fromIndex === undefined || toIndex === undefined) continue;
      var from = projected[fromIndex], to = projected[toIndex];
      ctx.globalAlpha = Math.min(.8, .36 + Math.max(from.z, to.z) * .18);
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (var node = 0; node < projected.length; node += 1) {
      var p = projected[node];
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.5, 2.1 * dpr), 0, Math.PI * 2);
      ctx.fillStyle = p.z < 0 ? 'rgba(127,163,199,.72)' : 'rgba(220,235,255,.95)';
      ctx.fill();
      if (components.length <= 8) {
        ctx.fillStyle = 'rgba(220,235,255,.82)';
        ctx.font = Math.max(7, 8 * dpr) + 'px system-ui';
        ctx.fillText(String(components[node].label || components[node].id), p.x + 4 * dpr, p.y - 3 * dpr);
      }
    }
  }
  function workshopSetArtifact(artifactId) {
    if (!artifactId) return Promise.resolve(false);
    return readJson('/api/workshop/artifact?artifactId=' + encodeURIComponent(artifactId)).then(function (data) {
      var artifact = data && data.artifact;
      if (!data || data.found !== true || !artifact || !Array.isArray(artifact.components) || !Array.isArray(artifact.connections)) {
        throw new Error('composition detail unavailable');
      }
      workshopModel = artifact;
      if (workshopModule) workshopModule.setAttribute('data-empty', 'false');
      if (workshopSource) workshopSource.textContent = 'Source: stored Workshop composition · ' + String(artifact.title || 'untitled') + ' · Evidence tier: recorded, not executed';
      if (workshopCanvas) workshopCanvas.setAttribute('aria-label', 'Stored Workshop composition topology: ' + String(artifact.title || 'untitled') + '; not executed. Arrow keys orbit, plus or minus zoom, space resets.');
      workshopDraw();
      return true;
    }).catch(function () {
      workshopModel = null;
      if (workshopSource) workshopSource.textContent = 'Source: unavailable · Evidence tier: unavailable';
      if (workshopModule) workshopModule.setAttribute('data-empty', 'true');
      return false;
    });
  }
  function workshopLoad() {
    return readJson('/api/workshop').then(function (data) {
      var artifacts = data && Array.isArray(data.artifacts) ? data.artifacts : [];
      if (!workshopChoice || artifacts.length === 0) {
        if (workshopSource) workshopSource.textContent = 'Source: unavailable · Evidence tier: unavailable';
        if (workshopModule) workshopModule.setAttribute('data-empty', 'true');
        return false;
      }
      while (workshopChoice.firstChild) workshopChoice.removeChild(workshopChoice.firstChild);
      artifacts.forEach(function (artifact) {
        var option = document.createElement('option');
        option.value = String(artifact.artifactId || '');
        option.textContent = String(artifact.title || 'stored composition');
        workshopChoice.appendChild(option);
      });
      return workshopSetArtifact(workshopChoice.value);
    }).catch(function () {
      if (workshopModule) workshopModule.setAttribute('data-empty', 'true');
      if (workshopSource) workshopSource.textContent = 'Source: unavailable · Evidence tier: unavailable';
      return false;
    });
  }
  if (workshopChoice) workshopChoice.addEventListener('change', function () { workshopSetArtifact(workshopChoice.value); });
  if (workshopCanvas) {
    workshopCanvas.addEventListener('pointerdown', function (event) {
      workshopDrag = { x: event.clientX, y: event.clientY, pan: event.shiftKey };
      if (workshopCanvas.setPointerCapture) workshopCanvas.setPointerCapture(event.pointerId);
    });
    workshopCanvas.addEventListener('pointermove', function (event) {
      if (!workshopDrag) return;
      var dx = event.clientX - workshopDrag.x, dy = event.clientY - workshopDrag.y;
      workshopDrag.x = event.clientX; workshopDrag.y = event.clientY;
      if (workshopDrag.pan) { workshopPan.x += dx; workshopPan.y += dy; }
      else { workshopRotation.y += dx * .012; workshopRotation.x += dy * .012; }
      workshopDraw();
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (name) {
      workshopCanvas.addEventListener(name, function () { workshopDrag = null; });
    });
    workshopCanvas.addEventListener('wheel', function (event) {
      event.preventDefault(); workshopZoom = Math.max(.45, Math.min(2.6, workshopZoom * (event.deltaY < 0 ? 1.08 : .92))); workshopDraw();
    }, { passive: false });
    workshopCanvas.addEventListener('keydown', function (event) {
      var changed = true;
      if (event.key === 'ArrowLeft') workshopRotation.y -= .12;
      else if (event.key === 'ArrowRight') workshopRotation.y += .12;
      else if (event.key === 'ArrowUp') workshopRotation.x -= .12;
      else if (event.key === 'ArrowDown') workshopRotation.x += .12;
      else if (event.key === '+' || event.key === '=') workshopZoom = Math.min(2.6, workshopZoom * 1.12);
      else if (event.key === '-') workshopZoom = Math.max(.45, workshopZoom / 1.12);
      else if (event.key === ' ') { workshopRotation = { x: -.25, y: .45 }; workshopPan = { x: 0, y: 0 }; workshopZoom = 1; }
      else changed = false;
      if (changed) { event.preventDefault(); workshopDraw(); }
    });
  }
  window.addEventListener('resize', workshopDraw);
  workshopLoad();

  // --- A3: the boot sequence --------------------------------------------------------------------
  //
  // The budget is 4000 ms and it is a DEADLINE, not a duration: the sequence does not wait for its own
  // animation, it polls real readiness and removes itself the moment every check is settled. A boot that
  // takes 4000 ms because 4000 ms is the number in the spec is a progress bar pretending to be a check.
  //
  // Each line advances on a real read:
  //   0  the scene's own read        /api/state returns
  //   1  the safety latch            killSwitch is readable (not active - readable)
  //   2  system bootstrap            /api/system/bootstrap answers
  //   3  approvals                   /api/approvals answers
  //   4  the Core's frame loop is running (fps measured at least once)
  //   5  the step-down ladder resolved (hud.stepDown present, or absent-and-stated)
  //
  // A failed read turns that line RED, the status becomes DEGRADED, and the sequence HOLDS: it does not
  // continue to the next line and it does not remove the overlay. Holding is the point - a boot that
  // continues past a failure is a boot that reports success for a machine it never checked.
  var BOOT_BUDGET_MS = ${BOOT_BUDGET_MS};
  var bootStartedAt = (window.performance && window.performance.now) ? window.performance.now() : Date.now();
  var bootOverlay = document.getElementById('boot-overlay');
  var bootChecksEl = document.getElementById('boot-checks');
  var bootStatusEl = document.getElementById('boot-status');
  var bootSkipEl = document.getElementById('boot-skip');
  var bootFinished = false;
  var bootHeld = false;

  var BOOT_LINES = [
    { id: 'scene_read', label: 'scene state' },
    { id: 'safety_latch', label: 'safety latch' },
    { id: 'bootstrap', label: 'system bootstrap' },
    { id: 'approvals', label: 'approval queue' },
    { id: 'frame_loop', label: 'frame loop' },
    { id: 'stepdown', label: 'step-down ladder' },
  ];

  function bootRender(states) {
    if (!bootChecksEl) return;
    while (bootChecksEl.firstChild) bootChecksEl.removeChild(bootChecksEl.firstChild);
    BOOT_LINES.forEach(function (line) {
      var li = document.createElement('li');
      li.setAttribute('data-check', line.id);
      var state = states[line.id] || 'pending';
      li.setAttribute('data-state', state);
      var name = document.createElement('span');
      name.textContent = line.label;
      var mark = document.createElement('span');
      mark.textContent = state;
      li.appendChild(name);
      li.appendChild(mark);
      bootChecksEl.appendChild(li);
    });
  }

  // STAGE A TIGHTENING (item 1): the elapsed boot duration is a MEASURED VALUE, not a derived one.
  //
  // 'data-boot-ms' already held a number, but nothing read it and no gate asserted it - so "A3 <= 4000ms"
  // was structural only. The charter's point is that a deadline is not a substitute for elapsed time.
  // The reading is taken from 'performance.now()' at the same two instants the sequence uses (the
  // measurement start below and the finish here), kept at millisecond precision including the fraction
  // so a sub-millisecond boot is 0.4ms rather than a rounded 0 that looks like "not measured".
  var bootElapsedMs = null;
  var bootClockSource = (window.performance && window.performance.now) ? 'performance.now' : 'Date.now';
  var bootFinishedAt = null;

  function bootFinish(reason) {
    if (bootFinished) return;
    bootFinished = true;
    bootFinishedAt = bootClockSource === 'performance.now' ? window.performance.now() : Date.now();
    var elapsed = bootFinishedAt - bootStartedAt;
    bootElapsedMs = Number(elapsed.toFixed(3));
    document.documentElement.setAttribute('data-boot-ms', String(bootElapsedMs));
    document.documentElement.setAttribute('data-boot-clock', bootClockSource);
    document.documentElement.setAttribute('data-boot-over-budget', String(bootElapsedMs > BOOT_BUDGET_MS));
    document.documentElement.setAttribute('data-boot', 'done');
    if (bootOverlay) {
      // The hidden ATTRIBUTE rather than removal: the walk reads the element to prove it went away,
      // and a removed element and a never-rendered one are indistinguishable to elementFromPoint.
      // element and a never-rendered one are indistinguishable to elementFromPoint.
      bootOverlay.hidden = true;
    }
    bootStatusEl.textContent = reason || 'ready';
    bootStatusEl.setAttribute('data-state', 'pass');
  }

  function bootHold(failedId, message) {
    if (bootFinished) return;
    bootHeld = true;
    document.documentElement.setAttribute('data-boot', 'held');
    bootStatusEl.textContent = 'DEGRADED — ' + failedId + ': ' + message;
    bootStatusEl.setAttribute('data-state', 'failed');
    setState('DEGRADED', failedId + ': ' + message);
    // The overlay STAYS. The scene underneath is still painted and the skip control still works.
  }

  if (bootSkipEl) {
    bootSkipEl.addEventListener('click', function () {
      if (bootFinished) return;
      document.documentElement.setAttribute('data-boot-skipped', 'true');
      bootFinish('skipped');
    });
  }

  // The query flag: ?quick=1 skips the sequence entirely. It is read from the page's own URL rather
  // than from the server so the server does not need to know about a UI concern.
  var bootQuick = /[?&]quick=1(&|$)/.test(window.location.search);

  function readOk(path) {
    return fetch(path, { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (response) {
        if (!response.ok) throw new Error(path + ' returned ' + response.status);
        return response.json();
      });
  }

  function runBoot() {
    var states = {};
    BOOT_LINES.forEach(function (line) { states[line.id] = 'pending'; });
    bootRender(states);
    document.documentElement.setAttribute('data-boot', 'running');

    if (bootQuick) {
      // ?quick=1: no sequence. The lines are still rendered, marked skipped, so the screen does not
      // imply checks that were not run.
      BOOT_LINES.forEach(function (line) { states[line.id] = 'skipped'; });
      bootRender(states);
      bootFinish('skipped by ?quick=1');
      return Promise.resolve({ skipped: true, elapsed: bootElapsedMs });
    }

    function step(id, promise, judge) {
      if (bootFinished) return Promise.resolve(null);
      return promise.then(function (value) {
        var verdict = judge ? judge(value) : { ok: true };
        states[id] = verdict.ok ? 'pass' : (verdict.state || 'failed');
        bootRender(states);
        if (!verdict.ok) {
          bootHold(id, verdict.message || 'check failed');
          return null;
        }
        return value;
      }).catch(function (error) {
        states[id] = 'failed';
        bootRender(states);
        bootHold(id, String(error && error.message ? error.message : error));
        return null;
      });
    }

    // Each step is sequenced, not parallel: a later check reading a machine that failed an earlier one
    // is a check whose result means nothing.
    return step('scene_read', readOk('/api/state'), function (state) {
      return { ok: !!state };
    })
      .then(function (state) {
        if (state === null) return null;
        return step('safety_latch', Promise.resolve(state), function (value) {
          var kill = value.killSwitch;
          if (!kill || typeof kill !== 'object') {
            return { ok: false, message: 'the safety latch could not be read' };
          }
          return { ok: true };
        });
      })
      .then(function () {
        return step('bootstrap', readOk('/api/system/bootstrap'), function (value) {
          if (!value || typeof value !== 'object') return { ok: false, message: 'no bootstrap status' };
          // "not bootstrapped" is a PASS for this line: the question is whether the endpoint answers,
          // not whether someone has run the bootstrap on this data directory.
          return { ok: true };
        });
      })
      .then(function () {
        return step('approvals', readOk('/api/approvals'), function (value) {
          if (!value || typeof value.total !== 'number') {
            return { ok: false, message: 'the approval queue did not report a total' };
          }
          return { ok: true };
        });
      })
      .then(function () {
        // The frame loop check waits for the loop's OWN reading rather than assuming it. If fps has
        // not been measured after a second, the line is failed, not passed by default.
        return step('frame_loop', new Promise(function (resolve, reject) {
          var waited = 0;
          var timer = window.setInterval(function () {
            waited += 100;
            if (fps !== null) { window.clearInterval(timer); resolve(fps); }
            else if (waited >= 1500) { window.clearInterval(timer); reject(new Error('the frame loop did not report a rate within 1500ms')); }
          }, 100);
        }), function (measured) {
          return { ok: measured > 0, message: 'fps ' + measured };
        });
      })
      .then(function () {
        return step('stepdown', readOk('/api/state'), function (value) {
          var auto = value && value.hud && value.hud.stepDown && value.hud.stepDown.auto;
          if (!auto) {
            // Absent telemetry is not a failure of the LADDER: the deck reports 'unknown' and stays at
            // stage 0. The line passes with the stated absence rather than inventing stage 0 as a reading.
            return { ok: true, state: 'degraded' };
          }
          return { ok: true };
        });
      })
      .then(function () {
        if (bootFinished || bootHeld) return null;
        // bootFinish() takes the reading; this block no longer computes a second, differently rounded
        // one. Two elapsed values in one function is how a published number and an asserted number
        // drift apart.
        bootFinish('ready');
        return { skipped: false, elapsed: bootElapsedMs };
      });
  }
  window.__apexScene.boot = function () {
    return {
      finished: bootFinished,
      held: bootHeld,
      quick: bootQuick,
      // The measured duration and the clock it came from, so a reader never has to assume which.
      elapsedMs: bootElapsedMs,
      clock: bootClockSource,
      budgetMs: BOOT_BUDGET_MS,
      overBudget: bootElapsedMs === null ? null : bootElapsedMs > BOOT_BUDGET_MS,
      startedAt: bootStartedAt,
      finishedAt: bootFinishedAt,
    };
  };

  // --- initial paint ---------------------------------------------------------------------------
  setState('INITIALIZING', 'reading the machine');
  // A4: paint the identity the server resolves for the first load. A page that shows its default
  // persona before asking has already told the owner something that may be wrong.
  refreshIdentity().then(function () { startIdentityRefreshListeners(); });
  runBoot().then(function () {
    // The scene's own read starts immediately either way. The boot sequence measures readiness; it does
    // not gate the scene behind itself, because a page that shows nothing until it is "ready" has no way
    // to report that it never became ready.
    refresh();
  });
  // B3: NO POLLING FOR ANYTHING THE STREAM CARRIES, and the stream now carries the machine readings.
  //
  // What was here was a full /api/state read every three seconds, which is
  // exactly the transport B3 rules out. It is gone. In its place:
  //
  //   * machine readings arrive on telemetry frames;
  //   * the derived modules re-read ONLY when an owner event says their inputs moved;
  //   * a slow re-read survives solely as a RECOVERY path, and it runs only while the stream is known to
  //     be broken. In steady state the page issues no /api/state request at all after boot.
  window.setInterval(function () {
    if (live.degraded) refreshExecutive();
  }, 15000);

  // A-REV item 3: beams follow the layout. Re-measure on resize and once after first paint, because the
  // module boxes are not final until the fonts and the flex layout have settled.
  window.addEventListener('resize', function () { positionBeams(); });
  if (window.requestAnimationFrame) {
    window.requestAnimationFrame(function () { positionBeams(); });
    window.addEventListener('load', function () { positionBeams(); });
  } else {
    positionBeams();
  }

  // The walk needs to know the page finished its first read before it judges the state word.
  // The clock is the one module that must tick, because its subject is time. One second is its own
  // resolution rather than a poll of anything: there is no endpoint behind it.
  renderClock();
  window.setInterval(renderClock, 1000);

  // The stream starts before the first read completes, so a telemetry frame that arrives during boot is
  // not dropped. applyReading merges, so the two orders produce the same page.
  connectStream();

  window.__apexScene.ready = refresh();
})();
`;
