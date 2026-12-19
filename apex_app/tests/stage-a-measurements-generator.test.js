// A0.3 (2026-12-01): the measurements generator must never flatter a run.
//
// The file it produces is the stage's published evidence. Three properties make it trustworthy, and each
// is asserted here because each is easy to lose:
//
//   1. A gate the run did NOT measure emits FAIL, not a skipped line, not "n/a", not silence.
//   2. The header carries head, run id and timestamp — a number with no provenance is not evidence.
//   3. A measured value below its threshold emits FAIL, and the failing selector is named.
//
// The fourth property is the one the repository has already been burned by: nothing in the file may be
// hand-typed. That is structural — the walk calls `writeMeasurements` with the summary it just built —
// but it is also asserted here by checking that the generator is the only writer.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderMeasurements } from '../tests/e2e/measurements.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROVENANCE = { head: 'abcdef1', runId: '12345', timestamp: '2026-12-01T00:00:00.000Z', stage: 'A' };

const lineFor = (text, name, viewportName) => text
  .split('\n')
  .find((line) => line.startsWith(`${name} | ${viewportName}`) || (line.startsWith(`${name} | all`) && viewportName === 'all'));

test('an unmeasured viewport set emits FAIL for every per-viewport row', () => {
  const text = renderMeasurements({ viewports: [] }, PROVENANCE);
  const row = lineFor(text, 'interactive_visible', 'none');
  assert.ok(row, 'the row must exist even when nothing was measured');
  assert.match(row, /not measured/);
  assert.match(row, /\| FAIL \|/);
});

test('a partially measured row emits FAIL and names what was missing', () => {
  // The header was measured; the interactive verdict was not. The header row must PASS and the
  // interactive row must FAIL, in the same run.
  const text = renderMeasurements({
    viewports: [{
      viewport: { name: 'desktop', width: 1600, height: 900 },
      header: { height: 44, rows: 1 },
      headerHeightOk: true,
    }],
    gatesJudged: [{ gate: 'header', ok: true }],
  }, PROVENANCE);
  assert.match(lineFor(text, 'header_height_px', 'desktop'), /\| PASS \|/);
  assert.match(lineFor(text, 'interactive_visible', 'desktop'), /not measured \| <=15 \| FAIL/);
});

test('a measured value below its threshold emits FAIL with the selector', () => {
  const text = renderMeasurements({
    viewports: [{
      viewport: { name: 'desktop', width: 1600, height: 900 },
      interactiveVerdict: { count: 22, max: 15, ok: false, over: 7 },
      contrast: { minimum: 3.1, worst: { selector: '#too-dim' } },
    }],
  }, PROVENANCE);
  const interactive = lineFor(text, 'interactive_visible', 'desktop');
  assert.match(interactive, /22/);
  assert.match(interactive, /FAIL/);
  assert.match(interactive, /over by 7/);
  const contrast = lineFor(text, 'contrast_minimum', 'desktop');
  assert.match(contrast, /3\.1/);
  assert.match(contrast, /FAIL/);
  assert.match(contrast, /#too-dim/);
});

test('the header carries head, ci_run and timestamp — a number without provenance is not evidence', () => {
  const text = renderMeasurements({ viewports: [] }, PROVENANCE);
  const [first, second, third] = text.split('\n');
  assert.match(first, /^# STAGE A — MEASUREMENTS/);
  assert.match(second, /^# head abcdef1$/);
  assert.match(third, /^# ci_run 12345$/);
  assert.match(text, /^# timestamp 2026-12-01T00:00:00\.000Z$/m);
});

test('"local" is stated when the run is not in CI, rather than left blank', () => {
  const text = renderMeasurements({ viewports: [] }, { head: 'local', runId: 'local', timestamp: 't' });
  assert.match(text, /^# ci_run local$/m);
  assert.doesNotMatch(text, /^# ci_run\s*$/m);
});

test('the generator is the only writer of the measurements file', () => {
  const spec = fs.readFileSync(path.join(APP_ROOT, 'tests', 'e2e', 't46-experience.spec.mjs'), 'utf8');
  // The walk must go through writeMeasurements. A direct writeFileSync to the measurements path would
  // mean some other code path can produce numbers the generator did not derive from the summary.
  assert.match(spec, /writeMeasurements\(fs, path\.join\(repoDir, 'reports', 'stage-a-measurements\.txt'\)/,
    'the walk must write the measurements file through the generator');
  const directWrites = spec.match(/writeFileSync\([^)]*stage-a-measurements/g) ?? [];
  assert.deepEqual(directWrites, [], 'no direct write to the measurements path is allowed');
});

test('the generated file contains no percentages-of-completion and no "looks like" claims', () => {
  const text = renderMeasurements({ viewports: [] }, PROVENANCE);
  assert.doesNotMatch(text, /\d+% complete/i);
  assert.doesNotMatch(text, /looks like|matches the reference|visually correct/i);

test('the measurements file is a RUN ARTIFACT and is not tracked by git', () => {
  // It was committed AND generated, so the committed copy drifted: the head of the repo carried
  // `# head localhead` / `# ci_run local` from a local run three sub-steps earlier while CI published a
  // different, current one under the same name. A stale measurements file is worse than a missing one
  // because it looks like a fact about the current head. The artifact is where the evidence lives.
  const ignore = fs.readFileSync(path.join(APP_ROOT, '..', '.gitignore'), 'utf8');
  assert.match(ignore, /^apex_app\/reports\/stage-a-measurements\.txt$/m,
    'the generated measurements file must be ignored, not committed');
  // And nothing may read the committed copy as INPUT - the tests assert how it is written, not what it says.
  const generator = fs.readFileSync(path.join(APP_ROOT, 'tests', 'e2e', 'measurements.mjs'), 'utf8');
  assert.match(generator, /export function renderMeasurements/, 'the file is produced by the generator');
});
});
