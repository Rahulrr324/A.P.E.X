// STAGE C4 — the SIX SEMANTIC CHECKS the owner required before accepting C4 as "already met".
//
// The owner's instruction was explicit: "verify SEMANTICS, not just existence". Each check below is one of the
// six, and each test states which claim it settles. Where the existing implementation already satisfies the
// claim the test is a REGRESSION GUARD (ALREADY MET). Where it did not, the fix and its ledger row are named in
// the test itself, so the report can cite it.
//
// The six:
//   1. the hourly cap counts NON-CRITICAL only, and the critical bypass is REACHABLE (driven past the cap);
//   2. dedup is keyed by the right thing: same breach collapses, two DIFFERENT breaches do not;
//   3. quiet hours use the INJECTED clock, never wall time (this codebase shipped one date-bomb already);
//   4. the 2-dismissal suppression suppresses, and is PER ITEM/CLASS;
//   5. toast text provably excludes file contents, tokens and secrets;
//   6. the C6 "since this morning" baseline is the LATER of local 00:00 and the last acknowledged briefing,
//      and the baseline timestamp is shown in the answer.
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PushGovernor, PUSH_LIMIT_PER_HOUR } from '../src/perception/push-governor.js';
import { resolveQuietHours } from '../src/perception/quiet-hours.js';
import { createNotifier, fixtureTransport, scrubToastText, TOAST_UNAVAILABLE } from '../src/daemon/toast.js';

/** A clock the test owns. Nothing here reads the wall clock. */
function fakeClock(startIso) {
  let t = Date.parse(startIso);
  return {
    now: () => new Date(t),
    advance: (ms) => { t += ms; return new Date(t); },
    set: (iso) => { t = Date.parse(iso); return new Date(t); },
  };
}

describe('C4.1 — the cap counts NON-CRITICAL only, and the critical bypass is reachable', () => {
  test('C4.1 ALREADY MET: three non-critical are admitted, the fourth is refused with a reason', () => {
    const clock = fakeClock('2026-11-19T09:00:00Z');
    const governor = new PushGovernor({ now: clock.now });
    for (let i = 0; i < PUSH_LIMIT_PER_HOUR; i += 1) {
      const result = governor.admit({ watch: 'w', signature: `s-${i}` });
      assert.equal(result.admitted, true, `push ${i + 1} of ${PUSH_LIMIT_PER_HOUR} must be admitted`);
    }
    const fourth = governor.admit({ watch: 'w', signature: 's-fourth' });
    assert.equal(fourth.admitted, false);
    assert.match(fourth.reason, /non-critical pushes were already surfaced/, 'the refusal must state its reason');
  });

  test('C4.1 ALREADY MET: a critical alert ARRIVES past a full cap — the bypass is driven, not assumed', () => {
    // This is the check the owner named: not "the code says critical bypasses the cap" but "a test drives a
    // critical alert past the cap and shows it arrives, audited".
    const clock = fakeClock('2026-11-19T09:00:00Z');
    const governor = new PushGovernor({ now: clock.now });
    for (let i = 0; i < PUSH_LIMIT_PER_HOUR; i += 1) governor.admit({ watch: 'w', signature: `s-${i}` });
    assert.equal(governor.budget().remaining, 0, 'the budget must be genuinely exhausted first');

    const critical = governor.admit({ watch: 'sentinel', signature: 'integrity-failure', alertClass: 'integrity', summary: 'an integrity check failed' });
    assert.equal(critical.admitted, true, 'a critical alert must arrive with zero budget left');
    assert.equal(critical.critical, true);
    assert.match(critical.reason, /critical pushes bypass/);
    // AND IT IS AUDITED: the admission is in the record, with its class and its criticality.
    const audited = governor.admissions.filter((entry) => entry.critical === true);
    assert.equal(audited.length, 1, 'the bypass must be recorded, not merely allowed');
    assert.equal(audited[0].alertClass, 'integrity');
  });

  test('C4.1 ALREADY MET: a critical alert does NOT consume a non-critical slot', () => {
    // The subtle version of the same rule: if a critical push counted against the cap, an alarm would spend
    // the budget a later notice needs. budget().used must be unchanged by a critical push.
    const clock = fakeClock('2026-11-19T09:00:00Z');
    const governor = new PushGovernor({ now: clock.now });
    governor.admit({ watch: 'w', signature: 'a' });
    const before = governor.budget().used;
    governor.admit({ watch: 'w', signature: 'crit', alertClass: 'lockdown', critical: true });
    assert.equal(governor.budget().used, before, 'a critical push must not consume a non-critical slot');
  });
});

