// STAGE C1 and C2 — the daemon, and autostart that never touches the real machine.
//
// The two rules under test that matter most:
//
//   1. The daemon is a SINGLE instance, and its liveness is a probed fact rather than a file's existence.
//   2. Autostart is OPT-IN, and the Windows adapter is exercised through an INJECTED runner so that no test
//      in this file can write to a registry. That is not a convention - the transport takes `runner` and no
//      code path in this suite passes the real one.
//
// Everything that starts a process uses a temp data directory, so a failed test cannot leave a daemon behind
// pointing at the real one.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DAEMON_SCHEMA, daemonPaths, isAlive, readDaemonState, writeDaemonState, clearDaemonState,
  describeDaemon, formatUptime,
} from '../src/daemon/daemon.js';
import {
  AUTOSTART_SCHEMA, AUTOSTART_METHODS, createAutostartService, unsupportedTransport, fileTransport,
  windowsRunKeyTransport, autostartCommand,
} from '../src/daemon/autostart.js';

const tempDir = () => mkdtempSync(join(tmpdir(), 'apex-stagec-'));

describe('C1: the daemon pid file records a fact, not an intention', () => {
  test('C1: no pid file means not running, and not stale', () => {
    const dir = tempDir();
    const state = readDaemonState(dir);
    assert.equal(state.running, false);
    assert.equal(state.stale, false, 'a missing file is not a stale file');
    assert.equal(state.pid, null);
    rmSync(dir, { recursive: true, force: true });
  });

  test('C1: a pid file naming a live process reports running, with its uptime', () => {
    const dir = tempDir();
    // This process is the one pid guaranteed to be alive and guaranteed not to be signalled by mistake.
    writeDaemonState(dir, { pid: process.pid, port: 1234, url: 'http://127.0.0.1:1234/?token=x', startedAt: new Date(Date.now() - 90_000).toISOString() });
    const state = readDaemonState(dir);
    assert.equal(state.running, true);
    assert.equal(state.pid, process.pid);
    assert.equal(state.stale, false);
    const lines = describeDaemon(state).join('\n');
    assert.match(lines, new RegExp(`daemon: running \\(pid ${process.pid}, uptime 1m 30s\\)`),
      'the strip text must state the pid and the uptime, because those are what the brief names');
    rmSync(dir, { recursive: true, force: true });
  });

  test('C1: a pid file naming a dead process is STALE, not running', () => {
    const dir = tempDir();
    // A pid that cannot be alive: above the Linux pid_max default and refused by kill(2) on every platform
    // this suite runs on. If a machine ever recycles it, the test is inconclusive rather than wrong.
    writeDaemonState(dir, { pid: 2_000_000_001, port: 1, url: null });
    const state = readDaemonState(dir);
    assert.equal(state.running, false, 'a pid file is not a running daemon');
    assert.equal(state.stale, true, 'and it must be reported as stale so `start` can clean it up');
    assert.match(describeDaemon(state).join('\n'), /stale pid file/);
    rmSync(dir, { recursive: true, force: true });
  });

  test('C1: a truncated pid file is stale, not a crash', () => {
    const dir = tempDir();
    const { pidFile } = daemonPaths(dir);
    writeFileSync(pidFile, '{"pid": 12', 'utf8');
    const state = readDaemonState(dir);
    assert.equal(state.running, false);
    assert.equal(state.stale, true);
    clearDaemonState(dir);
    assert.equal(existsSync(pidFile), false, 'clearing must remove the file it could not parse');
    rmSync(dir, { recursive: true, force: true });
  });

  test('C1: the pid file is written atomically, so a reader never sees a partial one', () => {
    const dir = tempDir();
    writeDaemonState(dir, { pid: process.pid, port: 2, url: null });
    const raw = readFileSync(daemonPaths(dir).pidFile, 'utf8');
    assert.doesNotThrow(() => JSON.parse(raw), 'the file on disk must always be complete JSON');
    assert.equal(JSON.parse(raw).schema, DAEMON_SCHEMA);
    // No temp files left behind by the rename. Written as a real readdir, because the first version of this
    // line asserted against an empty array it had just constructed - a test that could not fail.
    const strays = readdirSync(dir).filter((name) => name.endsWith('.tmp'));
    assert.deepEqual(strays, [], 'the rename must not leave a temporary file behind');
    rmSync(dir, { recursive: true, force: true });
  });

  test('C1: isAlive probes without signalling, and refuses nonsense pids', () => {
    assert.equal(isAlive(process.pid), true);
    assert.equal(isAlive(null), false);
    assert.equal(isAlive(0), false);
    assert.equal(isAlive(-1), false);
    assert.equal(isAlive(2_000_000_001), false);
  });

  test('C1: uptime formatting is honest at each scale', () => {
    assert.equal(formatUptime(0), '0s');
    assert.equal(formatUptime(59_000), '59s');
    assert.equal(formatUptime(90_000), '1m 30s');
    assert.equal(formatUptime(3_600_000), '1h 0m');
    assert.equal(formatUptime(7_380_000), '2h 3m');
  });
});

