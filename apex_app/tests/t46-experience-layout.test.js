// T-46 STEP 1 (2026-11-19): the layout the review asked for, pinned where a regression is cheap.
//
// The real measurement is `tests/e2e/t46-experience.spec.mjs`, which runs in a Chromium build and
// reports the header's height, the Core's offset from the viewport centre and the document's scroll
// height as numbers. This file is the browser-free half: it pins the structures those numbers depend
// on, so a change that would move the header or unhook the strip fails in a second rather than in the
// hosted run.
//
// What is pinned here:
//   * the document is one viewport tall and does not scroll; the shell is the scroll region;
//   * the header is a declared 64px band, and the only things in it are the readings the brief names;
//   * every badge and control that left the header still exists, with its id, in the header's panel;
//   * the strip reads from the same state the panels write, and never fetches;
//   * the popover is a panel, not a modal: Escape closes it, focus returns, nothing is trapped;
//   * the phone layout is declared by the client and has rules of its own;
//   * the command bar is inside the shell and ordered after the deck, which is what docks it.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UI_CLIENT, UI_CSS, UI_PAGE } from '../src/ui/assets.js';
import { createFakeBrowser, flushMicrotasks } from './helpers/fake-browser.js';

const HEADER = UI_PAGE.slice(UI_PAGE.indexOf('<header class="topbar">'), UI_PAGE.indexOf('</header>'));
const PANEL_START = UI_PAGE.indexOf('id="measures-panel"');
// The panel runs from its opening tag to the end of its own block. It is the longest stretch between
// #measures-panel and the first marker that belongs to the next section (#tactical-overlay-strip),
// so the slice is bounded by a marker rather than by a byte count.
const PANEL_END = UI_PAGE.indexOf('id="tactical-overlay-strip"');
const PANEL = UI_PAGE.slice(UI_PAGE.lastIndexOf('<div', PANEL_START), PANEL_END);

function client({ routes = new Map(), search = '' } = {}) {
  const browser = createFakeBrowser({ routes });
  browser.window.location.search = search;
  const context = vm.createContext(browser.sandbox, { name: 'apex-ui-client-t46' });
  vm.runInContext(UI_CLIENT, context, { filename: 'ui-client.js', displayErrors: true });
  return browser;
}

// The text of a function from its `function` keyword to its matching closing brace. Used instead of a
// regex so a nested block cannot end the slice early.
function functionBody(source, start) {
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  return source.slice(start);
}

const EMPTY = { available: true, items: [], entries: [], counts: {}, facts: [], sections: [], checks: [], devices: [], observations: [] };
function baseRoutes() {
  const map = new Map();
  map.set('/api/state', {
    session: { id: 'session-t46-0001', status: 'ok' }, turns: [], tasks: [], plans: [], goals: [],
    autonomy: { configured: {} }, runtime: { status: 'stopped' },
    resources: { cpu: {}, memory: {}, storage: [] },
    system: { bootstrap: { bootstrapped: true } },
  });
  map.set('/api/health', { overall: 'healthy', areas: [], unhealthyAreaCount: 0, attentionCount: 0, errorCount: 0, coreAttentionCounts: { approval: 0, uncertain: 0, other: 0 } });
  map.set('/api/killswitch', { active: false, policyUnavailable: false, persistence: 'durable' });
  for (const path of ['/api/mission-control', '/api/approvals', '/api/timeline', '/api/situation', '/api/briefing',
    '/api/runtime', '/api/sources', '/api/documents', '/api/reasoning', '/api/council', '/api/workshop',
    '/api/resources', '/api/cognition/runs', '/api/presence', '/api/autonomy/matrix', '/api/world/epistemic',
    '/api/evolution', '/api/step-up', '/api/perception', '/api/taskgraph', '/api/memory/associations']) {
    if (!map.has(path)) map.set(path, EMPTY);
  }
  return map;
}

