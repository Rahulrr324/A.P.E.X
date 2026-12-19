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
  // A ledger row carries the FLAG and no record. The renderer consults it so that a candidate the ledger
  // calls verified is not shown as "not checked" - t39's bug - without inventing a record to say it.
  const fromListing = candidate.verification === null && candidate.verifiedFromListing === true;
  return verified || fromListing ? 'verified' : failed ? 'not verified' : 'not checked';
}

/** The counts line, reduced to the question this file asks: does it print a number it does not have? */
function countsLineFor(candidate) {
  if (!candidate.verification) return null;
  const parser = candidate.verification.parser ?? null;
  const hasCounts = Number.isFinite(Number(candidate.verification.passed))
    && Number.isFinite(Number(candidate.verification.total));
  if (parser === null && !hasCounts) return 'verified; this page has no record of what the checks were';
  return 'parser ' + (parser?.kind ?? 'n/a') + ' · ran ' + (parser?.ran === true ? 'yes' : 'no')
    + ' · exit ' + (parser?.exitCode === null || parser?.exitCode === undefined ? 'n/a' : parser.exitCode)
    + ' · ' + (hasCounts
      ? candidate.verification.passed + '/' + candidate.verification.total + ' checks passed'
      : 'checks passed: not reported');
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
  // THIS TEST USED TO PIN A DEFECT.
  //
  // It matched the merge's stub literal exactly - `{ verified: true, passed: true, fromListing: true }` - so
  // it failed the moment that stub was removed, even though removing it was the fix. A test that freezes an
  // implementation cannot tell a regression from a repair.
  //
  // The intent is kept and asserted directly: a candidate hydrated from the ledger must render as verified
  // (t39's bug was it rendering "not checked"), and it must do so WITHOUT carrying a fake record, because
  // the renderer prints `passed + '/' + total` and a stub with no counts printed "true/undefined".
  const listedVerified = { verification: null, verifiedFromListing: true };
  assert.equal(badgeFor(listedVerified), 'verified',
    'a ledger-verified candidate must not render as "not checked"');
  assert.equal(listedVerified.verification, null,
    'the listing must not manufacture a verification record to reach that badge');
  // The source carries the flag rather than the stub.
  assert.match(source, /verifiedFromListing: record\.verified === true/,
    'the listing merge must carry the ledger flag');
  assert.ok(!/verification: record\.verified === true \? \{ verified: true, passed: true/.test(source),
    'the strict-record stub must not return: it renders "true/undefined checks passed"');
});

test('a verification with no counts never prints a count', () => {
  // The visible symptom, stated as a test: the old stub produced exactly this string on screen.
  const stub = { verification: { verified: true, passed: true, fromListing: true } };
  assert.equal(badgeFor(stub), 'verified');
  const line = countsLineFor(stub);
  assert.ok(!/undefined|NaN|true\//.test(line), 'the counts line printed a non-number: ' + line);
  assert.equal(line, 'verified; this page has no record of what the checks were');
  // And a real record still prints its real counts.
  const real = { verification: { verified: true, passed: 12, total: 12, parser: { kind: 'node', ran: true, exitCode: 0 } } };
  assert.match(countsLineFor(real), /12\/12 checks passed/);
});

test('the renderer and this test agree on the predicate', () => {
  assert.match(source, /const verified = candidate\.verification && candidate\.verification\.verified === true;/,
    'the renderer must read verification.verified - the field this test exercises');
});
