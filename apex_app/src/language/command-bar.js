// PRIORITY 1 — Command bar: deterministic language layer and real handlers.
//
// Replaces any generic "phrase becomes mission" fallback with deterministic intent parsing and
// explicit, real handlers:
//   1. "What is using my CPU?"         -> real OS/process-data adapter with measurement source & window
//   2. "Remind me in 2 minutes to ..." -> persistent reminder + real toast delivery, no duplicates
//   3. "What changed since this morning?" -> real baseline timestamp/timezone + timestamped changes
//   4. "Type this in Notepad: hello"   -> guarded SendInput capability (Priority 2), fail-closed
//
// Unsupported, ambiguous, unavailable, or no-op requests explain what is unsupported or ask a
// clarifying question. Never creates a generic mission and never reports "Run completed" unless a
// real handler completed the requested action.

import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ProcessPortInspector } from '../perception/process-port-inspector.js';
import { createNotifier, defaultToastTransport } from '../daemon/toast.js';

export const COMMAND_BAR_SCHEMA = 'apex.command-bar/1';
export const ACK_TARGET_MS = 150;

const UNIT_MS = Object.freeze({
  s: 1_000,
  sec: 1_000,
  secs: 1_000,
  second: 1_000,
  seconds: 1_000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
});

function atomicWriteJson(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, filePath);
}

/**
 * Deterministic intent parser for the command bar.
 * Returns { kind: 'supported' | 'ambiguous' | 'unsupported', intent, slots, clarification? }.
 */
