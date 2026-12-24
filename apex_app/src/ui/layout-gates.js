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
  /**
   * APEX v3 (L-163, 2026-12-24): the Core diameter target is min(40vh, 26vw) - about 360px at
   * 1600x900, 345 at 1536x864 and 288 at 1280x720. This supersedes the T-46 Step B target of
   * min(40vh, 26vw) on the owner's explicit instruction, and the header ceiling rises from 48px to
   * the measured 60px band. The Core must still be the largest painted area on the first screen.
   */
  coreDiameterHeightFactor: 0.40,
  coreDiameterWidthFactor: 0.26,
  /** How far the painted diameter may sit below the target before it is a failure (proportional). */
  coreDiameterTolerance: 0.12,
  /** The Core must be the largest thing on screen *by area*, not just by width. */
  coreAreaRatioMin: 1.0,
  /** Header height ceiling, per viewport class. The band is 52-56px; 60px is the measured max. */
  headerMaxHeightDesktopPx: 60,
  headerMaxHeightMobilePx: 60,
});

/**
 * The diameter the brief asks for at a given viewport: `min(40vh, 26vw)`.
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
  const isPhone = viewport && Number(viewport.width) <= 720;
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
  if (hasBox) {
    if (isPhone) {
      const phoneFloor = Math.round(expected * (1 - T46_TARGETS.coreDiameterTolerance));
      const phoneCeiling = Math.min(260, Number(viewport.width) - 16);
      if (diameter < phoneFloor) {
        failures.push(`diameter ${Math.round(diameter)}px is under ${Math.round(expected)}px (min(40vh,26vw)) by more than ${Math.round(T46_TARGETS.coreDiameterTolerance * 100)}%`);
      } else if (diameter > phoneCeiling) {
        failures.push(`phone Core diameter ${Math.round(diameter)}px exceeds ${Math.round(phoneCeiling)}px`);
      }
    } else if (diameterRatio !== null) {
      if (diameterRatio < 1 - T46_TARGETS.coreDiameterTolerance) {
        failures.push(`diameter ${Math.round(diameter)}px is under ${Math.round(expected)}px (min(40vh,26vw)) by more than ${Math.round(T46_TARGETS.coreDiameterTolerance * 100)}%`);
      } else if (diameterRatio > 1 + T46_TARGETS.coreDiameterTolerance) {
        failures.push(`diameter ${Math.round(diameter)}px exceeds ${Math.round(expected)}px (min(40vh,26vw)) by more than ${Math.round(T46_TARGETS.coreDiameterTolerance * 100)}%`);
      }
    }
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
 * F-04 — the Core, measured properly.
 *
 * The charter names six measurements. All six live here so the browser walk and the fixture suite judge
 * with one implementation:
 *
 *   1. bounding box
 *   2. diameter
 *   3. centre
 *   4. fully inside the viewport with an 8 px margin
 *   5. Core area vs the largest other visible element
 *   6. `elementFromPoint` overlap at 9 points, and "no card box around the Core"
 *
 * The 8 px margin is a constant, not a literal buried in a test, because the acceptance criterion in
 * Stage A names it: "fully inside viewport with 8 px margin".
 */
export const CORE_SAFE_MARGIN_PX = 8;
export const CORE_OVERLAP_POINTS = 9;

/**
 * `points` is the measured result of `document.elementFromPoint` at the 9 sample points across the
 * Core's box: an array of booleans, true when the hit element is the Core or a descendant of it.
 * Passing the RESULTS rather than a predicate keeps this function pure and testable against a fixture
 * that simply says "these three points hit a card".
 */
export function evaluateCoreContainment({ box, viewport, points = [], margin = CORE_SAFE_MARGIN_PX }) {
  const failures = [];
  if (!box || !(box.width > 0) || !(box.height > 0)) {
    return { ok: false, failures: ['the Core has no painted box'], inside: false, pointsHit: 0 };
  }
  const left = box.x ?? 0;
  const top = box.y ?? 0;
  const right = left + box.width;
  const bottom = top + box.height;
  const inside = left >= margin
    && top >= margin
    && right <= viewport.width - margin
    && bottom <= viewport.height - margin;
  if (!inside) {
    failures.push(
      `the Core box (${Math.round(left)},${Math.round(top)}) ${Math.round(box.width)}x${Math.round(box.height)} `
      + `is not inside the viewport ${viewport.width}x${viewport.height} with a ${margin}px margin`,
    );
  }
  const hits = (Array.isArray(points) ? points : []).filter((hit) => hit === true).length;
  const expected = CORE_OVERLAP_POINTS;
  if (points.length !== expected) {
    failures.push(`the overlap test must sample exactly ${expected} points, got ${points.length}`);
  } else if (hits !== expected) {
    failures.push(`${expected - hits} of ${expected} points across the Core are covered by another element`);
  }
  return { ok: failures.length === 0, inside, pointsHit: hits, pointsExpected: expected, margin, failures };
}

