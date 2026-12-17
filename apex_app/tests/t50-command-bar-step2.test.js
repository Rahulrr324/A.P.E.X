// T-50 Step 2 regressions: deterministic command-bar routing, clarification state and real read evidence.
// Clock-driven clarification expiry and reminder state are SIMULATED; host readings use the actual OS adapter.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createCommandBarService, parseCommandBarIntent } from '../src/language/command-bar.js';

function tempDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'apex-t50-command-')); }

test('T50 parser: a bounded typo resolves to the read intent; state-changing reminder grammar requires time and text', () => {
  const fuzzy = parseCommandBarIntent('what is using my cp?', { now: () => Date.UTC(2026, 10, 19, 10) });
  assert.equal(fuzzy.kind, 'supported');
  assert.equal(fuzzy.intent, 'cpu.top_process');

  const complete = parseCommandBarIntent('Remind me in 2 minutes to stretch', { now: () => Date.UTC(2026, 10, 19, 10) });
  assert.equal(complete.kind, 'supported');
  assert.equal(complete.intent, 'reminder.schedule');
  assert.equal(complete.slots.durationMs, 120_000);
  assert.equal(complete.slots.message, 'stretch');

  for (const incomplete of ['Remind me later', 'Remind me in 2 minutes', 'Remind me to stretch']) {
    const parsed = parseCommandBarIntent(incomplete, { now: () => Date.UTC(2026, 10, 19, 10) });
    assert.equal(parsed.kind, 'ambiguous', `${incomplete} must clarify, never schedule`);
    assert.equal(parsed.capabilityId, null);
  }
});

test('T50 clarification: numbered read choice is one-use and expires; selecting a write does not execute it', () => {
  const dir = tempDir();
  try {
    let nowMs = Date.UTC(2026, 10, 19, 10);
    const service = createCommandBarService({ dataDir: dir, now: () => nowMs });
    const menu = service.parse('Remind me later');
    assert.equal(menu.kind, 'ambiguous');
    assert.ok(menu.candidates.length >= 2 && menu.candidates.length <= 3);
    assert.equal(service.parse('2').intent, 'changes.since_morning');
    assert.equal(service.parse('2').kind, 'unsupported', 'a resolved menu cannot be replayed');

    const reminderMenu = service.parse('Remind me later');
    assert.equal(reminderMenu.kind, 'ambiguous');
    const writeChoice = service.parse('1');
    assert.equal(writeChoice.kind, 'ambiguous');
    assert.match(writeChoice.clarification, /nothing has been scheduled/i);
    assert.equal(fs.existsSync(path.join(dir, 'reminders.json')), false);

    service.parse('Remind me later');
    nowMs += 5 * 60_000 + 1;
    assert.equal(service.parse('1').kind, 'unsupported', 'an expired option cannot resolve a stale menu');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('T50 app routes: disk, memory, network, ports, processes, git and attention return evidence or explicit unavailable', async () => {
  const dataDir = tempDir();
  try {
    const app = createApp({ dataDir });
    const cases = [
      ['how much disk space is free', '/api/system/telemetry'],
      ['how much memory is being used', '/api/system/telemetry'],
      ['how is the network doing', '/api/system/telemetry'],
      ['which ports are listening', '/api/sentinel/ports'],
      ['what processes are running', '/api/sentinel/processes'],
      ['git status', '/api/git'],
      ['what needs me', '/api/attention'],
    ];
    for (const [phrase, evidence] of cases) {
      const receipt = await app.commandRouter.dispatch(phrase);
      assert.equal(receipt.routeKind, 'command_bar', phrase);
      assert.ok(receipt.summary.includes(evidence), `${phrase} evidence link`);
      assert.equal(receipt.result.completed, receipt.verified, phrase);
      assert.doesNotMatch(receipt.summary, /Run completed/i);
    }
    const disk = await app.commandRouter.dispatch('how much disk space is free');
    assert.match(disk.summary, /Disk: .* available of .* Evidence:/);
    const memory = await app.commandRouter.dispatch('how much memory is being used');
    assert.match(memory.summary, /Memory: .* used of .* Evidence:/);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('T50 last visit: page visit marker is persistent but app construction and reads remain write-free', async () => {
  const dataDir = tempDir();
  try {
    let nowMs = Date.UTC(2026, 10, 19, 8);
    const firstApp = createApp({ dataDir, now: () => new Date(nowMs) });
    assert.equal(firstApp.commandBar.previousVisitAt(), null);
    firstApp.commandBar.markVisit();
    nowMs += 60_000;
    const operation = await firstApp.commandRouter.dispatch('stop guarded input');
    assert.equal(operation.verified, true);
    nowMs += 60_000;
    const returningApp = createApp({ dataDir, now: () => new Date(nowMs) });
    assert.equal(returningApp.commandBar.previousVisitAt(), new Date(Date.UTC(2026, 10, 19, 8)).toISOString());
    returningApp.commandBar.markVisit();
    const delta = await returningApp.commandRouter.dispatch('What changed since my last visit?');
    assert.equal(delta.verified, true);
    assert.equal(delta.result.baselineTimestamp, new Date(Date.UTC(2026, 10, 19, 8)).toISOString());
    assert.match(delta.detail, /input\.kill/);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('T50 reminder write: Lockdown is the existing ECP authority and fails closed before scheduler storage', async () => {
  const dataDir = tempDir();
  try {
    const app = createApp({ dataDir });
    const locked = await app.commandRouter.dispatch('lockdown');
    assert.equal(locked.verified, true);
    const scheduled = await app.commandRouter.dispatch('Remind me in 2 minutes to stretch');
    assert.equal(scheduled.verified, false);
    assert.equal(scheduled.ecpDecision, 'deny');
    assert.match(scheduled.summary, /Reminder was not scheduled/);
    assert.equal(fs.existsSync(path.join(dataDir, 'reminders.json')), false);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('T50 app route: app typing is explicitly unsupported and never invokes an action', async () => {
  const dataDir = tempDir();
  try {
    const app = createApp({ dataDir });
    const receipt = await app.commandRouter.dispatch('Type this in Notepad: hello');
    assert.equal(receipt.routeKind, 'unsupported');
    assert.equal(receipt.actionInvoked, null);
    assert.match(receipt.summary, /I can't do that yet/);
    assert.match(receipt.summary, /No text was sent/);
    assert.equal(receipt.verified, false);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
