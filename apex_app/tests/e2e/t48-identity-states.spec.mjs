// STAGE A TIGHTENING, item 4 (2026-12-01): the identity STATES in a real browser.
//
// WHY THIS FILE EXISTS
//
// The A4 gates were unit and static tests: precedence tables, fingerprint keys, and assertions on the
// served CSS and client text. They prove the RULES. They do not prove that a page, when a standing order
// actually runs, puts ULTRON on the screen - and that is the charter's requirement. A static fingerprint
// is not a state-driven identity.
//
// WHAT IS DRIVEN, AND HOW
//
// The conditions are read from the RUNNING app, never from a query parameter - the route ignores any
// attempt to set them, because an identity that appears when asked for is a decoration. So this spec
// creates the real conditions:
//
//   ULTRON   a standing order exists, is enabled, is runnable, and has run at least once. The fixture
//            creates one and triggers it through the product's own route, so `runCount` is real.
//
//   ENGAGED  the shipped ResourceFabric reports pressure at `critical`, or the Sentinel raises a
//            critical advisory. Neither can be forced from the browser, so this spec asserts the STATE
//            MACHINE against the live reading and says plainly when the condition was absent. It does
//            NOT fabricate an incident - a fabricated one would be the same class of lie as a
//            screenshot of a fake number.
//
//   PREVIEW  a manual selection through the real selector, then the tag is read from the DOM.
//
// Everything below runs against `bin/apex-serve.js` with a temporary data directory. No mocks.
import { test, expect } from '@playwright/test';
import { chromium } from 'playwright';
import { startT44Ui, T44_ORDER_TITLE } from './t44-fixtures.mjs';
import { resolveBrowser, noBrowserDiagnostic, BROWSER_BINARY_SCHEMA } from '../../src/ui/browser-binary.js';

// THE BROWSER IS THE SYSTEM'S, NOT PLAYWRIGHT'S.
//
// The first version of this file used the default Playwright fixture, and every one of its four tests
// failed in 1-2 ms with `browserType.launch: Executable doesn't exist at .../chrome-headless-shell`.
// That is the same one-line error I could reproduce locally, and it is why CI reported four failures
// with no assertion text: the tests never reached an assertion. Every other browser spec in this repo
// resolves a system Edge/Chrome through src/ui/browser-binary.js, because the runner has the browser
// installed and the Playwright download is not available in this environment. This spec now does the
// same, and states the binary it used.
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

let fixture = null;
let baseUrl = null;
let browser = null;

test.beforeAll(async () => {
  fixture = await startT44Ui({ withRepo: true });
  baseUrl = fixture.base;
  if (resolution.executable) {
    browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
  }
});

test.afterAll(async () => {
  if (browser) await browser.close();
  if (fixture) await fixture.stop();
});

/** One authorised page per test, on the shared system browser. */
async function scenePage(testInfo) {
  test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  testInfo.attach('browser', { body: JSON.stringify({ binary: resolution.browser?.label ?? null, path: resolution.executable }), contentType: 'application/json' });
  return { context, page: await context.newPage() };
}

/** Open the scene, authorised, with the boot sequence already settled. */
async function openScene(page) {
  const url = new URL('/scene', baseUrl);
  url.searchParams.set('token', fixture.token);
  await page.goto(url.href, { waitUntil: 'load' });
  // Wait for the BOOT to finish before reading the identity: the overlay covers the scene and a held
  // boot leaves it up on purpose, so measuring before it settles would read the boot screen.
  await page.waitForFunction(() => document.documentElement.getAttribute('data-boot') === 'done', null, { timeout: 20_000 });
  // The identity route is fetched on load; give the first resolution a chance to land.
  await page.waitForFunction(() => document.querySelector('#scene-mode')?.getAttribute('data-identity') !== null, null, { timeout: 10_000 });
}

