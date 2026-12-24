// T-46 STEP 0 (2026-11-19): the experience pass's measuring instrument, written before the pass.
//
// The owner's finding was not that the tests were red; it was that the tests never measured the things
// that make a HUD feel like a HUD. This suite is that measurement. It runs in a real Chromium build
// against a real server, and every gate in `T46_GATES` is an assertion here rather than a sentence in a
// brief.
//
// STEP 0 states the gates and records the BASELINE. The same file is then the acceptance test for
// STEP 1 onwards: the baseline numbers are the "before", the numbers at the end of T-46 are the "after",
// and the assertions do not change between them. A gate that has to be relaxed to pass is a gate that
// measured nothing.
//
// The instrument has two passes on purpose:
//
//   1. MEASURE. Every number is collected at all three viewports and written to the summary before a
//      single gate is judged. A gate that aborts the walk at the first failure would report one
//      viewport's numbers and hide the other two, which is exactly how a baseline gets lost.
//   2. JUDGE. Every gate is then asserted against the recorded numbers. They are SOFT assertions, so a
//      red run reports ALL the gates that failed together - which is what "record them failing on
//      baseline" requires of the first run, and what makes the fix measurable afterwards.
//
// What is measured, and why each is a gate:
//
//   1. Header height and row count. A HUD's status band is one line. Nine badges and eleven controls in
//      a wrapping grid is not a band.
//   2. The Core's centre against the viewport's centre, and whether the Core is the widest painted
//      element in the deck. The Core is the thing the eye is supposed to land on.
//   3. `documentElement.scrollHeight` against `innerHeight`. A command deck that scrolls is a web page.
//   4. Whether the command bar is on screen without scrolling - it is the owner's only way in.
//   5. Whether the rails sit BESIDE the Core (the brief's "missions and alerts beside it") rather than
//      being pushed below it.
//   6. Whether panels scroll INSIDE themselves. This is the anti-gaming clause: the deck may only fit
//      one viewport if every panel is still reachable and still shows all of its content when opened.
//      A deck that fits by `display:none`-ing panels is a deck that deleted the product.
//   7. The phone layout, at 390x844, is a layout of its own: Core at the top, cards stacked under it,
//      the command bar at the bottom, navigation as a bottom bar, and no horizontal scrolling.
//   8. Contrast, with the backdrop composited from the page's real colours.
//   9. Unchanged behaviour: the owner stream beats, Degraded arrives inside 2 s, reconnect recovers,
//      and there are zero console errors, zero uncaught exceptions and zero failed requests.
//
// Nothing here writes to a store, changes a policy, contacts a model or touches the owner's data.
import { test, expect } from '@playwright/test';
import { chromium } from 'playwright';
import fs from 'node:fs';
// A0.3 (2026-12-01): the measurements file is produced BY THIS RUN, not typed by hand afterwards.
import { writeMeasurements } from './measurements.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBrowser, noBrowserDiagnostic, BROWSER_BINARY_SCHEMA } from '../../src/ui/browser-binary.js';
import { startT46Ui, T46_SCHEMA, T46_GATES, T46_VIEWPORTS } from './t46-fixtures.mjs';
// T-46 STEP A (2026-12-01): the layout verdicts live in a pure module so the browser walk and the fast
// suite judge with the SAME code. tests/t46-gate-integrity.test.js proves each of those functions fails
// on a deliberately broken fixture (a clipped panel, 20 buttons, a tiny Core) before this walk trusts
// them to pass on the real deck.
import {
  evaluatePanelReachability, evaluateDocumentFit, evaluateSceneDocumentFit,
  evaluateInteractiveCount, evaluateSceneInteractive,
  evaluateCoreSize, evaluateHorizontalOverflow, evaluateHeader,
  evaluateCoreContainment, evaluateCoreCardFree, evaluateBootIsolation, CORE_OVERLAP_POINTS,
} from '../../src/ui/layout-gates.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.join(here, '..', '..');
const artifactDir = path.join(repoDir, 'artifacts', 't46');
const summaryPath = path.join(repoDir, 'reports', 't46-experience.json');

function playwrightChromiumPath() {
  try {
    return chromium.executablePath();
  } catch {
    return null;
  }
}

const resolution = resolveBrowser({
  platform: process.platform,
  env: process.env,
  playwrightPath: playwrightChromiumPath(),
});

const run = {
  schema: T46_SCHEMA,
  browserBinary: BROWSER_BINARY_SCHEMA,
  resolved: { executable: resolution.executable, source: resolution.source, candidate: resolution.browser?.label ?? null },
  browserVersion: null,
  platform: process.platform,
  node: process.version,
  headless: true,
  gates: T46_GATES,
  // One row per viewport, as measured. `baseline` is a copy taken at the end of STEP 0's measuring pass
  // and is never rewritten: the "before" column has to survive the fix that changes it.
  viewports: [],
  baseline: null,
  recheck: null,
  gatesJudged: [],
  behaviour: null,
  screens: [],
  consoleErrors: [],
  pageErrors: [],
  failedRequests: [],
  abortedStreams: 0,
  screenshots: 0,
  lastPhase: null,
  phases: [],
  failures: [],
  skip: null,
};

function writeSummary() {
  fs.mkdirSync(path.dirname(summaryPath), { recursive: true });
  // The artifact directory is created here, not only when a screenshot is taken: the first checkpoint
  // runs before any image is written, and the text files below live in it.
  fs.mkdirSync(artifactDir, { recursive: true });
  // Counted from the manifest at write time, so a screenshot added late in the walk still counts.
  run.screenshots = (run.screens ?? []).length;
  fs.writeFileSync(summaryPath, `${JSON.stringify(run, null, 2)}\n`);
  // T-46 evidence pass: two files that exist so a reader does not have to parse JSON to find the numbers
  // CI used to swallow. `screens.txt` is a manifest - one line per PNG, with viewport, mode and view, so
  // an image in the artifact can be traced to the measurement that produced it. `evidence.txt` is the
  // plain-text companion to the annotation: the geometry, the deck, `scrollHeight`, and the worst contrast
  // WITH the selector that produced it. Both are rewritten at every checkpoint, so a run that dies
  // mid-walk still leaves the numbers it had reached.
  const asText = (value) => (value === null || value === undefined ? '?' : String(value));
  const num = (value, digits = 2) => (typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '?');
  const lines = [];
  const worst = [];
  for (const row of run.viewports ?? []) {
    // Defensive on every field: this writer runs at EVERY checkpoint, including the one taken while a
    // viewport is only half measured. An earlier version dereferenced `row.core.centre.x` unconditionally
    // and threw `Cannot read properties of undefined (reading 'centre')`, which is the same defect that
    // killed the walk at its first checkpoint. Nothing here is allowed to assume a measurement finished.
    const view = row.viewport ?? {};
    const header = row.header ?? {};
    const core = row.core ?? {};
    const centre = core.centre ?? {};
    const document_ = row.document ?? {};
    lines.push(
      `${asText(view.width)}x${asText(view.height)}  header ${asText(header.height)}px/${asText(header.rows)}row  `
      + `core centre x=${asText(centre.x)} y=${asText(centre.y)}  `
      + `delta ${num(typeof core.deltaRatio === 'number' ? core.deltaRatio * 100 : null)}%  widest ${asText(core.isWidest)}  `
      + `scroll ${asText(document_.scrollHeight)}/${asText(document_.innerHeight)}  `
      + `deck ${document_.deck && document_.deck.height !== undefined ? document_.deck.height + 'px' : 'none'}  `
      + `barOnScreen ${asText(row.commandBar?.onScreen)}`,
    );
    if (row.contrast && row.contrast.worst && typeof row.contrast.worst.ratio === 'number') {
      worst.push(
        `${asText(view.width)}x${asText(view.height)}  worst ${row.contrast.worst.ratio.toFixed(2)}:1 `
        + `at ${asText(row.contrast.worst.selector)}  (${row.contrast.worst.colour ?? 'colour unknown'}; `
        + `${row.contrast.samples} samples, minimum ${row.contrast.minimum === null ? 'null' : row.contrast.minimum.toFixed(2)}:1)`,
      );
    } else if (row.contrast) {
      worst.push(`${asText(view.width)}x${asText(view.height)}  no measurable contrast sample (${asText(row.contrast.samples)} taken, missing ${JSON.stringify(row.contrast.missing ?? [])})`);
    }
  }
  // T-46 STEP A item 4 (2026-12-01): the six numbers the brief says must be published, in the plain-text
  // file rather than only in JSON. Each line is defensive, because this runs at every checkpoint -
  // including one taken while a viewport is half measured - and a writer must never be why a run has
  // nothing to report.
  const stepA = [];
  for (const row of run.viewports ?? []) {
    const view = row.viewport ?? {};
    const at = `${asText(view.width)}x${asText(view.height)}`;
    const verdict = row.interactiveCount === undefined ? null : {
      count: row.interactiveCount, max: row.interactiveMax, ok: row.interactiveCountOk,
      over: Math.max(0, Number(row.interactiveCount) - Number(row.interactiveMax)),
    };
    const coreV = row.coreVerdict ?? null;
    const docV = row.documentVerdict ?? null;
    stepA.push(
      `${at}  interactive ${verdict ? `${asText(verdict.count)}/${asText(verdict.max)}` : '?'} `
      + `(hard gate ≤${asText(verdict?.max)}: ${verdict ? (verdict.ok ? 'PASS' : 'OVER by ' + asText(verdict.over)) : 'not measured'})  `
      + `core diameter ${coreV ? `${asText(coreV.diameter)}px` : '?'} vs target ${coreV ? `${asText(coreV.expected)}px` : '?'} `
      + `(${coreV && coreV.diameterRatio !== null ? num(coreV.diameterRatio * 100, 0) + '% of target' : '?'})  `
      + `core area ratio ${coreV ? asText(coreV.areaRatio) : '?'} vs ${asText(coreV?.largestOther?.label)}  `
      + `clipped ${docV ? asText(docV.clippedInside) : '?'}  bodyClamped ${docV ? asText(docV.bodyClamped) : '?'}  `
      + `hOverflow ${asText(row.horizontalOverflowPx)}px`,
    );
  }
  const evidence = [
    'T-46 experience walk - plain-text evidence',
    `head ${process.env.GITHUB_SHA ?? 'unknown (not running in CI)'}`,
    `lastPhase ${run.lastPhase}`,
    '',
    'GEOMETRY (measured in the browser, per viewport)',
    ...(lines.length > 0 ? lines : ['  none measured yet']),
    '',
    'CONTRAST (worst sample, with the selector that produced it)',
    ...(worst.length > 0 ? worst : ['  none measured yet']),
    '',
    'STEP A MEASUREMENTS (the figures the brief asks to see, per viewport)',
    ...(stepA.length > 0 ? stepA : ['  none measured yet']),
    '',
    `GATES ${(run.gatesJudged ?? []).filter((entry) => entry.ok).length} passed / ${(run.gatesJudged ?? []).filter((entry) => !entry.ok).length} failed of ${(run.gatesJudged ?? []).length}`,
    `FAILURES ${(run.failures ?? []).length === 0 ? 'none' : JSON.stringify(run.failures, null, 2)}`,
    '',
  ];
  fs.writeFileSync(path.join(artifactDir, 'evidence.txt'), `${evidence.join('\n')}\n`);
  // Every field is optional here on purpose. This writer runs from `checkpoint()`, which runs at every
  // phase, and a screenshot entry that reached `run.screens` by a path other than the helper above - the
  // three `01-viewport-*` captures, for instance - has no `viewport` at all. The first version of this
  // line assumed `entry.viewport.width` and threw `Cannot read properties of undefined (reading 'width')`
  // on the FIRST checkpoint, which killed the walk before it wrote any summary and left CI with no
  // annotation to explain itself. A writer that reports on a run must never be the reason the run has
  // nothing to report.
  const cell = (value) => (value === null || value === undefined ? '-' : String(value));
  const manifest = ['name\tfile\tbytes\tviewport\tmode\tview', ...(run.screens ?? []).map((entry) => [
    cell(entry.name), cell(entry.file), cell(entry.bytes),
    entry.viewport ? `${cell(entry.viewport.width)}x${cell(entry.viewport.height)}` : '-',
    cell(entry.mode), cell(entry.view),
  ].join('\t'))];
  fs.writeFileSync(path.join(artifactDir, 'screens.txt'), `${manifest.join('\n')}\n`);
  // A0.3 (2026-12-01): the measurements file, generated from the numbers this run actually took. Written
  // at every checkpoint for the same reason the summary is: a run that dies mid-walk should leave the
  // measurements it had reached, all of them marked FAIL where it never got to them.
  try {
    writeMeasurements(fs, path.join(repoDir, 'reports', 'stage-a-measurements.txt'), run, {
      head: process.env.GITHUB_SHA ?? 'local',
      runId: process.env.GITHUB_RUN_ID ?? 'local',
      stage: 'A',
    });
  } catch (error) {
    // A generator must never be the reason a run has nothing to report. The failure is recorded in the
    // summary so it is visible rather than swallowed.
    run.measurementsError = String(error?.message ?? error);
  }
}

// Written after every phase: a test killed by its own timeout never reaches its `finally`, and a suite
// that leaves no summary behind turns one failure into two.
function checkpoint(phase, detail = null) {
  run.lastPhase = phase;
  run.phases.push({ phase, at: new Date().toISOString(), detail });
  writeSummary();
}

// WCAG relative luminance and contrast, computed in the page from the colours the browser actually
// resolved. The backdrop walk composites bottom-up from the page's own background, which is the fix the
// T-43 and T-45 walks both needed: an accumulator that forces alpha to 1 ends the walk at the first
// transparent layer and reports dark-on-dark text as 1.98:1.
async function measureContrast(page, selectors) {
  return page.evaluate((list) => {
    const parse = (value) => {
      const match = String(value).match(/rgba?\(([^)]+)\)/);
      if (!match) return null;
      const parts = match[1].split(',').map((part) => Number(part.trim()));
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };
    const luminance = (colour) => {
      const channel = (value) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
    };
    const backdrop = (node) => {
      const layers = [];
      let current = node;
      while (current) {
        const parsed = parse(getComputedStyle(current).backgroundColor);
        if (parsed && parsed.a > 0) layers.push(parsed);
        current = current.parentElement;
      }
      let colour = { r: 5, g: 8, b: 15, a: 1 };
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        const layer = layers[index];
        colour = {
          r: layer.r * layer.a + colour.r * (1 - layer.a),
          g: layer.g * layer.a + colour.g * (1 - layer.a),
          b: layer.b * layer.a + colour.b * (1 - layer.a),
          a: colour.a * (1 - layer.a) + layer.a,
        };
      }
      return colour;
    };
    const ratio = (node) => {
      const style = getComputedStyle(node);
      const foreground = parse(style.color);
      if (!foreground) return null;
      const background = backdrop(node);
      const over = foreground.a < 1
        ? {
          r: foreground.r * foreground.a + background.r * (1 - foreground.a),
          g: foreground.g * foreground.a + background.g * (1 - foreground.a),
          b: foreground.b * foreground.a + background.b * (1 - foreground.a),
        }
        : foreground;
      const high = Math.max(luminance(over), luminance(background));
      const low = Math.min(luminance(over), luminance(background));
      return (high + 0.05) / (low + 0.05);
    };
    const sample = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return { selector, ratio: null, missing: 'absent' };
      const rect = node.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return { selector, ratio: null, missing: 'not-on-screen' };
      return { selector, ratio: ratio(node), colour: getComputedStyle(node).color };
    };
    const samples = list.map(sample);
    return {
      samples: samples.filter((entry) => !entry.missing),
      missing: samples.filter((entry) => entry.missing).map((entry) => ({ selector: entry.selector, why: entry.missing })),
    };
  }, selectors);
}

