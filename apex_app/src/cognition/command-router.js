// T-37 Step 3 (2026-11-21): the deterministic executive command router.
//
// The deck has one text input. Until now every line typed into it either became a conversation turn or
// was parsed as an intent. This routes the handful of things an owner says that are not requests for
// thought: take a reading, run the doctor, open the Council, acknowledge a briefing, verify a sheet,
// or latch lockdown. Persona identity is runtime-derived and is deliberately not a command.
//
// Three rules govern the whole module:
//
//   1. **No inference.** Every route is a literal or a narrow pattern over the exact words the brief
//      named. There is no model call, no embedding, no fuzzy score and no "best match". A line that
//      does not match a deterministic handler is refused. The legacy route classifier can still label
//      unmatched text as `mission`, but dispatch never executes a generic mission fallback.
//   2. **The receipt is the answer.** Every dispatch returns a `CommandDispatchReceipt` naming the
//      route kind, the capability invoked, the view to focus, the ECP's decision, whether the result
//      verified, and a summary. The UI renders the receipt; it never guesses what happened.
//   3. **Safety is not routed around.** A lockdown dispatch calls the same `safety.lockdown`
//      capability the form calls, through the controller, which means the same ECP gate. Persona
//      selection is not routable; Lockdown presentation comes only from the authoritative latch.
import { stripPrivacyPrefix } from '../model/privacy.js';
import { truncate } from '../util.js';
import { createUnderstandingGate } from './understanding-gate.js';
import { OPERATION_SCHEMA } from '../outcomes.js';

export const ROUTER_SCHEMA = 'apex.command.router/1';
export const RECEIPT_SCHEMA = 'apex.command.receipt/1';

// What kind of route answered. The UI uses this to decide what to focus, and a test uses it to check
// that a given sentence reached the route it should have.
export const ROUTE_KIND = Object.freeze({
  SENSE: 'sense',
  HEALTH: 'health',
  COUNCIL: 'council',
  BRIEFING: 'briefing',
  WORKSHOP: 'workshop',
  SAFETY: 'safety',
  MISSION: 'mission',
  // T-43 Package 2: the deeper readings. `GIT` names the repository acts and `INSPECT` the host ones;
  // both are separate kinds rather than more `SENSE` because the target view differs - a git reading
  // belongs on the Workshop and a host reading on the Sentinel.
  GIT: 'git',
  INSPECT: 'inspect',
  // T-44 Package 2: the agenda and the standing orders. These are `refresh` routes rather than `action`
  // routes because the two GETs are reads the panel performs anyway: the line means "show me this", and
  // the receipt names the route that was refreshed rather than a capability that was run. Creating a
  // commitment is an `action` route on the same kind, because that one writes.
  AGENDA: 'agenda',
  STANDING_ORDER: 'standing_order',
  // T-45: the playbooks and the watchpoints, and the HUD posture. `HUD` carries no capability at all - a
  // posture is presentation, and the deck applies it - so it is its own kind rather than a mode, because a
  // mode changes palette and this changes what is on screen.
  PLAYBOOK: 'playbook',
  WATCHPOINT: 'watchpoint',
  HUD: 'hud',
  UNMATCHED: 'unmatched',
});

// The literal phrases. Matching is case-insensitive and whitespace-normalised, and a phrase matches
// when the line *is* the phrase or begins with it followed by a separator - never when it merely
// contains it, because "do not run doctor" must not run the doctor.
const PHRASES = Object.freeze([
  { kind: ROUTE_KIND.SENSE, phrases: ['sense workspace', 'sense host', 'refresh telemetry', 'refresh sensor'], action: 'perception.sense_host', targetView: 'sentinel', summary: 'take a fresh host and workspace reading' },
  { kind: ROUTE_KIND.HEALTH, phrases: ['run doctor', 'system check', 'status report'], route: '/api/system/doctor', targetView: 'system', summary: 'run the six read-only doctor checks' },
  { kind: ROUTE_KIND.BRIEFING, phrases: ['acknowledge briefing'], action: 'briefing.acknowledge', targetView: 'tasks', summary: 'record a briefing checkpoint' },
  { kind: ROUTE_KIND.BRIEFING, phrases: ['briefing delta', 'show briefing', 'briefing'], route: '/api/briefing', targetView: 'tasks', summary: 'read the current briefing and its delta' },
  { kind: ROUTE_KIND.WORKSHOP, phrases: ['verify workshop'], action: 'workshop.verify', targetView: 'workshop', summary: 'verify the workshop sheets' },
  // T-43 Package 2. `git status` and `inspect ports` are whole-line phrases with no argument; the
  // Sentinel view is named because that is where the port and process tables live.
  { kind: ROUTE_KIND.GIT, phrases: ['git status'], action: 'git.status_detailed', targetView: 'workshop', summary: 'read the workspace repository in detail' },
  { kind: ROUTE_KIND.INSPECT, phrases: ['inspect ports', 'inspect listening ports'], action: 'system.inspect_ports', targetView: 'sentinel', summary: 'read the listening sockets from the operating system' },
  { kind: ROUTE_KIND.INSPECT, phrases: ['inspect processes', 'inspect process'], action: 'system.inspect_processes', targetView: 'sentinel', summary: 'read the running processes and own memory' },
  // T-44 Package 2. `show agenda` and `standing orders` are reads: they refresh a GET and focus the panel
  // that renders it. `show briefing` already exists above and still means the briefing report; these are
  // the two panels this batch puts on that view.
  // The two panels live inside existing views: the agenda beside the Briefings panel on the approvals
  // view, and the standing orders beside the safety latch on the system view. `targetView` names the view
  // the deck switches to and `target` the panel inside it, because a view is what `setView` can paint and a
  // panel is what the receipt points at.
  { kind: ROUTE_KIND.AGENDA, phrases: ['show agenda', 'agenda'], route: '/api/agenda', targetView: 'approvals', targetPanel: '#briefing-agenda-panel', summary: 'read the unified executive agenda' },
  { kind: ROUTE_KIND.STANDING_ORDER, phrases: ['standing orders', 'show standing orders'], route: '/api/standing-orders', targetView: 'system', targetPanel: '#standing-orders-panel', summary: 'read the standing orders and their policy' },
  // T-45. `show playbooks` is a read; `evaluate watchpoints` runs the evaluation, so it is a prefix-free
  // action phrase and not a refresh. The two are different kinds for the same reason `show agenda` and
  // `schedule x` are: one names a route the panel was going to read anyway, the other runs a capability.
  { kind: ROUTE_KIND.PLAYBOOK, phrases: ['show playbooks', 'playbooks'], route: '/api/playbooks', targetView: 'tasks', targetPanel: '#playbooks-panel', summary: 'read the playbook catalog and its runs' },
  { kind: ROUTE_KIND.WATCHPOINT, phrases: ['evaluate watchpoints', 'check watchpoints'], action: 'watchpoint.evaluate', targetView: 'sentinel', targetPanel: '#sentinel-watchpoints-panel', summary: 'evaluate every enabled watchpoint against the live machine' },
  // T-45 Package 3. The posture is applied by the deck, so this route names a target and no capability.
  // `toggle overlay` is not a mode: a mode changes palette and motion, and this changes what the deck puts
  // on screen. Keeping them apart is what stops `toggle overlay` being refused by the lockdown mode gate,
  // which guards a thing that does not apply here.
  { kind: ROUTE_KIND.HUD, phrases: ['toggle overlay', 'overlay mode', 'full hud'], targetView: null, summary: 'switch the deck between the full HUD and the compact tactical overlay' },
]);

// Patterns that carry an argument. The prefix is literal; the rest is the argument, kept as the owner
// wrote it rather than re-worded.
// T-43 Package 2: `create checkpoint <label>` is the one prefix whose argument is a label rather than a
// question. It is listed first because its prefix is the longest of the ones that could collide, and a
// router that matched `create` first would route `create checkpoint x` as a mission.
const CHECKPOINT_PREFIX = 'create checkpoint';

const PREFIXES = Object.freeze([
  // T-44 Package 2: the two ways an owner writes a commitment down. Both are listed before the shorter
  // prefixes for the same reason `create checkpoint` is: `remind me to` cannot collide today, but
  // `schedule` could with a future `schedule <mission>`, and the longest-first rule is the one that keeps
  // that from becoming a silent misroute.
  { kind: ROUTE_KIND.AGENDA, prefix: 'remind me to', action: 'agenda.create', targetView: 'approvals', targetPanel: '#briefing-agenda-panel', summary: 'add a commitment to the agenda', argumentLabel: 'title' },
  { kind: ROUTE_KIND.AGENDA, prefix: 'schedule', action: 'agenda.create', targetView: 'approvals', targetPanel: '#briefing-agenda-panel', summary: 'add a commitment to the agenda', argumentLabel: 'title' },
  { kind: ROUTE_KIND.GIT, prefix: CHECKPOINT_PREFIX, action: 'git.checkpoint_create', targetView: 'workshop', summary: 'create a git checkpoint of the workspace', argumentLabel: 'label' },
  { kind: ROUTE_KIND.GIT, prefix: 'git diff', action: 'git.diff_inspect', targetView: 'workshop', summary: 'inspect a workspace diff', argumentLabel: 'path' },
  { kind: ROUTE_KIND.COUNCIL, prefix: 'council:', action: 'council.deliberate', targetView: 'council', summary: 'deliberate in the Council' },
  { kind: ROUTE_KIND.COUNCIL, prefix: 'deliberate', action: 'council.deliberate', targetView: 'council', summary: 'deliberate in the Council' },
  { kind: ROUTE_KIND.SAFETY, prefix: 'lockdown', action: 'safety.lockdown', targetView: 'system', summary: 'latch the executive lockdown' },
  // T-45. The two ways an owner launches a routine. Listed after `lockdown` and before nothing, because the
  // matching rule takes the longest prefix that fits and neither collides with a shorter one today; they are
  // here rather than among the action phrases because the argument is a playbook id the owner types.
  { kind: ROUTE_KIND.PLAYBOOK, prefix: 'run playbook', action: 'playbook.launch', targetView: 'tasks', targetPanel: '#playbooks-panel', summary: 'launch an executive playbook', argumentLabel: 'playbook id' },
  { kind: ROUTE_KIND.PLAYBOOK, prefix: 'launch playbook', action: 'playbook.launch', targetView: 'tasks', targetPanel: '#playbooks-panel', summary: 'launch an executive playbook', argumentLabel: 'playbook id' },
]);