/**
 * "No card box around the Core": no ancestor up to the scene root may have a border, a box-shadow, or a
 * non-transparent background.
 *
 * `ancestors` is the measured chain from the Core's parent up to the scene root:
 *   [{ tag, id, borderWidthPx, boxShadow, backgroundColor }]
 * A fully transparent background of any notation (`transparent`, `rgba(0,0,0,0)`, `#00000000`) is not a
 * card. A shadow of `none` is not a shadow.
 */
export function evaluateCoreCardFree({ ancestors = [] } = {}) {
  const offenders = [];
  const transparent = (colour) => {
    const value = String(colour ?? '').trim().toLowerCase();
    if (value === '' || value === 'transparent') return true;
    if (/^rgba\(/.test(value)) {
      const parts = value.slice(5, -1).split(',').map((part) => part.trim());
      return parts.length === 4 && Number(parts[3]) === 0;
    }
    if (/^#([0-9a-f]{4}|[0-9a-f]{8})$/.test(value)) {
      return value.slice(-2) === '00' || (value.length === 5 && value.endsWith('0'));
    }
    return false;
  };
  for (const node of Array.isArray(ancestors) ? ancestors : []) {
    const label = node.id ? `#${node.id}` : String(node.tag ?? 'ancestor');
    if (Number(node.borderWidthPx ?? 0) > 0) offenders.push(`${label} has a ${node.borderWidthPx}px border`);
    const shadow = String(node.boxShadow ?? 'none').trim().toLowerCase();
    if (shadow !== '' && shadow !== 'none') offenders.push(`${label} has a box-shadow`);
    if (!transparent(node.backgroundColor)) offenders.push(`${label} has a background of ${node.backgroundColor}`);
  }
  return { ok: offenders.length === 0, offenders, checked: (ancestors ?? []).length };
}

/**
 * The visible-interactive counter (F-03) — the charter's predicate, exactly.
 *
 * "visible = non-zero box, in viewport or inside a working scroller, not display:none/visibility:hidden/
 *  aria-hidden/pointer-events:none"
 *
 * Every one of those five exclusions is honoured here, and the difference matters: the earlier version
 * counted anything with a painted box, so a control inside a scroll container counted even when it was
 * scrolled out of sight, and an `aria-hidden` control counted because it still had a box. Both inflate
 * the number; neither is something the owner can press.
 *
 * `reachedByScroller` is supplied by the measuring code, which knows which ancestor scrolls; this
 * function does not guess it.
 */
const INTERACTIVE_TAGS = new Set(['button', 'select', 'input', 'textarea', 'a', 'summary', 'details']);

export function isCountableInteractive(node) {
  if (!node) return false;
  if (!INTERACTIVE_TAGS.has(String(node.tag ?? '').toLowerCase())) return false;
  // 1. a non-zero box
  const width = Number(node.width ?? 0);
  const height = Number(node.height ?? 0);
  if (!(width > 0) || !(height > 0)) return false;
  // 2. the four display/visibility exclusions
  if (node.displayNone === true) return false;
  if (node.visibilityHidden === true) return false;
  if (node.ariaHidden === true) return false;
  if (node.pointerEventsNone === true) return false;
  // 3. operable at all
  if (node.disabled === true) return false;
  if (String(node.tag).toLowerCase() === 'a' && node.href === false) return false;
  // 4. actually reachable: on screen now, or inside a scroller that can bring it on screen
  if (node.inViewport === false && node.reachedByScroller !== true) return false;
  // 5. STAGE A TIGHTENING (item 3): a visually-hidden control is NOT a control on the first screen.
  //
  // The published selector list on desktop read `a, button, input, button, select`, and that leading `a`
  // was the skip link: 1px x 1px, clipped, invisible until a keyboard user focuses it. It is correct
  // accessibility - it must stay in the page and in the tab order - and it is not something a user sees
  // or clicks on the first screen, so counting it inflates "5 interactive" with an element that is not
  // there yet.
  //
  // This lives HERE, in the shared gate, and not in the browser walk. The first attempt fixed only the
  // walk's own counter and CI still reported `a` counted, because judgeScene() calls this function: two
  // counters existed and only one of them was corrected. There is one rule now.
  if (isVisuallyHidden(node)) return false;
  return true;
}

/**
 * A control that is in the DOM and in the tab order but does not occupy the screen.
 *
 * The classic pattern is the "skip to content" link: a 1px box, clipped, expanded by :focus. The test
 * does not name that element - it names the PROPERTY, so any future visually-hidden control is treated
 * the same way, and the exclusion is reported rather than silent.
 */
export function isVisuallyHidden(node) {
  if (!node) return false;
  const width = Number(node.width ?? 0);
  const height = Number(node.height ?? 0);
  if (!(width <= 1 || height <= 1)) return false;
  // Chromium does not serialise `clip-path: inset(50%)` as `inset(...)` once the inset is large; it can
  // come back as a matrix. So any clip form counts, as does the legacy `clip`, as does being parked far
  // off-screen. The element must ALSO be a 1px box, which is what keeps a real clipped-but-large
  // control from being excluded by accident.
  const clipPath = node.clipPath != null && String(node.clipPath) !== 'none';
  const clip = node.clip != null && String(node.clip) !== 'auto';
  const offscreen = Number(node.offsetLeft ?? 0) <= -999 || Number(node.top ?? 0) <= -999;
  return clipPath || clip || offscreen;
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
    // The whole identity of each counted control travels with it. The first version kept only tag and
    // id, so the published list rendered as `a, button, input, button, select` - five entries, no
    // names, and the owner's question ("is an expected control missing?") unanswerable. className and
    // selector are carried so the list can be READ.
    counted: counted.map((node) => ({
      tag: node.tag,
      id: node.id ?? null,
      className: typeof node.className === 'string' ? node.className : null,
      selector: node.selector ?? null,
    })),
    // Named, not silently dropped: what was focusable and left out, and why.
    excluded: (Array.isArray(nodes) ? nodes : [])
      .filter((node) => node && !isCountableInteractive(node))
      .map((node) => ({
        tag: node.tag,
        id: node.id ?? null,
        className: typeof node.className === 'string' ? node.className : null,
        selector: node.selector ?? null,
        reason: isVisuallyHidden(node) ? 'visually hidden (1px box, clipped or off-screen)' : 'not painted',
      })),
  };
}

