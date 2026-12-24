// Resolve the real Electron executable for apex_desktop smoke scripts without `.cmd`/`.bat`
// shims or `shell: true`. Pure Node, no Electron runtime import, so `node --test` can exercise
// Windows and POSIX resolution on any host.
//
// Why this exists:
//   Spawning `node_modules/.bin/electron.cmd` with `shell: true` on Windows launches `cmd.exe /c`,
//   and `child.kill('SIGTERM')` terminates `cmd.exe` (via TerminateProcess) while leaving the
//   grandchild `electron.exe` alive holding the Chromium SingletonLock. The `electron` npm package
//   records the real binary path relative to `node_modules/electron/dist` inside `path.txt` (or
//   via `ELECTRON_OVERRIDE_DIST_PATH`), so resolving `electron.exe` directly lets Node spawn and
//   signal the real process with `shell: false`.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function isShellShimPath(executablePath) {
  if (typeof executablePath !== 'string' || executablePath.length === 0) return false;
  return /\.(cmd|bat|ps1)$/i.test(executablePath.trim());
}

export function resolveElectronBinary({
  desktopDir,
  platform = process.platform,
  env = process.env,
  exists = existsSync,
  readText = (filePath) => readFileSync(filePath, 'utf8'),
} = {}) {
  if (typeof desktopDir !== 'string' || desktopDir.length === 0) {
    throw new TypeError('desktopDir must be a non-empty path string');
  }

  const sep = platform === 'win32' && desktopDir.includes('\\') && !desktopDir.includes('/')
    ? '\\'
    : null;
  const joinPath = (...parts) => {
    if (sep === '\\') {
      return parts
        .filter((part) => typeof part === 'string' && part.length > 0)
        .map((part, index) => (index === 0 ? part.replace(/[\\/]+$/, '') : part.replace(/^[\\/]+|[\\/]+$/g, '')))
        .join('\\');
    }
    return join(...parts);
  };

  const electronPkgDir = joinPath(desktopDir, 'node_modules', 'electron');
  const pathTxtFile = joinPath(electronPkgDir, 'path.txt');

  let relBinary = null;
  if (exists(pathTxtFile)) {
    const raw = String(readText(pathTxtFile) ?? '').trim();
    if (raw.length > 0) relBinary = raw;
  }

  const defaultBinary = platform === 'win32'
    ? 'electron.exe'
    : platform === 'darwin'
      ? 'Electron.app/Contents/MacOS/Electron'
      : 'electron';

  const overrideDist = env && typeof env.ELECTRON_OVERRIDE_DIST_PATH === 'string'
    && env.ELECTRON_OVERRIDE_DIST_PATH.trim().length > 0
    ? env.ELECTRON_OVERRIDE_DIST_PATH.trim()
    : null;

  const candidate = overrideDist
    ? joinPath(overrideDist, relBinary || defaultBinary)
    : joinPath(electronPkgDir, 'dist', relBinary || defaultBinary);

  if (isShellShimPath(candidate)) {
    throw new Error(`refusing to resolve Electron to a shell shim (${candidate}); expected native binary`);
  }

  return Object.freeze({
    executable: candidate,
    exists: Boolean(exists(candidate)),
    shell: false,
    source: overrideDist ? 'ELECTRON_OVERRIDE_DIST_PATH' : (relBinary ? 'path.txt' : 'dist-default'),
  });
}

export function electronSpawnSpec(resolution, args = ['.'], options = {}) {
  if (!resolution || typeof resolution.executable !== 'string' || resolution.executable.length === 0) {
    throw new TypeError('resolution must carry a non-empty executable path');
  }
  if (isShellShimPath(resolution.executable)) {
    throw new Error(`refusing to spawn a Windows command shim (${resolution.executable})`);
  }
  if (options && options.shell === true) {
    throw new Error('electronSpawnSpec forbids shell: true so child.kill() signals Electron directly');
  }
  return Object.freeze({
    command: resolution.executable,
    args: Object.freeze([...args]),
    options: Object.freeze({
      ...options,
      shell: false,
    }),
  });
}
