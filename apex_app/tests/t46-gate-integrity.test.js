// T-46 STEP A (2026-12-01): the gate-integrity suite.
//
// Addendum item 4 requires that each new gate be **proved to fail** on a deliberately broken fixture
// before it is trusted green on the real deck. The brief names three fixtures by name — a clipped panel,
// 20 buttons, a tiny Core — and they are here, each driven through the same function the browser walk
// uses (src/ui/layout-gates.js). There is no second implementation to drift from the one in CI.
//
// Every test below is a pair: the broken input MUST produce ok:false, and the good input MUST produce
// ok:true. A gate that returns true on the broken fixture is the defect this file exists to catch, so
// the broken half is never skipped or made soft.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  T46_TARGETS,
  CORE_SAFE_MARGIN_PX,
  evaluateCoreContainment,
  evaluateCoreCardFree,
  expectedCoreDiameter,
  evaluateCoreSize,
  evaluateInteractiveCount,
  countVisibleInteractive,
  evaluatePanelReachability,
  evaluatePanels,
  evaluateDocumentFit,
  evaluateSceneDocumentFit,
  evaluateBootIsolation,
  evaluateHorizontalOverflow,
  evaluateHeader,
  evaluateContrast,
  summaryFor,
} from '../src/ui/layout-gates.js';

const DESKTOP = { width: 1600, height: 900 };
const LAPTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };

// ---------------------------------------------------------------------------------------------------
// FIXTURE 1 — a clipped panel. This is the shape that F-02 marked "reachable".
// ---------------------------------------------------------------------------------------------------
const CLIPPED_PANEL = Object.freeze({
  label: 'git',
  clientHeight: 200,
  scrollHeight: 640,
  overflowY: 'hidden',
  overflow: 'hidden',
  clippedContent: 7,
  // The old rule's escape hatch, deliberately present: an ancestor scrolls, so `scrollingAncestor` was
  // true and the panel was reported reachable while 7 of its children were cut off.
  scrollingAncestor: true,
});

test('a clipping panel with no scroller FAILS, even though an ancestor scrolls (F-02)', () => {
  const verdict = evaluatePanelReachability(CLIPPED_PANEL);
  assert.equal(verdict.ok, false, 'a panel that clips 7 children with overflow-y:hidden must fail');
  assert.match(verdict.reason, /clips 7 child element\(s\)/);
  assert.equal(verdict.scrollable, false);
  assert.equal(verdict.clipsVertically, true);
});

test('the old formula would have passed that same panel — proved, not asserted', () => {
  // The verbatim old expression, kept here as the control. If someone reintroduces it, this shows what
  // it does on the clipped fixture above.
  const row = CLIPPED_PANEL;
  const old = row.clippedContent === 0 || false || (row.overflowY !== 'hidden' && row.scrollingAncestor)
    || row.scrollingAncestor;
  assert.equal(old, true, 'the old rule says "reachable" for a panel clipping 7 children');
  assert.equal(evaluatePanelReachability(row).ok, false, 'the new rule says otherwise');
});

test('a panel that declares a scroller but cannot reach its last child FAILS', () => {
  const verdict = evaluatePanelReachability({
    label: 'missions', clientHeight: 200, scrollHeight: 400, overflowY: 'auto',
    lastChildScrolledIntoView: false, lastChildVisible: true,
  });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /could not be scrolled into view/);
});

test('a panel that scrolls to its last child, visibly, PASSES', () => {
  const verdict = evaluatePanelReachability({
    label: 'missions', clientHeight: 200, scrollHeight: 400, overflowY: 'auto',
    lastChildScrolledIntoView: true, lastChildVisible: true,
  });
  assert.equal(verdict.ok, true);
  assert.equal(verdict.reason, 'scrolls to its last child');
});

test('a panel that fits PASSES even with no scroller', () => {
  const verdict = evaluatePanelReachability({ label: 'clock', clientHeight: 200, scrollHeight: 200, overflowY: 'visible' });
  assert.equal(verdict.ok, true);
  assert.equal(verdict.reason, 'fits');
});

