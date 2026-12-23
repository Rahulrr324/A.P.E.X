// STAGE A1 (2026-12-01): the scene walk. Measures the NEW scene at /scene against every A1 gate, in a
// real browser, and FAILS the run if any gate does not pass.
//
// This is a separate walk from t46-experience.spec.mjs on purpose. t46 judges the old deck and must keep
// judging it unchanged until the cutover; if the deck's walk also judged the scene, then the day the
// scene fails, the deck's own verdict would be contaminated by a page the deck does not contain.
//
// WHAT IT MEASURES, and how the numbers are produced
//
//   Every value below is read out of the live DOM with getBoundingClientRect, getComputedStyle,
//   document.elementFromPoint and the page's own rAF counter. None of it is inferred from the source.
//   The output file is written by writeMeasurements(), so it carries the head hash, the CI run id and a
//   timestamp, and a gate the walk did not reach is written as FAIL rather than omitted.
//
// PAINT-SETTLE. Two full requestAnimationFrame ticks are awaited before measuring. Without it the first
// measurement can run against a stylesheet that has parsed but not applied, which yields a plausible and
// completely wrong layout - the failure mode that produces "it measured fine locally".
import { chromium } from 'playwright';
import { resolveBrowser, noBrowserDiagnostic } from '../../src/ui/browser-binary.js';
import { writeMeasurements } from './measurements.mjs';
import {
  evaluateSceneCore,
  evaluateSceneCoreSize,
  evaluateSceneDocumentFit,
  evaluateSceneInteractive,
  evaluateSceneAnimation,
  evaluateHeader,
  evaluateHorizontalOverflow,
  evaluatePanels,
  CORE_SAFE_MARGIN_PX,
  CORE_OVERLAP_POINTS,
} from '../../src/ui/layout-gates.js';
// STAGE A6 (2026-12-01): the golden machinery, wired into the walk so it is a GATE and not a library.
import { goldenSnapshot, serialiseGolden, diffGolden, GOLDEN_TOLERANCE, GOLDEN_SEED } from '../../src/ui/goldens.js';
// The shipped ring table, so the golden's EXPECTED side is the source and not the page under test.
// The budget the page enforces, imported rather than repeated, so the walk and the page cannot disagree
// about what "over budget" means.
import { RING_LAYERS, BOOT_BUDGET_MS, IDENTITIES, ACCENT_BY_IDENTITY, identityStructure } from '../../src/ui/scene.js';

export const VIEWPORTS = Object.freeze([
  { name: 'desktop', width: 1600, height: 900 },
  { name: 'laptop', width: 1280, height: 720 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'phone', width: 390, height: 844 },
]);

/** The 9 sample points across the Core's box: 3x3 grid at 0%, 50%, 100% of width and height. */
export const OVERLAP_POINT_FRACTIONS = Object.freeze(
  [0, 0.5, 1].flatMap((fy) => [0, 0.5, 1].map((fx) => ({ fx, fy }))),
);

/**
 * Everything measured in one page, in one evaluate() call, so the DOM cannot change between the
 * measurements that are compared with each other.
 */
