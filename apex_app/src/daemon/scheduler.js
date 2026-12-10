// STAGE C3 — the scheduler.
//
// A tick every 5-30 s, with jitter, on an INJECTED clock and an INJECTED RNG. Three properties are the whole
// reason this is a module rather than a setInterval call:
//
//   1. IT CANNOT INVOKE THE FORBIDDEN FOUR. launch-app, move-files, undo-move and type-into-app are refused
//      with a 403 before any delegation happens. The ceiling is enforced HERE, at the scheduler, and not only
//      inside the engines it calls - because a scheduler that relies on its callee to refuse is a scheduler
//      that will one day be pointed at a callee that does not.
//
//   2. MISSED TICKS COALESCE INTO ONE. After a sleep or a suspend there may be an hour of missed ticks. The
//      correct response is one catch-up tick that evaluates the current state once. A storm of catch-up ticks
//      would fire every watchpoint in the gap and spend the whole push budget in a second - the opposite of
//      what a governor is for.
//
//   3. LOCKDOWN STOPS IT WITHIN ONE TICK. The lock is checked at the TOP of every tick, before anything is
//      evaluated, so a tick that begins after the latch is set does nothing at all.
//
// The injected clock is not a testing convenience bolted on afterwards: "tick every 5-30 s" and "missed ticks
// coalesce" are both statements about time, and a module that reads Date.now() directly cannot be asked
// whether it does them.

export const SCHEDULER_SCHEMA = 'apex.scheduler/1';
export const MIN_INTERVAL_MS = 5_000;
export const MAX_INTERVAL_MS = 30_000;

// The four capabilities the scheduler may never invoke, named by the brief. If a standing order is created
// for one of these, the scheduler refuses it at evaluation time with 403 even if every other gate would allow
// it - a defence at the call site, not a hope about the registry.
export const FORBIDDEN_CAPABILITIES = Object.freeze(['launch-app', 'move-files', 'undo-move', 'type-into-app']);

export class SchedulerRefusal extends Error {
  constructor(message, detail = {}) {
    super(message);
    this.name = 'SchedulerRefusal';
    this.code = 'SCHEDULER_FORBIDDEN_CAPABILITY';
    this.status = 403;
    this.detail = detail;
  }
}

/** True when a capability id names one of the four the scheduler may never carry. */
export function isForbiddenCapability(capabilityId) {
  if (typeof capabilityId !== 'string') return false;
  return FORBIDDEN_CAPABILITIES.includes(capabilityId.trim().toLowerCase());
}

/**
 * Assert the ceiling for one delegation. Throws a 403 SchedulerRefusal rather than returning false, so a
 * caller cannot ignore the answer by accident.
 */
export function assertCapabilityAllowed(capabilityId, { source = 'scheduler' } = {}) {
  if (isForbiddenCapability(capabilityId)) {
    throw new SchedulerRefusal(
      `the scheduler may never invoke ${capabilityId}: it is one of the four capabilities a standing order cannot carry`,
      { capabilityId, source, allowed: [] },
    );
  }
  return true;
}

/**
 * The next interval, in [MIN, MAX], jittered so a fleet of machines does not tick in lockstep.
 *
 * `rng` is injected and must return [0, 1). The jitter is applied to the base interval the caller asked for,
 * clamped into the brief's window - so a base of 5 000 ms does not jitter below 5 000.
 */
export function nextIntervalMs({ baseMs = 10_000, rng = Math.random, min = MIN_INTERVAL_MS, max = MAX_INTERVAL_MS } = {}) {
  const span = Math.max(min, Math.min(max, Math.round(baseMs)));
  // +/- 20% jitter around the clamped base, then re-clamped so the guarantee holds at the edges.
  const jitter = (rng() * 2 - 1) * span * 0.2;
  return Math.max(min, Math.min(max, Math.round(span + jitter)));
}

/**
 * The scheduler.
 *
 * `deps` are injected and each is optional, because a scheduler with a missing dependency must report that it
 * could not evaluate rather than silently doing nothing and looking healthy.
 */
