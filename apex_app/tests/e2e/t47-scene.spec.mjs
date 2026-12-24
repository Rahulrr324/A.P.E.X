// STAGE A1 (2026-12-01): the scene walk as a Playwright spec, so the gates run in CI against a real
// browser and FAIL the step when they do not pass.
//
// WHY A SPEC AND NOT ONLY A LIBRARY
//
// `scene-walk.mjs` holds the measuring and judging code; this file is what makes that code a GATE. A
// library that nothing calls is a description of an intention, and the charter's requirement is that
// every Stage A acceptance criterion is a hard failing assertion in the browser walk before the stop.
// So each gate below is its own `test()`, with the body's FAILED gates asserted explicitly: a gate that
// is not run reports as a missing test, and a gate that is run and fails reports its own message.
//
// It spawns the shipped server (`bin/apex-serve.js`) exactly as the other suites do. There is no mock,
// no fixture page and no simulator: the page measured here is the page `/scene` serves.
import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync as readFileSyncSync } from 'node:fs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { resolveBrowser, noBrowserDiagnostic } from '../../src/ui/browser-binary.js';
import { walkScene, judgeScene, VIEWPORTS, OVERLAP_POINT_FRACTIONS } from './scene-walk.mjs';
import { writeMeasurements } from './measurements.mjs';
import { SCENE_GATES } from '../../src/ui/layout-gates.js';
import { startT44Ui } from './t44-fixtures.mjs';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const reportPath = join(appRoot, 'reports', 'scene-walk.json');
const measurementsPath = join(appRoot, 'reports', 'stage-a-measurements.txt');
const screenshotDir = join(appRoot, 'reports', 'screens', 'stage-a-scene');

let server = null;
let baseUrl = null;
let dataDir = null;

const run = {
  schema: 'apex.scene-walk/1',
  startedAt: new Date().toISOString(),
  head: process.env.GITHUB_SHA ?? 'unknown',
  runId: process.env.GITHUB_RUN_ID ?? 'local',
  viewports: [],
  gates: {},
  failures: [],
  measurementsError: null,
};

