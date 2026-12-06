// A0.3 (2026-12-01): the measurements file, GENERATED FROM THE RUN.
//
// The hand-typed reports/stage-a-measurements.txt was the thing this replaces. A number typed by hand is
// a claim about a run, not a fact about one, and the previous pass in this repository already published a
// fabricated figure (76/73/51 interactive controls, corrected to 22/21/21). Generating the file from the
// measured summary removes that failure mode structurally: if the walk did not measure it, the line says
// so, and no one can type a better number than the run produced.
//
// Every line carries: name | viewport | mode | value | threshold | PASS/FAIL | selector
// The header carries the three things the charter asks for: head hash, CI run id (or "local"), timestamp.
//
// `n/a` is used ONLY where a measurement genuinely does not apply, and it is never used to mean "not
// measured" - an unmeasured gate is a FAIL, because a missing measurement must not read as a pass.

/**
 * The rows this file can emit, in the order they are written. `read` pulls a value out of one viewport
 * row from the t46 summary; returning `undefined` means "the walk did not measure this", which becomes a
 * FAIL with an explicit reason rather than a skip.
 */
// `path` was never imported here. The shadowing parameter made it resolve to the caller's argument, so
// the missing import was invisible until the parameter was renamed - and then the walk recorded the
// failure as "path is not defined", a fact about the writer that looked like a fact about the run.
import path from 'node:path';

/**
 * The scene's own rows. Emitted when the run says it is a scene run, so the deck's rows are not asked to
 * read fields the scene does not produce - which printed eleven "not measured / FAIL" lines for gates the
 * scene had in fact measured. Each row names the field it reads and the selector it came from.
 */
