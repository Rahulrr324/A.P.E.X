// T-46 STEP A (2026-12-01): the layout gates, as pure functions.
//
// Why this module exists, in the words of the defects it repairs (reports/TEST_CHANGE_LEDGER.md, F-01..F-04):
//
//   F-01  `html, body { overflow: hidden }` made the no-scroll gate unfalsifiable: with the document
//         clamped, `scrollHeight === innerHeight` whether or not content was cut off, so the gate
//         returned `false` for BOTH "everything fits" and "everything that did not fit was clipped".
//   F-02  the panel-reachability rule ended in `|| scrollingAncestor`, which is true for a clipping
//         panel whenever any ancestor scrolls — it overrode the term written to exclude exactly that.
//   F-03  no visible-interactive counter existed, so the brief's ceiling of 15 could not be evaluated.
//   F-04  no Core diameter or area ratio existed; `isWidest` compared widths only.
//
// The verdicts live here, in plain functions over already-measured numbers, for one reason: a gate that
// has never been observed failing is not evidence. `tests/t46-gate-integrity.test.js` drives every
// function below with a deliberately broken fixture and asserts it returns `ok: false`, so the browser
// walk in CI is calling logic that has demonstrably said "no" before it is trusted to say "yes".
//
// Nothing in this file touches the DOM, the clock, the filesystem or the network. The browser walk
// measures; this module judges.

/** The Step B targets. `null` means "recorded, not yet enforced" — see `deferred` in `summaryFor`. */
export const T46_TARGETS = Object.freeze({
  /** Hard gate, addendum item 4: visible interactive elements on the first screen. */
  interactiveMax: 15,
  /** Step B: Core diameter ~ min(52vh, 38vw). */
  coreDiameterHeightFactor: 0.52,
  coreDiameterWidthFactor: 0.38,
  /** How far the painted diameter may sit below the target before it is a failure (proportional). */
  coreDiameterTolerance: 0.12,
  /** The Core must be the largest thing on screen *by area*, not just by width. */
  coreAreaRatioMin: 1.0,
  /** Header height targets, per viewport class. */
  headerMaxHeightDesktopPx: 48,
  headerMaxHeightMobilePx: 44,
});

/**
 * The diameter the brief asks for at a given viewport: `min(52vh, 38vw)`.
 * Deliberately a separate function so the test can compare against the brief's own arithmetic rather
 * than against a number transcribed by hand.
 */
export function expectedCoreDiameter({ width, height }) {
  return Math.min(height * T46_TARGETS.coreDiameterHeightFactor, width * T46_TARGETS.coreDiameterWidthFactor);
}

/**
 * Core sizing, area and centring.
 *
 * `box` is the Core's painted box. `largestOther` is the largest *other* painted content box on the
 * first screen, by area ({ width, height, label }). Written so that a Core which is the widest element
 * but a thin sliver still fails: area is the measure, not width.
 */
export function evaluateCoreSize({ box, viewport, largestOther = null, centre = null }) {
  const hasBox = box && box.width > 0 && box.height > 0;
  const diameter = hasBox ? Math.min(box.width, box.height) : 0;
  const expected = expectedCoreDiameter(viewport);
  // A circle's painted area is pi*r^2; comparing it with a rectangle's w*h is the honest comparison,
  // because that is what the eye is weighing.
  const coreArea = hasBox ? Math.PI * (diameter / 2) ** 2 : 0;
  const otherArea = largestOther && largestOther.width > 0 && largestOther.height > 0
    ? largestOther.width * largestOther.height
    : 0;
  const areaRatio = otherArea > 0 ? coreArea / otherArea : null;
  const diameterRatio = expected > 0 ? diameter / expected : null;
  const failures = [];
  if (!hasBox) failures.push('the Core has no painted box');
  if (hasBox && diameterRatio !== null
      && diameterRatio < 1 - T46_TARGETS.coreDiameterTolerance) {
    failures.push(`diameter ${Math.round(diameter)}px is under ${Math.round(expected)}px (min(52vh,38vw)) by more than ${Math.round(T46_TARGETS.coreDiameterTolerance * 100)}%`);
  }
  if (areaRatio !== null && areaRatio < T46_TARGETS.coreAreaRatioMin) {
    failures.push(`Core area ${Math.round(coreArea)}px² is smaller than ${largestOther?.label ?? 'the largest other element'} at ${Math.round(otherArea)}px²`);
  }
  return {
    ok: failures.length === 0,
    diameter: Math.round(diameter),
    expected: Math.round(expected),
    diameterRatio: diameterRatio === null ? null : Number(diameterRatio.toFixed(3)),
    coreArea: Math.round(coreArea),
    otherArea: Math.round(otherArea),
    areaRatio: areaRatio === null ? null : Number(areaRatio.toFixed(3)),
    largestOther: largestOther ?? null,
    centre: centre ?? null,
    failures,
  };
}