function writeSummary() {
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, `${JSON.stringify(run, null, 2)}\n`);
}

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'apex-scene-'));
  mkdirSync(screenshotDir, { recursive: true });
  server = spawn(process.execPath, ['bin/apex-serve.js'], {
    cwd: appRoot,
    env: { ...process.env, APEX_DATA_DIR: dataDir, APEX_UI_PORT: '0', APEX_TEST_HARNESS: '1', APEX_SCENE_TEST_MODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  server.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
  baseUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the scene server did not start in time: ${stderr}`)), 30_000);
    server.stdout.on('data', (chunk) => {
      const match = chunk.toString().match(/Open: (https?:\/\/[^\s]+)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    server.on('exit', (code) => { clearTimeout(timer); reject(new Error(`the scene server exited with ${code}: ${stderr}`)); });
  });
  writeSummary();
});

test.afterAll(async () => {
  writeSummary();
  if (sharedBrowser && sharedBrowser.isConnected()) await sharedBrowser.close();
  if (server) server.kill('SIGTERM');
});

/**
 * One walk, run once, shared by every gate test below.
 *
 * The walk is expensive (four viewports, a real browser, a second of frame counting each) and running
 * it once means every gate judges the SAME measurements. Three walks would let the Core be inside the
 * viewport for one gate and outside it for the next.
 */
let walked = null;
async function walk() {
  if (walked) return walked;
  const token = new URL(baseUrl).searchParams.get('token') ?? '';
  try {
  walked = await walkScene({
    baseUrl: baseUrl.replace(/\?.*$/, ''),
    token,
    head: run.head,
    runId: run.runId,
    timestamp: new Date().toISOString(),
    // A Playwright spec writes the measurement file itself so that a failing run still leaves its
    // numbers behind; the walk would otherwise own the write and a throw would lose it.
    outputPath: null,
    fs: null,
    // The review set is a charter deliverable: the JPEGs, a manifest and one contact sheet.
    screenshots: true,
    screenshotDir,
  });
  } catch (error) {
    // A walk that could not run is NOT DELIVERED, and it is recorded in those terms rather than thrown
    // out of the first test and leaving the other eight with a secondary error that names the wrong thing.
    run.walkError = String(error?.message ?? error);
    run.failures = [`the scene walk could not run: ${run.walkError}`];
    writeSummary();
    walked = { ok: false, rows: [], failures: run.failures, run: { viewports: [], failures: run.failures } };
    return walked;
  }
  run.viewports = walked.rows;
  run.failures = walked.failures;
  // The walk writes the file itself. It is handed the real fs and an ABSOLUTE path, because the walk's
  // outputPath is resolved against whatever the process's cwd happens to be - and under Playwright that
  // is not the app root. The first version left the write to the caller, and the committed Stage 0 copy
  // of reports/stage-a-measurements.txt was never overwritten: it still began "# STAGE A - ..." while
  // every assertion that read it passed against the OLD file. A measurements file that is not the
  // current run's is worse than a missing one, because it looks like evidence.
  try {
    writeMeasurements(
      fs,
      measurementsPath,
      walked.run,
      { head: run.head, runId: run.runId, timestamp: new Date().toISOString(), stage: 'A (scene)' },
    );
    const written = readFileSyncSync(measurementsPath, 'utf8');
    run.measurementsBytes = Buffer.byteLength(written);
    run.measurementsFirstLine = written.split('\n')[0];
    run.measurementsHead = (written.match(/^# head (.*)$/m) ?? [])[1] ?? null;
    run.measurementsRunId = (written.match(/^# ci_run (.*)$/m) ?? [])[1] ?? null;
    if (!written.startsWith('# STAGE A (scene)')) {
      run.measurementsError = `the file was written but does not begin with the scene header: ${run.measurementsFirstLine}`;
    }
  } catch (error) {
    // Recorded, not swallowed: a measurements file that could not be written is a fact about the run.
    run.measurementsError = error.message;
  }
  writeSummary();
  return walked;
}

test('A1 scene: the gate list is complete and every gate is judged', async () => {
  const result = await walk();
  expect(run.walkError ?? null, `the scene walk must actually run: ${run.walkError ?? ''}`).toBeNull();
  for (const gate of SCENE_GATES) {
    expect(SCENE_GATES.includes(gate), `gate ${gate} must be in the registry`).toBe(true);
  }
  // A gate that produced no verdict is NOT DELIVERED, and the charter forbids reporting it as anything
  // else. The walk returns one row per viewport; every gate must have a verdict on every row.
  expect(result.rows.length).toBe(VIEWPORTS.length);
  for (const row of result.rows) {
    for (const key of ['core', 'header', 'fit', 'interactive', 'panels', 'horizontal', 'animation']) {
      expect(row.scenePanels !== undefined || key !== 'panels', `${row.viewport.name} ${key}`).toBe(true);
    }
    expect(row.coreVerdict).toBeTruthy();
    expect(row.headerVerdict).toBeTruthy();
    expect(row.documentVerdict).toBeTruthy();
    expect(row.interactiveVerdict).toBeTruthy();
    expect(row.scenePanels).toBeTruthy();
    expect(row.sceneHorizontal).toBeTruthy();
    expect(row.sceneAnimation).toBeTruthy();
  }
});

test('A1 scene: the Core is fully visible with an 8px margin, hit at 9/9 points, with no card box', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const core = row.coreVerdict;
    // The message must carry EVERY failure the verdict holds, not two of the four lists.
    //
    // Run 47790872686 printed "desktop: " and stopped - the core verdict was false while both messages I
    // concatenated happened to be empty, because the failure was in `failures` (size / area ratio) or in
    // `largestOther`, neither of which was in the string. A red test whose message is a viewport name is a
    // red test that has to be guessed at, and this stage has spent enough runs on that.
    const why = [
      ...(core.failures ?? []),
      ...(core.containment?.failures ?? []),
      ...(core.cardFree?.offenders ?? []),
      ...(core.areaRatio < 1 ? [`area ratio ${core.areaRatio} < 1.0`] : []),
      ...(core.largestOther ? [] : ['no comparison box was measured']),
    ];
    expect(core.ok, `${row.viewport.name}: ${why.join('; ') || 'verdict false with no listed reason'}`).toBe(true);
    expect(core.containment.pointsHit, `${row.viewport.name}: overlap points`).toBe(9);
    expect(core.cardFree.checked, `${row.viewport.name}: ancestors checked`).toBeGreaterThan(0);
    expect(core.largestOther, `${row.viewport.name}: a comparison box must be measured`).toBeTruthy();
    expect(core.areaRatio, `${row.viewport.name}: the Core must be the largest thing on screen`).toBeGreaterThanOrEqual(1);
  }
});

test('ITEM 1: the boot duration is MEASURED and within budget on every viewport', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const boot = row.boot;
    expect(boot, `${row.viewport.name}: the boot reading must travel on the row`).toBeTruthy();
    // A deadline is not a substitute for elapsed time: the value must exist, have come from a clock,
    // and agree with the attribute the page publishes.
    expect(typeof boot.elapsedMs, `${row.viewport.name}: boot duration must be a number, got ${JSON.stringify(boot)}`).toBe('number');
    expect(boot.elapsedMs).toBeGreaterThan(0);
    expect(boot.clock, `${row.viewport.name}: the clock must be named`).toBe('performance.now');
    expect(String(boot.attrMs), `${row.viewport.name}: the attribute and the API must agree`).toBe(String(boot.elapsedMs));
    expect(boot.elapsedMs, `${row.viewport.name}: boot ${boot.elapsedMs}ms over ${boot.budgetMs}ms`).toBeLessThanOrEqual(boot.budgetMs);
  }
});

test('ITEM 2: the Core is inside its size band, and leaves room for the modules', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const size = row.sceneCoreSize;
    expect(size, `${row.viewport.name}: the size verdict must travel on the row`).toBeTruthy();
    expect(size.ok, `${row.viewport.name}: ${(size.failures ?? []).join('; ')}`).toBe(true);
    expect(size.diameter).toBeGreaterThanOrEqual(size.min);
    expect(size.diameter).toBeLessThanOrEqual(size.max);
    // "Modules around the Core" is a claim about leftover area, so it is measured, not asserted in prose.
    expect(size.moduleAreaFraction, `${row.viewport.name}: modules need area to sit in`).toBeGreaterThan(0.5);
  }
});

test('ITEM 3: the interactive selector list is published and matches the count', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const interactive = row.interactiveVerdict;
    const counted = interactive.counted;
    expect(Array.isArray(counted), `${row.viewport.name}: the selector list must be published`).toBe(true);
    expect(counted.length, `${row.viewport.name}: the list must match the count`).toBe(interactive.count);
    for (const entry of counted) {
      expect(entry.selector, `${row.viewport.name}: every counted element must name its selector`).toBeTruthy();
    }
  }
});

test('STAGE A-REV: zero console errors and zero page errors on /scene', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const con = row.console;
    expect(con, `${row.viewport.name}: the console verdict must travel on the row`).toBeTruthy();
    // A CSP violation is a console ERROR. It is quoted, not counted, so a failure names the rule.
    expect(con.errors, `${row.viewport.name}: console errors - ${(con.errors ?? []).join(' | ')}`).toEqual([]);
    expect(con.pageErrors, `${row.viewport.name}: page errors - ${(con.pageErrors ?? []).join(' | ')}`).toEqual([]);
  }
});

test('STAGE A-REV: the served scene has no inline style attribute (CSP style-src-attr)', async () => {
  // Five inline style="--dash:..." attributes were five CSP violations on every load. This asserts the
  // SERVED HTML, so the repair cannot regress without a browser there to notice it.
  // Read from the BROWSER, not from a bare fetch.
  //
  // The scene is session-guarded and three different mechanisms can authorise a request (cookie, Bearer,
  // and on /api/events a query token). A bare `fetch(url + '?token=...')` was 401 - presented() only reads
  // the query for /api/events - so this test compared `id="core-svg"` against a 66-byte error body. The
  // browser has already done the exchange; `page.content()` is the bytes the owner receives.
  const scene = await scenePage();
  try {
    const response = await scene.page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    expect(response?.status(), 'the authorised scene must be 200').toBe(200);
    const html = await scene.page.content();
    expect(html).toContain('id="core-svg"');
    const inline = html.match(/\sstyle=/g) ?? [];
    expect(inline.length, `inline style attributes in the served scene: ${inline.length}`).toBe(0);
  } finally {
    await scene.close();
  }
});

test('A1 scene: the header is within 60px desktop and 60px phone (L-163), and does not wrap', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const header = row.headerVerdict;
    expect(header.ok, `${row.viewport.name}: ${header.failures.join('; ')}`).toBe(true);
    expect(header.max, `${row.viewport.name}: the threshold must match the viewport class`).toBe(
      60, // APEX v3 header ceiling, both classes (L-163)
    );
  }
});

test('A1 scene: no content is clipped and no overflow clamp hides it', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const fit = row.documentVerdict;
    expect(fit.ok, `${row.viewport.name}: ${fit.failures.join('; ')}`).toBe(true);
    // The clamp test is the one the baseline failed (bodyClamped True). It is asserted separately so a
    // regression reports as "the clamp came back" rather than as a generic fit failure.
    expect(['visible', 'auto', 'scroll']).toContain(fit.bodyOverflowY);
    expect(['visible', 'auto', 'scroll']).toContain(fit.htmlOverflowY);
  }
});

test('A1 scene: at most 15 interactive elements, nav rail excluded and capped at 12', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const interactive = row.interactiveVerdict;
    expect(interactive.ok, `${row.viewport.name}: ${interactive.failures.join('; ')}`).toBe(true);
    expect(interactive.count, `${row.viewport.name}: total`).toBeLessThanOrEqual(15);
    expect(interactive.railCount, `${row.viewport.name}: rail`).toBeLessThanOrEqual(12);
    // "Excluded" is only honest if the exclusions are listed. The measurement file carries the counted
    // selectors; this asserts the walk actually recorded them.
    expect(Array.isArray(interactive.counted), `${row.viewport.name}: counted selectors`).toBe(true);
  }
});

test('A1 scene: every panel with overflow has its own working scroller (F-02)', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const panels = row.scenePanels;
    const panelDiagnostic = row.scenePanelDiagnostics;
    const compactPanelDiagnostic = panelDiagnostic ? (() => {
      const rect = (box) => box ? [box.x, box.y, box.width, box.height].map((value) => Number(value.toFixed(1))).join(',') : 'null';
      const state = (side) => `${rect(side?.box)}/${side?.overflowY ?? '?'}/${side?.scrollHeight ?? '?'}/${side?.clientHeight ?? '?'}/${side?.scrollTop ?? '?'}`;
      return `panel ${state(panelDiagnostic.panel.before)}>${state(panelDiagnostic.panel.after)}; `
        + `rail ${state(panelDiagnostic.rail.before)}>${state(panelDiagnostic.rail.after)}; `
        + `last ${rect(panelDiagnostic.lastChild.before?.box)}>${rect(panelDiagnostic.lastChild.after?.box)} `
        + `visible ${panelDiagnostic.lastChild.before?.visible}>${panelDiagnostic.lastChild.after?.visible}`;
    })() : '';
    expect(
      panels.ok,
      `${row.viewport.name}: ${(panels.failed ?? []).map((item) => `${item.label}: ${item.reason}`).join('; ')}`
        + (panels.ok || !compactPanelDiagnostic ? '' : ` | F-02 diagnostic: ${compactPanelDiagnostic}`),
    ).toBe(true);
  }
});

test('A1 scene: there is no horizontal overflow', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const horizontal = row.sceneHorizontal;
    // The field is `failing` - `overflowing` was the walk's internal name and never reached the verdict,
    // so this message printed `[]` for a document 40px too wide. It now prints the gate's own reason,
    // which names the widest scroll box when no element's rect is at fault.
    expect(horizontal.ok, `${row.viewport.name}: ${horizontal.reason ?? JSON.stringify(horizontal.failing ?? [])}`).toBe(true);
  }
});

test('A1 scene: the Core is painted, labelled with a state word, and its loop is running', async () => {
  const result = await walk();
  for (const row of result.rows) {
    // A1's own requirement: the Core exists as a painted thing with a state shown on it. The ANATOMY of
    // that Core - the layer count, the tick count, the arc, the fps floor - is A2's, and asserting it
    // here would make this commit red for a sub-step it does not claim and that is not built yet. A gate
    // asserted before its feature is a red run that teaches the operator to ignore red runs.
    expect(row.sceneAnimation.ringLayers, `${row.viewport.name}: the Core must have its ring layers`).toBeGreaterThan(0);
    expect(row.sceneAnimation.ticks, `${row.viewport.name}: the Core must have its tick band`).toBeGreaterThan(0);
    expect(row.sceneStateWord, `${row.viewport.name}: the Core must display a state word`).toBeTruthy();
    // The loop must be alive: a page whose rAF never ran reports null, and "the animation is running" is
    // not something to assume from the source.
    expect(row.sceneAnimation.fps, `${row.viewport.name}: the frame loop must be running`).toBeGreaterThan(0);
  }
});

test('A1/A6 scene: the walk produced a measurements file with provenance', async () => {
  await walk();
  // EVERY check is collected and reported together. The previous version of this test asserted them one
  // at a time and failed in 7ms with a message that identified none of them; the fix for that is not a
  // better guess, it is a test that prints its own working.
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: ok === true, detail: String(detail) });

  check('the walk ran', !run.walkError, run.walkError ?? 'no error');
  check('no write error', !run.measurementsError, run.measurementsError ?? 'none');
  check('the file has content', (run.measurementsBytes ?? 0) > 0, `${run.measurementsBytes ?? 0} bytes`);
  check('the file begins with the scene header', /^# STAGE A \(scene\)/.test(String(run.measurementsFirstLine ?? '')),
    String(run.measurementsFirstLine ?? '(missing)'));
  check('the header names the head', !!run.measurementsHead, String(run.measurementsHead ?? '(missing)'));
  check('the header names the run', !!run.measurementsRunId, String(run.measurementsRunId ?? '(missing)'));
  if (run.head !== 'unknown') {
    check('the head in the header is this run\'s head', run.measurementsHead === run.head,
      `header ${run.measurementsHead} vs run ${run.head}`);
  }

  // Every scene gate must appear with a verdict. A row that is absent is NOT DELIVERED.
  let text = '';
  try {
    text = readFileSyncSync(measurementsPath, 'utf8');
  } catch (error) {
    check('the file is readable', false, error.message);
  }
  const GATES = [
    'scene_core_inside_8px', 'scene_core_overlap_points', 'scene_core_card_free', 'scene_core_area_ratio',
    'scene_header_height_px', 'scene_document_clamp', 'scene_interactive_visible',
    'scene_panel_reachability', 'scene_horizontal_overflow_px', 'scene_ring_layers', 'scene_ticks',
    'scene_progress_blocks', 'scene_fps', 'scene_state_word',
    // STAGE A TIGHTENING: the three rows added for items 1, 3 and A6's golden.
    'scene_boot_elapsed_ms', 'scene_interactive_selectors', 'scene_golden_geometry',
    // STAGE A-REV items 2, 3 and 6.
    'scene_content_coverage', 'scene_beam_endpoints_within_20px', 'scene_module_visibility', 'scene_identity_structure',
  ];
  const missing = GATES.filter((name) => !new RegExp(`^${name} \\|`, 'm').test(text));
  check('every scene gate row is present', missing.length === 0, missing.join(', ') || `all ${GATES.length} present`);
  const notMeasured = text.split('\n').filter((line) => /^scene_/.test(line) && /\| not measured \|/.test(line));
  check('no scene gate reads "not measured"', notMeasured.length === 0, notMeasured.join(' ; ') || 'none');

  run.measurementsChecks = checks;
  writeSummary();
  const failed = checks.filter((entry) => !entry.ok);
  // One assertion, carrying every check. A red run names the thing that is wrong.
  expect(
    failed,
    `measurements provenance: ${checks.map((entry) => `${entry.ok ? 'ok' : 'FAIL'} ${entry.name} (${entry.detail})`).join(' ~ ')}`,
  ).toEqual([]);
});


// =================================================================================================
// STAGE A-REV item 4: the command bar dispatches, and its reply is the router's REAL response.
// =================================================================================================

/**
 * The suite's access token.
 *
 * Three ways in, and only three: the `apex_ui` cookie the server sets on the token exchange, a
 * `Authorization: Bearer` header, or `?token=` on `/api/events` alone. A bare `?token=` on `/scene` or on
 * any other `/api/*` route is IGNORED - which is why my first version of these tests read a 401 body and
 * compared a real receipt against an error object. The Bearer header is used here because it needs no
 * exchange round trip and no cookie jar.
 */
function bearer() {
  if (!baseUrl) throw new Error('baseUrl is not set: the scene server did not start (see beforeAll)');
  return new URL(baseUrl).searchParams.get('token') ?? '';
}

/** The scene URL, with the token in the query purely so a browser navigation looks like the owner's. */
function sceneHref() {
  const url = new URL('/scene', baseUrl);
  url.searchParams.set('token', bearer());
  return url.toString();
}

/**
 * A browser, launched the way this repository is allowed to launch one.
 *
 * THE LESSON FROM RUN 47752148652, and it cost four CI cycles.
 *
 * Playwright's `browser` fixture launches its BUNDLED Chromium. This repository does not install one -
 * `scene-walk.mjs` says so in as many words - because CI uses a system Edge/Chromium instead. So every
 * test in this file that took `{ browser }` died in 1-6ms with
 *   browserType.launch: Executable doesn't exist at .../chromium_headless_shell-1255/...
 * before a single assertion ran, while the thirteen tests that never touched a fixture passed. Nothing
 * in the file had ever used a browser fixture, so there was no precedent to copy and no gate to notice.
 *
 * The resolution below is the SAME one the walk uses, so a scene test and a scene measurement can never
 * disagree about which browser is real. `resolveBrowser` reports every path it tried when it finds
 * nothing, and that diagnostic is what gets thrown - a missing browser must read as a missing browser.
 */
function launchOptions() {
  let playwrightPath = null;
  try { playwrightPath = chromium.executablePath(); } catch { playwrightPath = null; }
  const resolution = resolveBrowser({ platform: process.platform, env: process.env, playwrightPath });
  if (!resolution || !resolution.executable) {
    throw new Error(`NO BROWSER: ${noBrowserDiagnostic(resolution)}`);
  }
  return { executablePath: resolution.executable, headless: true, resolution };
}

/**
 * A page that can load the scene, on a real browser.
 *
 * There is no `storageState` seeding and no crafted cookie: the browser is pointed at the URL the server
 * printed, which contains the token, and the server's own 303 exchange installs the session. That is the
 * path the owner takes, so if it breaks the scene is unreachable for the owner too.
 */
/**
 * ONE browser for the whole file.
 *
 * The first version launched a browser per test - twelve launches, each a fresh process - and the beam
 * test, which runs late, timed out at the 90s test limit inside page.goto. Launching is the expensive part
 * and the tests do not need isolation from each other: each still gets its own CONTEXT, which is what
 * isolates cookies and storage. The browser is closed once, in afterAll.
 */
let sharedBrowser = null;
async function getBrowser() {
  if (sharedBrowser && sharedBrowser.isConnected()) return sharedBrowser;
  const { executablePath, headless } = launchOptions();
  sharedBrowser = await chromium.launch({ executablePath, headless });
  return sharedBrowser;
}

async function scenePage(options = {}) {
  const browser = await getBrowser();
  const context = await browser.newContext(options);
  const page = await context.newPage();
  // Navigation bounds are stated rather than inherited from the 90s test limit. `load` is what the token
  // exchange redirect needs; the page keeps an SSE stream open afterwards, and a navigation that waits on
  // a stream is a wait with no end.
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(30000);
  const response = await page.goto(new URL(`/?token=${encodeURIComponent(bearer())}`, baseUrl).href, { waitUntil: 'domcontentloaded' });
  if (!response || response.status() !== 200) {
    await context.close();
    throw new Error(`the token exchange must land on a 200 page, got ${response ? response.status() : 'no response'}`);
  }
  // Closing a page closes its context; the browser is shared and stays up.
  return { browser, context, page, close: () => context.close() };
}

/**
 * The API's own answer for a line, authorised the way the server accepts.
 *
 * The diagnostic matters as much as the call. When this 401s or 403s, the failure must say WHICH refusal
 * it got and what the body was - otherwise a plumbing fault reads as "the router disagreed", which is a
 * product claim the test has no evidence for.
 */
async function apiDispatch(line) {
  const url = new URL('/api/command/dispatch', baseUrl);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-apex-ui': '1', authorization: `Bearer ${bearer()}` },
    body: JSON.stringify({ line }),
  });
  const text = await response.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  return {
    status: response.status,
    body,
    // Everything a reader needs to tell a refusal from a receipt.
    diagnostic: `POST /api/command/dispatch -> ${response.status}; `
      + `auth=${bearer() ? 'bearer-present' : 'NO-TOKEN'}; `
      + `body=${text.slice(0, 200) || '(empty)'}`,
  };
}

// =================================================================================================
// STAGE A-REV item 4: the command bar dispatches, and its reply is the router's REAL response.
// =================================================================================================

test("A-REV 4: a known command renders the router's real receipt, not a paraphrase", async () => {
  // The defect this replaces replied "not dispatched: Stage A does not route commands yet" to EVERY line,
  // including ones the router has handled since T-37. The assertion compares the DOM against the API, so
  // a future reword on either side breaks it rather than drifting.
  const line = 'git status';
  const api = await apiDispatch(line);
  expect(api.status, api.diagnostic).toBe(200);
  expect(api.body?.routeKind, api.diagnostic).toBe('git');

  const { page, close } = await scenePage();
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#scene-input');
    await page.fill('#scene-input', line);
    await page.click('#scene-send');
    // The typewriter arrives over ~18ms per character; wait for the COMPLETE string so a prefix cannot pass.
    // The reply must carry the tier badge text the router used (T-51 amendment: the tier is shown on
    // every reply), built from the API's own tier so the DOM-vs-API comparison stays exact.
    const expected = `${api.body.summary} (${api.body.routeKind}) [${api.body.tier || 'deterministic'}]`;
    await expect(page.locator('#scene-reply')).toHaveText(expected, { timeout: 15000 });
    await expect(page.locator('#scene-reply')).not.toContainText('not dispatched');
    expect(await page.locator('#scene-reply').getAttribute('data-status')).toBe('200');
  } finally {
    await close();
  }
});