// ---------------------------------------------------------------------------------------------
// The measurements. Each one is a pure read of the live layout - no assumptions about class names
// that a later step might rename, and no reading of the stylesheet text.
// ---------------------------------------------------------------------------------------------

// The header: its painted height, how many rows its own children occupy, and whether anything inside it
// is painted below its own bottom edge. "One row" is measured as "every visible direct child's vertical
// centre falls inside one line band", because a wrapped flex container can be 64 px tall and still be
// two lines of 30 px.
async function measureHeader(page) {
  return page.evaluate(() => {
    const header = document.querySelector('header.topbar');
    if (!header) return { present: false };
    const rect = header.getBoundingClientRect();
    const children = [...header.children].filter((node) => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && box.height > 0;
    });
    const tallest = children.reduce((max, node) => Math.max(max, node.getBoundingClientRect().height), 0);
    const centres = children.map((node) => {
      const box = node.getBoundingClientRect();
      return box.top + box.height / 2;
    }).sort((a, b) => a - b);
    let rows = 0;
    if (centres.length > 0) {
      rows = 1;
      let bandTop = centres[0];
      for (const centre of centres.slice(1)) {
        if (Math.abs(centre - bandTop) > Math.max(8, tallest / 2)) {
          rows += 1;
          bandTop = centre;
        }
      }
    }
    // Anything painted below the header's own bottom edge is an overflow rather than a row, and is
    // reported separately so the two failure modes stay distinct.
    const offenders = [];
    for (const node of header.querySelectorAll('*')) {
      const box = node.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      if (box.bottom > rect.bottom + 2) {
        offenders.push({ tag: node.tagName.toLowerCase(), id: node.id || null, bottom: Math.round(box.bottom) });
      }
    }
    // The five readings the brief names must be on the visible strip, and the rest must be reachable
    // without a pointer. `visibility` rather than existence: a badge can be in the DOM and painted nowhere.
    const visible = (id) => {
      const node = document.getElementById(id);
      if (!node) return false;
      const box = node.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return false;
      const style = getComputedStyle(node);
      return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0;
    };
    const strip = ['clock', 'mode', 'connectivity', 'core-state-compact', 'latch-compact', 'approvals-compact', 'watchpoints-compact'];
    const popoverControls = ['measures-trigger'];
    return {
      present: true,
      height: Math.round(rect.height),
      top: Math.round(rect.top),
      rows,
      children: children.length,
      width: Math.round(rect.width),
      viewportWidth: window.innerWidth,
      overflowing: offenders.slice(0, 8),
      strip: Object.fromEntries(strip.map((id) => [id, visible(id)])),
      popoverControls: Object.fromEntries(popoverControls.map((id) => [id, visible(id)])),
      // What the header still carries, by id, whether or not it is on the strip: this is the record that
      // the other badges were moved rather than deleted.
      carrierIds: [...header.querySelectorAll('[id]')].map((node) => node.id),
    };
  });
}

// The Core: its painted box, its centre against the viewport's centre, whether it is the widest painted
// element inside the deck, and whether the rails sit beside it rather than below it.
async function measureCore(page) {
  return page.evaluate(() => {
    const core = document.querySelector('.core-wrap');
    const stage = document.querySelector('.stage');
    if (!core) return { present: false };
    const box = core.getBoundingClientRect();
    const centreX = box.left + box.width / 2;
    const centreY = box.top + box.height / 2;
    const viewportCentreX = window.innerWidth / 2;
    const deltaX = centreX - viewportCentreX;
    const deck = document.querySelector('.deck');
    // What the eye can compare the Core with: painted CONTENT (a paint container's own box is mostly
    // padding, and a 300px panel with 250px of padding is not 300px of anything the eye sees). The
    // first version of this measurement compared the reticle's svg against every panel's border box
    // and reported `coreWidest false` at 144px tall on a page where the Core was visibly the widest
    // thing in the deck: the gate was wrong, not the layout.
    // Text runs and painted instruments: the things whose size the eye actually compares. A list item
    // or a panel heading is as wide as the column it lives in by construction, so including them made
    // the gate compare the Core with a 713px <h2> that is a full-bleed heading - a comparison no
    // layout could win and no owner would make.
    const CONTENT = ['p', 'pre', 'table', 'svg', 'img', 'canvas', 'li > span', 'li > strong',
      'li > em', 'dd', 'dt', 'span.value'];
    const svg = document.getElementById('core-reticle');
    const samples = [];
    if (deck) {
      for (const node of deck.querySelectorAll(CONTENT.join(','))) {
        // The Core is the subject of this comparison, never its own competitor. In particular, do
        // not round a fractional Core width up and then compare it with the unrounded SVG box.
        if (svg && (node === svg || svg.contains(node))) continue;
        const rect = node.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const style = getComputedStyle(node);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        samples.push({ tag: node.tagName.toLowerCase(), id: node.id || null, width: Math.round(rect.width), rawWidth: rect.width, height: Math.round(rect.height) });
      }
    }
    const widest = samples.slice().sort((a, b) => b.rawWidth - a.rawWidth)[0] ?? null;
    const svgBox = svg ? svg.getBoundingClientRect() : null;
    // "Beside": each rail's vertical band overlaps the Core's, and it starts to the left or the right.
    const rails = [...document.querySelectorAll('.deck .rail')].map((node) => {
      const rail = node.getBoundingClientRect();
      const verticalOverlap = Math.min(rail.bottom, box.bottom) - Math.max(rail.top, box.top);
      return {
        label: node.getAttribute('aria-label'),
        left: Math.round(rail.left),
        top: Math.round(rail.top),
        width: Math.round(rail.width),
        height: Math.round(rail.height),
        beside: verticalOverlap > Math.min(rail.height, box.height) * 0.25,
      };
    });
    return {
      present: true,
      box: { x: Math.round(box.left), y: Math.round(box.top), width: Math.round(box.width), height: Math.round(box.height) },
      centre: { x: Math.round(centreX), y: Math.round(centreY) },
      viewportCentre: { x: Math.round(viewportCentreX) },
      deltaX: Math.round(deltaX),
      deltaRatio: Math.abs(deltaX) / window.innerWidth,
      svgWidth: svgBox ? Math.round(svgBox.width) : null,
      widest,
      // `isWidest` is the brief's claim, and it is checked against the Core's own painted width rather
      // than against which element happens to top a list: the Core must be wider than every other
      // content box in the deck, and by a margin - "the largest thing on screen" is not a photo finish.
      isWidest: widest ? (svgBox !== null && svgBox.width >= widest.rawWidth) : false,
      largestBy: widest && svgBox ? Math.round(svgBox.width - widest.rawWidth) : null,
      stageWidth: stage ? Math.round(stage.getBoundingClientRect().width) : null,
      rails,
      railsBeside: rails.length > 0 && rails.every((rail) => rail.beside),
      viewport: { width: window.innerWidth, height: window.innerHeight },
    };
  });
}

// T-46 STEP A item 4 (2026-12-01): the two measurements F-03 and F-04 name as missing.
//
// `interactive` is the visible-interactive counter the brief makes a hard gate at 15. It counts what the
// owner could actually press on the first screen: painted, at least 1x1, enabled, and inside the
// viewport or one of its scrollable containers. It reports the controls by id, so a failure can name
// them rather than only counting.
//
// `largestOther` is the largest painted element on the first screen EXCLUDING the Core's own subtree -
// the thing the Core has to beat by area. The old `isWidest` compared widths only, which a thin sliver
// wins; area is what the eye weighs.
async function measureFirstScreenInventory(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const core = document.querySelector('.deck .core') || document.getElementById('core-reticle')?.closest('section, div');
    const painted = (node) => {
      const box = node.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) return null;
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return null;
      // A scroll container's content box is not its painted box. Intersect with every clipping
      // ancestor and with the viewport, so off-screen rows inside a panel cannot compete with the
      // Core by the area of content the owner cannot currently see.
      let left = Math.max(box.left, 0);
      let top = Math.max(box.top, 0);
      let right = Math.min(box.right, vw);
      let bottom = Math.min(box.bottom, vh);
      let ancestor = node.parentElement;
      while (ancestor && ancestor !== document.body) {
        const ancestorStyle = getComputedStyle(ancestor);
        const clipsX = ['hidden', 'clip', 'auto', 'scroll'].includes(ancestorStyle.overflowX);
        const clipsY = ['hidden', 'clip', 'auto', 'scroll'].includes(ancestorStyle.overflowY);
        if (clipsX || clipsY) {
          const clip = ancestor.getBoundingClientRect();
          if (clipsX) {
            left = Math.max(left, clip.left);
            right = Math.min(right, clip.right);
          }
          if (clipsY) {
            top = Math.max(top, clip.top);
            bottom = Math.min(bottom, clip.bottom);
          }
        }
        ancestor = ancestor.parentElement;
      }
      if (right - left <= 1 || bottom - top <= 1) return null;
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    };

    const interactive = [];
    for (const node of document.querySelectorAll('body *')) {
      const tag = node.tagName.toLowerCase();
      if (!['button', 'select', 'input', 'textarea', 'a', 'summary', 'details'].includes(tag)) continue;
      const raw = node.getBoundingClientRect();
      if (raw.width <= 0 || raw.height <= 0) continue;
      const style = getComputedStyle(node);
      // STAGE 0 / F-03: the charter's predicate, measured rather than approximated. Each hidden shape is
      // detected from the style and from the aria attribute, and "reachable" means on screen now OR
      // inside an ancestor that actually scrolls (which is how a control in a panel counts).
      let scroller = node.parentElement;
      let reachedByScroller = false;
      while (scroller && scroller !== document.body) {
        const s = getComputedStyle(scroller);
        if (s.overflowY === 'auto' || s.overflowY === 'scroll') {
          const scrollsToIt = scroller.scrollHeight > scroller.clientHeight;
          const boxOfScroller = scroller.getBoundingClientRect();
          const verticallyReachable = raw.bottom >= boxOfScroller.top - 1 && raw.top <= boxOfScroller.bottom + 1;
          reachedByScroller = scrollsToIt && verticallyReachable;
          break;
        }
        scroller = scroller.parentElement;
      }
      // Use the same clipped, painted box as the area inventory. A raw rect inside a horizontal
      // navigation strip can still be within the window while being completely clipped by the strip;
      // counting that rect would make off-screen destinations look like first-screen controls.
      const inViewport = painted(node) !== null;
      interactive.push({
        tag,
        id: node.id || null,
        width: Math.round(raw.width),
        height: Math.round(raw.height),
        displayNone: style.display === 'none',
        visibilityHidden: style.visibility === 'hidden',
        ariaHidden: node.getAttribute('aria-hidden') === 'true',
        pointerEventsNone: style.pointerEvents === 'none',
        disabled: node.disabled === true,
        href: tag === 'a' ? Boolean(node.getAttribute('href')) : true,
        inViewport,
        reachedByScroller,
      });
    }

    // Largest other element by painted area, ignoring the Core's subtree and full-bleed containers.
    let largestOther = null;
    const coreRoot = core ?? null;
    for (const node of document.querySelectorAll('.deck *')) {
      if (coreRoot && (node === coreRoot || coreRoot.contains(node))) continue;
      const tag = node.tagName.toLowerCase();
      // Rails and stages are layout containers, not competing painted content. Their child text and
      // lists are measured separately; counting the aside's transparent box made the Core lose area
      // dominance even when every visible content box was smaller than the Core.
      if (['html', 'body', 'main', 'section', 'div', 'aside'].includes(tag)) continue;
      const box = painted(node);
      if (!box) continue;
      const area = Math.round(box.width * box.height);
      if (!largestOther || area > largestOther.area) {
        largestOther = {
          width: Math.round(box.width), height: Math.round(box.height), area,
          label: node.id ? `#${node.id}` : `${tag}${node.className && typeof node.className === 'string' ? '.' + node.className.trim().split(/\s+/)[0] : ''}`,
        };
      }
    }

    return { interactive, largestOther, viewport: { width: vw, height: vh } };
  });
}

// STAGE 0 / F-04 (2026-12-01): the six Core measurements, taken on the real deck.
//
// 1 bounding box, 2 diameter, 3 centre, 4 fully inside the viewport with 8px of margin,
// 5 area against the largest other visible element, 6 elementFromPoint overlap at 9 points plus the
// "no card box around the Core" ancestor chain.
//
// The overlap test samples a 3x3 grid across the Core's box and asks what is actually painted at each
// point. A card overlapping the Core makes some of those points return the card, which is the finding
// the charter names - and it cannot be satisfied by CSS that merely looks right, because
// elementFromPoint answers with the topmost painted element.
async function measureCoreAnatomy(page) {
  return page.evaluate((points) => {
    const SCENE = document.querySelector('.scene, .stage, main .deck') ?? document.body;
    // The Core is the reticle's containing element; the SVG is what is painted.
    const svg = document.getElementById('core-reticle');
    if (!svg) return { present: false };
    const box = svg.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // 9 points: a 3x3 grid inset from the box edges so a border cannot decide the answer.
    const inset = 0.2;
    const xs = [0, 1, 2].map((i) => box.left + box.width * (inset + (1 - 2 * inset) * (i / 2)));
    const ys = [0, 1, 2].map((i) => box.top + box.height * (inset + (1 - 2 * inset) * (i / 2)));
    const hitPoints = [];
    for (const y of ys) {
      for (const x of xs) {
        const hit = document.elementFromPoint(x, y);
        hitPoints.push(hit !== null && (hit === svg || svg.contains(hit)));
      }
    }

    // The ancestor chain, up to the scene root. A card is a border, a shadow, or a background.
    const ancestors = [];
    let node = svg.parentElement;
    while (node && node !== SCENE && node !== document.body) {
      const style = getComputedStyle(node);
      ancestors.push({
        tag: node.tagName.toLowerCase(),
        id: node.id || null,
        borderWidthPx: parseFloat(style.borderTopWidth) || 0,
        boxShadow: style.boxShadow,
        backgroundColor: style.backgroundColor,
      });
      node = node.parentElement;
    }

    return {
      present: true,
      box: { x: Math.round(box.left), y: Math.round(box.top), width: Math.round(box.width), height: Math.round(box.height) },
      diameter: Math.round(Math.min(box.width, box.height)),
      centre: { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) },
      viewport: { width: vw, height: vh },
      points: hitPoints,
      pointsExpected: points,
      ancestors,
    };
  }, CORE_OVERLAP_POINTS);
}

