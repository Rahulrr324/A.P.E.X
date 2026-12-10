// STAGE C6 — the briefing on return.
//
// "After absence, APEX composes a tactical summary (what changed, what needs you, what ran) with why +
// evidence per item; 'since this morning' = the later of local 00:00 and the last owner-acknowledged briefing,
// baseline timestamp shown in the answer."
//
// THE BASELINE RULE IS THE WHOLE OF THIS MODULE'S RISK. The existing checkpoint delta (`briefingDelta`) uses the
// last acknowledged briefing as its only reference point. That is one half of the rule. The other half - local
// midnight - matters in exactly the case that hurts: an owner who acknowledges a briefing at 09:00, leaves for
// two days, and comes back at 11:00. The checkpoint was written two days ago, so a delta from it reports two
// days of change while the owner asked about this morning. Conversely, an owner who acknowledges at 06:00 and
// returns at 09:00 gets a checkpoint NEWER than midnight, and reporting from midnight would re-read three
// hours the owner has already been told about.
//
// So: baseline = max(local midnight today, last acknowledged briefing). Whichever is later. And the answer
// SHOWS the timestamp it used and NAMES WHICH RULE CHOSE IT, because "since when" is the first thing a reader
// asks and the second thing a briefing forgets to say.

export const BRIEFING_SCHEMA = 'apex.briefing-on-return/1';

/**
 * Local midnight for the moment given, in the LOCAL timezone.
 *
 * Built from local components rather than by subtracting milliseconds from the timestamp: a day containing a
 * DST transition is 23 or 25 hours long, and `at - msSinceMidnight` is wrong on both of those days. This is
 * the same class of mistake as the date-bomb the push governor carries a test for.
 */
export function localMidnight(at) {
  const moment = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(moment.getTime())) throw new TypeError('localMidnight needs a valid date');
  const midnight = new Date(moment.getFullYear(), moment.getMonth(), moment.getDate(), 0, 0, 0, 0);
  return midnight;
}

/**
 * The baseline for "since this morning", and the reason for it.
 *
 * Returns the timestamp PLUS which of the two rules won, so the briefing can say "since local midnight" or
 * "since the briefing you acknowledged at 06:04" rather than a bare timestamp the reader has to interpret.
 */
export function briefingBaseline({ at = new Date(), lastAcknowledgedAt = null } = {}) {
  const moment = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(moment.getTime())) throw new TypeError('the briefing needs a valid moment');
  const midnight = localMidnight(moment);
  let acknowledged = null;
  if (lastAcknowledgedAt !== null && lastAcknowledgedAt !== undefined) {
    const parsed = lastAcknowledgedAt instanceof Date ? lastAcknowledgedAt : new Date(lastAcknowledgedAt);
    // An unparseable acknowledgement is DROPPED rather than coerced to now or to epoch. Coercing it to epoch
    // would silently widen the window to "all of history"; coercing it to now would empty the briefing while
    // looking healthy.
    if (!Number.isNaN(parsed.getTime())) acknowledged = parsed;
  }
  if (acknowledged === null || acknowledged.getTime() <= midnight.getTime()) {
    return Object.freeze({
      at: midnight.toISOString(),
      localMidnight: midnight.toISOString(),
      lastAcknowledgedAt: acknowledged === null ? null : acknowledged.toISOString(),
      chosenBy: 'local-midnight',
      label: `since local midnight (${midnight.toISOString()})`,
    });
  }
  return Object.freeze({
    at: acknowledged.toISOString(),
    localMidnight: midnight.toISOString(),
    lastAcknowledgedAt: acknowledged.toISOString(),
    chosenBy: 'last-acknowledged',
    label: `since the briefing you acknowledged at ${acknowledged.toISOString()}`,
  });
}

/**
 * Compose the briefing.
 *
 * Three sections, because the brief names three: what changed, what needs you, what ran. Every item carries a
 * `why` and an `evidence` pointer, and an item without evidence is DROPPED rather than shown on trust - the
 * same rule the rest of this system applies to a number without a source.
 *
 * `items` is an array of candidate entries:
 *   { kind, text, why, evidence, at?, critical? }
 */
