// PRIORITY 3, 4, 5, 6 — Opt-in daemon, persistent proactive pushes, /scene & identity, /desk readiness.
// Note: Clock-accelerated rate-limit tests below use an injected clock and are labeled SIMULATED.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createOptInDaemonController,
  PersistentPushGovernor,
} from '../src/daemon/opt-in-governor.js';
import { resolveIdentity, SCENE_CSS } from '../src/ui/scene.js';
import { DESK_CSS } from '../src/ui/desk.js';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('P3-DAEMON-OPTIN: defaults to opted out, persists opt-in/opt-out across restarts, idempotent start/stop', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p3-optin-'));
  try {
    let starts = 0;
    let stops = 0;
    const d1 = createOptInDaemonController({ dataDir: tmp, onStart: () => { starts += 1; }, onStop: () => { stops += 1; } });

    // Default off — no hidden auto-enablement
    assert.equal(d1.status().optedIn, false);
    const blocked = d1.start();
    assert.equal(blocked.ok, false);
    assert.equal(blocked.code, 'NOT_OPTED_IN');
    assert.equal(starts, 0);

    // Explicit opt-in + idempotent start
    assert.equal(d1.optIn().optedIn, true);
    assert.equal(d1.start().code, 'STARTED');
    assert.equal(d1.start().code, 'ALREADY_RUNNING');
    assert.equal(starts, 1);

    // Restart controller on same dataDir — opt-in persisted
    const d2 = createOptInDaemonController({ dataDir: tmp });
    assert.equal(d2.status().optedIn, true);
    assert.equal(d2.start().code, 'STARTED');
    assert.equal(d2.stop().code, 'STOPPED');
    assert.equal(d2.stop().code, 'ALREADY_STOPPED');

    // Opt-out stops running daemon and persists
    d2.start();
    d2.optOut();
    assert.equal(d2.status().optedIn, false);
    assert.equal(d2.status().running, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P3-PUSH-RATE-LIMIT [SIMULATED CLOCK]: enforces hard max 3/hour across daemon restarts, deduplicates, and audits reasons', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p3-push-'));
  try {
    let clockMs = Date.UTC(2026, 11, 11, 10, 0, 0);
    const g1 = new PersistentPushGovernor({ dataDir: tmp, now: () => clockMs });

    // 1st push admitted
    assert.equal(g1.evaluate({ watch: 'cpu', signature: 'sig-1' }).admitted, true);
    // Duplicate signature suppressed
    const dup = g1.evaluate({ watch: 'cpu', signature: 'sig-1' });
    assert.equal(dup.admitted, false);

    // 2nd and 3rd pushes admitted
    clockMs += 5 * 60_000;
    assert.equal(g1.evaluate({ watch: 'disk', signature: 'sig-2' }).admitted, true);
    clockMs += 5 * 60_000;
    assert.equal(g1.evaluate({ watch: 'mem', signature: 'sig-3' }).admitted, true);

    // Simulate daemon restart — new governor instance on same dataDir
    const g2 = new PersistentPushGovernor({ dataDir: tmp, now: () => clockMs });
    // 4th push in rolling hour MUST be refused across restart
    const fourth = g2.evaluate({ watch: 'net', signature: 'sig-4' });
    assert.equal(fourth.admitted, false);

    // Advance past 1 hour from 1st push -> budget frees up
    clockMs += 55 * 60_000;
    const afterWindow = g2.evaluate({ watch: 'net', signature: 'sig-5' });
    assert.equal(afterWindow.admitted, true);

    // Audit file records emitted/suppressed reasons
    const auditLines = fs.readFileSync(path.join(tmp, 'push-governor-audit.jsonl'), 'utf8').trim().split('\n');
    assert.ok(auditLines.length >= 5);
    const parsed = auditLines.map((l) => JSON.parse(l));
    assert.ok(parsed.every((e) => typeof e.reason === 'string' && typeof e.admitted === 'boolean'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('P4-P5-P6: /scene measured-label fixed, identity preserves EDITH+ENGAGED with no Her, /desk remains provisional with palette', () => {
  // P4: measurednow label fixed with separator
  assert.match(SCENE_CSS, /\.module-stamp::before\s*\{\s*content:\s*attr\(data-tier\)\s*" · ";\s*\}/);

  // P5: no "Her" anywhere in scene.js or desk.js
  const sceneSrc = fs.readFileSync(path.join(APP_ROOT, 'src', 'ui', 'scene.js'), 'utf8');
  const deskSrc = fs.readFileSync(path.join(APP_ROOT, 'src', 'ui', 'desk.js'), 'utf8');
  assert.doesNotMatch(sceneSrc, /['"]Her['"]/);
  assert.doesNotMatch(deskSrc, /['"]Her['"]/);

  // P5: EDITH (overwatch) + ENGAGED combined state when lockdown + critical incident are both active
  const combined = resolveIdentity({
    lockdown: true,
    incident: true,
    standingOrderRunning: false,
  });
  assert.equal(combined.id, 'overwatch');
  assert.equal(combined.statusMode, 'ENGAGED');

  // P6: /desk remains explicitly provisional and uses exact palette
  assert.match(deskSrc, /data-provisional="true"/);
  assert.match(deskSrc, /PROVISIONAL/);
  assert.match(DESK_CSS, /#05080F/i);
  assert.match(DESK_CSS, /#00E5FF/i);
});
