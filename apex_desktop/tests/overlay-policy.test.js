import test from 'node:test';
import assert from 'node:assert/strict';

import {
  OVERLAY_LABEL,
  OVERLAY_ACTION,
  OVERLAY_SIZE,
  overlayWindowOptions,
  overlayMenuItem,
} from '../src/overlay-policy.js';

test('the overlay checkbox is off for anything except a literal true', () => {
  assert.equal(overlayMenuItem(true).checked, true, 'only a literal true checks the box');
  for (const value of [false, 0, 1, 'true', 'false', null, undefined, {}, []]) {
    assert.equal(overlayMenuItem(value).checked, false, `unchecked for ${String(value)}`);
  }
  assert.equal(overlayMenuItem().checked, false, 'no argument starts unchecked');
});

test('overlayWindowOptions has exactly the eight named keys with the exact values', () => {
  const options = overlayWindowOptions();
  assert.deepEqual(options, {
    width: 420,
    height: 160,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    show: false,
    hasShadow: false,
  });
  assert.deepEqual(
    Object.keys(options).sort(),
    ['alwaysOnTop', 'frame', 'hasShadow', 'height', 'resizable', 'show', 'skipTaskbar', 'width'],
    'exactly the eight named keys, no more',
  );
});

test('overlayWindowOptions and OVERLAY_SIZE are frozen', () => {
  const options = overlayWindowOptions();
  assert.ok(Object.isFrozen(options));
  assert.throws(() => {
    options.width = 800;
  }, TypeError);
  assert.equal(OVERLAY_SIZE.width, 420);
  assert.equal(OVERLAY_SIZE.height, 160);
  assert.ok(Object.isFrozen(OVERLAY_SIZE));
  assert.throws(() => {
    OVERLAY_SIZE.width = 1;
  }, TypeError);
});

test('overlayMenuItem has the exact shape and is frozen', () => {
  assert.deepEqual(overlayMenuItem(true), {
    label: 'Show overlay',
    type: 'checkbox',
    checked: true,
    action: 'toggle-overlay',
  });
  assert.deepEqual(overlayMenuItem(false), {
    label: 'Show overlay',
    type: 'checkbox',
    checked: false,
    action: 'toggle-overlay',
  });
  const item = overlayMenuItem(false);
  assert.ok(Object.isFrozen(item));
  assert.throws(() => {
    item.checked = true;
  }, TypeError);
  assert.equal(OVERLAY_LABEL, 'Show overlay');
  assert.equal(OVERLAY_ACTION, 'toggle-overlay');
});

test('the module output carries no token, dataDir, or server-start wording', () => {
  const output = JSON.stringify({
    label: OVERLAY_LABEL,
    action: OVERLAY_ACTION,
    size: OVERLAY_SIZE,
    window: overlayWindowOptions(),
    item: overlayMenuItem(false),
  }).toLowerCase();
  for (const forbidden of ['token', 'datadir', 'data_dir', 'server', 'spawn', 'listen']) {
    assert.ok(!output.includes(forbidden), `output must not contain "${forbidden}"`);
  }
});