/**
 * Panel reachability (F-02) — the charter's rule, exactly.
 *
 * "every panel with overflow content must be reachable: scrollHeight > clientHeight AND overflow-y
 *  auto/scroll AND last child scrolled into view and visible; a panel that clips without a working
 *  scroller FAILS; delete the '|| scrollingAncestor' disjunct."
 *
 * HISTORY, because it is the reason this is written the way it is. The original rule was
 *
 *     clippedContent === 0 || scrollable || (!clipping && scrollingAncestor) || scrollingAncestor
 *
 * whose trailing disjunct made a clipping panel "reachable" whenever any ancestor scrolled. My own
 * correction then went the other way and PASSED content merely painted past a box inside a scrolling
 * rail, on the theory that the rail scrolls to it. Both rules shared a defect: neither required the
 * panel to prove reachability of ITS OWN overflow. The charter's rule removes the ambiguity — overflow
 * is reachable only if THIS box declares a scroller and its last child can be brought into view. A
 * `scrollingAncestor` fact is still reported, and it no longer excuses anything.
 *
 * The consequence is deliberate and is recorded in the ledger: the rail-and-panel shape now FAILS this
 * gate, so Stage A's panel layout has to change to per-panel scrollers. That is a layout correction the
 * charter asked for, not a regression.
 *
 * `row` carries measured facts:
 *   { label, clientHeight, scrollHeight, overflowY, overflow, clippedContent,
 *     lastChildScrolledIntoView, lastChildVisible, scrollingAncestor }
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
  // Reported, never used to excuse anything. Kept as a field so a report can show that a panel with
  // painted overflow sits inside a scrolling rail - useful context, no authority.
  const scrollingAncestor = row.scrollingAncestor === true;

  if (!hasOverflow && clippedContent === 0) {
    return { label, ok: true, reason: 'fits', scrollable, clipsVertically, hasOverflow, scrollingAncestor };
  }
  // There is more content than the box shows. Reachability has exactly one proof: a working scroller on
  // this box whose last child can be scrolled into view and is visible when it arrives.
  if (!scrollable) {
    return {
      label, ok: false, scrollable, clipsVertically, hasOverflow, scrollingAncestor,
      reason: clipsVertically
        ? `clips ${Math.max(clippedContent, 1)} child element(s) with overflow-y:${overflowY} and no scroller`
        : `content overflows (${scrollHeight}px in ${clientHeight}px) with overflow-y:${overflowY}, which cannot scroll`,
    };
  }
  if (row.lastChildScrolledIntoView !== true) {
    return {
      label, ok: false, scrollable, clipsVertically, hasOverflow, scrollingAncestor,
      reason: 'declares a scroller but the last child could not be scrolled into view',
    };
  }
  if (row.lastChildVisible !== true) {
    return {
      label, ok: false, scrollable, clipsVertically, hasOverflow, scrollingAncestor,
      reason: 'the last child scrolled into view but was not visible',
    };
  }
  return {
    label, ok: true, reason: 'scrolls to its last child', scrollable, clipsVertically, hasOverflow, scrollingAncestor,
  };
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
export function evaluateHorizontalOverflow({ scrollWidth, clientWidth, overflowing = [], widestScroller = null, bodyScrollWidth = null }) {
  const over = Number(scrollWidth) - Number(clientWidth);
  // ONLY THE ELEMENTS THE PAGE CANNOT REACH COUNT.
  //
  // B4 made every phone rail a horizontal scroll-snap strip, so cards 2, 3 and 4 sit beyond the viewport's
  // right edge until the user swipes. Their rects exceed it on every walk. The gate then failed with
  // "0px wider than the viewport (6 element(s))" - an overflow of zero, a failure, and six culprits, in
  // one sentence. The document genuinely does not overflow by a single pixel; the elements are inside a
  // scroller that reaches them, which is what "swipeable card" means.
  //
  // `reachableInScroller` is set by the walk, which walks ancestors looking for overflow-x: auto|scroll.
  // Elements without it (the default, so old callers are unchanged) are counted as before.
  const unreachable = (overflowing ?? []).filter((entry) => entry.reachableInScroller !== true);
  const ok = over <= 1 && unreachable.length === 0;
  // WHY THE REASON TEXT CARRIES A SECOND CASE.
  //
  // When the document is wider than the viewport but no element's rect exceeds it, the growth came from
  // a clipped scroll container - a strip whose CONTENT is wider than its box. The old message said
  // "40px wider than the viewport" with no element list, which reads as a contradiction and is
  // impossible to act on. Run 47840629094 produced exactly that ("phone: []"). The widest scroller names
  // where the growth is, and the caller supplies it.
  let reason = 'fits';
  if (!ok) {
    const named = unreachable.length ? ` (${unreachable.length} element(s))` : '';
    const cause = !unreachable.length && widestScroller
      ? `; widest scroll box: ${widestScroller.cls ? '.' + String(widestScroller.cls).trim().replace(/\s+/g, '.') : widestScroller.tag}${widestScroller.id ? '#' + widestScroller.id : ''} overflows by ${widestScroller.over}px`
      : '';
    const body = !unreachable.length && Number(bodyScrollWidth) > Number(clientWidth) + 1
      ? `; body is ${Number(bodyScrollWidth) - Number(clientWidth)}px wider than the viewport`
      : '';
    // NAME THE CULPRITS IN THE REASON ITSELF. The spec's message used the reason when it had one, so a
    // failure printed "0px wider than the viewport" and the element list never reached the annotation -
    // the same shape of blind spot as `[]` for a 40px overflow (run 47840629094), one layer up.
    const who = unreachable.slice(0, 3).map((entry) => {
      const cls = entry.cls ? '.' + String(entry.cls).trim().replace(/\s+/g, '.') : '';
      const id = entry.id ? '#' + entry.id : '';
      return `${entry.tag}${id}${cls} right=${entry.right}`;
    }).join(', ');
    reason = `${Math.max(0, over)}px wider than the viewport${named}${cause}${body}${who ? `; ${who}` : ''}`;
  }
  return {
    ok,
    overflowPx: Math.max(0, over),
    failing: unreachable.slice(0, 10),
    // Published so "six elements, zero pixels" is explained rather than merely permitted.
    reachableInScroller: (overflowing ?? []).length - unreachable.length,
    widestScroller: widestScroller ?? null,
    reason,
  };
}

/**
 * Header height, per viewport class. The APEX v3 band is 52-56px; 60px is the measured ceiling on
 * both classes (L-163). Kept as a function because "the header is one compact row" is a claim about a
 * number, not about a class name.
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

/* ==================================================================================================
 * STAGE A1 (2026-12-01): gates for the NEW SCENE, at /scene.
 *
 * The functions above judge the existing deck. These judge the scene that replaces it, and they are
 * separate on purpose: the deck's gates must keep running unchanged until the cutover, or a scene that
 * is still being built would be judged by measurements of the thing it is replacing.
 *
 * Every gate is a pure function over measured facts, for the same reason as above - a gate that can
 * only be expressed by running a browser can only be checked when a browser is available, and the
 * charter wants these to fail loudly in CI, every run.
 * ================================================================================================ */