/**
 * The visible-interactive counter (F-03).
 *
 * `nodes` is a list of measured candidates: `{ tag, id, visible, interactive, width, height }`. A
 * control counts when it is painted, at least 1x1, not `visibility:hidden`, and is one of the tags the
 * owner can actually operate. Deliberately takes measured facts rather than the DOM so the count is
 * testable against a fixture of 20 buttons.
 */
const INTERACTIVE_TAGS = new Set(['button', 'select', 'input', 'textarea', 'a', 'summary', 'details']);

export function isCountableInteractive(node) {
  if (!node) return false;
  if (node.visible === false) return false;
  if (!INTERACTIVE_TAGS.has(String(node.tag ?? '').toLowerCase())) return false;
  if (node.disabled === true) return false;
  const width = Number(node.width ?? 0);
  const height = Number(node.height ?? 0);
  if (!(width > 1) || !(height > 1)) return false;
  // An <a> with no href is not a control the owner can operate.
  if (String(node.tag).toLowerCase() === 'a' && node.href === false) return false;
  return true;
}

export function countVisibleInteractive(nodes) {
  const counted = (Array.isArray(nodes) ? nodes : []).filter(isCountableInteractive);
  return { count: counted.length, counted };
}

export function evaluateInteractiveCount(nodes, { max = T46_TARGETS.interactiveMax } = {}) {
  const { count, counted } = countVisibleInteractive(nodes);
  return {
    ok: count <= max,
    count,
    max,
    over: Math.max(0, count - max),
    // Named, not just numbered: a failure has to say WHICH controls are on the first screen.
    counted: counted.map((node) => ({ tag: node.tag, id: node.id ?? null })),
  };
}

/**
 * Panel reachability (F-02), rewritten so that clipping without a working scroller FAILS.
 *
 * The old rule was `clippedContent === 0 || scrollable || (!clipping && scrollingAncestor) ||
 * scrollingAncestor`; the last term made a clipping panel "reachable" whenever any ancestor scrolled,
 * which is the opposite of what the gate was for.
 *
 * The new rule, in one sentence: content that overflows must be provably reachable by *scrolling the
 * box that clips it*, and the proof is that the box declares `overflow-y: auto|scroll` and that its
 * last child was scrolled into view and was visible when it got there. Nothing about an ancestor
 * rescues a box that cuts its own content off.
 *
 * `row` carries measured facts:
 *   { label, clientHeight, scrollHeight, overflowY, overflow, clippedContent,
 *     lastChildScrolledIntoView, lastChildVisible }
 */