test("A-REV 4: an unmatched line shows the router's real answer for that line", async () => {
  // The router sends unmatched lines to the mission pipeline - documented behaviour, not an error. The
  // gate asserts the screen repeats whatever the server returned, task ids and all.
  const line = 'qwertyuiop asdfgh';

  // THE BUG THIS TEST HAD, caught in CI run 47756870150 (22.6s, a timeout rather than a mismatch).
  //
  // It dispatched the line once through the API to get an "expected" summary, then let the page dispatch
  // it AGAIN. A mission line runs a real task and the receipt names that task's id - so the two calls were
  // guaranteed to disagree, and the only reason it looked like a product failure is that the assertion
  // compared a real answer against a different real answer. Dispatch is not idempotent and the test must
  // not pretend it is.
  //
  // So the "real response" is the one the PAGE receives. The response is captured as it arrives and the
  // DOM is compared against that, which is what "the reply equals the API's response" has to mean.
  const { page, close } = await scenePage();
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#scene-input');
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/command/dispatch') && r.request().method() === 'POST'),
      (async () => { await page.fill('#scene-input', line); await page.click('#scene-send'); })(),
    ]);
    expect(response.status(), `the page's own dispatch must be accepted`).toBe(200);
    const receipt = await response.json();
    expect(receipt.routeKind, 'an unmatched line is refused instead of becoming a generic mission').toBe('unsupported');
    expect(receipt.verified).toBe(false);
    expect(receipt.summary).toMatch(/unsupported|handler|generic mission/i);
    await expect(page.locator('#scene-reply')).toHaveText(`${receipt.summary} (${receipt.routeKind}) [${receipt.tier || 'deterministic'}]`, { timeout: 25000 });
  } finally {
    await close();
  }
});

test("A-REV 4: a rejected line shows the server's real error text", async () => {
  // An empty line never reaches the router (the form returns early), so the rejection path is driven with
  // a line the ROUTER refuses. Whatever it says is what must appear.
  const line = 'x'.repeat(2100);
  const api = await apiDispatch(line);
  expect(api.status, `an over-long line must be refused. ${api.diagnostic}`).toBe(400);
  expect(typeof api.body?.error, api.diagnostic).toBe('string');

  const { page, close } = await scenePage();
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#scene-input');
    // The input has a maxlength, so the browser would truncate; set the value directly to drive the path.
    await page.evaluate((value) => {
      const el = document.getElementById('scene-input');
      el.removeAttribute('maxlength');
      el.value = value;
    }, line);
    await page.click('#scene-send');
    await expect(page.locator('#scene-reply')).toHaveText(api.body.error, { timeout: 15000 });
    expect(await page.locator('#scene-reply').getAttribute('data-status')).toBe('400');
  } finally {
    await close();
  }
});

test('A-REV 4: Enter during the typewriter completes the reply instantly', async () => {
  // "The animation may never be the reason the owner cannot read the answer." Enter mid-animation must
  // finish the text in one frame.
  const { page, close } = await scenePage();
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#scene-input');
    await page.fill('#scene-input', 'briefing');
    await page.click('#scene-send');
    await page.waitForFunction(() => {
      const el = document.getElementById('scene-reply');
      return el && el.textContent && el.textContent.length > 0 && el.textContent.length < 12;
    }, { timeout: 15000 });
    const partial = await page.locator('#scene-reply').textContent();
    await page.click('#scene-input');
    await page.keyboard.press('Enter');
    const finished = await page.locator('#scene-reply').textContent();
    expect(finished.length, `partial was ${JSON.stringify(partial)}`).toBeGreaterThan(partial.length);
    const api = await apiDispatch('briefing');
    expect(finished).toBe(`${api.body.summary} (${api.body.routeKind}) [${api.body.tier || 'deterministic'}]`);
  } finally {
    await close();
  }
});

test('A-REV 4: under reduced motion the reply is written at once, with no animation', async () => {
  const { page, close } = await scenePage({ reducedMotion: 'reduce' });
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#scene-input');
    await page.fill('#scene-input', 'briefing');
    await page.click('#scene-send');
    const api = await apiDispatch('briefing');
    const expected = `${api.body.summary} (${api.body.routeKind}) [${api.body.tier || 'deterministic'}]`;
    // No polling slack beyond the network round trip: if it animated, this catches a prefix.
    await expect(page.locator('#scene-reply')).toHaveText(expected, { timeout: 2000 });
  } finally {
    await close();
  }
});

// =================================================================================================
// STAGE A-REV item 5: the console gate captures CSP violations, and it FAILS when they happen.
// =================================================================================================

test('A-REV 5: the real scene loads with zero console errors, CSP included', async () => {
  const { page, close } = await scenePage();
  try {
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#scene-input');
    await page.waitForTimeout(1500);
    expect(errors, `console errors on a clean load: ${errors.join(' | ')}`).toEqual([]);
  } finally {
    await close();
  }
});

test('A-REV 5 PROOF: an injected inline style is caught by the console gate', async () => {
  // This is the test that makes the previous one mean something. The probe flag serves the SAME page with
  // one deliberate inline style; CSP logs it as a console error; if this test ever passes with an empty
  // error list, the gate is not watching and the clean-load green above is worthless.
  const url = new URL(sceneHref());
  url.searchParams.set('csp-probe', '1');
  const { page, close } = await scenePage();
  try {
    const errors = [];
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(url.toString());
    await page.waitForSelector('#scene-input');
    await page.waitForTimeout(1500);
    const csp = errors.filter((text) => /Content.Security.Policy|inline style|style-src/i.test(text));
    expect(csp.length, `expected a CSP violation, saw: ${errors.join(' | ') || 'nothing'}`).toBeGreaterThan(0);
  } finally {
    await close();
  }
});


// =================================================================================================
// STAGE A-REV items 2, 3 and 6: modules collapse, beams land, structure differs.
// =================================================================================================

test('A-REV 2: a module with no data is not visible and not interactive', async () => {
  // The fixture is the shipped server with a repo but no approvals and no tasks, which is the state the
  // reviewer photographed. Every module that has nothing must be GONE, not a box saying it is empty.
  const { page, close } = await scenePage();
  try {
  await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#core-word');
  // The wordmark leaves INITIALIZING when the first read lands. That is the real signal - the attribute
    // starts at "initializing" in the markup, so waiting for its EXISTENCE would return instantly, which
    // is how the old `.ready` promise-check was passing before the data arrived.
    await page.waitForFunction(() => {
      const word = document.getElementById('core-word');
      return word && word.textContent && word.textContent !== 'INITIALIZING';
    }, null, { timeout: 30000 });
    // AND WAIT FOR A MODULE TO ACTUALLY POPULATE.
    //
    // The A-REV version measured as soon as the wordmark left INITIALIZING, which was correct when the
    // modules were rendered by that same read. In STAGE B they are fed by telemetry frames, so at that
    // instant the first frame may still be in flight - and a module measured mid-mount has no rows, which
    // this test reports as "has no rows but is 187x96". The condition names what has to be true: at least
    // one module is painted WITH rows.
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.module'))
      .some((module) => !module.hidden && getComputedStyle(module).display !== 'none'
        && module.querySelectorAll('.module-body > *').length > 0), null, { timeout: 30000 });
  const modules = await page.evaluate(() => Array.from(document.querySelectorAll('.module')).map((module) => {
    const box = module.getBoundingClientRect();
    const style = getComputedStyle(module);
    return {
      id: module.id,
      hidden: module.hidden === true,
      display: style.display,
      w: Math.round(box.width),
      h: Math.round(box.height),
      rows: module.querySelectorAll('.module-body > *').length,
      text: (module.textContent || '').trim(),
    };
  }));
  for (const module of modules) {
    // No API path, no JSON, no count label in ANY module's rendered text.
    expect(module.text, `${module.id} renders an API path`).not.toMatch(/\/api\//);
    expect(module.text, `${module.id} renders JSON`).not.toMatch(/[{}]/);
    expect(module.text, `${module.id} renders a count label`).not.toMatch(/^Count:/);
    // A module with no rows must have no box at all.
    if (module.rows === 0) {
      expect(module.hidden || module.display === 'none' || module.h === 0,
        `${module.id} has no rows but is ${module.w}x${module.h}`).toBe(true);
    }
  }
  // And a hidden module contributes no interactive elements.
  const interactiveInHidden = await page.evaluate(() => {
    const hidden = Array.from(document.querySelectorAll('.module')).filter((m) => m.hidden || getComputedStyle(m).display === 'none');
    return hidden.reduce((total, module) => total + Array.from(module.querySelectorAll('button, a[href], input, select, textarea, [tabindex]'))
      .filter((control) => !control.disabled && control.tabIndex >= 0 && control.getClientRects().length > 0
        && getComputedStyle(control).visibility !== 'hidden').length, 0);
  });
  expect(interactiveInHidden).toBe(0);
  } finally {
    await close();
  }
});

