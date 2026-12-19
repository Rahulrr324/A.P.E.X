// T-52 — the real-browser check for the response style and the enable UX, on /scene and /desk at
// the two gate sizes (1600x900 desktop, 390x844 mobile).
//
// What is under test, against a live server with mock transports (no real endpoint, no real key):
//   * the LOCAL indicator is visible and honest on both surfaces (ON when the local tier is on,
//     OFF when it is off, 'unavailable' never guessed);
//   * the request's stage pipeline (ack -> plan -> approve if needed -> act -> verify -> summary)
//     is shown beside the reply on both surfaces, and rides the dispatch response as `stages`;
//   * a model-derived reply is revealed TOKEN BY TOKEN in the desk's transcript (data-stream
//     attribute present while revealing, final text equal to the full reply) and the response
//     carries the chunk list in `replyStream` labelled by its source;
//   * the one-click-off stops EVERY tier through the ECP (the chip posts the owner line).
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

const mock = { cloud: { calls: 0 }, local: { calls: 0 } };
function mockFetch(tier) {
  return async () => {
    mock[tier].calls += 1;
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(PROPOSAL) } }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
    }), { status: 200 });
  };
}

let fixture; let browser;

test.beforeAll(async () => {
  fixture = await startT44Ui({
    withRepo: false,
    gateway: createGateway({ url: 'http://127.0.0.1:9', name: 'mock-cloud', provider: 'openai', model: 'mock-1' }, mockFetch('cloud')),
    localGateway: createGateway({ url: 'http://127.0.0.1:9', name: 'mock-local', provider: 'openai', model: 'mock-local-1' }, mockFetch('local')),
  });
  if (resolution.executable) browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
});
test.afterAll(async () => {
  if (browser) await browser.close();
  if (fixture) await fixture.stop();
});

for (const viewport of VIEWPORTS) {
  test(`T52 ${viewport.name}: stages, the LOCAL indicator and a token-by-token model reply on both surfaces`, async () => {
    test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
    test.setTimeout(240_000);
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, extraHTTPHeaders: fixture.headers });
    const capture = { viewport: viewport.name, scene: {}, desk: {} };
    try {
      // ---- /scene ----
      const scene = await context.newPage();
      await scene.goto(`${fixture.base}/scene`, { waitUntil: 'domcontentloaded' });
      // LOCAL indicator: honest OFF before anything is enabled.
      const localIndicator = scene.locator('#scene-local');
      await expect(localIndicator).toBeVisible();
      await expect(localIndicator).toHaveText('LOCAL: OFF');
      // Enable the LOCAL tier through the owner line (the ECP action local.enable).
      await scene.fill('#scene-input', 'local thinking on', { timeout: 15_000 });
      await scene.press('#scene-input', 'Enter', { timeout: 15_000 });
      await expect(scene.locator('#scene-input')).toBeEnabled({ timeout: 15_000 });
      await expect(localIndicator).toHaveText('LOCAL: ON', { timeout: 15_000 });
      // The stage pipeline is shown with the deterministic reply.
      await expect(scene.locator('#scene-input')).toBeEnabled({ timeout: 15_000 });
      await scene.fill('#scene-input', 'whats my cpu doing', { timeout: 15_000 });
      const sceneResponsePromise = scene.waitForResponse((r) => r.url().includes('/api/command/dispatch') && r.request().method() === 'POST', { timeout: 30_000 });
      await scene.press('#scene-input', 'Enter', { timeout: 15_000 });
      const sceneBody = await (await sceneResponsePromise).json();
      expect(Array.isArray(sceneBody.stages)).toBe(true);
      expect(sceneBody.stages.map((s) => s.stage)).toEqual(['ack', 'plan', 'approve', 'act', 'verify', 'summary']);
      const sceneStages = scene.locator('#scene-stages');
      await expect(sceneStages).toBeVisible();
      await expect(sceneStages).toContainText('summary: done', { timeout: 15_000 });
      capture.scene.stages = (await sceneStages.innerText()).trim();
      capture.scene.local = (await localIndicator.innerText()).trim();

      // ---- /desk ----
      const desk = await context.newPage();
      await desk.goto(`${fixture.base}/desk`, { waitUntil: 'domcontentloaded' });
      const deskLocal = desk.locator('#local-pill');
      await expect(deskLocal).toBeVisible();
      await expect(deskLocal).toHaveText('LOCAL: ON', { timeout: 15_000 });
      // A MODEL reply arrives token by token: the mock brain answers the unmatched phrase, the
      // turn text reveals from the response's reply stream and settles at the full reply.
      await expect(desk.locator('#command-input')).toBeEnabled({ timeout: 15_000 });
      await desk.fill('#command-input', PHRASE, { timeout: 15_000 });
      const deskResponsePromise = desk.waitForResponse((r) => r.url().includes('/api/command/dispatch') && r.request().method() === 'POST', { timeout: 30_000 });
      await desk.press('#command-input', 'Enter', { timeout: 15_000 });
      const deskBody = await (await deskResponsePromise).json();
      expect(deskBody.replyStream).toBeTruthy();
      expect(deskBody.replyStream.chunks.length).toBeGreaterThan(1);
      expect(['composed', 'simulated', 'real-run', 'mixed']).toContain(deskBody.replyStream.mode);
      const apexTurn = desk.locator('#turns .turn[data-who="apex"] .turn-text').last();
      // The turn carries its stream label while it reveals, then settles at the full reply text.
      await expect(apexTurn).toHaveAttribute('data-stream', deskBody.replyStream.mode, { timeout: 15_000 });
      await expect(apexTurn).toContainText('[local]', { timeout: 30_000 });
      await expect(apexTurn).toContainText('inferred', { timeout: 30_000 });
      capture.desk.reply = (await apexTurn.innerText()).trim();
      // The desk's stage line is on the same turn.
      const deskStages = desk.locator('#turns .turn[data-who="apex"] .turn-stages').last();
      await expect(deskStages).toContainText('summary: done', { timeout: 15_000 });
      capture.desk.stages = (await deskStages.innerText()).trim();
      capture.desk.stream = { mode: deskBody.replyStream.mode, chunks: deskBody.replyStream.chunks.length };

      // ---- one-click-off stops EVERY tier through the ECP ----
      // The Conversation dock slides in OVER the top-right switches by design; the owner closes it
      // first (the T-51 walk's own rule), so the walk does too through the product's Close control.
      const dockClose = desk.locator('#dock-close');
      if (await dockClose.isVisible().catch(() => false)) {
        await dockClose.click({ timeout: 15_000 });
      }
      const cloudChip = desk.locator('#cloud-pill');
      await expect(cloudChip).toHaveText(/ON/, { timeout: 15_000 });
      await cloudChip.click({ timeout: 15_000 });
      await expect(cloudChip).toHaveText('CLOUD THINKING: OFF', { timeout: 15_000 });
      await expect(deskLocal).toHaveText('LOCAL: OFF', { timeout: 15_000 });
      capture.desk.afterOneClickOff = {
        cloud: (await cloudChip.innerText()).trim(),
        local: (await deskLocal.innerText()).trim(),
      };

      console.log(`T52_BROWSER_CAPTURE ${JSON.stringify(capture)}`);
    } finally {
      await context.close();
    }
  });
}
