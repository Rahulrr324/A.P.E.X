// P2-T50-STEP3: approval-bound guarded typing. Rewritten 2026-11-19; see reports/TEST_CHANGE_LEDGER.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GuardedInputService } from '../src/capabilities/guarded-input.js';

const TARGET = { appName: 'notepad.exe', pid: 1001, windowId: '12345', ttlMs: 10_000 };
function safeProbe(overrides = {}) {
  return { trusted: true, passwordDetectionTrusted: true, isSecureDesktop: false, isUacPrompt: false,
    isPasswordField: false, focusedApp: 'notepad.exe', focusedPid: 1001, focusedElementPid: 1001,
    windowId: '12345', focusedControlType: 'ControlType.Edit', windowTitle: 'Untitled - Notepad', ...overrides };
}
function service(options = {}) {
  return new GuardedInputService({
    now: options.now ?? (() => 1_700_000_000_000),
    focusTarget: options.focusTarget ?? (() => ({ ok: true, pid: 1001, windowId: '12345', visible: true })),
    probeSurface: options.probeSurface ?? (() => safeProbe()),
    sendInput: options.sendInput ?? (async (text) => ({ ok: true, sent: text.length * 2 })),
    ...options,
  });
}

async function approved(svc) {
  const result = svc.arm(TARGET);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.approval.ownerMfa, false);
  assert.equal(result.approval.identityAssurance, 'local-process-origin-only');
  return result.approval;
}

test('P2-T50-APPROVAL: exact Notepad PID/window/expiry approval is required and bound', async () => {
  const svc = service();
  const approval = await approved(svc);
  const missing = await svc.typeText({ appName: 'notepad.exe', text: 'hello', authoredBy: 'apex-command-router' });
  assert.equal(missing.code, 'APPROVAL_MISMATCH');
  const wrongTarget = await svc.typeText({ appName: 'notepad.exe', text: 'hello', authoredBy: 'apex-command-router', approval: { ...approval, windowId: '67890' } });
  assert.equal(wrongTarget.code, 'APPROVAL_MISMATCH');
  const wrongExpiry = await svc.typeText({ appName: 'notepad.exe', text: 'hello', authoredBy: 'apex-command-router', approval: { ...approval, expiresAt: new Date(Date.parse(approval.expiresAt) + 1).toISOString() } });
  assert.equal(wrongExpiry.code, 'APPROVAL_MISMATCH');
  const wrongAuthor = await svc.typeText({ appName: 'notepad.exe', text: 'hello', authoredBy: 'model', approval });
  assert.equal(wrongAuthor.code, 'INVALID_TEXT');
  assert.equal(svc.status().armed, true);
});

test('P2-T50-SURFACE: password, UAC, secure desktop, foreign window, and untrusted detection all refuse', async () => {
  for (const surface of [
    safeProbe({ isPasswordField: true }), safeProbe({ isUacPrompt: true }),
    safeProbe({ isSecureDesktop: true }), safeProbe({ focusedPid: 2002 }),
    safeProbe({ focusedElementPid: 2002 }), safeProbe({ passwordDetectionTrusted: false }),
    safeProbe({ focusedControlType: 'ControlType.Button' }),
  ]) {
    const svc = service({ probeSurface: () => surface });
    assert.equal(svc.arm(TARGET).code, 'UNSAFE_SURFACE');
  }
});

test('P2-T50-REDACTION-AUDIT: typed text is secret-redacted and audited only by digest/length', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-audit-'));
  const payload = 'write token=abcdefghijklmnopqrstuvwxyz012345';
  let delivered = '';
  try {
    const svc = service({ dataDir: dir, sendInput: async (text) => { delivered = text; return { ok: true, sent: text.length * 2 }; } });
    const approval = await approved(svc);
    const result = await svc.typeText({ appName: 'notepad.exe', text: payload, authoredBy: 'apex-command-router', approval });
    assert.equal(result.completed, true);
    assert.doesNotMatch(delivered, /abcdefghijklmnopqrstuvwxyz012345/);
    assert.match(delivered, /\[redacted-secret\]/);
    const log = fs.readFileSync(path.join(dir, 'guarded-input-audit.jsonl'), 'utf8');
    assert.match(log, /"event":"typing_attempt"/);
    assert.match(log, /"event":"typed"/);
    assert.match(log, /"textSha256":"[a-f0-9]{64}"/);
    assert.doesNotMatch(log, /abcdefghijklmnopqrstuvwxyz012345/);
    assert.doesNotMatch(log, /write token=/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P2-T50-KILL: kill aborts in-flight transport and invalidates the approval', async () => {
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  let wasAborted = false;
  const svc = service({ sendInput: (_text, _approval, signal) => new Promise((resolve) => {
    started(); signal.addEventListener('abort', () => { wasAborted = true; resolve({ ok: false, reason: 'aborted' }); }, { once: true });
  }) });
  const approval = await approved(svc);
  const typing = svc.typeText({ appName: 'notepad.exe', text: 'cancel me', authoredBy: 'apex-command-router', approval });
  await startedPromise;
  svc.kill({ reason: 'owner stop' });
  const result = await typing;
  assert.equal(wasAborted, true);
  assert.equal(result.code, 'INPUT_KILLED');
  assert.equal(svc.status().armed, false);
  assert.equal(svc.status().killed, true);
  assert.equal((await svc.typeText({ appName: 'notepad.exe', text: 'no', authoredBy: 'apex-command-router', approval })).code, 'INPUT_KILLED');
});

test('P2-T50-EXPIRY: expiry aborts an in-flight typing helper', async () => {
  let observedAbort = false;
  const svc = service({ now: () => Date.now(), sendInput: (_text, _approval, signal) => new Promise((resolve) => {
    signal.addEventListener('abort', () => { observedAbort = true; resolve({ ok: false, reason: 'approval expired' }); }, { once: true });
  }) });
  const armed = svc.arm({ ...TARGET, ttlMs: 1_000 });
  assert.equal(armed.ok, true);
  const result = await svc.typeText({ appName: 'notepad.exe', text: 'expire', authoredBy: 'apex-command-router', approval: armed.approval });
  assert.equal(observedAbort, true);
  assert.equal(result.code, 'APPROVAL_EXPIRED');
  assert.equal(result.completed, false);
});

test('P2-T50-TARGET: only exact numeric Notepad window can be armed; focus is required before approval', () => {
  const svc = service();
  assert.equal(svc.arm({ ...TARGET, appName: 'chrome.exe' }).code, 'TARGET_NOT_ALLOWLISTED');
  assert.equal(svc.arm({ ...TARGET, windowId: 'not-a-hwnd' }).code, 'TARGET_NOT_ALLOWLISTED');
  const unfocused = service({ focusTarget: () => ({ ok: false, reason: 'not foreground' }) });
  assert.equal(unfocused.arm(TARGET).code, 'TARGET_FOCUS_UNAVAILABLE');
});
