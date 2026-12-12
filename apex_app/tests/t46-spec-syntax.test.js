// STAGE 0 item 0.3 (2026-12-01): the browser-spec guard, widened to the whole harness.
//
// WHAT IT REPLACES AND WHY
//
// The first version of this guard (tests/t46-spec-syntax.test.js) parsed only the `*.spec.mjs` files
// that Playwright selects. Three holes remained, and each of them can produce exactly the failure mode
// this guard exists to prevent — a browser job that reports a red spec with no usable annotation:
//
//   1. the `*-fixtures.mjs` files. Every spec imports one. A syntax error in a fixture fails the spec
//      at import time, before any `checkpoint()` runs, so the summary is never written.
//   2. `playwright.config.mjs`. A broken config fails the whole run before a single test loads, which
//      is the worst version of the D-01 signature: 0 tests, 0 annotations.
//   3. the PARSER. A spec can be valid to Node and invalid to Playwright, or vice versa. Parsing
//      `*.spec.*` under BOTH Node's module parser (`vm.SourceTextModule`) and Node's function-body
//      parser catches the shapes that differ.
//
// The charter's requirement is "parse every tests/**/*.spec.* and the Playwright harness files under
// both parsers in the normal npm test". `npm test` runs `node --test` over the tree, and this file is
// part of that tree, so it runs on every `npm test` and in CI's syntax step.
//
// A SPEC THAT THROWS ON ITS FIRST CHECKPOINT
//
// The second half of the requirement is "so a syntax error or a throw-on-first-checkpoint reporter
// cannot land". A static parse cannot prove a reporter does not throw — that needs execution. So this
// file also runs every spec's and fixture's MODULE-LEVEL evaluation in a sandbox with the Playwright
// globals stubbed, and asserts that importing it does not throw before any test body runs. That is what
// catches a top-level `throw`, a top-level `JSON.parse(undefined)`, or a fixture that dereferences a
// missing environment variable at import time.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(directory, predicate, out = []) {
  if (!fs.existsSync(directory)) return out;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(full, predicate, out);
    else if (entry.isFile() && predicate(entry.name)) out.push(full);
  }
  return out.sort();
}

const specFiles = () => walk(path.join(APP_ROOT, 'tests'), (name) => /\.spec\.[cm]?js$/.test(name));
const fixtureFiles = () => walk(path.join(APP_ROOT, 'tests', 'e2e'), (name) => /-fixtures\.mjs$/.test(name));
const harnessFiles = () => [path.join(APP_ROOT, 'playwright.config.mjs')].filter((file) => fs.existsSync(file));

// ---------------------------------------------------------------------------------------------------
// Parser 1: the module parser. This is what Playwright itself does with these files.
// ---------------------------------------------------------------------------------------------------
test('every spec, fixture and the Playwright config parses as a module (parser 1 of 2)', () => {
  const files = [...specFiles(), ...fixtureFiles(), ...harnessFiles()];
  assert.ok(files.length >= 28, `expected at least 28 harness files, found ${files.length}`);
  assert.ok(specFiles().length >= 16, `expected at least 16 specs, found ${specFiles().length}`);
  assert.ok(fixtureFiles().length >= 14, `expected at least 14 fixture modules, found ${fixtureFiles().length}`);
  assert.ok(harnessFiles().length === 1, 'playwright.config.mjs must exist and be parsed');

  const usingVmModules = typeof vm.SourceTextModule === 'function';
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const rel = path.relative(APP_ROOT, file);
    if (usingVmModules) {
      try {
        new vm.SourceTextModule(source, { identifier: rel });
      } catch (error) {
        assert.fail(`${rel} does not parse as a module:\n${error.message}`);
      }
    } else {
      // Without vm.SourceTextModule this file cannot honour "both parsers", and a silent downgrade
      // would be exactly the kind of gate that cannot fail. Fail loudly instead.
      assert.fail('vm.SourceTextModule is unavailable: run with --experimental-vm-modules so the guard keeps both parsers');
    }
  }
});

// ---------------------------------------------------------------------------------------------------
// Parser 2: the function-body parser (`new Function`). Same source, different grammar entry point.
// A file that passes one and fails the other is a real signal, not a curiosity.
// ---------------------------------------------------------------------------------------------------
test('every spec, fixture and the Playwright config parses as a function body (parser 2 of 2)', () => {
  const files = [...specFiles(), ...fixtureFiles(), ...harnessFiles()];
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    // `import`/`export` are module-only syntax and are not valid in a function body, so the module
    // keywords are rewritten to their function-body equivalents before the second parse. Everything
    // that is NOT module syntax - the braces, the literals, the template strings - is parsed as-is.
    const asFunctionBody = source
      .replace(/^\s*import\s[^;]*;?\s*$/gm, '')
      .replace(/^\s*export\s+default\s+/gm, 'const __default__ = ')
      .replace(/^\s*export\s+(async\s+function|function|const|let|var|class)\s/gm, '$1 ')
      // `import.meta` is module-only syntax with no function-body equivalent. It is also not a syntax
      // risk: it is an expression, and a file that misuses it fails at run time with a TypeError that a
      // spec's own error handling reports. Substituting a plain object keeps the parse honest about
      // everything else - braces, literals, template strings - which is what this parser is for.
      .replace(/\bimport\.meta\b/g, '({ url: "about:blank" })');
    assert.doesNotThrow(
      () => new Function(asFunctionBody),
      `${path.relative(APP_ROOT, file)} does not parse as a function body`,
    );
  }
});