test('painted overflow with NO scroller on the panel FAILS', () => {
  // Stage 0 / F-02: the charter's rule is that a panel's own overflow is reachable ONLY through its own
  // declared scroller. Painted overflow is therefore a failure even when something above it scrolls.
  const verdict = evaluatePanelReachability({
    label: 'attention', clientHeight: 120, scrollHeight: 300, overflowY: 'visible',
  });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /which cannot scroll/);
});

test('the rail-and-panel shape now FAILS — the "|| scrollingAncestor" rescue is deleted', () => {
  // This test asserted the OPPOSITE before Stage 0, and the reversal is deliberate and ledged.
  //
  // The deck's real shape at 1600x900: the rail scrolls as a column, and its panels are plain blocks
  // inside it (measured: Briefings 818px in a 170px box). My earlier rule passed that on the theory
  // that the rail reaches it. The charter's rule requires the PANEL to prove reachability of its own
  // overflow, and `scrollingAncestor` is retained only as a reported fact, never as an excuse.
  //
  // The consequence is the intended one: Stage A's panel layout must move to per-panel scrollers.
  const verdict = evaluatePanelReachability({
    label: 'Briefings', clientHeight: 170, scrollHeight: 818, overflowY: 'visible',
    scrollingAncestor: true,
  });
  assert.equal(verdict.ok, false, 'a scrolling ancestor no longer rescues a panel that cannot scroll itself');
  assert.equal(verdict.scrollingAncestor, true, 'the fact is still reported');
  assert.match(verdict.reason, /which cannot scroll/);
});

test('a CLIPPING box is never rescued by a scrolling ancestor — the F-02 defect', () => {
  // The distinction that matters: overflow-y:hidden paints nothing outside the box, so no ancestor
  // scroll can reach what was cut. This must fail even with scrollingAncestor true.
  const verdict = evaluatePanelReachability({
    label: 'git', clientHeight: 200, scrollHeight: 640, overflowY: 'hidden',
    overflow: 'hidden', clippedContent: 7, scrollingAncestor: true,
  });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /clips 7 child element/);
});

test('evaluatePanels names every failing panel rather than only counting them', () => {
  const result = evaluatePanels([
    { label: 'ok-panel', clientHeight: 100, scrollHeight: 100 },
    CLIPPED_PANEL,
    { label: 'second-bad', clientHeight: 100, scrollHeight: 500, overflowY: 'hidden' },
  ]);
  assert.equal(result.ok, false);
  assert.equal(result.panels, 3);
  assert.deepEqual(result.failed.map((row) => row.label), ['git', 'second-bad']);
});

// ---------------------------------------------------------------------------------------------------
// FIXTURE 2 — 20 buttons on the first screen, against a ceiling of 15.
// ---------------------------------------------------------------------------------------------------
test('20 visible buttons on the first screen FAIL the ≤15 gate (F-03)', () => {
  const nodes = Array.from({ length: 20 }, (_, index) => ({
    tag: 'button', id: `btn-${index}`, visible: true, width: 88, height: 32,
  }));
  const verdict = evaluateInteractiveCount(nodes);
  assert.equal(verdict.ok, false, '20 buttons must fail a ceiling of 15');
  assert.equal(verdict.count, 20);
  assert.equal(verdict.over, 5);
});

test('15 visible controls pass; 16 do not — the boundary is exact', () => {
  const make = (n) => Array.from({ length: n }, (_, i) => ({ tag: 'button', id: `b${i}`, visible: true, width: 40, height: 20 }));
  assert.equal(evaluateInteractiveCount(make(15)).ok, true);
  assert.equal(evaluateInteractiveCount(make(15)).count, 15);
  assert.equal(evaluateInteractiveCount(make(16)).ok, false);
  assert.equal(T46_TARGETS.interactiveMax, 15, 'the ceiling is the addendum item 4 figure');
});

