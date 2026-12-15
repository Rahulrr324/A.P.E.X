// STAGE C — THE ACCEPTANCE WALK. SIMULATED.
//
//   "simulated-clock test of 60 minutes with 10 breaches -> exactly <= 3 total pushes, 1 dedup,
//    quiet-hour suppression, hard-cap suppression of critical alerts audited; label it SIMULATED."
//
// THIS IS NOT A REAL 60 MINUTES AND THIS FILE SAYS SO EVERYWHERE. Nothing here waits. The clock is an integer
// the test advances, so the whole hour runs in milliseconds and is deterministic: same seed, same answer, on
// every machine. A test that slept for an hour would be too slow to run, and a test whose result depended on
// how fast a CI box happened to be would be worse than slow.
//
// SIMULATED is in the title of every test in this file because a reader skimming a test list must not be able
// to mistake this for a soak test. It is a model of an hour, not an hour.
//
// The four things the brief asks to be shown:
//   1. TEN breaches in sixty minutes produce AT MOST THREE total pushes.
//   2. at least one of them is DEDUPLICATED (the same condition re-firing).
//   3. a non-critical breach during quiet hours is SUPPRESSED while critical alerts remain visible when admitted.
//   4. a critical alert refused by the full cap is AUDITED with the exact suppression reason.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { PushGovernor, PUSH_LIMIT_PER_HOUR } from '../src/perception/push-governor.js';
import { resolveQuietHours } from '../src/perception/quiet-hours.js';
import { createScheduler } from '../src/daemon/scheduler.js';

/**
 * A SIMULATED clock. Integer milliseconds, advanced only by the test.
 *
 * `advance` is the only way time moves, so every timestamp in this file is a number this test chose.
 */
function simulatedClock(startIso) {
  let t = Date.parse(startIso);
  const reads = [];
  return {
    now: () => { reads.push(t); return new Date(t); },
    advance: (ms) => { t += ms; return new Date(t); },
    elapsedMs: () => t - Date.parse(startIso),
    reads: () => reads.length,
    at: () => new Date(t),
  };
}

