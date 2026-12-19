// DESK-1 CORRECTION PASS — the /desk page in a REAL browser.
//
// WHY THIS FILE EXISTS
//
// The DESK-1 unit tests post to `/api/command/dispatch` from Node. That proves the ENDPOINT works. It does not
// prove the page works: it does not prove the command input is wired to that endpoint, that a keystroke reaches
// it, that the transcript renders the answer, or that the Core sits where the brief says it does. A client that
// posts nothing would pass every one of those Node tests.
//
// So this spec drives the shipped page in a real Chromium: it TYPES a line into the actual input, presses
// Enter, and waits for the answer to appear in the DOM. No `fetch` to the endpoint from the test, no fixture
// that calls the controller on the page's behalf.
//
// It also carries the geometry assertion the correction pass demanded: the Core is centred in the VIEWPORT, and
// opening the chat dock does not move it. Both are measured in a real layout, because a static CSS assertion
// can be true while the page is wrong.
//
// The browser is the SYSTEM's, resolved through src/ui/browser-binary.js, for the same reason every other spec
// here does it: Playwright's download host is unreachable in this environment, and a suite that only works with
// Playwright's bundled Chromium cannot run on the CI runner that has Edge installed. With no browser at all the
// suite skips LOUDLY - a skip must mean "no browser", never "the assertions were inconvenient".
import { test, expect } from '@playwright/test';
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startT44Ui } from './t44-fixtures.mjs';
import { resolveBrowser, noBrowserDiagnostic } from '../../src/ui/browser-binary.js';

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

// The brief's target: a 1080p-class desktop. The mockup's numbers were taken at 1080 and the geometry is
// expressed against this viewport, so it is the viewport the assertion is made at.
const VIEWPORT = { width: 1920, height: 1080 };

const TYPED_LINE = 'what time is it';

let fixture = null;
let baseUrl = null;
let browser = null;
// Whether the CURRENT fixture was started with a resources fabric. A fabric cannot be attached to a
// running server, so a test that needs a real incident cannot borrow a fixture that has none - it must
// ask for the right one at start. Tracking this is what makes the suite order-independent.
let fixtureIncident = null;
// The parity test opts into a real temporary repository; this is fixture configuration, not product data.
let fixtureRepo = false;

test.beforeAll(async () => {
  fixture = await startT44Ui({ withRepo: false });
  fixtureRepo = false;
  baseUrl = fixture.base;
  if (resolution.executable) {
    browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
  }
});

test.afterAll(async () => {
  if (browser) await browser.close();
  if (fixture) await fixture.stop();
});

async function openDesk(testInfo, { incident = false, withRepo = false, viewport = VIEWPORT } = {}) {
  test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
  // A test that needs a REAL critical incident gets its own fixture: the shared one has no resources
  // fabric, and a fabric cannot be added to a running server. `withIncident` states the machine's numbers
  // and the product derives `critical` through its own thresholds - no signal is faked.
  const requestIncident = incident === true;
  const requestRepo = withRepo === true;
  // A fixture cannot gain a resources fabric or a git repository after it starts. Retire it whenever the
  // next test needs a different real source configuration; this keeps both the live and unavailable cases
  // order-independent and makes every synthetic artifact clearly test-only.
  if (fixture !== null && (fixtureIncident !== requestIncident || fixtureRepo !== requestRepo)) {
    await fixture.stop();
    fixture = null;
    fixtureIncident = null;
    fixtureRepo = null;
    baseUrl = null;
  }
  if (fixture === null) {
    fixture = await startT44Ui({ withRepo: requestRepo, withIncident: requestIncident });
    baseUrl = fixture.base;
    fixtureIncident = requestIncident;
    fixtureRepo = requestRepo;
  }
  const context = await browser.newContext({ viewport });
  testInfo.attach('browser', {
    body: JSON.stringify({ binary: resolution.browser?.label ?? null, path: resolution.executable }),
    contentType: 'application/json',
  });
  const page = await context.newPage();
  // Collect console errors. A CSP violation is a console error, so this is also a live check that the page
  // is not reaching for an inline handler or an eval.
  const consoleErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  const url = new URL('/desk', baseUrl);
  url.searchParams.set('token', fixture.token);
  await page.goto(url.href, { waitUntil: 'load' });
  // The first read must land before anything is measured; the Core starts INITIALIZING and that is not a
  // reading of anything.
  await page.waitForFunction(
    () => { const d = document.getElementById('desk')?.getAttribute('data-state'); return d && d !== 'INITIALIZING'; },
    null,
    { timeout: 20_000 },
  );
  return { context, page, consoleErrors };
}