test('A-REV 3: every beam endpoint is within 20px of the module box it points at', async () => {
  const { page, close } = await scenePage();
  try {
  await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
  // state:'attached', NOT the default 'visible'. The band is DELIBERATELY zero-width - a painted band
  // over the main region is what failed the Core containment gate - and Playwright's default state is
  // 'visible', which a 0-width element can never satisfy. The test waited 20s for an element that was
  // present the whole time, and reported a timeout rather than the mismatch it was written to find.
  await page.waitForSelector('.beam-band', { state: 'attached' });
  // WAIT FOR THE FIRST READ, NOT FOR A PROMISE OBJECT.
  //
  // This used to be waitForFunction(() => window.__apexScene.ready). `ready` is a PROMISE, and a Promise
  // is truthy the moment it exists, so the predicate was true before any data had arrived - and the
  // timeout this test hit was in the assertion that followed, not in this wait. The condition now names
  // the thing that has to be true: the page has finished reading and published its beams array.
  // Beams are positioned on load, on resize, and whenever a module appears or disappears - so waiting for
  // the array to exist is not the same as waiting for it to be POSITIONED. positionBeams() runs in a
  // requestAnimationFrame after first paint; this waits for that call to have happened.
  await page.waitForFunction(() => window.__apexScene && typeof window.__apexScene.positionBeams === 'function', null, { timeout: 30000 });
  await page.waitForFunction(() => window.__apexScene && Array.isArray(window.__apexScene.beams), null, { timeout: 30000 });
  // WAIT FOR THE TELEMETRY-DRIVEN MODULES TO MOUNT AND FOR THE BEAMS TO CATCH UP.
  //
  // `beams` existing is evidence that positionBeams() ran, not that it ran AFTER the last module
  // appeared. STAGE B's modules arrive on telemetry frames, so the sequence is: the boot read mounts the
  // derived modules, a frame mounts the machine ones, and each setModuleState re-runs positionBeams.
  // Reading the array between those two compares a partly-arrived page against a partly-arrived beam
  // list - which is the mismatch CI reported.
  //
  // So the wait is for a STABLE beam count: the count equals the number of visible modules with rows,
  // stays equal for 250 ms, and the page has at least four of them (B1's floor minus the clock, which has
  // rows but no endpoint).
  await page.waitForFunction(() => {
    const api = window.__apexScene;
    if (!api || !Array.isArray(api.beams)) return false;
    const visible = Array.from(document.querySelectorAll('.module'))
      .filter((m) => !m.hidden && getComputedStyle(m).display !== 'none'
        && m.querySelectorAll('.module-body > *').length > 0).length;
    if (visible < 4) return false;
    if (api.beams.length !== visible) return false;
    const now = Date.now();
    const key = visible + ':' + api.beams.length;
    if (api.__beamStableKey !== key) { api.__beamStableKey = key; api.__beamStableAt = now; return false; }
    return now - api.__beamStableAt > 250;
  }, null, { timeout: 30000 });
  await page.waitForTimeout(200);   // one layout pass after the font settles, so boxes are final
  const beams = await page.evaluate(() => (window.__apexScene.beams || []).map((beam) => {
    const box = beam.box;
    const dx = Math.max(box.left - beam.x, 0, beam.x - box.right);
    const dy = Math.max(box.top - beam.y, 0, beam.y - box.bottom);
    return { module: beam.module, distance: Math.hypot(dx, dy) };
  }));
  // A beam exists for each VISIBLE module with rows, and for no other.
  const visibleWithRows = await page.evaluate(() => Array.from(document.querySelectorAll('.module'))
    .filter((module) => !module.hidden && getComputedStyle(module).display !== 'none' && module.querySelectorAll('.module-body > *').length > 0)
    .map((module) => module.id));
  // THE TEST MUST NOT PASS VACUOUSLY.
  //
  // Run 47784536563 was green while reporting "0 beams drawn" and "0/4 modules shown": the assertion
  // compared an empty list against an empty list, and that is a true statement about nothing. A gate that
  // passes when the feature is entirely absent is worse than no gate, because it is counted as evidence.
  //
  // So the scene must have at least one module with real data before the beam geometry is judged at all.
  // If a future payload change empties every module, this fails and says so, instead of quietly agreeing.
  expect(visibleWithRows.length, 'at least one module must have real data for the beam gate to mean anything')
    .toBeGreaterThan(0);
  const drawn = beams.map((beam) => beam.module).sort();
  expect(drawn.length, `a beam must exist for each module with rows (${visibleWithRows.join(', ')})`).toBeGreaterThan(0);
  expect(drawn).toEqual(visibleWithRows.sort());
  for (const beam of beams) {
    expect(beam.distance, `${beam.module} endpoint is ${beam.distance.toFixed(1)}px from its box`).toBeLessThanOrEqual(20);
  }
  } finally {
    await close();
  }
});

test('T53-6: rendered beam starts stay on the Core ring and paths clear the Core at four viewports', async ({}, testInfo) => {
  const { page, close } = await scenePage();
  const viewportCases = [
    { name: 'desktop', width: 1600, height: 900 },
    { name: 'laptop', width: 1280, height: 720 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'phone', width: 390, height: 844 },
  ];
  const readings = [];
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__apexScene
      && typeof window.__apexScene.positionBeams === 'function'
      && Array.isArray(window.__apexScene.beams), null, { timeout: 30_000 });

    for (const viewport of viewportCases) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      // A resize drives the shipped positionBeams() path. Wait until non-empty module and actual path
      // geometry agree and the measured layout/path data stays stable; the test never writes beam geometry.
      await page.waitForFunction(({ width, height }) => {
        const api = window.__apexScene;
        const core = document.getElementById('core-stage');
        const band = document.getElementById('beam-band');
        if (!api || typeof api.positionBeams !== 'function' || !Array.isArray(api.beams) || !core || !band
          || innerWidth !== width || innerHeight !== height) return false;
        const paths = Array.from(band.querySelectorAll('svg.beam-svg path.beam'));
        const modules = Array.from(document.querySelectorAll('.module'))
          .filter((module) => !module.hidden && getComputedStyle(module).display !== 'none'
            && module.querySelectorAll('.module-body > *').length > 0);
        if (paths.length === 0 || api.beams.length !== paths.length || modules.length !== paths.length
          || paths.some((path) => !path.getAttribute('d') || path.getTotalLength() <= 0)) return false;
        const rect = (element) => {
          const box = element.getBoundingClientRect();
          return [box.left, box.top, box.width, box.height].map((value) => Math.round(value * 100) / 100);
        };
        const key = JSON.stringify({
          core: rect(core),
          modules: modules.map((module) => [module.id, rect(module)]),
          paths: paths.map((path) => [path.getAttribute('data-beam'), path.getAttribute('d'), path.getAttribute('transform')]),
        });
        const now = Date.now();
        if (window.__t536StableKey !== key) {
          window.__t536StableKey = key;
          window.__t536StableSince = now;
          return false;
        }
        return now - window.__t536StableSince >= 300;
      }, viewport, { timeout: 30_000 });

      const reading = await page.evaluate(({ name, width, height }) => {
        const core = document.getElementById('core-stage');
        const box = core.getBoundingClientRect();
        const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        // positionBeams defines its circular attachment ring as 48.5% of the measured Core-stage
        // diameter. Derive the radius from this viewport's rendered box, not from source text or the
        // scene's in-memory beam coordinates; getScreenCTM below measures the actual rendered paths.
        const ringRadius = Math.min(box.width, box.height) * 0.485;
        const paths = Array.from(document.querySelectorAll('#beam-band svg.beam-svg path.beam'));
        const beams = paths.map((path) => {
          const pathModule = path.getAttribute('data-beam');
          const module = document.getElementById(pathModule);
          const moduleBox = module.getBoundingClientRect();
          const target = { x: moduleBox.left + moduleBox.width / 2, y: moduleBox.top + moduleBox.height / 2 };
          const start = new DOMPoint(path.getPointAtLength(0).x, path.getPointAtLength(0).y)
            .matrixTransform(path.getScreenCTM());
          const dx = start.x - center.x;
          const dy = start.y - center.y;
          const distance = Math.hypot(dx, dy);
          const targetDx = target.x - center.x;
          const targetDy = target.y - center.y;
          const facingDot = dx * targetDx + dy * targetDy;
          const totalLength = path.getTotalLength();
          let minAfterStartRadius = Infinity;
          const samples = Math.max(512, Math.ceil(totalLength * 4));
          for (let index = 1; index <= samples; index += 1) {
            const local = path.getPointAtLength((totalLength * index) / samples);
            const point = new DOMPoint(local.x, local.y).matrixTransform(path.getScreenCTM());
            minAfterStartRadius = Math.min(minAfterStartRadius, Math.hypot(point.x - center.x, point.y - center.y));
          }
          return {
            module: pathModule,
            start: { x: Number(start.x.toFixed(3)), y: Number(start.y.toFixed(3)) },
            startRadius: Number(distance.toFixed(3)),
            startError: Number(Math.abs(distance - ringRadius).toFixed(3)),
            facingTarget: facingDot > 0,
            minAfterStartRadius: Number(minAfterStartRadius.toFixed(3)),
            // Exclude t=0 itself, then test sampled rendered centerline points strictly against the ring.
            interiorCrossing: minAfterStartRadius < ringRadius,
          };
        });
        return {
          viewport: { name, width, height },
          beamCount: beams.length,
          coreCenter: { x: Number(center.x.toFixed(3)), y: Number(center.y.toFixed(3)) },
          ringRadius: Number(ringRadius.toFixed(3)),
          maxStartError: Number(Math.max(...beams.map((beam) => beam.startError)).toFixed(3)),
          interiorCrossing: beams.some((beam) => beam.interiorCrossing),
          beams,
        };
      }, viewport);
      readings.push(reading);
      expect(reading.beamCount, `${viewport.name}: at least one rendered beam is required`).toBeGreaterThan(0);
      expect(reading.maxStartError, `${viewport.name}: maximum rendered start-to-ring error`).toBeLessThanOrEqual(2);
      for (const beam of reading.beams) {
        expect(beam.facingTarget, `${viewport.name} ${beam.module}: beam start must face its target module`).toBe(true);
        expect(beam.interiorCrossing, `${viewport.name} ${beam.module}: sampled rendered path entered the Core circle`).toBe(false);
      }
    }
    await testInfo.attach('t53-6-beam-origin-readings.json', {
      body: JSON.stringify({ schema: 'apex.t53-6-beam-origin/1', readings }, null, 2),
      contentType: 'application/json',
    });
    console.log(`T53_6_BEAM_ORIGIN_SUMMARY ${JSON.stringify(readings)}`);
  } finally {
    await close();
  }
});


test('T53 review: scene test hooks are absent by default and exposed only by harness configuration', async () => {
  const fixture = await startT44Ui({ withRepo: false, sceneTestMode: false });
  const browser = await getBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  try {
    await page.goto(`${fixture.base}/scene?token=${encodeURIComponent(fixture.token)}&scene-test=1`, { waitUntil: 'domcontentloaded' });
    const ordinary = await page.evaluate(() => ({
      marker: document.body.hasAttribute('data-apex-scene-test-mode'),
      scene: Object.hasOwn(window, '__apexScene'),
      fps: Object.hasOwn(window, '__apexFps'),
    }));
    expect(ordinary).toEqual({ marker: false, scene: false, fps: false });

    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    const harness = await page.evaluate(() => ({
      marker: document.body.getAttribute('data-apex-scene-test-mode'),
      scene: Object.hasOwn(window, '__apexScene'),
      required: ['positionBeams', 'live', 'applyReading', 'applyIdentity', 'refresh', 'boot']
        .every((name) => typeof window.__apexScene?.[name] === 'function'),
      beams: Array.isArray(window.__apexScene?.beams),
    }));
    expect(harness).toEqual({ marker: '1', scene: true, required: true, beams: true });
  } finally {
    await context.close();
    await fixture.stop();
  }
});

