import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TRAY_TOOLTIP,
  TRAY_ICON_DATA_URL,
  trayMenuTemplate,
  trayClickAction,
} from '../src/tray-policy.js';

test('the menu has exactly four items, in order, with the required labels and actions', () => {
  const menu = trayMenuTemplate();
  assert.equal(menu.length, 4, `exactly four items, got ${menu.length}`);
  assert.deepEqual(
    menu.map((item) => ({ label: item.label, action: item.action })),
    [
      { label: 'Open APEX', action: 'show' },
      { label: 'Quit APEX', action: 'quit' },
      { label: 'Start APEX at login', action: 'toggle-autostart' },
      { label: 'Show overlay', action: 'toggle-overlay' },
    ],
  );
  // Step 5's autostart checkbox and Step 6's overlay checkbox: both OFF in the template.
  assert.equal(menu[2].type, 'checkbox');
  assert.equal(menu[2].checked, false, 'autostart starts unchecked');
  assert.equal(menu[3].type, 'checkbox');
  assert.equal(menu[3].checked, false, 'overlay starts unchecked');
});

test('the menu is immutable: no further item can be added at runtime', () => {
  const menu = trayMenuTemplate();
  assert.ok(Object.isFrozen(menu));
  for (const item of menu) assert.ok(Object.isFrozen(item));
  assert.throws(() => {
    menu.push({ label: 'Anything else', action: 'show' });
  }, TypeError);
});

test('the tray tooltip is APEX', () => {
  assert.equal(TRAY_TOOLTIP, 'APEX');
});

test('a tray click does what "Open APEX" does', () => {
  assert.equal(trayClickAction(), 'show');
});

test('the icon is an inline PNG data URL that decodes to a real PNG', () => {
  assert.equal(typeof TRAY_ICON_DATA_URL, 'string');
  assert.ok(
    TRAY_ICON_DATA_URL.startsWith('data:image/png;base64,'),
    'icon must be a data:image/png;base64, URL',
  );
  const bytes = Buffer.from(TRAY_ICON_DATA_URL.slice('data:image/png;base64,'.length), 'base64');
  // PNG signature and IEND trailer: the bytes are a PNG, not just a prefixed string.
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(bytes.subarray(-8, -4).toString('latin1'), 'IEND');
});

test('the module output carries no token, dataDir, or server-start wording', () => {
  const output = JSON.stringify({
    tooltip: TRAY_TOOLTIP,
    icon: TRAY_ICON_DATA_URL,
    menu: trayMenuTemplate(),
    click: trayClickAction(),
  }).toLowerCase();
  for (const forbidden of ['token', 'datadir', 'data_dir', 'server', 'spawn', 'listen']) {
    assert.ok(!output.includes(forbidden), `output must not contain "${forbidden}"`);
  }
});