// The document's own scroll geometry, the deck's height, and an inventory of every element painted
// outside the document's box - the shape of "the page is wider than the window".
async function measureDocument(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const deck = document.querySelector('.deck');
    const deckBox = deck ? deck.getBoundingClientRect() : null;
    const offending = [];
    for (const node of document.querySelectorAll('body *')) {
      const rect = node.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.right > doc.clientWidth + 2) {
        offending.push({
          tag: node.tagName.toLowerCase(),
          id: node.id || null,
          className: typeof node.className === 'string' ? node.className.slice(0, 60) : null,
          right: Math.round(rect.right),
        });
      }
    }
    return {
      scrollHeight: doc.scrollHeight,
      clientHeight: doc.clientHeight,
      innerHeight: window.innerHeight,
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      documentScrolls: doc.scrollHeight > window.innerHeight + 1,
      horizontalOverflow: doc.scrollWidth > doc.clientWidth + 1,
      overflowing: offending.slice(0, 10),
      deck: deckBox ? { height: Math.round(deckBox.height), bottom: Math.round(deckBox.bottom) } : null,
      deckScreens: deckBox ? Number((deckBox.height / window.innerHeight).toFixed(3)) : null,
      // The anti-gaming clause reads this: a deck only fits by clipping if the page clips it.
      bodyOverflow: getComputedStyle(document.body).overflow,
      bodyOverflowY: getComputedStyle(document.body).overflowY,
      htmlOverflow: getComputedStyle(doc).overflow,
      htmlOverflowY: getComputedStyle(doc).overflowY,
    };
  });
}

// The command bar: is it on screen without scrolling? Both halves are checked, because a bar that is
// `position: fixed` but positioned off-screen is still not reachable.
async function measureCommandBar(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('section.command-bar');
    const form = document.getElementById('chat-form');
    const text = document.getElementById('chat-text');
    if (!bar) return { present: false };
    const box = bar.getBoundingClientRect();
    const style = getComputedStyle(bar);
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    return {
      present: true,
      box: { top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height), left: Math.round(box.left) },
      position: style.position,
      viewport,
      onScreen: box.top >= -1 && box.bottom <= viewport.height + 1,
      dockedToBottom: Math.abs(box.bottom - viewport.height) <= 2,
      formVisible: form ? form.getBoundingClientRect().height > 0 : false,
      textVisible: text ? text.getBoundingClientRect().height > 0 : false,
      scrollY: window.scrollY,
    };
  });
}

// Anti-gaming: the deck may only fit one viewport if every panel is still reachable and still shows all
// of its content. This records, for each panel, whether it clips its own content (a scroll container)
// and whether anything inside it is painted outside the panel's box with no way to scroll to it - which
// is content that was hidden to make a gate pass.
async function measurePanelInteriors(page) {
  return page.evaluate(() => {
    const panels = [...document.querySelectorAll('.deck .panel, .deck .rail')];
    const rows = [];
    for (const panel of panels) {
      const box = panel.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      const style = getComputedStyle(panel);
      const scrollable = style.overflowY === 'auto' || style.overflowY === 'scroll';
      const clipping = style.overflow === 'hidden' || style.overflowY === 'hidden' || style.overflowX === 'hidden';
      const scrollingAncestor = (() => {
        let current = panel.parentElement;
        while (current && current !== document.body) {
          const candidate = getComputedStyle(current);
          if (candidate.overflowY === 'auto' || candidate.overflowY === 'scroll') return true;
          if (candidate.overflow === 'hidden' || candidate.overflowY === 'hidden') return false;
          current = current.parentElement;
        }
        return false;
      })();

      // Prove the end of the panel is reachable, rather than inferring it from overflow-y:auto. Save
      // every scroll position we touch: this measurement runs before the interactive inventory and
      // must not leave the deck scrolled to its last row.
      const scrollPositions = [{ node: panel, top: panel.scrollTop }];
      let ancestor = panel.parentElement;
      while (ancestor && ancestor !== document.body) {
        scrollPositions.push({ node: ancestor, top: ancestor.scrollTop });
        ancestor = ancestor.parentElement;
      }
      const windowScroll = window.scrollY;
      const last = panel.lastElementChild;
      let lastChildScrolledIntoView = null;
      let lastChildVisible = null;
      if (last) {
        // scrollIntoView({block:'nearest'}) can leave an already-visible, taller-than-panel list
        // untouched. First bring the panel itself into view, then use its actual scroll range. At
        // the range's end the last child's bottom is reachable even when the child is taller than
        // the panel; requiring the whole child to fit would make ordinary lists impossible to pass.
        panel.scrollIntoView({ block: 'nearest' });
        panel.scrollTop = panel.scrollHeight;
        const reachedBox = panel.getBoundingClientRect();
        const lastBox = last.getBoundingClientRect();
        const lastStyle = getComputedStyle(last);
        const intersects = lastBox.bottom > reachedBox.top && lastBox.top < reachedBox.bottom
          && lastBox.right > reachedBox.left && lastBox.left < reachedBox.right;
        lastChildVisible = lastBox.width > 0 && lastBox.height > 0
          && lastStyle.display !== 'none' && lastStyle.visibility !== 'hidden'
          && Number(lastStyle.opacity) > 0 && intersects;
        lastChildScrolledIntoView = lastBox.bottom <= reachedBox.bottom + 1 && intersects;
      }
      for (const entry of scrollPositions) entry.node.scrollTop = entry.top;
      window.scrollTo(window.scrollX, windowScroll);

      // A working panel scroller owns its overflow; the last-child proof above is what makes that
      // overflow reachable. Only a non-scrolling panel can contribute silently clipped content here.
      // When the panel is a rail, descendants inside a nested panel scroller belong to THAT panel's
      // measurement, not to the rail's box. Counting them here made a correctly sized rail look as if
      // its children were clipped after the probe had scrolled another panel.
      let clippedContent = 0;
      if (!scrollable) {
        for (const child of panel.querySelectorAll('*')) {
          let nestedScroller = false;
          for (let owner = child.parentElement; owner && owner !== panel; owner = owner.parentElement) {
            const ownerStyle = getComputedStyle(owner);
            if ((ownerStyle.overflowY === 'auto' || ownerStyle.overflowY === 'scroll')
              && owner.scrollHeight > owner.clientHeight + 1) {
              nestedScroller = true;
              break;
            }
          }
          if (nestedScroller) continue;
          const rect = child.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) continue;
          if (rect.bottom > box.bottom + 2 || rect.top < box.top - 2) clippedContent += 1;
        }
      }
      const hasOverflow = panel.scrollHeight > panel.clientHeight + 1;
      const reachable = (!hasOverflow && clippedContent === 0)
        || (scrollable && lastChildScrolledIntoView === true && lastChildVisible === true);
      rows.push({
        label: (panel.querySelector('h2, h3')?.textContent ?? '').trim().slice(0, 40) || null,
        height: Math.round(box.height),
        scrollHeight: Math.round(panel.scrollHeight),
        clientHeight: Math.round(panel.clientHeight),
        overflowY: style.overflowY,
        overflow: style.overflow,
        scrollable,
        clipping,
        clippedContent,
        lastChildScrolledIntoView,
        lastChildVisible,
        scrollingAncestor,
        reachable,
      });
    }
    const unreachable = rows.filter((row) => !row.reachable);
    return {
      panels: rows.length,
      scrollable: rows.filter((row) => row.scrollable).length,
      rows,
      unreachable,
    };
  });
}

// The phone layout. At 390x844 the deck must be a layout of its own: the Core at the top, cards
// stacked under it, the command bar at the bottom, navigation as a bottom bar, and no horizontal
// scrolling anywhere.
async function measureMobile(page) {
  return page.evaluate(() => {
    const core = document.querySelector('.core-wrap')?.getBoundingClientRect() ?? null;
    const deck = document.querySelector('.deck')?.getBoundingClientRect() ?? null;
    // The diagnosis, not the verdict: a phone gate that fails has to say whether the layout flag was
    // set, what the deck's display actually resolved to, and what order each child was given. Three
    // hosted runs failed this gate on numbers alone, and the numbers could not tell the three
    // possibilities (flag not set, display not flex, order not applied) apart.
    const deckNode = document.querySelector('.deck');
    const deckStyle = deckNode ? getComputedStyle(deckNode) : null;
    const orderOf = (node) => (node && getComputedStyle(node).order) || null;
    const rails = [...document.querySelectorAll('.deck .rail')].map((node) => {
      const box = node.getBoundingClientRect();
      return {
        label: node.getAttribute('aria-label'), top: Math.round(box.top), bottom: Math.round(box.bottom),
        width: Math.round(box.width), left: Math.round(box.left), order: orderOf(node),
      };
    });
    const stageNode = document.querySelector('.deck .stage');
    const stageStyle = stageNode ? getComputedStyle(stageNode) : null;
    const stage = stageNode ? stageNode.getBoundingClientRect() : null;
    const nav = document.querySelector('nav.nav');
    const navBox = nav ? nav.getBoundingClientRect() : null;
    const navStyle = nav ? getComputedStyle(nav) : null;
    const doc = document.documentElement;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const contentWidth = doc.clientWidth;
    const belowCore = core ? rails.every((rail) => rail.top >= Math.round(core.bottom) - 4) : false;
    // "Stacked" means every rail begins below the Core's bottom AND spans the content column - not
    // merely that it is narrower than the viewport.
    const fullWidth = rails.every((rail) => rail.width >= contentWidth * 0.8);
    return {
      viewport,
      core: core ? { top: Math.round(core.top), bottom: Math.round(core.bottom), width: Math.round(core.width), centreX: Math.round(core.left + core.width / 2) } : null,
      stage: stage ? { top: Math.round(stage.top), height: Math.round(stage.height), width: Math.round(stage.width) } : null,
      deck: deck ? { height: Math.round(deck.height), width: Math.round(deck.width) } : null,
      rails,
      stacked: belowCore && fullWidth,
      belowCore,
      fullWidth,
      // "The Core at the top" is the brief's phrase, and this is what it means in geometry: the Core
      // starts ABOVE every other element in the deck - the rails, and the panels that share the stage
      // with it. The first version of this check required the Core to be above the stage that CONTAINS
      // it, which is not a property any layout can have; the hosted run reported the correct layout
      // (stage 64..983, rails at 991 and 1,424, Core at 71) and a failing gate for four rounds.
      // `core` here is a DOMRect and has no closest(); the wrapper is looked up by selector. (The first
      // version wrote core.closest('.core-wrap') and the whole measuring pass threw on the laptop
      // viewport - a reminder that this code runs in the page, where a mistake is a page error and not
      // a lint warning.)
      coreFirst: core ? [...document.querySelectorAll('.deck > .rail, .deck .stage > *')]
        .filter((node) => node !== document.querySelector('.core-wrap'))
        .every((node) => Math.round(core.top) <= node.getBoundingClientRect().top + 4) : false,
      nav: navBox ? {
        top: Math.round(navBox.top),
        bottom: Math.round(navBox.bottom),
        height: Math.round(navBox.height),
        position: navStyle?.position ?? null,
        atBottom: Math.abs(navBox.bottom - viewport.height) <= 2,
        scrolls: navStyle?.overflowX === 'auto',
        items: nav.querySelectorAll('.nav-item').length,
      } : null,
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      horizontalOverflow: doc.scrollWidth > doc.clientWidth + 1,
      documentScrolls: doc.scrollHeight > window.innerHeight + 1,
      diagnose: {
        layoutFlag: document.body.dataset.layout ?? null,
        matchMedia720: typeof window.matchMedia === 'function'
          ? window.matchMedia('(max-width: 720px)').matches : 'no matchMedia',
        deckDisplay: deckStyle?.display ?? null,
        deckDirection: deckStyle?.flexDirection ?? null,
        stageOrder: orderOf(stageNode),
        stageDisplay: stageStyle?.display ?? null,
        stageBox: stageNode ? {
          top: Math.round(stageNode.getBoundingClientRect().top),
          bottom: Math.round(stageNode.getBoundingClientRect().bottom),
          height: Math.round(stageNode.getBoundingClientRect().height),
        } : null,
        stageChildren: stageNode ? [...stageNode.children].map((node) => {
          const box = node.getBoundingClientRect();
          return {
            tag: node.tagName.toLowerCase(), id: node.id || null, order: orderOf(node),
            top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height),
          };
        }) : null,
        deckChildren: deckNode ? [...deckNode.children].map((node) => {
          const box = node.getBoundingClientRect();
          return {
            tag: node.tagName.toLowerCase(), id: node.id || null, order: orderOf(node),
            top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height),
          };
        }) : null,
        deckOrder: orderOf(deckNode),
        coreWrapOrder: orderOf(document.querySelector('.core-wrap')),
      },
    };
  });
}

test.describe.configure({ mode: 'serial' });

