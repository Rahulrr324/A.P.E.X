// PRIORITY 2 — Guarded type-into-app capability tests.
// Exercises arming, bounded expiry, audit without typed text, kill switch,
// and fail-closed refusal on password fields, UAC prompts, secure desktop, and focus mismatch.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GuardedInputService } from '../src/capabilities/guarded-input.js';

function makeSafeProbe(overrides = {}) {
  return () => ({
    trusted: true,
    passwordDetectionTrusted: true,
    isSecureDesktop: false,
    isUacPrompt: false,
    isPasswordField: false,
    focusedApp: 'notepad.exe',
    focusedPid: 1001,
    windowId: 'window-1001',
    ...overrides,
  });
}

test('P2-ARM-USE-EXPIRY-AUDIT: arms allowlisted app, confirms send, expires reliably, and never logs typed text', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-arm-'));
  try {
    let clockMs = Date.UTC(2026, 11, 11, 10, 0, 0);
    const sent = [];
    const svc = new GuardedInputService({
      dataDir: tmp,
      now: () => clockMs,
      probeSurface: makeSafeProbe(),
      sendInput: (req) => { sent.push(req); return { ok: true, eventsSent: req.text.length * 2 }; },
    });

    // Non-allowlisted app refused
    const badArm = svc.arm({ appName: 'powershell.exe', ttlMs: 10_000 });
    assert.equal(badArm.ok, false);
    assert.equal(badArm.code, 'APP_NOT_ALLOWLISTED');

    // Allowlisted app armed for 10s
    const armed = svc.arm({ appName: 'notepad.exe', pid: 1001, windowId: 'window-1001', ttlMs: 10_000 });
    assert.equal(armed.ok, true);

    const secretPayload = 'TOP_SECRET_STRING_NEVER_LOG';
    const typed = svc.typeText({ appName: 'notepad.exe', text: secretPayload });
    assert.equal(typed.ok, true);
    assert.equal(typed.completed, true);
    assert.equal(sent.length, 1);

    // Advance past expiry
    clockMs += 10_001;
    const expired = svc.typeText({ appName: 'notepad.exe', text: 'after expiry' });
    assert.equal(expired.ok, false);
    assert.equal(expired.completed, false);
    assert.equal(expired.code, 'ARM_EXPIRED');

    // Verify audit file has arm, use, expiry, denial — and ZERO occurrences of typed text
    const auditRaw = fs.readFileSync(path.join(tmp, 'guarded-input-audit.jsonl'), 'utf8');
    assert.ok(!auditRaw.includes(secretPayload), 'audit log must NEVER contain typed text');
    assert.ok(!auditRaw.includes('after expiry'), 'audit log must NEVER contain refused typed text');
    const events = auditRaw.trim().split('\n').map((l) => JSON.parse(l).event);
    assert.ok(events.includes('arm'));
    assert.ok(events.includes('use'));
    assert.ok(events.includes('expiry'));
    assert.ok(events.includes('denial'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P2-KILL-SWITCH: stops further input immediately and invalidates active arm', () => {
  const sent = [];
  const svc = new GuardedInputService({
    probeSurface: makeSafeProbe(),
    sendInput: (req) => { sent.push(req); return { ok: true }; },
  });
  svc.arm({ appName: 'notepad.exe', pid: 1001, windowId: 'window-1001', ttlMs: 30_000 });
  svc.kill({ reason: 'emergency_stop' });

  assert.equal(svc.status().armed, false);
  assert.equal(svc.status().killed, true);

  const res = svc.typeText({ appName: 'notepad.exe', text: 'should not type' });
  assert.equal(res.completed, false);
  assert.equal(res.code, 'KILL_SWITCH_ACTIVE');
  assert.equal(sent.length, 0);
});

test('P2-FAIL-CLOSED: refuses password fields, untrusted password detection, UAC, secure desktop, and focus/PID mismatch', () => {
  const cases = [
    { name: 'password field', probe: makeSafeProbe({ isPasswordField: true }), expectedCode: 'PROTECTED_SURFACE_PASSWORD_FIELD' },
    { name: 'untrusted password detection', probe: makeSafeProbe({ passwordDetectionTrusted: false }), expectedCode: 'PROTECTED_SURFACE_PASSWORD_FIELD' },
    { name: 'UAC prompt', probe: makeSafeProbe({ isUacPrompt: true }), expectedCode: 'PROTECTED_SURFACE_UAC_OR_SECURE_DESKTOP' },
    { name: 'secure desktop', probe: makeSafeProbe({ isSecureDesktop: true }), expectedCode: 'PROTECTED_SURFACE_UAC_OR_SECURE_DESKTOP' },
    { name: 'untrusted surface probe', probe: makeSafeProbe({ trusted: false }), expectedCode: 'UNTRUSTED_SURFACE_PROBE' },
    { name: 'focus app mismatch', probe: makeSafeProbe({ focusedApp: 'cmd.exe' }), expectedCode: 'FOCUS_MISMATCH' },
    { name: 'focus PID mismatch', probe: makeSafeProbe({ focusedPid: 9999 }), expectedCode: 'PID_MISMATCH' },
  ];

  for (const tc of cases) {
    let sendCalled = false;
    let activeProbe = makeSafeProbe();
    const svc = new GuardedInputService({
      probeSurface: () => activeProbe(),
      sendInput: () => { sendCalled = true; return { ok: true }; },
    });
    svc.arm({ appName: 'notepad.exe', pid: 1001, windowId: 'window-1001', ttlMs: 30_000 });
    activeProbe = tc.probe;
    const res = svc.typeText({ appName: 'notepad.exe', text: 'hello' });
    assert.equal(res.completed, false, `${tc.name} must not complete`);
    assert.equal(res.code, tc.expectedCode, `${tc.name} expected ${tc.expectedCode}, got ${res.code}`);
    assert.equal(sendCalled, false, `${tc.name} must NEVER call sendInput`);
  }
});