test('the charter visibility predicate excludes all five hidden shapes and counts what is reachable', () => {
  // "visible = non-zero box, in viewport or inside a working scroller, not display:none/visibility:hidden/
  //  aria-hidden/pointer-events:none"
  const nodes = [
    { tag: 'button', id: 'painted', width: 40, height: 20, inViewport: true },
    { tag: 'button', id: 'zero', width: 0, height: 0, inViewport: true },
    { tag: 'button', id: 'display-none', width: 40, height: 20, displayNone: true, inViewport: true },
    { tag: 'button', id: 'visibility-hidden', width: 40, height: 20, visibilityHidden: true, inViewport: true },
    { tag: 'button', id: 'aria-hidden', width: 40, height: 20, ariaHidden: true, inViewport: true },
    { tag: 'button', id: 'no-pointer', width: 40, height: 20, pointerEventsNone: true, inViewport: true },
    { tag: 'button', id: 'scrolled-away', width: 40, height: 20, inViewport: false },
    { tag: 'button', id: 'in-scroller', width: 40, height: 20, inViewport: false, reachedByScroller: true },
    { tag: 'button', id: 'disabled', width: 40, height: 20, disabled: true, inViewport: true },
    { tag: 'a', id: 'no-href', width: 40, height: 20, href: false, inViewport: true },
    { tag: 'a', id: 'has-href', width: 40, height: 20, href: true, inViewport: true },
    { tag: 'select', id: 'a-select', width: 40, height: 20, inViewport: true },
    { tag: 'div', id: 'not-a-control', width: 900, height: 400, inViewport: true },
  ];
  const counted = countVisibleInteractive(nodes).counted.map((node) => node.id);
  // 4 countable: painted, in-scroller (reachable via a working scroller), has-href, a-select.
  // Every hidden shape is excluded, and so is a control scrolled away with no scroller to return it.
  assert.deepEqual(counted, ['painted', 'in-scroller', 'has-href', 'a-select']);
});

test('the gate names the controls when it fails, so the report can say which', () => {
  const nodes = Array.from({ length: 18 }, (_, i) => ({ tag: 'button', id: `ctl-${i}`, visible: true, width: 30, height: 30 }));
  const verdict = evaluateInteractiveCount(nodes);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.counted.length, 18);
  assert.equal(verdict.counted[0].id, 'ctl-0');
});

// ---------------------------------------------------------------------------------------------------
// FIXTURE 3 — a tiny Core. This is the shape the width-only `isWidest` could not see.
// ---------------------------------------------------------------------------------------------------
test('a tiny Core FAILS the min(40vh,26vw) diameter gate (F-04)', () => {
  // APEX v3 (L-163): at 1600x900 the target is min(40vh, 26vw) = min(360, 416) = 360px. The fixture
  // Core is 144px, which is the size the old walk recorded when it mis-measured the reticle.
  const verdict = evaluateCoreSize({
    box: { x: 800, y: 300, width: 144, height: 144 },
    viewport: DESKTOP,
    largestOther: { width: 300, height: 120, label: 'a panel' },
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.expected, 360);
  assert.ok(verdict.failures.some((line) => /diameter/.test(line)), 'the diameter failure is named');
});

test('a Core that is the widest thing but a thin sliver FAILS on area', () => {
  // 600px wide, 40px tall: wider than everything else, and almost no area. The old `isWidest` passed
  // this; the brief says the Core is the largest thing on screen.
  const verdict = evaluateCoreSize({
    box: { x: 800, y: 100, width: 600, height: 40 },
    viewport: DESKTOP,
    largestOther: { width: 560, height: 200, label: 'the calendar panel' },
  });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.areaRatio < 1, `area ratio ${verdict.areaRatio} must be below 1`);
  assert.ok(verdict.failures.some((line) => /area/.test(line)));
});

test('a Core at the target diameter that dominates by area PASSES at all three viewports', () => {
  for (const viewport of [DESKTOP, LAPTOP, PHONE]) {
    const diameter = expectedCoreDiameter(viewport);
    const verdict = evaluateCoreSize({
      box: { x: viewport.width / 2, y: viewport.height / 2, width: diameter, height: diameter },
      viewport,
      largestOther: { width: Math.round(diameter * 0.8), height: Math.round(diameter * 0.5), label: 'a rail card' },
    });
    assert.equal(verdict.ok, true, `should pass at ${viewport.width}x${viewport.height}: ${verdict.failures.join('; ')}`);
  }
});

