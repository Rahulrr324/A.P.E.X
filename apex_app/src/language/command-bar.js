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
import { CAPABILITIES } from './registry.js';
import { phraseScore, tokenScore, tokensOf } from './intent.js';
import { createHash } from 'node:crypto';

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

function reminderSlots(raw, nowMs) {
  const unit = '(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)';
  const amount = '(\\d{1,3}(?:\\.\\d+)?)';
  const relativePatterns = [
    new RegExp(`^(?:please\\s+)?(?:remind me|reminder)\\s+in\\s+${amount}\\s*${unit}\\s+to\\s+(.+)$`, 'i'),
    new RegExp(`^(?:please\\s+)?(?:set|schedule)\\s+(?:a\\s+)?reminder\\s+for\\s+${amount}\\s*${unit}\\s+from now\\s+to\\s+(.+)$`, 'i'),
    new RegExp(`^in\\s+${amount}\\s*${unit}\\s+remind me\\s+to\\s+(.+)$`, 'i'),
  ];
  const toMs = (n, u) => {
    const key = u.toLowerCase();
    const scale = key.startsWith('s') ? 1000 : key.startsWith('h') ? 3600000 : key.startsWith('d') ? 86400000 : 60000;
    return Math.round(Number(n) * scale);
  };
  for (const pattern of relativePatterns) {
    const match = pattern.exec(raw.trim());
    if (!match) continue;
    const delayMs = toMs(match[1], match[2]);
    const message = match[3].trim().replace(/[?!.]+$/, '').trim();
    if (delayMs <= 0 || !message) return null;
    return { message, delayMs, durationMs: delayMs, dueAt: nowMs + delayMs, dueAtIso: new Date(nowMs + delayMs).toISOString(), when: `in ${match[1]} ${match[2]}` };
  }
  const absolutePatterns = [
    /^(?:please\s+)?(?:remind me|schedule a reminder|set a reminder)\s+(?:for\s+)?(tomorrow|today)(?:\s+(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)))\s+to\s+(.+)$/i,
    /^(?:please\s+)?(?:remind me|schedule a reminder|set a reminder)\s+(?:at\s+)(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s+to\s+(.+)$/i,
  ];
  let match = absolutePatterns[0].exec(raw.trim());
  let prefix = null; let clockText = null; let message = null;
  if (match) { prefix = match[1].toLowerCase(); clockText = match[2]; message = match[3]; }
  else {
    match = absolutePatterns[1].exec(raw.trim());
    if (match) { prefix = 'today'; clockText = match[1]; message = match[2]; }
  }
  if (!match) return null;
  const clock = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(clockText.trim());
  if (!clock) return null;
  let hour = Number(clock[1]);
  const minute = Number(clock[2] ?? 0);
  const meridiem = clock[3].toLowerCase();
  if (hour < 1 || hour > 12 || minute > 59) return null;
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  const due = new Date(nowMs);
  if (prefix === 'tomorrow') due.setDate(due.getDate() + 1);
  due.setHours(hour, minute, 0, 0);
  if (prefix === 'today' && due.getTime() <= nowMs) due.setDate(due.getDate() + 1);
  const cleanMessage = String(message).trim().replace(/[?!.]+$/, '').trim();
  if (!cleanMessage) return null;
  return { message: cleanMessage, dueAt: due.getTime(), dueAtIso: due.toISOString(), delayMs: due.getTime() - nowMs,
    durationMs: due.getTime() - nowMs, when: prefix === 'tomorrow' ? `tomorrow ${clockText.trim()}` : clockText.trim() };
}

function commandScore(phrase, utterance) {
  const said = tokensOf(utterance);
  const wanted = tokensOf(phrase);
  if (said.length === 0 || wanted.length === 0) return 0;
  for (let start = 0; start <= said.length - wanted.length; start += 1) {
    if (said.slice(start, start + wanted.length).join(' ') === wanted.join(' ')) return 1;
  }
  let best = 0;
  const wholeTokenScore = tokenScore(phrase, utterance);
  if (wholeTokenScore > 0) best = Math.max(wholeTokenScore, phraseScore(phrase, utterance));
  for (let start = 0; start < said.length; start += 1) {
    for (const width of [Math.max(1, wanted.length - 1), wanted.length, wanted.length + 1]) {
      const slice = said.slice(start, start + width).join(' ');
      if (slice && tokenScore(phrase, slice) > 0) best = Math.max(best, tokenScore(phrase, slice), phraseScore(phrase, slice));
    }
  }
  return best;
}

