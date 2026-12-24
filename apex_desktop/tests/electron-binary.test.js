import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isShellShimPath,
  resolveElectronBinary,
  electronSpawnSpec,
} from '../src/electron-binary.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, '..');

test('Windows resolves electron.exe from path.txt with shell: false (never electron.cmd)', () => {
  const winDesktop = 'C:\\Users\\owner\\A.P.E.X\\apex_desktop';
  const expectedPathTxt = 'C:\\Users\\owner\\A.P.E.X\\apex_desktop\\node_modules\\electron\\path.txt';
  const expectedExe = 'C:\\Users\\owner\\A.P.E.X\\apex_desktop\\node_modules\\electron\\dist\\electron.exe';

  const resolution = resolveElectronBinary({
    desktopDir: winDesktop,
    platform: 'win32',
    env: {},
    exists: (p) => p === expectedPathTxt || p === expectedExe,
    readText: (p) => (p === expectedPathTxt ? 'electron.exe\r\n' : ''),
  });

  assert.equal(resolution.executable, expectedExe);
  assert.equal(resolution.exists, true);
  assert.equal(resolution.shell, false);
  assert.equal(resolution.source, 'path.txt');
  assert.equal(isShellShimPath(resolution.executable), false);

  const spec = electronSpawnSpec(resolution, ['.'], { cwd: winDesktop });
  assert.equal(spec.command, expectedExe);
  assert.deepEqual(spec.args, ['.']);
  assert.equal(spec.options.shell, false);
});

test('Windows falls back to dist\\electron.exe when path.txt is absent', () => {
  const winDesktop = 'C:\\apex_desktop';
  const expectedExe = 'C:\\apex_desktop\\node_modules\\electron\\dist\\electron.exe';

  const resolution = resolveElectronBinary({
    desktopDir: winDesktop,
    platform: 'win32',
    env: {},
    exists: (p) => p === expectedExe,
    readText: () => '',
  });

  assert.equal(resolution.executable, expectedExe);
  assert.equal(resolution.exists, true);
  assert.equal(resolution.shell, false);
  assert.equal(resolution.source, 'dist-default');
});

test('POSIX resolves the native binary without shell: true', () => {
  const posixDesktop = '/opt/apex/apex_desktop';
  const pathTxt = '/opt/apex/apex_desktop/node_modules/electron/path.txt';
  const bin = '/opt/apex/apex_desktop/node_modules/electron/dist/electron';

  const resolution = resolveElectronBinary({
    desktopDir: posixDesktop,
    platform: 'linux',
    env: {},
    exists: (p) => p === pathTxt || p === bin,
    readText: () => 'electron\n',
  });

  assert.equal(resolution.executable, bin);
  assert.equal(resolution.exists, true);
  assert.equal(resolution.shell, false);
});

test('.cmd, .bat, and .ps1 shims and shell: true are refused unconditionally', () => {
  for (const shim of ['electron.cmd', 'C:\\bin\\electron.CMD', 'launcher.bat', 'run.ps1']) {
    assert.equal(isShellShimPath(shim), true, `${shim} must be recognised as a shell shim`);
    assert.throws(
      () => electronSpawnSpec({ executable: shim }, ['.']),
      /refusing to spawn a Windows command shim/,
    );
  }

  assert.throws(
    () => resolveElectronBinary({
      desktopDir: 'C:\\apex_desktop',
      platform: 'win32',
      env: {},
      exists: () => true,
      readText: () => '..\\..\\.bin\\electron.cmd',
    }),
    /refusing to resolve Electron to a shell shim/,
  );

  assert.throws(
    () => electronSpawnSpec({ executable: 'C:\\dist\\electron.exe' }, ['.'], { shell: true }),
    /forbids shell: true/,
  );
});

test('bin/launch.mjs, smoke.mjs, and instance-smoke.mjs never spawn electron.cmd or pass shell: true', () => {
  const pkg = JSON.parse(fs.readFileSync(join(DESKTOP_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.start, 'node bin/launch.mjs');
  for (const rel of ['bin/launch.mjs', 'smoke/smoke.mjs', 'smoke/instance-smoke.mjs']) {
    const source = fs.readFileSync(join(DESKTOP_ROOT, rel), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/electron\.cmd/i.test(source), false, `${rel} must not reference electron.cmd`);
    assert.equal(/shell\s*:\s*true/.test(source), false, `${rel} must not pass shell: true`);
    assert.match(source, /resolveElectronBinary/, `${rel} must resolve the native Electron binary`);
    assert.match(source, /electronSpawnSpec/, `${rel} must construct spawn spec via electronSpawnSpec`);
  }
});
