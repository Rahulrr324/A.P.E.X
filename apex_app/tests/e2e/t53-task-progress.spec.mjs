// T-53 progress integration: follow a TEST-ONLY task-store record through the shipped server's
// /api/state response and the served /scene refresh into the segmented SVG arc. Nothing here is
// production telemetry: startT35Ui owns an isolated temporary data directory and removes it in finally.
import { test, expect } from '@playwright/test';
import { chromium } from 'playwright';
import { Outcome } from '../../src/outcomes.js';
import { resolveBrowser, noBrowserDiagnostic } from '../../src/ui/browser-binary.js';
import { startT35Ui } from './t35-fixtures.mjs';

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

const FIXTURE_TASK_ID = 'task-t53-progress-test-only';
const FIXTURE_REASON = 'TEST ONLY — T53 browser progress integration fixture';

async function observeServedProgress(page) {
  return page.evaluate(async () => {
    if (!window.__apexScene || typeof window.__apexScene.refresh !== 'function') {
      throw new Error('the served /scene refresh path is not available');
    }
    // Use the product refresh path; do not call setProgress or otherwise write the arc from this test.
    await window.__apexScene.refresh();
    const response = await fetch('/api/state', { credentials: 'same-origin' });
    const state = await response.json();
    const blocks = Array.from(document.querySelectorAll('.progress-arc .pblock'));
    return {
      httpStatus: response.status,
      taskProgress: state.taskProgress,
      dataProgress: document.documentElement.getAttribute('data-progress'),
      note: document.getElementById('core-progress-note')?.textContent ?? '',
      totalBlocks: blocks.length,
      activeBlocks: blocks.filter((block) => block.classList.contains('on')).length,
    };
  });
}

