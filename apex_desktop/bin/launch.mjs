#!/usr/bin/env node
// Native Electron launcher for apex_desktop.
// Spawns the platform Electron binary directly (`shell: false`, never `.cmd`/`.bat`/`.ps1`)
// so Windows + Node 24+ never hit `spawn EINVAL` or space-in-path quoting failures.

import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { electronSpawnSpec, resolveElectronBinary } from '../src/electron-binary.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const APEX_DESKTOP_DIR = resolve(HERE, '..');

let resolution;
try {
  resolution = resolveElectronBinary({ desktopDir: APEX_DESKTOP_DIR });
} catch (error) {
  process.stderr.write(`apex_desktop: ${error?.message ?? error}\n`);
  process.exit(1);
}

if (!resolution.exists) {
  process.stderr.write(
    `apex_desktop: Electron binary not found at ${resolution.executable}. Run "npm ci" in apex_desktop first.\n`,
  );
  process.exit(1);
}

const spec = electronSpawnSpec(resolution, ['.', ...process.argv.slice(2)], {
  cwd: APEX_DESKTOP_DIR,
  env: process.env,
  stdio: 'inherit',
});

const child = spawn(spec.command, [...spec.args], spec.options);

child.on('error', (error) => {
  process.stderr.write(`apex_desktop: failed to launch ${spec.command}: ${error?.message ?? error}\n`);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
