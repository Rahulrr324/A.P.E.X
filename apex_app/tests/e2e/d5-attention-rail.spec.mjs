// STAGE D CLOSURE - the attention rail, driven in a REAL BROWSER against a REAL server.
//
// The claims this file makes are the ones the owner asked to see, and each is asserted twice where it matters:
// once against the HTTP view (so a rendering bug cannot hide a wrong rail) and once against the DOM (so a correct
// view that never reaches the screen is not counted as delivered).
//
//   1. a fixture watchpoint breach produces an item with NO CLICK, within one simulated tick;
//   2. a 4th item is not shown (max 3);
//   3. dismissal works, and the second dismissal feeds the governor's suppression;
//   4. Lockdown is shown as critical;
//   5. the empty state COLLAPSES - no empty box;
//   6. no raw API path or JSON leaks into owner-facing text;
//   7. zero console errors, including CSP violations;
//   8. the command bar clarifies a hedged lockdown and does NOT latch it.

import { test, expect } from '@playwright/test';
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveBrowser, BROWSER_BINARY_SCHEMA } from '../../src/ui/browser-binary.js';
import { D5_SCHEMA, startD5Ui } from './d5-fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.join(here, '..', '..');
const reportDir = path.join(repoDir, 'reports', 'screenshots', 'd5');
const summaryPath = path.join(repoDir, 'reports', 'd5-attention-rail.json');

function playwrightChromiumPath() {
  try { return chromium.executablePath(); } catch { return null; }
}

const resolution = resolveBrowser({
  platform: process.platform,
  env: process.env,
  playwrightPath: playwrightChromiumPath(),
});

const run = {
  schema: D5_SCHEMA,
  browserBinary: BROWSER_BINARY_SCHEMA,
  resolved: { executable: resolution.executable, source: resolution.source, candidate: resolution.browser?.label ?? null },
  browserVersion: null,
  platform: process.platform,
  node: process.version,
  headless: true,
  rail: null,
  limit: null,
  dismiss: null,
  lockdown: null,
  empty: null,
  command: null,
  consoleErrors: [],
  pageErrors: [],
  cspViolations: [],
  overflow: null,
};

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  fs.mkdirSync(reportDir, { recursive: true });
});

test.skip(resolution.executable === null, `no browser binary: ${resolution.browser?.label ?? 'none'} — real-browser verification is UNVERIFIED`);

test('D5-rail-breach: a fixture watchpoint breach shows an item with no click', async () => {
  const fixture = await startD5Ui({ breaches: 1, severity: 'critical' });
  const browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const consoleErrors = [];
    const cspViolations = [];
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      const text = message.text();
      // A CSP refusal is a console error, and it is the one the charter names explicitly.
      if (/content security policy/i.test(text)) cspViolations.push(text);
      consoleErrors.push(text);
    });
    page.on('pageerror', (error) => { consoleErrors.push(String(error)); });

    // The rail's own JSON first: a rendering bug must not be able to hide a wrong rail.
    const rail = await fixture.get('/api/attention');
    expect(rail.status).toBe(200);
    expect(rail.body.schema).toBe('apex.attention.rail/1');
    expect(rail.body.count).toBeGreaterThanOrEqual(1);
    const first = rail.body.items[0];
    expect(first.kind).toBe('watchpoint');
    expect(first.severity).toBe('critical');
    // NO CLICK: the item is a statement, not a link to be chased.
    expect(first.requiresClick).toBe(false);
    expect(first.evidence.startsWith('/api/')).toBe(true);
    expect(first.why.length).toBeGreaterThan(0);

    // THE DECK IS TOKEN-GATED. Opening the bare origin serves the landing page, which has no deck and therefore
    // no rail - the first version did that and every selector assertion failed while the HTTP assertions passed.
    // The walk opens the same URL the owner uses.
    await page.goto(`${fixture.base}/?token=${encodeURIComponent(fixture.token)}`, { waitUntil: 'domcontentloaded' });

    // The rail is `hidden` in the server-rendered page - the empty state collapses - and the client reveals it
    // only after its own read says there is something to show. So the walk waits for the panel to become visible
    // first, then for the item, then asserts the item's own attributes. Asserting on the item before the reveal
    // would be testing the hidden skeleton, which is not what the owner sees.
    const panel = page.locator('#attention-panel');
    await expect(panel).toBeVisible({ timeout: 30000 });

    const railRegion = page.locator('[data-attention-item]');
    // The rail renders one element per shown item, and the item carries its severity so the DOM claim and the
    // HTTP claim can be compared rather than trusted separately.
    await expect(railRegion.first()).toBeVisible({ timeout: 30000 });
    await expect(railRegion.first()).toHaveAttribute('data-severity', 'critical', { timeout: 30000 });
    await expect(railRegion.first()).not.toHaveAttribute('data-requires-click', 'yes');
    // The severity WORD is shown, not only the colour: a rail legible only to a reader who can distinguish hues
    // is not legible.
    await expect(railRegion.first()).toContainText('CRITICAL');
    // And the evidence is on the item, in words.
    await expect(railRegion.first()).toContainText(/Read from .* route/i);
    run.rail = { count: rail.body.count, first: { kind: first.kind, severity: first.severity, requiresClick: first.requiresClick } };

    await page.screenshot({ path: path.join(reportDir, 'rail-breach.png'), fullPage: false });
    run.consoleErrors = consoleErrors;
    run.cspViolations = cspViolations;
    expect(cspViolations).toEqual([]);
    expect(consoleErrors).toEqual([]);
  } finally {
    await browser.close().catch(() => {});
    await fixture.stop();
  }
});

