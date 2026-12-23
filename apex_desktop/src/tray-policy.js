// Tray policy for the apex_desktop shell. Pure Node, no Electron import, so `node --test`
// can run this module without the runtime; main.js is the only code that turns these values
// into a real Tray.
//
// Step 3 (ADR_DESKTOP_SHELL.md) defined the tray as an icon, a tooltip, and exactly two
// menu items. Step 5 replaced that count with three; Step 6 supersedes it again: the
// template now carries four — "Open APEX" and "Quit APEX" as before, the owner's autostart
// checkbox from autostart-policy.js (OFF unless the OS reports it on), and the owner's
// overlay checkbox from overlay-policy.js (OFF in the template). It still grants nothing:
// no token, no dataDir, no server start, no hotkey. "Open APEX" shows the window that
// already exists; "Quit APEX" ends the process.

import { autostartMenuItem } from './autostart-policy.js';
import { overlayMenuItem } from './overlay-policy.js';

// The tooltip shown on the tray icon.
export const TRAY_TOOLTIP = 'APEX';

// The tray icon as an inline PNG data URL — no binary asset file ships with the package.
// A 16x16 RGBA PNG (dark tile, light diagonal), encoded base64; defined here so the icon
// is reviewable as text next to the policy it belongs to.
export const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAVklEQVR42mNggAJ5/fj/pGAGdEC2AaRqxDAImfP6w38wptgAUgzB8AKphmANA1IMwRmIxBqCNxaIMYRgNBIyhKh0gM8QohMSLkNISokUG0DVPEG13AgA1h3OPBJVX3IAAAAASUVORK5CYII=';

// The context menu, in order. `action` is what main.js dispatches: 'show' brings back the
// existing window, 'quit' ends the app, the autostart checkbox comes from
// autostart-policy (default OFF — Step 5), and the overlay checkbox comes from
// overlay-policy (default OFF — Step 6). The template is frozen so a caller cannot grow
// another item at runtime.
export function trayMenuTemplate() {
  return Object.freeze([
    Object.freeze({ label: 'Open APEX', action: 'show' }),
    Object.freeze({ label: 'Quit APEX', action: 'quit' }),
    autostartMenuItem(false),
    overlayMenuItem(false),
  ]);
}

// What a plain click on the tray icon does: the same as "Open APEX" — show the window.
export function trayClickAction() {
  return 'show';
}
