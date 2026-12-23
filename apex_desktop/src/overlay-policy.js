// Overlay policy for the apex_desktop shell. Pure Node, no Electron import, so `node --test`
// can run this module without the runtime; main.js is the only code that turns these values
// into a real BrowserWindow.
//
// Step 6 (ADR_DESKTOP_SHELL.md): the overlay is a second view of the same loopback UI URL.
// The shell adds no HTML, no renderer code, no token, no dataDir, no server start — one
// more hardened window on the URL apex_app already serves, opened only by the owner from
// the tray and never at startup.

// Tray label and action for the overlay checkbox.
export const OVERLAY_LABEL = 'Show overlay';
export const OVERLAY_ACTION = 'toggle-overlay';

// The overlay window's exact size, frozen like everything else here.
export const OVERLAY_SIZE = Object.freeze({ width: 420, height: 160 });

// Exactly these eight keys and values: a frameless, always-on-top, hidden-until-shown
// utility window. main.js may only add webPreferences beside this object — no position,
// no click-through, no capture, nothing else.
export function overlayWindowOptions() {
  return Object.freeze({
    width: 420,
    height: 160,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    show: false,
    hasShadow: false,
  });
}

// The tray checkbox: checked only for a literal `true`; anything else — including no
// argument at all — starts OFF (Step 6 default: the overlay is never shown on its own).
export function overlayMenuItem(shown) {
  return Object.freeze({
    label: OVERLAY_LABEL,
    type: 'checkbox',
    checked: shown === true,
    action: OVERLAY_ACTION,
  });
}
