// STAGE A6 (2026-12-01): goldens for the new scene.
//
// WHAT MAKES RENDERING DETERMINISTIC, and why each part is necessary
//
// A golden is worthless if two runs of the same code produce different pixels for reasons unrelated to
// the code. Three sources of variation have to be removed before a pixel comparison means anything:
//
//   1. THE CLOCK. The rings rotate from `performance.now()`, and the header shows the wall clock. Both
//      are frozen to a fixed origin here, so "t = 4000 ms" is the same picture every run.
//   2. THE RANDOMNESS. Ring phase offsets and the tick jitter are drawn from a PRNG. Replacing it with a
//      seeded generator means the same seed is the same geometry.
//   3. THE FRAME at which a capture is taken. Waiting for "a while" and then shooting catches an arbitrary
//      angle. Instead the loop is advanced by an exact number of steps and then stopped.
//
// The result is a set of SVG snapshots that can be diffed in-process, with no browser and no screenshot.
// That is a weaker thing than a pixel diff of a rendered page - it compares the drawing instructions the
// code emits, not the pixels a particular GPU produces - and the report says so rather than calling it a
// pixel diff.
//
// The in-browser pixel diff still exists at /scene-goldens, and it compares the LIVE page against these
// snapshots' geometry at a stated tolerance. Both are described in the report; neither is called
// "matching the reference", because there is no reference to match.

export const GOLDEN_SCHEMA = 'apex.goldens/1';
export const GOLDEN_CLOCK_ORIGIN_MS = 4_000;
export const GOLDEN_SEED = 0x5eed;
/** Stated tolerance: mean absolute RGB distance per channel, and the fraction of pixels allowed to differ. */
export const GOLDEN_TOLERANCE = Object.freeze({
  meanChannelDelta: 2.0,
  differingPixelFraction: 0.02,
  rotationDegrees: 0.05,
  note: 'antialiasing differences on rotated strokes are the expected source; both numbers are stated rather than implied',
});

/** A small deterministic PRNG (mulberry32). Seeded, stateless to the caller, and identical everywhere. */
export function seededRandom(seed = GOLDEN_SEED) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The frozen frame, computed the same way the client computes it but with every input pinned.
 *
 * `stepMs` and `steps` are explicit so a golden is "the state after exactly N frames of M milliseconds",
 * not "however far it happened to get before the screenshot".
 */
export function frozenFrame({ rings, stepMs = 16.6667, steps = 60, seed = GOLDEN_SEED }) {
  const random = seededRandom(seed);
  // Phase offsets drawn once, exactly as the client draws them at start-up.
  const phases = rings.map(() => random() * 360);
  return rings.map((ring, index) => {
    const degrees = phases[index] + ring.speed * (stepMs / 1000) * steps;
    return { id: ring.id, r: ring.r, speed: ring.speed, rotation: Number(degrees.toFixed(3)), dash: ring.dash ?? null };
  });
}

/** The snapshot: pure data, stable key order, rounded so floating point noise cannot fail a golden. */
export function goldenSnapshot({ rings, ticks = 72, blocks = 20, filled = 0, stateWord = 'IDLE', seed = GOLDEN_SEED }) {
  const frame = frozenFrame({ rings, seed });
  return {
    schema: GOLDEN_SCHEMA,
    clockOriginMs: GOLDEN_CLOCK_ORIGIN_MS,
    seed,
    ticks,
    blocks,
    filled,
    stateWord,
    rings: frame,
  };
}

/** A stable serialisation: keys sorted, numbers already rounded. Used for both writing and diffing. */
export function serialiseGolden(snapshot) {
  const sort = (value) => {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === 'object') {
      return Object.keys(value).sort().reduce((acc, key) => { acc[key] = sort(value[key]); return acc; }, {});
    }
    return value;
  };
  return `${JSON.stringify(sort(snapshot), null, 2)}\n`;
}

/**
 * The diff. Compares two snapshots ring by ring against the stated tolerance, and returns the differences
 * rather than a boolean, because "golden mismatch" with no location is a message that costs an hour.
 */
export function diffGolden(expected, actual, { tolerance = GOLDEN_TOLERANCE.rotationDegrees } = {}) {
  const differences = [];
  if (!expected || !actual) return { ok: false, differences: ['one side of the comparison is missing'] };
  if (expected.schema !== actual.schema) differences.push(`schema ${expected.schema} vs ${actual.schema}`);
  if (expected.seed !== actual.seed) differences.push(`seed ${expected.seed} vs ${actual.seed}`);
  if (expected.ticks !== actual.ticks) differences.push(`ticks ${expected.ticks} vs ${actual.ticks}`);
  if (expected.blocks !== actual.blocks) differences.push(`blocks ${expected.blocks} vs ${actual.blocks}`);
  if (expected.filled !== actual.filled) differences.push(`filled ${expected.filled} vs ${actual.filled}`);
  if (expected.stateWord !== actual.stateWord) differences.push(`state ${expected.stateWord} vs ${actual.stateWord}`);
  const expectedById = new Map((expected.rings ?? []).map((ring) => [ring.id, ring]));
  for (const ring of actual.rings ?? []) {
    const before = expectedById.get(ring.id);
    if (!before) { differences.push(`ring ${ring.id} is new`); continue; }
    expectedById.delete(ring.id);
    if (Math.abs(before.rotation - ring.rotation) > tolerance) {
      differences.push(`ring ${ring.id} rotation ${before.rotation} vs ${ring.rotation} (tolerance ${tolerance})`);
    }
  }
  for (const missing of expectedById.keys()) differences.push(`ring ${missing} is missing`);
  return { ok: differences.length === 0, differences, tolerance };
}