// Normalise without losing the argument: collapse runs of whitespace and trim, but keep case so the
// argument of `council: Verify Release Readiness` reads as the owner wrote it.
function normalise(line) {
  return String(line ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function lower(line) {
  return normalise(line).toLowerCase();
}

// Does `line` match `phrase` as a whole line or as a phrase followed by a separator? The separator
// rule is what stops "do not run doctor" from reaching the doctor route.
function matchesPhrase(line, phrase) {
  if (line === phrase) return true;
  if (!line.startsWith(phrase)) return false;
  const rest = line.slice(phrase.length, phrase.length + 1);
  return rest.length === 1 && /[\s:,.!?;-]/.test(rest);
}

function argumentOf(line, prefix) {
  const rest = line.slice(prefix.length);
  return rest.replace(/^[\s:,.!?;-]+/, '').trim();
}

// The receipt. It is a plain object with exactly the fields the brief named, so the UI cannot invent
// a status the route did not report and a test can assert each one.
function receipt({ routeKind, actionInvoked = null, route = null, targetView = null, ecpDecision = 'not_applicable', verified = false, summary, detail = null, input = null, result = null, target = null, understanding = null, tier = 'deterministic', tierTrail = null, latency = null }) {
  return {
    schema: RECEIPT_SCHEMA,
    routeKind,
    actionInvoked,
    route,
    targetView,
    target,
    ecpDecision,
    verified,
    summary: truncate(String(summary ?? ''), 300),
    detail: detail === null ? null : truncate(String(detail), 600),
    input,
    result,
    at: new Date().toISOString(),
    // How the line was understood, when the gate was the thing that decided. `null` on a normal route, so a
    // receipt that routed normally is byte-identical to what it was before this stage.
    understanding,
    // T-51 amendment: WHICH TIER answered this reply — 'deterministic', 'local' or 'cloud'. It is on
    // every receipt and shown on every HUD, so a tier switch is never silent. `tierTrail` records
    // the tiers that were tried when the chain fell through, and `latency` carries the answering
    // tier's measured time to first response byte and total time (labelled simulated unless the run
    // was over the real transport).
    tier: tier === 'local' || tier === 'cloud' ? tier : 'deterministic',
    tierTrail,
    latency,
    // A dispatch is a routing decision, never an authorization. Stated on every receipt.
    authorizesExecution: false,
  };
}

// The pure part: decide which route a line belongs to, with no side effects. Exported because the
// decision is the thing worth testing, and because a caller may want to preview it.
export function routeLine(rawLine) {
  const line = normalise(rawLine);
  const folded = lower(line);
  if (line.length === 0) {
    return { kind: ROUTE_KIND.UNMATCHED, reason: 'an empty line names no route' };
  }
  if (line.length > 2000) {
    return { kind: ROUTE_KIND.UNMATCHED, reason: 'the line is longer than 2000 characters' };
  }

  for (const entry of PHRASES) {
    for (const phrase of entry.phrases) {
      if (matchesPhrase(folded, phrase)) {
        return {
          kind: entry.kind, action: entry.action ?? null, route: entry.route ?? null,
          targetView: entry.targetView, targetPanel: entry.targetPanel ?? null,
          summary: entry.summary, argument: null, matched: phrase,
        };
      }
    }
  }

  for (const entry of PREFIXES) {
    // `deliberate` must be followed by something to deliberate on, or it is not a Council route.
    if (folded === entry.prefix || folded.startsWith(`${entry.prefix} `) || folded.startsWith(`${entry.prefix}:`)) {
      const argument = argumentOf(line, entry.prefix);
      return {
        kind: entry.kind,
        action: entry.action ?? null,
        targetView: entry.targetView,
        // The panel inside the view, when the route names one. A prefix route to the agenda names the
        // panel its receipt will focus, so the pure `routeLine` decision can be checked against it.
        targetPanel: entry.targetPanel ?? null,
        summary: entry.summary,
        argument,
        matched: entry.prefix,
      };
    }
  }

  // Preserve the historical route label for catalog/receipt compatibility. `dispatch` refuses this
  // route unless a future change adds an explicit deterministic handler for it.
  return { kind: ROUTE_KIND.MISSION, argument: line, summary: 'unsupported: no deterministic command handler matched' };
}

function formatBytes(value) {
  if (!Number.isFinite(value) || value < 0) return 'unavailable';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let amount = value; let index = 0;
  while (amount >= 1024 && index < units.length - 1) { amount /= 1024; index += 1; }
  return `${amount >= 10 || index === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[index]}`;
}

function outcomeOf(step) {
  return step?.outcome ?? step?.verification?.outcome ?? 'unknown';
}

/**
 * The receipt is owner-facing; the control plane's reason codes are not. A denied UNKNOWN_ACTION is a
 * build/registration fact ("this capability is not registered in this build"), and leaking the raw
 * `denied (UNKNOWN_ACTION)` left the owner with jargon and no next step - exactly what `git status` showed
 * on a deployment with no authorized workspace root. The step and the audit keep the code; the summary the
 * owner reads says what is true and what would make it work.
 */
function ownerFacingSummary(name, step) {
  const raw = `${step?.summary ?? ''}`;
  const denied = step?.authorization?.decision !== 'allow' && step?.authorization?.reason === 'UNKNOWN_ACTION';
  if (!denied) return raw;
  let summary = `${name} is not registered in this build, so nothing ran.`;
  if (/^(git|filesystem|workspace)\./.test(String(name))) {
    summary += ' Repository and filesystem readings need an authorized workspace root: set APEX_FILESYSTEM_ROOT.';
  }
  return summary;
}

// The executable router. Every route that names a capability calls `controller.runAction`, which means
// the registry authorizes it and the ECP decides it - exactly as if the owner had used the form.
export function createCommandRouter({ controller, app = null, now = () => new Date(), gate = null } = {}) {
  if (!controller || typeof controller.runAction !== 'function') {
    throw new TypeError('a command router needs the controller');
  }

  // STAGE D CLOSURE: the understanding gate sits IN FRONT of routeLine.
  //
  // Before this, `dispatch()` called `routeLine()` directly and the exact grammar is prefix-based, so
  // "lockdown maybe" matched the `lockdown` phrase and executed an irreversible act. The gate applies the D3
  // rule first and only lets a line through when it is safe to route. `routeLine` is still what routes it, so
  // Tier 0 remains the floor: no line that worked before stops working, and no receipt changes shape.
  const understanding = gate ?? createUnderstandingGate({ now: () => (now() instanceof Date ? now() : new Date(now())) });

  async function dispatchAction(name, input, operationId, origin = 'user') {
    const requestedAt = now();
    const step = await controller.runAction(name, input, origin, operationId ?? null);
    let auditRecorded = null;
    if (name.startsWith('input.') && app?.operations && typeof app.operations.append === 'function' && operationId) {
      try {
        const finishedAt = now();
        const iso = (value) => (value instanceof Date ? value : new Date(value)).toISOString();
        await app.operations.append({
          schema: OPERATION_SCHEMA,
          app: 'A.P.E.X.',
          stage: 'command-router',
          id: operationId,
          requestedAt: iso(requestedAt),
          finishedAt: iso(finishedAt),
          origin: 'user',
          capability: name,
          status: step?.outcome ?? 'unknown',
          request: `command action ${name}`,
          steps: [{ action: name, verified: outcomeOf(step) === 'success_verified' }],
        });
        auditRecorded = true;
      } catch {
        // An action's ECP verification remains the result; disclose that its timestamped audit append failed.
        auditRecorded = false;
      }
    }
    return {
      step,
      ecpDecision: step?.authorization?.decision ?? 'unknown',
      verified: outcomeOf(step) === 'success_verified',
      summary: `${ownerFacingSummary(name, step)}${auditRecorded === false ? ' (timestamped audit append unavailable)' : ''}`,
      auditRecorded,
    };
  }

  // A direct read of a route the deck already serves. It goes through the same handler the UI calls, so
  // the answer the receipt carries is the answer the screen would show.
  async function dispatchRoute(path) {
    if (!app || typeof app.dispatchRead !== 'function') {
      return { ecpDecision: 'not_applicable', verified: false, summary: `this build cannot read ${path} internally` };
    }
    const outcome = await app.dispatchRead(path);
    return {
      ecpDecision: 'not_applicable',
      verified: outcome?.ok === true,
      summary: outcome?.ok === true ? `${path} answered` : `${path} answered ${outcome?.status ?? 'with an error'}`,
      result: outcome,
    };
  }

  /**
   * T-51 Phase 1 — the model fallback. The ONLY place a cloud model may be consulted, and only where
   * the deterministic tiers have already said "I can't" (a confident needs-model line, or unmatched
   * free text). Returns null when CLOUD THINKING is off or the brain is absent, so the deterministic
   * replies stay byte-identical. A validated proposal runs ONLY as an ECP read with origin 'model';
   * anything else is a labelled proposal the owner runs themselves. Every model-derived receipt is
   * labelled `inferred`.
   */
  async function modelFallback(rawLine, operationId, deterministicSummary = '', privacy = null) {
    const brain = app?.cloudBrain ?? null;
    if (!brain || typeof brain.propose !== 'function' || !brain.enabled()) return null;
    const out = await brain.propose(rawLine, { privacy });
    if (out.kind === 'intent') {
      const def = app?.controller?.registry?.get?.(out.proposal.capabilityId) ?? null;
      const executable = def !== null && def.permission === 'read'
        && Array.isArray(def.origins) && def.origins.includes('model');
      const rationale = String(out.proposal.rationale ?? '').slice(0, 500);
      const conf = Number.isFinite(out.proposal.confidence) ? out.proposal.confidence.toFixed(2) : 'unavailable';
      if (executable) {
        const ran = await dispatchAction(out.proposal.capabilityId, out.proposal.slots, operationId, 'model');
        return receipt({
          routeKind: 'inferred', actionInvoked: out.proposal.capabilityId, ecpDecision: ran.ecpDecision,
          verified: ran.verified,
          summary: `${ran.summary} (inferred)`,
          detail: `Model-derived intent, labelled inferred. Rationale: ${rationale} (confidence ${conf}).`,
          input: out.proposal.slots,
          result: ran.result,
          tier: out.tier, tierTrail: out.tierTrail ?? null, latency: out.latency ?? null,
        });
      }
      // Proposal-only. The model can never grant permission, raise autonomy, or run a write,
      // input.*, or an irreversible action: the ECP would deny it, so it is not even attempted.
      return receipt({
        routeKind: 'inferred', actionInvoked: null, ecpDecision: 'not_applicable', verified: false,
        summary: `Inferred proposal (not run): ${out.proposal.capabilityId} — ${rationale}. This would change something only you can authorize; say it as a command and I will run it.`,
        detail: `Model-derived intent, labelled inferred. Confidence ${conf}. Nothing was executed.`,
        input: out.proposal.slots,
        result: { completed: false, status: 'proposal_only' },
        tier: out.tier, tierTrail: out.tierTrail ?? null, latency: out.latency ?? null,
      });
    }
    if (out.kind === 'clarify') {
      const options = out.options.map((o, i) => {
        const def = app?.controller?.registry?.get?.(o.capabilityId) ?? null;
        return {
          number: i + 1,
          label: def?.description ? String(def.description).slice(0, 60) : o.capabilityId,
          capabilityId: o.capabilityId,
          line: o.capabilityId,
        };
      });
      return receipt({
        routeKind: 'clarify', verified: false,
        summary: String(out.question ?? 'Which of these did you mean?').slice(0, 300),
        input: {},
        result: { options },
        tier: out.tier, tierTrail: out.tierTrail ?? null, latency: out.latency ?? null,
        // The same options shape the deterministic gate produces, so every client that answers a
        // numbered clarification can answer a model one.
        understanding: {
          schema: 'apex.command.understanding/1',
          intent: 'needs-clarification',
          capabilityId: null,
          proposed: null,
          confidence: 0,
          tier: 'model',
          needsClarification: true,
          reason: 'the model was not sure which capability the phrase names',
          options,
          pending: true,
          tone: null,
        },
      });
    }
    if (out.kind === 'discarded') {
      // Nothing the model produced is shown as an answer — the reply is the honest report plus the
      // deterministic decline — so the badge names the deterministic tier and the trail records
      // which model tiers were tried. The rule, stated once: the badge is the tier that ANSWERED.
      return receipt({
        routeKind: 'inferred', verified: false,
        summary: `${out.text}${deterministicSummary ? ` ${deterministicSummary}` : ''}`,
        input: {},
        result: { completed: false, status: 'model_discarded' },
        tier: 'deterministic', tierTrail: out.tierTrail ?? null, latency: out.latency ?? null,
      });
    }
    // Unavailable (off is handled above by the null return): enabled but down, paused, or out of
    // budget. Shown honestly, with the deterministic fallback beneath it. The brain's own text ends
    // with "Nothing was run."; it is quoted as-is so the sentence appears exactly once.
    // The deterministic tier answered (the fallback text beneath the honest model report), so the
    // tier badge says 'deterministic' and the trail records what was tried — a switch is never silent.
    return receipt({
      routeKind: 'inferred', verified: false,
      summary: `CLOUD THINKING is on, but the model is unavailable right now (${out.reason ?? 'unavailable'}). ${String(out.text ?? '').trim()}${deterministicSummary ? ` ${deterministicSummary}` : ''}`,
      input: {},
      result: { completed: false, status: `model_${out.reason ?? 'unavailable'}` },
      tier: 'deterministic', tierTrail: out.tierTrail ?? null, latency: out.latency ?? null,
    });
  }

  /**
   * T-51 Phase 1 — the VISION first cut. "second opinion: <question>" is a complete, literal owner
   * command: it is matched before any parsing and never routed through the model itself. The reply
   * shows the recorded facts labelled observed and the model viewpoints labelled inferred.
   */
  async function secondOpinionReceipt(question, operationId, privacy = null) {
    const brain = app?.cloudBrain ?? null;
    const ecpState = app?.ecp?.killSwitchStatus?.() ?? null;
    const guarded = app?.guardedInput?.status?.() ?? null;
    const goals = Array.isArray(app?.activeGoals) ? app.activeGoals.length : null;
    const facts = {
      lockdown: ecpState === null ? 'unavailable' : (ecpState.active === true ? 'active' : 'off'),
      guardedTypingApproval: guarded === null ? 'unavailable' : (guarded.hasApproval === true ? 'active' : 'none'),
      activeGoals: goals === null ? 'unavailable' : String(goals),
      cloudCallsToday: brain ? String(brain.describe()?.budget?.calls ?? 0) : 'unavailable',
    };
    const factsLine = `Lockdown: ${facts.lockdown}; guarded typing approval: ${facts.guardedTypingApproval}; active goals: ${facts.activeGoals}; cloud calls today: ${facts.cloudCallsToday}.`;
    if (!brain || typeof brain.askOpinions !== 'function' || !brain.enabled()) {
      return receipt({
        routeKind: 'vision', verified: false,
        summary: `Second opinions need CLOUD THINKING, and it is off. Turn it on from the HUD, then ask again. Recorded facts (observed): ${factsLine}`,
        input: { question }, result: { completed: false, status: 'cloud_thinking_off' },
      });
    }
    const out = await brain.askOpinions(question, facts, { privacy });
    if (out.kind === 'opinions') {
      const lines = out.viewpoints.map((v, i) => `${i + 1}) ${v.viewpoint}${v.rationale ? ` — ${v.rationale}` : ''}${v.confidence === null ? '' : ` (confidence ${v.confidence.toFixed(2)})`}`);
      return receipt({
        routeKind: 'vision', verified: false,
        summary: `Recorded facts (observed): ${factsLine} Viewpoints (inferred, model — advisory only): ${lines.join(' ')}`,
        input: { question },
        result: { viewpoints: out.viewpoints.map((v) => ({ ...v, label: 'inferred' })), completed: true },
        tier: out.tier, tierTrail: out.tierTrail ?? null, latency: out.latency ?? null,
      });
    }
    return receipt({
      routeKind: 'vision', verified: false,
      summary: `${out.text ?? 'The model is unavailable right now.'} Recorded facts (observed): ${factsLine}`,
      input: { question }, result: { completed: false, status: `model_${out.reason ?? 'discarded'}` },
      tier: 'deterministic',
      tierTrail: out.tierTrail ?? null, latency: out.latency ?? null,
    });
  }

  async function dispatchCore(rawLine, { operationId = null } = {}) {
    // ---- T-51 amendment: the explicit privacy tag ----
    // `private: <line>` tags the line private and is stripped before any routing, so the owner's
    // words route exactly as they would without the tag. The TAG itself travels to the model seam
    // separately: private content is never routed to the cloud tier, and the brain remembers the
    // raw line so remembered turns keep their private marking too.
    const rawText = String(rawLine ?? '');
    const privacyTag = app?.cloudBrain && typeof app.cloudBrain.privacyTagsFor === 'function'
      ? app.cloudBrain.privacyTagsFor(rawText)
      : null;
    rawLine = stripPrivacyPrefix(rawText);
    // ---- T-51: deterministic cloud controls and the second-opinion command ----
    // These are complete, literal owner commands. They are matched before any parsing so no fuzzy
    // tier or gate can reinterpret them, and none of them is ever routed through the model.
    const trimmedLine = String(rawLine ?? '').trim();
    const cloudControl = /^cloud thinking\s+(on|off)\s*$/i.exec(trimmedLine);
    if (cloudControl) {
      const name = cloudControl[1].toLowerCase() === 'on' ? 'cloud.enable' : 'cloud.disable';
      const outcome = await dispatchAction(name, {}, operationId);
      return receipt({
        routeKind: 'cloud', actionInvoked: name, ecpDecision: outcome.ecpDecision, verified: outcome.verified,
        summary: outcome.verified ? outcome.summary : `The cloud thinking switch did not change: ${outcome.summary}`,
        input: {}, result: outcome.result,
      });
    }
    // The local model tier (Tier 1) has its own owner switch, separate from the cloud tier's: each
    // tier is enabled by its own ECP action, and neither enablement implies the other.
    const localControl = /^local thinking\s+(on|off)\s*$/i.exec(trimmedLine);
    if (localControl) {
      const name = localControl[1].toLowerCase() === 'on' ? 'local.enable' : 'local.disable';
      const outcome = await dispatchAction(name, {}, operationId);
      return receipt({
        routeKind: 'cloud', actionInvoked: name, ecpDecision: outcome.ecpDecision, verified: outcome.verified,
        summary: outcome.verified ? outcome.summary : `The local model tier switch did not change: ${outcome.summary}`,
        input: {}, result: outcome.result,
      });
    }
    // The one-click-off for every model tier at once (the HUD switch sends this line).
    const modelOff = /^model thinking\s+off\s*$/i.exec(trimmedLine);
    if (modelOff) {
      const outcome = await dispatchAction('model.disable', {}, operationId);
      return receipt({
        routeKind: 'cloud', actionInvoked: 'model.disable', ecpDecision: outcome.ecpDecision, verified: outcome.verified,
        summary: outcome.verified ? outcome.summary : `The model switches did not change: ${outcome.summary}`,
        input: {}, result: outcome.result,
      });
    }
    // PRIVACY MODE: while on, every line is tagged private and kept on the local tier.
    const privacyControl = /^privacy\s+(on|off)\s*$/i.exec(trimmedLine);
    if (privacyControl) {
      const name = privacyControl[1].toLowerCase() === 'on' ? 'privacy.enable' : 'privacy.disable';
      const outcome = await dispatchAction(name, {}, operationId);
      return receipt({
        routeKind: 'cloud', actionInvoked: name, ecpDecision: outcome.ecpDecision, verified: outcome.verified,
        summary: outcome.verified ? outcome.summary : `The privacy switch did not change: ${outcome.summary}`,
        input: {}, result: outcome.result,
      });
    }
    const opinionMatch = /^second opinion:?\s+(.{1,400})$/is.exec(trimmedLine);
    if (opinionMatch) {
      return await secondOpinionReceipt(opinionMatch[1].trim(), operationId, privacyTag);
    }

    // APEX command bar intents are deterministic and handled before the cognition fallback. The text
    // command endpoint must not turn an unsupported/no-op phrase into a generic mission.
    // Exact route grammar always outranks fuzzy command-bar intent matches. Otherwise, a reason such as
    // "lockdown because needs attention" could be mistaken for a read before the ECP latch is reached, and
    // the catalogue phrases `git status`, `inspect ports` and `inspect processes` would be swallowed by
    // governed-read intents instead of their routes (T-43 contract: the receipt names `git`/`inspect`,
    // the capability, and the view; `git status is fine` routes to git because a phrase followed by a
    // separator is the command with a remark). The command bar owns only the lines no route claims.
    const claimedRoute = routeLine(rawLine).kind;
    if (app?.commandBar && (claimedRoute === ROUTE_KIND.MISSION || claimedRoute === ROUTE_KIND.UNMATCHED)
      && typeof app.commandBar.parse === 'function') {
      const parsed = app.commandBar.parse(rawLine);
      const operation = operationId ?? `command-bar-${Math.random().toString(36).slice(2, 10)}`;
      const armMatch = /^arm typing in notepad(?: for (\d{1,3}) seconds?)?\.?$/i.exec(rawLine.trim());
      if (armMatch) {
        const surface = app.guardedInput?.probeSurface?.();
        if (!surface || surface.trusted !== true || surface.focusedApp !== 'notepad.exe'
          || !Number.isInteger(surface.focusedPid) || typeof surface.windowId !== 'string') {
          return receipt({ routeKind: 'unsupported', actionInvoked: null, ecpDecision: 'not_applicable', verified: false,
            summary: 'Owner confirmation not created: focus the intended Notepad window first, then repeat “arm typing in Notepad”.',
            input: {}, result: { completed: false, status: 'target_not_focused' } });
        }
        const ttlMs = armMatch[1] ? Number(armMatch[1]) * 1000 : 60_000;
        const outcome = await dispatchAction('input.arm', { appName: 'notepad.exe', pid: surface.focusedPid,
          windowId: surface.windowId, windowTitle: surface.windowTitle ?? null, ttlMs }, operation);
        const data = outcome.step?.result?.data ?? null;
        const armed = outcome.verified && data?.ok === true;
        return receipt({ routeKind: 'command_bar', actionInvoked: 'input.arm', ecpDecision: outcome.ecpDecision,
          verified: armed, summary: armed ? `Local owner-confirmed typing approval active for Notepad until ${data.activeArm.expiresAt}. This is not owner MFA.`
            : `Notepad approval was not created: ${data?.message ?? outcome.summary}`,
          detail: outcome.step?.display ?? null, input: { appName: 'notepad.exe' },
          result: { completed: armed, status: armed ? 'approved' : 'refused', target: 'Notepad', ownerMfa: false } });
      }
      if (parsed.kind === 'ambiguous' && routeLine(rawLine).kind === ROUTE_KIND.MISSION) {
        return receipt({ routeKind: 'clarify', verified: false, summary: parsed.clarification, input: {} });
      }
      if (parsed.kind === 'unsupported' && parsed.intent === 'unsupported.input.type') {
        const approval = app.guardedInput?.status?.().activeArm?.approval ?? null;
        if (approval && approval.appName === 'notepad.exe' && parsed.slots?.target?.toLowerCase().includes('notepad')) {
          const outcome = await dispatchAction('input.type', {
            appName: 'notepad.exe', text: parsed.slots.text, approval, authoredBy: 'apex-command-router',
          }, operation);
          const data = outcome.step?.result?.data ?? null;
          const typed = outcome.verified && data?.completed === true;
          return receipt({ routeKind: 'command_bar', actionInvoked: 'input.type', ecpDecision: outcome.ecpDecision,
            verified: typed, summary: typed ? `Typed ${data.textLength} secret-redacted character(s) into the approved Notepad window.`
              : `Typing was not completed: ${data?.message ?? outcome.summary}`,
            detail: outcome.step?.display ?? null, input: { appName: 'notepad.exe' },
            result: { intent: 'input.type_into_app', status: typed ? 'completed' : 'refused', completed: typed,
              approvalId: approval.approvalId ?? null, target: 'Notepad' } });
        }
        return receipt({ routeKind: 'unsupported', actionInvoked: null, ecpDecision: 'not_applicable', verified: false,
          summary: 'Guarded typing needs an active owner-confirmed Notepad approval. Open the intended Notepad window and arm that exact window for a short timed window first. No text was sent.',
          input: {}, result: { completed: false, status: 'approval_required' } });
      }
      if (parsed.kind === 'supported') {
        if (parsed.intent === 'input.arm' || parsed.intent === 'input.kill') {
          const actionName = parsed.intent === 'input.arm' ? 'input.arm' : 'input.kill';
          const outcome = await dispatchAction(actionName, parsed.slots, operation);
          const data = outcome.step?.result?.data ?? null;
          return receipt({
            routeKind: 'command_bar', actionInvoked: actionName,
            ecpDecision: outcome.ecpDecision, verified: outcome.verified,
            summary: outcome.verified
              ? (parsed.intent === 'input.arm' ? `Guarded input armed for ${parsed.slots.appName} until ${new Date(data.activeArm.expiresAt).toISOString()}` : 'Guarded input kill switch activated')
              : `Guarded input ${parsed.intent === 'input.arm' ? 'arming' : 'kill'} was refused: ${outcome.summary}`,
            detail: outcome.step?.display ?? null, input: { appName: parsed.slots.appName ?? null },
            result: { code: data?.code ?? null, completed: outcome.verified },
          });
        }
        if (parsed.intent === 'input.type_into_app') {
          const outcome = await dispatchAction('input.type', {
            appName: parsed.slots.appName,
            text: parsed.slots.text,
          }, operation);
          const result = outcome.step?.result?.data ?? null;
          return receipt({
            routeKind: 'command_bar', actionInvoked: 'input.type',
            ecpDecision: outcome.ecpDecision, verified: outcome.verified && result?.completed === true,
            summary: outcome.verified && result?.completed === true
              ? `Typed into ${result.appName} after the guarded adapter confirmed completion`
              : `Typing was not completed: ${result?.message ?? outcome.summary}`,
            detail: outcome.step?.display ?? null, input: { appName: parsed.slots.appName }, result: { code: result?.code ?? null, completed: result?.completed === true },
          });
        }
        if (parsed.intent === 'reminder.schedule') {
          const dueAt = new Date(parsed.slots.dueAt).toISOString();
          const scheduled = await dispatchAction('agenda.create', {
            title: parsed.slots.message, category: 'commitment', priority: 'normal', dueAt,
            notes: 'Scheduled by the deterministic command bar.',
          }, operation);
          const data = scheduled.step?.result?.data?.data ?? scheduled.step?.result?.data ?? null;
          if (!scheduled.verified || !data?.itemId) {
            return receipt({ routeKind: 'command_bar', actionInvoked: 'agenda.create', ecpDecision: scheduled.ecpDecision,
              verified: false, summary: `Reminder was not scheduled: ${scheduled.summary}`, input: {},
              result: { intent: parsed.intent, status: 'refused', completed: false } });
          }
          const local = app.commandBar.registerScheduledReminder({
            message: parsed.slots.message, dueAt: Date.parse(dueAt), delayMs: parsed.slots.delayMs, agendaItemId: data.itemId,
          });
          return receipt({ routeKind: 'command_bar', actionInvoked: 'agenda.create', ecpDecision: scheduled.ecpDecision,
            verified: true, summary: local.message,
            detail: scheduled.step?.display ?? null, input: {},
            result: { intent: parsed.intent, status: 'scheduled', completed: true, capabilityId: 'agenda.create',
              reminder: { id: local.reminder.id, agendaItemId: data.itemId, dueAtIso: dueAt }, evidence: '/api/agenda' } });
        }
        if (parsed.intent === 'needs_attention') {
          const read = typeof app.dispatchRead === 'function' ? await app.dispatchRead('/api/attention') : null;
          const rail = read?.ok === true ? read.value : null;
          const items = Array.isArray(rail?.items) ? rail.items : null;
          const available = items !== null;
          const summary = !available ? `Attention reading unavailable: ${read?.error ?? 'source unavailable'}. Evidence: /api/attention.`
            : items.length === 0 ? `Nothing currently needs your attention. Evidence: /api/attention.`
              : `${items.length} item(s) need your attention: ${items.map((item) => item.title).join('; ')}. Evidence: /api/attention.`;
          return receipt({ routeKind: 'command_bar', verified: available, summary,
            detail: available ? items.map((item) => `${item.title} — ${item.reason ?? item.measured ?? 'See the Attention rail.'}`).join('\\n') : null,
            input: {}, result: { intent: parsed.intent, status: available ? 'completed' : 'unavailable', completed: available,
              evidence: '/api/attention', count: available ? items.length : null } });
        }
        if (['system.disk', 'system.memory', 'system.network'].includes(parsed.intent)) {
          const startedAt = Date.now();
          const read = typeof app.dispatchRead === 'function' ? await app.dispatchRead('/api/system/telemetry') : null;
          const telemetry = read?.ok === true ? read.value : null;
          const evidence = parsed.evidence ?? '/api/system/telemetry';
          let summary = `This reading is unavailable. Evidence: ${evidence}.`;
          let available = false;
          if (parsed.intent === 'system.disk' && Array.isArray(telemetry?.storage)) {
            const volume = telemetry.storage.find((item) => item.reported === true && Number.isFinite(item.availableBytes) && Number.isFinite(item.totalBytes));
            if (volume) {
              available = true;
              summary = `Disk: ${formatBytes(volume.availableBytes)} available of ${formatBytes(volume.totalBytes)} on ${volume.path}. Evidence: ${evidence}.`;
            }
          } else if (parsed.intent === 'system.memory' && telemetry?.memory?.available === true) {
            const { totalBytes, freeBytes } = telemetry.memory;
            available = Number.isFinite(totalBytes) && Number.isFinite(freeBytes);
            if (available) summary = `Memory: ${formatBytes(totalBytes - freeBytes)} used of ${formatBytes(totalBytes)} (${Math.round((totalBytes - freeBytes) / totalBytes * 100)}%); ${formatBytes(freeBytes)} free. Evidence: ${evidence}.`;
          } else if (parsed.intent === 'system.network' && telemetry?.network?.available === true) {
            available = telemetry.network.rateAvailable === true;
            if (available) summary = `Network: ${formatBytes(telemetry.network.rxPerSecond)}/s received and ${formatBytes(telemetry.network.txPerSecond)}/s sent. Evidence: ${evidence}.`;
            else summary = `Network counters are present, but a rate is unavailable until a second sample arrives. Evidence: ${evidence}.`;
          }
          return receipt({ routeKind: 'command_bar', verified: available, summary,
            detail: telemetry ? JSON.stringify(telemetry) : null, input: {}, result: { intent: parsed.intent,
              status: available ? 'completed' : 'unavailable', completed: available, evidence, windowMs: Math.max(0, Date.now() - startedAt) } });
        }
        const governedReadActions = {
          'cpu.top_process': 'system.inspect_processes', 'system.processes': 'system.inspect_processes',
          'system.ports': 'system.inspect_ports', 'git.status': 'git.status_detailed',
        };
        const readAction = governedReadActions[parsed.intent];
        if (readAction) {
          const readStartedAt = Date.now();
          const actionInput = readAction === 'system.inspect_processes' ? { limit: 50 } : {};
          const outcome = await dispatchAction(readAction, actionInput, operation);
          const data = outcome.step?.result?.data?.data ?? outcome.step?.result?.data ?? null;
          let summary = outcome.verified ? (outcome.step?.display ?? outcome.summary) : `Reading unavailable: ${outcome.summary}`;
          if (parsed.evidence && !summary.includes(parsed.evidence)) summary += ` Evidence: ${parsed.evidence}.`;
          let detail = outcome.step?.display ?? null;
          let result = { intent: parsed.intent, status: outcome.verified ? 'completed' : 'unavailable', completed: outcome.verified,
            evidence: parsed.evidence ?? null, windowMs: Math.max(0, Date.now() - readStartedAt) };
          if (parsed.intent === 'cpu.top_process' && data && Array.isArray(data.topProcesses)) {
            const top = data.cpuTopProcess;
            if (data.processSetComplete === true && Number.isFinite(top?.cpuPct)) {
              summary = `Top CPU process: ${top.name} (PID ${top.pid}) at ${top.cpuPct}% CPU; measurement window: ${data.cpuMeasurementWindow ?? 'unavailable'} (source: ProcessPortInspector.processTelemetry (${data.cpuSource ?? 'unavailable'})). Evidence: ${parsed.evidence ?? '/api/sentinel/processes'}.`;
              result.topProcess = top; result.source = `ProcessPortInspector.processTelemetry (${data.cpuSource ?? 'unavailable'})`; result.measurementWindow = data.cpuMeasurementWindow ?? null;
            } else {
              summary = `CPU ranking unavailable: ${data.cpuMeasurementWindow ?? 'unavailable'}; no trustworthy complete CPU percentage set was returned.`;
              result.status = 'unavailable'; result.completed = false;
            }
          }
          return receipt({ routeKind: 'command_bar', actionInvoked: readAction, ecpDecision: outcome.ecpDecision,
            verified: result.completed, summary, detail, input: {}, result });
        }
        const result = app.commandBar.execute(rawLine);
        const resultDetail = { intent: result.intent ?? parsed.intent, status: result.status ?? 'unknown', completed: result.completed === true };
        let detail = null;
        if (['changes.since_baseline', 'changes.since_morning', 'changes.since_last_visit'].includes(parsed.intent) && Array.isArray(result.changes)) {
          resultDetail.baselineTimestamp = result.baselineTimestamp ?? null;
          resultDetail.timezone = result.timezone ?? null;
          resultDetail.changes = result.changes.slice(0, 20).map((change) => ({
            at: change.at, summary: change.summary, source: change.source,
          }));
          detail = result.changes.length > 0
            ? result.changes.slice(0, 8).map((change) => `${change.at} — ${change.summary} [${change.source}]`).join('\n')
            : `Compared against ${result.baselineTimestamp} (${result.timezone}); no timestamped changes were recorded.`;
        } else if (parsed.intent === 'cpu.top_process') {
          Object.assign(resultDetail, {
            topProcess: result.topProcess ?? null,
            source: result.source ?? null,
            measurementWindow: result.measurementWindow ?? null,
            windowMs: result.windowMs ?? null,
            measuredAt: result.measuredAt ?? null,
          });
        } else if (parsed.intent === 'reminder.schedule' && result.reminder) {
          resultDetail.reminder = { id: result.reminder.id, dueAtIso: result.reminder.dueAtIso, status: result.reminder.status };
        } else if (parsed.intent === 'baseline.record') {
          resultDetail.baseline = result.baseline ?? null;
        }
        return receipt({
          routeKind: 'command_bar', verified: result.completed === true,
          summary: `${result.message ?? 'The command could not be completed.'}${parsed.evidence && !(result.message ?? '').includes(parsed.evidence) ? ` Evidence: ${parsed.evidence}.` : ''}`,
          detail, input: {}, result: resultDetail,
        });
      }
    }
    // ---- THE GATE ----
    const inspected = understanding.inspect(rawLine);
    if (inspected.proceed === false) {
      // NOTHING IS EXECUTED. The receipt reports a clarification, with the numbered options the owner answers by
      // number. `routeKind: 'clarify'` is a new kind so a client cannot mistake it for a routed command.
      const reply = inspected.reply ?? {};
      // T-51: a confident needs-model line is the one place the deterministic tiers say "I can't".
      // When CLOUD THINKING is on, that is exactly where the model may propose; with it off (or down)
      // the deterministic reply stands unchanged.
      if (inspected.understanding?.intent === 'needs-model') {
        const fallback = await modelFallback(rawLine, operationId ?? null, String(reply.text ?? ''), privacyTag);
        if (fallback) return fallback;
      }
      return receipt({
        routeKind: 'clarify',
        actionInvoked: null,
        targetView: null,
        ecpDecision: 'not_applicable',
        verified: false,
        summary: String(reply.text ?? 'I am not sure what you meant.').slice(0, 300),
        detail: null,
        input: {},
        understanding: {
          schema: 'apex.command.understanding/1',
          intent: inspected.understanding?.intent ?? null,
          capabilityId: inspected.understanding?.capabilityId ?? null,
          proposed: inspected.understanding?.proposed ?? null,
          confidence: inspected.understanding?.confidence ?? 0,
          tier: inspected.understanding?.tier ?? null,
          needsClarification: inspected.understanding?.needsClarification === true,
          reason: inspected.understanding?.reason ?? null,
          // The options are what makes a clarification answerable. A question with no options cannot be answered.
          options: (reply.options ?? []).map((option) => ({
            number: option.number, label: option.label, capabilityId: option.capabilityId ?? null,
          })),
          pending: reply.pending === true,
          tone: reply.tone ?? null,
        },
      });
    }

    const route = routeLine(rawLine);
    if (route.kind === ROUTE_KIND.MISSION || route.kind === ROUTE_KIND.UNMATCHED) {
      const parsed = app?.commandBar?.parse?.(rawLine);
      const deterministicSummary = parsed?.clarification ?? 'Unsupported command: no deterministic handler matches this request; generic mission fallback is disabled.';
      // T-51: the free-form fallback. Only genuinely unmatched text reaches the model, and only when
      // the command bar is not already asking a deterministic numbered clarification. With CLOUD
      // THINKING off the deterministic refusal below stands, byte-identical to before.
      if (parsed?.kind !== 'ambiguous') {
        const fallback = await modelFallback(rawLine, operationId ?? null, deterministicSummary, privacyTag);
        if (fallback) return fallback;
      }
      return receipt({
        routeKind: parsed?.kind === 'ambiguous' ? 'clarify' : 'unsupported',
        verified: false,
        summary: deterministicSummary,
        input: {},
      });
    }
    const id = operationId ?? `dispatch-${Math.random().toString(36).slice(2, 10)}`;

    switch (route.kind) {
      case ROUTE_KIND.SENSE: {
        const outcome = await dispatchAction(route.action, {}, id);
        return receipt({
          routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
          ecpDecision: outcome.ecpDecision, verified: outcome.verified,
          summary: outcome.verified ? `Reading taken: ${outcome.summary}` : `The reading did not verify: ${outcome.summary}`,
          detail: outcome.step?.display ?? null, input: {},
        });
      }
      case ROUTE_KIND.HEALTH: {
        const outcome = await dispatchRoute(route.route);
        const doctor = outcome.result?.value ?? null;
        // The doctor reports counts by state, not a passed/total pair. Reading them as they are named
        // is the difference between a real number and a confidently rendered `?/?`.
        const counts = doctor?.counts ?? null;
        const tally = counts
          ? `${counts.pass ?? 0} pass, ${counts.degraded ?? 0} degraded, ${counts.failed ?? 0} failed, ${counts.notConfigured ?? 0} not configured`
          : 'no counts were reported';
        return receipt({
          routeKind: route.kind, route: route.route, targetView: route.targetView,
          verified: outcome.verified,
          summary: outcome.verified
            ? `Doctor: ${doctor?.status ?? 'unknown'} — ${tally}`
            : `The doctor could not run: ${outcome.summary}`,
          detail: outcome.summary,
          result: doctor === null ? null : { status: doctor?.status ?? null, counts, withinBudget: doctor?.withinBudget ?? null, durationMs: doctor?.durationMs ?? null },
        });
      }
      case ROUTE_KIND.COUNCIL: {
        const objective = route.argument && route.argument.length > 0 ? route.argument : null;
        if (objective === null) {
          // `deliberate` with no argument focuses the workspace and invokes nothing: there is no
          // objective, and inventing one would be the router deciding what to think about.
          return receipt({
            routeKind: route.kind, actionInvoked: null, targetView: route.targetView,
            summary: 'Open the Council workspace; an objective is needed to deliberate',
            detail: 'Name the question after the command, for example: council: should we widen the sensor budget?',
          });
        }
        const outcome = await dispatchAction(route.action, { objective, useContext: true }, id);
        const recommendation = outcome.step?.result?.data?.synthesis?.recommendedOption?.level ?? null;
        return receipt({
          routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
          ecpDecision: outcome.ecpDecision, verified: outcome.verified,
          summary: outcome.verified
            ? `Deliberated${recommendation ? `: ${recommendation}` : ''}`
            : `The deliberation did not verify: ${outcome.summary}`,
          detail: outcome.step?.display ?? null, input: { objective },
        });
      }
      case ROUTE_KIND.BRIEFING: {
        if (route.route) {
          const outcome = await dispatchRoute(route.route);
          return receipt({
            routeKind: route.kind, route: route.route, targetView: route.targetView,
            verified: outcome.verified,
            summary: outcome.verified ? 'The briefing was read' : `The briefing could not be read: ${outcome.summary}`,
          });
        }
        const outcome = await dispatchAction(route.action, {}, id);
        return receipt({
          routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
          ecpDecision: outcome.ecpDecision, verified: outcome.verified,
          summary: outcome.verified ? `Briefing acknowledged: ${outcome.summary}` : `The briefing was not acknowledged: ${outcome.summary}`,
          detail: outcome.step?.display ?? null, input: {},
        });
      }
      case ROUTE_KIND.WORKSHOP: {
        const outcome = await dispatchAction(route.action, {}, id);
        return receipt({
          routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
          ecpDecision: outcome.ecpDecision, verified: outcome.verified,
          summary: outcome.verified ? `Workshop verified: ${outcome.summary}` : `The workshop did not verify: ${outcome.summary}`,
          detail: outcome.step?.display ?? null, input: {},
        });
      }
      case ROUTE_KIND.GIT: {
        // `create checkpoint <label>` is a governance question as well as a routing one: the label is
        // the owner's words, and a line with no label is refused rather than given a generated one. The
        // act itself still runs through `controller.runAction`, so the ECP decides it, Lockdown refuses
        // it, and step-up applies exactly as it does from the panel.
        if (route.action === 'git.checkpoint_create') {
          const label = (route.argument ?? '').trim();
          if (label.length === 0) {
            return receipt({
              routeKind: route.kind, actionInvoked: null, targetView: route.targetView,
              summary: 'Name the checkpoint after the command',
              detail: 'For example: create checkpoint before the refactor. The label is what the checkpoint list will show.',
            });
          }
          // The label travels into a git ref, so it is cleaned here as well as in the action: a label of
          // "a/b c" is fine and a label of "${x}" is refused by the action, but a label containing a newline
          // would produce an audit line no reader can parse.
          const safeLabel = label.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
          const outcome = await dispatchAction(route.action, { label: safeLabel, reason: 'created from the command line' }, id);
          return receipt({
            routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
            ecpDecision: outcome.ecpDecision, verified: outcome.verified,
            summary: outcome.verified ? `Checkpoint created: ${outcome.summary}` : `The checkpoint was refused: ${outcome.summary}`,
            detail: outcome.step?.display ?? null, input: { label: safeLabel },
          });
        }
        if (route.action === 'git.diff_inspect') {
          // `git diff` with no argument inspects the whole working tree; `git diff <path>` narrows to a
          // path, and the path is passed through unchanged so the engine's containment check is what
          // decides whether it is inside the workspace. A router that pre-validated the path would be a
          // second, weaker copy of that check.
          const path = (route.argument ?? '').trim();
          const input = path.length === 0 ? {} : { targetPath: path };
          const outcome = await dispatchAction(route.action, input, id);
          const data = outcome.step?.result?.data ?? null;
          return receipt({
            routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
            ecpDecision: outcome.ecpDecision, verified: outcome.verified,
            summary: outcome.verified
              ? `Diff${path.length > 0 ? ` ${truncate(path, 60)}` : ''}: +${data?.additions ?? 0} -${data?.deletions ?? 0}`
              : `The diff could not be read: ${outcome.summary}`,
            detail: outcome.step?.display ?? null, input,
          });
        }
        // `git status`.
        const outcome = await dispatchAction(route.action, {}, id);
        return receipt({
          routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
          ecpDecision: outcome.ecpDecision, verified: outcome.verified,
          summary: outcome.verified ? `Repository read: ${outcome.summary}` : `The repository could not be read: ${outcome.summary}`,
          detail: outcome.step?.display ?? null, input: {},
        });
      }
      case ROUTE_KIND.INSPECT: {
        const outcome = await dispatchAction(route.action, {}, id);
        const data = outcome.step?.result?.data ?? null;
        const summary = route.action === 'system.inspect_ports'
          ? (data ? `${data.summary.totalListening} listening, ${data.summary.loopbackOnlyCount} loopback-only, ${data.summary.externalExposureCount} wildcard` : outcome.summary)
          : (data ? `${data.topProcesses?.length ?? 0} process(es), own RSS ${Math.round((data.apexProcess?.rssBytes ?? 0) / (1024 * 1024))} MB` : outcome.summary);
        return receipt({
          routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
          ecpDecision: outcome.ecpDecision, verified: outcome.verified,
          summary: outcome.verified ? `Inspection taken: ${summary}` : `The inspection did not verify: ${outcome.summary}`,
          detail: outcome.step?.display ?? null, input: {},
        });
      }
      case ROUTE_KIND.AGENDA: {
        // `schedule <title>` and `remind me to <title>` write a commitment; `show agenda` reads one back.
        // The write goes through the controller like every other write, so Lockdown refuses it here as it
        // would from the panel - a command line is not a way around the latch.
        if (route.action === 'agenda.create') {
          const title = (route.argument ?? '').trim();
          if (title.length === 0) {
            return receipt({
              routeKind: route.kind, actionInvoked: null, targetView: route.targetView,
              summary: 'Say what to schedule',
              detail: 'For example: schedule review phase 2 telemetry. The words after the command become the commitment title.',
            });
          }
          // Cleaned here as well as in the action, for the reason the checkpoint label is: the title
          // travels into an audit line, and a newline in it would produce a line no reader can parse.
          const safeTitle = title.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
          const outcome = await dispatchAction(route.action, { title: safeTitle }, id);
          const data = outcome.step?.result?.data ?? null;
          return receipt({
            routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
            target: '#briefing-agenda-panel',
            ecpDecision: outcome.ecpDecision, verified: outcome.verified,
            summary: outcome.verified
              ? `Scheduled: ${data?.title ?? safeTitle} (${data?.itemId ?? 'agenda'})`
              : `The commitment was not written: ${outcome.summary}`,
            detail: outcome.step?.display ?? null,
            input: { title: safeTitle },
            result: data ? { itemId: data.itemId, horizonBucket: data.horizonBucket ?? null } : null,
          });
        }
        // `show agenda`: a read. The receipt names the route rather than a capability, because nothing
        // was authorized and nothing was run.
        return receipt({
          routeKind: route.kind, route: route.route, targetView: route.targetView,
          target: '#briefing-agenda-panel',
          summary: 'Reading the executive agenda',
          detail: 'The Briefing agenda panel is refreshing; the counts it shows come from GET /api/agenda.',
        });
      }
      case ROUTE_KIND.STANDING_ORDER: {
        // `standing orders`: a read of the engine's own policy and ledger. The panel is on the
        // policy-autonomy view, which is where the latch and the autonomy ceiling are already shown - an
        // owner reading what is armed and what is stopped should see both in one place.
        return receipt({
          routeKind: route.kind, route: route.route, targetView: route.targetView,
          target: '#standing-orders-panel',
          summary: 'Reading the standing orders',
          detail: 'The policy-autonomy standing-orders panel is refreshing; the policy and the orders come from GET /api/standing-orders.',
        });
      }
      case ROUTE_KIND.PLAYBOOK: {
        // The ids come from the engine's own catalog, read through the composed app, rather than from an
        // import: this module's import graph is deliberately one string helper, because a router that can
        // reach a store is not a router. A build without the engine offers an empty list, and every launch
        // is then refused by name rather than attempted.
        const knownPlaybooks = (() => {
          try {
            const templates = app?.playbooks?.catalog?.()?.templates;
            return Array.isArray(templates) ? templates.map((template) => template.playbookId) : [];
          } catch {
            return [];
          }
        })();
        // `run playbook <id>` and `launch playbook <id>` run the routine; `show playbooks` reads the
        // catalog. The launch goes through the controller like every other write, so Lockdown refuses it
        // here exactly as it would from the panel.
        if (route.action === 'playbook.launch') {
          const wanted = (route.argument ?? '').trim();
          if (wanted.length === 0) {
            return receipt({
              routeKind: route.kind, actionInvoked: null, targetView: route.targetView,
              summary: 'Say which playbook to run',
              detail: knownPlaybooks.length
                ? `Playbooks are ${knownPlaybooks.join(', ')}. For example: run playbook morning_briefing.`
                : 'No playbook engine is composed in this build, so there is nothing to run.',
            });
          }
          const playbookId = wanted.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
          if (!knownPlaybooks.includes(playbookId)) {
            // Refused before an authorization is spent, with the ids named: a misremembered id should cost
            // a receipt, not a run.
            return receipt({
              routeKind: route.kind, actionInvoked: null, targetView: route.targetView,
              summary: `"${playbookId}" is not a playbook`,
              detail: knownPlaybooks.length
                ? `Playbooks are ${knownPlaybooks.join(', ')}.`
                : 'No playbook engine is composed in this build, so there is nothing to run.',
            });
          }
          const outcome = await dispatchAction(route.action, { playbookId }, id);
          const run = outcome.step?.result?.data ?? null;
          return receipt({
            routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
            target: '#playbooks-panel',
            ecpDecision: outcome.ecpDecision, verified: outcome.verified,
            // The operation verified because a routine that ran and did not hold is exactly what this
            // reports. `run.status` is the routine's answer, and it leads the line: a reader must not have
            // to reach the word "failed" at the end of a sentence that opened with "verified".
            summary: run
              ? `Playbook ${run.playbookId} ${run.status}: ${run.steps.filter((step) => step.verified).length}/${run.steps.length} steps (${run.runId})`
              : `The playbook did not run: ${outcome.summary}`,
            detail: outcome.step?.display ?? null, input: { playbookId },
          });
        }
        // `show playbooks`: a read. The receipt names the route rather than a capability.
        return receipt({
          routeKind: route.kind, route: route.route, targetView: route.targetView,
          target: '#playbooks-panel',
          summary: 'Reading the playbooks',
          detail: 'The tasks-view playbook panel is refreshing; the templates and the runs come from GET /api/playbooks.',
        });
      }
      case ROUTE_KIND.WATCHPOINT: {
        const outcome = await dispatchAction(route.action, {}, id);
        const result = outcome.step?.result?.data ?? null;
        return receipt({
          routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
          target: '#sentinel-watchpoints-panel',
          ecpDecision: outcome.ecpDecision, verified: outcome.verified,
          summary: outcome.verified && result
            ? `Watchpoints evaluated: ${result.summary.evaluatedCount} evaluated, ${result.breachedCount} breached`
            : `The watchpoints were not evaluated: ${outcome.summary}`,
          detail: outcome.step?.display ?? null, input: {},
        });
      }
      case ROUTE_KIND.HUD: {
        // A posture is presentation, and the deck applies it. The receipt says which, so the command line
        // reports what the owner will see; it authorizes nothing and calls no API.
        return receipt({
          routeKind: route.kind, target: 'toggle', targetView: null,
          summary: 'Switching the HUD posture',
          detail: 'The deck toggles between the full HUD and the compact tactical overlay. A posture changes what is on screen and nothing else.',
        });
      }
      case ROUTE_KIND.SAFETY: {
        const reason = route.argument && route.argument.length > 0 ? route.argument : 'lockdown requested from the command line';
        const outcome = await dispatchAction(route.action, { reason }, id);
        return receipt({
          routeKind: route.kind, actionInvoked: route.action, targetView: route.targetView,
          ecpDecision: outcome.ecpDecision, verified: outcome.verified,
          summary: outcome.verified ? 'Lockdown latched' : `Lockdown not latched: ${outcome.summary}`,
          detail: outcome.step?.display ?? null, input: { reason },
        });
      }
      case ROUTE_KIND.MISSION:
      default:
        return receipt({
          routeKind: 'unsupported', verified: false,
          summary: 'Unsupported command: no deterministic handler matches this request; generic mission fallback is disabled.',
          input: {},
        });
    }
  }

  // T-40 Step 3: the router's own catalogue, so the HUD help panel lists what the router will actually
  // do rather than a hand-written list that can drift from it.
  //
  // Every entry is derived from the same PHRASES and PREFIXES tables that dispatch reads, so a command
  // added to the router appears in the help without anyone remembering to add it in two places - and a
  // command removed from the router cannot linger in the help as a lie. The ECP governance column is
  // read from the registry, not asserted: `not_applicable` means the line focuses a workspace or reads a
  // route and never invokes a capability, which is a different answer from `allow`.
  // Short-lived, bounded conversational references are scoped to the persisted APEX session.
  // No line transcript is retained: only a reminder handle and the last deterministic read phrase.
  const conversationState = new Map();
  const CONTEXT_TTL_MS = 30 * 60 * 1000;
  const MAX_CONTEXT_SESSIONS = 100;
  async function contextForCurrentSession() {
    try {
      const session = await app?.session?.current?.();
      if (typeof session?.sessionId !== 'string' || !session.sessionId) return null;
      const key = session.sessionId;
      const nowMs = new Date(now()).getTime();
      for (const [id, state] of conversationState) {
        if (nowMs - state.updatedAt > CONTEXT_TTL_MS) conversationState.delete(id);
      }
      let state = conversationState.get(key);
      if (!state || nowMs - state.updatedAt > CONTEXT_TTL_MS) state = { updatedAt: nowMs, lastReminder: null, lastReadLine: null };
      conversationState.delete(key);
      conversationState.set(key, state);
      while (conversationState.size > MAX_CONTEXT_SESSIONS) conversationState.delete(conversationState.keys().next().value);
      return { key, state, nowMs };
    } catch { return null; }
  }

  async function dispatch(rawLine, options = {}) {
    const context = await contextForCurrentSession();
    const line = String(rawLine ?? '').trim();
    // T-51: bounded session memory for the context firewall's recent-turn summary. Redacted and
    // truncated at entry; only the packet ever sees it.
    app?.cloudBrain?.remember?.('owner', line);
    const lower = line.toLowerCase().replace(/[’]/g, "'");
    if (context && /^(?:undo (?:that|it)|cancel (?:that|it))\.?$/.test(lower)) {
      const reminder = context.state.lastReminder;
      if (!reminder || context.nowMs - reminder.createdAt > CONTEXT_TTL_MS) {
        return receipt({ routeKind: 'clarify', verified: false, summary: 'There is nothing to undo in this session; no recent reminder is available.', input: {}, result: { completed: false } });
      }
      const stored = app?.commandBar?.reminders?.load?.().find((item) => item.id === reminder.id);
      if (!stored || stored.status !== 'pending') {
        return receipt({ routeKind: 'command_bar', verified: false, summary: 'That reminder is no longer pending, so it could not be cancelled.', input: {}, result: { status: stored?.status ?? 'missing', completed: false } });
      }
      if (reminder.agendaItemId) {
        const outcome = await dispatchAction('agenda.dismiss', { itemId: reminder.agendaItemId }, options.operationId);
        if (!outcome.verified) return receipt({ routeKind: 'command_bar', actionInvoked: 'agenda.dismiss', ecpDecision: outcome.ecpDecision,
          verified: false, summary: `Reminder cancellation was refused: ${outcome.summary}`, input: {}, result: { completed: false } });
      }
      const cancelled = app.commandBar.cancelScheduledReminder?.(reminder.id);
      return receipt({ routeKind: 'command_bar', actionInvoked: reminder.agendaItemId ? 'agenda.dismiss' : null,
        verified: Boolean(cancelled), summary: cancelled ? `Cancelled the reminder “${reminder.message}”.` : 'The reminder could not be cancelled because it was no longer pending.',
        input: {}, result: { status: cancelled ? 'cancelled' : 'not_pending', completed: Boolean(cancelled), reminderId: reminder.id } });
    }
    if (context && /^(?:do (?:that|it) again|repeat (?:that|it))\.?$/.test(lower)) {
      const reminder = context.state.lastReminder;
      if (!reminder || context.nowMs - reminder.createdAt > CONTEXT_TTL_MS) {
        return receipt({ routeKind: 'clarify', verified: false, summary: 'There is no recent reminder in this session to repeat.', input: {}, result: { completed: false } });
      }
      const repeated = await dispatchCore(reminder.originalLine, options);
      if (repeated.result?.reminder?.id) context.state.lastReminder = { ...reminder, id: repeated.result.reminder.id,
        agendaItemId: repeated.result.reminder.agendaItemId, createdAt: context.nowMs };
      context.state.updatedAt = context.nowMs;
      return repeated;
    }
    if (context && /^(?:what(?:'s| is) (?:it|that) (?:doing|using|running|showing)|what about (?:it|that)|and (?:it|that))\??$/.test(lower)) {
      if (!context.state.lastReadLine || context.nowMs - context.state.updatedAt > CONTEXT_TTL_MS) {
        return receipt({ routeKind: 'clarify', verified: false, summary: 'I do not have a recent reading in this session that “it” or “that” can refer to.', input: {}, result: { completed: false } });
      }
      rawLine = context.state.lastReadLine;
    }
    const result = await dispatchCore(rawLine, options);
    app?.cloudBrain?.remember?.('apex', String(result.summary ?? ''));
    if (context) {
      context.state.updatedAt = context.nowMs;
      if (result.result?.intent === 'reminder.schedule' && result.result?.reminder?.id) {
        const saved = app?.commandBar?.reminders?.load?.().find((item) => item.id === result.result.reminder.id);
        context.state.lastReminder = { id: result.result.reminder.id,
          agendaItemId: result.result.reminder.agendaItemId ?? saved?.agendaItemId ?? null,
          message: saved?.message ?? '', originalLine: line, createdAt: context.nowMs };
      }
      if (result.routeKind === 'command_bar' && /\b(cpu|disk|memory|network|process|port|repo|change|attention)\b/i.test(line)
          && !/\b(remind|type|lockdown|kill|arm)\b/i.test(line)) context.state.lastReadLine = line;
    }
    return result;
  }

  function catalog() {
    // The registry's decision is asked once per capability rather than once per row, so a catalogue of
    // twenty rows costs at most a handful of ECP evaluations and every row that names the same
    // capability reports the same answer.
    const decisions = new Map();
    const capabilityOf = (action) => {
      if (!action) return null;
      if (decisions.has(action)) return decisions.get(action);
      const definition = typeof controller.registry?.get === 'function' ? controller.registry.get(action) : null;
      let value = null;
      if (definition) {
        let ecpDecision = 'unknown';
        try {
          ecpDecision = controller.registry.authorize?.(action, 'user')?.decision ?? 'unknown';
        } catch {
          ecpDecision = 'unknown';
        }
        value = {
          name: definition.name,
          permission: definition.permission ?? null,
          reversibility: definition.reversibility ?? null,
          blastRadius: definition.blastRadius ?? null,
          origins: Array.isArray(definition.origins) ? [...definition.origins] : [],
          ecpDecision,
        };
      }
      decisions.set(action, value);
      return value;
    };

    const rows = [];
    // The literal phrases, exactly as dispatch reads them. `phrases` is the array in the table and the
    // row is built once per phrase, so the help shows every string that will actually match.
    for (const entry of PHRASES) {
      for (const phrase of entry.phrases) {
        rows.push({
          syntax: phrase,
          routeKind: entry.kind,
          summary: entry.summary,
          targetView: entry.targetView ?? null,
          action: entry.action ?? null,
          route: entry.route ?? null,
          argument: null,
          capability: capabilityOf(entry.action ?? null),
        });
      }
    }
    for (const entry of PREFIXES) {
      rows.push({
        // A prefix is shown with its argument slot, because the slot is the part the owner fills in.
        // A prefix is shown with its argument slot. The slot's name comes from the table where the
        // table knows it (`<label>` for a checkpoint, `<path>` for a diff), because a help panel that
        // says `<text>` for every prefix teaches the owner to guess what the argument is for.
        syntax: `${entry.prefix} ${entry.argumentLabel ? `<${entry.argumentLabel}>` : '<text>'}`,
        routeKind: entry.kind,
        summary: entry.summary,
        targetView: entry.targetView ?? null,
        action: entry.action ?? null,
        route: entry.route ?? null,
        argument: null,
        capability: capabilityOf(entry.action ?? null),
      });
    }
    // Unknown input is deliberately not an executable command. Keep the refusal visible in help rather
    // than implying that free text launches a generic cognition mission.
    rows.push({
      syntax: '<anything else>',
      routeKind: 'unsupported',
      summary: 'refuse: no deterministic handler matched; no mission is started',
      targetView: null,
      action: null,
      route: null,
      argument: null,
      capability: null,
    });

    // STAGE D CLOSURE: THE HELP PALETTE READS THE REGISTRY.
    //
    // The rows above are derived from the router's own PHRASES/PREFIXES tables, which is what the bar actually
    // matches. These entries are the LANGUAGE LAYER's view - phrases, synonyms, risk class, evidence route and
    // whether the capability needs a model - read from `src/language/registry.js` through the gate, so the help
    // cannot describe a capability the matcher does not have, or omit one it does. A `needsModel` entry is shown
    // so the owner is not left guessing why a line it recognises will not run.
    const registry = typeof understanding?.capabilities === 'function' ? understanding.capabilities() : [];

    return Object.freeze({
      schema: 'apex.command.catalog/1',
      // The same capabilities the intent layer knows, for the palette's "what can this understand" section.
      // Read-only, like everything else here.
      understandingSchema: understanding?.schema ?? null,
      capabilities: registry,
      commands: rows,
      // The keyboard reference. These are the bindings the deck installs, and the end-to-end suite that
      // exercises them reads this same list, so a binding cannot be documented here and missing there.
      shortcuts: [
        { keys: 'Ctrl+K', also: 'Cmd+K', effect: 'focus the command bar from anywhere, including from inside a field' },
        { keys: '/', effect: 'focus the command bar when not typing in a field' },
        { keys: '?', effect: 'open this reference when not typing in a field' },
        { keys: 'Escape', effect: 'dismiss the command bar, this reference, or the boot sequence' },
        { keys: 'Tab', effect: 'move through the HUD in document order' },
        { keys: 'Alt+ArrowRight', also: 'Alt+ArrowLeft', effect: 'move to the next or previous workspace' },
      ],
      // A catalogue describes what exists. It authorizes nothing, changes nothing, and says so.
      readOnly: true,
      wroteNothing: true,
      authorizesExecution: false,
    });
  }

  return Object.freeze({
    schema: ROUTER_SCHEMA,
    routeLine,
    dispatch,
    // The gate, so the help palette can read the registry and the UI can carry a pending question across a
    // refresh without holding it in browser memory.
    understanding,
    catalog,
    routes: () => ({ phrases: PHRASES.length, prefixes: PREFIXES.length }),
  });
}
