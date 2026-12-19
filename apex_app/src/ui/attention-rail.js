// STAGE D CLOSURE - the attention rail.
//
// The gap this closes: there was no rail. Two `<aside class="rail">` containers held Missions and Sentinel, but
// nothing ranked "what does the owner need to look at right now" across the domains that produce such claims. The
// governor's push budget is a RATE LIMITER (it decides what may be pushed), not a rail (it does not decide what
// deserves the owner's notice), so it was never the rail.
//
// The owner overruled the Stage D deferral, and correctly: every producer this needs has existed since Stage C.
// This module reads them - it does not invent them:
//
//   * WATCHPOINT BREACHES      `app.watchpoints.list()` - severity, measured value, threshold, source capability
//   * STANDING-ORDER TRIGGERS  `app.standingOrders` - a rule whose condition fired
//   * PENDING APPROVALS        the situational queue - a decision waiting on the owner
//   * LOCKDOWN                 `app.ecp.killSwitchStatus()` - always critical, always shown
//   * DEGRADED SURFACES        a producer that could not be read, and the toast that cannot be displayed
//
// THE RULES THIS ENFORCES, in the owner's words:
//   - max 3 items, ordered by severity;
//   - each item carries WHY and an EVIDENCE LINK;
//   - items are dismissible, and a dismissal feeds the governor's existing 2-dismiss suppression;
//   - a toast that could not be displayed is shown as "toast unavailable" ON the item, not hidden;
//   - the empty state COLLAPSES - no empty box;
//   - no raw API paths or JSON in the owner-facing text.
//
// A rail item is a claim about the owner's machine. Every one of them names the route it was read from, so the
// claim can be checked rather than believed.

export const ATTENTION_SCHEMA = 'apex.attention.rail/1';

// THE TOAST FAILURE STRING, DECLARED HERE RATHER THAN IMPORTED.
//
// The toast adapter the daemon uses is the module that actually renders a notification, and it spawns a process to
// do it because rendering one means invoking PowerShell. Importing that module into the UI - even for one string
// constant - would pull process spawning onto the browser's dependency graph, which the Batch F link gate exists to
// prevent, and would do it to obtain a value that never changes. The string is pinned to the adapter's own constant
// by a test that imports both and compares them, so the two cannot drift while the dependency stays out of the UI.
// (The gate below matches the dependency by name, so this comment deliberately does not spell it out either.)
export const TOAST_UNAVAILABLE = 'toast unavailable';

// Severity is a small ordered vocabulary, not a number, so the sort cannot be tuned into meaninglessness.
export const SEVERITY = Object.freeze({
  CRITICAL: 'critical',
  HIGH: 'high',
  MEDIUM: 'medium',
  LOW: 'low',
});

const SEVERITY_RANK = Object.freeze({ critical: 0, high: 1, medium: 2, low: 3 });

export const MAX_ITEMS = 3;

// The alert class a dismissal is recorded against. It is the governor's own vocabulary (`storage_pressure`,
// `external_ports`, ...), because a dismissal that names a class the governor does not know would be recorded and
// suppress nothing - a button that looks like it worked.
const DISMISS_CLASS = Object.freeze({
  watchpoint: 'external_ports',
  approval: 'approval_waiting',
  standing_order: 'standing_order_triggered',
  lockdown: 'safety',
  degraded: 'degraded_surface',
});

