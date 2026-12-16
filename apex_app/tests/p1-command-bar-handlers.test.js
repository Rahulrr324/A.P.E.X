// PRIORITY 1 — Deterministic command bar parser and real handler tests.
// Note: Clock-driven reminder scheduling and ack timing tests below use an injected clock
// and are explicitly labeled SIMULATED.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ACK_TARGET_MS,
  createCommandBarService,
  parseCommandBarIntent,
} from '../src/language/command-bar.js';
import { GuardedInputService } from '../src/capabilities/guarded-input.js';

test('P1-PARSER: supported, ambiguous, and unsupported intents are classified deterministically', () => {
  const fixedNow = () => Date.UTC(2026, 11, 11, 10, 0, 0);

  const cpu = parseCommandBarIntent('What is using my CPU?', { now: fixedNow });
  assert.equal(cpu.kind, 'supported');
  assert.equal(cpu.intent, 'cpu.top_process');

  const rem = parseCommandBarIntent('Remind me in 2 minutes to stretch', { now: fixedNow });
  assert.equal(rem.kind, 'supported');
  assert.equal(rem.intent, 'reminder.schedule');
  assert.equal(rem.slots.delayMs, 120_000);
  assert.equal(rem.slots.message, 'stretch');

  const changes = parseCommandBarIntent('What changed since this morning?', { now: fixedNow });
  assert.equal(changes.kind, 'supported');
  assert.equal(changes.intent, 'changes.since_baseline');

  const typeIntent = parseCommandBarIntent('Type this in Notepad: hello', { now: fixedNow });
  assert.equal(typeIntent.kind, 'supported');
  assert.equal(typeIntent.intent, 'input.type_into_app');
  assert.equal(typeIntent.slots.appName, 'Notepad');
  assert.equal(typeIntent.slots.text, 'hello');

  const ambigRem = parseCommandBarIntent('Remind me later', { now: fixedNow });
  assert.equal(ambigRem.kind, 'ambiguous');
  assert.match(ambigRem.clarification, /Remind me in 2 minutes/);

  const ambigType = parseCommandBarIntent('Type this: hello', { now: fixedNow });
  assert.equal(ambigType.kind, 'ambiguous');

  const unsupported = parseCommandBarIntent('make me a sandwich', { now: fixedNow });
  assert.equal(unsupported.kind, 'unsupported');
  assert.match(unsupported.clarification, /Unsupported command/);
});