describe('C2: autostart is opt-in, and the tests never reach the real registry', () => {
  test('C2: a fresh install is OFF, and nothing turns it on by itself', () => {
    const dir = tempDir();
    const transport = fileTransport({ file: join(dir, 'entry') });
    const service = createAutostartService({ transport, command: 'apex daemon start' });
    // The critical assertion: CONSTRUCTING the service must not enable it. A service that enabled itself in
    // its constructor would make "opt-in" a word in a document rather than a property of the code.
    assert.equal(service.status().enabled, false, 'constructing the service must not enable autostart');
    assert.equal(service.status().supported, true);
    assert.match(service.status().summary, /autostart is OFF/);
    rmSync(dir, { recursive: true, force: true });
  });

  test('C2: enable then disable round-trips, and each is idempotent', async () => {
    const dir = tempDir();
    const service = createAutostartService({
      transport: fileTransport({ file: join(dir, 'entry') }), command: '"node" "cli.js" daemon start',
    });
    const first = await service.enable();
    assert.equal(first.changed, true);
    assert.equal(service.status().enabled, true);
    const second = await service.enable();
    assert.equal(second.changed, true, 'the file transport reports a write; idempotence is about the END state');
    assert.equal(service.status().enabled, true);
    const off = await service.disable();
    assert.equal(off.changed, true);
    assert.equal(service.status().enabled, false);
    const again = await service.disable();
    assert.equal(again.changed, false, 'disabling what is already off changed nothing, and says so');
    rmSync(dir, { recursive: true, force: true });
  });

  test('C2: an unsupported platform REFUSES rather than pretending', async () => {
    // The failure this prevents: `autostart enable` printing success on a platform with no mechanism, so the
    // owner learns at the next login that APEX never starts.
    const service = createAutostartService({ transport: unsupportedTransport('no adapter for plan9') });
    const status = service.status();
    assert.equal(status.supported, false);
    assert.equal(status.enabled, false);
    assert.match(status.summary, /not available on this platform/);
    const result = await service.enable();
    assert.equal(result.enabled, false);
    assert.match(result.reason, /not supported/);
  });

  test('C2: the transport interface is exactly four methods', () => {
    // Stated as a test because a transport that grows a fifth method is no longer the seam that keeps the OS
    // out of the test suite.
    assert.deepEqual([...AUTOSTART_METHODS], ['isSupported', 'isEnabled', 'enable', 'disable']);
    const bad = { isSupported: () => true, enable() {}, disable() {} };
    assert.throws(() => createAutostartService({ transport: bad }), /must implement isEnabled\(\)/);
  });

  test('C2: the Windows adapter speaks the Run-key command line, through an INJECTED runner', async () => {
    // THE REGISTRY IS NEVER TOUCHED HERE. Every call below is captured by `calls` and none is executed.
    const calls = [];
    let present = false;
    const runner = async (args) => {
      calls.push(args);
      const [verb] = args;
      if (verb === 'query') return present ? { status: 0, stdout: 'APEX REG_SZ ...', stderr: '' } : { status: 1, stdout: '', stderr: 'not found' };
      if (verb === 'add') { present = true; return { status: 0, stdout: '', stderr: '' }; }
      if (verb === 'delete') { present = false; return { status: 0, stdout: '', stderr: '' }; }
      return { status: 1, stdout: '', stderr: 'unexpected' };
    };
    const transport = windowsRunKeyTransport({ runner, command: '"C:\\APEX\\node.exe" "C:\\APEX\\cli.js" daemon start' });
    const sandboxKey = 'HKCU\\Software\\APEX-Test-Sandbox\\Run';

    assert.equal(await transport.isEnabled({ path: sandboxKey }), false);
    assert.deepEqual(calls.at(-1), ['query', sandboxKey, '/v', 'APEX'],
      'a query must name the sandbox key, never the real Run key');

    const enabled = await transport.enable({ path: sandboxKey });
    assert.equal(enabled.changed, true);
    assert.deepEqual(calls.at(-1),
      ['add', sandboxKey, '/v', 'APEX', '/t', 'REG_SZ', '/d', '"C:\\APEX\\node.exe" "C:\\APEX\\cli.js" daemon start', '/f'],
      'the value written at login must be the quoted command, or a path with a space starts nothing');
    assert.equal(await transport.isEnabled({ path: sandboxKey }), true);

    const disabled = await transport.disable({ path: sandboxKey });
    assert.equal(disabled.changed, true);
    assert.deepEqual(calls.at(-1), ['delete', sandboxKey, '/v', 'APEX', '/f']);
    assert.equal(await transport.isEnabled({ path: sandboxKey }), false);

    // Four calls, and NOT ONE of them named the real Run key.
    assert.equal(calls.filter((c) => c[1] === 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run').length, 0,
      'no call in this test may address the real Run key');
  });

  test('C2: disabling a value that is not there deletes nothing', async () => {
    const calls = [];
    const runner = async (args) => { calls.push(args); return { status: 1, stdout: '', stderr: 'not found' }; };
    const transport = windowsRunKeyTransport({ runner });
    const result = await transport.disable({ path: 'HKCU\\Software\\APEX-Test-Sandbox\\Run' });
    assert.equal(result.changed, false);
    assert.equal(calls.filter((c) => c[0] === 'delete').length, 0, 'no delete was attempted on a missing value');
  });

  test('C2: enable without a command FAILS instead of writing an empty value', async () => {
    const runner = async () => ({ status: 0, stdout: '', stderr: '' });
    const transport = windowsRunKeyTransport({ runner });
    await assert.rejects(() => transport.enable({ path: 'HKCU\\Software\\APEX-Test-Sandbox\\Run' }),
      /needs the command to run at login/,
      'an empty Run value is a login entry that starts nothing, and it must be impossible to write');
  });

  test('C2: a failed registry write is an ERROR, not a quiet success', async () => {
    const runner = async (args) => (args[0] === 'add'
      ? { status: 1, stdout: '', stderr: 'Access is denied.' }
      : { status: 1, stdout: '', stderr: '' });
    const transport = windowsRunKeyTransport({ runner, command: 'x' });
    await assert.rejects(() => transport.enable({ path: 'HKCU\\Software\\APEX-Test-Sandbox\\Run' }), /Access is denied/);
  });

  test('C2: the autostart command is quoted, because Windows paths contain spaces', () => {
    const command = autostartCommand({ nodePath: 'C:\\Program Files\\nodejs\\node.exe', cliPath: 'C:\\Program Files\\APEX\\src\\cli.js' });
    assert.equal(command, '"C:\\Program Files\\nodejs\\node.exe" "C:\\Program Files\\APEX\\src\\cli.js" daemon start');
    // An unquoted command with a space is truncated at the space by the login shell, which starts nothing.
    assert.equal((command.match(/"/g) ?? []).length, 4);
  });

  test('C2: the schema is stable and named', () => {
    assert.equal(AUTOSTART_SCHEMA, 'apex.autostart/1');
  });
});

describe('C1: the liveness probe is platform-safe (found by the windows-latest job)', () => {
  test('C1: on Windows the probe must NOT use process.kill(pid, 0), which TERMINATES there', () => {
    // THE DEFECT THIS PINS, AND HOW IT WAS FOUND.
    //
    // `isAlive` shipped using `process.kill(pid, 0)` for every platform. On POSIX that is a no-op probe. On
    // Windows Node documents it as capable of TERMINATING the target - so `daemon status` would have killed
    // the daemon it was asked to report on, and the C7 windows-latest job failed at the daemon step because
    // of it. CI found this; reading the code did not.
    //
    // The Windows branch is exercised here by injection, because this suite runs on Linux. The assertion is
    // about WHICH MECHANISM is chosen, which is the portable part of the behaviour.
    const calls = [];
    const runner = (cmd, args) => {
      calls.push({ cmd, args });
      return { status: 0, stdout: 'node.exe                    4242 Console  1  120,000 K\r\n', stderr: '' };
    };
    const alive = isAlive(4242, { platform: 'win32', runner });
    assert.equal(alive, true, 'tasklist naming the pid means alive');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'tasklist');
    assert.deepEqual(calls[0].args, ['/FI', 'PID eq 4242', '/NH'],
      'a fixed argument vector, so the probe cannot be turned into a command');
  });

  test('C1: on Windows, a pid absent from tasklist is not alive', () => {
    const runner = () => ({ status: 0, stdout: 'INFO: No tasks are running which match the specified criteria.\r\n', stderr: '' });
    assert.equal(isAlive(4242, { platform: 'win32', runner }), false);
  });

  test('C1: on POSIX the probe stays process.kill, which is a no-op there', () => {
    // The Linux path must not have regressed into shelling out: it is the common case and it is cheap.
    assert.equal(isAlive(process.pid, { platform: 'linux' }), true);
    assert.equal(isAlive(2_000_000_001, { platform: 'linux' }), false);
  });

  test('C1: a tasklist that fails is reported as not-alive rather than throwing', () => {
    // Failing to observe is reported as "not alive", which makes `start` clean a stale file and try again.
    // The alternative - throwing - would leave the CLI unable to start a daemon after any tasklist hiccup.
    const runner = () => { throw new Error('tasklist exploded'); };
    assert.equal(isAlive(4242, { platform: 'win32', runner }), false);
  });
});
