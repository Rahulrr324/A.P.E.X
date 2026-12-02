// T-46 STEP A item 2 (2026-12-01): the browser-spec parse guard.
//
// WHY THIS FILE EXISTS
//
// `tests/source-syntax.test.js` walks `src/` and nothing else. That left the whole `tests/` tree —
// including every `tests/e2e/*.spec.mjs` — unparsed until Playwright started. A syntax error in a spec
// therefore surfaced only *inside* the browser job, where the signature is precisely the one D-01
// records: `t46-experience.spec.mjs -> 0 passed, 1 FAILED` and no pass annotation, because the spec never
// loaded far enough to write one. A guard that runs in the fast suite and in the syntax gate turns that
// whole failure class into a named file and a line number, before any browser is launched.
//
// The 15 spec files below are the ones `playwright.config.mjs` selects. They are parsed as ES modules
// (via `vm.SourceTextModule`, which is why this suite needs `--experimental-vm-modules`, set in
// package.json) so that the check matches what Playwright actually does with them, not just `node --check`
// on a `.mjs` that might be treated differently.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const E2E_ROOT = path.join(APP_ROOT, 'tests', 'e2e');

function specFiles() {
  if (!fs.existsSync(E2E_ROOT)) return [];
  return fs.readdirSync(E2E_ROOT)
    .filter((name) => name.endsWith('.spec.mjs'))
    .sort()
    .map((name) => path.join(E2E_ROOT, name));
}

test('every browser spec parses as a module before Playwright is launched', () => {
  const files = specFiles();
  // A missing directory or an empty selection is a failure, not a skip: a guard that silently checks
  // nothing is the defect it was written to prevent.
  assert.ok(files.length >= 15, `expected at least 15 spec files, found ${files.length} in ${path.relative(APP_ROOT, E2E_ROOT)}`);
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    let parsed = false;
    if (typeof vm.SourceTextModule === 'function') {
      try {
        // eslint-disable-next-line no-new
        new vm.SourceTextModule(source, { identifier: path.relative(APP_ROOT, file) });
        parsed = true;
      } catch (error) {
        assert.fail(`${path.relative(APP_ROOT, file)} does not parse as a module:\n${error.message}`);
      }
    }
    if (!parsed) {
      // Fallback for a Node without SourceTextModule: ask the parser directly. `--check` on an .mjs
      // parses it as a module, which is the property being guarded.
      try {
        execFileSync(process.execPath, ['--check', file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (error) {
        assert.fail(`${path.relative(APP_ROOT, file)} fails node --check:\n${String(error.stderr ?? error.message).trim()}`);
      }
    }
  }
});

test('every browser spec declares at least one test — a spec that cannot run is a spec that can only fail', () => {
  const files = specFiles();
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    // Playwright's own selection surface: a spec with no `test(` and no `test.describe(` produces
    // "no tests found" rather than a pass, and on a red run that reads as a failure with no detail.
    const declares = /\btest\s*\(/.test(source) || /\btest\.describe\s*\(/.test(source);
    assert.ok(declares, `${path.relative(APP_ROOT, file)} declares no test(...) or test.describe(...)`);
  }
});

test('the fixtures every spec imports exist — a broken import is caught here, not in the browser job', () => {
  const files = specFiles();
  let checked = 0;
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      const target = path.resolve(path.dirname(file), match[1]);
      const exists = fs.existsSync(target)
        || fs.existsSync(`${target}.mjs`)
        || fs.existsSync(`${target}.js`)
        || fs.existsSync(path.join(target, 'index.mjs'));
      assert.ok(exists, `${path.relative(APP_ROOT, file)} imports ${match[1]}, which does not resolve`);
      checked += 1;
    }
  }
  assert.ok(checked > 0, 'at least one relative import was checked');
});

test('package.json runs this suite with module parsing enabled, so the guard is not inert', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
  const syntax = pkg.scripts?.['test:syntax'] ?? '';
  assert.match(syntax, /source-syntax\.test\.js/, 'the syntax script still runs the source guard');
  assert.match(syntax, /t46-spec-syntax\.test\.js/, 'the syntax script runs the spec guard too');
  assert.match(syntax, /--experimental-vm-modules/, 'the syntax script enables vm.SourceTextModule');
});