export function parseCommandBarIntent(utterance, { now = () => Date.now() } = {}) {
  const raw = typeof utterance === 'string' ? utterance.trim() : '';
  if (!raw) {
    return {
      kind: 'ambiguous',
      intent: null,
      slots: {},
      clarification: 'What would you like me to do? Supported commands: CPU usage, reminders, changes since morning baseline, or guarded typing into an armed app.',
    };
  }
  const lower = raw.toLowerCase().replace(/\s+/g, ' ');

  // 1. CPU usage
  if (
    /^what(?:'s| is) using (?:my )?cpu\??$/.test(lower)
    || /^(?:which|what) process is using (?:my )?cpu\??$/.test(lower)
    || /^(?:show )?top cpu process\??$/.test(lower)
  ) {
    return { kind: 'supported', intent: 'cpu.top_process', slots: {} };
  }

  // 2. Reminders: "Remind me in 2 minutes to stretch"
  const remindMatch = /^remind me in (\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours)\s+to\s+(.+)$/i.exec(raw);
  if (remindMatch) {
    const amount = Number(remindMatch[1]);
    const unit = remindMatch[2].toLowerCase();
    const message = remindMatch[3].trim();
    if (!Number.isFinite(amount) || amount <= 0 || !message) {
      return {
        kind: 'ambiguous',
        intent: 'reminder.schedule',
        slots: {},
        clarification: 'Specify a positive duration and reminder text, e.g. "Remind me in 2 minutes to stretch".',
      };
    }
    const delayMs = Math.round(amount * UNIT_MS[unit]);
    const nowMs = now();
    return {
      kind: 'supported',
      intent: 'reminder.schedule',
      slots: {
        amount,
        unit,
        delayMs,
        scheduledAt: nowMs,
        dueAt: nowMs + delayMs,
        message,
      },
    };
  }
  if (/^remind me\b/i.test(raw)) {
    return {
      kind: 'ambiguous',
      intent: 'reminder.schedule',
      slots: {},
      clarification: 'When should I remind you and about what? Example: "Remind me in 2 minutes to stretch".',
    };
  }

  // Owner-controlled bounded arm of one exact allowlisted app/process/window identity.
  const armMatch = /^arm (notepad(?:\.exe)?) pid (\d+) window (\d+) for (\d+) seconds$/i.exec(raw);
  if (armMatch) {
    const ttlMs = Number(armMatch[4]) * 1_000;
    return { kind: 'supported', intent: 'input.arm', slots: { appName: armMatch[1], pid: Number(armMatch[2]), windowId: armMatch[3], ttlMs } };
  }
  if (/^stop guarded input$/i.test(raw)) return { kind: 'supported', intent: 'input.kill', slots: { reason: 'owner_command' } };

  // Explicit baseline capture; it never invents prior state, only records the current timestamp.
  if (/^(?:record|set) morning baseline\??$/i.test(raw)) {
    return { kind: 'supported', intent: 'baseline.record', slots: {} };
  }

  // 3. Changes since this morning
  if (
    /^what(?: has)? changed since this morning\??$/.test(lower)
    || /^(?:show )?changes since this morning\??$/.test(lower)
  ) {
    return { kind: 'supported', intent: 'changes.since_baseline', slots: {} };
  }

  // 4. Guarded typing: "Type this in Notepad: hello"
  const typeMatch = /^type(?: this)? in ([a-z0-9._ -]+):\s*(.+)$/i.exec(raw);
  if (typeMatch) {
    const appName = typeMatch[1].trim();
    const text = typeMatch[2];
    if (!appName || !text) {
      return {
        kind: 'ambiguous',
        intent: 'input.type_into_app',
        slots: {},
        clarification: 'Specify both the target application and text, e.g. "Type this in Notepad: hello".',
      };
    }
    return {
      kind: 'supported',
      intent: 'input.type_into_app',
      slots: { appName, text },
    };
  }
  if (/^type(?: this)?\b/i.test(raw)) {
    return {
      kind: 'ambiguous',
      intent: 'input.type_into_app',
      slots: {},
      clarification: 'Which allowlisted app and what text? Example: "Type this in Notepad: hello".',
    };
  }

  // 5. Unsupported / no-op
  return {
    kind: 'unsupported',
    intent: null,
    slots: {},
    clarification: `Unsupported command: "${raw}". Supported commands: "What is using my CPU?", "Remind me in <N> <unit> to <text>", "What changed since this morning?", and "Type this in <App>: <text>".`,
  };
}

/**
 * Persistent reminder store that survives daemon/app restarts and prevents duplicate delivery.
 */
export class ReminderStore {
  constructor({ dataDir, now = () => Date.now() }) {
    this.filePath = join(dataDir, 'reminders.json');
    this.now = now;
  }

  load() {
    if (!existsSync(this.filePath)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  save(items) {
    atomicWriteJson(this.filePath, items);
  }

  add({ message, delayMs, dueAt, scheduledAt }) {
    const items = this.load();
    const id = `rem-${scheduledAt}-${items.length + 1}`;
    const entry = {
      id,
      message,
      delayMs,
      scheduledAt: new Date(scheduledAt).toISOString(),
      dueAt,
      dueAtIso: new Date(dueAt).toISOString(),
      status: 'pending',
      deliveredAt: null,
    };
    items.push(entry);
    this.save(items);
    return entry;
  }

  async tick({ deliver }) {
    const nowMs = this.now();
    const items = this.load();
    const outcomes = [];
    for (const item of items) {
      if (item.status !== 'pending' || nowMs < item.dueAt) continue;
      // Persist the at-most-once claim before crossing the OS notification boundary. A crash during
      // delivery is recorded as attempted on restart rather than risking a duplicate toast.
      item.status = 'delivery_attempted';
      item.deliveryAttemptedAt = new Date(nowMs).toISOString();
      this.save(items);
      try {
        const deliveryResult = await deliver({ title: 'APEX Reminder', body: item.message, id: item.id, dueAt: item.dueAtIso });
        item.status = deliveryResult?.delivered === true ? 'delivered' : 'delivery_failed';
        item.deliveredAt = item.status === 'delivered' ? new Date(this.now()).toISOString() : null;
        item.deliveryReason = deliveryResult?.reason ?? null;
      } catch (error) {
        item.status = 'delivery_failed';
        item.deliveryReason = String(error?.message ?? error).slice(0, 160);
      }
      this.save(items);
      outcomes.push({ ...item });
    }
    return outcomes;
  }
}

/**
 * Persistent morning baseline + timestamped change log store.
 */
export class BaselineStore {
  constructor({ dataDir }) {
    this.baselinePath = join(dataDir, 'morning-baseline.json');
    this.changesPath = join(dataDir, 'change-log.jsonl');
  }

  recordBaseline({ recordedAt, timezone, label = 'morning' }) {
    const baseline = {
      recordedAt,
      timezone: timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      label,
    };
    atomicWriteJson(this.baselinePath, baseline);
    return baseline;
  }

  readBaseline() {
    if (!existsSync(this.baselinePath)) return null;
    try {
      const parsed = JSON.parse(readFileSync(this.baselinePath, 'utf8'));
      if (!parsed || typeof parsed.recordedAt !== 'string' || !Number.isFinite(Date.parse(parsed.recordedAt))) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  recordChange({ at, summary, source = 'system' }) {
    mkdirSync(dirname(this.changesPath), { recursive: true });
    const entry = { at, summary, source };
    appendFileSync(this.changesPath, `${JSON.stringify(entry)}\n`);
    return entry;
  }

  changesSince(baselineRecordedAt) {
    const sinceMs = Date.parse(baselineRecordedAt);
    if (!Number.isFinite(sinceMs) || !existsSync(this.changesPath)) return [];
    const lines = readFileSync(this.changesPath, 'utf8').split('\n').filter(Boolean);
    const results = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        const ts = Date.parse(parsed?.at);
        if (Number.isFinite(ts) && ts >= sinceMs) results.push(parsed);
      } catch {
        // Ignore malformed lines rather than crashing.
      }
    }
    return results.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }
}

export function createCommandBarService({
  dataDir,
  now = () => Date.now(),
  processInspector = null,
  toastDeliver = (payload) => createNotifier({ transport: defaultToastTransport() }).notify({ title: payload.title, body: payload.body }),
  guardedInput = null,
  baselineStore = null,
  changeSource = null,
  timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
} = {}) {
  const reminders = new ReminderStore({ dataDir, now });
  const baselines = baselineStore ?? new BaselineStore({ dataDir });
  const inspector = processInspector ?? new ProcessPortInspector();

  function handleCpu() {
    const startedAt = now();
    let result;
    try {
      // Use the adapter's real contract. `topProcesses()` does not exist on ProcessPortInspector;
      // processTelemetry() returns OS rows and the platform/source. CPU percentages are meaningful
      // only where provided by the OS; Windows tasklist has no CPU percentage and is unavailable here.
      result = inspector.processTelemetry({ limit: 50 });
    } catch (err) {
      return {
        ok: false,
        completed: false,
        status: 'unavailable',
        intent: 'cpu.top_process',
        message: `CPU process data unavailable: ${err?.message ?? 'inspector error'}`,
      };
    }
    const completedAt = now();
    const windowMs = Math.max(0, completedAt - startedAt);
    const processes = Array.isArray(result?.topProcesses) ? result.topProcesses : [];
    const measured = processes.filter((p) => Number.isFinite(p?.cpuPct));
    // processTelemetry orders and truncates by resident memory, not CPU. We can only claim a CPU leader
    // when the adapter returned fewer than the bounded limit (complete process set). Otherwise ranking is
    // not trustworthy and the answer must be unavailable.
    if (!result?.verified || result.processSetComplete !== true || measured.length === 0 || processes.length >= 50) {
      const source = result?.cpuSource
        ? `ProcessPortInspector.processTelemetry (${result.cpuSource})`
        : 'unavailable';
      const measurementWindow = result?.cpuMeasurementWindow ?? 'unavailable on this platform';
      const reason = !result?.verified
        ? 'the OS adapter did not verify its reading'
        : result.processSetComplete !== true
          ? 'the OS adapter returned an incomplete or unparsable process set'
          : measured.length === 0
            ? 'the OS did not provide trustworthy CPU percentages'
            : 'the returned candidate set is truncated at the 50-process safety bound';
      return {
        ok: false,
        completed: false,
        status: 'unavailable',
        intent: 'cpu.top_process',
        source,
        measurementWindow,
        windowMs,
        processCount: Number.isInteger(result?.processCount) ? result.processCount : processes.length,
        message: `CPU ranking unavailable: ${reason} (source: ${source}; measurement window: ${measurementWindow}). No ranking or percentage is claimed.`,
      };
    }
    measured.sort((a, b) => b.cpuPct - a.cpuPct);
    const top = measured[0];
    return {
      ok: true,
      completed: true,
      status: 'completed',
      intent: 'cpu.top_process',
      topProcess: top,
      source: `ProcessPortInspector.processTelemetry (${result.cpuSource ?? result.platform ?? 'unknown source'})`,
      measurementWindow: result.cpuMeasurementWindow ?? 'unavailable',
      windowMs,
      measuredAt: result.inspectedAt ?? new Date(completedAt).toISOString(),
      message: `Top CPU process in the complete reported set: ${top.name} (PID ${top.pid}) at ${top.cpuPct}% CPU (source: ${result.cpuSource ?? `ProcessPortInspector/${result.platform ?? 'unknown'}`}, measurement window: ${result.cpuMeasurementWindow ?? 'unspecified'}).`,
    };
  }

  function handleReminder(slots) {
    const entry = reminders.add(slots);
    return {
      ok: true,
      completed: true,
      status: 'scheduled',
      intent: 'reminder.schedule',
      reminder: entry,
      message: `Reminder scheduled for ${entry.dueAtIso}: "${entry.message}".`,
    };
  }

  function handleRecordBaseline() {
    const recordedAt = new Date(now()).toISOString();
    const baseline = baselines.recordBaseline({ recordedAt, timezone: timezone() });
    return {
      ok: true, completed: true, status: 'recorded', intent: 'baseline.record', baseline,
      message: `Morning baseline recorded at ${baseline.recordedAt} (${baseline.timezone}).`,
    };
  }

  function handleChangesSinceBaseline() {
    const baseline = baselines.readBaseline();
    if (!baseline) {
      return {
        ok: false,
        completed: false,
        status: 'unavailable',
        intent: 'changes.since_baseline',
        message: 'No valid morning baseline is recorded yet, so changes since this morning are unavailable.',
      };
    }
    let changes;
    try {
      if (typeof changeSource !== 'function') {
        return { ok: false, completed: false, status: 'unavailable', intent: 'changes.since_baseline', message: 'The timestamped change source is unavailable; no changes can be reported.' };
      }
      changes = changeSource(Date.parse(baseline.recordedAt));
      if (!Array.isArray(changes)) throw new Error('change source returned no records');
    } catch {
      return { ok: false, completed: false, status: 'unavailable', intent: 'changes.since_baseline', message: 'The timestamped change source is unavailable; no changes can be reported.' };
    }
    return {
      ok: true,
      completed: true,
      status: 'completed',
      intent: 'changes.since_baseline',
      baselineTimestamp: baseline.recordedAt,
      timezone: baseline.timezone,
      changes,
      message: changes.length > 0
        ? `${changes.length} change(s) since baseline ${baseline.recordedAt} (${baseline.timezone}).`
        : `No changes recorded since baseline ${baseline.recordedAt} (${baseline.timezone}).`,
    };
  }

  function handleTypeIntoApp(slots) {
    if (!guardedInput) {
      return {
        ok: false,
        completed: false,
        status: 'unavailable',
        intent: 'input.type_into_app',
        message: 'Refused: guarded type-into-app capability is not configured.',
      };
    }
    const res = guardedInput.typeText({ appName: slots.appName, text: slots.text });
    return {
      ok: res.ok === true,
      completed: res.completed === true,
      status: res.completed === true ? 'completed' : 'refused',
      code: res.code,
      intent: 'input.type_into_app',
      message: res.message,
    };
  }

  function execute(utterance) {
    const parsed = parseCommandBarIntent(utterance, { now });
    if (parsed.kind !== 'supported') {
      return {
        ok: false,
        completed: false,
        status: parsed.kind,
        intent: parsed.intent,
        missionCreated: false,
        message: parsed.clarification,
      };
    }
    switch (parsed.intent) {
      case 'cpu.top_process': return handleCpu();
      case 'reminder.schedule': return handleReminder(parsed.slots);
      case 'changes.since_baseline': return handleChangesSinceBaseline();
      case 'baseline.record': return handleRecordBaseline();
      case 'input.type_into_app': return handleTypeIntoApp(parsed.slots);
      default:
        return {
          ok: false,
          completed: false,
          status: 'unsupported',
          intent: null,
          missionCreated: false,
          message: `Unsupported intent: ${parsed.intent}`,
        };
    }
  }

  function executeWithAck(utterance, { onAck = null } = {}) {
    const startMs = now();
    const ack = {
      schema: COMMAND_BAR_SCHEMA,
      final: false,
      status: 'pending',
      message: 'Working on it...',
      ackMs: Math.max(0, now() - startMs),
    };
    if (typeof onAck === 'function') onAck(ack);
    const result = execute(utterance);
    return { ack, result };
  }

  function tickReminders() {
    return reminders.tick({ deliver: toastDeliver });
  }

  return {
    parse: (utterance) => parseCommandBarIntent(utterance, { now }),
    execute,
    executeWithAck,
    tickReminders: () => reminders.tick({ deliver: toastDeliver }),
    reminders,
    baselines,
  };
}