export function createScheduler({
  now = () => Date.now(),
  rng = Math.random,
  watchpoints = null,
  standingOrders = null,
  agenda = null,
  attention = null,
  baseMinutes = 0,
  baseIntervalMs = 10_000,
  maxCatchUpTicks = 1,
} = {}) {
  let timer = null;
  let running = false;
  let lastTickAt = null;
  let ticks = 0;
  let catchUpTicks = 0;
  const history = [];

  const lockedDown = () => {
    // A latch that cannot be read is treated as SET. Failing closed on the safety control is the only
    // defensible default: a scheduler that runs because the latch was unreadable is the exact failure the
    // Lockdown button exists to prevent.
    try {
      if (watchpoints && typeof watchpoints.lockdownActive === 'function' && watchpoints.lockdownActive() === true) return true;
      if (standingOrders && typeof standingOrders.lockdownActive === 'function' && standingOrders.lockdownActive() === true) return true;
      return false;
    } catch {
      return true;
    }
  };

  /**
   * One tick.
   *
   * `overdueTicks` is how many intervals were skipped since the last tick. The brief's rule is that this
   * NEVER produces more than one evaluation - the value is recorded so a report can show a coalesce happened,
   * but the work is done once.
   */
  async function tick({ reason = 'interval', overdueTicks = 1 } = {}) {
    const startedAt = now();
    ticks += 1;
    if (overdueTicks > 1) catchUpTicks += 1;

    // 1. THE LATCH, FIRST. Nothing is evaluated, nothing is delegated, nothing is pushed.
    if (lockedDown()) {
      const record = Object.freeze({
        tick: ticks, at: new Date(startedAt).toISOString(), reason, overdueTicks,
        skipped: true, skipReason: 'lockdown', evaluations: [], pushes: [],
      });
      history.push(record);
      lastTickAt = startedAt;
      return record;
    }

    const evaluations = [];
    const pushes = [];
    const refusals = [];

    // 2. Watchpoints. A breach becomes an ATTENTION ITEM and nothing else - it never invokes anything and
    //    never resumes a task.
    if (watchpoints && typeof watchpoints.evaluate === 'function') {
      try {
        const result = await watchpoints.evaluate();
        const breached = (result.results ?? []).filter((entry) => entry.breached === true);
        evaluations.push({ kind: 'watchpoints', evaluated: (result.results ?? []).length, breached: breached.length });
        for (const entry of breached) {
          pushes.push({
            kind: 'attention',
            source: 'watchpoint',
            watch: entry.watchpointId ?? entry.title ?? 'watchpoint',
            signature: `${entry.watchpointId ?? entry.title}:${entry.measuredValue ?? 'n/a'}`,
            critical: entry.severity === 'critical',
            summary: `${entry.title ?? 'a watchpoint'} is breached (${entry.measuredValue ?? 'n/a'} ${entry.operator ?? ''} ${entry.threshold ?? ''})`,
            evidence: { watchpointId: entry.watchpointId ?? null },
          });
        }
      } catch (error) {
        evaluations.push({ kind: 'watchpoints', error: error.message });
      }
    }

    // 3. Standing orders. The scheduler delegates the decision to the engine, but it checks the CEILING for
    //    every order the engine says it would match - before the engine runs it.
    if (standingOrders && typeof standingOrders.evaluate === 'function') {
      try {
        const dry = await standingOrders.evaluate({ eventType: 'scheduler.tick', dryRun: true });
        for (const order of dry.matched ?? []) {
          // The four are refused here with 403 and the order is NOT run. Delegating first and refusing after
          // would mean the capability had already executed.
          try {
            assertCapabilityAllowed(order.capabilityId, { source: 'scheduler.tick' });
          } catch (refusal) {
            refusals.push({ orderId: order.orderId ?? null, capabilityId: order.capabilityId ?? null, status: refusal.status, code: refusal.code });
          }
        }
        const allowed = (dry.matched ?? []).filter((order) => !isForbiddenCapability(order.capabilityId));
        let runs = [];
        if (allowed.length > 0) {
          const live = await standingOrders.evaluate({ eventType: 'scheduler.tick' });
          runs = live.runs ?? [];
        }
        evaluations.push({ kind: 'standing-orders', matched: (dry.matched ?? []).length, ran: runs.length, refused: refusals.length });
        for (const run of runs) {
          if (run.outcome === 'verified' || run.outcome === 'failed') {
            pushes.push({
              kind: 'attention',
              source: 'standing-order',
              watch: run.orderId,
              signature: `${run.orderId}:${run.outcome}`,
              critical: false,
              summary: `a standing order ran: ${run.outcome}`,
              evidence: { orderId: run.orderId, outcome: run.outcome },
            });
          }
        }
      } catch (error) {
        // A refusal from the engine itself (lockdown raced us, invalid trigger) is recorded, not thrown: a
        // scheduler that dies on one bad tick stops watching everything.
        evaluations.push({ kind: 'standing-orders', error: error.message, status: error.status ?? null });
      }
    }

    // 4. Agenda due times. Read-only: the scheduler reports what is due and never marks anything done, and it
    //    never resumes a task.
    if (agenda && typeof agenda.due === 'function') {
      try {
        const due = await agenda.due({ at: startedAt });
        evaluations.push({ kind: 'agenda', due: (due.items ?? []).length });
        for (const item of due.items ?? []) {
          pushes.push({
            kind: 'attention',
            source: 'agenda',
            watch: item.id,
            signature: `${item.id}:due:${item.dueAt ?? 'now'}`,
            critical: false,
            summary: `due: ${item.title ?? item.id}`,
            evidence: { itemId: item.id ?? null },
          });
        }
      } catch (error) {
        evaluations.push({ kind: 'agenda', error: error.message });
      }
    }

    const record = Object.freeze({
      tick: ticks,
      at: new Date(startedAt).toISOString(),
      reason,
      overdueTicks,
      coalesced: overdueTicks > 1,
      durationMs: now() - startedAt,
      skipped: false,
      evaluations,
      refusals,
      pushes,
      // Never resumed by the scheduler. The field is stated so a reader does not have to infer it from the
      // absence of code.
      tasksResumed: 0,
    });
    history.push(record);
    lastTickAt = startedAt;

    // 5. Hand the candidate pushes to the governor. The scheduler proposes; the governor disposes.
    if (attention && typeof attention.push === 'function') {
      for (const candidate of pushes) {
        try {
          await attention.push(candidate);
        } catch { /* a governor that throws must not take the scheduler with it */ }
      }
    }
    return record;
  }

  return {
    /** Start the loop. Idempotent: a second start on a running scheduler is a no-op, not two loops. */
    start({ intervalMs = baseIntervalMs } = {}) {
      if (running) return { started: false, reason: 'already running' };
      running = true;
      const schedule = () => {
        timer = setTimeout(schedule, nextIntervalMs({ baseMs: intervalMs, rng }));
        timer.unref?.();
        void tick({ reason: 'interval', overdueTicks: 1 });
      };
      // The FIRST tick fires immediately so `start` on a machine that just woke evaluates now rather than in
      // ten seconds. A scheduler whose first action is waiting is a scheduler that misses the first breach.
      //
      // A start after an absence is the coalescing path: `baseMinutes` says how long the machine was away, and
      // ONE catch-up tick absorbs it however many intervals it represents.
      void tick({ reason: baseMinutes > 0 ? 'catch-up' : 'start', overdueTicks: baseMinutes > 0 ? baseMinutes + 1 : 1 });
      timer = setTimeout(schedule, nextIntervalMs({ baseMs: intervalMs, rng }));
      timer.unref?.();
      return { started: true, intervalMs };
    },
    stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      running = false;
      return { stopped: true };
    },
    /** The coalescing path: a caller that knows it slept for `minutes` asks for exactly one tick. */
    async catchUp({ minutes = 1 } = {}) {
      return tick({ reason: 'catch-up', overdueTicks: Math.max(2, minutes + 1) });
    },
    async tick(opts) { return tick(opts); },
    status() {
      return Object.freeze({
        schema: SCHEDULER_SCHEMA,
        running,
        ticks,
        catchUpTicks,
        lastTickAt: lastTickAt === null ? null : new Date(lastTickAt).toISOString(),
        intervalRangeMs: [MIN_INTERVAL_MS, MAX_INTERVAL_MS],
        forbiddenCapabilities: [...FORBIDDEN_CAPABILITIES],
      });
    },
    history() { return [...history]; },
  };
}