test('A4/item 4: with no routine and no incident, neither ULTRON nor ENGAGED is on screen', async ({}, testInfo) => {
  const { context, page } = await scenePage(testInfo);
  try {
  await openScene(page);
  const before = await page.evaluate(() => ({
    id: document.querySelector('#scene-mode')?.getAttribute('data-identity') ?? null,
    persona: document.querySelector('#scene-mode')?.textContent ?? null,
    preview: document.querySelector('#scene-preview-tag')?.hidden === false,
    locked: document.documentElement.getAttribute('data-identity-locked'),
  }));
  expect(before.id, 'the default identity is not a state-driven one').not.toBe('ultron');
  expect(before.id).not.toBe('engaged');
  expect(before.preview, 'the default identity is not a preview of a manual choice').toBe(false);
  expect(before.locked, 'nothing is locking the selector yet').not.toBe('true');
  // The signals the page read, so a failure names the condition rather than the symptom.
  const signals = await page.evaluate(async () => {
    const response = await fetch('/scene/identity', { headers: { accept: 'application/json' } });
    return response.ok ? (await response.json()).signals : { error: response.status };
  });
  expect(signals.standingOrderRunning, `no routine should be running yet: ${JSON.stringify(signals)}`).toBe(false);
  } finally {
    await context.close();
  }
});

test('A4/item 4: ULTRON appears while a standing-order routine is running, and only then', async ({}, testInfo) => {
  const { context, page } = await scenePage(testInfo);
  try {
  await openScene(page);

  // Create a real order. `system.inspect_processes` is a read-only local capability the T-44 fixture
  // already relies on, so this is the product's own path, not a shortcut.
  //
  // The trigger must be one of workspace_dirty / load_pressure / storage_pressure / drift_detected /
  // session_start / manual_invoke. My first draft used `mission.completed`, which the API refused with
  // 400 STANDING_ORDER_INVALID_TRIGGER - so all four of these tests failed on a bad payload rather than
  // on the identity. That is why this line now names the allowed set.
  const created = await fixture.post('/api/standing-orders', {
    title: T44_ORDER_TITLE,
    eventType: 'workspace_dirty',
    capabilityId: 'system.inspect_processes',
    input: {},
    autonomyTier: 'L3',
  });
  expect(created.status, `the order must be created: ${JSON.stringify(created.body)}`).toBeLessThan(300);
  // The create route answers with the ORDER ITSELF, not an envelope: `{ schema, orderId, trigger, ... }`.
  // I guessed `order.id` and this line produced `undefined`, which failed here and only here - the other
  // three tests never needed the id. Read from the body that was measured, not from the shape I expected.
  const orderId = created.body?.orderId ?? created.body?.order?.orderId ?? null;
  expect(orderId, `the created order must have an id: ${JSON.stringify(created.body).slice(0, 200)}`).toBeTruthy();
  expect(orderId).toMatch(/^so_/);

  // Before it runs, it is a CONFIGURATION: enabled but never fired. ULTRON must NOT appear, because
  // "would fire" is not "is running". This is the distinction the signals function encodes.
  const beforeRun = await page.evaluate(async () => {
    const response = await fetch('/scene/identity');
    const body = await response.json();
    return { id: body.id, running: body.signals?.standingOrderRunning, runCount: body.signals?.standingOrderCount };
  });
  expect(beforeRun.running, 'an order that has never run is not a running routine').toBe(false);
  expect(beforeRun.id).not.toBe('ultron');

  // Now run it through the product's own route. The route is `/invoke` - the deck's "Invoke Now"
  // button posts to it - and I first wrote `/run` here, which does not exist. A test that posts to a
  // route nobody implements gets a 404 and would have looked like a product failure.
  const invoked = await fixture.post(`/api/standing-orders/${encodeURIComponent(orderId)}/invoke`, {});
  expect([200, 201, 202], `the order must accept a run: ${JSON.stringify(invoked.body)}`).toContain(invoked.status);

  // The page polls the identity route; wait for it to show ULTRON rather than sleeping a fixed time.
  await expect
    .poll(async () => page.evaluate(async () => {
      const response = await fetch('/scene/identity');
      const body = await response.json();
      return { id: body.id, drivenBy: body.drivenBy, running: body.signals?.standingOrderRunning };
    }), { timeout: 20_000 })
    .toMatchObject({ id: 'ultron', drivenBy: 'standing-order-running', running: true });

  // And the DOM follows: the badge says ULTRON, the accent is ultron's, and the selector is locked.
  await expect.poll(async () => page.evaluate(async () => {
    // Nudge the page through its own refresh path so the assertion is about the page, not about a
    // fetch the test made.
    await window.__apexScene.refreshIdentity?.();
    return {
      persona: document.querySelector('#scene-mode')?.textContent ?? null,
      id: document.querySelector('#scene-mode')?.getAttribute('data-identity') ?? null,
      accent: document.documentElement.getAttribute('data-accent'),
      disabled: document.querySelector('#scene-identity')?.disabled === true,
      preview: document.querySelector('#scene-preview-tag')?.hidden === false,
    };
  }), { timeout: 20_000 }).toMatchObject({ persona: 'ULTRON', id: 'ultron', accent: 'ultron', disabled: true, preview: false });

  // Pause the order: the routine stops running, so ULTRON must go away.
  const paused = await fixture.post(`/api/standing-orders/${encodeURIComponent(orderId)}/toggle`, {});
  expect([200, 201, 202], `the order must toggle: ${JSON.stringify(paused.body)}`).toContain(paused.status);
  await expect.poll(async () => page.evaluate(async () => {
    const response = await fetch('/scene/identity');
    return (await response.json()).id;
  }), { timeout: 20_000 }).not.toBe('ultron');
  } finally {
    await context.close();
  }
});

