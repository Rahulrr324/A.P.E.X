// T-38 FAILURE REPORTING — the flake-hunt and flake-table annotation formatter.
//
// WHY THIS EXISTS, AND WHY IT IS A MODULE.
//
// Run 49217164829 failed one T-38 `toHaveText` assertion and the annotation could not say which one. A
// GitHub workflow-command annotation is SINGLE-LINE: the runner drops everything after the first newline.
// Playwright's assertion message is multi-line (`expect(locator).toHaveText(expected) failed`, blank line,
// `Locator:`, `Expected:`, `Received:`, `Timeout:`, `Call log:`), so `error[:300]` published the header and
// nothing that identifies the failure. L-135 fixed the formatter.
//
// A formatter that only runs inside a workflow is a formatter nothing tests. The workflow now calls this
// file (`node tools/flake-report.mjs hunt …` and `node tools/flake-report.mjs table`) so the SAME code the
// runner executes is the code the unit tests drive with synthetic Playwright-shaped inputs. There is no
// second implementation to drift from the one in CI.
//
// USAGE
//   node tools/flake-report.mjs hunt <attempt> <outcome>
//       Reads `$RUNNER_TEMP/hunt-<attempt>.json`, prints ONE `::notice|warning title=flake-hunt-attempt-N::`
//       annotation line on stdout. Exit 0 always — a reporting step must not turn a red test into two red
//       steps, and must not hide one either.
//   node tools/flake-report.mjs table
//       Reads `$RUNNER_TEMP/hunt/**/hunt-*.json`, prints ONE `::notice|warning title=flake-table::` line,
//       writes `$RUNNER_TEMP/flake-table.txt`, and appends the markdown copy to `$GITHUB_STEP_SUMMARY`.
//
// The command helpers below are also exported so tests can call them directly instead of spawning.

import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------------------------------------------
// GitHub workflow-command escaping.
//
// A workflow command is `::<command> key=value[,key=value]::<message>`. The message travels inside the
// command DATA, where `%` starts a percent-escape and a newline ENDS the command. GitHub's runner prints
// the rest of the line as plain text, so an unescaped newline is the exact bug this file exists to fix.
// The escapes are documented for `::error` and friends and behave the same for `::notice`/`::warning`:
//   %  -> %25      (must be first, or it would re-escape the escapes)
//   \r -> %0D
//   \n -> %0A
// `one_line()` collapses whitespace first, so after it there is no newline to escape — but a synthetic
// or malformed message can still carry a control character, and escaping is cheap insurance.
export function escapeCommandData(text) {
  return String(text ?? '')
    .replace(/%/g, '%25')
    .replace(/\r/g, '%0D')
    .replace(/\n/g, '%0A');
}

export function oneLine(text) {
  return String(text ?? '').split(/\s+/).filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------------------------------
// Detail caps. 1100 characters per failure, 15 detailed failures per attempt. 15 x 1100 plus the header
// lines stays far inside GitHub's 65,535-character annotation limit, and the remainder is counted in
// the annotation rather than silently dropped.
export const DETAIL_CAP = 1100;
export const DETAIL_LIMIT = 15;
export const T39_DIAG_CAP = 600;
export const T39_FAILURE_MSG_CAP = 200;

function formatElapsedMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `+${Math.round(ms)}ms`;
  return `+${(ms / 1000).toFixed(1)}s`;
}

// Bounded, single-line T-39 phase diagnostic for failed Flake-hunt attempts.
// Extracts only safe fields: `lastPhase`, ordered phase names with derivable elapsed intervals,
// and the failure phase/message if present. Never includes full paths, file contents, or stack data.
export function t39DiagnosticBrief(summary) {
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) return null;
  const lastPhase = typeof summary.lastPhase === 'string' && oneLine(summary.lastPhase)
    ? oneLine(summary.lastPhase).slice(0, 80)
    : 'none';

  const phaseParts = [];
  if (Array.isArray(summary.phases)) {
    let prevMs = null;
    for (const entry of summary.phases) {
      if (!entry || typeof entry !== 'object') continue;
      const name = typeof entry.phase === 'string' ? oneLine(entry.phase).slice(0, 60) : '';
      if (!name) continue;
      const ts = typeof entry.at === 'string' ? Date.parse(entry.at) : NaN;
      let label = name;
      if (Number.isFinite(ts)) {
        if (prevMs !== null) {
          const delta = formatElapsedMs(ts - prevMs);
          if (delta) label = `${name}(${delta})`;
        }
        prevMs = ts;
      }
      phaseParts.push(label);
    }
  }
  const phasesText = phaseParts.length ? `[${phaseParts.join(' -> ')}]` : 'none';

  const parts = [`T-39 diag: lastPhase=${lastPhase}`, `phases=${phasesText}`];

  if (Array.isArray(summary.failures) && summary.failures.length > 0) {
    const lastFailure = summary.failures[summary.failures.length - 1];
    if (lastFailure && typeof lastFailure === 'object') {
      const fPhase = typeof lastFailure.phase === 'string' && oneLine(lastFailure.phase)
        ? oneLine(lastFailure.phase).slice(0, 80)
        : null;
      const fMsg = typeof lastFailure.message === 'string' && oneLine(lastFailure.message)
        ? oneLine(lastFailure.message).slice(0, T39_FAILURE_MSG_CAP)
        : null;
      if (fPhase && fMsg) parts.push(`failure=[${fPhase}] ${fMsg}`);
      else if (fMsg) parts.push(`failure=${fMsg}`);
      else if (fPhase) parts.push(`failure=[${fPhase}]`);
    }
  }

  return parts.join(' | ').slice(0, T39_DIAG_CAP);
}

