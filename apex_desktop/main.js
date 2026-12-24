// apex_desktop main process — the only process with Node and Electron privileges.
// Step 1 (ADR_DESKTOP_SHELL.md): open one hardened window on the loopback UI URL.
// Step 3: add the tray — icon, tooltip, and exactly two menu items (src/tray-policy.js).
// Step 4: register one global hotkey that shows that same window (src/hotkey-policy.js).
// Step 5: autostart as an owner checkbox in the tray menu (src/autostart-policy.js).
// Step 6: the overlay — a second hardened view of the same loopback UI URL
// (src/overlay-policy.js), opened only by the owner's tray checkbox, never at startup.
// Step 7: single-instance lock — a second launch shows this window and exits
// (src/instance-policy.js).
//
// This file deliberately does NOT: start a server, read dataDir, handle any token, add
// shell chrome beyond the tray menu, keep a second shell instance running, or pass any
// flag beyond what the policies below require. Every window — main or overlay — stays on
// the loopback UI URL.

import { app, BrowserWindow, Menu, Tray, globalShortcut, nativeImage } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveUiUrl } from './src/ui-url.js';
import { MIN_WINDOW_SIZE, resolveWindowSize } from './src/window-config.js';
import {
  TRAY_ICON_DATA_URL,
  TRAY_TOOLTIP,
  trayClickAction,
  trayMenuTemplate,
} from './src/tray-policy.js';
import { HOTKEY_ACCELERATOR, hotkeyAction } from './src/hotkey-policy.js';
import {
  AUTOSTART_ACTION,
  autostartMenuItem,
  autostartSupported,
  loginItemSettings,
} from './src/autostart-policy.js';
import { OVERLAY_ACTION, overlayWindowOptions } from './src/overlay-policy.js';
import {
  SECOND_INSTANCE_ACTION,
  instanceLockDecision,
  secondInstanceAction,
} from './src/instance-policy.js';
import {
  isLoopbackUrl,
  navigationDecision,
  requiredWebPreferences,
  windowOpenDecision,
} from './src/security-policy.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PRELOAD_PATH = join(HERE, 'preload.js');

function fail(message) {
  // Write first, exit in the callback: the reason must be readable on stderr, not truncated
  // by an immediate exit. Exit code 1, before any window exists.
  process.stderr.write(`apex_desktop: ${message}\n`, () => app.exit(1));
}

// The entry gate: the URL must exist (env or --url) and must be the loopback UI URL.
// Returns the URL, or null after reporting a clear error.
function uiUrlOrExit() {
  const resolution = resolveUiUrl(process.argv, process.env);
  if (!resolution.ok) {
    fail(resolution.error);
    return null;
  }
  // The policy function itself is the gate — parsing may hand us any string.
  if (!isLoopbackUrl(resolution.url)) {
    fail(`the UI URL must be http:// on 127.0.0.1 or ::1, not "${resolution.url}"`);
    return null;
  }
  return resolution.url;
}

// Step 7: the single-instance lock comes first — before the URL gate, before any window,
// tray, hotkey, or autostart read. A duplicate launch (with any arguments) hands focus to
// the first instance and quits here without running anything else in this process.
const lock = instanceLockDecision(app.requestSingleInstanceLock());

if (!lock.keepRunning) {
  // Nothing else runs in this process: no URL check, no window, no tray, no hotkey, no
  // autostart read, no console.error, no app.exit(1). app.quit() ends the duplicate with
  // exit code 0 — Electron has already asked the first instance to show its window.
  app.quit();
}

// The URL gate runs only for the instance that keeps the lock; a duplicate gets null, so
// the whenReady block below is never reached in that process.
const uiUrl = lock.keepRunning ? uiUrlOrExit() : null;

// The one tray instance (Step 3), destroyed on quit below.
let tray = null;
// The owner's overlay window (Step 6): created on demand from the tray checkbox, never at
// startup, destroyed with the main window. `overlayCheckbox` is the live MenuItem whose
// checked state must return to OFF if the overlay fails to load.
let overlayWin = null;
let overlayCheckbox = null;

