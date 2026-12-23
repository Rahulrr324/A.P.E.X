// Autostart policy for the apex_desktop shell. Pure Node, no Electron import, so
// `node --test` runs this module without the runtime; main.js is the only code that reads
// or writes the OS login-item setting.
//
// Step 5 (ADR_DESKTOP_SHELL.md): autostart is a login-item setting only. The shell starts
// no server, holds no token, reads no dataDir. The owner flips it from the tray checkbox;
// it is OFF unless the OS already reports it on.

// The tray checkbox label.
export const AUTOSTART_LABEL = 'Start APEX at login';

// The action id main.js dispatches for the checkbox item.
export const AUTOSTART_ACTION = 'toggle-autostart';

// The checkbox menu item. `checked` is coerced: only an explicit `true` checks the box,
// so the default is OFF for anything else — a missing value must never enable autostart.
// The object is frozen; the template is built once and cannot grow or flip at runtime.
export function autostartMenuItem(checked) {
  return Object.freeze({
    label: AUTOSTART_LABEL,
    type: 'checkbox',
    checked: checked === true,
    action: AUTOSTART_ACTION,
  });
}

// The exact argument shape for app.setLoginItemSettings: one key, nothing else, so the
// shell can never smuggle an extra setting through this call.
export function loginItemSettings(enabled) {
  return Object.freeze({ openAtLogin: enabled === true });
}

// Electron's login item is a Windows/macOS facility. Elsewhere the toggle is refused
// (main.js logs one line and does not call setLoginItemSettings).
export function autostartSupported(platform) {
  return platform === 'win32' || platform === 'darwin';
}
