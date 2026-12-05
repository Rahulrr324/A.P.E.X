// The listing refresh used to erase a verification the panel had already displayed.
//
// FOUND BY: t39-workshop-apply-rollback failing at `toHaveText('not checked')` on CI run 47053109749. The
// first reading is "a flaky timing assertion". It was not. The panel re-renders the candidate list from a
// listing row, and that row's verification object was built WITHOUT the field the badge reads:
//
//     verification: record.verified === true ? { passed: true, fromListing: true } : null
//     const verified = candidate.verification && candidate.verification.verified === true;
//
// So `verified` was `undefined`, the badge rendered "not checked", and the owner was told that a
// candidate the panel had just reported as verified had never been checked. The suite's assertion was
// right and the product was wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(appRoot, 'src', 'ui', 'assets.js'), 'utf8');

/** The badge's own predicate, copied from the renderer so a change to either side fails here. */
function badgeFor(candidate) {
  const verified = candidate.verification && candidate.verification.verified === true;
  const failed = candidate.verification && candidate.verification.verified === false;
  return verified ? 'verified' : failed ? 'not verified' : 'not checked';
}

test('a listing row for a verified candidate renders as verified', () => {
  // The shape the listing merge builds. If this object loses `verified`, a verified candidate renders as
  // "not checked" - the bug.
  const row = { verification: { verified: true, passed: true, fromListing: true } };
  assert.equal(badgeFor(row), 'verified');
});

test('a listing row for an unverified candidate renders as not checked', () => {
  assert.equal(badgeFor({ verification: null }), 'not checked');
});

test('BROKEN FIXTURE: the old shape { passed: true } renders as "not checked"', () => {
  // This is the regression, stated as a test: the old object is exactly what made t39 fail.
  assert.equal(badgeFor({ verification: { passed: true, fromListing: true } }), 'not checked',
    'if this ever returns "verified" the source and the predicate have diverged');
});

test('the listing merge carries the verified flag the badge reads', () => {
  assert.match(
    source,
    /verification: record\.verified === true \? \{ verified: true, passed: true, fromListing: true \} : null/,
    'the listing merge must carry `verified`; without it the badge silently reports "not checked"',
  );
});

test('the renderer and this test agree on the predicate', () => {
  assert.match(source, /const verified = candidate\.verification && candidate\.verification\.verified === true;/,
    'the renderer must read verification.verified - the field this test exercises');
});
