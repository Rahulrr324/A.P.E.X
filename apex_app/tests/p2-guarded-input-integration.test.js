// P2-ECP-INTEGRATION: owner arm and typing execute through the registered ECP capabilities and command router.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { GuardedInputService } from '../src/capabilities/guarded-input.js';

test('P2-ECP-INTEGRATION: arm is owner capability; type command confirms ECP action result, no successful fallback', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-ecp-'));
  const sent = [];
  const guarded = new GuardedInputService({
    dataDir,
    probeSurface: () => ({ trusted: true, passwordDetectionTrusted: true, isSecureDesktop: false, isUacPrompt: false, isPasswordField: false, focusedApp: 'notepad.exe', focusedPid: 7722, windowId: 'notepad-window-7722' }),
    sendInput: ({ text }) => { sent.push(text); return { ok: true }; },
  });
  try {
    const app = createApp({ dataDir, guardedInputService: guarded });
    const arm = await app.controller.runAction('input.arm', {
      appName: 'notepad.exe', pid: 7722, windowId: 'notepad-window-7722', ttlMs: 30_000,
    }, 'user', 'p2-test-arm');
    assert.equal(arm.authorization.decision, 'allow');
    assert.equal(arm.outcome, 'success_verified');

    const receipt = await app.commandRouter.dispatch('Type this in Notepad: harmless test');
    assert.equal(receipt.routeKind, 'command_bar');
    assert.equal(receipt.verified, true);
    assert.equal(receipt.result.completed, true);
    assert.deepEqual(sent, ['harmless test']);
    const operationAudit = fs.readFileSync(path.join(dataDir, 'operations.jsonl'), 'utf8');
    assert.doesNotMatch(operationAudit, /harmless test/,
      'timestamped command audit records the capability and result only, never typed contents');

    const lockdown = await app.controller.runAction('safety.lockdown', { reason: 'P2 integration kill-switch test' }, 'user', 'p2-test-lockdown');
    assert.equal(lockdown.outcome, 'success_verified');
    assert.equal(guarded.status().armed, false);
    const refused = await app.commandRouter.dispatch('Type this in Notepad: should not send');
    assert.equal(refused.verified, false);
    assert.equal(refused.result.completed, false);
    assert.deepEqual(sent, ['harmless test']);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
