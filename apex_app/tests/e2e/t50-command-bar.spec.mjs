// T-50 Step 2 browser parity: the real command bars on /scene and provisional /desk share the router.
// Browser dimensions are the task's exact desktop and mobile gates; all records live in a temp fixture.
import { test, expect } from '@playwright/test';
import { chromium } from 'playwright';
import { startT44Ui } from './t44-fixtures.mjs';
import { resolveBrowser, noBrowserDiagnostic } from '../../src/ui/browser-binary.js';

const resolution = resolveBrowser({ platform: process.platform, env: process.env, playwrightPath: chromium.executablePath() });
const SAMPLES = [
  'what is using my cpu',
  'what changed since this morning',
  'remind me in 2 minutes to stretch',
  'undo that',
  'type this in notepad hello',
];
const EXPECTED_REPLY = new Map([
  ['type this in notepad hello', "I can't do that yet, typing arrives in Step 3"],
]);
const VIEWPORTS = [{ name: '1600x900', width: 1600, height: 900 }, { name: '390x844', width: 390, height: 844 }];
let fixture; let browser;

test.beforeAll(async () => {
  fixture = await startT44Ui({ withRepo: true });
  if (resolution.executable) browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
});
test.afterAll(async () => {
  if (browser) await browser.close();
  if (fixture) await fixture.stop();
});

for (const viewport of VIEWPORTS) {
  test(`T50 browser parity ${viewport.name}: all samples display typed text and the actual reply in both bars`, async () => {
    test.skip(!resolution.executable, noBrowserDiagnostic(resolution));
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, extraHTTPHeaders: fixture.headers });
    const captures = { viewport: viewport.name, scene: [], desk: [] };
    try {
      for (const [surface, route] of [['scene', '/scene'], ['desk', '/desk']]) {
        const page = await context.newPage();
        await page.route('**/api/command/dispatch', async (requestRoute) => {
          await new Promise((resolve) => setTimeout(resolve, 80));
          await requestRoute.continue();
        });
        await page.goto(`${fixture.base}${route}`, { waitUntil: 'domcontentloaded' });
        const input = page.locator(surface === 'scene' ? '#scene-input' : '#command-input');
        await expect(input).toBeVisible();
        for (const phrase of SAMPLES) {
          await input.fill(phrase);
          await input.press('Enter');
          if (surface === 'scene') {
            const reply = page.locator('#scene-reply');
            await expect(reply).toContainText(`pending, not complete: ${phrase}`);
            await expect(reply).not.toContainText('pending, not complete', { timeout: 15_000 });
            await expect.poll(async () => page.locator('#scene-input').inputValue()).toBe('');
            const text = (await reply.innerText()).trim();
            expect(text.length).toBeGreaterThan(0);
            if (EXPECTED_REPLY.has(phrase)) expect(text).toContain(EXPECTED_REPLY.get(phrase));
            captures.scene.push({ phrase, reply: text });
          } else {
            const ownerTurn = page.locator('#turns .turn[data-who="owner"] .turn-text').last();
            const apexTurn = page.locator('#turns .turn[data-who="apex"] .turn-text').last();
            await expect(ownerTurn).toHaveText(phrase);
            await expect(apexTurn).not.toHaveText('');
            const text = (await apexTurn.innerText()).trim();
            expect(text.length).toBeGreaterThan(0);
            if (EXPECTED_REPLY.has(phrase)) expect(text).toContain(EXPECTED_REPLY.get(phrase));
            captures.desk.push({ phrase, reply: text });
          }
        }
        await page.close();
      }
      // Persisted in the test output so the final report can quote the actual browser replies, not estimates.
      console.log(`T50_BROWSER_CAPTURE ${JSON.stringify(captures)}`);
    } finally {
      await context.close();
    }
  });
}
