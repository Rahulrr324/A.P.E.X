// STAGE D CLOSURE - the live command path, driven over real HTTP.
//
// The Stage D report said a language layer existed. It did not say anything called it. This file is the
// difference: every assertion below posts to the REAL `/api/command/dispatch` endpoint of a REAL server, and the
// lockdown claims are checked against the AUTHORITATIVE kill-switch state rather than against the receipt's own
// sentence. A receipt that says "clarified" while the latch engaged would pass a receipt-shaped test and fail
// this one.
//
// Nothing here touches the real APEX data directory, the real registry, or the network beyond loopback.

import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { ModelGateway, NoBackend } from '../src/model/gateway.js';
import { createUiServer } from '../src/ui/server.js';

const TOKEN = 'D5-closure-live-command-path-0123456789';

/**
 * A FRESH APP AND SERVER PER TEST.
 *
 * The ECP latch is process-wide and irreversible, so a suite that shares one app is order-dependent: the test
 * that legitimately latches `lockdown` disables every read after it, which is not a bug in the product but a bug
 * in the harness. Each test gets its own data directory, its own ECP and its own port, so the latch one test sets
 * dies with it. This costs a few hundred milliseconds and buys assertions that mean what they say.
 */
async function withServer(run) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'apex-d5-live-'));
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
  const latched = () => app.ecp.killSwitchStatus().active === true;
  try {
    return await run({ app, base, dispatch, latched, headers });
  } finally {
    await ui.stop().catch(() => {});
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

describe('Stage D closure - D5-live: a hedged lockdown does not execute through the live path', () => {
  it('D5-live-hedge: "lockdown maybe" clarifies, and the latch is NOT engaged', async () => {
    // THE REGRESSION THIS WHOLE STAGE EXISTS TO PREVENT. The exact grammar matched `lockdown` as a PREFIX, so
    // this line used to latch an irreversible lockdown. Verified twice: the receipt did not route, and the ECP
    // - which is the authority, not the receipt - never latched.
    await withServer(async ({ dispatch, latched }) => {
      assert.equal(latched(), false, 'precondition: the system starts unlocked');
      const { status, body } = await dispatch('lockdown maybe');
      assert.equal(status, 200);
      assert.equal(body.routeKind, 'clarify', 'a hedged lockdown must not route as safety');
      assert.equal(body.actionInvoked, null, 'no capability may be invoked');
      assert.equal(latched(), false, 'THE LATCH ENGAGED: a hedged act executed');
      assert.ok(body.understanding?.options?.length > 0, 'the clarification offers no answerable options');
      assert.equal(body.understanding.pending, true);
    });
  });

  it('D5-live-question: "lockdown?" clarifies, and the latch is NOT engaged', async () => {
    // The question mark was deleted by `normalize` before `isQuestionAbout` tested for it, so a question mark
    // used to be invisible. Read from the RAW line now.
    await withServer(async ({ dispatch, latched }) => {
      const { body } = await dispatch('lockdown?');
      assert.equal(body.routeKind, 'clarify');
      assert.equal(body.actionInvoked, null);
      assert.equal(latched(), false, 'a QUESTION engaged the latch');
    });
  });

  it('D5-live-reason: a safety route outranks fuzzy read words in the owner-supplied reason', async () => {
    await withServer(async ({ dispatch, latched }) => {
      const { status, body } = await dispatch('lockdown because needs attention during the release');
      assert.equal(status, 200);
      assert.equal(body.routeKind, 'safety');
      assert.equal(body.actionInvoked, 'safety.lockdown');
      assert.equal(body.verified, true);
      assert.equal(latched(), true);
    });
  });

  it('D5-live-exact: bare "lockdown" still executes exactly as before', async () => {
    // The other half, and the reason the gate is not a blanket refusal. A layer that stops everything is safe
    // and useless. Asserted against the ECP, on its own fresh app so the latch it sets cannot leak.
    await withServer(async ({ dispatch, latched }) => {
      const { status, body } = await dispatch('lockdown');
      assert.equal(status, 200);
      assert.equal(body.routeKind, 'safety');
      assert.equal(body.actionInvoked, 'safety.lockdown');
      assert.equal(body.verified, true, body.summary);
      assert.equal(latched(), true, 'the exact phrase no longer engages the latch');
    });
  });
});

describe('Stage D closure - D5-live: a typo near a state-changing phrase clarifies', () => {
  it('D5-live-typo: "lockdwn" clarifies and does not touch the latch', async () => {
    await withServer(async ({ dispatch, latched }) => {
      const before = latched();
      const { body } = await dispatch('lockdwn');
      assert.equal(body.routeKind, 'clarify');
      assert.equal(body.actionInvoked, null);
      assert.equal(body.understanding?.needsClarification, true);
      assert.equal(latched(), before, 'a one-deletion typo changed the latch state');
    });
  });
});

describe('Stage D closure - D5-live: a read answers with its evidence', () => {
  it('D5-live-read: "sense workspace" routes and answers', async () => {
    await withServer(async ({ dispatch, latched }) => {
      const { status, body } = await dispatch('sense workspace');
      assert.equal(status, 200);
      assert.equal(body.routeKind, 'sense');
      assert.equal(body.actionInvoked, 'perception.sense_host');
      assert.equal(body.verified, true, body.summary);
      assert.equal(latched(), false, 'a read must not change the latch');
    });
  });

  it('D5-live-read-catalog: the help palette reads the registry through the real endpoint', async () => {
    // "the help palette reads the registry", asserted over HTTP rather than against a module export.
    await withServer(async ({ base, headers }) => {
      const response = await fetch(`${base}/api/command/catalog`, { headers: headers() });
      assert.equal(response.status, 200);
      const catalog = await response.json();
      assert.equal(catalog.schema, 'apex.command.catalog/1');
      assert.ok(Array.isArray(catalog.capabilities), 'the catalogue carries no registry capabilities');
      assert.equal(catalog.capabilities.length, 26, 'the palette does not show the whole registry');

      const lockdown = catalog.capabilities.find((c) => c.capabilityId === 'safety.lockdown');
      assert.ok(lockdown, 'safety.lockdown is missing from the palette');
      assert.equal(lockdown.risk, 'irreversible');
      assert.ok(lockdown.evidence.startsWith('/api/'), 'a capability without its evidence route');

      // The model capability is present AND marked, so the owner is not left wondering why a line will not run.
      const model = catalog.capabilities.find((c) => c.capabilityId === 'model.required');
      assert.ok(model, 'the model requirement is not shown in the palette');
      assert.equal(model.needsModel, true);

      // And the phrase tables the bar actually matches are still there, unchanged.
      assert.ok(catalog.commands.length > 0, 'the catalogue lost its command rows');
    });
  });
});

describe('Stage D closure - D5-live: a follow-up with nothing behind it says so', () => {
  it('D5-live-undo: "undo that" with nothing to undo answers honestly', async () => {
    await withServer(async ({ dispatch, latched }) => {
      const before = latched();
      const { status, body } = await dispatch('undo that');
      assert.equal(status, 200);
      // It must NOT be routed to the mission planner, which would "interpret" an undo that has no referent.
      assert.equal(body.routeKind, 'clarify');
      assert.equal(body.actionInvoked, null, 'a follow-up with no referent invoked something');
      assert.match(body.summary, /nothing to undo/i,
        `the reply did not say there is nothing to undo: ${body.summary}`);
      // And it must not pretend the owner asked an unintelligible question.
      assert.doesNotMatch(body.summary, /registry/i, 'it blamed the registry for an empty history');
      assert.equal(latched(), before);
    });
  });
});

describe('Stage D closure - D5-live: answering a clarification by number', () => {
  it('D5-live-answer: a numbered answer resolves the question through the same endpoint', async () => {
    // The UI renders the options as buttons; this is the same path a click takes. It proves the pending question
    // lives on the server, so a refresh does not lose it and the client cannot answer something it was not asked.
    await withServer(async ({ dispatch }) => {
      // A genuinely ambiguous line: this one is a state-changing guess, so the gate holds it open rather than
      // handing it on. A nonsense line is NOT used here - it belongs to the T-29 pipeline, which interprets
      // unmatched lines, and taking that route away would be reach reduction rather than a clarification.
      const asked = await dispatch('lockdown maybe');
      const options = asked.body.understanding?.options ?? [];
      assert.ok(options.length >= 2, `a low-confidence line offered ${options.length} options, not a real choice`);

      const answered = await dispatch(String(options[0].number));
      assert.equal(answered.status, 200);
      assert.notEqual(answered.body.routeKind, 'clarify',
        `answering "${options[0].number}" asked again instead of acting: ${answered.body.summary}`);
      assert.ok(answered.body.routeKind, 'no route was reported for the chosen answer');
    });
  });

  it('D5-live-answer-range: a digit outside the menu does not answer and does not run', async () => {
    await withServer(async ({ dispatch, latched }) => {
      const asked = await dispatch('lockdown maybe');
      const count = asked.body.understanding?.options?.length ?? 0;
      assert.ok(count >= 2, `only ${count} options were offered`);
      const before = latched();
      const answered = await dispatch('9');
      assert.equal(answered.body.routeKind, 'clarify', 'an out-of-range digit was treated as an answer');
      // And the question is still open, so the owner can try again rather than being left with nothing.
      assert.equal(answered.body.understanding?.pending, true, 'the question was closed by a bad answer');
      assert.equal(latched(), before);
    });
  });
});

describe('Stage D closure - D5-owner: the owner-set harness exists and reports honestly', () => {
  it('D5-owner-not-received: with no owner set the harness says NOT RECEIVED rather than scoring nothing as a pass', async () => {
    // The failure mode this guards is subtle and worth a test: a scorer with no input that prints "0/0, 0%" reads
    // like a clean run. It has measured nothing, and an unlabelled line is not evidence.
    const { execFileSync } = await import('node:child_process');
    const output = execFileSync(process.execPath, [path.join(process.cwd(), 'tools', 'score-owner-set.mjs'), '--json'], {
      encoding: 'utf8',
      cwd: path.join(process.cwd()),
    });
    const result = JSON.parse(output);
    assert.equal(result.schema, 'apex.owner-set/1');
    // Either the file has not arrived, or it has and this assertion is the one that should be updated - the point
    // is that the status is never silently "SCORED" with no lines behind it.
    if (result.status !== 'SCORED') {
      assert.equal(result.status, 'NOT RECEIVED');
      assert.match(result.message, /NOT RECEIVED/);
      assert.equal(result.passRate, undefined, 'a not-received set must not report a pass rate');
    } else {
      assert.ok(result.totalLines > 0, 'a SCORED set must contain lines');
    }
  });

  it('D5-owner-scope: the owner set is not present in the repository yet', () => {
    // Recorded as an assertion so the day it changes is visible in the suite rather than in a memory.
    const present = existsSync(new URL('./corpus/owner.txt', import.meta.url));
    assert.equal(present, false,
      'tests/corpus/owner.txt now exists - update the report and re-run the harness');
  });
});

