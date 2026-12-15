// P1-ROUTER-INTEGRATION — Exercise deterministic requests through the actual command router and app wiring.
// The clock is injected only to make baseline/reminder timestamps deterministic (SIMULATED).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createUiServer } from '../src/ui/server.js';

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p1-router-')); }

test('P1-ROUTER-UNSUPPORTED: arbitrary unsupported text is refused instead of entering generic mission fallback', async () => {
  const dataDir = tempDir();
  try {
    const app = createApp({ dataDir });
    const receipt = await app.commandRouter.dispatch('make me a sandwich');
    assert.equal(receipt.routeKind, 'unsupported');
    assert.equal(receipt.verified, false);
    assert.doesNotMatch(receipt.summary, /Run completed/i);
    assert.equal(receipt.actionInvoked, null);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('P1-ROUTER-CPU: UI dispatch invokes the actual ProcessPortInspector adapter and reports unavailable or measured source/window honestly', async () => {
  const dataDir = tempDir();
  try {
    const app = createApp({ dataDir });
    const receipt = await app.commandRouter.dispatch('What is using my CPU?');
    assert.equal(receipt.routeKind, 'command_bar');
    if (receipt.verified) {
      assert.match(receipt.summary, /source: ProcessPortInspector/);
      assert.match(receipt.summary, /measurement window/);
      assert.ok(receipt.result.completed);
    } else {
      assert.match(receipt.summary, /unavailable/i);
      assert.equal(receipt.result.status, 'unavailable');
    }
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('P1-ROUTER-REMINDER-BASELINE [SIMULATED CLOCK]: router persists reminder/baseline and derives timestamped changes from real operation ledger', async () => {
  const dataDir = tempDir();
  try {
    let nowMs = Date.UTC(2026, 11, 11, 8, 0, 0);
    const app = createApp({ dataDir, now: () => new Date(nowMs) });

    const beforeBaseline = await app.commandRouter.dispatch('What changed since this morning?');
    assert.equal(beforeBaseline.verified, false);
    assert.match(beforeBaseline.summary, /No valid morning baseline/);

    const baseline = await app.commandRouter.dispatch('Record morning baseline');
    assert.equal(baseline.verified, true);
    assert.match(baseline.summary, /UTC|Asia\//);

    nowMs += 60_000;
    const changed = await app.commandRouter.dispatch('stop guarded input');
    assert.equal(changed.verified, true);
    assert.equal(changed.actionInvoked, 'input.kill');
    const changes = await app.commandRouter.dispatch('What changed since this morning?');
    assert.equal(changes.verified, true);
    assert.equal(changes.result.status, 'completed');
    assert.match(changes.detail, /input\.kill/);
    assert.match(changes.detail, /2026-12-11T08:01:00\.000Z/);
    assert.equal(changes.result.changes[0].source, 'operations.jsonl');
    assert.doesNotMatch(changes.detail, /P1 timestamped change-source integration test/,
      'change history may identify the capability/time but must not expose operation input text');

    const scheduled = await app.commandRouter.dispatch('Remind me in 2 minutes to stretch');
    assert.equal(scheduled.verified, true);
    assert.equal(scheduled.result.status, 'scheduled');
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'reminders.json'), 'utf8'));
    assert.equal(stored.length, 1);
    assert.equal(stored[0].message, 'stretch');
    assert.equal(stored[0].status, 'pending');
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('P1-REMINDER-LIFECYCLE: the real UI-server tick invokes the persistent reminder store and toast notifier path', async () => {
  const dataDir = tempDir();
  let nowMs = Date.UTC(2026, 10, 19, 12, 0, 0);
  const app = createApp({ dataDir, now: () => new Date(nowMs) });
  let server;
  try {
    const scheduled = app.commandBar.execute('Remind me in 1 second to lifecycle delivery');
    assert.equal(scheduled.status, 'scheduled');
    nowMs += 2_000; // SIMULATED: advance past due time without sleeping.

    const originalTick = app.commandBar.tickReminders;
    let resolveTick;
    const tickObserved = new Promise((resolve) => { resolveTick = resolve; });
    app.commandBar.tickReminders = async () => {
      try { return await originalTick(); }
      finally { resolveTick(); }
    };
    server = createUiServer({ app, host: '127.0.0.1', port: 0 });
    await server.start();
    await tickObserved;

    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'reminders.json'), 'utf8'));
    assert.equal(stored[0].status === 'delivered' || stored[0].status === 'delivery_failed', true,
      'the reminder must leave pending only after the actual notifier attempt reports its outcome');
    assert.ok(stored[0].deliveredAt || stored[0].deliveryReason,
      'the persisted record must explain whether the toast delivered or why it failed');
  } finally {
    if (server) await server.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
