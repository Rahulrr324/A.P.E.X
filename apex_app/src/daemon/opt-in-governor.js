// PRIORITY 3 — Opt-in daemon lifecycle and persistent proactive push governance.
//
// Guarantees:
//   - Daemon opt-in is EXPLICIT and persisted across restarts (default: opted out, no hidden auto-enable).
//   - Idempotent opt-in / opt-out and start / stop.
//   - Proactive push governor enforces a hard max of 3 non-critical pushes per rolling hour,
//     persisted across daemon restarts, deduplicating repeated signals and respecting quiet/disabled state.
//   - Records why each push was emitted or suppressed without logging sensitive contents.

import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PushGovernor, PUSH_LIMIT_PER_HOUR, PUSH_WINDOW_MS } from '../perception/push-governor.js';

export const OPT_IN_SCHEMA = 'apex.daemon.opt-in/1';

function atomicWriteJson(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, filePath);
}

/**
 * Persistent explicit opt-in / opt-out state for the background daemon.
 * Never auto-enables on construction.
 */
export class DaemonOptInStore {
  constructor({ dataDir, now = () => Date.now() }) {
    this.filePath = join(dataDir, 'daemon-opt-in.json');
    this.now = now;
  }

  read() {
    if (!existsSync(this.filePath)) {
      return { schema: OPT_IN_SCHEMA, optedIn: false, updatedAt: null, reason: 'default_off' };
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8'));
      return {
        schema: OPT_IN_SCHEMA,
        optedIn: parsed?.optedIn === true,
        updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : null,
        reason: typeof parsed?.reason === 'string' ? parsed.reason : null,
      };
    } catch {
      return { schema: OPT_IN_SCHEMA, optedIn: false, updatedAt: null, reason: 'corrupt_default_off' };
    }
  }

  optIn({ reason = 'owner_opt_in' } = {}) {
    const current = this.read();
    if (current.optedIn) return { ...current, changed: false };
    const next = {
      schema: OPT_IN_SCHEMA,
      optedIn: true,
      updatedAt: new Date(this.now()).toISOString(),
      reason,
    };
    atomicWriteJson(this.filePath, next);
    return { ...next, changed: true };
  }

  optOut({ reason = 'owner_opt_out' } = {}) {
    const current = this.read();
    if (!current.optedIn) return { ...current, changed: false };
    const next = {
      schema: OPT_IN_SCHEMA,
      optedIn: false,
      updatedAt: new Date(this.now()).toISOString(),
      reason,
    };
    atomicWriteJson(this.filePath, next);
    return { ...next, changed: true };
  }
}

/**
 * Persistent proactive push governor that survives daemon restarts.
 * Enforces hard max 3 pushes per rolling hour, deduplication, and quiet/disabled checks.
 * Audits why each push was emitted or suppressed without logging sensitive contents.
 */
export class PersistentPushGovernor {
  constructor({
    dataDir,
    now = () => Date.now(),
    limit = PUSH_LIMIT_PER_HOUR,
    windowMs = PUSH_WINDOW_MS,
    quietHours = null,
    enabled = true,
  }) {
    this.dataDir = dataDir;
    this.statePath = join(dataDir, 'push-governor-state.json');
    this.auditPath = join(dataDir, 'push-governor-audit.jsonl');
    this.now = now;
    this.enabled = enabled;
    this.governor = new PushGovernor({
      now: () => new Date(this.now()),
      limit,
      windowMs,
      quietHours,
    });
    this.#loadState();
  }

  #loadState() {
    if (!existsSync(this.statePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.statePath, 'utf8'));
      if (Array.isArray(parsed?.admissions)) {
        this.governor.admissions = parsed.admissions;
      }
      if (Number.isInteger(parsed?.sequence)) {
        this.governor.sequence = parsed.sequence;
      }
    } catch {
      // Corrupt state falls back to empty rather than crashing.
    }
  }

  #saveState() {
    atomicWriteJson(this.statePath, {
      sequence: this.governor.sequence,
      admissions: this.governor.admissions,
    });
  }

  #auditDecision({ watch, signature, admitted, reason, critical }) {
    // Record WHY a push was emitted or suppressed — never log sensitive body/summary contents.
    const entry = {
      at: new Date(this.now()).toISOString(),
      watch,
      signature,
      admitted,
      reason,
      critical: critical === true,
    };
    mkdirSync(dirname(this.auditPath), { recursive: true });
    appendFileSync(this.auditPath, `${JSON.stringify(entry)}\n`);
    return entry;
  }

  evaluate({ watch, signature, critical = false, alertClass = null } = {}) {
    if (!this.enabled && !critical) {
      const decision = { admitted: false, reason: 'proactive_pushes_disabled' };
      this.#auditDecision({ watch, signature, admitted: false, reason: decision.reason, critical });
      return decision;
    }
    const result = this.governor.admit({
      watch,
      signature,
      critical,
      alertClass,
      at: this.now(),
    });
    this.#saveState();
    this.#auditDecision({
      watch,
      signature,
      admitted: result.admitted,
      reason: result.reason,
      critical,
    });
    return result;
  }

  budget() {
    return this.governor.budget(this.now());
  }
}

/**
 * Opt-in daemon controller: enforces that the daemon only starts when opted in,
 * supports idempotent start/stop, and refuses hidden auto-enablement.
 */
export function createOptInDaemonController({ dataDir, now = () => Date.now(), onStart = null, onStop = null }) {
  const optInStore = new DaemonOptInStore({ dataDir, now });
  let running = false;

  return {
    status() {
      const pref = optInStore.read();
      return { optedIn: pref.optedIn, running, updatedAt: pref.updatedAt };
    },
    optIn(opts) {
      return optInStore.optIn(opts);
    },
    optOut(opts) {
      const res = optInStore.optOut(opts);
      if (running) {
        running = false;
        if (typeof onStop === 'function') onStop();
      }
      return res;
    },
    start() {
      const pref = optInStore.read();
      if (!pref.optedIn) {
        return { ok: false, started: false, running: false, code: 'NOT_OPTED_IN', message: 'Daemon is opted out; explicit opt-in is required before starting.' };
      }
      if (running) {
        return { ok: true, started: false, running: true, code: 'ALREADY_RUNNING', message: 'Daemon is already running.' };
      }
      running = true;
      if (typeof onStart === 'function') onStart();
      return { ok: true, started: true, running: true, code: 'STARTED', message: 'Daemon started.' };
    },
    stop() {
      if (!running) {
        return { ok: true, stopped: false, running: false, code: 'ALREADY_STOPPED', message: 'Daemon is already stopped.' };
      }
      running = false;
      if (typeof onStop === 'function') onStop();
      return { ok: true, stopped: true, running: false, code: 'STOPPED', message: 'Daemon stopped.' };
    },
  };
}