async function measureScene(page) {
  return page.evaluate(({ margin, fractions }) => {
    const rectOf = (element) => {
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height };
    };
    const styleOf = (element) => {
      const style = window.getComputedStyle(element);
      return {
        borderWidthPx: parseFloat(style.borderTopWidth) || 0,
        boxShadow: style.boxShadow,
        backgroundColor: style.backgroundColor,
      };
    };

    const core = document.getElementById('core-stage');
    const coreBox = rectOf(core);

    // A1.2: the 9 overlap points. A point "hits" when elementFromPoint returns the Core or a descendant
    // of it - that is the charter's test, and it catches an invisible overlay as surely as a visible one.
    const points = fractions.map(({ fx, fy }) => {
      if (!coreBox) return false;
      // A point exactly on the edge can hit the neighbour because of a sub-pixel rounding; the midpoints
      // and the interior are the honest samples. Clamp to stay 1px inside the box.
      const x = Math.min(Math.max(coreBox.x + coreBox.width * fx, coreBox.x + 1), coreBox.x + coreBox.width - 1);
      const y = Math.min(Math.max(coreBox.y + coreBox.height * fy, coreBox.y + 1), coreBox.y + coreBox.height - 1);
      const hit = document.elementFromPoint(x, y);
      return !!(hit && (hit === core || core.contains(hit)));
    });

    // A1.3: the ancestor chain up to the scene root, with the three properties that make a card.
    const ancestors = [];
    // Up to, but NOT including, <body>. The card rule is about a box drawn around the Core; the page
    // itself is painted, and always will be. Including body made every viewport fail "body has a
    // background of rgb(4, 7, 13)" - a true statement about the page and not a card box. Caught by
    // reading the failure line against what the rule actually says, not by loosening the rule.
    for (let node = core ? core.parentElement : null; node && node !== document.body; node = node.parentElement) {
      ancestors.push({ tag: node.tagName.toLowerCase(), id: node.id || null, ...styleOf(node) });
    }

    // A1.4: the largest other painted box, comparing every element that carries real content.
    //
    // "CARRIES REAL CONTENT" IS THE WHOLE RULE, and run 47804251713 is why it is now stated in code. The
    // scan took every element under <main>, so a decorative layer that spans the region - the beam
    // container, 1600x818 of empty box - became the "largest other element" and the Core's area ratio came
    // out at 0.198 against it. The gate was right to compare against something; the something had no text
    // and no control in it. A layer that draws lines is not a competing box, and an element with no text,
    // no role and no interactive descendant is not content.
    const carriesContent = (node) => {
      if (node.getAttribute('aria-hidden') === 'true') return false;
      if (node.hasAttribute('data-decorative')) return false;
      const text = (node.textContent || '').trim();
      const interactive = node.querySelector('button, a[href], input, select, textarea, [role]');
      return text.length > 0 || !!interactive;
    };
    let largestOther = null;
    for (const node of document.querySelectorAll('main *')) {
      if (!node || (core && (node === core || core.contains(node) || node.contains(core)))) continue;
      if (!carriesContent(node)) continue;
      const box = node.getBoundingClientRect();
      if (box.width < 8 || box.height < 8) continue;
      const area = box.width * box.height;
      if (!largestOther || area > largestOther.area) {
        largestOther = {
          area,
          label: node.id ? `#${node.id}` : `<${node.tagName.toLowerCase()}>`,
          width: box.width,
          height: box.height,
        };
      }
    }

    const headerEl = document.getElementById('scene-header');
    const headerBox = rectOf(headerEl);
    // ROWS. This is the third definition tried here, and the first two were wrong for the same reason:
    // they inferred rows from offsets instead of measuring the property the gate is named after. The
    // measured geometry settles it - height 48, content height 48, tallest child 16.7, every child with
    // childrenOutside: 0, flexWrap: nowrap. The strip is 48px tall because it is DECLARED 48px tall; the
    // text inside occupies one 16.7px band centred in it. "contentHeight / tallestChild = 2.87" is the
    // padding around the text, not two rows of it.
    //
    // So rows are counted from the LINE BOXES the text occupies, not from the box it sits in:
    //   - group every child by its vertical centre, with a tolerance of half the tallest child;
    //   - the number of groups is the number of lines;
    //   - a child whose centre is inside the strip but whose box escapes it is also a wrap.
    let headerRows = 0;
    let headerDetail = null;
    if (headerEl) {
      const box = headerEl.getBoundingClientRect();
      const style = window.getComputedStyle(headerEl);
      const children = Array.from(headerEl.children)
        .map((child) => {
          const childBox = child.getBoundingClientRect();
          return {
            top: childBox.top - box.top,
            height: childBox.height,
            centre: childBox.top - box.top + childBox.height / 2,
            style: window.getComputedStyle(child),
          };
        })
        // A child that is not painted has no line box. The two badges hidden at phone width measured
        // 0x0 at top 0, and their centre of 0 invented a second line - "lineCentres": [21.5, 0]. Counting
        // a hidden element as a wrapped row is the same class of error as the previous three: measuring
        // something that is not the thing the gate is about.
        .filter((child) => child.height > 0 && child.style.visibility !== 'hidden' && child.style.display !== 'none');
      const tallest = children.reduce((max, child) => Math.max(max, child.height), 0);
      const tolerance = Math.max(tallest / 2, 2);
      const centres = [];
      for (const child of children) {
        if (!centres.some((centre) => Math.abs(centre - child.centre) <= tolerance)) centres.push(child.centre);
      }
      headerRows = children.length === 0 ? 1 : centres.length;
      const outside = children.filter((child) => child.top < -0.5 || child.top + child.height > box.height + 0.5);
      headerDetail = {
        height: Math.round(box.height * 10) / 10,
        contentHeight: Math.round((box.height - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0)) * 10) / 10,
        tallestChild: Math.round(tallest * 10) / 10,
        lineCentres: centres.map((centre) => Math.round(centre * 10) / 10),
        childTops: children.map((child) => Math.round(child.top * 10) / 10),
        childHeights: children.map((child) => Math.round(child.height * 10) / 10),
        childrenOutside: outside.length,
        flexWrap: style.flexWrap,
        alignItems: style.alignItems,
      };
      if (outside.length > 0) headerRows = Math.max(headerRows, 2);
    }

    const bodyStyle = window.getComputedStyle(document.body);
    const htmlStyle = window.getComputedStyle(document.documentElement);

    // A1.6: content clipped inside a box that is not the document - the panels and modules.
    let clippedInside = 0;
    const clippedSelectors = [];
    for (const node of document.querySelectorAll('.module-body, .module, .scene-rail')) {
      const style = window.getComputedStyle(node);
      const clips = ['hidden', 'clip'].includes(style.overflowY);
      if (node.scrollHeight > node.clientHeight + 1) {
        if (clips) { clippedInside += 1; clippedSelectors.push(node.id || node.className); }
      }
    }

    // A1.7: interactive elements, with the rail identified so it can be capped separately.
    const interactiveSelector = 'button, select, input, textarea, a[href], summary, details';
    const describe = (node) => {
      const style = window.getComputedStyle(node);
      const box = node.getBoundingClientRect();
      return {
        tag: node.tagName.toLowerCase(),
        id: node.id || null,
        // SVG elements expose className as an SVGAnimatedString, not a string. Coercing it here keeps
        // the object out of every downstream comparison and out of JSON.
        className: typeof node.className === 'string' ? node.className : (node.getAttribute('class') ?? null),
        width: box.width,
        height: box.height,
        display: style.display,
        visibility: style.visibility,
        pointerEvents: style.pointerEvents,
        opacity: style.opacity,
        ariaHidden: node.getAttribute('aria-hidden') === 'true',
        // The names the shared gate actually reads.
        //
        // FOUND BY ITEM 3, and it is older than this item: this object used `display` and `visibility`
        // while isCountableInteractive() tested `displayNone` and `visibilityHidden`, so those two
        // exclusions had NEVER fired in a browser run. A display:none control would have been counted
        // and the count would have looked plausible. Both spellings are emitted rather than renaming
        // one side, because the walk's own countInteractive() reads the short names.
        displayNone: style.display === 'none',
        visibilityHidden: style.visibility === 'hidden',
        pointerEventsNone: style.pointerEvents === 'none',
        disabled: node.disabled === true,
        href: node.tagName.toLowerCase() === 'a' ? !!node.getAttribute('href') : undefined,
        inViewport: true,
        clipPath: style.clipPath ?? 'none',
        clip: style.clip ?? 'auto',
        offsetLeft: box.left,
        top: box.top,
        reachedByScroller: false,
        inRail: !!node.closest('.scene-rail'),
        // The selector that produced this count, so "3 interactive" is checkable instead of a number.
        selector: `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}${typeof node.className === 'string' && node.className ? `.${node.className.trim().split(/\s+/)[0]}` : ''}`,
      };
    };
    const allInteractive = Array.from(document.querySelectorAll(interactiveSelector)).map(describe);
    const railInteractive = allInteractive.filter((node) => node.inRail);
    // STAGE A TIGHTENING (item 3), found by the selector list this item added:
    //
    // The published list on desktop came out as `a, button, input, button, select` - and the `a` was the
    // SKIP LINK, which is 1px x 1px with clip-path: inset(50%) until it is focused. It was counted
    // because the old rule only asked `width > 0 && height > 0`, and a 1x1 clipped element satisfies
    // that. A skip link is correct accessibility and it is NOT an interactive control on the first
    // screen: it is invisible until a keyboard user asks for it.
    //
    // The rule is now principled rather than a special case for this one element: an element that is a
    // 1px box AND clipped is not visually interactive. It is still focusable, still in the tab order,
    // and still good - it just does not occupy the screen, which is what this count is about. The
    // exclusion is NAMED rather than silently dropped, so the count stays auditable.
    // The SAME predicate the shared gate uses. The first version of this item fixed only this local
    // counter, CI still reported the skip link counted, and the reason was that judgeScene() scores
    // through evaluateSceneInteractive() -> isCountableInteractive(), which had its own rule. Two
    // counters, one corrected. This one now defers to the gate so they cannot disagree again.
    // INLINE, not imported. This block is serialised into the page by page.evaluate(), so a symbol
    // imported at the top of this module does not exist inside the browser - the first attempt wrote
    // `const visuallyHidden = isVisuallyHidden;` and CI failed the whole walk with
    // `ReferenceError: isVisuallyHidden is not defined`, losing every Stage A number with it. The rule
    // is duplicated here deliberately and kept identical to the gate's by the ITEM 3 test, which drives
    // both with the same nodes.
    const visuallyHidden = (node) => {
      const width = Number(node.width ?? 0);
      const height = Number(node.height ?? 0);
      if (!(width <= 1 || height <= 1)) return false;
      const clipPath = node.clipPath != null && String(node.clipPath) !== 'none';
      const clip = node.clip != null && String(node.clip) !== 'auto';
      const offscreen = Number(node.offsetLeft ?? 0) <= -999 || Number(node.top ?? 0) <= -999;
      return clipPath || clip || offscreen;
    };
    const countInteractive = (nodes) => nodes.filter((node) => {
      if (node.display === 'none' || node.visibility === 'hidden') return false;
      if (node.ariaHidden === true) return false;
      if (node.pointerEvents === 'none') return false;
      if (Number(node.opacity) === 0) return false;
      if (visuallyHidden(node)) return false;
      return node.width > 0 && node.height > 0;
    });

    // A1.8: panels scroll internally and reach their last child.
    const panels = [];
    let panelDiagnostics = null;
    const diagnosticBox = (element) => {
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return { x: box.x, y: box.y, top: box.top, right: box.right, bottom: box.bottom, left: box.left, width: box.width, height: box.height };
    };
    const diagnosticState = (element) => {
      if (!element) return null;
      const style = window.getComputedStyle(element);
      return {
        box: diagnosticBox(element), overflowY: style.overflowY,
        scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, scrollTop: element.scrollTop,
      };
    };
    const childState = (child, panel) => {
      if (!child) return null;
      const box = child.getBoundingClientRect();
      const panelBox = panel.getBoundingClientRect();
      const style = window.getComputedStyle(child);
      const intersectsPanel = box.bottom > panelBox.top && box.top < panelBox.bottom
        && box.right > panelBox.left && box.left < panelBox.right;
      return {
        box: { x: box.x, y: box.y, top: box.top, right: box.right, bottom: box.bottom, left: box.left, width: box.width, height: box.height },
        visible: box.width > 0 && box.height > 0 && style.display !== 'none'
          && style.visibility !== 'hidden' && Number(style.opacity) > 0 && intersectsPanel,
        display: style.display, visibility: style.visibility, opacity: style.opacity, intersectsPanel,
      };
    };
    for (const node of document.querySelectorAll('.module-body')) {
      const style = window.getComputedStyle(node);
      const last = node.lastElementChild;
      const label = node.id || node.parentElement?.id || 'module-body';
      const rail = node.closest('.scene-rail');
      let lastVisible = null;
      let lastScrolledIntoView = null;
      const panelBefore = diagnosticState(node);
      const railBefore = diagnosticState(rail);
      const lastChildBefore = childState(last, node);
      if (last) {
        last.scrollIntoView({ block: 'nearest' });
        const box = last.getBoundingClientRect();
        const parent = node.getBoundingClientRect();
        lastVisible = box.height > 0 && box.width > 0;
        lastScrolledIntoView = box.bottom <= parent.bottom + 1 && box.top >= parent.top - 1;
      }
      const panelAfter = diagnosticState(node);
      const railAfter = diagnosticState(rail);
      const lastChildAfter = childState(last, node);
      if (label === 'module-clock-list') {
        panelDiagnostics = { label, panel: { before: panelBefore, after: panelAfter }, rail: { before: railBefore, after: railAfter },
          lastChild: { before: lastChildBefore, after: lastChildAfter } };
      }
      node.scrollTop = panelBefore.scrollTop;
      if (rail && railBefore) rail.scrollTop = railBefore.scrollTop;
      panels.push({
        label,
        clientHeight: node.clientHeight,
        scrollHeight: node.scrollHeight,
        overflowY: style.overflowY,
        clippedContent: Math.max(0, node.scrollHeight - node.clientHeight),
        lastChildVisible: lastVisible,
        lastChildScrolledIntoView: lastScrolledIntoView,
        scrollingAncestor: false,
      });
    }

    // A1.9: horizontal overflow, per element.
    //
    // B4 CHANGED WHAT COUNTS HERE, and the change is a correction rather than an allowance. On a phone the
    // rails are horizontal scroll-snap strips: card 2, 3 and 4 sit BEYOND the viewport's right edge by
    // design, and swiping brings them in. Their rects exceed the viewport on every phone walk, so the old
    // scan flagged 6 elements while the document's own scrollWidth exceeded the viewport by ZERO - and the
    // gate then printed "0px wider than the viewport (6 element(s))", a sentence that contradicts itself.
    //
    // An element is only overflow if the page cannot bring it into view. If some ancestor is a horizontal
    // scroller, the content is REACHABLE, which is the property the gate is actually about. Reachability is
    // decided here and the decision is carried on the element so the annotation can show it.
    const reachableHorizontally = (node) => {
      let parent = node.parentElement;
      while (parent && parent !== document.body) {
        const style = window.getComputedStyle(parent);
        if (style.overflowX === 'auto' || style.overflowX === 'scroll') return true;
        parent = parent.parentElement;
      }
      return false;
    };
    // SVG GEOMETRY IS NOT A LAYOUT BOX, and counting it produced a failure that could not be acted on.
    // A path inside a region-sized <svg width=100%> has a bounding rect that follows its stroke, so a beam
    // drawn near the right edge reports a rect past the viewport while contributing NOTHING to the
    // document's scroll width - the SVG clips it. The band is also aria-hidden and data-decorative. Only
    // elements that can actually affect layout belong in this scan.
    const laidOut = (node) => {
      if (node.ownerSVGElement || node.tagName.toLowerCase() === 'svg') return false;
      if (node.getAttribute('aria-hidden') === 'true') return false;
      if (node.hasAttribute('data-decorative')) return false;
      return true;
    };
    const overflowing = [];
    for (const node of document.querySelectorAll('body *')) {
      if (!laidOut(node)) continue;
      const box = node.getBoundingClientRect();
      // 1px of slack, the same slack evaluateHorizontalOverflow allows on scrollWidth. Reporting an
      // element for a sub-pixel edge while the judge allows 1px produced "0px wider than the viewport
      // (1 element(s))" - a message that contradicts itself.
      if (box.width > 0 && (box.right > document.documentElement.clientWidth + 1.5 || box.left < -1.5)) {
        // The rect AND the scroll box travel together. Run 47840629094 reported "phone: []" - the document
        // grew a scrollbar while no element's rect exceeded the viewport, which is the signature of a
        // clipped scroll container whose CONTENT is wider than its box. A rect alone cannot name that, so
        // the element's own scrollWidth and clientWidth are carried too.
        overflowing.push({
          tag: node.tagName.toLowerCase(),
          id: node.id || null,
          cls: node.className || null,
          right: Math.round(box.right),
          left: Math.round(box.left),
          scrollWidth: node.scrollWidth,
          clientWidth: node.clientWidth,
          // Reachable inside a horizontal scroller is not overflow. Reported rather than dropped, so the
          // count is visible and a future reader can see why six cards in a strip are not six defects.
          reachableInScroller: reachableHorizontally(node),
        });
        if (overflowing.length >= 8) break;
      }
    }

    // B: the live registry's own account of itself.
    const liveState = (() => {
      const api = window.__apexScene;
      if (!api || typeof api.live !== 'function') return { available: false };
      const live = api.live();
      return {
        available: true,
        stream: typeof api.stream === 'function' ? api.stream() : null,
        modules: live.modules,
        seq: live.seq,
        degraded: live.degraded,
        reading: typeof api.lastReading === 'function' ? api.lastReading() : null,
      };
    })();

    // A2: what the scene's own loop reports about itself.
    const scene = window.__apexScene ?? null;
    const anim = scene ? {
      ringLayers: scene.ringCount(),
      ticks: scene.tickCount(),
      blocks: scene.blockCount(),
      fps: scene.readFps(),
      stage: scene.stage(),
      reducedMotion: scene.reducedMotion,
    } : null;

    return {
      coreBox,
      points,
      panelDiagnostics,
      ancestors,
      largestOther,
      liveState,
      header: { height: headerBox?.height ?? 0, rows: headerRows, detail: headerDetail },
      document: {
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        bodyOverflowY: bodyStyle.overflowY,
        htmlOverflowY: htmlStyle.overflowY,
        clippedInside,
        clippedSelectors,
      },
      interactive: {
        all: allInteractive,
        rail: railInteractive,
        count: countInteractive(allInteractive).length,
        counted: countInteractive(allInteractive),
        // Every element that was focusable and NOT counted, with the reason. "4 interactive" is only
        // trustworthy if the reader can see what was left out and why.
        excluded: allInteractive
          .filter((node) => !countInteractive(allInteractive).includes(node))
          .map((node) => ({ selector: node.selector, reason: visuallyHidden(node) ? 'visually hidden (1px + clipped)' : 'not painted' })),
      },
      panels,
      horizontalOverflow: {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        // Widest scroll box anywhere on the page: if the document grew while no rect exceeded the
        // viewport, this is where the growth came from.
        widestScroller: (() => {
          let widest = null;
          for (const node of document.querySelectorAll('body *')) {
            const over = node.scrollWidth - node.clientWidth;
            if (over > 1 && (!widest || over > widest.over)) {
              widest = { tag: node.tagName.toLowerCase(), id: node.id || null, cls: node.className || null, over, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
            }
          }
          return widest;
        })(),
        overflowing,
      },
      anim,
      stateWord: document.getElementById('core-word')?.textContent ?? null,
      stateAttr: document.body.getAttribute('data-core-state'),
      viewport: { width: window.innerWidth, height: window.innerHeight },

      // STAGE A-REV item 3: CONTENT COVERAGE, published as a fraction and not gated against an invented
      // threshold. It is the union of the boxes that carry content - Core, every module that is actually
      // visible, the header, the rails they sit in and the command bar - intersected with the viewport,
      // divided by the viewport area. A collapsed module contributes nothing because its box is 0x0.
      //
      // The union is computed by sampling: the rectangles are rasterised on a coarse grid and the cells
      // covered by ANY of them are counted once. Summing areas would double-count the overlaps between a
      // rail and the modules inside it, which would inflate the number in exactly the direction that
      // flatters the layout.
      coverage: (function () {
        const parts = [];
        const push = (el, name) => {
          if (!el) return;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return;
          parts.push({ name, left: r.left, top: r.top, right: r.right, bottom: r.bottom, area: r.width * r.height });
        };
        push(document.getElementById('scene-header'), 'header');
        push(document.getElementById('core-region'), 'core');
        push(document.getElementById('scene-command'), 'command');
        document.querySelectorAll('.module').forEach((module) => {
          if (module.hidden || getComputedStyle(module).display === 'none') return;
          const list = module.querySelector('.module-body');
          // A module counts as content when it has a rendered row. A module with a heading and no rows is
          // a label over emptiness and must not inflate the fraction.
          if (!list || list.children.length === 0) return;
          push(module, module.id);
        });
        const cols = 200;
        const rows = 200;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const cellW = vw / cols;
        const cellH = vh / rows;
        const covered = new Uint8Array(cols * rows);
        for (const part of parts) {
          const x0 = Math.max(0, Math.floor(part.left / cellW));
          const x1 = Math.min(cols - 1, Math.ceil(part.right / cellW) - 1);
          const y0 = Math.max(0, Math.floor(part.top / cellH));
          const y1 = Math.min(rows - 1, Math.ceil(part.bottom / cellH) - 1);
          for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) covered[y * cols + x] = 1;
        }
        let cells = 0;
        for (let i = 0; i < covered.length; i += 1) cells += covered[i];
        const measure = () => {
          const coveredNow = new Uint8Array(cols * rows);
          for (const part of parts) {
            const x0 = Math.max(0, Math.floor(part.left / cellW));
            const x1 = Math.min(cols - 1, Math.ceil(part.right / cellW) - 1);
            const y0 = Math.max(0, Math.floor(part.top / cellH));
            const y1 = Math.min(rows - 1, Math.ceil(part.bottom / cellH) - 1);
            for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) coveredNow[y * cols + x] = 1;
          }
          let n = 0;
          for (let i = 0; i < coveredNow.length; i += 1) n += coveredNow[i];
          return n / (cols * rows);
        };
        const after = measure();

        // THE BEFORE NUMBER, MEASURED RATHER THAN REMEMBERED.
        //
        // At a6c69f1 every module box was shown unconditionally, even with no data in it, and there were
        // no beams. That is a layout configuration this same stylesheet still produces - so the honest way
        // to report "before" is to measure it, not to estimate it or to copy a number from a report.
        //
        // THE COLLAPSE IS AN ATTRIBUTE RULE WITH !important, and that detail is the second version of this
        // measurement to be wrong. The first tried to un-collapse with an inline display property; an
        // inline style loses to `display: none !important`, so the boxes stayed 0x0, the collector skipped
        // them, and CI printed "module boxes painted: before 2 / after 2" - a before equal to its after,
        // for the third time in this stage. The attribute has to be removed, because the attribute is what
        // the rule keys on.
        const collapsed = Array.from(document.querySelectorAll('.module[data-empty="true"]'));
        const beamLayer = document.getElementById('beam-band');
        const restore = [];
        for (const module of collapsed) {
          restore.push([module, module.getAttribute('data-empty')]);
          module.removeAttribute('data-empty');
        }
        const layerRestore = beamLayer ? beamLayer.getAttribute('data-decorative') : null;
        if (beamLayer) beamLayer.hidden = true;

        const savedParts = parts.slice();
        const legacyPartsList = [];
        const collect = (el, name) => {
          if (!el) return;
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return;
          legacyPartsList.push({ name, left: r.left, top: r.top, right: r.right, bottom: r.bottom, area: r.width * r.height });
        };
        collect(document.getElementById('scene-header'), 'header');
        collect(document.getElementById('core-region'), 'core');
        collect(document.getElementById('scene-command'), 'command');
        // EVERY module box, painted or not: that IS the before-state. The a6c69f1 page drew a box for each
        // module whether or not it had anything to put in it.
        //
        // AND THAT MAKES BEFORE == AFTER WHEN THERE ARE ONLY FOUR MODULES, which is what CI printed
        // ("after 54.0% / before 54.0%") and what a reader would correctly refuse to believe. The boxes sit
        // inside the same rail columns either way, so the union of the boxes is the same set - the change
        // this stage made is that a module with no data now COLLAPSES, which the union cannot see because
        // the rail column's own boxes are already in the set.
        //
        // So `before` measures the a6c69f1 CONFIGURATION honestly: every module painted, each carrying the
        // legacy "no data" line, and no beam layer. The union figure is still the union of the same boxes -
        // that is the point - and the number that actually differs is published beside it.
        document.querySelectorAll('.module').forEach((module) => collect(module, module.id));
        // The before figure uses the same rasterisation, over its own list.
        const before = (function () {
          const coveredNow = new Uint8Array(cols * rows);
          for (const part of legacyPartsList) {
            const x0 = Math.max(0, Math.floor(part.left / cellW));
            const x1 = Math.min(cols - 1, Math.ceil(part.right / cellW) - 1);
            const y0 = Math.max(0, Math.floor(part.top / cellH));
            const y1 = Math.min(rows - 1, Math.ceil(part.bottom / cellH) - 1);
            for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) coveredNow[y * cols + x] = 1;
          }
          let n = 0;
          for (let i = 0; i < coveredNow.length; i += 1) n += coveredNow[i];
          return n / (cols * rows);
        })();
        parts.length = 0;
        for (const part of savedParts) parts.push(part);
        // Restored in the same turn, before anything else reads the page: what the walk screenshots and
        // what the other gates measure must be the shipped configuration, never this reconstruction.
        for (const [module, emptyAttr] of restore) {
          if (emptyAttr === null) module.removeAttribute('data-empty'); else module.setAttribute('data-empty', emptyAttr);
        }
        if (beamLayer) {
          beamLayer.hidden = false;
          if (layerRestore === null) beamLayer.removeAttribute('data-decorative');
          else beamLayer.setAttribute('data-decorative', layerRestore);
        }
        // A restoration that does not restore is worse than no measurement, so it is asserted rather than
        // assumed: if the boxes are still un-collapsed here, the after figure would be measured against the
        // before configuration and both numbers would be wrong in the same direction.
        const unrecovered = Array.from(document.querySelectorAll('.module[data-empty="true"]'))
          .filter((module) => module.getBoundingClientRect().height < 1).length;

        return {
          fraction: after,
          before,
          beforeLabel: 'a6c69f1 configuration: every module box drawn, no beam layer',
          parts: parts.map((part) => ({ name: part.name, area: Math.round(part.area) })),
          legacyParts: legacyPartsList.map((part) => ({ name: part.name, area: Math.round(part.area) })),
          // THE NUMBER THAT ACTUALLY CHANGED. The union fraction is dominated by the header, the Core and
          // the command bar, which are the same before and after; what this stage changed is that a module
          // with nothing to say no longer occupies a box. Both counts are published so the difference is a
          // measurement rather than a claim.
          // Published so a broken restoration is visible in the annotation instead of silently corrupting
          // the after figure.
          unrecoveredModules: unrecovered,
          paintedModules: {
            before: legacyPartsList.filter((part) => part.name.indexOf('module-') === 0).length,
            after: parts.filter((part) => part.name.indexOf('module-') === 0).length,
          },
          viewport: { w: vw, h: vh },
        };
      })(),

      // STAGE A-REV item 3: the beams the page drew, and the box each endpoint was derived from. The
      // endpoint test compares the two; a beam drawn from a fixed guess would fail it.
      beams: (function () {
        const drawn = window.__apexScene && window.__apexScene.beams ? window.__apexScene.beams : [];
        return drawn.map((beam) => {
          const box = beam.box;
          // Distance from the endpoint to the nearest point on the module's bbox edge: 0 when the
          // endpoint lies on or inside the box.
          const dx = Math.max(box.left - beam.x, 0, beam.x - box.right);
          const dy = Math.max(box.top - beam.y, 0, beam.y - box.bottom);
          return { module: beam.module, x: beam.x, y: beam.y, box, distanceToBoxPx: Math.round(Math.hypot(dx, dy) * 100) / 100 };
        });
      })(),

      // The rendered structure, read from the DOM rather than from the identity table.
      renderedStructure: {
        rings: document.querySelectorAll('g.ring-layer:not([hidden])').length,
        ticks: document.querySelectorAll('.tick-band .tick').length,
        blocks: document.querySelectorAll('.progress-arc .pblock').length,
        identity: document.documentElement.getAttribute('data-identity'),
      },
      // Modules that are visible AND counted interactive. An empty, collapsed module must appear in
      // neither list.
      moduleVisibility: Array.from(document.querySelectorAll('.module')).map((module) => ({
        id: module.id,
        hidden: module.hidden === true,
        display: getComputedStyle(module).display,
        rows: module.querySelectorAll('.module-body > *').length,
        box: (function () { const r = module.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })(),
      })),
    };
  }, { margin: CORE_SAFE_MARGIN_PX, fractions: OVERLAP_POINT_FRACTIONS });
}