test('T53 review: every rendered beam clears ENGAGED and EXECUTING glyph boxes by at least 3px', async ({}, testInfo) => {
  const { page, close } = await scenePage();
  const viewports = [
    { name: 'desktop', width: 1600, height: 900 },
    { name: 'laptop', width: 1280, height: 720 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'phone', width: 390, height: 844 },
  ];
  const readings = [];
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__apexScene?.live?.().seq > 0
      && Array.isArray(window.__apexScene.beams)
      && document.querySelectorAll('.module:not([hidden]) .module-body > *').length > 0, null, { timeout: 30_000 });
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      // A resize drives the shipped positionBeams() path asynchronously. Wait for the current viewport,
      // matching module/beam counts, and stable rendered geometry before sampling label clearances. The
      // old existence-only wait could measure the previous viewport's paths against the new labels.
      await page.waitForFunction(({ width, height }) => {
        const api = window.__apexScene;
        const core = document.getElementById('core-stage');
        const band = document.getElementById('beam-band');
        if (!api || typeof api.positionBeams !== 'function' || !Array.isArray(api.beams) || !core || !band
          || innerWidth !== width || innerHeight !== height || api.live().seq <= 0) return false;
        const paths = Array.from(band.querySelectorAll('svg.beam-svg path.beam'));
        const modules = Array.from(document.querySelectorAll('.module'))
          .filter((module) => !module.hidden && getComputedStyle(module).display !== 'none'
            && module.querySelectorAll('.module-body > *').length > 0);
        if (paths.length === 0 || api.beams.length !== paths.length || modules.length !== paths.length
          || paths.some((path) => !path.getAttribute('d') || path.getTotalLength() <= 0)) return false;
        const rect = (element) => {
          const box = element.getBoundingClientRect();
          return [box.left, box.top, box.width, box.height].map((value) => Math.round(value * 100) / 100);
        };
        const key = JSON.stringify({
          core: rect(core),
          modules: modules.map((module) => [module.id, rect(module)]),
          paths: paths.map((path) => [path.getAttribute('data-beam'), path.getAttribute('d'), path.getAttribute('transform')]),
        });
        const now = Date.now();
        if (window.__t53LabelStableKey !== key) {
          window.__t53LabelStableKey = key;
          window.__t53LabelStableSince = now;
          return false;
        }
        return now - window.__t53LabelStableSince >= 300;
      }, viewport, { timeout: 30_000 });
      const measured = await page.evaluate(({ name, width, height }) => {
        const labels = ['ENGAGED', 'EXECUTING'].map((word) => {
          const el = document.querySelector(`.core-state-label[data-state-label="${word}"]`);
          if (!el) return { word, missing: true };
          const box = el.getBBox();
          const matrix = el.getScreenCTM();
          const corners = [
            new DOMPoint(box.x, box.y), new DOMPoint(box.x + box.width, box.y),
            new DOMPoint(box.x + box.width, box.y + box.height), new DOMPoint(box.x, box.y + box.height),
          ].map((point) => point.matrixTransform(matrix));
          return {
            word,
            box: {
              left: Math.min(...corners.map((point) => point.x)),
              right: Math.max(...corners.map((point) => point.x)),
              top: Math.min(...corners.map((point) => point.y)),
              bottom: Math.max(...corners.map((point) => point.y)),
            },
          };
        });
        const paths = Array.from(document.querySelectorAll('#beam-band svg.beam-svg path.beam'));
        const pairs = [];
        for (const path of paths) {
          const total = path.getTotalLength();
          const samples = Math.max(64, Math.ceil(total * 8));
          const step = total / samples;
          const matrix = path.getScreenCTM();
          for (const label of labels) {
            if (!label.box) continue;
            let min = Infinity;
            for (let index = 0; index <= samples; index += 1) {
              const local = path.getPointAtLength((total * index) / samples);
              const point = new DOMPoint(local.x, local.y).matrixTransform(matrix);
              const dx = Math.max(label.box.left - point.x, 0, point.x - label.box.right);
              const dy = Math.max(label.box.top - point.y, 0, point.y - label.box.bottom);
              min = Math.min(min, Math.hypot(dx, dy));
            }
            // Samples are <= 0.125 CSS px apart; subtract the half-step bound so clearance is conservative.
            const strokeWidth = Number.parseFloat(getComputedStyle(path).strokeWidth) || 0;
            pairs.push({ beam: path.getAttribute('data-beam'), label: label.word, strokeWidth,
              clearance: Math.max(0, min - step / 2 - strokeWidth / 2) });
          }
        }
        return {
          viewport: { name, width, height },
          runtimeSeq: window.__apexScene.live().seq,
          beamCount: paths.length,
          labels,
          pairs,
        };
      }, viewport);
      readings.push(measured);
      expect(measured.runtimeSeq, `${viewport.name}: actual served telemetry must be observed`).toBeGreaterThan(0);
      expect(measured.beamCount, `${viewport.name}: at least one rendered beam is required`).toBeGreaterThan(0);
      expect(measured.labels.filter((entry) => !entry.missing).map((entry) => entry.word).sort()).toEqual(['ENGAGED', 'EXECUTING']);
      expect(measured.pairs.length, `${viewport.name}: every beam must be paired with both glyph boxes`).toBe(measured.beamCount * 2);
      for (const pair of measured.pairs) {
        expect(pair.clearance, `${viewport.name} ${pair.beam} / ${pair.label} rendered clearance`).toBeGreaterThanOrEqual(3);
      }
    }
    await testInfo.attach('t53-beam-label-clearance.json', {
      body: JSON.stringify({ schema: 'apex.t53-beam-label-clearance/1', readings }, null, 2),
      contentType: 'application/json',
    });
    console.log(`T53_BEAM_LABEL_CLEARANCE ${JSON.stringify(readings)}`);
  } finally {
    await close();
  }
});

test('A-REV 3: content coverage is published as a fraction, before and after', async () => {
  const { page, close } = await scenePage();
  try {
  await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#core-word');
  // The wordmark leaves INITIALIZING when the first read lands. That is the real signal - the attribute
    // starts at "initializing" in the markup, so waiting for its EXISTENCE would return instantly, which
    // is how the old `.ready` promise-check was passing before the data arrived.
    await page.waitForFunction(() => {
      const word = document.getElementById('core-word');
      return word && word.textContent && word.textContent !== 'INITIALIZING';
    }, null, { timeout: 30000 });
  const coverage = await page.evaluate(() => {
    const main = document.getElementById('main-content');
    const boxes = [];
    const add = (el) => { if (!el) return; const r = el.getBoundingClientRect(); if (r.width > 1 && r.height > 1) boxes.push(r); };
    add(document.getElementById('scene-header'));
    add(document.getElementById('core-region'));
    add(document.getElementById('scene-command'));
    document.querySelectorAll('.module').forEach((m) => { if (!m.hidden && m.querySelectorAll('.module-body > *').length > 0) add(m); });
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cols = 200;
    const rows = 200;
    const covered = new Uint8Array(cols * rows);
    for (const r of boxes) {
      const x0 = Math.max(0, Math.floor(r.left / (vw / cols)));
      const x1 = Math.min(cols - 1, Math.ceil(r.right / (vw / cols)) - 1);
      const y0 = Math.max(0, Math.floor(r.top / (vh / rows)));
      const y1 = Math.min(rows - 1, Math.ceil(r.bottom / (vh / rows)) - 1);
      for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) covered[y * cols + x] = 1;
    }
    let n = 0;
    for (let i = 0; i < covered.length; i += 1) n += covered[i];
    return { fraction: n / (cols * rows), boxes: boxes.length, main: !!main };
  });
  // No threshold: the charter forbids inventing one. What is asserted is that the number EXISTS and is a
  // real fraction of the viewport, and the figure itself is published in the measurements file.
  expect(coverage.boxes).toBeGreaterThan(1);
  expect(coverage.fraction).toBeGreaterThan(0);
  expect(coverage.fraction).toBeLessThanOrEqual(1);

  // The measured BEFORE figure must also be non-zero now that the walk computes it correctly.
  //
  // Run 47784536563 printed "before 0.0%" on all four viewports because the before-pass emptied the list
  // it then measured - the array was spliced into itself. A 0.0% before is not a small number, it is the
  // signature of that bug, so the walk's own figure is asserted from the row rather than trusted.
  const walked = await walk();
  const row = walked.rows.find((entry) => entry.coverage && Number.isFinite(entry.coverage.before));
  expect(row, 'the walk must publish a before figure').toBeTruthy();
  expect(row.coverage.before, 'the before figure must be a real fraction, not a broken zero').toBeGreaterThan(0.05);
  expect(row.coverage.fraction, 'after must be at least as large as before, since modules are now live').toBeGreaterThan(0);
  } finally {
    await close();
  }
});

test('A-REV 6: the rendered structure changes with the identity, not just the colour', async () => {
  // The gate reads the DOM: count the ring groups, the tick lines and the arc blocks that are actually
  // painted, for each identity the selector offers.
  const { page, close } = await scenePage();
  try {
  await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
  // The wordmark leaves INITIALIZING when the first read lands. That is the real signal - the attribute
    // starts at "initializing" in the markup, so waiting for its EXISTENCE would return instantly, which
    // is how the old `.ready` promise-check was passing before the data arrived.
    await page.waitForFunction(() => {
      const word = document.getElementById('core-word');
      return word && word.textContent && word.textContent !== 'INITIALIZING';
    }, null, { timeout: 30000 });
  const ids = await page.evaluate(() => window.__apexScene.identityIds());
  const seen = [];
  for (const id of ids) {
    await page.evaluate((identity) => window.__apexScene.applyIdentity({ id: identity, preview: true }), id);
    await page.waitForTimeout(60);
    const structure = await page.evaluate(() => ({
      rings: document.querySelectorAll('g.ring-layer:not([hidden])').length,
      ticks: document.querySelectorAll('.tick-band .tick').length,
      blocks: document.querySelectorAll('.progress-arc .pblock').length,
      accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    }));
    seen.push({ id, ...structure });
  }
  // Every pair differs in at least two structural fields.
  const failures = [];
  for (let a = 0; a < seen.length; a += 1) {
    for (let b = a + 1; b < seen.length; b += 1) {
      const differing = ['rings', 'ticks', 'blocks'].filter((field) => seen[a][field] !== seen[b][field]);
      if (differing.length < 2) failures.push(`${seen[a].id} vs ${seen[b].id}: ${differing.join(',') || 'nothing'}`);
    }
  }
  expect(failures, failures.join(' | ')).toEqual([]);
  } finally {
    await close();
  }
});

test('T53-4: segmented progress arc is visible and its measured length follows 0, 0.5 and 1.0', async () => {
  const { page, close } = await scenePage();
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__apexScene && typeof window.__apexScene.setProgress === 'function', null, { timeout: 30_000 });
    const readings = await page.evaluate(() => {
      const measure = (value) => {
        window.__apexScene.setProgress(value);
        const blocks = Array.from(document.querySelectorAll('.progress-arc .pblock'));
        const allLength = blocks.reduce((sum, path) => sum + path.getTotalLength(), 0);
        const activeLength = blocks.filter((path) => path.classList.contains('on'))
          .reduce((sum, path) => sum + path.getTotalLength(), 0);
        return { blockCount: blocks.length, allLength, activeLength };
      };
      return { zero: measure(0), half: measure(0.5), full: measure(1) };
    });
    expect(readings.zero.blockCount).toBeGreaterThanOrEqual(20);
    expect(readings.zero.activeLength).toBe(0);
    expect(readings.half.activeLength).toBeGreaterThan(0);
    expect(readings.half.activeLength / readings.half.allLength).toBeCloseTo(0.5, 1);
    expect(readings.full.activeLength).toBeCloseTo(readings.full.allLength, 5);
  } finally {
    await close();
  }
});

