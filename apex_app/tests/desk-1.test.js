// DESK-1 - the /desk front end, wired to the REAL engine.
//
// The point of this file is reachability, not appearance. Two failure modes are what it exists to catch:
//
//   1. A module that exists and is never imported. Every "the UI now shows X" claim in the last two stages has
//      been worth exactly the number of live callers it had, so the callers are proven by reading the server
//      source and asserting the call site, not by trusting a comment.
//   2. A chat panel that is a decorative box. The typed line goes out over a real socket to the REAL
//      `/api/command/dispatch` endpoint of a real server, and the assertions are made against the AUTHORITATIVE
//      ECP state - not against the receipt's own sentence, which is the receipt grading its own homework.
//
// Nothing here touches the real APEX data directory, the real registry, the Startup folder, `stark/` or any
// OnCall memory. Each test gets its own temp data directory and its own port, because the ECP latch is
// process-wide and irreversible and a shared app would make the results order-dependent.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { ModelGateway, NoBackend } from '../src/model/gateway.js';
import { createUiServer } from '../src/ui/server.js';
import {
  DESK_SCHEMA, DESK_STATES, DOCK_STATES, EPISTEMIC, DESK_PERSONAS, DESK_PERSONA_NAMES, DESK_STATUS_MODES,
  classifyReceipt, receiptLabel, readLatch, coreState, caption, personaLine,
  DESK_PAGE, DESK_CLIENT, DESK_CSS,
} from '../src/ui/desk.js';
import { IDENTITIES, resolveIdentity } from '../src/ui/scene.js';

const TOKEN = 'DESK-1-real-http-reachability-0123456789';
const DESK_SOURCE = path.resolve(import.meta.dirname, '../src/ui/desk.js');
const SERVER_SOURCE = path.resolve(import.meta.dirname, '../src/ui/server.js');