test('D1-BROWSER-CHAT: a line typed into the desk UI reaches the live command path', async ({}, testInfo) => {
  const { context, page, consoleErrors } = await openDesk(testInfo);
  try {
    // The page has no transcript yet.
    expect(await page.locator('#turns .turn').count()).toBe(0);

    // TAB OPENS THE CHAT. This is the brief's binding and the only way a reader finds the dock.
    await page.keyboard.press('Tab');
    await expect(page.locator('#desk')).toHaveAttribute('data-dock', 'open');

    // TYPE, in the dock's real input, with real keystrokes.
    const input = page.locator('#dock-input');
    await input.click();
    await input.type(TYPED_LINE, { delay: 10 });
    await input.press('Enter');

    // THE OWNER'S OWN WORDS appear as a turn...
    const ownerTurn = page.locator('#turns .turn[data-who="owner"]').first();
    await expect(ownerTurn).toContainText(TYPED_LINE, { timeout: 20_000 });

    // ...and the ENGINE'S ANSWER follows, with a receipt-derived label. Waiting for the APEX turn is the
    // assertion that the endpoint answered; a page that posted nothing would hang here and fail.
    const apexTurn = page.locator('#turns .turn[data-who="apex"]').first();
    await expect(apexTurn).toBeVisible({ timeout: 20_000 });
    const body = (await apexTurn.locator('.turn-text').textContent()) ?? '';
    expect(body.trim().length).toBeGreaterThan(0);

    // The epistemic tag is one of the four classes plus unavailable - never absent, never invented.
    const tag = apexTurn.locator('.turn-tag');
    await expect(tag).toBeVisible();
    const epistemic = await tag.getAttribute('data-epistemic');
    expect(['observed', 'inferred', 'assumed', 'asserted', 'unavailable']).toContain(epistemic);

    // And the answer is not a completion claim dressed up: the word "complete" must not appear beside a
    // receipt that did not verify. The label the page uses for a verified action is "observed — verified".
    if (epistemic !== 'unobserved') {
      expect((await tag.textContent()) ?? '').not.toMatch(/^complete$/i);
    }

    // THE COMMAND LINE WORKS TOO, because it is the surface in the composition. Same path, same endpoint.
    await page.keyboard.press('Escape');
    await expect(page.locator('#desk')).toHaveAttribute('data-dock', 'closed');
    const command = page.locator('#command-input');
    await command.click();
    await command.type('what time is it', { delay: 10 });
    await command.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.locator('#turns .turn[data-who="owner"]')).toHaveCount(2, { timeout: 20_000 });
    await expect(page.locator('#turns .turn[data-who="apex"]')).toHaveCount(2, { timeout: 20_000 });

    // A strict-CSP page that started working would show up here as an error.
    expect(consoleErrors.filter((line) => /content security policy|refused to/i.test(line))).toEqual([]);
  } finally {
    await context.close();
  }
});

