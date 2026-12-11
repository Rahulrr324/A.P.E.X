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

test.beforeAll(async () => {
  fixture = await startT44Ui({ withRepo: false });
  baseUrl = fixture.base;
  if (resolution.executable) {
    browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
  }
});

test.afterAll(async () => {
  if (browser) await browser.close();
  if (fixture) await fixture.stop();
});

async function openDesk(testInfo) {
  test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
  const context = await browser.newContext({ viewport: VIEWPORT });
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
