// Global hotkey policy for the apex_desktop shell. Pure Node, no Electron import, so
// `node --test` runs this module without the runtime; main.js is the only code that
// registers the shortcut with Electron.
//
// Step 4 (ADR_DESKTOP_SHELL.md): one hotkey, one action — show the window that already
// exists. The hotkey starts nothing, holds no token, reads no dataDir.

// The accelerator Electron registers: a modifier chord plus a key.
export const HOTKEY_ACCELERATOR = 'CommandOrControl+Shift+Space';

// What pressing the hotkey does: the same 'show' action the tray click uses — the same
// single window, restored, shown and focused. Nothing else is bound to this shortcut.
export function hotkeyAction() {
  return 'show';
}
