// T-51 Phase 1 — the real-browser check for CLOUD THINKING on /scene and the provisional /desk.
//
// Three model states at the two gate sizes (1600x900 desktop, 390x844 mobile):
//   * OFF  — the chip reads CLOUD THINKING: OFF and the deterministic replies are exactly as today;
//   * ON   — the one-click chip turns it on, a mock transport answers, and the reply is labelled inferred;
//   * FAILING — the transport errors and the reply honestly says the model is unavailable.
//
// The mock transport lives server-side in the fixture's gateway: no real endpoint, no real key.
// The verdict is the actual browser replies, captured as T51_BROWSER_CAPTURE for the report.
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

// ONE fixture with a mutable mock: the three model states (off / on with a mock / failing) are three
// states of ONE live brain on ONE server. Three fixtures meant three servers and three snapshot
// streams competing on a CI runner, which is what pushed the walk past its first timeout.
const mock = { behavior: 'ok', calls: 0 };
function mockGateway() {
  const fetchImpl = async () => {
    mock.calls += 1;
    if (mock.behavior === 'failing') return new Response(JSON.stringify({ error: 'no' }), { status: 500 });
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(PROPOSAL) } }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
    }), { status: 200 });
  };
  return createGateway({ url: 'http://127.0.0.1:9', name: 'mock-model', provider: 'openai', model: 'mock-1' }, fetchImpl);
}

let fixture; let browser;

test.beforeAll(async () => {
  fixture = await startT44Ui({ withRepo: false, gateway: mockGateway() });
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

async function dispatchLine(page, surface, phrase) {
  const input = page.locator(surface === 'scene' ? '#scene-input' : '#command-input');
  await input.fill(phrase);
  const dispatchResponsePromise = page.waitForResponse((response) =>
    response.url().includes('/api/command/dispatch') && response.request().method() === 'POST');
  await input.press('Enter');
  await dispatchResponsePromise;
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
  return (await apexTurn.innerText()).trim();
}

for (const viewport of VIEWPORTS) {
  test(`T51 cloud HUD ${viewport.name}: model off / on with mock / failing, on /scene and /desk`, async () => {
    // The same budget the T-32 sweeps take: two surfaces x three states x two chip round trips is a
    // heavy walk, and a per-test default would measure the runner's load rather than the product.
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
        mock.behavior = 'ok';
        const offReply = await dispatchLine(page, surface, PHRASE);
        expect(offReply, `${surface} model-off reply`).toContain('Unsupported command');
        expect(offReply, `${surface} model-off reply must not claim inference`).not.toContain('inferred');
        captures[surface].modelOff = offReply;
        // ---- model ON with a mock: one click, the reply is labelled inferred ----
        await ensureDeskDockClosed(page, surface);
        await chip.click();
        await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('CLOUD THINKING: ON');
        mock.behavior = 'ok';
        const onReply = await dispatchLine(page, surface, PHRASE);
        expect(onReply, `${surface} model-on reply must be labelled inferred`).toContain('inferred');
        captures[surface].modelOn = onReply;
        // ---- model FAILING on the same live brain: an honest deterministic fallback ----
        mock.behavior = 'failing';
        const failReply = await dispatchLine(page, surface, PHRASE);
        expect(failReply, `${surface} model-failing reply must be honest`).toContain('model is unavailable');
        expect(failReply, `${surface} model-failing reply must not claim completion`).toContain('Nothing was run');
        captures[surface].modelFailing = failReply;
        // ---- one-click off when on ----
        await ensureDeskDockClosed(page, surface);
        await chip.click();
        await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('CLOUD THINKING: OFF');
        captures[surface].oneClickOff = await chipState(page, surface);
        await page.close();
      }
      console.log(`T51_BROWSER_CAPTURE ${JSON.stringify(captures)}`);
    } finally {
      await context.close();
    }
  });
}