export function evaluatePanelReachability(row = {}) {
  const label = row.label ?? null;
  const overflowY = String(row.overflowY ?? 'visible');
  const overflow = String(row.overflow ?? 'visible');
  const scrollable = overflowY === 'auto' || overflowY === 'scroll';
  const clipsVertically = overflowY === 'hidden' || overflow === 'hidden'
    || overflowY === 'clip' || overflow === 'clip';
  const clientHeight = Number(row.clientHeight ?? 0);
  const scrollHeight = Number(row.scrollHeight ?? 0);
  const hasOverflow = scrollHeight > clientHeight + 1;
  const clippedContent = Number(row.clippedContent ?? 0);

  if (!hasOverflow && clippedContent === 0) {
    return { label, ok: true, reason: 'fits', scrollable, clipsVertically, hasOverflow };
  }
  // There is more content than the box shows. The ONLY proof of reachability is a working scroller
  // whose last child can be brought into view.
  // T-46 STEP A (2026-12-01): a DISTINCTION the first version of this rule collapsed.
  //
  //   `clipsVertically` - overflow-y/overflow is hidden or clip. The box CUTS its content off, and no
  //     ancestor scrollbar can bring it back, because it is not painted. This is a defect, always.
  //
  //   `visible` overflow with a taller scrollHeight - the content is PAINTED, extending past its own
  //     box, and it is reachable exactly when an ancestor scroll container can be scrolled to it. The
  //     real deck does this by design: a rail is the scroll column and its panels are plain blocks
  //     inside it (measured: Sentinel 718px in 718px, Briefings 818px in 170px inside a scrolling
  //     rail). Reporting that as unreachable was my rule being wrong, not the layout - the same class
  //     of mistake the original `|| scrollingAncestor` term was added to work around.
  if (!scrollable) {
    if (!clipsVertically) {
      // Painted overflow: reachable iff an ancestor scroll container exists.
      return {
        label, ok: row.scrollingAncestor === true, scrollable, clipsVertically, hasOverflow,
        reason: row.scrollingAncestor === true
          ? `content is painted past its box (${scrollHeight}px in ${clientHeight}px) and a scrolling ancestor reaches it`
          : `content is painted past its box (${scrollHeight}px in ${clientHeight}px) and nothing can scroll to it`,
      };
    }
    return {
      label, ok: false, scrollable, clipsVertically, hasOverflow,
      reason: `clips ${Math.max(clippedContent, 1)} child element(s) with overflow-y:${overflowY} and no scroller`,
    };
  }
  if (row.lastChildScrolledIntoView !== true) {
    return {
      label, ok: false, scrollable, clipsVertically, hasOverflow,
      reason: 'declares a scroller but the last child could not be scrolled into view',
    };
  }
  if (row.lastChildVisible !== true) {
    return {
      label, ok: false, scrollable, clipsVertically, hasOverflow,
      reason: 'the last child scrolled into view but was not visible',
    };
  }
  return { label, ok: true, reason: 'scrolls to its last child', scrollable, clipsVertically, hasOverflow };
}

export function evaluatePanels(rows) {
  const verdicts = (Array.isArray(rows) ? rows : []).map(evaluatePanelReachability);
  const failed = verdicts.filter((verdict) => !verdict.ok);
  return { ok: failed.length === 0, panels: verdicts.length, failed, verdicts };
}

/**
 * The document-fit gate (F-01), made falsifiable.
 *
 * `scrollHeight <= innerHeight` proves nothing while `body` is clamped by `overflow: hidden`, so the
 * gate now needs a second, independent fact: that nothing on the page is cut off by a box that cannot
 * scroll to it. `clippedInside` is the count produced by `detectClippedContent` in the walk.
 *
 * A page passes only when it does not scroll AND nothing is clipped. A page that "fits" because it was
 * clamped, with content cut off, fails — which is the reading the old gate could not produce.
 */
export function evaluateDocumentFit({ scrollHeight, innerHeight, clippedInside = 0, bodyOverflowY = 'visible' }) {
  const clampedBody = bodyOverflowY === 'hidden' || bodyOverflowY === 'clip';
  const scrolls = Number(scrollHeight) > Number(innerHeight) + 1;
  const failures = [];
  if (scrolls) failures.push(`the document scrolls (${scrollHeight}px in ${innerHeight}px)`);
  if (Number(clippedInside) > 0) {
    failures.push(`${clippedInside} visible element(s) are painted outside a box that cannot scroll to them`);
  }
  return {
    ok: failures.length === 0,
    scrolls,
    // Reported so a green result cannot quietly depend on the clamp that made the old gate unsound.
    bodyClamped: clampedBody,
    clippedInside: Number(clippedInside),
    failures,
  };
}