const SCENE_ROWS = [
  {
    name: 'scene_core_inside_8px',
    threshold: 'inside viewport with an 8px margin',
    selector: '#core-stage box',
    read: (row) => {
      const v = row.coreVerdict;
      if (!v) return undefined;
      const c = v.containment;
      if (!c) return undefined;
      return { value: c.inside === true ? 'inside' : 'outside', ok: c.ok === true, detail: `box ${v.diameter}px` };
    },
  },
  {
    name: 'scene_core_overlap_points',
    threshold: '9/9 points hit the Core',
    selector: 'document.elementFromPoint 3x3',
    read: (row) => {
      const c = row.coreVerdict?.containment;
      if (!c) return undefined;
      return { value: `${c.pointsHit}/${c.pointsExpected}`, ok: c.pointsHit === c.pointsExpected };
    },
  },
  {
    name: 'scene_core_card_free',
    threshold: 'no border, shadow or fill on any ancestor below body',
    selector: '#core-stage ancestor chain',
    read: (row) => {
      const c = row.coreVerdict?.cardFree;
      if (!c) return undefined;
      return { value: c.checked, ok: c.ok, detail: (c.offenders ?? []).join('; ') };
    },
  },
  {
    name: 'scene_core_area_ratio',
    threshold: '>=1.0 against the largest other box',
    selector: '#core-stage vs largest other',
    read: (row) => {
      const v = row.coreVerdict;
      if (!v || v.areaRatio === null || v.areaRatio === undefined) return undefined;
      const ok = v.areaRatio >= 1;
      return { value: v.areaRatio, ok, detail: `vs ${v.largestOther?.label ?? '?'}` };
    },
  },
  {
    name: 'scene_header_height_px',
    threshold: '<=48 desktop / <=44 phone',
    selector: '#scene-header',
    read: (row) => {
      const v = row.headerVerdict;
      if (!v) return undefined;
      return { value: v.height, ok: v.ok, detail: `max ${v.max}px, ${v.rows} row(s)` };
    },
  },
  {
    name: 'scene_document_clamp',
    threshold: 'body and html overflow-y must not be hidden or clip',
    selector: 'body, documentElement',
    read: (row) => {
      const v = row.documentVerdict;
      if (!v) return undefined;
      const hidden = ['hidden', 'clip'].includes(String(v.bodyOverflowY)) || ['hidden', 'clip'].includes(String(v.htmlOverflowY));
      return { value: `body=${v.bodyOverflowY} html=${v.htmlOverflowY}`, ok: !hidden };
    },
  },
  {
    name: 'scene_document_fit',
    threshold: 'does not scroll, nothing clipped',
    selector: 'documentElement',
    read: (row) => {
      const v = row.documentVerdict;
      if (!v) return undefined;
      return { value: v.clippedInside, ok: v.ok, detail: 'clipped element count' };
    },
  },
  {
    name: 'scene_interactive_visible',
    threshold: '<=15 total, <=12 in the nav rail',
    selector: 'button,select,input,textarea,a[href],summary,details (visible per F-03)',
    read: (row) => {
      const v = row.interactiveVerdict;
      if (!v) return undefined;
      return { value: `${v.count} total / ${v.railCount} rail`, ok: v.ok, detail: `caps ${v.max} / ${v.railMax}` };
    },
  },
  {
    name: 'scene_panel_reachability',
    threshold: 'every overflowing panel has its own working scroller',
    selector: '.module-body',
    read: (row) => {
      const v = row.scenePanels;
      if (!v) return undefined;
      // `evaluatePanels` returns { ok, panels: <count>, failed: [...], verdicts: [...] } - `panels` is a
      // NUMBER, not the list, and there is no `failures` key. Reading `v.panels.length` gave `undefined`,
      // which the writer renders as "not measured" - the one thing a gate row must never say when the
      // gate did in fact run. Checked against the real return shape rather than assumed.
      return { value: v.panels, ok: v.ok, detail: (v.failed ?? []).join('; ') };
    },
  },
  {
    name: 'scene_horizontal_overflow_px',
    threshold: '0',
    selector: 'documentElement',
    read: (row) => {
      const v = row.sceneHorizontal;
      if (!v) return undefined;
      return { value: v.overflowPx, ok: v.ok, detail: (v.failing ?? []).map((n) => `${n.tag}${n.id ? '#' + n.id : ''}`).join(',') };
    },
  },
  {
    name: 'scene_ring_layers',
    threshold: '>=5',
    selector: '.ring-layer',
    read: (row) => {
      const v = row.sceneAnimation;
      if (!v) return undefined;
      return { value: v.ringLayers, ok: v.ringLayers >= 5 };
    },
  },
  {
    name: 'scene_ticks',
    threshold: '>=60 at distinct angles',
    selector: '.tick',
    read: (row) => {
      const v = row.sceneAnimation;
      if (!v) return undefined;
      return { value: v.ticks, ok: v.ticks >= 60 };
    },
  },
  {
    name: 'scene_progress_blocks',
    threshold: '>=20',
    selector: '.pblock',
    read: (row) => {
      const v = row.sceneAnimation;
      if (!v) return undefined;
      return { value: v.blocks, ok: v.blocks >= 20 };
    },
  },
  {
    name: 'scene_fps',
    // STAGE A TIGHTENING (item 5): the label is part of the VALUE, not a comment beside it.
    //
    // A bare "59" in a measurements file reads as a fact about the product. It is a fact about a
    // headless Chromium on a CI runner using a software renderer. Until the same number is produced on
    // the owner's hardware it is labelled in the cell, so it cannot be quoted without the caveat.
    threshold: '>=40 (measured by the page\'s own loop) - CI-only (software renderer)',
    selector: 'window.__apexFps',
    read: (row) => {
      const v = row.sceneAnimation;
      if (!v) return undefined;
      // An unmeasured fps is a FAIL, not a skip: the charter's rule is that a gate with no value does not pass.
      const fps = v.fps;
      const measured = typeof fps === 'number' && Number.isFinite(fps);
      return {
        value: measured ? `${fps} fps [CI-only (software renderer)]` : 'not measured',
        ok: measured && fps >= 40,
      };
    },
  },
  {
    // STAGE A TIGHTENING (item 1): the boot duration, MEASURED, in the file.
    name: 'scene_boot_elapsed_ms',
    threshold: '<=4000ms (measured by the page from performance.now() at boot start and end)',
    selector: 'window.__apexScene.boot().elapsedMs / [data-boot-ms]',
    read: (row) => {
      const v = row.boot;
      if (!v) return undefined;
      const ms = v.elapsedMs;
      const measured = typeof ms === 'number' && Number.isFinite(ms);
      if (!measured) return { value: 'not measured', ok: false };
      return {
        value: `${ms} ms (clock ${v.clock ?? '?'}, budget ${v.budgetMs ?? '?'})`,
        ok: ms <= (v.budgetMs ?? 4000),
      };
    },
  },
  {
    // STAGE A TIGHTENING (item 3): the interactive SELECTOR LIST, published rather than summarised.
    //
    // "5 interactive elements" is not checkable, and the owner asked whether an expected control is
    // missing from the count. The way to answer that is to print the list - every element that was
    // counted, by selector - so the answer is in the file instead of in someone's confidence.
    name: 'scene_interactive_selectors',
    threshold: 'every counted interactive is listed by selector',
    selector: 'button,select,input,textarea,a[href],summary,details (visible per F-03)',
    read: (row) => {
      const v = row.interactiveVerdict;
      if (!v) return undefined;
      const counted = Array.isArray(v.counted) ? v.counted : null;
      if (!counted) return { value: 'selector list not published', ok: false };
      const label = (entry) => {
        const tag = entry.tag ?? '?';
        const cls = typeof entry.className === 'string' && entry.className ? `.${entry.className.trim().split(/\s+/)[0]}` : '';
        return `${tag}${entry.id ? `#${entry.id}` : ''}${cls}`;
      };
      const list = counted.map(label);
      // The EXCLUSIONS are published beside the inclusions. A count is only auditable if a reader can
      // see what was focusable and deliberately left out, and why.
      const excluded = Array.isArray(v.excluded) ? v.excluded : [];
      const excludedTxt = excluded.length
        ? ` | excluded: ${excluded.map((entry) => `${label(entry)} (${entry.reason})`).join(', ')}`
        : '';
      return {
        value: `${list.length}: ${list.join(', ')}${excludedTxt}`,
        ok: list.length === v.count,
      };
    },
  },
  {
    // STAGE A6: the golden. It is reported as geometry, and the pixel figures are reported as unmeasured
    // rather than omitted - an absent pixel line would let a reader assume it passed.
    name: 'scene_golden_geometry',
    threshold: 'geometry matches the frozen-clock, seeded snapshot within the stated tolerance',
    selector: 'SVG ring transforms vs src/ui/goldens.js',
    read: (row) => {
      const v = row.sceneGolden;
      if (!v) return undefined;
      return {
        value: `${v.ringsCompared ?? 0} ring(s), seed ${v.seed}`,
        ok: v.ok === true,
        detail: v.ok ? `${v.kind}; pixel comparison ${v.pixelComparison}` : (v.differences ?? []).join('; '),
      };
    },
  },
  {
    // STAGE A-REV item 3. Published, not gated: no threshold was invented for it. The fraction is the
    // union of the content boxes against the viewport, and the parts are listed so a reader can see which
    // box contributed. The reviewer judges the number.
    name: 'scene_content_coverage',
    threshold: 'published for review - no invented threshold',
    selector: 'union(header, core, modules with rows, command) / viewport',
    read: (row) => {
      const v = row.coverage;
      if (!v) return undefined;
      const parts = (v.parts || []).map((part) => `${part.name}:${part.area}`).join(' ');
      // BEFORE and AFTER, both measured on the same page in the same load. `before` is the a6c69f1
      // configuration (every module box drawn, no beams) re-measured rather than remembered.
      const before = Number.isFinite(v.before) ? `${(v.before * 100).toFixed(1)}%` : 'not measured';
      return {
        value: `after ${(v.fraction * 100).toFixed(1)}% / before ${before} of ${v.viewport.w}x${v.viewport.h}`,
        ok: v.fraction > 0 && Number.isFinite(v.before),
        detail: `after parts: ${parts} | before: ${v.beforeLabel || 'n/a'}`,
      };
    },
  },
  {
    // STAGE A-REV item 3. The endpoint must be within 20px of the module's bbox edge - the charter's
    // number, not one I chose. A beam drawn to a guessed point fails it.
    name: 'scene_beam_endpoints_within_20px',
    threshold: '<=20px from the module bbox edge',
    selector: '.beam[data-beam]',
    read: (row) => {
      const beams = row.beams;
      if (!Array.isArray(beams)) return undefined;
      if (beams.length === 0) return { value: 'no beams drawn', ok: false };
      const worst = beams.reduce((max, beam) => Math.max(max, beam.distanceToBoxPx), 0);
      const offenders = beams.filter((beam) => beam.distanceToBoxPx > 20);
      return {
        value: `${beams.length} beam(s), worst ${worst.toFixed(1)}px`,
        ok: offenders.length === 0,
        detail: offenders.map((beam) => `${beam.module}:${beam.distanceToBoxPx}px`).join(', '),
      };
    },
  },
  {
    // STAGE A-REV item 2. A collapsed module must be neither visible nor interactive.
    name: 'scene_module_visibility',
    threshold: 'a module with no rows is hidden and 0x0',
    selector: '.module',
    read: (row) => {
      const list = row.moduleVisibility;
      if (!Array.isArray(list)) return undefined;
      const visible = list.filter((module) => !module.hidden);
      const emptyButShown = visible.filter((module) => module.rows === 0 && module.box.h > 0);
      return {
        value: `${visible.length}/${list.length} shown: ${visible.map((module) => `${module.id.replace('module-', '')}(${module.rows})`).join(', ')}`,
        ok: emptyButShown.length === 0,
        detail: emptyButShown.map((module) => `${module.id} has no rows but is ${module.box.w}x${module.box.h}`).join(', '),
      };
    },
  },
  {
    // STAGE A-REV item 6. Per-identity STRUCTURAL values, published so the reviewer can compare them
    // without re-deriving anything.
    name: 'scene_identity_structure',
    threshold: '>=2 structural fields differ per pair; palette differs for all',
    selector: 'rendered ring/tick/block counts',
    read: (row) => {
      const v = row.identityStructure;
      if (!v) return undefined;
      return {
        value: `${v.pairsChecked} pair(s) checked, min differing fields ${v.minDiffering}`,
        ok: v.ok === true,
        detail: v.detail,
      };
    },
  },
  {
    name: 'scene_state_word',
    threshold: 'one of the seven',
    selector: '#core-word',
    read: (row) => {
      const word = row.sceneStateWord;
      if (word === undefined) return undefined;
      const SEVEN = ['INITIALIZING', 'LOCKDOWN', 'DEGRADED', 'EXECUTING', 'THINKING', 'AWAITING APPROVAL', 'IDLE'];
      return { value: word, ok: SEVEN.includes(word) };
    },
  },
];

