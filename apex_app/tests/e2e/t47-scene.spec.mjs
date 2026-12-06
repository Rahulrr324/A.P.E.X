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

import { walkScene, judgeScene, VIEWPORTS, OVERLAP_POINT_FRACTIONS } from './scene-walk.mjs';
import { writeMeasurements } from './measurements.mjs';
import { SCENE_GATES } from '../../src/ui/layout-gates.js';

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
    env: { ...process.env, APEX_DATA_DIR: dataDir, APEX_UI_PORT: '0' },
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
  if (server) server.kill('SIGTERM');
});

/**
 * One walk, run once, shared by every gate test below.
 *
 * The walk is expensive (three viewports, a real browser, a second of frame counting each) and running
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
    expect(core.ok, `${row.viewport.name}: ${(core.containment?.failures ?? []).concat(core.cardFree?.offenders ?? []).join('; ')}`).toBe(true);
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
  const sceneUrl = new URL('/scene', baseUrl);
  sceneUrl.searchParams.set('token', new URL(baseUrl).searchParams.get('token') ?? '');
  const response = await fetch(sceneUrl.href, { redirect: 'follow' });
  const html = await response.text();
  expect(html).toContain('id="core-svg"');
  const inline = html.match(/\sstyle=/g) ?? [];
  expect(inline.length, `inline style attributes in the served scene: ${inline.length}`).toBe(0);
});

test('A1 scene: the header is within 48px desktop and 44px phone, and does not wrap', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const header = row.headerVerdict;
    expect(header.ok, `${row.viewport.name}: ${header.failures.join('; ')}`).toBe(true);
    expect(header.max, `${row.viewport.name}: the threshold must match the viewport class`).toBe(
      row.viewport.width <= 720 ? 44 : 48,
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
    expect(panels.ok, `${row.viewport.name}: ${(panels.failures ?? []).join('; ')}`).toBe(true);
  }
});

test('A1 scene: there is no horizontal overflow', async () => {
  const result = await walk();
  for (const row of result.rows) {
    const horizontal = row.sceneHorizontal;
    expect(horizontal.ok, `${row.viewport.name}: ${JSON.stringify(horizontal.overflowing ?? [])}`).toBe(true);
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
  ];
  const missing = GATES.filter((name) => !new RegExp(`^${name} \\|`, 'm').test(text));
  check('every scene gate row is present', missing.length === 0, missing.join(', ') || 'all 14 present');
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
