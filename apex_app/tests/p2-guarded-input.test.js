// PRIORITY 2 — Guarded type-into-app boundary tests.
// Typing stays disabled until ECP provides authenticated owner approval bound to exact target identity and expiry.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as guardedInputModule from '../src/capabilities/guarded-input.js';
import { GuardedInputService } from '../src/capabilities/guarded-input.js';

function makeSafeProbe() {
  return () => ({
    trusted: true,
    passwordDetectionTrusted: true,
    isSecureDesktop: false,
    isUacPrompt: false,
    isPasswordField: false,
    focusedApp: 'notepad.exe',
    focusedPid: 1001,
    windowId: 'window-1001',
  });
}

test('P2-OWNER-APPROVAL-BOUNDARY: service refuses arm/type before probe or injected transport; no text is audited', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-arm-'));
  const secretPayload = 'TOP_SECRET_STRING_NEVER_LOG';
  let probeCalls = 0;
  let sendCalls = 0;
  try {
    const svc = new GuardedInputService({
      dataDir: tmp,
      probeSurface: () => { probeCalls += 1; return makeSafeProbe()(); },
      // An unknown/legacy transport option must not be retained or invoked by the service.
      sendInput: () => { sendCalls += 1; return { ok: true }; },
    });

    assert.equal(typeof guardedInputModule.defaultWindowsSendInput, 'undefined', 'the raw SendInput adapter is not a module export');
    assert.equal(Object.hasOwn(svc, 'sendInput'), false, 'the service must not expose a transport property');
    assert.equal(typeof svc.sendInput, 'undefined');

    const armed = svc.arm({ appName: 'notepad.exe', pid: 1001, windowId: 'window-1001', ttlMs: 10_000 });
    assert.equal(armed.ok, false);
    assert.equal(armed.code, 'ECP_OWNER_APPROVAL_UNAVAILABLE');
    assert.equal(svc.status().armed, false);

    const typed = svc.typeText({ appName: 'notepad.exe', text: secretPayload });
    assert.equal(typed.ok, false);
    assert.equal(typed.completed, false);
    assert.equal(typed.code, 'ECP_OWNER_APPROVAL_UNAVAILABLE');
    assert.equal(probeCalls, 0);
    assert.equal(sendCalls, 0);

    const auditRaw = fs.readFileSync(path.join(tmp, 'guarded-input-audit.jsonl'), 'utf8');
    assert.doesNotMatch(auditRaw, /TOP_SECRET_STRING_NEVER_LOG/);
    assert.match(auditRaw, /ECP_OWNER_APPROVAL_UNAVAILABLE/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P2-KILL-SWITCH: kill remains active; guarded input still refuses before probing or transport', () => {
  let probeCalls = 0;
  let sendCalls = 0;
  const svc = new GuardedInputService({
    probeSurface: () => { probeCalls += 1; return makeSafeProbe()(); },
    sendInput: () => { sendCalls += 1; return { ok: true }; },
  });
  svc.kill({ reason: 'emergency_stop' });
  assert.equal(svc.status().armed, false);
  assert.equal(svc.status().killed, true);

  const res = svc.typeText({ appName: 'notepad.exe', text: 'should not type' });
  assert.equal(res.completed, false);
  assert.equal(res.code, 'ECP_OWNER_APPROVAL_UNAVAILABLE');
  assert.equal(probeCalls, 0);
  assert.equal(sendCalls, 0);
});
