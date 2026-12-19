// PRIORITY 3, 4, 5, 6 — Opt-in daemon, persistent proactive pushes, /scene & identity, /desk readiness.
// Note: Clock-accelerated rate-limit tests below use an injected clock and are labeled SIMULATED.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createOptInDaemonController,
  PersistentPushGovernor,
} from '../src/daemon/opt-in-governor.js';
import { runDaemonCommand } from '../src/daemon/cli.js';
import { clearDaemonState, isAlive, readDaemonState, writeDaemonState } from '../src/daemon/daemon.js';
import { IDENTITIES, identitySignalsFrom, resolveIdentity, resolveIdentityWithSignals, SCENE_CSS } from '../src/ui/scene.js';
import { DESK_CSS } from '../src/ui/desk.js';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('P3-DAEMON-OPTIN: defaults to opted out, persists opt-in/opt-out across restarts, idempotent start/stop', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p3-optin-'));
  try {
    let starts = 0;
    let stops = 0;
    const d1 = createOptInDaemonController({ dataDir: tmp, onStart: () => { starts += 1; }, onStop: () => { stops += 1; } });

    // Default off — no hidden auto-enablement
    assert.equal(d1.status().optedIn, false);
    const blocked = d1.start();
    assert.equal(blocked.ok, false);
    assert.equal(blocked.code, 'NOT_OPTED_IN');
    assert.equal(starts, 0);

    // Explicit opt-in + idempotent start
    assert.equal(d1.optIn().optedIn, true);
    assert.equal(d1.start().code, 'STARTED');
    assert.equal(d1.start().code, 'ALREADY_RUNNING');
    assert.equal(starts, 1);

    // Restart controller on same dataDir — opt-in persisted
    const d2 = createOptInDaemonController({ dataDir: tmp });
    assert.equal(d2.status().optedIn, true);
    assert.equal(d2.start().code, 'STARTED');
    assert.equal(d2.stop().code, 'STOPPED');
    assert.equal(d2.stop().code, 'ALREADY_STOPPED');

    // Opt-out stops running daemon and persists
    d2.start();
    d2.optOut();
    assert.equal(d2.status().optedIn, false);
    assert.equal(d2.status().running, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P3-DAEMON-CLI-INTEGRATION: real daemon command surface requires explicit persistent opt-in and opt-out', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p3-daemon-cli-'));
  try {
    const output = [];
    const errors = [];
    const parseFlags = (args) => {
      const flags = {};
      const rest = [];
      for (let i = 0; i < args.length; i += 1) {
        if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[++i];
        else rest.push(args[i]);
      }
      return { flags, rest };
    };
    const rejectUnexpected = (rest) => { if (rest.length) throw new Error(`unexpected ${rest.join(' ')}`); };
    const call = (args) => runDaemonCommand({ app: { dataDir: tmp }, args, out: (x) => output.push(x), err: (x) => errors.push(x), parseFlags, rejectUnexpected });

    assert.equal(await call(['start']), 1);
    assert.match(errors.at(-1), /explicit `daemon opt-in` is required/);
    assert.equal(await call(['opt-in']), 0);
    assert.equal(await call(['opt-in']), 0); // idempotent persistence
    const persisted = JSON.parse(fs.readFileSync(path.join(tmp, 'daemon-opt-in.json'), 'utf8'));
    assert.equal(persisted.optedIn, true);
    assert.equal(await call(['opt-out']), 0);
    assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'daemon-opt-in.json'), 'utf8')).optedIn, false);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('P3-DAEMON-REAL-LIFECYCLE: concurrent CLI starts converge on one real daemon; real host signals are observed; stop leaves no live PID', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p3-daemon-real-'));
  const output = [];
  const errors = [];
  const parseFlags = (args) => {
    const flags = {};
    const rest = [];
    for (let i = 0; i < args.length; i += 1) {
      if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[++i];
      else rest.push(args[i]);
    }
    return { flags, rest };
  };
  const rejectUnexpected = (rest) => { if (rest.length) throw new Error(`unexpected ${rest.join(' ')}`); };
  const call = (args) => runDaemonCommand({
    app: { dataDir: tmp }, args,
    out: (line) => output.push(line), err: (line) => errors.push(line), parseFlags, rejectUnexpected,
  });
  let daemonPid = null;
  try {
    assert.equal(await call(['opt-in']), 0);
    const starts = await Promise.all([call(['start']), call(['start'])]);
    assert.deepEqual(starts, [0, 0], `both concurrent CLI callers should converge: ${errors.join(' | ')}`);
    const running = readDaemonState(tmp);
    assert.equal(running.running, true);
    daemonPid = running.pid;

    const observationFile = path.join(tmp, 'perception', 'observations.jsonl');
    const deadline = Date.now() + 5_000;
    while (!fs.existsSync(observationFile) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.equal(fs.existsSync(observationFile), true, 'daemon performed its real host-sensor observation cycle');
    const observations = fs.readFileSync(observationFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    assert.ok(observations.length > 0);
    assert.ok(observations.every((entry) => entry.source === 'host-workspace-sensor'),
      'signal boundary is the actual host/workspace sensor; no fixture signal or push count is asserted');

    assert.equal(await call(['stop', '--timeout', '3000']), 0);
    assert.equal(readDaemonState(tmp).running, false);
    assert.equal(isAlive(daemonPid), false, 'the stopped daemon PID must not remain alive to emit later pushes');
    assert.ok(output.some((line) => /daemon stopped \(pid /.test(line)));
  } finally {
    if (daemonPid && isAlive(daemonPid)) {
      await call(['stop', '--timeout', '1000']);
      if (isAlive(daemonPid) && process.platform !== 'win32') {
        try { process.kill(daemonPid, 'SIGKILL'); } catch { /* already gone */ }
      }
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P3-DAEMON-OPTOUT-TIMEOUT: timeout remains observable and opted-out state blocks future cycles', { skip: process.platform === 'win32' }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p3-stop-timeout-'));
  const child = spawn(process.execPath, ['-e', "const fs = require('node:fs'); process.on('SIGTERM', () => { const pref = JSON.parse(fs.readFileSync(process.env.PREF, 'utf8')); process.stdout.write(pref.optedIn === false ? 'opted-out-first\\n' : 'still-enabled\\n'); }); process.stdout.write('ready\\n'); setInterval(() => {}, 1000);"], {
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, PREF: path.join(tmp, 'daemon-opt-in.json') },
  });
  const output = [];
  const errors = [];
  const parseFlags = (args) => {
    const flags = {};
    const rest = [];
    for (let i = 0; i < args.length; i += 1) {
      if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[++i];
      else rest.push(args[i]);
    }
    return { flags, rest };
  };
  const rejectUnexpected = (rest) => { if (rest.length) throw new Error(`unexpected ${rest.join(' ')}`); };
  const call = (args) => runDaemonCommand({
    app: { dataDir: tmp }, args,
    out: (line) => output.push(line), err: (line) => errors.push(line), parseFlags, rejectUnexpected,
  });
  let childOutput = '';
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('signal-boundary helper did not become ready')), 2_000);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        childOutput += chunk;
        if (childOutput.includes('ready')) { clearTimeout(timer); resolve(); }
      });
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
    });
    await call(['opt-in']);
    writeDaemonState(tmp, { pid: child.pid, port: 0, url: null });
    const result = await call(['opt-out', '--timeout', '100']);
    assert.equal(result, 1);
    assert.match(childOutput, /opted-out-first/,
      'the real SIGTERM recipient must observe opt-out persistence before shutdown is requested');
    assert.match(errors.at(-1), /opted out, but shutdown is unverified/);
    assert.equal(readDaemonState(tmp).running, true, 'timeout must not clear a live daemon PID');
    assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'daemon-opt-in.json'), 'utf8')).optedIn, false,
      'opt-out is persisted before reporting the live-process shutdown failure');
    assert.doesNotMatch(output.join('\n'), /daemon (?:stopped and )?opted out(?!,)/,
      'do not print an unqualified successful opt-out acknowledgement');
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), new Promise((resolve) => setTimeout(resolve, 1_000))]);
    clearDaemonState(tmp);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P3-PUSH-RATE-LIMIT [SIMULATED CLOCK]: enforces hard max 3/hour across daemon restarts, deduplicates, and audits reasons', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p3-push-'));
  try {
    let clockMs = Date.UTC(2026, 11, 11, 10, 0, 0);
    const g1 = new PersistentPushGovernor({ dataDir: tmp, now: () => clockMs });

    // 1st push admitted
    assert.equal(g1.evaluate({ watch: 'cpu', signature: 'sig-1' }).admitted, true);
    // Duplicate signature suppressed
    const dup = g1.evaluate({ watch: 'cpu', signature: 'sig-1' });
    assert.equal(dup.admitted, false);

    // 2nd and 3rd pushes admitted
    clockMs += 5 * 60_000;
    assert.equal(g1.evaluate({ watch: 'disk', signature: 'sig-2' }).admitted, true);
    clockMs += 5 * 60_000;
    assert.equal(g1.evaluate({ watch: 'mem', signature: 'sig-3' }).admitted, true);

    // Simulate daemon restart — new governor instance on same dataDir
    const g2 = new PersistentPushGovernor({ dataDir: tmp, now: () => clockMs });
    // 4th push in rolling hour MUST be refused across restart
    const fourth = g2.evaluate({ watch: 'net', signature: 'sig-4' });
    assert.equal(fourth.admitted, false);

    // Advance past 1 hour from 1st push -> budget frees up
    clockMs += 55 * 60_000;
    const afterWindow = g2.evaluate({ watch: 'net', signature: 'sig-5' });
    assert.equal(afterWindow.admitted, true);
    // Critical category is not an escape hatch: it too is suppressed while the rolling budget is full.
    const critical = g2.evaluate({ watch: 'safety', signature: 'sig-critical', critical: true });
    assert.equal(critical.admitted, false);

    const disabled = new PersistentPushGovernor({ dataDir: tmp, now: () => clockMs, enabled: false });
    assert.equal(disabled.evaluate({ watch: 'safety', signature: 'sig-disabled-critical', critical: true }).admitted, false);

    // Audit file records emitted/suppressed reasons
    const auditLines = fs.readFileSync(path.join(tmp, 'push-governor-audit.jsonl'), 'utf8').trim().split('\n');
    assert.ok(auditLines.length >= 5);
    const parsed = auditLines.map((l) => JSON.parse(l));
    assert.ok(parsed.every((e) => typeof e.reason === 'string' && typeof e.admitted === 'boolean'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P5-IDENTITY-MAPPINGS: client runtime presentationMode cannot select persona; incident is separate status', () => {
  // The server snapshot does not publish runtime.presentationMode. Even if an older/client-shaped state
  // object supplies one, identitySignalsFrom deliberately ignores it; persona selection remains in the
  // server resolver's actual state/lockdown signals rather than an unused client preference input.
  const unsupportedModes = ['classic', 'tactical', 'overwatch', 'synthesis', 'quiet'];
  for (const mode of unsupportedModes) {
    const signals = identitySignalsFrom({ state: { runtime: { presentationMode: mode } } });
    assert.equal(Object.hasOwn(signals, 'runtimeMode'), false);
    assert.equal(resolveIdentityWithSignals({ signals }).id, null);
  }
  const missingSignals = identitySignalsFrom({ state: {} });
  assert.equal(Object.hasOwn(missingSignals, 'runtimeMode'), false);
  assert.equal(resolveIdentityWithSignals({ signals: missingSignals }).id, null);
  const incidentOnly = resolveIdentity({ incident: true });
  assert.equal(incidentOnly.id, 'engaged');
  assert.equal(IDENTITIES.find((entry) => entry.id === incidentOnly.id).persona, null);
  assert.equal(incidentOnly.statusMode, 'ENGAGED');
  const combined = resolveIdentity({ lockdown: true, incident: true });
  assert.equal(combined.id, 'overwatch');
  assert.equal(combined.statusMode, 'ENGAGED');
});

test('P4-P5-P6: /scene measured-label fixed, identity preserves EDITH+ENGAGED with no Her, /desk remains provisional with palette', () => {
  // P4: measurednow label fixed with separator
  assert.match(SCENE_CSS, /\.module-stamp::before\s*\{\s*content:\s*attr\(data-tier\)\s*" · ";\s*\}/);

  // P5: no "Her" anywhere in scene.js or desk.js
  const sceneSrc = fs.readFileSync(path.join(APP_ROOT, 'src', 'ui', 'scene.js'), 'utf8');
  const deskSrc = fs.readFileSync(path.join(APP_ROOT, 'src', 'ui', 'desk.js'), 'utf8');
  assert.doesNotMatch(sceneSrc, /['"]Her['"]/);
  assert.doesNotMatch(deskSrc, /['"]Her['"]/);

  // P5: EDITH (overwatch) + ENGAGED combined state when lockdown + critical incident are both active
  const combined = resolveIdentity({
    lockdown: true,
    incident: true,
    standingOrderRunning: false,
  });
  assert.equal(combined.id, 'overwatch');
  assert.equal(combined.statusMode, 'ENGAGED');

  // P6: /desk remains explicitly provisional and uses exact palette
  assert.match(deskSrc, /data-provisional="true"/);
  assert.match(deskSrc, /PROVISIONAL/);
  assert.match(DESK_CSS, /#05080F/i);
  assert.match(DESK_CSS, /#00E5FF/i);
});