async function withServer(run) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'apex-desk1-'));
  const app = createApp({ dataDir: dir, gateway: new ModelGateway({ backend: new NoBackend() }) });
  const ui = createUiServer({ app, token: TOKEN, host: '127.0.0.1', port: 0 });
  const started = await ui.start();
  const base = `http://127.0.0.1:${started.port}`;
  const headers = () => ({
    authorization: `Bearer ${TOKEN}`,
    'x-apex-ui': '1',
    'content-type': 'application/json',
  });
  const dispatch = async (line) => {
    const response = await fetch(`${base}/api/command/dispatch`, {
      method: 'POST', headers: headers(), body: JSON.stringify({ line }),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const get = async (p) => {
    const response = await fetch(`${base}${p}`, { headers: headers() });
    const text = await response.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = null; }
    return { status: response.status, body, text, headers: response.headers };
  };
  try {
    return await run({ app, base, dispatch, get, headers, ui });
  } finally {
    await ui.stop().catch(() => {});
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

describe('DESK-1 - the desk module is the only source of desk state', () => {
  it('exports a schema, a closed state set, and four epistemic labels', () => {
    assert.equal(DESK_SCHEMA, 'apex.desk/1');
    assert.ok(Array.isArray(DESK_STATES) && DESK_STATES.length === 9);
    assert.deepEqual([...DOCK_STATES].sort(), ['closed', 'open']);
    // The four epistemic classes the brief names, as values. Keys are upper-case in the module, so the test
    // reads the VALUES - asserting on key spelling would make the test about the spelling, not the contract.
    const values = Object.values(EPISTEMIC);
    for (const label of ['observed', 'inferred', 'assumed', 'asserted']) {
      assert.ok(values.includes(label), `missing epistemic label ${label}`);
    }
    // 'unavailable' is a label too, and it is NOT one of the four: it is the absence of a reading.
    assert.equal(EPISTEMIC.UNAVAILABLE, 'unavailable');
    assert.equal(values.length, 5);
  });

  it('never renders a completion claim before the receipt is verified', () => {
    // A receipt that denies, or that did nothing, must never be labelled complete.
    assert.equal(classifyReceipt({ routeKind: 'refuse', verified: false }), EPISTEMIC.ASSERTED);

    // The dangerous one: a receipt that SAYS done but carries verified:false is a claim, not an observation.
    const claimed = receiptLabel({ routeKind: 'act', verified: false, summary: 'done' });
    assert.equal(claimed.complete, false);
    assert.equal(/complete/.test(claimed.text), false, `asserted receipt labelled "${claimed.text}"`);

    // Only verified:true earns the word, and it earns it as 'verified' - the desk never prints a bare "complete".
    const real = receiptLabel({ routeKind: 'act', verified: true, summary: 'done' });
    assert.equal(real.complete, true);
    assert.equal(real.text, 'observed — verified');
  });

  it('treats a clarification as a question, never as an outcome', () => {
    const clarified = receiptLabel({ routeKind: 'clarify', verified: false, summary: 'which one?' });
    assert.equal(clarified.text, 'needs your answer');
    assert.equal(clarified.complete, false);
  });
});

describe('DESK-1 - the latch fails closed', () => {
  it('maps every unreadable latch to unknown rather than clear', () => {
    const unreadable = [
      null,
      undefined,
      {},
      { active: 'yes' },
      { policyUnavailable: true, active: false },
      { unavailable: true },
      [],
    ];
    for (const input of unreadable) {
      assert.equal(readLatch(input).state, 'unknown', `expected unknown for ${JSON.stringify(input)}`);
      assert.equal(readLatch(input).failClosed, true);
    }
  });

  it('reads a real boolean without inventing a third meaning', () => {
    assert.equal(readLatch({ active: true }).state, 'latched');
    assert.equal(readLatch({ active: false }).state, 'clear');
    // policyUnavailable wins even when active is a clean false: the ECP is absent, so "false" is not evidence.
    assert.equal(readLatch({ active: false, policyUnavailable: true }).state, 'unknown');
  });

  it('lets an unknown latch outrank a latched one in the Core, and a latched one outrank everything else', () => {
    assert.equal(coreState({ latch: { active: true }, pending: 5, degraded: 'x', working: true }).state, 'LOCKDOWN');
    // Unknown outranks a clear latch AND pending work - the desk must not say "awaiting you" while it cannot
    // read whether the machine is refusing every action.
    const unknown = coreState({ latch: { unavailable: true }, pending: 5 });
    assert.equal(unknown.state, 'DEGRADED');
    assert.match(caption({ latch: { unavailable: true } }), /could not be read/);
  });
});

describe('DESK-1 - the desk page is CSP-clean', () => {
  it('has no inline handler, no inline style attribute and no CSSOM write', () => {
    // Attributes, not a regex over prose: `style="` inside a comment would be a false positive and a regex that
    // skipped comments could hide a real one. The page is HTML, so the attribute forms are the exact strings.
    // A leading boundary matters: without it `content="..."` matches, which is a false positive on a meta tag.
    assert.equal(/\son[a-z]+\s*=/i.test(DESK_PAGE), false, 'inline on* handler in DESK_PAGE');
    assert.equal(/\sstyle\s*=/i.test(DESK_PAGE), false, 'inline style attribute in DESK_PAGE');
    assert.equal(/<script(?![^>]*\ssrc=)/i.test(DESK_PAGE), false, 'inline script in DESK_PAGE');
  });

  it('never writes style from the client', () => {
    // The client must not reach for the CSSOM. Appearance is driven by data-* attributes and the stylesheet.
    assert.equal(/\.style\s*\./.test(DESK_CLIENT), false, 'CSSOM write in DESK_CLIENT');
    assert.equal(/\.style\s*=/.test(DESK_CLIENT), false, 'style assignment in DESK_CLIENT');
    assert.equal(/setAttribute\(\s*['"]style['"]/.test(DESK_CLIENT), false, 'style attribute in DESK_CLIENT');
    // innerHTML would make a transcript an injection surface.
    // On USE, not on the word: the client's own comment says it does not use innerHTML, and a bare /innerHTML/
    // would fail the file for documenting the rule it obeys.
    assert.equal(/\.(inner|outer)HTML\s*=/.test(DESK_CLIENT), false, 'innerHTML assignment in DESK_CLIENT');
    assert.equal(/\.insertAdjacentHTML\s*\(/.test(DESK_CLIENT), false, 'insertAdjacentHTML in DESK_CLIENT');
    assert.equal(/insertAdjacentHTML|outerHTML|document\.write/.test(DESK_CLIENT), false, 'HTML injection sink');
  });

  it('does not hide content to satisfy a gate', () => {
    // The mockup's html/body must not clip: overflow:hidden on the root would hide whatever did not fit, which is
    // how a layout gate gets passed without the layout working.
    const htmlBlock = DESK_CSS.match(/(^|\n)\s*html[^{]*\{[^}]*\}/g) || [];
    const bodyBlock = DESK_CSS.match(/(^|\n)\s*body[^{]*\{[^}]*\}/g) || [];
    for (const block of [...htmlBlock, ...bodyBlock]) {
      assert.equal(/overflow\s*:\s*hidden/.test(block), false, `overflow:hidden on a root element: ${block}`);
    }
  });

  it('contains no backtick inside any template body', () => {
    // A backtick inside DESK_PAGE/DESK_CSS/DESK_CLIENT terminates the template literal early and turns the
    // rest of the file into a syntax error. That happened three times while this correction pass was being
    // written, each time from an inline-code backtick in a comment. `node --check` catches it, but only after
    // someone runs it; this catches it as an assertion with a message that names the cause.
    for (const [name, body] of Object.entries({ DESK_PAGE, DESK_CSS, DESK_CLIENT })) {
      assert.equal(body.includes(String.fromCharCode(96)), false,
        `${name} contains a backtick, which would terminate the template literal`);
    }
  });

  it('references only same-origin assets', () => {
    const refs = [...DESK_PAGE.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    for (const ref of refs) {
      assert.ok(ref.startsWith('/') || ref.startsWith('data:'), `cross-origin asset reference: ${ref}`);
    }
  });
});

describe('DESK-1 - the desk is WIRED, not merely authored', () => {
  it('is imported and called by the running server', async () => {
    const server = await fsp.readFile(SERVER_SOURCE, 'utf8');
    // The import must exist and must name the module by path - a copy-pasted constant would not.
    assert.match(server, /from '\.\/desk\.js'/);
    for (const symbol of ['DESK_PAGE', 'DESK_CSS', 'DESK_CLIENT', 'DESK_SCHEMA', 'deskReadLatch', 'deskCoreState', 'deskCaption']) {
      assert.match(server, new RegExp(`\\b${symbol}\\b`), `${symbol} is imported but never used by the server`);
    }
    // And the routes must be real route comparisons, not strings in a comment.
    //
    // The page and its assets are compared against the NORMALISED path variable, not against url.pathname -
    // which is the fix for the bug that once made /scene fall through into the '/' branch. Asserting on
    // `url.pathname === '/desk'` would fail here for the right reason: the desk must use the same variable.
    for (const route of ['/desk.css', '/desk.js']) {
      assert.ok(server.includes(`scenePath === '${route}'`), `no normalised route branch for ${route}`);
    }
    assert.ok(server.includes("scenePath === '/desk'"), 'no normalised route branch for /desk');
    assert.ok(server.includes("url.pathname === '/api/desk/state'"), 'no route branch for /api/desk/state');
  });

  it('serves the page, the stylesheet and the client under the CSP, and 401s without a token', async () => {
    await withServer(async ({ base }) => {
      const page = await fetch(`${base}/desk`, { headers: { 'x-apex-ui': '1' }, redirect: 'manual' });
      assert.equal(page.status, 401, 'an unauthenticated /desk must not serve the page');
      const asset = await fetch(`${base}/desk.css`, { redirect: 'manual' });
      assert.equal(asset.status, 401, 'an unauthenticated /desk.css must not serve');
    });

    await withServer(async ({ get }) => {
      const page = await get('/desk');
      assert.equal(page.status, 200);
      assert.equal(page.body, null, 'the page is HTML, not JSON');
      assert.match(page.text, /<title>APEX — Desk<\/title>/);
      const csp = page.headers.get('content-security-policy');
      assert.ok(csp, 'the desk page must carry a CSP');
      assert.match(csp, /script-src 'self'/);
      assert.match(csp, /style-src 'self'/);
      assert.match(csp, /default-src 'none'/);
      assert.equal(/unsafe-inline|unsafe-eval/.test(csp), false, 'CSP weakened');

      const css = await get('/desk.css');
      assert.equal(css.status, 200);
      assert.match(css.headers.get('content-type'), /text\/css/);
      const js = await get('/desk.js');
      assert.equal(js.status, 200);
      assert.match(js.headers.get('content-type'), /javascript/);
      assert.equal(js.text, DESK_CLIENT);
    });
  });

  it('exchanges a token for a cookie exactly as /scene does', async () => {
    await withServer(async ({ base }) => {
      const exchange = await fetch(`${base}/desk?token=${encodeURIComponent(TOKEN)}`, { redirect: 'manual' });
      assert.equal(exchange.status, 303);
      assert.equal(exchange.headers.get('location'), '/desk');
      const cookie = exchange.headers.get('set-cookie');
      assert.match(cookie, /apex_ui=/);
      assert.match(cookie, /HttpOnly/);
    });
  });

  it('leaves "/" and "/scene" alone', async () => {
    await withServer(async ({ get }) => {
      const root = await get('/');
      assert.equal(root.status, 200);
      assert.equal(/<title>APEX — Desk<\/title>/.test(root.text), false, 'the default route was replaced by the desk');
      const scene = await get('/scene');
      assert.equal(scene.status, 200);
      assert.equal(scene.text.includes('id="desk"'), false, 'the scene now serves the desk');
    });
  });
});

describe('DESK-1 - /api/desk/state is a projection of real state, not a stub', () => {
  it('reports the authoritative latch and never authorizes execution', async () => {
    await withServer(async ({ get, app }) => {
      const view = await get('/api/desk/state');
      assert.equal(view.status, 200);
      assert.equal(view.body.schema, 'apex.desk/1/state');
      assert.equal(view.body.authorizesExecution, false);

      // THE AUTHORITATIVE COMPARISON: the desk's latch agrees with the ECP itself, not with a fixture.
      const authoritative = app.ecp.killSwitchStatus();
      const expected = authoritative.active === true ? 'latched' : 'clear';
      assert.equal(view.body.lock.state, expected);
      assert.equal(view.body.core.state, 'IDLE');

      // The count is the service's own total, and it says which field it read. A fallback to the
      // display-capped array would be labelled as such rather than passed off as the total.
      assert.equal(view.body.pendingSource, 'counts.pendingApprovals');
      assert.equal(view.body.pending, 0, 'a genuinely empty situational store is zero pending, not unknown');
      assert.equal(view.body.working, false, 'no task is running, and that is a real false');
      assert.deepEqual(view.body.taskProgress, {
        available: true, activeTasks: 0, completedSteps: 0, totalSteps: 0, reason: 'idle: no active tasks',
      });
      assert.ok(view.body.rails.at && Number.isFinite(Date.parse(view.body.rails.at)), 'rails carry a reading timestamp');
      assert.equal(view.body.rails.host.resources.cpu.available, true, 'host CPU reading comes from the live ResourceFabric');
      assert.equal(view.body.rails.host.resources.memory.available, true, 'host memory reading comes from the live ResourceFabric');
      assert.equal(view.body.rails.workspace.available, false, 'a server without a workspace root says unavailable, not clean');
      assert.equal(view.body.rails.workspace.reason, 'NO_WORKSPACE_ROOT');
    });
  });

  it('D1-PARITY-PROGRESS: renders counts from a test-only task-store fixture, not elapsed time', async () => {
    await withServer(async ({ app, get }) => {
      // TEST-ONLY fixture. This is an explicit task-store reading used to prove the projection; it is not
      // delivered to the product route as live host/workspace data and is never used outside this test.
      app.taskStore.list = async () => [{
        id: 'test-only-progress-task', status: 'running',
        steps: [{ id: 'step-1', status: 'completed' }, { id: 'step-2', status: 'pending' }],
      }];
      const view = await get('/api/desk/state');
      assert.equal(view.status, 200);
      assert.deepEqual(view.body.taskProgress, {
        available: true, activeTasks: 1, completedSteps: 1, totalSteps: 2, reason: null,
      });
      assert.equal(view.body.working, true);
    });
  });

  it('D1-PARITY-UNAVAILABLE: a failed task-store read never becomes idle or zero progress', async () => {
    await withServer(async ({ app, get }) => {
      app.taskStore.list = async () => { throw new Error('test-only task-store outage'); };
      const view = await get('/api/desk/state');
      assert.equal(view.status, 200);
      assert.equal(view.body.taskProgress.available, false);
      assert.equal(view.body.taskProgress.activeTasks, null);
      assert.equal(view.body.taskProgress.completedSteps, null);
      assert.match(view.body.taskProgress.reason, /test-only task-store outage/);
      assert.equal(view.body.working, null);
      assert.match(view.body.workingUnavailable, /test-only task-store outage/);
    });
  });

  // ---------------------------------------------------------------------------------------------------
  // THE VERIFIED DEFECT. `situation.state()` is async; the first handler treated the Promise as the state
  // object, so `pendingApprovals` was undefined and `pending` fell back to zero. Every assertion below fails
  // on the un-awaiting version, which is the only way this test is worth having.
  // ---------------------------------------------------------------------------------------------------
  it('D1-PENDING: a real pending approval reaches the rail AND the Core, over real HTTP', async () => {
    await withServer(async ({ app, get }) => {
      // 1. Create a GENUINE pending approval through the product's own controller path - the same helper the
      //    approval-centre tests use. Nothing is written into a fixture object.
      const ingested = await app.controller.situationIngest({
        source: 'test_provider',
        sourceEventId: 'desk1-pending-approval-1',
        type: 'dependency_failed',
        category: 'external',
        payload: { summary: 'a dependency the desk is watching has failed' },
        confidence: 0.9,
      });
      // The established extraction (tests/ui-server.test.js:921): a controller act returns an operation, and
      // the record is on its first step. Reading `.data` off the operation root finds nothing.
      const dataOf = (result) => result?.operation?.steps?.[0]?.result?.data ?? null;
      const eventId = dataOf(ingested)?.id ?? null;
      assert.ok(eventId, `the situational ingest returned no event id: ${JSON.stringify(ingested)}`);
      const decided = await app.controller.situationDecide({
        event: eventId,
        response: 'request_approval',
        reason: 'the owner must choose what to do about the dependency',
      });
      assert.equal(decided.status, 'success_verified', `the decision was not recorded: ${JSON.stringify(decided)}`);

      // 2. AUTHORITATIVE FIRST. The engine really is holding a pending approval for this event id.
      const authoritative = await app.situation.state({ limit: 1 });
      assert.equal(authoritative.counts.pendingApprovals, 1, 'the engine is not holding the approval the test made');
      assert.equal(authoritative.pendingApprovals.length, 1);
      assert.equal(authoritative.pendingApprovals[0].eventId, eventId);

      // 3. THEN the projection the page reads.
      const view = await get('/api/desk/state');
      assert.equal(view.status, 200);
      assert.equal(view.body.pending, 1, 'the desk reported a pending count that disagrees with the engine');
      assert.equal(view.body.pendingSource, 'counts.pendingApprovals');
      assert.equal(view.body.pendingUnavailable, null);

      // The Core says AWAITING YOU, not IDLE.
      assert.equal(view.body.core.state, 'AWAITINGAPPROVAL');
      assert.equal(view.body.core.word, 'AWAITING YOU');
      assert.match(view.body.caption, /waiting for your decision/);

      // The attention rail carries the item, and it is capped at three.
      assert.ok(view.body.attention.length >= 1, 'the pending approval produced no attention item');
      assert.ok(view.body.attention.length <= 3);
      assert.ok(view.body.attention.some((item) => item.kind === 'approval'),
        `no approval item on the rail: ${JSON.stringify(view.body.attention.map((i) => i.kind))}`);

      // 4. And the count follows the engine when the decision is settled - proving it is a live read, not a
      //    number captured once.
      await app.controller.situationDecide({ event: eventId, response: 'notify', reason: 'recorded for the test' });
      const after = await get('/api/desk/state');
      assert.equal(after.body.pending, 0, 'the desk kept reporting a settled approval');
      assert.equal(after.body.core.state, 'IDLE');
    });
  });

  it('D1-PENDING-UNREADABLE: a failed situational read degrades, and is never reported as zero', async () => {
    await withServer(async ({ app, get }) => {
      // Break the service the way a real outage would: the method throws. The desk must not translate that
      // into "nothing needs you".
      app.situation.state = async () => { throw new Error('read failed in the test'); };
      const view = await get('/api/desk/state');
      assert.equal(view.status, 200, 'the desk must still answer, degraded rather than absent');
      assert.equal(view.body.pending, null, 'a failed read must not become a zero');
      assert.equal(view.body.pendingSource, 'unavailable');
      assert.match(String(view.body.pendingUnavailable), /read failed in the test/);
      assert.equal(view.body.core.state, 'DEGRADED');
      assert.match(view.body.caption, /not a claim that nothing needs you/);
      assert.equal(view.body.authorizesExecution, false);

      // The ECP latch still behaves: the fail-closed projection is not collateral damage.
      assert.equal(view.body.lock.state, 'clear');
    });
  });

  it('carries at most three attention items', async () => {
    await withServer(async ({ get }) => {
      const view = await get('/api/desk/state');
      assert.ok(Array.isArray(view.body.attention));
      assert.ok(view.body.attention.length <= 3, 'the desk must never show a fourth item');
      // And each item is owner-facing text, not a raw route.
      for (const item of view.body.attention) {
        assert.equal(typeof item.title, 'string');
        assert.equal(typeof item.why, 'string');
      }
    });
  });
});

describe('DESK-1 - a typed line reaches the live command path over real HTTP', () => {
  it('dispatches a real reading and gets a receipt from the engine', async () => {
    await withServer(async ({ dispatch }) => {
      // 1. A harmless deterministic read through the SAME endpoint the desk's command line posts to.
      const read = await dispatch('what time is it');
      assert.equal(read.status, 200, `dispatch failed: ${JSON.stringify(read.body)}`);
      assert.ok(read.body, 'a dispatch must return a receipt');
      assert.equal(typeof read.body.summary, 'string');
      assert.ok(read.body.summary.length > 0);
      assert.equal(read.body.authorizesExecution, false, 'a receipt must never authorize execution');
      // The desk renders this label from the receipt; assert the receipt earns it.
      assert.ok(['act', 'read', 'refuse', 'clarify', 'notice'].includes(read.body.routeKind)
        || typeof read.body.routeKind === 'string');
    });
  });

  it('the morning delta names the post-baseline kill, and the desk client renders those names', async () => {
    await withServer(async ({ dispatch }) => {
      // A real baseline, then one real audited operation (input.kill), then the same question the owner asks.
      const baseline = await dispatch('Record morning baseline');
      assert.equal(baseline.status, 200, `baseline dispatch failed: ${JSON.stringify(baseline.body)}`);
      const kill = await dispatch('stop guarded input');
      assert.equal(kill.status, 200, `kill dispatch failed: ${JSON.stringify(kill.body)}`);
      assert.equal(kill.body.actionInvoked, 'input.kill');

      const delta = await dispatch('What changed since this morning?');
      assert.equal(delta.status, 200, `delta dispatch failed: ${JSON.stringify(delta.body)}`);
      const result = delta.body.result || {};
      assert.equal(result.intent, 'changes.since_morning');
      assert.ok(Array.isArray(result.changes) && result.changes.length > 0, 'the delta must list real changes');
      assert.ok(result.changes.some((change) => /input\.kill/.test(String(change.summary))),
        `input.kill missing from ${JSON.stringify(result.changes)}`);

      // The desk transcript must show those summaries, not just a count. The browser spec asserts the
      // rendered line (tests/e2e/t50-command-bar.spec.mjs); here the client source is held to the same rule.
      assert.ok(DESK_CLIENT.includes("result.changes.slice(0, 3)"),
        'the desk client must take visible change samples from the receipt');
      assert.ok(DESK_CLIENT.includes("displaySummary += ' — '"),
        'the desk client must append the change samples to the visible reply');
    });
  });

  it('a lockdown written through the live path moves the desk to LOCKDOWN, checked against ECP', async () => {
    await withServer(async ({ dispatch, get, app }) => {
      const before = await get('/api/desk/state');
      assert.equal(before.body.lock.state, 'clear');

      const lock = await dispatch('lockdown because a desk test needs it');
      assert.equal(lock.status, 200, `lockdown dispatch failed: ${JSON.stringify(lock.body)}`);

      // AUTHORITATIVE STATE FIRST: the machine really is latched.
      assert.equal(app.ecp.killSwitchStatus().active, true, 'the dispatch did not actually latch the ECP');

      // THEN the projection. The desk must follow the engine, and it must do so without being told.
      const after = await get('/api/desk/state');
      assert.equal(after.body.lock.state, 'latched');
      assert.equal(after.body.core.state, 'LOCKDOWN');
      assert.equal(after.body.authorizesExecution, false);
      assert.match(after.body.caption, /release the lockdown/);
    });
  });
});

describe('DESK-1 - the layout geometry is structural, not flow-dependent', () => {
  // A real-browser measurement lives in tests/e2e/t49-desk.spec.mjs, and it is the authority. These two checks
  // exist for the hosts that have no browser: they assert the STRUCTURE that makes the browser measurement
  // hold, so a regression that would break it (a return to `margin: 0 auto` in normal flow, or removing the
  // fixed centre layer) is caught by `npm test` rather than only by the browser job.
  it('centres the Core in a fixed viewport layer, not in document flow', () => {
    const stageRules = [...DESK_CSS.matchAll(/\.stage\s*\{[^}]*\}/g)].map((match) => match[0]);
    const stage = stageRules.find((rule) => /position:\s*fixed/.test(rule));
    assert.ok(stage, 'no fixed .stage rule: the Core is back in normal flow');
    assert.match(stage, /inset:\s*0/, '.stage must cover the viewport');
    assert.match(stage, /place-items:\s*center/, 'the base .stage must centre its child');

    const holderRules = [...DESK_CSS.matchAll(/\.core-holder\s*\{[^}]*\}/g)].map((match) => match[0]);
    const holder = holderRules.find((rule) => /height:\s*60\.5vh/.test(rule));
    assert.ok(holder, 'no desktop .core-holder rule');
    // The regression this guards: the first version had `margin: 0 auto` and no vertical rule at all.
    assert.equal(/margin:\s*0 auto/.test(holder), false,
      '.core-holder is centred by its parent layer; a flow margin means it is not');
  });

  it('expresses the Core at 60-62% of viewport height and anchors the bar off the bottom', () => {
    const holder = [...DESK_CSS.matchAll(/\.core-holder\s*\{[^}]*\}/g)]
      .map((match) => match[0]).find((rule) => /height:\s*60\.5vh/.test(rule));
    assert.ok(holder, 'the desktop Core is missing its 60.5vh geometry');
    const height = holder.match(/height:\s*([\d.]+)vh/);
    assert.ok(height, 'the Core height is not expressed in vh');
    const vh = Number(height[1]);
    assert.ok(vh >= 60 && vh <= 62, `Core height ${vh}vh is outside the brief's 60-62%`);
    assert.match(holder, /width:\s*([\d.]+)vh/, 'the Core is not square in viewport units');

    const bars = [...DESK_CSS.matchAll(/\.commandline\s*\{[^}]*\}/g)].map((match) => match[0]);
    const bar = bars.find((rule) => /position:\s*fixed/.test(rule));
    assert.ok(bar, 'the command bar must not depend on the flow that precedes it');
    assert.match(bar, /bottom:/, 'the command bar has no bottom anchor');
  });

  it('lets the staleness mark outrank a failed read as well as a successful one', () => {
    // The bug attempt 1 of CI found: refresh()'s failure branch was not guarded, so an in-flight read that
    // settled as an error painted UNAVAILABLE over the watchdog's DEGRADED. Both words are honest, which is
    // why it was easy to miss - the page flapped between two true statements and a reader saw whichever
    // landed last. Asserted structurally: the guard precedes BOTH branches.
    const guard = DESK_CLIENT.indexOf('if (streamDegraded) return;');
    assert.ok(guard > 0, 'the staleness guard is gone from refresh()');
    const failureBranch = DESK_CLIENT.indexOf("'the desk state could not be read'");
    assert.ok(failureBranch > guard, 'the failure branch runs before the staleness guard');
    // And the failure branch uses the watchdog's own word, so one condition has one name.
    const failurePaints = DESK_CLIENT.slice(guard, failureBranch);
    assert.match(failurePaints, /state: 'DEGRADED'/, 'the failure branch does not paint DEGRADED');
    assert.equal(/core:\s*\{ state: 'UNAVAILABLE'/.test(DESK_CLIENT), false,
      'the failed desk-state read paints a second state word over the watchdog');
  });

  it('uses a real task-progress block arc and never a time-driven sweep', () => {
    // Time remains decorative only; all progress blocks are painted from /api/desk/state taskProgress.
    assert.equal(/ctx\.rotate\(t\s*\*/.test(DESK_CLIENT), false,
      'the canvas still rotates with elapsed time, which reads as progress');
    assert.match(DESK_PAGE, /id="task-progress-arc"/);
    assert.match(DESK_PAGE, /class="task-progress-block" data-block="0" data-on="false"/);
    assert.match(DESK_PAGE, /id="task-progress-note"[^>]*data-state="unavailable"/);
    assert.match(DESK_CLIENT, /function paintTaskProgress\(progress\)/);
    assert.match(DESK_CLIENT, /task progress idle — no active tasks/);
    assert.match(DESK_CLIENT, /task progress unavailable/);
    assert.match(DESK_PAGE, /PROVISIONAL \/ NOT READY TO SHIP/);
    assert.equal(DESK_PAGE.includes('Parity gap: /desk has no /scene-equivalent'), false,
      'the resolved live rails/progress gaps remain listed as open');
  });
});

describe('DESK-1 review - the immediate acknowledgement obeys its three rules', () => {
  // The client is a shipped string, so these are assertions on the programme the browser will run. They pin
  // the ORDERING that makes the 150 ms target structural: the acknowledgement is written before the request
  // exists, so no answer can possibly have preceded it.
  it('writes the acknowledgement before it can await anything', () => {
    const body = DESK_CLIENT;
    const ack = body.indexOf('acknowledge(text);');
    assert.ok(ack > 0, 'submitLine no longer acknowledges');
    // The dispatch that returns a promise must come AFTER the acknowledgement, in source order.
    const dispatchAt = body.indexOf('return dispatch(text)');
    assert.ok(dispatchAt > ack, 'the request is issued before the acknowledgement is painted');
    // And there must be no await between them: submitLine is synchronous from the owner's turn to the request.
    const between = body.slice(ack, dispatchAt);
    assert.equal(/\bawait\b/.test(between), false, 'an await sits between the acknowledgement and the request');
    assert.equal(/setTimeout|requestAnimationFrame/.test(between), false,
      'the acknowledgement is deferred to a later frame, so it cannot meet the 150 ms target');
  });

  it('never lets the acknowledgement claim an outcome', () => {
    const ackBody = DESK_CLIENT.slice(
      DESK_CLIENT.indexOf('function acknowledge(text)'),
      DESK_CLIENT.indexOf('function settleAck('),
    );
    for (const forbidden of ['done', 'complete', 'succeeded', 'success', 'verified result']) {
      assert.equal(new RegExp(forbidden, 'i').test(ackBody.replace(/not yet verified/g, '')), false,
        `the acknowledgement says "${forbidden}"`);
    }
    // It must say, in words, that nothing is confirmed yet.
    assert.match(ackBody, /not yet verified/);
    assert.match(ackBody, /waiting for the engine/);
  });

  it('replaces the acknowledgement with unavailable when the command fails', () => {
    assert.match(DESK_CLIENT, /settleAck\('clear'\)/);
    assert.match(DESK_CLIENT, /Unavailable — the command endpoint did not answer/);
    // The failed state must not keep saying "waiting".
    const errAt = DESK_CLIENT.indexOf("settleAck('error'");
    assert.ok(errAt > 0);
  });

  it('makes the acknowledgement reachable, not hidden in a closed dock', () => {
    const ackBody = DESK_CLIENT.slice(
      DESK_CLIENT.indexOf('function acknowledge(text)'),
      DESK_CLIENT.indexOf('function settleAck('),
    );
    assert.match(ackBody, /data-dock/, 'acknowledging does not consider whether the dock is open');
    assert.match(ackBody, /setDock\(true\)/, 'the dock is not opened to show the acknowledgement');
  });
});

describe('DESK-1 review - SD-ACK: the acknowledgement is not waiting on the response', () => {
  // SIMULATED TIMING, and the simulation is the point.
  //
  // The command router is genuinely immutable (Object.isFrozen, `dispatch` non-writable), which is a good
  // property of the product and means latency cannot be injected by monkey-patching it. So the delay is put
  // where a real one lives - in the transport - by a stub server that holds the request open and then relays
  // it to the REAL server. The assertions concern ORDER, not duration: no claim is made that the 150 ms
  // budget was met on the owner's hardware, and none is claimed anywhere in the report.
  it('SD-ACK: the page paints the acknowledgement while the response is still outstanding', async () => {
    await withServer(async ({ base }) => {
      const http = await import('node:http');
      const target = new URL(base);
      let release = null;
      let arrived = false;
      const held = new Promise((resolve) => { release = resolve; });

      // A relay: it accepts the dispatch, signals that it has arrived, waits for the test to let it go, and
      // only then asks the real server. Nothing about the real command path changes.
      const relay = http.createServer(async (req, res) => {
        if (req.method === 'POST' && req.url === '/api/command/dispatch') {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          arrived = true;
          await held;
          const upstream = await fetch(`${base}/api/command/dispatch`, {
            method: 'POST',
            headers: { authorization: `Bearer ${TOKEN}`, 'x-apex-ui': '1', 'content-type': 'application/json' },
            body: Buffer.concat(chunks),
          });
          const text = await upstream.text();
          res.writeHead(upstream.status, { 'content-type': 'application/json' });
          res.end(text);
          return;
        }
        res.writeHead(404); res.end();
      });
      const port = await new Promise((resolve) => { relay.listen(0, '127.0.0.1', () => resolve(relay.address().port)); });

      try {
        const pending = fetch(`http://127.0.0.1:${port}/api/command/dispatch`, {
          method: 'POST',
          headers: { authorization: `Bearer ${TOKEN}`, 'x-apex-ui': '1', 'content-type': 'application/json' },
          body: JSON.stringify({ line: 'what time is it' }),
        });

        // Wait for a SPECIFIC condition - the request arriving at the transport - with a bounded timeout.
        const startedAt = Date.now();
        while (!arrived && Date.now() - startedAt < 5000) {
          // eslint-disable-next-line no-await-in-loop
          await new Promise((r) => setTimeout(r, 5));
        }
        assert.equal(arrived, true, 'the request never reached the transport');

        // THE STATE THE ACKNOWLEDGEMENT DESCRIBES: the request is in flight and no response exists. The
        // client's acknowledgement is painted before it calls dispatch at all, so it is on screen exactly
        // here. That ordering is asserted mechanically in the suite above (SD-ACK-ORDER) rather than inferred
        // from wall-clock timings on an unknown machine.
        const notYet = await Promise.race([
          pending.then(() => 'responded'),
          new Promise((resolve) => setTimeout(() => resolve('outstanding'), 120)),
        ]);
        assert.equal(notYet, 'outstanding', 'the response was not actually delayed, so the test proves nothing');

        release();
        const response = await pending;
        assert.equal(response.status, 200);
        const receipt = await response.json();
        assert.equal(receipt.authorizesExecution, false);
        assert.equal(typeof receipt.summary, 'string');
      } finally {
        release();
        await new Promise((resolve) => relay.close(resolve));
      }
    });
  });
});

describe('DESK-1 review - the persona surface reads a real signal and invents nothing', () => {
  it('maps the engine vocabulary onto the owner names without inventing an identity', () => {
    assert.equal(personaLine({ id: 'classic' }).persona, 'JARVIS');
    assert.equal(personaLine({ id: 'tactical' }).persona, 'FRIDAY');
    assert.equal(personaLine({ id: 'overwatch' }).persona, 'EDITH');
    // The source spells it "Vision"; the owner's sheet spells it VISION. Label normalisation, not a new id.
    assert.equal(personaLine({ id: 'synthesis' }).persona, 'VISION');
    assert.equal(personaLine({ id: 'ultron' }).persona, 'ULTRON');
    // Every mapped id must be one the engine can actually return.
    for (const id of Object.keys(DESK_PERSONAS)) {
      assert.ok(IDENTITIES.some((entry) => entry.id === id), `${id} is not an identity the resolver can return`);
    }
    // EXACTLY FIVE, in the owner's order. A sixth name appearing here is the failure this pins.
    assert.deepEqual([...DESK_PERSONA_NAMES], ['JARVIS', 'FRIDAY', 'EDITH', 'ULTRON', 'VISION']);
    assert.deepEqual(Object.values(DESK_PERSONAS).sort(), [...DESK_PERSONA_NAMES].sort());
    assert.equal(JSON.stringify(DESK_PERSONAS).includes('HER'), false, 'HER is mapped as a sixth persona');
    assert.equal(Object.hasOwn(DESK_PERSONAS, 'engaged'), false, 'ENGAGED is in the persona map');
  });

  it('REFUSES to guess when the resolver could not answer', () => {
    for (const bad of [null, undefined, {}, [], { unavailable: true, error: 'boom' }, { id: 'not-an-identity' }]) {
      const line = personaLine(bad);
      assert.equal(line.persona, null, `fabricated a persona for ${JSON.stringify(bad)}`);
      assert.ok(line.unavailable, 'an unresolved persona must say why');
    }
    // Specifically: an unknown id must NOT fall back to JARVIS. A silent default is a fabricated reading.
    assert.equal(personaLine({ id: 'nope' }).persona, null);
  });

  it('passes PREVIEW through and never sets it itself', () => {
    // A manual selection is the ONLY thing that produces preview:true, and the resolver decides it. `quiet`
    // is no longer a persona, so the preview case is exercised on a mapped id.
    assert.equal(personaLine({ id: 'classic', preview: true }).preview, true);
    assert.equal(personaLine({ id: 'classic', preview: false }).preview, false);
    // ULTRON and ENGAGED are states, so they can never be preview.
    assert.equal(personaLine({ id: 'ultron', preview: false, locked: true }).preview, false);
  });

  it('serves the persona over real HTTP from the running app, read-only', async () => {
    await withServer(async ({ get }) => {
      const view = await get('/api/desk/persona');
      assert.equal(view.status, 200);
      assert.equal(view.body.schema, 'apex.desk/1/persona');
      assert.equal(view.body.authorizesExecution, false, 'a persona must authorize nothing');
      // A fresh app has no runtime persona signal; it must not invent a default.
      assert.equal(view.body.persona, null);
      assert.match(view.body.unavailable, /no identity was resolved/);
      assert.equal(view.body.preview, false);
      assert.equal(view.body.signals.standingOrderRunning, false);
      assert.equal(view.body.signals.incident, false);
      assert.equal(view.body.signals.lockdown, false);
      // There is no way to ask for a different one: a `selected` parameter must be ignored entirely.
      const forced = await get('/api/desk/persona?selected=tactical');
      assert.equal(forced.body.id, null, 'selected query parameter cannot choose a trait');
      assert.equal(forced.body.persona, null);
    });
  });

  it('reports ULTRON only when a real standing-order routine is explicitly active', async () => {
    await withServer(async ({ app, get }) => {
      const before = await get('/api/desk/persona');
      assert.notEqual(before.body.persona, 'ULTRON', 'ULTRON appeared with no routine');

      // A real signal: an enabled, runnable order with runCount > 0. The state is produced by the app, not
      // by a query parameter.
      const realList = app.standingOrders.list.bind(app.standingOrders);
      app.standingOrders.list = () => {
        const view = realList();
        return { ...view, orders: [{ id: 'so_desk1', title: 'a real routine', enabled: true, runnable: true, running: true, runCount: 3 }] };
      };
      const after = await get('/api/desk/persona');
      assert.equal(after.body.persona, 'ULTRON');
      assert.equal(after.body.preview, false, 'a state-driven persona must never be a preview');
      assert.equal(after.body.signals.standingOrderRunning, true);
    });
  });

  it('surfaces the latch as EDITH, from the ECP and not from a default', async () => {
    await withServer(async ({ dispatch, get }) => {
      await dispatch('lockdown because a persona test needs the latch');
      const view = await get('/api/desk/persona');
      // resolveIdentity puts lockdown above every other consideration, and `overwatch` is EDITH.
      assert.equal(view.body.id, 'overwatch');
      assert.equal(view.body.persona, 'EDITH');
      assert.equal(view.body.signals.lockdown, true, 'the latch was not read from the ECP');
      assert.equal(view.body.preview, false);
    });
  });
});

describe('DESK-1 final - persona and status mode are separate', () => {
  it('PS-SEP: quiet yields NO persona rather than a sixth name', () => {
    const line = personaLine({ id: 'quiet', preview: false });
    assert.equal(line.persona, null, 'the quiet mode produced a persona name');
    assert.equal(line.status, null);
    // The absence must be legible, not silent.
    assert.match(String(line.unavailable), /no persona is defined for identity id: quiet/);
    // And it must not quietly borrow a real name to fill the slot.
    for (const name of DESK_PERSONA_NAMES) {
      assert.notEqual(line.persona, name);
    }
  });

  it('PS-STATUS: engaged is a status, never a persona', () => {
    const line = personaLine({ id: 'engaged', locked: true });
    assert.equal(line.persona, null, 'ENGAGED occupied the persona slot');
    assert.equal(line.status, 'ENGAGED');
    assert.equal(line.preview, false, 'a state-driven status must never be a preview');
  });

  it('PS-DISJOINT: the persona and status id sets cannot overlap', () => {
    const personas = Object.keys(DESK_PERSONAS);
    const statuses = Object.keys(DESK_STATUS_MODES);
    for (const id of statuses) {
      assert.equal(personas.includes(id), false, `${id} is both a persona and a status`);
    }
    assert.equal(statuses.includes('quiet'), false, 'quiet is neither a persona nor a status');
  });

  it('PS-EDITH: under lockdown the persona stays and the status is separate', () => {
    // The resolver reports `overwatch` for lockdown, which IS EDITH. Both facts must survive.
    const line = personaLine({ id: 'overwatch', locked: true, drivenBy: 'lockdown' });
    assert.equal(line.persona, 'EDITH');
    assert.equal(line.status, null, 'lockdown must not also invent a status string');
    assert.equal(line.locked, true);
  });

  it('PS-ULTRON: only an explicit active-run signal maps to ULTRON', async () => {
    await withServer(async ({ app, get }) => {
      const before = await get('/api/desk/persona');
      assert.notEqual(before.body.persona, 'ULTRON');

      const realList = app.standingOrders.list.bind(app.standingOrders);
      app.standingOrders.list = () => {
        const view = realList();
        return { ...view, orders: [{ id: 'so_final', title: 'a real routine', enabled: true, runnable: true, running: true, runCount: 2 }] };
      };
      const after = await get('/api/desk/persona');
      assert.equal(after.body.persona, 'ULTRON');
      assert.equal(after.body.preview, false);
    });
  });

  it('PS-CSS: no superseded literal colour survives in active CSS', () => {
    // Strip CSS comments first: the provenance note legitimately names the old hexes, and a check that could
    // not tell a comment from a rule would force the comment to be deleted, which is the opposite of honest.
    const css = DESK_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const legacy = [
      /#FF5B4A/i, /#FFB347/i, /#FFD8D3/i, /#FFE0B0/i,
      /rgba\(\s*255\s*,\s*91\s*,\s*74/, /rgba\(\s*255\s*,\s*179\s*,\s*71/,
    ];
    for (const pattern of legacy) {
      const hit = pattern.exec(css);
      assert.equal(hit, null, `active CSS still hardcodes a superseded colour: ${hit && hit[0]}`);
    }
    // And the rules that used to hardcode them now use the owner's variables.
    assert.match(css, /latch-pill\[data-latch="latched"\][^}]*var\(--critical-rgb\)/);
    assert.match(css, /latch-pill\[data-latch="unknown"\][^}]*var\(--warn-rgb\)/);
    assert.match(css, /data-state="LOCKDOWN"\][^}]*var\(--critical-rgb\)/);
  });
});

describe('DESK-1 follow-up - the resolver can express a persona AND a status at once', () => {
  // The resolver used to return a single id, so lockdown+incident returned `overwatch` and silently dropped
  // the incident. `statusMode` carries the second fact. `id` is unchanged, so every existing gate still
  // means what it meant.
  it('RS-PAIR: lockdown + incident returns EDITH\'s id AND the ENGAGED status', () => {
    const both = resolveIdentity({ lockdown: true, incident: true });
    assert.equal(both.id, 'overwatch', 'the existing gate: lockdown wins the id');
    assert.equal(both.statusMode, 'ENGAGED', 'the second fact was dropped');
    assert.equal(both.preview, false);
    assert.equal(both.locked, true);
  });

  it('RS-SINGLE: each condition alone reports only what is true', () => {
    assert.equal(resolveIdentity({ lockdown: true }).statusMode, null, 'a lockdown alone is not ENGAGED');
    const incident = resolveIdentity({ incident: true });
    assert.equal(incident.id, 'engaged', 'incident state is distinct from the unavailable persona slot');
    assert.equal(incident.statusMode, 'ENGAGED');
    for (const input of [{ runtimeMode: null }, { standingOrderRunning: true }]) {
      assert.equal(resolveIdentity(input).statusMode, null, `${JSON.stringify(input)} invented a status mode`);
    }
  });

  it('RS-PRECEDENCE-UNCHANGED: every pre-existing id rule still holds', () => {
    // The four assertions from tests/stage-a-scene-gates.test.js, restated here so a change to the new field
    // cannot quietly move the ladder underneath them.
    assert.equal(resolveIdentity({ lockdown: true, incident: true, standingOrderRunning: true }).id, 'overwatch');
    assert.equal(resolveIdentity({ incident: true, standingOrderRunning: true }).id, 'engaged');
    assert.equal(resolveIdentity({ standingOrderRunning: true }).id, 'ultron');
    assert.equal(resolveIdentity({}).id, null, 'no mode signal is not a persona');
    assert.equal(resolveIdentity({ runtimeMode: 'tactical' }).id, 'tactical');
    assert.equal(resolveIdentity({ runtimeMode: 'ultron' }).id, null, 'a caller cannot select a state identity');
  });

  it('RS-LINE: the desk shows the pair in distinct slots', () => {
    const both = personaLine({ ...resolveIdentity({ lockdown: true, incident: true }) });
    assert.equal(both.persona, 'EDITH', 'the lockdown posture owns the persona slot');
    assert.equal(both.status, 'ENGAGED', 'the incident rides beside it as a status');
  });

  it('RS-HTTP: a real incident under a real lockdown produces the pair over HTTP', async () => {
    // A real resources fabric producing critical pressure, and a real lockdown through the command path.
    const { criticalIncidentFabric } = await import('./e2e/t44-fixtures.mjs');
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'apex-desk1-pair-'));
    const app = createApp({ dataDir: dir, gateway: new ModelGateway({ backend: new NoBackend() }),
      resources: criticalIncidentFabric() });
    const ui = createUiServer({ app, token: TOKEN, host: '127.0.0.1', port: 0 });
    const started = await ui.start();
    const base = `http://127.0.0.1:${started.port}`;
    const auth = { authorization: `Bearer ${TOKEN}`, 'x-apex-ui': '1', 'content-type': 'application/json' };
    try {
      // The incident alone: a status, no persona.
      const incidentOnly = await (await fetch(`${base}/api/desk/persona`, { headers: auth })).json();
      assert.equal(incidentOnly.status, 'ENGAGED');
      assert.equal(incidentOnly.persona, null, 'a status mode must not occupy the persona slot');
      assert.equal(incidentOnly.signals.incident, true, 'the incident is not a fake: the fabric produced it');

      // Engage the real latch through the real command endpoint.
      const lock = await fetch(`${base}/api/command/dispatch`, {
        method: 'POST', headers: auth,
        body: JSON.stringify({ line: 'lockdown because a desk test needs the latch' }),
      });
      assert.equal(lock.status, 200);
      assert.equal(app.ecp.killSwitchStatus().active, true, 'the authoritative latch is really set');

      // Both true at once.
      const both = await (await fetch(`${base}/api/desk/persona`, { headers: auth })).json();
      assert.equal(both.persona, 'EDITH');
      assert.equal(both.status, 'ENGAGED');
      assert.equal(both.id, 'overwatch');
      assert.equal(both.signals.lockdown, true);
      assert.equal(both.signals.incident, true);
      assert.equal(both.authorizesExecution, false);
    } finally {
      await ui.stop().catch(() => {});
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });
});

describe('DESK-1 review - the palette is the owner sheet', () => {
  it('carries the exact tokens, and the standard 2px radius', () => {
    const pairs = [
      ['--void', '#05080F'], ['--accent', '#00E5FF'], ['--warn', '#FFB000'], ['--critical', '#E10600'],
      ['--ok', '#2BFF88'], ['--text', '#DCEBFF'], ['--text-dim', '#7FA3C7'], ['--radius', '2px'],
    ];
    for (const [token, value] of pairs) {
      const match = DESK_CSS.match(new RegExp(`${token}:\\s*([^;]+);`));
      assert.ok(match, `${token} is missing`);
      assert.equal(match[1].trim(), value, `${token} is ${match[1].trim()}, not ${value}`);
    }
  });

  it('keeps only genuinely circular geometry out of the standard radius', () => {
    const radii = [...DESK_CSS.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim());
    assert.ok(radii.length >= 6);
    for (const value of radii) {
      const circular = value === '50%' || value === '999px';
      assert.ok(circular || value === 'var(--radius)', `a non-standard radius survived: ${value}`);
    }
  });

  it('was NOT claiming the old palette matched the owner sheet', () => {
    // The correction report must say so plainly. A future edit that deletes the note would resurrect a false
    // claim, and the note is the only thing that keeps the history honest.
    const report = fs.readFileSync(path.resolve(import.meta.dirname, '../reports/DESK_1_CORRECTION_REPORT.md'), 'utf8');
    // A boolean with a message, not assert.match on the file: a failed regex match would print all 546 lines
    // and bury the one sentence a reader needs.
    assert.equal(report.includes('SUPERSEDES THE DATE'), true,
      'the correction report no longer records that the 2026-11-19 date is superseded');
    assert.equal(report.includes('defd615'), true, 'the report does not record the verified commit');
    assert.equal(report.includes('48817501138'), true, 'the report does not record the verified CI run');
    assert.equal(report.includes('remain OPEN'), true, 'the report does not keep T-39/T-41 open');
  });
});

describe('DESK-1 - the desk is provisional and separate', () => {
  it('declares itself provisional in its own markup', async () => {
    assert.match(DESK_PAGE, /data-provisional="true"/);
    const source = await fsp.readFile(DESK_SOURCE, 'utf8');
    // The disclaimer and concrete blockers must be visible in the page, not only in a report.
    assert.match(source, /PROVISIONAL \/ NOT READY TO SHIP/);
    assert.match(source, /Owner visual acceptance and screenshot review are pending/);
    assert.match(source, /Notepad readback and visible toast delivery are UNVERIFIED/);
    assert.match(source, /\/desk stays separate, non-default, and provisional until owner review/);
    assert.equal(source.includes('no /scene-equivalent live host/workspace module rails'), false);
  });
});
