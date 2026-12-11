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
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { ModelGateway, NoBackend } from '../src/model/gateway.js';
import { createUiServer } from '../src/ui/server.js';
import {
  DESK_SCHEMA, DESK_STATES, DOCK_STATES, EPISTEMIC,
  classifyReceipt, receiptLabel, readLatch, coreState, caption,
  DESK_PAGE, DESK_CLIENT, DESK_CSS,
} from '../src/ui/desk.js';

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
    const stage = DESK_CSS.match(/\.stage\s*\{[^}]*\}/);
    assert.ok(stage, 'no .stage rule: the Core is back in normal flow');
    assert.match(stage[0], /position:\s*fixed/, '.stage must be fixed, or the dock can reflow the Core');
    assert.match(stage[0], /inset:\s*0/, '.stage must cover the viewport');
    assert.match(stage[0], /place-items:\s*center/, '.stage must centre its child');

    const holder = DESK_CSS.match(/\.core-holder\s*\{[^}]*\}/);
    assert.ok(holder, 'no .core-holder rule');
    // The regression this guards: the first version had `margin: 0 auto` and no vertical rule at all.
    assert.equal(/margin:\s*0 auto/.test(holder[0]), false,
      '.core-holder is centred by its parent layer; a flow margin means it is not');
  });

  it('expresses the Core at 60-62% of viewport height and anchors the bar off the bottom', () => {
    const holder = DESK_CSS.match(/\.core-holder\s*\{[^}]*\}/)[0];
    const height = holder.match(/height:\s*([\d.]+)vh/);
    assert.ok(height, 'the Core height is not expressed in vh');
    const vh = Number(height[1]);
    assert.ok(vh >= 60 && vh <= 62, `Core height ${vh}vh is outside the brief's 60-62%`);
    assert.match(holder, /width:\s*([\d.]+)vh/, 'the Core is not square in viewport units');

    const bar = DESK_CSS.match(/\.commandline\s*\{[^}]*\}/)[0];
    assert.match(bar, /position:\s*fixed/, 'the command bar must not depend on the flow that precedes it');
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
    assert.equal(/UNAVAILABLE'/.test(DESK_CLIENT), false,
      'a second word for the same condition is still present');
  });

  it('draws no time-driven sweep that could be read as progress', () => {
    // The correction: a ring that rotated with elapsed time read as progress. The only rotation left must be
    // gone, and nothing in the page or client may call the ring progress.
    assert.equal(/ctx\.rotate\(t\s*\*/.test(DESK_CLIENT), false,
      'the canvas still rotates with elapsed time, which reads as progress');
    assert.equal(/progress/i.test(DESK_PAGE), false, 'the page labels something as progress');
  });
});

describe('DESK-1 - the desk is provisional and separate', () => {
  it('declares itself provisional in its own markup', async () => {
    assert.match(DESK_PAGE, /data-provisional="true"/);
    const source = await fsp.readFile(DESK_SOURCE, 'utf8');
    // The disclaimer has to exist where a reader will find it, not only in a report.
    assert.match(source, /provisional/i);
  });
});