function parseRegistryCommand(raw, nowMs) {
  if (/^(?:record|set) morning baseline\??$/i.test(raw.trim())) {
    return { kind: 'supported', intent: 'baseline.record', capabilityId: null, slots: {}, evidence: '/api/briefing' };
  }
  const notepad = /^(?:type|enter|write|put)(?:\s+this)?\s+(?:in|into)\s+([^:]+?)(?::\s*|\s+)(.+)$/i.exec(raw.trim());
  if (notepad) {
    const target = /notepad/i.test(notepad[1]) ? 'Notepad' : notepad[1].trim();
    return { kind: 'unsupported', intent: 'unsupported.input.type', capabilityId: null,
      slots: { target, text: notepad[2].trim() },
      clarification: "I can't do that yet: guarded typing into apps is Step 3 and is not enabled. No text was sent." };
  }
  const reverseType = /^(?:type|enter|write|put)\s+(.+?)\s+(?:in|into)\s+([^:]+)$/i.exec(raw.trim());
  if (reverseType) {
    const target = /notepad/i.test(reverseType[2]) ? 'Notepad' : reverseType[2].trim();
    return { kind: 'unsupported', intent: 'unsupported.input.type', capabilityId: null,
      slots: { target, text: reverseType[1].trim() },
      clarification: "I can't do that yet: guarded typing into apps is Step 3 and is not enabled. No text was sent." };
  }
  if (/^(?:type|enter|write|put)\b/i.test(raw.trim())) {
    return { kind: 'unsupported', intent: 'unsupported.input.type', capabilityId: null, slots: {},
      clarification: "I can't do that yet: guarded app typing is Step 3 and is not enabled. No text was sent." };
  }
  const when = reminderSlots(raw, nowMs);
  const reminderLike = /\b(remind(?:er)?|schedule a reminder)\b/i.test(raw);
  const descriptors = CAPABILITIES.filter((entry) => typeof entry.commandIntent === 'string' && entry.commandIntent !== 'system.telemetry');
  const scored = [];
  for (const capability of descriptors) {
    if (capability.commandIntent === 'reminder.schedule') {
      if (!when) continue;
      scored.push({ capability, score: 1, phrase: 'reminder schedule grammar' });
      continue;
    }
    let score = 0;
    let matched = null;
    for (const phrase of [...capability.phrases, ...capability.synonyms]) {
      const current = commandScore(phrase, raw);
      if (current > score) { score = current; matched = phrase; }
    }
    if (score > 0) scored.push({ capability, score, phrase: matched });
  }
  scored.sort((a, b) => b.score - a.score || a.capability.capabilityId.localeCompare(b.capability.capabilityId));
  const candidate = scored[0];
  if (candidate && candidate.score >= 0.80) {
    const stateChanging = candidate.capability.risk !== 'read';
    const exactReminder = candidate.capability.commandIntent === 'reminder.schedule' && when !== null;
    if (stateChanging && !exactReminder) {
      const options = scored.slice(0, 3).map((item) => item.capability);
      return { kind: 'ambiguous', intent: candidate.capability.commandIntent, capabilityId: null, slots: {},
        clarification: `I won't guess about a state change. Choose the intended command:\n${options.map((entry, i) => `${i + 1}. ${entry.title}`).join('\n')}`,
        candidates: options.map((entry) => ({ capabilityId: entry.capabilityId, title: entry.title })) };
    }
    return { kind: 'supported', intent: candidate.capability.commandIntent, capabilityId: candidate.capability.capabilityId,
      slots: exactReminder ? { ...when } : {}, evidence: candidate.capability.evidence, confidence: candidate.score,
      matchedPhrase: candidate.phrase };
  }
  if (reminderLike) {
    const options = [CAPABILITIES.find((entry) => entry.commandIntent === 'reminder.schedule'),
      CAPABILITIES.find((entry) => entry.commandIntent === 'changes.since_morning')].filter(Boolean);
    return { kind: 'ambiguous', intent: 'reminder.schedule', capabilityId: null, slots: {},
      clarification: `When and what should I remind you about?\n${options.map((entry, i) => `${i + 1}. ${entry.title}`).join('\n')}`,
      candidates: options.map((entry) => ({ capabilityId: entry.capabilityId, title: entry.title })) };
  }
  if (scored.length > 0 && scored[0].score >= 0.65) {
    const options = scored.slice(0, 3).map((item) => item.capability);
    return { kind: 'ambiguous', intent: null, capabilityId: null, slots: {},
      clarification: `I am not sure which command you mean. Choose one:\n${options.map((entry, i) => `${i + 1}. ${entry.title}`).join('\n')}`,
      candidates: options.map((entry) => ({ capabilityId: entry.capabilityId, title: entry.title })) };
  }
  return null;
}

