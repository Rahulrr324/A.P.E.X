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

function mockGateway(behavior) {
  const calls = [];
  const fetchImpl = async () => {
    calls.push(1);
    if (behavior === 'failing') return new Response(JSON.stringify({ error: 'no' }), { status: 500 });
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(PROPOSAL) } }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
    }), { status: 200 });
  };
  return { gateway: createGateway({ url: 'http://127.0.0.1:9', name: 'mock-model', provider: 'openai', model: 'mock-1' }, fetchImpl), calls };
}

let fixtureOff; let fixtureMock; let fixtureFail; let browser;

test.beforeAll(async () => {
  fixtureOff = await startT44Ui({ withRepo: false });
  const mock = mockGateway('ok');
  fixtureMock = await startT44Ui({ withRepo: false, gateway: mock.gateway });
  const fail = mockGateway('failing');
  fixtureFail = await startT44Ui({ withRepo: false, gateway: fail.gateway });
  if (resolution.executable) browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
});
test.afterAll(async () => {
  if (browser) await browser.close();
  for (const fixture of [fixtureOff, fixtureMock, fixtureFail]) if (fixture) await fixture.stop();
});

async function chipState(page, surface) {
  const chip = page.locator(surface === 'scene' ? '#scene-cloud' : '#cloud-pill');
  await expect(chip).toBeVisible();
  return (await chip.innerText()).trim();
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
    test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, extraHTTPHeaders: fixtureOff.headers });
    const captures = { viewport: viewport.name, scene: {}, desk: {} };
    try {
      for (const [surface, route] of [['scene', '/scene'], ['desk', '/desk']]) {
        // ---- model OFF: the chip says OFF and the deterministic reply is exactly as today ----
        {
          const page = await context.newPage();
          await page.goto(`${fixtureOff.base}${route}`, { waitUntil: 'domcontentloaded' });
          expect(await chipState(page, surface)).toContain('CLOUD THINKING: OFF');
          const reply = await dispatchLine(page, surface, PHRASE);
          expect(reply, `${surface} model-off reply`).toContain('Unsupported command');
          expect(reply, `${surface} model-off reply must not claim inference`).not.toContain('inferred');
          captures[surface].modelOff = reply;
          await page.close();
        }
        // ---- model ON with mock: one-click on, reply labelled inferred, one-click off again ----
        {
          const page = await context.newPage();
          await page.goto(`${fixtureMock.base}${route}`, { waitUntil: 'domcontentloaded' });
          expect(await chipState(page, surface)).toContain('CLOUD THINKING: OFF');
          const chip = page.locator(surface === 'scene' ? '#scene-cloud' : '#cloud-pill');
          await chip.click();
          await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('CLOUD THINKING: ON');
          const reply = await dispatchLine(page, surface, PHRASE);
          expect(reply, `${surface} model-on reply must be labelled inferred`).toContain('inferred');
          captures[surface].modelOn = reply;
          // One-click off when on.
          await chip.click();
          await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('CLOUD THINKING: OFF');
          captures[surface].oneClickOff = await chipState(page, surface);
          await page.close();
        }
        // ---- model FAILING: honest deterministic fallback ----
        {
          const page = await context.newPage();
          await page.goto(`${fixtureFail.base}${route}`, { waitUntil: 'domcontentloaded' });
          const chip = page.locator(surface === 'scene' ? '#scene-cloud' : '#cloud-pill');
          await chip.click();
          await expect.poll(async () => (await chipState(page, surface)), { timeout: 15_000 }).toContain('CLOUD THINKING: ON');
          const reply = await dispatchLine(page, surface, PHRASE);
          expect(reply, `${surface} model-failing reply must be honest`).toContain('model is unavailable');
          expect(reply, `${surface} model-failing reply must not claim completion`).toContain('Nothing was run');
          captures[surface].modelFailing = reply;
          await page.close();
        }
      }
      console.log(`T51_BROWSER_CAPTURE ${JSON.stringify(captures)}`);
    } finally {
      await context.close();
    }
  });
}
