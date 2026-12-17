// P2-T50-STEP3: cross-layer owner approval, Notepad dispatch, HUD event, audit and kill integration.
// Rewritten 2026-11-19; see reports/TEST_CHANGE_LEDGER.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createUiServer } from '../src/ui/server.js';
import { GuardedInputService } from '../src/capabilities/guarded-input.js';

const target = { appName: 'notepad.exe', pid: 7722, windowId: '91234', ttlMs: 30_000 };
const probe = () => ({ trusted: true, passwordDetectionTrusted: true, isSecureDesktop: false, isUacPrompt: false,
  isPasswordField: false, focusedApp: 'notepad.exe', focusedPid: 7722, focusedElementPid: 7722,
  windowId: '91234', focusedControlType: 'ControlType.Edit', windowTitle: 'Untitled - Notepad' });

test('P2-T50-INTEGRATION: owner arm enables redacted APEX Notepad dispatch; HUD, audit and kill are wired', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-t50-'));
  let sentText = '';
  let server = null;
  const guarded = new GuardedInputService({ dataDir, probeSurface: probe,
    focusTarget: ({ appName, pid, windowId }) => ({ ok: appName === 'notepad.exe' && pid === 7722,
      pid, windowId, visible: true }),
    sendInput: async (text) => { sentText = text; return { ok: true, sent: text.length * 2 }; },
  });
  try {
    const app = createApp({ dataDir, guardedInputService: guarded });
    server = createUiServer({ app, host: '127.0.0.1', port: 0 });
    const listening = await server.start();
    const base = `http://127.0.0.1:${listening.port}`;
    const headers = { authorization: `Bearer ${listening.token}`, 'content-type': 'application/json', 'x-apex-ui': '1' };

    const before = await fetch(`${base}/api/input/status`, { headers });
    assert.equal((await before.json()).armed, false);
    const armResponse = await fetch(`${base}/api/input/arm`, { method: 'POST', headers, body: JSON.stringify(target) });
    assert.equal(armResponse.status, 200);
    const armBody = await armResponse.json();
    assert.equal(armBody.verified, true);
    assert.equal(armBody.result.approval.ownerMfa, false);
    assert.equal(armBody.result.approval.identityAssurance, 'local-process-origin-only');
    const streamResponse = await fetch(`${base}/api/events?token=${encodeURIComponent(listening.token)}`, { headers });
    assert.equal(streamResponse.status, 200);
    const streamReader = streamResponse.body.getReader();
    let streamText = '';
    const decoder = new TextDecoder();
    const readSseChunk = () => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('input-status SSE timed out')), 2_000);
      streamReader.read().then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
    });

    const phrase = 'Type this in Notepad: token=abcdefghijklmnopqrstuvwxyz012345';
    const dispatchResponse = await fetch(`${base}/api/command/dispatch`, { method: 'POST', headers, body: JSON.stringify({ line: phrase }) });
    assert.equal(dispatchResponse.status, 200);
    const receipt = await dispatchResponse.json();
    assert.equal(receipt.actionInvoked, 'input.type');
    assert.equal(receipt.verified, true, receipt.summary);
    assert.equal(receipt.result.completed, true);
    assert.equal(receipt.result.target, 'Notepad');
    assert.doesNotMatch(sentText, /abcdefghijklmnopqrstuvwxyz012345/);
    assert.match(sentText, /\[redacted-secret\]/);

    for (let attempt = 0; attempt < 5 && !streamText.includes('"state":"idle"'); attempt += 1) {
      const next = await readSseChunk();
      if (next.done) break;
      streamText += decoder.decode(next.value, { stream: true });
    }
    await streamReader.cancel();
    assert.match(streamText, /event: input-status/);
    assert.match(streamText, /"state":"typing","target":"Notepad"/);
    assert.match(streamText, /"state":"idle","target":"Notepad"/);
    const scene = fs.readFileSync(new URL('../src/ui/scene.js', import.meta.url), 'utf8');
    assert.match(scene, /addEventListener\('input-status'/);
    assert.match(scene, /TYPING -> Notepad/);

    const audit = fs.readFileSync(path.join(dataDir, 'guarded-input-audit.jsonl'), 'utf8');
    assert.match(audit, /"event":"approval_created"/);
    assert.match(audit, /"event":"typing_attempt"/);
    assert.match(audit, /"event":"typed"/);
    assert.doesNotMatch(audit, /abcdefghijklmnopqrstuvwxyz012345/);
    assert.doesNotMatch(fs.readFileSync(path.join(dataDir, 'operations.jsonl'), 'utf8'), /abcdefghijklmnopqrstuvwxyz012345/);

    const kill = await app.controller.runAction('input.kill', { reason: 'integration stop' }, 'user', 't50-kill');
    assert.equal(kill.outcome, 'success_verified');
    assert.equal(guarded.status().killed, true);
    assert.equal((await app.commandRouter.dispatch('Type this in Notepad: must not reach transport')).verified, false);
    assert.equal(sentText.includes('must not reach transport'), false);
  } finally {
    if (server) await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('P2-T50-LOCAL-CONFIRMATION: focused-window arm phrase is explicit local owner approval, not MFA', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-local-approval-'));
  const guarded = new GuardedInputService({ dataDir, probeSurface: probe,
    focusTarget: ({ pid, windowId }) => ({ ok: pid === 7722, pid, windowId, visible: true }),
    sendInput: async (text) => ({ ok: true, sent: text.length * 2 }),
  });
  try {
    const app = createApp({ dataDir, guardedInputService: guarded });
    const receipt = await app.commandRouter.dispatch('arm typing in Notepad for 45 seconds');
    assert.equal(receipt.actionInvoked, 'input.arm');
    assert.equal(receipt.verified, true, receipt.summary);
    assert.match(receipt.summary, /not owner MFA/i);
    assert.equal(guarded.status().activeArm.approval.ownerMfa, false);
    assert.equal(guarded.status().activeArm.approval.pid, 7722);
    assert.equal(guarded.status().activeArm.approval.windowId, '91234');
    assert.equal(Date.parse(guarded.status().activeArm.approval.expiresAt) - Date.parse(guarded.status().activeArm.approval.approvedAt), 45_000);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
