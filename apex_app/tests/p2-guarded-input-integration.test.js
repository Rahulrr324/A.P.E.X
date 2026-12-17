// P2-ECP-INTEGRATION: all app entry points fail closed until ECP provides verified owner approval bound to exact target identity and expiry.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createUiServer } from '../src/ui/server.js';
import { GuardedInputService } from '../src/capabilities/guarded-input.js';

test('P2-ECP-INTEGRATION: app service, controller actions, command router, and HTTP routes cannot reach input transport', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-ecp-'));
  let probeCalls = 0;
  let sendCalls = 0;
  let server = null;
  const secretPayload = 'P2_SECRET_TEXT_MUST_NOT_BE_AUDITED';
  const guarded = new GuardedInputService({
    dataDir,
    probeSurface: () => {
      probeCalls += 1;
      return { trusted: true, passwordDetectionTrusted: true, isSecureDesktop: false, isUacPrompt: false, isPasswordField: false, focusedApp: 'notepad.exe', focusedPid: 7722, windowId: 'notepad-window-7722' };
    },
    sendInput: () => { sendCalls += 1; return { ok: true }; },
  });
  try {
    const app = createApp({ dataDir, guardedInputService: guarded });
    assert.equal(app.registry.controlPlane.permissionFor('input.arm', { origin: 'user' }).identityAssurance, 'local-process-origin-only');

    // The composition root exposes the service, but it no longer exposes an input transport.
    assert.equal(app.guardedInput, guarded);
    assert.equal(Object.hasOwn(app.guardedInput, 'sendInput'), false);
    assert.equal(typeof app.guardedInput.sendInput, 'undefined');
    assert.equal(app.guardedInput.arm({ appName: 'notepad.exe', pid: 7722, windowId: 'notepad-window-7722' }).code,
      'ECP_OWNER_APPROVAL_UNAVAILABLE');
    assert.equal(app.guardedInput.typeText({ appName: 'notepad.exe', text: secretPayload }).code,
      'ECP_OWNER_APPROVAL_UNAVAILABLE');

    // Direct registered action calls are ECP-gated, then fail closed in the service.
    const arm = await app.controller.runAction('input.arm', {
      appName: 'notepad.exe', pid: 7722, windowId: 'notepad-window-7722', ttlMs: 30_000,
    }, 'user', 'p2-test-arm');
    assert.equal(arm.authorization.decision, 'allow');
    assert.notEqual(arm.outcome, 'success_verified');
    assert.equal(arm.result.data.code, 'ECP_OWNER_APPROVAL_UNAVAILABLE');
    const directType = await app.controller.runAction('input.type', {
      appName: 'notepad.exe', text: secretPayload,
    }, 'user', 'p2-test-direct-type');
    assert.notEqual(directType.outcome, 'success_verified');
    assert.equal(directType.result.data.code, 'ECP_OWNER_APPROVAL_UNAVAILABLE');

    // T-50 Step 2 stops guarded typing before action dispatch. The explicit service/controller calls above
    // still prove ECP denial; natural-language typing must now be an honest Step 3 refusal with no action.
    const receipt = await app.commandRouter.dispatch(`Type this in Notepad: ${secretPayload}`);
    assert.equal(receipt.routeKind, 'unsupported');
    assert.equal(receipt.actionInvoked, null);
    assert.equal(receipt.verified, false);
    assert.equal(receipt.result.completed, false);
    assert.match(receipt.summary, /I can't do that yet.*Step 3/i);

    server = createUiServer({ app, host: '127.0.0.1', port: 0 });
    const listening = await server.start();
    const base = `http://127.0.0.1:${listening.port}`;
    const headers = { authorization: `Bearer ${listening.token}`, 'content-type': 'application/json', 'x-apex-ui': '1' };

    const armResponse = await fetch(`${base}/api/input/arm`, {
      method: 'POST', headers,
      body: JSON.stringify({ appName: 'notepad.exe', pid: 7722, windowId: 'notepad-window-7722', ttlMs: 30_000 }),
    });
    assert.equal(armResponse.status, 409);
    assert.equal((await armResponse.json()).result.code, 'ECP_OWNER_APPROVAL_UNAVAILABLE');

    const dispatchResponse = await fetch(`${base}/api/command/dispatch`, {
      method: 'POST', headers, body: JSON.stringify({ line: `Type this in Notepad: ${secretPayload}` }),
    });
    assert.equal(dispatchResponse.status, 200);
    const dispatchReceipt = await dispatchResponse.json();
    assert.equal(dispatchReceipt.routeKind, 'unsupported');
    assert.equal(dispatchReceipt.actionInvoked, null);
    assert.equal(dispatchReceipt.verified, false);
    assert.equal(dispatchReceipt.result.completed, false);
    assert.match(dispatchReceipt.summary, /I can't do that yet.*Step 3/i);

    assert.equal(probeCalls, 0, 'no supported arm/type entry point may probe the desktop');
    assert.equal(sendCalls, 0, 'no supported arm/type entry point may reach an injected transport');
    const guardedAudit = fs.readFileSync(path.join(dataDir, 'guarded-input-audit.jsonl'), 'utf8');
    assert.doesNotMatch(guardedAudit, /P2_SECRET_TEXT_MUST_NOT_BE_AUDITED/);
    const operationAuditPath = path.join(dataDir, 'operations.jsonl');
    assert.equal(fs.existsSync(operationAuditPath), false,
      'refused command-bar typing must not create an operation record');

    const lockdown = await app.controller.runAction('safety.lockdown', { reason: 'P2 integration kill-switch test' }, 'user', 'p2-test-lockdown');
    assert.equal(lockdown.outcome, 'success_verified');
    assert.equal(sendCalls, 0);
  } finally {
    if (server) await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