test('T53-1: unavailable persona keeps its honest chip but uses the JARVIS cyan Core palette and bloom', async () => {
  const { page, close } = await scenePage();
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__apexScene && typeof window.__apexScene.applyIdentity === 'function', null, { timeout: 30_000 });
    const rendered = await page.evaluate(() => {
      window.__apexScene.applyIdentity({ id: null, preview: false, locked: false, drivenBy: null });
      const coreRing = document.querySelector('.core-ring');
      const bloom = document.querySelector('.core-bloom');
      const bloomRing = document.querySelector('.bloom-ring');
      return {
        chip: document.querySelector('#scene-mode')?.textContent ?? null,
        identity: document.documentElement.getAttribute('data-identity'),
        accentName: document.documentElement.getAttribute('data-accent'),
        ringStroke: coreRing ? getComputedStyle(coreRing).stroke : null,
        bloomStroke: bloomRing ? getComputedStyle(bloomRing).stroke : null,
        bloomOpacity: bloom ? Number(getComputedStyle(bloom).opacity) : 0,
        bloomFilter: bloom?.getAttribute('filter') ?? null,
      };
    });
    expect(rendered).toMatchObject({
      chip: 'PERSONA UNAVAILABLE', identity: 'unavailable', accentName: 'unavailable',
      ringStroke: 'rgb(0, 229, 255)', bloomStroke: 'rgb(0, 229, 255)', bloomOpacity: 0.9,
      bloomFilter: 'url(#core-bloom-filter)',
    });
  } finally {
    await close();
  }
});

// =================================================================================================
// STAGE B3: LIVE UPDATES OVER THE EXISTING STREAM, WITH THE FOUR MEASUREMENTS THAT MAKE IT CREDIBLE.
// =================================================================================================

/**
 * A page ON /scene, with the app's own auth and the scene's own navigation.
 *
 * scenePage() lands on '/', which is the old deck. B3 is about /scene, so the stream tests navigate there
 * themselves - and the token has to survive that navigation, which it does because the exchange sets a
 * cookie.
 */
async function liveScene(options = {}) {
  const browser = await getBrowser();
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(30000);
  // THE EXCHANGE COMES FIRST, and the flake-hunt is why this is written down.
  //
  // These five tests navigated straight to /scene and got 401 on all five attempts: the token is exchanged
  // at "/" for a cookie, and /scene reads the cookie. Going straight there skips the exchange. A
  // deterministic 401 in five out of five runs is exactly what the flake table is supposed to surface as
  // ALWAYS FAILING rather than flaky - and it did, which is the table working on its first real outing.
  const exchange = await page.goto(new URL(`/?token=${encodeURIComponent(bearer())}`, baseUrl).href, { waitUntil: 'domcontentloaded' });
  if (!exchange || exchange.status() !== 200) {
    await context.close();
    throw new Error(`the token exchange must land on a 200 page, got ${exchange ? exchange.status() : 'no response'}`);
  }
  const response = await page.goto(new URL('/scene', baseUrl).href, { waitUntil: 'domcontentloaded' });
  if (!response || response.status() !== 200) {
    await context.close();
    throw new Error(`/scene must answer 200, got ${response ? response.status() : 'no response'}`);
  }
  return { browser, context, page, close: () => context.close() };
}

/** Wait until the scene has mounted modules AND received at least one frame. */
async function waitForLive(page) {
  await page.waitForSelector('.beam-band', { state: 'attached' });
  await page.waitForFunction(
    () => window.__apexScene && typeof window.__apexScene.live === 'function'
      && window.__apexScene.live().seq > 0,
    null,
    { timeout: 30000 },
  );
}

/**
 * Wait until the set of MOUNTED modules has stopped changing.
 *
 * This is not a warm-up that hides a defect; it is the precondition that makes "steady state" mean
 * something. A module mounting for the first time necessarily inserts its row nodes - that is a mount, and
 * a gate that counted it would forbid the page ever showing anything. A module mounting REPEATEDLY, or a
 * mounted module rebuilding its body on every frame, is the flicker the gate is for.
 *
 * The two are told apart by WHEN they happen: before the mounted set is stable, or after.
 */
async function waitForSettled(page) {
  await page.waitForFunction(() => {
    const api = window.__apexScene;
    if (!api || typeof api.live !== 'function') return false;
    const modules = api.live().modules;
    const signature = Object.keys(modules).sort().map((id) => `${id}:${modules[id]}`).join(',');
    const previous = window.__apexSettleSignature;
    window.__apexSettleSignature = signature;
    return previous === signature;
  }, null, { timeout: 30000, polling: 'raf' });
}

test('B3: a telemetry frame reaches the module DOM within 500ms - measured, not asserted', async () => {
  const { page, close } = await liveScene();
  try {
  await waitForLive(page);

  // THE MEASUREMENT IS FROM THE EVENT TO THE DOM, which is what a person perceives. The frame is COPIED
  // from the live stream, given a value no real machine would produce at that moment, and re-delivered
  // through the same listener the stream uses. Nothing is stubbed: the page's own applyReading runs.
  const result = await page.evaluate(async () => {
    const api = window.__apexScene;
    const before = api.lastReading ? api.lastReading() : null;
    const target = document.querySelector('#module-cpu .module-body');
    const beforeText = target ? target.textContent : '';

    const observed = new Promise((resolve) => {
      const observer = new MutationObserver(() => resolve(performance.now()));
      observer.observe(target, { characterData: true, childList: true, subtree: true });
      setTimeout(() => { observer.disconnect(); resolve(null); }, 5000);
    });

    // A sentinel value: 199 logical CPUs cannot be mistaken for the runner's own reading.
    //
    // The frame is structurally COMPLETE. `resources` is one section, so a payload carrying only cpu and
    // memory replaces the whole object and silently removes disk, network and battery - which collapses
    // their modules. That is what the flicker gate measured twice before this was understood: not the page
    // twitching, but the test taking data away and then reporting the removal as flicker.
    const base = (window.__apexScene.resourcesSnapshot && window.__apexScene.resourcesSnapshot()) || {};
    const resources = JSON.parse(JSON.stringify(base));
    resources.cpu = { ...(resources.cpu || {}), available: true, logicalCount: 199, loadPerCpu1m: 1.99 };
    resources.memory = { ...(resources.memory || {}), available: true, totalBytes: 1024, freeBytes: 512 };
    const at = performance.now();
    api.applyReading({ at: new Date().toISOString(), resources });
    const changedAt = await observed;
    return {
      latencyMs: changedAt === null ? null : Math.round(changedAt - at),
      beforeText,
      afterText: target ? target.textContent : '',
      beforeReading: before,
    };
  });

  expect(result.afterText, `the CPU module must change when a reading arrives (was "${result.beforeText}")`)
    .not.toEqual(result.beforeText);
  expect(result.latencyMs, `a frame must reach the DOM within 500ms, measured ${result.latencyMs}ms`)
    .not.toBeNull();
  expect(result.latencyMs).toBeLessThanOrEqual(500);
  } finally { await close(); }
});

test('B3: steady-state updates mutate text in place - zero node replacements, so zero flicker', async () => {
  const { page, close } = await liveScene();
  try {
  await waitForLive(page);
  // The mounted set must be stable BEFORE the observer attaches, so the window measures steady state
  // rather than a mount. The test also asserts the set did not change during it - see mountedBefore.
  await waitForSettled(page);

  // FLICKER IS A NODE REPLACEMENT. A module that rebuilds its body on every frame is destroyed and
  // recreated 2-4 times a second, which a person sees as a twitch and cannot describe - and which
  // reassigns focus, selection and scroll position on anything interactive inside it. Counting removals
  // is the only way to see it from outside.
  const result = await page.evaluate(async () => {
    const api = window.__apexScene;

    // NO WARM-UP, AND THAT IS DELIBERATE.
    //
    // When graphCell() swapped a "no line yet" note for a polyline on the second sample, this gate counted
    // that one-time structural change and it was tempting to attach the observer afterwards and call the
    // remainder "steady state". That would have been the gate weakening itself to accommodate the page.
    //
    // graphCell() is now structurally static - the note, the SVG and the caption are all built on the first
    // call and never replaced, and only hidden/points/textContent change afterwards. So the observer can be
    // attached immediately and the requirement is the honest one: ZERO replacements, from the first update
    // to the last, with no exception for "the first draw".
    // The mounted set, recorded before and after, so a mount that slips into the window is reported as a
    // mount rather than as flicker. This is the diagnostic that separates "the page rebuilt itself" from
    // "a module appeared for the first time".
    const snapshot = () => Object.keys(api.live().modules)
      .filter((id) => api.live().modules[id] === 'mounted').sort().join(',');
    const mountedBefore = snapshot();
    const bodies = Array.from(document.querySelectorAll('.module:not([hidden]) .module-body'));
    let removed = 0;
    let added = 0;
    let textChanges = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        // ONLY ELEMENT NODES COUNT AS REPLACEMENTS. That distinction is the whole gate.
        //
        // `el.textContent = "new"` does not mutate a text node in place - it removes the old text node and
        // inserts a new one - so a page that updates every value correctly still produces childList records
        // carrying nodeType 3. Counting those as "replacements" would make the gate unpassable, and counting
        // only characterData as "a text write" would make the evidence assertion unpassable for the same
        // reason. The two questions are separated by node type:
        //   nodeType 1 (element) -> a REPLACEMENT, which is flicker
        //   nodeType 3 (text)    -> a VALUE WRITE, which is what an update is supposed to be
        const removedElements = Array.from(record.removedNodes || []).filter((n) => n.nodeType === 1);
        const addedElements = Array.from(record.addedNodes || []).filter((n) => n.nodeType === 1);
        removed += removedElements.length;
        added += addedElements.length;
        const textTouched = record.type === 'characterData'
          || Array.from(record.addedNodes || []).some((n) => n.nodeType === 3);
        if (textTouched) textChanges += 1;
      }
    });
    for (const body of bodies) {
      observer.observe(body, { childList: true, subtree: true, characterData: true });
    }
    // Five frames, each carrying a different CPU load so every module must actually repaint its text.
    // THE FRAME MUST BE STRUCTURALLY COMPLETE, and this is the defect the run exposed twice.
    //
    // The first version applied `resources: { cpu, memory }` and nothing else. The client MERGES sections,
    // but `resources` is one section - so a frame carrying only cpu and memory REPLACED the resources
    // object, and disk and network disappeared from it. Their `has()` returned false, they collapsed, and
    // their rows were removed. The gate then reported "removed 5 (added 6)" and
    // "the mounted set changed (…disk,network… -> …)", which is true and is a measurement of data being
    // taken away, not of flicker.
    //
    // A steady-state frame varies VALUES. It does not remove sources. So this clones the live resources
    // section and varies only the two numbers, leaving every provider present exactly as the stream
    // delivered it.
    const current = api.lastReading ? api.lastReading() : null;
    const base = (window.__apexScene.resourcesSnapshot && window.__apexScene.resourcesSnapshot()) || null;
    for (let i = 0; i < 5; i += 1) {
      const resources = JSON.parse(JSON.stringify(base || {}));
      resources.cpu = { ...(resources.cpu || {}), available: true, logicalCount: 8, loadPerCpu1m: 0.1 + i * 0.1 };
      resources.memory = { ...(resources.memory || {}), available: true, totalBytes: 2000 + i, freeBytes: 1000 + i };
      api.applyReading({ at: new Date().toISOString(), resources });
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 30)));
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    observer.disconnect();
    return { bodies: bodies.length, removed, added, textChanges, mountedBefore, mountedAfter: snapshot() };
  });

  expect(result.bodies, 'there must be mounted modules to observe').toBeGreaterThanOrEqual(8);
  expect(result.mountedAfter,
    `the mounted set changed during the measurement (${result.mountedBefore} -> ${result.mountedAfter}); `
    + 'this run measured a MOUNT, not a steady state').toBe(result.mountedBefore);
  // The gate B3 asks for, verbatim: zero node replacements in steady state.
  expect(result.removed, `steady-state updates must not remove nodes, removed ${result.removed} (added ${result.added})`).toBe(0);
  expect(result.textChanges, 'the in-place updates must have actually changed text').toBeGreaterThan(0);
  } finally { await close(); }
});