test('a Core that exceeds min(40vh,26vw) + 12% on desktop FAILS the upper bound', () => {
  // At 1600x900 expected is 360px; +12% is 403px. A 544px Core exceeds it and must fail.
  const verdict = evaluateCoreSize({
    box: { x: 800, y: 450, width: 544, height: 544 },
    viewport: DESKTOP,
    largestOther: { width: 300, height: 150, label: 'a panel' },
  });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.failures.some((line) => /exceeds/.test(line)));
});

test('the APEX v3 arithmetic is what the gate uses', () => {
  // 1600x900: 40vh = 360, 26vw = 416 -> 360.  1280x720: 288 vs 333 -> 288.  390x844: 338 vs 101 -> 101.
  assert.equal(Math.round(expectedCoreDiameter(DESKTOP)), 360);
  assert.equal(Math.round(expectedCoreDiameter(LAPTOP)), 288);
  assert.equal(Math.round(expectedCoreDiameter(PHONE)), 101);
});

test('a Core with no painted box FAILS rather than being skipped', () => {
  const verdict = evaluateCoreSize({ box: { width: 0, height: 0 }, viewport: DESKTOP });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.failures.includes('the Core has no painted box'));
});

test('area is a circle against a rectangle, not two rectangles', () => {
  // A square Core of side d has area d²; a circle of diameter d has pi/4 of that. The gate must not
  // flatter the Core by using the square's area.
  const verdict = evaluateCoreSize({
    box: { x: 0, y: 0, width: 100, height: 100 },
    viewport: DESKTOP,
    largestOther: { width: 100, height: 100, label: 'square competitor' },
  });
  assert.equal(verdict.coreArea, Math.round(Math.PI * 2500));
  assert.ok(verdict.areaRatio < 1, 'a 100px circle does not beat a 100px square');
  assert.equal(verdict.ok, false);
});

// ---------------------------------------------------------------------------------------------------
// F-01 — the document-fit gate must distinguish "fits" from "clipped".
// ---------------------------------------------------------------------------------------------------
test('F-01: a clamped body with content cut off FAILS, though scrollHeight equals innerHeight', () => {
  // This is the exact reading that made the old gate pass: the document technically does not scroll,
  // because body{overflow:hidden}. Two elements are cut off by it.
  const verdict = evaluateDocumentFit({
    scrollHeight: 900, innerHeight: 900, clippedInside: 2, bodyOverflowY: 'hidden',
  });
  assert.equal(verdict.scrolls, false, 'the old gate would have seen no scroll and passed');
  assert.equal(verdict.bodyClamped, true, 'and this is why');
  assert.equal(verdict.ok, false, 'the new gate fails it, on the clipping');
  assert.match(verdict.failures[0], /2 visible element\(s\)/);
});

test('F-01: a clamped body with nothing clipped PASSES, and still reports the clamp', () => {
  const verdict = evaluateDocumentFit({
    scrollHeight: 900, innerHeight: 900, clippedInside: 0, bodyOverflowY: 'hidden',
  });
  assert.equal(verdict.ok, true);
  assert.equal(verdict.bodyClamped, true, 'the clamp is reported even when nothing is wrong, so a green cannot hide it');
});

test('F-01: a genuinely scrolling document FAILS even with nothing clipped', () => {
  const verdict = evaluateDocumentFit({ scrollHeight: 1400, innerHeight: 900, clippedInside: 0, bodyOverflowY: 'visible' });
  assert.equal(verdict.ok, false);
  assert.match(verdict.failures[0], /scrolls/);
});

test('F-01: the real-deck baseline reading passes the repaired gate', () => {
  // 1600x900, scrollHeight 900, no clipped content — the measured baseline at 2f9fb0d.
  const verdict = evaluateDocumentFit({ scrollHeight: 900, innerHeight: 900, clippedInside: 0, bodyOverflowY: 'hidden' });
  assert.equal(verdict.ok, true);
});

