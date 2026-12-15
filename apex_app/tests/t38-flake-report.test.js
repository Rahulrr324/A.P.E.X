// T-38 FAILURE REPORTING — regression coverage for the flake-hunt and flake-table formatter.
//
// WHY THIS FILE EXISTS.
//
// Run 49217164829 failed one T-38 `toHaveText` assertion. The annotation could not say which one: GitHub
// workflow-command annotations are single-line, Playwright's assertion message is multi-line, and the old
// publisher passed `error[:300]` through unescaped. L-135 fixed it inline in the workflow; L-136 moved the
// formatter into `tools/flake-report.mjs` so the code CI runs is the code these tests drive.
//
// Every test here feeds SYNTHETIC Playwright-shaped JSON to the real module. No browser, no CI run, no
// forced failure. The fixtures are shaped like the real Playwright JSON reporter output:
//   - `results[-1].error` carries `message` (label + blank line + matcher block + Call log) and `stack`
//   - the first stack frames are node_modules, the useful frame is the spec line
// What these tests pin is the REPORTING contract: one single-line annotation, the evidence intact, the
// special characters safe, the size bounded, and malformed input unable to crash the step.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DETAIL_CAP,
  DETAIL_LIMIT,
  T39_DIAG_CAP,
  escapeCommandData,
  formatHuntAnnotation,
  formatTableAnnotation,
  t39DiagnosticBrief,
  failureBrief,
  tableLines,
  huntLines,
} from '../tools/flake-report.mjs';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = path.join(APP_ROOT, 'tools', 'flake-report.mjs');

// A realistic labelled toHaveText failure: what Playwright actually emits for
//   expect(locator, 'T-38 validCandidate badge after verify').toHaveText('verified', { timeout: 25000 })
const LABEL = 'T-38 validCandidate badge after verify';
const MULTILINE_MESSAGE = [
  `Error: ${LABEL}`,
  '',
  'expect(locator).toHaveText(expected) failed',
  '',
  "Locator: locator('#ws-candidates li').first().locator('.badge')",
  'Expected string: "verified"',
  'Received string: "not checked"',
  'Timeout: 25000ms',
  '',
  'Call log:',
  '  - Expect "toHaveText" with timeout 25000ms',
  "  - waiting for locator('#ws-candidates li').first().locator('.badge')",
].join('\n');
const MULTILINE_STACK = [
  `Error: ${LABEL}`,
  '    at /home/runner/work/A.P.E.X/apex_app/node_modules/playwright-core/lib/coreBundle.js:1234:56',
  '    at /home/runner/work/A.P.E.X/apex_app/tests/e2e/t38-values-workspace-trace.spec.mjs:327:5',
  '    at /home/runner/work/A.P.E.X/apex_app/node_modules/playwright/lib/runner/index.js:99:3',
].join('\n');

const failingReport = (title = 'T-38: safety metadata, the real workspace sandbox, and the causal chain in a real browser', count = 1) => ({
  suites: [{
    specs: Array.from({ length: count }, (_, i) => ({
      title: count === 1 ? title : `${title} #${i + 1}`,
      tests: [{ results: [{ status: 'failed', error: { message: MULTILINE_MESSAGE, stack: MULTILINE_STACK } }] }],
    })),
  }],
});
const passingReport = (title = 'T-38: safety metadata, the real workspace sandbox, and the causal chain in a real browser') => ({
  suites: [{ specs: [{ title, tests: [{ results: [{ status: 'passed' }] }] }] }],
});
const skippedReport = (title = 'T-44: a skipped test') => ({
  suites: [{ specs: [{ title, tests: [{ results: [{ status: 'skipped' }] }] }] }],
});

const isSingleAnnotationLine = (line) =>
  /^::(notice|warning) title=[a-z0-9-]+::/.test(line) && !line.includes('\n') && !line.includes('\r');

// ---------------------------------------------------------------------------------------------------
// 1. A labelled multiline toHaveText error produces ONE valid annotation line retaining the evidence.