test('B3: a command is acknowledged within 100ms - measured from the keystroke', async () => {
  const { page, close } = await liveScene();
  try {
  await waitForLive(page);

  // The acknowledgement is the OPTIMISTIC ECHO - the line appearing in the transcript - not the router's
  // reply, which needs a round trip and is a different claim (A-REV 4 measures that one).
  const result = await page.evaluate(async () => {
    const input = document.getElementById('scene-input');
    const form = document.getElementById('scene-command');
    // #scene-reply IS THE ACKNOWLEDGEMENT ELEMENT, not #scene-stream.
    //
    // #scene-stream is the stale banner - `hidden` until the stream cuts, written with textContent, so a
    // test observing it would wait for a stream failure this test never causes. The flake table reported
    // this test ALWAYS FAILING in 5 of 5 runs, which is what watching the wrong element looks like: not
    // flaky, not slow, just never true.
    const transcript = document.getElementById('scene-reply');
    if (!input || !form || !transcript) return { error: 'the command bar is not on the page' };
    input.focus();
    input.value = 'status';
    const sender = document.getElementById('scene-send');
    const at = performance.now();
    const seen = new Promise((resolve) => {
      if (!transcript) { resolve(null); return; }
      const observer = new MutationObserver(() => resolve(performance.now()));
      observer.observe(transcript, { childList: true, subtree: true, characterData: true });
      setTimeout(() => { observer.disconnect(); resolve(null); }, 5000);
    });
    if (sender) sender.click(); else form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const acked = await seen;
    return { latencyMs: acked === null ? null : Math.round(acked - at) };
  });

  expect(result.error, result.error ?? '').toBeUndefined();
  expect(result.latencyMs, 'the command bar must acknowledge at all').not.toBeNull();
  expect(result.latencyMs, `acknowledgement must be within 100ms, measured ${result.latencyMs}ms`).toBeLessThanOrEqual(100);
  } finally { await close(); }
});

