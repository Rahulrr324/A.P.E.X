// STAGE D CLOSURE - the attention rail, asserted without a browser.
//
// The browser walk proves it reaches the screen; this file proves the ranking is right, which is the part a
// screenshot cannot show.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  ATTENTION_SCHEMA, MAX_ITEMS, SEVERITY, TOAST_UNAVAILABLE, buildAttentionRail, forOwner,
} from '../src/ui/attention-rail.js';

/** A watchpoint ledger stand-in with the same shape `app.watchpoints.list()` returns. */
const ledger = (watchpoints) => ({ list: () => ({ watchpoints }) });
const breach = (over = {}) => ({
  watchpointId: 'wp_1', title: 'Too many external ports', metric: 'external_ports_count',
  metricLabel: 'Listening sockets on a non-loopback address', metricUnit: 'sockets',
  operator: 'gt', threshold: 0, severity: 'critical', enabled: true,
  lastState: 'breached', lastMeasuredValue: 12, sourceCapabilityId: 'system.inspect_ports', ...over,
});

describe('Stage D closure - D5-rail: the rail ranks, bounds and collapses', () => {
  it('D5-rail-schema: an empty rail has the schema, collapses, and shows nothing', () => {
    const rail = buildAttentionRail({});
    assert.equal(rail.schema, ATTENTION_SCHEMA);
    assert.equal(rail.count, 0);
    assert.equal(rail.collapsed, true, 'an empty rail must collapse, not render an empty box');
    assert.deepEqual(rail.items, []);
  });

  it('D5-rail-breach: a watchpoint breach becomes an item with why, evidence and NO CLICK', () => {
    const rail = buildAttentionRail({ watchpoints: ledger([breach()]) });
    assert.equal(rail.count, 1);
    const item = rail.items[0];
    assert.equal(item.kind, 'watchpoint');
    assert.equal(item.severity, SEVERITY.CRITICAL);
    assert.equal(item.requiresClick, false, 'an item must be a statement, not a link to chase');
    assert.ok(item.why.length > 0, 'the item does not say why it is here');
    assert.match(item.evidence, /^\/api\//, 'the item does not say where it was read from');
    assert.equal(item.measured, 12);
    assert.equal(item.threshold, 0);
  });

  it('D5-rail-limit: never more than three items, and the remainder is reported', () => {
    const many = Array.from({ length: 7 }, (_, i) => breach({ watchpointId: `wp_${i}`, title: `Watchpoint ${i}` }));
    const rail = buildAttentionRail({ watchpoints: ledger(many) });
    assert.equal(rail.items.length, MAX_ITEMS);
    assert.equal(rail.maxItems, 3);
    assert.equal(rail.totalBeforeLimit, 7);
    assert.equal(rail.hiddenByLimit, 4, 'the rail silently truncated instead of saying what it held back');
  });

  it('D5-rail-severity: items are ordered by severity, critical first', () => {
    const rail = buildAttentionRail({
      watchpoints: ledger([
        breach({ watchpointId: 'wp_a', title: 'Low one', severity: 'warning' }),
        breach({ watchpointId: 'wp_b', title: 'Critical one', severity: 'critical' }),
      ]),
    });
    assert.equal(rail.items[0].severity, SEVERITY.CRITICAL);
    assert.equal(rail.items[0].title, 'Critical one');
  });

  it('D5-rail-lockdown: a latched ECP is critical, first, and not dismissible', () => {
    const rail = buildAttentionRail({
      watchpoints: ledger([breach({ severity: 'warning' })]),
      ecp: { killSwitchStatus: () => ({ active: true, reason: 'owner command' }) },
    });
    assert.equal(rail.items[0].kind, 'lockdown');
    assert.equal(rail.items[0].severity, SEVERITY.CRITICAL);
    assert.equal(rail.items[0].dismissible, false, 'the lockdown must not be dismissible');
  });

  it('D5-rail-suppress: a dismissed class is hidden, and a critical item is never suppressed', () => {
    // Non-critical: the rule applies.
    const warning = buildAttentionRail({
      watchpoints: ledger([breach({ severity: 'warning' })]),
      dismissals: [{ alertClass: 'external_ports', revokedAt: null }],
    });
    assert.equal(warning.count, 0, 'a suppressed class was still shown');
    assert.equal(warning.suppressed, 1);
    assert.equal(warning.collapsed, true);

    // Critical: exempt, because the governor never suppresses critical classes and neither does the rail.
    const critical = buildAttentionRail({
      watchpoints: ledger([breach({ severity: 'critical' })]),
      dismissals: [{ alertClass: 'external_ports', revokedAt: null }],
    });
    assert.equal(critical.count, 1, 'a CRITICAL item was suppressed - the governor forbids that');

    // A REVOKED rule no longer suppresses.
    const revoked = buildAttentionRail({
      watchpoints: ledger([breach({ severity: 'warning' })]),
      dismissals: [{ alertClass: 'external_ports', revokedAt: '2026-11-19T00:00:00.000Z' }],
    });
    assert.equal(revoked.count, 1, 'a revoked suppression rule is still suppressing');
  });

  it('D5-rail-toast-string: the rail\'s toast failure string is the adapter\'s own', async () => {
    // The string is duplicated rather than imported so the UI does not depend on a module that spawns processes.
    // This test is what keeps the duplication honest: it imports both and compares.
    const toast = await import('../src/daemon/toast.js');
    assert.equal(TOAST_UNAVAILABLE, toast.TOAST_UNAVAILABLE,
      'the rail and the toast adapter disagree about what a failed toast is called');
  });

  it('D5-rail-toast: a failed toast is stated ON the item, not hidden', () => {
    const rail = buildAttentionRail({ watchpoints: ledger([breach()]), toastAvailable: false });
    assert.equal(rail.items[0].toast, TOAST_UNAVAILABLE);
    const delivered = buildAttentionRail({ watchpoints: ledger([breach()]), toastAvailable: true });
    assert.equal(delivered.items[0].toast, 'delivered');
  });

  it('D5-rail-degraded: an unreadable producer reports itself rather than emptying the rail', () => {
    const rail = buildAttentionRail({
      watchpoints: { list: () => { throw new Error('ledger unreadable'); } },
      ecp: { killSwitchStatus: () => ({ active: true }) },
    });
    // The lockdown still shows: one bad producer must not blind the rail to the others.
    assert.ok(rail.items.some((item) => item.kind === 'lockdown'), 'a broken producer hid a working one');
    // And the broken one is named.
    assert.deepEqual(rail.degradedSurfaces, ['watchpoints']);
    assert.ok(rail.items.some((item) => item.kind === 'degraded'));
  });

  it('D5-rail-no-raw: owner-facing text carries no raw route and no JSON punctuation', () => {
    assert.equal(forOwner('read from /api/watchpoints now'), 'read from now');
    assert.equal(forOwner('{"a":1}'), 'a 1');
    assert.doesNotMatch(forOwner('{"key": "value"}'), /[:{}[\]"]/);
    const rail = buildAttentionRail({ watchpoints: ledger([breach({ title: 'See /api/foo for detail' })]) });
    assert.doesNotMatch(rail.items[0].title, /\/api\//);
    // The evidence field is a route BY DESIGN and is the one place a path belongs.
    assert.match(rail.items[0].evidence, /^\/api\//);
  });
});