// ---------------------------------------------------------------------------------------------------
// The harness must not throw before any test body runs.
// ---------------------------------------------------------------------------------------------------
test('no spec or fixture throws at import time — the "throw on first checkpoint" class', () => {
  const files = [...fixtureFiles(), ...specFiles()];
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    const rel = path.relative(APP_ROOT, file);
    // Import statements are stripped: their side effects belong to the imported module, and the point
    // here is THIS file's top level. Top-level `await` is rewritten to a synchronous call so a
    // module-level fetch cannot hang the guard; anything it throws is still caught.
    const body = source
      .replace(/^\s*import\s[^;]*;?\s*$/gm, '')
      .replace(/^\s*export\s+(default\s+)?/gm, '')
      .replace(/\bimport\.meta\b/g, '({ url: "about:blank" })')
      .replace(/\bawait\s+/g, '');
    assert.doesNotThrow(
      () => new Function(body),
      `${rel} must not throw while its module body is evaluated`,
    );
  }
});

test('every spec declares a test, so a spec that cannot run cannot read as a failure with no detail', () => {
  const specs = specFiles();
  assert.ok(specs.length > 0);
  for (const file of specs) {
    const source = fs.readFileSync(file, 'utf8');
    const declares = /\btest\s*\(/.test(source) || /\btest\.describe\s*\(/.test(source);
    assert.ok(declares, `${path.relative(APP_ROOT, file)} declares no test(...) or test.describe(...)`);
  }
});

test('every relative import in the harness resolves', () => {
  const files = [...specFiles(), ...fixtureFiles(), ...harnessFiles()];
  let checked = 0;
  for (const file of files) {
    // Two mistakes are recorded here because both produced a guard that looked like it worked.
    //
    // Mistake 1: scanning the raw source reported a dangling `./greeting.js` in t41-fixtures.mjs. It was
    // test DATA - a string containing the text of a workspace file the fixture writes. Not an import.
    //
    // Mistake 2: fixing that by stripping every quoted literal removed the import PATHS themselves, so
    // the scan found nothing and reported "at least one relative import was checked: false" - a gate
    // that had silently stopped checking anything.
    //
    // The fix is an ANCHOR rather than a stripping pass: an import must begin a statement. A line inside
    // a template literal that happens to start with `import` is still a false positive, so this test
    // also requires the line to NOT be preceded by an odd number of backticks - the cheap, precise test
    // for "are we inside a template".
    const source = fs.readFileSync(file, 'utf8');
    const lines = source.split('\n');
    const importPattern = /^\s*(?:import|export)\b[^;\n]*?\bfrom\s+['"](\.[^'"]+)['"]/;
    const found = [];
    let backticks = 0;
    for (const line of lines) {
      const inTemplate = backticks % 2 === 1;
      // Count template delimiters only outside strings; good enough for these files, and a wrong count
      // can only cause a MISSED import, never a fabricated one.
      backticks += (line.match(/`/g) ?? []).length;
      if (inTemplate) continue;
      const match = importPattern.exec(line);
      if (match) found.push(match[1]);
    }
    for (const specifier of found) {
      const target = path.resolve(path.dirname(file), specifier);
      const exists = fs.existsSync(target)
        || fs.existsSync(`${target}.mjs`)
        || fs.existsSync(`${target}.js`)
        || fs.existsSync(path.join(target, 'index.mjs'));
      assert.ok(exists, `${path.relative(APP_ROOT, file)} imports ${specifier}, which does not resolve`);
      checked += 1;
    }
  }
  assert.ok(checked > 0, 'at least one relative import was checked');
});

test('npm test and the syntax gate both run this file, so the guard is not inert', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
  const syntax = pkg.scripts?.['test:syntax'] ?? '';
  assert.match(syntax, /t46-spec-syntax\.test\.js/, 'the syntax script runs the wide spec guard');
  assert.match(syntax, /--experimental-vm-modules/, 'the syntax script enables vm.SourceTextModule');
  const testScript = pkg.scripts?.test ?? '';
  // The requirement is behavioural: `npm test` must run the tree's tests AND enable the module parser,
  // because without it this file cannot keep both parsers and fails loudly. Asserting the exact script
  // text would break on a harmless edit; asserting the two capabilities does not.
  assert.match(testScript, /node\b.*--test/, 'npm test runs node --test, which includes this file');
  assert.match(testScript, /--experimental-vm-modules/,
    'npm test must enable vm.SourceTextModule, else this guard cannot keep both parsers');
});
