import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MIN_WINDOW_SIZE,
  WINDOW_SIZES,
  DEFAULT_WINDOW_SIZE,
  isMeasuredSize,
  resolveWindowSize,
} from '../src/window-config.js';

test('exactly the three T-46 measured desktop sizes exist and MIN_WINDOW_SIZE is 1100x700', () => {
  assert.equal(WINDOW_SIZES.length, 3);
  assert.deepEqual(
    WINDOW_SIZES.map((size) => `${size.width}x${size.height}`),
    ['1536x864', '1600x900', '1280x720'],
  );
  assert.deepEqual(MIN_WINDOW_SIZE, { minWidth: 1100, minHeight: 700 });
  assert.ok(Object.isFrozen(MIN_WINDOW_SIZE));
});

test('the default window size is the measured 1536x864 (1920x1080 @ 125% Windows scaling)', () => {
  assert.strictEqual(DEFAULT_WINDOW_SIZE, WINDOW_SIZES[0]);
  assert.equal(DEFAULT_WINDOW_SIZE.width, 1536);
  assert.equal(DEFAULT_WINDOW_SIZE.height, 864);
});

test('the exported sizes are immutable', () => {
  assert.ok(Object.isFrozen(WINDOW_SIZES));
  for (const size of WINDOW_SIZES) assert.ok(Object.isFrozen(size));
  assert.ok(Object.isFrozen(DEFAULT_WINDOW_SIZE));
});

test('null or undefined resolves to the default', () => {
  assert.strictEqual(resolveWindowSize(null), DEFAULT_WINDOW_SIZE);
  assert.strictEqual(resolveWindowSize(undefined), DEFAULT_WINDOW_SIZE);
});

test('each measured size resolves to itself', () => {
  for (const size of WINDOW_SIZES) {
    assert.strictEqual(resolveWindowSize({ width: size.width, height: size.height }), size);
  }
  assert.deepEqual(resolveWindowSize({ width: 1536, height: 864 }), { width: 1536, height: 864 });
  assert.deepEqual(resolveWindowSize({ width: 1600, height: 900 }), { width: 1600, height: 900 });
  assert.deepEqual(resolveWindowSize({ width: 1280, height: 720 }), { width: 1280, height: 720 });
});

test('an unmeasured size is refused, not guessed', () => {
  assert.throws(
    () => resolveWindowSize({ width: 1920, height: 1080 }),
    /not one of the shell's T-46 measured window sizes/,
  );
  // One pixel off a measured size is still not a measured window size.
  assert.throws(
    () => resolveWindowSize({ width: 1536, height: 865 }),
    /not one of the shell's T-46 measured window sizes/,
  );
  assert.throws(
    () => resolveWindowSize({ width: 1600, height: 901 }),
    /not one of the shell's T-46 measured window sizes/,
  );
  // 390x844 was T-46's phone viewport, not a desktop window size; the shell must not open it.
  assert.throws(
    () => resolveWindowSize({ width: 390, height: 844 }),
    /not one of the shell's T-46 measured window sizes/,
  );
});

test('a malformed request is refused with a TypeError', () => {
  assert.throws(() => resolveWindowSize('1536x864'), TypeError);
  assert.throws(() => resolveWindowSize(1536), TypeError);
  assert.throws(() => resolveWindowSize([1536, 864]), TypeError);
  assert.throws(() => resolveWindowSize({ width: 1536.5, height: 864 }), TypeError);
  assert.throws(() => resolveWindowSize({ width: 1536 }), TypeError);
});

test('isMeasuredSize recognises only the measured desktop set', () => {
  assert.equal(isMeasuredSize({ width: 1536, height: 864 }), true);
  assert.equal(isMeasuredSize({ width: 1600, height: 900 }), true);
  assert.equal(isMeasuredSize({ width: 1280, height: 720 }), true);
  assert.equal(isMeasuredSize({ width: 1920, height: 1080 }), false);
  assert.equal(isMeasuredSize({ width: 1536, height: 865 }), false);
  assert.equal(isMeasuredSize(null), false);
  assert.equal(isMeasuredSize('1536x864'), false);
});