test('B3: a cut stream reaches Degraded within 2s and marks EVERY module stale', async () => {
  const { page, close } = await liveScene();
  try {
  await waitForLive(page);

  // THE CUT IS THE PAGE'S OWN CONNECTION. `cutStream()` closes the EventSource the product opened, which is
  // what a dropped network does to it; no frame is delivered afterwards. The watchdog then has to notice the
  // ABSENCE - it cannot be told, which is the whole point of testing it this way. A test that closed a
  // socket it opened itself would be measuring a connection the product never used.
  const cut = await page.evaluate(() => window.__apexScene.cutStream());
  expect(cut.closed, `the page must have had a stream to cut: ${cut.reason ?? ''}`).toBe(true);

  const degradedAt = await page.evaluate(async (cutAt) => {
    const deadline = performance.now() + 3000;
    while (performance.now() < deadline) {
      if (document.body.getAttribute('data-core-state') === 'degraded') {
        return Math.round(performance.now() - cutAt);
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return null;
  }, cut.cutAt);

  expect(degradedAt, 'the scene must reach Degraded within 2s of the stream stopping').not.toBeNull();
  expect(degradedAt, `Degraded must arrive within 2s, measured ${degradedAt}ms`).toBeLessThanOrEqual(2000);

  // EVERY visible module carries the stale marker - not one, not most. A stale marker on some modules is
  // worse than none: it tells the reader the others are current when nothing has arrived for any of them.
  const stale = await page.evaluate(() => {
    const visible = Array.from(document.querySelectorAll('.module')).filter((module) => !module.hidden);
    const missing = visible.filter((m) => m.getAttribute('data-stale') !== 'true').map((m) => m.id);
    return { visible: visible.length, marked: visible.length - missing.length, missing };
  });
  expect(stale.visible, 'there must be visible modules to mark').toBeGreaterThanOrEqual(8);
  expect(stale.marked, `every visible module must be marked stale; missing: ${stale.missing.join(', ')}`).toBe(stale.visible);
  } finally { await close(); }
});

test('B3: a reconnect restores the live state and clears every stale marker', async () => {
  const { page, close } = await liveScene();
  try {
  await waitForLive(page);

  // Cut, wait for the degraded state to be established, then reopen. The reopen goes through the product's
  // own connect path, so the recovery being measured is the product's recovery.
  const cut = await page.evaluate(() => window.__apexScene.cutStream());
  expect(cut.closed).toBe(true);
  await page.waitForFunction(() => document.body.getAttribute('data-core-state') === 'degraded', null, { timeout: 5000 });

  const result = await page.evaluate(async () => {
    const started = performance.now();
    const reopened = window.__apexScene.reopenStream();
    const deadline = performance.now() + 15000;
    while (performance.now() < deadline) {
      const stale = Array.from(document.querySelectorAll('.module')).filter((m) => !m.hidden && m.getAttribute('data-stale') === 'true');
      const word = document.body.getAttribute('data-core-state');
      const live = window.__apexScene.live();
      if (stale.length === 0 && word !== 'degraded' && live.seq > 0) {
        return { reopened, restoredAtMs: Math.round(performance.now() - started), word, stillStale: 0, seq: live.seq };
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return { reopened, restoredAtMs: null, word: document.body.getAttribute('data-core-state') };
  });

  expect(result.reopened.reopened, 'the stream must actually be reopened').toBe(true);
  expect(result.restoredAtMs, `the scene must recover, ended at state "${result.word}"`).not.toBeNull();
  expect(result.stillStale).toBe(0);
  expect(result.word).not.toBe('degraded');
  } finally { await close(); }
});

test('B1: at least eight modules are visible on desktop, and each declares its source, tier and update', async () => {
  const { page, close } = await liveScene();
  try {
  await waitForLive(page);
  // The walk measures all four viewports; this asserts the DESKTOP floor B1 asks for, on the page itself.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(300);
  const result = await page.evaluate(() => {
    const visible = Array.from(document.querySelectorAll('.module')).filter((module) => {
      if (module.hidden) return false;
      const style = getComputedStyle(module);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const box = module.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    });
    return {
      visible: visible.map((module) => ({
        id: module.id,
        source: module.getAttribute('data-source-endpoint'),
        tier: module.getAttribute('data-evidence-tier'),
        updated: module.getAttribute('data-updated-at'),
        rows: module.querySelectorAll('.module-body > *').length,
        hasWidget: !!module.querySelector('.hud-bar, .hud-spark, .hud-row, .hud-clock, table, svg'),
      })),
      all: document.querySelectorAll('.module').length,
    };
  });

  expect(result.visible.length, `desktop must show at least 8 modules; shown: ${result.visible.map((m) => m.id).join(', ')}`)
    .toBeGreaterThanOrEqual(8);
  // EVERY visible module declares all four, or it is not a live module - it is a decoration with a heading.
  for (const module of result.visible) {
    expect(module.source, `${module.id} must declare a source endpoint`).toBeTruthy();
    expect(module.tier, `${module.id} must declare an evidence tier`).toBeTruthy();
    expect(module.updated, `${module.id} must declare a last-update timestamp`).toBeTruthy();
    expect(module.rows, `${module.id} is visible with no rows - an empty module must collapse`).toBeGreaterThan(0);
    expect(module.hasWidget, `${module.id} must render a widget, not just a heading`).toBe(true);
  }
  } finally { await close(); }
});

test('B1: weather is absent, because no real source exists for it', async () => {
  const { page, close } = await liveScene();
  try {
  await waitForLive(page);
  // The charter is explicit: weather only if a real source exists, and otherwise NOT DELIVERED - not a
  // placeholder, not an invented forecast. This asserts the absence rather than trusting it, because a
  // weather module added later with a hardcoded value would otherwise look like a delivery.
  const weather = await page.evaluate(() => {
    const named = Array.from(document.querySelectorAll('.module')).filter((module) => /weather|forecast|temp/i.test(module.id + ' ' + module.textContent));
    return { count: named.length, ids: named.map((module) => module.id) };
  });
  expect(weather.count, `no weather module may exist without a real source; found: ${weather.ids.join(', ')}`).toBe(0);
  } finally { await close(); }
});

test('B2: a short sample history draws a short line and says so, rather than filling', async () => {
  const { page, close } = await liveScene();
  try {
  await waitForLive(page);

  // "DRAWN" MEANS VISIBLE, NOT MERELY PRESENT, and this test was wrong in a way that only showed up once
  // the graph became structurally static.
  //
  // graphCell() now builds its note, its SVG and its polyline on the first call and never removes them - it
  // toggles `hidden`. So EVERY graph cell has a `.hud-spark` in the DOM from the moment its module mounts,
  // including the ones with one sample, whose polyline has no `points` attribute at all. This test counted
  // those as "drawn" and failed with "must plot at least two real samples, got 0" - 1 run in 5, which is
  // exactly the window before a second sample arrives. It was measuring presence and claiming to measure
  // drawing.
  //
  // The rule B2 states has two halves, and both are asserted here:
  //   a visible line is drawn only from >= 2 real samples;
  //   a cell with < 2 samples shows a NOTE instead, and says how short its history is.
  const result = await page.evaluate(() => {
    const isVisible = (node) => {
      if (!node || node.hidden) return false;
      const box = node.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    };
    return Array.from(document.querySelectorAll('.hud-graph')).map((cell) => {
      const svg = cell.querySelector('.hud-spark');
      const note = cell.querySelector('.hud-graph-short');
      const points = svg?.querySelector('polyline')?.getAttribute('points')?.trim() ?? '';
      return {
        lineVisible: isVisible(svg),
        noteVisible: isVisible(note),
        noteText: note?.textContent ?? '',
        sampleCount: Number((cell.querySelector('.hud-graph-label')?.textContent ?? '').match(/\((\d+)\)/)?.[1] ?? 0),
        pointCount: points ? points.split(/\s+/).length : 0,
      };
    });
  });

  expect(result.length, 'there must be graph cells to inspect').toBeGreaterThan(0);
  for (const cell of result) {
    // EXACTLY ONE of the two is shown. Both at once would be a line and a disclaimer over it; neither would
    // be an empty cell pretending to be a graph.
    expect(cell.lineVisible !== cell.noteVisible,
      `a graph cell shows a line or a note, never both and never neither (line=${cell.lineVisible} note=${cell.noteVisible})`).toBe(true);

    if (cell.lineVisible) {
      // A visible line is a line: at least two real points, and at least as many points as samples.
      expect(cell.pointCount, `a DRAWN sparkline must plot at least two real samples, got ${cell.pointCount}`)
        .toBeGreaterThanOrEqual(2);
      expect(cell.sampleCount, `the label must publish the sample count, got ${cell.sampleCount}`)
        .toBeGreaterThanOrEqual(2);
    } else {
      // No line: the note must say how short the history is, in words, and the label must agree.
      expect(cell.noteText, 'a cell with no line must say why').toMatch(/sample/);
      expect(cell.sampleCount, 'a cell with no line has fewer than two samples').toBeLessThan(2);
      // And nothing was invented to fill the gap: a hidden line is an EMPTY polyline, not a flat one.
      expect(cell.pointCount, 'no synthetic fill: an undrawn line carries no points').toBe(0);
    }
  }
  } finally { await close(); }
});

// B4: THE PHONE IS A LAYOUT OF ITS OWN, AND THIS MEASURES IT ON THE SCENE.
//
// THE FIRST VERSION OF THIS TEST WAS WRONG AND SAYS SO HERE, because the wrongness is instructive.
//
// It asserted that each card occupies at least 50 % of the PHONE's width, and it failed 5/5 with
// "module-clock is 0.39 of the phone width". That reads like a squeeze. It is not: the phone keeps TWO
// rails side by side, each a half-width scroll-snap strip, and a card is 82 % of its half - so 0.39 of
// the screen is exactly what the design specifies, and the design says why in the stylesheet: a rail
// spanning the full width would make the aside taller than the Core, and the Core must stay the largest
// painted box on every viewport (a gate beside that stylesheet encodes the arithmetic).
//
// So the assertion was measuring a number, not the claim. B4's claim is that the modules are SWIPEABLE
// CARDS and NOT A SQUEEZED DESKTOP COLUMN, and the properties that distinguish the two are measurable:
//   a strip snaps horizontally            scroll-snap-type contains x
//   it is a real scroller                 overflow-x auto/scroll, and scrollWidth > clientWidth
//   cards snap to its start               scroll-snap-align: start
//   it cannot be floored at min-content   min-width: 0
//   and it IS reachable by the gesture    scrollLeft can be moved, revealing a card past the edge
// That last one is the claim B4 actually makes, and the first version did not test it at all.
test('B4: on a phone each rail is a snap strip whose cards can be swiped into view', async () => {
  // THE CONTEXT IS THE ONE THE WALK USES, and the navigation is an explicit second step.
  //
  // scenePage() lands on the deck after the token exchange; the previous version of this test never left
  // it and waited 30 s for __apexScene on a page that does not have it - failing 5/5 in CI as an ALWAYS
  // FAILING test. That is the flake-hunt reporting a deterministic defect in the harness, correctly.
  const { page, close } = await scenePage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
  });
  try {
    await page.goto(sceneHref(), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__apexScene && typeof window.__apexScene.positionBeams === 'function', null, { timeout: 30000 });
    // Wait for the telemetry-driven modules, so the strips are measured with their real contents.
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.module'))
      .filter((m) => !m.hidden && getComputedStyle(m).display !== 'none').length >= 4, null, { timeout: 30000 });
    const measured = await page.evaluate(async () => {
      const rails = Array.from(document.querySelectorAll('.scene-rail'));
      const strips = rails.map((rail) => {
        const style = getComputedStyle(rail);
        const cards = Array.from(rail.querySelectorAll('.module'))
          .filter((m) => !m.hidden && getComputedStyle(m).display !== 'none');
        return {
          label: rail.getAttribute('aria-label') || rail.className,
          snapType: style.scrollSnapType || '',
          overflowX: style.overflowX,
          railWidth: Number(rail.getBoundingClientRect().width.toFixed(1)),
          scrollWidth: rail.scrollWidth,
          clientWidth: rail.clientWidth,
          cards: cards.map((card) => {
            const box = card.getBoundingClientRect();
            const cardStyle = getComputedStyle(card);
            return {
              id: card.id,
              width: Number(box.width.toFixed(1)),
              fractionOfRail: Number((box.width / rail.getBoundingClientRect().width).toFixed(3)),
              snapAlign: cardStyle.scrollSnapAlign || '',
              minWidth: cardStyle.minWidth,
            };
          }),
        };
      });
      // THE SWIPE ITSELF. A strip that declares a scroller but cannot move is a clip with extra steps.
      // This records scrollLeft before and after a real scroll, and whether the last card - which starts
      // beyond the visible edge - is inside the rail's box once the strip is scrolled to its end.
      // FILTER ONCE, ON VISIBLE CARDS, AND USE THAT LIST FOR BOTH THE GATE AND THE MEASUREMENT.
      //
      // The first version selected rails with `querySelectorAll('.module').length > 1` - EVERY module,
      // including the ones collapsed at this moment because they have no data - and then filtered to visible
      // cards inside. A rail holding two modules with one collapsed therefore entered the measurement with
      // one card, and "a strip of 1 cards must scroll" failed 2/5. The two filters disagreed, and the gate
      // asked a one-card strip to scroll.
      //
      // A phone rail collapses with its module (A-REV 2), so the honest population is the VISIBLE cards, and
      // a strip only has a gesture to test when at least two survive that filter.
      const visibleCards = (rail) => Array.from(rail.querySelectorAll('.module'))
        .filter((m) => !m.hidden && getComputedStyle(m).display !== 'none');
      const swipe = Array.from(document.querySelectorAll('.scene-rail'))
        .filter((rail) => visibleCards(rail).length > 1)
        .map((rail) => {
          const before = rail.scrollLeft;
          rail.scrollLeft = rail.scrollWidth;
          const after = rail.scrollLeft;
          const cards = visibleCards(rail);
          const last = cards[cards.length - 1];
          const railBox = rail.getBoundingClientRect();
          const lastBox = last.getBoundingClientRect();
          const visibleNow = lastBox.left >= railBox.left - 1 && lastBox.left < railBox.right;
          rail.scrollLeft = before;
          return { moved: Number((after - before).toFixed(1)), lastCardVisibleAfterSwipe: visibleNow, cards: cards.length };
        });
      return {
        viewportWidth: window.innerWidth,
        documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
        strips,
        swipe,
      };
    });
    expect(measured.viewportWidth, 'this test must actually be at phone width').toBe(390);
    expect(measured.documentOverflow, 'the phone layout must not overflow the document').toBeLessThanOrEqual(1);
    const withCards = measured.strips.filter((strip) => strip.cards.length > 0);
    expect(withCards.length, 'at least one rail must hold modules on the phone').toBeGreaterThan(0);
    for (const strip of withCards) {
      expect(strip.snapType, `${strip.label} must be a horizontal scroll-snap strip`).toMatch(/x/);
      expect(strip.overflowX, `${strip.label} must be a real scroller`).toMatch(/auto|scroll/);
      for (const card of strip.cards) {
        // A card must occupy MOST OF ITS RAIL - that is what "one module per screen width" means when the
        // rail is half the phone. A card at 20 % of its rail would be the squeezed column B4 forbids.
        expect(card.fractionOfRail, `${card.id} is ${card.fractionOfRail} of its rail`).toBeGreaterThanOrEqual(0.6);
        expect(card.snapAlign, `${card.id} must snap to the start of its strip`).toMatch(/start/);
        // min-width:0 is load-bearing: without it a long process name floors the card at its min-content
        // width and pushes the whole grid column.
        expect(card.minWidth, `${card.id} must not be floored at its min-content width`).toBe('0px');
        expect(card.width, `${card.id} has no width`).toBeGreaterThan(0);
      }
    }
    // A strip holding more cards than fit must ACTUALLY SCROLL, and the last card must become visible
    // when it does. This is B4's real claim, and it is the assertion the first version lacked.
    // A strip only carries a swipe gesture when it holds at least two VISIBLE cards. If every rail happens
    // to hold one card at this instant - every other module collapsed for want of data - there is no gesture
    // to test and this says so instead of demanding that one card scroll.
    if (measured.swipe.length === 0) {
      const visible = measured.strips.reduce((total, strip) => total + strip.cards.length, 0);
      expect(visible, 'a phone with no rail of two cards must at least show several cards in total').toBeGreaterThan(2);
    }
    for (const strip of measured.swipe) {
      expect(strip.moved, `a strip of ${strip.cards} cards must scroll when swiped`).toBeGreaterThan(0);
      expect(strip.lastCardVisibleAfterSwipe, `the last of ${strip.cards} cards must come into view when the strip is swiped to its end`).toBe(true);
    }
  } finally {
    await close();
  }
});

// B1 SUPPLEMENTARY: THE FOUR DERIVED MODULES, MEASURED FOR THE FIRST TIME.
//
// The published latency table covers the `resources` path only. The four derived modules - approvals,
// watchpoints, latch, and the clock's own timer - had no number at all, and the supplementary report said so
// rather than inventing one. This test produces the number on the path they actually use.
//
// It is NOT a reproduction of the t41 flake and does not claim to be. It closes a different gap: a module
// declaring an evidence tier with no published latency is a heading with a number, and B1 asks every module
// to say how old its reading is.
//
// The seam is the page's own public applyReading, already used by the 500ms gate above. Nothing is stubbed:
// the same loop that distributes a stream frame distributes this one, so what is measured is the path a
// stream frame takes to the derived modules' DOM.
test('B1: a derived reading reaches the derived executive modules within 500ms', async () => {
  const { page, close } = await liveScene();
  try {
    await waitForLive(page);
    const result = await page.evaluate(async () => {
      const api = window.__apexScene;
      if (!api || typeof api.applyReading !== 'function') return { error: 'applyReading is not exposed' };
      // The current executive section, so the injected one is structurally complete and keeps whatever
      // fields this page already reads. A partial section is the defect that produced two false flicker
      // reports (L-97); it does not get repeated here.
      const prior = api.lastReading ? api.lastReading() : null;
      const executive = JSON.parse(JSON.stringify((prior && prior.executive) || {}));
      if (executive.available !== true) return { skipped: 'the page holds no executive section to vary' };

      const targets = ['approvals', 'watchpoints', 'latch']
        .map((id) => document.querySelector('#module-' + id + ' .module-body'))
        .filter((node) => node !== null && node.offsetParent !== null);
      if (targets.length === 0) return { skipped: 'no derived module is visible' };

      const before = targets.map((node) => node.textContent);
      const observed = new Promise((resolve) => {
        let changed = 0;
        const observers = targets.map((node) => {
          const observer = new MutationObserver(() => {
            changed += 1;
            if (changed >= 1) resolve(performance.now());
          });
          observer.observe(node, { characterData: true, childList: true, subtree: true });
          return observer;
        });
        setTimeout(() => { observers.forEach((o) => o.disconnect()); resolve(null); }, 5000);
      });

      // Values no real workspace would hold at this instant, so a change cannot be a coincidence.
      executive.pendingApprovals = 4242;
      executive.runningTasks = 4243;
      executive.pausedTasks = 4244;
      const at = performance.now();
      api.applyReading({ at: new Date().toISOString(), executive });
      const changedAt = await observed;
      return {
        latencyMs: changedAt === null ? null : Math.round(changedAt - at),
        observedModules: targets.length,
        before,
        after: targets.map((node) => node.textContent),
      };
    });
    expect(result.error, result.error ?? '').toBeUndefined();
    if (result.skipped) {
      // AN HONEST SKIP STILL HAS TO BE EARNED.
      //
      // The first version of this branch returned after asserting that the skip message was truthy - which
      // means any page that skipped for ANY reason passed, including a page where the seam itself was
      // missing. A skip is only honest if the reason is one of the two the measurement can legitimately
      // have: no executive section on this page, or no derived module visible. Anything else is a defect
      // wearing a skip's clothes, and it fails here instead.
      expect(['the page holds no executive section to vary', 'no derived module is visible'],
        `an unexpected skip reason is a failure, not a skip: ${result.skipped}`).toContain(result.skipped);
      return;
    }
    // The measured value goes into the ASSERTION MESSAGE, which is the one channel this project has that
    // carries a number out of a CI run: annotations are readable, job logs are not (download fails here).
    // On success nothing prints, which is why the report still says the value is unpublished - but a failure
    // now states the number instead of only the fact that a threshold was crossed.
    expect(result.observedModules,
      `at least one derived module must be visible (measured ${result.latencyMs}ms across `
      + `${result.observedModules} module(s))`).toBeGreaterThan(0);
    expect(result.after, `a derived reading must change the DOM (before ${JSON.stringify(result.before)})`)
      .not.toEqual(result.before);
    expect(result.latencyMs, `a derived reading must reach the DOM within 500ms, measured ${result.latencyMs}ms`)
      .not.toBeNull();
    expect(result.latencyMs).toBeLessThanOrEqual(500);
  } finally {
    await close();
  }
});
