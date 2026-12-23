// Single-instance policy for the apex_desktop shell. Pure Node, no Electron import, so
// `node --test` can run this module without the runtime; main.js is the only code that
// turns these values into an Electron decision.
//
// Step 7 (ADR_DESKTOP_SHELL.md): the shell asks Electron for the single-instance lock
// before anything else runs. A duplicate launch must show the window that already exists
// and then exit — it never becomes a second shell. This file holds no token, no dataDir,
// starts no server, and the shell runs no daemon.

// What a second launch asks the first one to do: show the main window that is already
// there. Nothing else.
export const SECOND_INSTANCE_ACTION = 'show-main-window';

// The lock decision: only a literal `true` keeps this process running. Everything else —
// false, undefined, 0, 1, 'true', null, … — means quit before the URL gate, before any
// window, tray, hotkey, or autostart read.
export function instanceLockDecision(gotLock) {
  return Object.freeze({ keepRunning: gotLock === true });
}

// What a second-instance event does: show the existing main window only when one truly
// exists (literal true); every other input is 'ignore' — do nothing, create nothing.
export function secondInstanceAction(hasMainWindow) {
  return Object.freeze({
    action: hasMainWindow === true ? SECOND_INSTANCE_ACTION : 'ignore',
  });
}
