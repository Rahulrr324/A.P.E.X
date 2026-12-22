// apex_desktop main process — the only process with Node and Electron privileges.
// Step 1 (ADR_DESKTOP_SHELL.md): open one hardened window on the loopback UI URL.
// Step 3: add the tray — icon, tooltip, and exactly two menu items (src/tray-policy.js).
// Step 4: register one global hotkey that shows that same window (src/hotkey-policy.js).
// Step 5: autostart as an owner checkbox in the tray menu (src/autostart-policy.js).
//
// This file deliberately does NOT: start a server, read dataDir, handle any token, show an
// overlay, add shell chrome beyond the tray menu, or pass any flag beyond what the
// policies below require.

import { app, BrowserWindow, Menu, Tray, globalShortcut, nativeImage } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveUiUrl } from './src/ui-url.js';
import { resolveWindowSize } from './src/window-config.js';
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

const uiUrl = uiUrlOrExit();

// The one tray instance (Step 3), destroyed on quit below.
let tray = null;

if (uiUrl !== null) {
  app.whenReady().then(() => {
    const size = resolveWindowSize(); // no override: the default is the measured 1600x900
    const win = new BrowserWindow({
      width: size.width,
      height: size.height,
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

    // Step 3: the tray — icon and tooltip from the pure policy, a context menu with
    // exactly two items, and a plain click that does what "Open APEX" does. It shows the
    // window that already exists; it starts nothing and holds nothing.
    const showWindow = () => {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    };

    // Step 5: autostart is a login-item setting only — OFF unless the OS reports it on,
    // and changed only by the owner's checkbox below. The shell starts no server, holds
    // no token, reads no dataDir.
    const autostartOn = app.getLoginItemSettings().openAtLogin === true;

    tray = new Tray(nativeImage.createFromDataURL(TRAY_ICON_DATA_URL));
    tray.setToolTip(TRAY_TOOLTIP);
    // The menu comes from the pure template, with the autostart checkbox set to what the
    // OS reports right now (the template's placeholder is OFF).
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

// Single-window shell: when the window closes, the process ends. No daemon — starting at
// login is the owner's Step 5 toggle, off by default.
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