if (uiUrl !== null) {
  app.whenReady().then(() => {
    const size = resolveWindowSize(); // no override: the default is the measured 1536x864
    const win = new BrowserWindow({
      width: size.width,
      height: size.height,
      minWidth: MIN_WINDOW_SIZE.minWidth,
      minHeight: MIN_WINDOW_SIZE.minHeight,
      webPreferences: {
        // Exactly the required policy — contextIsolation, nodeIntegration, sandbox — plus
        // the preload path. No other webPreferences overrides.
        ...requiredWebPreferences(),
        preload: PRELOAD_PATH,
      },
    });

    // Every new window is denied, for every URL.
    win.webContents.setWindowOpenHandler(() => windowOpenDecision());

    // Navigation is allowed only where the policy allows it: the loopback UI URL.
    win.webContents.on('will-navigate', (event, url) => {
      if (navigationDecision(url).action === 'deny') event.preventDefault();
    });

    // Step 3: the tray — icon and tooltip from the pure policy, a context menu built
    // from the frozen four-item template, and a plain click that does what "Open APEX"
    // does. It shows the window that already exists; it starts nothing and holds nothing.
    const showWindow = () => {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    };

    // Step 7: a second launch reaches this instance as a 'second-instance' event. Show
    // the main window only if it still exists (and is not destroyed); any other case
    // does nothing. It must never create a window, touch the overlay, re-register the
    // hotkey, or re-read autostart — and it must never throw.
    app.on('second-instance', () => {
      const hasMainWindow = !win.isDestroyed();
      const decision = secondInstanceAction(hasMainWindow);
      if (decision.action === SECOND_INSTANCE_ACTION) showWindow();
    });

    // Step 5: autostart is a login-item setting only — OFF unless the OS reports it on,
    // and changed only by the owner's checkbox below. The shell starts no server, holds
    // no token, reads no dataDir.
    const autostartOn = app.getLoginItemSettings().openAtLogin === true;

    // Step 6: the overlay is a second view of the same loopback URL — same hardened
    // webPreferences, same two window guards, no HTML of its own. It is never created at
    // startup, and a failed load never exits the app: one stderr line, the overlay goes
    // away, the checkbox goes back to OFF.
    const toggleOverlay = (show) => {
      if (!show) {
        if (overlayWin) {
          overlayWin.destroy();
          overlayWin = null;
        }
        return;
      }
      if (overlayWin) {
        overlayWin.show();
        return;
      }
      overlayWin = new BrowserWindow({
        ...overlayWindowOptions(),
        webPreferences: {
          ...requiredWebPreferences(),
          preload: PRELOAD_PATH,
        },
      });
      // The same two guards as the main window: every new window is denied, and
      // navigation is allowed only where the policy allows it.
      overlayWin.webContents.setWindowOpenHandler(() => windowOpenDecision());
      overlayWin.webContents.on('will-navigate', (event, url) => {
        if (navigationDecision(url).action === 'deny') event.preventDefault();
      });
      // If the overlay goes away some other way (e.g. Alt+F4), the next toggle must see
      // null rather than a destroyed window.
      overlayWin.on('closed', () => {
        overlayWin = null;
      });
      const overlay = overlayWin;
      overlay
        .loadURL(uiUrl)
        .then(() => {
          // Show only if this is still the live overlay — the owner may have unchecked
          // the box while the load was in flight.
          if (overlayWin === overlay) overlay.show();
        })
        .catch((error) => {
          if (overlayWin !== overlay) return; // already closed: nothing left to reset
          console.error(`apex_desktop: overlay failed to load ${uiUrl}: ${error?.message ?? error}`);
          overlayWin = null;
          overlay.destroy();
          if (overlayCheckbox) overlayCheckbox.checked = false;
        });
    };

    // Once the main window is gone the shell is ending: take the overlay with it, so
    // window-all-closed still quits the app.
    win.on('closed', () => {
      if (overlayWin) {
        overlayWin.destroy();
        overlayWin = null;
      }
    });

    tray = new Tray(nativeImage.createFromDataURL(TRAY_ICON_DATA_URL));
    tray.setToolTip(TRAY_TOOLTIP);
    // The menu comes from the pure template, with the autostart checkbox set to what the
    // OS reports right now (both template placeholders are OFF — the overlay checkbox
    // stays the owner's choice).
    const menuItems = trayMenuTemplate().map((item) =>
      item.action === AUTOSTART_ACTION ? autostartMenuItem(autostartOn) : item,
    );
    tray.setContextMenu(
      Menu.buildFromTemplate(
        menuItems.map((item) => ({
          label: item.label,
          ...(item.type === 'checkbox' ? { type: 'checkbox', checked: item.checked } : {}),
          click: (menuItem) => {
            if (item.action === 'show') showWindow();
            else if (item.action === 'quit') app.quit();
            else if (item.action === AUTOSTART_ACTION) {
              if (!autostartSupported(process.platform)) {
                // One line, no set, no throw, no retry: the setting did not change, so
                // put the checkbox back where the setting still is.
                console.error(`apex_desktop: autostart is not supported on ${process.platform}; the setting was not changed`);
                menuItem.checked = autostartOn;
                return;
              }
              // The new state comes from the MenuItem's own checkbox, not from a guess.
              app.setLoginItemSettings(loginItemSettings(menuItem.checked));
            } else if (item.action === OVERLAY_ACTION) {
              // The checkbox carries the intent; the overlay opens no other way.
              overlayCheckbox = menuItem;
              toggleOverlay(menuItem.checked);
            }
          },
        })),
      ),
    );
    tray.on('click', () => {
      if (trayClickAction() === 'show') showWindow();
    });

    // Step 4: one global hotkey — same window, same 'show' action as the tray click. If
    // the OS refuses the registration, say so once on stderr: no throw, no retry, and no
    // change to window or tray behavior either way.
    globalShortcut.register(HOTKEY_ACCELERATOR, () => {
      if (hotkeyAction() === 'show') showWindow();
    });
    if (!globalShortcut.isRegistered(HOTKEY_ACCELERATOR)) {
      console.error(`apex_desktop: global hotkey ${HOTKEY_ACCELERATOR} could not be registered`);
    }

    // The shell's single job: show the UI apex_app already serves. It does not start that
    // server, and it does not retry — a load failure ends the shell with a clear error.
    win.loadURL(uiUrl).catch((error) => {
      fail(`failed to load ${uiUrl}: ${error?.message ?? error}`);
    });
  });
}

// Step 7: only the instance that keeps the lock registers these — a duplicate launch
// above called app.quit() and runs nothing else at all.
if (lock.keepRunning) {
  // When the windows are gone the process ends: the main window's closed event destroys
  // any overlay, so window-all-closed still quits. No daemon — starting at login is the
  // owner's Step 5 toggle, off by default.
  app.on('window-all-closed', () => app.quit());

  // The tray lives exactly as long as the process: destroy it on the way out.
  app.on('quit', () => {
    if (tray) {
      tray.destroy();
      tray = null;
    }
  });

  // The hotkey is released before the process goes; nothing outlives the app.
  app.on('will-quit', () => globalShortcut.unregisterAll());
}
