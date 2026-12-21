// apex_desktop main process — the only process with Node and Electron privileges.
// Step 1 (ADR_DESKTOP_SHELL.md): open one hardened window on the loopback UI URL. Nothing else.
//
// This file deliberately does NOT: start a server, read dataDir, handle any token, add a
// tray, register a global hotkey, show an overlay, register for autostart, add shell chrome,
// or pass any flag beyond what the policies below require.

import { app, BrowserWindow } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveUiUrl } from './src/ui-url.js';
import { resolveWindowSize } from './src/window-config.js';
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

    // The shell's single job: show the UI apex_app already serves. It does not start that
    // server, and it does not retry — a load failure ends the shell with a clear error.
    win.loadURL(uiUrl).catch((error) => {
      fail(`failed to load ${uiUrl}: ${error?.message ?? error}`);
    });
  });
}

// Single-window shell: when the window closes, the process ends. No daemon, no autostart.
app.on('window-all-closed', () => app.quit());