/**
 * Deterministic intent parser for the command bar.
 * Returns { kind: 'supported' | 'ambiguous' | 'unsupported', intent, slots, clarification? }.
 */
export function parseCommandBarIntent(utterance, { now = () => Date.now() } = {}) {
  const text = typeof utterance === 'string' ? utterance.trim() : '';
  const nowValue = now();
  const nowMs = nowValue instanceof Date ? nowValue.getTime() : Number(nowValue);
  const registryMatch = parseRegistryCommand(text, nowMs);
  if (registryMatch) return registryMatch;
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
    kind: 'unsupported', intent: null, capabilityId: null, slots: {},
    clarification: `Unsupported command: “${raw}”. I can't do that yet; missing capability: no deterministic handler is registered. No action was run.`,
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

  add({ message, delayMs, dueAt, scheduledAt = this.now(), agendaItemId = null }) {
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
      agendaItemId,
    };
    items.push(entry);
    this.save(items);
    return entry;
  }

  failed({ limit = 3 } = {}) {
    return this.load().filter((item) => item.status === 'delivery_failed').slice(-limit).reverse();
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
  lastAcknowledgedAt = () => null,
  reminderPush = null,
  timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
} = {}) {
  const reminders = new ReminderStore({ dataDir, now });
  const baselines = baselineStore ?? new BaselineStore({ dataDir });
  const visitPath = join(dataDir, 'command-bar-last-visit.json');
  let previousVisitAt = null;
  try {
    const previous = JSON.parse(readFileSync(visitPath, 'utf8'));
    if (Number.isFinite(Date.parse(previous?.at))) previousVisitAt = new Date(previous.at).toISOString();
  } catch { /* first visit has no earlier baseline */ }
  const inspector = processInspector ?? new ProcessPortInspector();

  function markVisit() {
    // The command-bar service is also used by read-only CLI/app probes. Do not write on construction; a visit is
    // recorded only when a real owner-facing page is served by the UI server.
    let prior = previousVisitAt;
    try {
      const stored = JSON.parse(readFileSync(visitPath, 'utf8'));
      if (Number.isFinite(Date.parse(stored?.at))) prior = new Date(stored.at).toISOString();
    } catch { /* first visit */ }
    previousVisitAt = prior;
    atomicWriteJson(visitPath, { at: new Date(now()).toISOString() });
    return previousVisitAt;
  }
  let pendingClarification = null;
  const clarificationTtlMs = 5 * 60_000;

  function parseWithConversation(utterance) {
    const text = typeof utterance === 'string' ? utterance.trim() : '';
    const number = /^(\d{1,2})[.)]?$/.exec(text);
    const nowValue = now();
    const currentMs = nowValue instanceof Date ? nowValue.getTime() : Number(nowValue);
    if (number && pendingClarification && currentMs <= pendingClarification.expiresAt) {
      const selected = pendingClarification.candidates[Number(number[1]) - 1];
      if (selected) {
        const capability = CAPABILITIES.find((entry) => entry.capabilityId === selected.capabilityId);
        if (capability && capability.risk === 'read') {
          pendingClarification = null;
          return { kind: 'supported', intent: capability.commandIntent, capabilityId: capability.capabilityId,
            slots: {}, evidence: capability.evidence, confidence: 1, clarifiedByNumber: Number(number[1]) };
        }
        return { kind: 'ambiguous', intent: capability?.commandIntent ?? null, capabilityId: null, slots: {},
          clarification: 'A reminder changes state. Please provide both a time and reminder text; nothing has been scheduled.' };
      }
    }
    pendingClarification = null;
    const parsed = parseCommandBarIntent(utterance, { now });
    if (parsed.kind === 'ambiguous' && Array.isArray(parsed.candidates) && parsed.candidates.length >= 2) {
      pendingClarification = { candidates: parsed.candidates.slice(0, 3), expiresAt: currentMs + clarificationTtlMs };
    }
    return parsed;
  }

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

  function registerScheduledReminder({ message, delayMs, dueAt, agendaItemId = null }) {
    const entry = reminders.add({ message, delayMs, dueAt, scheduledAt: now(), agendaItemId });
    return {
      ok: true, completed: true, status: 'scheduled', intent: 'reminder.schedule', reminder: entry,
      message: `Reminder scheduled for ${entry.dueAtIso}: "${entry.message}".`, evidence: '/api/agenda',
    };
  }

  function handleReminder() {
    return { ok: false, completed: false, status: 'refused', intent: 'reminder.schedule',
      message: 'I cannot schedule a reminder outside the controller and ECP path.' };
  }

  async function deliverReminder(payload) {
    if (typeof reminderPush === 'function') {
      const signature = createHash('sha256').update(String(payload.body ?? '')).digest('hex');
      const admission = await reminderPush({ ...payload, signature });
      if (admission?.admitted !== true) return { delivered: false, reason: admission?.reason ?? 'push policy refused delivery' };
    }
    try {
      return await toastDeliver(payload);
    } catch (error) {
      return { delivered: false, reason: String(error?.message ?? error).slice(0, 160) };
    }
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

  function timestampedChanges(at, intent, label) {
    if (!Number.isFinite(Date.parse(at))) return { ok: false, completed: false, status: 'unavailable', intent,
      message: `${label} is unavailable because its timestamp could not be established.` };
    if (typeof changeSource !== 'function') return { ok: false, completed: false, status: 'unavailable', intent,
      message: `The timestamped change source is unavailable; no changes can be reported. Evidence: /api/operations.` };
    try {
      const changes = changeSource(Date.parse(at));
      if (!Array.isArray(changes)) throw new Error('no records');
      return { ok: true, completed: true, status: 'completed', intent, baselineTimestamp: at, changes,
        message: changes.length ? `${changes.length} change(s) ${label} ${at}. Evidence: /api/operations.`
          : `No changes recorded ${label} ${at}. Evidence: /api/operations.` };
    } catch {
      return { ok: false, completed: false, status: 'unavailable', intent,
        message: `Timestamped changes ${label} ${at} are unavailable. Evidence: /api/operations.` };
    }
  }

  function handleChangesSinceMorning() {
    const moment = new Date(now());
    const midnight = new Date(moment.getFullYear(), moment.getMonth(), moment.getDate()).getTime();
    let acknowledged = null;
    try { const value = lastAcknowledgedAt(); if (Number.isFinite(Date.parse(value))) acknowledged = Date.parse(value); } catch { /* unavailable checkpoint */ }
    const baseline = Math.max(midnight, acknowledged ?? -Infinity);
    return timestampedChanges(new Date(baseline).toISOString(), 'changes.since_morning', 'since the later of local midnight and the last acknowledged briefing');
  }

  function handleChangesSinceVisit() {
    if (!previousVisitAt) return { ok: false, completed: false, status: 'unavailable', intent: 'changes.since_last_visit',
      message: 'There is no earlier visit timestamp yet, so changes since last visit are unavailable. Evidence: /api/operations.' };
    return timestampedChanges(previousVisitAt, 'changes.since_last_visit', 'since your last visit');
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
    const parsed = parseWithConversation(utterance);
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
      case 'changes.since_morning': return handleChangesSinceMorning();
      case 'changes.since_last_visit': return handleChangesSinceVisit();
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
    return reminders.tick({ deliver: deliverReminder });
  }

  return {
    parse: parseWithConversation,
    execute,
    executeWithAck,
    tickReminders,
    reminders,
    baselines,
    registerScheduledReminder,
    previousVisitAt: () => previousVisitAt,
    markVisit,
    changesSince: (at) => {
      if (typeof changeSource !== 'function') throw new Error('timestamped operation source unavailable');
      return changeSource(Date.parse(at));
    },
  };
}