// ---------------------------------------------------------------------------------------------------
// Horizontal overflow at the phone.
// ---------------------------------------------------------------------------------------------------
test('390x844 with an element 20px past the right edge FAILS and names it', () => {
  const verdict = evaluateHorizontalOverflow({
    scrollWidth: 410, clientWidth: 390,
    overflowing: [{ tag: 'div', id: 'long-row', right: 410 }],
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.overflowPx, 20);
  assert.equal(verdict.failing[0].id, 'long-row');
});

test('390x844 that fits passes', () => {
  const verdict = evaluateHorizontalOverflow({ scrollWidth: 390, clientWidth: 390, overflowing: [] });
  assert.equal(verdict.ok, true);
  assert.equal(verdict.overflowPx, 0);
});

// ---------------------------------------------------------------------------------------------------
// Header height, and the contrast floor.
// ---------------------------------------------------------------------------------------------------
test('a 64px desktop header FAILS the 60px ceiling; the 54px band passes', () => {
  const bad = evaluateHeader({ height: 64, rows: 1, viewport: DESKTOP });
  assert.equal(bad.ok, false);
  assert.equal(bad.max, 60);
  assert.equal(evaluateHeader({ height: 54, rows: 1, viewport: DESKTOP }).ok, true);
  assert.equal(evaluateHeader({ height: 54, rows: 2, viewport: DESKTOP }).ok, false, 'two rows fail even inside the height ceiling');
});

test('the phone header is held to the same 60px ceiling, and a 64px header FAILS', () => {
  const bad = evaluateHeader({ height: 64, rows: 1, viewport: PHONE });
  assert.equal(bad.ok, false);
  assert.equal(bad.max, 60);
  assert.equal(evaluateHeader({ height: 52, rows: 1, viewport: PHONE }).ok, true);
});

test('contrast: the worst selector and ratio are reported, and 4.49 fails', () => {
  const rows = [
    { selector: '#briefing-status', ratio: 6.77 },
    { selector: '.meta', ratio: 4.49 },
    { selector: 'h2', ratio: 12.1 },
  ];
  const verdict = evaluateContrast(rows);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.minimum, 4.49);
  assert.equal(verdict.selector, '.meta');
  assert.equal(verdict.checked, 3);
});

test('contrast with nothing sampled FAILS rather than reading as a pass', () => {
  const verdict = evaluateContrast([]);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /no text run/);
});

// ---------------------------------------------------------------------------------------------------
// The published summary names every figure the brief asks for.
// ---------------------------------------------------------------------------------------------------
test('summaryFor carries Core diameter, area ratio, interactive count, clamp state and contrast selector', () => {
  const summary = summaryFor({
    viewport: DESKTOP,
    header: evaluateHeader({ height: 64, rows: 1, viewport: DESKTOP }),
    core: evaluateCoreSize({
      box: { x: 800, y: 298, width: 240, height: 240 },
      viewport: DESKTOP,
      largestOther: { width: 300, height: 120, label: 'a panel' },
      centre: { x: 800, y: 298 },
    }),
    interactive: evaluateInteractiveCount(Array.from({ length: 20 }, (_, i) => ({ tag: 'button', id: `b${i}`, visible: true, width: 10, height: 10 }))),
    documentFit: evaluateDocumentFit({ scrollHeight: 900, innerHeight: 900, clippedInside: 0, bodyOverflowY: 'hidden' }),
    panels: evaluatePanels([{ label: 'p', clientHeight: 100, scrollHeight: 100 }]),
    horizontalOverflow: evaluateHorizontalOverflow({ scrollWidth: 390, clientWidth: 390 }),
    contrast: evaluateContrast([{ selector: '#briefing-status', ratio: 6.77 }]),
  });
  // Named fields, not a blob: the annotation and the plain-text file both read these.
  for (const key of ['headerHeight', 'coreDiameter', 'coreExpectedDiameter', 'coreAreaRatio',
    'interactiveCount', 'interactiveMax', 'clippedInside', 'bodyClamped', 'contrastMinimum',
    'contrastSelector', 'horizontalOverflowPx', 'panelsFailed']) {
    assert.ok(key in summary, `summary must carry ${key}`);
  }
  assert.equal(summary.headerHeight, 64);
  assert.equal(summary.interactiveCount, 20);
  assert.equal(summary.interactiveOk, false);
  assert.equal(summary.bodyClamped, true);
  assert.equal(summary.contrastSelector, '#briefing-status');
  assert.equal(summary.coreDiameter, 240);
  assert.equal(summary.coreDiameterRatio, Number((240 / 360).toFixed(3)));
});