test('T-38 REPORT: a labelled multiline toHaveText error yields one annotation line with label, locator, expected/received, timeout, call log and frame', () => {
  const line = formatHuntAnnotation({ attempt: '1', outcome: 'failure', data: failingReport() });
  assert.ok(isSingleAnnotationLine(line), `must be one valid annotation line: ${line.slice(0, 120)}`);
  assert.equal((line.match(/\n/g) ?? []).length, 0, 'the annotation must contain no newline');
  assert.equal((line.match(/\r/g) ?? []).length, 0, 'the annotation must contain no CR');
  for (const expected of [
    LABEL,
    'expect(locator).toHaveText(expected) failed',
    "locator('#ws-candidates li').first().locator('.badge')",
    'Expected string: "verified"',
    'Received string: "not checked"',
    'Timeout: 25000ms',
    'Call log:',
    't38-values-workspace-trace.spec.mjs:327:5',
  ]) {
    assert.ok(line.includes(expected), `annotation must retain ${JSON.stringify(expected)}: ${line.slice(0, 400)}`);
  }
  assert.ok(!line.includes('coreBundle.js'), 'the node_modules frame must not be the frame presented');
  assert.match(line, /^::warning /, 'a failed attempt is a warning');
});

test('T-38 REPORT: the failing frame is the first non-node_modules `at` line in the stack', () => {
  const brief = failureBrief({ message: MULTILINE_MESSAGE, stack: MULTILINE_STACK });
  assert.ok(brief.includes('t38-values-workspace-trace.spec.mjs:327:5'));
  assert.ok(!brief.includes('coreBundle.js'));
  // No stack at all still yields the message rather than a crash or an empty string.
  const noStack = failureBrief({ message: MULTILINE_MESSAGE });
  assert.ok(noStack.includes('Expected string: "verified"'));
});

// ---------------------------------------------------------------------------------------------------
// 2. Newlines and workflow-command special characters are safe; the annotation stays within its limit.

test('T-38 REPORT: % and newlines in the message are escaped so the command cannot be forked', () => {
  const nasty = [
    `Error: ${LABEL}`,
    '',
    'expect(locator).toHaveText(expected) failed',
    'Received string: "100% done %0A ::error:: injected\nsecond line"',
    'Timeout: 25000ms',
  ].join('\n');
  const report = { suites: [{ specs: [{ title: 'T-38: special', tests: [{ results: [{ status: 'failed', error: { message: nasty } }] }] }] }] };
  const line = formatHuntAnnotation({ attempt: '1', outcome: 'failure', data: report });
  assert.ok(isSingleAnnotationLine(line));
  assert.ok(!line.includes('\n') && !line.includes('\r'), 'collapsed message must contain no raw newline');
  assert.ok(!/(?<!%25)%(?!25)/.test(line.replace(/^::.*?::/, '')), 'every % in the payload must be percent-escaped');
  assert.ok(!/(?<!%25|%0A)%0A/.test(line), 'a literal %0A from the input must not survive as an escape');
  assert.ok(line.includes('%25'), 'the percent sign from the input is escaped as %25');
  assert.equal(escapeCommandData('a%b\r\nc'), 'a%25b%0D%0Ac');
});

test('T-38 REPORT: the per-failure detail is capped and a huge message cannot exceed the annotation budget', () => {
  const huge = 'Error: big\n\n' + 'x'.repeat(50_000);
  const report = { suites: [{ specs: [{ title: 'Big', tests: [{ results: [{ status: 'failed', error: { message: huge, stack: '' } }] }] }] }] };
  const line = formatHuntAnnotation({ attempt: '1', outcome: 'failure', data: report });
  assert.ok(isSingleAnnotationLine(line));
  const payload = line.split('::').slice(2).join('::');
  assert.ok(payload.length < 65_535, `annotation must stay inside GitHub's 65,535 limit, got ${payload.length}`);
  const brief = failureBrief({ message: huge });
  assert.ok(brief.length <= DETAIL_CAP, `detail must be capped at ${DETAIL_CAP}, got ${brief.length}`);
});

// ---------------------------------------------------------------------------------------------------
// 3. More than 15 failures are summarised accurately — without implying every detail was printed.