export function composeBriefing({
  at = new Date(), lastAcknowledgedAt = null, items = [], acknowledgementRung = null,
} = {}) {
  const baseline = briefingBaseline({ at, lastAcknowledgedAt });
  const baselineMs = Date.parse(baseline.at);
  const kept = [];
  const dropped = [];
  for (const item of items) {
    if (typeof item?.why !== 'string' || item.why.trim().length === 0) {
      dropped.push({ ...item, droppedBecause: 'no why' });
      continue;
    }
    if (item.evidence === null || item.evidence === undefined
      || (typeof item.evidence === 'string' && item.evidence.trim().length === 0)) {
      dropped.push({ ...item, droppedBecause: 'no evidence' });
      continue;
    }
    // An item older than the baseline is not part of "since" anything the owner asked about.
    if (item.at !== undefined && item.at !== null) {
      const itemMs = Date.parse(item.at);
      if (Number.isFinite(itemMs) && itemMs < baselineMs) continue;
    }
    kept.push(item);
  }

  const section = (kindTest) => kept.filter(kindTest);
  const changed = section((item) => item.kind === 'changed');
  const needsYou = section((item) => item.kind === 'needs-you').sort((a, b) => Number(b.critical === true) - Number(a.critical === true));
  const ran = section((item) => item.kind === 'ran');

  const count = (list) => list.length;
  const summary = count(kept) === 0
    ? `Nothing has changed ${baseline.label}.`
    : `${count(changed)} changed, ${count(needsYou)} need you, ${count(ran)} ran ${baseline.label}.`;

  return Object.freeze({
    schema: BRIEFING_SCHEMA,
    at: (at instanceof Date ? at : new Date(at)).toISOString(),
    // THE BASELINE IS IN THE ANSWER, TWICE: as the machine-readable field and as the sentence a person reads.
    baseline,
    baselineAt: baseline.at,
    baselineLabel: baseline.label,
    // A briefing composed before the owner has acknowledged anything says so, rather than implying a delta.
    ...(acknowledgementRung === null ? {} : { acknowledgementRung }),
    sections: Object.freeze({
      changed: Object.freeze(changed.map(freezeItem)),
      needsYou: Object.freeze(needsYou.map(freezeItem)),
      ran: Object.freeze(ran.map(freezeItem)),
    }),
    counts: Object.freeze({ changed: count(changed), needsYou: count(needsYou), ran: count(ran), total: count(kept) }),
    // Shown, not hidden: an item that could not be evidenced is listed with its reason so the owner can see
    // that the briefing is shorter than the machine's state.
    dropped: Object.freeze(dropped.map((entry) => Object.freeze({ kind: entry.kind ?? null, text: entry.text ?? null, because: entry.droppedBecause }))),
    summary,
    // The three sections this briefing is FOR, stated so a reader can check the shape.
    shape: Object.freeze(['what changed', 'what needs you', 'what ran']),
  });
}

function freezeItem(item) {
  return Object.freeze({
    kind: item.kind, text: String(item.text ?? ''), why: String(item.why),
    evidence: item.evidence, at: item.at ?? null, critical: item.critical === true,
  });
}

/** The text form a CLI prints. The baseline sentence leads, because it qualifies everything after it. */
export function renderBriefing(briefing) {
  const lines = [];
  lines.push(`Briefing ${briefing.baselineLabel}`);
  lines.push(`  ${briefing.summary}`);
  const emit = (title, list) => {
    if (list.length === 0) return;
    lines.push(`  ${title}:`);
    for (const item of list) {
      lines.push(`    - ${item.text}`);
      lines.push(`      why: ${item.why}`);
      lines.push(`      evidence: ${typeof item.evidence === 'string' ? item.evidence : JSON.stringify(item.evidence)}`);
    }
  };
  emit('WHAT CHANGED', briefing.sections.changed);
  emit('NEEDS YOU', briefing.sections.needsYou);
  emit('WHAT RAN', briefing.sections.ran);
  if (briefing.dropped.length > 0) {
    lines.push(`  withheld (${briefing.dropped.length}): ${briefing.dropped.map((d) => `${d.text ?? d.kind ?? '?'} (${d.because})`).join('; ')}`);
  }
  return lines.join('\n');
}
