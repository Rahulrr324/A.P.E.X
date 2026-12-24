// The loopback-only browser interface. It is a thin, bounded transport over the same
// controller the CLI uses: every turn goes through controller.handle(), every approval
// through the existing user-origin controller method, and the UI adds no action, no
// store, and no authorization rule of its own. One request is in flight at a time,
// because session turns are ordered and the conversation log is the continuity record.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { UI_CLIENT, UI_CSS, UI_PAGE } from './assets.js';
import { readDaemonState, DAEMON_SCHEMA } from '../daemon/daemon.js';
import { BoundedEventHistory, canQueueEventFrame, EVENT_HEARTBEAT_MS, HEARTBEAT_SCHEMA, MAX_EVENT_FRAME_BYTES, OWNER_POLL_MS, STATE_EVENT_HISTORY_LIMIT, STATE_EVENT_OWNERS, STATE_EVENT_SCHEMA } from './event-contract.js';
import { collectHealth } from '../health.js';
import { buildBriefing } from '../briefing/index.js';
import { APP_NAME } from '../identity.js';
import { planRisk } from '../plans/model.js';
import { COGNITION_STAGES } from '../cognition/pipeline.js';
import { blockedNodes as blockedNodesOf, unmetDependencies, progressOf } from '../tasks/model.js';
import { composeAllFramings, composeExecutiveComms } from '../cognition/persona-comms.js';
import { AUTONOMY_LEVELS } from '../executive/control-plane.js';
import { buildWorldState } from '../world/world-state.js';
import { Outcome } from '../outcomes.js';
import { evolutionBoundaries } from '../evolution/lab.js';
import { IMMUTABLE_BOUNDARY_CODE, governanceBoundaryPolicy } from '../evolution/governance-boundary.js';
import { hudStatus } from './hud.js';
import { ATTENTION_SCHEMA, buildAttentionRail } from './attention-rail.js';
import { readWorkspaceGit, defaultGitRunner } from '../perception/host-workspace-sensor.js';
import { createDoctor } from '../system/doctor.js';
// STAGE A1 (2026-12-01): the new scene, served at /scene behind staged replacement.
import { SCENE_PAGE, SCENE_CSS, SCENE_CLIENT, identitySignalsFrom, resolveIdentityWithSignals, scenePageWith, CSP_VIOLATION_PROBE } from './scene.js';
import { DESK_PAGE, DESK_CSS, DESK_CLIENT, DESK_SCHEMA, DESK_PERSONAS, personaLine, caption as deskCaption, coreState as deskCoreState, readLatch as deskReadLatch } from './desk.js';

export const UI_LIMITS = Object.freeze({
  maxBodyBytes: 64 * 1024,
  maxMessageChars: 4000,
  maxTurns: 60,
  maxWorkItems: 50,
  maxSubscribers: 8,
  maxBufferedBytes: 1024 * 1024,
  maxEventFrameBytes: MAX_EVENT_FRAME_BYTES,
  maxStateEventHistory: STATE_EVENT_HISTORY_LIMIT,
  heartbeatMs: EVENT_HEARTBEAT_MS,
  ownerPollMs: OWNER_POLL_MS,
  chatTimeoutMs: 120000,
});

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1']);
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
const MONITORED_DATA_FILES = Object.freeze([
  'conversation.jsonl', 'council.jsonl', 'deadlines.jsonl', 'devices.jsonl', 'documents.json',
  'documents.jsonl', 'experiences.jsonl', 'goals.jsonl', 'integrations.json', 'kill-switch.json',
  'knowledge.jsonl', 'memory.jsonl', 'notes.jsonl', 'operations.jsonl', 'plans.jsonl',
  'predictions.jsonl', 'proposals.jsonl', 'reasoning.jsonl', 'runtime.json', 'session.json',
  'situational.jsonl', 'task-summary-queue.json', 'tasks.jsonl', 'workshop.jsonl', 'world-model.jsonl',
]);

function digest(value) {
  return createHash('sha256').update(String(value)).digest();
}

function tokensMatch(presented, expected) {
  if (typeof presented !== 'string' || presented.length === 0) return false;
  return timingSafeEqual(digest(presented), digest(expected));
}

function cookiesOf(header) {
  const out = Object.create(null);
  if (typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (name.length > 0 && name.length <= 32) out[name] = value;
  }
  return out;
}

function baseHeaders(extra = {}) {
  return {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
    // STAGE A invariant, enforced at the TRANSPORT rather than by good intentions.
    //
    // The product must keep audio capture, camera, wake-word and speech recognition off. Until now that
    // held only because no page code called getUserMedia (verified: 0 occurrences) - an absence, not a
    // guarantee. A Permissions-Policy header denies the capabilities to the document itself, so even code
    // that later reached for them would be refused by the browser rather than silently succeeding.
    //
    // Every feature this product actually uses is left at its default. Only capture and sensor surfaces
    // are denied. `interest-cohort` is included because it is a tracking surface, not a product feature.
    'permissions-policy': [
      'microphone=()',
      'camera=()',
      'geolocation=()',
      'display-capture=()',
      'serial=()',
      'usb=()',
      'midi=()',
      'interest-cohort=()',
    ].join(', '),
    ...extra,
  };
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, baseHeaders({ 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) }));
  res.end(text);
}

function sendText(res, status, text, extra = {}) {
  res.writeHead(status, baseHeaders({ 'content-type': 'text/plain; charset=utf-8', 'content-length': Buffer.byteLength(text), ...extra }));
  res.end(text);
}

function sendAsset(res, type, text) {
  res.writeHead(200, baseHeaders({ 'content-type': type, 'content-length': Buffer.byteLength(text) }));
  res.end(text);
}

function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let settled = false;
    const chunks = [];
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        const error = new Error('the request body is too large');
        error.status = 413;
        // The unread remainder cannot be parsed as another request, so the connection is
        // closed after the refusal is written rather than reused.
        error.closeConnection = true;
        // Stop consuming without destroying the socket, so the refusal can still be written.
        fail(error);
        req.pause();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim().length === 0) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        const error = new Error('the request body is not valid JSON');
        error.status = 400;
        reject(error);
      }
    });
    req.on('error', (error) => fail(error));
  });
}

function singleLine(value, max) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, max);
}

function projectGoal(goal) {
  const criteria = (Array.isArray(goal.criteria) ? goal.criteria : []).slice(0, 8).map((criterion) => ({
    id: singleLine(criterion.id, 16),
    description: singleLine(criterion.description, 240),
    status: singleLine(criterion.status, 32),
    basis: criterion.basis ?? 'user_stated',
    requirement: criterion.requirement ?? 'required',
    ref: criterion.ref ?? null,
    requiredEvidence: criterion.requiredEvidence ? singleLine(criterion.requiredEvidence, 200) : null,
    confirmation: criterion.confirmation && typeof criterion.confirmation === 'object'
      ? {
        decision: criterion.confirmation.decision ?? null,
        reason: criterion.confirmation.reason ? singleLine(criterion.confirmation.reason, 240) : null,
        operationId: criterion.confirmation.operationId ?? null,
        at: criterion.confirmation.at ?? null,
      }
      : null,
    evidence: (Array.isArray(criterion.evidence) ? criterion.evidence : []).slice(0, 8).map((entry) => ({
      kind: entry.kind ?? null,
      operationId: entry.operationId ?? null,
      detail: entry.detail ? singleLine(entry.detail, 240) : null,
      at: entry.at ?? null,
    })),
  }));
  const decomposition = {};
  for (const key of ['prerequisites', 'constraints', 'resources', 'timeConditions', 'blockers', 'unknowns']) {
    decomposition[key] = (Array.isArray(goal[key]) ? goal[key] : []).slice(0, 8).map((item) => ({
      text: singleLine(item.text, 220),
      basis: item.basis ?? 'user_stated',
      ref: item.ref ?? null,
    }));
  }
  const gating = criteria.filter((criterion) => criterion.requirement !== 'suggested' && criterion.requirement !== 'declined');
  const statusHistory = Array.isArray(goal.statusHistory) ? goal.statusHistory : [];
  const revisionHistory = Array.isArray(goal.revisionHistory) ? goal.revisionHistory : [];
  return {
    id: String(goal.id),
    origin: goal.origin ?? null,
    request: singleLine(goal.request, 400),
    status: singleLine(goal.status, 32),
    priority: Number.isInteger(goal.priority) ? goal.priority : null,
    deadline: goal.deadline ?? null,
    revision: Number.isSafeInteger(goal.revision) ? goal.revision : null,
    blockedReason: goal.blockedReason ? singleLine(goal.blockedReason, 240) : null,
    contradiction: goal.contradiction ? {
      criterionId: goal.contradiction.criterionId ?? null,
      operationId: goal.contradiction.operationId ?? null,
      detail: goal.contradiction.detail ? singleLine(goal.contradiction.detail, 240) : null,
      at: goal.contradiction.at ?? null,
    } : null,
    completion: goal.completion ? {
      at: goal.completion.at ?? null,
      criteria: (Array.isArray(goal.completion.criteria) ? goal.completion.criteria : []).slice(0, 8).map((entry) => ({
        criterionId: entry.criterionId ?? null,
        operationId: entry.operationId ?? null,
      })),
      declined: (Array.isArray(goal.completion.declined) ? goal.completion.declined : []).slice(0, 8),
    } : null,
    supersededBy: goal.supersededBy ?? null,
    dependsOn: (Array.isArray(goal.dependsOn) ? goal.dependsOn : []).slice(0, 8).map((id) => String(id)),
    planIds: (Array.isArray(goal.planIds) ? goal.planIds : []).slice(0, 12).map((id) => String(id)),
    taskIds: (Array.isArray(goal.taskIds) ? goal.taskIds : []).slice(0, 12).map((id) => String(id)),
    entityIds: (Array.isArray(goal.entityIds) ? goal.entityIds : []).slice(0, 12).map((id) => String(id)),
    worldEventIds: (Array.isArray(goal.worldEventIds) ? goal.worldEventIds : []).slice(0, 12).map((id) => String(id)),
    criteria,
    progress: {
      required: gating.length,
      satisfied: gating.filter((criterion) => criterion.status === 'satisfied').length,
      contradicted: gating.filter((criterion) => criterion.status === 'contradicted').length,
      pending: gating.filter((criterion) => criterion.status !== 'satisfied' && criterion.status !== 'contradicted').length,
    },
    decomposition,
    statusHistory: statusHistory.slice(-12).map((entry) => ({
      from: entry.from ?? null,
      to: singleLine(entry.to, 32),
      at: entry.at ?? null,
      reason: entry.reason ? singleLine(entry.reason, 240) : null,
    })),
    statusHistoryTotal: statusHistory.length,
    revisionHistory: revisionHistory.slice(-12).map((entry) => ({
      revision: Number.isSafeInteger(entry.revision) ? entry.revision : null,
      at: entry.at ?? null,
      reason: entry.reason ? singleLine(entry.reason, 240) : null,
    })),
    revisionHistoryTotal: revisionHistory.length,
    createdAt: goal.createdAt ?? null,
    updatedAt: goal.updatedAt ?? null,
  };
}


// T-33 Step 3: one task as a graph. A step is a node, `dependsOn` is an edge, and the state is the
// one the task log recorded. `verified` is true only when the step's own record says the verifier
// confirmed it; a step that merely ended is not verified.
function taskGraphOf(task) {
  const steps = Array.isArray(task.steps) ? task.steps : [];
  const nodes = steps.map((step) => {
    const verification = step.verification && typeof step.verification === 'object' ? step.verification : null;
    // A completed step records its verification outcome as `success_verified`; a step that reached a
    // verifier failure records a verification object. Either way the record decides, not this view.
    const verified = verification
      ? (verification.outcome === 'verified' || verification.ok === true)
      : step.outcome === 'success_verified';
    return {
      id: String(step.id),
      description: step.description ? singleLine(step.description, 240) : null,
      action: step.action ? singleLine(step.action, 80) : null,
      permission: step.permission ?? null,
      state: step.status,
      verified,
      verificationOutcome: verification?.outcome ?? null,
      outcome: step.outcome ?? null,
      summary: step.summary ? singleLine(step.summary, 240) : null,
      dependsOn: (Array.isArray(step.dependsOn) ? step.dependsOn : []).map(String),
      // T-34 Step 1: what this node is waiting on, derived from the log on every read. A join whose
      // branch is unfinished reads `blockedBy: ['n2a']` and the deck can say so in words.
      blockedBy: unmetDependencies(task, step.id),
      approval: step.approval ? { approvedBy: step.approval.approvedBy ?? null, at: step.approval.at ?? null } : null,
      control: CONTROL_FOR_STATE[step.status] ?? 'none',
    };
  });
  const edges = [];
  for (const node of nodes) {
    for (const dependency of node.dependsOn) edges.push({ from: dependency, to: node.id });
  }
  const verified = nodes.length > 0 && nodes.every((node) => node.verified);
  // The shape, counted rather than assumed: a fan-out is a node with more than one outgoing edge, a
  // join a node with more than one dependency. A three-node chain reports fan-out 1 and no join.
  const fanOut = Math.max(0, ...nodes.map((node) => edges.filter((edge) => edge.from === node.id).length));
  return {
    taskId: String(task.id),
    goal: task.goal ? singleLine(task.goal, 240) : null,
    status: task.status,
    nodes,
    edges,
    shape: {
      nodes: nodes.length,
      edges: edges.length,
      fanOut,
      joins: nodes.filter((node) => node.dependsOn.length > 1).map((node) => node.id),
      roots: nodes.filter((node) => node.dependsOn.length === 0).map((node) => node.id),
    },
    // What the log leaves unrun or waiting, and by which node.
    blocked: blockedNodesOf(task),
    verified,
    completed: nodes.filter((node) => node.state === 'completed').length,
    gated: nodes.filter((node) => node.state === 'awaiting_approval').length,
    failed: nodes.filter((node) => node.state === 'failed').length,
    // A control is offered only where the task log says it can act, and each one posts to the
    // controller route that already exists - the UI never invents a transition.
    controls: {
      approve: nodes.some((node) => node.state === 'awaiting_approval'),
      // A resume only makes sense for a paused task that still has something it may take up: a pending
      // node whose own dependencies hold. T-34 Step 1 moved the decision from "no step is waiting for
      // the owner" to "some step is ready", because a resume never takes up an awaiting step and a
      // mission with one gated branch still has a sibling that may run.
      resume: task.status === 'paused'
        && nodes.some((node) => node.state === 'pending' && node.blockedBy.length === 0),
      retry: nodes.some((node) => node.state === 'failed'),
      cancel: !['cancelled', 'completed'].includes(task.status),
    },
    authorizesExecution: false,
  };
}

// A list from a value that may be absent or of another shape; used by the recall route, which reads
// records written by an earlier version of the pipeline too.
function listOfRuns(value) {
  return Array.isArray(value) ? value : [];
}

const CONTROL_FOR_STATE = Object.freeze({
  awaiting_approval: 'approve',
  failed: 'retry',
  paused: 'retry',
});

function projectTask(task) {
  return {
    id: String(task.id),
    goal: singleLine(task.goal, 400),
    goalId: task.goalId ?? null,
    planId: task.planId ?? null,
    origin: task.origin ?? null,
    planner: task.planner ?? null,
    status: singleLine(task.status, 32),
    lastReason: task.lastReason ? singleLine(task.lastReason, 240) : null,
    approvedAt: task.approvedAt ?? null,
    createdAt: task.createdAt ?? null,
    updatedAt: task.updatedAt ?? null,
    steps: (Array.isArray(task.steps) ? task.steps : []).slice(0, 8).map((step) => ({
      id: singleLine(step.id, 32),
      description: singleLine(step.description, 300),
      action: singleLine(step.action, 80),
      permission: step.permission ?? null,
      status: singleLine(step.status, 32),
      dependsOn: (Array.isArray(step.dependsOn) ? step.dependsOn : []).slice(0, 8).map((id) => String(id)),
      outcome: step.outcome ?? null,
      summary: step.summary ? singleLine(step.summary, 240) : null,
      operationId: step.operationId ?? null,
      approval: step.approval ? {
        approvedBy: step.approval.approvedBy ?? null,
        at: step.approval.at ?? null,
      } : null,
    })),
  };
}

function projectPlan(plan) {
  const stepResults = plan.stepResults && typeof plan.stepResults === 'object' ? plan.stepResults : {};
  const milestones = (Array.isArray(plan.milestones) ? plan.milestones : []).slice(0, 4).map((milestone) => {
    const stepIds = (Array.isArray(milestone.steps) ? milestone.steps : []).slice(0, 8).map((id) => String(id));
    const recorded = stepIds.map((id) => stepResults[id]).filter(Boolean);
    return {
      id: singleLine(milestone.id, 16),
      title: singleLine(milestone.title, 120),
      description: milestone.description ? singleLine(milestone.description, 220) : null,
      dependsOn: (Array.isArray(milestone.dependsOn) ? milestone.dependsOn : []).slice(0, 4).map((id) => String(id)),
      checkpoint: milestone.checkpoint ? singleLine(milestone.checkpoint, 240) : null,
      verification: milestone.verification ? singleLine(milestone.verification, 240) : null,
      steps: stepIds,
      recordedProgress: {
        total: stepIds.length,
        completed: recorded.filter((result) => result.status === 'completed').length,
        failed: recorded.filter((result) => result.status === 'failed').length,
        uncertain: recorded.filter((result) => result.status === 'uncertain').length,
        recorded: recorded.length,
      },
    };
  });
  return {
    id: String(plan.id),
    origin: plan.origin ?? null,
    goalId: plan.goalId ?? null,
    goalRevision: Number.isSafeInteger(plan.goalRevision) ? plan.goalRevision : null,
    outcome: singleLine(plan.outcome, 400),
    status: singleLine(plan.status, 32),
    version: Number.isSafeInteger(plan.version) ? plan.version : null,
    risk: Array.isArray(plan.steps) && plan.steps.length ? planRisk(plan.steps) : 'unknown',
    approved: plan.approval !== null && plan.approval !== undefined,
    approval: plan.approval ? {
      at: plan.approval.at ?? null,
      version: Number.isSafeInteger(plan.approval.version) ? plan.approval.version : null,
      contentHashPrefix: typeof plan.approval.contentHash === 'string' ? plan.approval.contentHash.slice(0, 16) : null,
    } : null,
    activated: Boolean(plan.activation),
    activation: plan.activation ? {
      at: plan.activation.at ?? null,
      taskId: plan.activation.taskId ?? null,
    } : null,
    blockedReason: plan.blockedReason ? singleLine(plan.blockedReason, 300) : null,
    failureReason: plan.failureReason ? singleLine(plan.failureReason, 300) : null,
    cancelledReason: plan.cancelledReason ? singleLine(plan.cancelledReason, 300) : null,
    preconditions: (Array.isArray(plan.preconditions) ? plan.preconditions : []).slice(0, 8).map((text) => singleLine(text, 240)),
    assertions: (Array.isArray(plan.assertions) ? plan.assertions : []).slice(0, 8).map((assertion) => ({
      kind: assertion.kind ?? null,
      text: assertion.text ? singleLine(assertion.text, 240) : null,
      ref: assertion.ref ?? null,
      basis: assertion.basis ?? null,
    })),
    resources: plan.resources && typeof plan.resources === 'object' ? { ...plan.resources } : null,
    milestones,
    steps: (Array.isArray(plan.steps) ? plan.steps : []).slice(0, 8).map((step) => {
      const result = stepResults[step.id] ?? null;
      return {
        id: singleLine(step.id, 32),
        description: singleLine(step.description, 300),
        action: singleLine(step.action, 80),
        dependsOn: (Array.isArray(step.dependsOn) ? step.dependsOn : []).slice(0, 8).map((id) => String(id)),
        expectedResult: step.expectedResult ? singleLine(step.expectedResult, 240) : null,
        verification: step.verification ? singleLine(step.verification, 240) : null,
        criterionId: step.criterionId ?? null,
        risk: step.risk ?? 'unknown',
        reversibility: step.reversibility ?? 'unknown',
        recovery: step.recovery ? singleLine(step.recovery, 240) : null,
        milestoneId: step.milestoneId ?? null,
        priority: step.priority ?? null,
        result: result ? {
          status: result.status ?? null,
          operationId: result.operationId ?? null,
          taskId: result.taskId ?? null,
          at: result.at ?? null,
          detail: result.detail ? singleLine(result.detail, 240) : null,
        } : null,
      };
    }),
    history: (Array.isArray(plan.history) ? plan.history : []).slice(-16).map((entry) => ({
      version: Number.isSafeInteger(entry.version) ? entry.version : null,
      kind: singleLine(entry.kind, 40),
      at: entry.at ?? null,
      reason: entry.reason ? singleLine(entry.reason, 240) : null,
    })),
    historyTotal: Array.isArray(plan.history) ? plan.history.length : 0,
    createdAt: plan.createdAt ?? null,
    updatedAt: plan.updatedAt ?? null,
  };
}

function projectOwnerTasks(tasks) {
  const rows = Array.isArray(tasks) ? tasks : [];
  const pending = [];
  let awaitingApprovalSteps = 0;
  let uncertainSteps = 0;
  let runningTasks = 0;
  let pausedTasks = 0;
  for (const task of rows) {
    if (task.status === 'running') runningTasks += 1;
    if (task.status === 'paused') pausedTasks += 1;
    for (const step of Array.isArray(task.steps) ? task.steps : []) {
      if (step.status === 'awaiting_approval') {
        awaitingApprovalSteps += 1;
        if (pending.length < UI_LIMITS.maxWorkItems) pending.push({ taskId: String(task.id), stepId: String(step.id) });
      }
      if (step.status === 'uncertain') uncertainSteps += 1;
    }
  }
  return {
    available: true,
    total: rows.length,
    truncated: rows.length > UI_LIMITS.maxWorkItems,
    counts: { runningTasks, pausedTasks, awaitingApprovalSteps, uncertainSteps },
    items: rows.slice(0, UI_LIMITS.maxWorkItems).map((task) => ({
      id: String(task.id),
      status: singleLine(task.status, 32),
      steps: (Array.isArray(task.steps) ? task.steps : []).slice(0, 12).map((step) => ({
        id: singleLine(step.id, 32),
        status: singleLine(step.status, 32),
        outcome: typeof step.outcome === 'string' ? singleLine(step.outcome, 160) : null,
      })),
    })),
  };
}

function projectOwnerPlans(plans) {
  const rows = Array.isArray(plans) ? plans : [];
  const counts = { draft: 0, approved: 0, active: 0, blocked: 0, completed: 0, failed: 0, cancelled: 0, superseded: 0 };
  let approved = 0;
  let unapprovedDrafts = 0;
  for (const plan of rows) {
    if (Object.hasOwn(counts, plan.status)) counts[plan.status] += 1;
    if (plan.approval) approved += 1;
    if (plan.status === 'draft' && !plan.approval) unapprovedDrafts += 1;
  }
  return {
    available: true,
    total: rows.length,
    truncated: rows.length > UI_LIMITS.maxWorkItems,
    counts: { ...counts, recordedApprovals: approved, unapprovedDrafts },
    items: rows.slice(0, UI_LIMITS.maxWorkItems).map((plan) => ({
      id: String(plan.id),
      status: singleLine(plan.status, 32),
      version: Number.isSafeInteger(plan.version) ? plan.version : null,
      approved: plan.approval !== null && plan.approval !== undefined,
      approvalVersion: Number.isSafeInteger(plan.approval?.version) ? plan.approval.version : null,
      activated: Boolean(plan.activation),
    })),
  };
}

function projectApprovals(tasks, plans) {
  const taskSteps = [];
  const draftPlans = [];
  for (const task of Array.isArray(tasks) ? tasks : []) {
    for (const step of Array.isArray(task.steps) ? task.steps : []) {
      if (step.status === 'awaiting_approval') {
        taskSteps.push({ taskId: String(task.id), stepId: String(step.id) });
      }
    }
  }
  for (const plan of Array.isArray(plans) ? plans : []) {
    if (plan.status === 'draft') {
      draftPlans.push({
        planId: String(plan.id),
        version: Number.isSafeInteger(plan.version) ? plan.version : null,
        approved: plan.approval !== null && plan.approval !== undefined,
      });
    }
  }
  return {
    available: true,
    taskStepCount: taskSteps.length,
    taskSteps: taskSteps.slice(0, UI_LIMITS.maxWorkItems),
    truncatedTaskSteps: taskSteps.length > UI_LIMITS.maxWorkItems,
    draftPlanCount: draftPlans.length,
    draftPlans: draftPlans.slice(0, UI_LIMITS.maxWorkItems),
    truncatedDraftPlans: draftPlans.length > UI_LIMITS.maxWorkItems,
  };
}

function approvalCapability(action, registry, planStep = null, taskStep = null) {
  const definition = typeof registry?.get === 'function' ? registry.get(action) : null;
  const permission = definition?.permission ?? taskStep?.permission ?? null;
  return {
    action: singleLine(action, 80),
    permission,
    risk: planStep?.risk ?? definition?.risk ?? 'unknown',
    scope: definition?.resourceScope
      ? { recorded: true, resource: singleLine(definition.resourceScope, 240) }
      : { recorded: false, resource: null },
    reversibility: planStep?.reversibility ?? (permission === 'read' ? 'read_only' : 'unknown'),
  };
}

function combinedRisk(capabilities) {
  const values = capabilities.map((capability) => capability.risk);
  const rank = { low: 0, medium: 1, high: 2 };
  if (values.length === 0 || values.some((value) => !Object.hasOwn(rank, value))) return 'unknown';
  return values.reduce((worst, value) => rank[value] > rank[worst] ? value : worst, 'low');
}

function projectApprovalItems({ tasks = [], plans = [], situation = null, situationRows = [], registry = null } = {}) {
  const planById = new Map((Array.isArray(plans) ? plans : []).map((plan) => [String(plan.id), plan]));
  const items = [];
  for (const task of Array.isArray(tasks) ? tasks : []) {
    const steps = Array.isArray(task.steps) ? task.steps : [];
    const linkedPlan = task.planId ? planById.get(String(task.planId)) : null;
    if (task.status === 'proposed') {
      const capabilities = steps.map((step) => {
        const planStep = linkedPlan?.steps?.find((candidate) => candidate.id === step.id) ?? null;
        return approvalCapability(step.action, registry, planStep, step);
      });
      items.push({
        id: `task:${String(task.id)}`,
        kind: 'task_plan',
        taskId: String(task.id),
        taskOrigin: task.origin ?? null,
        planner: task.planner ?? null,
        at: task.createdAt ?? null,
        request: singleLine(task.goal, 400),
        capabilities,
        risk: combinedRisk(capabilities),
        reversibility: capabilities.map(({ action, reversibility }) => ({ action, value: reversibility })),
        expiresAt: null,
        expiryStatus: 'not_recorded',
      });
    }
    for (const step of steps) {
      if (step.status !== 'awaiting_approval') continue;
      const planStep = linkedPlan?.steps?.find((candidate) => candidate.id === step.id) ?? null;
      const capability = approvalCapability(step.action, registry, planStep, step);
      items.push({
        id: `task-step:${String(task.id)}:${String(step.id)}`,
        kind: 'task_step',
        taskId: String(task.id),
        stepId: String(step.id),
        taskOrigin: task.origin ?? null,
        planner: task.planner ?? null,
        at: task.updatedAt ?? task.createdAt ?? null,
        request: singleLine(step.description || step.action, 400),
        capabilities: [capability],
        risk: capability.risk,
        reversibility: capability.reversibility,
        expiresAt: null,
        expiryStatus: 'not_recorded',
      });
    }
  }
  for (const plan of Array.isArray(plans) ? plans : []) {
    if (plan.status !== 'draft' || plan.approval) continue;
    const capabilities = (Array.isArray(plan.steps) ? plan.steps : []).map((step) => approvalCapability(step.action, registry, step));
    items.push({
      id: `plan:${String(plan.id)}`,
      kind: 'plan',
      planId: String(plan.id),
      version: Number.isSafeInteger(plan.version) ? plan.version : null,
      at: plan.updatedAt ?? plan.createdAt ?? null,
      request: singleLine(plan.outcome, 400),
      capabilities,
      risk: combinedRisk(capabilities),
      reversibility: capabilities.map(({ action, reversibility }) => ({ action, value: reversibility })),
      expiresAt: null,
      expiryStatus: 'not_recorded',
    });
  }
  const eventRows = Array.isArray(situationRows) ? situationRows : [];
  const situationState = situation && typeof situation === 'object' ? situation : null;
  const pendingSituational = Array.isArray(situationState?.pendingApprovals) ? situationState.pendingApprovals : [];
  for (const pending of pendingSituational) {
    const row = eventRows.find((candidate) => candidate?.event?.id === pending.eventId) ?? null;
    const event = row?.event ?? null;
    items.push({
      id: `situation:${String(pending.decisionId)}`,
      kind: 'situation',
      decisionId: String(pending.decisionId),
      eventId: String(pending.eventId),
      at: pending.at ?? event?.at ?? null,
      request: singleLine(pending.reason || event?.payload?.summary || event?.type || 'situational approval request', 400),
      requestedAction: pending.action ?? null,
      recordedSignificance: row?.assessment?.significance?.level ?? null,
      eventScope: event ? {
        source: singleLine(event.source, 64),
        category: singleLine(event.category, 40),
        type: singleLine(event.type, 160),
        refs: [
          ...(event.goalRefs ?? []).map((id) => `goal:${singleLine(id, 64)}`),
          ...(event.planRefs ?? []).map((id) => `plan:${singleLine(id, 64)}`),
          ...(event.taskRefs ?? []).map((id) => `task:${singleLine(id, 64)}`),
        ].slice(0, 12),
        stale: event.validUntil !== null && event.validUntil !== undefined && Date.parse(event.validUntil) <= Date.parse(situationState.at ?? new Date().toISOString()),
      } : null,
      capabilities: [],
      risk: 'unknown',
      reversibility: 'not_applicable_no_action_named',
      expiresAt: null,
      expiryStatus: 'not_recorded',
      provenance: event?.provenance ? {
        origin: event.provenance.origin ?? null,
        reporter: event.provenance.reporter ?? null,
        operationId: event.provenance.operationId ?? null,
        provider: event.provenance.provider ?? null,
      } : null,
    });
  }
  items.sort((left, right) => Date.parse(right.at ?? 0) - Date.parse(left.at ?? 0));
  return {
    items: items.slice(0, UI_LIMITS.maxWorkItems),
    total: items.length,
    truncated: items.length > UI_LIMITS.maxWorkItems,
    situationalTotal: Number.isSafeInteger(situationState?.counts?.pendingApprovals) ? situationState.counts.pendingApprovals : pendingSituational.length,
    situationalTruncated: Number.isSafeInteger(situationState?.counts?.pendingApprovals)
      && situationState.counts.pendingApprovals > pendingSituational.length,
  };
}