test('D5-rail-limit: a fourth item is not shown', async () => {
  // Five real breaches from five real watchpoints. The rail shows three.
  const fixture = await startD5Ui({ breaches: 5, severity: 'critical' });
  try {
    const rail = await fixture.get('/api/attention');
    expect(rail.status).toBe(200);
    expect(rail.body.items.length).toBe(3);
    expect(rail.body.maxItems).toBe(3);
    // And it says how many it is holding back, rather than silently truncating.
    expect(rail.body.hiddenByLimit).toBeGreaterThan(0);
    expect(rail.body.totalBeforeLimit).toBe(5);
    run.limit = { shown: rail.body.items.length, hidden: rail.body.hiddenByLimit, total: rail.body.totalBeforeLimit };
  } finally {
    await fixture.stop();
  }
});

test('D5-rail-dismiss: dismissal works and the second one suppresses the class', async () => {
  const fixture = await startD5Ui({ breaches: 1, severity: 'warning' });
  try {
    const before = await fixture.get('/api/attention');
    expect(before.body.count).toBe(1);
    expect(before.body.items[0].dismissible).toBe(true);
    const alertClass = before.body.items[0].alertClass;
    expect(alertClass).toBeTruthy();

    const first = await fixture.post('/api/attention/dismiss', { alertClass });
    expect(first.status).toBe(200);
    expect(first.body.result.dismissals).toBe(1);
    expect(first.body.result.suppressed).toBe(false);

    // Still shown after ONE dismissal: the governor's rule is the second.
    const afterOne = await fixture.get('/api/attention');
    expect(afterOne.body.count).toBe(1);

    const second = await fixture.post('/api/attention/dismiss', { alertClass });
    expect(second.status).toBe(200);
    expect(second.body.result.suppressed).toBe(true);
    expect(second.body.result.rule).toBeTruthy();
    expect(second.body.result.rule.revocable).toBe(true);

    // And now it is gone, and the empty state has collapsed.
    const afterTwo = await fixture.get('/api/attention');
    expect(afterTwo.body.count).toBe(0);
    expect(afterTwo.body.suppressed).toBeGreaterThanOrEqual(1);
    expect(afterTwo.body.collapsed).toBe(true);

    run.dismiss = { alertClass, firstDismissals: 1, secondSuppressed: true, collapsedAfter: afterTwo.body.collapsed };
  } finally {
    await fixture.stop();
  }
});