// The Playwright JSON reporter serialises a failure as `results[-1].error` and `results[-1].errors[]`.
// The reporter's `formatError` keeps the message (with the label prepended by ExpectError as
// `Error: <label>\n\n<matcher output>`) and, when it has a stack, folds the first non-node_modules frame
// into `error.stack`. Both shapes are accepted; `error` may also be a bare string in older hand-made
// summaries, which must not crash the step.
export function failureBrief(error) {
  if (!error || typeof error !== 'object') return oneLine(error).slice(0, DETAIL_CAP) || '(no message)';
  const message = String(error.message ?? '');
  const stack = String(error.stack ?? '');
  // The labelled assertion leads the message as `Error: <label>`. Playwright puts a blank line between
  // the label and the matcher block; oneLine() would flatten that, so split on the first newline first.
  const lines = message.split('\n');
  const head = oneLine(lines[0]);
  let rest = oneLine(lines.slice(1).join(' '));
  if (head && rest.startsWith(head)) rest = rest.slice(head.length).trim();

  // The first non-node_modules `at …` frame names the failing line. The stack begins with the same
  // `Error: <label>` line; skip it.
  let frame = '';
  for (const raw of stack.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('at ') && !line.includes('node_modules')) {
      frame = oneLine(line);
      break;
    }
  }
  let body = rest ? `${head} | ${rest}` : head;
  if (frame) body += ` | ${frame}`;
  return body.slice(0, DETAIL_CAP) || '(no message)';
}

// ---------------------------------------------------------------------------------------------------
// Flake-hunt attempt annotation.
//
// `data` is the parsed Playwright JSON report (or null when no report was written).
// Returns the list of summary lines — the caller joins them with ` ~ ` and prefixes the command.
export function huntLines({ attempt, outcome, data, t39Summary = null }) {
  const lines = [];
  const isFailure = outcome !== 'success';
  if (!data) {
    lines.push(`attempt ${attempt}: ${outcome} - no JSON report was written`);
    if (isFailure) {
      const diag = t39DiagnosticBrief(t39Summary);
      if (diag) lines.push(`attempt ${attempt} ${diag}`);
    }
    return { lines, level: isFailure ? 'warning' : 'notice' };
  }
  function* walk(suite) {
    for (const spec of suite.specs ?? []) yield spec;
    for (const child of suite.suites ?? []) yield* walk(child);
  }
  let total = 0;
  let skipped = 0;
  const failed = [];
  for (const suite of data.suites ?? []) {
    for (const spec of walk(suite)) {
      for (const test of spec.tests ?? []) {
        const results = test.results ?? [];
        if (!results.length) continue;
        total += 1;
        const final = results[results.length - 1];
        if (final.status === 'skipped') {
          skipped += 1;
        } else if (final.status !== 'passed') {
          failed.push(`${spec.title ?? '?'} => ${failureBrief(final.error ?? {})}`);
        }
      }
    }
  }
  lines.push(`attempt ${attempt}: ${outcome} - ${total} test(s), ${failed.length} failed, ${skipped} skipped`);
  for (const entry of failed.slice(0, DETAIL_LIMIT)) {
    lines.push(`attempt ${attempt} FAILED: ${entry}`);
  }
  if (failed.length > DETAIL_LIMIT) {
    lines.push(`attempt ${attempt} FAILED: ... and ${failed.length - DETAIL_LIMIT} more failed test(s), detail omitted (see the attempt artifact)`);
  }
  if (isFailure || failed.length > 0) {
    const diag = t39DiagnosticBrief(t39Summary);
    if (diag) lines.push(`attempt ${attempt} ${diag}`);
  }
  const level = isFailure ? 'warning' : 'notice';
  return { lines, level };
}

export function formatHuntAnnotation({ attempt, outcome, data, t39Summary = null }) {
  const { lines, level } = huntLines({ attempt, outcome, data, t39Summary });
  return `::${level} title=flake-hunt-attempt-${attempt}::${escapeCommandData(lines.join(' ~ '))}`;
}