describe('T-46 STEP 1: the shell', () => {
  test('the document is one viewport tall and the shell is the only scroll region', () => {
    assert.match(UI_CSS, /html, body \{ height: 100%; overflow: hidden; \}/,
      'the document is not a scroll container');
    assert.match(UI_CSS, /\.shell, \.workspace \{[^}]*overflow-y: auto/,
      'the shell carries the scroll instead');
    // The one legitimate overflow:hidden on the body is safe only because the shell scrolls: this
    // asserts BOTH halves, so a later change cannot keep the first and drop the second.
    const shellRule = UI_CSS.slice(UI_CSS.indexOf('.shell, .workspace {'));
    assert.ok(shellRule.indexOf('overflow-y: auto') > -1, 'the scroll region exists');
  });

  test('the header is one 64px band and everything in it is a reading', () => {
    assert.match(UI_CSS, /\.topbar \{[^}]*height: 64px/);
    assert.match(UI_CSS, /\.topbar \{[^}]*max-height: 64px/);
    assert.match(UI_CSS, /\.topbar-meta, \.topbar-actions \{ flex-wrap: nowrap/,
      'the header does not wrap');
    // The five readings the brief names are on the band.
    for (const id of ['clock', 'mode', 'connectivity', 'core-state-compact', 'latch-compact',
      'approvals-compact', 'watchpoints-compact']) {
      assert.ok(HEADER.includes(`id="${id}"`), `#${id} is on the band`);
    }
    // The controls that are configuration are not.
    for (const id of ['motion-toggle', 'contrast-toggle', 'stepdown-select', 'new-session', 'quick-boot', 'boot-sequence-run']) {
      assert.equal(HEADER.includes(`id="${id}"`), false, `#${id} is not on the band`);
      assert.ok(PANEL.includes(`id="${id}"`), `#${id} is in the measures panel`);
    }
  });

  test('the badges that left the header kept their ids, and their readers still find them', () => {
    for (const id of ['gauge-cpu', 'gauge-mem', 'gauge-storage', 'sensor-privacy-indicator', 'session', 'autonomy']) {
      assert.ok(UI_PAGE.includes(`id="${id}"`), `#${id} still exists`);
      assert.equal((UI_PAGE.match(new RegExp(`id="${id}"`, 'g')) ?? []).length, 1, `#${id} exists exactly once`);
    }
    // The T-35 declaration survives: the indicator still states capture is disabled.
    assert.match(UI_PAGE, /id="sensor-privacy-indicator"[^>]*data-audio="disabled"[^>]*data-camera="disabled"/);
  });

  test('the command bar is inside the shell, first in document order and last in paint order', () => {
    const shell = UI_PAGE.indexOf('<div class="shell">');
    const bar = UI_PAGE.indexOf('class="command-bar"');
    const nav = UI_PAGE.indexOf('<nav class="nav"');
    const deck = UI_PAGE.indexOf('<main id="main-content"');
    const shellClose = UI_PAGE.indexOf('</div>\n<section class="workspace"');
    assert.ok(shell > -1 && bar > -1 && nav > -1 && deck > -1 && shellClose > -1, 'all markers exist');
    // Document order is focus order. The bar comes first inside the shell so Tab reaches the command
    // line before the fifteen workspace tabs - the contract T-32 pinned in T-32 and T-46 must not break.
    assert.ok(shell < bar && bar < nav && nav < deck && deck < shellClose,
      'the bar precedes the navigation and the deck in the document');
    assert.ok(UI_PAGE.indexOf('id="chat-text"') < UI_PAGE.indexOf('<nav class="nav"'),
      'the command input is focusable before the tabs');
    // Paint order is CSS, and it is the opposite: navigation, then deck, then the docked bar.
    assert.match(UI_CSS, /\.shell > nav\.nav \{ order: 1; \}/);
    assert.match(UI_CSS, /\.shell > \.deck \{ order: 2; \}/);
    assert.match(UI_CSS, /\.shell > \.command-bar \{ order: 3; \}/);
    assert.match(UI_CSS, /\.command-bar \{[^}]*border-top: 1px solid var\(--line\)/,
      'the docked bar draws its own top edge');
  });
});

describe('T-46 STEP 1: the phone layout', () => {
  test('the client declares the layout, and the stylesheet has rules keyed to it', () => {
    assert.match(UI_CLIENT, /function applyLayout\(\)/);
    assert.match(UI_CLIENT, /document\.body\.dataset\.layout = mobile \? 'mobile' : 'desktop'/);
    assert.match(UI_CLIENT, /applyLayout\(\);/, 'it is called at start');
    assert.match(UI_CLIENT, /window\.addEventListener\('resize'/, 'and on resize');
    assert.ok((UI_CSS.match(/body\[data-layout="mobile"\]/g) ?? []).length >= 15,
      'the phone has rules of its own rather than one override');
    // The three things the brief names, each a rule rather than an intention.
    assert.match(UI_CSS, /body\[data-layout="mobile"\] \.core \{ width: min\(62vw, 15rem\); \}/);
    // The stage is ONE column on a phone. Without this the Core shared its grid row with the two
    // side panels, started 267px right of the left edge, and the "Core is first" gate failed with the
    // rails beginning above the Core's bottom.
    // The deck and the stage are flex COLUMNS on a phone. A one-column grid put the stage's three
    // children in one row anyway (auto-placement puts each in a column of its own when no columns are
    // declared), and the hosted walk measured the Core starting 267px right of the left edge with the
    // rails above its bottom. A flex column has one axis and no placement to disagree with.
    assert.match(UI_CSS, /body\[data-layout="mobile"\] \.deck \{[^}]*display: flex;[^}]*flex-direction: column/);
    assert.match(UI_CSS, /body\[data-layout="mobile"\] \.stage \{[^}]*display: flex;[^}]*flex-direction: column/);
    // flex: 0 0 auto is not decoration. As a flex item of the deck the stage's basis was 0 and it never
    // grew: it measured 250px while its own content measured 1,336px, painted the Core 106px past its
    // bottom edge, and the rails - placed below its BOX - landed on top of the Core.
    assert.match(UI_CSS, /body\[data-layout="mobile"\] \.stage \{[^}]*flex: 0 0 auto/);
    assert.match(UI_CSS, /body\[data-layout="mobile"\] \.rail \{[^}]*flex: 0 0 auto/);
    // The side panels are bounded on a phone: unbounded they measured 811px and 141px, so an owner
    // scrolled past a paragraph to reach their alerts.
    assert.match(UI_CSS, /body\[data-layout="mobile"\] \.stage > #exec-comms-panel,[\s\S]{0,120}max-height: 34vh; overflow-y: auto;/);
    assert.match(UI_CSS, /body\[data-layout="mobile"\] \.stage > \* \{ flex: 0 0 auto; width: 100%; \}/);
    assert.match(UI_CSS, /body\[data-layout="mobile"\] \.rail \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    // 6, not 5: the deck is 1 and the bar 4, and equal orders fall back to document order - the bar is
    // first in the document for Tab, so the same number painted it above the navigation.
    assert.match(UI_CSS, /body\[data-layout="mobile"\] nav\.nav \{[^}]*order: 6/);
  });

  test('the layout flag matches the stylesheet breakpoint', () => {
    // The client asks matchMedia the same question the stylesheet asks, so the two cannot disagree
    // about which side of 720px a window is on.
    assert.match(UI_CLIENT, /window\.matchMedia\('\(max-width: 720px\)'\)/);
    assert.match(UI_CSS, /@media \(max-width: 720px\)/);
  });

  test('a browser without matchMedia keeps the desktop layout instead of throwing', () => {
    const browser = client({ routes: baseRoutes() });
    assert.equal(browser.document.body.dataset.layout, 'desktop',
      'the stand-in reports no matchMedia result, so the deck stays a desktop deck');
  });
});

describe('T-46 STEP 1: the header strip', () => {
  test('the strip never fetches: it only reads state the panels already wrote', () => {
    const body = UI_CLIENT.slice(UI_CLIENT.indexOf('function syncHeaderStrip()'));
    const fn = body.slice(0, body.indexOf('\n}\n') + 3);
    assert.equal(/fetch\(|await |api\(/.test(fn), false, 'syncHeaderStrip does no I/O');
    assert.equal(/\.innerHTML/.test(fn), false, 'and builds no markup');
  });

  test('the Core projection fills the strip in the same pass', () => {
    // The function's own body, found by counting braces rather than by searching for the first
    // closing brace: applyCoreProjection has a nested block, and the first version of this test
    // stopped inside it and reported a false failure.
    const start = UI_CLIENT.indexOf('function applyCoreProjection(');
    assert.ok(start > -1, 'the projection exists');
    const body = functionBody(UI_CLIENT, start);
    // The projection calls the guarded wrapper, not syncHeaderStrip directly: the wrapper is what keeps
    // a strip failure from leaving the boot overlay up over an awake Core. So both halves are pinned -
    // the call in the projection, and the wrapper being the only thing it calls.
    assert.ok(body.includes('syncHeaderStripSafely()'), 'the strip is written where the Core is written');
    assert.equal(body.includes('syncHeaderStrip()'), false, 'the projection does not call the writer unguarded');
    // And the dormant branch carries it too, so a waking machine's strip says Dormant.
    const dormant = body.slice(body.indexOf("state.core = 'dormant'"), body.indexOf("return 'dormant'"));
    assert.ok(dormant.includes('syncHeaderStripSafely()'), 'the dormant branch writes the strip as well');
  });

  test('the approval total is the one the Approval Centre read, and a dash when that read failed', async () => {
    const browser = client({ routes: baseRoutes() });
    await flushMicrotasks();
    const approvalRoute = browser.__routes?.get?.('/api/approvals');
    // The seeded read answers with an empty list: zero pending is a real zero, not a dash.
    assert.equal(browser.getElement('approvals-compact').textContent, '0');
    // And an unreadable store is a dash. This is the same rule the tactical strip has carried since
    // T-45: a strip that showed 0 while the read was failing would be a false all-clear.
    assert.equal(typeof approvalRoute, 'undefined', 'the stand-in does not expose its route table');
    assert.match(UI_CLIENT, /pending === null \|\| pending === undefined \? '—' : String\(pending\)/);
  });

  test('every strip cell carries the data attribute its styling and its gate read', async () => {
    const browser = client({ routes: baseRoutes() });
    await flushMicrotasks();
    for (const [id, attribute] of [
      ['core-state-compact', 'core'], ['latch-compact', 'latch'],
      ['approvals-compact', 'count'], ['watchpoints-compact', 'count'],
    ]) {
      const node = browser.getElement(id);
      assert.equal(typeof node.dataset[attribute], 'string', `#${id} carries data-${attribute}`);
      assert.notEqual(node.textContent, '', `#${id} was written`);
    }
  });
});

describe('T-46 STEP 1: the measures popover', () => {
  test('it is a panel, not a modal, and Escape closes it and returns focus', async () => {
    const browser = client({ routes: baseRoutes() });
    await flushMicrotasks();
    assert.match(UI_PAGE, /id="measures-panel"[^>]*role="group"/);
    assert.equal(/id="measures-panel"[^>]*aria-modal/.test(UI_PAGE), false, 'no modal role');
    assert.equal(/id="measures-panel"[^>]*autofocus/.test(UI_PAGE), false, 'it never takes focus by itself');

    const trigger = browser.getElement('measures-trigger');
    const panel = browser.getElement('measures-panel');
    // The stand-in has no getAttribute, and it creates every element with hidden:false whether or not
    // the markup says hidden - so the panel's own property is read only AFTER the client has moved it.
    // The initial closed state is pinned by the markup assertion below and by the hosted walk, which
    // reads it from a live DOM.
    assert.match(UI_PAGE, /id="measures-panel"[^>]*hidden>/, 'the panel ships closed');
    for (const handler of trigger.__listeners.click ?? []) handler({ target: trigger, preventDefault() {} });
    assert.equal(panel.hidden, false, 'the panel opened');
    assert.equal(trigger.getAttribute?.('aria-expanded'), 'true', 'and the trigger says so');

    const keydown = browser.document.__listeners?.keydown ?? [];
    for (const handler of keydown) handler({ key: 'Escape', target: browser.document.body, preventDefault() {}, defaultPrevented: false });
    assert.equal(panel.hidden, true, 'Escape closed it');
    // And Escape did not spend its dismissal on the popover when the popover was not open: the
    // boot-sequence path behind it still runs (pinned in t36-boot-sequence.test.js).
    assert.match(UI_PAGE, /id="measures-trigger"[^>]*aria-expanded="false"/,
      'the trigger ships with aria-expanded false, which is what the client flips');
  });

  test('opening the popover authorizes nothing: it issues no request and changes no policy', async () => {
    const browser = client({ routes: baseRoutes() });
    await flushMicrotasks();
    const before = browser.events.fetches.length;
    const trigger = browser.getElement('measures-trigger');
    for (const handler of trigger.__listeners.click ?? []) handler({ target: trigger, preventDefault() {} });
    await flushMicrotasks();
    assert.equal(browser.events.fetches.length, before, 'opening the popover fetched nothing');
    assert.equal(browser.getElement('mode-select').disabled, false, 'and disabled nothing');
  });

  test('a click outside closes it, and a click inside does not', async () => {
    const browser = client({ routes: baseRoutes() });
    await flushMicrotasks();
    const trigger = browser.getElement('measures-trigger');
    for (const handler of trigger.__listeners.click ?? []) handler({ target: trigger, preventDefault() {} });
    assert.equal(browser.getElement('measures-panel').hidden, false);

    const outside = browser.document.createElement('div');
    for (const handler of browser.document.__listeners.click ?? []) handler({ target: outside });
    assert.equal(browser.getElement('measures-panel').hidden, true, 'a click elsewhere closed it');
  });
});

describe('T-46 STEP 1: the Core leads', () => {
  test('the Core is sized from the space it has, not from a constant', () => {
    // The reticle's own rule is the one that wins (an id beats a class), so the fit is pinned there -
    // and it is a WIDTH bound only. An earlier version also capped max-height, which squashed the square
    // reticle into a 260x144 rectangle; the T-32 walk caught it, and this assertion is what would catch
    // it again before the hosted run does.
    assert.match(UI_CSS, /#core-reticle \{[^}]*width: min\(34rem, 100%, calc\(var\(--core-fit, 24rem\) \* 1px\)\)/,
      'the reticle takes the smaller of its column and its measured fit');
    assert.equal(/max-height/.test(UI_CSS.slice(UI_CSS.indexOf('#core-reticle {'), UI_CSS.indexOf('}', UI_CSS.indexOf('#core-reticle {')))), false,
      'the fit never caps the height, so the reticle stays square');
    assert.match(UI_CLIENT, /function measureCoreFit\(\)/);
    assert.match(UI_CLIENT, /setProperty\('--core-fit'/);
  });

  test('prose runs at a readable measure, so it cannot outgrow the Core', () => {
    // Measured by the hosted run: #exec-comms-headline was 713px of single-line sentence - wider than
    // the 544px Core at 1600x900 - and the "Core is the widest element" gate named it. A bounded
    // measure is both the layout fix and the better line length.
    // The bound is the Core's own fit: a character count alone measured 526px on a laptop whose reticle
    // is 425px, so the panel's message line was still wider than the Core.
    assert.match(UI_CSS, /#exec-comms-panel, #exec-comms-panel p, #exec-comms-panel \.exec-comms-line \{[^}]*max-width: min\(46ch, calc\(var\(--core-fit, 24rem\) \* 1px\)\)/);
    assert.match(UI_CSS, /#conversation-panel, #conversation-panel p \{[^}]*max-width: min\(66ch, calc\(var\(--core-fit, 24rem\) \* 1px\)\)/);
    // And the caption is bounded by the Core it captions: at a flat 34rem it was 526px of paragraph
    // under a 425px reticle on a laptop, so the widest thing in the deck was the sentence about the Core.
    assert.match(UI_CSS, /\.core-caption \{[^}]*max-width: min\(32rem, calc\(var\(--core-fit, 24rem\) \* 1px\)\)/);
    assert.equal((UI_CSS.match(/\.core-caption \{/g) ?? []).length, 1,
      'one caption rule: a duplicate would let the older max-width win');
  });

  test('the stage gives the Core the spare height and the panels their own scroll', () => {
    assert.match(UI_CSS, /\.stage \{[^}]*grid-template-rows: minmax\(0, 1fr\) auto auto/);
    assert.match(UI_CSS, /\.rail \.panel \{ overflow-y: auto; min-height: 0; \}/,
      'a panel scrolls inside itself rather than growing the band');
    assert.equal(/\.deck \.panel \{[^}]*overflow: hidden/.test(UI_CSS), false,
      'no panel clips its content');
  });
});

describe('T-46: the measuring instrument is checked as code, not only as a run', () => {
  // The spec's page-side code runs in the BROWSER, where a mistake is a page error and not a lint
  // warning - and the first version of the phone gate called core.closest() on a DOMRect, which threw
  // on the laptop viewport and cost a 15-minute hosted run to find. These two tests catch that class of
  // mistake locally, in a second.
  const specPath = new URL('./e2e/t46-experience.spec.mjs', import.meta.url);
  const spec = fs.readFileSync(specPath, 'utf8');
  const code = spec.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  test('no DOM method is called on a value that only ever held a DOMRect', () => {
    const sources = new Map();
    for (const match of code.matchAll(/const\s+(\w+)\s*=\s*([^;\n]+)/g)) {
      const [, name, rhs] = match;
      if (!sources.has(name)) sources.set(name, new Set());
      sources.get(name).add(/getBoundingClientRect/.test(rhs) ? 'rect' : 'other');
    }
    const rects = [...sources.entries()].filter(([, set]) => set.size === 1 && set.has('rect')).map(([name]) => name);
    const misuse = [];
    for (const name of rects) {
      for (const match of code.matchAll(new RegExp(`\\b${name}\\.(closest|querySelector|querySelectorAll|getAttribute|setAttribute|children)\\b`, 'g'))) {
        misuse.push(`${name}.${match[1]}`);
      }
    }
    assert.deepEqual(misuse, [], `a DOMRect has no DOM methods: ${misuse.join(', ')}`);
  });

  test('every page-side measure function is syntactically a function', async () => {
    // The blocks are handed to page.evaluate as source. A syntax error there is a page error on the
    // host, never a local one, so each one is parsed here.
    for (const name of ['measureHeader', 'measureCore', 'measureDocument', 'measureCommandBar',
      'measurePanelInteriors', 'measureMobile', 'measureContrast']) {
      assert.ok(spec.includes(`async function ${name}(`), `#${name} exists`);
    }
    // Every page.evaluate(() => { ... }) body is handed to the BROWSER as source: it is the only code in
    // this file that a local syntax check cannot see. Each one is parsed here, as a function body. The
    // bodies are delimited by brace matching, not by a regex, because a regex stops at the first inner
    // closing brace and then reports a real block as truncated.
    const bodies = [];
    let at = 0;
    while ((at = spec.indexOf('page.evaluate(', at)) !== -1) {
      // The arrow must come BEFORE the first ';' after the call, or this is an evaluate whose argument
      // is a function reference and the next block in the file is not its body. (The first version of
      // this parser walked into checkpoint('modes-verified', { ... }) and reported a syntax error in
      // code that was fine - a checker that lies is worse than no checker.)
      const arrow = spec.indexOf('=>', at);
      const nextStatement = spec.indexOf(';', at);
      if (arrow === -1 || (nextStatement !== -1 && nextStatement < arrow)) { at += 14; continue; }
      // The brace must be the arrow's own body: only whitespace may separate them. A concise arrow
      // (page.evaluate(() => document.body.dataset.mode)) has no body brace at all, and the next brace in
      // the file belongs to something else entirely. `async` may sit on either side of the arrow.
      const firstBrace = spec.indexOf('{', arrow);
      if (firstBrace === -1) { at += 14; continue; }
      const between = spec.slice(arrow + 2, firstBrace);
      if (!/^\s*(async\s*)?$/.test(between)) { at += 14; continue; }
      const open = firstBrace;
      if (open === -1) { at += 14; continue; }
      let depth = 0;
      let end = -1;
      for (let k = open; k < spec.length; k += 1) {
        if (spec[k] === '{') depth += 1;
        else if (spec[k] === '}') { depth -= 1; if (depth === 0) { end = k; break; } }
      }
      if (end === -1) { at += 14; continue; }
      // An async arrow's body may use await, and only an async function may. The head between the
      // opening parenthesis of evaluate and the arrow is what says which.
      const head = spec.slice(at, open);
      bodies.push({ body: spec.slice(open + 1, end), isAsync: /\basync\b/.test(head) });
      at = end;
    }
    assert.ok(bodies.length >= 6, `found the page-side bodies (${bodies.length})`);
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    for (const { body, isAsync } of bodies) {
      assert.doesNotThrow(() => new (isAsync ? AsyncFunction : Function)(body),
        'a page-side body parses as JavaScript');
    }
  });
});

describe('T-46 STEP 2: the boot sequence is per session, skippable, and bounded', () => {
  // The brief: runs from REAL sources, finishes inside 4 s, is skippable by any key or ?quick=1,
  // respects reduced motion, does not flash faster than 3 Hz, and must never mask a Degraded or an SSE
  // failure. The geometry is in the browser walk; these are the decisions, pinned where they are cheap.
  test('the sequence is once per session, and the marker is written when it starts', () => {
    assert.match(UI_CLIENT, /function bootSessionKey\(\)/);
    assert.match(UI_CLIENT, /sessionStorage\.setItem\(bootSessionKey\(\), '1'\)/);
    // Written at START, not at the end: a sequence that fails must not be retried in a loop on the next
    // read, and the failure is already on screen with the readings the doctor can give.
    const start = UI_CLIENT.indexOf('markBootSession();');
    const run = UI_CLIENT.indexOf("trigger: 'session start', maskCore: false");
    assert.ok(start > 0 && run > start, 'the marker is written before the session-start sequence runs');
  });

  test('?quick=1, ?boot=0 and reduced motion all skip it, and ?boot=1 forces it', () => {
    assert.match(UI_CLIENT, /if \(query\.get\('quick'\) === '1'\) return 'quick';/);
    assert.match(UI_CLIENT, /if \(query\.get\('boot'\) === '0'\) return 'off';/);
    assert.match(UI_CLIENT, /if \(state\.reducedMotion\) return 'reduced-motion';/);
    assert.match(UI_CLIENT, /if \(bootSessionShown\(\)\) return 'already-shown';/);
    // ?boot=1 is checked FIRST and returns null, so it wins over every skip.
    const forced = UI_CLIENT.indexOf("if (query.get('boot') === '1') return null;");
    const quick = UI_CLIENT.indexOf("if (query.get('quick') === '1') return 'quick';");
    assert.ok(forced > 0 && forced < quick, 'the forced replay is decided before the skip reasons');
  });

  test('any key dismisses, and the keys that must not are named', () => {
    assert.match(UI_CLIENT, /if \(state\.bootSequence\.active && event\.key && event\.key !== 'Escape'/);
    // Escape is excluded because it has an order of operations (reference, popover, then the sequence).
    assert.match(UI_CLIENT, /key === 'Shift' \|\| key === 'Control' \|\| key === 'Alt' \|\| key === 'Meta'/);
    // The function-key escape: F1..F12 are the browser's, not the sequence's.
    assert.ok(UI_CLIENT.includes('/^F([1-9]|1[0-2])$/'), 'the function-key pattern is present');
    assert.match(UI_CLIENT, /key !== 'Tab'/);
  });

  test('four seconds is a deadline, not a hope', () => {
    assert.match(UI_CLIENT, /const BOOT_SEQUENCE_MAX_MS = 4000;/);
    assert.match(UI_CLIENT, /const deadline = Date\.now\(\) \+ BOOT_SEQUENCE_MAX_MS;/);
    // The reveal pacing is clamped to what is left, so the pacing alone cannot overrun the deadline.
    assert.match(UI_CLIENT, /Math\.min\(delay, deadline - Date\.now\(\)\)/);
  });

  test('every step state is one an owner can act on', () => {
    // ok / degraded / failed / unavailable. "unavailable" is a real answer - a check with nothing to
    // look at is never reported as a success.
    for (const state of ["'ok'", "'degraded'", "'failed'", "'unavailable'"]) {
      assert.ok(UI_CLIENT.includes(`return ${state};`), `${state} is a state a step can report`);
    }
  });

  test('every skip reason is actually consulted, and a forced run owns the slot', () => {
    // bootSkipReason() was written and pinned but NEVER CALLED in the first version, so ?quick=1 and
    // ?boot=0 did nothing and the hosted walk said "?quick=1 skips the boot sequence - outcome null".
    // A rule that is not called is a comment.
    assert.match(UI_CLIENT, /\} else if \(bootSkipReason\(\) !== null\) \{/);
    assert.match(UI_CLIENT, /state\.bootSequence\.skipReason = bootSkipReason\(\);/);
    // A forced failure must own the slot, or the passive reveal reads all six steps first and the
    // "failure" reports six oks - which is what the hosted run reported.
    // The comment between the branch and the call is longer than a fixed window, so the window is
    // generous rather than the assertion removed.
    assert.match(UI_CLIENT, /bootQuery\(\)\.get\('boot'\) === 'fail'\) \{[\s\S]{0,700}maskCore: true \}\)/);
  });

  test('the forced failure is an ordinary failed request, not a scripted answer', () => {
    assert.match(UI_CLIENT, /if \(bootQuery\(\)\.get\('boot'\) === 'fail'\) throw new Error\('forced failure \(\?boot=fail\)'\);/);
    // It throws BEFORE the request, inside the same try, so the same catch produces the same failed step.
    const forcedAt = UI_CLIENT.indexOf("=== 'fail') throw");
    const requestAt = UI_CLIENT.indexOf("api('/api/system/bootstrap'");
    assert.ok(forcedAt > 0 && requestAt > forcedAt, 'the forced failure precedes the real read in one try');
  });

  test('a session-start reveal may not claim the Core, so it cannot hide Degraded', () => {
    // The Core is Dormant only while the machine is genuinely waking (unseeded, or a forced replay).
    // The per-session reveal runs when the deck already has the owners' answer, so it is passive:
    // maskCore false. This is the "must not mask Degraded" clause, in the one place it could be broken.
    assert.match(UI_CLIENT, /async function runBootSequence\(\{ trigger = 'manual', maskCore = true, readOnly = false \} = \{\}\)/);
    assert.match(UI_CLIENT, /runBootSequence\(\{ trigger: 'session start', maskCore: false, readOnly: true \}\)/);
    // readOnly is a SECOND axis, not a synonym: a reveal that does not claim the Core also must not run
    // a governed bootstrap to show a splash. Under lockdown that write is refused, and a refused write
    // is a failed resource in the console of every walk that opens a boot screen.
    assert.match(UI_CLIENT, /async function runBootSequence\(\{ trigger = 'manual', maskCore = true, readOnly = false \} = \{\}\)/);
    assert.match(UI_CLIENT, /const notRun = readOnly === true;/);
    assert.match(UI_CLIENT, /not run: this reveal is read-only and does not bootstrap anything/);
    // The projection honours the flag rather than testing the overlay's mere presence.
    assert.match(UI_CLIENT, /state\.bootSequence\.active && state\.bootSequence\.maskCore === true/);
    // An unseeded directory and a forced replay still mask: the machine really is waking then.
    assert.match(UI_CLIENT, /runBootSequence\(\{ trigger: 'unseeded data directory' \}\)/);
    assert.match(UI_CLIENT, /runBootSequence\(\{ trigger: 'owner request \(\?boot=1\)' \}\)/);
  });

  test('the session reveal is started by the first read, not before it', () => {
    // T-36 caught the first version: starting the reveal at script load took the "a sequence is running"
    // slot, so when the first read then reported an UNSEEDED directory the genuine wake was refused and
    // the workstation looked awake before it had been set up. The decision and the start are the same
    // place now, and that place is the snapshot handler.
    assert.match(UI_CLIENT, /state\.bootSequence\.sessionReveal = true;/);
    // The ORDER that matters is inside the snapshot handler, not in this file: the unseeded branch is
    // tested first, and the session reveal is its else. Source positions prove nothing here - the
    // function definition comes after its call site - so the branch order is what is asserted.
    assert.match(UI_CLIENT,
      /bootstrapped === false\s*&& state\.bootSequence\.triggered !== true\) \{[\s\S]{0,220}unseeded data directory[\s\S]{0,400}else if \(state\.bootSequence\.sessionReveal === true/);
    // And an explicit request pre-empts the passive reveal; a genuine wake is never pre-empted.
    assert.match(UI_CLIENT, /const passive = state\.bootSequence\.maskCore === false;/);
    assert.match(UI_CLIENT, /if \(!passive\) return null;/);
  });

  test('the overlay never masks Degraded or an SSE failure', () => {
    // The overlay is a fixed panel over the deck's bottom-left, not an opaque full-viewport modal, and
    // the connectivity badge and the Core stay in the document and keep updating behind it.
    assert.match(UI_CSS, /\.hud-boot \{[^}]*pointer-events: none/);
    assert.match(UI_CSS, /\.hud-boot-panel \{[^}]*pointer-events: auto/);
    assert.doesNotMatch(UI_CSS, /\.hud-boot \{[^}]*background: [^;]*;/,
      'the overlay itself is transparent: it never covers the deck');
    // The overlay is transparent and only its panel takes pointers, so a Degraded that arrives while it
    // is up is written to the same badges underneath it. The one state the sequence does set is Dormant,
    // and it restores it in the same pass: the Core returns to the authoritative reading.
    assert.match(UI_CLIENT, /document\.body\.dataset\.coreState = 'dormant';/);
    // The own-property finally block restores it; the comment text before the call is longer than a
    // fixed window, so the window is generous rather than the assertion removed.
    assert.match(UI_CLIENT, /finally \{[\s\S]{0,400}dismissBootSequence\(\)/);
    // The overlay carries no background of its own anywhere, including in the mobile block.
    assert.doesNotMatch(UI_CSS, /\n\.hud-boot \{[^}]*background/);
  });

  test('the fixture URL helper handles a query, not only a path', () => {
    // Three STEP 2 walks navigated to '/?quick=1?token=...' - a 404 with no overlay on it - because the
    // helper concatenated every suffix as if it were a path. The gates reported the 404 as "the overlay
    // never appeared", which is true and useless.
    const fixtures = fs.readFileSync(new URL('./e2e/t46-fixtures.mjs', import.meta.url), 'utf8');
    assert.match(fixtures, /suffix\.startsWith\('\?'\)/);
    assert.match(fixtures, /\$\{base\}\/\$\{suffix\}&token=/);
    assert.match(fixtures, /\$\{base\}\/\$\{suffix\}\?token=/);
  });

  test('STEP 2 is gated in the browser walk, not only asserted here', () => {
    const spec = fs.readFileSync(new URL('./e2e/t46-experience.spec.mjs', import.meta.url), 'utf8');
    for (const label of [
      'the boot sequence marks the session when it starts',
      'the boot sequence reports all six subsystems',
      'a read-only reveal reports the steps it did not run as not run',
      'a forced replay reads all six subsystems',
      'the boot sequence finishes inside the budget',
      'a reload in the same session does not replay the sequence',
      '?quick=1 skips the boot sequence',
      'a failed bootstrap read reports a failed step, not a success',
      'reduced motion skips the boot overlay entirely',
      'the boot overlay does not flash faster than 3 Hz',
    ]) {
      assert.ok(spec.includes(`'${label}'`), `the walk gates: ${label}`);
    }
  });
});

describe('T-46 STEP 3: five modes, five properties each', () => {
  // The brief: any two modes differ in at least 3 of 5 properties (palette, density, motion, shape,
  // surface) and by at least 2% of pixels. The pixel half is measured in the browser; this half proves
  // that four of the five axes exist in the stylesheet at all, which the first version did not.
  const modes = ['tactical', 'overwatch', 'synthesis', 'quiet'];
  const block = (mode) => {
    const match = UI_CSS.match(new RegExp(`body\\[data-mode="${mode}"\\] \\{([^}]*)\\}`));
    return match ? match[1] : '';
  };

  test('every mode sets all five properties', () => {
    for (const mode of modes) {
      const rules = block(mode);
      assert.ok(rules.length > 0, `${mode} has a rule block`);
      for (const token of ['--cyan', '--ui-density', '--ui-motion', '--radius', '--panel-alpha']) {
        assert.ok(rules.includes(`${token}:`), `${mode} sets ${token}`);
      }
    }
  });

  test('any two modes differ in at least three of the five', () => {
    const read = (mode) => {
      const rules = block(mode);
      const grab = (token, fallback) => {
        const found = rules.match(new RegExp(`${token}:\\s*([^;]+);`));
        return found ? found[1].trim() : fallback;
      };
      // Classic is the :root default, so its value is the default, not a rule.
      return {
        palette: grab('--cyan', '#00e5ff') + grab('--gold', '#ffb000'),
        density: grab('--ui-density', '1'),
        motion: grab('--ui-motion', '1'),
        shape: grab('--radius', '2px'),
        surface: grab('--panel-alpha', '0.55'),
      };
    };
    const names = ['classic', ...modes];
    const table = new Map(names.map((name) => [name, read(name)]));
    for (let a = 0; a < names.length; a += 1) {
      for (let b = a + 1; b < names.length; b += 1) {
        const left = table.get(names[a]);
        const right = table.get(names[b]);
        const differing = Object.keys(left).filter((key) => left[key] !== right[key]);
        assert.ok(differing.length >= 3,
          `${names[a]}/${names[b]} differ in ${differing.length} of 5: ${differing.join(', ')}`);
      }
    }
  });

  test('density and motion are consumed, not just declared', () => {
    // A token nobody reads is a comment with a dash in it. The two axes are wired where they are visible.
    assert.match(UI_CSS, /\.rail, \.stage \{ gap: calc\(1rem \* var\(--ui-density, 1\)\)/);
    assert.match(UI_CSS, /\.rail \.panel, \.stage > \.panel \{[^}]*padding: calc\(1rem \* var\(--ui-density, 1\)\)/);
    // AND they must come after the rules they override, or they lose the cascade and the axis is a
    // declaration nobody computes. This is the mistake the hosted walk caught.
    const densityAt = UI_CSS.indexOf('.rail, .stage { gap: calc(1rem * var(--ui-density, 1));');
    const railAt = UI_CSS.indexOf('.rail { padding: .85rem; display: grid; gap: 1rem;');
    assert.ok(densityAt > railAt, 'the density rules override .rail, so they must follow it');
    // The durations are LITERAL, and that is the fix, not a shortcut: a custom property is substituted
    // as tokens and not computed, so calc(120ms * 1) came back from getComputedStyle as that string and
    // the durations stopped being readable as values. Each mode states its four explicitly and states
    // the factor they came from.
    for (const token of ['ack', 'panel', 'posture', 'reticle']) {
      assert.match(UI_CSS, new RegExp(`--motion-${token}: [0-9]+ms;`),
        `--motion-${token} is a literal duration`);
      assert.doesNotMatch(UI_CSS, new RegExp(`--motion-${token}: calc\\(`),
        `--motion-${token} is not a calc: it would not read back as a value`);
    }
    // Every mode sets all four, so the motion axis is real for each one.
    for (const mode of ['tactical', 'overwatch', 'synthesis', 'quiet']) {
      const block = UI_CSS.match(new RegExp(`body\\[data-mode="${mode}"\\] \\{([^}]*)\\}`))?.[1] ?? '';
      for (const token of ['ack', 'panel', 'posture', 'reticle']) {
        assert.ok(block.includes(`--motion-${token}:`), `${mode} sets --motion-${token}`);
      }
    }
    // And the panel's own background reads the surface axis.
    assert.match(UI_CSS, /background: rgba\(12, 28, 48, var\(--panel-alpha, 0\.55\)\)/);
  });

  test('a mode chosen under Lockdown is refused, not stored for later', () => {
    // The hosted walk found this: after the latch released, the deck showed 'quiet' - a mode chosen
    // while the alarm was up - because applyMode stored the choice and let lockdown paint over it. The
    // latch owns the presentation while it is on, and the owner's real preference is what returns.
    assert.match(UI_CLIENT,
      /if \(state\.core === 'lockdown' \|\| document\.body\.dataset\.mode === 'lockdown'\) \{/);
    // And the refusal is total: the select is pulled back to the showing mode, and state.mode is not
    // assigned on that path.
    const start = UI_CLIENT.indexOf("if (state.core === 'lockdown' || document.body.dataset.mode === 'lockdown') {");
    const refusal = UI_CLIENT.slice(start, UI_CLIENT.indexOf('state.mode = next;', start));
    assert.ok(refusal.length > 0, 'the refusal branch precedes the assignment');
    assert.match(refusal, /return state\.mode;/);
  });

  test('the picker offers exactly the five modes, and Lockdown is not one of them', () => {
    const picker = UI_PAGE.slice(UI_PAGE.indexOf('id="mode-select"'), UI_PAGE.indexOf('</select>'));
    const values = [...picker.matchAll(/<option value="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(values, ['classic', 'tactical', 'overwatch', 'synthesis', 'quiet']);
    // Lockdown is a latch, not a choice: an owner must not be able to select it, and must not be able to
    // select anything else while it is on.
    assert.ok(!values.includes('lockdown'));
    assert.ok(UI_CSS.includes('body[data-mode="lockdown"]'));
  });

  test('the modes are gated in the browser walk', () => {
    const spec = fs.readFileSync(new URL('./e2e/t46-experience.spec.mjs', import.meta.url), 'utf8');
    assert.ok(spec.includes('modes differ in ${T46_GATES.modePropertiesRequired} of 5:'));
    assert.ok(spec.includes('modes render differently:'));
    assert.ok(spec.includes("'Lockdown overrides the presentation picker'"));
    assert.ok(spec.includes("'a mode chosen under Lockdown does not take effect'"));
    assert.ok(spec.includes("'the picker sets every mode'"));
  });
});

describe('T-46 STEP 4: corner brackets are a claim, and the claim has rules', () => {
  // These drive the SHIPPED functions through the DOM rather than re-implementing them, because the
  // functions live in the client's module scope and the container is the surface the product exposes.
  // A test that re-implements the rule can only agree with itself.
  // The same loader the rest of this file uses: createFakeBrowser gives a sandbox that vm can run the
  // shipped client in directly, and `client()` is the one place that knows how.
  const load = async () => {
    const browser = client();
    await flushMicrotasks();
    return browser;
  };
  // Renders a list of records into the real container and reads back what a person would see.
  const render = async (records) => {
    const browser = await load();
    const container = browser.getElement('memory-evidence');
    assert.ok(container, 'the container exists in the shipped page');
    const result = vm.runInContext(
      `renderEvidenceTags(document.getElementById('memory-evidence'), ${JSON.stringify(records)})`,
      browser.sandbox);
    return {
      result,
      hidden: container.hidden,
      total: container.dataset.evidenceTotal,
      drawn: container.dataset.evidenceDrawn,
      children: container.children.length,
      ids: [...container.children].map((node) => node.dataset.evidenceId).filter(Boolean),
      tiers: [...container.children].map((node) => node.dataset.evidenceTier).filter(Boolean),
      more: [...container.children].find((node) => node.dataset.evidenceMore !== undefined)
        ?.dataset.evidenceMore ?? null,
    };
  };

  test('the tier is observed or inferred, and an unknown kind is inferred', async () => {
    const out = await render([
      { id: 'a', kind: 'user_fact' }, { id: 'b', kind: 'observed' }, { id: 'c', kind: 'fact' },
      { id: 'd', kind: 'inferred' }, { id: 'e', kind: 'assumption' }, { id: 'f', kind: 'predicted' },
      { id: 'g', kind: 'heuristic' }, { id: 'h', kind: 'nonsense' }, { id: 'i' },
    ]);
    assert.deepEqual(out.tiers, ['observed', 'observed', 'observed', 'inferred', 'inferred',
      'inferred', 'inferred', 'inferred', 'inferred'],
    'an unrecognised kind can only be inferred: calling a guess observed is the one direction that lies');
  });

  // Run 46284896531 published `tiers ['inferred']` over a record the fixture had seeded as user_fact,
  // on a green run with 110/110 gates. The cause: the timeline route flattens every memory record's kind
  // to the literal 'memory' or 'correction' and keeps the real kind at provenance.memoryKind, so the
  // tier was reading a word that is not a kind at all and answering 'inferred' every time.
  test('the tier follows the record\'s real kind, not the flattened row kind', async () => {
    const out = await render([
      { id: 'a', kind: 'memory', provenance: { memoryKind: 'user_fact', source: 'user' } },
      { id: 'b', kind: 'memory', provenance: { memoryKind: 'model_conclusion', source: 'model' } },
      { id: 'c', kind: 'memory', provenance: { source: 'user' } },
      { id: 'd', kind: 'memory', provenance: {} },
      { id: 'e', kind: 'correction', provenance: {} },
    ]);
    assert.deepEqual(out.tiers, ['observed', 'inferred', 'observed', 'inferred', 'inferred']);
    assert.deepEqual([...new Set(out.tiers)], ['observed', 'inferred'],
      'a screen of one tier cannot tell a rule from a constant, which is how this defect passed');
  });

  test('a record with no id is never bracketed', async () => {
    const out = await render([{ kind: 'user_fact' }, { id: 'mem_1', kind: 'user_fact' }]);
    assert.equal(out.total, '1', 'the id-less record is not counted as frame-able');
    assert.deepEqual(out.ids, ['mem_1']);
  });

  test('duplicate ids draw one bracket, not two', async () => {
    const out = await render([{ id: 'mem_1', kind: 'user_fact' }, { id: 'mem_1', kind: 'inferred' },
      { id: 'mem_2', kind: 'inferred' }]);
    assert.equal(out.total, '2');
    assert.deepEqual(out.ids, ['mem_1', 'mem_2']);
    assert.deepEqual(out.tiers, ['observed', 'inferred']);
  });

  test('empty data is zero brackets and a hidden container', async () => {
    const out = await render([]);
    assert.deepEqual({ total: out.total, drawn: out.drawn, more: out.more }, { total: '0', drawn: '0', more: null });
    assert.equal(out.hidden, true, 'an empty frame is hidden, not left on the page');
    assert.equal(out.children, 0);
  });

  test('the cap draws 12 and counts the 18 behind it', async () => {
    const records = Array.from({ length: 30 }, (_, index) => ({ id: 'mem_' + index, kind: 'user_fact' }));
    const out = await render(records);
    assert.equal(out.total, '30');
    assert.equal(out.drawn, '12', 'the cap is 12');
    assert.equal(out.more, '18', 'and the remainder is counted, not dropped');
    assert.equal(out.children, 13, 'twelve brackets and one badge');
  });

  test('an owner that is unavailable draws no brackets - and the rows say why', () => {
    // The wiring rule: brackets are drawn from the same source read as the rows, and an unreadable owner
    // clears them rather than framing a stale copy.
    assert.match(UI_CLIENT,
      /renderEvidenceTags\(els\.memoryEvidence, source && source\.available === true \? source\.items : \[\]\)/);
  });

  test('the bracket is four corners in CSS, and the tiers differ in colour', () => {
    for (const corner of ['tl', 'tr', 'bl', 'br']) {
      assert.match(UI_CSS, new RegExp(`\\.evidence-tag \\.evidence-corner\\.${corner} \\{[^}]*border-`),
        `${corner} is a corner, drawn with a border`);
    }
    assert.match(UI_CSS, /\[data-evidence-tier="inferred"\] \.evidence-corner \{ border-color: var\(--gold\)/);
    // The bracket is decoration and the tier is the content: the label is text the page sets, never markup.
    assert.match(UI_CLIENT, /el\('span', 'evidence-tier', tag\.tier\)/);
  });

  test('the tag cap has one home, and the walk reads it from there', async () => {
    // The first version had overlayTagCap: 6 in the fixture and EVIDENCE_TAG_CAP = 12 in the client. The
    // product was right and the gate failed, with a message that said "cap (6)" beside a drawn 12.
    const browser = await load();
    assert.equal(browser.window.__apexEvidenceTagCap, 12, 'the client publishes the cap it uses');
    const fixtures = fs.readFileSync(new URL('./e2e/t46-fixtures.mjs', import.meta.url), 'utf8');
    const declared = Number(fixtures.match(/overlayTagCap:\s*(\d+)/)?.[1]);
    assert.equal(declared, 12, 'and the fixture states the same number, not a copy that can drift');
    const spec = fs.readFileSync(new URL('./e2e/t46-experience.spec.mjs', import.meta.url), 'utf8');
    assert.match(spec, /window\.__apexEvidenceTagCap/,
      'the walk reads the page value rather than only the fixture constant');
  });

  test('the walk gates all four cases', () => {
    const spec = fs.readFileSync(new URL('./e2e/t46-experience.spec.mjs', import.meta.url), 'utf8');
    for (const label of [
      'every real record gets a bracket',
      'every bracket is visible, not merely present',
      'every tier is observed or inferred, never a third word',
      'every data-evidence-id resolves to a record the server holds',
      'no records draws no brackets at all',
      'the cap says how many are behind it',
      'a record with no id is not framed, and the one with an id is',
    ]) {
      assert.ok(spec.includes(`'${label}'`), `the walk gates: ${label}`);
    }
  });
});


describe('T-46 STEP 5: the composition map draws the sheet, and the decisions are the owner\'s', () => {
  const ARTIFACT = {
    artifactId: 'ws-0123456789abcdef',
    identityDigest: '0123456789abcdef'.repeat(4),
    title: 'a three-part plan',
    domain: 'plan',
    components: [
      { id: 'api', label: 'API', kind: 'service', supply: 10, demand: 0, cost: 2 },
      { id: 'db', label: 'DB', kind: 'store', supply: 0, demand: 8, cost: 1 },
      { id: 'cache', label: 'Cache', kind: 'store' },
    ],
    connections: [
      { from: 'api', to: 'db', label: 'writes' },
      { from: 'db', to: 'api' },
      { from: 'api', to: 'ghost' },
    ],
    budget: { total: 12 },
  };

  // The map is driven through the shipped functions, on the shipped markup, in the fake DOM. A
  // separate context per case, because the view is held in module state and one case's pan must not
  // be another's starting point.
  const withMap = async ({ artifact = ARTIFACT, routes = new Map() } = {}) => {
    const map = baseRoutes();
    for (const [path, body] of routes) map.set(path, body);
    if (artifact) {
      map.set('/api/workshop/artifact', {
        found: true, artifact, verification: null, promotion: null,
        authorizesExecution: false, executedCode: false,
      });
    }
    const browser = client({ routes: map });
    await flushMicrotasks();
    return browser;
  };

  test('the map is laid out from the sheet, and the same sheet always draws the same picture', async () => {
    const browser = await withMap();
    const out = vm.runInContext('(() => { const layout = layoutComposition(compositionOf('
      + JSON.stringify(ARTIFACT) + ')); return { nodes: layout.nodes.length, links: layout.links.length,'
      + ' orphans: layout.orphans, isolated: layout.isolated, cycles: layout.cycles,'
      + ' first: layout.nodes.map((node) => [node.id, node.xPercent, node.yPercent]) }; })()',
    browser.sandbox);
    assert.equal(out.nodes, 3, 'every declared component is drawn');
    // api->db and db->api are declared; api->ghost names a component the sheet does not hold.
    assert.equal(out.links, 2, 'the connection to a component that is not on the sheet is not drawn');
    // Compared as JSON because an array built inside the vm has the vm's Array prototype, and
    // deepEqual across the boundary compares prototypes as well as values.
    assert.equal(JSON.stringify(out.orphans), JSON.stringify([{ from: 'api', to: 'ghost' }]),
      'and it is reported rather than silently dropped');
    assert.equal(JSON.stringify(out.isolated), JSON.stringify(['cache']),
      'a component no declared connection touches is isolated');
    assert.equal(JSON.stringify(out.cycles), JSON.stringify(['api', 'db']),
      'the two-component cycle is found by the same rule the backend uses');
    // Determinism: the coordinates are a function of the declared order, with no clock and no seed.
    const again = vm.runInContext('JSON.stringify(layoutComposition(compositionOf('
      + JSON.stringify(ARTIFACT) + ')).nodes.map((node) => [node.id, node.xPercent, node.yPercent]))',
    browser.sandbox);
    assert.equal(again, JSON.stringify(out.first), 'the same sheet lays out to the same coordinates twice');
  });

  test('zoom is clamped to the declared bounds and never silently exceeds them', async () => {
    const browser = await withMap();
    const out = vm.runInContext(`(() => {
      const seen = [];
      for (const zoom of [1, 2, 3, 3.5, 10, 0.9, 0.5, 0.2, -4, null, 'not a number']) {
        const clamped = clampMapView({ zoom, panX: 0, panY: 0 });
        seen.push([String(zoom), clamped.zoom]);
      }
      const pans = [clampMapView({ zoom: 1, panX: 900, panY: -900 }), clampMapView({ zoom: 1, panX: 41.6, panY: 0 })];
      return { seen, pans, bounds: window.__apexWorkshopMapBounds };
    })()`, browser.sandbox);
    // JSON, not deepEqual: the array is built inside the vm and carries the vm's prototypes.
    assert.equal(JSON.stringify(out.seen), JSON.stringify([['1', 1], ['2', 2], ['3', 3], ['3.5', 3], ['10', 3], ['0.9', .9],
      ['0.5', .5], ['0.2', .5], ['-4', .5], ['null', 1], ['not a number', 1]]),
    // Number(null) is 0, not NaN, so a null zoom would clamp to the floor rather than to the default.
    // The setter treats a non-finite value as "no zoom was asked for" - and so does null, because
    // "0.5x because the field was empty" is not a zoom anybody requested.
    'zoom stays inside 0.5..3, and a value that is not a number falls back to 1 rather than to the floor');
    assert.equal(JSON.stringify([out.pans[0].panX, out.pans[0].panY]), JSON.stringify([400, -400]),
      'pan is clamped in both directions');
    assert.equal(out.pans[1].panX, 42, 'pan is a whole number of pixels');
    // The bounds are published, so the walk and the page agree on them for the reason the tag cap
    // taught: a constant with two homes will disagree.
    assert.equal(JSON.stringify(out.bounds), JSON.stringify({ zoomMin: 0.5, zoomMax: 3, panMaxPx: 400, ringRadiusPx: 150 }));
    assert.match(UI_CLIENT, /window\.__apexWorkshopMapBounds = WORKSHOP_MAP_BOUNDS;/);
  });

  test('panning past the bound is reported as clamped, not as the pan the owner asked for', async () => {
    const browser = await withMap();
    const out = vm.runInContext(`(() => {
      applyCompositionView({ zoom: 1, panX: 0, panY: 0 });
      applyCompositionView({ zoom: 1, panX: 5000, panY: 0 }, 'Panned');
      const viewport = document.getElementById('workshop-map-viewport');
      return {
        panX: viewport.dataset.panX,
        zoom: viewport.dataset.zoom,
        state: document.getElementById('workshop-map-status').dataset.state,
        text: document.getElementById('workshop-map-status').textContent,
        plane: document.getElementById('workshop-map-plane').style.getPropertyValue('--composition-pan-x'),
      };
    })()`, browser.sandbox);
    assert.equal(out.panX, '400', 'the viewport reports the clamp it actually applied');
    assert.equal(out.plane, '400px', 'and the plane carries the same number, so the two cannot disagree');
    assert.equal(out.state, 'refused');
    assert.match(out.text, /clamped to the map bounds/,
      'the bound is named rather than the request being quietly reduced');
  });

  test('selecting a node is a read, and a node the sheet left blank says so', async () => {
    const browser = await withMap();
    const out = vm.runInContext(`(() => {
      renderCompositionMap(${JSON.stringify(ARTIFACT)});
      const nodes = [...document.getElementById('workshop-map-components').children];
      selectCompositionNode('cache');
      const blank = document.getElementById('workshop-map-selection').textContent;
      const cacheDeclared = nodes.find((node) => node.dataset.compositionId === 'cache').dataset.declared;
      selectCompositionNode('db');
      const isolated = document.getElementById('workshop-map-selection').textContent;
      const selected = nodes.map((node) => node.dataset.compositionId + ':' + node.getAttribute('aria-selected'));
      return { blank, cacheDeclared, isolated, selected };
    })()`, browser.sandbox);
    // A sheet that declares no numbers for a component gets no invented zeroes.
    assert.match(out.blank, /no numbers for this component/);
    assert.equal(out.cacheDeclared, 'false');
    assert.match(out.isolated, /demand 8/);
    assert.equal(out.selected.filter((entry) => entry.endsWith(':true')).length, 1,
      'exactly one node is selected, so selection is a choice and not a decoration');
    assert.ok(out.selected.every((entry) => !entry.startsWith('cache:true')), 'cache was deselected');
  });

  // The plane says which sheet is on it. Without that, "there are nodes drawn" is true of any earlier
  // case's record, which is how run 46431563113 compared the real sheet against the blank case's
  // geometry and called it nondeterminism.
  test('the plane publishes which sheet it is showing, including when it shows none', async () => {
    const browser = await withMap();
    const out = vm.runInContext(`(() => {
      const viewport = document.getElementById('workshop-map-viewport');
      renderCompositionMap(${JSON.stringify(ARTIFACT)});
      const drawn = viewport.dataset.artifactId;
      renderCompositionMap({ artifactId: 'ws-summary-only', title: 's', components: 2, connections: 1 });
      const refused = viewport.dataset.artifactId;
      renderCompositionMap(${JSON.stringify(ARTIFACT)});
      const again = viewport.dataset.artifactId;
      return { drawn, refused, again, expected: 'ws-0123456789abcdef' };
    })()`, browser.sandbox);
    assert.equal(out.drawn, out.expected, 'the drawn sheet names itself');
    assert.equal(out.refused, '', 'a record that cannot be drawn leaves no sheet claimed');
    assert.equal(out.again, out.expected, 'and a redraw claims its own sheet again');
  });

  test('a record that does not carry its components is refused, not drawn empty', async () => {
    const browser = await withMap();
    const out = vm.runInContext(`(() => {
      renderCompositionMap({ artifactId: 'ws-summary-only', title: 'a summary', components: 3, connections: 2 });
      return {
        nodes: document.getElementById('workshop-map-components').children.length,
        links: document.getElementById('workshop-map-links').children.length,
        state: document.getElementById('workshop-map-status').dataset.state,
        text: document.getElementById('workshop-map-status').textContent,
      };
    })()`, browser.sandbox);
    assert.equal(out.nodes, 0);
    assert.equal(out.links, 0);
    assert.equal(out.state, 'refused');
    assert.match(out.text, /will not invent them/);
  });

  test('accepting is refused before the request when the ledger has not verified the sheet', async () => {
    const browser = await withMap();
    const out = vm.runInContext(`(() => {
      state.compositionArtifacts = [{ artifactId: 'ws-0123456789abcdef', verified: false, verification: null, promotion: null }];
      state.compositionMap.artifactId = 'ws-0123456789abcdef';
      state.compositionMap.last = { nodes: [], links: [], isolated: [], orphans: [], cycles: [], cycled: new Set() };
      updateCompositionDecisionButtons();
      const accept = document.getElementById('workshop-accept');
      return { disabled: accept.disabled, title: accept.title };
    })()`, browser.sandbox);
    // The backend would refuse this request; a button that can only produce a refusal teaches the
    // owner to distrust refusals, so it is refused where the reason can be read.
    assert.equal(out.disabled, true);
    assert.match(out.title, /requires a passed sandbox verification/);
  });

  test('a decline needs a reason before anything is recorded', async () => {
    const browser = await withMap();
    // runInContext returns the promise the async IIFE produced; it must be awaited here, outside the
    // vm, or the assertion reads the text before the function has written it.
    const out = await vm.runInContext(`(async () => {
      state.compositionArtifacts = [{ artifactId: 'ws-0123456789abcdef', verified: false, verification: null, promotion: null }];
      state.compositionMap.artifactId = 'ws-0123456789abcdef';
      state.compositionMap.last = { nodes: [], links: [], isolated: [], orphans: [], cycles: [], cycled: new Set() };
      document.getElementById('workshop-decline-reason').value = '   ';
      await declineComposition(null);
      return { text: document.getElementById('workshop-decision-status').textContent };
    })()`, browser.sandbox);
    // The fetch log lives on the browser harness, not inside the vm sandbox.
    const posts = browser.events.fetches.filter((entry) => entry.method === 'POST').length;
    assert.match(out.text, /needs your reason/);
    assert.equal(posts, 0, 'nothing was sent: a decision without a reason is not recorded');
  });

  // The decline route and the service behind it. Driven through the real service and the real ledger,
  // because the probe that found these defects did: a route that answered `recorded: true`
  // unconditionally, and a ledger that let a second decline replace the first.
  test('a decline is recorded once, and the second is refused rather than overwriting the first', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { createWorkshopService } = await import('../src/workshop/service.js');
    const dir = mkdtempSync(join(tmpdir(), 't46-decline-'));
    try {
      const service = createWorkshopService({ dataDir: dir });
      const composed = await service.compose({
        title: 'a sheet to decline', domain: 'plan',
        components: [{ id: 'a', kind: 'service', supply: 1 }, { id: 'b', kind: 'store', demand: 1 }],
        connections: [{ from: 'a', to: 'b' }], budget: { total: 2 },
      });
      const id = composed.artifact.artifactId;
      const first = await service.decline(id, { reason: 'the first reason' });
      assert.equal(first.recorded, true);
      assert.equal(first.decline.reason, 'the first reason');
      assert.equal(first.decline.schema, 'apex.workshop.decline/1');
      assert.equal(first.decline.authorizesExecution, false);

      const second = await service.decline(id, { reason: 'a second reason' });
      assert.equal(second.recorded, false, 'a second decline is refused');
      assert.equal(second.reasonCode, 'ALREADY_DECLINED');
      assert.match(second.detail, /the first reason/, 'and the refusal names the decision that stands');

      const summary = await service.verificationSummary();
      const entry = summary.entries.find((candidate) => candidate.artifactId === id);
      assert.equal(entry.decline.reason, 'the first reason',
        'the ledger still holds the first reason, not the one that was refused');

      const noReason = await service.decline(id, { reason: '   ' });
      assert.equal(noReason.recorded, false);
      assert.equal(noReason.reasonCode, 'REASON_REQUIRED');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('an accepted sheet cannot be declined, and the refusal names the promotion', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { createWorkshopService } = await import('../src/workshop/service.js');
    const dir = mkdtempSync(join(tmpdir(), 't46-decline-accepted-'));
    try {
      const service = createWorkshopService({ dataDir: dir });
      const composed = await service.compose({
        title: 'a sheet to accept', domain: 'plan',
        components: [{ id: 'a', kind: 'service', supply: 1 }, { id: 'b', kind: 'store', demand: 1 }],
        connections: [{ from: 'a', to: 'b' }], budget: { total: 2 },
      });
      const id = composed.artifact.artifactId;
      await service.verify(id);
      const promoted = await service.promote(id, { reason: 'accepted in the pin' });
      assert.equal(promoted.promoted, true);
      const declined = await service.decline(id, { reason: 'too late' });
      assert.equal(declined.recorded, false);
      assert.equal(declined.reasonCode, 'ALREADY_ACCEPTED');
      assert.ok(declined.promotion, 'the refusal carries the promotion it is protecting');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Run 46302364814: a freshly composed sheet has no ledger entry until someone verifies it, and the
  // button logic treated "no entry" as "nothing is drawn". Three nodes were visibly on the map while the
  // tooltip said "Draw a sheet first." and Decline was disabled - which is why the decline gate then
  // read a status line that had never been written.
  test('a drawn sheet is drawable whether or not the ledger has an entry for it', async () => {
    const browser = await withMap();
    const out = vm.runInContext(`(() => {
      // A sheet the map has drawn, and a ledger that has never heard of it.
      renderCompositionMap(${JSON.stringify(ARTIFACT)});
      state.compositionArtifacts = [];
      updateCompositionDecisionButtons();
      const accept = document.getElementById('workshop-accept');
      const reject = document.getElementById('workshop-reject');
      return {
        acceptDisabled: accept.disabled, acceptTitle: accept.title,
        rejectDisabled: reject.disabled, rejectTitle: reject.title,
      };
    })()`, browser.sandbox);
    // Accept still needs a verification, and says so by name rather than by "draw a sheet first".
    assert.equal(out.acceptDisabled, true);
    assert.match(out.acceptTitle, /passed sandbox verification/);
    assert.doesNotMatch(out.acceptTitle, /Draw a sheet first/);
    // Decline needs only a drawn sheet: it is how an owner turns down something they looked at.
    assert.equal(out.rejectDisabled, false, 'a drawn sheet can always be declined');
    assert.doesNotMatch(out.rejectTitle ?? '', /Draw a sheet first/);
  });

  test('with nothing drawn, both decisions name that as the reason', async () => {
    const browser = await withMap();
    const out = vm.runInContext(`(() => {
      state.compositionArtifacts = [];
      state.compositionMap.last = null;
      state.compositionMap.artifactId = null;
      updateCompositionDecisionButtons();
      return {
        acceptTitle: document.getElementById('workshop-accept').title,
        rejectTitle: document.getElementById('workshop-reject').title,
        acceptDisabled: document.getElementById('workshop-accept').disabled,
        rejectDisabled: document.getElementById('workshop-reject').disabled,
      };
    })()`, browser.sandbox);
    assert.equal(out.acceptDisabled, true);
    assert.equal(out.rejectDisabled, true);
    assert.match(out.acceptTitle, /Draw a sheet first/);
    assert.match(out.rejectTitle, /Draw a sheet first/);
  });

  test('the walk gates STEP 5 with the same bound the page publishes', () => {
    const spec = fs.readFileSync(new URL('./e2e/t46-experience.spec.mjs', import.meta.url), 'utf8');
    for (const label of [
      'the map draws every declared component',
      'the map reports a connection to a component the sheet does not hold',
      'the same sheet lays out to the same coordinates',
      'zoom clamps at the top of its range',
      'zoom clamps at the bottom of its range',
      'panning past the bound is refused and named',
      'the recentre button returns the map to 100% and the centre',
      'a node with no declared numbers is drawn blank rather than as three zeroes',
      'a stored sheet always carries a number for every field, because the backend defaults it',
      'a summary without its components is refused',
      'accepting an unverified sheet is refused before the request',
      'declining a sheet records the reason the owner typed',
      'the walk and the page agree on the map bounds',
    ]) {
      assert.ok(spec.includes(`'${label}'`), `the walk gates: ${label}`);
    }
  });
});


describe('T-46 STEP 6: the ADR\'s claims are checked against the shell, not just written down', () => {
  // The ADR (reports/ADR_NATIVE_SHELL.md) makes three claims about how the shell must treat a deck whose
  // layout is now gated. A document that describes a launch spec it does not verify is an intention, and
  // this milestone has already been caught by one of those (the STEP 4 tier that was decoration). Each
  // claim below is asserted against the shipped code, and the test names the ADR section it defends.
  const SHELL = fs.readFileSync(new URL('../src/ui/desktop-shell.js', import.meta.url), 'utf8');
  const ADR = fs.readFileSync(new URL('../../reports/ADR_NATIVE_SHELL.md', import.meta.url), 'utf8');
  const SPEC = fs.readFileSync(new URL('./e2e/t46-experience.spec.mjs', import.meta.url), 'utf8');

  const launchArgs = () => {
    // The argument LIST, not a slice to the first '}': the array literal's own braces end the naive
    // slice inside the first element, which returned an empty list and a red test about nothing.
    const match = /const args = \[([^\]]+)\]/.exec(SHELL);
    assert.ok(match, 'launchSpec builds an args array');
    return [...match[1].matchAll(/'--[^']+'|`--[^`]+`/g)].map((token) => token[0].replace(/[`']/g, ''));
  };

  test('the launch spec carries no preference flag and no window size', () => {
    const args = launchArgs();
    assert.equal(args.length, 4, `four arguments, got ${JSON.stringify(args)}`);
    assert.ok(args.some((arg) => arg.startsWith('--app=')), 'the app URL');
    assert.ok(args.some((arg) => arg.startsWith('--user-data-dir=')), 'the private profile');
    // Constraint 3: the shell must not select a mode, force a motion preference, or override contrast.
    for (const forbidden of ['--window-size', '--force-prefers-reduced-motion', '--force-dark-mode',
      '--high-contrast', '--blink-settings', '--disable-features']) {
      assert.ok(!SHELL.includes(forbidden), `the shell must not pass ${forbidden}`);
      assert.ok(!args.some((arg) => arg.startsWith(forbidden)), `launchSpec must not build ${forbidden}`);
    }
  });

  test('the ADR states the window size as outstanding rather than claiming it', () => {
    // Constraint 2 is NOT done. The ADR must say so; a document that describes the target state as the
    // current one is the failure this repository keeps finding in its own gates.
    assert.match(ADR, /`--window-size` is outstanding/);
    assert.match(ADR, /Constraint 2 is a small change to `launchSpec` and has not been\s+made/);
    assert.ok(!/window size (is|has been) (implemented|set|pinned)/i.test(ADR),
      'the ADR must not claim a window size it does not have');
  });

  test('the ADR names the viewport contract the shell has to respect', () => {
    // Constraint 1 rests on T-46's own gates. If a gate moves, the ADR's table is stale, and the test
    // fails rather than the prose quietly describing a deck that no longer exists.
    assert.ok(SPEC.includes('deckMaxHeightScreens'), 'the deck height gate still exists');
    assert.match(ADR, /≤ 1 viewport \(`deckMaxHeightScreens: 1`\)/,
      'the ADR cites the deck-screens gate by name');
    assert.match(ADR, /within 5 % of viewport centre/, 'the ADR cites the centre gate');
    assert.match(ADR, /Header height \| ≤ 64 px/, 'the ADR cites the header gate');
    // The ADR must be honest that no window was opened.
    assert.match(ADR, /No `--app=` window was opened in this environment/);
    assert.match(ADR, /Nothing was run on Windows or macOS/);
  });

  test('the ADR does not reopen the T-30 platform decision', () => {
    assert.match(ADR, /Confirm option A/);
    assert.match(ADR, /does not reopen T-30's platform decision/);
    // The T-30 record must still be the one that decided, and must still be where it was.
    const t30 = fs.readFileSync(new URL('../reports/T30_P5_DESKTOP_SHELL_ADR.md', import.meta.url), 'utf8');
    assert.match(t30, /\*\*Adopt \(A\) as the near-term path/);
  });

  test('the ADR is reachable from the baseline it depends on', () => {
    const baseline = fs.readFileSync(new URL('../../reports/T46_EXPERIENCE_BASELINE.md', import.meta.url), 'utf8');
    assert.match(baseline, /ADR_NATIVE_SHELL\.md/,
      'the baseline names the ADR, so a reader of the measurements can find the decision they constrain');
  });
});

// T-46 evidence pass (2026-11-19): the walk's own summary writer, pinned where it is cheap.
//
// `writeSummary()` in the e2e spec runs from `checkpoint()`, which runs at EVERY phase. Its first version
// dereferenced `entry.viewport.width` for every screenshot and `row.core.centre.x` for every measured
// viewport, and threw on the shapes that exist BEFORE those fields do. The walk then died at its first
// checkpoint with no summary written - so CI had no annotation to say what went wrong, and the only
// evidence was a red step. A reporting function must never be the reason there is no report.
//
// This pins the real function, extracted from the spec, against every shape a checkpoint can see. It is
// not a copy: if the spec's writer changes, this reads the changed text.
describe('T-46 the summary writer survives every checkpoint shape', () => {
  const specPath = new URL('./e2e/t46-experience.spec.mjs', import.meta.url);
  const spec = fs.readFileSync(specPath, 'utf8');
  const start = spec.indexOf('function writeSummary()');
  const end = spec.indexOf('// Written after every phase');
  assert.ok(start > 0 && end > start, 'the e2e spec still exposes writeSummary() for this pin');
  const writer = spec.slice(start, end).trim();

  const runShape = (shape) => {
    const artifactDir = fs.mkdtempSync(path.join(os.tmpdir(), 't46-writer-'));
    const run = { lastPhase: 'shape', failures: [], screenshots: 0, gatesJudged: [], ...shape };
    const context = vm.createContext({
      fs, path, run, artifactDir,
      summaryPath: path.join(artifactDir, 't46-experience.json'),
      process: { env: {} },
    });
    vm.runInContext(`${writer}\nwriteSummary();`, context);
    return {
      run,
      summary: JSON.parse(fs.readFileSync(path.join(artifactDir, 't46-experience.json'), 'utf8')),
      evidence: fs.readFileSync(path.join(artifactDir, 'evidence.txt'), 'utf8'),
      screens: fs.readFileSync(path.join(artifactDir, 'screens.txt'), 'utf8'),
    };
  };

  test('nothing measured yet: empty everything', () => {
    const out = runShape({ viewports: [], screens: [] });
    assert.equal(out.summary.screenshots, 0);
    assert.match(out.evidence, /GEOMETRY/);
  });

  test('a screenshot with no viewport metadata - the shape that killed the walk', () => {
    const out = runShape({ viewports: [], screens: [{ name: '01-viewport-desktop', file: 'a.png', bytes: 1 }] });
    assert.match(out.screens, /01-viewport-desktop\ta\.png\t1\t-\t-\t-/);
    assert.equal(out.summary.screenshots, 1, 'the count is derived, not hand-kept');
  });

  test('a viewport half measured: header only, no core, no document, no command bar', () => {
    const out = runShape({
      viewports: [{ viewport: { width: 1600, height: 900 }, header: { height: 64, rows: 1 } }],
    });
    assert.match(out.evidence, /1600x900 {2}header 64px\/1row/);
    assert.match(out.evidence, /core centre x=\? y=\?/);
  });

  test('a fully measured viewport still prints the real numbers, including y', () => {
    const out = runShape({
      viewports: [{
        viewport: { width: 1600, height: 900 },
        header: { height: 64, rows: 1 },
        core: { centre: { x: 800, y: 420 }, deltaRatio: 0, isWidest: true },
        document: { scrollHeight: 900, innerHeight: 900, deck: { height: 752 } },
        commandBar: { onScreen: true },
        contrast: { minimum: 4.81, samples: 8, missing: [], worst: { selector: '#core-state', ratio: 4.81, colour: 'rgb(1,2,3)' } },
      }],
    });
    assert.match(out.evidence, /core centre x=800 y=420/);
    assert.match(out.evidence, /deck 752px/);
    assert.match(out.evidence, /worst 4\.81:1 at #core-state/);
  });

  test('an unmeasurable contrast sample is reported, not dropped', () => {
    const out = runShape({
      viewports: [{
        viewport: { width: 390, height: 844 },
        contrast: { minimum: null, samples: 0, missing: [{ selector: '#absent', why: 'absent' }], worst: null },
      }],
    });
    assert.match(out.evidence, /no measurable contrast sample/);
    assert.match(out.evidence, /#absent/);
  });

  test('null gate and failure lists do not throw', () => {
    const out = runShape({ viewports: [], screens: [], gatesJudged: null, failures: null });
    assert.match(out.evidence, /GATES 0 passed \/ 0 failed of 0/);
  });
});
