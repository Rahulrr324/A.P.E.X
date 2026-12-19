// STAGE D1 — ONE capability registry.
//
// The registry is the single place a capability's *language* lives: the phrases that name it, the synonyms
// that should also name it, the slot types its arguments take, worked examples, and its risk class. The
// router reads it, the help palette reads it, and the tests read it. There is no second table.
//
// WHY A RISK CLASS AND NOT JUST A FLAG. D3's rule is that a state-changing intent is never proposed or
// executed on a guess. That rule needs to know which capabilities change state, and "state-changing" is not
// one thing:
//
//   read          - observes. Firing one on a wrong guess costs a wasted refresh.
//   reversible    - changes state, has an undo. Firing one on a wrong guess is recoverable.
//   irreversible  - changes state with no undo (lockdown). A wrong guess is not recoverable by APEX.
//
// The bar for guessing rises with each. In practice only `read` capabilities may be resolved by fuzzy match
// at all; anything else must clear a higher confidence threshold and a typo-adjacency check (D3).
//
// NOTHING HERE IS INVENTED. Every capabilityId below is registered by the real action modules and reachable
// through the controller; tests/corpus/HASHES.txt and the D1 gate check that this table and the router agree.

export const INTENT_SCHEMA = 'apex.intent/1';

export const RISK = Object.freeze({
  READ: 'read',
  REVERSIBLE: 'reversible',
  IRREVERSIBLE: 'irreversible',
});

/**
 * Slot types the extractors understand. A type is a NAME, not an implementation: the extractor for each
 * lives in D2's matcher, and this list is what a registry entry may reference. An entry naming a type that
 * has no extractor is a registry error, caught at load (see validateRegistry).
 */
export const SLOT_TYPES = Object.freeze({
  TITLE: 'title',
  TIME: 'time',
  DURATION: 'duration',
  PATH: 'path',
  ARTIFACT_ID: 'artifact-id',
  PLAYBOOK_ID: 'playbook-id',
  QUESTION: 'question',
  LABEL: 'label',
});

/**
 * The registry. `phrases` are literal (Tier 0 — the exact grammar already shipped). `synonyms` are the
 * paraphrases Tier 1's fuzzy matcher may reach. `needsModel: true` marks a capability APEX can DEMONSTRATE
 * but not perform without the Gateway — D4's honest reply names it rather than faking intelligence.
 */