test('D1-GEOMETRY: the Core is centred in the viewport, and the dock does not move it', async ({}, testInfo) => {
  const { context, page } = await openDesk(testInfo);
  try {
    const centreOf = (selector) => page.evaluate((sel) => {
      const node = document.querySelector(sel);
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2, w: box.width, h: box.height };
    }, selector);

    const closed = await centreOf('.core-holder');
    expect(closed).not.toBeNull();

    // CENTRED IN THE VIEWPORT, not in whatever space the flow happened to leave. A tolerance of 2 px absorbs
    // sub-pixel rounding and nothing else - the previous flow-positioned layout was out by more than a hundred.
    expect(Math.abs(closed.x - VIEWPORT.width / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(closed.y - VIEWPORT.height / 2)).toBeLessThanOrEqual(2);

    // The Core is roughly 60% of the viewport height, per the brief's 60-62%.
    const fraction = closed.h / VIEWPORT.height;
    expect(fraction).toBeGreaterThanOrEqual(0.58);
    expect(fraction).toBeLessThanOrEqual(0.64);

    // OPEN THE DOCK. The Core must not move: its centre is a property of the viewport, and the dock is an
    // overlay. This is the assertion that would have caught the flow-positioned version.
    await page.keyboard.press('Tab');
    await expect(page.locator('#desk')).toHaveAttribute('data-dock', 'open');
    // The dock transition is 240 ms; wait for the dock to reach its open position rather than sleeping.
    await page.waitForFunction(() => {
      const dock = document.getElementById('dock');
      if (!dock) return false;
      const box = dock.getBoundingClientRect();
      return box.right <= window.innerWidth + 1 && box.left < window.innerWidth - 10;
    }, null, { timeout: 5_000 });

    const open = await centreOf('.core-holder');
    expect(Math.abs(open.x - closed.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(open.y - closed.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(open.x - VIEWPORT.width / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(open.y - VIEWPORT.height / 2)).toBeLessThanOrEqual(2);

    // AND NOTHING IS CLIPPED TO ACHIEVE IT. The brief forbids hiding content to satisfy a gate, so the page
    // must not be quietly clipping its own roots.
    const overflow = await page.evaluate(() => {
      const read = (el) => {
        if (!el) return null;
        const style = getComputedStyle(el);
        return { x: style.overflowX, y: style.overflowY, h: style.overflow };
      };
      return { html: read(document.documentElement), body: read(document.body) };
    });
    for (const [name, value] of Object.entries(overflow)) {
      if (!value) continue;
      expect(value.h).not.toBe('hidden');
      expect(value.x).not.toBe('hidden');
      expect(value.y).not.toBe('hidden');
    }

    // The command bar is reachable without scrolling, which is the practical consequence of the geometry.
    const bar = await page.locator('#command-form').boundingBox();
    expect(bar).not.toBeNull();
    expect(bar.y + bar.height).toBeLessThanOrEqual(VIEWPORT.height + 1);
    expect(bar.y).toBeGreaterThan(0);
  } finally {
    await context.close();
  }
});

test('D1-PARITY-LIVE: real host/workspace rails, explicit unavailable states, and measured /scene viewports', async ({}, testInfo) => {
  test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
  // Exact review targets: desktop, compact laptop, portrait tablet and phone.
  const viewports = [
    { name: 'desktop', width: 1600, height: 900 },
    { name: 'laptop', width: 1280, height: 720 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'phone', width: 390, height: 844 },
  ];
  const artifactsDir = path.resolve(import.meta.dirname, '../../reports/screenshots/desk-parity');
  await fs.mkdir(artifactsDir, { recursive: true });
  const measurements = [];

  for (const viewport of viewports) {
    // `withRepo` builds a temporary, test-only git worktree. The readings themselves still pass through the
    // product's ResourceFabric, process inspector, and readWorkspaceGit implementations; no fixture number is
    // injected into the live route.
    const { context, page } = await openDesk(testInfo, { withRepo: true, viewport });
    try {
      await expect(page.locator('#host-rail')).toHaveAttribute('data-state', 'available', { timeout: 20_000 });
      await expect(page.locator('#workspace-rail')).toHaveAttribute('data-state', 'available', { timeout: 20_000 });
      await expect(page.locator('#host-rail')).toContainText('CPU');
      await expect(page.locator('#host-rail')).toContainText('Memory');
      await expect(page.locator('#workspace-rail')).toContainText('Branch');
      await expect(page.locator('#workspace-rail')).toContainText('Working tree');
      await expect(page.locator('#workspace-rail')).toContainText('main');
      await expect(page.locator('#workspace-rail')).toContainText('1 modified · 0 untracked');
      await expect(page.locator('#task-progress-note')).toHaveAttribute('data-state', 'idle');
      await expect(page.locator('#task-progress-note')).toContainText('task progress idle — no active tasks');
      await expect(page.locator('.task-progress-block[data-on="true"]')).toHaveCount(0);

      const layout = await page.evaluate(() => {
        const rect = (selector) => {
          const node = document.querySelector(selector);
          if (!node) return null;
          const box = node.getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right, bottom: box.bottom };
        };
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        const coreBox = rect('.core-holder');
        // The canvas lens mark is drawn at lensR = 0.3 * (canvas width / 2), i.e. 15% of the Core
        // diameter in each direction. This conservative square bounds the visible center glyph.
        const centerGlyph = coreBox && {
          x: coreBox.x + coreBox.width * 0.35,
          y: coreBox.y + coreBox.height * 0.35,
          right: coreBox.x + coreBox.width * 0.65,
          bottom: coreBox.y + coreBox.height * 0.65,
          width: coreBox.width * 0.3,
          height: coreBox.height * 0.3,
        };
        const boxes = {
          readinessNote: rect('.readiness-note'),
          clock: rect('.clock-block'),
          latch: rect('#latch-pill'),
          commandInput: rect('#command-input'),
          rails: rect('.telemetry-rails'),
          host: rect('#host-rail'),
          workspace: rect('#workspace-rail'),
          core: coreBox,
          centerGlyph,
          coreWord: rect('#core-word'),
          coreSub: rect('#core-sub'),
          progressNote: rect('#task-progress-note'),
          caption: rect('.caption'),
          command: rect('#command-form'),
          attention: rect('#attention'),
        };
        const overlaps = (a, b) => !!(a && b && a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0
          && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y);
        const root = document.documentElement;
        const wordStyle = getComputedStyle(document.querySelector('#core-word'));
        const wordBackground = wordStyle.backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
        return {
          viewport,
          document: {
            scrollWidth: root.scrollWidth,
            scrollHeight: root.scrollHeight,
            horizontalOverflow: Math.max(0, root.scrollWidth - viewport.width),
            verticalOverflow: Math.max(0, root.scrollHeight - viewport.height),
          },
          boxes,
          overlaps: {
            readinessClock: overlaps(boxes.readinessNote, boxes.clock),
            readinessLatch: overlaps(boxes.readinessNote, boxes.latch),
            noteRails: overlaps(boxes.readinessNote, boxes.rails),
            noteCore: overlaps(boxes.readinessNote, boxes.core),
            railsCore: overlaps(boxes.host, boxes.core) || overlaps(boxes.workspace, boxes.core),
            coreCaption: overlaps(boxes.core, boxes.caption),
            coreCommand: overlaps(boxes.core, boxes.command),
            centerGlyphStatusText: overlaps(boxes.centerGlyph, boxes.coreWord),
            commandInputOutsideBar: !!(boxes.commandInput && boxes.command
              && (boxes.commandInput.x < boxes.command.x || boxes.commandInput.right > boxes.command.right
                || boxes.commandInput.y < boxes.command.y || boxes.commandInput.bottom > boxes.command.bottom)),
            clockOutsideViewport: !!(boxes.clock && (boxes.clock.x < 0 || boxes.clock.right > viewport.width
              || boxes.clock.y < 0 || boxes.clock.bottom > viewport.height)),
            latchOutsideViewport: !!(boxes.latch && (boxes.latch.x < 0 || boxes.latch.right > viewport.width
              || boxes.latch.y < 0 || boxes.latch.bottom > viewport.height)),
            progressNoteCaption: overlaps(boxes.progressNote, boxes.caption),
            captionCommand: overlaps(boxes.caption, boxes.command),
          },
          centerTextGlyphClearance: {
            wordInsideCore: boxes.coreWord.x >= boxes.core.x && boxes.coreWord.right <= boxes.core.right
              && boxes.coreWord.y >= boxes.core.y && boxes.coreWord.bottom <= boxes.core.bottom,
            opaqueKnockoutPlate: wordBackground.length === 4 && wordBackground[3] >= 0.9,
            backgroundColor: wordStyle.backgroundColor,
          },
        };
      });
      const liveShot = path.join(artifactsDir, 'desk-parity-' + viewport.name + '-' + viewport.width + 'x' + viewport.height + '.png');
      await page.screenshot({ path: liveShot, animations: 'disabled' });

      // TEST-ONLY fault injection: after capturing the real live reading, replace only this browser response
      // with explicit source-outage records. No synthetic metrics or task progress are treated as product data.
      // Capture the unmodified response before registering the route; route.fetch() can yield a disposed
      // response body under parallel browser runs, which would make this unrelated outage check flaky.
      const originalState = await page.evaluate(async () => {
        const response = await fetch('/api/desk/state', {
          credentials: 'same-origin', headers: { 'x-apex-ui': '1' },
        });
        if (!response.ok) throw new Error('could not read baseline /api/desk/state: ' + response.status);
        return response.json();
      });
      await page.route('**/api/desk/state', async (route) => {
        const body = { ...originalState };
        body.rails = {
          at: body.at,
          host: {
            reason: 'TEST ONLY — injected host telemetry outage',
            resources: { available: false, reason: 'TEST ONLY' },
            processes: { available: false, reason: 'TEST ONLY' },
          },
          workspace: { available: false, reason: 'TEST ONLY — injected workspace sensor outage' },
        };
        body.taskProgress = { available: false, activeTasks: null, completedSteps: null, totalSteps: null, reason: 'TEST ONLY — injected task-store outage' };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      });
      await page.reload({ waitUntil: 'load' });
      await expect(page.locator('#host-rail')).toHaveAttribute('data-state', 'unavailable');
      await expect(page.locator('#host-rail')).toContainText('TEST ONLY — injected host telemetry outage');
      await expect(page.locator('#workspace-rail')).toHaveAttribute('data-state', 'unavailable');
      await expect(page.locator('#workspace-rail')).toContainText('TEST ONLY — injected workspace sensor outage');
      await expect(page.locator('#task-progress-note')).toHaveAttribute('data-state', 'unavailable');
      await expect(page.locator('#task-progress-note')).toContainText('TEST ONLY — injected task-store outage');
      await expect(page.locator('.task-progress-block[data-on="true"]')).toHaveCount(0);
      const unavailableShot = path.join(artifactsDir, 'desk-parity-' + viewport.name + '-' + viewport.width + 'x' + viewport.height + '-unavailable.png');
      await page.screenshot({ path: unavailableShot, animations: 'disabled' });
      measurements.push({ ...layout, name: viewport.name, liveScreenshot: path.basename(liveShot), unavailableScreenshot: path.basename(unavailableShot) });
    } finally {
      await context.close();
    }
  }

  const reportPath = path.join(artifactsDir, 'desk-parity-measurements.json');
  const report = {
    schema: 'apex.desk.parity-review/1',
    status: 'REVIEW ARTIFACT — APPEARANCE UNVERIFIED UNTIL OWNER REVIEW',
    source: '/desk served route; live readings from ResourceFabric, processInspector, readWorkspaceGit, and /api/desk/state taskProgress',
    viewports: measurements,
  };
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
  await testInfo.attach('desk-parity-measurements.json', { path: reportPath, contentType: 'application/json' });
  console.log('DESK_PARITY_MEASUREMENTS ' + JSON.stringify(report));

  // Finish gathering all four viewport readings before evaluating the gates, so one bad viewport does not
  // erase the measurements for the remaining targets from the report/annotation.
  for (const layout of measurements) {
    const label = `${layout.name} ${layout.viewport.width}x${layout.viewport.height}`;
    expect(layout.document.horizontalOverflow, label + ' horizontal overflow').toBe(0);
    expect(layout.document.verticalOverflow, label + ' vertical overflow').toBe(0);
    expect(layout.document.scrollHeight, label + ' document scrollHeight').toBe(layout.viewport.height);
    expect(layout.boxes.command.y, label + ' command starts inside viewport').toBeGreaterThanOrEqual(0);
    expect(layout.boxes.command.bottom, label + ' command is not clipped below viewport').toBeLessThanOrEqual(layout.viewport.height + 1);
    expect(layout.boxes.core.x, label + ' Core left edge').toBeGreaterThanOrEqual(0);
    expect(layout.boxes.core.right, label + ' Core right edge').toBeLessThanOrEqual(layout.viewport.width + 1);
    expect(layout.boxes.core.y, label + ' Core top edge').toBeGreaterThanOrEqual(0);
    expect(layout.boxes.core.bottom, label + ' Core bottom edge').toBeLessThanOrEqual(layout.viewport.height + 1);
    expect(layout.boxes.centerGlyph, label + ' measured center glyph bounds').not.toBeNull();
    for (const [pair, overlap] of Object.entries(layout.overlaps)) {
      expect(overlap, label + ' overlap: ' + pair + ' boxes=' + JSON.stringify(layout.boxes)).toBe(false);
    }
    expect(layout.centerTextGlyphClearance.wordInsideCore, label + ' center text bounds').toBe(true);
    expect(layout.centerTextGlyphClearance.opaqueKnockoutPlate, label + ' center text/glyph knockout').toBe(true);
    if (layout.viewport.width === 1600 && layout.viewport.height === 900) {
      expect(layout.centerTextGlyphClearance.opaqueKnockoutPlate, '1600x900 center text must be isolated from the Core glyph').toBe(true);
    }
  }
});

test('D1-STREAM: the desk is driven by the live stream and marks itself stale when it stops', async ({}, testInfo) => {
  const { context, page } = await openDesk(testInfo);
  try {
    // The stream is open: the desk records it, and no staleness note is showing.
    await page.waitForFunction(
      () => document.getElementById('desk')?.getAttribute('data-stream') === 'live',
      null,
      { timeout: 15_000 },
    );
    await expect(page.locator('#stream-note')).toHaveAttribute('data-stale', 'false');

    // A heartbeat arrives every 500 ms and the watchdog cuts at 1500 ms. Cutting the stream server-side and
    // waiting for the note is the honest way to test the watchdog: it asserts the OBSERVABLE behaviour, and
    // the wait is bounded and conditional, not a sleep.
    await fixture.stop();
    fixture = null;
    fixtureIncident = null;
    fixtureRepo = null;
    await page.waitForFunction(
      () => document.getElementById('stream-note')?.getAttribute('data-stale') === 'true',
      null,
      { timeout: 20_000 },
    );
    // DEGRADED, not the last comfortable word. A page that cannot hear the engine does not know it is idle.
    await expect(page.locator('#desk')).toHaveAttribute('data-state', 'DEGRADED');
    // Read the word and report what was actually there on failure. Attempt 1 of the first CI run failed this
    // line as a bare locator timeout, which said nothing about WHY; the cause was an in-flight state read
    // painting UNAVAILABLE over the watchdog's word. The fix is in the client (one condition, one word), and
    // this assertion now names the two words instead of timing out opaquely.
    const word = (await page.locator('#core-word').textContent()) ?? '';
    const sub = (await page.locator('#core-sub').textContent()) ?? '';
    expect(word.trim(), `the Core read "${word}" / "${sub}" while the stream was cut`).toBe('DEGRADED');
  } finally {
    await context.close();
  }
});

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// DESK-1 FINAL REVIEW: the persona line, and the acknowledgement actually reaching the screen.
//
// Both assertions live in THIS spec deliberately. tests/real-browser-harness.test.js pins the testMatch list
// as an exact array, so adding a new spec file would mean editing that contract for no gain. The registration
// is unchanged: this file was already the nineteenth entry and still is.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────

test('D1-PERSONA: the live /desk DOM shows an owner persona, and no sixth name', async ({}, testInfo) => {
  const { context, page } = await openDesk(testInfo);
  try {
    // The persona element exists and is populated by the running app.
    await page.waitForFunction(
      () => document.getElementById('persona')?.getAttribute('data-persona') !== null,
      null,
      { timeout: 15_000 },
    );
    const shown = await page.locator('#persona').getAttribute('data-persona');

    // THE FIVE ALLOWED NAMES, OR NOTHING. An empty value is a legitimate answer (the quiet mode has no
    // owner-approved name), so the assertion is "one of five, or empty" rather than "non-empty".
    const ALLOWED = ['JARVIS', 'FRIDAY', 'EDITH', 'ULTRON', 'VISION'];
    expect(ALLOWED.includes(shown) || shown === '',
      `the persona slot held "${shown}", which is neither one of the five nor empty`).toBe(true);

    // NOT A SIXTH NAME. This is the specific defect the review pass corrected.
    expect(shown).not.toBe('HER');
    expect(shown).not.toBe('ENGAGED');

    // A status mode is a separate element and is empty unless a real incident is present.
    const status = await page.locator('#persona-status').getAttribute('data-status');
    expect(['', 'ENGAGED']).toContain(status ?? '');
    // And the two slots never hold the same word: ENGAGED can never be the persona, and a persona can never
    // be the status.
    if (status === 'ENGAGED') expect(shown).not.toBe('ENGAGED');

    // PREVIEW is present in the DOM and hidden unless the resolver flagged a manual choice. On a fresh app
    // with no manual selection it must be hidden - a PREVIEW badge that shows unconditionally would train the
    // owner to ignore it.
    const previewTag = page.locator('#persona .persona-tag');
    if (await previewTag.count() > 0) {
      const hidden = await previewTag.getAttribute('data-hidden');
      expect(['true', 'false']).toContain(hidden);
      expect(hidden).toBe('true');
    }
  } finally {
    await context.close();
  }
});

test('D1-ACK: the acknowledgement is visible while a held response is outstanding', async ({}, testInfo) => {
  const { context, page } = await openDesk(testInfo);
  try {
    // A BOUNDED TEST RELAY. The desk talks to its own server; this routes the page's dispatch through a
    // local relay that holds the request open. SIMULATED: the delay is inserted by the test, and no claim is
    // made that the 150 ms budget was met on the owner's hardware.
    const realBase = new URL(baseUrl);
    let releaseResponse = null;
    let requestArrived = false;
    const held = new Promise((resolve) => { releaseResponse = resolve; });

    await page.route('**/api/command/dispatch', async (route) => {
      requestArrived = true;
      await held;
      // Forward to the real server, unchanged.
      const response = await route.fetch();
      await route.fulfill({ response });
    });

    // Open the chat and type a line with real keystrokes.
    await page.keyboard.press('Tab');
    await expect(page.locator('#desk')).toHaveAttribute('data-dock', 'open');
    const input = page.locator('#dock-input');
    await input.click();
    await input.type('what time is it', { delay: 10 });
    await input.press('Enter');

    // WAIT FOR THE SPECIFIC CONDITION: the request has reached the relay and is being held.
    const startedAt = Date.now();
    while (!requestArrived && Date.now() - startedAt < 20_000) {
      await page.waitForTimeout(50);
    }
    expect(requestArrived, 'the dispatch never reached the relay').toBe(true);

    // THE ACKNOWLEDGEMENT IS ON SCREEN, AND THE RESPONSE IS STILL OUTSTANDING. This is the assertion the
    // earlier pass could not make: it verifies VISIBILITY in a real layout, not merely that a string exists.
    const ack = page.locator('#dock-pending');
    await expect(ack).toHaveAttribute('data-pending', 'true', { timeout: 5_000 });
    await expect(ack).toBeVisible();
    const ackText = (await ack.textContent()) ?? '';
    expect(ackText.length).toBeGreaterThan(0);

    // It is explicitly non-final: no completion vocabulary anywhere in it.
    for (const forbidden of ['done', 'complete', 'success']) {
      expect(ackText.toLowerCase()).not.toContain(forbidden);
    }
    expect(ackText.toLowerCase()).toContain('waiting for the engine');
    expect(ackText.toLowerCase()).toContain('not yet verified');

    // No answer has been rendered yet - proving the acknowledgement preceded it.
    expect(await page.locator('#turns .turn[data-who="apex"]').count()).toBe(0);

    // Release, and the acknowledgement gives way to the real receipt.
    releaseResponse();
    await expect(page.locator('#turns .turn[data-who="apex"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(ack).toHaveAttribute('data-pending', 'false', { timeout: 10_000 });
  } finally {
    await context.close();
  }
});

test('D1-PERSONA-PAIR: a real incident under a real lockdown shows EDITH and ENGAGED at once', async ({}, testInfo) => {
  // THE PATH EXERCISED HERE IS THE PRODUCT'S OWN, END TO END:
  //
  //   1. the fixture states the machine's numbers (98% memory used). Nothing says "you are in an incident";
  //      the shipped ResourceFabric derives `critical` from those numbers through its own threshold, and
  //      hudStatus -> identitySignalsFrom turn that into `incident: true`. This is `withIncident`, the same
  //      real fixture the T-44 and T-48 walks use - not a flag and not a query parameter.
  //   2. the lockdown is engaged by TYPING THE COMMAND into the desk's own command line, so the ECP latch is
  //      really set and the server really reads it.
  //
  // Only then can both be true at once, which is the state the resolver used to be unable to express.
  const { context, page } = await openDesk(testInfo, { incident: true });
  try {
    // --- the incident alone: a status, and NO persona claiming it --------------------------------
    await page.waitForFunction(
      () => document.getElementById('persona-status')?.getAttribute('data-status') === 'ENGAGED',
      null,
      { timeout: 20_000 },
    );
    const statusOnly = await page.locator('#persona').getAttribute('data-persona');
    // With an incident and no lockdown the resolver returns `engaged`, which is a status and not one of the
    // five names, so the persona slot is empty rather than borrowing a name.
    expect(statusOnly).toBe('');

    // --- now a REAL lockdown, typed through the UI ------------------------------------------------
    const command = page.locator('#command-input');
    await command.click();
    await command.type('lockdown because the desk browser test needs the latch', { delay: 5 });
    await command.press('Enter');

    // --- and now BOTH are shown, in DISTINCT elements ---------------------------------------------
    await expect(page.locator('#persona')).toHaveAttribute('data-persona', 'EDITH', { timeout: 20_000 });
    await expect(page.locator('#persona-status')).toHaveAttribute('data-status', 'ENGAGED');

    // BOTH ARE RENDERED AT ONCE. Each of these elements is `display: none` while its attribute is empty,
    // so visible means the page is really showing that fact and not merely carrying it in the DOM.
    await expect(page.locator('#persona')).toBeVisible();
    await expect(page.locator('#persona-status')).toBeVisible();

    // DISTINCT NODES, each holding its own fact - the thing a single resolver id could not express.
    // Asserted structurally rather than by pixel position: this is a claim about the DOM, not a claim
    // about how the page looks, and a visual claim would be unverified from a headless run.
    const structure = await page.evaluate(() => {
      const persona = document.getElementById('persona');
      const status = document.getElementById('persona-status');
      return {
        same: persona === status,
        nested: persona.contains(status) || status.contains(persona),
        personaText: persona.getAttribute('data-persona'),
        statusText: status.getAttribute('data-status'),
      };
    });
    expect(structure.same).toBe(false);
    expect(structure.nested).toBe(false);
    // Two facts, held at the same time, in separate places.
    expect(structure.personaText).toBe('EDITH');
    expect(structure.statusText).toBe('ENGAGED');

    // The persona slot still holds one of the five, and never the status word.
    const personaText = (await page.locator('#persona .persona-name').textContent()) ?? '';
    expect(personaText.trim()).toBe('EDITH');
    expect(personaText.trim()).not.toBe('ENGAGED');
  } finally {
    await context.close();
  }
});