test('T-38 REPORT: 20 failures print 15 details and count the remaining 5 explicitly', () => {
  const line = formatHuntAnnotation({ attempt: '2', outcome: 'failure', data: failingReport('many', 20) });
  assert.ok(isSingleAnnotationLine(line));
  const detailLines = line.split(' ~ ').filter((part) => part.startsWith('attempt 2 FAILED:') && !part.includes('more failed'));
  assert.equal(detailLines.length, DETAIL_LIMIT, `exactly ${DETAIL_LIMIT} detailed entries, got ${detailLines.length}`);
  assert.ok(line.includes('... and 5 more failed test(s), detail omitted'), 'the remaining count must be stated');
  assert.ok(line.includes('20 test(s), 20 failed, 0 skipped'));
  const payload = line.split('::').slice(2).join('::');
  assert.ok(payload.length < 65_535, `annotation must stay inside the limit, got ${payload.length}`);
});

test('T-38 REPORT: exactly 15 failures print no remainder line, and 16 print one', () => {
  const fifteen = formatHuntAnnotation({ attempt: '1', outcome: 'failure', data: failingReport('f', 15) });
  assert.ok(!fifteen.includes('more failed'), 'at the cap there is no remainder to state');
  const sixteen = formatHuntAnnotation({ attempt: '1', outcome: 'failure', data: failingReport('f', 16) });
  assert.ok(sixteen.includes('... and 1 more failed test(s), detail omitted'));
});

// ---------------------------------------------------------------------------------------------------
// 4. Passing, flaky and always-failing table paths preserve their intended status and exit behaviour.

test('T-38 REPORT: a passing attempt is a notice, not a warning, and the hunt step always exits 0', () => {
  const { level, lines } = huntLines({ attempt: '3', outcome: 'success', data: passingReport() });
  assert.equal(level, 'notice');
  assert.deepEqual(lines, ['attempt 3: success - 1 test(s), 0 failed, 0 skipped']);
  assert.match(formatHuntAnnotation({ attempt: '3', outcome: 'success', data: passingReport() }), /^::notice title=flake-hunt-attempt-3::/);
});

test('T-38 REPORT: the table separates flaky, always-failing and always-passing correctly', () => {
  const flaky = formatTableAnnotation({ reports: [
    { attempt: '1', data: failingReport('T-38: flaky one') },
    { attempt: '2', data: passingReport('T-38: flaky one') },
  ] });
  assert.ok(flaky.includes('1 distinct test(s): 1 flaky, 0 always failing, 0 always passing'));
  assert.ok(flaky.includes('FLAKY: T-38: flaky one ~~ #1=failed'), 'the failure detail must be carried on one line');
  assert.match(flaky, /^::warning title=flake-table::/);

  const always = formatTableAnnotation({ reports: [
    { attempt: '1', data: failingReport('T-38: always red') },
    { attempt: '2', data: failingReport('T-38: always red') },
  ] });
  assert.ok(always.includes('1 always failing'));
  assert.ok(always.includes('ALWAYS FAILING: T-38: always red'));
  assert.ok(always.includes('the always-failing tests above are DEFECTS, not flakes'));
  assert.ok(!always.includes('FLAKY:'), 'a deterministic failure is not a flake');
  assert.match(always, /^::warning title=flake-table::/);

  const green = formatTableAnnotation({ reports: [
    { attempt: '1', data: passingReport('T-38: green') },
    { attempt: '2', data: passingReport('T-38: green') },
  ] });
  assert.ok(green.includes('0 flaky, 0 always failing, 1 always passing'));
  assert.match(green, /^::notice title=flake-table::/, 'an all-passing table is a notice');
  assert.ok(!green.includes('DEFECTS'), 'the defects note appears only when something always fails');

  const empty = tableLines({ reports: [] });
  assert.ok(empty.lines.join(' ').includes('NO TABLE'), 'no reports is stated, not silently green');
});