const ROWS = [
  {
    name: 'interactive_visible',
    threshold: '<=15',
    rows: true,
    selector: 'button,select,input,textarea,a,summary,details (visible per F-03)',
    read: (row) => {
      const verdict = row.interactiveVerdict;
      if (!verdict) return undefined;
      return { value: verdict.count, ok: verdict.ok, detail: `over by ${verdict.over}` };
    },
  },
  {
    name: 'core_diameter_px',
    threshold: 'min(52vh,38vw) +-12%',
    rows: true,
    selector: '#core-reticle',
    read: (row) => {
      const v = row.coreVerdict;
      if (!v) return undefined;
      return { value: v.diameter, ok: v.ok, detail: `expected ${v.expected}` };
    },
  },
  {
    name: 'core_diameter_ratio',
    threshold: 'recorded',
    rows: true,
    selector: '#core-reticle',
    read: (row) => {
      const v = row.coreVerdict;
      if (!v || v.diameterRatio === null) return undefined;
      return { value: v.diameterRatio, ok: true, detail: 'ratio of painted diameter to min(52vh,38vw)' };
    },
  },
  {
    name: 'core_area_ratio',
    threshold: '>=1.0',
    rows: true,
    selector: '#core-reticle vs largest other',
    read: (row) => {
      const v = row.coreVerdict;
      if (!v || v.areaRatio === null) return undefined;
      return { value: v.areaRatio, ok: v.areaRatio >= 1, detail: `vs ${v.largestOther?.label ?? 'none'}` };
    },
  },
  {
    name: 'core_containment_8px',
    threshold: 'inside viewport - 8px',
    rows: true,
    selector: '#core-reticle box',
    read: (row) => {
      const c = row.coreAnatomyVerdict;
      if (!c) return undefined;
      return { value: c.inside ? 'inside' : 'outside', ok: c.ok === true, detail: c.failures?.join('; ') ?? '' };
    },
  },
  {
    name: 'core_overlap_points',
    threshold: '9/9 hit the Core',
    rows: true,
    selector: 'elementFromPoint 3x3',
    read: (row) => {
      const c = row.coreAnatomyVerdict;
      if (!c) return undefined;
      return { value: `${c.pointsHit}/${c.pointsExpected}`, ok: c.pointsHit === c.pointsExpected, detail: '' };
    },
  },
  {
    name: 'core_card_free',
    threshold: 'no border/shadow/background ancestor',
    rows: true,
    selector: 'ancestor chain to scene root',
    read: (row) => {
      const c = row.coreCardVerdict;
      if (!c) return undefined;
      return { value: c.ok ? 'card-free' : `${c.offenders.length} offender(s)`, ok: c.ok, detail: c.offenders?.join('; ') ?? '' };
    },
  },
  {
    name: 'header_height_px',
    threshold: '<=48 desktop / <=44 phone',
    rows: true,
    selector: '.topbar',
    read: (row) => ({ value: row.header?.height ?? undefined, ok: row.headerHeightOk ?? undefined, detail: `rows ${row.header?.rows}` }),
  },
  {
    name: 'clipped_visible_elements',
    threshold: '0',
    rows: true,
    selector: '.deck .panel *',
    read: (row) => {
      const v = row.documentVerdict;
      if (!v) return undefined;
      return { value: v.clippedInside, ok: v.clippedInside === 0, detail: v.failures?.join('; ') ?? '' };
    },
  },
  {
    name: 'body_clamped',
    threshold: 'false',
    rows: true,
    selector: 'body',
    read: (row) => {
      const v = row.documentVerdict;
      if (!v) return undefined;
      return { value: v.bodyClamped, ok: v.bodyClamped === false, detail: 'overflow:hidden on body hides overflow' };
    },
  },
  {
    name: 'document_scrolls',
    threshold: 'false',
    rows: true,
    selector: 'documentElement',
    read: (row) => {
      const v = row.documentVerdict;
      if (!v) return undefined;
      return { value: v.scrolls, ok: v.scrolls === false, detail: '' };
    },
  },
  {
    name: 'horizontal_overflow_px',
    threshold: '0',
    rows: true,
    selector: 'documentElement',
    read: (row) => {
      if (row.horizontalOverflowPx === undefined) return undefined;
      return { value: row.horizontalOverflowPx, ok: row.horizontalOverflowPx === 0, detail: '' };
    },
  },
  {
    name: 'contrast_minimum',
    threshold: '>=4.5',
    rows: true,
    selector: 'worst sampled run',
    read: (row) => {
      const c = row.contrast;
      if (!c || c.minimum === null || c.minimum === undefined) return undefined;
      return { value: c.minimum, ok: c.minimum >= 4.5, detail: `at ${c.worst?.selector ?? '?'}` };
    },
  },
  {
    name: 'panel_reachability_failures',
    threshold: '0',
    rows: true,
    selector: '.deck .panel, .deck .rail',
    read: (row) => {
      if (row.panelsFailed === undefined) return undefined;
      return { value: row.panelsFailed, ok: row.panelsFailed === 0, detail: '' };
    },
  },
  {
    name: 'console_errors',
    threshold: '0',
    all: true,
    selector: 'page console',
    read: (run) => ({ value: (run.consoleErrors ?? []).length, ok: (run.consoleErrors ?? []).length === 0, detail: '' }),
  },
  {
    name: 'page_errors',
    threshold: '0',
    all: true,
    selector: 'pageerror',
    read: (run) => ({ value: (run.pageErrors ?? []).length, ok: (run.pageErrors ?? []).length === 0, detail: '' }),
  },
  {
    name: 'failed_requests',
    threshold: '0',
    all: true,
    selector: 'requestfailed',
    read: (run) => ({ value: (run.failedRequests ?? []).length, ok: (run.failedRequests ?? []).length === 0, detail: '' }),
  },
  {
    name: 'gates_passed',
    threshold: 'all judged gates',
    all: true,
    selector: 'summary.gatesJudged',
    read: (run) => {
      const judged = run.gatesJudged ?? [];
      if (judged.length === 0) return undefined;
      const failed = judged.filter((entry) => !entry.ok).length;
      return { value: `${judged.length - failed}/${judged.length}`, ok: failed === 0, detail: '' };
    },
  },
];