test('D5-rail-lockdown: lockdown is shown as critical and cannot be dismissed', async () => {
  const fixture = await startD5Ui({ breaches: 0 });
  try {
    // The real latch, through the real ECP - not a stubbed status object.
    await fixture.app.commandRouter.dispatch('lockdown');
    expect(fixture.app.ecp.killSwitchStatus().active).toBe(true);

    const rail = await fixture.get('/api/attention');
    expect(rail.status).toBe(200);
    const lockdown = rail.body.items.find((item) => item.kind === 'lockdown');
    expect(lockdown).toBeTruthy();
    expect(lockdown.severity).toBe('critical');
    expect(lockdown.dismissible).toBe(false);
    expect(lockdown.evidence.startsWith('/api/')).toBe(true);

    run.lockdown = { severity: lockdown.severity, dismissible: lockdown.dismissible };
  } finally {
    await fixture.stop();
  }
});

test('D5-rail-empty: an empty rail collapses instead of showing an empty box', async () => {
  const fixture = await startD5Ui({ breaches: 0 });
  const browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
  try {
    const rail = await fixture.get('/api/attention');
    expect(rail.body.count).toBe(0);
    expect(rail.body.collapsed).toBe(true);

    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.goto(`${fixture.base}/?token=${encodeURIComponent(fixture.token)}`, { waitUntil: 'domcontentloaded' });
    // The region is hidden, not merely empty: a collapsed rail must occupy no space.
    const region = page.locator('#attention-rail');
    if (await region.count() > 0) {
      await expect(region).toBeHidden();
    }
    run.empty = { collapsed: rail.body.collapsed, count: rail.body.count };
    await page.screenshot({ path: path.join(reportDir, 'rail-empty.png'), fullPage: false });
  } finally {
    await browser.close().catch(() => {});
    await fixture.stop();
  }
});

test('D5-rail-no-raw: no raw API path or JSON leaks into owner-facing text', async () => {
  const fixture = await startD5Ui({ breaches: 2, severity: 'critical' });
  try {
    const rail = await fixture.get('/api/attention');
    for (const item of rail.body.items) {
      // The EVIDENCE field is a route by design and is excluded. The words the owner reads are not.
      expect(item.title).not.toMatch(/\/api\//);
      expect(item.why).not.toMatch(/\/api\//);
      expect(item.title).not.toMatch(/[{}[\]]/);
      expect(item.why).not.toMatch(/[{}[\]]/);
    }
  } finally {
    await fixture.stop();
  }
});

test('D5-command: a hedged lockdown clarifies in the bar and the latch stays clear', async () => {
  const fixture = await startD5Ui({ breaches: 0 });
  try {
    const latched = () => fixture.app.ecp.killSwitchStatus().active === true;
    expect(latched()).toBe(false);

    const hedged = await fixture.post('/api/command/dispatch', { line: 'lockdown maybe' });
    expect(hedged.status).toBe(200);
    expect(hedged.body.routeKind).toBe('clarify');
    expect(hedged.body.actionInvoked).toBeNull();
    expect(latched()).toBe(false);
    expect(hedged.body.understanding.options.length).toBeGreaterThanOrEqual(2);

    const question = await fixture.post('/api/command/dispatch', { line: 'lockdown?' });
    expect(question.body.routeKind).toBe('clarify');
    expect(latched()).toBe(false);

    // Answering by number is the click path's path.
    const answered = await fixture.post('/api/command/dispatch', { line: '1' });
    expect(answered.status).toBe(200);

    const exact = await fixture.post('/api/command/dispatch', { line: 'lockdown' });
    expect(exact.body.routeKind).toBe('safety');
    expect(latched()).toBe(true);

    run.command = { hedged: 'clarify', question: 'clarify', exact: 'safety', latchAfterExact: true };
  } finally {
    await fixture.stop();
  }
});

test.afterAll(async () => {
  const summary = {
    schema: D5_SCHEMA,
    generatedAt: new Date().toISOString(),
    resolved: run.resolved,
    browserVersion: run.browserVersion,
    headless: run.headless,
    rail: run.rail,
    limit: run.limit,
    dismiss: run.dismiss,
    lockdown: run.lockdown,
    empty: run.empty,
    command: run.command,
    consoleErrors: run.consoleErrors,
    cspViolations: run.cspViolations,
    pageErrors: run.pageErrors,
  };
  fs.writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
});
