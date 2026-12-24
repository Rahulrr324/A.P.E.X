#!/usr/bin/env node
// apex_desktop/smoke/smoke.mjs — one bounded end-to-end smoke of the desktop shell.
//
// Not part of `npm test`. Run from the repo root:
//     node apex_desktop/smoke/smoke.mjs
//
// Sequence, each step printed as `[smoke] …`:
//   1. temp APEX data dir (isolated, capture off, kernel-picked UI port)
//   2. start the existing loopback server:  node bin/apex-serve.js  (cwd apex_app)
//   3. read its `Open: http://127.0.0.1:<port>/…` line and require 127.0.0.1 (not localhost)
//   4. launch Electron directly via the native binary (`node_modules/electron/dist/electron[.exe]`,
//      never `.cmd`/`.bat` or `shell: true`) with APEX_UI_URL = the printed URL
//   5. fetch the page once from this machine: the server exchanges the URL token for an
//      `apex_ui` cookie (303) and serves the page on that cookie (200) — two round-trips
//      by the server's own design, one confirmation step here
//   6. keep the window open ~5 seconds
//   7. SIGTERM Electron, wait for its exit; SIGTERM the server, wait for its exit
//
// Prints "SMOKE OK" only if every step passed; otherwise exits 1 with a clear message
// and the captured child output. An overall watchdog bounds the whole run.
//
// This script supervises two child processes and one HTTP fetch. It adds no tray, hotkey,
// overlay, autostart, server-start logic, dataDir read, or token handling of its own: the
// server command and the env contract come from apex_app, the launch from package.json.

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { electronSpawnSpec, resolveElectronBinary } from '../src/electron-binary.js';

const HERE = dirname(fileURLToPath(import.meta.url)); // apex_desktop/smoke
const APEX_DESKTOP_DIR = resolve(HERE, '..'); // apex_desktop
const APEX_APP_DIR = resolve(HERE, '..', '..', 'apex_app'); // apex_app
const SERVER_SCRIPT = join(APEX_APP_DIR, 'bin', 'apex-serve.js');

const WINDOW_OPEN_MS = 5_000;
const SERVER_READY_TIMEOUT_MS = 20_000;
const CHILD_EXIT_TIMEOUT_MS = 10_000;
const OVERALL_TIMEOUT_MS = 120_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (msg) => console.log(`[smoke] ${msg}`);
const tail = (text, max = 1_500) => {
  const s = String(text ?? '').trim();
  return s.length <= max ? s : `…${s.slice(-max)}`;
};

let server = null;
let electron = null;
let dataDir = null;
let watchdog = null;

function cleanup() {
  for (const child of [electron, server]) {
    if (child && child.exitCode === null && !child.killed) {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    }
  }
  if (dataDir) {
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* best effort */ }
    dataDir = null;
  }
}

function fatal(message) {
  console.error(`[smoke] FAIL: ${message}`);
  cleanup();
  if (watchdog) clearTimeout(watchdog);
  process.exit(1);
}

function childExitPromise(child) {
  return new Promise((resolveExit) => {
    child.once('exit', (code, signal) => resolveExit({ code, signal }));
    child.once('error', (err) => resolveExit({ code: null, signal: null, spawnError: err }));
  });
}