test('T-38 REPORT: the table does not fold a skipped test into the flake rate', () => {
  const mixed = formatTableAnnotation({ reports: [
    { attempt: '1', data: failingReport('T-38: skipped mix') },
    { attempt: '2', data: skippedReport('T-38: skipped mix') },
  ] });
  assert.ok(!mixed.includes('1 flaky'), 'a skipped attempt must not make a test flaky');
  assert.ok(mixed.includes('0 flaky'), 'the skipped mix is not a flake');
});

test('T-38 REPORT: both CLI modes exit 0 — on green, on failure, and with no report at all', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flake-report-'));
  const env = { ...process.env, RUNNER_TEMP: tmp, GITHUB_STEP_SUMMARY: path.join(tmp, 'summary.md') };
  try {
    // No report file at all — the step still prints one valid annotation and exits 0.
    const none = execFileSync(process.execPath, [TOOL, 'hunt', '1', 'failure'], { env, encoding: 'utf8' }).trim();
    assert.ok(none.includes('no JSON report was written'));
    assert.ok(isSingleAnnotationLine(none));

    // A passing report.
    fs.writeFileSync(path.join(tmp, 'hunt-1.json'), JSON.stringify(passingReport('T-38: cli')));
    const ok = execFileSync(process.execPath, [TOOL, 'hunt', '1', 'success'], { env, encoding: 'utf8' }).trim();
    assert.match(ok, /^::notice title=flake-hunt-attempt-1::/);

    // A failing report — still exit 0, still one single-line warning.
    fs.writeFileSync(path.join(tmp, 'hunt-2.json'), JSON.stringify(failingReport('T-38: cli')));
    const bad = execFileSync(process.execPath, [TOOL, 'hunt', '2', 'failure'], { env, encoding: 'utf8' }).trim();
    assert.match(bad, /^::warning title=flake-hunt-attempt-2::/);
    assert.ok(bad.includes(LABEL));

    // The table mode writes its artifact and step summary and exits 0.
    fs.mkdirSync(path.join(tmp, 'hunt', 'run-1'), { recursive: true });
    fs.copyFileSync(path.join(tmp, 'hunt-2.json'), path.join(tmp, 'hunt', 'run-1', 'hunt-2.json'));
    const table = execFileSync(process.execPath, [TOOL, 'table'], { env, encoding: 'utf8' }).trim();
    assert.match(table, /^::warning title=flake-table::/);
    assert.ok(fs.existsSync(path.join(tmp, 'flake-table.txt')), 'the plain-text copy must be written');
    assert.ok(fs.readFileSync(path.join(tmp, 'summary.md'), 'utf8').includes('## Flake table'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------------------------------
// 5. Legacy or malformed error shapes fail safely.

test('T-38 REPORT: legacy and malformed error shapes do not crash the formatter', () => {
  const shapes = [
    ['string error', { title: 'Legacy', tests: [{ results: [{ status: 'failed', error: 'plain string failure' }] }] }],
    ['no error at all', { title: 'NoError', tests: [{ results: [{ status: 'failed' }] }] }],
    ['empty object', { title: 'Empty', tests: [{ results: [{ status: 'failed', error: {} }] }] }],
    ['null message', { title: 'NullMsg', tests: [{ results: [{ status: 'failed', error: { message: null, stack: null } }] }] }],
    ['numeric error', { title: 'Num', tests: [{ results: [{ status: 'failed', error: 42 }] }] }],
    ['no results', { title: 'NoResults', tests: [{ results: [] }] }],
    ['no suites', {}],
  ];
  for (const [name, spec] of shapes) {
    const report = { suites: [{ specs: [spec] }] };
    const line = formatHuntAnnotation({ attempt: '1', outcome: 'failure', data: report });
    assert.ok(isSingleAnnotationLine(line), `${name}: must still be one valid annotation line`);
  }
  // A bare string is passed through, not turned into [object Object].
  assert.equal(failureBrief('plain string failure'), 'plain string failure');
  assert.equal(failureBrief(null), '(no message)');
  assert.equal(failureBrief({}), '(no message)');
});

test('T-38 REPORT: a malformed JSON report is reported as missing rather than crashing the step', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flake-report-bad-'));
  const env = { ...process.env, RUNNER_TEMP: tmp, GITHUB_STEP_SUMMARY: path.join(tmp, 'summary.md') };
  try {
    fs.writeFileSync(path.join(tmp, 'hunt-1.json'), '{not valid json');
    const line = execFileSync(process.execPath, [TOOL, 'hunt', '1', 'failure'], { env, encoding: 'utf8' }).trim();
    assert.ok(line.includes('no JSON report was written'), 'unparseable input reads as missing');
    assert.ok(isSingleAnnotationLine(line));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------------------------------
// The workflow calls THIS module — not a copy.

test('T-38 REPORT: the workflow invokes tools/flake-report.mjs for both the hunt and the table', () => {
  const workflow = fs.readFileSync(path.join(APP_ROOT, '..', '.github', 'workflows', 'apex-app-tests.yml'), 'utf8');
  assert.match(workflow, /node tools\/flake-report\.mjs hunt "\$\{\{ matrix\.attempt \}\}" "\$\{\{ steps\.hunt\.outcome \}\}"/);
  assert.match(workflow, /node tools\/flake-report\.mjs table/);
  assert.ok(!workflow.includes('HUNTPY'), 'the old inline attempt publisher must be gone');
  assert.ok(!workflow.includes('TABLEPY'), 'the old inline table publisher must be gone');
});

// Run 49298769735 taught this the expensive way. The table used to be inline Python, which needs
// nothing but the runner; a module needs the repository on disk. `flake-summary` had no checkout, so
// `working-directory: apex_app` resolved to a directory that did not exist and the job died before
// the table was computed. Any job that calls the module must check the repository out first.
test('T-38 REPORT: every job that runs the module checks the repository out first', () => {
  const workflowPath = path.join(APP_ROOT, '..', '.github', 'workflows', 'apex-app-tests.yml');
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  const lines = workflow.split('\n');

  // Split the file into jobs by their two-space-indented keys under `jobs:`.
  const jobs = [];
  let inJobs = false;
  let current = null;
  for (const line of lines) {
    if (/^jobs:\s*$/.test(line)) { inJobs = true; continue; }
    if (!inJobs) continue;
    const jobStart = /^ {2}(\w[\w-]*):\s*$/.exec(line);
    if (jobStart) { current = { name: jobStart[1], body: [] }; jobs.push(current); continue; }
    if (current) current.body.push(line);
  }
  assert.ok(jobs.length >= 2, `expected to parse jobs, got ${jobs.length}`);

  const callers = jobs.filter((j) => j.body.join('\n').includes('tools/flake-report.mjs'));
  assert.ok(callers.length >= 2, 'the hunt and the table jobs both call the module');
  for (const job of callers) {
    const body = job.body.join('\n');
    assert.match(
      body,
      /uses:\s*actions\/checkout@/,
      `job "${job.name}" runs tools/flake-report.mjs but never checks the repository out`,
    );
    // The module is addressed relative to apex_app, so the caller must be standing in it.
    assert.match(
      body,
      /working-directory:\s*apex_app/,
      `job "${job.name}" calls the module from a directory where tools/ does not resolve`,
    );
  }
});

// Run 49298769735 attempt 2 timed out in T-39 at 180 s, but flake-hunt only uploaded the attempt's
// log and Playwright JSON — leaving `run.lastPhase` in `t39-workshop-apply-rollback.json` and
// Playwright's `error-context.md` behind on the ephemeral runner. Keep both in each attempt's
// artifact without failing when the optional `error-context.md` is absent on green runs.
test('T-39 DIAGNOSTICS: flake-hunt artifact retains T-39 summary JSON and optional error-context.md', () => {
  const workflowPath = path.join(APP_ROOT, '..', '.github', 'workflows', 'apex-app-tests.yml');
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  const lines = workflow.split('\n');

  let inFlakeHunt = false;
  const flakeHuntLines = [];
  for (const line of lines) {
    if (/^ {2}flake-hunt:\s*$/.test(line)) { inFlakeHunt = true; continue; }
    if (inFlakeHunt && /^ {2}\w[\w-]*:\s*$/.test(line)) break;
    if (inFlakeHunt) flakeHuntLines.push(line);
  }
  const flakeHuntBody = flakeHuntLines.join('\n');
  assert.ok(flakeHuntBody.length > 0, 'flake-hunt job must exist in workflow');

  const uploadIdx = flakeHuntBody.indexOf('uses: actions/upload-artifact@');
  assert.ok(uploadIdx !== -1, 'flake-hunt must upload an artifact');
  const uploadSection = flakeHuntBody.slice(uploadIdx);

  assert.match(uploadSection, /\$\{\{ runner\.temp \}\}\/hunt-\$\{\{ matrix\.attempt \}\}\.log/);
  assert.match(uploadSection, /\$\{\{ runner\.temp \}\}\/hunt-\$\{\{ matrix\.attempt \}\}\.json/);
  assert.match(uploadSection, /apex_app\/reports\/t39-workshop-apply-rollback\.json/);
  assert.match(uploadSection, /apex_app\/test-results\/playwright\/t39-\*\/error-context\.md/);
  assert.match(uploadSection, /if-no-files-found:\s*(warn|ignore)/);
});

// ---------------------------------------------------------------------------------------------------
// T-39 phase diagnostics in failed Flake-hunt annotations (L-139).

const t39TimeoutReport = () => ({
  suites: [{
    specs: [{
      title: 'T-39: a verified candidate is applied',
      tests: [{ results: [{ status: 'timedOut', error: { message: 'Test timeout of 180000ms exceeded.' } }] }],
    }],
  }],
});

test('T-39 DIAGNOSTICS: timeout after several checkpoints publishes lastPhase, ordered intervals, and safe failure message', () => {
  const report = t39TimeoutReport();
  const summary = {
    schema: 'apex.t39.v1',
    resolved: { executable: '/usr/bin/chromium-secret-path' },
    lastPhase: 'applied screenshot',
    phases: [
      { phase: 'boot', at: '2026-12-11T10:00:00.000Z', detail: null },
      { phase: 'staged', at: '2026-12-11T10:00:00.450Z', detail: null },
      { phase: 'applied screenshot', at: '2026-12-11T10:00:02.650Z', detail: null },
    ],
    failures: [
      {
        phase: 'applied screenshot',
        message: 'locator.click: timeout waiting for candidate button',
        stack: 'Error: boom\n    at /home/runner/work/A.P.E.X/secret/stack.mjs:99:1',
      },
    ],
  };

  const line = formatHuntAnnotation({ attempt: 2, outcome: 'failure', data: report, t39Summary: summary });
  assert.ok(isSingleAnnotationLine(line));
  assert.match(line, /^::warning title=flake-hunt-attempt-2::/);
  assert.match(line, /T-39 diag: lastPhase=applied screenshot/);
  assert.match(line, /phases=\[boot -> staged\(\+450ms\) -> applied screenshot\(\+2\.2s\)\]/);
  assert.match(line, /failure=\[applied screenshot\] locator\.click: timeout waiting for candidate button/);
  assert.ok(!line.includes('/usr/bin/chromium-secret-path'), 'must not leak full executable paths');
  assert.ok(!line.includes('/home/runner/work/A.P.E.X/secret/stack.mjs'), 'must not leak stack traces');
});

test('T-39 DIAGNOSTICS: timeout before any checkpoint publishes lastPhase=none and phases=none', () => {
  const report = t39TimeoutReport();
  const partialSummary = { schema: 'apex.t39.v1', failures: [] };

  const line = formatHuntAnnotation({ attempt: 3, outcome: 'failure', data: report, t39Summary: partialSummary });
  assert.ok(isSingleAnnotationLine(line));
  assert.match(line, /^::warning title=flake-hunt-attempt-3::/);
  assert.match(line, /attempt 3 T-39 diag: lastPhase=none \| phases=none/);
});

test('T-39 DIAGNOSTICS: missing or malformed summary does not crash or mask the test outcome', () => {
  const report = t39TimeoutReport();

  assert.equal(t39DiagnosticBrief(null), null);
  assert.equal(t39DiagnosticBrief('not-an-object'), null);
  assert.equal(t39DiagnosticBrief(['array']), null);

  const lineMissing = formatHuntAnnotation({ attempt: 2, outcome: 'failure', data: report, t39Summary: null });
  assert.ok(isSingleAnnotationLine(lineMissing));
  assert.match(lineMissing, /^::warning title=flake-hunt-attempt-2::/);
  assert.match(lineMissing, /1 failed/);
  assert.ok(!lineMissing.includes('T-39 diag:'));

  // Exercise the real CLI entry point with a malformed T-39 summary file on disk.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't39-malformed-'));
  try {
    fs.writeFileSync(path.join(tmp, 'hunt-2.json'), JSON.stringify(report));
    const badPath = path.join(tmp, 't39-bad.json');
    fs.writeFileSync(badPath, '{not valid json');
    const out = execFileSync(process.execPath, [TOOL, 'hunt', '2', 'failure'], {
      env: { ...process.env, RUNNER_TEMP: tmp, T39_SUMMARY_PATH: badPath },
      encoding: 'utf8',
    }).trim();
    assert.ok(isSingleAnnotationLine(out));
    assert.match(out, /^::warning title=flake-hunt-attempt-2::/);
    assert.match(out, /1 failed/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T-39 DIAGNOSTICS: annotation escaping and size limits hold on adversarial summaries', () => {
  const report = t39TimeoutReport();
  const adversarial = {
    lastPhase: 'phase 100%\r\nnext line',
    phases: Array.from({ length: 40 }, (_, i) => ({
      phase: `checkpoint-${i}-` + 'x'.repeat(30),
      at: new Date(Date.UTC(2026, 11, 11, 10, 0, i)).toISOString(),
    })),
    failures: [{ phase: 'drift%20\ncheck', message: 'msg '.repeat(200) }],
  };

  const brief = t39DiagnosticBrief(adversarial);
  assert.ok(brief.length <= T39_DIAG_CAP, `expected brief <= ${T39_DIAG_CAP}, got ${brief.length}`);

  const line = formatHuntAnnotation({ attempt: 4, outcome: 'failure', data: report, t39Summary: adversarial });
  assert.ok(isSingleAnnotationLine(line));
  assert.ok(line.includes('100%25'), 'percent signs in T-39 diag must be escaped');
  assert.ok(line.length < 65_535, `annotation must stay within GitHub 65,535-char cap, got ${line.length}`);
});

test('T-39 DIAGNOSTICS: green attempts retain the exact existing notice output even when T-39 summary exists', () => {
  const report = passingReport('T-39: a verified candidate is applied');
  const summary = {
    lastPhase: 'complete',
    phases: [{ phase: 'boot', at: '2026-12-11T10:00:00.000Z' }],
    failures: [],
  };

  const withSummary = formatHuntAnnotation({ attempt: 1, outcome: 'success', data: report, t39Summary: summary });
  const withoutSummary = formatHuntAnnotation({ attempt: 1, outcome: 'success', data: report, t39Summary: null });
  assert.equal(withSummary, withoutSummary);
  assert.equal(withSummary, '::notice title=flake-hunt-attempt-1::attempt 1: success - 1 test(s), 0 failed, 0 skipped');

  // Exercise the real CLI entry point on a green attempt with a T-39 summary file present.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't39-green-'));
  try {
    fs.writeFileSync(path.join(tmp, 'hunt-1.json'), JSON.stringify(report));
    const okPath = path.join(tmp, 't39-ok.json');
    fs.writeFileSync(okPath, JSON.stringify(summary));
    const out = execFileSync(process.execPath, [TOOL, 'hunt', '1', 'success'], {
      env: { ...process.env, RUNNER_TEMP: tmp, T39_SUMMARY_PATH: okPath },
      encoding: 'utf8',
    }).trim();
    assert.equal(out, '::notice title=flake-hunt-attempt-1::attempt 1: success - 1 test(s), 0 failed, 0 skipped');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