/** A1.1/A1.2/A1.3: containment, overlap, card-freedom, and area ratio, as one verdict. */
export function evaluateSceneCore({ box, viewport, points = [], ancestors = [], largestOther = null } = {}) {
  const containment = evaluateCoreContainment({ box, viewport, points });
  const cardFree = evaluateCoreCardFree({ ancestors });
  const failures = [...containment.failures, ...cardFree.offenders];
  let areaRatio = null;
  if (largestOther && Number(largestOther.width) > 0 && Number(largestOther.height) > 0) {
    const coreArea = Number(box?.width ?? 0) * Number(box?.height ?? 0);
    const otherArea = Number(largestOther.width) * Number(largestOther.height);
    areaRatio = otherArea > 0 ? Number((coreArea / otherArea).toFixed(3)) : null;
    // A1.4: the Core must be the largest thing on the screen. The baseline ratios were 0.811 / 0.751 /
    // 0.552 - the Core was smaller than a card. The threshold is 1.0 for that reason.
    if (areaRatio !== null && areaRatio < 1) {
      failures.push(`core area ratio ${areaRatio} < 1.0 against "${largestOther.label ?? 'another box'}"`);
    }
  } else {
    failures.push('no comparison box was measured, so "the Core is the largest element" is unproven');
  }
  return {
    ok: failures.length === 0,
    areaRatio,
    largestOther: largestOther ? { label: largestOther.label ?? null, width: Math.round(largestOther.width), height: Math.round(largestOther.height) } : null,
    containment,
    cardFree,
    failures,
  };
}

