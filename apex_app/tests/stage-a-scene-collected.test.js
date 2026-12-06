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

// ---------------------------------------------------------------------------------------------
// The two ROUTING bugs from CI run 47047099035. Both were found by running the walk, not by reading
// the diff, and both deserve a test that fails if they come back.
// ---------------------------------------------------------------------------------------------

test('A1: the walk builds the scene URL with the URL parser, not by concatenation', () => {
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  // `${baseUrl}/scene` where baseUrl already ends in '/' produces '//scene'. `new URL('//scene', base)`
  // parses 'scene' as the HOST, the request arrives as pathname '/', and the server answers with the
  // DECK. The walk then measured the old deck and reported "the Core has no painted box" - a precise
  // and entirely wrong statement about a page the scene never was.
  assert.doesNotMatch(walk, /\$\{baseUrl\}\/scene/, 'a string join can silently produce a double slash');
  assert.match(walk, /new URL\('\/scene', baseUrl\)/, 'the scene URL must be built by the URL parser');
});

test('A1: the walk refuses to measure a page that is not the scene', () => {
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  // The identity check is what turns "the wrong page" from three viewports of confident nonsense into
  // one named error.
  assert.match(walk, /data-scene/, 'the walk must read the page identity');
  assert.match(walk, /is not the new scene/, 'the walk must refuse to measure a page that is not the scene');
});

test('A1: the scene route normalises a trailing slash and refuses a protocol-relative target', () => {
  const server = readFileSync(join(appRoot, 'src', 'ui', 'server.js'), 'utf8');
  // `/scene/` used to serve the deck, because the '/' branch treats anything unmatched as the deck.
  assert.match(server, /replace\(\/\\\/\{2,\}\/g, '\/'\)/, 'the route must collapse repeated slashes');
  assert.match(server, /replace\(\/\\\/\$\/, ''\)/, 'the route must strip a trailing slash');
  // `//scene` is parsed by `new URL` as host "scene", arriving as '/'. It cannot be redirected (no route
  // reflects a pathname into a Location), but a target that means something other than it appears to be
  // is refused rather than answered with a page the caller did not ask for.
  assert.match(server, /Malformed request target/, 'a protocol-relative target must be refused');
});

test('A1: the measurements writer is not shadowing the path module', () => {
  // `writeMeasurements(fs, path, run)` used to declare its second parameter `path`, which shadowed the
  // imported module. `path.dirname(path)` then called a method on its own string argument. It never
  // surfaced in the deck's walk because that caller passed an object with `dirname` bolted on - and a
  // caller that has to compensate for the writer is the writer's bug, not the caller's.
  const writer = readFileSync(join(appRoot, 'tests', 'e2e', 'measurements.mjs'), 'utf8');
  assert.match(writer, /export function writeMeasurements\(fs, filePath, run, provenance\)/,
    'the parameter must not be named `path`: it shadows the module');
  assert.match(writer, /path\.dirname\(filePath\)/, 'the writer must use the path module on its own argument');
  // And the walk must pass a real fs, not a decorated stand-in that hides the next one.
  const spec = readFileSync(join(appRoot, 'tests', 'e2e', 't47-scene.spec.mjs'), 'utf8');
  assert.match(spec, /import \* as fs from 'node:fs'/, 'the spec must import the real fs');
  assert.doesNotMatch(spec, /existsSync: \(p\) => !!p, dirname:/, 'a hand-built fs hides writer bugs');
});

test('A1: the card-free chain stops before body, because the page is painted', () => {
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  // Every viewport failed with "body has a background of rgb(4, 7, 13)" - true of the page, and not a
  // card box. The rule is about a box AROUND the Core.
  assert.match(walk, /node && node !== document\.body/, 'the ancestor chain must exclude body');
  assert.doesNotMatch(walk, /if \(node === document\.body\) break;/, 'including body made the card gate vacuous');
});

