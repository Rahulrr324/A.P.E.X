// T-51 Phase 1 + amendment — the real-browser check for CLOUD THINKING on /scene and /desk.
//
// The model states at the two gate sizes (1600x900 desktop, 390x844 mobile):
//   * OFF   — the chip reads CLOUD THINKING: OFF and the deterministic replies are exactly as today;
//   * CLOUD — the one-click chip turns the cloud tier on, a mock transport answers (delayed once so
//             the thinking state after the 150 ms ack is observable), and the reply is labelled
//             inferred with the tier badge [cloud];
//   * FAILING — the cloud transport errors and, with no local tier, the reply honestly says the
//             model is unavailable and the deterministic tier answered (badge [deterministic]);
//   * LOCAL — "local thinking on" enables Tier 1 on its own; its mock answers and the reply badge
//             says [local];
//   * PRIVATE — with BOTH tiers on, "private: ..." routes to the local tier and the cloud transport
//             sees zero additional calls (the invariant, asserted against the mock counters);
//   * OFF again — one click stops every tier.
//
// The mock transports live server-side in the fixture's gateways: no real endpoint, no real key.
// The verdict is the actual browser replies, captured as T51_BROWSER_CAPTURE for the report, with
// the per-tier latency readings from /api/state (labelled simulated — a mock transport says so).
import { test, expect } from '@playwright/test';
import { chromium } from 'playwright';
import { startT44Ui } from './t44-fixtures.mjs';
import { resolveBrowser, noBrowserDiagnostic } from '../../src/ui/browser-binary.js';
import { createGateway } from '../../src/model/gateway.js';

const resolution = resolveBrowser({ platform: process.platform, env: process.env, playwrightPath: chromium.executablePath() });
const VIEWPORTS = [{ name: '1600x900', width: 1600, height: 900 }, { name: '390x844', width: 390, height: 844 }];
const PHRASE = 'open the pod bay doors';
const PROPOSAL = {
  schema: 'apex.intent/1', capabilityId: 'app.status', slots: {},
  rationale: 'the phrase asks what the machine is doing', confidence: 0.9,
};

// ONE fixture with TWO mutable mocks (cloud + local): the states are states of ONE live brain on ONE
// server. Two fixtures meant two servers and two snapshot streams competing on a CI runner, which is
// what pushed the first walk past its timeout.
const mock = {
  cloud: { behavior: 'ok', calls: 0, delayMs: 0 },
  local: { behavior: 'ok', calls: 0, delayMs: 0 },
};
function mockFetch(tier) {
  return async () => {
    const state = mock[tier];
    state.calls += 1;
    if (state.delayMs > 0) await new Promise((r) => setTimeout(r, state.delayMs));
    if (state.behavior === 'failing') return new Response(JSON.stringify({ error: 'no' }), { status: 500 });
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(PROPOSAL) } }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
    }), { status: 200 });
  };
}
function mockGateways() {
  return {
    gateway: createGateway({ url: 'http://127.0.0.1:9', name: 'mock-cloud', provider: 'openai', model: 'mock-1' }, mockFetch('cloud')),
    localGateway: createGateway({ url: 'http://127.0.0.1:9', name: 'mock-local', provider: 'openai', model: 'mock-local-1' }, mockFetch('local')),
  };
}

let fixture; let browser;

test.beforeAll(async () => {
  fixture = await startT44Ui({ withRepo: false, sceneTestMode: true, ...mockGateways() });
  if (resolution.executable) browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
});
test.afterAll(async () => {
  if (browser) await browser.close();
  if (fixture) await fixture.stop();
});

async function chipState(page, surface) {
  const chip = page.locator(surface === 'scene' ? '#scene-cloud' : '#cloud-pill');
  await expect(chip).toBeVisible();
  return (await chip.innerText()).trim();
}

// The desk's Conversation dock slides in OVER the composition by design (the Core must not move), and
// an open dock covers the top-right switches. An owner closes it first - so the walk does too, through
// the product's own Close control, before reaching for the one-click switch.
async function ensureDeskDockClosed(page, surface) {
  if (surface !== 'desk') return;
  const desk = page.locator('#desk');
  if (await desk.getAttribute('data-dock') === 'open') {
    await page.locator('#dock-close').click();
    await expect(desk).toHaveAttribute('data-dock', 'closed', { timeout: 15_000 });
  }
}

