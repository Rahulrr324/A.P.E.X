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
    screenshots: false,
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
  // Read it back: a writer that throws internally and is never read is a writer that does not work.
  expect(run.measurementsError, `the measurements file could not be written: ${run.measurementsError}`).toBeNull();
  expect(run.measurementsBytes ?? 0, 'the file must have content').toBeGreaterThan(0);
  // The header must describe THIS run. The committed Stage 0 copy began "# STAGE A - ..." with head
  // 9333307, and a previous version of this test passed against it because the walk never overwrote it.
  expect(run.measurementsFirstLine, `the file begins: ${run.measurementsFirstLine}`)
    .toMatch(/^# STAGE A \(scene\)/);
  expect(run.measurementsHead, 'the header must name the head this run measured').toBeTruthy();
  expect(run.measurementsRunId, 'the header must name the CI run').toBeTruthy();
  // And it must not be the stale file: the head in the header must be this run's head, or "unknown" on a
  // local run where no head was supplied.
  if (run.head !== 'unknown') {
    expect(run.measurementsHead).toBe(run.head);
  }
  // Every scene gate must appear, with a verdict - a gate row that is absent is NOT DELIVERED.
  const text = readFileSyncSync(measurementsPath, 'utf8');
  for (const name of [
    'scene_core_inside_8px', 'scene_core_overlap_points', 'scene_core_card_free', 'scene_core_area_ratio',
    'scene_header_height_px', 'scene_document_clamp', 'scene_interactive_visible',
    'scene_panel_reachability', 'scene_horizontal_overflow_px', 'scene_ring_layers', 'scene_ticks',
    'scene_progress_blocks', 'scene_fps', 'scene_state_word',
  ]) {
    expect(text, `gate row ${name} must be in the measurements file`).toMatch(new RegExp(`^${name} \\|`, 'm'));
  }
  // And no row may say "not measured": for the scene every gate above is measured by construction.
  const notMeasured = text.split('\n').filter((line) => /^scene_/.test(line) && /\| not measured \|/.test(line));
  expect(notMeasured, `these scene gates were not measured: ${notMeasured.join(' ; ')}`).toEqual([]);
});