async function main() {
  watchdog = setTimeout(
    () => fatal(`overall timeout after ${OVERALL_TIMEOUT_MS} ms`),
    OVERALL_TIMEOUT_MS,
  );

  // ---- 1. isolated temp data dir + env contract (from apex_app's own config) ----
  dataDir = mkdtempSync(join(tmpdir(), 'apex-smoke-'));
  step(`data dir: ${dataDir} (APEX_DATA_ISOLATED=1, APEX_EXPERIENCE_CAPTURE=off)`);

  // ---- 2. start the existing loopback server ----
  step(`server: node ${SERVER_SCRIPT} (cwd=${APEX_APP_DIR}, APEX_UI_PORT=0, APEX_UI_HOST=127.0.0.1)`);
  server = spawn(process.execPath, [SERVER_SCRIPT], {
    cwd: APEX_APP_DIR,
    env: {
      ...process.env,
      APEX_DATA_ISOLATED: '1',
      APEX_DATA_DIR: dataDir,
      APEX_UI_PORT: '0',
      APEX_UI_HOST: '127.0.0.1',
      APEX_EXPERIENCE_CAPTURE: 'off',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const serverExit = childExitPromise(server);

  // ---- 3. read the printed "Open: …" line ----
  let serverOutput = '';
  let openLine = null;
  const openSeen = new Promise((resolveOpen, rejectOpen) => {
    let buf = '';
    const handleLine = (line) => {
      if (line.startsWith('Open: ')) {
        openLine = line.slice('Open: '.length).trim();
        resolveOpen(openLine);
      }
    };
    server.stdout.on('data', (chunk) => {
      serverOutput += chunk;
      buf += chunk;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) handleLine(line);
    });
    server.stderr.on('data', (chunk) => { serverOutput += chunk; });
    serverExit.then((exit) => {
      if (!openLine) {
        rejectOpen(
          new Error(
            `server exited before printing "Open:" (code=${exit.code}, signal=${exit.signal})\n` +
            `--- server output ---\n${tail(serverOutput, 3_000)}`,
          ),
        );
      }
    });
  });

  const url = await Promise.race([
    openSeen,
    sleep(SERVER_READY_TIMEOUT_MS).then(() => {
      throw new Error(
        `server never printed "Open:" within ${SERVER_READY_TIMEOUT_MS} ms\n` +
        `--- server output ---\n${tail(serverOutput, 3_000)}`,
      );
    }),
  ]).catch((err) => fatal(err.message));

  step(`open line: Open: ${url}`);
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    fatal(`the Open: line is not a URL: ${url}`);
  }
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
    fatal(`the server must be on http://127.0.0.1 (not localhost or another host), got: ${url}`);
  }
  step('server bound to 127.0.0.1 (not localhost): confirmed');

  // ---- 4. launch Electron with APEX_UI_URL ----
  const electronResolution = resolveElectronBinary({ desktopDir: APEX_DESKTOP_DIR });
  if (!electronResolution.exists) {
    fatal(`electron binary not found at ${electronResolution.executable} — run: cd apex_desktop && npm install`);
  }
  const spec = electronSpawnSpec(electronResolution, ['.'], {
    cwd: APEX_DESKTOP_DIR,
    env: { ...process.env, APEX_UI_URL: url },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  step(`electron: ${spec.command} . (cwd=${APEX_DESKTOP_DIR}, shell=false, APEX_UI_URL=${url})`);
  electron = spawn(spec.command, spec.args, spec.options);
  const electronExit = childExitPromise(electron);
  let electronOut = '';
  electron.stdout.on('data', (c) => { electronOut += c; });
  electron.stderr.on('data', (c) => { electronOut += c; });

  // Catch an immediate launcher failure (missing binary, blocked download, no display)
  // before claiming anything about a window.
  const immediate = await Promise.race([
    electronExit.then((e) => ({ exited: e })),
    sleep(1_500).then(() => null),
  ]);
  if (immediate) {
    const e = immediate.exited;
    fatal(
      `Electron exited during startup (code=${e.code}, signal=${e.signal}` +
      `${e.spawnError ? `, error=${e.spawnError.message}` : ''})\n` +
      `--- electron output ---\n${tail(electronOut)}`,
    );
  }

  // ---- 5. fetch the page once from this machine ----
  step(`fetch: GET ${url} (token exchange, then page on the cookie)`);
  let pageStatus = null;
  let pageBytes = 0;
  let pageType = '';
  try {
    const exchange = await fetch(url, { redirect: 'manual' });
    if (exchange.status === 303 || exchange.status === 302) {
      const location = exchange.headers.get('location') || '/';
      const setCookie = exchange.headers.get('set-cookie') || '';
      const cookie = setCookie.split(';')[0];
      if (!cookie.startsWith('apex_ui=')) {
        fatal(`expected an apex_ui cookie in the token exchange, got: ${setCookie || '(none)'}`);
      }
      const page = await fetch(new URL(location, url), {
        headers: { cookie },
        redirect: 'manual',
      });
      pageStatus = page.status;
      pageType = page.headers.get('content-type') || '';
      pageBytes = (await page.text()).length;
    } else if (exchange.status === 200) {
      pageStatus = 200;
      pageType = exchange.headers.get('content-type') || '';
      pageBytes = (await exchange.text()).length;
    } else {
      fatal(`the page route answered ${exchange.status} for the printed URL`);
    }
  } catch (err) {
    fatal(`fetch failed: ${err?.cause?.code || err?.message || err}`);
  }
  if (pageStatus !== 200 || !pageType.includes('text/html')) {
    fatal(`page route: expected 200 text/html, got ${pageStatus} ${pageType}`);
  }
  step(`page served: HTTP 200 ${pageType} (${pageBytes} bytes)`);

  // ---- 6. keep the window open ~5 seconds ----
  step(`window open for ${WINDOW_OPEN_MS} ms…`);
  const survived = await Promise.race([
    electronExit.then(() => false),
    sleep(WINDOW_OPEN_MS).then(() => true),
  ]);
  if (!survived) {
    const e = await electronExit;
    fatal(
      `Electron exited during the ${WINDOW_OPEN_MS} ms window-open wait ` +
      `(code=${e.code}, signal=${e.signal})\n--- electron output ---\n${tail(electronOut)}`,
    );
  }
  step('window still open after the wait');

  // ---- 7. SIGTERM Electron, then stop the server ----
  step('SIGTERM electron');
  electron.kill('SIGTERM');
  const e = await Promise.race([
    electronExit,
    sleep(CHILD_EXIT_TIMEOUT_MS).then(() => null),
  ]);
  if (!e) {
    fatal(`Electron did not exit within ${CHILD_EXIT_TIMEOUT_MS} ms of SIGTERM (SIGKILL sent)`);
  }
  if (!(e.signal === 'SIGTERM' || e.code === 0)) {
    fatal(
      `Electron's shutdown was not clean (code=${e.code}, signal=${e.signal})\n` +
      `--- electron output ---\n${tail(electronOut)}`,
    );
  }
  step(`electron exited cleanly (code=${e.code}, signal=${e.signal})`);

  step('SIGTERM server');
  server.kill('SIGTERM');
  const s = await Promise.race([
    serverExit,
    sleep(CHILD_EXIT_TIMEOUT_MS).then(() => null),
  ]);
  if (!s) {
    step(`server ignored SIGTERM for ${CHILD_EXIT_TIMEOUT_MS} ms — SIGKILL (cleanup only)`);
    try { server.kill('SIGKILL'); } catch { /* gone */ }
    await serverExit;
    step('server stopped (SIGKILL)');
  } else {
    step(`server stopped (code=${s.code}, signal=${s.signal})`);
  }

  if (watchdog) clearTimeout(watchdog);
  step('all steps passed');
  console.log('SMOKE OK');
}

main().catch((err) => fatal(`unexpected error: ${err?.stack || err}`));
