// STAGE C1 — the daemon: a background APEX that outlives the window.
//
// The problem this solves is stated plainly by the brief: "closing the UI never stops it". Today the server
// is started by whatever process opened a browser, so closing that window closes the machine's eyes. The
// daemon is the same server, started detached, with three properties that are the whole point:
//
//   1. SINGLE INSTANCE. A pid file plus a lock file in the data directory. A second `daemon start` does not
//      start a second APEX; it reports the running one and exits 0. Two daemons would mean two schedulers,
//      two push governors and two sets of watchpoints - the caps in C4 would be enforced twice over two
//      independent windows, which is the same as not being enforced.
//
//   2. LOOPBACK ONLY. The daemon never changes how the server binds. `src/ui/server.js` already refuses any
//      host outside {127.0.0.1, ::1} (LOOPBACK_HOSTS), and the daemon passes a loopback host through
//      untouched rather than trusting itself to remember. It does not accept a `--host` flag at all: an
//      option that can only be set correctly is not a useful option.
//
//   3. GRACEFUL STOP. `stop` signals the process and waits for the pid file to disappear. If the process
//      ignores SIGTERM past the budget, it says so and leaves the file in place - a "stopped" that is not
//      true is worse than a stop that reports failure.
//
// The pid file is written by the CHILD, not the parent, and only after it is listening. A parent that writes
// the pid before the child has started has recorded an intention, not a fact.

import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync, existsSync, mkdirSync, renameSync, openSync, closeSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DAEMON_SCHEMA = 'apex.daemon/1';
export const DEFAULT_STOP_TIMEOUT_MS = 10_000;
export const DEFAULT_START_TIMEOUT_MS = 20_000;

const HERE = dirname(fileURLToPath(import.meta.url));
export const CLI_ENTRY = join(HERE, '..', 'cli.js');

/**
 * Whether a process id is alive.
 *
 * ON POSIX: signal 0 probes without delivering, and EPERM means "alive but not ours".
 *
 * ON WINDOWS: process.kill(pid, 0) is NOT a probe. Node implements it as a call that can TERMINATE the
 * target process - so using it here would make `daemon status` kill the daemon it was asked to report on.
 * That is not a hypothetical: this function shipped with the POSIX form and the C7 windows-latest job failed
 * at the daemon step because of it. Windows therefore uses tasklist, which observes without delivering.
 *
 * The CI failure is the evidence for this branch. It was not found by reading the code.
 */