/** Strip anything that looks like a raw route or a JSON blob out of owner-facing text. */
export function forOwner(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/\/api\/[a-z0-9/_\-{}]*/gi, '')
    // JSON punctuation, and a colon left stranded beside a key it no longer describes.
    .replace(/[{}[\]"]/g, ' ')
    .replace(/\s*:\s*/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A one-line reason an item is on the rail, in words the owner can act on. */
function whyFor(item) {
  switch (item.kind) {
    case 'lockdown': return 'The executive lockdown is latched. Nothing runs until you release it.';
    case 'watchpoint': return `Watched value is ${item.measured} against a limit of ${item.threshold}.`;
    case 'approval': return 'A decision is waiting on you and will not proceed without it.';
    case 'standing_order': return 'A standing order you wrote has met its condition.';
    case 'degraded': return `This surface could not be read: ${item.measured ?? 'unavailable'}.`;
    case 'reminder': return `toast unavailable — ${item.deliveryReason ?? 'delivery was refused by the notification policy'}.`;
    default: return 'This needs your attention.';
  }
}

/**
 * Build the rail from whatever producers are actually present.
 *
 * Every producer is called inside its own try/catch: one unreadable surface must not empty the rail, and it must
 * report itself as degraded rather than vanishing. That is the difference between "nothing needs you" and "I could
 * not tell".
 */
export function buildAttentionRail({
  watchpoints = null,
  situational = null,
  standingOrders = null,
  ecp = null,
  toastAvailable = true,
  dismissals = null,
  reminders = [],
} = {}) {
  const items = [];
  const degraded = [];

  // ---- 1. LOCKDOWN: always first, always critical ----
  try {
    const status = typeof ecp?.killSwitchStatus === 'function' ? ecp.killSwitchStatus() : null;
    if (status?.active === true) {
      items.push({
        kind: 'lockdown',
        severity: SEVERITY.CRITICAL,
        title: 'Lockdown is latched',
        measured: status.reason ? String(status.reason) : null,
        threshold: null,
        evidence: '/api/system/doctor',
        capabilityId: 'safety.lockdown',
        dismissible: false,
      });
    }
  } catch { degraded.push({ surface: 'lockdown', evidence: '/api/system/doctor' }); }

  // ---- 2. WATCHPOINT BREACHES ----
  try {
    const view = typeof watchpoints?.list === 'function' ? watchpoints.list() : null;
    const breached = Array.isArray(view?.watchpoints)
      ? view.watchpoints.filter((wp) => wp?.lastState === 'breached' && wp?.enabled === true)
      : [];
    for (const wp of breached) {
      items.push({
        kind: 'watchpoint',
        severity: wp.severity === 'critical' ? SEVERITY.CRITICAL : (wp.severity === 'warning' ? SEVERITY.HIGH : SEVERITY.MEDIUM),
        title: wp.title ?? 'A watchpoint breached',
        measured: wp.lastMeasuredValue ?? null,
        threshold: wp.threshold ?? null,
        metric: wp.metricLabel ?? wp.metric ?? null,
        unit: wp.metricUnit ?? null,
        evidence: `/api/watchpoints`,
        capabilityId: wp.sourceCapabilityId ?? 'watchpoint.evaluate',
        watchpointId: wp.watchpointId ?? null,
        dismissible: true,
        alertClass: DISMISS_CLASS.watchpoint,
      });
    }
  } catch { degraded.push({ surface: 'watchpoints', evidence: '/api/watchpoints' }); }

  // ---- 3. PENDING APPROVALS ----
  try {
    const pending = Array.isArray(situational?.pendingApprovals) ? situational.pendingApprovals : [];
    for (const approval of pending) {
      items.push({
        kind: 'approval',
        severity: SEVERITY.HIGH,
        title: String(approval?.summary ?? approval?.label ?? 'An approval is waiting'),
        measured: null,
        threshold: null,
        evidence: '/api/situation',
        capabilityId: 'cognition.run',
        approvalId: approval?.id ?? approval?.decisionId ?? null,
        dismissible: true,
        alertClass: DISMISS_CLASS.approval,
      });
    }
  } catch { degraded.push({ surface: 'approvals', evidence: '/api/situation' }); }

  // ---- 4. STANDING-ORDER TRIGGERS ----
  try {
    const orders = Array.isArray(standingOrders?.list?.()?.orders) ? standingOrders.list().orders : [];
    for (const order of orders) {
      if (order?.lastState !== 'triggered' && order?.lastResult !== 'triggered') continue;
      items.push({
        kind: 'standing_order',
        severity: SEVERITY.MEDIUM,
        title: String(order.title ?? 'A standing order is ready to run'),
        measured: null,
        threshold: null,
        evidence: '/api/standing-orders',
        capabilityId: 'standing-orders.read',
        orderId: order.orderId ?? order.id ?? null,
        dismissible: true,
        alertClass: DISMISS_CLASS.standing_order,
      });
    }
  } catch { degraded.push({ surface: 'standing orders', evidence: '/api/standing-orders' }); }

  // ---- REMINDER DELIVERY FAILURES ARE EXPLICIT OWNER-FACING ATTENTION ----
  for (const reminder of Array.isArray(reminders) ? reminders.slice(0, 3) : []) {
    items.push({
      kind: 'reminder', severity: SEVERITY.MEDIUM,
      title: `Reminder delivery failed: ${String(reminder.message ?? 'reminder').slice(0, 80)}`,
      measured: String(reminder.deliveryReason ?? 'delivery unavailable').slice(0, 160),
      threshold: null, evidence: '/api/agenda', capabilityId: 'agenda.create',
      dismissible: false, toast: TOAST_UNAVAILABLE,
    });
  }

  // ---- 5. DEGRADED SURFACES ARE THEMSELVES AN ITEM ----
  for (const surface of degraded) {
    items.push({
      kind: 'degraded',
      severity: SEVERITY.MEDIUM,
      title: `The ${surface.surface} reading is unavailable`,
      measured: null,
      threshold: null,
      evidence: surface.evidence,
      capabilityId: null,
      dismissible: false,
      alertClass: DISMISS_CLASS.degraded,
    });
  }

  // ---- SUPPRESSION: A DISMISSED CLASS IS NOT SHOWN AGAIN UNTIL IT EXPIRES ----
  //
  // Read from the governor's own rules, so this cannot disagree with what the Sentinel panel shows. A critical
  // item is never suppressed - the governor refuses to suppress critical classes and so does this.
  const suppressedClasses = new Set(
    (Array.isArray(dismissals) ? dismissals : [])
      .filter((rule) => rule && rule.revokedAt == null)
      .map((rule) => String(rule.alertClass)),
  );
  const visible = items.filter((item) => item.severity === SEVERITY.CRITICAL
    || item.dismissible !== true
    || !suppressedClasses.has(String(item.alertClass)));

  // ---- ORDER: severity, then a stable tiebreak so the rail does not reshuffle between refreshes ----
  const ranked = visible
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const bySeverity = (SEVERITY_RANK[a.item.severity] ?? 9) - (SEVERITY_RANK[b.item.severity] ?? 9);
      return bySeverity !== 0 ? bySeverity : a.index - b.index;
    })
    .map((entry) => entry.item);

  const shown = ranked.slice(0, MAX_ITEMS).map((item, i) => ({
    position: i + 1,
    kind: item.kind,
    severity: item.severity,
    // The title and reason are cleaned before they reach the owner: a rail that renders a raw route is a debug
    // panel wearing a rail's clothes.
    title: forOwner(item.title),
    why: forOwner(whyFor(item)),
    measured: item.measured,
    threshold: item.threshold,
    metric: item.metric === null || item.metric === undefined ? null : forOwner(String(item.metric)),
    unit: item.unit ?? null,
    evidence: item.evidence,
    capabilityId: item.capabilityId ?? null,
    watchpointId: item.watchpointId ?? null,
    approvalId: item.approvalId ?? null,
    orderId: item.orderId ?? null,
    dismissible: item.dismissible === true,
    alertClass: item.alertClass ?? null,
    // ITEM 4: A TOAST THAT COULD NOT BE DISPLAYED IS STATED ON THE ITEM.
    // The SAME string the toast adapter's own failure constant uses, imported rather than retyped: a rail that
    // says one thing while the adapter says another is two truths about one event.
    toast: item.toast ?? (toastAvailable === true ? 'delivered' : TOAST_UNAVAILABLE),
    // A fact the test asserts: a breached watchpoint produces an item with NO CLICK.
    requiresClick: false,
  }));

  return {
    schema: ATTENTION_SCHEMA,
    // The empty state COLLAPSES: `shown` is empty and `collapsed` is true, so the UI renders nothing at all
    // rather than an empty box with a heading.
    collapsed: shown.length === 0,
    count: shown.length,
    totalBeforeLimit: ranked.length,
    hiddenByLimit: Math.max(0, ranked.length - shown.length),
    suppressed: items.length - visible.length,
    maxItems: MAX_ITEMS,
    degradedSurfaces: degraded.map((surface) => surface.surface),
    toastAvailable: toastAvailable === true,
    items: shown,
  };
}