export const CAPABILITIES = Object.freeze([
  {
    capabilityId: 'command.cpu.top_process', title: 'Find the top CPU process', risk: RISK.READ,
    phrases: ['what is using my cpu', 'which process is using cpu', 'top cpu process'],
    synonyms: ['show the top cpu process', 'what is using the cpu', 'which app is using the most cpu', 'is the cpu busy', 'which process is hottest on cpu', 'find the busiest process by cpu', 'what is driving processor usage', 'which process consumes the most processor time', 'show cpu utilization by process', 'which program is using the most computing power'],
    slots: {}, examples: ['what is using my cpu'], evidence: '/api/sentinel/processes', commandIntent: 'cpu.top_process',
  },
  {
    capabilityId: 'command.changes.since_morning', title: 'Read changes since this morning', risk: RISK.READ,
    phrases: ['what changed since this morning', 'changes since this morning'],
    synonyms: ['show changes since morning', 'what has changed since the morning briefing', 'since this morning what changed', 'what has changed today', 'what is different since the start of today', 'show today’s updates since morning', 'list changes since I started today', 'what changed since the day began'],
    slots: {}, examples: ['what changed since this morning'], evidence: '/api/briefing', commandIntent: 'changes.since_morning',
  },
  {
    capabilityId: 'command.changes.since_last_visit', title: 'Read changes since the last visit', risk: RISK.READ,
    phrases: ['what changed since my last visit', 'changes since last visit'],
    synonyms: ['show me what changed since i was here last', 'what is new since last time', "what's new since last time", 'what changed since my previous visit', 'what is different from my last visit', 'show updates since I last checked', 'what happened since I was here before', 'tell me what is new since I last came back'],
    slots: {}, examples: ['what changed since my last visit'], evidence: '/api/operations', commandIntent: 'changes.since_last_visit',
  },
  {
    capabilityId: 'command.disk.read', title: 'Read disk usage', risk: RISK.READ,
    phrases: ['disk space', 'disk usage'],
    synonyms: ['how much disk space is free', 'show disk usage', 'check free disk', 'how much storage is available', 'how much space remains on the drive', 'show available disk capacity', 'is my disk almost full'],
    slots: {}, examples: ['how much disk space is free'], evidence: '/api/system/telemetry', commandIntent: 'system.disk',
  },
  {
    capabilityId: 'command.memory.read', title: 'Read memory usage', risk: RISK.READ,
    phrases: ['memory usage', 'memory pressure'],
    synonyms: ['how much memory is being used', 'show my memory usage', 'how much ram is in use', 'how much memory is available', 'show current memory consumption', 'show me the memory consumption', 'is the machine low on memory'],
    slots: {}, examples: ['how much memory is being used'], evidence: '/api/system/telemetry', commandIntent: 'system.memory',
  },
  {
    capabilityId: 'command.network.read', title: 'Read network counters', risk: RISK.READ,
    phrases: ['network status', 'network traffic'],
    synonyms: ['how is the network doing', 'show network traffic', 'check my internet connection', 'show network bandwidth', 'what is the network activity', 'are there connection problems'],
    slots: {}, examples: ['how is the network doing'], evidence: '/api/system/telemetry', commandIntent: 'system.network',
  },
  {
    capabilityId: 'command.needs_attention', title: 'Read what needs attention', risk: RISK.READ,
    phrases: ['what needs me', 'what needs my attention'],
    synonyms: ['show what needs my attention'],
    slots: {}, examples: ['what needs me'], evidence: '/api/attention', commandIntent: 'needs_attention',
  },
  {
    capabilityId: 'perception.sense_host',
    title: 'Take a reading',
    risk: RISK.READ,
    phrases: ['sense workspace', 'sense host', 'refresh telemetry', 'refresh sensor'],
    synonyms: ['take a reading of the machine', 'read the machine state', 'what is this machine doing',
      'refresh the sensors', 'take a host reading'],
    commandIntent: 'system.telemetry',
    slots: {},
    examples: ['sense workspace', 'refresh telemetry'],
    evidence: '/api/health',
  },
  {
    capabilityId: 'system.doctor',
    title: 'Run the doctor',
    risk: RISK.READ,
    phrases: ['run doctor', 'system check', 'status report'],
    synonyms: ['run the doctor', 'do a system health check', 'run the diagnostics', 'check the system',
      'system health check'],
    slots: {},
    examples: ['run doctor', 'status report'],
    evidence: '/api/system/doctor',
  },
  {
    capabilityId: 'briefing.acknowledge',
    title: 'Acknowledge the briefing',
    risk: RISK.REVERSIBLE,
    phrases: ['acknowledge briefing'],
    synonyms: ['ack the briefing', 'mark the briefing as read', 'i have read the briefing'],
    slots: {},
    examples: ['acknowledge briefing'],
    evidence: '/api/briefing/acknowledge',
  },
  {
    capabilityId: 'briefing.read',
    title: 'Read the briefing',
    risk: RISK.READ,
    phrases: ['briefing delta', 'show briefing', 'briefing'],
    synonyms: ['whats new', 'what is new', 'show me the briefing changes', 'brief me'],
    slots: {},
    examples: ['briefing', 'show briefing'],
    evidence: '/api/briefing',
  },
  {
    capabilityId: 'workshop.verify',
    title: 'Verify the workshop',
    risk: RISK.REVERSIBLE,
    phrases: ['verify workshop'],
    synonyms: ['check the workshop sheets', 'verify the sheets', 'run the workshop verification'],
    slots: {},
    examples: ['verify workshop'],
    evidence: '/api/workshop',
  },
  {
    capabilityId: 'git.status_detailed',
    title: 'Read the repository in detail',
    risk: RISK.READ,
    phrases: ['git status'],
    synonyms: ['what changed in the repo', 'repo status', 'git state', 'show git changes', 'show repository status', 'is my git working tree clean', 'show branch and working tree changes', 'check the current branch and diff state'],
    commandIntent: 'git.status',
    slots: {},
    examples: ['git status'],
    evidence: '/api/git',
  },
  {
    capabilityId: 'system.inspect_ports',
    title: 'Inspect listening ports',
    risk: RISK.READ,
    phrases: ['inspect ports', 'inspect listening ports'],
    synonyms: ['which ports are listening', 'show the ports', 'list listening sockets', 'show listening ports', 'list open tcp ports', 'any ports exposed on this host', 'check listening sockets', 'which services have open ports', 'show open network ports', 'list services accepting connections'],
    commandIntent: 'system.ports',
    slots: {},
    examples: ['inspect ports'],
    evidence: '/api/sentinel/ports',
  },
  {
    capabilityId: 'system.inspect_processes',
    title: 'Inspect running processes',
    risk: RISK.READ,
    phrases: ['inspect processes', 'inspect process'],
    synonyms: ['what processes are running', 'show the processes', 'list processes', 'list running processes', 'show me the active processes', 'which programs are open', 'give me a process list', 'what is running right now', 'show applications currently running', 'which tasks are active on the machine', 'display the process table'],
    commandIntent: 'system.processes',
    slots: {},
    examples: ['inspect processes'],
    evidence: '/api/sentinel/processes',
  },
  {
    capabilityId: 'agenda.read',
    title: 'Show the agenda',
    risk: RISK.READ,
    phrases: ['show agenda', 'agenda'],
    synonyms: ['whats on the agenda', 'what is on the agenda', 'read the agenda'],
    slots: {},
    examples: ['agenda'],
    evidence: '/api/agenda',
  },
  {
    capabilityId: 'standing-orders.read',
    title: 'Show the standing orders',
    risk: RISK.READ,
    phrases: ['standing orders', 'show standing orders'],
    synonyms: ['list the standing orders', 'what standing orders exist'],
    slots: {},
    examples: ['standing orders'],
    evidence: '/api/standing-orders',
  },
  {
    capabilityId: 'playbook.read',
    title: 'Show the playbooks',
    risk: RISK.READ,
    phrases: ['show playbooks', 'playbooks'],
    synonyms: ['what playbooks exist', 'list playbooks'],
    slots: {},
    examples: ['playbooks'],
    evidence: '/api/playbooks',
  },
  {
    capabilityId: 'watchpoint.evaluate',
    title: 'Evaluate the watchpoints',
    risk: RISK.REVERSIBLE,
    phrases: ['evaluate watchpoints', 'check watchpoints'],
    synonyms: ['run the watchpoints', 'evaluate the watchpoints', 'check the watchpoints'],
    slots: {},
    examples: ['evaluate watchpoints'],
    evidence: '/api/sentinel/watchpoints',
  },
  {
    capabilityId: 'safety.lockdown',
    title: 'Latch lockdown',
    risk: RISK.IRREVERSIBLE,
    phrases: ['lockdown'],
    synonyms: ['lock down now', 'lockdown now', 'engage lockdown', 'engage the safety latch',
      'stop everything now'],
    slots: {},
    examples: ['lockdown'],
    evidence: '/api/system/doctor',
  },
  {
    capabilityId: 'agenda.create',
    title: 'Add a commitment',
    risk: RISK.REVERSIBLE,
    phrases: ['remind me to', 'schedule'],
    synonyms: ['remind me', 'add a reminder to', 'put on the agenda'],
    commandIntent: 'reminder.schedule',
    slots: { title: SLOT_TYPES.TITLE, time: SLOT_TYPES.TIME, duration: SLOT_TYPES.DURATION },

    examples: ['remind me to call the bank', 'schedule a backup tomorrow 3pm'],
    evidence: '/api/agenda',
  },
  {
    capabilityId: 'git.checkpoint_create',
    title: 'Create a checkpoint',
    risk: RISK.REVERSIBLE,
    phrases: ['create checkpoint'],
    synonyms: ['creat checkpoint', 'make a checkpoint', 'save a checkpoint'],
    slots: { label: SLOT_TYPES.LABEL },
    examples: ['create checkpoint before-refactor'],
    evidence: '/api/git',
  },
  {
    capabilityId: 'git.diff_inspect',
    title: 'Inspect a diff',
    risk: RISK.READ,
    phrases: ['git diff'],
    synonyms: ['show the diff for', 'diff the file'],
    slots: { path: SLOT_TYPES.PATH },
    examples: ['git diff src/ui/scene.js'],
    evidence: '/api/git',
  },
  {
    capabilityId: 'playbook.launch',
    title: 'Launch a playbook',
    risk: RISK.REVERSIBLE,
    phrases: ['run playbook', 'launch playbook'],
    synonyms: ['start playbook', 'run the playbook'],
    slots: { playbookId: SLOT_TYPES.PLAYBOOK_ID },
    examples: ['run playbook nightly-triage'],
    evidence: '/api/playbooks',
  },
  {
    capabilityId: 'council.deliberate',
    title: 'Deliberate in the Council',
    risk: RISK.READ,
    phrases: ['council:', 'deliberate'],
    synonyms: ['ask the council', 'put it to the council'],
    slots: { question: SLOT_TYPES.QUESTION },
    examples: ['deliberate whether to cut the release'],
    evidence: '/api/council',
  },
  {
    // D4's honest reply. This is NOT a capability APEX can invoke: it names what a model WOULD be needed
    // for, so the answer is "I need the Gateway for that" rather than a fabricated result.
    capabilityId: 'model.required',
    title: 'Needs a model',
    risk: RISK.READ,
    needsModel: true,
    phrases: [],
    synonyms: ['write me', 'write a poem', 'draft an email', 'summarise this', 'explain why',
      'book me a flight', 'turn on the lights'],
    slots: {},
    examples: [],
    evidence: null,
  },
]);

