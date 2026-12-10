// STAGE C2 — autostart, and the interface that keeps tests away from the real machine.
//
// The requirement is narrow and the risk is not: "Autostart is OPT-IN only" and "Tests NEVER touch the real
// registry or Startup folder". Those two sentences together decide the whole design. A module that imported
// node's registry helper directly would be untestable without a Windows machine, and any test that ran it
// would be writing to the developer's actual login items. So the OS is reached through ONE interface, and the
// default implementation of that interface refuses to do anything unless it is explicitly handed a real
// adapter.
//
// The rule enforced here, in code rather than in a comment:
//
//   * the transport is INJECTED. There is no import of a registry writer anywhere in this file.
//   * the WindowsAdapter is the only thing that touches the OS, and it takes an injectable `runner` and
//     `path`. A test that passes a fixture runner cannot reach the real registry even by accident.
//   * a path override is honoured, so CI on windows-latest can exercise the real adapter against a sandbox
//     directory instead of the owner's Startup folder.
//   * `enable` is never called implicitly by anything. There is no "install" step, no first-run hook.

import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

export const AUTOSTART_SCHEMA = 'apex.autostart/1';
export const AUTOSTART_KEY = 'A.P.E.X';
export const AUTOSTART_VALUE_NAME = 'APEX';

/**
 * The interface. A transport has four methods and no others; anything that cannot express autostart in those
 * four is not a transport, and a caller that needs a fifth has the wrong abstraction.
 *
 *   isSupported()  -> boolean        whether this platform has an autostart mechanism at all
 *   isEnabled()    -> boolean        whether an autostart entry currently exists
 *   enable(opts)   -> {changed}      create it; opts may carry a path override
 *   disable()      -> {changed}      remove it
 */
export const AUTOSTART_METHODS = Object.freeze(['isSupported', 'isEnabled', 'enable', 'disable']);

function assertTransport(transport) {
  for (const method of AUTOSTART_METHODS) {
    if (!transport || typeof transport[method] !== 'function') {
      throw new TypeError(`an autostart transport must implement ${method}()`);
    }
  }
  return transport;
}

/**
 * A transport for platforms with no supported mechanism. It REFUSES rather than pretending: enable() throws
 * instead of returning success, because "autostart enabled" on a system that will not honour it is a lie the
 * owner would discover at the next login.
 */
export function unsupportedTransport(reason = 'this platform has no autostart mechanism') {
  return {
    isSupported: () => false,
    isEnabled: () => false,
    enable() { throw new Error(`autostart is not supported here: ${reason}`); },
    disable() { return { changed: false }; },
    kind: 'unsupported',
  };
}

/**
 * The Windows adapter.
 *
 * Two mechanisms exist and the brief allows either: a Startup-folder shortcut, or an HKCU Run key. A Run key
 * is chosen because it needs no .lnk binary format and no COM, and because it is READABLE - `reg query` can
 * be used by a test to prove the value is what we think it is, which a shortcut cannot offer without parsing
 * a shell item.
 *
 * Every OS call goes through `runner`, which defaults to a real spawn but is injectable. Every path goes
 * through `opts.path`, which defaults to the real Run key but is injectable. A test can therefore assert the
 * exact command line the adapter would run WITHOUT running it, and CI can run it against a sandbox key.
 */
export function windowsRunKeyTransport({ runner = null, command = null, valueName = AUTOSTART_VALUE_NAME } = {}) {
  const defaultRunner = async (args) => {
    const { spawnSync } = await import('node:child_process');
    const result = spawnSync('reg', args, { encoding: 'utf8' });
    return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  };
  const run = runner ?? defaultRunner;

  const target = (override) => {
    // A path override is a full registry key path, so a test or a windows-latest job can use a sandbox key
    // and never touch HKCU\...\Run for the account running it.
    if (typeof override === 'string' && override.length > 0) return override;
    return `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run`;
  };

  return {
    kind: 'windows-run-key',
    isSupported: () => process.platform === 'win32' || Boolean(runner),
    async isEnabled({ path: pathOverride = null } = {}) {
      const result = await run(['query', target(pathOverride), '/v', valueName]);
      // A key or value that does not exist exits non-zero. That is the normal "not enabled" answer, not an
      // error, so it is a false rather than a throw.
      return result.status === 0;
    },
    async enable({ path: pathOverride = null, exe = command } = {}) {
      if (typeof exe !== 'string' || exe.length === 0) {
        throw new Error('autostart needs the command to run at login');
      }
      const result = await run(['add', target(pathOverride), '/v', valueName, '/t', 'REG_SZ', '/d', exe, '/f']);
      if (result.status !== 0) {
        throw new Error(`the autostart entry could not be written: ${(result.stderr || result.stdout || '').trim() || `reg exited ${result.status}`}`);
      }
      return { changed: true, value: exe };
    },
    async disable({ path: pathOverride = null } = {}) {
      const enabled = await this.isEnabled({ path: pathOverride });
      if (!enabled) return { changed: false };
      const result = await run(['delete', target(pathOverride), '/v', valueName, '/f']);
      if (result.status !== 0) {
        throw new Error(`the autostart entry could not be removed: ${(result.stderr || result.stdout || '').trim() || `reg exited ${result.status}`}`);
      }
      return { changed: true };
    },
  };
}