test('A1: the stylesheet agrees with the header gate at the phone boundary', () => {
  const scene = readFileSync(join(appRoot, 'src', 'ui', 'scene.js'), 'utf8');
  // evaluateHeader picks 44px at <=720px. A stylesheet that stays at 48px disagrees at exactly one width,
  // and CI caught it: "phone: header FAILED - height 48px exceeds 44px".
  assert.match(scene, /@media \(max-width: 720px\)/, 'the phone breakpoint must match the gate');
  assert.match(scene, /height: 44px; min-height: 44px; max-height: 44px/, 'the phone header must be 44px');
  assert.match(scene, /\.scene-header > \* \{ white-space: nowrap/, 'header children must not wrap inside the strip');
});

test('A1: the header row counter ignores elements that are not painted', () => {
  // The exact number sequence that failed on CI run 47075920156: four badges on one line plus two hidden
  // at phone width, which measured 0x0 at top 0. Their centre of 0 invented a second line -
  // "lineCentres": [21.5, 0] - and the gate reported a wrap that had not happened.
  const measured = [
    { top: 13.6, height: 15.8 }, { top: 16.2, height: 10.6 },
    { top: 13.6, height: 15.8 }, { top: 13.6, height: 15.8 },
    { top: 0, height: 0 }, { top: 0, height: 0 },
  ];
  const painted = measured
    .filter((child) => child.height > 0)
    .map((child) => ({ ...child, centre: child.top + child.height / 2 }));
  const tallest = Math.max(...painted.map((child) => child.height));
  const tolerance = Math.max(tallest / 2, 2);
  const centres = [];
  for (const child of painted) {
    if (!centres.some((centre) => Math.abs(centre - child.centre) <= tolerance)) centres.push(child.centre);
  }
  assert.equal(centres.length, 1, `one line, got ${JSON.stringify(centres)}`);

  // And the source must do that filtering: a zero-height child is not a line of text.
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walk, /child\.height > 0 && child\.style\.visibility !== 'hidden' && child\.style\.display !== 'none'/,
    'the row counter must exclude unpainted children');
});

