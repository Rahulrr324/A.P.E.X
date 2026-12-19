// STAGE C1 — the daemon command surface.
//
// `node src/cli.js daemon start|stop|status` is the owner-facing surface. `daemon run` is the INTERNAL
// command the detached child executes; it is documented here and hidden from help, because an owner who
// runs it in a foreground terminal should get a daemon they can Ctrl+C, which is what it does.
//
// Every path in this file takes the data directory from the app, never from a literal, so a test can point
// a daemon at a temp directory and be certain it is not looking at the real one.

import { join } from 'node:path';
import { createUiServer } from '../ui/server.js';
import { createAutostartService, defaultTransport, autostartCommand, fileTransport } from './autostart.js';
import {
  startDaemon, stopDaemon, readDaemonState, describeDaemon, writeDaemonState, clearDaemonState,
  daemonPaths, hasDaemonStartReservation,
} from './daemon.js';
import { DaemonOptInStore } from './opt-in-governor.js';
import { createNotifier, defaultToastTransport } from './toast.js';

export const DAEMON_USAGE = 'daemon opt-in | daemon opt-out [--timeout <ms>] | daemon start [--port <n>] | daemon stop [--timeout <ms>] | daemon status';
export const AUTOSTART_USAGE = 'autostart enable | autostart disable | autostart status';

/**
 * STAGE C2: which transport this process uses.
 *
 * The rule is that a test must never reach the real registry. That is guaranteed by the CONSTRUCTION of the
 * service, not by a flag a test could forget: the default transport is only reachable when APEX_AUTOSTART_
 * TRANSPORT is unset AND the platform is one this stage implements. `APEX_AUTOSTART_TRANSPORT=file` points at
 * a sandbox path, which is what CI uses on Linux to exercise the service for real.
 */
function autostartServiceFor(app) {
  const kind = process.env.APEX_AUTOSTART_TRANSPORT ?? null;
  const override = process.env.APEX_AUTOSTART_PATH ?? null;
  const stateFile = join(app.dataDir, 'autostart.json');
  if (kind === 'file') {
    const file = override ?? join(app.dataDir, 'autostart-entry');
    // The command is passed here too: without it the file transport writes an empty entry and `enable`
    // reports `enabled: null`, which is a status claim with no value behind it. Found by running it.
    return createAutostartService({ transport: fileTransport({ file }), stateFile, command: autostartCommand() });
  }
  // The real adapter. Its `path` override is threaded from env so a windows-latest job can point the Run key
  // at a throwaway key instead of the runner account's real login items.
  const transport = defaultTransport({ command: autostartCommand() });
  return createAutostartService({
    transport,
    stateFile,
    command: autostartCommand(),
  });
}

export async function runAutostartCommand({ app, args, out, err, parseFlags, rejectUnexpected }) {
  const [sub, ...rest] = args;
  const service = autostartServiceFor(app);
  if (sub === 'status') {
    rejectUnexpected(rest, 'autostart status');
    const status = service.status();
    out(status.summary);
    out(`  transport ${status.kind} | supported ${status.supported ? 'yes' : 'no'} | enabled ${status.enabled ? 'yes' : 'no'}`);
    if (status.error) out(`  error ${status.error}`);
    // Exit 0 whenever the question was answered, whatever the answer. A shell asking "is it on" reads the
    // printed line; an exit code for the ANSWER would make `autostart status` fail in a plain script.
    return 0;
  }
  if (sub === 'enable') {
    rejectUnexpected(rest, 'autostart enable');
    const result = await service.enable({ path: process.env.APEX_AUTOSTART_PATH ?? undefined });
    if (!result.enabled) {
      err(`autostart not enabled: ${result.reason}`);
      return 1;
    }
    out(result.changed ? `autostart enabled: ${result.exe}` : 'autostart was already enabled');
    return 0;
  }
  if (sub === 'disable') {
    rejectUnexpected(rest, 'autostart disable');
    const result = await service.disable({ path: process.env.APEX_AUTOSTART_PATH ?? undefined });
    if (result.reason) {
      err(`autostart not disabled: ${result.reason}`);
      return 1;
    }
    out(result.changed ? 'autostart disabled' : 'autostart was already off');
    return 0;
  }
  err(`unknown autostart command${sub === undefined ? '' : `: ${sub}`}`);
  err(AUTOSTART_USAGE);
  return 2;
}