// T-52 REVIEW item f: the non-streamed reply text, composed exactly as src/ui/desk.js composes
// finalText (displaySummary + the delta-sample row + ' [tier]'). The reveal must settle to THIS -
// byte-identical - so the T-51 settle-wait stays honest instead of a timing trick.
function nonStreamedText(body) {
  let text = String(body.summary || '(no summary)');
  const result = body.result && typeof body.result === 'object' ? body.result : {};
  const deltaIntent = ['changes.since_baseline', 'changes.since_morning', 'changes.since_last_visit'].indexOf(result.intent) >= 0;
  if (deltaIntent && Array.isArray(result.changes) && result.changes.length) {
    const samples = result.changes.slice(0, 3).map((change) =>
      String(change.summary || 'recorded change') + (change.source ? ' [' + String(change.source) + ']' : ''));
    if (result.changes.length > samples.length) samples.push('+' + (result.changes.length - samples.length) + ' more');
    text += ' \u2014 ' + samples.join(' \u00b7 ');
  }
  const tier = (body.tier === 'local' || body.tier === 'cloud') ? body.tier : 'deterministic';
  return text + ' [' + tier + ']';
}

async function dispatchLine(page, surface, phrase, { expectThinking = false } = {}) {
  const input = page.locator(surface === 'scene' ? '#scene-input' : '#command-input');
  await input.fill(phrase);
  const dispatchResponsePromise = page.waitForResponse((response) =>
    response.url().includes('/api/command/dispatch') && response.request().method() === 'POST');
  await input.press('Enter');
  if (expectThinking) {
    // The latency budget: the ack lands with the key press, and after 150 ms an in-flight reply
    // shows the thinking state. The mock is delayed so the state is observable, not a race.
    const pending = page.locator(surface === 'scene' ? '#scene-reply' : '#dock-pending');
    await expect(pending).toContainText('thinking', { timeout: 5_000 });
  }
  // T-52 REVIEW item f: the response body is the non-streamed reply's source of truth. It used to be
  // discarded here; now it feeds the byte-identity assertion at the end of the desk path.
  const dispatchResponse = await dispatchResponsePromise;
  if (surface === 'scene') {
    const reply = page.locator('#scene-reply');
    await expect.poll(async () => page.locator('#scene-input').inputValue()).toBe('');
    // The scene TYPES its reply character by character (inferred receipts are typed; deterministic
    // refusals are instant). The input clears only after typing starts, so completing the typewriter
    // here is deterministic - and it is the product's own rule that the animation may never be the
    // reason the owner cannot read the answer (the second-Enter path does the same).
    await page.evaluate(() => {
      if (window.__apexScene && typeof window.__apexScene.finishReply === 'function') window.__apexScene.finishReply();
    });
    return (await reply.innerText()).trim();
  }
  const apexTurn = page.locator('#turns .turn[data-who="apex"] .turn-text').last();
  await expect(apexTurn).not.toContainText('pending, not complete', { timeout: 15_000 });
  // T-52 (ledger L-157): model-derived replies are revealed token by token; read the SETTLED text
  // (every reply ends with its tier badge "]"), never the half-revealed interim text.
  // T-52 REVIEW item f: the settle-wait is kept ONLY with this assertion - the final reveal text must
  // be BYTE-IDENTICAL to the non-streamed reply text (nonStreamedText mirrors desk.js exactly).
  await expect.poll(async () => (await apexTurn.innerText()).trim(), { timeout: 10_000 }).toMatch(/\]$/);
  const settled = (await apexTurn.innerText()).trim();
  const body = dispatchResponse.ok() ? await dispatchResponse.json().catch(() => null) : null;
  expect(body, 'the dispatch response body is captured, not discarded').toBeTruthy();
  expect(settled, 'the revealed text is byte-identical to the non-streamed reply text').toBe(nonStreamedText(body));
  return settled;
}

