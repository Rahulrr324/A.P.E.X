// Window sizes for the apex_desktop shell. Pure Node, no Electron import, so `node --test`
// can run this module without the runtime.
//
// Exactly three sizes exist, and all three are T-46 measured desktop sizes:
//   - 1536x864 (1920x1080 at 125% Windows DPI scaling, the default so the window fits
//     without horizontal overflow or clipped right-edge controls on scaled 1080p displays)
//   - 1600x900 (unscaled desktop baseline)
//   - 1280x720 (laptop baseline)
// An unmeasured size is a shape no gate has covered, so resolveWindowSize refuses rather
// than guesses, and null/undefined falls back to the explicit default below.

export const MIN_WINDOW_SIZE = Object.freeze({ minWidth: 1100, minHeight: 700 });

export const WINDOW_SIZES = Object.freeze([
  Object.freeze({ width: 1536, height: 864 }),
  Object.freeze({ width: 1600, height: 900 }),
  Object.freeze({ width: 1280, height: 720 }),
]);

// The default is 1536x864 so a 1920x1080 display at 125% Windows scaling (1536x864 logical
// desktop) opens fully inside the screen work area without clipping the right edge.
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