// ---------------------------------------------------------------------------------------------------
// STAGE 0 item 0.5 — the two broken fixtures the charter names for F-04 that had no proof:
// a Core OVERLAPPED by a card, and a Core whose ancestor is a card.
// ---------------------------------------------------------------------------------------------------

test('FIXTURE: a Core overlapped by a card FAILS the 9-point elementFromPoint test', () => {
  // Nine points sampled across the Core's box; a card covers three of them. The Core is fully inside the
  // viewport, so containment passes and ONLY the overlap is wrong - which is what makes this a precise
  // fixture rather than a general one.
  const points = [true, true, true, false, false, false, true, true, true];
  const verdict = evaluateCoreContainment({
    box: { x: 700, y: 250, width: 400, height: 400 },
    viewport: { width: 1600, height: 900 },
    points,
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.inside, true, 'the box IS inside the viewport; the failure must be the overlap');
  assert.equal(verdict.pointsHit, 6);
  assert.ok(verdict.failures.some((line) => /3 of 9 points across the Core are covered/.test(line)));
});

test('the overlap test requires all 9 points to be sampled, not fewer', () => {
  const verdict = evaluateCoreContainment({
    box: { x: 700, y: 250, width: 400, height: 400 },
    viewport: { width: 1600, height: 900 },
    points: [true, true, true],
  });
  assert.equal(verdict.ok, false);
  assert.ok(verdict.failures.some((line) => /must sample exactly 9 points/.test(line)));
});

test('FIXTURE: a Core clipped at the top FAILS the 8px margin test', () => {
  // This is the finding the charter names: "Core clipped at top". A box whose y is -24 starts above the
  // viewport, so 24px of it is not visible no matter how large it is.
  const verdict = evaluateCoreContainment({
    box: { x: 700, y: -24, width: 400, height: 400 },
    viewport: { width: 1600, height: 900 },
    points: new Array(9).fill(true),
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.inside, false);
  assert.equal(verdict.pointsHit, 9, 'every point can hit the Core while the Core is still clipped');
  assert.ok(verdict.failures.some((line) => /8px margin/.test(line)));
});

test('the 8px margin is enforced at the boundary, not approximately', () => {
  const good = { x: CORE_SAFE_MARGIN_PX, y: CORE_SAFE_MARGIN_PX, width: 400, height: 400 };
  assert.equal(evaluateCoreContainment({
    box: good, viewport: { width: 1600, height: 900 }, points: new Array(9).fill(true),
  }).ok, true);
  const aHairTooHigh = { ...good, y: CORE_SAFE_MARGIN_PX - 1 };
  assert.equal(evaluateCoreContainment({
    box: aHairTooHigh, viewport: { width: 1600, height: 900 }, points: new Array(9).fill(true),
  }).ok, false);
  assert.equal(CORE_SAFE_MARGIN_PX, 8, 'the margin is the 8px the acceptance criterion names');
});

test('FIXTURE: a Core inside an ancestor with a border FAILS the no-card-box test', () => {
  const verdict = evaluateCoreCardFree({
    ancestors: [
      { tag: 'div', id: 'core-region', borderWidthPx: 0, boxShadow: 'none', backgroundColor: 'transparent' },
      { tag: 'section', id: 'stage', borderWidthPx: 1, boxShadow: 'none', backgroundColor: 'rgba(0,0,0,0)' },
      { tag: 'main', id: 'scene', borderWidthPx: 0, boxShadow: 'none', backgroundColor: 'transparent' },
    ],
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.offenders.length, 1);
  assert.match(verdict.offenders[0], /#stage has a 1px border/);
});

test('FIXTURE: a Core inside an ancestor with a box-shadow or a background FAILS the same test', () => {
  const shadowed = evaluateCoreCardFree({
    ancestors: [{ tag: 'div', id: 'the-card', borderWidthPx: 0, boxShadow: '0 8px 30px rgba(0,0,0,.6)', backgroundColor: 'transparent' }],
  });
  assert.equal(shadowed.ok, false);
  assert.match(shadowed.offenders[0], /#the-card has a box-shadow/);

  const filled = evaluateCoreCardFree({
    ancestors: [{ tag: 'div', id: 'panel', borderWidthPx: 0, boxShadow: 'none', backgroundColor: 'rgba(10, 16, 24, 0.92)' }],
  });
  assert.equal(filled.ok, false);
  assert.match(filled.offenders[0], /#panel has a background/);
});

test('a transparent ancestor chain PASSES, including the rgba and hex-alpha notations', () => {
  const verdict = evaluateCoreCardFree({
    ancestors: [
      { tag: 'div', borderWidthPx: 0, boxShadow: 'none', backgroundColor: 'transparent' },
      { tag: 'section', borderWidthPx: 0, boxShadow: 'none', backgroundColor: 'rgba(0,0,0,0)' },
      { tag: 'main', borderWidthPx: 0, boxShadow: 'none', backgroundColor: '#00000000' },
      { tag: 'body', borderWidthPx: 0, boxShadow: '', backgroundColor: 'rgb(4, 8, 14)' },
    ],
  });
  // The last ancestor has a real background and MUST fail: the scene background is not a card, but this
  // function cannot tell them apart, so the walk stops the chain at the scene root. That is why the
  // caller passes the chain "up to the scene root" and not "up to body".
  assert.equal(verdict.ok, false);
  assert.match(verdict.offenders[0], /has a background of rgb\(4, 8, 14\)/);
});

test('an empty ancestor chain passes but reports zero checked, so "nothing checked" is visible', () => {
  const verdict = evaluateCoreCardFree({ ancestors: [] });
  assert.equal(verdict.ok, true);
  assert.equal(verdict.checked, 0);
});

// ---------------------------------------------------------------------------------------------------
// Windows desktop findings (2026-12-23): root clamp anti-gaming & boot bleed-through broken fixtures.
// ---------------------------------------------------------------------------------------------------

test('FIXTURE: root overflow:hidden clamp FAILS evaluateSceneDocumentFit even when scrollHeight == innerHeight', () => {
  const clampedBody = evaluateSceneDocumentFit({
    scrollHeight: 864,
    innerHeight: 864,
    bodyOverflowY: 'hidden',
    htmlOverflowY: 'visible',
    clippedInside: 0,
  });
  assert.equal(clampedBody.ok, false, 'body overflow-y:hidden must fail the unclamped desktop fit gate');
  assert.equal(clampedBody.bodyClamped, true);
  assert.ok(clampedBody.failures.some((line) => /body has overflow-y:hidden/.test(line)));

  const clampedHtml = evaluateSceneDocumentFit({
    scrollHeight: 864,
    innerHeight: 864,
    bodyOverflowY: 'visible',
    htmlOverflowY: 'clip',
    clippedInside: 0,
  });
  assert.equal(clampedHtml.ok, false, 'html overflow-y:clip must fail the unclamped desktop fit gate');
  assert.ok(clampedHtml.failures.some((line) => /html has overflow-y:clip/.test(line)));

  const genuineFit = evaluateSceneDocumentFit({
    scrollHeight: 864,
    innerHeight: 864,
    bodyOverflowY: 'visible',
    htmlOverflowY: 'visible',
    clippedInside: 0,
  });
  assert.equal(genuineFit.ok, true, 'unclamped document that fits 1536x864 passes');
  assert.equal(genuineFit.bodyClamped, false);
});

test('FIXTURE: transparent or pointer-events:none active boot overlay FAILS evaluateBootIsolation (Defect 2)', () => {
  // Exact failure mode captured on Windows: active boot overlay in the bottom-left with transparent
  // backdrop and pointer-events:none so the reticle bled through at the viewport centre.
  const bleedingBoot = evaluateBootIsolation({
    active: true,
    hidden: false,
    box: { x: 0, y: 0, width: 1536, height: 864 },
    viewport: { width: 1536, height: 864 },
    backgroundColor: 'rgba(0, 0, 0, 0)',
    hitOverlayAtCenter: false,
  });
  assert.equal(bleedingBoot.ok, false, 'bleeding boot overlay must fail');
  assert.equal(bleedingBoot.opaque, false);
  assert.equal(bleedingBoot.hitOverlayAtCenter, false);
  assert.ok(bleedingBoot.failures.some((line) => /not opaque enough/.test(line)));
  assert.ok(bleedingBoot.failures.some((line) => /bled through at viewport centre/.test(line)));

  // Corner-only box also fails even if opaque.
  const cornerOnlyBoot = evaluateBootIsolation({
    active: true,
    hidden: false,
    box: { x: 20, y: 600, width: 540, height: 240 },
    viewport: { width: 1536, height: 864 },
    backgroundColor: 'rgba(5, 8, 15, 0.98)',
    hitOverlayAtCenter: false,
  });
  assert.equal(cornerOnlyBoot.ok, false);
  assert.equal(cornerOnlyBoot.coversViewport, false);

  // Full-viewport opaque void backdrop passes while active, and hidden overlay passes when inactive.
  const isolatedBoot = evaluateBootIsolation({
    active: true,
    hidden: false,
    box: { x: 0, y: 0, width: 1536, height: 864 },
    viewport: { width: 1536, height: 864 },
    backgroundColor: 'rgba(5, 8, 15, 0.98)',
    opacity: 1,
    pointerEvents: 'auto',
    zIndex: 90,
    hudMaxZIndex: 20,
    hitOverlayAtCenter: true,
  });
  assert.equal(isolatedBoot.ok, true, isolatedBoot.failures.join('; '));

  const dismissedBoot = evaluateBootIsolation({ active: false, hidden: true });
  assert.equal(dismissedBoot.ok, true);
});

test('FIXTURE: boot isolation checks pointer input, chrome plane and every hit point', () => {
  const isolated = {
    active: true,
    hidden: false,
    box: { x: 0, y: 0, width: 1280, height: 720 },
    viewport: { width: 1280, height: 720 },
    backgroundColor: 'rgba(5, 8, 15, 0.97)',
    opacity: 1,
    pointerEvents: 'auto',
    zIndex: 90,
    hudMaxZIndex: 20,
    hitPoints: [{ hitBoot: true }, { hitBoot: true }],
  };
  assert.equal(evaluateBootIsolation(isolated).ok, true);

  const unmeasured = evaluateBootIsolation({
    ...isolated,
    opacity: null,
    pointerEvents: null,
    zIndex: null,
    hudMaxZIndex: null,
  });
  assert.equal(unmeasured.ok, false);
  assert.ok(unmeasured.failures.some((line) => /opacity was not measured/.test(line)));
  assert.ok(unmeasured.failures.some((line) => /pointer input was not measured/.test(line)));
  assert.ok(unmeasured.failures.some((line) => /z-order were not measured/.test(line)));

  const emptyHits = evaluateBootIsolation({ ...isolated, hitPoints: [] });
  assert.equal(emptyHits.ok, false);
  assert.equal(emptyHits.pointsExpected, 0);
  assert.ok(emptyHits.failures.some((line) => /sample is empty/.test(line)));

  const pointerless = evaluateBootIsolation({ ...isolated, pointerEvents: 'none' });
  assert.equal(pointerless.ok, false);
  assert.equal(pointerless.blocksPointer, false);
  assert.ok(pointerless.failures.some((line) => /does not block pointer input/.test(line)));

  const belowChrome = evaluateBootIsolation({ ...isolated, zIndex: 10, hudMaxZIndex: 20 });
  assert.equal(belowChrome.ok, false);
  assert.equal(belowChrome.aboveChrome, false);
  assert.ok(belowChrome.failures.some((line) => /not above the HUD chrome/.test(line)));

  const occluded = evaluateBootIsolation({
    ...isolated,
    hitPoints: [{ hitBoot: true }, { hitBoot: false, hitId: 'core-reticle' }],
  });
  assert.equal(occluded.ok, false);
  assert.equal(occluded.pointsHit, 1);
  assert.equal(occluded.pointsExpected, 2);
  assert.ok(occluded.failures.some((line) => /hit point/.test(line)));
});

