#!/usr/bin/env node
// M0 syntax guard (docs/APEX_MASTER_BUILD_SPEC.md Section 8): node --check on every .js/.mjs in
// apex_app (src, tests, tools, bin, root configs; node_modules excluded), plus a parse of the
// served UI client, which lives inside a template string in src/ui/assets.js and so is invisible
// to a per-file check. tests/source-syntax.test.js already covers src/ + UI_CLIENT inside the
// test runner; this guard additionally covers the trees the test runner does not parse as code
// (tests/, tools/, bin/) and runs standalone or as the tail of `npm run test:syntax`.
//
// Exit 0 when every file parses; exit 1 listing every failure otherwise. Run it before
// committing: it is the cheapest possible proof that an edit did not break syntax anywhere.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { UI_CLIENT } from '../src/ui/assets.js';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOTS = ['src', 'tests', 'tools', 'bin'];
const ROOT_FILES = ['playwright.config.mjs'];
const EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);

function collect(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, out);
    else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name))) out.push(full);
  }
}

const files = [];
for (const root of ROOTS) {
  const abs = path.join(APP_ROOT, root);
  if (fs.existsSync(abs)) collect(abs, files);
}
for (const name of ROOT_FILES) {
  const abs = path.join(APP_ROOT, name);
  if (fs.existsSync(abs)) files.push(abs);
}
files.sort();

const failures = [];
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    failures.push(`${path.relative(APP_ROOT, file)}: ${String(error.stderr ?? error.message).trim()}`);
  }
}

try {
  new vm.Script(UI_CLIENT, { filename: 'apex-ui-client.js' });
} catch (error) {
  failures.push(`served UI client (UI_CLIENT in src/ui/assets.js): ${String(error.message).trim()}`);
}

if (failures.length > 0) {
  console.error(`check-syntax: ${failures.length} failure(s) across ${files.length} files + UI client:`);
  for (const failure of failures) console.error(`  ${failure}`);
  process.exit(1);
}
console.log(`check-syntax: OK — ${files.length} .js/.mjs files parse, served UI client parses.`);