test('P1-CPU: real OS process adapter reports top process with source and window; unavailable never fabricates', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p1-cpu-'));
  try {
    // 1. Real OS adapter on this host
    const svc = createCommandBarService({ dataDir: tmp });
    const res = svc.execute('What is using my CPU?');
    if (res.completed) {
      assert.equal(res.status, 'completed');
      assert.ok(Number.isInteger(res.topProcess.pid));
      assert.ok(typeof res.topProcess.name === 'string' && res.topProcess.name.length > 0);
      assert.ok(Number.isFinite(res.topProcess.cpuPct));
      assert.ok(typeof res.source === 'string' && res.source.length > 0);
      assert.ok(Number.isFinite(res.windowMs) && res.windowMs >= 0);
    } else {
      assert.equal(res.status, 'unavailable');
    }

    // 2. Unavailable platform adapter must say unavailable — never invent a process or percentage
    const unavailSvc = createCommandBarService({
      dataDir: tmp,
      processInspector: { processTelemetry: () => ({ verified: false, platform: 'unknown', topProcesses: [] }) },
    });
    const unavail = unavailSvc.execute('What is using my CPU?');
    assert.equal(unavail.ok, false);
    assert.equal(unavail.completed, false);
    assert.equal(unavail.status, 'unavailable');
    assert.match(unavail.message, /unavailable/i);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P1-REMINDER [SIMULATED CLOCK]: schedules persistent reminder, delivers toast once when due, prevents duplicates across restart', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p1-rem-'));
  try {
    let clockMs = Date.UTC(2026, 11, 11, 10, 0, 0);
    const toasts = [];
    const svc1 = createCommandBarService({
      dataDir: tmp,
      now: () => clockMs,
      toastDeliver: (payload) => { toasts.push(payload); return { delivered: true }; },
    });

    const sched = svc1.execute('Remind me in 2 minutes to stretch');
    assert.equal(sched.ok, true);
    assert.equal(sched.status, 'scheduled');
    assert.equal(sched.reminder.message, 'stretch');

    // Not due yet at +60s
    clockMs += 60_000;
    assert.equal((await svc1.tickReminders()).length, 0);
    assert.equal(toasts.length, 0);

    // Simulate daemon/app restart by constructing a fresh service on the same dataDir
    const svc2 = createCommandBarService({
      dataDir: tmp,
      now: () => clockMs,
      toastDeliver: (payload) => { toasts.push(payload); return { delivered: true }; },
    });

    // Advance to +120s (due)
    clockMs += 60_000;
    const delivered = await svc2.tickReminders();
    assert.equal(delivered.length, 1);
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].body, 'stretch');

    // Second tick must NOT deliver a duplicate
    clockMs += 10_000;
    assert.equal((await svc2.tickReminders()).length, 0);
    assert.equal(toasts.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P1-CHANGES: reports timestamped changes with baseline timestamp and timezone; missing baseline is unavailable', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p1-chg-'));
  try {
    const svc = createCommandBarService({ dataDir: tmp, changeSource: (since) => svc.baselines.changesSince(new Date(since).toISOString()) });

    // No baseline yet -> unavailable, never fabricated
    const missing = svc.execute('What changed since this morning?');
    assert.equal(missing.ok, false);
    assert.equal(missing.status, 'unavailable');
    assert.match(missing.message, /No valid morning baseline/);

    // Record baseline and actual changes
    svc.baselines.recordBaseline({ recordedAt: '2026-12-11T08:00:00.000Z', timezone: 'UTC' });
    svc.baselines.recordChange({ at: '2026-12-11T07:30:00.000Z', summary: 'before baseline' });
    svc.baselines.recordChange({ at: '2026-12-11T09:15:00.000Z', summary: 'updated config' });

    const res = svc.execute('What changed since this morning?');
    assert.equal(res.ok, true);
    assert.equal(res.completed, true);
    assert.equal(res.baselineTimestamp, '2026-12-11T08:00:00.000Z');
    assert.equal(res.timezone, 'UTC');
    assert.equal(res.changes.length, 1);
    assert.equal(res.changes[0].summary, 'updated config');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P1-NOOP-AND-ACK [SIMULATED CLOCK]: unsupported never creates mission or claims Run completed; ack is non-final within 150ms', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p1-ack-'));
  try {
    const guarded = new GuardedInputService({
      dataDir: tmp,
      probeSurface: () => ({
        trusted: true,
        passwordDetectionTrusted: true,
        isSecureDesktop: false,
        isUacPrompt: false,
        isPasswordField: false,
        focusedApp: 'notepad.exe',
        focusedPid: 4242,
        windowId: 'test-window',
      }),
      sendInput: () => ({ ok: true, eventsSent: 10 }),
    });
    const svc = createCommandBarService({ dataDir: tmp, guardedInput: guarded });

    // Unsupported request
    let seenAck = null;
    const { ack, result } = svc.executeWithAck('do something arbitrary', { onAck: (a) => { seenAck = a; } });
    assert.ok(seenAck !== null);
    assert.equal(ack.final, false);
    assert.equal(ack.status, 'pending');
    assert.ok(ack.ackMs <= ACK_TARGET_MS);
    assert.equal(result.completed, false);
    assert.equal(result.missionCreated, false);
    assert.ok(!/Run completed/i.test(result.message));

    // Guarded typing refused before arming
    const refused = svc.execute('Type this in Notepad: hello');
    assert.equal(refused.completed, false);
    assert.equal(refused.status, 'refused');

    // A standalone arm is not owner approval; type-into-app remains disabled at the ECP boundary.
    const armed = guarded.arm({ appName: 'notepad.exe', pid: 4242, windowId: 'test-window', ttlMs: 30_000 });
    assert.equal(armed.code, 'ECP_OWNER_APPROVAL_UNAVAILABLE');
    const typed = svc.execute('Type this in Notepad: hello');
    assert.equal(typed.completed, false);
    assert.equal(typed.status, 'refused');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