for (const viewport of VIEWPORTS) {
  test(`T51 cloud HUD ${viewport.name}: off / cloud / failing / local / private, on /scene and /desk`, async () => {
    // The same budget the T-32 sweeps take: two surfaces x six states x chip round trips is a heavy
    // walk, and a per-test default would measure the runner's load rather than the product.
    test.setTimeout(240_000);
    test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, extraHTTPHeaders: fixture.headers });
    const captures = { viewport: viewport.name, scene: {}, desk: {} };
    try {
      for (const [surface, route] of [['scene', '/scene'], ['desk', '/desk']]) {
        const page = await context.newPage();
        await page.goto(`${fixture.base}${route}`, { waitUntil: 'domcontentloaded' });
        const chip = page.locator(surface === 'scene' ? '#scene-cloud' : '#cloud-pill');
        // ---- model OFF (the default): the chip says OFF and the deterministic reply is exactly as today ----
        expect(await chipState(page, surface)).toContain('CLOUD THINKING: OFF');
        mock.cloud.behavior = 'ok'; mock.cloud.delayMs = 0;
        const offReply = await dispatchLine(page, surface, PHRASE);
        expect(offReply, `${surface} model-off reply`).toContain('Unsupported command');
        expect(offReply, `${surface} model-off reply must not claim inference`).not.toContain('inferred');
        expect(offReply, `${surface} model-off reply names the deterministic tier`).toContain('[deterministic]');
        captures[surface].modelOff = offReply;
        // ---- cloud tier ON with a delayed mock: thinking state, then a reply labelled inferred [cloud] ----
        await ensureDeskDockClosed(page, surface);
        await chip.click();
        await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('CLOUD THINKING: ON');
        expect(await chipState(page, surface), `${surface} chip names the cloud tier`).toContain('(cloud)');
        mock.cloud.behavior = 'ok'; mock.cloud.delayMs = 400;
        const onReply = await dispatchLine(page, surface, PHRASE, { expectThinking: true });
        mock.cloud.delayMs = 0;
        expect(onReply, `${surface} model-on reply must be labelled inferred`).toContain('inferred');
        expect(onReply, `${surface} model-on reply names the cloud tier`).toContain('[cloud]');
        captures[surface].modelOn = onReply;
        // ---- cloud tier FAILING on the same live brain: an honest deterministic fallback ----
        mock.cloud.behavior = 'failing';
        const failReply = await dispatchLine(page, surface, PHRASE);
        expect(failReply, `${surface} model-failing reply must be honest`).toContain('model is unavailable');
        expect(failReply, `${surface} model-failing reply must not claim completion`).toContain('Nothing was run');
        expect(failReply, `${surface} the deterministic fallback names its tier`).toContain('[deterministic]');
        captures[surface].modelFailing = failReply;
        // ---- one-click off when on: every tier stops ----
        await ensureDeskDockClosed(page, surface);
        await chip.click();
        await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('CLOUD THINKING: OFF');
        captures[surface].oneClickOff = await chipState(page, surface);
        // ---- LOCAL tier on its own: a separate owner switch, its own tier badge ----
        mock.local.behavior = 'ok';
        const localOn = await dispatchLine(page, surface, 'local thinking on');
        await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('ON (local)');
        const localCallsBefore = mock.local.calls;
        const localReply = await dispatchLine(page, surface, PHRASE);
        expect(localReply, `${surface} local reply must be labelled inferred`).toContain('inferred');
        expect(localReply, `${surface} local reply names the local tier`).toContain('[local]');
        expect(mock.local.calls, `${surface} the local transport answered`).toBeGreaterThan(localCallsBefore);
        captures[surface].modelLocal = localReply;
        // ---- PRIVATE with BOTH tiers on: the cloud transport must see zero new calls ----
        await dispatchLine(page, surface, 'cloud thinking on');
        await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('ON (local+cloud)');
        const cloudCallsBefore = mock.cloud.calls;
        const privateReply = await dispatchLine(page, surface, `private: ${PHRASE}`);
        expect(privateReply, `${surface} a private line is answered on the local tier`).toContain('[local]');
        expect(
          mock.cloud.calls,
          `${surface} private content must never reach the cloud tier (calls ${cloudCallsBefore} -> ${mock.cloud.calls})`,
        ).toBe(cloudCallsBefore);
        captures[surface].modelPrivate = privateReply;
        // ---- one-click off again ----
        await ensureDeskDockClosed(page, surface);
        await chip.click();
        await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('CLOUD THINKING: OFF');
        // ---- the per-tier latency readings: measured, and labelled simulated for a mock transport ----
        const cloudState = await page.evaluate(() => fetch('/api/state').then((r) => r.json()).then((b) => b.cloud));
        captures[surface].latency = cloudState && cloudState.tiers ? {
          cloud: cloudState.tiers.cloud.latency,
          local: cloudState.tiers.local.latency,
        } : null;
        if (cloudState && cloudState.tiers) {
          expect(cloudState.tiers.cloud.latency.source, `${surface} mock latency says simulated`).toBe('simulated');
          expect(cloudState.tiers.local.latency.source, `${surface} mock latency says simulated`).toBe('simulated');
          expect(cloudState.tiers.cloud.latency.samples, `${surface} cloud calls were measured`).toBeGreaterThan(0);
          expect(cloudState.tiers.local.latency.samples, `${surface} local calls were measured`).toBeGreaterThan(0);
        }
        await page.close();
      }
      console.log(`T51_BROWSER_CAPTURE ${JSON.stringify(captures)}`);
    } finally {
      await context.close();
    }
  });
}

