import test from 'node:test';
import assert from 'node:assert/strict';

import { HOTKEY_ACCELERATOR, hotkeyAction } from '../src/hotkey-policy.js';
import { trayClickAction } from '../src/tray-policy.js';

test('the accelerator is a non-empty string with a modifier and a key', () => {
  assert.equal(typeof HOTKEY_ACCELERATOR, 'string');
  assert.ok(HOTKEY_ACCELERATOR.length > 0, 'accelerator must be non-empty');
  assert.ok(
    HOTKEY_ACCELERATOR.includes('CommandOrControl'),
    `must carry the CommandOrControl modifier, got "${HOTKEY_ACCELERATOR}"`,
  );
  assert.ok(
    HOTKEY_ACCELERATOR.includes('Space'),
    `must bind the Space key, got "${HOTKEY_ACCELERATOR}"`,
  );
});

test('the hotkey does what the tray click does: show the same window', () => {
  assert.equal(hotkeyAction(), 'show');
  assert.equal(hotkeyAction(), trayClickAction(), 'same action, same window');
});

test('the module output carries no token, datadir, or server-start wording', () => {
  const output = JSON.stringify({
    accelerator: HOTKEY_ACCELERATOR,
    action: hotkeyAction(),
  }).toLowerCase();
  for (const forbidden of ['token', 'datadir', 'data_dir', 'server', 'spawn', 'listen']) {
    assert.ok(!output.includes(forbidden), `output must not contain "${forbidden}"`);
  }
});