/**
 * The loopback guard is not re-implemented here.
 *
 * `createUiServer` already refuses any host outside LOOPBACK_HOSTS. The daemon passes a loopback host and
 * exposes no flag to change it, so there is no daemon-specific way to widen the bind. This function exists
 * so that fact is asserted in one place rather than assumed in two.
 */
export const DAEMON_HOST = '127.0.0.1';

export async function runDaemonCommand({ app, args, out, err, parseFlags, rejectUnexpected }) {
  const [sub, ...rest] = args;
  const optInStore = new DaemonOptInStore({ dataDir: app.dataDir });

  if (sub === 'opt-in') {
    rejectUnexpected(rest, 'daemon opt-in');
    const result = optInStore.optIn({ reason: 'owner_explicit_opt_in' });
    out(result.optedIn ? 'daemon opt-in persisted' : 'daemon remains opted out');
    return result.optedIn ? 0 : 1;
  }

  if (sub === 'opt-out') {
    const { flags, rest: extra } = parseFlags(rest, ['timeout']);
    rejectUnexpected(extra, 'daemon opt-out [--timeout <ms>]');
    const timeoutMs = flags.timeout === undefined ? undefined : Number(flags.timeout);
    if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 100)) {
      err('--timeout must be an integer of at least 100 milliseconds');
      return 2;
    }
    // Persist the refusal before waiting for shutdown, so a process that ignores SIGTERM cannot start
    // another proactive cycle while the CLI is still inside its bounded stop wait.
    const result = optInStore.optOut({ reason: 'owner_explicit_opt_out' });
    const stopped = await stopDaemon({ dataDir: app.dataDir, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
    if (result.optedIn) {
      err('daemon opt-out failed to persist');
      return 1;
    }
    if (stopped.timedOut || stopped.state?.running) {
      err(`daemon opted out, but shutdown is unverified: ${stopped.reason}`);
      return 1;
    }
    out(stopped.stopped ? 'daemon stopped and opted out' : 'daemon opted out');
    return 0;
  }

  if (sub === 'start') {
    if (!optInStore.read().optedIn) {
      err('daemon not started: explicit `daemon opt-in` is required');
      return 1;
    }
    const { flags, rest: extra } = parseFlags(rest, ['port']);
    rejectUnexpected(extra, 'daemon start [--port <n>]');
    const port = flags.port === undefined ? 0 : Number(flags.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      err('--port must be an integer from 0 to 65535');
      return 2;
    }
    const result = await startDaemon({ dataDir: app.dataDir, port });
    if (!result.started) {
      if (result.reason === 'already running') {
        // Not an error. Asking a running daemon to start is a no-op that scripts should be able to call.
        const state = readDaemonState(app.dataDir);
        out(describeDaemon(state).join('\n'));
        return 0;
      }
      err(`daemon not started: ${result.reason}`);
      return 1;
    }
    out(describeDaemon(readDaemonState(app.dataDir)).join('\n'));
    return 0;
  }

  if (sub === 'stop') {
    const { flags, rest: extra } = parseFlags(rest, ['timeout']);
    rejectUnexpected(extra, 'daemon stop [--timeout <ms>]');
    const timeoutMs = flags.timeout === undefined ? undefined : Number(flags.timeout);
    if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 100)) {
      err('--timeout must be an integer of at least 100 milliseconds');
      return 2;
    }
    const result = await stopDaemon({ dataDir: app.dataDir, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
    if (result.stopped) {
      out(`daemon stopped (pid ${result.pid})`);
      return 0;
    }
    // "no daemon was running" is exit 0: the requested end state holds. A timeout is not, because the
    // daemon is still there.
    if (!result.timedOut) {
      out(result.reason);
      return 0;
    }
    err(result.reason);
    return 1;
  }

  if (sub === 'status') {
    const state = readDaemonState(app.dataDir);
    out(describeDaemon(state).join('\n'));
    // Exit code carries the answer so a shell can branch on it without parsing: 0 running, 3 not running.
    // 3 is chosen over 1 because 1 already means "the request was not completed", and "there is no daemon"
    // is a state, not a failure.
    return state.running ? 0 : 3;
  }

  if (sub === 'run') {
    if (!optInStore.read().optedIn) {
      err('daemon child refused: explicit opt-in is absent');
      return 1;
    }
    // INTERNAL. The detached child. Writes its own pid file only once it is listening, so the parent's
    // wait is for a fact rather than an intention.
    const { flags, rest: extra } = parseFlags(rest, ['port', 'token', 'start-token']);
    rejectUnexpected(extra, 'daemon run [--port <n>] [--token <t>] [--start-token <t>]');
    const port = flags.port === undefined ? 0 : Number(flags.port);
    const token = flags.token === undefined ? null : String(flags.token);
    const startToken = flags['start-token'] === undefined ? null : String(flags['start-token']);
    if (!hasDaemonStartReservation(app.dataDir, startToken)) {
      err('daemon child refused: the atomic start reservation is absent or does not match');
      return 1;
    }
    const server = createUiServer({ app, host: DAEMON_HOST, port, ...(token ? { token } : {}) });
    let listening;
    try {
      listening = await server.start();
      writeDaemonState(app.dataDir, {
        pid: process.pid, port: listening.port, url: listening.url, startToken,
      });
    } catch (error) {
      try { await server.stop(); } catch { /* retain the original startup error */ }
      err(`daemon child did not become ready: ${String(error?.message ?? error).slice(0, 160)}`);
      return 1;
    }
    out(`daemon listening on ${DAEMON_HOST}:${listening.port} as pid ${process.pid}`);

    // Explicitly opted-in daemon: run only the real host/workspace sensor and surface only governor-admitted
    // advisories. The perception service persists its governor, so dedupe and the hard hourly cap survive restarts.
    const notifier = createNotifier({ transport: defaultToastTransport() });
    let proactiveRunning = false;
    const proactiveTick = async () => {
      if (proactiveRunning || !optInStore.read().optedIn || typeof app.perception?.sense !== 'function') return;
      proactiveRunning = true;
      try {
        const sensed = app.perception.sense({ reason: 'opted_in_daemon_cycle' });
        const advisories = sensed?.advisories ?? [];
        const decisions = sensed?.deliveries ?? [];
        for (let index = 0; index < decisions.length; index += 1) {
          if (decisions[index]?.admitted !== true) continue;
          const advisory = advisories[index];
          if (!advisory || !optInStore.read().optedIn) continue;
          await notifier.notify({ title: 'APEX advisory', body: advisory.summary ?? 'A real signal requires review.' });
        }
      } catch (error) {
        out(`proactive cycle suppressed: ${String(error?.message ?? error).slice(0, 160)}`);
      } finally { proactiveRunning = false; }
    };
    void proactiveTick();
    const proactiveTimer = setInterval(() => { void proactiveTick(); }, 60_000);
    proactiveTimer.unref?.();

    // Graceful stop: clear the files, close the listener, exit 0. A shutdown that leaves a pid file behind
    // makes the next `start` report a daemon that is not there.
    let stopping = false;
    const shutdown = async (signal) => {
      if (stopping) return;
      stopping = true;
      out(`daemon stopping (${signal})`);
      clearInterval(proactiveTimer);
      try {
        await server.stop();
      } catch { /* the listener may already be closed by a failed start */ }
      clearDaemonState(app.dataDir);
      process.exit(0);
    };
    process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
    process.on('SIGINT', () => { void shutdown('SIGINT'); });
    // Keep the process alive until a signal arrives.
    await new Promise(() => {});
    return 0;
  }

  err(`unknown daemon command${sub === undefined ? '' : `: ${sub}`}`);
  err(DAEMON_USAGE);
  return 2;
}

export { daemonPaths };