export function isAlive(pid, { platform = process.platform, runner = null } = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (platform === 'win32' || runner !== null) {
    // tasklist /FI "PID eq <n>" prints the process only when it exists. Fixed argument vector, no shell.
    try {
      const invoke = runner ?? ((cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 5_000 }));
      const result = invoke('tasklist', ['/FI', `PID eq ${pid}`, '/NH']);
      if (result.status !== 0) return false;
      return new RegExp(`\\b${pid}\\b`).test(result.stdout ?? '');
    } catch {
      return false;
    }
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * The pid/lock files for a data directory. Kept together so a test can point at a temp dir and never touch
 * the real one, and so the two files cannot drift apart.
 */
export function daemonPaths(dataDir) {
  if (typeof dataDir !== 'string' || dataDir.length === 0) {
    throw new TypeError('the daemon needs a data directory');
  }
  return Object.freeze({
    pidFile: join(dataDir, 'daemon.pid'),
    lockFile: join(dataDir, 'daemon.lock'),
    logFile: join(dataDir, 'daemon.log'),
  });
}

/**
 * Read the recorded daemon state, if any.
 *
 * A pid file whose process is gone is a STALE file, and the difference between "a daemon is running" and
 * "a daemon crashed and left a file" has to be visible. This reports both: `running` is only true when the
 * recorded pid is actually alive.
 */
export function readDaemonState(dataDir) {
  const paths = daemonPaths(dataDir);
  if (!existsSync(paths.pidFile)) {
    return Object.freeze({ running: false, stale: false, pid: null, startedAt: null, url: null, paths });
  }
  let record = null;
  try {
    record = JSON.parse(readFileSync(paths.pidFile, 'utf8'));
  } catch {
    // A truncated pid file is not a running daemon; it is a file that needs removing. Reported as stale
    // rather than as an error the owner has to interpret.
    return Object.freeze({ running: false, stale: true, pid: null, startedAt: null, url: null, paths });
  }
  const pid = Number(record?.pid);
  const running = record?.schema === DAEMON_SCHEMA && isAlive(pid);
  return Object.freeze({
    running,
    stale: !running,
    pid: Number.isInteger(pid) ? pid : null,
    startedAt: typeof record?.startedAt === 'string' ? record.startedAt : null,
    url: typeof record?.url === 'string' ? record.url : null,
    port: Number.isInteger(record?.port) ? record.port : null,
    paths,
  });
}

/**
 * Write the pid file atomically. Called by the daemon process itself, once it is listening.
 *
 * Written to a temporary name and renamed: a reader must never see a half-written pid file and conclude
 * either that no daemon exists or that one exists with a garbage pid.
 */
export function writeDaemonState(dataDir, { pid, port, url, startedAt = new Date().toISOString(), startToken = null }) {
  const paths = daemonPaths(dataDir);
  mkdirSync(dataDir, { recursive: true });
  if (startToken !== null && !ownsStartReservation(paths.lockFile, startToken)) {
    throw new Error('daemon start reservation was lost before readiness');
  }
  const record = { schema: DAEMON_SCHEMA, pid, port: port ?? null, url: url ?? null, startedAt };
  const temp = `${paths.pidFile}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  renameSync(temp, paths.pidFile);
  // The reserved lock becomes the live-daemon marker only after the pid record is visible.
  writeFileSync(paths.lockFile, `${pid}\n`, 'utf8');
  return Object.freeze(record);
}

function ownsStartReservation(lockFile, token) {
  try {
    const record = JSON.parse(readFileSync(lockFile, 'utf8'));
    return record?.schema === 'apex.daemon.start-lock/1' && record.token === token;
  } catch {
    return false;
  }
}

export function hasDaemonStartReservation(dataDir, token) {
  return typeof token === 'string' && ownsStartReservation(daemonPaths(dataDir).lockFile, token);
}

function releaseStartReservation(lockFile, token) {
  if (!ownsStartReservation(lockFile, token)) return false;
  try {
    unlinkSync(lockFile);
    return true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}

function reserveDaemonStart(lockFile) {
  const token = randomUUID();
  const record = {
    schema: 'apex.daemon.start-lock/1',
    token,
    ownerPid: process.pid,
    createdAt: new Date().toISOString(),
  };
  try {
    const fd = openSync(lockFile, 'wx', 0o600);
    try { writeFileSync(fd, `${JSON.stringify(record)}\n`, 'utf8'); }
    finally { closeSync(fd); }
    return { acquired: true, token };
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    let lock = null;
    let raw = '';
    try {
      raw = readFileSync(lockFile, 'utf8').trim();
      lock = JSON.parse(raw);
    } catch { /* legacy pid markers are parsed below; incomplete owners are treated as busy */ }
    const ownerPid = lock?.schema === 'apex.daemon.start-lock/1'
      ? lock.ownerPid
      : (/^\d+$/.test(raw) ? Number(raw) : null);
    if (Number.isInteger(ownerPid) && !isAlive(ownerPid)) {
      // A crashed starter can leave only its reservation. Re-check the pid file before reclaiming;
      // the exclusive create below still decides who owns the next attempt.
      try { unlinkSync(lockFile); } catch (unlinkError) { if (unlinkError.code !== 'ENOENT') throw unlinkError; }
      try {
        const fd = openSync(lockFile, 'wx', 0o600);
        try { writeFileSync(fd, `${JSON.stringify(record)}\n`, 'utf8'); }
        finally { closeSync(fd); }
        return { acquired: true, token };
      } catch (retryError) {
        if (retryError.code !== 'EEXIST') throw retryError;
      }
    }
    return { acquired: false, token: null };
  }
}

/** Remove the pid and lock files. Used by the daemon on shutdown and by `stop` after the process is gone. */
export function clearDaemonState(dataDir) {
  const paths = daemonPaths(dataDir);
  for (const file of [paths.pidFile, paths.lockFile]) {
    try {
      unlinkSync(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Start the daemon detached and wait until it has actually written its pid file.
 *
 * Returns `{ started: false, reason, existing }` when one is already running - not an error, because asking
 * a running daemon to start is a no-op the owner should be able to script.
 */
export async function startDaemon({
  dataDir, port = 0, token = null, env = null,
  startTimeoutMs = DEFAULT_START_TIMEOUT_MS, pollMs = 120, spawnImpl = spawn,
} = {}) {
  const paths = daemonPaths(dataDir);
  mkdirSync(dataDir, { recursive: true });
  const before = readDaemonState(dataDir);
  if (before.running) return { started: false, reason: 'already running', existing: before };

  let reservation = reserveDaemonStart(paths.lockFile);
  if (!reservation.acquired) {
    const deadline = Date.now() + startTimeoutMs;
    while (Date.now() < deadline) {
      const current = readDaemonState(dataDir);
      if (current.running) return { started: false, reason: 'already running', existing: current };
      reservation = reserveDaemonStart(paths.lockFile);
      if (reservation.acquired) break;
      await sleep(pollMs);
    }
    if (!reservation.acquired) {
      return { started: false, reason: 'another daemon start is still in progress', existing: readDaemonState(dataDir) };
    }
  }
  const { token: startToken } = reservation;
  try {
    // A stale pid record can be removed only after this process owns the exclusive startup reservation.
    const existing = readDaemonState(dataDir);
    if (existing.running) {
      releaseStartReservation(paths.lockFile, startToken);
      return { started: false, reason: 'already running', existing };
    }
    if (existing.stale) {
      try { unlinkSync(paths.pidFile); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }

    const args = [CLI_ENTRY, 'daemon', 'run', '--port', String(port), '--start-token', startToken];
    if (token !== null) args.push('--token', token);
    const child = spawnImpl(process.execPath, args, {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, ...(env ?? {}), APEX_DATA_DIR: dataDir, APEX_DAEMON_CHILD: '1' },
      cwd: process.cwd(),
    });
    // Detached: the parent must not hold the child's stdio open, or `daemon start` never returns.
    child.unref?.();

    const deadline = Date.now() + startTimeoutMs;
    while (Date.now() < deadline) {
      const state = readDaemonState(dataDir);
      if (state.running) return { started: true, state, paths };
      // The child died without writing a pid file: report the failure rather than waiting out the budget.
      if (child.exitCode !== null && child.exitCode !== undefined) {
        releaseStartReservation(paths.lockFile, startToken);
        return { started: false, reason: `the daemon exited during start-up (code ${child.exitCode})`, existing: null };
      }
      await sleep(pollMs);
    }
    child.kill?.('SIGTERM');
    releaseStartReservation(paths.lockFile, startToken);
    return { started: false, reason: `the daemon did not report a pid within ${startTimeoutMs} ms`, existing: null };
  } catch (error) {
    releaseStartReservation(paths.lockFile, startToken);
    throw error;
  }
}

/**
 * Stop the daemon: signal it, wait for the pid file to go, and say honestly whether it did.
 *
 * A process that ignores SIGTERM past the budget is NOT reported as stopped, and its pid file is left in
 * place. Clearing the file while the process still runs would hide a live daemon from every later `status`.
 */
export async function stopDaemon({
  dataDir, timeoutMs = DEFAULT_STOP_TIMEOUT_MS, pollMs = 100, killImpl = process.kill,
} = {}) {
  const state = readDaemonState(dataDir);
  if (!state.running) {
    // A stale file is cleaned up; nothing was running, and saying "stopped" would be true but misleading.
    if (state.stale) clearDaemonState(dataDir);
    return { stopped: false, reason: state.stale ? 'no daemon was running (a stale pid file was removed)' : 'no daemon was running', state };
  }
  try {
    // ON WINDOWS THERE IS NO SIGTERM. process.kill(pid, 'SIGTERM') terminates the process unconditionally,
    // which - for `stop` specifically - is the requested outcome, so it is used deliberately and the graceful
    // shutdown handler in the child does not get to run. The child's pid file is therefore removed HERE rather
    // than relied on. On POSIX the signal is delivered and the child cleans up after itself.
    killImpl(state.pid, 'SIGTERM');
  } catch (error) {
    if (error.code !== 'ESRCH') return { stopped: false, reason: `the signal could not be sent: ${error.message}`, state };
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const after = readDaemonState(dataDir);
    // The pid file can be gone while the process is still exiting: the child clears its own files in its
    // SIGTERM handler, BEFORE the process is reaped. "stopped" must mean the PROCESS is gone, so the probe
    // is on the recorded pid as well as the file. The earlier file-only check reported success in that
    // window and the caller's `isAlive(pid)` assertion caught it intermittently under CI load.
    if (!after.running && !isAlive(state.pid)) {
      // The child removes its own files on SIGTERM, which it cannot do on a platform where the signal is a
      // hard terminate. Clearing here is idempotent and makes `stop` true on both platforms.
      clearDaemonState(dataDir);
      return { stopped: true, pid: state.pid, timedOut: false };
    }
    await sleep(pollMs);
  }
  return {
    stopped: false,
    pid: state.pid,
    timedOut: true,
    reason: `pid ${state.pid} was still alive ${timeoutMs} ms after SIGTERM; its pid file was left in place`,
    state: readDaemonState(dataDir),
  };
}

/**
 * The human-readable status lines. Kept here rather than in the CLI so the wording is testable and so
 * `status` cannot drift from `readDaemonState`'s definition of running.
 */
export function describeDaemon(state, { now = new Date() } = {}) {
  if (!state.running) {
    return state.stale
      ? [`daemon: not running (a stale pid file is present at ${state.paths.pidFile})`]
      : ['daemon: not running'];
  }
  const started = state.startedAt ? Date.parse(state.startedAt) : NaN;
  const uptimeMs = Number.isFinite(started) ? Math.max(0, now.getTime() - started) : null;
  const uptime = uptimeMs === null ? 'unknown' : formatUptime(uptimeMs);
  const lines = [
    `daemon: running (pid ${state.pid}, uptime ${uptime})`,
    `  port ${state.port ?? 'unknown'}${state.url ? ` | ${state.url}` : ''}`,
    `  started ${state.startedAt ?? 'unknown'}`,
    `  pid file ${state.paths.pidFile}`,
  ];
  return lines;
}

export function formatUptime(ms) {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}