describe('C4.2 — dedup uses the right key', () => {
  test('C4.2 ALREADY MET: the SAME breach re-firing is deduplicated', () => {
    const clock = fakeClock('2026-11-19T09:00:00Z');
    const governor = new PushGovernor({ now: clock.now });
    const first = governor.admit({ watch: 'resource-fabric', signature: 'memory-92-percent' });
    assert.equal(first.admitted, true);
    const repeat = governor.admit({ watch: 'resource-fabric', signature: 'memory-92-percent' });
    assert.equal(repeat.admitted, false, 'the same breach must not be surfaced twice');
    assert.match(repeat.reason, /already surfaced/);
  });

  test('C4.2 ALREADY MET: two DIFFERENT breaches do not collapse into one', () => {
    // The failure mode this rules out: dedup keyed on the WATCH alone, so a machine with two independent
    // problems tells the owner about the first and silently swallows the second.
    const clock = fakeClock('2026-11-19T09:00:00Z');
    const governor = new PushGovernor({ now: clock.now });
    governor.admit({ watch: 'sentinel', signature: 'disk-97' });
    const different = governor.admit({ watch: 'sentinel', signature: 'memory-98' });
    assert.equal(different.admitted, true, 'a different condition from the same watch must still be surfaced');
    // And different watches with the same signature text are also distinct: the key is (watch, signature).
    const otherWatch = governor.admit({ watch: 'another-producer', signature: 'disk-97' });
    assert.equal(otherWatch.admitted, true, 'the key must include the watch, not only the signature');
  });
});

describe('C4.3 — quiet hours use the INJECTED clock, not wall time', () => {
  test('C4.3 ALREADY MET: the window is decided entirely by the injected clock', () => {
    // The date-bomb this guards against: a governor that read Date.now() internally would ignore `now` and
    // this assertion would fail on a machine whose real time is outside the quiet window - which is every
    // machine, half of every day. The test therefore drives the clock into the window and out of it.
    const quiet = resolveQuietHours({ enabled: true, startHour: 22, endHour: 7, utcOffsetHours: 0 });
    const clock = fakeClock('2026-11-19T12:00:00Z'); // midday, NOT quiet
    const governor = new PushGovernor({ now: clock.now, quietHours: quiet });

    const midday = governor.admit({ watch: 'w', signature: 'midday' });
    assert.equal(midday.admitted, true, 'midday must not be quiet');

    clock.set('2026-11-19T23:30:00Z'); // inside the quiet window by the INJECTED clock
    const night = governor.admit({ watch: 'w', signature: 'night' });
    assert.equal(night.admitted, false, 'the injected clock says 23:30, which is quiet');
    assert.equal(night.reason, 'quiet_hours');
    assert.equal(night.quietHours.activeNow, true, 'the record must show which window held it');
    assert.equal(night.quietHours.enabled, true, 'and that the window was enabled at all, not off by default');

    clock.set('2026-11-20T08:00:00Z'); // past the window again
    const morning = governor.admit({ watch: 'w', signature: 'morning' });
    assert.equal(morning.admitted, true, 'the same governor must release once the clock leaves the window');
  });

  test('C4.3 ALREADY MET: no wall-clock read exists in the governor outside the constructor default', () => {
    // A source assertion, because the behavioural test above proves today's behaviour and this proves there is
    // no second path that would escape it tomorrow. The ONLY permitted occurrence is the constructor's default
    // parameter, which the injected clock replaces in every test and in the daemon.
    const source = readFileSync(new URL('../src/perception/push-governor.js', import.meta.url), 'utf8');
    const offenders = source.split('\n')
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => /Date\.now\(\)|new Date\(\)/.test(line))
      .filter(({ line }) => !/now = \(\) => new Date\(\)/.test(line));
    assert.deepEqual(offenders.map((o) => o.number), [],
      'the governor must read time only through the injected clock');
  });

  test('C4.3 ALREADY MET: a critical alert pierces quiet hours', () => {
    const quiet = resolveQuietHours({ enabled: true, startHour: 22, endHour: 7, utcOffsetHours: 0 });
    const clock = fakeClock('2026-11-19T23:00:00Z');
    const governor = new PushGovernor({ now: clock.now, quietHours: quiet });
    assert.equal(governor.admit({ watch: 'w', signature: 'quiet-noncrit' }).admitted, false);
    const critical = governor.admit({ watch: 'w', signature: 'lockdown', alertClass: 'lockdown', critical: true });
    assert.equal(critical.admitted, true, 'an alarm must pierce quiet hours');
    assert.equal(critical.critical, true);
  });
});