test('A1: every scene measurement row reads a field its judge actually returns', async () => {
  // THE BUG THIS CATCHES: `scene_panel_reachability` read `v.panels.length` and `v.failures`, but
  // `evaluatePanels` returns `{ ok, panels: <count>, failed: [...], verdicts: [...] }`. `panels` is a
  // NUMBER and there is no `failures` key, so the row produced `undefined` and the writer rendered
  // **"not measured"** for a gate that had run and passed. The only symptom was a red provenance test
  // that named the row - after three CI cycles of guessing at the propagation.
  //
  // So each row is exercised against a realistic judge output and must produce a VALUE, not undefined.
  const { evaluatePanels } = await import('../src/ui/layout-gates.js');
  const { renderMeasurements } = await import('./e2e/measurements.mjs');
  const panels = evaluatePanels([
    { label: 'm', clientHeight: 100, scrollHeight: 300, overflowY: 'auto', clippedContent: 200, lastChildVisible: true, lastChildScrolledIntoView: true },
  ]);
  const row = {
    viewport: { name: 'desktop' }, mode: 'scene',
    coreVerdict: {
      diameter: 540, areaRatio: 12.3, ok: true,
      containment: { ok: true, inside: true, pointsHit: 9, pointsExpected: 9 },
      cardFree: { ok: true, checked: 4, offenders: [] },
      largestOther: { label: 'x', width: 100, height: 100 },
    },
    headerVerdict: { height: 48, ok: true, max: 48, rows: 1 },
    documentVerdict: { ok: true, bodyOverflowY: 'visible', htmlOverflowY: 'visible', clippedInside: 0 },
    interactiveVerdict: {
      count: 3, railCount: 1, ok: true, max: 15, railMax: 12,
      // Item 3 requires the SELECTOR LIST to be published, so the fixture carries one. A count with no
      // list is what made "5 interactive elements" uncheckable in the first place.
      counted: [
        { tag: 'button', id: 'scene-sound', selector: 'button#scene-sound' },
        { tag: 'input', id: 'scene-input', selector: 'input#scene-input' },
        { tag: 'button', id: 'scene-send', selector: 'button#scene-send' },
      ],
    },
    scenePanels: panels,
    sceneHorizontal: { ok: true, overflowPx: 0, failing: [] },
    sceneAnimation: { ringLayers: 5, ticks: 72, blocks: 20, fps: 61 },
    // STAGE A6: the golden row travels on the same carrier as every other scene verdict. Adding a row
    // without adding it here is exactly what this test exists to catch - it failed on first run with
    // `scene_golden_geometry | not measured`, which is the guard doing its job rather than a nuisance.
    sceneGolden: {
      ok: true, differences: [], ringsCompared: 5, seed: 0x5eed,
      kind: 'geometry-snapshot', pixelComparison: 'NOT MEASURED - no rasteriser in this harness',
    },
    sceneStateWord: 'INITIALIZING',
    // STAGE A TIGHTENING: the boot duration (item 1) and the selector list (item 3) travel on the same
    // carrier. This guard caught both on the first run, exactly as it caught the golden row before -
    // a new row without its fixture reads "not measured" for a gate that ran.
    boot: { elapsedMs: 412.3, clock: 'performance.now', budgetMs: 4000, overBudget: false, attrMs: '412.3' },
    // STAGE A-REV: the four rows added for items 2, 3 and 6. Same lesson again - a row without a fixture
    // reads "not measured" for a gate that ran - so they are carried here on the day they are written.
    coverage: { fraction: 0.612, parts: [{ name: 'core', area: 254016 }, { name: 'header', area: 76800 }], viewport: { w: 1600, h: 900 } },
    beams: [{ module: 'module-missions', x: 220, y: 300, box: { left: 12, top: 60, right: 232, bottom: 400 }, distanceToBoxPx: 0 }],
    moduleVisibility: [
      { id: 'module-missions', hidden: false, display: 'flex', rows: 3, box: { w: 220, h: 340 } },
      { id: 'module-sensors', hidden: true, display: 'none', rows: 0, box: { w: 0, h: 0 } },
    ],
    identityStructure: {
      ok: true, pairsChecked: 21, minDiffering: 4,
      detail: 'classic[rings 5, ticks 72, blocks 20, spacing 1] tactical[rings 6, ticks 60, blocks 24, spacing 0.92]',
    },
  };
  const text = renderMeasurements({ viewports: [row], failures: [] }, { head: 'h', runId: 'r', timestamp: 't', stage: 'A (scene)' });
  const sceneRows = text.split('\n').filter((line) => /^scene_/.test(line));
  assert.ok(sceneRows.length >= 14, `expected at least 14 scene rows, got ${sceneRows.length}`);
  const notMeasured = sceneRows.filter((line) => /\| not measured \|/.test(line));
  assert.deepEqual(notMeasured, [],
    'no scene gate may read "not measured" when the judge returned a verdict - that means the row is '
    + 'reading a field the judge does not produce');
  // And the panel row specifically must carry the count, not an empty cell.
  const panelRow = sceneRows.find((line) => line.startsWith('scene_panel_reachability'));
  assert.match(panelRow, /\| 1 \|/, `the panel row must carry the panel count: ${panelRow}`);
});

test('A1: the scene walk takes the review screenshots it is required to take', () => {
  // Screenshots and the measurements write were gated on the SAME `fs` handle, so turning the write off in
  // the spec also turned the review set off. CI then reported
  //   stage-a-review | 0 viewport images, 0 bytes, manifest + one contact sheet
  // and called the step a success. A review artifact with no images in it is not a review artifact.
  const spec = readFileSync(join(appRoot, 'tests', 'e2e', 't47-scene.spec.mjs'), 'utf8');
  assert.match(spec, /screenshots: true/, 'the scene walk must take screenshots');
  assert.match(spec, /screenshotDir,/, 'and must say where they go');
  const walk = readFileSync(join(appRoot, 'tests', 'e2e', 'scene-walk.mjs'), 'utf8');
  assert.match(walk, /if \(screenshots\) \{/, 'the screenshot branch must not depend on the fs handle');
  assert.doesNotMatch(walk, /if \(screenshots && fs\)/, 'gating both on one handle is what produced an empty review set');
});