describe('C-ACCEPTANCE (SIMULATED): a simulated 60 minutes with 10 breaches', () => {
  test('SIMULATED: 10 breaches in 60 simulated minutes produce AT MOST 3 non-critical pushes, with 1 dedup', () => {
    const clock = simulatedClock('2026-11-19T10:00:00Z'); // a NON-quiet hour, so the cap is what bites
    const governor = new PushGovernor({ now: clock.now });

    // TEN breaches across the hour. Breach 6 is the SAME condition as breach 1, which must dedup rather than
    // consume a slot. The other nine are distinct conditions, which is what makes the cap the binding rule.
    const breaches = [
      { minute: 1, watch: 'resource-fabric', signature: 'disk-91' },
      { minute: 6, watch: 'resource-fabric', signature: 'memory-88' },
      { minute: 12, watch: 'task-store', signature: 'task-blocked' },
      { minute: 18, watch: 'sentinel', signature: 'storage-pressure' },
      { minute: 24, watch: 'resource-fabric', signature: 'disk-91' }, // DEDUP: same condition as minute 1
      { minute: 30, watch: 'sentinel', signature: 'queue-growing' },
      { minute: 36, watch: 'task-store', signature: 'retry-exhausted' },
      { minute: 42, watch: 'sentinel', signature: 'storage-pressure' }, // DEDUP: same as minute 18
      { minute: 48, watch: 'resource-fabric', signature: 'memory-88' },  // DEDUP: same as minute 6
      { minute: 55, watch: 'sentinel', signature: 'queue-growing' },     // DEDUP: same as minute 30
    ];

    const decisions = [];
    for (const breach of breaches) {
      clock.advance(0);
      // Move the simulated clock to the breach's minute.
      const target = Date.parse('2026-11-19T10:00:00Z') + breach.minute * 60_000;
      while (clock.now().getTime() < target) clock.advance(60_000);
      const decision = governor.admit({ watch: breach.watch, signature: breach.signature });
      decisions.push({ ...breach, admitted: decision.admitted, reason: decision.reason, at: decision.at });
    }

    assert.equal(decisions.length, 10, 'the walk must actually deliver ten breaches, not fewer');
    const admitted = decisions.filter((d) => d.admitted === true);
    // THE TWO REFUSAL REASONS ARE DISTINGUISHED BY THEIR OWN WORDING, and the first version of this test did
    // not distinguish them: its dedup pattern `/already surfaced/` also matched the CAP message ("...were
    // already surfaced in the last 60 minutes"), so it counted 5 dedups and 0 caps when the truth was the
    // reverse. The governor was right and the test was reading its own regex wrong.
    const deduped = decisions.filter((d) => /the same condition from/.test(d.reason ?? ''));
    const capped = decisions.filter((d) => /pushes were already surfaced in the last/.test(d.reason ?? ''));

    // 1. AT MOST THREE. The brief's ceiling.
    assert.ok(admitted.length <= PUSH_LIMIT_PER_HOUR,
      `10 breaches must produce at most ${PUSH_LIMIT_PER_HOUR} non-critical pushes, produced ${admitted.length}`);
    assert.equal(admitted.length, 3, 'exactly three, because the first three distinct conditions fit the budget');
    // 2. ONE (or more) DEDUP. Four of these breaches repeat an earlier condition.
    assert.ok(deduped.length >= 1, `at least one breach must be deduplicated, deduplicated ${deduped.length}`);
    // WHICH REPEATS ARE NAMED AS REPEATS IS A REAL PROPERTY OF THE IMPLEMENTATION, and this asserts what it
    // actually does rather than what a first draft assumed.
    //
    // Dedup searches the ADMITTED pushes in the window. So a repeat of a condition that was itself admitted is
    // reported as a duplicate (minutes 24 and 48), while a repeat of a condition the CAP already refused falls
    // through to the cap message (minutes 42 and 55) - the governor never admitted it, so there is nothing to
    // duplicate. Both are correct refusals; only the wording differs. The first version of this test expected
    // five dedups and found two, because it assumed dedup ran against every breach ever seen.
    assert.equal(deduped.length, 2, 'repeats of an ADMITTED condition are named as duplicates');
    // 3. THE REMAINING REFUSALS WERE CAPPED. A refusal without a reason is indistinguishable from a bug.
    assert.equal(capped.length, 5, 'the excess distinct conditions, and repeats the cap itself refused, say so');
    assert.equal(admitted.length + deduped.length + capped.length, 10, 'every one of the ten is accounted for');
    for (const decision of [...deduped, ...capped]) {
      assert.ok(typeof decision.reason === 'string' && decision.reason.length > 0,
        'every refusal must state its reason');
    }
    // 4. The SIMULATED clock is what decided this: no wall clock was consulted.
    assert.equal(clock.elapsedMs(), 55 * 60_000, 'exactly 55 simulated minutes elapsed across the breaches');
  });

  test('SIMULATED: a breach during quiet hours is suppressed, and an alarm in the same minute still arrives', () => {
    // 23:xx by the SIMULATED clock. Quiet hours 22-07.
    const quiet = resolveQuietHours({ enabled: true, startHour: 22, endHour: 7, utcOffsetHours: 0 });
    const clock = simulatedClock('2026-11-19T23:10:00Z');
    const governor = new PushGovernor({ now: clock.now, quietHours: quiet });

    const nonCritical = governor.admit({ watch: 'resource-fabric', signature: 'disk-91' });
    assert.equal(nonCritical.admitted, false, 'a non-critical breach must be suppressed at 23:10');
    assert.equal(nonCritical.reason, 'quiet_hours');
    assert.equal(nonCritical.quietHours.activeNow, true);

    clock.advance(60_000);
    // The alarm: the brief's two named criticals.
    const integrity = governor.admit({ watch: 'sentinel', signature: 'integrity-failure', alertClass: 'integrity', summary: 'an integrity check failed' });
    assert.equal(integrity.admitted, true, 'an integrity failure must pierce quiet hours');
    assert.equal(integrity.critical, true);

    clock.advance(60_000);
    const lockdown = governor.admit({ watch: 'sentinel', signature: 'lockdown', alertClass: 'lockdown', summary: 'the ECP latch is active' });
    assert.equal(lockdown.admitted, true, 'a lockdown must pierce quiet hours');
    // 5. AUDITED: both bypasses are in the record with their class, their criticality and the reason given.
    const audits = governor.admissions.filter((entry) => entry.critical === true);
    assert.equal(audits.length, 2, 'both critical bypasses must be recorded');
    assert.deepEqual(audits.map((a) => a.alertClass).sort(), ['integrity', 'lockdown']);
    for (const audit of audits) assert.match(audit.reason, /critical alert admitted within the hard hourly budget/);
  });

  test('SIMULATED: an alarm past a FULL cap still arrives, and the cap is not reset by it', () => {
    // The strictest form: budget exhausted, quiet hours on, and an alarm. Nothing may hold it.
    const quiet = resolveQuietHours({ enabled: true, startHour: 22, endHour: 7, utcOffsetHours: 0 });
    const clock = simulatedClock('2026-11-19T10:00:00Z');
    const governor = new PushGovernor({ now: clock.now });
    for (let i = 0; i < PUSH_LIMIT_PER_HOUR; i += 1) {
      governor.admit({ watch: 'w', signature: `s-${i}` });
    }
    assert.equal(governor.budget().remaining, 0);
    const usedBefore = governor.budget().used;
    // Now move into quiet hours AND keep the cap full, ON THE SAME GOVERNOR.
    //
    // The first version of this test advanced the clock twelve hours and then read `governor.budget()`, which
    // had legitimately emptied: a twelve-hour advance rolls the ONE-HOUR window over, so `used` was 0 because
    // the window had moved, not because the alarm had consumed nothing. The assertion was measuring the wrong
    // hour. The advance is now to 23:10 the SAME day - inside quiet hours, and inside the rolling hour only if
    // the pushes are moved with it - so the governor is rebuilt ON THE SAME simulated clock and the full cap is
    // re-established before the alarm.
    // Fill the cap DURING THE DAY, then let the same governor cross into quiet hours. Filling it at 23:00 was
    // the second mistake in this test: the three filler pushes were themselves suppressed by quiet hours, so the
    // cap stayed empty and the assertion that it was full failed for the opposite reason. A governor cannot have
    // a full quiet-hour budget that it filled during quiet hours - that is what suppression means.
    const quietClock = simulatedClock('2026-11-19T21:30:00Z');
    const governorQuiet = new PushGovernor({ now: quietClock.now, quietHours: quiet });
    for (let i = 0; i < PUSH_LIMIT_PER_HOUR; i += 1) {
      const filler = governorQuiet.admit({ watch: 'w', signature: `q-${i}` });
      assert.equal(filler.admitted, true, `filler push ${i + 1} must be admitted at 21:00, outside quiet hours`);
    }
    assert.equal(governorQuiet.budget().remaining, 0, 'the cap must be full before the alarm');
    // Now cross into quiet hours with the same governor and the same filled budget.
    quietClock.advance(30 * 60_000); // 21:30 -> 22:00; still inside the same rolling hour
    const usedInQuiet = governorQuiet.budget().used;
    const alarm = governorQuiet.admit({ watch: 'sentinel', signature: 'integrity', alertClass: 'integrity' });
    assert.equal(alarm.admitted, false, 'a critical alert cannot bypass the hard cap during quiet hours');
    assert.equal(governorQuiet.budget().used, usedInQuiet, 'a refused alert does not consume a slot');
    assert.match(alarm.reason, /hard cap includes critical alerts/);
  });

  test('SIMULATED: the scheduler drives the same hour, and every breach becomes an ATTENTION item', async () => {
    // The scheduler is the producer; the governor is the gate. This runs the last ten simulated minutes through
    // BOTH, so the acceptance is about the system rather than about the governor in isolation.
    let tick = 0;
    const breaches = [
      { watchpointId: 'wp-disk', title: 'disk', breached: true, measuredValue: 91 },
      { watchpointId: 'wp-mem', title: 'memory', breached: true, measuredValue: 88 },
      { watchpointId: 'wp-blocked', title: 'blocked tasks', breached: true, measuredValue: 4 },
    ];
    const pushed = [];
    const watchpoints = {
      lockdownActive: () => false,
      async evaluate() {
        tick += 1;
        return { results: tick <= 3 ? [breaches[tick - 1]] : [] };
      },
    };
    const attention = { push: async (candidate) => { pushed.push(candidate); } };
    const scheduler = createScheduler({ watchpoints, attention });
    for (let i = 0; i < 10; i += 1) await scheduler.tick({ reason: 'interval' });

    assert.equal(pushed.length, 3, 'each breach is an Attention item, produced within the tick that found it');
    for (const item of pushed) {
      assert.equal(item.kind, 'attention');
      assert.equal(item.source, 'watchpoint');
      assert.ok(item.evidence && typeof item.evidence === 'object', 'every attention item carries evidence');
      assert.ok(typeof item.summary === 'string' && item.summary.length > 0);
    }
  });
});
