#!/usr/bin/env node
// apex_desktop/smoke/instance-smoke.mjs — verify the single-instance lock (Step 7) in
// the real Electron runtime: a second launch must exit with code 0 without opening a
// second window, and the first instance must stay alive.
//
// Not part of `npm test`. Run from the repo root:
//     node apex_desktop/smoke/instance-smoke.mjs
//
// Sequence, each step printed as `[instance] …`:
//   1. temp APEX data dir (isolated, capture off, kernel-picked UI port)
//   2. start the existing loopback server:  node bin/apex-serve.js  (cwd apex_app)
//   3. read its `Open: http://127.0.0.1:<port>/…` line and require 127.0.0.1
//   4. fetch the page once: token exchange (303) then page (200) — same contract as
//      smoke.mjs
//   5. launch the FIRST shell; after 2 s it must still be running; print its pid
//   6. launch the SECOND shell with the same cwd and env while the first runs; it must
//      exit with code 0 and signal null within 10 s; print the code
//   7. after 1 more second the FIRST shell must still be running (not replaced/killed)
//   8. SIGTERM the first shell (must exit within 10 s), SIGTERM the server, remove the
//      temp data dir
//
// Prints "INSTANCE SMOKE OK" only if every step passed; otherwise exits 1 with
// `[instance] FAIL: <reason>` plus the captured child output, after cleaning up (both
// shells and the server killed, temp data dir removed). An overall watchdog bounds the
// whole run.
//
// Node built-ins only; no new dependency. This script changes nothing about the shell:
// it launches the same binary, with the same cwd and env, as smoke.mjs does. It does
// not touch main.js, smoke.mjs, or the sandbox.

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

const FIRST_LIVE_MS = 2_000;
const SECOND_EXIT_TIMEOUT_MS = 10_000;
const AFTER_SECOND_MS = 1_000;
const SERVER_READY_TIMEOUT_MS = 20_000;
const CHILD_EXIT_TIMEOUT_MS = 10_000;
const OVERALL_TIMEOUT_MS = 120_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (msg) => console.log(`[instance] ${msg}`);
const tail = (text, max = 1_500) => {
  const s = String(text ?? '').trim();
  return s.length <= max ? s : `…${s.slice(-max)}`;
};

let server = null;
let firstShell = null;
let secondShell = null;
let dataDir = null;
let watchdog = null;

function cleanup() {
  for (const child of [secondShell, firstShell, server]) {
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
  console.error(`[instance] FAIL: ${message}`);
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
  dataDir = mkdtempSync(join(tmpdir(), 'apex-instance-smoke-'));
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

  // ---- 4. fetch the page once: token exchange (303) then page (200) ----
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

  // ---- 5. launch the FIRST shell; it must still be running after 2 s ----
  const electronResolution = resolveElectronBinary({ desktopDir: APEX_DESKTOP_DIR });
  if (!electronResolution.exists) {
    fatal(`electron binary not found at ${electronResolution.executable} — run: cd apex_desktop && npm install`);
  }
  const shellEnv = { ...process.env, APEX_UI_URL: url };
  const spawnShell = () => {
    const spec = electronSpawnSpec(electronResolution, ['.'], {
      cwd: APEX_DESKTOP_DIR,
      env: shellEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return spawn(spec.command, spec.args, spec.options);
  };

  step(`first shell: ${electronResolution.executable} . (cwd=${APEX_DESKTOP_DIR}, shell=false, APEX_UI_URL=${url})`);
  firstShell = spawnShell();
  const firstExit = childExitPromise(firstShell);
  let firstOut = '';
  firstShell.stdout.on('data', (c) => { firstOut += c; });
  firstShell.stderr.on('data', (c) => { firstOut += c; });

  await sleep(FIRST_LIVE_MS);
  if (firstShell.exitCode !== null) {
    const e = await firstExit;
    fatal(
      `first shell exited during the ${FIRST_LIVE_MS} ms startup wait ` +
      `(code=${e.code}, signal=${e.signal})\n--- first shell output ---\n${tail(firstOut)}`,
    );
  }
  step(`first shell running, pid ${firstShell.pid}`);

  // ---- 6. launch the SECOND shell; it must exit 0 within 10 s ----
  step(`second shell: ${electronResolution.executable} . (same cwd and env, shell=false)`);
  secondShell = spawnShell();
  const secondExit = childExitPromise(secondShell);
  let secondOut = '';
  secondShell.stdout.on('data', (c) => { secondOut += c; });
  secondShell.stderr.on('data', (c) => { secondOut += c; });

  const secondResult = await Promise.race([
    secondExit,
    sleep(SECOND_EXIT_TIMEOUT_MS).then(() => null),
  ]);
  if (!secondResult) {
    fatal(
      `second shell did not exit within ${SECOND_EXIT_TIMEOUT_MS} ms\n` +
      `--- second shell output ---\n${tail(secondOut)}`,
    );
  }
  if (secondResult.code !== 0 || secondResult.signal !== null) {
    fatal(
      `second shell must exit with code 0 and signal null, got ` +
      `code=${secondResult.code}, signal=${secondResult.signal}` +
      `${secondResult.spawnError ? `, error=${secondResult.spawnError.message}` : ''}\n` +
      `--- second shell output ---\n${tail(secondOut)}`,
    );
  }
  step(`second shell exited code=${secondResult.code} signal=${secondResult.signal}`);

  // ---- 7. the first instance must still be alive after the second launch ----
  await sleep(AFTER_SECOND_MS);
  if (firstShell.exitCode !== null) {
    const e = await firstExit;
    fatal(
      `first shell was replaced or killed by the second launch ` +
      `(code=${e.code}, signal=${e.signal})\n--- first shell output ---\n${tail(firstOut)}`,
    );
  }
  step(`first shell still running after the second launch, pid ${firstShell.pid}`);

  // ---- 8. stop the first shell, then the server; remove the temp dir ----
  step('SIGTERM first shell');
  firstShell.kill('SIGTERM');
  const e = await Promise.race([
    firstExit,
    sleep(CHILD_EXIT_TIMEOUT_MS).then(() => null),
  ]);
  if (!e) {
    fatal(`first shell did not exit within ${CHILD_EXIT_TIMEOUT_MS} ms of SIGTERM`);
  }
  step(`first shell exited (code=${e.code}, signal=${e.signal})`);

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

  if (dataDir) {
    try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* best effort */ }
    dataDir = null;
    step('temp data dir removed');
  }

  if (watchdog) clearTimeout(watchdog);
  step('all steps passed');
  console.log('INSTANCE SMOKE OK');
}

main().catch((err) => fatal(`unexpected error: ${err?.stack || err}`));