test('T53-5 integration: task-store progress reaches the served /scene arc, with idle and unavailable states', async ({}, testInfo) => {
  test.setTimeout(90_000);
  test.skip(!resolution.executable, noBrowserDiagnostic(resolution));

  const fixture = await startT35Ui({ sceneTestMode: true });
  let browser = null;
  let context = null;
  const probes = [];
  try {
    browser = await chromium.launch({ executablePath: resolution.executable, headless: true });
    testInfo.attach('browser', {
      body: JSON.stringify({
        label: resolution.browser?.label ?? null,
        executable: resolution.executable,
        version: browser.version(),
      }),
      contentType: 'application/json',
    });
    context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await context.newPage();
    const sceneUrl = new URL('/scene', fixture.base);
    sceneUrl.searchParams.set('token', fixture.token);
    await page.goto(sceneUrl.href, { waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.getAttribute('data-boot') === 'done', null, { timeout: 30_000 });
    await page.waitForFunction(() => window.__apexScene && typeof window.__apexScene.refresh === 'function');

    // The existing fixture has only a pending test task, so no task is active. Preserve and verify the
    // product's explicit idle/unavailable arc before adding the separate T53-only active task.
    const idle = await observeServedProgress(page);
    probes.push({ phase: 'idle-no-active-task', ...idle });
    expect(idle.httpStatus).toBe(200);
    expect(idle.taskProgress).toMatchObject({
      available: true, activeTasks: 0, completedSteps: 0, totalSteps: 0, reason: 'idle: no active tasks',
    });
    expect(idle.dataProgress).toBe('n/a');
    expect(idle.note).toContain('idle: no active tasks');
    expect(idle.activeBlocks).toBe(0);

    // Create a valid task-store record with unmistakably test-only provenance. The two pending steps
    // are advanced via the real TaskStore transition API; no task action is executed by this fixture.
    await fixture.app.taskStore.createTask({
      taskId: FIXTURE_TASK_ID,
      goal: 'TEST ONLY: verify task-store progress reaches the scene arc',
      origin: 'user',
      planner: 'deterministic',
      reason: FIXTURE_REASON,
      steps: [
        { id: 's1', description: 'TEST ONLY first progress step', action: 'filesystem.list', permission: 'read', input: { path: '.' }, dependsOn: [] },
        { id: 's2', description: 'TEST ONLY second progress step', action: 'filesystem.list', permission: 'read', input: { path: '.' }, dependsOn: [] },
      ],
    });
    await fixture.app.taskStore.transition(FIXTURE_TASK_ID, {
      reason: FIXTURE_REASON,
      task: { from: 'pending', to: 'running' },
      steps: [{ id: 's1', from: 'pending', to: 'running', operationId: 'TEST-ONLY-T53-s1' }],
    });

    const assertPhase = async ({ phase, completed, expectedRatio, expectedBlocks }) => {
      const probe = await observeServedProgress(page);
      probes.push({ phase, ...probe });
      expect(probe.httpStatus, `${phase}: /api/state response`).toBe(200);
      expect(probe.taskProgress, `${phase}: served task-store reading`).toMatchObject({
        available: true, activeTasks: 1, completedSteps: completed, totalSteps: 2, reason: null,
      });
      expect(probe.dataProgress, `${phase}: rendered ratio`).toBe(String(expectedRatio));
      expect(probe.totalBlocks, `${phase}: segmented arc size`).toBe(20);
      expect(probe.activeBlocks, `${phase}: active arc blocks`).toBe(expectedBlocks);
      expect(probe.note, `${phase}: owner-facing progress text`).toContain(`${expectedBlocks}/20 blocks`);
      expect(probe.note).toContain(`${Math.round(expectedRatio * 100)}%`);
      return probe;
    };

    await assertPhase({ phase: 'active-0-of-2', completed: 0, expectedRatio: 0, expectedBlocks: 0 });

    await fixture.app.taskStore.transition(FIXTURE_TASK_ID, {
      reason: FIXTURE_REASON,
      steps: [
        { id: 's1', from: 'running', to: 'completed', operationId: 'TEST-ONLY-T53-s1', outcome: Outcome.SUCCESS_VERIFIED, summary: FIXTURE_REASON },
        { id: 's2', from: 'pending', to: 'running', operationId: 'TEST-ONLY-T53-s2' },
      ],
    });
    await assertPhase({ phase: 'active-1-of-2', completed: 1, expectedRatio: 0.5, expectedBlocks: 10 });

    await fixture.app.taskStore.transition(FIXTURE_TASK_ID, {
      reason: FIXTURE_REASON,
      steps: [{ id: 's2', from: 'running', to: 'completed', operationId: 'TEST-ONLY-T53-s2', outcome: Outcome.SUCCESS_VERIFIED, summary: FIXTURE_REASON }],
    });
    await assertPhase({ phase: 'active-2-of-2', completed: 2, expectedRatio: 1, expectedBlocks: 20 });

    // Damage only this temporary test log to exercise the real task-store unreadable path. The route
    // must report unavailable with its reason; it may not turn store failure into 0% or 100% progress.
    await (await import('node:fs/promises')).appendFile(fixture.app.taskStore.filePath, 'NOT_JSON — TEST ONLY T53 invalid task-store record\n', 'utf8');
    const unavailable = await observeServedProgress(page);
    probes.push({ phase: 'invalid-test-only-task-store', ...unavailable });
    expect(unavailable.httpStatus).toBe(200);
    expect(unavailable.taskProgress).toMatchObject({ available: false, activeTasks: null, completedSteps: null, totalSteps: null });
    expect(unavailable.taskProgress.reason).toMatch(/task progress unavailable:.*(corrupt|invalid)/i);
    expect(unavailable.dataProgress).toBe('n/a');
    expect(unavailable.note).toMatch(/^progress n\/a — task progress unavailable:/);
    expect(unavailable.activeBlocks).toBe(0);
    expect(unavailable.note).not.toMatch(/\b(?:0%|100%|completed)\b/i);

    const artifact = JSON.stringify({ fixture: 'TEST ONLY — isolated temporary task store; no production task or telemetry', probes }, null, 2);
    await testInfo.attach('t53-task-progress-probes.json', { body: artifact, contentType: 'application/json' });
    console.log(`T53_TASK_PROGRESS_PROBES ${JSON.stringify(probes)}`);
  } finally {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
    await fixture.stop();
  }
});