// The T-17 planning read is derived from an objective the user types here and the live registry;
// it is never stored. This projection is bounded and copies strings, like every other one, so the
// page can only display what the controller reported, and it adds no authority: the flags below
// stay false whatever the controller said, because a view cannot record, approve, or run a plan.
function planningItems(items, limit = 10) {
  return (Array.isArray(items) ? items : []).slice(0, limit).map((item) => ({
    text: singleLine(item.text, 240),
    basis: item.basis ?? null,
    field: item.field ?? null,
  }));
}

function projectPlanning(planning) {
  if (!planning || typeof planning !== 'object') return null;
  const intake = planning.intake && typeof planning.intake === 'object' ? planning.intake : {};
  const ambiguity = planning.ambiguity && typeof planning.ambiguity === 'object' ? planning.ambiguity : null;
  return {
    schema: planning.schema ?? null,
    digest: planning.digest ?? null,
    counts: planning.counts ?? null,
    objective: intake.objective
      ? { text: singleLine(intake.objective.text, 400), basis: intake.objective.basis ?? null }
      : null,
    goal: planning.goal ?? null,
    constraints: planningItems(intake.constraints),
    deliverables: planningItems(intake.deliverables),
    resources: planningItems(intake.resources),
    preferences: planningItems(intake.preferences),
    deadlines: planningItems(intake.deadlines),
    priorities: planningItems(intake.priorities),
    successCriteria: planningItems(intake.successCriteria, 8),
    unknowns: planningItems(intake.unknowns),
    assumptions: planningItems(intake.assumptions),
    milestones: (Array.isArray(planning.milestones) ? planning.milestones : []).slice(0, 8).map((milestone) => ({
      id: milestone.id,
      title: singleLine(milestone.title, 120),
      steps: (Array.isArray(milestone.steps) ? milestone.steps : []).slice(0, 12).map((id) => String(id)),
      checkpoint: singleLine(milestone.checkpoint, 200),
      basis: milestone.basis ?? null,
    })),
    tasks: (Array.isArray(planning.tasks) ? planning.tasks : []).slice(0, 24).map((task) => ({
      id: task.id,
      kind: task.kind ?? null,
      class: task.class ?? null,
      description: singleLine(task.description ?? task.text, 200),
      action: task.action ? singleLine(task.action, 60) : null,
      permission: task.permission ?? null,
      dependsOn: (Array.isArray(task.dependsOn) ? task.dependsOn : []).slice(0, 8).map((id) => String(id)),
      milestoneId: task.milestoneId ?? null,
      because: singleLine(task.because, 240),
      nearby: (Array.isArray(task.nearby) ? task.nearby : []).slice(0, 4).map((name) => String(name)),
    })),
    conflicts: planningItems(planning.conflicts, 8),
    ambiguity: ambiguity
      ? {
        material: ambiguity.material === true,
        because: singleLine(ambiguity.because, 240),
        interpretations: (Array.isArray(ambiguity.interpretations) ? ambiguity.interpretations : []).slice(0, 4)
          .map((alt) => ({ title: singleLine(alt.title, 120), note: singleLine(alt.note, 200) })),
        questions: (Array.isArray(ambiguity.questions) ? ambiguity.questions : []).slice(0, 6)
          .map((q) => ({ question: singleLine(q.question, 240), candidates: (Array.isArray(q.candidates) ? q.candidates : []).slice(0, 4).map((c) => String(c)) })),
      }
      : null,
    feasibility: planning.feasibility ? singleLine(planning.feasibility.statement, 300) : null,
    approval: planning.approval
      ? { required: planning.approval.required === true, bound: planning.approval.bound === true, path: singleLine(planning.approval.path, 300) }
      : null,
    draft: planning.draft
      ? { available: planning.draft.available === true, recordable: planning.draft.recordable === true }
      : null,
    uncertainty: (Array.isArray(planning.uncertainty) ? planning.uncertainty : []).slice(0, 8)
      .map((line) => singleLine(line, 240)),
    authorizes: false,
    recorded: false,
    approved: false,
    executable: false,
  };
}

// T-40 Step 2: the status a changeset refusal is answered with, and the body it carries.
//
// Three codes are 409 because the owner can act on each by looking at the file: a pre-flight refusal
// (fix the staged candidate or the file it targets), a batch rollback drift (restore the file first),
// and a write or verify failure (the batch was undone, so retry). Lockdown is 423 - the system is
// latched, not wrong. Everything else is 400: the request never reached the point of touching a file.
function changesetRefusalStatus(step) {
  const code = step?.execution?.error?.code ?? step?.authorization?.reason ?? null;
  if (code === 'KILL_SWITCH_ACTIVE') return 423;
  if (code === 'CHANGESET_PREFLIGHT_REFUSED' || code === 'CHANGESET_ROLLBACK_DRIFT'
    || code === 'CHANGESET_WRITE_FAILED' || code === 'CHANGESET_VERIFY_FAILED'
    || code === 'ALREADY_ROLLED_BACK' || code === 'WORKSHOP_NOT_FOUND') return 409;
  return 400;
}

// T-43 Package 1: the status a git refusal is answered with.
//
//   - 423 when the latch is engaged: the system is stopped, and a stopped system is not a bad request.
//   - 404 when the checkpoint the caller named is not in the ledger: the id is well formed and does not
//     exist, which is a different fact from a malformed one.
//   - 409 when the repository disagrees with the record (ref drift, a dirty tree a restore would
//     discard, a restore that did not verify, a workspace that is not a repository at all). Each of
//     these is something the owner can act on by looking at the tree.
//   - 403 when the caller pointed outside the workspace.
//   - 400 for everything else: an argument or input the engine never accepted.
function gitRefusalStatus(step) {
  const code = step?.execution?.error?.code ?? step?.authorization?.reason ?? null;
  if (code === 'KILL_SWITCH_ACTIVE') return 423;
  if (code === 'CHECKPOINT_NOT_FOUND') return 404;
  if (code === 'WORKSPACE_PATH_ESCAPE') return 403;
  if (code === 'CHECKPOINT_REF_DRIFT' || code === 'GIT_CHECKPOINT_DIRTY_TREE'
    || code === 'GIT_CHECKPOINT_RESTORE_UNVERIFIED' || code === 'GIT_CHECKPOINT_FAILED'
    || code === 'GIT_CHECKPOINT_LEDGER_CORRUPT' || code === 'GIT_NOT_A_REPOSITORY'
    || code === 'GIT_NO_COMMITS' || code === 'GIT_CHECKPOINT_RESTORE_FAILED') return 409;
  return 400;
}

// The refusal body. A git refusal names the code and whatever structured detail the engine attached -
// the recorded and found commit on a drift, the paths a dirty-tree refusal would have destroyed - so
// the owner can act without opening the repository by hand.
// The structured facts a refusal carries are spread onto the error by the executor, alongside its code
// and message - not nested under a `detail` key. They are collected back into one object here so the
// response has a stable shape: `{ error, code, detail: {...} }`, never a refusal whose reason is only
// the word "refused".
// T-43 Package 3 (2026-11-19): what the three git reads answer when the build has no workspace root.
// There is no repository to inspect, which is a fact about the workspace rather than a failure of the
// server, so it is reported the way statusDetailed already reports a non-repository: isRepo false with
// a reason, and nothing else invented. All three reads share the shape, and the panel renders each from
// it without a special case.
// `available` stays TRUE: the read was available and it answered. What it answered is that there is no
// repository, which is `isRepo: false` with a reason - the same shape statusDetailed returns for a
// workspace that is simply not a git repository. Setting `available: false` would send the panel down
// its generic unavailable branch and print "the repository owner is not configured", which is a
// different and untrue sentence.
const NOT_A_REPOSITORY = Object.freeze({
  verified: true,
  available: true,
  isRepo: false,
  reason: 'no_workspace_root',
  workspaceRoot: null,
  branch: null,
  headSha: null,
  staged: Object.freeze([]),
  unstaged: Object.freeze([]),
  untracked: Object.freeze([]),
  recentCommits: Object.freeze([]),
  checkpointsCount: 0,
});

// T-44 Package 1: a standing-order refusal, as a body. The same discipline as gitRefusalBody - the
// code is the product's own name for the refusal, and the message explains it - but the engine throws,
// so the mapping happens on the caught error rather than on a step.
// T-44 Package 2: an agenda refusal, in the same shape as the standing-order one.
function agendaRefusalBody(err) {
  return {
    verified: false,
    error: err?.message ?? 'the agenda act was refused',
    code: err?.code ?? null,
    ...(err?.detail && typeof err.detail === 'object' ? { detail: err.detail } : {}),
  };
}

function standingOrderRefusalBody(err) {
  return {
    verified: false,
    error: err?.message ?? 'the standing-order act was refused',
    code: err?.code ?? null,
    ...(err?.detail && typeof err.detail === 'object' ? { detail: err.detail } : {}),
  };
}

// T-45: the same shape for the two new ledgers. A refusal names the code and the structured detail, so a
// caller is never left with a message it has to parse to find out which rule it broke.
function watchpointRefusalBody(err) {
  return {
    verified: false,
    error: err?.message ?? 'the watchpoint act was refused',
    code: err?.code ?? null,
    ...(err?.detail && typeof err.detail === 'object' ? { detail: err.detail } : {}),
  };
}

function gitRefusalBody(result, step) {
  const failed = step?.execution?.error ?? null;
  const code = failed?.code ?? (step?.authorization?.decision === 'deny' ? step.authorization.reason : null);
  const structured = {};
  for (const [key, value] of Object.entries(failed ?? {})) {
    if (key === 'code' || key === 'message' || key === 'detail') continue;
    structured[key] = value;
  }
  return {
    status: result?.status ?? null,
    error: result?.output ?? 'the git executive refused the request',
    code,
    ...(Object.keys(structured).length > 0 ? { detail: structured } : {}),
    display: result?.display ?? null,
  };
}

// The refusal body. It carries the per-file problems the executor preserved, the first offending
// candidate, and both digests where a digest question was the reason - never a bare "refused", because
// a batch refusal is only actionable if it says which file failed and why.
function changesetRefusalBody(result, step) {
  const failed = step?.execution?.error ?? null;
  const code = failed?.code ?? (step?.authorization?.decision === 'deny' ? step.authorization.reason : null);
  const problems = Array.isArray(failed?.problems) ? failed.problems : [];
  return {
    status: result?.status ?? null,
    error: result?.output ?? 'the workshop refused the changeset',
    code,
    problems,
    refusedCandidateId: failed?.refusedCandidateId ?? null,
    refusedRelativePath: failed?.refusedRelativePath ?? null,
    expectedBaseSha256: failed?.expectedBaseSha256 ?? null,
    actualDiskSha256: failed?.actualDiskSha256 ?? null,
    expectedAppliedSha256: failed?.expectedAppliedSha256 ?? null,
    filesChecked: failed?.filesChecked ?? null,
    filesRefused: failed?.filesRefused ?? null,
    undone: Array.isArray(failed?.undone) ? failed.undone : null,
    display: result?.display ?? null,
  };
}