// ---------------------------------------------------------------------------------------------------
// Flake table.
//
// `reports` is an array of `{ attempt, data }` — one per collected hunt JSON. Returns the lines, the
// level, and nothing else; the caller decides how to print and write them.
export function tableLines({ reports }) {
  const lines = [];
  const attemptsSeen = reports.map((r) => r.attempt);
  lines.push(`attempts collected: ${attemptsSeen.length} (${attemptsSeen.join(', ') || 'none'})`);
  const outcomes = new Map(); // title -> [{ attempt, status, message }]
  for (const { attempt, data } of reports) {
    function* walk(suite) {
      for (const spec of suite.specs ?? []) yield spec;
      for (const child of suite.suites ?? []) yield* walk(child);
    }
    for (const suite of data.suites ?? []) {
      for (const spec of walk(suite)) {
        for (const test of spec.tests ?? []) {
          const results = test.results ?? [];
          if (!results.length) continue;
          const final = results[results.length - 1];
          const err = final.error;
          const message = (err && typeof err === 'object' ? err.message : err) ?? '';
          if (!outcomes.has(spec.title ?? '?')) outcomes.set(spec.title ?? '?', []);
          outcomes.get(spec.title ?? '?').push({ attempt, status: final.status, message: String(message ?? '') });
        }
      }
    }
  }
  if (!outcomes.size) {
    lines.push('NO TABLE: no JSON report was collected, so no variance was measured');
    return { lines, level: 'notice' };
  }
  const flaky = [];
  const alwaysFailed = [];
  const alwaysPassed = [];
  for (const [title, records] of [...outcomes.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const statuses = new Set(records.map((r) => r.status));
    if (statuses.size > 1 && !statuses.has('skipped')) flaky.push([title, records]);
    else if (statuses.size === 1 && statuses.has('failed')) alwaysFailed.push(title);
    else if (statuses.size === 1 && statuses.has('passed')) alwaysPassed.push(title);
  }
  lines.push(`${outcomes.size} distinct test(s): ${flaky.length} flaky, ${alwaysFailed.length} always failing, ${alwaysPassed.length} always passing`);
  for (const [title, records] of flaky) {
    // The message is collapsed to one line and clipped to 160 characters: the table is a summary, the
    // attempt annotation carries the full 1100.
    const detail = records
      .map((r) => `#${r.attempt}=${r.status}` + (r.status !== 'passed' && r.message ? ` [${oneLine(r.message).slice(0, 160)}]` : ''))
      .join('; ');
    lines.push(`FLAKY: ${title} ~~ ${detail}`);
  }
  for (const title of alwaysFailed) lines.push(`ALWAYS FAILING: ${title}`);
  // Deterministic failures are NOT flakes and must not be averaged into a rate. A test that failed 5/5
  // is a real defect; calling it flaky would excuse it.
  if (alwaysFailed.length) {
    lines.push('the always-failing tests above are DEFECTS, not flakes - they are excluded from the rate');
  }
  const level = lines.some((l) => l.startsWith('FLAKY') || l.startsWith('ALWAYS')) ? 'warning' : 'notice';
  return { lines, level };
}

export function formatTableAnnotation({ reports }) {
  const { lines, level } = tableLines({ reports });
  return `::${level} title=flake-table::${escapeCommandData(lines.join(' ~ '))}`;
}

// ---------------------------------------------------------------------------------------------------
// CLI entry point — the workflow calls this. The functions above stay exported for the tests.
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function collectReports(tempDir) {
  const root = path.join(tempDir, 'hunt');
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/^hunt-.*\.json$/.test(entry.name)) found.push(full);
    }
  };
  walk(root);
  found.sort();
  return found.map((file) => ({
    attempt: path.basename(file).replace('hunt-', '').replace('.json', ''),
    data: readJson(file),
  })).filter((r) => r.data !== null);
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isCli) {
  const [, , mode, attemptArg, outcomeArg] = process.argv;
  const temp = process.env.RUNNER_TEMP || '/tmp';
  if (mode === 'hunt') {
    const attempt = attemptArg ?? '1';
    const outcome = outcomeArg ?? 'unknown';
    const data = readJson(path.join(temp, `hunt-${attempt}.json`));
    const t39Path = process.env.T39_SUMMARY_PATH
      || path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'reports', 't39-workshop-apply-rollback.json');
    const t39Summary = readJson(t39Path);
    console.log(formatHuntAnnotation({ attempt, outcome, data, t39Summary }));
    process.exit(0);
  } else if (mode === 'table') {
    const reports = collectReports(temp);
    const { lines } = tableLines({ reports });
    console.log(formatTableAnnotation({ reports }));
    fs.writeFileSync(path.join(temp, 'flake-table.txt'), `${lines.join('\n')}\n`);
    const summaryPath = process.env.GITHUB_STEP_SUMMARY || '/dev/null';
    fs.appendFileSync(summaryPath, `## Flake table (5 identical runs)\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`);
    process.exit(0);
  } else {
    console.error('usage: flake-report.mjs <hunt <attempt> <outcome> | table>');
    process.exit(2);
  }
}