/** A1.6: no content is clipped, and no clamp is used to hide overflow. */
export function evaluateSceneDocumentFit({ scrollHeight, innerHeight, bodyOverflowY = 'visible', htmlOverflowY = 'visible', clippedInside = 0, allowScroll = false } = {}) {
  const failures = [];
  if (!allowScroll && Number(scrollHeight) > Number(innerHeight) + 1) {
    failures.push(`the document scrolls (${scrollHeight}px in ${innerHeight}px)`);
  }
  if (Number(clippedInside) > 0) {
    failures.push(`${clippedInside} visible element(s) are painted outside a box that cannot scroll to them`);
  }
  const hiddenOf = (value) => ['hidden', 'clip'].includes(String(value ?? '').trim().toLowerCase());
  if (!allowScroll && hiddenOf(bodyOverflowY)) failures.push(`body has overflow-y:${bodyOverflowY} - overflow is being hidden, not fixed`);
  if (!allowScroll && hiddenOf(htmlOverflowY)) failures.push(`html has overflow-y:${htmlOverflowY} - overflow is being hidden, not fixed`);
  return {
    ok: failures.length === 0,
    scrolls: Number(scrollHeight) > Number(innerHeight) + 1,
    bodyClamped: hiddenOf(bodyOverflowY) || hiddenOf(htmlOverflowY),
    scrollHeight: Math.round(Number(scrollHeight ?? 0)),
    innerHeight: Math.round(Number(innerHeight ?? 0)),
    bodyOverflowY,
    htmlOverflowY,
    clippedInside: Number(clippedInside),
    failures,
  };
}