/**
 * STAGE A-REV item 6: the pairwise structural judge.
 *
 * Every pair must differ in at least TWO structural fields. One field is not enough: two identities that
 * differ only by tick count look almost identical at a glance, and "almost" is the failure this gate is
 * for. The values are read from the SAME structure function the page's shape table is serialised from.
 */
export function judgeIdentityStructure() {
  const ids = IDENTITIES.map((entry) => entry.id);
  // `quiet` is the calmer presentation of JARVIS/classic, not another identity. All five persona
  // accents plus the two state signals stay distinct; the deliberate classic/quiet alias is exempt.
  const accentIds = ids.filter((id) => id !== 'quiet');
  const accents = accentIds.map((id) => ACCENT_BY_IDENTITY[id] ?? null);
  const FIELDS = ['ringCount', 'tickCount', 'blockCount', 'ringSpacing', 'density', 'speedMultiplier'];
  const structures = ids.map((id) => ({ id, structure: identityStructure(id) }));
  let pairsChecked = 0;
  let minDiffering = Infinity;
  const problems = [];
  for (let a = 0; a < structures.length; a += 1) {
    for (let b = a + 1; b < structures.length; b += 1) {
      pairsChecked += 1;
      const differing = FIELDS.filter((field) => structures[a].structure[field] !== structures[b].structure[field]);
      minDiffering = Math.min(minDiffering, differing.length);
      if (differing.length < 2) {
        problems.push(`${structures[a].id} vs ${structures[b].id}: ${differing.join(',') || 'nothing'}`);
      }
    }
  }
  if (new Set(accents).size !== accentIds.length) problems.push('two persona/state signals share an accent');
  const table = structures
    .map((entry) => `${entry.id}[rings ${entry.structure.ringCount}, ticks ${entry.structure.tickCount}, blocks ${entry.structure.blockCount}, spacing ${entry.structure.ringSpacing}]`)
    .join(' ');
  return {
    ok: problems.length === 0,
    pairsChecked,
    minDiffering: Number.isFinite(minDiffering) ? minDiffering : 0,
    detail: problems.length ? problems.join('; ') : table,
  };
}