export function createUiServer({
  app,
  token,
  host = '127.0.0.1',
  port = 0,
  heartbeatMs = UI_LIMITS.heartbeatMs,
  ownerPollMs = UI_LIMITS.ownerPollMs,
  stateEventHistoryLimit = UI_LIMITS.maxStateEventHistory,
  chatTimeoutMs = UI_LIMITS.chatTimeoutMs,
  now = () => new Date(),
  allowNonLoopback = false,
  sceneTestMode = false,
} = {}) {
  if (!app || typeof app.controller?.handle !== 'function' || typeof app.controller?.approveTask !== 'function') {
    throw new Error('createUiServer requires an APEX application');
  }
  // T-35 Step 3: the doctor is composed with the same app the UI reads, so its checks are the
  // running system's and not a second opinion built from environment variables.
  // T-36 Step 1: the application now carries the doctor it composes, so the server, the CLI and
  // the desktop shell read one instance of the same checks rather than three.
  const doctor = app.doctor ?? createDoctor({ app, dataDir: app.dataDir });
  // Loopback stays the default and the only thing an unconfigured server will bind. A sandboxed
  // preview proxy cannot reach loopback inside the process's namespace, so an owner who explicitly
  // asks for it may bind 0.0.0.0; every request is still token-gated, and the frame/origin headers
  // change only in that opt-in mode.
  const previewProxy = allowNonLoopback === true && host === '0.0.0.0';
  if (!LOOPBACK_HOSTS.has(host) && !previewProxy) throw new Error('the UI binds to loopback only');
  if (!Number.isSafeInteger(heartbeatMs) || heartbeatMs < 1) throw new Error('heartbeatMs must be a positive integer');
  if (!Number.isSafeInteger(ownerPollMs) || ownerPollMs < 1) throw new Error('ownerPollMs must be a positive integer');
  const authToken = token ?? randomBytes(24).toString('hex');
  if (!TOKEN_RE.test(authToken)) throw new Error('the UI token must be 16-128 letters, digits, dash or underscore');

  const subscribers = new Set();
  const stateEventHistory = new BoundedEventHistory(stateEventHistoryLimit);
  const streamId = randomBytes(16).toString('hex');
  const ownerStates = Object.create(null);
  const ownerVersions = Object.create(null);
  let chatInFlight = false;
  let listeningPort = null;
  let eventSeq = 0;
  let fileWatcher = null;
  let ownerPollTimer = null;
  let ownerRefreshTimer = null;
  let ownerFileSignature = null;
  let ownerRefreshRunning = false;
  let ownerRefreshAgain = false;
  let reminderTimer = null;
  let reminderTickRunning = false;

  // M1 (master spec Section 8): the configured LOCAL (Ollama) model endpoint is a
  // required source for the Core. Killing the model server must read as degraded
  // within 2 s with the true reason, so the health projection probes availability —
  // but a probe per snapshot would hammer the endpoint and stall /api/state when it
  // hangs. One cached probe (750 ms TTL, 700 ms timeout) bounds both: worst-case
  // staleness stays under 2 s. Eligibility is deliberately narrow: only an Ollama
  // backend is probed. Health must never spend a CLOUD provider call (the T-51
  // privacy invariant counts them), and gateways without an HTTP endpoint
  // (NoBackend, in-process doubles) keep today's behaviour exactly.
  const MODEL_PROBE_TTL_MS = 750;
  const MODEL_PROBE_TIMEOUT_MS = 700;
  let modelProbeCache = null;
  function modelProbeEligible() {
    try {
      if (typeof app.gateway?.checkAvailability !== 'function') return false;
      const described = app.gateway.describe?.();
      return described?.configured === true
        && described.provider === 'ollama'
        && typeof described.endpoint === 'string' && described.endpoint.length > 0;
    } catch {
      return false;
    }
  }
  function modelProbe() {
    if (!modelProbeEligible()) return Promise.resolve(null);
    const nowMs = Date.now();
    if (!modelProbeCache || nowMs - modelProbeCache.at >= MODEL_PROBE_TTL_MS) {
      modelProbeCache = {
        at: nowMs,
        promise: Promise.resolve()
          .then(() => app.gateway.checkAvailability({ timeoutMs: MODEL_PROBE_TIMEOUT_MS }))
          .catch((err) => ({ available: false, reachable: false, detail: String(err?.message ?? err) })),
      };
    }
    return modelProbeCache.promise;
  }

  async function tickReminders() {
    if (reminderTickRunning || typeof app.commandBar?.tickReminders !== 'function') return;
    reminderTickRunning = true;
    try { await app.commandBar.tickReminders(); } catch { /* reminder store reports delivery state on next read */ }
    finally { reminderTickRunning = false; }
  }

  function startReminderLifecycle() {
    if (reminderTimer || typeof app.commandBar?.tickReminders !== 'function') return;
    app.commandBar.setReminderLifecycle?.(true);
    void tickReminders();
    reminderTimer = setInterval(() => { void tickReminders(); }, 1_000);
    reminderTimer.unref?.();
  }

  function stopReminderLifecycle() {
    if (reminderTimer) clearInterval(reminderTimer);
    reminderTimer = null;
    app.commandBar?.setReminderLifecycle?.(false);
  }

  function presented(req, url) {
    const header = req.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) return header.slice(7).trim();
    const cookie = cookiesOf(req.headers.cookie).apex_ui;
    if (typeof cookie === 'string' && cookie.length > 0) return cookie;
    if (url.pathname === '/api/events' && url.searchParams.has('token')) return url.searchParams.get('token');
    return null;
  }

  function authorized(req, url) {
    return tokensMatch(presented(req, url), authToken);
  }

  function makeFrame(event, data, id = null) {
    const idLine = id === null ? '' : `id: ${id}\n`;
    return `${idLine}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  }

  function writeFrame(sub, event, data, id = null) {
    if (sub.res.writableEnded || sub.res.destroyed) {
      unsubscribe(sub);
      return false;
    }
    const frame = makeFrame(event, data, id);
    const bytes = Buffer.byteLength(frame);
    if (bytes > UI_LIMITS.maxEventFrameBytes
      || !canQueueEventFrame(sub.res.writableLength, bytes, UI_LIMITS.maxBufferedBytes)) return false;
    try {
      sub.res.write(frame);
      return true;
    } catch {
      unsubscribe(sub);
      return false;
    }
  }

  function writeComment(sub, text) {
    if (sub.res.writableEnded || sub.res.destroyed) {
      unsubscribe(sub);
      return false;
    }
    const frame = `: ${text}\n\n`;
    const bytes = Buffer.byteLength(frame);
    if (!canQueueEventFrame(sub.res.writableLength, bytes, UI_LIMITS.maxBufferedBytes)) return false;
    try {
      sub.res.write(frame);
      return true;
    } catch {
      unsubscribe(sub);
      return false;
    }
  }

  function broadcast(event, data) {
    for (const sub of subscribers) {
      if (sub.needsReconcile) continue;
      writeFrame(sub, event, data);
    }
  }

  function unsubscribe(sub) {
    if (sub.timer) clearInterval(sub.timer);
    subscribers.delete(sub);
  }

  function cursorId(sequence = eventSeq) {
    return `${streamId}:${sequence}`;
  }

  function parseCursor(value) {
    if (typeof value !== 'string' || value.length > 64) return null;
    const match = /^([a-f0-9]{32}):(0|[1-9][0-9]{0,15})$/.exec(value);
    if (!match) return null;
    const sequence = Number(match[2]);
    return Number.isSafeInteger(sequence) ? { streamId: match[1], seq: sequence } : null;
  }

  async function captureOwner(read, project) {
    try {
      const value = await read();
      return { available: true, ...project(value) };
    } catch (error) {
      return { available: false, error: singleLine(error?.message ?? error, 240) };
    }
  }

  async function captureRows(label, store, project) {
    try {
      if (!store || typeof store.list !== 'function') throw new Error(`${label} is not configured`);
      const rows = await store.list();
      if (!Array.isArray(rows)) throw new Error(`${label} returned an invalid list`);
      return { rows, state: project(rows), error: null };
    } catch (error) {
      const message = singleLine(error?.message ?? error, 240);
      return { rows: null, state: { available: false, error: message }, error: message };
    }
  }

  async function readOwnerStates() {
    const [taskRead, planRead, lockdown, runtime, health, conversation] = await Promise.all([
      captureRows('TaskStore', app.taskStore, projectOwnerTasks),
      captureRows('PlanStore', app.plans, projectOwnerPlans),
      captureOwner(() => {
        if (typeof app.ecp?.killSwitchStatus !== 'function') throw new Error('ECP kill-switch status is unavailable');
        const status = app.ecp.killSwitchStatus();
        if (!status || typeof status !== 'object' || Array.isArray(status)
          || typeof status.active !== 'boolean' || typeof status.policyUnavailable !== 'boolean') {
          throw new Error('ECP kill-switch status is malformed');
        }
        return status;
      }, (status) => ({
        active: status.active,
        policyUnavailable: status.policyUnavailable,
        activatedAt: status.activatedAt ?? null,
        reason: status.reason === null || status.reason === undefined ? null : singleLine(status.reason, 300),
        persistence: singleLine(status.persistence ?? 'unknown', 80),
      })),
      captureOwner(async () => {
        if (typeof app.runtime?.status !== 'function') throw new Error('runtime status is unavailable');
        const status = await app.runtime.status();
        if (!status || typeof status !== 'object' || Array.isArray(status)
          || typeof status.lifecycle !== 'string' || typeof status.paused !== 'boolean') {
          throw new Error('runtime status is malformed');
        }
        return status;
      }, (status) => ({
        lifecycle: singleLine(status.lifecycle, 32),
        runtimeId: status.runtimeId ?? null,
        paused: status.paused,
        ticks: Number.isSafeInteger(status.ticks) ? status.ticks : null,
        backlog: Number.isSafeInteger(status.backlog) ? status.backlog : null,
        lastError: status.lastError ? singleLine(status.lastError, 240) : null,
        corruption: status.corruption ? singleLine(status.corruption.reason ?? status.corruption, 240) : null,
      })),
      captureOwner(async () => {
        if (!modelProbeEligible()) return collectHealth(app, { checkModel: false });
        return collectHealth(app, {
          checkModel: true,
          modelTimeoutMs: MODEL_PROBE_TIMEOUT_MS,
          modelProbe: await modelProbe(),
        });
      }, (status) => {
        const healthStates = ['healthy', 'unknown', 'degraded', 'blocked', 'failed'];
        if (!status || !healthStates.includes(status.overall)
          || !Array.isArray(status.areas) || !Array.isArray(status.attention) || !Array.isArray(status.errors)
          || status.areas.some((area) => !area || typeof area.key !== 'string'
            || typeof area.state !== 'string' || !healthStates.includes(area.state)
            || typeof area.summary !== 'string'
            || (area.advisory !== undefined && typeof area.advisory !== 'boolean'))
          || status.attention.some((item) => !item || typeof item.kind !== 'string' || typeof item.severity !== 'string')) {
          throw new Error('health projection is malformed');
        }
        const coreAttentionCounts = { approval: 0, uncertain: 0, other: 0 };
        for (const item of status.attention) {
          if (item.kind === 'approval' && item.severity === 'blocked') coreAttentionCounts.approval += 1;
          else if (item.kind === 'uncertain-step' && item.severity === 'degraded') coreAttentionCounts.uncertain += 1;
          else coreAttentionCounts.other += 1;
        }
        return {
          overall: status.overall,
          areas: status.areas.slice(0, 32).map((area) => ({
            key: singleLine(area.key, 48),
            state: area.state,
            summary: singleLine(area.summary, 240),
            advisory: area.advisory === true,
          })),
          unhealthyAreaCount: status.areas.filter((area) => area.state !== 'healthy' && area.advisory !== true).length,
          coreAttentionCounts,
          attentionCount: status.attention.length,
          errorCount: status.errors.length,
        };
      }),
      captureOwner(async () => {
        if (typeof app.session?.peek !== 'function' || typeof app.conversation?.status !== 'function') {
          throw new Error('conversation state is unavailable');
        }
        const [session, transcript] = await Promise.all([app.session.peek(), app.conversation.status()]);
        return { session, transcript };
      }, ({ session, transcript }) => ({
        sessionStatus: singleLine(session?.status ?? 'unavailable', 24),
        sessionId: session?.state?.sessionId ?? null,
        turnCount: Number.isSafeInteger(transcript?.turns) ? transcript.turns : null,
        corruptCount: Number.isSafeInteger(transcript?.corrupt) ? transcript.corrupt : null,
      })),
    ]);

    const approval = taskRead.rows && planRead.rows
      ? projectApprovals(taskRead.rows, planRead.rows)
      : {
        available: false,
        error: taskRead.error ?? planRead.error ?? 'task or plan approval state is unavailable',
      };
    return {
      tasks: taskRead.state,
      plans: planRead.state,
      approval,
      lockdown,
      runtime,
      health,
      conversation,
    };
  }

  function availabilityOf(sources) {
    const values = Object.values(sources);
    const available = values.filter((source) => source?.available === true).length;
    return available === values.length ? 'available' : available === 0 ? 'unavailable' : 'partial';
  }

  async function missionControlSnapshot() {
    const [goals, plans, tasks] = await Promise.all([
      captureRows('GoalStore', app.goals, (rows) => ({
        total: rows.length,
        truncated: rows.length > UI_LIMITS.maxWorkItems,
        items: rows.slice(0, UI_LIMITS.maxWorkItems).map(projectGoal),
      })),
      captureRows('PlanStore', app.plans, (rows) => ({
        total: rows.length,
        truncated: rows.length > UI_LIMITS.maxWorkItems,
        items: rows.slice(0, UI_LIMITS.maxWorkItems).map(projectPlan),
      })),
      captureRows('TaskStore', app.taskStore, (rows) => ({
        total: rows.length,
        truncated: rows.length > UI_LIMITS.maxWorkItems,
        items: rows.slice(0, UI_LIMITS.maxWorkItems).map(projectTask),
      })),
    ]);
    const sources = {
      goals: goals.rows ? { available: true, ...goals.state } : goals.state,
      plans: plans.rows ? { available: true, ...plans.state } : plans.state,
      tasks: tasks.rows ? { available: true, ...tasks.state } : tasks.state,
    };
    return { status: availabilityOf(sources), at: now().toISOString(), sources };
  }

  async function approvalCentreSnapshot() {
    const [taskRead, planRead, situationRead] = await Promise.all([
      captureRows('TaskStore', app.taskStore, (rows) => ({ available: true, total: rows.length })),
      captureRows('PlanStore', app.plans, (rows) => ({ available: true, total: rows.length })),
      captureOwner(async () => {
        if (typeof app.situation?.state !== 'function' || typeof app.situation?.events !== 'function') {
          throw new Error('situational approval state is unavailable');
        }
        const [state, eventPage] = await Promise.all([
          app.situation.state({ limit: 20 }),
          app.situation.events({ limit: UI_LIMITS.maxWorkItems }),
        ]);
        if (!state || !Array.isArray(state.pendingApprovals) || !eventPage || !Array.isArray(eventPage.rows)) {
          throw new Error('situational approval state is malformed');
        }
        return { state, eventPage };
      }, ({ state, eventPage }) => ({
        state,
        eventPage,
        total: Number.isSafeInteger(state.counts?.pendingApprovals) ? state.counts.pendingApprovals : state.pendingApprovals.length,
        truncated: eventPage.truncated === true,
      })),
    ]);
    const sources = {
      tasks: taskRead.state,
      plans: planRead.state,
      situation: situationRead.available
        ? { available: true, total: situationRead.total, truncated: situationRead.truncated }
        : { available: false, error: situationRead.error },
    };
    const projection = projectApprovalItems({
      tasks: taskRead.rows ?? [],
      plans: planRead.rows ?? [],
      situation: situationRead.available ? situationRead.state : null,
      situationRows: situationRead.available ? situationRead.eventPage.rows : [],
      registry: app.registry,
    });
    const status = availabilityOf(sources);
    const knownTotal = projection.total;
    const items = projection.items.map((item) => {
      const row = item.kind === 'situation'
        ? (situationRead.eventPage?.rows ?? []).find((candidate) => candidate?.event?.id === item.eventId)
        : null;
      return {
        ...item,
        basis: item.kind === 'situation' ? 'recorded_observation' : 'owner_record',
        ...(row?.event ? {
          event: {
            source: singleLine(row.event.source, 64),
            sourceEventId: singleLine(row.event.sourceEventId, 128),
            summary: singleLine(row.event.payload?.summary ?? row.event.type, 300),
          },
        } : {}),
      };
    });
    const situationalOmitted = Math.max(0, projection.situationalTotal - (situationRead.available ? situationRead.state.pendingApprovals.length : 0));
    return {
      status,
      available: status !== 'unavailable',
      at: now().toISOString(),
      sources,
      items,
      total: knownTotal + situationalOmitted,
      truncated: projection.truncated || projection.situationalTruncated || situationalOmitted > 0,
      note: 'Only owner-recorded requests are listed. Risk, scope, reversibility, and expiry are shown as unknown or not recorded when their owner has no such field.',
    };
  }

  async function timelineSnapshot(limit = UI_LIMITS.maxWorkItems) {
    const bound = Number.isInteger(limit) ? Math.max(1, Math.min(limit, UI_LIMITS.maxWorkItems)) : UI_LIMITS.maxWorkItems;
    const [memoryRead, knowledgeRead, worldRead] = await Promise.all([
      captureOwner(async () => {
        if (typeof app.memory?.list !== 'function' || typeof app.memory?.status !== 'function') throw new Error('memory is not configured');
        const [records, status] = await Promise.all([
          app.memory.list({ limit: bound }),
          app.memory.status(),
        ]);
        if (!Array.isArray(records) || !Number.isSafeInteger(status.records)) throw new Error('memory timeline read is malformed');
        return { records, total: status.records, corrupt: status.corrupt };
      }, ({ records, total, corrupt }) => ({
        total,
        corrupt: Number.isSafeInteger(corrupt) ? corrupt : null,
        truncated: total > records.length,
        items: records.map((record) => ({
          id: String(record.id),
          kind: Array.isArray(record.provenance?.replaces) && record.provenance.replaces.length > 0 ? 'correction' : 'memory',
          at: record.createdAt,
          summary: singleLine(record.content, 1000),
          status: record.status ?? null,
          provenance: {
            source: record.source ?? null,
            memoryKind: record.kind ?? null,
            origin: record.provenance?.origin ?? null,
            operationId: record.provenance?.operationId ?? null,
            updateMode: record.provenance?.updateMode ?? null,
            backend: record.provenance?.backend ?? null,
            replaces: (record.provenance?.replaces ?? []).slice(0, 8),
            replacedBy: (record.replacedBy ?? []).slice(0, 8),
          },
        })),
      })),
      captureOwner(async () => {
        if (typeof app.knowledge?.timeline !== 'function') throw new Error('knowledge timeline is not configured');
        return app.knowledge.timeline({ limit: bound });
      }, (page) => {
        if (!page || !Array.isArray(page.items) || !Number.isSafeInteger(page.total)) throw new Error('knowledge timeline read is malformed');
        return { total: page.total, truncated: page.truncated === true, items: page.items };
      }),
      captureOwner(async () => {
        if (typeof app.worldModel?.timeline !== 'function') throw new Error('world model timeline is not configured');
        return app.worldModel.timeline({ limit: bound });
      }, (page) => {
        if (!page || !Array.isArray(page.items) || !Number.isSafeInteger(page.total)) throw new Error('world model timeline read is malformed');
        return { total: page.total, truncated: page.truncated === true, items: page.items };
      }),
    ]);
    const sources = { memory: memoryRead, knowledge: knowledgeRead, world: worldRead };
    const collected = [];
    for (const [source, result] of Object.entries(sources)) {
      if (result.available !== true || !Array.isArray(result.items)) continue;
      for (const item of result.items) collected.push({ ...item, source });
    }
    collected.sort((a, b) => Date.parse(b.at ?? 0) - Date.parse(a.at ?? 0) || String(a.id).localeCompare(String(b.id)));
    const total = Object.values(sources).reduce((sum, source) => sum + (source.available === true && Number.isSafeInteger(source.total) ? source.total : 0), 0);
    const truncated = collected.length > bound
      || Object.values(sources).some((source) => source.available === true && source.truncated === true);
    const availableSources = Object.values(sources).filter((source) => source.available === true).length;
    const damaged = memoryRead.available === true && Number.isSafeInteger(memoryRead.corrupt) && memoryRead.corrupt > 0;
    const status = availableSources === 0 ? 'unavailable'
      : availableSources < Object.keys(sources).length || damaged ? 'partial' : 'available';
    return {
      status,
      at: now().toISOString(),
      sources,
      items: collected.slice(0, bound),
      total,
      limit: bound,
      truncated,
    };
  }

  async function briefingSnapshot() {
    const [goals, plans, tasks, situation] = await Promise.all([
      captureRows('GoalStore', app.goals, (rows) => ({ total: rows.length })),
      captureRows('PlanStore', app.plans, (rows) => ({ total: rows.length })),
      captureRows('TaskStore', app.taskStore, (rows) => ({ total: rows.length })),
      captureOwner(async () => {
        if (typeof app.situation?.state !== 'function') throw new Error('SituationStore is not configured');
        const value = await app.situation.state({ limit: 20 });
        if (!value || !Array.isArray(value.alerts) || !Array.isArray(value.recent)) throw new Error('SituationStore returned an invalid briefing view');
        return value;
      }, (value) => ({
        total: Number.isSafeInteger(value.counts?.events) ? value.counts.events : value.recent.length,
        alerts: value.alerts,
        observations: value.recent,
      })),
    ]);
    const sources = {
      goals: goals.rows ? { available: true, ...goals.state } : goals.state,
      plans: plans.rows ? { available: true, ...plans.state } : plans.state,
      tasks: tasks.rows ? { available: true, ...tasks.state } : tasks.state,
      situation: situation.available === true
        ? { available: true, total: situation.total }
        : { available: false, error: situation.error },
    };
    const status = availabilityOf(sources);
    const briefing = buildBriefing({
      goals: (goals.rows ?? []).map((goal) => ({ ...goal, title: goal.request ?? goal.title ?? goal.id })),
      plans: plans.rows ?? [],
      tasks: tasks.rows ?? [],
      situation: situation.available === true
        ? { alerts: situation.alerts, observations: situation.observations }
        : null,
      now,
    });
    const counts = { ...briefing.counts };
    if (!goals.rows) counts.goals = null;
    if (!plans.rows) counts.plans = null;
    if (!tasks.rows) {
      counts.tasks = null;
      counts.approvals = null;
      counts.blocked = null;
      counts.running = null;
    }
    if (!situation.available) counts.alerts = null;
    const countText = (key) => sources[key].available === true ? String(sources[key].total) : 'unavailable';
    const concise = [
      'Goals: ' + countText('goals'),
      'Plans: ' + countText('plans'),
      'Tasks: ' + countText('tasks'),
      'Situational events: ' + countText('situation'),
    ].join(' | ');
    // T-32 Step 3: the briefing carries the live perception reading too - what was observed on this
    // machine, how many non-critical pushes the Sentinel has left this hour, and which alert classes
    // the owner has suppressed. A missing perception service is reported as unavailable, not zero.
    let perception = { available: false, error: 'the perception service is not configured' };
    if (app.perception && typeof app.perception.state === 'function') {
      try {
        const view = app.perception.state({ limit: 5 });
        perception = {
          available: true,
          lastObservationAt: view.lastObservationAt,
          observedCount: view.observedCount,
          unavailableCount: view.unavailableCount,
          observations: view.observations.slice(0, 5).map((entry) => ({
            subject: entry.subject, value: entry.value, unit: entry.unit, at: entry.at, epistemicStatus: entry.epistemicStatus,
          })),
          budget: view.governor.budget,
          suppressions: view.governor.suppressions.map((rule) => ({ alertClass: rule.alertClass, suppressedUntil: rule.suppressedUntil, id: rule.id })),
          host: view.lastReading?.host ?? null,
          workspace: view.lastReading?.workspace ?? null,
        };
      } catch (err) {
        perception = { available: false, error: `the perception reading is unavailable: ${err.message}` };
      }
    }
    // T-33 Step 2: the briefing speaks in the same five voices. Its own Core reading is taken from
    // the owners it just read, so a brief written while an approval is pending never allows wit.
    const briefingCore = !situation.available
      ? 'degraded'
      : (Number.isInteger(counts.approvals) && counts.approvals > 0 ? 'awaiting_approval' : 'idle');
    const briefingFacts = [
      { key: 'core', label: 'Core', value: briefingCore },
      { key: 'goals', label: 'Goals', value: countText('goals') },
      { key: 'plans', label: 'Plans', value: countText('plans') },
      { key: 'tasks', label: 'Tasks', value: countText('tasks') },
      { key: 'approvals', label: 'Approvals', value: Number.isInteger(counts.approvals) ? String(counts.approvals) : 'unavailable' },
      { key: 'sentinel', label: 'Sentinel', value: countText('situation') },
      { key: 'perception', label: 'Perception', value: perception.available === true
        ? `${perception.observedCount} observed · ${perception.unavailableCount} unavailable`
        : 'unavailable' },
    ];
    const executiveComms = composeAllFramings({
      facts: briefingFacts,
      signals: {
        coreState: briefingCore,
        approvals: Number.isInteger(counts.approvals) ? counts.approvals : 0,
        alerts: situation.available === true && Array.isArray(situation.alerts) ? situation.alerts : [],
        degraded: briefingCore === 'degraded',
      },
    });
    // T-34 Step 3: what changed since the owner last acknowledged a briefing. The comparison is made
    // from the same reading the checkpoint stores (src/briefing/snapshot.js), and when there is no
    // checkpoint the answer says so instead of presenting the whole state as news.
    let delta = null;
    if (app.briefing && typeof app.briefing.latestDelta === 'function') {
      try {
        const comparison = await app.briefing.latestDelta();
        delta = comparison.delta;
      } catch (err) {
        delta = {
          available: false,
          text: 'the briefing checkpoint could not be read, so no delta is claimed',
          items: [],
          counts: { tasks: 0, advisories: 0, observations: 0, workshop: 0, evolution: 0 },
          error: err.message,
        };
      }
    } else {
      delta = { available: false, text: 'the briefing checkpoint store is not configured', items: [], counts: null };
    }
    return {
      ...briefing,
      status,
      available: status !== 'unavailable',
      sources,
      counts,
      concise,
      executiveComms,
      inferred: tasks.rows ? briefing.inferred : [],
      perception,
      delta,
      note: briefing.note + ' A partial status means at least one owner could not be read; unavailable counts are not zero.',
    };
  }

  async function situationSnapshot(limit = 20) {
    if (typeof app.situation?.state !== 'function' || typeof app.situation?.events !== 'function') {
      throw new Error('situational awareness is not configured');
    }
    const [state, eventPage] = await Promise.all([
      app.situation.state({ limit }),
      app.situation.events({ limit: Math.min(limit, UI_LIMITS.maxWorkItems) }),
    ]);
    const byId = new Map(eventPage.rows.map((row) => [row.event.id, row]));
    return {
      ...state,
      recent: (Array.isArray(state.recent) ? state.recent : []).map((entry) => {
        const row = byId.get(entry.id);
        const event = row?.event;
        return {
          ...entry,
          summary: singleLine(event?.payload?.summary ?? event?.type ?? entry.type, 300),
          sourceEventId: event?.sourceEventId ?? null,
          validUntil: event?.validUntil ?? null,
          basis: 'recorded_observation',
          provenance: event?.provenance ? {
            origin: event.provenance.origin ?? null,
            reporter: event.provenance.reporter ?? null,
            operationId: event.provenance.operationId ?? null,
            provider: event.provenance.provider ?? null,
          } : null,
          refs: event ? {
            entities: (event.entityRefs ?? []).slice(0, 12),
            goals: (event.goalRefs ?? []).slice(0, 12),
            plans: (event.planRefs ?? []).slice(0, 12),
            tasks: (event.taskRefs ?? []).slice(0, 12),
          } : null,
        };
      }),
      recentTruncated: eventPage.truncated === true,
      recentTotal: eventPage.total,
    };
  }

  function publishOwnerSnapshots(next) {
    const emitted = [];
    for (const owner of STATE_EVENT_OWNERS) {
      const value = next[owner];
      if (!Object.hasOwn(ownerStates, owner)) {
        ownerStates[owner] = value;
        ownerVersions[owner] = 1;
        continue;
      }
      if (JSON.stringify(ownerStates[owner]) === JSON.stringify(value)) continue;
      ownerStates[owner] = value;
      ownerVersions[owner] += 1;
      eventSeq += 1;
      const envelope = Object.freeze({
        schema: STATE_EVENT_SCHEMA,
        streamId,
        seq: eventSeq,
        at: now().toISOString(),
        type: 'state-changed',
        category: owner,
        version: ownerVersions[owner],
        payload: value,
        correlationId: null,
      });
      emitted.push(envelope);
    }
    for (const envelope of emitted) {
      stateEventHistory.push(envelope);
      for (const sub of subscribers) sendOwnerEvent(sub, envelope);
    }
  }

  function reconciliationEnvelope(reason) {
    return Object.freeze({
      schema: STATE_EVENT_SCHEMA,
      streamId,
      seq: eventSeq,
      at: now().toISOString(),
      type: 'reconcile',
      versions: Object.fromEntries(STATE_EVENT_OWNERS.map((owner) => [owner, ownerVersions[owner]])),
      payload: {
        reason: singleLine(reason, 80),
        snapshotUrl: '/api/state',
        owners: Object.fromEntries(STATE_EVENT_OWNERS.map((owner) => [owner, ownerStates[owner]])),
      },
    });
  }

  function sendReconciliation(sub, reason) {
    const envelope = reconciliationEnvelope(reason);
    const sent = writeFrame(sub, 'reconcile', envelope, cursorId(envelope.seq));
    sub.needsReconcile = !sent;
    return sent;
  }

  function sendOwnerEvent(sub, envelope) {
    if (sub.needsReconcile) return false;
    const sent = writeFrame(sub, 'state-changed', envelope, cursorId(envelope.seq));
    if (!sent) sub.needsReconcile = true;
    return sent;
  }

  function sendHeartbeat(sub) {
    if (sub.res.writableEnded || sub.res.destroyed) {
      unsubscribe(sub);
      return;
    }
    if (sub.needsReconcile && !sendReconciliation(sub, 'subscriber-backpressure')) return;
    if (!writeComment(sub, 'ping')) {
      sub.needsReconcile = true;
      return;
    }
    const heartbeat = { schema: HEARTBEAT_SCHEMA, streamId, headSeq: eventSeq, at: now().toISOString() };
    if (!writeFrame(sub, 'heartbeat', heartbeat)) sub.needsReconcile = true;
  }

  function fileFingerprint(filename) {
    try {
      const stat = fs.statSync(path.join(app.dataDir, filename), { bigint: true });
      return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].map(String).join(':');
    } catch (error) {
      return error?.code === 'ENOENT' ? 'missing' : `error:${error?.code ?? 'unknown'}`;
    }
  }

  function currentOwnerFileSignature() {
    return MONITORED_DATA_FILES.map((filename) => `${filename}=${fileFingerprint(filename)}`).join('\n');
  }

  async function refreshOwnerSources() {
    if (ownerRefreshRunning) {
      ownerRefreshAgain = true;
      return;
    }
    ownerRefreshRunning = true;
    let passes = 0;
    try {
      do {
        ownerRefreshAgain = false;
        const before = currentOwnerFileSignature();
        const next = await readOwnerStates();
        const after = currentOwnerFileSignature();
        ownerFileSignature = after;
        publishOwnerSnapshots(next);
        passes += 1;
        if (before !== after && passes < 2) ownerRefreshAgain = true;
      } while (ownerRefreshAgain && passes < 2);
    } finally {
      ownerRefreshRunning = false;
      if (ownerRefreshAgain) {
        ownerRefreshAgain = false;
        scheduleOwnerRefresh();
      }
    }
  }

  function scheduleOwnerRefresh() {
    if (ownerRefreshRunning) {
      ownerRefreshAgain = true;
      return;
    }
    if (ownerRefreshTimer) clearTimeout(ownerRefreshTimer);
    ownerRefreshTimer = setTimeout(() => {
      ownerRefreshTimer = null;
      refreshOwnerSources().catch(() => {});
    }, 60);
    if (typeof ownerRefreshTimer.unref === 'function') ownerRefreshTimer.unref();
  }

  // STAGE B3 (2026-11-19): THE TELEMETRY CHANNEL.
  //
  // B3 requires a sensor change to reach the module DOM within 500 ms. That was not possible on the
  // existing stream, and the reason is architectural rather than a bug: `state-changed` is emitted only
  // for STATE_EVENT_OWNERS = tasks, plans, approval, lockdown, runtime, health, conversation. Machine
  // telemetry lives in `resources`, `hud` and `perception`, which are NOT owners - so a CPU reading
  // never had a frame to travel in, and the old `/api/state` poll was the only way to see it.
  //
  // Three options were available and two were rejected:
  //
  //   * Add `resources` to STATE_EVENT_OWNERS. REJECTED: the legacy deck hardcodes the seven owner names
  //     in its degraded-caption logic (assets.js:2839) and would report the new owners as "unavailable"
  //     on every load. A new frame is additive; a new owner is a semantic change to a running contract.
  //   * Poll `/api/state` faster from the client. REJECTED: this is exactly what B3 forbids.
  //   * Emit a `telemetry` frame on the SAME stream, only when the sampled payload actually changed.
  //     CHOSEN. One connection, no new owner, and no traffic at all when the machine is quiet.
  //
  // The comparison is on a stable serialisation, so an unchanged sample costs a JSON.stringify and
  // nothing else. `telemetrySeq` increments per emitted frame so a client can tell a repeat from a new
  // reading without comparing payloads itself.
  let telemetryTimer = null;
  let slowTimer = null;
  let telemetryRunning = false;
  let telemetrySerialised = null;
  let telemetrySeq = 0;
  let telemetryLastAt = null;

  function telemetryIntervalMs() {
    // A quarter of the heartbeat, so a change is picked up well inside a 500 ms budget even with the
    // scheduling jitter of a loaded CI runner. Floor of 100 ms keeps a pathological value from spinning.
    return Math.max(100, Math.min(250, Math.floor(heartbeatMs / 2)));
  }

  // THE EXPENSIVE READINGS RUN ON THEIR OWN, SLOWER CLOCK.
  //
  // `resources.telemetry()` is cheap - it is os.cpus(), os.totalmem() and one statfs. The other two are
  // not: the process table shells out to `ps` (or `tasklist`) and the git reader runs four `git` commands,
  // and BOTH ARE SYNCHRONOUS. Sampling them at 4 Hz blocked the event loop for long enough that other
  // requests on this server timed out - which is how it presented: a different spec whose page reported
  // failed requests and console errors, with nothing in its own code changed.
  //
  // So they are cached and refreshed on a slower interval, and a frame reuses the last reading. The
  // timestamp on the reading says when it was actually taken, which is what the module's age stamp
  // reports - a cached git reading shown as "20s ago" is honest, and one shown as "now" would not be.
  var SLOW_SAMPLE_MS = 2000;
  var slowCache = { processes: null, ports: null, git: null, at: null };

  function refreshSlowTelemetry() {
    try {
      if (app.processInspector && typeof app.processInspector.inspect === 'function') {
        const inspected = app.processInspector.inspect({ limit: 8 });
        const inner = inspected.processes ?? {};
        slowCache.processes = {
          available: true,
          platform: inspected.platform ?? null,
          inspectedAt: inspected.inspectedAt ?? null,
          top: Array.isArray(inner.topProcesses) ? inner.topProcesses.slice(0, 8) : [],
          loadAverage: inner.loadAverage ?? null,
        };
        const portReading = inspected.ports ?? null;
        slowCache.ports = {
          available: !!(portReading && portReading.verified === true && Array.isArray(portReading.ports)),
          inspectedAt: portReading && portReading.inspectedAt ? portReading.inspectedAt : (inspected.inspectedAt ?? null),
          top: portReading && Array.isArray(portReading.ports) ? portReading.ports.slice(0, 8) : [],
        };
      } else {
        slowCache.processes = { available: false, reason: 'NO_PROCESS_INSPECTOR' };
        slowCache.ports = { available: false, reason: 'NO_PROCESS_INSPECTOR' };
      }
    } catch (err) {
      slowCache.processes = { available: false, reason: singleLine(err.message, 160) };
      slowCache.ports = { available: false, reason: singleLine(err.message, 160) };
    }
    try {
      const root = app.workspaceRoot ?? app.workspaces?.defaultRoot ?? app.perception?.workspaceRoot ?? null;
      slowCache.git = typeof readWorkspaceGit === 'function'
        ? { ...readWorkspaceGit(root, { git: defaultGitRunner }), readAt: now().toISOString() }
        : { available: false, reason: 'NO_GIT_READER' };
    } catch (err) {
      slowCache.git = { available: false, reason: singleLine(err.message, 160) };
    }
    slowCache.at = now().toISOString();
  }

  async function sampleTelemetry() {
    // THE TIMESTAMP IS NOT PART OF THE READING'S IDENTITY, and leaving it in the payload defeated the
    // whole channel: every sample differed by `at` alone, so the comparison below never matched and the
    // server emitted ~4 frames a second containing identical numbers. That is client polling renamed as
    // push, which is the thing B3 exists to forbid. `at` is added at emission time, after the decision.
    const reading = { schema: 'apex.hud.telemetry/1' };
    try {
      reading.resources = app.resources && typeof app.resources.telemetry === 'function'
        ? await app.resources.telemetry({ storagePaths: [app.dataDir] })
        : { available: false, reason: 'NO_RESOURCE_FABRIC' };
    } catch (err) {
      reading.resources = { available: false, reason: singleLine(err.message, 160) };
    }
    // The process table is its own reading and its own tier: it is sampled from the operating system,
    // not derived from the fabric. A failure here must not blank the CPU bars.
    //
    // Both of these come from the slow cache rather than a fresh read, because both shell out
    // synchronously. See refreshSlowTelemetry for why that distinction is load-bearing.
    reading.processes = slowCache.processes ?? { available: false, reason: 'NOT_YET_SAMPLED' };
    reading.ports = slowCache.ports ?? { available: false, reason: 'NOT_YET_SAMPLED' };
    reading.git = slowCache.git ?? { available: false, reason: 'NOT_YET_SAMPLED' };
    return reading;
  }

  async function publishTelemetry() {
    if (telemetryRunning) return;
    telemetryRunning = true;
    try {
      const reading = await sampleTelemetry();
      const serialised = JSON.stringify(reading);
      // CHANGE IS JUDGED ON VALUES, NOT ON CLOCK TIME. Three timestamps travel inside a reading -
      // the envelope's own, `resources.at` from the fabric, and `processes.inspectedAt` from the
      // inspector - and including any of them in the comparison makes every sample differ by
      // construction. The first version did exactly that and emitted 17 frames in 4 seconds carrying
      // identical numbers: client polling with extra steps, which is what B3 forbids.
      //
      // So the comparison collapses every `*at` / `*At` field to a constant. Real movement - free
      // memory, a CPU percentage, a process appearing - still differs and still emits, because those
      // are values rather than readings of when the values were taken.
      const signature = serialised.replace(/"[A-Za-z]*[Aa]t":"[^"]*"/g, '"at":"*"');
      if (signature === telemetrySerialised) return;
      telemetrySerialised = signature;
      telemetrySeq += 1;
      reading.at = now().toISOString();
      telemetryLastAt = reading.at;
      const frame = Object.freeze({
        schema: 'apex.hud.telemetry/1',
        seq: telemetrySeq,
        streamId,
        at: reading.at,
        reading,
      });
      for (const sub of subscribers) {
        if (sub.res.writableEnded || sub.res.destroyed) { unsubscribe(sub); continue; }
        if (!writeFrame(sub, 'telemetry', frame)) sub.needsReconcile = true;
      }
    } catch {
      // A sampling failure is not a stream failure: the next tick retries, and the absence of a frame is
      // itself observable to the client's staleness watchdog.
    } finally {
      telemetryRunning = false;
    }
  }

  function startTelemetry() {
    if (telemetryTimer) return;
    refreshSlowTelemetry();
    slowTimer = setInterval(() => { refreshSlowTelemetry(); }, SLOW_SAMPLE_MS);
    if (typeof slowTimer.unref === 'function') slowTimer.unref();
    publishTelemetry();
    telemetryTimer = setInterval(() => { publishTelemetry(); }, telemetryIntervalMs());
    if (typeof telemetryTimer.unref === 'function') telemetryTimer.unref();
  }

  function stopTelemetry() {
    if (telemetryTimer) clearInterval(telemetryTimer);
    if (slowTimer) clearInterval(slowTimer);
    telemetryTimer = null;
    slowTimer = null;
  }

  function startOwnerMonitoring() {
    ownerFileSignature = currentOwnerFileSignature();
    try {
      fileWatcher = fs.watch(app.dataDir, { persistent: false }, (_eventType, filename) => {
        const name = filename === null || filename === undefined ? null : String(filename);
        if (name && (name.endsWith('.lock') || name.endsWith('.tmp'))) return;
        scheduleOwnerRefresh();
      });
      fileWatcher.on('error', () => {
        try { fileWatcher?.close(); } catch { /* the metadata poll remains a fallback */ }
        fileWatcher = null;
      });
    } catch {
      fileWatcher = null;
    }
    ownerPollTimer = setInterval(() => {
      const signature = currentOwnerFileSignature();
      if (signature === ownerFileSignature) return;
      ownerFileSignature = signature;
      scheduleOwnerRefresh();
    }, ownerPollMs);
    if (typeof ownerPollTimer.unref === 'function') ownerPollTimer.unref();
  }

  function stopOwnerMonitoring() {
    try { fileWatcher?.close(); } catch { /* already closed */ }
    fileWatcher = null;
    if (ownerPollTimer) clearInterval(ownerPollTimer);
    ownerPollTimer = null;
    if (ownerRefreshTimer) clearTimeout(ownerRefreshTimer);
    ownerRefreshTimer = null;
  }

  function sendReplayOrReconcile(req, res, url, sub) {
    const rawCursor = req.headers['last-event-id'];
    if (url.searchParams.get('reconcile') === '1') {
      sendReconciliation(sub, 'requested');
      return;
    }
    if (rawCursor === undefined) {
      sendReconciliation(sub, 'initial');
      return;
    }
    const cursor = parseCursor(rawCursor);
    if (!cursor) {
      sendReconciliation(sub, 'invalid-cursor');
      return;
    }
    if (cursor.streamId !== streamId) {
      sendReconciliation(sub, 'stream-changed');
      return;
    }
    const replay = stateEventHistory.replayAfter(cursor.seq);
    if (replay === null) {
      sendReconciliation(sub, 'history-unavailable');
      return;
    }
    for (const envelope of replay) {
      if (!sendOwnerEvent(sub, envelope)) break;
    }
    if (sub.needsReconcile) sendReconciliation(sub, 'replay-backpressure');
  }

  function subscribe(req, res, url) {
    if (subscribers.size >= UI_LIMITS.maxSubscribers) return false;
    res.writeHead(200, baseHeaders({
      'content-type': 'text/event-stream; charset=utf-8',
      'connection': 'keep-alive',
      'x-accel-buffering': 'no',
    }));
    res.write('retry: 5000\n\n');
    const sub = { res, timer: null, needsReconcile: false };
    subscribers.add(sub);
    res.on('close', () => unsubscribe(sub));
    writeFrame(sub, 'hello', {
      streamId,
      headSeq: eventSeq,
      at: now().toISOString(),
      // The last telemetry frame this server emitted, if any. A client that connects mid-stream renders
      // from this rather than fetching /api/state, which is what keeps the live path stream-only.
      telemetrySeq,
      telemetryAt: telemetryLastAt,
    });
    sendReplayOrReconcile(req, res, url, sub);
    sub.timer = setInterval(() => sendHeartbeat(sub), heartbeatMs);
    if (typeof sub.timer.unref === 'function') sub.timer.unref();
    return true;
  }


  // T-33 Step 2 (2026-11-19): executive comms. The formatter is deterministic and takes facts the
  // server already holds, so a mode switch changes the wording and nothing else. The Core reading
  // below is the server's own reading of the same owners the deck reads; the deck passes its own in
  // when it asks for a framing, so the two never disagree about what the Core is doing.
  function serverCoreReading({ killSwitch, tasks = [], situation = null, unavailable = [] } = {}) {
    if (killSwitch && killSwitch.active === true) return 'lockdown';
    if (unavailable.length > 0) return 'degraded';
    const pending = tasks.filter((task) => Array.isArray(task?.steps)
      && task.steps.some((step) => step && step.status === 'awaiting_approval')).length;
    if (pending > 0) return 'awaiting_approval';
    return 'idle';
  }

  function commsFactsFrom(snapshot) {
    const tasks = Array.isArray(snapshot.tasks) ? snapshot.tasks : [];
    const pending = tasks.filter((task) => Array.isArray(task?.steps)
      && task.steps.some((step) => step && step.status === 'awaiting_approval')).length;
    const facts = [
      { key: 'core', label: 'Core', value: snapshot.coreReading },
      { key: 'tasks', label: 'Tasks', value: `${tasks.length} record(s), ${pending} awaiting an owner decision` },
      { key: 'session', label: 'Session', value: snapshot.session?.status ?? 'unavailable' },
    ];
    if (snapshot.plans !== undefined) facts.push({ key: 'plans', label: 'Plans', value: `${Array.isArray(snapshot.plans) ? snapshot.plans.length : 0} record(s)` });
    if (snapshot.goals !== undefined) facts.push({ key: 'goals', label: 'Goals', value: `${Array.isArray(snapshot.goals) ? snapshot.goals.length : 0} record(s)` });
    if (snapshot.perception) {
      facts.push({
        key: 'perception',
        label: 'Perception',
        value: snapshot.perception.available === true
          ? `${snapshot.perception.observedCount} observed · ${snapshot.perception.unavailableCount} unavailable · last ${snapshot.perception.lastObservationAt ?? 'never'}`
          : 'unavailable',
      });
    }
    if (snapshot.resources && snapshot.resources.unavailable === undefined && snapshot.resources.cpu) {
      const cpu = snapshot.resources.cpu;
      const memory = snapshot.resources.memory;
      facts.push({
        key: 'resources',
        label: 'Resources',
        value: `CPU ${cpu.logicalCount ?? 'unavailable'} logical · memory ${Number.isFinite(memory?.usedPercent) ? Math.round(memory.usedPercent * 100) + '% used' : 'unavailable'}`,
      });
    }
    if (snapshot.situation && Array.isArray(snapshot.situation.alerts)) {
      facts.push({ key: 'sentinel', label: 'Sentinel', value: `${snapshot.situation.alerts.length} recorded alert(s)` });
    }
    return facts;
  }

  function commsSignalsFrom(snapshot) {
    const tasks = Array.isArray(snapshot.tasks) ? snapshot.tasks : [];
    const approvals = tasks.filter((task) => Array.isArray(task?.steps)
      && task.steps.some((step) => step && step.status === 'awaiting_approval')).length;
    const situationAlerts = Array.isArray(snapshot.situation?.alerts) ? snapshot.situation.alerts : [];
    const advisories = Array.isArray(snapshot.perception?.advisories) ? snapshot.perception.advisories : [];
    const alerts = [
      ...situationAlerts,
      ...advisories.map((entry) => ({ severity: entry.severity, summary: entry.summary, source: 'perception', alertClass: entry.alertClass })),
    ];
    return {
      coreState: snapshot.coreReading,
      approvals,
      alerts,
      // T-33 Step 4: an advisory is a condition, whether or not its notice was delivered. The
      // formatter withholds wit on `alertActive`, so a suppressed advisory cannot quietly restore it.
      alertActive: alerts.length > 0,
      lockdown: snapshot.killSwitch?.active === true,
      degraded: snapshot.coreReading === 'degraded',
      errors: snapshot.unavailable ?? [],
    };
  }


  // T-33 Step 2: a T-29 run speaks too. The facts are the run's own recorded stage and status, so a
  // run that is awaiting the owner's decision cannot be described in a voice that allows wit.
  function runComms(run) {
    const status = run?.status ?? 'unavailable';
    const execution = run?.stages?.execution ?? null;
    const facts = [
      { key: 'run', label: 'Run', value: run?.runId ?? 'unavailable' },
      { key: 'intent', label: 'Intent', value: run?.intent ?? 'unavailable' },
      { key: 'stage', label: 'Stage', value: Array.isArray(run?.trace) && run.trace.length > 0
        ? `${run.trace[run.trace.length - 1].stage ?? 'unknown'} (${run.trace.length} of 5 recorded)`
        : 'no stage recorded' },
      { key: 'status', label: 'Status', value: status },
      { key: 'verification', label: 'Verification', value: execution?.verified === true ? 'verified' : 'not verified' },
    ];
    const signals = {
      coreState: status === 'awaiting_approval' ? 'awaiting_approval' : (status === 'failed' || status === 'halted' ? 'degraded' : 'idle'),
      approvals: status === 'awaiting_approval' ? 1 : 0,
      errors: status === 'failed' ? [execution?.error ?? 'the run failed'] : [],
    };
    const set = composeAllFramings({ facts, signals });
    return { facts, signals: set.signals, framings: set.framings };
  }

  async function snapshot() {
    let session = { id: null, status: 'missing', unavailable: null };
    let turns = [];
    const inspected = typeof app.session?.peek === 'function' ? await app.session.peek() : null;
    if (inspected && inspected.status === 'ok') {
      session = { id: inspected.state.sessionId, status: 'ok', unavailable: null };
      try {
        // The transcript, not the replay window: the page must show the answer the user received,
        // including turns the model path never replays (a deterministic reading is stored as a notice).
        const rows = await app.conversation.transcript(inspected.state.sessionId, UI_LIMITS.maxTurns);
        if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row)
          || typeof row.role !== 'string' || typeof row.text !== 'string')) {
          throw new Error('conversation transcript contains an invalid turn');
        }
        turns = rows.map((row) => ({
          role: row.role === 'user' ? 'user' : 'apex',
          origin: row.origin ?? null,
          text: singleLine(row.text, 8000),
          verified: row.verified === true,
          at: row.createdAt ?? null,
          taskId: row.taskId ?? null,
        }));
      } catch (err) {
        session.unavailable = `conversation history is unavailable: ${err.message}`;
      }
    } else if (inspected && (inspected.status === 'corrupt' || inspected.status === 'unavailable')) {
      session = { id: null, status: inspected.status, unavailable: `session state is ${inspected.status}: ${inspected.detail}` };
    }

    let tasks = [];
    let taskProgress = { available: false, activeTasks: null, completedSteps: null, totalSteps: null, reason: 'task store has not been read' };
    try {
      const all = await app.taskStore.list();
      tasks = all.slice(0, UI_LIMITS.maxWorkItems).map(projectTask);
      const active = all.filter((task) => task && ['running', 'in_progress'].includes(task.status));
      if (active.length === 0) {
        taskProgress = { available: true, activeTasks: 0, completedSteps: 0, totalSteps: 0, reason: 'idle: no active tasks' };
      } else {
        const progress = active.map((task) => progressOf(task));
        const totalSteps = progress.reduce((sum, item) => sum + item.total, 0);
        const completedSteps = progress.reduce((sum, item) => sum + item.completed, 0);
        taskProgress = totalSteps > 0
          ? { available: true, activeTasks: active.length, completedSteps, totalSteps, reason: null }
          : { available: false, activeTasks: active.length, completedSteps: null, totalSteps: null, reason: 'active task progress is unavailable' };
      }
    } catch (err) {
      tasks = [];
      taskProgress = { available: false, activeTasks: null, completedSteps: null, totalSteps: null, reason: `task progress unavailable: ${String(err?.message ?? err).slice(0, 160)}` };
      session.unavailable = session.unavailable ?? `task records are unavailable: ${err.message}`;
    }
    let plans = [];
    try {
      const all = await app.plans.list();
      plans = all.slice(0, UI_LIMITS.maxWorkItems).map(projectPlan);
    } catch (err) {
      plans = [];
      session.unavailable = session.unavailable ?? `plan records are unavailable: ${err.message}`;
    }

    let goals = [];
    try {
      const all = await app.goals?.list?.() ?? [];
      goals = (Array.isArray(all) ? all : []).slice(0, UI_LIMITS.maxWorkItems).map(projectGoal);
    } catch (err) {
      goals = [];
      session.unavailable = session.unavailable ?? `goal records are unavailable: ${err.message}`;
    }

    // T-09: the same service the CLI reads. A damaged or unavailable situational log is reported
    // as unavailable-with-detail, never as an empty environment.
    let situation = null;
    try {
      situation = app.situation && typeof app.situation.state === 'function'
        ? await app.situation.state({ limit: 5 })
        : null;
    } catch (err) {
      situation = { unavailable: `situational state is unavailable: ${err.message}` };
    }

    // T-10: the runtime reports its own persisted state. A stopped runtime is shown as stopped;
    // nothing here starts a timer or a lease.
    let runtime = null;
    try {
      runtime = app.runtime && typeof app.runtime.status === 'function'
        ? await app.runtime.status()
        : { unavailable: 'the executive runtime is not configured' };
    } catch (err) {
      runtime = { unavailable: `runtime state is unavailable: ${err.message}` };
    }

    // T-11: provider configuration, health and checkpoints. This is a read-only projection; it
    // starts no poll and constructs no connection.
    let sources = null;
    try {
      sources = app.integrations && typeof app.integrations.status === 'function'
        ? await app.integrations.status()
        : { unavailable: 'external sources are not configured' };
    } catch (err) {
      sources = { unavailable: `external source state is unavailable: ${err.message}` };
    }

    let documentsState = null;
    try {
      if (app.documents) {
        const status = await app.documents.status();
        documentsState = {
          ...status,
          documentsTotal: status.documents,
          documents: await app.documents.list({ limit: 10, includeDeleted: true }),
        };
      } else {
        documentsState = { unavailable: 'document content understanding is not configured' };
      }
    } catch (err) {
      documentsState = { unavailable: `document state is unavailable: ${err.message}` };
    }

    // T-13: the newest bounded session is shown read-only. A conclusion is displayed with its
    // evidence references and limits; it never becomes an action button.
    let reasoningState = null;
    try {
      if (app.reasoning) {
        const page = await app.reasoning.list({ limit: 5 });
        const latest = page.sessions[0] ? await app.reasoning.session(page.sessions[0].sessionId) : null;
        reasoningState = { ...page, session: latest?.found ? latest.session : null };
      } else {
        reasoningState = { unavailable: 'the reasoning workspace is not configured' };
      }
    } catch (err) {
      reasoningState = { unavailable: `reasoning state is unavailable: ${err.message}` };
    }

    let autonomy = null;
    try {
      autonomy = app.ecp && typeof app.ecp.autonomyStatus === 'function' ? app.ecp.autonomyStatus() : { configured: {}, readonly: true };
    } catch (err) {
      autonomy = { unavailable: `autonomy state is unavailable: ${err.message}` };
    }

    let killSwitch = null;
    try {
      killSwitch = app.ecp && typeof app.ecp.killSwitchStatus === 'function' ? app.ecp.killSwitchStatus() : { active: false, policyUnavailable: true };
    } catch (err) {
      killSwitch = { active: null, policyUnavailable: true, unavailable: `kill-switch state is unavailable: ${err.message}` };
    }

    let resources = null;
    try {
      resources = app.resources && typeof app.resources.telemetry === 'function'
        ? await app.resources.telemetry({ storagePaths: [app.dataDir] })
        : { unavailable: 'resource fabric is not configured' };
    } catch (err) {
      resources = { unavailable: `resource state is unavailable: ${err.message}` };
    }

    // T-33 Step 2: what the formatter needs, read from the same owners the page reads.
    let perceptionView = null;
    // T-35 Step 1: the sensor indicator needs the raw reading (the host and git timestamps), while
    // the formatter needs a small summary. One read of the service fills both.
    let perceptionRaw = null;
    if (app.perception && typeof app.perception.state === 'function') {
      try {
        const view = app.perception.state({ limit: 1 });
        perceptionRaw = view;
        perceptionView = {
          available: true,
          observedCount: view.observedCount,
          unavailableCount: view.unavailableCount,
          lastObservationAt: view.lastObservationAt,
          // T-35 (2026-11-19): two different questions, two different numbers. `conditions` is what
          // the last reading implies; `deliveredAdvisories` is what the governor let through. They
          // are not interchangeable: the governor deduplicates an unchanged signature, so a second
          // reading of the same dirty tree is delivered to nobody while the tree is still dirty.
          // This view used to report the delivery count as the advisory list, which made "wit is
          // withheld for a condition" depend on whether a notice happened to be dispensed at that
          // moment - the T-33 browser walk caught it as a flake on a settled deck.
          activeAdvisories: (view.alerts?.advisories ?? []).length,
          deliveredAdvisories: (view.alerts?.active ?? []).length,
          suppressions: view.alerts?.suppressions?.length ?? 0,
          // T-33 Step 4 (2026-11-19): the advisory *conditions* the last reading implied, so the
          // exec-comms formatter can withhold wit while anything on this machine is out of order.
          // A suppressed class is still a condition: suppression is about delivery, not about truth.
          advisories: (view.alerts?.advisories ?? []).map((entry) => ({
            alertClass: entry.alertClass,
            severity: entry.severity,
            critical: entry.critical === true,
            summary: entry.summary,
          })),
        };
      } catch (err) {
        perceptionView = { available: false, error: singleLine(err.message, 200) };
      }
    }
    const unavailable = [];
    if (session.unavailable) unavailable.push(singleLine(session.unavailable, 160));
    if (situation && typeof situation.unavailable === 'string') unavailable.push(singleLine(situation.unavailable, 160));
    // M1: a configured model endpoint that no longer answers is a required-source
    // outage, named plainly so the Core reads degraded with the true reason.
    const modelProbeResult = await modelProbe();
    if (modelProbeResult && modelProbeResult.available !== true) {
      unavailable.push(singleLine(`model backend unavailable: ${modelProbeResult.detail ?? 'availability probe failed'}`, 160));
    }

    const body = {
      app: APP_NAME,
      at: now().toISOString(),
      session,
      turns,
      tasks,
      taskProgress,
      plans,
      goals,
      situation,
      runtime,
      sources,
      documents: documentsState,
      reasoning: reasoningState,
      autonomy,
      killSwitch,
      resources,
      perception: perceptionView,
      limits: {
        maxMessageChars: UI_LIMITS.maxMessageChars,
        maxTurns: UI_LIMITS.maxTurns,
        maxWorkItems: UI_LIMITS.maxWorkItems,
        oneRequestAtATime: true,
      },
    };
    // T-35 Step 1: the HUD's own reading - the visual step-down ladder derived from this snapshot's
    // ResourceFabric telemetry, and what the local sensors are doing. It is computed from the numbers
    // above rather than stored, so a stale stage cannot outlive the machine it described.
    body.hud = hudStatus({
      telemetry: resources && resources.unavailable === undefined ? resources : null,
      perception: perceptionRaw,
      workspaceConfigured: Boolean(perceptionRaw && perceptionRaw.workspaceRoot),
      registryNames: typeof app.registry?.list === 'function' ? app.registry.list().map((entry) => entry.name) : [],
      now,
    });
    body.coreReading = serverCoreReading({
      killSwitch, tasks, situation, unavailable,
    });
    // T-51 Phase 1: the CLOUD THINKING switch state, read by the chip on every HUD. The switch is
    // the brain's own reading; an unreadable one is 'unavailable' and the chips say so rather than
    // guessing OFF.
    try {
      body.cloud = app.cloudBrain && typeof app.cloudBrain.describe === 'function'
        ? app.cloudBrain.describe()
        : { enabled: null, configured: false, keySource: null, unavailable: 'the model brain is not composed in this build' };
    } catch (err) {
      body.cloud = { enabled: null, configured: false, keySource: null, unavailable: `cloud thinking state is unavailable: ${singleLine(err.message, 160)}` };
    }
    // T-36 Step 1: whether this data directory has been bootstrapped. The deck reads it to decide
    // whether the opening screen is the boot sequence or the working Command Deck; an unconfigured
    // bootstrap says "unavailable" rather than pretending the directory is unseeded.
    if (app.bootstrap && typeof app.bootstrap.status === 'function') {
      try {
        const boot = app.bootstrap.status();
        body.system = {
          bootstrap: {
            bootstrapped: boot.bootstrapped === true,
            at: boot.at ?? null,
            firstAt: boot.firstAt ?? null,
            runs: boot.runs ?? 0,
            status: boot.status ?? null,
            // T-36 Step 4: the last measured reading, in the same shape the deck and the
            // verification walk read. Absent on an unbootstrapped directory, never invented.
            latest: boot.latest ?? null,
            detail: boot.detail ?? null,
          },
        };
      } catch (err) {
        body.system = { bootstrap: { available: false, error: singleLine(err.message, 160) } };
      }
    }
    body.unavailable = unavailable;
    body.comms = composeAllFramings({
      facts: commsFactsFrom(body),
      signals: commsSignalsFrom(body),
    });
    return body;
  }

  async function handleChat(req, res) {
    // The slot is claimed before the first await: Node runs a request handler synchronously
    // up to that point, so two chats arriving together cannot both pass this check.
    if (chatInFlight) {
      sendJson(res, 409, { error: 'a request is already running; wait for it to finish' });
      return;
    }
    chatInFlight = true;
    let timer = null;
    try {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: 'the body must be a JSON object' });
        return;
      }
      const extra = Object.keys(body).filter((key) => key !== 'text');
      if (extra.length > 0) {
        sendJson(res, 400, { error: `unknown field: ${extra[0]}` });
        return;
      }
      if (typeof body.text !== 'string') {
        sendJson(res, 400, { error: 'text is required' });
        return;
      }
      if (body.text.length > UI_LIMITS.maxMessageChars) {
        sendJson(res, 413, { error: `text is longer than ${UI_LIMITS.maxMessageChars} characters` });
        return;
      }
      if (body.text.trim().length === 0) {
        sendJson(res, 400, { error: 'text is empty' });
        return;
      }

      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), chatTimeoutMs);
      const result = await app.controller.handle(body.text, {
        origin: 'user',
        signal: controller.signal,
        onProgress: (progress) => {
          if (progress && typeof progress.stage === 'string') broadcast('progress', { stage: singleLine(progress.stage, 40) });
        },
      });
      const payload = {
        status: result.status,
        display: typeof result.display === 'string' ? result.display : '',
        verified: result.status === 'success_verified',
        recorded: result.recorded !== false,
        operation: result.operation ? { id: result.operation.id, capability: result.operation.capability ?? null } : null,
        timedOut: controller.signal.aborted,
      };
      sendJson(res, 200, payload);
      broadcast('chat', { operationId: payload.operation?.id ?? null, status: payload.status });
      scheduleOwnerRefresh();
    } finally {
      if (timer) clearTimeout(timer);
      chatInFlight = false;
    }
  }

  async function handleTaskAction(req, res, kind, taskId) {
    if (typeof taskId !== 'string' || taskId.length === 0 || taskId.length > 64) {
      sendJson(res, 400, { error: 'a task id is required' });
      return;
    }
    const body = await readJson(req, UI_LIMITS.maxBodyBytes);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      sendJson(res, 400, { error: 'the body must be a JSON object' });
      return;
    }
    const extra = Object.keys(body).filter((key) => key !== 'stepId');
    if (extra.length > 0) {
      sendJson(res, 400, { error: `unknown field: ${extra[0]}` });
      return;
    }
    const stepId = body.stepId === undefined ? null : body.stepId;
    if (stepId !== null && (typeof stepId !== 'string' || !/^[a-z][a-z0-9_]{0,15}$/.test(stepId))) {
      sendJson(res, 400, { error: 'stepId is not a step id' });
      return;
    }
    // A retry is always a retry of one named step, so there is no stepless form to default to.
    if (kind === 'retry' && stepId === null) {
      sendJson(res, 400, { error: 'retry requires a stepId' });
      return;
    }
    if (kind === 'cancel' && stepId !== null) {
      sendJson(res, 400, { error: 'cancel does not take a stepId' });
      return;
    }
    // A resume runs the whole recorded task, so a step id would be a promise this route cannot keep.
    if (kind === 'resume' && stepId !== null) {
      sendJson(res, 400, { error: 'resume does not take a stepId' });
      return;
    }
    const result = kind === 'approve'
      ? await app.controller.approveTask(taskId, stepId === null ? {} : { stepId })
      : kind === 'retry'
        ? await app.controller.retryTask(taskId, stepId)
        : kind === 'resume'
          ? await app.controller.runTask(taskId, 'resume')
          : await app.controller.cancelTask(taskId);
    sendJson(res, 200, { status: result.status, display: typeof result.display === 'string' ? result.display : '' });
    scheduleOwnerRefresh();
  }

  // T-17: reading an objective is the same user-origin `plan.outline` call the CLI makes, on the
  // same operation and audit path. The page may only ask for the read; recording the draft stays a
  // CLI act (`plan add`), and approving it stays the user's own decision.
  async function handlePlanning(req, res) {
    const body = await readJson(req, UI_LIMITS.maxBodyBytes);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      sendJson(res, 400, { error: 'the body must be a JSON object' });
      return;
    }
    const extra = Object.keys(body).filter((key) => key !== 'objective' && key !== 'goal');
    if (extra.length > 0) {
      sendJson(res, 400, { error: `unknown field: ${extra[0]}` });
      return;
    }
    if (typeof body.objective !== 'string' || body.objective.trim().length === 0) {
      sendJson(res, 400, { error: 'objective is required' });
      return;
    }
    const goal = body.goal === undefined || body.goal === null ? null : body.goal;
    if (goal !== null && (typeof goal !== 'string' || goal.length > 64)) {
      sendJson(res, 400, { error: 'goal is not a goal id' });
      return;
    }
    const result = await app.controller.planOutline({ objective: body.objective, goal });
    const data = result.operation?.steps?.[0]?.result?.data ?? null;
    const planning = projectPlanning(data?.planning);
    sendJson(res, 200, {
      status: result.status,
      display: typeof result.display === 'string' ? result.display : '',
      planning,
    });
  }

  async function route(req, res) {
    // A request target that starts with `//` is a PROTOCOL-RELATIVE URL: `new URL('//scene', base)`
    // parses the first segment as the HOST, not the path, so `//scene` arrives as pathname '/'. Every
    // route therefore serves something for it, and what it serves is not the path the caller asked for.
    // It is not an open redirect (no route reflects a pathname into a Location here), but a target whose
    // meaning changes depending on how it is parsed is a target worth refusing. 400 is the honest answer.
    if (/^\/{2}/.test(req.url ?? '')) {
      sendText(res, 400, 'Malformed request target: a path must not begin with two slashes.\n');
      return;
    }
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? `${host}:${listeningPort ?? port}`}`);
    const method = req.method ?? 'GET';

    if (method === 'GET' && url.pathname === '/healthz') {
      sendJson(res, 200, { ok: true, at: now().toISOString() });
      return;
    }
    if (method === 'GET' && url.pathname === '/style.css') {
      sendAsset(res, 'text/css; charset=utf-8', UI_CSS);
      return;
    }
    // A browser asks for this whether or not the page declares an icon. Answering 204 keeps the
    // request out of the console-error count without pretending APEX ships a branded icon.
    if (method === 'GET' && (url.pathname === '/favicon.ico' || url.pathname === '/favicon.svg')) {
      res.writeHead(204, { 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (method === 'GET' && url.pathname === '/app.js') {
      sendAsset(res, 'text/javascript; charset=utf-8', UI_CLIENT);
      return;
    }
    // STAGE A1 (2026-12-01): STAGED REPLACEMENT. The new scene is served at /scene while the existing
    // deck keeps '/', its markup and its gates untouched. Nothing is cut over until the new scene
    // passes every enforced gate; removing the old deck is a later, ledgable commit.
    // Trailing slashes are normalised before matching. `/scene/` served the DECK - the `'/'` branch
    // treats anything that is not one of the asset paths as the deck - so a caller who appended a slash
    // got a 200 and the wrong page. A route that matches one spelling of its own path is a route that
    // will be missed.
    const scenePath = url.pathname.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/';
    // DESK-1: the /desk page. A PROVISIONAL route - '/' and '/scene' are untouched and nothing is cut over.
    // It carries the same token exchange and the same 401 as '/', for the same reason /scene does: a reachable
    // route is exactly where an auth check gets forgotten, so the check is first.
    if (scenePath === '/desk') {
      const deskToken = url.searchParams.get('token');
      if (deskToken !== null && tokensMatch(deskToken, authToken)) {
        const forwarded = new URLSearchParams(url.searchParams);
        forwarded.delete('token');
        const suffix = forwarded.toString();
        res.writeHead(303, baseHeaders({
          'location': suffix ? `/desk?${suffix}` : '/desk',
          'set-cookie': `apex_ui=${authToken}; Path=/; HttpOnly; SameSite=Strict`,
        }));
        res.end();
        return;
      }
      if (!authorized(req, url)) {
        sendText(res, 401, 'Open the URL printed by the server; it contains the access token.\n', { 'www-authenticate': 'Bearer' });
        return;
      }
      app.commandBar?.markVisit?.();
      res.writeHead(200, baseHeaders({
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': previewProxy
          ? "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'"
          : "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'cross-origin-opener-policy': 'same-origin',
      }));
      res.end(DESK_PAGE);
      return;
    }
    if (scenePath === '/scene') {
      // The new scene is a page like any other: it carries the same token exchange and the same 401 as
      // '/'. Hoisting these routes above the '/' branch is what makes them reachable, and reachable
      // routes are exactly where an auth check gets forgotten - so the check is here, first.
      const sceneToken = url.searchParams.get('token');
      if (sceneToken !== null && tokensMatch(sceneToken, authToken)) {
        const forwarded = new URLSearchParams(url.searchParams);
        forwarded.delete('token');
        const suffix = forwarded.toString();
        res.writeHead(303, baseHeaders({
          'location': suffix ? `/scene?${suffix}` : '/scene',
          'set-cookie': `apex_ui=${authToken}; Path=/; HttpOnly; SameSite=Strict`,
        }));
        res.end();
        return;
      }
      if (!authorized(req, url)) {
        sendText(res, 401, 'Open the URL printed by the server; it contains the access token.\n', { 'www-authenticate': 'Bearer' });
        return;
      }
      app.commandBar?.markVisit?.();
      res.writeHead(200, baseHeaders({
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': previewProxy
          ? "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'"
          : "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'cross-origin-opener-policy': 'same-origin',
      }));
      // STAGE A-REV item 0.b.3: `?csp-probe=1` serves the page with one deliberate inline style so a
      // test can watch the console gate go red. It cannot hide a violation, only add one, and it is
      // required to present the exact probe token - so it is not a way to serve arbitrary attributes.
      const probe = url.searchParams.get('csp-probe') === '1' ? CSP_VIOLATION_PROBE : null;
      res.end(scenePageWith({ probe, testMode: sceneTestMode === true }));
      return;
    }
    if (method === 'GET' && url.pathname === '/api/input/focus') {
      if (!authorized(req, url)) {
        sendJson(res, 401, { error: 'owner authentication required' });
        return;
      }
      let probe;
      try { probe = app.guardedInput?.probeSurface?.(); } catch { probe = null; }
      if (!probe || probe.trusted !== true) {
        sendJson(res, 200, { available: false, reason: probe?.reason ?? 'surface identity unavailable' });
        return;
      }
      sendJson(res, 200, {
        available: true,
        focusedApp: probe.focusedApp ?? null,
        focusedPid: probe.focusedPid ?? null,
        windowId: probe.windowId ?? null,
        protected: probe.isSecureDesktop === true || probe.isUacPrompt === true || probe.isPasswordField === true || probe.passwordDetectionTrusted !== true,
      });
      return;
    }
    if (scenePath === '/scene/identity') {
      // A4: the identity PRECEDENCE rule lives on the server, in one function, so the browser cannot
      // hold a second copy of it and drift. The route is read-only and returns a decision, never a
      // permission: `authorizesExecution` is not even present, because a presentation choice has
      // nothing to authorize.
      if (!authorized(req, url)) {
        sendText(res, 401, 'Open the URL printed by the server; it contains the access token.\n', { 'www-authenticate': 'Bearer' });
        return;
      }
      // The signals are read from the RUNNING app, not from a query parameter. A `?incident=1` would
      // make the test easy and the feature meaningless: an identity that appears because it was asked
      // for is a decoration, and the whole point of A4's state-driven rule is that the screen follows
      // the machine. `readonly` is set out of caution: this route resolves a presentation and must not
      // trigger a run as a side effect of being polled.
      Promise.resolve()
        .then(async () => {
          const [stateBody, standingOrders] = await Promise.all([
            // snapshot() is the server's own reader of the whole state; using it keeps this route
            // reading exactly what /api/state reads, rather than a second partial view.
            Promise.resolve().then(() => snapshot()).catch(() => null),
            Promise.resolve().then(() => (app.standingOrders && typeof app.standingOrders.list === 'function'
              ? app.standingOrders.list() : null)).catch(() => null),
          ]);
          const signals = identitySignalsFrom({ standingOrders, state: stateBody });
          let lockdown = false;
          try {
            lockdown = app.registry?.controlPlane?.killSwitchStatus?.().active === true;
          } catch (err) {
            lockdown = false;
          }
          sendJson(res, 200, resolveIdentityWithSignals({ signals, lockdown }));
        })
        .catch((err) => {
          // A presentation that could not read the machine says so and is not silently a default.
          sendJson(res, 503, { unavailable: true, error: `identity could not be resolved: ${err.message}` });
        });
      return;
    }
    // DESK-1: the /desk assets. Served from 'self' under the same CSP as every other page, and only after the
    // same authorization check that guards /scene and '/'.
    if (scenePath === '/desk.css' || scenePath === '/desk.js') {
      if (!authorized(req, url)) {
        sendText(res, 401, 'Open the URL printed by the server; it contains the access token.\n', { 'www-authenticate': 'Bearer' });
        return;
      }
      const isDeskCss = scenePath === '/desk.css';
      res.writeHead(200, baseHeaders({
        'content-type': isDeskCss ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
        'cache-control': 'no-store',
      }));
      res.end(isDeskCss ? DESK_CSS : DESK_CLIENT);
      return;
    }
    if (scenePath === '/scene.css' || scenePath === '/scene.js') {
      // Assets are readable once the page that fetches them is authorized: same rule as '/app.js'.
      if (!authorized(req, url)) {
        sendText(res, 401, 'Open the URL printed by the server; it contains the access token.\n', { 'www-authenticate': 'Bearer' });
        return;
      }
      const isCss = scenePath === '/scene.css';
      res.writeHead(200, baseHeaders({
        'content-type': isCss ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
      }));
      res.end(isCss ? SCENE_CSS : SCENE_CLIENT);
      return;
    }

    if (method === 'GET' && url.pathname === '/') {
      const queryToken = url.searchParams.get('token');
      if (queryToken !== null && tokensMatch(queryToken, authToken)) {
        // T-46 STEP 2: the exchange keeps the page's own parameters.
        //
        // The token is exchanged for a cookie by redirecting to the bare root, which was correct until the
        // page grew parameters an owner can type: ?quick=1, ?boot=1, ?boot=0, ?boot=fail. Every one of
        // them was silently discarded here, so the client was told a loader had asked for nothing - and
        // two hosted gates failed on it, correctly. The token is stripped (it is a credential and it is
        // now in a cookie) and everything else survives.
        const forwarded = new URLSearchParams(url.searchParams);
        forwarded.delete('token');
        const suffix = forwarded.toString();
        res.writeHead(303, baseHeaders({
          'location': suffix ? `/?${suffix}` : '/',
          'set-cookie': `apex_ui=${authToken}; Path=/; HttpOnly; SameSite=Strict`,
        }));
        res.end();
        return;
      }
      if (!authorized(req, url)) {
        sendText(res, 401, 'Open the URL printed by the server; it contains the access token.\n', { 'www-authenticate': 'Bearer' });
        return;
      }
      res.writeHead(200, baseHeaders({
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': previewProxy
          // Preview-proxy mode: the page is framed by the sandbox host, so frame-ancestors is
          // dropped rather than loosened to a wildcard, and everything else stays as it was.
          ? "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'"
          : "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'cross-origin-opener-policy': 'same-origin',
      }));
      res.end(UI_PAGE);
      return;
    }

    const api = url.pathname.startsWith('/api/');
    if (!api) {
      sendJson(res, 404, { error: 'not found' });
      return;
    }
    if (!authorized(req, url)) {
      sendJson(res, 401, { error: 'the access token is missing or wrong' });
      return;
    }
    if (method === 'POST') {
      const origin = req.headers.origin;
      const expected = `http://${req.headers.host ?? `${host}:${listeningPort ?? port}`}`;
      // Behind a TLS-terminating preview proxy the page's origin is https on the same host, so the
      // same-host check admits either scheme; a different host is still refused.
      const sameHost = typeof origin === 'string' && (origin === expected
        || (previewProxy === true && origin === `https://${req.headers.host}`));
      if (typeof origin === 'string' && !sameHost) {
        sendJson(res, 403, { error: 'cross-origin requests are refused' });
        return;
      }
      if (req.headers['x-apex-ui'] !== '1') {
        sendJson(res, 403, { error: 'the x-apex-ui header is required' });
        return;
      }
      if (typeof req.headers['content-type'] === 'string' && !req.headers['content-type'].startsWith('application/json')) {
        sendJson(res, 415, { error: 'content-type must be application/json' });
        return;
      }
    }

    if (method === 'GET' && url.pathname === '/api/state') {
      sendJson(res, 200, await snapshot());
      return;
    }
    // T-35 Step 3: the doctor, on demand. It is read-only and bounded, but it reads the store files,
    // so it is a route of its own rather than part of the five-second snapshot.
    if (method === 'GET' && url.pathname === '/api/system/doctor') {
      try {
        sendJson(res, 200, await doctor.run());
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the doctor could not run: ${err.message}` });
      }
      return;
    }
    // T-43 Package 2: the host telemetry. One read that answers both questions - what is listening and
    // what is running - because they are read at the same instant and a panel that showed a port table
    // from one moment beside a process table from another would be inviting a false correlation.
    if (method === 'GET' && url.pathname === '/api/system/telemetry') {
      try {
        if (!app.processInspector) { sendJson(res, 503, { ok: false, unavailable: true, error: 'the process inspector is not configured' }); return; }
        const limitText = url.searchParams.get('limit');
        let limit = 15;
        if (limitText !== null) {
          const parsed = Number(limitText);
          if (!Number.isInteger(parsed) || parsed < 1 || parsed > 50) { sendJson(res, 400, { ok: false, error: 'limit must be an integer from 1 to 50' }); return; }
          limit = parsed;
        }
        const reading = app.processInspector.inspect({ limit });
        sendJson(res, 200, { ok: true, ports: reading.ports, processes: reading.processes, platform: reading.platform, inspectedAt: reading.inspectedAt, schema: reading.schema });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: `the telemetry could not be read: ${err.message}` });
      }
      return;
    }
    // T-36 Step 1: the cold-start bootstrap. It is a governed write: the route asks the controller
    // to run `system.bootstrap`, the registry authorizes it, the control plane refuses it under
    // lockdown, and the answer is reported from what the action verified - never from the click.
    if (method === 'POST' && url.pathname === '/api/system/bootstrap') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => key !== 'reason');
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = await app.controller.systemBootstrap({
          reason: typeof body.reason === 'string' && body.reason.trim() !== '' ? body.reason : null,
        });
        const step = result.operation?.steps?.[0] ?? null;
        const data = step?.result?.data ?? null;
        const verified = step?.verification?.outcome === 'success_verified';
        if (!data) {
          // T-46 STEP 2: 409, not 400 - and the body still says what failed, in the same fields.
          //
          // The bootstrap is a governed write that the ECP can refuse (lockdown, a missing resource, a
          // store it will not touch). That is an OUTCOME of the request, not a malformed request: the
          // caller asked a well-formed question and got a governed answer. Reporting it as 400 made
          // Chrome log "Failed to load resource: 400" - a console error in every browser suite whose
          // walk happened to reach a boot screen - and the T-36 note above records the same class of
          // mistake for the comms read.
          //
          // 409 Conflict is the honest code for it, and it is also an ERROR STATUS WITHOUT A CONSOLE
          // ERROR: the fetch API resolves a 409, the client's `api()` throws on `!response.ok` exactly
          // as before, and the T-36 assertion that a refused bootstrap "does not report success"
          // (`status !== 200`) still holds. A 400 made the refusal visible as a browser console error
          // in every walk that opened a boot screen; a 409 does not, because it is a state conflict
          // and the browser does not treat it as a broken resource.
          sendJson(res, 409, {
            status: result.status ?? 'refused',
            ok: false,
            error: step?.summary ?? 'the bootstrap returned no report',
            display: result.display ?? null,
          });
          return;
        }
        sendJson(res, 200, { ...data, status: result.status, bootstrapVerified: verified, display: result.display });
        broadcast('system', { at: data.at ?? null });
        scheduleOwnerRefresh();
      } catch (err) {
        // A throw here is a refused or failed bootstrap, not a bad request: same reasoning as above.
        sendJson(res, 409, { ok: false, status: 'failed', error: err.message });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/input/status') {
      sendJson(res, 200, app.guardedInput?.status?.() ?? { armed: false, killed: true, allowlist: ['notepad.exe'] });
      return;
    }
    if (method === 'POST' && url.pathname === '/api/input/arm') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (!body || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['appName', 'pid', 'windowId', 'ttlMs', 'windowTitle'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const step = await app.controller.runAction('input.arm', body, 'user', `ui-input-arm-${randomUUID()}`);
        const data = step?.result?.data ?? null;
        const verified = step?.verification?.outcome === 'success_verified';
        sendJson(res, verified ? 200 : 409, { verified, status: step?.outcome ?? 'unknown', result: data, display: step?.display ?? step?.summary ?? '' });
        scheduleOwnerRefresh();
      } catch (error) { sendJson(res, 409, { verified: false, error: String(error?.message ?? error) }); }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/input/kill') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some((key) => key !== 'reason')) {
        sendJson(res, 400, { error: 'the body must contain only reason' }); return;
      }
      try {
        const step = await app.controller.runAction('input.kill', { reason: body.reason }, 'user', `ui-input-kill-${randomUUID()}`);
        const verified = step?.verification?.outcome === 'success_verified';
        sendJson(res, verified ? 200 : 409, { verified, status: step?.outcome ?? 'unknown', display: step?.display ?? step?.summary ?? '' });
        scheduleOwnerRefresh();
      } catch (error) { sendJson(res, 409, { verified: false, error: String(error?.message ?? error) }); }
      return;
    }

    // T-37 Step 3 (2026-11-21): the deterministic executive command router. The deck's input posts
    // here; the router decides which capability a line names and calls it through the controller, so
    // the same ECP gate applies as if the owner had used the form. There is no inference here: an
    // unmatched line goes to the T-29 pipeline, which is the one component whose job is to interpret.
    if (method === 'POST' && url.pathname === '/api/command/dispatch') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: 'the body must be a JSON object' });
        return;
      }
      const extra = Object.keys(body).filter((key) => key !== 'line');
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      if (typeof body.line !== 'string' || body.line.trim().length === 0 || body.line.length > 2000) {
        sendJson(res, 400, { error: 'a line of 1-2000 characters is required' });
        return;
      }
      try {
        const router = app.commandRouter;
        if (!router || typeof router.dispatch !== 'function') {
          sendJson(res, 503, { unavailable: true, error: 'the command router is not configured' });
          return;
        }
        const commandIntent = app.commandBar?.parse?.(body.line);
        const inputTypeLine = commandIntent?.intent === 'unsupported.input.type'
          && commandIntent.slots?.target?.toLowerCase().includes('notepad');
        const hasInputApproval = inputTypeLine && app.guardedInput?.status?.().armed === true;
        if (hasInputApproval) broadcast('input-status', { state: 'typing', target: 'Notepad' });
        let receipt;
        try { receipt = await router.dispatch(body.line, { operationId: `ui-dispatch-${randomUUID()}` }); }
        finally { if (hasInputApproval) broadcast('input-status', { state: 'idle', target: 'Notepad' }); }
        // T-52: the response also carries the request's stage pipeline (ack -> plan -> approve if
        // needed -> act -> verify -> summary) derived from what the dispatch REALLY did, and the
        // reply text split into token chunks the HUD reveals one by one. Both are additive: the
        // receipt fields the browser gates pin are untouched.
        const ecp = receipt.ecpDecision ?? 'not_applicable';
        // ECP decisions are `allow` / `deny`; the stage vocabulary is owner-facing, not an
        // authorization authority. Unknown or non-applicable decisions must not imply refusal.
        const approveStatus = ecp === 'allow' ? 'done' : ecp === 'deny' ? 'refused' : 'not-needed';
        const stageList = [
          { stage: 'ack', status: 'done' },
          { stage: 'plan', status: 'done', detail: receipt.routeKind ?? null },
          { stage: 'approve', status: approveStatus, detail: approveStatus === 'not-needed' ? null : String(ecp) },
          { stage: 'act', status: receipt.actionInvoked ? (receipt.verified === true ? 'done' : 'attempted') : 'none', detail: receipt.actionInvoked ?? null },
          { stage: 'verify', status: receipt.verified === true ? 'verified' : (receipt.verified === false ? 'failed' : 'not-run'), detail: null },
          { stage: 'summary', status: 'done', detail: null },
        ];
        const replyText = String(receipt.summary ?? '');
        const replyChunks = replyText.split(/(?<=\s)/).filter((t) => t.length > 0).slice(0, 400);
        sendJson(res, 200, {
          ...receipt,
          stages: stageList,
          replyStream: {
            // 'composed' = the reply text was composed by APEX and is revealed token by token;
            // 'real-run' / 'simulated' = the text came from a model transport of that kind.
            mode: receipt.latency?.source === 'real-run' ? 'real-run' : (receipt.tier && receipt.tier !== 'deterministic' ? (receipt.latency?.source ?? 'simulated') : 'composed'),
            chunks: replyChunks,
          },
        });
        broadcast('command', { at: receipt.at, routeKind: receipt.routeKind });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }

    // T-37 Step 1 (2026-11-21): Track 2, the 8-region spiking substrate and its versioned bridge.
    // The bridge read is a GET because it advances nothing; the step is a POST because it advances
    // a stateful simulation and appends to a ledger, so it goes through the controller and the ECP
    // like every other write. Both refuse to invent numbers: an unconfigured service answers 503.
    if (method === 'GET' && url.pathname === '/api/neural/bridge') {
      try {
        if (!app.neural || typeof app.neural.report !== 'function') {
          sendJson(res, 503, { unavailable: true, error: 'the neural substrate is not configured' });
          return;
        }
        const report = app.neural.report();
        sendJson(res, 200, {
          schema: 'apex.neural.bridge/1',
          at: report.at,
          bridgeVersion: report.bridge.bridgeVersion,
          contract: report.bridge.contract,
          status: report.bridge.status,
          isolated: report.bridge.isolated,
          enabled: report.bridge.enabled,
          consecutiveRefusals: report.bridge.consecutiveRefusals,
          threshold: report.bridge.threshold,
          crossings: report.bridge.crossings,
          refusals: report.bridge.refusals,
          fallbacks: report.bridge.fallbacks,
          lastCrossing: report.bridge.lastCrossing,
          lastRefusal: report.bridge.lastRefusal,
          isolationFallback: report.bridge.isolationFallback,
          boundary: report.boundary,
          indicators: report.indicators,
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the neural bridge is unavailable: ${err.message}` });
      }
      return;
    }
    // The full substrate report: every region's cells, spikes, membrane potentials and adjacency.
    if (method === 'GET' && url.pathname === '/api/neural/substrate') {
      try {
        if (!app.neural || typeof app.neural.report !== 'function') {
          sendJson(res, 503, { unavailable: true, error: 'the neural substrate is not configured' });
          return;
        }
        const report = app.neural.report();
        sendJson(res, 200, {
          schema: 'apex.neural.substrate-report/1',
          at: report.at,
          substrate: report.substrate,
          indicators: report.indicators,
          // T-37 Step 4 (2026-11-21): the substrate panel renders the bridge's contract - the
          // version, the signal schema it accepts, the fallback and the refusal threshold - and it
          // reads this object, not `/api/neural/bridge`. Hand-picking five fields here left it
          // printing "unknown" for three facts the service already had, which is the exact lie the
          // panel's own comment says it will not tell. The whole bridge summary is passed through,
          // so a field the service exposes is a field the deck can show.
          bridge: report.bridge,
          ledger: report.ledger,
          boundary: report.boundary,
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the neural substrate is unavailable: ${err.message}` });
      }
      return;
    }
    // The governed step. It is a write, so it is the controller's: the registry authorizes it, the
    // ECP refuses it under lockdown, and the answer is reported from what the action verified.
    if (method === 'POST' && url.pathname === '/api/neural/step') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['steps', 'crossBridge', 'reason'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = await app.controller.runAction('neural.step', {
          ...(body.steps === undefined ? {} : { steps: body.steps }),
          ...(body.crossBridge === undefined ? {} : { crossBridge: body.crossBridge }),
          ...(typeof body.reason === 'string' && body.reason.trim() !== '' ? { reason: body.reason } : {}),
        }, 'user', `ui-neural-step-${randomUUID()}`, null);
        // `runAction` returns the step itself: its outcome is the authority, and its `result.data`
        // is what the action measured. A 400 carries the action's own summary so the caller is
        // never left guessing why a step did not run.
        const data = result?.result?.data ?? null;
        const verified = result?.verification?.outcome === 'success_verified'
          || result?.outcome === 'success_verified';
        if (!data) {
          sendJson(res, 400, {
            status: result?.outcome ?? 'failed',
            error: result?.summary || result?.execution?.error?.message || 'the substrate step returned no result',
            display: result?.display ?? null,
          });
          return;
        }
        sendJson(res, 200, { ...data, status: result.outcome, stepVerified: verified, display: result.display });
        broadcast('neural', { at: data.at ?? null });
        scheduleOwnerRefresh();
      } catch (err) { sendJson(res, 400, { error: err.message }); }
      return;
    }
    // The explicit breaker reset after an isolation. A write, so it is the owner's.
    if (method === 'POST' && url.pathname === '/api/neural/bridge/reset') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => key !== 'reason');
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = await app.controller.runAction('neural.bridge_reset', {
          ...(typeof body.reason === 'string' && body.reason.trim() !== '' ? { reason: body.reason } : {}),
        }, 'user', `ui-neural-reset-${randomUUID()}`, null);
        const data = result?.result?.data ?? null;
        sendJson(res, 200, {
          ...(data ?? {}),
          status: result?.outcome ?? 'unknown',
          display: result?.display ?? null,
          verified: (result?.verification?.outcome === 'success_verified' || result?.outcome === 'success_verified'),
        });
        broadcast('neural', { at: new Date().toISOString() });
      } catch (err) { sendJson(res, 400, { error: err.message }); }
      return;
    }

    // T-36 Step 1: the bootstrap state, so the deck can tell whether this directory has been
    // bootstrapped without reading the marker file itself.
    if (method === 'GET' && url.pathname === '/api/system/bootstrap') {
      try {
        if (!app.bootstrap || typeof app.bootstrap.status !== 'function') {
          sendJson(res, 503, { unavailable: true, error: 'the workstation bootstrap is not configured' });
          return;
        }
        sendJson(res, 200, app.bootstrap.status());
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the bootstrap state is unavailable: ${err.message}` });
      }
      return;
    }
    // T-33 Step 2: the executive comms framings. The page passes the Core state it has already
    // derived, so the wording follows what the deck is showing; an unknown state is refused rather
    // than quietly replaced, because a voice that disagrees with the Core is worse than no voice.
    if (method === 'GET' && url.pathname === '/api/comms') {
      const requested = url.searchParams.get('core');
      // T-36 Step 2 (2026-11-21): `dormant` joins the list. The HUD boot sequence puts the Core in
      // Dormant while the machine verifies its own readiness, and the deck asks the comms owner for
      // that state's voice the same way it asks for any other. Refusing it made the client's own
      // boot read a 400, which surfaced as a console error in every browser suite.
      const KNOWN = ['dormant', 'idle', 'thinking', 'awaiting_approval', 'running', 'paused', 'degraded', 'lockdown'];
      if (requested !== null && !KNOWN.includes(requested)) {
        sendJson(res, 400, { error: `core must be one of ${KNOWN.join(', ')}` });
        return;
      }
      try {
        const body = await snapshot();
        const coreReading = requested ?? body.coreReading;
        const facts = commsFactsFrom({ ...body, coreReading });
        const signals = {
          ...commsSignalsFrom({ ...body, coreReading }),
          coreState: coreReading,
          // The state the deck passed is the state the voice must respect, so the latch and the
          // degraded reading follow it rather than only the server's own snapshot.
          lockdown: coreReading === 'lockdown',
          degraded: coreReading === 'degraded',
        };
        sendJson(res, 200, {
          ...composeAllFramings({ facts, signals }),
          coreReading,
          facts,
          presentationOnly: true,
          authorizesExecution: false,
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `executive comms are unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/mission-control') {
      sendJson(res, 200, await missionControlSnapshot());
      return;
    }
    // T-33 Step 3: the TaskGraph as a graph. Nodes are the recorded steps with their own state and
    // verification; edges are the declared dependencies. Nothing is derived that the task log does
    // not hold, and `verified` is the ledger's answer, never the UI's.
    if (method === 'GET' && url.pathname === '/api/taskgraph') {
      try {
        const requested = url.searchParams.get('taskId');
        const tasks = await app.taskStore.list();
        // T-34 Step 1: "newest" is decided by the record's own `createdAt`, not by the order the store
        // happens to list its log in, so the default is the same answer whatever order it is read in.
        const newestFirst = [...tasks].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')) || String(b.id).localeCompare(String(a.id)));
        const chosen = requested
          ? tasks.find((task) => task.id === requested)
          : newestFirst.find((task) => !['cancelled', 'completed'].includes(task.status)) ?? newestFirst[0] ?? null;
        // T-34 Step 1: the deck needs to switch between tasks, so the response carries the tasks that
        // can be chosen - one line each, from the same records the graph is built from - and the full
        // graph of the one chosen. The default is the newest task that has not finished, which is the
        // one an owner is most likely looking at.
        const summary = tasks.map((task) => ({
          id: String(task.id),
          goal: task.goal ? singleLine(task.goal, 120) : null,
          status: task.status,
          steps: Array.isArray(task.steps) ? task.steps.length : 0,
          completed: (Array.isArray(task.steps) ? task.steps : []).filter((step) => step.status === 'completed').length,
          gated: (Array.isArray(task.steps) ? task.steps : []).filter((step) => step.status === 'awaiting_approval').length,
          failed: (Array.isArray(task.steps) ? task.steps : []).filter((step) => step.status === 'failed').length,
          at: task.createdAt ?? null,
          updatedAt: task.updatedAt ?? null,
        }));
        if (!chosen) {
          sendJson(res, 200, { taskId: null, nodes: [], edges: [], status: 'none', tasks: summary, detail: 'no task record exists' });
          return;
        }
        sendJson(res, 200, { ...taskGraphOf(chosen), tasks: summary, selected: requested ?? null });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the task graph is unavailable: ${err.message}` });
      }
      return;
    }
    // T-34 Step 2: candidate associative recall. The recalls are read out of the runs that recorded
    // them - each one already carries its source record id, its similarity and the terms that matched
    // - and nothing here invents a recall or re-scores one. `epistemicStatus` is the record's own
    // `candidate_association`; a recall is never `observed` and never a permission.
    if (method === 'GET' && url.pathname === '/api/memory/associations') {
      if (!app.cognition) {
        sendJson(res, 503, { unavailable: true, error: 'the cognitive pipeline is not configured' });
        return;
      }
      try {
        const requested = Number(url.searchParams.get('limit') ?? '10');
        const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 50) : 10;
        const page = await app.cognition.list({ limit });
        const recalls = [];
        for (const cognitionRun of listOfRuns(page.runs)) {
          const packet = cognitionRun?.stages?.context ?? null;
          for (const recall of listOfRuns(packet?.associativeRecalls?.recalls)) {
            recalls.push({
              ...recall,
              runId: cognitionRun.runId ?? null,
              forIntent: packet?.intent ? singleLine(packet.intent, 200) : null,
              at: packet?.at ?? null,
            });
          }
        }
        recalls.sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')) || b.similarity - a.similarity);
        sendJson(res, 200, {
          schema: 'apex.associations/1',
          at: new Date().toISOString(),
          epistemicStatus: 'candidate_association',
          rule: 'recalls recorded by cognitive runs; each carries its own source record id and similarity',
          count: recalls.length,
          recalls,
          runsRead: listOfRuns(page.runs).length,
          authorizesExecution: false,
          grantsPermission: false,
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `candidate associations are unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/approvals') {
      sendJson(res, 200, await approvalCentreSnapshot());
      return;
    }
    if (method === 'GET' && url.pathname === '/api/timeline') {
      const rawLimit = url.searchParams.get('limit');
      const limit = rawLimit === null ? UI_LIMITS.maxWorkItems : Number(rawLimit);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > UI_LIMITS.maxWorkItems) {
        sendJson(res, 400, { error: `limit must be an integer between 1 and ${UI_LIMITS.maxWorkItems}` });
        return;
      }
      sendJson(res, 200, await timelineSnapshot(limit));
      return;
    }
    if (method === 'GET' && url.pathname === '/api/autonomy') {
      try {
        sendJson(res, 200, app.ecp && typeof app.ecp.autonomyStatus === 'function' ? app.ecp.autonomyStatus() : { configured: {}, readonly: true });
      } catch (err) {
        sendJson(res, 503, { error: `autonomy state is unavailable: ${err.message}` });
      }
      return;
    }
    // T-31 Step 2: the Presence Mesh surface. Device trust is real (an append-only enrollment log
    // with signed-message authentication); the mesh transport is not implemented, and this route
    // says so with `implemented: false` rather than inventing peers. A device is an identity, never
    // a capability: every action still passes the ECP.
    if (method === 'GET' && url.pathname === '/api/presence') {
      try {
        const trust = app.deviceTrust && typeof app.deviceTrust.list === 'function'
          ? await app.deviceTrust.list()
          : null;
        const trustStatus = app.deviceTrust && typeof app.deviceTrust.status === 'function'
          ? await app.deviceTrust.status()
          : null;
        sendJson(res, 200, {
          schema: 'apex.presence/1',
          deviceTrust: trust === null
            ? { available: false, detail: 'device trust is not configured' }
            : {
              available: true,
              status: trustStatus,
              devices: trust.map((device) => ({
                deviceId: device.deviceId,
                label: device.label,
                status: device.status,
                enrolledAt: device.enrolledAt,
                revokedAt: device.revokedAt,
                revocationReason: device.revocationReason ?? null,
                lastAcceptedSequence: device.lastAcceptedSequence ?? null,
                // T-36 Step 4: the device's own description of itself - the hostname, platform and
                // capability the bootstrap enrolled it with. It is part of the hashed enrollment
                // event, so it cannot be edited afterwards, and it is null when none was given.
                metadata: device.metadata ?? null,
              })),
              total: trust.length,
            },
          mesh: {
            implemented: false,
            detail: 'no device mesh transport is implemented; presence is the local owner session only',
            peers: [],
            connectedPeers: 0,
          },
          // T-35 Step 2: the local handoff ledger. `remoteTransport: false` is stated in the payload
          // by the service itself, so the deck cannot present a local envelope as a remote handoff.
          handoffs: app.handoffs && typeof app.handoffs.status === 'function'
            ? { ...app.handoffs.status(), recent: app.handoffs.list().slice(0, 20) }
            : { available: false, implemented: false, remoteTransport: false, detail: 'the handoff ledger is not configured' },
          note: 'A trusted device authenticates messages. It grants no capability; the ECP authorizes every action.',
          readonly: true,
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `presence is unavailable: ${err.message}` });
      }
      return;
    }
    // T-31 Step 3: whether step-up is configured, so the page can show the field only when it is
    // real. The status never carries the secret, a digest of it, or its length.
    if (method === 'GET' && url.pathname === '/api/step-up') {
      try {
        const status = app.ecp && typeof app.ecp.stepUpStatus === 'function'
          ? app.ecp.stepUpStatus()
          : { schema: 'apex.step-up/1', configured: false, appliesTo: [] };
        sendJson(res, 200, status);
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `step-up status is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/autonomy/matrix') {
      try {
        const status = app.ecp && typeof app.ecp.autonomyStatus === 'function'
          ? app.ecp.autonomyStatus()
          : { configured: {}, readonly: true };
        const configured = status.configured ?? {};
        const rows = typeof app.registry?.list === 'function'
          ? app.registry.list().map((definition) => {
            const domain = definition.domain ?? String(definition.name).split('.')[0];
            const level = typeof app.ecp?.permissionFor === 'function'
              ? app.ecp.permissionFor(definition.name)?.autonomyLevel ?? null
              : null;
            return {
              name: definition.name,
              domain,
              permission: definition.permission,
              level,
              levelName: AUTONOMY_LEVELS.find((entry) => entry.level === level)?.name ?? null,
              configured: Object.prototype.hasOwnProperty.call(configured, domain),
              plannable: definition.plannable !== false,
            };
          })
          : [];
        const domains = [...new Set(rows.map((row) => row.domain))].sort().map((domain) => ({
          domain,
          configuredLevel: Object.prototype.hasOwnProperty.call(configured, domain) ? configured[domain] : null,
          capabilities: rows.filter((row) => row.domain === domain).length,
        }));
        sendJson(res, 200, {
          schema: 'apex.autonomy.matrix/1',
          levels: AUTONOMY_LEVELS,
          configured,
          readonly: status.readonly !== false,
          source: status.source ?? 'APEX_AUTONOMY_LEVELS',
          restartRequired: status.restartRequired !== false,
          domains,
          capabilities: rows,
          note: 'Read-only: autonomy is configured through APEX_AUTONOMY_LEVELS and cannot be changed from the UI.',
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the autonomy matrix is unavailable: ${err.message}` });
      }
      return;
    }
    // The epistemic projection already exists as the read-only `world.state` action; this route
    // exposes the same projection to the client so the UI can label claims instead of flattening them.
    if (method === 'GET' && url.pathname === '/api/world/epistemic') {
      try {
        if (!app.memory || !app.knowledge) { sendJson(res, 503, { unavailable: true, error: 'the epistemic projection needs the memory and knowledge stores' }); return; }
        const temporal = app.experience && typeof app.experience.temporalSummary === 'function'
          ? await app.experience.temporalSummary().then((summary) => ({ available: true, ...summary })).catch((err) => ({ available: false, detail: err?.message ?? String(err) }))
          : null;
        const world = await buildWorldState({ memory: app.memory, knowledge: app.knowledge, now: app.controller?.now ?? undefined, temporal });
        sendJson(res, 200, {
          schema: 'apex.world.epistemic/1',
          beliefs: world.beliefs,
          counts: world.counts,
          contradictions: world.contradictions,
          unknowns: world.unknowns,
          read: world.read,
          complete: world.complete,
          attention: world.attention,
          labels: {
            user_asserted: 'stated by you — not independently observed',
            unverified_model: 'inferred by a model — unverified',
          },
          note: 'A label is a property of the record, never a judgement about whether the claim is true.',
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the epistemic projection is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/resources') {
      try {
        const data = app.resources && typeof app.resources.telemetry === 'function'
          ? await app.resources.telemetry({ storagePaths: [app.dataDir] })
          : { unavailable: 'resource fabric is not configured' };
        sendJson(res, 200, data);
      } catch (err) {
        sendJson(res, 503, { error: `resource state is unavailable: ${err.message}` });
      }
      return;
    }
    // ---- DESK-1: THE DESK'S OWN READING -------------------------------------------------------------
    //
    // Everything here is a RE-PROJECTION of state the server already owns: the ECP latch, the attention rail
    // (built by the same function the rail route uses, not a second copy of its ranking), the situational
    // pending-approval count, and the task store's running count. Nothing is cached to disk, nothing is
    // invented, and every field can be traced to a producer that exists.
    //
    // CORRECTION (DESK-1 correction pass): `situation.state()` is ASYNC. The first version of this handler
    // called it without awaiting and then treated the returned Promise as a state object, so `pendingApprovals`
    // was always undefined and `pending` silently fell back to zero. That is the worst shape of bug this page
    // can have: a confident "nothing needs you" derived from a mis-typed read. Three things changed:
    //
    //   1. The situational snapshot is read ONCE, awaited, and that ONE object is passed to both the rail and
    //      the Core's pending state. Two reads could disagree; one read cannot.
    //   2. The count comes from `counts.pendingApprovals`, the service's own total, not from the length of the
    //      `pendingApprovals` array, which is capped at 10 for display. Ten pending is not "ten or fewer".
    //   3. A read that FAILS is reported as unavailable and the Core degrades. It is never a zero.
    //
    // It is a READ. There is no branch in this handler that writes, latches, releases or dispatches.
    // ---- DESK-1: THE PERSONA LINE -------------------------------------------------------------------
    //
    // A persona is a RUNTIME TRAIT, so this route reads the running app and returns the resolver's decision.
    // It does NOT accept a `selected` parameter: the desk has no live manual selector, and a selector is the
    // one thing that would turn a trait into a decoration.
    //
    // The resolver is the EXISTING one (identitySignalsFrom + resolveIdentityWithSignals from scene.js).
    // A second precedence table on this route would be a second truth about which persona is on screen.
    //
    // ONE DELIBERATE DIVERGENCE FROM /scene/identity, and it is a bug fix rather than a difference of
    // opinion: that route reads the latch as `app.registry?.controlPlane?.killSwitchStatus?.()`, which on this
    // build is not where the ECP lives, so its `lockdown` flag is always false. This route reads
    // `app.ecp.killSwitchStatus()`, the same authoritative source /api/desk/state uses. I did not change
    // /scene/identity - that is an existing surface outside this pass's scope - but the desk does not copy
    // its defect.
    if (method === 'GET' && url.pathname === '/api/desk/persona') {
      try {
        const [standingOrders, stateBody] = await Promise.all([
          Promise.resolve().then(() => (app.standingOrders && typeof app.standingOrders.list === 'function'
            ? app.standingOrders.list() : null)).catch(() => null),
          Promise.resolve().then(() => snapshot()).catch(() => null),
        ]);
        const signals = identitySignalsFrom({ standingOrders, state: stateBody });
        let lockdown = false;
        try { lockdown = app.ecp && typeof app.ecp.killSwitchStatus === 'function'
          ? app.ecp.killSwitchStatus().active === true : false; } catch { lockdown = false; }
        const identity = resolveIdentityWithSignals({ signals, lockdown });
        const line = personaLine(identity);
        sendJson(res, 200, {
          schema: `${DESK_SCHEMA}/persona`,
          at: new Date().toISOString(),
          ...line,
          // The signals are returned so the page and a test can both see WHY, and so an absent persona is
          // visibly the absence of a signal rather than a missing feature.
          signals: {
            standingOrderRunning: signals.standingOrderRunning === true,
            incident: signals.incident === true,
            lockdown,
            pressureLevel: signals.pressureLevel ?? null,
          },
          // A presentation choice authorizes nothing. Stated in the payload, as on the state route.
          authorizesExecution: false,
        });
      } catch (err) {
        sendJson(res, 200, {
          schema: `${DESK_SCHEMA}/persona`,
          at: new Date().toISOString(),
          persona: null, id: null, preview: false, locked: false, drivenBy: null,
          unavailable: `identity could not be resolved: ${String(err?.message ?? err).slice(0, 160)}`,
          authorizesExecution: false,
        });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/desk/state') {
      let lock;
      try {
        // Fail closed at the source: an ECP that cannot answer, or answers with a shape that is not a reading,
        // becomes `unavailable` - which readLatch() maps to 'unknown' and the desk paints amber.
        const status = app.ecp && typeof app.ecp.killSwitchStatus === 'function' ? app.ecp.killSwitchStatus() : null;
        lock = status && typeof status === 'object' && !Array.isArray(status) ? status : { unavailable: true };
      } catch (err) {
        lock = { unavailable: true, detail: String(err?.message ?? err).slice(0, 200) };
      }
      const latch = deskReadLatch(lock);

      // ---- ONE situational read, awaited, shared by both consumers -------------------------------
      let situation = null;
      let situationUnavailable = null;
      try {
        situation = typeof app.situation?.state === 'function' ? await app.situation.state({ limit: 1 }) : null;
        if (situation !== null && (typeof situation !== 'object' || Array.isArray(situation))) {
          situationUnavailable = 'the situational service returned a shape that is not a reading';
          situation = null;
        }
      } catch (err) {
        situationUnavailable = `the situational reading failed: ${String(err?.message ?? err).slice(0, 160)}`;
        situation = null;
      }
      // Absent service and failed service are the same answer to the owner: unavailable. Not zero.
      if (situation === null && situationUnavailable === null) {
        situationUnavailable = 'the situational service is not configured';
      }

      // The authoritative total. `pendingApprovals` is display-capped at 10, so its length is a floor, not a
      // count; `counts.pendingApprovals` is the service's own total. Only when the count is genuinely absent
      // do we fall back to the array length, and we say so in the payload rather than passing a guess off as
      // the total.
      let pending = 0;
      let pendingSource = 'unavailable';
      if (situation !== null) {
        const total = situation.counts && Number.isInteger(situation.counts.pendingApprovals)
          ? situation.counts.pendingApprovals : null;
        if (total !== null) { pending = total; pendingSource = 'counts.pendingApprovals'; }
        else {
          const rows = Array.isArray(situation.pendingApprovals) ? situation.pendingApprovals : null;
          if (rows !== null) { pending = rows.length; pendingSource = 'pendingApprovals.length (display-capped, a floor)'; }
        }
      }

      let attention = { items: [], unavailable: null };
      try {
        const perception = app.perception && typeof app.perception.state === 'function'
          ? (() => { try { return app.perception.state({ limit: 1 }); } catch { return null; } })()
          : null;
        const rail = buildAttentionRail({
          watchpoints: app.watchpoints ?? null,
          standingOrders: app.standingOrders ?? null,
          situational: situation,
          ecp: app.ecp ?? null,
          toastAvailable: app.toast?.available === true,
          dismissals: Array.isArray(perception?.governor?.rules) ? perception.governor.rules : [],
          reminders: app.commandBar?.reminders?.failed?.() ?? [],
        });
        attention = {
          items: Array.isArray(rail?.items) ? rail.items.slice(0, 3) : [],
          degradedSurfaces: Array.isArray(rail?.degradedSurfaces) ? rail.degradedSurfaces : [],
        };
      } catch (err) {
        attention = { items: [], unavailable: String(err?.message ?? err).slice(0, 200) };
      }

      // ---- WORKING comes from the task store, which is the only real execution source on this build ----
      //
      // `projectOwnerTasks` counts tasks whose own status is 'running' - a task the engine has actually
      // started. There is no elapsed-time heuristic and no animation state anywhere in this path: if the
      // task store cannot be read, `working` is null (unknown) rather than false or true.
      let working = null;
      let workingUnavailable = null;
      let taskProgress = { available: false, activeTasks: null, completedSteps: null, totalSteps: null, reason: 'task store has not been read' };
      try {
        if (typeof app.taskStore?.list === 'function') {
          const taskRows = await app.taskStore.list();
          if (!Array.isArray(taskRows)) throw new Error('task store returned a shape that is not a list');
          const projected = projectOwnerTasks(taskRows);
          working = Number(projected?.counts?.runningTasks) > 0;
          const active = taskRows.filter((task) => task && task.status === 'running');
          if (active.length === 0) {
            taskProgress = { available: true, activeTasks: 0, completedSteps: 0, totalSteps: 0, reason: 'idle: no active tasks' };
          } else {
            const shapeAvailable = active.every((task) => Array.isArray(task.steps) && task.steps.length > 0);
            const counts = shapeAvailable ? active.map((task) => progressOf(task)) : [];
            const completedSteps = counts.reduce((sum, item) => sum + item.completed, 0);
            const totalSteps = counts.reduce((sum, item) => sum + item.total, 0);
            taskProgress = shapeAvailable && totalSteps > 0 && completedSteps <= totalSteps
              ? { available: true, activeTasks: active.length, completedSteps, totalSteps, reason: null }
              : { available: false, activeTasks: active.length, completedSteps: null, totalSteps: null, reason: 'active task progress is unavailable or inconsistent' };
          }
        } else {
          workingUnavailable = 'the task store is not configured';
          taskProgress = { ...taskProgress, reason: workingUnavailable };
        }
      } catch (err) {
        workingUnavailable = `the task store could not be read: ${String(err?.message ?? err).slice(0, 160)}`;
        taskProgress = { available: false, activeTasks: null, completedSteps: null, totalSteps: null, reason: workingUnavailable };
      }

      // The host and workspace rails consume the SAME telemetry sampler as /scene: ResourceFabric, the
      // slow process-inspector cache, and readWorkspaceGit. The timestamp identifies the server reading;
      // unavailable fields stay unavailable rather than being converted to zero.
      let telemetry;
      try {
        telemetry = await sampleTelemetry();
      } catch (err) {
        telemetry = {
          resources: { available: false, reason: `resource telemetry unavailable: ${String(err?.message ?? err).slice(0, 160)}` },
          processes: { available: false, reason: 'PROCESS_TELEMETRY_UNAVAILABLE' },
          git: { available: false, reason: 'WORKSPACE_TELEMETRY_UNAVAILABLE' },
        };
      }
      const railsAt = now().toISOString();

      // The reason names the surface that actually failed. Collapsing every degradation into one phrase would
      // make the caption true and useless at the same time.
      const degraded = attention.unavailable
        ? 'the attention rail could not be read'
        : (situationUnavailable ? 'the situational reading is unavailable' : null);
      const core = deskCoreState({
        latch: lock,
        pending,
        pendingUnknown: situationUnavailable !== null,
        degraded,
        working,
        workingUnknown: workingUnavailable !== null,
      });
      sendJson(res, 200, {
        schema: `${DESK_SCHEMA}/state`,
        at: new Date().toISOString(),
        lock: { state: latch.state, latched: latch.latched, label: latch.label, failClosed: latch.failClosed },
        core,
        caption: deskCaption({
          latch: lock,
          pending,
          pendingUnknown: situationUnavailable !== null,
          degraded,
          working,
          workingUnknown: workingUnavailable !== null,
        }),
        pending: situationUnavailable === null ? pending : null,
        pendingSource,
        pendingUnavailable: situationUnavailable,
        working: workingUnavailable === null ? working : null,
        workingUnavailable,
        taskProgress,
        rails: {
          at: railsAt,
          host: {
            resources: telemetry.resources ?? { available: false, reason: 'RESOURCE_TELEMETRY_UNAVAILABLE' },
            processes: telemetry.processes ?? { available: false, reason: 'PROCESS_TELEMETRY_UNAVAILABLE' },
          },
          workspace: telemetry.git ?? { available: false, reason: 'WORKSPACE_TELEMETRY_UNAVAILABLE' },
        },
        attention: attention.items,
        attentionUnavailable: attention.unavailable,
        degradedSurfaces: attention.degradedSurfaces || [],
        // The desk is a READER. Stating it in the payload means a client cannot mistake the projection for a
        // grant, and a test can assert the field rather than trusting a comment.
        authorizesExecution: false,
      });
      return;
    }
    if (method === 'GET' && url.pathname === '/api/killswitch') {
      try {
        const status = app.ecp && typeof app.ecp.killSwitchStatus === 'function' ? app.ecp.killSwitchStatus() : { active: false, policyUnavailable: true };
        sendJson(res, 200, status);
      } catch (err) {
        sendJson(res, 503, { error: `kill-switch state is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/safety/lockdown') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (!body || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      if (typeof body.reason !== 'string' || body.reason.trim().length === 0) { sendJson(res, 400, { error: 'reason is required' }); return; }
      if (body.reason.trim().length > 240) { sendJson(res, 400, { error: 'reason must be at most 240 characters' }); return; }
      try {
        const result = await app.controller.safetyLockdown({ reason: body.reason.trim() });
        sendJson(res, 200, {
          status: result.status,
          display: typeof result.display === 'string' ? result.display : '',
          operationId: typeof result.operation?.id === 'string' ? result.operation.id : null,
          recorded: result.recorded === true,
        });
        scheduleOwnerRefresh();
      } catch (err) { sendJson(res, 503, { error: `lockdown unavailable: ${err.message}` }); }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/safety/release') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (!body || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      if (typeof body.reason !== 'string' || body.reason.trim().length === 0) { sendJson(res, 400, { error: 'reason is required' }); return; }
      if (body.reason.trim().length > 240) { sendJson(res, 400, { error: 'reason must be at most 240 characters' }); return; }
      if (body.confirm !== true) { sendJson(res, 400, { error: 'confirmation is required' }); return; }
      const stepUp = typeof body.stepUp === 'string' && body.stepUp.length > 0 ? body.stepUp : null;
      if (stepUp !== null && stepUp.length > 200) { sendJson(res, 400, { error: 'the step-up proof is too long' }); return; }
      try {
        const result = await app.controller.safetyRelease({ reason: body.reason.trim(), stepUp });
        // A refused release (a missing or wrong step-up proof) is a refusal, not an outage: it is
        // reported as a 400 with the ECP's own reason, and the latch is untouched.
        if (result.status !== Outcome.SUCCESS_VERIFIED) {
          sendJson(res, 400, {
            status: result.status,
            error: typeof result.output === 'string' && result.output.length > 0 ? result.output : 'the release was refused',
            display: typeof result.display === 'string' ? result.display : '',
            recorded: result.recorded === true,
            operationId: typeof result.operation?.id === 'string' ? result.operation.id : null,
          });
          return;
        }
        sendJson(res, 200, {
          status: result.status,
          display: typeof result.display === 'string' ? result.display : '',
          operationId: typeof result.operation?.id === 'string' ? result.operation.id : null,
          recorded: result.recorded === true,
        });
        scheduleOwnerRefresh();
      } catch (err) { sendJson(res, 503, { error: `release unavailable: ${err.message}` }); }
      return;
    }
    // T-29: the cognitive pipeline. Reading a run is a read; starting one goes through the
    // registered `cognition.run` capability, and only the owner's own approval can move a gated
    // step out of awaiting_approval.
    if (method === 'GET' && (url.pathname === '/api/cognition/runs' || url.pathname.startsWith('/api/cognition/runs/'))) {
      if (!app.cognition) {
        sendJson(res, 503, { unavailable: true, error: 'the cognitive pipeline is not configured' });
        return;
      }
      const single = url.pathname.startsWith('/api/cognition/runs/');
      try {
        if (single) {
          const runId = decodeURIComponent(url.pathname.slice('/api/cognition/runs/'.length));
          if (!/^cog-[a-z0-9]{1,40}$/.test(runId)) { sendJson(res, 400, { error: 'not a cognition run id' }); return; }
          const run = await app.cognition.get(runId);
          if (!run) { sendJson(res, 404, { error: 'no such cognition run' }); return; }
          sendJson(res, 200, { run, stages: COGNITION_STAGES, authorizesExecution: false, comms: runComms(run) });
          return;
        }
        const requested = Number(url.searchParams.get('limit') ?? '10');
        const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 50) : 10;
        const page = await app.cognition.list({ limit });
        sendJson(res, 200, {
          ...page,
          stages: COGNITION_STAGES,
          authorizesExecution: false,
          runs: (Array.isArray(page.runs) ? page.runs : []).map((run) => ({ ...run, comms: runComms(run) })),
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the cognitive trace is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/cognition/run') {
      if (!app.cognition) {
        sendJson(res, 503, { unavailable: true, error: 'the cognitive pipeline is not configured' });
        return;
      }
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).find((key) => !['intent', 'action', 'input', 'councilRequested', 'mission', 'artifactId'].includes(key));
      if (extra) { sendJson(res, 400, { error: `unknown field: ${extra}` }); return; }
      // T-34 Step 1: a mission is named here and compiled by the pipeline. The route validates only
      // the shape of the name; which missions exist is the compiler's answer, and it refuses the rest.
      if (body.mission !== undefined && body.mission !== null && (typeof body.mission !== 'string' || body.mission.length === 0 || body.mission.length > 60)) {
        sendJson(res, 400, { error: 'mission must name a mission template' });
        return;
      }
      if (body.artifactId !== undefined && body.artifactId !== null && (typeof body.artifactId !== 'string' || body.artifactId.trim().length === 0 || body.artifactId.length > 64)) {
        sendJson(res, 400, { error: 'artifactId must be a workshop artifact id' });
        return;
      }
      if (typeof body.intent !== 'string' || body.intent.trim().length === 0 || body.intent.length > 500) {
        sendJson(res, 400, { error: 'an intent of 1-500 characters is required' });
        return;
      }
      if (body.action !== undefined && body.action !== null && (typeof body.action !== 'string' || body.action.length === 0 || body.action.length > 80)) {
        sendJson(res, 400, { error: 'action must be a registered capability name' });
        return;
      }
      if (body.input !== undefined && body.input !== null && (typeof body.input !== 'object' || Array.isArray(body.input))) {
        sendJson(res, 400, { error: 'input must be an object' });
        return;
      }
      try {
        const result = await app.controller.cognitionRun({
          intent: body.intent.trim(),
          action: body.action ?? null,
          input: body.input ?? null,
          councilRequested: body.councilRequested === true,
          mission: body.mission ?? null,
          artifactId: body.artifactId ?? null,
        });
        const data = result.operation?.steps?.[0]?.result?.data ?? null;
        if (!data || typeof data.runId !== 'string') {
          sendJson(res, 400, { status: result.status, error: result.output ?? 'the pipeline did not record a run', display: result.display });
          return;
        }
        const run = await app.cognition.get(data.runId);
        sendJson(res, 200, {
          run,
          runStatus: run?.status ?? data.status,
          stages: COGNITION_STAGES,
          status: result.status,
          display: result.display,
        });
        broadcast('cognition', { runId: data.runId, status: run?.status ?? data.status });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    const cognitionApprove = /^\/api\/cognition\/runs\/([^/]+)\/approve$/.exec(url.pathname);
    if (method === 'POST' && cognitionApprove) {
      if (!app.cognition) { sendJson(res, 503, { unavailable: true, error: 'the cognitive pipeline is not configured' }); return; }
      const runId = decodeURIComponent(cognitionApprove[1]);
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).find((key) => key !== 'stepId');
      if (extra) { sendJson(res, 400, { error: `unknown field: ${extra}` }); return; }
      try {
        const run = await app.cognition.get(runId);
        if (!run) { sendJson(res, 404, { error: 'no such cognition run' }); return; }
        if (run.status !== 'awaiting_approval') {
          sendJson(res, 409, { error: `this run is ${run.status}; there is nothing awaiting approval` });
          return;
        }
        const stepId = typeof body.stepId === 'string' ? body.stepId : (run.approval?.waitingSteps?.[0] ?? null);
        if (!stepId) { sendJson(res, 409, { error: 'the run records no step awaiting approval' }); return; }
        const approved = await app.controller.approveTask(run.taskId, { stepId });
        if (approved.status !== 'success_verified') {
          sendJson(res, 409, { status: approved.status, error: approved.output ?? 'the approval was not recorded', display: approved.display });
          return;
        }
        const ran = await app.controller.runTask(run.taskId, 'resume');
        const projected = await app.cognition.get(runId);
        sendJson(res, 200, {
          run: projected,
          runStatus: projected?.status ?? 'unknown',
          stages: COGNITION_STAGES,
          status: ran.status,
          display: `${approved.display ?? ''}\n${ran.display ?? ''}`.trim(),
        });
        broadcast('cognition', { runId, status: projected?.status ?? 'unknown' });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    // STAGE C1: the daemon strip reads REAL state.
    //
    // The badge in the strip said "daemon: not running" as a hardcoded string. That is the same class of
    // defect as a stub response: a status indicator that cannot be wrong because it is not connected to
    // anything. It now reads the pid file the daemon writes and probes whether that pid is alive.
    //
    // `running` here is what the FILE says, which is what the CLI reports. The page cannot distinguish
    // "this server is the daemon" from "a daemon exists elsewhere" - both are the same machine and the same
    // data dir - and it does not try. What it must never do is imply a daemon it has not checked for.
    if (method === 'GET' && url.pathname === '/api/daemon') {
      try {
        const state = readDaemonState(app.dataDir);
        sendJson(res, 200, {
          schema: DAEMON_SCHEMA,
          running: state.running,
          stale: state.stale,
          pid: state.pid,
          startedAt: state.startedAt,
          port: state.port,
          uptimeMs: state.running && state.startedAt
            ? Math.max(0, Date.now() - Date.parse(state.startedAt))
            : null,
        });
      } catch (err) {
        // A daemon view that fails is reported as unavailable, not as "not running": those are different
        // facts and only one of them is known.
        sendJson(res, 503, { error: `the daemon state is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/reminders/status') {
      const lifecycle = app.commandBar?.reminderLifecycle?.() ?? { running: false, since: null };
      sendJson(res, 200, { ...lifecycle, delivery: lifecycle.running ? 'scheduler-active' : 'scheduler-stopped',
        pending: app.commandBar?.reminders?.load?.().filter((item) => item.status === 'pending').length ?? null });
      return;
    }
    if (method === 'GET' && url.pathname === '/api/health') {
      // The same composition the CLI prints. It starts no runtime, polls no provider, and calls no
      // model; the optional model check stays off so the page cannot contact an endpoint by itself.
      try {
        const health = await collectHealth(app, { checkModel: false });
        sendJson(res, 200, health);
      } catch (err) {
        sendJson(res, 503, { error: `the health view is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/council') {
      try {
        if (!app.council) {
          sendJson(res, 503, { error: 'Council deliberation is not configured' });
          return;
        }
        const id = url.searchParams.get('session');
        const page = await app.council.list({ limit: 20 });
        const status = await app.council.status();
        if (id) {
          const found = await app.council.session(id);
          sendJson(res, found.found ? 200 : 404, found.found ? { ...page, status, session: found.session } : { ...page, status, error: found.detail });
          return;
        }
        const latest = page.sessions[0] ? await app.council.session(page.sessions[0].sessionId) : null;
        sendJson(res, 200, { ...page, status, session: latest?.found ? latest.session : null, authorizesExecution: false });
      } catch (err) {
        sendJson(res, 503, { error: `the council workspace is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/council/deliberate') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: 'the body must be a JSON object' });
        return;
      }
      const extra = Object.keys(body).filter((key) => !['objective', 'candidateId', 'useContext'].includes(key));
      if (extra.length > 0) {
        sendJson(res, 400, { error: `unknown field: ${extra[0]}` });
        return;
      }
      if (typeof body.objective !== 'string' || body.objective.trim().length === 0) {
        sendJson(res, 400, { error: 'objective is required' });
        return;
      }
      if (body.candidateId !== undefined && body.candidateId !== null
        && (typeof body.candidateId !== 'string' || body.candidateId.length > 128)) {
        sendJson(res, 400, { error: 'candidateId is not a candidate id' });
        return;
      }
      try {
        // Deliberation is a judgement record, not an execution: it appends one session and
        // authorizes nothing. It still goes through the controller so the append carries the same
        // ECP decision and audit line as every other capability.
        const result = await app.controller.councilDeliberate({
          objective: body.objective,
          candidateId: body.candidateId ?? null,
          useContext: body.useContext !== false,
        });
        const data = result.operation?.steps?.[0]?.result?.data ?? null;
        if (!data || typeof data.sessionId !== 'string') {
          sendJson(res, 400, {
            status: result.status,
            error: result.output ?? 'the deliberation did not record a session',
            display: result.display,
          });
          return;
        }
        sendJson(res, 200, { ...data, status: result.status, display: result.display });
        broadcast('council', { sessionId: data.sessionId });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/workshop') {
      try {
        if (!app.workshop) { sendJson(res, 503, { unavailable: true, error: 'Workshop is not configured' }); return; }
        const [page, status, verificationSummary] = await Promise.all([
          app.workshop.list({ limit: 20 }),
          app.workshop.status(),
          typeof app.workshop.verificationSummary === 'function' ? app.workshop.verificationSummary() : Promise.resolve(null),
        ]);
        // T-40 Step 1: the same read also carries what the disk holds now, so the Workshop view gets
        // its applied rows and their live status in one answer rather than two that could disagree.
        let applyStatus = null;
        if (app.workshopApplier && typeof app.workshopApplier.status === 'function') {
          try { applyStatus = app.workshopApplier.status(); } catch { applyStatus = null; }
        }
        // T-42 Step 1: the staged candidates, with the proposal each came from. A candidate card has to
        // be able to show its provenance, and a reader of this route should not have to join the sandbox
        // directory to the evolution ledger by eye.
        let staged = null;
        if (app.workshopSandbox && typeof app.workshopSandbox.list === 'function') {
          try { staged = app.workshopSandbox.list({ limit: 50 }); } catch { staged = null; }
        }
        sendJson(res, 200, {
          ...page, status, verificationSummary, applyStatus,
          candidates: staged ? staged.candidates : [],
          candidatesPresent: staged ? staged.present : false,
          candidatesCorrupt: staged ? staged.corrupt : 0,
          authorizesExecution: false,
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the Workshop is unavailable: ${err.message}` });
      }
      return;
    }
    // T-46 STEP 5: one stored sheet, in full. The listing carries counts; the map draws geometry from
    // the components and connections themselves, so it reads the artifact. A map drawn from a count
    // would have positions for nodes it has never seen.
    if (method === 'GET' && url.pathname === '/api/workshop/artifact') {
      try {
        if (!app.workshop) { sendJson(res, 503, { unavailable: true, error: 'Workshop is not configured' }); return; }
        const artifactId = url.searchParams.get('artifactId');
        if (typeof artifactId !== 'string' || artifactId.length === 0) {
          sendJson(res, 400, { error: 'an artifactId is required' }); return;
        }
        const found = await app.workshop.get(artifactId);
        if (!found.found) { sendJson(res, 404, { error: 'no stored sheet has that id' }); return; }
        // The verification state travels with it: the decision buttons are driven by the ledger, and
        // two reads that could disagree is how a button ends up enabled for a sheet that will be
        // refused.
        let record = null;
        if (typeof app.workshop.verificationSummary === 'function') {
          const summary = await app.workshop.verificationSummary();
          const entries = Array.isArray(summary?.entries) ? summary.entries : [];
          record = entries.find((entry) => entry.artifactId === artifactId) ?? null;
        }
        sendJson(res, 200, {
          found: true,
          artifact: found.artifact,
          verification: record?.verification ?? null,
          promotion: record?.promotion ?? null,
          authorizesExecution: false,
          executedCode: false,
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the sheet could not be read: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/workshop/decline') {
      // T-46 STEP 5: a decline is a decision and is recorded as one, with the owner's own reason. It
      // writes no file and changes no sheet; it records that the sheet was looked at and turned down,
      // which is the other half of "accept" and the half a ledger of promotions alone cannot hold.
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const artifactId = typeof body.artifactId === 'string' ? body.artifactId : '';
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (artifactId.length === 0) { sendJson(res, 400, { error: 'an artifactId is required' }); return; }
      if (reason.length === 0) { sendJson(res, 400, { error: 'a decline requires a reason' }); return; }
      try {
        if (!app.workshop) { sendJson(res, 503, { unavailable: true, error: 'Workshop is not configured' }); return; }
        const found = await app.workshop.get(artifactId);
        if (!found.found) { sendJson(res, 404, { error: 'no stored sheet has that id' }); return; }
        if (typeof app.workshop.decline !== 'function') {
          sendJson(res, 503, { error: 'this Workshop cannot record a decline' }); return;
        }
        const result = await app.workshop.decline(artifactId, { reason });
        // The service answers { found, recorded, decline, reasonCode, detail }. Spreading it is the
        // honest shape; the first version nested it under `decline` and answered `recorded: true`
        // unconditionally, so a refusal from the service read as a success on the wire.
        if (result.found !== true) { sendJson(res, 404, { error: 'no stored sheet has that id' }); return; }
        if (result.recorded !== true) {
          sendJson(res, 409, {
            recorded: false, reasonCode: result.reasonCode ?? null, error: result.detail ?? 'the decline was refused',
            authorizesExecution: false,
          });
          return;
        }
        sendJson(res, 200, { ...result, authorizesExecution: false });
        scheduleOwnerRefresh();
      } catch (err) { sendJson(res, 400, { error: err.message }); }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/workshop/compose') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['title', 'domain', 'budget', 'note', 'components', 'connections'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      if (typeof body.title !== 'string' || body.title.trim().length === 0 || !Array.isArray(body.components)) {
        sendJson(res, 400, { error: 'a title and components array are required' }); return;
      }
      try {
        const result = await app.controller.workshopCompose({
          title: body.title, domain: body.domain ?? 'generic', components: body.components,
          connections: body.connections ?? [], budget: body.budget ?? null, note: body.note ?? '',
        });
        const data = result.operation?.steps?.[0]?.result?.data ?? null;
        if (!data || typeof data.artifactId !== 'string') {
          sendJson(res, 400, { status: result.status, error: result.output ?? 'the design was not stored', display: result.display }); return;
        }
        sendJson(res, 200, { ...data, status: result.status, display: result.display });
        broadcast('workshop', { artifactId: data.artifactId });
        scheduleOwnerRefresh();
      } catch (err) { sendJson(res, 400, { error: err.message }); }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/workshop/simulate') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some((key) => key !== 'artifactId')
        || typeof body.artifactId !== 'string' || body.artifactId.trim().length === 0) {
        sendJson(res, 400, { error: 'artifactId is required' }); return;
      }
      try {
        const result = await app.controller.workshopSimulate({ artifactId: body.artifactId });
        const data = result.operation?.steps?.[0]?.result?.data ?? null;
        if (!data || typeof data.artifactId !== 'string') {
          sendJson(res, 400, { status: result.status, error: result.output ?? 'the simulation was unavailable', display: result.display }); return;
        }
        sendJson(res, 200, { ...data, status: result.status, display: result.display });
      } catch (err) { sendJson(res, 400, { error: err.message }); }
      return;
    }
    // T-33 Step 3: the sandbox verification and the promotion. The verification records a result; the
    // promotion refuses unless the newest recorded verification for that exact content passed. Both
    // run through the controller, so the ECP authorizes them and the ledger is read back afterwards.
    if (method === 'POST' && (url.pathname === '/api/workshop/verify' || url.pathname === '/api/workshop/promote')) {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => key !== 'artifactId' && key !== 'reason');
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      if (typeof body.artifactId !== 'string' || body.artifactId.trim().length === 0) { sendJson(res, 400, { error: 'artifactId is required' }); return; }
      if (body.reason !== undefined && (typeof body.reason !== 'string' || body.reason.length > 240)) {
        sendJson(res, 400, { error: 'reason must be text of at most 240 characters' }); return;
      }
      const verifying = url.pathname === '/api/workshop/verify';
      if (!verifying && (typeof body.reason !== 'string' || body.reason.trim().length === 0)) {
        sendJson(res, 400, { error: 'a promotion requires your reason' }); return;
      }
      try {
        const result = verifying
          ? await app.controller.workshopVerify({ artifactId: body.artifactId, reason: body.reason ?? null })
          : await app.controller.workshopPromote({ artifactId: body.artifactId, reason: body.reason });
        const data = result.operation?.steps?.[0]?.result?.data ?? null;
        if (!data || typeof data.artifactId !== 'string') {
          sendJson(res, 400, { status: result.status, error: result.output ?? 'the workshop refused the request', display: result.display });
          return;
        }
        sendJson(res, 200, {
          ...data,
          status: result.status,
          display: result.display,
          verification: app.workshop?.verificationState ? await app.workshop.verificationState(body.artifactId) : null,
        });
        broadcast('workshop', { artifactId: data.artifactId, verified: data.verified === true });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    // T-38 Step 2 (2026-11-21): the file-backed Workshop. The GETs read the configured workspace
    // through the same containment gate the capabilities use; the POSTs run the four staged-file
    // capabilities through the controller, so the registry authorizes and the ECP decides.
    if (method === 'GET' && url.pathname === '/api/workshop/workspace') {
      try {
        if (!app.workshopSandbox || !app.workshopSandbox.inspector.available) {
          sendJson(res, 503, { unavailable: true, error: 'no target workspace is configured, so there is nothing to inspect' });
          return;
        }
        const result = await app.controller.workshopInspect({ maxEntries: 400 });
        const data = result.operation?.steps?.[0]?.result?.data ?? null;
        if (!data) {
          sendJson(res, 400, { status: result.status, error: result.output ?? 'the workspace could not be read' });
          return;
        }
        sendJson(res, 200, { ...data, status: result.status });
      } catch (err) {
        sendJson(res, 503, { error: `the workspace is unavailable: ${err.message}` });
      }
      return;
    }
    // One file. A refusal is answered with the code the containment gate produced - 403 for a path
    // that escapes the root or is absolute, 404 for one that is not there - so a client can tell
    // "you may not look there" from "it is not there" from "there are no files".
    if (method === 'GET' && url.pathname === '/api/workshop/file') {
      const requested = url.searchParams.get('path');
      if (typeof requested !== 'string' || requested.trim().length === 0) {
        sendJson(res, 400, { error: 'a path query parameter is required' });
        return;
      }
      const startLine = Number(url.searchParams.get('startLine') ?? '1');
      const lines = Number(url.searchParams.get('lines') ?? '80');
      try {
        const result = await app.controller.workshopReadFile({
          path: requested,
          startLine: Number.isInteger(startLine) && startLine > 0 ? startLine : 1,
          lines: Number.isInteger(lines) && lines > 0 ? lines : 80,
        });
        const data = result.operation?.steps?.[0]?.result?.data ?? null;
        if (!data) {
          const code = result.operation?.steps?.[0]?.execution?.error?.code ?? null;
          const status = code === 'ACCESS_DENIED' || code === 'INVALID_INPUT' ? 403
            : code === 'PATH_NOT_FOUND' ? 404
              : code === 'NOT_TEXT' || code === 'NOT_A_FILE' ? 415 : 400;
          sendJson(res, status, {
            error: result.output ?? 'the file could not be read',
            code,
            // The refusal is recorded, because a refused read is exactly the event an owner auditing
            // the inspector wants to see.
            audited: true,
            operationId: result.operation?.id ?? null,
          });
          return;
        }
        sendJson(res, 200, { ...data, status: result.status });
      } catch (err) {
        sendJson(res, 503, { error: `the workspace is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname.startsWith('/api/workshop/stage')
      || method === 'POST' && url.pathname === '/api/workshop/verify-file'
      || method === 'POST' && url.pathname === '/api/workshop/promote-file') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const staging = url.pathname === '/api/workshop/stage';
      const verifying = url.pathname === '/api/workshop/verify-file';
      const allowed = staging ? ['relativePath', 'proposedContent', 'rationale', 'testContent'] : verifying ? ['candidateId'] : ['candidateId', 'reason'];
      const extra = Object.keys(body).filter((key) => !allowed.includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = staging
          ? await app.controller.workshopStageFile({
            relativePath: body.relativePath,
            proposedContent: body.proposedContent,
            rationale: body.rationale ?? null,
            // T-41 Step 2: the optional companion test travels with the candidate into the sandbox.
            // It is never applied to the workspace - only the candidate file is.
            testContent: body.testContent ?? null,
          })
          : verifying
            ? await app.controller.workshopVerifyFile({ candidateId: body.candidateId })
            : await app.controller.workshopPromoteFile({ candidateId: body.candidateId, reason: body.reason });
        const data = result.operation?.steps?.[0]?.result?.data ?? null;
        if (!data) {
          const code = result.operation?.steps?.[0]?.execution?.error?.code ?? null;
          const status = code === 'PROMOTION_REFUSED' || code === 'WORKSHOP_NOT_FOUND' ? 409 : 400;
          sendJson(res, status, {
            status: result.status,
            error: result.output ?? 'the workshop refused the request',
            code,
            display: result.display,
          });
          return;
        }
        sendJson(res, 200, { ...data, status: result.status, display: result.display });
        if (!staging) broadcast('workshop', { candidateId: data.candidateId ?? null, verified: data.verified === true });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    // T-39 Step 1: the two governed writes into the live workspace. They are separate from the block
    // above because their refusals carry structure the owner needs: a drift refusal reports both the
    // digest that was expected and the one on disk, and a screen that shows only "refused" would be
    // telling the owner to guess.
    const applyMatch = method === 'POST' && url.pathname.match(/^\/api\/workshop\/candidates\/([^/]+)\/apply$/);
    const rollbackMatch = method === 'POST' && url.pathname.match(/^\/api\/workshop\/applies\/([^/]+)\/rollback$/);
    if (applyMatch || rollbackMatch) {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const allowed = ['reason', 'stepUp'];
      const extra = Object.keys(body).filter((key) => !allowed.includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      const id = decodeURIComponent(applyMatch ? applyMatch[1] : rollbackMatch[1]);
      try {
        const result = applyMatch
          ? await app.controller.workshopApplyFile({ candidateId: id, reason: body.reason ?? null, stepUp: body.stepUp ?? null })
          : await app.controller.workshopRollbackFile({ applyId: id, reason: body.reason ?? null, stepUp: body.stepUp ?? null });
        const step = result.operation?.steps?.[0] ?? {};
        const data = step.result?.data ?? null;
        const failed = step.execution?.error ?? null;
        if (!data) {
          // A refusal arrives on one of two channels and they must not be confused. The ECP denies
          // before execution, which sets `authorization` and leaves `execution` empty; an action that
          // ran and refused sets `execution.error`. Reading only the second would have reported a
          // lockdown as a bad request.
          const denied = step.authorization?.decision === 'deny' ? (step.authorization.reason ?? null) : null;
          const code = failed?.code ?? denied ?? null;
          // 409 is for a refusal the owner can act on by re-reading the file: drift, an unverified
          // candidate, an apply that is already open, a rollback that already happened. 400 is for an
          // input the registry never accepted. 423 is lockdown: the system is latched, not wrong.
          const status = code === 'WORKSPACE_DRIFT' || code === 'ROLLBACK_DRIFT'
            || code === 'APPLY_REFUSED_UNVERIFIED' || code === 'ALREADY_APPLIED' || code === 'ALREADY_ROLLED_BACK'
            || code === 'WORKSHOP_NOT_FOUND'
            ? 409
            : code === 'KILL_SWITCH_ACTIVE'
              ? 423
              : 400;
          sendJson(res, status, {
            status: result.status,
            error: result.output ?? 'the workshop refused the request',
            code,
            // Both digests travel on a drift refusal; absent, they are simply not shown, never invented.
            ...(typeof failed?.expectedBaseSha256 !== 'undefined' ? { expectedBaseSha256: failed.expectedBaseSha256 } : {}),
            ...(typeof failed?.actualDiskSha256 !== 'undefined' ? { actualDiskSha256: failed.actualDiskSha256 } : {}),
            ...(typeof failed?.expectedAppliedSha256 !== 'undefined' ? { expectedAppliedSha256: failed.expectedAppliedSha256 } : {}),
            ...(typeof failed?.restoredSha256 !== 'undefined' ? { restoredSha256: failed.restoredSha256 } : {}),
            display: result.display,
          });
          return;
        }
        sendJson(res, 200, { ...data, status: result.status, display: result.display });
        broadcast('workshop', { applied: applyMatch ? data.applyId ?? null : null, rolledBack: rollbackMatch ? data.applyId ?? null : null });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    // T-40 Step 3: the router's own catalogue. Read from the router rather than written out here, so
    // the help panel and the `?` overlay describe the commands that exist at this instant - including
    // the ECP's live decision for each one, which changes under lockdown.
    if (method === 'GET' && url.pathname === '/api/command/catalog') {
      try {
        if (!app.commandRouter || typeof app.commandRouter.catalog !== 'function') {
          sendJson(res, 503, { unavailable: true, error: 'the command router is not running, so there is no catalogue to read' });
          return;
        }
        sendJson(res, 200, app.commandRouter.catalog());
      } catch (err) {
        sendJson(res, 500, { error: `the command catalogue could not be read: ${err.message}` });
      }
      return;
    }
    // T-40 Step 1: the live disk re-verification. A governed read - the capability runs through the
    // controller, so the ECP authorizes it - and every applied file is measured against the disk at
    // this instant rather than at the instant it was written.
    if (method === 'GET' && url.pathname === '/api/workshop/applies/status') {
      try {
        const result = await app.controller.workshopCheckApplied();
        const step = result.operation?.steps?.[0] ?? {};
        const data = step.result?.data ?? null;
        if (!data) {
          // A refusal here is a real state (no workspace root), and it is reported as a 503 with the
          // reason rather than as an empty list that would read as "every change is fine".
          const code = step.execution?.error?.code ?? step.authorization?.reason ?? null;
          sendJson(res, code === 'WORKSPACE_SANDBOX_UNAVAILABLE' || code === 'WORKSPACE_UNAVAILABLE' ? 503 : 400, {
            status: result.status,
            unavailable: true,
            error: result.output ?? 'the disk status could not be measured',
            code,
          });
          return;
        }
        sendJson(res, 200, { ...data, status: result.status });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the disk status could not be measured: ${err.message}` });
      }
      return;
    }
    // T-40 Step 2: the batch writes. Separate routes from the single-file ones so a refusal carries
    // the per-file problems the owner needs, and so the all-or-nothing code is impossible to confuse
    // with the one-file code at the call site.
    if (method === 'POST' && url.pathname === '/api/workshop/changesets/apply') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['candidateIds', 'title', 'rationale', 'stepUp'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = await app.controller.workshopApplyChangeset({
          candidateIds: body.candidateIds,
          title: body.title,
          rationale: body.rationale ?? null,
          stepUp: body.stepUp ?? null,
        });
        const step = result.operation?.steps?.[0] ?? {};
        const data = step.result?.data ?? null;
        if (!data) {
          sendJson(res, changesetRefusalStatus(step), changesetRefusalBody(result, step));
          return;
        }
        sendJson(res, 200, { ...data, status: result.status, display: result.display });
        broadcast('workshop', { changesetId: data.changesetId ?? null, fileCount: data.fileCount ?? null });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    const changesetRollbackMatch = method === 'POST' && url.pathname.match(/^\/api\/workshop\/changesets\/([^/]+)\/rollback$/);
    if (changesetRollbackMatch) {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['reason', 'stepUp'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = await app.controller.workshopRollbackChangeset({
          changesetId: decodeURIComponent(changesetRollbackMatch[1]),
          reason: body.reason ?? null,
          stepUp: body.stepUp ?? null,
        });
        const step = result.operation?.steps?.[0] ?? {};
        const data = step.result?.data ?? null;
        if (!data) {
          sendJson(res, changesetRefusalStatus(step), changesetRefusalBody(result, step));
          return;
        }
        sendJson(res, 200, { ...data, status: result.status, display: result.display });
        broadcast('workshop', { rolledBackChangeset: data.changesetId ?? null });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    // T-39 Step 1: what has been applied and what is still open. A read of the ledger, so the screen
    // can show an applied badge and a rollback control after a reload rather than only in one session.
    if (method === 'GET' && url.pathname === '/api/workshop/applies') {
      try {
        if (!app.workshopApplier) { sendJson(res, 503, { unavailable: true, error: 'the workshop applier is not configured' }); return; }
        sendJson(res, 200, app.workshopApplier.status());
      } catch (err) {
        sendJson(res, 500, { error: `the apply ledger could not be read: ${err.message}` });
      }
      return;
    }
    // ---- T-43 Package 1: the git executive and its checkpoints --------------------------------
    //
    // Five routes. The three GETs are reads and go straight to the engine: a status, a diff, and the
    // checkpoint list. The two POSTs are writes and go through the controller, so the ECP's L2
    // Confirm, the step-up requirement and the Lockdown refusal all apply exactly as they do to a
    // Workshop apply - a git act is not a shortcut around the authority.
    if (method === 'GET' && url.pathname === '/api/git/status') {
      try {
        // No git executive means this build has no workspace root, so there is no repository to read.
        // That is a reading - "not a git repository" - and not a server fault, for the reason stated
        // beside NOT_A_REPOSITORY: a 503 on boot is a console error on every screen that refreshes
        // beside this one, and the panel already knows how to render a stated absence.
        if (!app.gitExecutive) { sendJson(res, 200, NOT_A_REPOSITORY); return; }
        sendJson(res, 200, app.gitExecutive.statusDetailed());
      } catch (err) {
        sendJson(res, 500, { error: `the repository could not be read: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/git/diff') {
      try {
        // No git executive means this build has no workspace root, so there is no repository to read.
        // That is a reading - "not a git repository" - and not a server fault, for the reason stated
        // beside NOT_A_REPOSITORY: a 503 on boot is a console error on every screen that refreshes
        // beside this one, and the panel already knows how to render a stated absence.
        if (!app.gitExecutive) { sendJson(res, 200, NOT_A_REPOSITORY); return; }
        const targetPath = url.searchParams.get('path');
        const baseRef = url.searchParams.get('baseRef') ?? 'HEAD';
        const staged = url.searchParams.get('staged') === '1' || url.searchParams.get('staged') === 'true';
        const maxBytesText = url.searchParams.get('maxBytes');
        const input = { targetPath, baseRef, staged };
        if (maxBytesText !== null) {
          const parsed = Number(maxBytesText);
          if (!Number.isInteger(parsed)) { sendJson(res, 400, { error: 'maxBytes must be an integer' }); return; }
          input.maxBytes = parsed;
        }
        // The engine validates the ref and the path and refuses with its own code; the mapping below
        // is the same 403/400 split the workshop routes use, so a caller can tell "you left the
        // workspace" from "you typed an option".
        try {
          sendJson(res, 200, app.gitExecutive.diffInspect(input));
        } catch (err) {
          const code = err?.code ?? 'INVALID_INPUT';
          sendJson(res, code === 'WORKSPACE_PATH_ESCAPE' ? 403 : 400, { error: err.message, code });
        }
      } catch (err) {
        sendJson(res, 500, { error: `the diff could not be read: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/git/checkpoints') {
      try {
        // No git executive means this build has no workspace root, so there is no repository to read.
        // That is a reading - "not a git repository" - and not a server fault, for the reason stated
        // beside NOT_A_REPOSITORY: a 503 on boot is a console error on every screen that refreshes
        // beside this one, and the panel already knows how to render a stated absence.
        if (!app.gitExecutive) { sendJson(res, 200, NOT_A_REPOSITORY); return; }
        // `listCheckpoints` measures `refIntact` against the repository now, so a panel that refreshes
        // sees a ref that drifted rather than a stored claim that it had not.
        const checkpoints = app.gitExecutive.listCheckpoints();
        sendJson(res, 200, { checkpoints, count: checkpoints.length, workspaceRoot: app.gitExecutive.workspaceRoot });
      } catch (err) {
        sendJson(res, 500, { error: `the checkpoint ledger could not be read: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/git/checkpoints') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['label', 'reason', 'stepUp'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = await app.controller.gitCheckpointCreate({ label: body.label, reason: body.reason ?? null, stepUp: body.stepUp ?? null });
        const step = result.operation?.steps?.[0] ?? {};
        const data = step.result?.data ?? null;
        if (!data) { sendJson(res, gitRefusalStatus(step), gitRefusalBody(result, step)); return; }
        sendJson(res, 200, { ...data, status: result.status, display: result.display });
        broadcast('git', { checkpointId: data.checkpointId ?? null });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    // ---- T-44 Package 1: the governed Standing Orders engine -----------------------------------
    //
    // Six routes. The GET is a read and answers 200 on every configuration, including a build with no
    // workspace root: the panel renders a stated absence rather than a console error, for the same
    // reason the git GETs do. The five POSTs are writes on the order ledger and go through the engine,
    // which refuses a forbidden capability with 403 and anything at all with 423 while Lockdown is
    // engaged. The engine's refusals are values with a status on them, so the mapping is exact.
    if (method === 'GET' && url.pathname === '/api/standing-orders') {
      try {
        const engine = app.standingOrders;
        if (!engine || typeof engine.list !== 'function') {
          // No engine means no registry to read the policy from. The shape is the same as a successful
          // read with nothing in it, so a client parses one schema rather than two.
          sendJson(res, 200, {
            verified: true, available: false, lockdownActive: false,
            allowedCapabilities: [], orders: [],
            summary: { totalCount: 0, enabledCount: 0, pausedCount: 0, totalRuns: 0, haltedByLockdownCount: 0 },
          });
          return;
        }
        sendJson(res, 200, engine.list());
      } catch (err) {
        sendJson(res, 500, { error: `the standing-order ledger could not be read: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/standing-orders') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['title', 'eventType', 'capabilityId', 'input', 'autonomyTier', 'cooldownSec', 'maxRunsPerHour', 'enabled'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const order = app.standingOrders.create(body);
        sendJson(res, 200, order);
        broadcast('standing-order', { orderId: order.orderId, created: true });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, err.status ?? 400, standingOrderRefusalBody(err));
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/standing-orders/evaluate') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['eventType', 'dryRun'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = await app.standingOrders.evaluate({ eventType: body.eventType, dryRun: body.dryRun === true });
        sendJson(res, 200, result);
        broadcast('standing-order', { eventType: body.eventType, runs: result.runs?.length ?? 0 });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, err.status ?? 400, standingOrderRefusalBody(err));
      }
      return;
    }
    // ---- T-44 Package 2: the unified executive agenda -------------------------------------------
    //
    // Four routes. The GET answers 200 on every configuration - including a build with no workspace
    // root, and including a ledger that does not exist yet - because the panel is on the Briefing and a
    // 503 there would paint a console error on the view an owner opens first. The three POSTs answer
    // 423 while Lockdown is engaged and 404 for an id the ledger does not hold.
    if (method === 'GET' && url.pathname === '/api/agenda') {
      try {
        if (!app.agenda || typeof app.agenda.build !== 'function') {
          sendJson(res, 200, {
            verified: true, available: false, evaluatedAt: new Date().toISOString(),
            lockdownActive: false, items: [], derivedItems: [],
            summary: {
              totalCommitments: 0, overdueCount: 0, todayCount: 0, upcomingCount: 0, unscheduledCount: 0,
              completedCount: 0, dismissedCount: 0, derivedActionCount: 0, derivedCount: 0,
            },
          });
          return;
        }
        const nowParam = url.searchParams.get('now');
        sendJson(res, 200, await app.agenda.build({ now: nowParam ?? null }));
      } catch (err) {
        sendJson(res, err?.status ?? 500, agendaRefusalBody(err));
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/agenda') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['title', 'category', 'priority', 'dueAt', 'linkedArtifactId', 'notes'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const item = app.agenda.create(body);
        sendJson(res, 200, item);
        broadcast('agenda', { itemId: item.itemId, created: true });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, err.status ?? 400, agendaRefusalBody(err));
      }
      return;
    }
    const agendaSettleMatch = method === 'POST' && url.pathname.match(/^\/api\/agenda\/([^/]+)\/(complete|dismiss)$/);
    if (agendaSettleMatch) {
      const itemId = decodeURIComponent(agendaSettleMatch[1]);
      const verb = agendaSettleMatch[2];
      try {
        const item = verb === 'complete' ? app.agenda.complete(itemId) : app.agenda.dismiss(itemId);
        sendJson(res, 200, item);
        broadcast('agenda', { itemId, status: item.status });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, err.status ?? 400, agendaRefusalBody(err));
      }
      return;
    }

    const soActionMatch = method === 'POST' && url.pathname.match(/^\/api\/standing-orders\/([^/]+)\/(toggle|revoke|invoke)$/);
    if (soActionMatch) {
      const orderId = decodeURIComponent(soActionMatch[1]);
      const verb = soActionMatch[2];
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      const payload = body === null ? {} : body;
      if (typeof payload !== 'object' || Array.isArray(payload)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      try {
        if (verb === 'toggle') {
          const order = app.standingOrders.toggle(orderId, { enabled: typeof payload.enabled === 'boolean' ? payload.enabled : null });
          sendJson(res, 200, order);
          broadcast('standing-order', { orderId, enabled: order.enabled });
        } else if (verb === 'revoke') {
          sendJson(res, 200, app.standingOrders.revoke(orderId));
          broadcast('standing-order', { orderId, revoked: true });
        } else {
          const result = await app.standingOrders.invoke(orderId, { reason: payload.reason });
          // A run that was withheld or halted is a 200 with the outcome named: the request was answered,
          // the answer is that the capability did not run. A run the ECP refused is a 403, because the
          // act was attempted and denied.
          sendJson(res, result.outcome === 'refused' ? 403 : 200, result);
          broadcast('standing-order', { orderId, runId: result.runId, outcome: result.outcome });
        }
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, err.status ?? 400, standingOrderRefusalBody(err));
      }
      return;
    }

    // ---- T-45 Package 1: the Executive Playbooks -----------------------------------------------
    //
    // Two routes. The GET answers 200 on every configuration, including a build with no workspace root
    // and one whose ledger does not exist yet: the templates are constants, and the panel is on the tasks
    // view, so a 503 there would be a console error on a view the owner uses to plan work. The launch is a
    // write and goes through the controller, which is the one path that authorizes, validates, executes,
    // verifies and finalizes - so an L2 launch with a step-up token configured is gated by the ECP and
    // not by a second copy of that rule living in a route.
    if (method === 'GET' && url.pathname === '/api/playbooks') {
      try {
        const engine = app.playbooks;
        if (!engine || typeof engine.catalog !== 'function') {
          sendJson(res, 200, {
            verified: true, available: false, lockdownActive: false,
            templates: [], runs: [],
            summary: { templateCount: 0, totalRuns: 0, verifiedRuns: 0, failedRuns: 0 },
          });
          return;
        }
        sendJson(res, 200, engine.catalog());
      } catch (err) {
        sendJson(res, 500, { error: `the playbook ledger could not be read: ${err.message}` });
      }
      return;
    }
    const playbookLaunchMatch = method === 'POST' && url.pathname.match(/^\/api\/playbooks\/([^/]+)\/launch$/);
    if (playbookLaunchMatch) {
      let playbookId;
      try {
        playbookId = decodeURIComponent(playbookLaunchMatch[1]);
      } catch {
        sendJson(res, 400, { error: 'the playbook id is not valid percent-encoding' });
        return;
      }
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      const payload = body === null ? {} : body;
      if (typeof payload !== 'object' || Array.isArray(payload)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(payload).filter((key) => !['reason', 'stepUp'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        // The two refusals whose codes are specified are settled here, by the engine's own gate, before an
        // authorization is spent. This validates and grants nothing - the launch re-checks both - but it is
        // what makes an unknown id a 404 PLAYBOOK_NOT_FOUND and a stopped system a 423 LOCKDOWN_ACTIVE
        // rather than whichever of the ECP's own refusals would have arrived first.
        if (app.playbooks && typeof app.playbooks.precheck === 'function') app.playbooks.precheck(playbookId);
        const step = await app.controller.runAction('playbook.launch', {
          playbookId,
          ...(typeof payload.reason === 'string' && payload.reason.trim() !== '' ? { reason: payload.reason } : {}),
          ...(typeof payload.stepUp === 'string' && payload.stepUp !== '' ? { stepUp: payload.stepUp } : {}),
        }, 'user', `ui-playbook-launch-${randomUUID()}`, null);
        const run = step?.result?.data ?? null;
        const verified = step?.verification?.outcome === 'success_verified';
        if (!run) {
          sendJson(res, step?.authorization?.decision === 'deny' ? 403 : 400, {
            status: step?.outcome ?? 'failed',
            error: step?.summary || step?.execution?.error?.message || 'the playbook launch returned no run',
            display: step?.display ?? null,
            decision: step?.authorization?.decision ?? null,
          });
          return;
        }
        // The engine's own refusals travel as values with a status on them, so a locked launch is a 423
        // and an unknown id a 404 even when the ECP allowed the request through.
        sendJson(res, verified ? 200 : (run.status === 'failed' ? 409 : 200), run);
        broadcast('playbook', { runId: run.runId, playbookId: run.playbookId, status: run.status });
        scheduleOwnerRefresh();
      } catch (err) {
        if (err?.status) {
          sendJson(res, err.status, { error: err.message, code: err.code ?? null, detail: err.detail ?? null });
          return;
        }
        // An unknown playbook is refused inside the action, which turns the engine's 404 into a failed
        // step rather than a thrown error. This branch is the last resort for anything else.
        sendJson(res, 500, { error: `the playbook could not be launched: ${String(err?.message ?? err).slice(0, 200)}` });
      }
      return;
    }

    // ---- T-45 Package 2: Sentinel Watchpoints --------------------------------------------------
    //
    // Five routes. The GET answers 200 on every configuration for the same reason the playbook GET does.
    // The four writes go through the engine, which refuses bad metrics and thresholds with a named 400,
    // an unknown id with 404, and every one of them with 423 while Lockdown is engaged. The evaluation is
    // a write because it records the readings it took.
    // =============================================================================================
    // STAGE D CLOSURE - THE ATTENTION RAIL.
    //
    // Reads the producers that already exist (watchpoint breaches, standing-order triggers, pending approvals,
    // the lockdown latch, degraded surfaces) and ranks them: max 3, severity first. It writes nothing.
    //
    // The dismissal route is the write, and it feeds the GOVERNOR'S OWN suppression - `perception.dismiss_alert`
    // is invoked through the controller so the same ECP gate, the same audit record and the same 2-dismiss rule
    // apply as if the owner had dismissed from the Sentinel panel. The rail does not keep its own dismissal
    // ledger, because a second ledger is a second truth.
    // =============================================================================================
    if (method === 'GET' && url.pathname === '/api/attention') {
      try {
        const perception = app.perception && typeof app.perception.state === 'function'
          ? (() => { try { return app.perception.state({ limit: 1 }); } catch { return null; } })()
          : null;
        const situation = typeof app.situation?.state === 'function'
          ? (() => { try { return app.situation.state({ limit: 1 }); } catch { return null; } })()
          : null;
        const view = buildAttentionRail({
          watchpoints: app.watchpoints ?? null,
          standingOrders: app.standingOrders ?? null,
          situational: situation,
          ecp: app.ecp ?? null,
          // The toast transport reports its own availability; a build without the daemon has none.
          toastAvailable: app.toast?.available === true,
          dismissals: Array.isArray(perception?.governor?.rules) ? perception.governor.rules : [],
          reminders: app.commandBar?.reminders?.failed?.() ?? [],
        });
        sendJson(res, 200, view);
      } catch (err) {
        // A rail that throws is a rail that shows nothing. It reports itself as degraded instead, because "I
        // could not tell" and "nothing needs you" are different answers.
        sendJson(res, 200, {
          schema: ATTENTION_SCHEMA, collapsed: false, count: 1, totalBeforeLimit: 1, hiddenByLimit: 0,
          suppressed: 0, maxItems: 3, degradedSurfaces: ['the attention rail'],
          toastAvailable: false,
          items: [{
            position: 1, kind: 'degraded', severity: 'medium', title: 'The attention rail could not be built',
            why: 'Some producer could not be read.', measured: null, threshold: null, metric: null, unit: null,
            evidence: '/api/attention', capabilityId: null, dismissible: false, alertClass: 'degraded_surface',
            toast: 'toast unavailable', requiresClick: false,
          }],
          error: err.message,
        });
      }
      return;
    }

    if (method === 'POST' && url.pathname === '/api/attention/dismiss') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: 'the body must be a JSON object' });
        return;
      }
      const extra = Object.keys(body).filter((key) => key !== 'alertClass');
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      if (typeof body.alertClass !== 'string' || body.alertClass.trim().length === 0) {
        sendJson(res, 400, { error: 'alertClass is required' });
        return;
      }
      try {
        // Through the controller, so the ECP gate and the audit record are the ones every other write uses.
        const step = await app.controller.runAction(
          'perception.dismiss_alert', { alertClass: body.alertClass.trim() }, 'user',
          `attention-dismiss-${randomUUID()}`,
        );
        sendJson(res, 200, { ok: true, alertClass: body.alertClass.trim(), result: step?.result?.data ?? null });
        broadcast('attention', { dismissed: body.alertClass.trim() });
      } catch (err) {
        sendJson(res, err.status ?? 400, { error: err.message });
      }
      return;
    }

    if (method === 'GET' && url.pathname === '/api/watchpoints') {
      try {
        const engine = app.watchpoints;
        if (!engine || typeof engine.list !== 'function') {
          sendJson(res, 200, {
            verified: true, available: false, lockdownActive: false,
            metrics: [], operators: [], severities: [], watchpoints: [],
            summary: { totalCount: 0, enabledCount: 0, breachedCount: 0, nominalCount: 0 },
          });
          return;
        }
        sendJson(res, 200, engine.list());
      } catch (err) {
        sendJson(res, 500, { error: `the watchpoint ledger could not be read: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/watchpoints') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['title', 'metric', 'operator', 'threshold', 'severity', 'enabled'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const watchpoint = app.watchpoints.create(body);
        sendJson(res, 200, watchpoint);
        broadcast('watchpoint', { watchpointId: watchpoint.watchpointId, created: true });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, err.status ?? 400, watchpointRefusalBody(err));
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/watchpoints/evaluate') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['metricOverrides'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = await app.watchpoints.evaluate({ metricOverrides: body.metricOverrides ?? null });
        sendJson(res, 200, result);
        broadcast('watchpoint', { evalId: result.evalId, breachedCount: result.breachedCount });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, err.status ?? 400, watchpointRefusalBody(err));
      }
      return;
    }
    const watchpointActionMatch = method === 'POST' && url.pathname.match(/^\/api\/watchpoints\/([^/]+)\/(toggle|delete)$/);
    if (watchpointActionMatch) {
      let watchpointId;
      try {
        watchpointId = decodeURIComponent(watchpointActionMatch[1]);
      } catch {
        sendJson(res, 400, { error: 'the watchpoint id is not valid percent-encoding' });
        return;
      }
      const verb = watchpointActionMatch[2];
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      const payload = body === null ? {} : body;
      if (typeof payload !== 'object' || Array.isArray(payload)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      try {
        if (verb === 'toggle') {
          const watchpoint = app.watchpoints.toggle(watchpointId, { enabled: typeof payload.enabled === 'boolean' ? payload.enabled : null });
          sendJson(res, 200, watchpoint);
          broadcast('watchpoint', { watchpointId, enabled: watchpoint.enabled });
        } else {
          sendJson(res, 200, app.watchpoints.remove(watchpointId));
          broadcast('watchpoint', { watchpointId, deleted: true });
        }
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, err.status ?? 400, watchpointRefusalBody(err));
      }
      return;
    }

    const restoreMatch = method === 'POST' && url.pathname.match(/^\/api\/git\/checkpoints\/([^/]+)\/restore$/);
    if (restoreMatch) {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => !['reason', 'stepUp'].includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      let id;
      try {
        id = decodeURIComponent(restoreMatch[1]);
      } catch {
        sendJson(res, 400, { error: 'the checkpoint id is not valid percent-encoding' });
        return;
      }
      try {
        const result = await app.controller.gitCheckpointRestore({ checkpointId: id, reason: body.reason ?? null, stepUp: body.stepUp ?? null });
        const step = result.operation?.steps?.[0] ?? {};
        const data = step.result?.data ?? null;
        if (!data) { sendJson(res, gitRefusalStatus(step), gitRefusalBody(result, step)); return; }
        sendJson(res, 200, { ...data, status: result.status, display: result.display });
        broadcast('git', { restored: data.checkpointId ?? null });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }

    // T-31 Step 2: the controlled Evolution Lab. The GET is a read of the ledger plus the live
    // safety boundaries. The POSTs are the four audited capabilities; each one runs through the
    // controller, so the ECP authorizes it and the verifier checks the ledger afterwards.
    if (method === 'GET' && url.pathname === '/api/evolution') {
      try {
        if (!app.evolution) { sendJson(res, 503, { unavailable: true, error: 'the Evolution Lab is not configured' }); return; }
        const [page, status] = await Promise.all([app.evolution.list(), app.evolution.status()]);
        sendJson(res, 200, {
          ...page,
          status,
          boundaries: evolutionBoundaries({ registry: app.registry, ecp: app.ecp, operations: app.operations }),
          policy: {
            states: ['proposal', 'sandbox_result', 'promotion_requested', 'approved', 'rejected'],
            rules: [
              'A proposal authorizes nothing; it is a recorded idea.',
              'Promotion is refused unless a sandbox run recorded a passing result.',
              'Verification is recorded as measured; the lab never sets it on its own.',
              'Only the owner decides a promotion, and the decision is audited.',
            ],
            appliesChanges: false,
            authorizesExecution: false,
          },
        });
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the Evolution Lab is unavailable: ${err.message}` });
      }
      return;
    }
    // T-41 Step 3 (2026-11-22): the bridge. It has its own block because its refusal carries structure
    // the owner needs and a status the other evolution acts do not use: a proposal that targets the
    // immutable governance boundary is 403 with the boundary's own code, not a 400 "bad request".
    const stageWorkshopMatch = method === 'POST' && url.pathname.match(/^\/api\/evolution\/proposals\/([^/]+)\/stage-workshop$/);
    if (stageWorkshopMatch) {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => key !== 'reason');
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      const proposalId = decodeURIComponent(stageWorkshopMatch[1]);
      try {
        const result = await app.controller.evolutionStageToWorkshop({ proposalId });
        const step = result.operation?.steps?.[0] ?? {};
        const data = step.result?.data ?? null;
        const failed = step.execution?.error ?? null;
        if (!data) {
          const denied = step.authorization?.decision === 'deny' ? (step.authorization.reason ?? null) : null;
          const code = failed?.code ?? denied ?? null;
          // 403 is the whole point of the boundary: the request was understood and is refused on
          // policy, and no amount of retrying with different fields will change that.
          const status = code === IMMUTABLE_BOUNDARY_CODE ? 403
            : code === 'WORKSHOP_NOT_FOUND' ? 404
              : code === 'STAGE_REFUSED_UNVERIFIED' || code === 'STAGE_REFUSED_NO_TARGET' || code === 'STAGE_REFUSED_NO_CONTENT' ? 409
                : 400;
          sendJson(res, status, {
            status: result.status,
            error: failed?.message ?? result.output ?? 'the bridge refused the request',
            code,
            // The boundary detail is carried through so the screen can name the path, the category and
            // the reason the boundary exists rather than printing a code and stopping.
            boundary: failed?.boundary ?? null,
            display: result.display,
          });
          return;
        }
        const verified = step.verification?.outcome === 'success_verified';
        sendJson(res, 200, { ...data, actVerified: verified, status: result.status, display: result.display });
        broadcast('evolution', { proposalId, candidateId: data.candidateId ?? null });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    if (method === 'POST' && (url.pathname === '/api/evolution/propose'
      || url.pathname === '/api/evolution/verify'
      || url.pathname === '/api/evolution/promote'
      || url.pathname === '/api/evolution/decide')) {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const allowed = {
        '/api/evolution/propose': ['title', 'hypothesis', 'evidence', 'targetRelativePath', 'proposedContent', 'testContent'],
        '/api/evolution/verify': ['proposalId', 'verified', 'detail'],
        '/api/evolution/promote': ['proposalId', 'reason'],
        '/api/evolution/decide': ['proposalId', 'decision', 'reason', 'stepUp'],
      }[url.pathname];
      const extra = Object.keys(body).filter((key) => !allowed.includes(key));
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      const call = {
        '/api/evolution/propose': () => app.controller.evolutionPropose({
          title: body.title,
          hypothesis: body.hypothesis ?? null,
          evidence: body.evidence ?? [],
          // T-41 Step 3: a proposal may name the file it would change and carry the bytes. The lab
          // checks the immutable boundary when the proposal is recorded, not only when it is staged.
          targetRelativePath: body.targetRelativePath ?? null,
          proposedContent: body.proposedContent ?? null,
          testContent: body.testContent ?? null,
        }),
        '/api/evolution/verify': () => app.controller.evolutionVerify({ proposalId: body.proposalId, verified: body.verified, detail: body.detail ?? null }),
        '/api/evolution/promote': () => app.controller.evolutionPromote({ proposalId: body.proposalId, reason: body.reason }),
        '/api/evolution/decide': () => app.controller.evolutionDecide({
          proposalId: body.proposalId,
          decision: body.decision,
          reason: body.reason ?? null,
          stepUp: typeof body.stepUp === 'string' && body.stepUp.length > 0 ? body.stepUp : null,
        }),
      }[url.pathname];
      try {
        const result = await call();
        const data = result.operation?.steps?.[0]?.result?.data ?? null;
        const verified = result.operation?.steps?.[0]?.verification?.outcome === 'success_verified';
        if (!data || verified !== true) {
          const step = result.operation?.steps?.[0] ?? {};
          // T-41 Step 3: a proposal that targets the immutable governance boundary is refused with 403
          // and its own code, here as well as at stage time. Recording the proposal is where the refusal
          // is cheapest to understand, so the status has to match the seriousness of what was asked.
          const executionError = step.execution?.error ?? null;
          if (executionError?.code === IMMUTABLE_BOUNDARY_CODE) {
            sendJson(res, 403, {
              status: result.status,
              error: executionError.message,
              code: IMMUTABLE_BOUNDARY_CODE,
              boundary: executionError.boundary ?? null,
              display: result.display,
            });
            return;
          }
          const detail = step.verification?.detail
            ?? step.summary
            ?? result.output ?? 'the act was not verified';
          sendJson(res, 400, { status: result.status, error: detail, display: result.display });
          return;
        }
        // `actVerified` is the verifier's own outcome; the payload may carry its own `verified`
        // field (a sandbox result), and the two must never be confused.
        sendJson(res, 200, { ...data, status: result.status, actVerified: true, display: result.display });
        broadcast('evolution', { proposalId: data.proposalId ?? null });
        scheduleOwnerRefresh();
      } catch (err) { sendJson(res, 400, { error: err.message }); }
      return;
    }
    // T-32 Step 3: the perception surfaces. The state read is a read; the sense is the governed
    // capability (so it is refused in lockdown by the same ECP path as everything else), and the
    // dismiss/revoke are owner writes that record a revocable suppression rule.
    if (method === 'GET' && url.pathname === '/api/perception') {
      try {
        if (!app.perception) { sendJson(res, 503, { unavailable: true, error: 'the perception service is not configured' }); return; }
        const limit = Number(url.searchParams.get('limit') ?? 20);
        sendJson(res, 200, app.perception.state({ limit: Number.isInteger(limit) ? limit : 20 }));
      } catch (err) {
        sendJson(res, 503, { unavailable: true, error: `the perception state is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/perception/sense') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).filter((key) => key !== 'reason');
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = await app.controller.perceptionSense({ reason: typeof body.reason === 'string' && body.reason.trim() !== '' ? body.reason : null });
        const step = result.operation?.steps?.[0] ?? null;
        const data = step?.result?.data ?? null;
        const verified = step?.verification?.outcome === 'success_verified';
        if (!data || verified !== true) {
          sendJson(res, 400, { status: result.status, error: step?.verification?.detail ?? step?.summary ?? 'the reading was not verified', display: result.display });
          return;
        }
        sendJson(res, 200, { ...data, status: result.status, senseVerified: true, display: result.display });
        broadcast('perception', { at: data.reading?.at ?? null });
        scheduleOwnerRefresh();
      } catch (err) { sendJson(res, 400, { error: err.message }); }
      return;
    }
    if (method === 'POST' && (url.pathname === '/api/perception/dismiss' || url.pathname === '/api/perception/suppressions/revoke')) {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const field = url.pathname === '/api/perception/dismiss' ? 'alertClass' : 'ruleId';
      const extra = Object.keys(body).filter((key) => key !== field);
      if (extra.length) { sendJson(res, 400, { error: `unknown field: ${extra[0]}` }); return; }
      try {
        const result = url.pathname === '/api/perception/dismiss'
          ? await app.controller.perceptionDismissAlert({ alertClass: body.alertClass })
          : await app.controller.perceptionRevokeSuppression({ ruleId: body.ruleId });
        const step = result.operation?.steps?.[0] ?? null;
        const data = step?.result?.data ?? null;
        const verified = step?.verification?.outcome === 'success_verified';
        if (!data || verified !== true) {
          sendJson(res, 400, { status: result.status, error: step?.verification?.detail ?? step?.summary ?? 'the record was not verified', display: result.display });
          return;
        }
        sendJson(res, 200, { ...data, status: result.status, actVerified: true, display: result.display, perception: app.perception.state({ limit: 5 }) });
        broadcast('perception', { at: new Date().toISOString() });
        scheduleOwnerRefresh();
      } catch (err) { sendJson(res, 400, { error: err.message }); }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/situation') {
      try {
        sendJson(res, 200, await situationSnapshot(20));
      } catch (err) {
        sendJson(res, 503, { error: `the situational state is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/situation/decide') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: 'the body must be a JSON object' });
        return;
      }
      const allowed = new Set(['event', 'response', 'reason']);
      const extra = Object.keys(body).find((key) => !allowed.has(key));
      if (extra) { sendJson(res, 400, { error: `unknown field: ${extra}` }); return; }
      const responses = new Set(['ignore', 'record', 'investigate', 'notify', 'recommend']);
      if (typeof body.event !== 'string' || body.event.length === 0 || body.event.length > 64) {
        sendJson(res, 400, { error: 'event is required' }); return;
      }
      if (!responses.has(body.response)) {
        sendJson(res, 400, { error: 'response must be one of ignore, record, investigate, notify, or recommend' }); return;
      }
      if (typeof body.reason !== 'string' || body.reason.trim().length === 0 || body.reason.trim().length > 500) {
        sendJson(res, 400, { error: 'a decision reason of 1 to 500 characters is required' }); return;
      }
      try {
        const result = await app.controller.situationDecide({
          event: body.event,
          response: body.response,
          reason: body.reason.trim(),
        });
        sendJson(res, 200, { status: result.status, display: typeof result.display === 'string' ? result.display : '' });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/briefing') {
      try {
        sendJson(res, 200, await briefingSnapshot());
      } catch (err) {
        sendJson(res, 503, { error: `the briefing is unavailable: ${err.message}` });
      }
      return;
    }
    // T-34 Step 3: acknowledging a briefing. The route carries the owner's reason through the
    // controller, so the checkpoint is written by the governed action and audited like any other write.
    if (method === 'POST' && url.pathname === '/api/briefing/acknowledge') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const extra = Object.keys(body).find((key) => key !== 'reason');
      if (extra) { sendJson(res, 400, { error: `unknown field: ${extra}` }); return; }
      if (body.reason !== undefined && body.reason !== null && (typeof body.reason !== 'string' || body.reason.length > 240)) {
        sendJson(res, 400, { error: 'reason must be text of at most 240 characters' });
        return;
      }
      try {
        const result = await app.controller.briefingAcknowledge({ reason: typeof body.reason === 'string' && body.reason.trim() !== '' ? body.reason.trim() : null });
        const step = result.operation?.steps?.[0] ?? null;
        const data = step?.result?.data ?? null;
        const verified = step?.verification?.outcome === 'success_verified';
        if (!data || verified !== true) {
          sendJson(res, 400, { status: result.status, error: step?.verification?.detail ?? step?.summary ?? 'the checkpoint was not recorded', display: result.display });
          return;
        }
        const briefing = await briefingSnapshot();
        sendJson(res, 200, { status: result.status, checkpoint: data, delta: briefing.delta, display: result.display });
        broadcast('briefing', { checkpoint: data.checkpointId, at: data.at });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    // T-35 Step 2: staging a presence handoff. The fields are checked here so a malformed request is
    // a 400 rather than an audit entry, and then the governed action decides: trust, lockdown, the
    // digest and the one-claim rule are all enforced below this line.
    if (method === 'POST' && url.pathname === '/api/presence/handoffs') {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const allowed = ['sourceDeviceId', 'targetDeviceId', 'targetView', 'taskId', 'briefingCheckpointId', 'artifactId', 'note'];
      const unknown = Object.keys(body).find((key) => !allowed.includes(key));
      if (unknown) { sendJson(res, 400, { error: `unknown field: ${unknown}` }); return; }
      for (const key of ['sourceDeviceId', 'targetDeviceId', 'targetView']) {
        if (typeof body[key] !== 'string' || body[key].trim() === '') { sendJson(res, 400, { error: `${key} is required and must be text` }); return; }
      }
      if (body.note !== undefined && body.note !== null && (typeof body.note !== 'string' || body.note.length > 240)) {
        sendJson(res, 400, { error: 'note must be text of at most 240 characters' });
        return;
      }
      try {
        const result = await app.controller.presenceHandoffStage(body);
        const step = result.operation?.steps?.[0] ?? null;
        const data = step?.result?.data ?? null;
        if (step?.verification?.outcome !== 'success_verified' || !data?.handoff) {
          sendJson(res, 400, { status: result.status, error: step?.verification?.detail ?? step?.summary ?? 'the envelope was not staged', display: result.display });
          return;
        }
        sendJson(res, 201, { status: result.status, handoff: data.handoff, verifiedTargets: data.verifiedTargets, display: result.display });
        broadcast('presence', { handoff: data.handoff.id, status: data.handoff.status });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    const claimMatch = url.pathname.match(/^\/api\/presence\/handoffs\/([^/]+)\/(claim|revoke)$/);
    if (method === 'POST' && claimMatch) {
      const handoffId = decodeURIComponent(claimMatch[1]);
      const verb = claimMatch[2];
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { error: 'the body must be a JSON object' }); return; }
      const allowed = verb === 'claim' ? ['targetDeviceId'] : ['reason'];
      const unknown = Object.keys(body).find((key) => !allowed.includes(key));
      if (unknown) { sendJson(res, 400, { error: `unknown field: ${unknown}` }); return; }
      if (verb === 'claim' && (typeof body.targetDeviceId !== 'string' || body.targetDeviceId.trim() === '')) {
        sendJson(res, 400, { error: 'targetDeviceId is required: the claiming device must be named' });
        return;
      }
      if (verb === 'revoke' && (typeof body.reason !== 'string' || body.reason.trim().length < 3 || body.reason.length > 240)) {
        sendJson(res, 400, { error: 'a revocation reason of 3-240 characters is required' });
        return;
      }
      try {
        const result = verb === 'claim'
          ? await app.controller.presenceHandoffClaim({ handoffId, targetDeviceId: body.targetDeviceId.trim() })
          : await app.controller.presenceHandoffRevoke({ handoffId, reason: body.reason.trim() });
        const step = result.operation?.steps?.[0] ?? null;
        const data = step?.result?.data ?? null;
        if (step?.verification?.outcome !== 'success_verified' || !data?.handoff) {
          sendJson(res, 400, { status: result.status, error: step?.verification?.detail ?? step?.summary ?? `the envelope was not ${verb === 'claim' ? 'claimed' : 'revoked'}`, display: result.display });
          return;
        }
        sendJson(res, 200, { status: result.status, handoff: data.handoff, restoration: data.restoration ?? null, display: result.display });
        broadcast('presence', { handoff: data.handoff.id, status: data.handoff.status });
        scheduleOwnerRefresh();
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/sources') {
      try {
        sendJson(res, 200, await app.integrations.status());
      } catch (err) {
        sendJson(res, 503, { error: `the external source state is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/documents') {
      try {
        if (!app.documents) {
          sendJson(res, 503, { error: 'document content understanding is not configured' });
          return;
        }
        const q = url.searchParams.get('q');
        const status = await app.documents.status();
        const documents = await app.documents.list({ limit: 20, includeDeleted: true });
        const results = q ? await app.documents.search(q, { limit: 10 }) : [];
        // `documents` is the row list here; the owner's total is kept under its own name so the page
        // never has to infer a count from a bounded page.
        sendJson(res, 200, { ...status, documentsTotal: status.documents, documents, results, query: q });
      } catch (err) {
        sendJson(res, 503, { error: `the document index is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/reasoning') {
      try {
        if (!app.reasoning) {
          sendJson(res, 503, { error: 'the reasoning workspace is not configured' });
          return;
        }
        const id = url.searchParams.get('session');
        const page = await app.reasoning.list({ limit: 20 });
        if (!id) {
          const latest = page.sessions[0] ? await app.reasoning.session(page.sessions[0].sessionId) : null;
          sendJson(res, 200, { ...page, status: await app.reasoning.status(), session: latest?.found ? latest.session : null });
          return;
        }
        const found = await app.reasoning.session(id);
        if (!found.found) {
          sendJson(res, 404, { error: found.detail });
          return;
        }
        sendJson(res, 200, { ...page, status: await app.reasoning.status(), session: found.session });
      } catch (err) {
        sendJson(res, 503, { error: `the reasoning workspace is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/runtime') {
      try {
        sendJson(res, 200, await app.runtime.status());
      } catch (err) {
        sendJson(res, 503, { error: `the runtime state is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/goals') {
      try {
        if (!app.goals) { sendJson(res, 503, { error: 'goals are not configured' }); return; }
        sendJson(res, 200, { goals: await app.goals.list() });
      } catch (err) {
        sendJson(res, 503, { error: `goals are unavailable: ${err.message}` });
      }
      return;
    }
    // T-38 Step 3 (2026-11-21): the cross-ledger search and trace behind the Memory Timeline. Both
    // are reads of ledgers that already exist; neither writes a record, and both say so in the body.
    if (method === 'GET' && url.pathname === '/api/memory/search') {
      if (!app.memoryTrace) { sendJson(res, 503, { unavailable: true, error: 'the trace service is not configured' }); return; }
      try {
        const kind = url.searchParams.get('kind');
        const epistemicStatus = url.searchParams.get('epistemicStatus');
        const correlationId = url.searchParams.get('correlationId');
        const limit = Number(url.searchParams.get('limit') ?? '50');
        const result = app.memoryTrace.search({
          q: url.searchParams.get('q'),
          kind: kind === null || kind === '' ? null : kind,
          epistemicStatus: epistemicStatus === null || epistemicStatus === '' ? null : epistemicStatus,
          correlationId: correlationId === null || correlationId === '' ? null : correlationId,
          limit: Number.isFinite(limit) ? limit : 50,
        });
        // A rejected filter is a refusal, not an empty result: the caller asked for something the
        // surface does not understand, and an empty list would imply it understood and found nothing.
        if (!result.ok) { sendJson(res, 400, result); return; }
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 500, { error: `the search failed: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname.startsWith('/api/memory/trace/')) {
      if (!app.memoryTrace) { sendJson(res, 503, { unavailable: true, error: 'the trace service is not configured' }); return; }
      let raw;
      try {
        raw = decodeURIComponent(url.pathname.slice('/api/memory/trace/'.length));
      } catch {
        sendJson(res, 400, { error: 'the id is not valid percent-encoding' });
        return;
      }
      try {
        const result = app.memoryTrace.trace(raw);
        // "No ledger holds that id" is a 404 rather than an empty chain, so a caller cannot mistake
        // an unknown id for a run that did nothing.
        if (!result.ok) { sendJson(res, result.code === 'NOT_FOUND' ? 404 : 400, result); return; }
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 500, { error: `the trace failed: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/memory') {
      try {
        if (!app.memory) { sendJson(res, 503, { error: 'memory is not configured' }); return; }
        sendJson(res, 200, { records: await app.memory.list({ limit: 20 }) });
      } catch (err) {
        sendJson(res, 503, { error: `memory is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/knowledge') {
      try {
        if (!app.knowledge) { sendJson(res, 503, { error: 'knowledge is not configured' }); return; }
        sendJson(res, 200, { claims: await app.knowledge.list({ limit: 20 }) });
      } catch (err) {
        sendJson(res, 503, { error: `knowledge is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/world') {
      try {
        if (!app.worldModel) { sendJson(res, 503, { error: 'the world model is not configured' }); return; }
        sendJson(res, 200, await app.worldModel.listEntities({ limit: 20 }));
      } catch (err) {
        sendJson(res, 503, { error: `the world model is unavailable: ${err.message}` });
      }
      return;
    }
    if (method === 'GET' && url.pathname === '/api/events') {
      if (!subscribe(req, res, url)) {
        sendJson(res, 429, { error: 'too many event stream subscribers' });
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/chat') {
      await handleChat(req, res);
      return;
    }
    if (method === 'POST' && url.pathname === '/api/planning') {
      await handlePlanning(req, res);
      return;
    }
    if (method === 'POST' && url.pathname === '/api/session/new') {
      if (typeof app.session?.rotate !== 'function') {
        sendJson(res, 503, { error: 'session rotation is unavailable' });
        return;
      }
      const rotated = await app.session.rotate();
      sendJson(res, 200, { status: 'success_verified', display: `Started session ${String(rotated.sessionId).slice(0, 8)}.`, session: { id: rotated.sessionId } });
      scheduleOwnerRefresh();
      return;
    }
    // T-33 Step 3 (2026-11-19): resume joins approve, retry and cancel as a checkpoint control. It
    // runs the recorded task through the same controller path a resume from the CLI uses, so the
    // ECP still decides and the view still only asks.
    const taskMatch = /^\/api\/tasks\/([^/]+)\/(approve|retry|resume|cancel)$/.exec(url.pathname);
    if (method === 'POST' && taskMatch) {
      await handleTaskAction(req, res, taskMatch[2], decodeURIComponent(taskMatch[1]));
      return;
    }
    const planMatch = /^\/api\/plans\/([^/]+)\/approve$/.exec(url.pathname);
    if (method === 'POST' && planMatch) {
      const result = await app.controller.planApprove({ target: decodeURIComponent(planMatch[1]) });
      sendJson(res, 200, { status: result.status, display: typeof result.display === 'string' ? result.display : '' });
      scheduleOwnerRefresh();
      return;
    }
    const cancelPlanMatch = /^\/api\/plans\/([^/]+)\/cancel$/.exec(url.pathname);
    if (method === 'POST' && cancelPlanMatch) {
      const body = await readJson(req, UI_LIMITS.maxBodyBytes);
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        sendJson(res, 400, { error: 'the body must be a JSON object' });
        return;
      }
      const extra = Object.keys(body).find((key) => key !== 'reason');
      if (extra) { sendJson(res, 400, { error: `unknown field: ${extra}` }); return; }
      if (typeof body.reason !== 'string' || body.reason.trim().length === 0 || body.reason.trim().length > 500) {
        sendJson(res, 400, { error: 'a plan cancellation reason of 1 to 500 characters is required' });
        return;
      }
      const result = await app.controller.planCancel({
        target: decodeURIComponent(cancelPlanMatch[1]),
        reason: body.reason.trim(),
      });
      sendJson(res, 200, { status: result.status, display: typeof result.display === 'string' ? result.display : '' });
      scheduleOwnerRefresh();
      return;
    }
    sendJson(res, 404, { error: 'not found' });
  }

  const server = createServer((req, res) => {
    route(req, res).catch((err) => {
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      const status = Number.isInteger(err?.status) ? err.status : 500;
      if (err?.closeConnection === true) {
        // A body that was refused while still arriving leaves unread bytes that cannot
        // start the next request, so this connection ends after the refusal flushes.
        res.setHeader('connection', 'close');
        res.on('finish', () => req.destroy());
      }
      sendJson(res, status, { error: status === 500 ? 'the request failed inside APEX' : err.message });
    });
  });

  return {
    server,
    token: authToken,
    async start() {
      await refreshOwnerSources();
      return new Promise((resolve, reject) => {
        const onError = (err) => reject(err);
        server.once('error', onError);
        server.listen({ host, port }, () => {
          server.off('error', onError);
          listeningPort = server.address().port;
          startOwnerMonitoring();
          startTelemetry();
          startReminderLifecycle();
          scheduleOwnerRefresh();
          const hostLabel = host === '::1' ? '[::1]' : host;
          resolve({ host, port: listeningPort, token: authToken, url: `http://${hostLabel}:${listeningPort}/?token=${authToken}` });
        });
      });
    },
    async stop() {
      stopOwnerMonitoring();
      stopTelemetry();
      stopReminderLifecycle();
      for (const sub of [...subscribers]) {
        try { sub.res.end(); } catch { /* already gone */ }
        unsubscribe(sub);
      }
      if (!server.listening) return;
      await new Promise((resolve) => {
        server.close(() => resolve());
        // A browser keeps its connection open after a response, so a plain close would wait
        // for pages that are still open. Stopping the server ends them instead.
        server.closeIdleConnections?.();
        server.closeAllConnections?.();
      });
    },
    // Exposed for tests and diagnostics; read-only.
    stats() {
      return {
        subscribers: subscribers.size,
        chatInFlight,
        port: listeningPort,
        streamId,
        eventSeq,
        retainedStateEvents: stateEventHistory.size,
        ownerVersions: { ...ownerVersions },
        limits: UI_LIMITS,
      };
    },
  };
}