/**
 * Boot-overlay visual isolation gate (Windows desktop test 2026-12-23, Defect 2).
 *
 * When the cold-start boot overlay is active (masking Core), it must be a full-viewport opaque surface
 * on the highest plane so underlying deck elements cannot bleed through or intercept hit-testing at the
 * reticle centre.
 */
export function evaluateBootIsolation({
  active = false,
  hidden = true,
  box = null,
  viewport = null,
  backgroundColor = 'transparent',
  opacity = null,
  pointerEvents = null,
  zIndex = null,
  hudMaxZIndex = null,
  hitOverlayAtCenter = false,
  hitPoints = null,
} = {}) {
  if (!active || hidden) {
    return {
      ok: true, active: false, opaque: false, coversViewport: false, hitOverlayAtCenter: false,
      alpha: 0, blocksPointer: false, aboveChrome: false, pointsHit: 0, pointsExpected: 0, failures: [],
    };
  }
  const vw = Number(viewport?.width ?? 0);
  const vh = Number(viewport?.height ?? 0);
  const coversViewport = Boolean(
    box && vw > 0 && vh > 0
      && Number(box.left ?? box.x ?? 0) <= 1
      && Number(box.top ?? box.y ?? 0) <= 1
      && Number(box.width ?? 0) >= vw - 2
      && Number(box.height ?? 0) >= vh - 2,
  );
  const rawBg = String(backgroundColor ?? '').trim().toLowerCase();
  let alpha = 0;
  if (rawBg && rawBg !== 'transparent') {
    const rgba = /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([0-9.]+)\s*\)$/.exec(rawBg);
    if (rgba) alpha = Number(rgba[1]);
    else if (/^rgb\(/.test(rawBg) || /^#[0-9a-f]{3,6}$/.test(rawBg)) alpha = 1;
  }
  const opacityMeasured = opacity !== null && opacity !== undefined && Number.isFinite(Number(opacity));
  const effectiveAlpha = opacityMeasured ? alpha * Number(opacity) : 0;
  const opaque = effectiveAlpha >= 0.94;
  const pointerMeasured = typeof pointerEvents === 'string' && pointerEvents.trim() !== '';
  const blocksPointer = pointerMeasured && String(pointerEvents).toLowerCase() !== 'none';
  const zOrderMeasured = zIndex !== null && zIndex !== undefined && Number.isFinite(Number(zIndex))
    && hudMaxZIndex !== null && hudMaxZIndex !== undefined && Number.isFinite(Number(hudMaxZIndex));
  const aboveChrome = zOrderMeasured && Number(zIndex) > Number(hudMaxZIndex);
  const hasHitPoints = Array.isArray(hitPoints);
  const points = hasHitPoints && hitPoints.length > 0 ? hitPoints : null;
  const pointsExpected = hasHitPoints ? hitPoints.length : 1;
  const pointsHit = hasHitPoints
    ? (points ?? []).filter((point) => point?.hitBoot === true).length
    : (hitOverlayAtCenter ? 1 : 0);
  const centreHit = hasHitPoints
    ? pointsHit === pointsExpected && pointsExpected > 0
    : Boolean(hitOverlayAtCenter);
  const failures = [];
  if (!coversViewport) failures.push('active boot overlay does not cover the full viewport');
  if (!opacityMeasured) failures.push('active boot overlay opacity was not measured');
  if (!opaque) failures.push(`active boot overlay backdrop (${backgroundColor || 'none'}) is not opaque enough to prevent bleed-through`);
  if (!pointerMeasured) failures.push('active boot overlay pointer input was not measured');
  if (!blocksPointer) failures.push('active boot overlay does not block pointer input');
  if (!zOrderMeasured) failures.push('active boot overlay and HUD z-order were not measured');
  if (!aboveChrome) failures.push('active boot overlay is not above the HUD chrome');
  if (!centreHit) failures.push('underlying page element bled through at viewport centre while boot was active');
  if (hasHitPoints && pointsExpected === 0) failures.push('boot isolation hit-point sample is empty');
  if (points && pointsHit !== pointsExpected) {
    failures.push(`${pointsExpected - pointsHit} boot isolation hit point(s) reached the underlying page`);
  }
  return {
    ok: failures.length === 0,
    active: true,
    opaque,
    coversViewport,
    hitOverlayAtCenter: centreHit,
    alpha: Number(effectiveAlpha.toFixed(3)),
    blocksPointer,
    aboveChrome,
    pointsHit,
    pointsExpected,
    failures,
  };
}

/**
 * A1.7: at most 15 interactive elements, nav rail excluded and capped at 12.
 *
 * "Excluded" needs to be visible, not silent: the measurement file lists the selectors that were
 * counted and the selectors that were excluded, so a count that passes because it stopped counting
 * something is a number a reader can check. The nav-rail cap is separate from the total cap because a
 * rail is the one place a long list of controls is expected, and it must not be allowed to absorb the
 * whole budget.
 */
export function evaluateSceneInteractive(nodes, { max = T46_TARGETS.interactiveMax, railMax = 12, rail = [] } = {}) {
  const base = evaluateInteractiveCount(nodes, { max });
  const railCount = evaluateInteractiveCount(rail, { max: railMax });
  const failures = [];
  if (!base.ok) failures.push(`${base.count} interactive elements exceed ${max} (${base.over} over)`);
  if (!railCount.ok) failures.push(`the nav rail has ${railCount.count} interactive elements, over its cap of ${railMax}`);
  return {
    ok: failures.length === 0,
    count: base.count,
    max,
    railCount: railCount.count,
    railMax,
    counted: base.counted,
    countedInRail: railCount.counted,
    // Propagated for the same reason it exists: a count is auditable only if the exclusions beside it
    // are readable. Leaving this behind in evaluateInteractiveCount is how the first fix reached the
    // unit test but not the published annotation.
    excluded: base.excluded ?? [],
    failures,
  };
}

/**
 * A1.8: the Core's own frame budget, measured rather than asserted.
 *
 * `fps` is what the page's single rAF loop reported. Returning `ok: null` when it is unmeasured is
 * deliberate: an unmeasured fps is not a pass, and the charter's verdicts are pass / fail / NOT
 * DELIVERED - a gate that quietly passes on no data is how the fabricated numbers happened before.
 */
/**
 * STAGE A TIGHTENING (item 2): the Core's size SANITY BAND, and the room left for the modules.
 *
 * The area-ratio gate answers "is the Core the largest thing on screen". It does not answer "is the
 * Core the right size", and those are different questions: a Core that filled the whole viewport would
 * pass the ratio gate with the highest possible score.
 *
 * The band is the one the tightening names: min(40vh,28vw) .. min(60vh,42vw). The measured value is
 * compared against BOTH ends, and the module area is measured separately because "modules around the
 * Core" is a statement about how much of the band is left over.
 *
 * On the reference viewports the shipped stylesheet puts the Core exactly AT the top of the band -
 * min(60vh,42vw) is 540px at 1600x900, which is 60.0% of the height. That is in range, and it is
 * worth stating that it has ZERO headroom above it: any increase in the Core's size fails this gate
 * immediately, which is the point of a band with a stated ceiling.
 */
export function evaluateSceneCoreSize({ box, viewport } = {}) {
  const failures = [];
  const width = Number(box?.width ?? 0);
  const height = Number(box?.height ?? 0);
  const vw = Number(viewport?.width ?? 0);
  const vh = Number(viewport?.height ?? 0);
  if (!(width > 0) || !(height > 0) || !(vw > 0) || !(vh > 0)) {
    return { ok: false, failures: ['the Core or the viewport has no measurable box'], diameter: null, min: null, max: null, moduleAreaFraction: null };
  }
  const diameter = Math.min(width, height);
  // STAGE A TIGHTENING (item 2), corrected after CI 47507273226:
  //
  // The band applies to DESKTOP. Applying it to the phone FAILED the first run with
  //   `phone: core size - Core 218px is over the 164px ceiling`
  // and that failure was the gate being wrong, not the layout. A5 requires the phone Core to be ~220px,
  // and on a 390x844 viewport min(60vh,42vw) is only 164px; the two requirements cannot both hold. The
  // owner's instruction named "min(40vh,28vw) and min(60vh,42vw) on desktop", so the phone is judged by
  // A5's own target instead - reported, not gated by a band that was never meant for it.
  const isPhone = vw <= 720;
  if (isPhone) {
    // STAGE A RESIDUAL (item 2): the phone has its OWN BAND, 180-260 px, and no longer "a target".
    //
    // The previous version gated 190-230 px, which was A5's ~220 px target with a hand-drawn margin
    // around it. The owner asked for a band of about 180-260 px, and that is also the more honest shape:
    // 190-230 was tight enough that a legitimate phone layout could fail it, and it was derived from the
    // number it was checking. A band stated independently of the measurement is a gate; a band drawn
    // around the measurement is a description of it.
    //
    // 180 px floor: below this the Core stops being the thing the screen is about.
    // 260 px ceiling: above this it crowds the rails on a 390 px viewport, which is the layout A5 fixed.
    const PHONE_MIN_PX = 180;
    const PHONE_MAX_PX = 260;
    // The viewport can lower the ceiling (a Core wider than the screen is never acceptable) but it can
    // never raise it: the band is the rule, the viewport is a constraint on top of it.
    const target = Math.min(PHONE_MAX_PX, vw - 16);
    if (diameter < PHONE_MIN_PX) failures.push(`phone Core ${Math.round(diameter)}px is under the ${PHONE_MIN_PX}px floor`);
    if (diameter > target) failures.push(`phone Core ${Math.round(diameter)}px exceeds ${Math.round(target)}px`);
    const band = Math.min(vh - 96, 1);
    return {
      ok: failures.length === 0,
      failures,
      bandApplies: true,
      bandKind: 'phone',
      diameter: Math.round(diameter),
      min: PHONE_MIN_PX,
      max: Math.round(target),
      heightFraction: Number((diameter / vh).toFixed(3)),
      widthFraction: Number((diameter / vw).toFixed(3)),
      moduleAreaFraction: Number((Math.max(0, (vw * (vh - 92) - width * height) / (vw * (vh - 92)))).toFixed(3)),
      headroomToCeilingPx: Math.round(target - diameter),
    };
  }
  const min = Math.min(vh * 0.4, vw * 0.28);
  const max = Math.min(vh * 0.6, vw * 0.42);
  if (diameter < min) failures.push(`Core ${Math.round(diameter)}px is under the ${Math.round(min)}px floor`);
  if (diameter > max) failures.push(`Core ${Math.round(diameter)}px is over the ${Math.round(max)}px ceiling`);
  // What is left for the modules, as a fraction of the band the Core sits in. The band is the viewport
  // minus the chrome the Core cannot use; the Core's own painted area is removed from it.
  const chrome = 48 + 44; // header + command bar, both measured by their own gates
  const bandArea = Math.max(vw * (vh - chrome), 1);
  const coreArea = width * height;
  const moduleAreaFraction = Math.max(0, (bandArea - coreArea) / bandArea);
  if (moduleAreaFraction <= 0) failures.push('the Core leaves no area for the surrounding modules');
  return {
    ok: failures.length === 0,
    failures,
    bandApplies: true,
    bandKind: 'desktop',
    diameter: Math.round(diameter),
    min: Math.round(min),
    max: Math.round(max),
    heightFraction: Number((diameter / vh).toFixed(3)),
    widthFraction: Number((diameter / vw).toFixed(3)),
    moduleAreaFraction: Number(moduleAreaFraction.toFixed(3)),
    headroomToCeilingPx: Math.round(max - diameter),
  };
}

export function evaluateSceneAnimation({ ringLayers = 0, ticks = 0, blocks = 0, fps = null, minFps = 40 } = {}) {
  const failures = [];
  if (ringLayers < 5) failures.push(`${ringLayers} independent ring layers, need 5`);
  if (ticks < 60) failures.push(`${ticks} visible ticks, need 60`);
  if (blocks < PROGRESS_BLOCKS_MIN) failures.push(`${blocks} progress blocks, need ${PROGRESS_BLOCKS_MIN}`);
  if (fps === null) failures.push('fps was not measured');
  else if (fps < minFps) failures.push(`fps ${fps} is under the ${minFps} floor`);
  return { ok: failures.length === 0, ringLayers, ticks, blocks, fps, minFps, failures };
}

export const PROGRESS_BLOCKS_MIN = 20;

/** The list of gate names the scene walk must judge, in order. A gate missing from a run is NOT DELIVERED. */
export const SCENE_GATES = Object.freeze([
  'core-containment',
  'core-overlap-9',
  'core-card-free',
  'core-area-ratio',
  'header-height',
  'document-fit',
  'interactive-count',
  'panel-reachability',
  'horizontal-overflow',
  'scene-animation',
  'state-word',
]);
