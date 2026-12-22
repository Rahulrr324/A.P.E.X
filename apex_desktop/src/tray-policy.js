// Tray policy for the apex_desktop shell. Pure Node, no Electron import, so `node --test`
// can run this module without the runtime; main.js is the only code that turns these values
// into a real Tray.
//
// Step 3 (ADR_DESKTOP_SHELL.md): the tray is the shell's first surface and its smallest
// one — an icon, a tooltip, and exactly two menu items. It grants nothing: no token, no
// dataDir, no server start, no hotkey, no overlay, no autostart. "Open APEX" shows the
// window that already exists; "Quit APEX" ends the process.

// The tooltip shown on the tray icon.
export const TRAY_TOOLTIP = 'APEX';

// The tray icon as an inline PNG data URL — no binary asset file ships with the package.
// A 16x16 RGBA PNG (dark tile, light diagonal), encoded base64; defined here so the icon
// is reviewable as text next to the policy it belongs to.
export const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAVklEQVR42mNggAJ5/fj/pGAGdEC2AaRqxDAImfP6w38wptgAUgzB8AKphmANA1IMwRmIxBqCNxaIMYRgNBIyhKh0gM8QohMSLkNISokUG0DVPEG13AgA1h3OPBJVX3IAAAAASUVORK5CYII=';

// The context menu, in order, with exactly two items. `action` is what main.js dispatches:
// 'show' brings back the existing window, 'quit' ends the app. The template is frozen so a
// caller cannot grow a third item at runtime.
export function trayMenuTemplate() {
  return Object.freeze([
    Object.freeze({ label: 'Open APEX', action: 'show' }),
    Object.freeze({ label: 'Quit APEX', action: 'quit' }),
  ]);
}

// What a plain click on the tray icon does: the same as "Open APEX" — show the window.
export function trayClickAction() {
  return 'show';
}