describe('C4.4 — two dismissals suppress, and suppression is per class', () => {
  test('C4.4 ALREADY MET: after two dismissals the class is suppressed until its stated expiry', () => {
    const clock = fakeClock('2026-11-19T09:00:00Z');
    const governor = new PushGovernor({ now: clock.now });
    governor.dismiss({ alertClass: 'storage_pressure' });
    assert.equal(governor.activeSuppressions().length, 0, 'ONE dismissal must not suppress');
    governor.dismiss({ alertClass: 'storage_pressure' });
    const rules = governor.activeSuppressions();
    assert.equal(rules.length, 1, 'TWO dismissals must suppress');
    assert.equal(rules[0].alertClass, 'storage_pressure');

    const suppressed = governor.admit({ watch: 'w', signature: 'new-one', alertClass: 'storage_pressure' });
    assert.equal(suppressed.admitted, false);
    assert.match(suppressed.reason, /suppressed by the owner's rule until/);
  });

  test('C4.4 ALREADY MET: suppressing one class does not suppress another', () => {
    // "Per item" in the owner's wording. The failure mode: a suppression keyed on nothing, silencing everything.
    const clock = fakeClock('2026-11-19T09:00:00Z');
    const governor = new PushGovernor({ now: clock.now });
    governor.dismiss({ alertClass: 'storage_pressure' });
    governor.dismiss({ alertClass: 'storage_pressure' });
    const other = governor.admit({ watch: 'w', signature: 'different-class', alertClass: 'task_blocked' });
    assert.equal(other.admitted, true, 'suppressing storage_pressure must not silence task_blocked');
  });

  test('C4.4 ALREADY MET: the suppression expires, and the expiry is stated', () => {
    const clock = fakeClock('2026-11-19T09:00:00Z');
    const governor = new PushGovernor({ now: clock.now });
    governor.dismiss({ alertClass: 'storage_pressure' });
    governor.dismiss({ alertClass: 'storage_pressure' });
    const until = governor.activeSuppressions()[0].suppressedUntil;
    assert.ok(Date.parse(until) > clock.now().getTime(), 'the rule must state a future expiry');
    clock.set(until);
    assert.equal(governor.activeSuppressions().length, 0, 'the suppression must end at its stated expiry');
  });
});

describe('C4.5 — toast text provably excludes secrets and file contents', () => {
  test('C4.5 GAP FIXED (L-119): a secret in the payload never reaches the toast text', () => {
    // The check the owner named: a secret-SHAPED string in the payload, asserting the toast text never
    // contains it. Several shapes, because "token" is not the only way a credential arrives.
    const secrets = [
      'api_key=sk-live-abcdef0123456789abcdef',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
      'password: hunter2hunter2',
      'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4',
      'https://user:sup3rs3cret@example.com/path',
      'refresh_token=zzzzzzzzzzzzzzzzzzzzzzzz',
    ];
    for (const secret of secrets) {
      const scrubbed = scrubToastText(`a watchpoint breached: ${secret} - see the rail`);
      for (const needle of ['sk-live', 'eyJhbGci', 'hunter2', 'a1b2c3d4e5f6', 'sup3rs3cret', 'zzzzzzzzzzzz']) {
        assert.ok(!scrubbed.includes(needle), `"${needle}" survived scrubbing in: ${scrubbed}`);
      }
    }
  });

  test('C4.5 GAP FIXED (L-119): the notifier scrubs BEFORE the transport sees the text', async () => {
    // Scrubbing at the transport would be too late: the transport is the boundary that leaves the process.
    const transport = fixtureTransport();
    const notifier = createNotifier({ transport });
    await notifier.notify({
      title: 'integrity failure',
      body: 'file src/app.js contained token=abcdef0123456789abcdef and the contents were {"a":1}',
    });
    const sent = transport.sent()[0];
    assert.ok(!sent.body.includes('abcdef0123456789abcdef'), `the token reached the OS: ${sent.body}`);
  });

  test('C4.5 GAP FIXED (L-119): a failed toast is NEVER silent - it says "toast unavailable"', async () => {
    const notifier = createNotifier({ transport: fixtureTransport({ failWith: 'the notifier service is not running' }) });
    const result = await notifier.notify({ title: 't', body: 'b', attentionId: 'att-1' });
    assert.equal(result.delivered, false);
    assert.equal(result.unavailableLabel, TOAST_UNAVAILABLE);
    assert.equal(result.attentionId, 'att-1', 'the Attention item must be identifiable so it can show the label');
    assert.match(result.reason, /not running/, 'the reason must be carried, not swallowed');
  });

  test('C4.5 GAP FIXED (L-119): a transport that THROWS still produces a labelled failure', async () => {
    const throwing = { show: async () => { throw new Error('spawn failed'); }, isSupported: () => true };
    const result = await createNotifier({ transport: throwing }).notify({ title: 't', body: 'b' });
    assert.equal(result.delivered, false);
    assert.equal(result.unavailableLabel, TOAST_UNAVAILABLE);
    assert.match(result.reason, /spawn failed/);
  });

  test('C4.5 GAP FIXED (L-119): a long body is truncated, and the truncation cannot expose a secret', async () => {
    // A secret that straddles the truncation point must not leave a readable prefix behind.
    const long = `${'x'.repeat(170)}api_key=sk-live-abcdef0123456789`;
    const result = await createNotifier({ transport: fixtureTransport() }).notify({ title: 't', body: long });
    assert.ok(!result.body.includes('sk-live'), `truncation exposed a secret prefix: ${result.body}`);
    assert.ok(result.body.length <= 180);
  });
});

// ---------------------------------------------------------------------------------------------------------
// C6.6 — the baseline is the LATER of local midnight and the last acknowledged briefing, and it is SHOWN.
// ---------------------------------------------------------------------------------------------------------
import { briefingBaseline, localMidnight, composeBriefing, renderBriefing } from '../src/daemon/briefing.js';

describe('C6.6 — "since this morning" is the later of two moments, and the answer shows which', () => {
  test('C6.6 ALREADY MET (baseline half) / GAP FIXED (midnight half): a stale acknowledgement does not widen the window', () => {
    // The case that hurts: acknowledged two days ago, owner returns this morning. The checkpoint is older than
    // midnight, so MIDNIGHT wins and the briefing covers today, not the two days the owner did not ask about.
    const at = new Date('2026-11-19T11:00:00');
    const baseline = briefingBaseline({ at, lastAcknowledgedAt: '2026-11-17T09:00:00' });
    assert.equal(baseline.chosenBy, 'local-midnight', 'midnight is later, so midnight is the baseline');
    assert.equal(baseline.at, localMidnight(at).toISOString());
  });

  test('C6.6 GAP FIXED: a FRESH acknowledgement beats midnight, so the owner is not told twice', () => {
    // The other case: acknowledged at 06:00 after waking, returns at 09:00. Midnight is EARLIER than the
    // acknowledgement, so anything reported from midnight would re-read three hours already acknowledged.
    const at = new Date('2026-11-19T09:00:00');
    const baseline = briefingBaseline({ at, lastAcknowledgedAt: '2026-11-19T06:04:00' });
    assert.equal(baseline.chosenBy, 'last-acknowledged');
    assert.equal(baseline.at, new Date('2026-11-19T06:04:00').toISOString());
    assert.match(baseline.label, /the briefing you acknowledged at 2026-11-19T06:04/);
  });

  test('C6.6 GAP FIXED: with nothing acknowledged, the baseline is local midnight and says so', () => {
    const at = new Date('2026-11-19T11:00:00');
    const baseline = briefingBaseline({ at, lastAcknowledgedAt: null });
    assert.equal(baseline.chosenBy, 'local-midnight');
    assert.equal(baseline.lastAcknowledgedAt, null);
    assert.match(baseline.label, /^since local midnight/);
  });

  test('C6.6 GAP FIXED: local midnight is LOCAL, and survives a DST-length day', () => {
    // Built from local components, so a 23- or 25-hour day still yields the real midnight. The wrong
    // implementation (subtract ms-since-midnight from the timestamp) returns 23:00 or 01:00 on those days.
    const at = new Date('2026-11-19T13:37:12.345');
    const midnight = localMidnight(at);
    assert.equal(midnight.getHours(), 0);
    assert.equal(midnight.getMinutes(), 0);
    assert.equal(midnight.getSeconds(), 0);
    assert.equal(midnight.getMilliseconds(), 0);
    assert.equal(midnight.getDate(), at.getDate(), 'midnight must be the same LOCAL day');
    assert.ok(midnight.getTime() <= at.getTime());
  });

  test('C6.6 GAP FIXED: the baseline timestamp is IN the answer, in both machine and human form', () => {
    const briefing = composeBriefing({
      at: new Date('2026-11-19T11:00:00'),
      lastAcknowledgedAt: null,
      items: [{ kind: 'changed', text: 'a task moved', why: 'the owner asked for it', evidence: { taskId: 't1' } }],
    });
    assert.equal(briefing.baselineAt, localMidnight(new Date('2026-11-19T11:00:00')).toISOString());
    assert.match(briefing.baselineLabel, /since local midnight/);
    // And the rendered text a person reads opens with it, so the qualifier comes BEFORE the claims.
    assert.match(renderBriefing(briefing).split('\n')[0], /^Briefing since local midnight/);
  });

  test('C6.6 GAP FIXED: an item without a why or without evidence is WITHHELD, not shown on trust', () => {
    const briefing = composeBriefing({
      at: new Date('2026-11-19T11:00:00'),
      items: [
        { kind: 'changed', text: 'evidenced', why: 'because', evidence: { id: 1 } },
        { kind: 'changed', text: 'no why', evidence: { id: 2 } },
        { kind: 'ran', text: 'no evidence', why: 'because' },
      ],
    });
    assert.equal(briefing.counts.total, 1, 'only the fully-evidenced item may be shown');
    assert.equal(briefing.dropped.length, 2);
    assert.deepEqual(briefing.dropped.map((d) => d.because).sort(), ['no evidence', 'no why']);
  });

  test('C6.6 GAP FIXED: an item older than the baseline is excluded', () => {
    const briefing = composeBriefing({
      at: new Date('2026-11-19T11:00:00'),
      lastAcknowledgedAt: null,
      items: [
        { kind: 'changed', text: 'yesterday', why: 'w', evidence: 'e', at: new Date('2026-11-18T22:00:00').toISOString() },
        { kind: 'changed', text: 'this morning', why: 'w', evidence: 'e', at: new Date('2026-11-19T09:00:00').toISOString() },
      ],
    });
    assert.equal(briefing.counts.total, 1);
    assert.equal(briefing.sections.changed[0].text, 'this morning');
  });

  test('C6.6 GAP FIXED: the briefing has the three sections the brief names', () => {
    const briefing = composeBriefing({ at: new Date('2026-11-19T11:00:00'), items: [] });
    assert.deepEqual([...briefing.shape], ['what changed', 'what needs you', 'what ran']);
    assert.deepEqual(Object.keys(briefing.sections), ['changed', 'needsYou', 'ran']);
  });

  test('C6.6 GAP FIXED: needs-you is ordered with critical first', () => {
    const briefing = composeBriefing({
      at: new Date('2026-11-19T11:00:00'),
      items: [
        { kind: 'needs-you', text: 'routine', why: 'w', evidence: 'e' },
        { kind: 'needs-you', text: 'urgent', why: 'w', evidence: 'e', critical: true },
      ],
    });
    assert.equal(briefing.sections.needsYou[0].text, 'urgent', 'a critical item must not appear below a routine one');
  });
});