function cell(value) {
  if (value === null || value === undefined) return '?';
  if (typeof value === 'number') return Number.isFinite(value) ? String(Math.round(value * 1000) / 1000) : '?';
  return String(value).replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 160);
}

function verdictOf(ok) {
  if (ok === true) return 'PASS';
  if (ok === false) return 'FAIL';
  return 'FAIL';
}

/**
 * Build the file text. Pure: takes the run summary and a provenance object, returns a string. The test
 * suite calls it with fixture summaries to prove an unmeasured gate emits FAIL.
 */
export function renderMeasurements(run, { head = 'unknown', runId = 'local', timestamp = new Date().toISOString(), stage = 'A' } = {}) {
  const lines = [];
  lines.push(`# STAGE ${stage} — MEASUREMENTS (generated from the run, never hand-typed)`);
  lines.push(`# head ${head}`);
  lines.push(`# ci_run ${runId}`);
  lines.push(`# timestamp ${timestamp}`);
  lines.push('# generator src: tests/e2e/measurements.mjs — any hand edit to this file is a violation');
  lines.push('# format: name | viewport | mode | value | threshold | PASS/FAIL | selector');
  lines.push('# a missing measurement is a FAIL, not a skip');
  lines.push('');

  const viewports = run.viewports ?? [];
  // The scene emits its own rows. Deciding by the STAGE marker rather than by a flag means the file
  // always describes the walk that produced it, and a walk cannot forget to switch its own row set.
  const rowSet = /scene/i.test(String(stage)) ? SCENE_ROWS : ROWS;
  const anyMeasured = viewports.length > 0;

  for (const spec of rowSet) {
    if (spec.all) {
      const read = spec.read(run);
      if (read === undefined) {
        lines.push(`${spec.name} | all | all | not measured | ${spec.threshold} | FAIL | ${spec.selector}`);
      } else {
        lines.push(`${spec.name} | all | all | ${cell(read.value)} | ${spec.threshold} | ${verdictOf(read.ok)} | ${spec.selector}`);
      }
      continue;
    }
    if (!anyMeasured) {
      lines.push(`${spec.name} | none | none | not measured | ${spec.threshold} | FAIL | ${spec.selector}`);
      continue;
    }
    for (const row of viewports) {
      const viewport = row.viewport?.name ?? `${row.viewport?.width}x${row.viewport?.height}`;
      const mode = row.mode ?? 'classic';
      let read;
      try {
        read = spec.read(row);
      } catch (error) {
        read = undefined;
      }
      if (read === undefined || read.value === undefined) {
        lines.push(`${spec.name} | ${cell(viewport)} | ${mode} | not measured | ${spec.threshold} | FAIL | ${spec.selector}`);
        continue;
      }
      const detail = read.detail ? ` (${read.detail})` : '';
      lines.push(`${spec.name} | ${cell(viewport)} | ${mode} | ${cell(read.value)}${detail} `
        + `| ${spec.threshold} | ${verdictOf(read.ok)} | ${spec.selector}`);
    }
  }

  lines.push('');
  lines.push('## Provenance');
  lines.push(`head ${head}`);
  lines.push(`ci_run ${runId}`);
  lines.push(`timestamp ${timestamp}`);
  lines.push(`viewports_measured ${viewports.length}`);
  lines.push(`screenshots ${run.screenshots ?? 0}`);
  lines.push(`last_phase ${run.lastPhase ?? 'unknown'}`);
  return `${lines.join('\n')}\n`;
}

/**
 * Write the file. Only the walk calls this, with the run it just performed.
 *
 * The parameter is `filePath`, not `path`. It used to be `path`, which SHADOWED the imported `path`
 * module, so `path.dirname(path)` called a method on its own string argument. In the deck's walk that
 * never surfaced because the caller happened to pass an object that had `dirname` on it; in the scene
 * walk it surfaced as the recorded failure "path.dirname is not a function" - which the walk then wrote
 * into its summary as though it were a fact about the scene.
 */
export function writeMeasurements(fs, filePath, run, provenance) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, renderMeasurements(run, provenance));
  return filePath;
}