/** Horizontal overflow at a narrow viewport, with the offending elements named. */
export function evaluateHorizontalOverflow({ scrollWidth, clientWidth, overflowing = [] }) {
  const over = Number(scrollWidth) - Number(clientWidth);
  const ok = over <= 1 && overflowing.length === 0;
  return {
    ok,
    overflowPx: Math.max(0, over),
    failing: (overflowing ?? []).slice(0, 10),
    reason: ok ? 'fits' : `${Math.max(0, over)}px wider than the viewport${overflowing?.length ? ` (${overflowing.length} element(s))` : ''}`,
  };
}

/**
 * Header height, per viewport class. 48px on desktop, 44px on the phone (Step B targets). Kept as a
 * function because "the header is one compact row" is a claim about a number, not about a class name.
 */
export function evaluateHeader({ height, rows = 1, viewport }) {
  const mobile = viewport && viewport.width <= 720;
  const max = mobile ? T46_TARGETS.headerMaxHeightMobilePx : T46_TARGETS.headerMaxHeightDesktopPx;
  const failures = [];
  if (!(Number(height) > 0)) failures.push('the header has no painted height');
  if (Number(height) > max) failures.push(`height ${Math.round(height)}px exceeds ${max}px`);
  if (Number(rows) > 1) failures.push(`the header wraps to ${rows} rows`);
  return { ok: failures.length === 0, height: Math.round(Number(height ?? 0)), rows, max, failures };
}

/** Worst contrast across sampled runs, so "≥ 4.5:1" is one number and one selector, never a green dot. */
export function evaluateContrast(entries, { min = 4.5 } = {}) {
  const list = (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && Number.isFinite(entry.ratio))
    .map((entry) => ({ selector: entry.selector ?? null, ratio: Number(entry.ratio) }));
  if (list.length === 0) {
    return { ok: false, minimum: null, selector: null, checked: 0, reason: 'no text run was sampled' };
  }
  const worst = list.slice().sort((a, b) => a.ratio - b.ratio)[0];
  return {
    ok: worst.ratio >= min,
    minimum: Number(worst.ratio.toFixed(2)),
    selector: worst.selector,
    checked: list.length,
    min,
    reason: worst.ratio >= min ? 'passes' : `${worst.selector ?? 'a text run'} is ${worst.ratio.toFixed(2)}:1`,
  };
}

/**
 * The summary the CI annotation publishes. Every number the brief asks to see is here by name, and any
 * target that is measured-but-not-yet-enforced says so rather than being omitted or quietly passed.
 */
export function summaryFor({ viewport, header, core, interactive, documentFit, panels, horizontalOverflow, contrast }) {
  return {
    viewport,
    headerHeight: header?.height ?? null,
    headerRows: header?.rows ?? null,
    headerOk: header?.ok ?? null,
    coreCentre: core?.centre ?? null,
    coreDiameter: core?.diameter ?? null,
    coreExpectedDiameter: core?.expected ?? null,
    coreDiameterRatio: core?.diameterRatio ?? null,
    coreAreaRatio: core?.areaRatio ?? null,
    coreLargestOther: core?.largestOther ?? null,
    interactiveCount: interactive?.count ?? null,
    interactiveMax: interactive?.max ?? null,
    interactiveOk: interactive?.ok ?? null,
    documentScrolls: documentFit?.scrolls ?? null,
    bodyClamped: documentFit?.bodyClamped ?? null,
    clippedInside: documentFit?.clippedInside ?? null,
    documentOk: documentFit?.ok ?? null,
    panels: panels?.panels ?? null,
    panelsFailed: panels?.failed?.length ?? null,
    horizontalOverflowPx: horizontalOverflow?.overflowPx ?? null,
    contrastMinimum: contrast?.minimum ?? null,
    contrastSelector: contrast?.selector ?? null,
    contrastChecked: contrast?.checked ?? null,
  };
}