test('T-46: the deck fits one viewport, the Core leads it, and every gate is measured rather than asserted', async () => {
  // Stated rather than inherited: this walk starts a server and a browser and measures three viewports.
  test.setTimeout(360_000);
  test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
  fs.mkdirSync(artifactDir, { recursive: true });

  const fixture = await startT46Ui();
  const browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
  run.browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  // THE OUTAGE WINDOW IS OPENED HERE BECAUSE IT HAS TO BE IN SCOPE FOR BOTH LISTENERS.
  //
  // A refused request surfaces twice: once on the requestfailed event, and once as a browser-generated CONSOLE
  // error ("Failed to load resource: net::ERR_CONNECTION_REFUSED"). L-100 closed the first door and left the
  // second open, so the next run failed 4/5 on console errors that were the walk's own outage. Same class of
  // bug, second door - which is why the fix is named where it is rather than repeated.
  // THE OUTAGE WINDOW IS DECLARED BEFORE BOTH LISTENERS, BECAUSE BOTH READ IT.
  //
  // Written first as three separate patches, and each one opened the same door in a different place: the
  // request listener, then the console listener, then the requests already in flight when the sockets reset.
  // Declared once, above both, so there is no third door.
  let serverDownAt = null;
  let serverUpAt = null;
  const refusedDuringOutage = [];
  // REQUESTS THAT WERE ALREADY OPEN WHEN THE WALK KILLED THE SERVER.
  //
  // Classifying by FAILURE time is not enough. `stopServer()` resets the connections that are open at that
  // instant, so a report the page asked for a moment earlier dies with ERR_CONNECTION_RESET even though it
  // was issued before the window opened. That is the walk's doing too - it killed the socket the page was
  // reading - and it failed the walk 1/5 as "failed requests: [{GET /api/mission-control, ERR_CONNECTION_RESET}]".
  //
  // Playwright reports the failure after the fact, so the set is snapshotted at the moment the outage begins
  // and membership in THAT snapshot is the excuse. A request opened after the outage started is not in it.
  const inFlight = new Set();
  const inFlightAtOutage = new Set();
  const consoleErrorsDuringOutage = [];
  const abortedStreams = [];
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // During the deliberate outage the browser MUST log a resource failure; that is the outage being observed.
    // Only resource-load failures are excused. A JS error, or a CSP violation, is never excused - the pattern is
    // exactly the network-failure wording and nothing wider.
    // STAGE D CLOSURE, 2026-12-10: the THIRD shape of the same failure.
    //
    // CI run 48594866497, flake hunt 5 of 5, failed this walk with
    // `console errors: Failed to load resource: net::ERR_SOCKET_NOT_CONNECTED`. That is the walk's own outage
    // again: it stops the server, and a request that was open when the socket went away surfaces under this
    // wording rather than CONNECTION_RESET. L-100 closed the requestfailed door; the next pass closed the
    // CONNECTION_REFUSED/CONNECTION_RESET doors; this closes the third. It is still exactly the network-failure
    // wording and nothing wider - a JS error or a CSP violation is never excused.
    const isResourceFailure = /^Failed to load resource: net::ERR_(CONNECTION_REFUSED|CONNECTION_RESET|EMPTY_RESPONSE|SOCKET_NOT_CONNECTED)/.test(text);
    if (serverDownAt !== null && serverUpAt === null && isResourceFailure) {
      consoleErrorsDuringOutage.push({ text, url: message.location()?.url ?? null });
      return;
    }
    consoleErrors.push(text);
  });
  page.on('pageerror', (error) => pageErrors.push(String(error?.message ?? error)));
  // THE WALK STOPS THE SERVER ON PURPOSE, SO REQUESTS REFUSED DURING THAT WINDOW ARE THE TEST'S DOING.
  //
  // PASS 3 verifies the Degraded transition by calling `fixture.stopServer()` and waiting up to 6 s for the
  // page to notice. Every request the page issues in that window is refused, correctly, because there is no
  // server - `ERR_CONNECTION_REFUSED`. Those were landing in `failedRequests` and failing the very last
  // assertion, which is why this test flaked rather than failed: the refusal only happens if the page
  // happens to poll during the outage.
  //
  // A request refused while the walk has deliberately taken the server down says nothing about the product.
  // A request refused at any other time says everything. The window is tracked explicitly and the two are
  // counted separately, the same way ERR_ABORTED already is.
  page.on('request', (request) => { inFlight.add(request); });
  page.on('requestfinished', (request) => { inFlight.delete(request); });
  page.on('requestfailed', (request) => {
    inFlight.delete(request);
    const error = request.failure()?.errorText ?? null;
    const entry = { method: request.method(), url: request.url(), error };
    const outageOpen = serverDownAt !== null && serverUpAt === null;
    const networkFailure = /ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE|ERR_NETWORK_CHANGED/.test(String(error));
    // Either it failed while the outage was open, or it was already open when the walk killed the server.
    // Both are the walk taking the server away; neither is the product failing.
    if (outageOpen && (networkFailure || inFlightAtOutage.has(request))) {
      refusedDuringOutage.push(entry);
      return;
    }
    // A reload cancels whatever the previous document had in flight: the SSE stream and the periodic
    // `refresh()` fan-out. That is ERR_ABORTED, it is what a reload is for, and it is counted separately
    // rather than filtered so the summary still says it happened. Its ceiling is pinned to the number of
    // reloads this walk performs, so a request that dies on its own cannot hide in this list.
    if (/ERR_ABORTED/.test(String(error))) abortedStreams.push(entry);
    else failedRequests.push(entry);
  });

  let shot = 0;
  // T-46 evidence pass: every screenshot carries the facts a reader needs to place it - viewport, mode
  // and view - because a PNG in an artifact with no metadata is a picture nobody can audit against.
  const screenshot = async (name, meta = {}) => {
    shot += 1;
    const file = path.join(artifactDir, `${String(shot).padStart(2, '0')}-${name}.png`);
    await page.screenshot({ path: file, fullPage: false });
    run.screenshots = shot;
    run.screens.push({
      name,
      file: path.relative(repoDir, file),
      bytes: fs.statSync(file).size,
      viewport: meta.viewport ?? { name: 'unknown', width: page.viewportSize()?.width ?? null, height: page.viewportSize()?.height ?? null },
      mode: meta.mode ?? null,
      view: meta.view ?? name,
    });
  };

  try {
    // =========================================================== PASS 1: MEASURE ===============
    for (const viewport of T46_VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      // Layout is measured after the transient boot reveal, not while it is opening. The explicit
      // fast path suppresses that reveal; the boot-specific passes below still exercise it for real.
      await page.goto(fixture.url('?quick=1'), { waitUntil: 'domcontentloaded', timeout: 30_000 });
      // The deck is live once the owner snapshot has been projected: an Idle or Awaiting Core is the
      // signal, and waiting for it is what keeps every measurement below from running against the
      // placeholder the page paints before the first read answers.
      await page.waitForFunction(
        () => /idle|awaiting/i.test(document.getElementById('core-state')?.textContent ?? ''),
        null,
        { timeout: 30_000 },
      );
      await page.waitForTimeout(350);

      const header = await measureHeader(page);
      const core = await measureCore(page);
      const document_ = await measureDocument(page);
      const commandBar = await measureCommandBar(page);
      const interiors = await measurePanelInteriors(page);
      // T-46 STEP A item 4 (2026-12-01): the two measurements the brief asks for and the walk did not
      // take - the visible-interactive counter (hard gate 15) and the largest non-Core element by area.
      const inventory = await measureFirstScreenInventory(page);
      const coreAnatomy = await measureCoreAnatomy(page);
      const mobile = viewport.mobile ? await measureMobile(page) : null;
      const contrast = await measureContrast(page, [
        '#core-caption', '#core-state', '.deck .panel h2', '#chat-text', '#connectivity',
        '.deck .panel li', '#briefing-status', '#session',
      ]);
      const measured = contrast.samples.filter((entry) => typeof entry.ratio === 'number');
      const minimum = measured.length > 0
        ? measured.reduce((min, entry) => Math.min(min, entry.ratio), Number.POSITIVE_INFINITY)
        : null;
      // T-46 evidence pass: the WORST sample, with the selector that produced it. A bare minimum says
      // the page passed; it does not say which text was closest to failing, and that is the number an
      // owner auditing contrast actually needs. `null` selectors stay in the list rather than being
      // dropped: a sample that could not be measured is a fact about the audit.
      const worst = measured.length > 0
        ? measured.reduce((low, entry) => (entry.ratio < low.ratio ? entry : low))
        : null;

      await screenshot(`viewport-${viewport.name}`, {
        viewport: { name: viewport.name, width: viewport.width, height: viewport.height },
        mode: await page.evaluate(() => document.body.dataset.mode ?? null),
        view: 'full-deck',
      });
      run.viewports.push({
        viewport, header, core, document: document_, commandBar, interiors, mobile, inventory, coreAnatomy,
        contrast: {
          minimum,
          samples: contrast.samples.length,
          missing: contrast.missing,
          worst: worst === null ? null : { selector: worst.selector, ratio: worst.ratio, colour: worst.colour ?? null },
        },
      });
      checkpoint(`measured-${viewport.name}`, {
        headerHeight: header.height, headerRows: header.rows,
        coreDeltaRatio: Number(core.deltaRatio.toFixed(4)),
        scrollHeight: document_.scrollHeight, innerHeight: document_.innerHeight,
        deckScreens: document_.deckScreens, barOnScreen: commandBar.onScreen,
      });
    }

    // The baseline, kept apart from the live rows: STEP 0's job is to say what was measured before
    // anything changed. Later steps append their own fields rather than editing these.
    run.baseline = run.viewports.map((row) => ({
      viewport: row.viewport.name,
      width: row.viewport.width,
      height: row.viewport.height,
      headerHeight: row.header.height,
      headerRows: row.header.rows,
      // T-46 STEP A (2026-12-01): every field is read defensively. Step A's own first CI run died here
      // with `Cannot read properties of undefined (reading 'filter')` at the baseline checkpoint, because
      // this block dereferenced `row.core.centre` and then a field the row did not carry. The writer has
      // always been total (see writeSummary); the baseline was not, and it killed the walk before any gate
      // was judged. A reporter must never be the reason a run has no report.
      coreCentre: row.core?.centre ?? null,
      coreDeltaRatio: Number.isFinite(row.core?.deltaRatio) ? Number(row.core.deltaRatio.toFixed(4)) : null,
      coreIsWidest: row.core?.isWidest ?? null,
      railsBeside: row.core?.railsBeside ?? null,
      scrollHeight: row.document?.scrollHeight ?? null,
      innerHeight: row.document?.innerHeight ?? null,
      documentScrolls: row.document?.documentScrolls ?? null,
      deckHeight: row.document?.deck?.height ?? null,
      deckScreens: row.document?.deckScreens ?? null,
      commandBarOnScreen: row.commandBar?.onScreen ?? null,
      commandBarDocked: row.commandBar?.dockedToBottom ?? null,
      commandBarPosition: row.commandBar?.position ?? null,
      panelsUnreachable: row.interiors?.unreachable?.length ?? null,
      // The STEP A verdicts. Each is the same function the fast suite drives with a broken fixture.
      interactiveCount: evaluateInteractiveCount(row.inventory?.interactive ?? []).count,
      interactiveMax: evaluateInteractiveCount(row.inventory?.interactive ?? []).max,
      interactiveCountOk: evaluateInteractiveCount(row.inventory?.interactive ?? []).ok,
      coreVerdict: evaluateCoreSize({
        box: row.core?.svgWidth ? { width: row.core.svgWidth, height: row.core.svgWidth } : null,
        viewport: row.viewport,
        largestOther: row.inventory?.largestOther ?? null,
        centre: row.core?.centre ?? null,
      }),
      documentVerdict: evaluateSceneDocumentFit({
        scrollHeight: row.document?.scrollHeight ?? null,
        innerHeight: row.document?.innerHeight ?? null,
        bodyOverflowY: row.document?.bodyOverflowY ?? 'visible',
        htmlOverflowY: row.document?.htmlOverflowY ?? 'visible',
        clippedInside: (row.interiors?.rows ?? []).reduce((sum, panel) => sum + Math.max(0, panel.clippedContent || 0), 0),
      }),
      panelVerdicts: (row.interiors?.rows ?? []).map((panel) => evaluatePanelReachability(panel)),
      mobileStacked: row.mobile ? row.mobile.stacked : null,
      navAtBottom: row.mobile ? row.mobile.nav?.atBottom ?? null : null,
      contrastMinimum: row.contrast && row.contrast.minimum !== null && row.contrast.minimum !== undefined
        ? Number(row.contrast.minimum.toFixed(2)) : null,
    }));
    checkpoint('baseline-recorded', run.baseline);

    // =========================================================== PASS 2: JUDGE =================
    // Soft assertions, so a red baseline reports every gate that failed. The label each one carries is
    // the sentence the report quotes.
    const gate = (ok, label, detail) => {
      run.gatesJudged.push({ gate: label, ok: Boolean(ok), detail });
      expect.soft(ok, `${label} — ${detail}`).toBe(true);
    };

    for (const row of run.viewports) {
      const { viewport, header, core, document: doc, commandBar, interiors, mobile, contrast } = row;
      const where = `${viewport.width}x${viewport.height}`;

      if (!viewport.mobile) {
        const headerVerdict = evaluateHeader({ height: header.height, rows: header.rows, viewport });
        gate(header.present === true, `header present @${where}`, 'a header element exists');
        gate(headerVerdict.ok === true && header.height <= T46_GATES.headerMaxHeightPx,
          `header height @${where}`, `${header.height}px must be <= ${T46_GATES.headerMaxHeightPx}px (${JSON.stringify(headerVerdict.failures)})`);
        gate(header.rows === 1, `header is one row @${where}`, `${header.rows} row(s)`);
        gate(header.overflowing.length === 0, `nothing overflows the header @${where}`, JSON.stringify(header.overflowing));
        gate(header.strip['clock'] === true && header.strip['mode'] === true && header.strip['connectivity'] === true,
          `header strip carries the live badges @${where}`, JSON.stringify(header.strip));
        gate(header.strip['core-state-compact'] === true && header.strip['latch-compact'] === true
          && header.strip['approvals-compact'] === true && header.strip['watchpoints-compact'] === true,
          `header strip carries core, latch, approvals, watchpoints @${where}`, JSON.stringify(header.strip));
        gate(header.popoverControls['measures-trigger'] === true,
          `the moved badges are reachable from the header @${where}`, JSON.stringify(header.popoverControls));

        gate(core.present === true, `Core present @${where}`, 'the Core exists');
        gate(core.deltaRatio <= T46_GATES.coreCentreToleranceRatio,
          `Core centred @${where}`,
          `centre x ${core.centre.x} vs viewport centre ${core.viewportCentre.x} = ${(core.deltaRatio * 100).toFixed(1)}% must be <= ${(T46_GATES.coreCentreToleranceRatio * 100)}%`);
        gate(core.isWidest === true, `Core is the widest element @${where}`,
          `Core svg is ${core.svgWidth}px, widest content box is ${JSON.stringify(core.widest)} (by ${core.largestBy}px)`);
        gate(core.railsBeside === true, `missions and alerts beside the Core @${where}`,
          JSON.stringify(core.rails.map((rail) => ({ label: rail.label, beside: rail.beside }))));

        gate(doc.documentScrolls === false, `the document does not scroll @${where}`,
          `scrollHeight ${doc.scrollHeight} vs innerHeight ${doc.innerHeight}`);
        gate(doc.deckScreens !== null && doc.deckScreens <= T46_GATES.deckMaxHeightScreens,
          `the deck fits one viewport @${where}`, `deck is ${doc.deckScreens} screens`);

        gate(commandBar.dockedToBottom === true, `the command bar is docked to the bottom @${where}`,
          `position ${commandBar.position}, bottom ${commandBar.box.bottom} of ${commandBar.viewport.height}`);
      } else {
        gate(header.present === true, `header present @${where}`, 'a header element exists');
        gate(header.height <= (T46_GATES.headerMaxHeightMobilePx ?? 44),
          `header height @${where}`, `${header.height}px must be <= ${T46_GATES.headerMaxHeightMobilePx ?? 44}px`);
      }

      gate(commandBar.present === true, `command bar present @${where}`, 'the bar exists');
      gate(commandBar.onScreen === true, `command bar visible without scrolling @${where}`,
        JSON.stringify(commandBar.box));
      gate(commandBar.formVisible === true && commandBar.textVisible === true,
        `the command input is paintable @${where}`, 'form and textarea have a box');

      // T-46 STEP B: all shared layout-gate verdicts are enforced as real assertions, using the exact
      // functions verified against deliberately broken fixtures in tests/t46-gate-integrity.test.js.
      const baselineRow = (run.baseline ?? []).find((entry) => entry.width === viewport.width
        && entry.height === viewport.height) ?? {};
      const failedPanels = (baselineRow.panelVerdicts ?? []).filter((verdict) => !verdict.ok);
      gate(failedPanels.length === 0,
        `every panel is reachable without silent clipping @${where}`,
        JSON.stringify(failedPanels.map((verdict) => ({ label: verdict.label, reason: verdict.reason }))));
      checkpoint(`panel-reachability-${where}`, {
        failed: failedPanels.map((verdict) => ({ label: verdict.label, reason: verdict.reason })),
        legacyUnreachable: interiors.unreachable.length,
      });

      const docVerdict = baselineRow.documentVerdict ?? evaluateDocumentFit({
        scrollHeight: doc?.scrollHeight, innerHeight: doc?.innerHeight, clippedInside: 0,
        bodyOverflowY: doc?.bodyOverflowY, htmlOverflowY: doc?.htmlOverflowY,
        bodyOverflow: doc?.bodyOverflow, htmlOverflow: doc?.htmlOverflow,
      });
      if (!viewport.mobile) {
        gate(docVerdict.ok === true,
          `unclamped document fits the viewport @${where}`,
          JSON.stringify({
            scrollHeight: docVerdict.scrollHeight,
            innerHeight: docVerdict.innerHeight,
            bodyClamped: docVerdict.bodyClamped,
            clippedInside: docVerdict.clippedInside,
            failures: docVerdict.failures,
          }));
      } else {
        gate(docVerdict.bodyClamped === false && docVerdict.clippedInside === 0,
          `mobile document is unclamped with zero silent clipping @${where}`,
          JSON.stringify({
            bodyClamped: docVerdict.bodyClamped,
            clippedInside: docVerdict.clippedInside,
            failures: docVerdict.failures,
          }));
      }
      checkpoint(`document-fit-${where}`, {
        ok: docVerdict.ok, scrolls: docVerdict.scrolls, bodyClamped: docVerdict.bodyClamped,
        clippedInside: docVerdict.clippedInside, failures: docVerdict.failures,
      });

      gate(Boolean(row.coreAnatomy?.present), `Core anatomy present @${where}`, 'Core reticle box and ancestors measured');
      if (row.coreAnatomy?.present) {
        const containment = evaluateCoreContainment({
          box: row.coreAnatomy.box, viewport: row.coreAnatomy.viewport, points: row.coreAnatomy.points,
        });
        const cardFree = evaluateCoreCardFree({ ancestors: row.coreAnatomy.ancestors });
        gate(containment.ok === true,
          `Core is fully contained and unoccluded @${where}`,
          `hit ${containment.pointsHit}/${containment.pointsExpected}, failures ${JSON.stringify(containment.failures)}`);
        gate(cardFree.ok === true,
          `Core has no card box around it @${where}`,
          JSON.stringify(cardFree.offenders));
        checkpoint(`core-anatomy-${where}`, {
          diameter: row.coreAnatomy.diameter,
          centre: row.coreAnatomy.centre,
          box: row.coreAnatomy.box,
          containmentOk: containment.ok,
          pointsHit: containment.pointsHit,
          pointsExpected: containment.pointsExpected,
          containmentFailures: containment.failures,
          cardFreeOk: cardFree.ok,
          cardOffenders: cardFree.offenders,
        });
      }

      const interactive = evaluateInteractiveCount(row.inventory?.interactive ?? []);
      const coreVerdict = baselineRow.coreVerdict ?? {};
      gate(interactive.count > 0 && interactive.ok === true,
        `first-screen interactive budget <= ${interactive.max} @${where}`,
        `${interactive.count}/${interactive.max} visible reachable control(s)`);
      gate(coreVerdict.ok === true,
        `Core diameter and visual dominance @${where}`,
        JSON.stringify({
          diameter: coreVerdict.diameter,
          expected: coreVerdict.expected,
          diameterRatio: coreVerdict.diameterRatio,
          areaRatio: coreVerdict.areaRatio,
          failures: coreVerdict.failures,
        }));
      checkpoint(`interactive-${where}`, {
        count: interactive.count, max: interactive.max,
        ok: interactive.ok, over: interactive.over,
        coreDiameter: coreVerdict.diameter ?? null, coreExpected: coreVerdict.expected ?? null,
        coreAreaRatio: coreVerdict.areaRatio ?? null,
        coreDiameterRatio: coreVerdict.diameterRatio ?? null,
      });
      gate(interiors.panels >= 4, `the deck still has its panels @${where}`, `${interiors.panels} panels`);

      const horizVerdict = evaluateHorizontalOverflow({
        scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth,
      });
      gate(doc.horizontalOverflow === false && horizVerdict.ok === true, `no horizontal overflow @${where}`,
        `${doc.scrollWidth} > ${doc.clientWidth}`);

      if (contrast.minimum !== null) {
        gate(contrast.minimum >= T46_GATES.contrastMin, `contrast @${where}`,
          `${contrast.minimum.toFixed(2)}:1 must be >= ${T46_GATES.contrastMin}:1`);
      }

      if (mobile) {
        gate(mobile.horizontalOverflow === false, 'no horizontal scroll on the phone',
          `${mobile.scrollWidth} > ${mobile.clientWidth}`);
        gate(mobile.coreFirst === true, 'the Core is at the top of the deck on the phone',
          'core top ' + (mobile.core ? mobile.core.top : 'absent')
          + ', rail tops ' + JSON.stringify(mobile.rails.map((rail) => rail.top))
          + ', stage panel tops ' + JSON.stringify((mobile.diagnose.stageChildren ?? [])
            .filter((child) => child.id).map((child) => [child.id, child.top])));
        gate(mobile.stacked === true, 'the cards are stacked full-width under the Core on the phone',
          `belowCore ${mobile.belowCore}, fullWidth ${mobile.fullWidth}`);
        gate(mobile.nav?.atBottom === true, 'the navigation is a bottom bar on the phone',
          JSON.stringify(mobile.nav));
      }
    }
    // Recorded as failures as well as soft assertions, so the summary alone says which gates were red:
    // the CI annotation reads this list, and a soft assertion that only lived in the test runner's
    // output would make a red run print a green notice.
    for (const entry of run.gatesJudged.filter((candidate) => candidate.ok === false)) {
      run.failures.push({ phase: 'gate', message: `${entry.gate} — ${entry.detail}` });
    }
    checkpoint('gates-judged', {
      judged: run.gatesJudged.length,
      failed: run.gatesJudged.filter((entry) => entry.ok === false).length,
    });


    // =========================================================== STEP 2: BOOT =================
    // The brief's boot gates, measured. A separate context, because "once per session" is a claim about
    // ONE session and this walk must be able to start a second one: a fresh context is a fresh
    // sessionStorage, which is exactly what a new tab is.
    checkpoint('boot-start', null);
    const bootRun = async (query, options = {}) => {
      const bootContext = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        reducedMotion: options.reducedMotion ? 'reduce' : 'no-preference',
      });
      const bootPage = await bootContext.newPage();
      const started = Date.now();
      await bootPage.goto(fixture.url(query), { waitUntil: 'domcontentloaded', timeout: 30_000 });
      // "Appeared" means a painted overlay, not an already-finished lifecycle record. A sequence that
      // finishes before this wait must not make the mid-boot isolation gate pass on no measurement.
      const appeared = await bootPage.waitForFunction(
        () => {
          const overlay = document.getElementById('hud-boot-sequence');
          if (!overlay) return false;
          const style = getComputedStyle(overlay);
          return overlay.hidden === false && style.display !== 'none' && style.visibility !== 'hidden';
        },
        null,
        { timeout: 15_000 },
      ).then(() => true).catch(() => false);
      return { bootContext, bootPage, started, appeared };
    };

    const sessionKey = 'apex.boot.shown';
    const readBoot = (bootPage) => bootPage.evaluate(() => {
      const overlay = document.getElementById('hud-boot-sequence');
      return {
        hidden: overlay ? overlay.hidden : null,
        outcome: overlay ? (overlay.dataset.outcome ?? null) : null,
        stepsRead: overlay ? Number(overlay.dataset.stepsRead ?? '0') : null,
        durationMs: overlay && overlay.dataset.durationMs ? Number(overlay.dataset.durationMs) : null,
        stepStates: overlay
          ? [...overlay.querySelectorAll('#hud-boot-steps li')].map((li) => li.getAttribute('data-boot-state'))
          : [],
        marker: (() => { try { return window.sessionStorage.getItem('apex.boot.shown'); } catch { return null; } })(),
        coreState: document.getElementById('core-state')?.textContent?.trim() ?? null,
        bodyCoreState: document.body.dataset.coreState ?? null,
        connectivity: document.getElementById('connectivity')?.textContent?.trim() ?? null,
      };
    });

    // (a) a fresh session on a seeded workstation: the sequence RUNS, from real sources, inside 4 s,
    // and isolates the viewport so underlying Deck chrome never bleeds through mid-boot (Defect 2).
    const first = await bootRun('');
    let midBootIsolation = null;
    if (first.appeared) {
      midBootIsolation = await first.bootPage.evaluate(() => {
        const overlay = document.getElementById('hud-boot-sequence');
        if (!overlay) return null;
        const style = getComputedStyle(overlay);
        const box = overlay.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const sampleCoords = [
          [24, 24],
          [Math.round(vw / 2), 24],
          [vw - 24, 24],
          [Math.round(vw / 2), Math.round(vh / 2)],
          [24, vh - 24],
          [vw - 24, vh - 24],
        ];
        const hitPoints = sampleCoords.map(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return {
            x,
            y,
            hitBoot: Boolean(hit && (hit === overlay || overlay.contains(hit))),
            hitTag: hit ? hit.tagName.toLowerCase() : null,
            hitId: hit?.id || null,
          };
        });
        const topChrome = ['.topbar', 'nav.nav', 'section.deck', 'section.command-bar']
          .map((sel) => document.querySelector(sel))
          .filter(Boolean)
          .reduce((maxZ, el) => {
            const z = Number.parseInt(getComputedStyle(el).zIndex, 10);
            return Number.isFinite(z) ? Math.max(maxZ, z) : maxZ;
          }, 0);
        return {
          present: true,
          hidden: overlay.hidden === true || style.display === 'none' || style.visibility === 'hidden',
          box: {
            left: Math.round(box.left),
            top: Math.round(box.top),
            right: Math.round(box.right),
            bottom: Math.round(box.bottom),
            width: Math.round(box.width),
            height: Math.round(box.height),
          },
          viewport: { width: vw, height: vh },
          backgroundColor: style.backgroundColor,
          opacity: Number.parseFloat(style.opacity),
          pointerEvents: style.pointerEvents,
          zIndex: Number.parseInt(style.zIndex, 10),
          hudMaxZIndex: topChrome,
          hitPoints,
        };
      });
      const bootShot = path.join(artifactDir, 'view-boot-midplay.png');
      await first.bootPage.screenshot({ path: bootShot, fullPage: false }).catch(() => null);
      if (fs.existsSync(bootShot)) {
        run.screens.push({
          name: 'view-boot-midplay',
          file: path.relative(repoDir, bootShot),
          bytes: fs.statSync(bootShot).size,
          viewport: { name: 'boot', width: 1280, height: 720 },
          mode: null,
          view: 'boot-sequence-mid-play',
        });
      }
    }
    const isolationFor = (measurement) => {
      if (!measurement) return null;
      return evaluateBootIsolation({
        active: measurement.present === true,
        hidden: measurement.hidden === true,
        box: measurement.box,
        viewport: measurement.viewport,
        backgroundColor: measurement.backgroundColor,
        opacity: measurement.opacity,
        pointerEvents: measurement.pointerEvents,
        zIndex: measurement.zIndex,
        hudMaxZIndex: measurement.hudMaxZIndex,
        hitPoints: measurement.hitPoints,
      });
    };
    run.boot = {
      firstSession: null,
      isolation: isolationFor(midBootIsolation),
      secondLoad: null,
      quick: null,
      forcedFailure: null,
      reducedMotion: null,
    };
    if (first.appeared) {
      const isolationVerdict = run.boot.isolation ?? isolationFor(midBootIsolation);
      gate(midBootIsolation?.hidden === false && isolationVerdict?.ok === true,
        'the boot overlay isolates the viewport with zero HUD chrome bleed-through',
        JSON.stringify({
          alpha: isolationVerdict.alpha,
          coversViewport: isolationVerdict.coversViewport,
          blocksPointer: isolationVerdict.blocksPointer,
          aboveChrome: isolationVerdict.aboveChrome,
          pointsHit: isolationVerdict.pointsHit,
          pointsExpected: isolationVerdict.pointsExpected,
          failures: isolationVerdict.failures,
        }));
      await first.bootPage.waitForFunction(
        () => {
          const overlay = document.getElementById('hud-boot-sequence');
          return overlay && (overlay.dataset.outcome === 'finished' || overlay.dataset.outcome === 'expired');
        },
        null,
        { timeout: 20_000 },
      ).catch(() => {});
      const state = await readBoot(first.bootPage);
      const elapsed = Date.now() - first.started;
      run.boot.firstSession = { ...state, wallMs: elapsed };
      gate(state.marker === '1', 'the boot sequence marks the session when it starts',
        'sessionStorage apex.boot.shown = ' + JSON.stringify(state.marker));
      // The session reveal is read-only, so it reads the two doctor checks and reports the three that
      // would have needed a write as not run. That is the honest shape: six rows, and a row that says
      // "not run" is a reading. The forced replay below is where all six are actually read, because a
      // forced replay IS a bootstrap and is allowed to write.
      gate(state.stepsRead === 6, 'the boot sequence reports all six subsystems',
        state.stepsRead + ' steps, states ' + JSON.stringify(state.stepStates));
      gate(state.stepStates.includes('unavailable'),
        'a read-only reveal reports the steps it did not run as not run',
        JSON.stringify(state.stepStates));
      gate(Array.isArray(state.stepStates) && state.stepStates.length > 0
        && state.stepStates.every((value) => ['ok', 'degraded', 'failed', 'unavailable'].includes(String(value))),
      'every boot step reports an honest state',
      JSON.stringify(state.stepStates));
      gate(state.durationMs !== null && state.durationMs <= T46_GATES.bootMaxMs,
        'the boot sequence finishes inside the budget',
        String(state.durationMs) + ' ms of ' + T46_GATES.bootMaxMs + ' ms (page clock)');
      gate(state.outcome === 'finished', 'the boot sequence finishes rather than expiring',
        String(state.outcome));
      // The overlay leaves, and the Core is the authoritative state again - not "dormant".
      gate(state.hidden === true, 'the boot overlay does not outlive the sequence', String(state.hidden));
      gate(String(state.bodyCoreState) !== 'dormant',
        'the Core returns to its authoritative state after boot', String(state.bodyCoreState));

      // (b) inside the SAME session, a reload does not replay it.
      await first.bootPage.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 });
      await first.bootPage.waitForTimeout(600);
      const second = await readBoot(first.bootPage);
      run.boot.secondLoad = second;
      gate(second.outcome !== 'finished' || second.hidden === true,
        'a reload in the same session does not replay the sequence',
        'outcome ' + JSON.stringify(second.outcome) + ', hidden ' + JSON.stringify(second.hidden) + ', wall replay ' + JSON.stringify(second.durationMs));
    } else {
      gate(false, 'the boot sequence runs on a fresh seeded session', 'the overlay never appeared');
    }
    await first.bootContext.close().catch(() => {});

    // (c) ?quick=1 is the owner's fast path: no sequence at all.
    const quick = await bootRun('?quick=1');
    await quick.bootPage.waitForTimeout(500);
    const quickState = await readBoot(quick.bootPage);
    run.boot.quick = quickState;
    gate(quickState.outcome === 'not-run' || quickState.hidden === true,
      '?quick=1 skips the boot sequence',
      'outcome ' + JSON.stringify(quickState.outcome) + ', hidden ' + JSON.stringify(quickState.hidden));
    gate(quickState.connectivity !== null && String(quickState.connectivity).length > 0,
      'a skipped boot still reports connectivity', String(quickState.connectivity));
    await quick.bootContext.close().catch(() => {});

    // (d) the forced failure is an ordinary failed read, not a fabricated success.
    const forced = await bootRun('?boot=fail');
    if (forced.appeared) {
      await forced.bootPage.waitForFunction(
        () => {
          const overlay = document.getElementById('hud-boot-sequence');
          return overlay && (overlay.dataset.outcome === 'finished' || overlay.dataset.outcome === 'expired');
        },
        null,
        { timeout: 20_000 },
      ).catch(() => {});
      const forcedState = await readBoot(forced.bootPage);
      run.boot.forcedFailure = forcedState;
      gate(forcedState.stepsRead === 6, 'a forced replay reads all six subsystems',
        forcedState.stepsRead + ' steps');
      gate(forcedState.stepStates.includes('failed'),
        'a failed bootstrap read reports a failed step, not a success',
        JSON.stringify(forcedState.stepStates));
      // The sequence is still bounded and still leaves: a failure is not a hang.
      gate(forcedState.hidden === true, 'a failed boot still leaves the screen', String(forcedState.hidden));
    } else {
      gate(false, 'the forced boot failure runs the sequence', 'the overlay never appeared');
    }
    await forced.bootContext.close().catch(() => {});

    // (e) reduced motion: no reveal pacing and no overlay - it is not an animation to sit through.
    const reducedBoot = await bootRun('', { reducedMotion: true });
    await reducedBoot.bootPage.waitForTimeout(700);
    const reducedState = await readBoot(reducedBoot.bootPage);
    run.boot.reducedMotion = reducedState;
    gate(reducedState.outcome === 'not-run' || reducedState.hidden === true,
      'reduced motion skips the boot overlay entirely',
      'outcome ' + JSON.stringify(reducedState.outcome));
    await reducedBoot.bootContext.close().catch(() => {});

    // (f) the flash ceiling. The overlay's own panel and steps are sampled for 1.2 s; the brief allows
    // 3 Hz, and 3 Hz is 4 changes in 1.2 s. Sampled live, from the browser's own computed style.
    const bootFlash = await (async () => {
      const flashContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const flashPage = await flashContext.newPage();
      await flashPage.goto(fixture.url('?boot=1'), { waitUntil: 'domcontentloaded', timeout: 30_000 });
      // The overlay is measured WHILE it is up, from inside the page: this waits for it to appear before
      // it starts sampling, because the first version sampled at a fixed 600 ms and by then a fast
      // sequence had already finished - it reported "0 changes, 0 animations" and that is a measurement
      // of nothing, not a pass. If the overlay never appears at all, the gate says that instead.
      const appeared = await flashPage.waitForFunction(
        () => {
          const overlay = document.getElementById('hud-boot-sequence');
          return Boolean(overlay && overlay.hidden === false);
        },
        null,
        { timeout: 10_000 },
      ).then(() => true).catch(() => false);
      const measured = appeared ? await flashPage.evaluate(async () => {
        const overlay = document.getElementById('hud-boot-sequence');
        if (!overlay) return { available: false, changes: 0, runs: 0 };
        const sample = () => {
          const style = getComputedStyle(overlay.querySelector('.hud-boot-panel') ?? overlay);
          return [style.opacity, style.backgroundColor, style.color, style.transform].join('/');
        };
        const animations = document.getAnimations ? document.getAnimations() : [];
        const runs = animations.length;
        let previous = sample();
        let changes = 0;
        const until = performance.now() + 1_200;
        while (performance.now() < until) {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const next = sample();
          if (next !== previous) { changes += 1; previous = next; }
        }
        return { available: true, changes, runs };
      }) : { available: false, changes: 0, runs: 0 };
      await flashContext.close().catch(() => {});
      return measured;
    })();
    run.boot.flash = bootFlash;
    // 3 Hz over 1.2 s is 3.6 changes; the ceiling is rounded up to 4.
    gate(bootFlash.available === true,
      'the boot overlay is on screen while its flash rate is measured',
      bootFlash.available === true ? 'sampled while visible' : 'the overlay had already gone: nothing measured');
    gate(bootFlash.available === true && bootFlash.changes <= 4,
      'the boot overlay does not flash faster than 3 Hz',
      bootFlash.changes + ' style changes in 1.2 s (ceiling 4), ' + bootFlash.runs + ' running animation(s)');

    checkpoint('boot-verified', run.boot);


    // =========================================================== STEP 3: PERSONA IDENTITY =====
    // Personas are runtime-derived. This browser path verifies the UI has no manual selector; command
    // dispatch refusal and identity mappings are covered at the router and scene data boundaries.
    checkpoint('persona-identity-start', null);
    run.personaIdentity = { selectorAbsent: false, lockdown: null, released: null };
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(fixture.url('?quick=1'), { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(() => /idle|awaiting/i.test(document.getElementById('core-state')?.textContent ?? ''), null, { timeout: 30_000 });
    run.personaIdentity.selectorAbsent = await page.locator('#mode-select').count() === 0;
    gate(run.personaIdentity.selectorAbsent, 'manual persona selector is absent',
      run.personaIdentity.selectorAbsent ? 'no selector in rendered UI' : 'manual mode selector remains');

    await fixture.lock();
    await page.waitForFunction(() => document.body.dataset.mode === 'lockdown', null, { timeout: 15_000 });
    run.personaIdentity.lockdown = await page.evaluate(() => document.body.dataset.mode);
    gate(run.personaIdentity.lockdown === 'lockdown', 'Lockdown overrides any runtime mode', String(run.personaIdentity.lockdown));
    await fixture.release();
    await page.waitForFunction(() => document.body.dataset.mode !== 'lockdown', null, { timeout: 15_000 });
    run.personaIdentity.released = await page.evaluate(() => document.body.dataset.mode);
    gate(run.personaIdentity.released === 'classic', 'release returns to the neutral theme', String(run.personaIdentity.released));
    checkpoint('persona-identity-verified', run.personaIdentity);


    // =========================================================== STEP 4: OVERLAY TAGS =========
    // Corner brackets are a claim that a thing on screen is a record, and which one. The gates below are
    // the brief's four: brackets only for real records, a tier of observed or inferred, a
    // data-evidence-id that resolves, and 0 with no data / N with N seeded / a cap that says +k more.
    checkpoint('tags-start', null);
    run.tags = {};
    await page.setViewportSize({ width: 1280, height: 720 });

    const readTags = () => page.evaluate(() => {
      const container = document.getElementById('memory-evidence');
      const tags = container ? [...container.querySelectorAll('.evidence-tag')] : [];
      return {
        hidden: container ? container.hidden : null,
        total: container ? Number(container.dataset.evidenceTotal ?? '0') : 0,
        drawn: container ? Number(container.dataset.evidenceDrawn ?? '0') : 0,
        more: container ? Number(container.querySelector('.evidence-more')?.dataset.evidenceMore ?? '0') : 0,
        ids: tags.map((tag) => tag.getAttribute('data-evidence-id')),
        tiers: tags.map((tag) => tag.getAttribute('data-evidence-tier')),
        corners: tags.map((tag) => tag.querySelectorAll('.evidence-corner').length),
        // A bracket must be visible to be a claim: a hidden one is not evidence of anything.
        visible: tags.filter((tag) => {
          const box = tag.getBoundingClientRect();
          const style = getComputedStyle(tag);
          return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
        }).length,
      };
    });

    // (a) with the seeded records: N tags, one per real record, every id resolvable.
    await page.goto(fixture.url('?quick=1'), { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(() => /idle|awaiting/i.test(document.getElementById('core-state')?.textContent ?? ''), null, { timeout: 30_000 });
    await page.evaluate(() => {
      const nav = [...document.querySelectorAll('nav .nav-item')].find((node) => node.dataset.view === 'memory');
      if (nav) nav.click();
    });
    await page.waitForTimeout(600);
    const seeded = await readTags();
    run.tags.seeded = seeded;
    const memoryCount = await page.evaluate(async () => {
      const response = await fetch('/api/timeline');
      const body = await response.json().catch(() => null);
      const items = body?.sources?.memory?.items;
      return Array.isArray(items) ? items.length : null;
    });
    run.tags.memoryRecords = memoryCount;
    gate(memoryCount !== null && memoryCount > 0, 'the walk has real memory records to frame',
      String(memoryCount) + ' record(s)');
    gate(seeded.drawn === seeded.total && seeded.total > 0,
      'every real record gets a bracket', `${seeded.drawn} drawn of ${seeded.total} total`);
    gate(seeded.visible === seeded.drawn && seeded.drawn > 0,
      'every bracket is visible, not merely present', `${seeded.visible} of ${seeded.drawn}`);
    gate(seeded.corners.every((count) => count === 4), 'every bracket is four corners',
      JSON.stringify([...new Set(seeded.corners)]));
    gate(seeded.tiers.every((tier) => tier === 'observed' || tier === 'inferred'),
      'every tier is observed or inferred, never a third word', JSON.stringify([...new Set(seeded.tiers)]));
    gate(seeded.ids.every((id) => typeof id === 'string' && id.length > 0),
      'every bracket carries a data-evidence-id', String(seeded.ids.length) + ' ids');
    // The id resolves: the record it names is one the server actually holds.
    const resolvable = await page.evaluate(async (ids) => {
      const response = await fetch('/api/memory');
      const body = await response.json().catch(() => null);
      const records = Array.isArray(body?.records) ? body.records : [];
      const known = new Set(records.map((record) => String(record.id)));
      return { checked: ids.length, resolved: ids.filter((id) => known.has(String(id))).length, known: known.size };
    }, seeded.ids);
    run.tags.resolvable = resolvable;
    gate(resolvable.checked > 0 && resolvable.resolved === resolvable.checked,
      'every data-evidence-id resolves to a record the server holds',
      `${resolvable.resolved} of ${resolvable.checked} (server holds ${resolvable.known})`);

    // T-46 evidence pass: the brackets as an IMAGE, captured here while the seeded sheet is on screen.
    // The gate above proves the ids resolve; only a picture shows what a corner bracket looks like on a
    // row, and this milestone had none - every bracket claim was a DOM read.
    {
      const tagsShot = path.join(artifactDir, 'view-tags-seeded.png');
      await page.screenshot({ path: tagsShot, fullPage: false }).catch(() => null);
      // The mode is read from the page's own state, not from a harness variable: body[data-mode] is what
      // the stylesheet keys on, so it is the only honest answer to "which mode is this a picture of".
      const shotMode = await page.evaluate(() => document.body.dataset.mode ?? null);
      if (fs.existsSync(tagsShot)) {
        run.screens.push({
          name: 'view-tags-seeded',
          file: path.relative(repoDir, tagsShot),
          bytes: fs.statSync(tagsShot).size,
          viewport: { name: 'tags', width: 1280, height: 720 },
          mode: shotMode,
          view: 'memory-evidence-tags',
          tags: seeded.ids.length,
        });
      }
    }
    // The tier has to agree with the record, one bracket at a time. The first version of this block
    // only asserted the tier was one of two words - and run 46284896531 published
    // `tiers ['inferred']` over a record the walk had seeded as user_fact, so the gate passed on a
    // screen where every bracket said the wrong thing. A word in a set is not a claim that is true.
    const tierAgreement = await page.evaluate(async (ids) => {
      const response = await fetch('/api/memory');
      const body = await response.json().catch(() => null);
      const records = Array.isArray(body?.records) ? body.records : [];
      const kindOf = new Map(records.map((record) => [String(record.id), String(record.kind ?? '')]));
      const drawn = [...document.querySelectorAll('#memory-evidence .evidence-tag')].map((tag) => ({
        id: tag.getAttribute('data-evidence-id'),
        tier: tag.getAttribute('data-evidence-tier'),
      }));
      const expected = (kind) => (kind === 'user_fact' ? 'observed' : 'inferred');
      return {
        checked: drawn.length,
        agreed: drawn.filter((tag) => expected(kindOf.get(String(tag.id))) === tag.tier).length,
        pairs: drawn.map((tag) => `${kindOf.get(String(tag.id))}->${tag.tier}`),
        tiers: [...new Set(drawn.map((tag) => tag.tier))],
      };
    }, seeded.ids);
    run.tags.tierAgreement = tierAgreement;
    gate(tierAgreement.checked > 0 && tierAgreement.agreed === tierAgreement.checked,
      'every tier agrees with the record it brackets',
      `${tierAgreement.agreed} of ${tierAgreement.checked} (${JSON.stringify(tierAgreement.pairs)})`);
    // And the walk must have something to disagree about: a single all-inferred screen cannot tell a
    // working tier rule from a constant.
    gate(tierAgreement.tiers.length === 2 || seeded.total < 2,
      'the walk brackets records of both tiers, so the rule is exercised',
      `tiers ${JSON.stringify(tierAgreement.tiers)} over ${seeded.total} record(s)`);

    // (b) with NO data: zero brackets, no placeholder, and the container hidden.
    const emptyPath = fixture.url('?quick=1');
    // The route is installed BEFORE the navigation, because the first read is what the page does on load:
    // the first version installed it after goto, so the page had already read the real records and the
    // "empty" case measured the seeded list. A mock that arrives after the fetch is not a mock.
    await page.route('**/api/timeline', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      // readApi() wraps a response as { ok: true, value: <body> }, and renderTimeline reads
      // result.value.sources. So the BODY is the value: one level, not two.
      body: JSON.stringify({ status: 'available', sources: { memory: { available: true, items: [] } }, items: [] }),
    }));
    await page.goto(emptyPath, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(() => /idle|awaiting/i.test(document.getElementById('core-state')?.textContent ?? ''), null, { timeout: 30_000 });
    await page.evaluate(() => {
      const nav = [...document.querySelectorAll('nav .nav-item')].find((node) => node.dataset.view === 'memory');
      if (nav) nav.click();
    });
    await page.waitForTimeout(900);
    const empty = await readTags();
    run.tags.empty = empty;
    gate(empty.drawn === 0 && empty.total === 0,
      'no records draws no brackets at all', `${empty.drawn} drawn, total ${empty.total}`);
    gate(empty.more === 0, 'no records draws no "+k more" badge', String(empty.more));
    gate(empty.hidden === true, 'the empty tag container is hidden, not an empty frame', String(empty.hidden));
    await page.unroute('**/api/timeline');

    // (c) the cap: more records than the cap draws the cap and says how many are behind it.
    await page.route('**/api/timeline', (route) => {
      const many = Array.from({ length: 30 }, (_, index) => ({
        id: 'mem_cap_' + String(index).padStart(3, '0'), kind: 'user_fact', at: '2026-11-19T00:00:00.000Z',
      }));
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'available', sources: { memory: { available: true, items: many } }, items: [] }),
      });
    });
    await page.goto(emptyPath, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(() => /idle|awaiting/i.test(document.getElementById('core-state')?.textContent ?? ''), null, { timeout: 30_000 });
    await page.evaluate(() => {
      const nav = [...document.querySelectorAll('.nav-item')].find((node) => node.dataset.view === 'memory');
      if (nav) nav.click();
    });
    await page.waitForTimeout(900);
    const capped = await readTags();
    run.tags.capped = capped;
    gate(capped.total === 30, '30 records are counted as 30', String(capped.total));
    // The cap is the CLIENT's constant, read from the page, and the fixture's expectation is asserted
    // against it. The first version compared a 6 in the fixture with a 12 in the product and failed a
    // gate whose text read "cap (6)" beside a drawn 12 - the gate was wrong and the product was right.
    const clientCap = await page.evaluate(() => window.__apexEvidenceTagCap ?? null);
    gate(clientCap === T46_GATES.overlayTagCap,
      'the walk and the client agree on the tag cap',
      `client ${clientCap}, fixture ${T46_GATES.overlayTagCap}`);
    gate(capped.drawn === clientCap,
      `30 records draw exactly the cap (${clientCap})`, String(capped.drawn));
    gate(capped.more === 30 - clientCap, 'the cap says how many are behind it',
      '+' + capped.more);
    await page.unroute('**/api/timeline');

    // (d) a record with no id is not framed: a bracket has to point at something.
    await page.route('**/api/timeline', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'available',
        sources: { memory: { available: true, items: [{ kind: 'user_fact' }, { id: 'mem_real_1', kind: 'user_fact' }] } },
        items: [],
      }),
    }));
    await page.goto(emptyPath, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(() => /idle|awaiting/i.test(document.getElementById('core-state')?.textContent ?? ''), null, { timeout: 30_000 });
    await page.evaluate(() => {
      const nav = [...document.querySelectorAll('.nav-item')].find((node) => node.dataset.view === 'memory');
      if (nav) nav.click();
    });
    await page.waitForTimeout(900);
    const mixed = await readTags();
    run.tags.mixed = mixed;
    gate(mixed.drawn === 1 && mixed.ids.includes('mem_real_1'),
      'a record with no id is not framed, and the one with an id is',
      `${mixed.drawn} drawn, ids ${JSON.stringify(mixed.ids)}`);
    await page.unroute('**/api/timeline');

    checkpoint('tags-verified', run.tags);

    // =========================================================== STEP 5: THE WORKSHOP =============
    // The brief's workshop gate: accept/reject, select, pan/zoom, path escape refused. The map draws a
    // stored sheet, so the walk composes one through the real route and then draws it.
    checkpoint('workshop-start', null);
    run.workshop = {};
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(fixture.url('?quick=1'), { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(() => /idle|awaiting/i.test(document.getElementById('core-state')?.textContent ?? ''), null, { timeout: 30_000 });

    // Declared before its first use: a const arrow used above its declaration is a temporal dead zone
    // error, and this file has already been bitten by a helper that lived in the wrong place.
    const openWorkshop = async () => {
      await page.evaluate(() => {
        const nav = [...document.querySelectorAll('.nav-item')].find((node) => node.dataset.view === 'workshop');
        if (nav) nav.click();
      });
      await page.waitForTimeout(700);
    };

    // A sheet with a cycle, an isolated component and a blank node: three properties the map must draw
    // or report, all of them declared by the caller.
    //
    // The sheet is composed through the REAL FORM, not a raw fetch. Every POST to this server requires
    // the x-apex-ui header the client's api() adds, and a hand-rolled fetch that omits it is a 403 that
    // says nothing about the product - the first version of this block did exactly that and reported
    // "the walk stores a sheet through the real route — 403 null". Driving the form is also the only
    // version that covers the path the owner actually uses.
    const composeThroughForm = async (fields) => page.evaluate(async (values) => {
      document.getElementById('workshop-title').value = values.title;
      document.getElementById('workshop-domain').value = values.domain;
      document.getElementById('workshop-budget').value = values.budget;
      document.getElementById('workshop-source').value = values.source;
      const form = document.getElementById('workshop-form');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const started = Date.now();
      let status = '';
      while (Date.now() - started < 15000) {
        status = document.getElementById('workshop-status')?.textContent ?? '';
        // "/stored:/" alone breaks out on the compose receipt, and the handler then runs the simulation and
        // overwrites the line - so the walk could return a status that no longer says which artifact exists.
        // The page now keeps the id in the line, and the walk waits for the composite state it actually
        // asserts on: a stored id AND the simulation outcome that follows it. A JSON error is terminal.
        if ((/stored:\s*ws-/.test(status) && /simulated:|simulation failed:/.test(status)) || /must be valid JSON/.test(status)) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return { status, stored: /stored:\s*(ws-[a-z0-9]+)/.exec(status)?.[1] ?? null };
    }, fields);

    await openWorkshop();
    const composed = await composeThroughForm({
      title: 'T-46 composition walk',
      domain: 'plan',
      budget: '12',
      source: JSON.stringify({
        components: [
          { id: 'api', label: 'API', kind: 'service', supply: 10, demand: 0, cost: 2 },
          { id: 'db', label: 'DB', kind: 'store', supply: 0, demand: 8, cost: 1 },
          { id: 'cache', label: 'Cache', kind: 'store' },
        ],
        connections: [
          { from: 'api', to: 'db', label: 'writes' },
          { from: 'db', to: 'api' },
        ],
        note: 'composed by the T-46 walk through the shipped form',
      }),
    });
    run.workshop.composed = composed;
    gate(typeof composed.stored === 'string' && composed.stored.length > 3,
      'the walk stores a sheet through the shipped form', `${composed.status}`);
    composed.artifactId = composed.stored;

    // The page publishes its bounds, and the fixture must agree with the page, not the other way
    // round: STEP 4's cap had two homes and the gate read the one the product did not use.
    const mapBounds = await page.evaluate(() => window.__apexWorkshopMapBounds ?? null);
    run.workshop.bounds = mapBounds;
    gate(mapBounds !== null && mapBounds.zoomMin === T46_GATES.workshopZoomMin && mapBounds.zoomMax === T46_GATES.workshopZoomMax,
      'the walk and the page agree on the map bounds',
      `page ${JSON.stringify(mapBounds)}, fixture ${T46_GATES.workshopZoomMin}..${T46_GATES.workshopZoomMax}`);

    const drawSheet = async (artifactId) => {
      const drawn = await page.evaluate(async (id) => {
        const select = document.getElementById('workshop-map-artifact');
        if (!select) return { error: 'no sheet selector' };
        // The selector is rebuilt by the refresh that follows a compose, and the form reports
        // "stored: ws-..." BEFORE that refresh runs. Setting select.value to an option that does not
        // exist yet is silently discarded by a real <select> - it falls back to '' - so the walk
        // dispatched a change for an empty id and then measured a map that had never been asked to
        // draw. That is the whole of run 46298535319's "0 node(s)": the walk, not the map.
        let waited = 0;
        while (![...select.options].some((option) => option.value === id) && waited < 15000) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          waited += 100;
        }
        const present = [...select.options].some((option) => option.value === id);
        if (!present) return { error: 'the sheet never appeared in the selector', options: [...select.options].map((o) => o.value) };
        select.value = id;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        // Wait for THIS sheet, not for "some nodes". A previous case leaves its own record drawn, so
        // "there are nodes on the plane" was already true before the change event - run 46431563113
        // read the blank case's two nodes and reported them as the real sheet's geometry. The page
        // publishes which artifact is on the plane; that is what is waited for.
        const started = Date.now();
        while (Date.now() - started < 8000) {
          const viewport = document.getElementById('workshop-map-viewport');
          if (viewport?.dataset.artifactId === id && document.getElementById('workshop-map-components')?.children.length > 0) break;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const settled = document.getElementById('workshop-map-viewport')?.dataset.artifactId ?? null;
        if (settled !== id) return { error: 'the map never settled on ' + id, settled };
        const nodes = [...document.querySelectorAll('#workshop-map-components .composition-node')];
        const links = [...document.querySelectorAll('#workshop-map-links .composition-link')];
        return {
          nodes: nodes.map((node) => ({
            id: node.dataset.compositionId,
            x: node.style.getPropertyValue('left'),
            y: node.style.getPropertyValue('top'),
            declared: node.dataset.declared,
          })),
          links: links.map((link) => ({ from: link.dataset.from, to: link.dataset.to, cycled: link.dataset.cycled })),
          status: document.getElementById('workshop-map-status')?.textContent ?? null,
          statusState: document.getElementById('workshop-map-status')?.dataset.state ?? null,
        };
      }, artifactId);
      return drawn;
    };

    const drawn = await drawSheet(composed.artifactId);
    run.workshop.drawn = drawn;
    gate(drawn.nodes?.length === 3, 'the map draws every declared component',
      `${drawn.nodes?.length} node(s): ${JSON.stringify((drawn.nodes ?? []).map((node) => node.id))}`);
    gate(drawn.links?.length === 2, 'the map draws every declared connection', `${drawn.links?.length} link(s)`);
    gate((drawn.links ?? []).filter((link) => link.cycled === 'true').length === 2,
      'the map marks the connections that form a cycle',
      JSON.stringify(drawn.links));
    // A sheet whose connection names a component it does not hold must say so. The compose route
    // refuses such a sheet at the backend, so the walk builds the report from the map's own renderer:
    // the point is that the map cannot silently drop a connection it was given.
    const orphanReport = await page.evaluate(() => {
      const layout = layoutComposition(compositionOf({
        components: [{ id: 'a', label: 'A', kind: 'service' }, { id: 'b', label: 'B', kind: 'store' }],
        connections: [{ from: 'a', to: 'b' }, { from: 'a', to: 'ghost' }],
      }));
      renderCompositionMap({
        artifactId: 'ws-orphan-case', title: 'orphan case',
        components: [{ id: 'a', label: 'A', kind: 'service' }, { id: 'b', label: 'B', kind: 'store' }],
        connections: [{ from: 'a', to: 'b' }, { from: 'a', to: 'ghost' }],
      });
      return {
        drawn: document.querySelectorAll('#workshop-map-links .composition-link').length,
        orphans: layout.orphans,
        status: document.getElementById('workshop-map-status')?.textContent ?? null,
        state: document.getElementById('workshop-map-status')?.dataset.state ?? null,
      };
    });
    run.workshop.orphanReport = orphanReport;
    gate(orphanReport.drawn === 1 && orphanReport.orphans.length === 1
      && orphanReport.orphans[0].to === 'ghost'
      && /not drawn, no such component/.test(orphanReport.status ?? '')
      && orphanReport.state === 'partial',
    'the map reports a connection to a component the sheet does not hold',
    `${orphanReport.drawn} drawn, orphans ${JSON.stringify(orphanReport.orphans)}, ${orphanReport.state}`);

    // The blank case, and what it is honestly a test OF.
    //
    // normalizeComposition defaults a missing supply/demand/cost to 0, so a STORED sheet can never
    // carry a component with no declared numbers - the walk asserted a state the backend does not
    // produce, and run 46302364814 reported ["true","true","true"] for it. The renderer still must not
    // invent numbers for a record it is handed without them, so the case is exercised where it can
    // occur: the map's own renderer, given a record that carries none. Both halves are gated, so the
    // report can say which one the backend guarantees and which one the map guarantees.
    const blankCase = await page.evaluate(() => {
      renderCompositionMap({
        artifactId: 'ws-blank-case', title: 'blank case',
        components: [{ id: 'declared', label: 'Declared', kind: 'service', supply: 4, demand: 0, cost: 0 },
          { id: 'blank', label: 'Blank', kind: 'store' }],
        connections: [],
      });
      const nodes = [...document.querySelectorAll('#workshop-map-components .composition-node')];
      const blank = nodes.find((node) => node.dataset.compositionId === 'blank');
      blank.click();
      return {
        declared: nodes.map((node) => node.dataset.compositionId + ':' + node.dataset.declared),
        numbers: blank.querySelector('.composition-node-numbers') ? blank.querySelector('.composition-node-numbers').textContent : null,
        selection: document.getElementById('workshop-map-selection')?.textContent ?? null,
        isolatedReported: /isolated/.test(document.getElementById('workshop-map-status')?.textContent ?? ''),
      };
    });
    run.workshop.blankCase = blankCase;
    gate(blankCase.declared.includes('blank:false') && blankCase.numbers === null
      && /no numbers for this component/.test(blankCase.selection ?? ''),
    'a node with no declared numbers is drawn blank rather than as three zeroes',
    JSON.stringify(blankCase));
    // And the backend's own rule, so the report states which side guarantees what.
    const storedNumbers = await page.evaluate(async (artifactId) => {
      const response = await fetch('/api/workshop/artifact?artifactId=' + encodeURIComponent(artifactId));
      const body = await response.json().catch(() => null);
      return (body?.artifact?.components ?? []).map((component) => component.id + ':'
        + [component.supply, component.demand, component.cost].join('/'));
    }, composed.artifactId);
    run.workshop.storedNumbers = storedNumbers;
    gate(storedNumbers.length === 3 && storedNumbers.every((entry) => !/:null|null|null$/.test(entry)),
      'a stored sheet always carries a number for every field, because the backend defaults it',
      JSON.stringify(storedNumbers));

    // Determinism, measured on the page: redraw the same sheet and the coordinates must be identical.
    // The two preceding cases drew DIFFERENT records, so the sheet is redrawn first - the first version
    // compared the real sheet against the cached orphan-case geometry and reported a difference that was
    // entirely its own doing.
    await drawSheet(composed.artifactId);
    const layoutFirst = await page.evaluate(() => [...document.querySelectorAll('#workshop-map-components .composition-node')]
      .map((node) => node.dataset.compositionId + ':' + node.style.getPropertyValue('left') + ',' + node.style.getPropertyValue('top')));
    await drawSheet(composed.artifactId);
    const layoutSecond = await page.evaluate(() => [...document.querySelectorAll('#workshop-map-components .composition-node')]
      .map((node) => node.dataset.compositionId + ':' + node.style.getPropertyValue('left') + ',' + node.style.getPropertyValue('top')));
    run.workshop.redrawn = { first: layoutFirst, second: layoutSecond };
    gate(JSON.stringify(layoutFirst) === JSON.stringify(layoutSecond),
      'the same sheet lays out to the same coordinates', `${JSON.stringify(layoutFirst)} vs ${JSON.stringify(layoutSecond)}`);

    // Selection: clicking a node selects exactly one, and the read names its declared numbers.
    //
    // The blank case above drew its own two-node record, so the real sheet is drawn again first. The
    // first version did not, and looked for 'db' on a map showing 'declared' and 'blank': the gate
    // reported `selected ["a:false","b:false"]` - a selection failure caused entirely by the case
    // before it. A gate that depends on the previous case's leftovers is not measuring the product.
    await drawSheet(composed.artifactId);
    const selection = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('#workshop-map-components .composition-node')];
      const target = nodes.find((node) => node.dataset.compositionId === 'db');
      if (target) target.click();
      return {
        ids: nodes.map((node) => node.dataset.compositionId),
        selected: nodes.map((node) => node.dataset.compositionId + ':' + node.getAttribute('aria-selected')),
        text: document.getElementById('workshop-map-selection')?.textContent ?? null,
        target: target ? true : false,
      };
    });
    run.workshop.selection = selection;
    gate(selection.target && selection.selected.filter((entry) => entry.endsWith(':true')).length === 1
      && /demand 8/.test(selection.text ?? ''),
    'selecting a component is a read that names its declared numbers',
    `ids ${JSON.stringify(selection.ids)}, ${JSON.stringify(selection.selected)}, ${selection.text}`);

    // T-46 evidence pass: the composition map as an IMAGE, taken with a part selected - which is the
    // state the evidence request names. The selection gate above proves one node carries aria-selected;
    // only a picture shows the ring, the drawn links and the gold cycle marking together.
    {
      const mapShot = path.join(artifactDir, 'view-workshop-selected.png');
      await page.screenshot({ path: mapShot, fullPage: false }).catch(() => null);
      const shotMode = await page.evaluate(() => document.body.dataset.mode ?? null);
      if (fs.existsSync(mapShot)) {
        run.screens.push({
          name: 'view-workshop-selected',
          file: path.relative(repoDir, mapShot),
          bytes: fs.statSync(mapShot).size,
          viewport: { name: 'workshop', width: 1280, height: 720 },
          mode: shotMode,
          view: 'workshop-composition-map-with-selection',
          // `selection.target` is a BOOLEAN (the gate reads `target ? true : false`), not an id - labelling
          // a column "selected: true" would be a wrong value in the right shape. The id the walk clicks is
          // the one asserted two lines above ('db'), and the node list proves it was present.
          selected: 'db',
        });
      }
    }

    // Zoom: the buttons move the scale and refuse at the bound with the bound named.
    const zoomed = await page.evaluate(async () => {
      const step = async (id, times) => {
        const button = document.getElementById(id);
        for (let index = 0; index < times; index += 1) button.click();
        await new Promise((resolve) => setTimeout(resolve, 30));
      };
      const read = () => ({
        zoom: document.getElementById('workshop-map-viewport')?.dataset.zoom ?? null,
        label: document.getElementById('workshop-map-zoom-label')?.textContent ?? null,
        plane: document.getElementById('workshop-map-plane')?.style.getPropertyValue('--composition-zoom') ?? null,
        status: document.getElementById('workshop-map-status')?.textContent ?? null,
        statusState: document.getElementById('workshop-map-status')?.dataset.state ?? null,
      });
      // Zoom the map to 100% first: a previous case may have left it elsewhere.
      document.getElementById('workshop-map-recenter').click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const start = read();
      await step('workshop-map-zoom-in', 12);
      const top = read();
      await step('workshop-map-zoom-out', 20);
      const bottom = read();
      document.getElementById('workshop-map-recenter').click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const recentred = read();
      return { start, top, bottom, recentred };
    });
    run.workshop.zoomed = zoomed;
    gate(Number(zoomed.start.zoom) === 1, 'the map starts at 100%', `${zoomed.start.zoom} (${zoomed.start.label})`);
    gate(Number(zoomed.top.zoom) === T46_GATES.workshopZoomMax,
      'zoom clamps at the top of its range', `${zoomed.top.zoom} must be ${T46_GATES.workshopZoomMax}`);
    gate(Number(zoomed.bottom.zoom) === T46_GATES.workshopZoomMin,
      'zoom clamps at the bottom of its range', `${zoomed.bottom.zoom} must be ${T46_GATES.workshopZoomMin}`);
    gate(zoomed.top.label === Math.round(T46_GATES.workshopZoomMax * 100) + '%',
      'the badge states the zoom the plane is actually using', `${zoomed.top.label} vs ${zoomed.top.plane}`);
    gate(zoomed.recentred.zoom === '1' && zoomed.recentred.status !== null
      && zoomed.recentred.label === '100%',
    'the recentre button returns the map to 100% and the centre', JSON.stringify(zoomed.recentred));

    // Pan: the arrow keys move the plane, and a drag past the bound is clamped and named.
    const panned = await page.evaluate(async () => {
      const viewport = document.getElementById('workshop-map-viewport');
      const read = () => ({
        panX: viewport.dataset.panX, panY: viewport.dataset.panY,
        planeX: document.getElementById('workshop-map-plane').style.getPropertyValue('--composition-pan-x'),
        status: document.getElementById('workshop-map-status').textContent,
        statusState: document.getElementById('workshop-map-status').dataset.state,
      });
      document.getElementById('workshop-map-recenter').click();
      viewport.focus();
      viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
      const keyed = read();
      for (let index = 0; index < 20; index += 1) {
        viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
      const clamped = read();
      document.getElementById('workshop-map-recenter').click();
      return { keyed, clamped };
    });
    run.workshop.panned = panned;
    gate(Number(panned.keyed.panX) === 40 && Number(panned.keyed.panY) === 40,
      'an arrow key pans by one step', `${panned.keyed.panX}, ${panned.keyed.panY}`);
    gate(Number(panned.clamped.panX) === 400 && /clamped to the map bounds/.test(panned.clamped.status)
      && panned.clamped.statusState === 'refused',
    'panning past the bound is refused and named', JSON.stringify(panned.clamped));

    // Accept: refused before the request while the ledger holds no verification for this content.
    const acceptance = await page.evaluate(() => {
      const accept = document.getElementById('workshop-accept');
      const reject = document.getElementById('workshop-reject');
      return {
        acceptDisabled: accept.disabled, acceptTitle: accept.title, rejectDisabled: reject.disabled,
        drawnId: state.compositionMap.artifactId, drawnNodes: state.compositionMap.last?.nodes?.length ?? 0,
      };
    });
    run.workshop.acceptance = acceptance;
    // The precondition is asserted, not assumed: the first version of this gate ran with nothing drawn
    // and read the tooltip "Draw a sheet first." - a true statement about a state the gate was not
    // examining, and a pass for the wrong reason.
    gate(acceptance.drawnId === composed.artifactId && acceptance.drawnNodes === 3,
      'the sheet is drawn before its decisions are examined', JSON.stringify(acceptance));
    gate(acceptance.acceptDisabled === true && /verification/.test(acceptance.acceptTitle),
      'accepting an unverified sheet is refused before the request', JSON.stringify(acceptance));
    gate(acceptance.rejectDisabled === false, 'declining one is not', JSON.stringify(acceptance));

    // Decline: recorded with the reason the owner typed, and visible afterwards in the selector.
    const declined = await page.evaluate(async (artifactId) => {
      document.getElementById('workshop-decline-reason').value = 'refused in the T-46 walk: the cycle is real';
      document.getElementById('workshop-reject').click();
      const started = Date.now();
      let text = '';
      while (Date.now() - started < 8000) {
        text = document.getElementById('workshop-decision-status')?.textContent ?? '';
        if (/Declined/.test(text)) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const option = [...document.querySelectorAll('#workshop-map-artifact option')]
        .find((entry) => entry.value === artifactId) ?? null;
      const response = await fetch('/api/workshop?limit=20');
      const body = await response.json().catch(() => null);
      const entry = (body?.verificationSummary?.entries ?? []).find((row) => row.artifactId === artifactId) ?? null;
      return { text, optionState: option?.dataset.state ?? null, optionText: option?.textContent ?? null, decline: entry?.decline ?? null };
    }, composed.artifactId);
    run.workshop.decided = declined;
    gate(/Declined/.test(declined.text), 'declining a sheet records the reason the owner typed', declined.text);
    gate(declined.decline?.reason === 'refused in the T-46 walk: the cycle is real',
      'the reason is the one that was typed, not a default', JSON.stringify(declined.decline));
    gate(declined.optionState === 'declined', 'the selector says the sheet was declined', `${declined.optionState} ${declined.optionText}`);

    // Accepting after a decline is allowed (a decline is a decision, not a tombstone), but it is still
    // refused while the ledger holds no passing verification.
    const acceptAfterDecline = await page.evaluate(() => document.getElementById('workshop-accept').disabled);
    gate(acceptAfterDecline === true, 'a decline does not make an unverified sheet acceptable', String(acceptAfterDecline));

    // Path escape: the backend refuses it, and the refusal is a refusal rather than a silent read.
    //
    // The gate asserts the STATUS and that nothing was returned, not a particular error code. The
    // reader reports an escape as ACCESS_DENIED through the controller; WORKSPACE_PATH_ESCAPE belongs
    // to the git capability and to a different route. Pinning the code I guessed would have been a
    // gate that fails on a refusal that worked, which is the same mistake as a cap with two homes.
    // The probe runs on the CONTEXT's request client, not from inside the page. Chrome logs every
    // non-2xx fetch as "Failed to load resource", and the walk's console gate counts that as an error -
    // so a refusal proven from the page would fail the run that proves it. This is the same shape as
    // the T-45 lesson: a status cannot silence a console gate, so the request must not go through it.
    const escape = [];
    for (const probe of ['../../etc/passwd', '/etc/passwd', '..\\..\\windows\\system32\\drivers\\etc\\hosts']) {
      const response = await context.request.get(fixture.url('api/workshop/file') + '&path=' + encodeURIComponent(probe),
        { headers: { authorization: fixture.headers.authorization } });
      const body = await response.json().catch(() => null);
      escape.push({
        probe,
        status: response.status(),
        code: body?.code ?? null,
        // A refusal must not carry file content. The key is the absence of a body field, not the
        // presence of an error string.
        returnedContent: typeof body?.content === 'string' && body.content.length > 0,
      });
    }
    run.workshop.escape = escape;
    gate(escape.every((entry) => entry.status === 403 && entry.returnedContent === false),
      'a path outside the workspace is refused by the backend',
      JSON.stringify(escape));

    // A record that carries counts and no components cannot be drawn. The listing route returns
    // exactly that shape, so the walk hands one to the map's own renderer and asserts the refusal:
    // a map built from a count would have drawn three nodes it had never seen.
    const summaryOnly = await page.evaluate(() => {
      const summary = { artifactId: 'ws-summary-only', title: 'a summary', components: 3, connections: 2 };
      const before = document.querySelectorAll('#workshop-map-components .composition-node').length;
      renderCompositionMap(summary);
      return {
        before,
        after: document.querySelectorAll('#workshop-map-components .composition-node').length,
        state: document.getElementById('workshop-map-status')?.dataset.state ?? null,
        text: document.getElementById('workshop-map-status')?.textContent ?? null,
      };
    });
    run.workshop.summaryOnly = summaryOnly;
    gate(summaryOnly.before === 3 && summaryOnly.after === 0 && summaryOnly.state === 'refused'
      && /will not invent them/.test(summaryOnly.text ?? ''),
    'a summary without its components is refused', JSON.stringify(summaryOnly));

    checkpoint('workshop-verified', run.workshop);

    // =========================================================== PASS 3: BEHAVIOUR =============
    // The pass may change the layout. It may not change what the deck promises: the owner stream beats,
    // Degraded arrives inside two seconds when the stream stops, and the deck recovers on reconnect.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(fixture.url(), { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(() => /idle|awaiting/i.test(document.getElementById('core-state')?.textContent ?? ''), null, { timeout: 30_000 });

    const heartbeat = await page.evaluate(async () => {
      const controller = new AbortController();
      const started = Date.now();
      let beats = 0;
      let firstBeatMs = null;
      const response = await fetch('/api/events', { headers: { accept: 'text/event-stream' }, signal: controller.signal });
      if (!response.ok || !response.body) return { ok: false, status: response.status, beats: 0, firstBeatMs: null };
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = '';
      while (beats < 3 && Date.now() - started < 12_000) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        const seen = text.split('\n').filter((line) => line.startsWith('event:')).length;
        if (seen > beats && firstBeatMs === null) firstBeatMs = Date.now() - started;
        beats = seen;
      }
      controller.abort();
      return { ok: true, beats, firstBeatMs, elapsedMs: Date.now() - started };
    });
    run.behaviour = { heartbeat };
    expect.soft(heartbeat.ok, `the owner stream opened: ${JSON.stringify(heartbeat)}`).toBe(true);
    expect.soft(heartbeat.beats, `the owner stream beat: ${JSON.stringify(heartbeat)}`).toBeGreaterThanOrEqual(1);

    // The outage window opens HERE. Everything refused from this instant until the restart is the walk's
    // own doing and is counted in `refusedDuringOutage`, never in `failedRequests`.
    serverDownAt = Date.now();
    // Snapshot BEFORE the sockets close, so a read that dies with the socket is attributable to the walk.
    for (const live of inFlight) inFlightAtOutage.add(live);
    await fixture.stopServer();
    const stoppedAt = Date.now();
    await page.waitForFunction(() => /degraded/i.test(document.getElementById('core-state')?.textContent ?? ''), null, { timeout: 6_000 });
    const degradedAfterMs = Date.now() - stoppedAt;
    run.behaviour.degradedAfterMs = degradedAfterMs;
    expect.soft(degradedAfterMs, `Degraded took ${degradedAfterMs} ms`).toBeLessThanOrEqual(2_000);
    run.behaviour.connectivityWhileDegraded = (await page.locator('#connectivity').textContent())?.trim() ?? null;

    await fixture.restart();
    await page.waitForFunction(() => /idle|awaiting/i.test(document.getElementById('core-state')?.textContent ?? ''), null, { timeout: 25_000 });
    // The outage window closes only once the page is CONNECTED again, so a request issued during the
    // reconnect handshake cannot slip into the product-defect list either.
    serverUpAt = Date.now();
    run.behaviour.recoveredConnectivity = (await page.locator('#connectivity').textContent())?.trim() ?? null;
    run.behaviour.recoveredCore = (await page.locator('#core-state').textContent())?.trim() ?? null;
    expect.soft(run.behaviour.recoveredConnectivity).toBe('Connected');
    checkpoint('behaviour-verified', run.behaviour);

    // =========================================================== PASS 4: NOTHING BROKE =========
    expect.soft(pageErrors, `uncaught exceptions: ${pageErrors.join(' | ')}`).toEqual([]);
    expect.soft(consoleErrors, `console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    expect.soft(failedRequests.filter((entry) => !/favicon/.test(entry.url)), `failed requests: ${JSON.stringify(failedRequests)}`).toEqual([]);
    // Each reload cancels the stream plus the refresh fan-out; the allowance is the reload count times
    // (1 + 24), the same ceiling the T-45 walk pinned after it misreported 23 cancelled reads.
    const reloads = T46_VIEWPORTS.length + 2;
    expect.soft(abortedStreams.length, `reload-cancelled requests: ${abortedStreams.length} (ceiling ${reloads * 25})`)
      .toBeLessThanOrEqual(reloads * 25);
    run.abortedStreams = abortedStreams.length;
    run.refusedDuringOutage = refusedDuringOutage.length;
    // Published so the number is visible rather than merely excluded: a page that hammered the dead server
    // hundreds of times during a 6 s outage would be a real finding even though each refusal was expected.
    // The outage is bounded by the 2 s Degraded deadline plus the reconnect wait, and the page's refresh
    // fan-out is 1 stream + 24 reads. A ceiling of 600 is generous by an order of magnitude and still finite:
    // it catches a retry storm, which is the only thing this number can legitimately reveal.
    expect.soft(refusedDuringOutage.length, `requests refused during the deliberate outage: ${refusedDuringOutage.length}`)
      .toBeLessThanOrEqual(600);
    // Console errors from the same outage, counted and published the same way. Excused only while the window is
    // open AND only for network-failure wording, so a CSP violation or an uncaught exception still fails here.
    run.consoleErrorsDuringOutage = consoleErrorsDuringOutage.length;
    expect.soft(consoleErrorsDuringOutage.length, `console errors logged during the deliberate outage: ${consoleErrorsDuringOutage.length}`)
      .toBeLessThanOrEqual(600);
    run.consoleErrors = consoleErrors;
    run.pageErrors = pageErrors;
    run.failedRequests = failedRequests;
    checkpoint('complete', { screenshots: run.screenshots, gates: run.gatesJudged.length });
  } catch (error) {
    run.failures.push({ phase: run.lastPhase, message: String(error?.message ?? error) });
    checkpoint('failed', String(error?.message ?? error));
    throw error;
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    await fixture.stop().catch(() => {});
    writeSummary();
  }
});