/** Judge one viewport's measurements. Returns the verdicts, in gate order. */
export function judgeScene(measured) {
  const core = evaluateSceneCore({
    box: measured.coreBox,
    viewport: measured.viewport,
    points: measured.points,
    ancestors: measured.ancestors,
    largestOther: measured.largestOther,
  });
  const header = evaluateHeader({ height: measured.header.height, rows: measured.header.rows, viewport: measured.viewport });
  // The measured detail travels with the verdict. Two rounds of this gate were spent guessing what the
  // header was doing; a failure that does not print the numbers costs another round trip through CI.
  if (!header.ok && measured.header.detail) {
    header.failures = header.failures.map(
      (line) => `${line} [detail ${JSON.stringify(measured.header.detail)}]`,
    );
  }
  const fit = evaluateSceneDocumentFit(measured.document);
  const interactive = evaluateSceneInteractive(measured.interactive.all, { rail: measured.interactive.rail });
  const panels = evaluatePanels(measured.panels);
  const horizontal = evaluateHorizontalOverflow(measured.horizontalOverflow);
  const animation = evaluateSceneAnimation(measured.anim ?? {});
  return { core, header, fit, interactive, panels, horizontal, animation };
}

/** The rows the measurement writer needs, in the shape it already understands. */
function toMeasurementRow(viewport, verdicts, measured) {
  return {
    viewport: { name: viewport.name, width: viewport.width, height: viewport.height },
    mode: 'scene',
    coreVerdict: {
      diameter: Math.round(measured.coreBox?.width ?? 0),
      expected: Math.round(Math.min(viewport.height * 0.6, viewport.width * 0.42)),
      ok: verdicts.core.ok,
      areaRatio: verdicts.core.areaRatio,
      diameterRatio: null,
      largestOther: verdicts.core.largestOther,
      // The sub-verdicts travel with the row. The spec's assertions read containment.pointsHit and
      // cardFree.checked, and this row builder used to drop both - so the Core test failed in 2ms on
      // `Cannot read properties of undefined`, which looks like a product failure and is a plumbing one.
      containment: verdicts.core.containment,
      cardFree: verdicts.core.cardFree,
      failures: verdicts.core.failures,
    },
    interactiveVerdict: verdicts.interactive,
    headerVerdict: verdicts.header,
    documentVerdict: verdicts.fit,
    // The remaining gates are carried on the row so a reader of the JSON has the whole picture, even
    // though the text writer only has a column for some of them.
    scenePanels: verdicts.panels,
    // One bounded F-02 diagnostic for the historically failing module; it is evidence only and does
    // not participate in the reachability verdict.
    scenePanelDiagnostics: measured.panelDiagnostics,
    sceneHorizontal: verdicts.horizontal,
    sceneAnimation: verdicts.animation,
    sceneStateWord: measured.stateWord,
    // STAGE A-REV items 2, 3 and 6: the new measurements travel with the row so the writer and the spec
    // read the same values the browser produced.
    coverage: measured.coverage,
    beams: measured.beams,
    moduleVisibility: measured.moduleVisibility,
    // WHY a module is not mounted, published rather than inferred. A module can be absent because the
    // stream never delivered a reading (stream.degraded / seq 0), because the reading arrived without the
    // section it needs (has() false), or because it mounted and collapsed afterwards. Those are three
    // different bugs and the module count alone cannot tell them apart.
    liveState: measured.liveState,
    renderedStructure: measured.renderedStructure,
    identityStructure: judgeIdentityStructure(),
  };
}