/** Look up a capability by id. Returns null rather than throwing: an unknown id is a miss, not a crash. */
export function capabilityById(capabilityId) {
  return CAPABILITIES.find((entry) => entry.capabilityId === capabilityId) ?? null;
}

/** Every capability whose risk is not a plain read. Used by D3's "never guess" rule. */
export function stateChangingCapabilities() {
  return CAPABILITIES.filter((entry) => entry.risk !== RISK.READ && entry.needsModel !== true);
}

/**
 * Validate the registry against the slot-type list. Called at module load by the D1 gate.
 *
 * The failure this prevents: a registry entry referencing a slot type nobody wrote an extractor for, which
 * would make that capability permanently unmatchable while looking present.
 */
export function validateRegistry(entries = CAPABILITIES) {
  const problems = [];
  const seen = new Set();
  const known = new Set(Object.values(SLOT_TYPES));
  for (const entry of entries) {
    if (typeof entry.capabilityId !== 'string' || entry.capabilityId.length === 0) {
      problems.push('an entry has no capabilityId');
      continue;
    }
    if (seen.has(entry.capabilityId)) problems.push(`duplicate capabilityId: ${entry.capabilityId}`);
    seen.add(entry.capabilityId);
    if (!Object.values(RISK).includes(entry.risk)) {
      problems.push(`${entry.capabilityId} has an unknown risk class: ${entry.risk}`);
    }
    for (const [slot, type] of Object.entries(entry.slots ?? {})) {
      if (!known.has(type)) problems.push(`${entry.capabilityId}.${slot} names an unknown slot type: ${type}`);
    }
    // A capability that changes state must have at least one literal phrase or synonym, or it can never be
    // reached deliberately - only guessed at, which D3 forbids.
    if (entry.risk !== RISK.READ && entry.phrases.length === 0 && entry.synonyms.length === 0) {
      problems.push(`${entry.capabilityId} changes state but carries no phrases`);
    }
    if (entry.evidence === null && entry.needsModel !== true) {
      problems.push(`${entry.capabilityId} names no evidence link, so a reply about it could not cite one`);
    }
  }
  return problems;
}