/**
 * The filesystem transport: a directory holding one file, which is either there or not.
 *
 * This exists because CI on Linux needs to exercise the SERVICE (opt-in, status, idempotence) without a
 * registry, and because it makes the "enable is opt-in" rule testable on any platform. It is a REAL transport
 * with a real effect on a real path - just a path a test owns.
 */
export function fileTransport({ file }) {
  if (typeof file !== 'string' || file.length === 0) throw new TypeError('the file transport needs a path');
  return {
    kind: 'file',
    isSupported: () => true,
    isEnabled: () => existsSync(file),
    enable({ exe = '' } = {}) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${exe}\n`, 'utf8');
      return { changed: true, value: exe };
    },
    disable() {
      if (!existsSync(file)) return { changed: false };
      unlinkSync(file);
      return { changed: true };
    },
    read: () => (existsSync(file) ? readFileSync(file, 'utf8').trim() : null),
  };
}

/** The real transport for the current platform, or the refusing one. Never enabled by default. */
export function defaultTransport({ runner = null, command = null } = {}) {
  if (process.platform === 'win32' || runner !== null) return windowsRunKeyTransport({ runner, command });
  // macOS and Linux have mechanisms (LaunchAgents, XDG autostart) that this stage does not implement. Saying
  // so is the honest answer; implementing half of it would be worse than none.
  return unsupportedTransport(`no autostart adapter is implemented for ${process.platform}`);
}

/**
 * The autostart service. This is what the CLI talks to, and it is where the OPT-IN rule lives.
 *
 * `enable()` requires an explicit call. Nothing in this module is reachable from app startup, and there is no
 * constructor side effect: a service that enables itself when constructed is not opt-in.
 */
export function createAutostartService({ transport, stateFile = null, command = null, now = () => new Date() } = {}) {
  const t = assertTransport(transport);
  return {
    status() {
      const supported = t.isSupported() === true;
      let enabled = false;
      let error = null;
      if (supported) {
        try {
          enabled = t.isEnabled() === true;
        } catch (err) {
          // A status that cannot be read is not "disabled". Reported separately so the CLI can say so.
          error = err.message;
        }
      }
      return Object.freeze({
        schema: AUTOSTART_SCHEMA,
        supported,
        enabled,
        error,
        kind: t.kind ?? 'unknown',
        // The one sentence the owner should be able to read and act on.
        summary: !supported
          ? 'autostart is not available on this platform'
          : error !== null
            ? `autostart is unavailable: ${error}`
            : enabled
              ? 'autostart is ON: APEX will start at login'
              : 'autostart is OFF: APEX will not start at login',
      });
    },
    async enable(opts = {}) {
      if (t.isSupported() !== true) {
        return { enabled: false, changed: false, reason: 'autostart is not supported on this platform' };
      }
      const exe = opts.exe ?? command;
      const result = await t.enable({ ...opts, exe });
      if (stateFile !== null) {
        try {
          mkdirSync(dirname(stateFile), { recursive: true });
          writeFileSync(stateFile, `${JSON.stringify({ schema: AUTOSTART_SCHEMA, enabled: true, at: now().toISOString(), exe }, null, 2)}\n`, 'utf8');
        } catch { /* the state file is a convenience; the transport is the truth */ }
      }
      return { enabled: true, changed: result.changed === true, exe };
    },
    async disable(opts = {}) {
      if (t.isSupported() !== true) return { enabled: false, changed: false, reason: 'autostart is not supported on this platform' };
      const result = await t.disable(opts);
      if (stateFile !== null) {
        try {
          if (existsSync(stateFile)) unlinkSync(stateFile);
        } catch { /* as above */ }
      }
      return { enabled: false, changed: result.changed === true };
    },
  };
}

/**
 * The command that autostart would register for this installation.
 *
 * Quoted because a path with a space - which on Windows is the normal case under "Program Files" - would
 * otherwise register a truncated command and start nothing at login. Returned rather than executed so a test
 * can assert it without a registry.
 */
export function autostartCommand({ nodePath = process.execPath, cliPath = join(dirname(new URL(import.meta.url).pathname), '..', 'cli.js') } = {}) {
  return `"${nodePath}" "${cliPath}" daemon start`;
}

export { homedir };
