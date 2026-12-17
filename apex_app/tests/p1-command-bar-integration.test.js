// P1-ROUTER-INTEGRATION — Exercise deterministic requests through the actual command router and app wiring.
// The clock is injected only to make baseline/reminder timestamps deterministic (SIMULATED).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createApp } from '../src/app.js';
import { ProcessPortInspector } from '../src/perception/process-port-inspector.js';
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

test('P1-ROUTER-AMBIGUOUS: actual UI dispatch asks for clarification without cognition mission or completion claim', async () => {
  const dataDir = tempDir();
  try {
    const app = createApp({ dataDir });
    const receipt = await app.commandRouter.dispatch('Remind me later');
    assert.equal(receipt.routeKind, 'clarify');
    assert.equal(receipt.verified, false);
    assert.equal(receipt.actionInvoked, null);
    assert.doesNotMatch(receipt.summary, /Run completed/i);
    assert.match(receipt.summary, /clarif|minute|when/i);
    assert.equal(fs.existsSync(path.join(dataDir, 'reminders.json')), false);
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
      assert.match(receipt.result.source, /ProcessPortInspector/);
      assert.match(receipt.result.measurementWindow, /lifetime average|unavailable/i);
      assert.match(receipt.summary, /source:.*measurement window:/);
    }
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('P1-CPU-REAL-PROCESS: launched OS process appears under its actual PID with adapter source/window; UI dispatch remains honest', async () => {
  const dataDir = tempDir();
  const child = spawn(process.execPath, ['-e', 'setInterval(() => { const end = Date.now() + 120; while (Date.now() < end) {} }, 150);'], {
    stdio: 'ignore',
  });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    await sleep(900);
    const telemetry = new ProcessPortInspector().processTelemetry({ limit: 50 });
    const launched = telemetry.topProcesses.find((row) => row.pid === child.pid);
    assert.ok(launched, `the OS adapter must return the launched process PID ${child.pid}`);
    assert.equal(telemetry.verified, true);
    assert.match(telemetry.cpuSource, /^(ps -eo pcpu|tasklist)/);
    if (process.platform === 'win32') {
      assert.equal(launched.cpuPct, null, 'tasklist does not provide CPU percentage; do not synthesize one');
      assert.equal(telemetry.cpuMeasurementWindow, null);
    } else {
      assert.ok(Number.isFinite(launched.cpuPct), 'ps %CPU must be an OS-reported value');
      assert.match(telemetry.cpuMeasurementWindow, /process lifetime average/);
    }

    const app = createApp({ dataDir });
    const receipt = await app.commandRouter.dispatch('What is using my CPU?');
    if (receipt.verified) {
      assert.match(receipt.summary, /source: ProcessPortInspector\.processTelemetry/);
      assert.match(receipt.summary, /measurement window/);
      assert.ok(receipt.result.windowMs >= 0);
    } else {
      assert.match(receipt.summary, /unavailable/i);
      assert.equal(receipt.result.status, 'unavailable');
      assert.match(receipt.result.source, /ProcessPortInspector/);
      assert.match(receipt.result.measurementWindow, /lifetime average|unavailable/i);
      assert.match(receipt.summary, /source:.*measurement window:/);
    }
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
    await Promise.race([new Promise((resolve) => child.once('exit', resolve)), sleep(1_000)]);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('P1-ROUTER-REMINDER-BASELINE [SIMULATED CLOCK]: router persists reminder/baseline and derives timestamped changes from real operation ledger', async () => {
  const dataDir = tempDir();
  try {
    let nowMs = Date.UTC(2026, 11, 11, 8, 0, 0);
    const app = createApp({ dataDir, now: () => new Date(nowMs) });

    const beforeBaseline = await app.commandRouter.dispatch('What changed since this morning?');
    assert.equal(beforeBaseline.verified, true);
    assert.match(beforeBaseline.summary, /no changes recorded/i);
    assert.equal(beforeBaseline.result.baselineTimestamp, '2026-12-11T00:00:00.000Z');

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

test('T50 change delta: a valid preserved baseline with an empty real ledger says no changes', async () => {
  const dataDir = tempDir();
  const nowMs = Date.UTC(2026, 10, 19, 8, 0, 0);
  try {
    const app = createApp({ dataDir, now: () => new Date(nowMs) });
    const baseline = await app.commandRouter.dispatch('Record morning baseline');
    assert.equal(baseline.verified, true);
    const recordedAt = baseline.result.baseline.recordedAt;
    const delta = await app.commandRouter.dispatch('What changed since this morning?');
    assert.equal(delta.verified, true);
    assert.match(delta.summary, /no changes recorded/i);
    assert.equal(delta.result.baselineTimestamp, '2026-11-19T00:00:00.000Z', 'the delta preserves the established local-midnight boundary');
    assert.equal(app.commandBar.baselines.readBaseline().recordedAt, recordedAt, 'reading the delta must not replace the separately recorded baseline');
    assert.equal(delta.result.changes.length, 0);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('T50 change delta: reads real task and alert events without exposing private payloads', async () => {
  const dataDir = tempDir();
  let nowMs = Date.UTC(2026, 10, 19, 8, 0, 0);
  try {
    const app = createApp({ dataDir, now: () => new Date(nowMs) });
    await app.commandRouter.dispatch('Record morning baseline');
    nowMs += 60_000;
    await app.taskStore.withLock(() => app.taskStore.createTask({
      taskId: 'task_delta_test', goal: 'private task title', origin: 'user', planner: 'deterministic',
      steps: [{ id: 's1', description: 'private step text', action: 'calc.evaluate', permission: 'read',
        input: { expression: '1+1' }, dependsOn: [] }],
    }));
    app.perception.push({ watch: 'delta-test', signature: 'private-signature', critical: false });
    const delta = await app.commandRouter.dispatch('What changed since this morning?');
    assert.equal(delta.verified, true);
    assert.ok(delta.result.changes.some((change) => change.source === 'tasks.jsonl' && /task task_created/.test(change.summary)));
    assert.ok(delta.result.changes.some((change) => change.source === 'perception/governor.json' && /alert push (?:admitted|suppressed)/.test(change.summary)));
    assert.doesNotMatch(JSON.stringify(delta.result.changes), /private task title|private step text|private-signature|1\+1/);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('T50 session context: undo, repeat, pronoun reference, expiry, and session rotation stay bounded and scoped', async () => {
  const dataDir = tempDir();
  let nowMs = Date.UTC(2026, 10, 19, 12, 0, 0);
  try {
    const app = createApp({ dataDir, now: () => new Date(nowMs) });
    const first = await app.commandRouter.dispatch('Remind me in 2 minutes to stretch');
    assert.match(first.summary, /will not fire until.*scheduler is running/i);
    const undo = await app.commandRouter.dispatch('undo that');
    assert.equal(undo.verified, true);
    assert.match(undo.summary, /cancelled the reminder/i);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'reminders.json'), 'utf8'))[0].status, 'cancelled');

    const repeated = await app.commandRouter.dispatch('do that again');
    assert.equal(repeated.verified, true);
    const reminders = JSON.parse(fs.readFileSync(path.join(dataDir, 'reminders.json'), 'utf8'));
    assert.equal(reminders.length, 2);
    assert.equal(reminders[1].status, 'pending');
    assert.equal(reminders[1].message, 'stretch');

    const reading = await app.commandRouter.dispatch('whats my cpu doing');
    assert.equal(reading.routeKind, 'command_bar');
    const reference = await app.commandRouter.dispatch('what is it doing');
    assert.equal(reference.routeKind, 'command_bar');
    assert.equal(reference.result.intent, 'cpu.top_process');

    await app.session.rotate();
    const isolated = await app.commandRouter.dispatch('undo that');
    assert.equal(isolated.routeKind, 'clarify', 'new session cannot inherit old reminder context');
    nowMs += 31 * 60_000;
    const expired = await app.commandRouter.dispatch('do that again');
    assert.equal(expired.routeKind, 'clarify', 'context expires after its short TTL');
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('P1-REMINDER-LIFECYCLE [SIMULATED CLOCK]: command dispatch persists due reminder; real UI tick calls toast adapter once across restart', async () => {
  const dataDir = tempDir();
  let nowMs = Date.UTC(2026, 10, 19, 12, 0, 0);
  const app = createApp({ dataDir, now: () => new Date(nowMs) });
  let server;
  try {
    const scheduled = await app.commandRouter.dispatch('Remind me in 1 second to lifecycle delivery');
    assert.equal(app.commandBar.reminderLifecycle().running, false, 'a direct router call has no running scheduler');
    assert.match(scheduled.summary, /will not fire until.*scheduler is running/i);
    assert.equal(scheduled.verified, true);
    assert.equal(scheduled.result.status, 'scheduled');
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
    assert.equal(app.commandBar.reminderLifecycle().running, true, 'the UI server exposes its active reminder scheduler');
    await tickObserved;

    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'reminders.json'), 'utf8'));
    assert.equal(stored[0].status === 'delivered' || stored[0].status === 'delivery_failed', true,
      'the reminder must leave pending only after the actual notifier attempt reports its outcome');
    assert.ok(stored[0].deliveredAt || stored[0].deliveryReason,
      'the persisted record must explain whether the toast adapter reported delivery or why it failed');

    // A new app instance simulates process restart, but uses the same persistent reminder store and real
    // toast adapter. A non-pending item must not be attempted a second time.
    const outcomeStamp = stored[0].deliveredAt ?? stored[0].deliveryReason;
    const restartedApp = createApp({ dataDir, now: () => new Date(nowMs) });
    const afterRestart = await restartedApp.commandBar.tickReminders();
    assert.equal(afterRestart.length, 0);
    const afterRestartStore = JSON.parse(fs.readFileSync(path.join(dataDir, 'reminders.json'), 'utf8'));
    assert.equal(afterRestartStore.length, 1);
    assert.notEqual(afterRestartStore[0].status, 'pending');
    assert.equal(afterRestartStore[0].deliveredAt ?? afterRestartStore[0].deliveryReason, outcomeStamp);
  } finally {
    if (server) { await server.stop(); assert.equal(app.commandBar.reminderLifecycle().running, false); }
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
