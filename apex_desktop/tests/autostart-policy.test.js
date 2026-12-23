import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTOSTART_LABEL,
  AUTOSTART_ACTION,
  autostartMenuItem,
  loginItemSettings,
  autostartSupported,
} from '../src/autostart-policy.js';

test('the checkbox is off for anything except an explicit true', () => {
  // The three calls the contract names, first:
  assert.equal(autostartMenuItem().checked, false, 'no argument must not enable autostart');
  assert.equal(autostartMenuItem(false).checked, false);
  assert.equal(autostartMenuItem(true).checked, true);
  // …and the coercion edge: only the literal true checks the box.
  for (const value of [null, undefined, 0, 1, 'true', 'no', '', []]) {
    assert.equal(autostartMenuItem(value).checked, false, `must be false for ${JSON.stringify(value)}`);
  }
});

test('the menu item shape is exact, frozen, and uses the shared label and action', () => {
  assert.deepEqual(autostartMenuItem(true), {
    label: 'Start APEX at login',
    type: 'checkbox',
    checked: true,
    action: 'toggle-autostart',
  });
  assert.equal(autostartMenuItem(false).label, AUTOSTART_LABEL);
  assert.equal(autostartMenuItem(false).action, AUTOSTART_ACTION);
  assert.ok(Object.isFrozen(autostartMenuItem(true)));
  assert.ok(Object.isFrozen(autostartMenuItem(false)));
});

test('loginItemSettings carries exactly one key: openAtLogin', () => {
  assert.deepEqual(loginItemSettings(false), { openAtLogin: false });
  assert.deepEqual(loginItemSettings(true), { openAtLogin: true });
  assert.deepEqual(Object.keys(loginItemSettings(true)), ['openAtLogin'], 'no other keys');
  assert.deepEqual(Object.keys(loginItemSettings(false)), ['openAtLogin'], 'no other keys');
  assert.ok(Object.isFrozen(loginItemSettings(true)));
});

test('autostart is supported on Windows and macOS only', () => {
  assert.equal(autostartSupported('win32'), true);
  assert.equal(autostartSupported('darwin'), true);
  assert.equal(autostartSupported('linux'), false);
  assert.equal(autostartSupported(''), false);
});

test('the module output carries no token, datadir, or server-start wording', () => {
  const output = JSON.stringify({
    label: AUTOSTART_LABEL,
    action: AUTOSTART_ACTION,
    item: autostartMenuItem(true),
    settings: loginItemSettings(true),
  }).toLowerCase();
  for (const forbidden of ['token', 'datadir', 'data_dir', 'server', 'spawn', 'listen']) {
    assert.ok(!output.includes(forbidden), `output must not contain "${forbidden}"`);
  }
});