test('A4/item 4: ENGAGED is incident-driven, and the live reading decides', async ({}, testInfo) => {
  const { context, page } = await scenePage(testInfo);
  try {
  await openScene(page);

  // Read the SAME signals the page reads. If the machine is not in a critical condition, this spec
  // must say so rather than manufacture one - the identity may only appear for a real incident.
  const live = await page.evaluate(async () => {
    const response = await fetch('/scene/identity');
    const body = await response.json();
    return { id: body.id, signals: body.signals };
  });

  if (live.signals?.incident === true) {
    // The machine IS in a critical condition. Then ENGAGED must be showing, locked, and not a preview.
    expect(live.id, 'an incident must show ENGAGED').toBe('engaged');
    await expect.poll(async () => page.evaluate(() => document.querySelector('#scene-mode')?.textContent ?? null))
      .toBe('ENGAGED');
    const state = await page.evaluate(() => ({
      accent: document.documentElement.getAttribute('data-accent'),
      disabled: document.querySelector('#scene-identity')?.disabled === true,
    }));
    expect(state.accent).toBe('red');
    expect(state.disabled).toBe(true);
  } else {
    // No incident. ENGAGED must NOT appear, and the reason must be stated rather than assumed.
    expect(live.id, 'ENGAGED may not appear without an incident').not.toBe('engaged');
    test.info().annotations.push({
      type: 'ENGAGED-not-exercised',
      description: `No critical incident on this machine (pressure ${live.signals?.pressureLevel}, `
        + `${live.signals?.criticalAdvisories ?? 0} critical advisories). The ENGAGED branch was NOT exercised `
        + 'against a live incident; only its precedence is asserted by the unit gate. This is reported, not hidden.',
    });
  }
  } finally {
    await context.close();
  }
});

test('A4/item 4: a manual selection shows the PREVIEW tag, and a state cannot be selected', async ({}, testInfo) => {
  const { context, page } = await scenePage(testInfo);
  try {
  await openScene(page);

  // The selector offers only selectable personas - never a state.
  const options = await page.evaluate(() => Array.from(document.querySelectorAll('#scene-identity option')).map((o) => o.value));
  expect(options).not.toContain('ultron');
  expect(options).not.toContain('engaged');

  // Choose a real persona. The tag must appear, and the state must be PREVIEW.
  await page.selectOption('#scene-identity', 'tactical');
  await expect.poll(async () => page.evaluate(() => document.querySelector('#scene-preview-tag')?.hidden === false))
    .toBe(true);
  const applied = await page.evaluate(() => ({
    persona: document.querySelector('#scene-mode')?.textContent ?? null,
    preview: document.querySelector('#scene-preview-tag')?.hidden === false,
    previewText: document.querySelector('#scene-preview-tag')?.textContent ?? null,
    source: document.documentElement.getAttribute('data-identity-source'),
  }));
  expect(applied.persona).toBe('FRIDAY');
  expect(applied.preview, 'a manual selection is always PREVIEW').toBe(true);
  expect(applied.previewText).toBe('PREVIEW');
  expect(applied.source).toMatch(/preview of a manual selection/);

  // Returning to auto clears the tag: the default identity is not a preview of anything.
  await page.selectOption('#scene-identity', '');
  await expect.poll(async () => page.evaluate(() => document.querySelector('#scene-preview-tag')?.hidden === true))
    .toBe(true);

  // And a state-driven id smuggled straight into the route is refused, not granted.
  const smuggled = await page.evaluate(async () => {
    const response = await fetch('/scene/identity?selected=ultron');
    return response.json();
  });
  expect(smuggled.id).not.toBe('ultron');
  expect(smuggled.reason).toMatch(/a state, not a selectable identity/);
  } finally {
    await context.close();
  }
});
