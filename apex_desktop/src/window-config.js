// Window sizes for the apex_desktop shell. Pure Node, no Electron import, so `node --test`
// can run this module without the runtime.
//
// Exactly two sizes exist, and both are T-46 measured sizes (reports/T46_EXPERIENCE_BASELINE.md):
// the deck's gates — header ≤ 64 px, no document scroll, deck ≤ 1 viewport, command bar visible
// without scrolling — were verified at 1600x900 and 1280x720. This follows ADR_NATIVE_SHELL.md
// constraint 2: the shell states its window size explicitly, and the stated size is one T-46
// measured. An unmeasured size is a shape no gate has covered, so resolveWindowSize refuses
// rather than guesses, and null/undefined falls back to the explicit default below.

export const WINDOW_SIZES = Object.freeze([
  Object.freeze({ width: 1600, height: 900 }),
  Object.freeze({ width: 1280, height: 720 }),
]);

// The default is a product decision (ADR_NATIVE_SHELL.md, constraint 2), not a browser
// preference: 1600x900 is the first measured desktop size in the T-46 baseline, and it is
// stated here so no window ever opens at "whatever the runtime chose".
export const DEFAULT_WINDOW_SIZE = WINDOW_SIZES[0];

export function isMeasuredSize(size) {
  if (size === null || typeof size !== 'object') return false;
  return WINDOW_SIZES.some((candidate) => candidate.width === size.width && candidate.height === size.height);
}

// Returns the measured size matching `requested`, the default when `requested` is null or
// undefined, and throws for anything that is not one of the T-46 measured sizes.
export function resolveWindowSize(requested) {
  if (requested === null || requested === undefined) return DEFAULT_WINDOW_SIZE;
  if (typeof requested !== 'object' || Array.isArray(requested)) {
    throw new TypeError(`a window size is an object with integer width and height, not ${JSON.stringify(requested)}`);
  }
  const { width, height } = requested;
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    throw new TypeError(`window size width and height must be integers, not ${JSON.stringify([width, height])}`);
  }
  const match = WINDOW_SIZES.find((candidate) => candidate.width === width && candidate.height === height);
  if (!match) {
    const measured = WINDOW_SIZES.map((size) => `${size.width}x${size.height}`).join(', ');
    throw new Error(`window size ${width}x${height} is not one of the shell's T-46 measured window sizes (${measured})`);
  }
  return match;
}
