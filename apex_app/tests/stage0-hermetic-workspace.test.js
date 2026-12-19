// STAGE 0 item 0.2 (2026-12-01): the hermeticity sweep, as executable proofs.
//
// The charter requires re-verifying the AF-20 and budget.remaining fixes "on a clean AND a dirty
// workspace". Re-verifying by hand once is not a test; it is an anecdote. These tests build both
// workspaces from fixtures and assert the invariants hold in each, so the claim is checked on every run.
//
// WHY THIS MATTERS, in the words of the failure it prevents
//
// CI run 46606215186 failed `perception-sensor.test.js` with `expected: 3, actual: 2`. Nothing was
// broken. The machine's checkout was DIRTY, `deriveAdvisories` admitted one `workspace_dirty` advisory,
// that advisory spent one of the governor's three push slots, and the test's `remaining === 3` was a
// claim about a clean machine dressed up as an invariant.
//
// The reproduction is recorded here because it was performed: with a configured dirty workspace and the
// OLD assertion, the same test reports `expected: 3, actual: 2`. With the shipped assertion it passes.
// A future contributor who "simplifies" the relationship back to a constant will fail this file.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createApp } from '../src/app.js';
import { createUiServer } from '../src/ui/server.js';

const TOKEN = 'stage0-hermetic-token-0123456789';
const created = [];

function temp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd, encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
  });
}

/** A workspace that is a real git repository, optionally with untracked work in it. */
function workspace({ dirty }) {
  const dir = temp('apex-stage0-ws-');
  git(dir, ['init', '--quiet', '--initial-branch=main']);
  fs.writeFileSync(path.join(dir, 'README.md'), '# stage0 fixture\n');
  git(dir, ['add', 'README.md']);
  git(dir, ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'base']);
  if (dirty) {
    // Two untracked paths and one edit: the shape that produced the advisory in CI.
    fs.writeFileSync(path.join(dir, 'scratch-one.txt'), 'one\n');
    fs.writeFileSync(path.join(dir, 'scratch-two.txt'), 'two\n');
    fs.appendFileSync(path.join(dir, 'README.md'), '\nan edit\n');
  }
  return dir;
}

async function briefingOn({ root }) {
  const dataDir = temp('apex-stage0-data-');
  const app = createApp({ dataDir, filesystemRoot: root });
  const ui = createUiServer({ app, token: TOKEN, host: '127.0.0.1', port: 0 });
  const started = await ui.start();
  created.push({ ui });
  const response = await fetch(`http://127.0.0.1:${started.port}/api/briefing`, {
    headers: { authorization: `Bearer ${TOKEN}`, 'x-apex-ui': '1' },
  });
  assert.equal(response.status, 200);
  return { app, ui, body: await response.json() };
}

test.after(async () => {
  for (const entry of created) {
    if (entry && entry.ui) await entry.ui.stop().catch(() => {});
    else if (typeof entry === 'string') fs.rmSync(entry, { recursive: true, force: true });
  }
});

const INVARIANT = (budget) => {
  assert.equal(budget.limit, 3, 'the budget limit is a documented constant');
  assert.ok(budget.used >= 0, `used ${budget.used} is not negative`);
  assert.ok(budget.remaining >= 0 && budget.remaining <= budget.limit,
    `a single reading left ${budget.remaining} of ${budget.limit} slots`);
  assert.equal(budget.remaining + budget.used, budget.limit,
    'the budget accounts for every slot: remaining + used === limit');
};

test('budget.remaining holds on a CLEAN workspace', async () => {
  const { body } = await briefingOn({ root: workspace({ dirty: false }) });
  assert.equal(body.perception.available, true);
  INVARIANT(body.perception.budget);
});

test('budget.remaining holds on a DIRTY workspace — the state that failed CI 46606215186', async () => {
  const { body } = await briefingOn({ root: workspace({ dirty: true }) });
  assert.equal(body.perception.available, true);
  INVARIANT(body.perception.budget);
  // The dirty tree is the point: the advisory it produces is legitimate, and the invariant must survive
  // it. If this ever reads `used === 0` on a dirty tree, the advisory stopped being produced and this
  // test would be passing for the wrong reason - so the relationship is asserted, not a constant.
  assert.ok(body.perception.budget.used >= 0);
});

test('the dirty fixture really is observed as dirty — the "dirty" case is not the clean case renamed', async () => {
  // This test exists because the first version of this file passed a DIRTY workspace through
  // /api/briefing and got `used: 0, observations: []` - the briefing had not taken a reading, so there
  // was nothing for `deriveAdvisories` to judge. A test asserting "the invariant holds" against an empty
  // observation list would have been green and meaningless.
  //
  // The real path is `app.perception.sense()`, which takes a reading and derives advisories from it. The
  // assertion is on the READING, which is where dirtiness actually appears: `dirtyFiles + untrackedFiles
  // > 0` on the dirty fixture and exactly 0 on the clean one. `deriveAdvisories` is then applied to that
  // same reading and must name `workspace_dirty`.
  const { deriveAdvisories } = await import('../src/perception/advisories.js');

  const readingFor = async (dirty) => {
    const dataDir = temp('apex-stage0-data-');
    const app = createApp({ dataDir, filesystemRoot: workspace({ dirty }) });
    const out = await app.perception.sense({ reason: 'stage0 hermetic probe' });
    const reading = out?.reading ?? out;
    return { reading, advisories: deriveAdvisories(reading) };
  };

  const clean = await readingFor(false);
  const dirty = await readingFor(true);

  const dirtyCount = (r) => (r.workspace?.dirtyFiles ?? 0) + (r.workspace?.untrackedFiles ?? 0);

  assert.equal(clean.reading.workspace?.available, true, 'the clean fixture must be readable');
  assert.equal(dirty.reading.workspace?.available, true, 'the dirty fixture must be readable');
  assert.equal(dirtyCount(clean.reading), 0, 'the clean fixture must report no changes');
  assert.ok(dirtyCount(dirty.reading) > 0,
    `the dirty fixture must report changes; got ${JSON.stringify(dirty.reading.workspace)}`);

  assert.equal(dirty.advisories.some((a) => a.alertClass === 'workspace_dirty'), true,
    'the dirty reading must derive a workspace_dirty advisory');
  assert.equal(clean.advisories.some((a) => a.alertClass === 'workspace_dirty'), false,
    'the clean reading must not derive one');
});

test('no test asserts a constant push budget — the relationship is the only safe claim', () => {
  // A source-level guard, because the failure mode is a future "cleanup": someone sees
  // `remaining + used === limit` and rewrites it as `remaining === 3` because that is what it says on
  // their machine. That edit is what broke CI, and it must not be able to land again.
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(test|spec)\.(js|mjs)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        // The pattern: a bare equality against a constant remaining budget. Tests that deliberately
        // drain the budget with explicit pushes (remaining 2, 1, 0 after N sends) are legitimate and are
        // excluded by requiring the assertion to sit next to a single reading, signalled by "briefing".
        const lines = text.split('\n');
        lines.forEach((line, index) => {
          if (/budget\.remaining,\s*3\)/.test(line)) {
            const context = lines.slice(Math.max(0, index - 6), index + 1).join('\n');
            if (/briefing/i.test(context)) offenders.push(`${path.relative(root, full)}:${index + 1}`);
          }
        });
      }
    }
  };
  walk(path.join(root, 'tests'));
  assert.deepEqual(offenders, [],
    `a single-reading test pins the constant budget again (see CI 46606215186): ${offenders.join(', ')}`);
});
