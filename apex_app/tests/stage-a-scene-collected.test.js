// STAGE A1 (2026-12-01): the scene walk must be COLLECTED by Playwright, and this test exists because
// it once was not.
//
// WHAT WENT WRONG, because the mechanism matters more than the fix
//
// `playwright.config.mjs` lists its suites in an explicit `testMatch` allowlist rather than a glob. When
// `t47-scene.spec.mjs` was added, nobody added it to that list. Playwright reported
//
//     Error: No tests found.  Total: 0 tests in 0 files
//
// and exited non-zero. So CI WAS red - but for the wrong reason, and in a way that would have become
// invisible: an operator seeing "scene walk: 0 tests" has every incentive to relax the step until it is
// green, and a green step that collected no tests is a gate that has never run while claiming to.
//
// A test that reads the config and asserts the file is matched is therefore not a formality. It is the
// difference between "the scene walk is enforced" and "a command that mentions the scene walk exited 0".
//
// The check is deliberately on the CONFIG rather than on a Playwright run: `npm test` has to be able to
// catch this without a browser, and a run-based check would skip exactly where the bug lives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Pull the `testMatch` array out of the config without importing it: the config is an ESM module that
 *  calls `defineConfig`, and importing it in a `node --test` process is a dependency this test does not
 *  need. Reading the literal is enough to answer "is this file listed". */
function testMatchEntries() {
  const text = readFileSync(join(appRoot, 'playwright.config.mjs'), 'utf8');
  const match = text.match(/testMatch:\s*\[([\s\S]*?)\]/);
  assert.ok(match, 'playwright.config.mjs must declare a testMatch array');
  return Array.from(match[1].matchAll(/'([^']+)'/g)).map((entry) => entry[1]);
}

test('A1: every spec file in tests/e2e is either matched or explicitly ignored', () => {
  const matched = testMatchEntries();
  const configText = readFileSync(join(appRoot, 'playwright.config.mjs'), 'utf8');
  const ignored = Array.from((configText.match(/testIgnore:\s*\[([\s\S]*?)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)).map((m) => m[1]);
  const specs = readdirSync(join(appRoot, 'tests', 'e2e')).filter((name) => name.endsWith('.spec.mjs'));
  assert.ok(specs.length > 0, 'there must be spec files to check');

  // Glob to regex, in the right order: escape the dots and the JAVASCRIPT wildcards FIRST, then turn the
  // glob's own `*` into matchers. An earlier version substituted `*` before escaping dots, so `spec.mjs`
  // became `spec\.mjs` and then lost its backslash - and `apex-browser.spec.mjs`, which IS in testIgnore,
  // was reported as appearing in neither list. A matcher that reports a false positive is worse than no
  // matcher: it teaches the reader to distrust the check.
  const globToRegExp = (glob) => {
    const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    const pattern = escaped.replace(/\*\*\//g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '(?:.*/)?');
    return new RegExp(`^${pattern}$`);
  };
  for (const spec of specs) {
    const relative = `tests/e2e/${spec}`;
    const isMatched = matched.some((glob) => globToRegExp(glob).test(relative));
    const isIgnored = ignored.some((glob) => globToRegExp(glob).test(relative));
    // The failure message names the exact line to add, because the next person to hit this needs the fix,
    // not a diagnosis.
    assert.ok(
      isMatched !== isIgnored,
      `${relative} is ${isMatched ? 'matched AND ignored' : 'neither matched nor ignored'} by playwright.config.mjs - `
      + `add '**/${spec}' to testMatch (or to testIgnore if it is history). A spec that is not collected is a `
      + 'suite that never runs, and a suite that never runs reports as a green step that measured nothing.',
    );
  }
});

test('A1 BROKEN FIXTURE: the scene spec is matched, and removing it is what the check catches', () => {
  const matched = testMatchEntries();
  assert.ok(
    matched.some((glob) => glob.includes('t47-scene.spec.mjs')),
    'the scene walk must be listed in testMatch; without it Playwright reports "No tests found"',
  );
});

test('A1: the scene walk is its own CI step, so a red scene is distinguishable from a red deck', () => {
  const workflow = readFileSync(join(appRoot, '..', '.github', 'workflows', 'apex-app-tests.yml'), 'utf8');
  assert.match(workflow, /name: Scene walk \(Stage A, \/scene\)/, 'the scene walk must have its own step');
  assert.match(workflow, /t47-scene\.spec\.mjs/, 'the step must name the scene spec, not the whole suite');
  assert.match(workflow, /name: stage-a-review/, 'the review set must be its own artifact');
  // The charter's review set: a separate artifact, at most 2.5 MB, with a manifest and ONE contact sheet.
  assert.match(workflow, /contact-sheet\.html/, 'the review set must contain one contact sheet');
  assert.match(workflow, /2_500_000/, 'the review set must enforce its own size ceiling');
});

test('A1: the scene walk does not use a downloaded Playwright browser', () => {
  // CI runs a SYSTEM Edge/Chromium. `chromium.launch()` with no executable passes on a developer machine
  // that ran `playwright install` and fails on the runner; resolving through the shared helper is what
  // makes the same code path work in both places.
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walk, /resolveBrowser\(/, 'the walk must resolve the browser the same way the other suites do');
  assert.match(walk, /executablePath: resolution\.executable/, 'the walk must launch the resolved executable');
  assert.match(walk, /NO BROWSER/, 'a host with no browser must say so, not crash with a path');
});

test('A1: a measurements file written by the scene walk carries its provenance', () => {
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  // The writer, not a hand-built string: A0.3's rule is that the file is generated by code from the run.
  assert.match(walk, /writeMeasurements\(/, 'the walk must write the measurements file through the generator');
  assert.doesNotMatch(walk, /writeFileSync\([^)]*stage-a-measurements\.txt/, 'the walk may not hand-write the measurements file');
  assert.match(walk, /GITHUB_SHA|head,/, 'the walk must accept the head hash for the file header');
});