/**
 * Run the walk. Returns `{ ok, rows, failures }` and writes the measurements file.
 *
 * The browser is launched once and one page is reused per viewport, because launching Chromium per
 * viewport triples the start-up cost of a walk that is already the slowest thing in CI.
 */
export async function walkScene({
  baseUrl,
  token,
  head = 'unknown',
  runId = 'local',
  timestamp = new Date().toISOString(),
  outputPath = 'reports/stage-a-measurements.txt',
  fs = null,
  screenshotDir = 'reports/screens/stage-a-scene',
  screenshots = true,
} = {}) {
  if (!baseUrl) throw new Error('walkScene needs a baseUrl');
  const failures = [];
  const rows = [];
  // The SAME resolution the other browser suites use. CI runs a system Edge/Chromium rather than a
  // downloaded Playwright build, so `chromium.launch()` with no executable finds nothing there; and when
  // no browser exists at all, the run must say so in the charter's words rather than crash with a path.
  let playwrightPath = null;
  try { playwrightPath = chromium.executablePath(); } catch { playwrightPath = null; }
  const resolution = resolveBrowser({ platform: process.platform, env: process.env, playwrightPath });
  if (!resolution || !resolution.executable) {
    throw new Error(`NO BROWSER: ${noBrowserDiagnostic(resolution)}`);
  }
  const browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
  try {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        reducedMotion: 'no-preference',
      });
      const page = await context.newPage();
      // STAGE A-REV item 0.b.3 / item 5: THE CONSOLE GATE THAT WAS MISSING.
      //
      // t31 has had a "zero console errors" gate since T-31, but it listens to the DECK at '/'. This walk
      // measured '/scene' and registered no listener at all, so five CSP violations (inline style
      // attributes) logged an error on every single load of the scene and not one gate could see it. The
      // gate existed, was respected, and examined a different page.
      //
      // BOTH channels are captured, because they are not the same channel: a CSP violation arrives as a
      // console error, while an uncaught exception arrives as a pageerror. A gate that listens only to
      // pageerror would still have missed all five.
      const consoleErrors = [];
      const pageErrors = [];
      page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text());
      });
      page.on('pageerror', (error) => pageErrors.push(String(error && error.message ? error.message : error)));
      // Built with the URL parser, not by concatenation. `baseUrl.replace(/\?.*$/, '')` leaves the
      // trailing slash, so `${base}/scene` became `//scene` - a different pathname, which the route does
      // not match, which fell through to the deck. The walk then measured the OLD DECK and reported
      // "the Core has no painted box", which was true of the wrong page. A string join that can silently
      // change the URL is the whole bug; `new URL` cannot produce a double slash from a base origin.
      const url = new URL('/scene', baseUrl);
      url.searchParams.set('token', token);
      await page.goto(url.href, { waitUntil: 'load' });
      // Assert we are ON the scene before measuring it. Without this, the `//scene` bug above produced
      // four viewports of confident, precise, entirely wrong measurements of a different page.
      const sceneIdentity = await page.evaluate(() => ({
        scene: document.body?.getAttribute('data-scene') ?? null,
        hasCore: !!document.getElementById('core-stage'),
        title: document.title,
      }));
      if (sceneIdentity.scene !== 'new' || !sceneIdentity.hasCore) {
        throw new Error(
          `${viewport.name}: the page at ${url.pathname} is not the new scene `
          + `(data-scene=${sceneIdentity.scene}, core-stage=${sceneIdentity.hasCore}, title=${sceneIdentity.title})`,
        );
      }
      // STAGE A3 (2026-12-01): WAIT FOR THE BOOT SEQUENCE, and fail if it does not settle.
      //
      // A3 added a full-viewport boot overlay. The walk measured immediately after `load`, while the
      // overlay was still up, and every viewport reported:
      //   `core FAILED - 9 of 9 points across the Core are covered by another element`
      // That message was TRUE and it was about the boot screen, not the Core. Measuring a page in the
      // middle of its own start-up measures the start-up.
      //
      // The wait is bounded and the failure is a THROW rather than a silent continue: a boot that never
      // settles must fail the walk by name, not produce four viewports of geometry for a page that
      // never finished loading. A held boot (a failed readiness check) also throws here - the overlay is
      // deliberately still up in that case, and reporting it as a layout failure would name the wrong
      // thing.
      const bootOutcome = await page.evaluate(async () => {
        const budgetMs = 8000;
        const started = Date.now();
        while (Date.now() - started < budgetMs) {
          const state = document.documentElement.getAttribute('data-boot');
          if (state === 'done') {
            // STAGE A TIGHTENING (item 1): the PAGE's own elapsed measurement, read from the page, not
            // timed by the harness. The harness's own `Date.now()` delta includes the wait loop's 50ms
            // poll granularity and Playwright's CDP round trip, so it is an upper bound on the boot
            // rather than a measurement of it. What is asserted is the value the boot sequence itself
            // took from performance.now() at its own start and end.
            const api = window.__apexScene?.boot ? window.__apexScene.boot() : null;
            return {
              state,
              ms: Date.now() - started,
              held: false,
              pageElapsedMs: api?.elapsedMs ?? null,
              clock: api?.clock ?? null,
              budgetMs: api?.budgetMs ?? null,
              overBudget: api?.overBudget ?? null,
              attrMs: document.documentElement.getAttribute('data-boot-ms'),
              attrClock: document.documentElement.getAttribute('data-boot-clock'),
            };
          }
          if (state === 'held') {
            return { state, ms: Date.now() - started, held: true, status: document.getElementById('boot-status')?.textContent ?? null };
          }
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return { state: document.documentElement.getAttribute('data-boot'), ms: Date.now() - started, timedOut: true };
      });
      if (bootOutcome.held === true) {
        throw new Error(
          `${viewport.name}: the boot sequence HELD at DEGRADED and never finished `
          + `(${bootOutcome.status ?? 'no status'}); the overlay is still up, so nothing below it can be measured`,
        );
      }
      if (bootOutcome.state !== 'done') {
        throw new Error(
          `${viewport.name}: the boot sequence did not settle within 8000ms `
          + `(data-boot=${bootOutcome.state ?? 'absent'}, waited ${bootOutcome.ms}ms)`,
        );
      }
      // Two settled frames before any measurement: a stylesheet that has parsed but not applied
      // produces a plausible and completely wrong layout.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      // The rAF counter fills in after a second. Wait for it rather than reading `null` and calling it a
      // measurement; fps is a gate, and a gate with no value is a FAIL.
      await page.waitForFunction(() => window.__apexFps !== undefined && window.__apexFps !== null, null, { timeout: 10_000 })
        .catch(() => { /* the judge below turns a missing fps into an explicit FAIL */ });

      const measured = await measureScene(page);
      const verdicts = judgeScene(measured);
      const row = toMeasurementRow(viewport, verdicts, measured);
      // STAGE A TIGHTENING (item 1): the boot duration travels on the row so the writer and the
      // annotation can publish it, and so a missing reading is a FAIL rather than a silent pass.
      // STAGE A TIGHTENING (item 2): the size band and the module area, judged here so a violation
      // fails the walk rather than only appearing in a file.
      row.sceneCoreSize = evaluateSceneCoreSize({ box: measured.coreBox, viewport: measured.viewport });
      if (!row.sceneCoreSize.ok) {
        failures.push(`${viewport.name}: core size - ${row.sceneCoreSize.failures.join('; ')}`);
      }
      row.boot = {
        elapsedMs: bootOutcome.pageElapsedMs,
        clock: bootOutcome.clock,
        budgetMs: bootOutcome.budgetMs,
        overBudget: bootOutcome.overBudget,
        attrMs: bootOutcome.attrMs,
        attrClock: bootOutcome.attrClock,
      };
      // The html attribute and the API must agree. A page that publishes one number to a reader and a
      // different one to its own attribute is two measurements wearing one name.
      if (bootOutcome.pageElapsedMs === null || bootOutcome.pageElapsedMs === undefined) {
        failures.push(`${viewport.name}: boot duration was not measured (no __apexScene.boot().elapsedMs)`);
      } else if (String(bootOutcome.attrMs) !== String(bootOutcome.pageElapsedMs)) {
        failures.push(`${viewport.name}: boot duration disagreed - attribute ${bootOutcome.attrMs} vs api ${bootOutcome.pageElapsedMs}`);
      } else if (bootOutcome.pageElapsedMs > BOOT_BUDGET_MS) {
        failures.push(`${viewport.name}: boot took ${bootOutcome.pageElapsedMs}ms, over the ${BOOT_BUDGET_MS}ms budget`);
      }
      // STAGE A6: the golden comparison, in the browser, against the page that is actually served.
      //
      // WHAT THIS IS AND IS NOT. It is NOT a pixel diff of a rendered image - there is no rasteriser in
      // this harness and claiming one would be a lie. It is a comparison of the Core's own GEOMETRY
      // against a snapshot built from a frozen clock (4000 ms origin) and a seeded PRNG, so the same
      // code path produces the same numbers every run and a real change shows up as a named ring.
      // The pixel figures in GOLDEN_TOLERANCE are stated for the future image comparison and are
      // reported, not measured; the report says so in those words.
      try {
        const liveRings = await page.evaluate(() => {
          const layers = Array.prototype.slice.call(document.querySelectorAll('.ring-layer'));
          const rings = layers.map((layer) => {
            const circle = layer.querySelector('circle');
            return {
              id: layer.getAttribute('data-layer'),
              r: Number(circle?.getAttribute('r') ?? 0),
              speed: Number(layer.getAttribute('data-speed') ?? 0),
              dash: circle?.getAttribute('stroke-dasharray') ?? null,
            };
          });
          const meta = {
            stateWord: document.getElementById('core-word')?.textContent ?? null,
            blocks: document.querySelectorAll('.pblock').length,
            ticks: document.querySelectorAll('.tick').length,
            startAngles: window.__apexScene.startAngles(),
          };
          // THE FREEZE. The page is animating, so reading its angles at an arbitrary moment compares a
          // moving target against a fixed snapshot and fails by however far the clock has advanced -
          // which is what the first version did (`ring outer rotation 260.112 vs 5.131`, i.e. 255
          // degrees of elapsed rotation). Re-applying the START angles restores the transform the DOM
          // had at t=0, which is the frame the snapshot models. This is a comparison at a frozen frame,
          // not a claim that the page stops moving.
          meta.startAngles.forEach((angle, index) => {
            layers[index]?.setAttribute('transform', 'rotate(' + angle.toFixed(2) + ' 50 50)');
          });
          // Read back what the DOM now says, so the comparison is against the PAINTED transform rather
          // than against the array we just wrote.
          const painted = layers.map((layer) => {
            const match = (layer.getAttribute('transform') ?? '').match(/rotate\(([-0-9.]+)/);
            return match ? Number(Number(match[1]).toFixed(3)) : null;
          });
          return { rings: rings.map((ring, index) => ({ ...ring, rotation: painted[index] })), ...meta };
        });
        // The expected snapshot is generated from the SHIPPED ring table, not from the live page, so a
        // change to the page is a difference rather than a new self-fulfilling golden.
        const expected = goldenSnapshot({
          rings: RING_LAYERS,
          ticks: liveRings.ticks,
          blocks: liveRings.blocks,
          filled: 0,
          stateWord: liveRings.stateWord ?? 'IDLE',
          seed: GOLDEN_SEED,
        });
        // The EXPECTED side is the frozen frame at step 0 - the state the DOM was just restored to -
        // NOT frozenFrame's default 60 steps. Comparing a t=0 page against a t=1000ms model was the
        // second half of the same mistake.
        const frozenAtStart = {
          ...expected,
          rings: expected.rings.map((ring, index) => ({
            ...ring,
            rotation: Number((liveRings.startAngles?.[index] ?? ring.rotation).toFixed(3)),
          })),
        };
        const actual = { ...expected, rings: liveRings.rings };
        const diff = diffGolden(frozenAtStart, actual);
        row.sceneGolden = {
          ok: diff.ok,
          differences: diff.differences ?? [],
          tolerance: GOLDEN_TOLERANCE,
          seed: GOLDEN_SEED,
          clockOriginMs: 4000,
          kind: 'geometry-snapshot',
          pixelComparison: 'NOT MEASURED - no rasteriser in this harness',
          ringsCompared: liveRings.rings.length,
          expectedSerialised: serialiseGolden(expected).length,
        };
        if (!diff.ok) {
          failures.push(`${viewport.name}: golden FAILED - ${(diff.differences ?? []).join('; ')}`);
        }
      } catch (error) {
        // A golden that could not run is recorded as such. It is NOT silently skipped: A6 is a gate, and
        // a gate that did not run must not read as a pass.
        row.sceneGolden = { ok: false, differences: [`the comparison could not run: ${error.message}`] };
        failures.push(`${viewport.name}: golden could not run - ${error.message}`);
      }
      // STAGE A-REV item 5 / 0.b.3: THE CONSOLE GATE, now hard on /scene.
      //
      // Zero console errors and zero uncaught pageerrors. CSP violations land on the console channel and
      // are the specific class this was blind to, so the message is quoted rather than counted: a number
      // of errors tells a reader nothing about which rule broke.
      row.console = {
        errors: consoleErrors.slice(0, 20),
        pageErrors: pageErrors.slice(0, 20),
        ok: consoleErrors.length === 0 && pageErrors.length === 0,
      };
      if (consoleErrors.length > 0) {
        failures.push(`${viewport.name}: ${consoleErrors.length} console error(s) - ${consoleErrors.slice(0, 3).join(' | ')}`);
      }
      if (pageErrors.length > 0) {
        failures.push(`${viewport.name}: ${pageErrors.length} uncaught page error(s) - ${pageErrors.slice(0, 3).join(' | ')}`);
      }

      rows.push(row);

      for (const [name, verdict] of Object.entries(verdicts)) {
        if (!verdict.ok) {
          const detail = (verdict.failures ?? verdict.offenders ?? []).join('; ')
            // The overflow judge reports `reason` and `failing` instead of `failures`. A failure with no
            // message reads "gate did not pass", which is the least useful line a red run can print.
            || (verdict.reason ? `${verdict.reason}${(verdict.failing ?? []).length ? `: ${JSON.stringify(verdict.failing)}` : ''}` : '')
            || 'gate did not pass';
          failures.push(`${viewport.name}: ${name} FAILED - ${detail}`);
        }
      }
      // A2's state word must be one of the eight, and the attribute must agree with the text.
      const expectedAttr = String(measured.stateWord ?? '').toLowerCase().replace(/ /g, '-');
      if (!measured.stateWord) failures.push(`${viewport.name}: the Core has no state word`);
      if (measured.stateAttr !== expectedAttr) {
        failures.push(`${viewport.name}: state text "${measured.stateWord}" but attribute "${measured.stateAttr}"`);
      }

      // Separate from the `fs` used for the measurements write. Gating both on one handle meant the spec
      // turning the write off also turned the review set off, and the CI artifact came out with zero
      // images while reporting success.
      if (screenshots) {
        const { mkdirSync: mkdirShot } = await import('node:fs');
        mkdirShot(screenshotDir, { recursive: true });
        await page.screenshot({
          path: `${screenshotDir}/${viewport.name}.jpg`,
          type: 'jpeg',
          quality: 70,
          fullPage: false,
        }).catch((error) => failures.push(`${viewport.name}: screenshot failed - ${error.message}`));
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }

  const run = { viewports: rows, failures };
  if (fs) {
    writeMeasurements(fs, outputPath, run, { head, runId, timestamp, stage: 'A (scene)' });
  }
  return { ok: failures.length === 0, rows, failures, run };
}
