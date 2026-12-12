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

// STAGE A RESIDUAL (item 1): the ENGAGED branch is EXERCISED, not annotated.
//
// The previous version of this file read the live signals and, when the runner happened to have no
// critical incident, recorded "ENGAGED-not-exercised" and passed. The owner's ruling is that "not
// exercised" is no longer acceptable for a critical-incident state, and it is right: an identity whose
// only evidence is a precedence table has never been on a screen.
//
// How the incident is created, and why it is not a fake: the fixture injects a ResourceFabric whose
// MEMORY READING is 98% used (above the shipped 96% critical threshold) and whose CPU is quiet. The
// product then derives `critical` itself, through pressureFromTelemetry(), and the scene derives ENGAGED
// from that. Nothing tells the scene it is in an incident - it reads the machine the way it always does.
// The same file, with the flag off, proves ENGAGED is absent without it.
//
// This suite runs its own server because the incident is a property of the MACHINE the page reads, not
// of the page. Two servers, two truths, one shared browser.
test.describe('A4/item 4: ENGAGED, exercised against an injected critical incident', () => {
  test.describe.configure({ mode: 'serial' });
  let incidentFixture = null;
  let incidentBase = null;

  test.beforeAll(async () => {
    incidentFixture = await startT44Ui({ withRepo: true, withIncident: true });
    incidentBase = incidentFixture.base;
  });
  test.afterAll(async () => {
    if (incidentFixture) await incidentFixture.stop();
  });

  test('ENGAGED renders, locked, red, with its limits shown - because the machine is critical', async ({}, testInfo) => {
    test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    try {
      const page = await context.newPage();
      const url = new URL('/scene', incidentBase);
      url.searchParams.set('token', incidentFixture.token);
      await page.goto(url.href, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.getAttribute('data-boot') === 'done', null, { timeout: 20_000 });

      // The product's own reading, from the product's own route.
      const resolved = await page.evaluate(async () => {
        const response = await fetch('/scene/identity');
        return response.json();
      });
      expect(resolved.signals.incident, 'the fixture must produce a real critical reading').toBe(true);
      expect(resolved.signals.pressureLevel, 'and the level must be critical, not merely non-nominal').toBe('critical');
      expect(resolved.id, 'a critical incident must resolve to ENGAGED').toBe('engaged');
      expect(resolved.drivenBy).toBe('critical-incident');
      expect(resolved.locked, 'a state is not a choice').toBe(true);
      expect(resolved.preview).toBe(false);

      // And the PAGE follows, through its own poll - not because the test set anything.
      await expect.poll(async () => page.evaluate(() => ({
        persona: document.querySelector('#scene-mode')?.textContent ?? null,
        identity: document.querySelector('#scene-mode')?.getAttribute('data-identity') ?? null,
        accent: document.documentElement.getAttribute('data-accent'),
        locked: document.documentElement.getAttribute('data-identity-locked'),
        drivenBy: document.documentElement.getAttribute('data-identity-driven-by'),
        disabled: document.querySelector('#scene-identity')?.disabled === true,
        preview: document.querySelector('#scene-preview-tag')?.hidden === false,
      })), { timeout: 20_000 }).toMatchObject({
        persona: 'ENGAGED', identity: 'engaged', accent: 'red', locked: 'true',
        drivenBy: 'critical-incident', disabled: true, preview: false,
      });

      // THE LIMITS ARE SHOWN. A state that takes the screen without saying why is a mood, not a reading.
      const tag = await page.evaluate(() => {
        const node = document.querySelector('#scene-state-tag');
        return { hidden: node?.hidden === true, text: (node?.textContent ?? '').trim(),
          drivenBy: node?.getAttribute('data-driven-by') };
      });
      expect(tag.hidden, 'the state tag must be visible during an incident').toBe(false);
      expect(tag.drivenBy).toBe('critical-incident');
      expect(tag.text, 'the tag must say WHAT is happening').toContain('critical incident is in progress');
      expect(tag.text, 'and WHICH reading caused it, not just that it happened').toMatch(/critical/);
      expect(tag.text.length).toBeGreaterThan(20);

      // The state tag must not break the header it lives in.
      const header = await page.evaluate(() => {
        const rect = document.querySelector('#scene-header')?.getBoundingClientRect();
        return { height: rect?.height ?? 0, overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      expect(header.height).toBeLessThanOrEqual(48.5);
      expect(header.overflowX, 'a long tag must not introduce horizontal overflow').toBeLessThanOrEqual(0);

      testInfo.attach('engaged-state', {
        body: JSON.stringify({ resolved: { id: resolved.id, pressure: resolved.signals.pressureLevel, reason: resolved.signals.incidentReason }, tag: tag.text, header }),
        contentType: 'application/json',
      });
    } finally {
      await context.close();
    }
  });

  test('ENGAGED is absent when the machine is NOT critical - the same build, one flag apart', async ({}, testInfo) => {
    // This is the control. Without it, the test above would pass on a build that showed ENGAGED always.
    const { context, page } = await scenePage(testInfo);
    try {
      await openScene(page);
      const resolved = await page.evaluate(async () => (await (await fetch('/scene/identity')).json()));
      expect(resolved.signals.incident, 'the default fixture must NOT be critical').toBe(false);
      expect(resolved.id).not.toBe('engaged');
      const tag = await page.evaluate(() => {
        const node = document.querySelector('#scene-state-tag');
        return { hidden: node?.hidden === true, text: (node?.textContent ?? '').trim() };
      });
      expect(tag.hidden, 'no state, no tag: an empty tag would be a claim').toBe(true);
      expect(tag.text).toBe('');
    } finally {
      await context.close();
    }
  });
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

// ===============================================================================================
// /scene CONSUMES THE SHARED PERSONA/STATUS RESULT (2026-12-12).
//
// The resolver returns two fields: `id` (who owns the persona slot) and `statusMode` (what is also
// true). /desk consumed both from the start of this change; /scene did not, so during a lockdown WITH a
// real critical incident the scene could show EDITH and had nowhere to say ENGAGED.
//
// The chip is a NEW, separate element (#scene-persona-status) rather than the existing
// #scene-state-tag, because that tag is reserved to state-driven identities and its documented contract
// is "no state, no claim" - and during a lockdown the identity is `overwatch`, a presentation posture
// with stateDriven:false. Reusing it would have broken a gate to make a test pass.
//
// WHAT IS REAL HERE: the incident is the same injected ResourceFabric reading 98% memory that the
// ENGAGED tests above use (the PRODUCT derives critical from the numbers); the lockdown is engaged by
// TYPING THE COMMAND into the scene's own command line, so the ECP latch is really set. Nothing tells
// the page it is in an incident, and nothing sets statusMode by hand.
//
// FOUR CASES ARE PROVEN, and the last two are the controls that make the first two mean anything:
//   1. a plain machine          -> no ENGAGED anywhere, chip hidden (no status invented)
//   2. lockdown ALONE           -> EDITH, and NO ENGAGED (a latch is not an incident)
//   3. incident ALONE           -> ENGAGED, with the existing persona semantics UNCHANGED
//   4. lockdown + incident      -> the lockdown identity PRESERVED, ENGAGED shown SEPARATELY
// ===============================================================================================
test.describe('/scene: the shared persona/status pair', () => {
  test.describe.configure({ mode: 'serial' });

  /** Start a page on a named fixture and wait for the scene to finish booting. */
  async function openOn(f, base, testInfo) {
    test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await context.newPage();
    const url = new URL('/scene', base);
    url.searchParams.set('token', f.token);
    await page.goto(url.href, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-boot') === 'done', null, { timeout: 20_000 });
    return { context, page };
  }

  /** The chip and the persona slot, read straight from the live DOM. */
  const readSlots = (page) => page.evaluate(() => ({
    persona: (document.querySelector('#scene-mode')?.textContent ?? '').trim(),
    identity: document.querySelector('#scene-mode')?.getAttribute('data-identity') ?? null,
    statusText: (document.querySelector('#scene-persona-status')?.textContent ?? '').trim(),
    statusAttr: document.querySelector('#scene-persona-status')?.getAttribute('data-status') ?? null,
    statusHidden: document.querySelector('#scene-persona-status')?.hidden !== false,
    // The reserved tag must stay reserved: it is only ever shown for a state-driven identity.
    stateTagHidden: document.querySelector('#scene-state-tag')?.hidden !== false,
  }));

  /** Engage a REAL lockdown through the scene's own command line, not the API. */
  async function typeLockdown(page) {
    const input = page.locator('#scene-input');
    await input.click();
    await input.type('lockdown because the scene status test needs the latch', { delay: 5 });
    await input.press('Enter');
  }

  test('with no incident and no lockdown, nothing claims ENGAGED', async ({}, testInfo) => {
    // The control for every test below: without it, a build that showed ENGAGED always would pass.
    const { context, page } = await openOn(fixture, baseUrl, testInfo);
    try {
      const resolved = await page.evaluate(async () => (await (await fetch('/scene/identity')).json()));
      expect(resolved.signals.incident, 'the shared fixture must NOT be critical').toBe(false);
      expect(resolved.statusMode, 'the resolver reports no second fact').toBeNull();

      const slots = await readSlots(page);
      expect(slots.statusText, 'no status means NO status word on screen').toBe('');
      expect(slots.statusHidden, 'and the chip is hidden rather than blank-and-visible').toBe(true);
      expect(slots.persona).not.toBe('ENGAGED');
      expect(slots.stateTagHidden, 'no state, no tag - the reserved tag stays hidden').toBe(true);
    } finally {
      await context.close();
    }
  });

  test('a lockdown ALONE shows EDITH and does NOT invent ENGAGED', async ({}, testInfo) => {
    // The distinction that matters: the latch is a presentation posture, not an incident. A page that
    // showed ENGAGED here would be reporting a critical incident that does not exist.
    const { context, page } = await openOn(fixture, baseUrl, testInfo);
    try {
      await typeLockdown(page);

      await expect.poll(async () => (await readSlots(page)).identity, { timeout: 20_000 }).toBe('overwatch');
      const slots = await readSlots(page);
      expect(slots.persona, 'the lockdown posture owns the persona slot').toBe('EDITH');
      expect(slots.statusText, 'a lockdown is NOT an incident: no ENGAGED').toBe('');
      expect(slots.statusHidden, 'and the chip stays hidden').toBe(true);

      const resolved = await page.evaluate(async () => (await (await fetch('/scene/identity')).json()));
      expect(resolved.id).toBe('overwatch');
      expect(resolved.statusMode, 'the resolver agrees: lockdown alone yields no status').toBeNull();
      expect(resolved.signals.incident).toBe(false);
    } finally {
      await context.close();
    }
  });

  test('an incident ALONE reports ENGAGED with the existing identity semantics unchanged', async ({}, testInfo) => {
    // The incident fixture is its own server: an incident is a property of the MACHINE the page reads.
    const f = await startT44Ui({ withRepo: true, withIncident: true });
    try {
      const { context, page } = await openOn(f, f.base, testInfo);
      try {
        await expect.poll(async () => (await readSlots(page)).statusAttr, { timeout: 20_000 }).toBe('ENGAGED');
        const slots = await readSlots(page);

        // THE EXISTING BEHAVIOUR IS UNCHANGED: with an incident alone the persona slot still reads the
        // state-driven identity ENGAGED. This pass deliberately did NOT move it - the owner kept it.
        expect(slots.persona, 'incident alone still puts ENGAGED in the persona slot').toBe('ENGAGED');
        expect(slots.identity).toBe('engaged');

        // And the separate chip agrees, in its own element.
        expect(slots.statusText).toBe('ENGAGED');
        expect(slots.statusHidden).toBe(false);

        // The reserved state tag still does its own job for this state-driven identity.
        expect(slots.stateTagHidden, 'ENGAGED is state-driven, so its tag still shows').toBe(false);

        const resolved = await page.evaluate(async () => (await (await fetch('/scene/identity')).json()));
        expect(resolved.id).toBe('engaged');
        expect(resolved.statusMode).toBe('ENGAGED');
      } finally {
        await context.close();
      }
    } finally {
      await f.stop();
    }
  });

  test('lockdown PLUS a real incident keeps the lockdown identity and shows ENGAGED separately', async ({}, testInfo) => {
    // THE CASE THE WHOLE CHANGE EXISTS FOR. Before the resolver returned a second field, this state was
    // unrepresentable: lockdown outranked the incident and returned a single id, so "EDITH and ENGAGED"
    // could not be said at once by any surface.
    const f = await startT44Ui({ withRepo: true, withIncident: true });
    try {
      const { context, page } = await openOn(f, f.base, testInfo);
      try {
        // The incident is real before anything else happens.
        await expect.poll(async () => (await readSlots(page)).statusAttr, { timeout: 20_000 }).toBe('ENGAGED');

        // Now a real lockdown, typed through the scene's own command line.
        await typeLockdown(page);
        await expect.poll(async () => (await readSlots(page)).identity, { timeout: 20_000 }).toBe('overwatch');

        const slots = await readSlots(page);
        // 1. THE LOCKDOWN IDENTITY IS PRESERVED, not replaced by ENGAGED.
        expect(slots.persona, 'the lockdown posture keeps the persona slot').toBe('EDITH');
        // 2. AND THE INCIDENT IS STILL REPORTED, in its own element.
        expect(slots.statusText, 'the separate chip says ENGAGED').toBe('ENGAGED');
        expect(slots.statusHidden).toBe(false);

        // 3. SEPARATELY means separately: two distinct, non-nested nodes, each holding its own fact.
        const structure = await page.evaluate(() => {
          const persona = document.querySelector('#scene-mode');
          const status = document.querySelector('#scene-persona-status');
          return {
            same: persona === status,
            nested: persona.contains(status) || status.contains(persona),
            personaText: (persona.textContent ?? '').trim(),
            statusText: (status.textContent ?? '').trim(),
          };
        });
        expect(structure.same, 'the status is not the persona node read twice').toBe(false);
        expect(structure.nested, 'neither is inside the other').toBe(false);
        expect(structure.personaText).toBe('EDITH');
        expect(structure.statusText).toBe('ENGAGED');
        // The persona slot never holds the status word.
        expect(slots.persona).not.toBe('ENGAGED');

        // 4. The reserved state tag is NOT what carries this - it belongs to state-driven identities.
        expect(slots.stateTagHidden, 'the lockdown tag contract is untouched: no state, no claim').toBe(true);

        // 5. The header still fits: a seventh badge must not push a 48px nowrap row out of its box.
        const header = await page.evaluate(() => ({
          height: document.querySelector('#scene-header')?.getBoundingClientRect().height ?? 0,
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }));
        expect(header.height, 'the header stays 48px with the chip shown').toBeLessThanOrEqual(48.5);
        expect(header.overflowX, 'and the chip introduces no horizontal overflow').toBeLessThanOrEqual(0);

        // 6. The resolver's own account of this state, read from the product's route.
        const resolved = await page.evaluate(async () => (await (await fetch('/scene/identity')).json()));
        expect(resolved.id).toBe('overwatch');
        expect(resolved.drivenBy).toBe('lockdown');
        expect(resolved.statusMode).toBe('ENGAGED');
        expect(resolved.signals.incident).toBe(true);
      } finally {
        await context.close();
      }
    } finally {
      await f.stop();
    }
  });
});
