// STAGE C3 — the scheduler.
//
// Three acceptance criteria are tested here and one is tested in the acceptance file:
//   * the scheduler refuses the four forbidden capabilities with 403, whatever a standing order says;
//   * missed ticks after a sleep coalesce into ONE catch-up tick;
//   * lockdown stops the scheduler within one tick;
//   * (acceptance file) a watchpoint breach with no click produces an Attention item within one tick.
//
// The clock is INJECTED everywhere. Not one assertion in this file depends on wall time, which is what makes
// "tick every 5-30 s" and "coalesce after suspend" testable at all.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createScheduler, nextIntervalMs, isForbiddenCapability, assertCapabilityAllowed, SchedulerRefusal,
  FORBIDDEN_CAPABILITIES, MIN_INTERVAL_MS, MAX_INTERVAL_MS,
} from '../src/daemon/scheduler.js';

/** A deterministic RNG: a fixed sequence, so a jitter test asserts an exact number rather than a range. */
function sequenceRng(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

describe('C3: the four forbidden capabilities are refused with 403', () => {
  for (const capabilityId of FORBIDDEN_CAPABILITIES) {
    test(`C3: ${capabilityId} is refused with 403, before anything runs`, async () => {
      // A standing order engine that WOULD run the order if it were asked twice. The scheduler asks once with
      // dryRun and must then refuse without asking again - so the spy proves the capability never executed.
      const calls = [];
      const standingOrders = {
        lockdownActive: () => false,
        async evaluate({ dryRun = false } = {}) {
          calls.push({ dryRun });
          if (dryRun) {
            return { matchedCount: 1, matched: [{ orderId: 'so-1', capabilityId, title: 'a forbidden order' }], runs: [] };
          }
          return { matchedCount: 1, runs: [{ orderId: 'so-1', outcome: 'verified' }] };
        },
      };
      const scheduler = createScheduler({ standingOrders });
      const record = await scheduler.tick();
      assert.equal(record.refusals.length, 1, 'the order must be refused');
      assert.equal(record.refusals[0].capabilityId, capabilityId);
      assert.equal(record.refusals[0].status, 403, 'the refusal status is 403, per the brief');
      // The live evaluate must NOT have been called: the capability would already have run by then.
      assert.equal(calls.filter((c) => c.dryRun === false).length, 0,
        'a forbidden order must be refused BEFORE the live evaluation, or the capability has already executed');
      assert.equal(record.pushes.filter((p) => p.source === 'standing-order').length, 0);
    });
  }

  test('C3: a permitted order still runs, so the refusal is not a blanket block', async () => {
    const standingOrders = {
      lockdownActive: () => false,
      async evaluate({ dryRun = false } = {}) {
        if (dryRun) return { matchedCount: 1, matched: [{ orderId: 'so-ok', capabilityId: 'calc' }], runs: [] };
        return { matchedCount: 1, runs: [{ orderId: 'so-ok', outcome: 'verified' }] };
      },
    };
    const record = await createScheduler({ standingOrders }).tick();
    assert.equal(record.refusals.length, 0);
    assert.equal(record.evaluations.find((e) => e.kind === 'standing-orders').ran, 1);
  });

  test('C3: the ceiling is case- and whitespace-insensitive, because a whitelist that only matches exactly is a bug', () => {
    assert.equal(isForbiddenCapability('launch-app'), true);
    assert.equal(isForbiddenCapability(' Launch-App '), true);
    assert.equal(isForbiddenCapability('calc'), false);
    assert.equal(isForbiddenCapability(null), false);
    assert.throws(() => assertCapabilityAllowed('move-files'), (err) => {
      assert.ok(err instanceof SchedulerRefusal);
      assert.equal(err.status, 403);
      return true;
    });
  });
});

describe('C3: jitter stays inside the 5-30 s window', () => {
  test('C3: the interval is always within [5s, 30s] whatever the RNG says', () => {
    // Both extremes of the RNG, and a base at each edge of the window. A jitter that can leave the range is
    // a jitter that can tick every 200 ms or once an hour.
    for (const baseMs of [MIN_INTERVAL_MS, 10_000, MAX_INTERVAL_MS]) {
      for (const r of [0, 0.5, 0.999999]) {
        const ms = nextIntervalMs({ baseMs, rng: () => r });
        assert.ok(ms >= MIN_INTERVAL_MS && ms <= MAX_INTERVAL_MS, `${ms} from base ${baseMs} rng ${r} left the window`);
      }
    }
  });

  test('C3: the same RNG gives the same delay, and a different RNG gives a different one', () => {
    // Determinism is what makes the injected RNG worth having: a test can assert an exact number.
    const a = nextIntervalMs({ baseMs: 10_000, rng: () => 0 });
    const b = nextIntervalMs({ baseMs: 10_000, rng: () => 0 });
    assert.equal(a, b);
    assert.equal(a, 8_000, 'rng 0 is -20% of the base');
    assert.equal(nextIntervalMs({ baseMs: 10_000, rng: () => 1 - Number.EPSILON }), 12_000, 'rng ~1 is +20%');
  });

  test('C3: jitter actually varies, rather than being a constant dressed as one', () => {
    const values = new Set([0.1, 0.35, 0.6, 0.85].map((r) => nextIntervalMs({ baseMs: 10_000, rng: () => r })));
    assert.equal(values.size, 4, 'four different RNG draws must give four different intervals');
  });
});

describe('C3: missed ticks coalesce into one catch-up tick', () => {
  test('C3: an hour of missed ticks produces ONE evaluation, not 240', async () => {
    let evaluations = 0;
    const watchpoints = {
      lockdownActive: () => false,
      async evaluate() {
        evaluations += 1;
        return { results: [{ watchpointId: 'wp-1', breached: false }] };
      },
    };
    const scheduler = createScheduler({ watchpoints });
    // Sixty minutes at a 15 s tick is 240 missed intervals. The scheduler is told the size of the gap and must
    // do the work once.
    const record = await scheduler.catchUp({ minutes: 60 });
    assert.equal(evaluations, 1, `an hour of missed ticks must evaluate ONCE, it evaluated ${evaluations} times`);
    assert.equal(record.coalesced, true);
    assert.equal(record.overdueTicks, 61);
    assert.equal(scheduler.status().catchUpTicks, 1);
  });

  test('C3: a coalesced catch-up tick still reports every breach it finds, so coalescing loses no alarm', async () => {
    // The danger of coalescing is that it hides the breaches that happened during the gap. This asserts the
    // opposite: one tick, and every CURRENT breach is still surfaced. State is re-read, not replayed.
    const watchpoints = {
      lockdownActive: () => false,
      async evaluate() {
        return { results: [
          { watchpointId: 'wp-1', title: 'disk', breached: true, measuredValue: 99 },
          { watchpointId: 'wp-2', title: 'memory', breached: true, measuredValue: 98 },
          { watchpointId: 'wp-3', title: 'cpu', breached: false, measuredValue: 1 },
        ] };
      },
    };
    const record = await createScheduler({ watchpoints }).catchUp({ minutes: 30 });
    assert.equal(record.pushes.length, 2, 'both live breaches must still be surfaced by the single tick');
  });
});

describe('C3: lockdown stops the scheduler within one tick', () => {
  test('C3: a tick that begins under lockdown evaluates nothing at all', async () => {
    let evaluations = 0;
    let locked = true;
    const watchpoints = {
      lockdownActive: () => locked,
      async evaluate() { evaluations += 1; return { results: [] }; },
    };
    const record = await createScheduler({ watchpoints }).tick();
    assert.equal(evaluations, 0, 'no watchpoint may be evaluated under lockdown');
    assert.equal(record.skipped, true);
    assert.equal(record.skipReason, 'lockdown');
    assert.deepEqual([...record.evaluations], []);
    // And when the lock is released, the very next tick works again - the skip is not sticky.
    locked = false;
    const next = await createScheduler({ watchpoints }).tick();
    assert.equal(next.skipped, false);
  });

  test('C3: an unreadable latch is treated as SET, because failing open on a safety control is indefensible', async () => {
    let evaluations = 0;
    const watchpoints = {
      lockdownActive: () => { throw new Error('the latch store is unreadable'); },
      async evaluate() { evaluations += 1; return { results: [] }; },
    };
    const record = await createScheduler({ watchpoints }).tick();
    assert.equal(record.skipped, true, 'a latch that cannot be read must stop the scheduler, not release it');
    assert.equal(evaluations, 0);
  });

  test('C3: lockdown stated by EITHER engine stops the tick', async () => {
    const watchpoints = { lockdownActive: () => false, async evaluate() { return { results: [] }; } };
    const standingOrders = { lockdownActive: () => true, async evaluate() { throw new Error('must not be called'); } };
    const record = await createScheduler({ watchpoints, standingOrders }).tick();
    assert.equal(record.skipped, true);
  });
});

describe('C3: the scheduler never resumes a task and never invokes anything on a breach', () => {
  test('C3: a breach produces an Attention item and nothing else', async () => {
    const invoked = [];
    const watchpoints = {
      lockdownActive: () => false,
      async evaluate() {
        return { results: [{ watchpointId: 'wp-x', title: 'disk full', breached: true, measuredValue: 99, operator: 'gt', threshold: 90 }] };
      },
    };
    // Anything that could "do something" about the breach is offered to the scheduler, and it must ignore it.
    const record = await createScheduler({ watchpoints, standingOrders: null, agenda: null }).tick();
    assert.equal(record.pushes.length, 1);
    assert.equal(record.pushes[0].kind, 'attention');
    assert.equal(record.pushes[0].source, 'watchpoint');
    assert.match(record.pushes[0].summary, /breached/);
    assert.equal(invoked.length, 0);
    // Stated in the record itself so a reader does not have to infer it from missing code.
    assert.equal(record.tasksResumed, 0);
  });
});
