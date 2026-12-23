// DESK-1: the /desk front end. A PROVISIONAL new route, not the default.
//
// WHAT THIS IS. `/desk` is a second front end served beside the existing deck ('/') and the Stage A scene
// ('/scene'). It is built to the DESK-0 mockup's composition - a central Core, a one-sentence caption, a thin
// command line, a right-side chat dock and up to three attention items - but it is NOT the mockup: the mockup's
// numbers are all labelled placeholders, whereas everything /desk shows is read from the real engine.
//
// WHAT THIS IS NOT.
//   - It is not the default route. '/' is untouched. Cutover is a separate, gated decision.
//   - It is not a reskin of the deck or of /scene. It shares the ENGINE (the command router, the ECP, the
//     attention rail) and no view code.
//   - It is not a new authorization surface. The UI is a READER of ECP state. A UI token authenticates the
//     BROWSER to this server; it is not owner identity and it authorizes nothing the engine would not do anyway.
//   - It carries no inference and no audio. ADR-INFERENCE and ADR-VOICE are PROPOSED and unaccepted; `/desk`
//     uses only the existing deterministic command/understanding path, exactly as the deck's command line does.
//
// THE VISUAL DESIGN IS NOT LOCKED. The owner has not reviewed the mockup; DESK-1 proceeds on a narrow waiver
// that covers STARTING this work only, and explicitly does not waive the human visual review required before
// any cutover or merge. Nothing here should be read as visual acceptance.
//
// CSP. The page is served under `script-src 'self'; style-src 'self'` with no 'unsafe-inline'. That means:
//   - no inline <script>, no `on*=` handler attributes, no `style=` attributes;
//   - no CSSOM writes (`.style.x = ...`, `.style.setProperty`, `.style.cssText`), because those serialise into
//     the element's style attribute and produce a real style-src-attr violation in a real browser;
//   - state that needs to change the look is carried on `data-*` attributes and styled by the stylesheet.
// All three restrictions are asserted by tests/desk-1.test.js against the served bytes.

export const DESK_SCHEMA = 'apex.desk/1';

// The nine states the Core may show, in the order the mockup used. They are STYLE HOOKS: the word rendered in
// the Core is derived from the seven documented scene state words, and the desk does not invent a state the
// engine cannot report.
export const DESK_STATES = Object.freeze([
  'IDLE', 'THINKING', 'EXECUTING', 'AWAITINGAPPROVAL', 'DEGRADED',
  'LOCKDOWN', 'INITIALIZING', 'LISTENING', 'PREVIEW',
]);

// The three chat-dock visibility states, as data attributes.
export const DOCK_STATES = Object.freeze(['open', 'closed']);

/**
 * How a chat turn is labelled.
 *
 * The charter requires the chat to distinguish observed, inferred, assumed and asserted information. A receipt
 * from the command router is OBSERVED when the engine verified an outcome and ASSERTED when it did not: the
 * router's own `authorizesExecution: false` on every receipt is the reason a routed line can never be called
 * "confirmed" on the strength of having been routed.
 *
 * `verified` is the ONLY thing that may produce a completed reading. A receipt whose `verified` is false is
 * reported as unverified, never as complete - "acknowledgement is not completion".
 */
export const EPISTEMIC = Object.freeze({
  OBSERVED: 'observed',
  ASSERTED: 'asserted',
  INFERRED: 'inferred',
  ASSUMED: 'assumed',
  UNAVAILABLE: 'unavailable',
});

/** Map one command-router receipt to the epistemic class the chat must display. */
export function classifyReceipt(receipt) {
  if (receipt === null || typeof receipt !== 'object') return EPISTEMIC.UNAVAILABLE;
  // A clarification is the engine telling the owner it did not understand. That is an OBSERVED fact about the
  // engine, and nothing was executed.
  if (receipt.routeKind === 'clarify') return EPISTEMIC.OBSERVED;
  if (receipt.verified === true) return EPISTEMIC.OBSERVED;
  // Routed but not verified: the engine acted and could not confirm the result. Asserted, not observed.
  return EPISTEMIC.ASSERTED;
}

/**
 * The label shown beside a receipt in the chat.
 *
 * WHY THIS IS A FUNCTION AND NOT A STRING IN THE CLIENT. The rule "never display complete before verified: true"
 * is a rule about the product, so it belongs somewhere a test can call it with every combination, rather than
 * inline in a template where the only way to test it is to drive a browser.
 */
export function receiptLabel(receipt) {
  const epistemic = classifyReceipt(receipt);
  if (epistemic === EPISTEMIC.UNAVAILABLE) return { text: 'unavailable', epistemic, complete: false };
  if (receipt.routeKind === 'clarify') return { text: 'needs your answer', epistemic, complete: false };
  // T-51: a model-derived intent is labelled inferred, always. It may also be verified (the read ran
  // and checked out), but the label keeps the "how do we know this" answer honest either way.
  if (receipt.routeKind === 'inferred') {
    return receipt.verified === true
      ? { text: 'inferred — verified', epistemic: EPISTEMIC.INFERRED, complete: true }
      : { text: 'inferred — not verified', epistemic: EPISTEMIC.INFERRED, complete: false };
  }
  if (receipt.verified === true) return { text: 'observed — verified', epistemic, complete: true };
  // Routed, not verified. The word "complete" must not appear.
  return { text: 'asserted — not verified', epistemic, complete: false };
}

/**
 * Read the lockdown latch for display, failing CLOSED.
 *
 * THE RULE. An unreadable latch is Degraded/Unknown, never "unlocked". A UI that renders a failed read as
 * "not locked down" has turned an outage into a green light, which is the single most dangerous thing a safety
 * surface can do. `killSwitchStatus()` on this build returns `{ active: false, policyUnavailable: true }` when
 * the ECP is absent - that is an unreadable latch wearing a false value, and it is caught here.
 */
export function readLatch(killSwitch) {
  if (killSwitch === null || typeof killSwitch !== 'object') {
    return { state: 'unknown', latched: null, label: 'Latch unavailable', failClosed: true };
  }
  if (killSwitch.policyUnavailable === true) {
    return { state: 'unknown', latched: null, label: 'Latch unavailable', failClosed: true };
  }
  if (killSwitch.unavailable) {
    return { state: 'unknown', latched: null, label: 'Latch unavailable', failClosed: true };
  }
  if (killSwitch.active === true) return { state: 'latched', latched: true, label: 'Lockdown latched', failClosed: false };
  if (killSwitch.active === false) return { state: 'clear', latched: false, label: 'Latch clear', failClosed: false };
  // `active` present but neither boolean: not a reading.
  return { state: 'unknown', latched: null, label: 'Latch unavailable', failClosed: true };
}

/**
 * The Core's centre word, derived from real engine state.
 *
 * ┌─────────────────────────────────────────────────────────────────────────────────────────────────────┐
 * │ THE ORDER IS THE SAFETY PROPERTY, NOT A PREFERENCE.                                                 │
 * │ A latched lockdown outranks everything: if the machine is refusing every action, the Core must say   │
 * │ so and must not be showing "working". An unknown latch outranks even a clear one, because the desk    │
 * │ does not render a guess as a fact. Only when the latch is genuinely clear does operational state     │
 * │ get a say.                                                                                          │
 * └─────────────────────────────────────────────────────────────────────────────────────────────────────┘
 */
export function coreState({ latch = null, pending = 0, pendingUnknown = false, degraded = null,
  working = null, workingUnknown = false } = {}) {
  const lock = readLatch(latch);
  if (lock.state === 'latched') return { state: 'LOCKDOWN', word: 'LOCKDOWN', reason: 'Lockdown is latched' };
  if (lock.state === 'unknown') {
    return { state: 'DEGRADED', word: 'LATCH UNKNOWN', reason: lock.label };
  }
  if (degraded) return { state: 'DEGRADED', word: 'DEGRADED', reason: String(degraded) };
  // AN UNREADABLE PENDING COUNT IS NOT ZERO PENDING. If the situational service could not be read, the Core
  // must not claim "nothing needs you" - it says the reading is incomplete, because that is what is true.
  if (pendingUnknown) {
    return { state: 'DEGRADED', word: 'PENDING UNKNOWN', reason: 'pending decisions could not be read' };
  }
  if (Number(pending) > 0) {
    const n = Number(pending);
    return { state: 'AWAITINGAPPROVAL', word: 'AWAITING YOU', reason: `${n} decision${n === 1 ? '' : 's'} waiting` };
  }
  // WORKING only ever reflects a real running task. `working === null` means the task store could not be
  // read, and an unknown execution state is NOT reported as idle either.
  if (working === true) return { state: 'THINKING', word: 'WORKING', reason: 'a task is running' };
  // DEGRADED, not a tenth state: the declared set is closed at nine and an unreadable execution state is
  // exactly what DEGRADED means. Adding a state here would have made the set a suggestion.
  if (workingUnknown) return { state: 'DEGRADED', word: 'EXECUTION UNKNOWN', reason: 'the task store could not be read' };
  return { state: 'IDLE', word: 'IDLE', reason: 'nothing needs you' };
}

/**
 * The caption under the Core: exactly one sentence, and never a claim of completion.
 *
 * The mockup showed sample captions per persona. Those were placeholders. These are derived from the same state
 * the Core shows, so the caption and the Core cannot disagree - a caption that says "all clear" beneath a Core
 * that says LOCKDOWN is the sort of contradiction a glance is supposed to catch.
 */
export function caption({ latch = null, pending = 0, pendingUnknown = false, degraded = null,
  working = null, workingUnknown = false, last = null } = {}) {
  const lock = readLatch(latch);
  if (lock.state === 'latched') return 'Every action is refused until you release the lockdown yourself.';
  if (lock.state === 'unknown') return 'The latch could not be read, so nothing here should be trusted as clear.';
  if (pendingUnknown) return 'Pending decisions could not be read, so this is not a claim that nothing needs you.';
  if (degraded) return 'A subsystem is not answering; this reading is incomplete.';
  if (Number(pending) > 0) {
    const n = Number(pending);
    return n === 1
      ? 'One change is waiting for your decision.'
      : `${n} changes are waiting for your decision.`;
  }
  if (working === true) return 'A task is running. Nothing is changed until a step reports back.';
  if (workingUnknown) return 'The task store could not be read, so whether anything is executing is unknown.';
  if (last && typeof last === 'string' && last.length > 0) return last;
  return 'Nothing needs you right now.';
}

export const DESK_PROGRESS_BLOCKS = 20;

// Static geometry only; the browser marks blocks from the server's task-store progress reading.
function deskProgressBlocksSvg() {
  const blocks = [];
  const radius = 42;
  const gapDeg = 3;
  const span = 360 / DESK_PROGRESS_BLOCKS - gapDeg;
  for (let index = 0; index < DESK_PROGRESS_BLOCKS; index += 1) {
    const start = -90 + (index * 360) / DESK_PROGRESS_BLOCKS;
    const end = start + span;
    const point = (degrees) => {
      const radians = (degrees * Math.PI) / 180;
      return [50 + Math.cos(radians) * radius, 50 + Math.sin(radians) * radius];
    };
    const [x1, y1] = point(start);
    const [x2, y2] = point(end);
    blocks.push(`<path class="task-progress-block" data-block="${index}" data-on="false" d="M${x1.toFixed(3)} ${y1.toFixed(3)} A${radius} ${radius} 0 0 1 ${x2.toFixed(3)} ${y2.toFixed(3)}"/>`);
  }
  return blocks.join('\n        ');
}

// The page itself. No inline script, no inline style, no on* handlers, and a single external stylesheet and
// client - the same discipline as the deck and the scene, under the same CSP.
export const DESK_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>APEX — Desk</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/desk.css">
</head>
<body class="desk-body">
<div class="desk" id="desk" data-state="INITIALIZING" data-latch="unknown" data-dock="closed" data-preview="false" data-provisional="true">

  <div class="grid-layer" aria-hidden="true"></div>

  <header class="topbar">
    <div class="clock-block">
      <span class="clock-time" id="clock-time">--:--</span>
      <span class="clock-date" id="clock-date"></span>
    </div>
    <div class="wordmark">APEX</div>
    <div class="persona" id="persona" data-persona="" data-preview="false"></div>
    <div class="persona-status" id="persona-status" data-status=""></div>
    <div class="topright">
      <span class="latch-pill" id="latch-pill" data-latch="unknown" role="status" aria-live="polite">
        <span class="dot" aria-hidden="true"></span><span id="latch-text">Latch unavailable</span>
      </span>
      <!-- T-51: the CLOUD THINKING switch, beside the latch because both are owner-facing safety
           posture. A real button (the ECP's cloud.enable / cloud.disable through the deterministic
           command line): one click turns the provider off when it is on. OFF is the default. -->
      <button class="cloud-pill" id="cloud-pill" type="button" data-cloud="off" aria-pressed="false">CLOUD THINKING: OFF</button>
      <span class="cloud-pill" id="local-pill" data-local="off">LOCAL: OFF</span>
      <span class="provisional-badge" title="This route is provisional and has not had a human visual review">PROVISIONAL</span>
    </div>
  </header>

  <aside class="readiness-note" aria-labelledby="readiness-title">
    <strong id="readiness-title">PROVISIONAL / NOT READY TO SHIP · NOT READY FOR CUTOVER</strong>
    <ul>
      <li>Live host/workspace rails and task progress now read the same sources as /scene; idle and unavailable states are explicit.</li>
      <li>Owner visual acceptance and screenshot review are pending; any measurements are review evidence, not acceptance.</li>
      <li>Notepad readback and visible toast delivery are UNVERIFIED. Guarded typing remains disabled pending ECP owner approval.</li>
      <li>/desk stays separate, non-default, and provisional until owner review.</li>
    </ul>
  </aside>

  <aside class="telemetry-rails" aria-label="Live host and workspace readings">
    <section class="desk-rail" id="host-rail" data-state="unavailable" data-source-endpoint="/api/events telemetry: ResourceFabric + process inspector" data-evidence-tier="measured" aria-labelledby="host-rail-title">
      <header class="desk-rail-head"><h2 id="host-rail-title">HOST</h2><span class="rail-stamp" id="host-stamp">reading</span></header>
      <ul class="desk-rail-rows" id="host-rows"><li class="rail-empty">Host readings unavailable — waiting for telemetry.</li></ul>
    </section>
    <section class="desk-rail" id="workspace-rail" data-state="unavailable" data-source-endpoint="/api/events telemetry.git: readWorkspaceGit" data-evidence-tier="measured" aria-labelledby="workspace-rail-title">
      <header class="desk-rail-head"><h2 id="workspace-rail-title">WORKSPACE</h2><span class="rail-stamp" id="workspace-stamp">reading</span></header>
      <ul class="desk-rail-rows" id="workspace-rows"><li class="rail-empty">Workspace reading unavailable — waiting for telemetry.</li></ul>
    </section>
  </aside>

  <!-- THE CENTRE LAYER. The Core is centred in the VIEWPORT by this fixed layer, so its centre is a
       property of the viewport and not of the document flow. The dock and the attention rail are fixed
       overlays that cannot move it, which is what the brief asks for: opening the chat must not shift the
       Core. pointer-events:none keeps the layer from swallowing clicks; the command bar re-enables
       its own. The caption and the command bar live in their own flow below the fold of this layer so a
       short viewport scrolls rather than clips. -->
  <div class="stage" id="stage">
    <div class="core-holder">
      <canvas id="core-canvas" width="900" height="900" aria-hidden="true"></canvas>
      <svg class="task-progress-arc" id="task-progress-arc" viewBox="0 0 100 100" aria-hidden="true">
        ${deskProgressBlocksSvg()}
      </svg>
      <div class="core-state">
        <div class="core-state-word" id="core-word">INITIALIZING</div>
        <div class="core-state-sub" id="core-sub">reading the engine</div>
      </div>
      <p class="task-progress-note" id="task-progress-note" data-state="unavailable" role="status" aria-live="polite">task progress unavailable — waiting for the task-store reading</p>
    </div>
  </div>

  <aside class="attention" id="attention" aria-label="Attention" data-count="0"></aside>

  <div class="caption" id="caption" role="status" aria-live="polite">Nothing needs you right now.</div>

  <form class="commandline" id="command-form" autocomplete="off">
    <label class="sr-only" for="command-input">Command</label>
    <input class="command-input" id="command-input" name="line" type="text" maxlength="2000"
           placeholder="Type a command" aria-describedby="command-hint">
    <span class="command-hint" id="command-hint">Enter to send · Tab for chat</span>
  </form>

  <!-- Stream staleness, stated on the page. Hidden until the stream is actually late, and it is the only
       thing on this page that is ever hidden - the CSS has no overflow clipping. -->
  <div class="stream-note" id="stream-note" data-stale="false" role="status" aria-live="polite">
    live readings have stopped
  </div>

  <aside class="dock" id="dock" aria-label="Conversation" aria-hidden="true">
    <div class="dock-head">
      <span class="dock-title">Conversation</span>
      <button class="dock-close" id="dock-close" type="button">Close</button>
    </div>
    <div class="dock-body" id="dock-body">
      <p class="dock-empty" id="dock-empty">No turns yet. Type below, or press Tab to close.</p>
      <ol class="turns" id="turns"></ol>
      <p class="dock-pending" id="dock-pending" data-pending="false" role="status" aria-live="polite"></p>
    </div>
    <form class="dock-compose" id="dock-form" autocomplete="off">
      <label class="sr-only" for="dock-input">Message</label>
      <input class="dock-input" id="dock-input" name="line" type="text" maxlength="2000" placeholder="Message APEX">
      <button class="dock-send" id="dock-send" type="submit">Send</button>
    </form>
  </aside>

</div>
<script src="/desk.js"></script>
</body>
</html>
`;

// The stylesheet. External, served from 'self', and free of any rule that hides content to make the composition
// appear to fit - in particular there is NO `overflow: hidden` on html or body.
export const DESK_CSS = `/* DESK-1 — /desk stylesheet. PROVISIONAL: no human visual review has happened. */
:root {
  /* THE OWNER'S TOKENS, VERBATIM. These replaced DESK-0's values in the 2026-12-11 review pass, so the
     provisional page, the design reference and the owner's own sheet now agree.

     The previous values are recorded here rather than lost, because a silent palette change is how a design
     drifts: accent #38E1FF -> #00E5FF, warn #FFB347 -> #FFB000, critical #FF5B4A -> #E10600,
     ok #46E08A -> #2BFF88, text #CFE6F2 -> #DCEBFF, text-dim #6E8A99 -> #7FA3C7. The DESK-1 report's
     claim that the two sets matched was TRUE of the product and the mockup between themselves and FALSE
     with respect to this sheet; the superseding note in DESK_1_CORRECTION_REPORT.md records that.

     Supporting values are alpha variants of the approved palette; they do not add new hues. */
  --void: #05080F;
  --grid: rgba(127, 163, 199, 0.045);
  --grid-major: rgba(127, 163, 199, 0.075);
  --grid-step: 48px;
  --accent: #00E5FF;
  --accent-dim: rgba(0, 229, 255, 0.45);
  --accent-warm: #00E5FF;
  --accent-rgb: 0, 229, 255;
  --text: #DCEBFF;
  --text-hi: #DCEBFF;
  --text-dim: #7FA3C7;
  --text-faint: #7FA3C7;
  --warn: #FFB000;
  --warn-rgb: 255, 176, 0;
  --critical: #E10600;
  --critical-rgb: 225, 6, 0;
  --ok: #2BFF88;
  --radius: 2px;
  --dock-w: 30%;
  --font: "Segoe UI", Inter, "Helvetica Neue", Arial, sans-serif;
  --mono: "Cascadia Mono", Consolas, "SF Mono", "DejaVu Sans Mono", monospace;
}
/* Persona identity is read from /api/desk/persona and styled here. No local selector can set it.
   The root carries the resolver's data attribute so both inherited UI and the Core canvas read one palette. */
html[data-identity="classic"], html[data-identity="quiet"] { --accent: #00E5FF; --accent-dim: rgba(0,229,255,.45); --accent-warm: #00E5FF; --accent-rgb: 0,229,255; }
html[data-identity="tactical"] { --accent: #FF8A24; --accent-dim: rgba(255,138,36,.45); --accent-warm: #FFB000; --accent-rgb: 255,138,36; }
html[data-identity="overwatch"] { --accent: rgba(181,248,245,.82); --accent-dim: rgba(181,248,245,.38); --accent-warm: #DCEBFF; --accent-rgb: 181,248,245; }
html[data-identity="synthesis"] { --accent: #9A7BFF; --accent-dim: rgba(154,123,255,.42); --accent-warm: #FFB000; --accent-rgb: 154,123,255; }
html[data-identity="ultron"] { --accent: #56616D; --accent-dim: rgba(86,97,109,.45); --accent-warm: #FF4D27; --accent-rgb: 86,97,109; }
html[data-identity="engaged"] { --accent: #E10600; --accent-dim: rgba(225,6,0,.42); --accent-warm: #FFB000; --accent-rgb: 225,6,0; }
html[data-identity="unavailable"] { --accent: #7FA3C7; --accent-dim: rgba(127,163,199,.3); --accent-warm: #DCEBFF; --accent-rgb: 127,163,199; }

* { box-sizing: border-box; }

/* NO overflow:hidden ON html OR body — see the header comment in src/ui/desk.js. The composition is expressed
   in vh/vw percentages so it fits its target without clipping anything, and a viewport that genuinely cannot
   fit it gets a scrollbar, which is the honest signal. */
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100vh;
  min-height: 100%;
  background: var(--void);
  color: var(--text);
  font-family: var(--font);
  -webkit-font-smoothing: antialiased;
}

.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}

.grid-layer {
  position: fixed; inset: 0; pointer-events: none; z-index: 0;
  background-image:
    repeating-linear-gradient(to right, var(--grid) 0 1px, transparent 1px var(--grid-step)),
    repeating-linear-gradient(to bottom, var(--grid) 0 1px, transparent 1px var(--grid-step));
  -webkit-mask-image: radial-gradient(75% 65% at 50% 50%, #05080F 30%, transparent 100%);
  mask-image: radial-gradient(75% 65% at 50% 50%, #05080F 30%, transparent 100%);
}

.desk { position: relative; width: 100%; height: 100vh; min-height: 100vh; z-index: 1; }

/* The stream note is the one element that starts hidden, and it is hidden by its own opacity rather than by
   clipping: it occupies its corner of the screen at all times so showing it shifts nothing. */
.stream-note {
  position: fixed; left: 2vw; bottom: 2vh; z-index: 7;
  font-size: clamp(7px, 0.9vh, 10px); letter-spacing: 0.15em; text-transform: uppercase;
  color: var(--warn); border: 1px solid rgba(var(--warn-rgb), 0.55);
  background: rgba(var(--warn-rgb), 0.10); border-radius: var(--radius); padding: 2px 7px;
  opacity: 0; transition: opacity 160ms ease; pointer-events: none;
}
.stream-note[data-stale="true"] { opacity: 1; }

/* ---------------------------------------------------------------- top bar */
.topbar {
  position: absolute; top: 0; left: 0; right: 0;
  height: 5.19vh; min-height: 44px;
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center;
  padding: 0 2vw; z-index: 6;
}
.clock-block { display: flex; align-items: baseline; gap: 0.8vw; font-variant-numeric: tabular-nums; }
.clock-time { font-size: clamp(13px, 2vh, 22px); font-weight: 300; letter-spacing: 0.06em; line-height: 1; }
.clock-date { font-size: clamp(8px, 1vh, 11px); letter-spacing: 0.16em; text-transform: uppercase; color: var(--text-dim); }
.wordmark { font-size: clamp(9px, 1.1vh, 12px); letter-spacing: 0.62em; text-indent: 0.62em; text-transform: uppercase; font-weight: 300; }

/* The persona trait, under the wordmark. It is a READING of the machine, not a control: there is no
   selector here and nothing on this page can choose a persona. A PREVIEW tag appears beside it only when the
   resolver says the value came from a manual choice, and in that case it is a preview of a presentation and
   changes no behaviour and authorizes nothing. */
.persona {
  grid-column: 1 / -1; justify-self: center; margin-top: -0.3vh;
  font-size: clamp(6.5px, 0.85vh, 9px); letter-spacing: 0.26em; text-transform: uppercase;
  color: var(--text-dim); display: flex; align-items: center; gap: 0.5vw; white-space: nowrap;
}
.persona[data-persona=""] { display: none; }
.persona-tag {
  font-size: clamp(6px, 0.75vh, 8px); letter-spacing: 0.14em; padding: 0 4px;
  border: 1px solid rgba(var(--warn-rgb), 0.55); color: var(--warn); border-radius: var(--radius);
}
.persona-tag[data-hidden="true"] { display: none; }

/* The status mode, distinct from the persona. Critical-incident styling, because that is what it means. */
.persona-status {
  position: absolute; top: 5.19vh; left: 50%; transform: translateX(-50%); z-index: 6;
  font-size: clamp(6.5px, 0.85vh, 9px); letter-spacing: 0.26em; text-transform: uppercase;
  color: var(--text); border: 1px solid rgba(var(--critical-rgb), 0.8);
  background: rgba(var(--critical-rgb), 0.12); border-radius: var(--radius); padding: 1px 6px; white-space: nowrap;
}
.persona-status[data-status=""] { display: none; }
.topright { display: flex; align-items: center; justify-content: flex-end; gap: 0.7vw; min-width: 0; }

.latch-pill {
  display: inline-flex; align-items: center; gap: 0.4vw;
  height: clamp(18px, 2.2vh, 26px); padding: 0 0.7vw; border-radius: var(--radius);
  font-size: clamp(7px, 0.9vh, 10px); letter-spacing: 0.15em; text-transform: uppercase;
  border: 1px solid rgba(var(--accent-rgb), 0.22);
  background: rgba(var(--accent-rgb), 0.05); color: var(--text-dim); white-space: nowrap;
}
.dot { width: 6px; height: 6px; border-radius: 50%; background: var(--text-faint); flex: none; }
.latch-pill[data-latch="clear"] .dot { background: var(--ok); }
.latch-pill[data-latch="clear"] { color: var(--text); }
.latch-pill[data-latch="latched"] { border-color: rgba(var(--critical-rgb), 0.55); background: rgba(var(--critical-rgb), 0.10); color: var(--text); }
.latch-pill[data-latch="latched"] .dot { background: var(--critical); }
.latch-pill[data-latch="unknown"] { border-color: rgba(var(--warn-rgb), 0.55); background: rgba(var(--warn-rgb), 0.10); color: var(--text); }
.latch-pill[data-latch="unknown"] .dot { background: var(--warn); }
.cloud-pill {
  display: inline-flex; align-items: center; gap: 5px; font: inherit; cursor: pointer;
  border: 1px solid var(--line); border-radius: var(--radius); padding: 3px 8px;
  background: transparent; color: var(--muted); font-size: 11px; letter-spacing: .04em;
}
.cloud-pill[data-cloud="on"] { border-color: rgba(var(--accent-rgb), 0.55); color: var(--text); }
.cloud-pill[data-cloud="unknown"] { border-color: rgba(var(--warn-rgb), 0.55); background: rgba(var(--warn-rgb), 0.10); color: var(--text); }

.turn-stages { display: block; white-space: normal; word-break: break-word; margin-top: 2px; }
/* T-52 REVIEW item a: the same Core-width contract as the deck - reply, stages and tier row never
   exceed 544px and wrap long text. */
.turn-text, .turn-stages, .turn-meta { max-width: 544px; overflow-wrap: anywhere; }
.provisional-badge {
  font-size: clamp(6px, 0.8vh, 8px); letter-spacing: 0.18em; text-transform: uppercase;
  color: var(--text-faint); border: 1px solid rgba(127,163,199,0.22); border-radius: var(--radius); padding: 1px 5px;
}
.readiness-note {
  position: fixed; left: 50%; transform: translateX(-50%); top: 7vh; z-index: 4; width: min(620px, 50vw);
  padding: 0.8vh 0.9vw; color: var(--text); background: rgba(5,8,15,0.94);
  border: 1px solid rgba(127,163,199,0.36); border-left: 2px solid var(--warn); border-radius: var(--radius);
  font-size: clamp(8px, 0.92vh, 10px); line-height: 1.45;
}
.readiness-note strong { color: var(--warn); letter-spacing: 0.12em; }
.readiness-note ul { margin: 0.5vh 0 0; padding-left: 1.2em; }
.readiness-note li + li { margin-top: 0.25vh; }

.telemetry-rails {
  position: fixed; top: 21vh; left: 2vw; right: 2vw; z-index: 3;
  display: grid; grid-template-columns: minmax(200px, 18vw) minmax(200px, 18vw);
  justify-content: space-between; align-items: start; gap: 1vw; pointer-events: none;
}
.desk-rail {
  min-width: 0; padding: 0.8vh 0.75vw 0.65vh;
  border: 1px solid rgba(var(--accent-rgb), 0.34); border-top: 2px solid rgba(var(--accent-rgb), 0.82);
  border-radius: var(--radius); background: rgba(5,8,15,0.94); color: var(--text);
  box-shadow: 0 0 18px rgba(var(--accent-rgb), 0.07), inset 0 0 18px rgba(var(--accent-rgb), 0.025);
}
.desk-rail[data-state="unavailable"] { border-top-color: rgba(var(--warn-rgb), 0.85); }
.desk-rail-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 0.55vh; }
.desk-rail-head h2 { margin: 0; color: var(--accent); font-size: clamp(9px, 1.1vh, 12px); letter-spacing: 0.2em; }
.rail-stamp { color: var(--text-dim); font: 8px/1.3 var(--mono); text-align: right; }
.desk-rail-rows { list-style: none; padding: 0; margin: 0; display: grid; gap: 2px; }
.desk-rail-row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 2px 0; border-bottom: 1px solid rgba(127,163,199,0.14); font-size: clamp(8px, 0.95vh, 11px); line-height: 1.35; }
.desk-rail-row:last-child { border-bottom: 0; }
.rail-label { color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.07em; }
.rail-value { color: var(--text-hi); text-align: right; font-family: var(--mono); overflow-wrap: anywhere; }
.desk-rail[data-state="unavailable"] .rail-value, .rail-empty { color: var(--warn); }
.rail-empty { margin: 0; font-size: 9px; line-height: 1.4; }
@media (max-width: 1100px) {
  .telemetry-rails { top: 20vh; left: 1.5vw; right: 1.5vw; grid-template-columns: minmax(190px, 22vw) minmax(190px, 22vw); }
  .readiness-note { width: min(620px, 60vw); }
}
@media (max-width: 900px) {
  /* Keep the review note and rails out of normal flow. In the old rules they added their full heights
     before a stage padded by 42–43vh, pushing the Core below the content they were meant to frame and
     making the page needlessly tall. Reserve a compact header band for the note and rails instead. */
  .readiness-note { position: fixed; left: 12px; right: 12px; top: max(54px, 6.5vh); transform: none; width: auto; margin: 0; padding: 8px 10px; font-size: 10px; }
  .telemetry-rails { position: fixed; top: 26vh; left: 8px; right: 8px; margin: 0; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 6px; }
  .desk-rail { padding: 7px 7px 5px; }
  .desk-rail-head { display: block; margin-bottom: 3px; }
  .desk-rail-head h2 { font-size: 9px; }
  .rail-stamp { display: block; text-align: left; font-size: 7px; }
  .desk-rail-row { display: block; font-size: 8px; line-height: 1.25; }
  .rail-label, .rail-value { display: block; text-align: left; }
  .rail-value { overflow-wrap: anywhere; }
  .stage { place-items: center; padding: 0; }
  .core-holder { height: 26vh; width: 26vh; max-width: 78vw; max-height: 78vw; transform: translateY(12vh); }
  .core-state-word { font-size: 11px; }
  .core-state-sub { font-size: 8px; }
  .task-progress-note { font-size: 8px; max-width: calc(100vw - 24px); }
  .attention { position: relative; top: auto; right: auto; transform: none; width: auto; margin: 12px; }
  .caption { width: calc(100vw - 32px); bottom: calc(2vh + 30px + 2vh); }
  .commandline { width: calc(100vw - 24px); padding: 0 10px; }
  .command-hint { font-size: 7px; letter-spacing: 0.06em; }
  .dock { width: min(88vw, 420px); min-width: 0; }
}
@media (max-width: 720px) {
  .telemetry-rails { top: 26vh; }
  .core-holder { height: 22vh; width: 22vh; max-width: 70vw; max-height: 70vw; transform: translateY(10vh); }
}

/* ------------------------------------------------------------------ Core */
/* THE CENTRE IS A PROPERTY OF THE VIEWPORT, NOT OF THE FLOW.
   The first version put .core-holder in normal document flow with no vertical centring rule at all, so the
   Core's centre was wherever the preceding siblings happened to leave it. This fixes it structurally: a fixed
   layer occupying the viewport, with the Core centred inside it by grid place-items. Because the layer is
   position:fixed and the dock is also position:fixed, opening the dock cannot reflow anything and cannot
   move the Core by a single pixel. The geometry is asserted in a real browser (tests/e2e/t49-desk.spec.mjs).
   Height is 60.5vh rather than 62vh so that at the 1280x800 target the Core plus the caption plus the command
   bar fit without the command bar falling off the fold. */
.stage {
  position: fixed; inset: 0; z-index: 1;
  display: grid; place-items: center;
  pointer-events: none;
}
.core-holder {
  position: relative;
  height: 60.5vh; width: 60.5vh; max-width: 92vw; max-height: 92vw;
  display: flex; align-items: center; justify-content: center;
}
#core-canvas { display: block; width: 100%; height: 100%; }
.task-progress-arc { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.task-progress-block { fill: none; stroke: var(--accent); stroke-width: 1.15; stroke-linecap: butt; opacity: 0.16; }
.task-progress-block[data-on="true"] { opacity: 0.96; filter: drop-shadow(0 0 1.5px rgba(var(--accent-rgb), 0.75)); }
.task-progress-note {
  position: absolute; top: calc(100% + 7px); left: 50%; transform: translateX(-50%); width: max-content; max-width: 90vw;
  margin: 0; padding: 3px 7px; border-left: 2px solid rgba(var(--accent-rgb), 0.55); border-radius: var(--radius);
  background: rgba(5,8,15,0.88); color: var(--text); text-align: center; font: 9px/1.4 var(--mono); letter-spacing: 0.04em;
}
.task-progress-note[data-state="idle"] { color: var(--text-dim); border-left-color: rgba(127,163,199,0.65); }
.task-progress-note[data-state="unavailable"] { color: var(--warn); border-left-color: var(--warn); }
.core-state { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; padding-top: calc(35% - 40px); pointer-events: none; text-align: center; }
.core-state-word { padding: 0.22em 0.55em; border-radius: var(--radius); background: rgba(5,8,15,0.94); box-shadow: 0 0 10px 5px rgba(5,8,15,0.88); font-size: clamp(9px, 1.05vh, 14px); letter-spacing: 0.34em; text-indent: 0.34em; text-transform: uppercase; color: var(--accent-warm); }
.core-state-sub { margin-top: 0.4vh; padding: 0.18em 0.45em; border-radius: var(--radius); background: rgba(5,8,15,0.94); box-shadow: 0 0 8px 4px rgba(5,8,15,0.84); font-size: clamp(7px, 0.8vh, 10px); letter-spacing: 0.14em; text-transform: uppercase; color: var(--text-faint); max-width: 70%; }

/* ------------------------------------------------------------- attention */
.attention {
  position: fixed; right: 2vw; top: 50%; transform: translateY(-50%);
  width: clamp(160px, 14vw, 240px);
  display: flex; flex-direction: column; gap: 1.4vh; z-index: 5; transition: opacity 200ms ease;
}
.attention[data-count="0"] { display: none; }
.desk[data-dock="open"] .attention { opacity: 0.5; }
.attn-item { position: relative; padding-left: 14px; }
.attn-dot { position: absolute; left: 0; top: 5px; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
.attn-item[data-sev="high"] .attn-dot, .attn-item[data-sev="critical"] .attn-dot { background: var(--critical); }
.attn-item[data-sev="medium"] .attn-dot { background: var(--warn); }
.attn-title { font-size: clamp(9px, 1.05vh, 12px); line-height: 1.25; color: var(--text); }
.attn-why { margin-top: 2px; font-size: clamp(8px, 0.95vh, 10px); line-height: 1.35; color: var(--text-dim); }

/* ------------------------------------------------- caption + command bar */
/* Caption and command bar are anchored to the BOTTOM of the viewport for the same reason the Core is
   centred: their position must not be a product of what sits above them. The caption sits above the bar.
   Neither is clipped - on a viewport too short to hold both, the page scrolls (no overflow:hidden anywhere). */
.caption {
  position: fixed; left: 50%; transform: translateX(-50%);
  bottom: calc(2vh + clamp(26px, 3.3vh, 36px) + 1.6vh + 1.4vh);
  width: min(680px, 46vw); text-align: center; z-index: 4;
  font-size: clamp(9px, 1.3vh, 14px); line-height: 1.5; color: var(--text);
}
.commandline {
  position: fixed; left: 50%; transform: translateX(-50%); bottom: 2vh; z-index: 5;
  width: min(620px, 44vw); height: clamp(26px, 3.3vh, 36px);
  display: flex; align-items: center; gap: 0.6vw; padding: 0 0.9vw;
  border-radius: var(--radius); border: 1px solid rgba(var(--accent-rgb), 0.26);
  background: rgba(5,8,15,0.72);
  box-shadow: 0 0 22px rgba(var(--accent-rgb), 0.10), inset 0 0 16px rgba(var(--accent-rgb), 0.04);
}
.command-input {
  flex: 1; min-width: 0; background: transparent; border: 0; outline: none;
  font-family: var(--mono); font-size: clamp(10px, 1.2vh, 13px); color: var(--text);
}
.command-input::placeholder { color: var(--text-faint); }
.command-hint { font-size: clamp(7px, 0.85vh, 9px); letter-spacing: 0.12em; text-transform: uppercase; color: var(--text-faint); white-space: nowrap; }

/* ------------------------------------------------------------------ dock */
.dock {
  position: fixed; top: 0; right: 0; bottom: 0; width: var(--dock-w); min-width: 300px;
  display: flex; flex-direction: column; z-index: 8;
  background: linear-gradient(to left, rgba(5,8,15,0.97), rgba(5,8,15,0.86));
  border-left: 1px solid rgba(var(--accent-rgb), 0.14);
  backdrop-filter: blur(9px);
  transform: translateX(100%); opacity: 0; pointer-events: none;
  transition: transform 240ms cubic-bezier(0.22,1,0.36,1), opacity 160ms ease;
}
/* The dock slides in OVER the composition and the Core does not move: the Core is centred in the viewport by
   its own margin, not by a flex parent that the dock could push. That is the brief's requirement. */
.desk[data-dock="open"] .dock { transform: translateX(0); opacity: 1; pointer-events: auto; }
.dock-head { flex: none; height: 5vh; min-height: 40px; display: flex; align-items: center; justify-content: space-between; padding: 0 1.1vw; border-bottom: 1px solid rgba(var(--accent-rgb),0.10); }
.dock-title { font-size: clamp(8px, 1vh, 10px); letter-spacing: 0.28em; text-transform: uppercase; color: var(--text-dim); }
.dock-close, .dock-send {
  font-family: inherit; font-size: clamp(8px, 0.95vh, 10px); letter-spacing: 0.12em; text-transform: uppercase;
  border: 1px solid rgba(var(--accent-rgb), 0.3); background: rgba(var(--accent-rgb), 0.07);
  color: var(--accent-warm); border-radius: var(--radius); padding: 0.4vh 0.7vw; cursor: pointer;
}
.dock-body { flex: 1; overflow-y: auto; padding: 1.4vh 1.1vw; }
.dock-empty { font-size: clamp(9px, 1.05vh, 11px); color: var(--text-faint); font-style: italic; }

/* The acknowledgement line. It occupies its place in the dock at all times and is shown by opacity, so
   revealing it cannot reflow the transcript underneath it. It is deliberately quiet - a dashed rule rather
   than a filled chip - because it is a statement about the REQUEST, not a result. */
.dock-pending {
  margin: 0.5vh 0 0; font-size: clamp(8px, 0.95vh, 10px); letter-spacing: 0.08em;
  color: var(--text-dim); border-left: 2px solid var(--accent-dim); padding-left: 8px;
  opacity: 0; transition: opacity 90ms linear;
}
.dock-pending[data-pending="true"] { opacity: 1; }
.turns { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1.2vh; }
.turn { display: flex; flex-direction: column; gap: 0.35vh; }
.turn-role { font-size: clamp(7px, 0.85vh, 9px); letter-spacing: 0.2em; text-transform: uppercase; color: var(--text-faint); }
.turn[data-who="owner"] .turn-role { color: rgba(var(--accent-rgb), 0.62); }
.turn-text { font-size: clamp(10px, 1.15vh, 12.5px); line-height: 1.55; color: var(--text); }

/* THE EPISTEMIC TAG. The chat must distinguish observed, inferred, assumed and asserted information, and it must
   never say "complete" before the engine verified. The tag is text, not colour alone. */
.turn-tag { align-self: flex-start; font-size: clamp(6.5px, 0.8vh, 8.5px); letter-spacing: 0.1em; text-transform: uppercase; border: 1px solid currentColor; border-radius: var(--radius); padding: 0 4px; }
.turn-tag[data-epistemic="observed"] { color: var(--ok); }
.turn-tag[data-epistemic="asserted"] { color: var(--warn); }
.turn-tag[data-epistemic="inferred"] { color: var(--warn); }
.turn-tag[data-epistemic="assumed"] { color: var(--text-faint); }
.turn-tag[data-epistemic="unavailable"] { color: var(--text); border-color: rgba(var(--critical-rgb), 0.8); }

.clarify-options { list-style: none; margin: 0.5vh 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.2vh; }
.clarify-option { font-size: clamp(9px, 1.05vh, 11.5px); color: var(--text-dim); }
.clarify-num { color: rgba(var(--accent-rgb), 0.8); font-variant-numeric: tabular-nums; margin-right: 6px; }

.dock-compose { flex: none; display: flex; gap: 0.5vw; padding: 0.9vh 1.1vw; border-top: 1px solid rgba(var(--accent-rgb),0.10); }
.dock-input { flex: 1; min-width: 0; background: rgba(5,8,15,0.9); border: 1px solid rgba(var(--accent-rgb),0.2); border-radius: var(--radius); padding: 0.5vh 0.6vw; font-family: inherit; font-size: clamp(9px, 1.05vh, 11.5px); color: var(--text); outline: none; }

/* --------------------------------------------------------------- states */
.desk[data-state="LOCKDOWN"]::after { content: ""; position: fixed; inset: 0; pointer-events: none; z-index: 9; box-shadow: inset 0 0 0 1px rgba(var(--critical-rgb), 0.55), inset 0 0 90px rgba(var(--critical-rgb), 0.12); }
.desk[data-state="DEGRADED"] #core-canvas { filter: saturate(0.6); }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; transition-duration: 0.001ms !important; }
}

/* Keep these geometry overrides after the base Core rules above; earlier media blocks precede the Core
   definitions and would otherwise lose the cascade for .core-holder's dimensions. */
@media (max-width: 900px) {
  .topbar { height: 52px; min-height: 52px; padding: 0 12px; }
  .readiness-note { top: max(62px, 7.5vh); }
  .telemetry-rails { top: max(228px, 27vh); }
  .core-holder { height: 24vh; width: 24vh; max-width: 70vw; max-height: 70vw; transform: translateY(9vh); }
  .core-state-word { font-size: 11px; }
  .core-state-sub { font-size: 8px; }
  .caption { bottom: calc(2vh + 36px + 1.5vh); }
  .commandline { bottom: max(10px, 1.5vh); height: 34px; }
}
@media (max-width: 720px) {
  .topbar { padding: 0 8px; }
  /* T-52 REVIEW item b: the top bar may never widen the page at 390px. The clock column and the
     switches take content width and give it back (clipped with an ellipsis, never re-wrapped), the
     date - a redundant reading at this size - drops out, and every grid child carries min-width: 0
     so no badge can push the document past the viewport. */
  .topbar { grid-template-columns: auto auto minmax(0, 1fr); }
  .topbar > * { min-width: 0; }
  .clock-block > *, .topright > * { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .clock-date { display: none; }
  .clock-block { gap: 4px; }
  .clock-time { font-size: 13px; }
  .clock-date { font-size: 8px; letter-spacing: 0.08em; }
  .topright { gap: 4px; }
  .latch-pill { font-size: 7px; padding: 2px 4px; }
  .provisional-badge { font-size: 6px; letter-spacing: 0.08em; padding: 1px 3px; }
  .readiness-note { top: 62px; left: 8px; right: 8px; padding: 7px 8px; font-size: 8px; line-height: 1.35; }
  .telemetry-rails { top: max(228px, 27vh); left: 8px; right: 8px; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .desk-rail { padding: 5px; }
  .desk-rail-head h2 { font-size: 8px; }
  .rail-stamp { font-size: 6px; }
  .desk-rail-row { font-size: 7px; }
  .core-holder { height: 22vh; width: 22vh; max-width: 62vw; max-height: 62vw; transform: translateY(8vh); }
  .core-state-word { font-size: 9px; letter-spacing: 0.2em; }
  .core-state-sub { font-size: 7px; }
  .task-progress-note { max-width: calc(100vw - 28px); font-size: 7px; }
  .caption { width: calc(100vw - 24px); bottom: calc(10px + 34px + 12px); font-size: 9px; }
  .commandline { width: calc(100vw - 16px); padding: 0 8px; }
  .command-hint { font-size: 6px; letter-spacing: 0.02em; }
}
`;

// The browser client. Vanilla, no dependencies, and written to survive a strict CSP:
//   - every listener is addEventListener, never an `on*=` attribute or property;
//   - no CSSOM writes at all - the desk carries its appearance on data-* attributes and the stylesheet decides;
//   - no innerHTML: DOM is built with createElement and textContent, so a transcript cannot inject markup.
export const DESK_CLIENT = `'use strict';
(function () {
  var desk = document.getElementById('desk');
  if (!desk) return;

  var tokens = null;      // the UI token is a bearer for THIS browser, never owner identity
  var lastReceipt = null;
  var pendingAnswer = null;   // set while the engine is waiting for a numbered clarification

  function el(id) { return document.getElementById(id); }

  // Every response is JSON or the call failed. A non-JSON body is reported as unavailable rather than parsed
  // optimistically: a page that renders a stack trace as a reading is worse than one that says nothing.
  function api(method, path, body) {
    var options = { method: method, credentials: 'same-origin', headers: { 'x-apex-ui': '1' } };
    if (body !== undefined) {
      options.headers['content-type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    return fetch(path, options).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try { data = text.length ? JSON.parse(text) : null; } catch (e) { data = null; }
        return { ok: response.ok, status: response.status, body: data };
      });
    }).catch(function () { return { ok: false, status: 0, body: null }; });
  }

  // ------------------------------------------------------------------ clock
  function tickClock() {
    var now = new Date();
    var hh = String(now.getHours()).padStart(2, '0');
    var mm = String(now.getMinutes()).padStart(2, '0');
    el('clock-time').textContent = hh + ':' + mm;
    el('clock-date').textContent = now.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short' });
  }

  // ------------------------------------------------------------- the latch
  // FAIL CLOSED. An unreadable latch is 'unknown', which the stylesheet paints amber and the Core reports as
  // DEGRADED. It is never 'clear'. This mirrors readLatch() on the server, and the server's mapping is the one a
  // test asserts; this side only paints what it was told.
  function paintLatch(lock) {
    var pill = el('latch-pill');
    var text = el('latch-text');
    var state = lock && typeof lock.state === 'string' ? lock.state : 'unknown';
    pill.setAttribute('data-latch', state);
    desk.setAttribute('data-latch', state);
    text.textContent = lock && typeof lock.label === 'string' ? lock.label : 'Latch unavailable';
  }

  // --------------------------------------------------- T-51: the cloud switch
  // Same honesty rule as the latch: an unreadable switch is 'unknown' and says 'unavailable', never a
  // guess. One click turns the provider off when it is on - the same deterministic owner command the
  // command line takes ("cloud thinking off"), which the ECP authorizes as cloud.disable.
  function paintCloud(state) {
    var pill = el('cloud-pill');
    if (!pill) return;
    var cloud = state && state.cloud ? state.cloud : null;
    if (!cloud || typeof cloud.enabled !== 'boolean') {
      pill.setAttribute('data-cloud', 'unknown');
      pill.setAttribute('aria-pressed', 'false');
      pill.textContent = 'CLOUD THINKING: unavailable';
      return;
    }
    pill.setAttribute('data-cloud', cloud.enabled ? 'on' : 'off');
    pill.setAttribute('aria-pressed', cloud.enabled ? 'true' : 'false');
    // The switch names the tier(s) it actually has on: ON (local), ON (cloud) or ON (local+cloud).
    var enabledTiers = cloud.tiers && typeof cloud.tiers === 'object'
      ? [(cloud.tiers.local && cloud.tiers.local.enabled === true) ? 'local' : null,
          (cloud.tiers.cloud && cloud.tiers.cloud.enabled === true) ? 'cloud' : null].filter(Boolean).join('+')
      : '';
    pill.textContent = 'CLOUD THINKING: ' + (cloud.enabled ? (enabledTiers ? 'ON (' + enabledTiers + ')' : 'ON') : 'OFF');
    var localPill = el('local-pill');
    if (localPill) {
      var localOn = cloud.tiers && cloud.tiers.local && cloud.tiers.local.enabled === true;
      localPill.setAttribute('data-local', localOn ? 'on' : 'off');
      localPill.textContent = 'LOCAL: ' + (localOn ? 'ON' : 'OFF');
    }
  }
  function refreshCloud() {
    return api('GET', '/api/state').then(function (result) {
      paintCloud(result.ok && result.body ? result.body : null);
    });
  }

  // -------------------------------------------------------------- the Core
  // A deliberately small canvas: the composition the mockup proposed, drawn from real state rather than from a
  // placeholder. It is NOT the mockup's twelve sense tiles - those were labelled placeholders and painting
  // invented readings on the live product would be exactly the "fake numbers" the charter forbids. What is drawn
  // is a tick ring, a progress ring driven by nothing but elapsed time, and a lens mark.
  var canvas = el('core-canvas');
  var ctx = canvas.getContext('2d');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var raf = null;

  function sizeCanvas() {
    var layout = canvas.offsetWidth || 600;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(260, Math.round(layout * dpr));
    if (canvas.width !== w) { canvas.width = w; canvas.height = w; }
  }

  function accent() {
    var style = window.getComputedStyle(document.documentElement);
    // The fallback is the owner's arc-cyan. It is only reached if the custom property cannot be read at all,
    // which would mean the stylesheet did not load - and in that case the canvas should still be the right
    // hue rather than the previous palette's.
    return style.getPropertyValue('--accent').trim() || '#00E5FF';
  }

  function draw(now) {
    var t = reduce.matches ? 0 : now / 1000;
    var w = canvas.width;
    if (!w) return;
    var R = w * 0.5;
    ctx.clearRect(0, 0, w, w);
    var colour = accent();
    var state = desk.getAttribute('data-state');
    var loud = state === 'LOCKDOWN' ? 0.32 : state === 'DEGRADED' ? 0.5 : 1;

    ctx.save();
    ctx.translate(R, R);

    var TICKS = 96;
    for (var i = 0; i < TICKS; i += 1) {
      // A fixed field. The time value is used only for a slow alpha breathing that moves no mark around the
      // circle, so no element of this drawing can be read as a fraction completed.
      var a = (i / TICKS) * Math.PI * 2 - Math.PI / 2;
      var major = i % 8 === 0;
      var len = major ? R * 0.04 : R * 0.018;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 0.955, Math.sin(a) * R * 0.955);
      ctx.lineTo(Math.cos(a) * (R * 0.955 - len), Math.sin(a) * (R * 0.955 - len));
      ctx.strokeStyle = colour;
      ctx.globalAlpha = (major ? 0.5 : 0.2) * loud;
      ctx.lineWidth = Math.max(1, w * 0.0016);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // THE INNER RING IS DECORATIVE AND IS NOT LABELLED AS PROGRESS.
    //
    // The first version rotated a dashed ring with elapsed time. A ring that advances while nothing is
    // happening reads as progress, and a progress indicator that is really a clock is a lie the eye believes.
    // It is now a STATIC dashed circle: no rotation, no sweep, no start/end, and nothing in the page or the
    // caption calls it progress. The only motion left is the tick field's slow drift, which no reader would
    // mistake for a quantity.
    //
    // The separate segmented arc below is populated only from actual task-store completed/total step counts;
    // this central decorative ring remains static and is never presented as progress.
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.72, 0, Math.PI * 2);
    ctx.setLineDash([R * 0.006, R * 0.02]);
    ctx.strokeStyle = colour;
    ctx.globalAlpha = 0.22 * loud;
    ctx.lineWidth = Math.max(1, w * 0.0016);
    ctx.stroke();
    ctx.setLineDash([]);

    // The lens mark: two opposed arcs and a slit. Original, drawn from primitives, no emblem borrowed.
    var lensR = R * 0.3;
    ctx.beginPath();
    ctx.arc(-lensR * 0.34, 0, lensR, -Math.PI * 0.62, Math.PI * 0.62);
    ctx.strokeStyle = colour;
    ctx.globalAlpha = 0.85 * loud;
    ctx.lineWidth = Math.max(2, w * 0.005);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(lensR * 0.34, 0, lensR, Math.PI - Math.PI * 0.62, Math.PI + Math.PI * 0.62);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(1, w * 0.004), lensR * 0.42, 0, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.globalAlpha = 0.75 * loud;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  function frame(now) { sizeCanvas(); draw(now); raf = window.requestAnimationFrame(frame); }
  function start() { if (raf === null) raf = window.requestAnimationFrame(frame); }
  function stop() { if (raf !== null) { window.cancelAnimationFrame(raf); raf = null; } }

  function syncMotion() {
    if (reduce.matches) { stop(); sizeCanvas(); draw(0); } else { start(); }
  }
  if (typeof reduce.addEventListener === 'function') reduce.addEventListener('change', syncMotion);

  // ---------------------------------------------------------------- turns
  // DOM built by createElement + textContent. No innerHTML anywhere: a transcript is untrusted text and must
  // never be parsed as markup.
  function addTurn(who, text, tag, options) {
    var turns = el('turns');
    var li = document.createElement('li');
    li.className = 'turn';
    li.setAttribute('data-who', who);

    var role = document.createElement('span');
    role.className = 'turn-role';
    role.textContent = who === 'owner' ? 'You' : 'APEX';
    li.appendChild(role);

    var body = document.createElement('span');
    body.className = 'turn-text';
    body.textContent = text;
    li.appendChild(body);

    if (tag) {
      var badge = document.createElement('span');
      badge.className = 'turn-tag';
      badge.setAttribute('data-epistemic', tag.epistemic);
      badge.textContent = tag.text;
      li.appendChild(badge);
    }

    if (options && options.length) {
      var list = document.createElement('ol');
      list.className = 'clarify-options';
      for (var i = 0; i < options.length; i += 1) {
        var item = document.createElement('li');
        item.className = 'clarify-option';
        var num = document.createElement('span');
        num.className = 'clarify-num';
        num.textContent = String(options[i].number);
        item.appendChild(num);
        item.appendChild(document.createTextNode(String(options[i].label)));
        list.appendChild(item);
      }
      li.appendChild(list);
    }

    turns.appendChild(li);
    el('dock-empty').setAttribute('data-hidden', 'true');
    var body_ = el('dock-body');
    body_.scrollTop = body_.scrollHeight;
    return li;
  }

  function clearEmpty() {
    var empty = el('dock-empty');
    if (empty) empty.setAttribute('data-hidden', 'true');
  }

  // ------------------------------------------------------------- dispatch
  // THE REAL COMMAND PATH. Nothing is executed here; the line is posted to the same endpoint the deck's command
  // line uses, and the receipt that comes back is the engine's own answer. The UI never decides what a line
  // means and never claims an outcome the receipt did not verify.
  function dispatch(line) {
    return api('POST', '/api/command/dispatch', { line: line }).then(function (result) {
      if (!result.ok || !result.body) {
        var why = result.body && result.body.error ? String(result.body.error) : 'the command endpoint did not answer';
        addTurn('apex', why, { text: 'unavailable', epistemic: 'unavailable' });
        return null;
      }
      var receipt = result.body;
      lastReceipt = receipt;

      var tag;
      if (receipt.routeKind === 'clarify') tag = { text: 'needs your answer', epistemic: 'observed' };
      else if (receipt.routeKind === 'inferred') {
        tag = receipt.verified === true
          ? { text: 'inferred — verified', epistemic: 'inferred' }
          : { text: 'inferred — not verified', epistemic: 'inferred' };
      } else if (receipt.verified === true) tag = { text: 'observed — verified', epistemic: 'observed' };
      else tag = { text: 'asserted — not verified', epistemic: 'asserted' };

      var options = receipt.understanding && Array.isArray(receipt.understanding.options)
        ? receipt.understanding.options : null;
      if (!options && receipt.result && Array.isArray(receipt.result.options)) options = receipt.result.options;
      var displaySummary = String(receipt.summary || '(no summary)');
      var result = receipt.result && typeof receipt.result === 'object' ? receipt.result : {};
      var deltaIntent = ['changes.since_baseline', 'changes.since_morning', 'changes.since_last_visit'].indexOf(result.intent) >= 0;
      if (deltaIntent && Array.isArray(result.changes) && result.changes.length) {
        var samples = result.changes.slice(0, 3).map(function (change) {
          return String(change.summary || 'recorded change') + (change.source ? ' [' + String(change.source) + ']' : '');
        });
        if (result.changes.length > samples.length) samples.push('+' + (result.changes.length - samples.length) + ' more');
        displaySummary += ' — ' + samples.join(' · ');
      }
      // T-51 amendment: every reply shows the tier that answered it — [deterministic], [local] or
      // [cloud] — so a tier switch is never silent.
      var replyTier = (receipt.tier === 'local' || receipt.tier === 'cloud') ? receipt.tier : 'deterministic';
      var finalText = displaySummary + ' [' + replyTier + ']';
      var li = addTurn('apex', finalText, tag, options);
      // T-52: the stage pipeline (ack -> plan -> approve if needed -> act -> verify -> summary) is
      // shown with the reply - what the request actually did, in order, no commentary.
      if (receipt.stages && receipt.stages.length) {
        var stagesEl = document.createElement('span');
        stagesEl.className = 'turn-stages';
        stagesEl.setAttribute('data-stages', '1');
        stagesEl.textContent = receipt.stages.map(function (st) { return st.stage + ': ' + st.status; }).join('  ·  ');
        li.appendChild(stagesEl);
      }
      // T-52: replies arrive token by token. Deterministic command-bar, refusal and clarification
      // answers stay instant (they are answers, not decoration); everything else - the model-derived
      // replies - is revealed chunk by chunk from the response's reply stream, at token pace.
      if (receipt.replyStream && receipt.replyStream.chunks && receipt.replyStream.chunks.length
          && ['command_bar', 'unsupported', 'clarify'].indexOf(receipt.routeKind) < 0) {
        var bodyEl = li.querySelector('.turn-text');
        var chunks = receipt.replyStream.chunks;
        var mode = receipt.replyStream.mode || 'composed';
        bodyEl.setAttribute('data-stream', mode);
        bodyEl.textContent = '';
        var idx = 0;
        var reveal = function () {
          if (idx >= chunks.length) { bodyEl.textContent = finalText; return; }
          bodyEl.textContent += chunks[idx];
          idx += 1;
          window.setTimeout(reveal, 18);
        };
        reveal();
      }

      // A numbered clarification stays answerable: the options are posted back as the owner's next line.
      pendingAnswer = receipt.routeKind === 'clarify' && options && options.length ? options : null;
      return receipt;
    });
  }

  // IMMEDIATE ACKNOWLEDGEMENT.
  //
  // Paint order is the whole requirement. The acknowledgement is written BEFORE the request object is built
  // and before fetch is called, so the browser has committed a frame describing the request within the 150 ms
  // target and long before any answer could exist. dispatch() is invoked after acknowledge(), so this is a
  // ordering guarantee in the source, not a hopeful assumption about which promise settles first.
  //
  // Three rules it obeys:
  //   - it names the REQUEST, never a result. The words are "Sent", "Waiting for the engine", "not yet
  //     verified" - none of them is "done", "complete" or anything that could be read as an outcome;
  //   - it is role=status / aria-live=polite, so it is announced and then replaced in place;
  //   - on success it is REPLACED by the real receipt (the receipt is the authority); on failure it is
  //     replaced by an honest "unavailable", never left implying success.
  function acknowledge(text) {
    var line = el('dock-pending');
    if (!line) return;
    line.textContent = 'Sent — ' + (text.length > 60 ? text.slice(0, 57) + '…' : text)
      + ' · waiting for the engine · not yet verified';
    line.setAttribute('data-pending', 'true');
    // T-51 amendment — the latency budget: the ack above lands with the key press; if the reply is
    // still in flight after 150 ms the owner is shown the thinking state. Never a result claim.
    window.setTimeout(function () {
      if (line.getAttribute('data-pending') === 'true' && line.getAttribute('data-thinking') !== 'yes') {
        line.setAttribute('data-thinking', 'yes');
        line.textContent = line.textContent + ' · thinking…';
      }
    }, 150);
    // Make sure the owner can see it: if the dock is closed, open it. Acknowledging into a hidden panel
    // would satisfy the letter of the requirement and none of its purpose.
    if (desk.getAttribute('data-dock') !== 'open') setDock(true);
    var body = el('dock-body');
    if (body) body.scrollTop = body.scrollHeight;
  }

  function settleAck(kind, detail) {
    var line = el('dock-pending');
    if (!line) return;
    if (kind === 'clear') {
      line.setAttribute('data-pending', 'false');
      line.removeAttribute('data-thinking');
      line.textContent = '';
      return;
    }
    // The failure case. It says so plainly and stops being a "waiting" message, so a dropped
    // connection cannot leave the page implying that something is still in flight.
    line.textContent = detail;
    line.setAttribute('data-pending', 'true');
  }

  function submitLine(line) {
    var text = String(line == null ? '' : line).trim();
    if (text.length === 0) return Promise.resolve(null);
    addTurn('owner', text, null, null);
    // The acknowledgement is written first, synchronously. Nothing between here and the return can delay it.
    acknowledge(text);
    return dispatch(text).then(function (receipt) {
      if (receipt) settleAck('clear');
      else settleAck('error', 'Unavailable — the command endpoint did not answer. Nothing was confirmed.');
      refresh();
      // The persona is a RUNTIME TRAIT and a command can change it: a lockdown makes it EDITH, and a
      // standing-order run makes it ULTRON. Re-reading it here means the trait follows the command that
      // changed it instead of waiting for an unrelated stream frame to happen to arrive afterwards.
      refreshPersona();
      return receipt;
    });
  }

  // ---------------------------------------------------------------- state
  function paintState(view) {
    var lock = view && view.lock ? view.lock : null;
    paintLatch(lock);
    var core = view && view.core ? view.core : { state: 'DEGRADED', word: 'DEGRADED', reason: 'state unavailable' };
    desk.setAttribute('data-state', core.state);
    el('core-word').textContent = core.word;
    el('core-sub').textContent = core.reason;
    el('caption').textContent = view && view.caption ? view.caption : 'Reading the engine.';
    // The stream note is driven by the WATCHDOG, not by the payload: a 200 from one fetch is not evidence
    // that the live stream is running. These two attributes exist so a test can assert both facts
    // separately rather than inferring one from the other.
    desk.setAttribute('data-pending', view && view.pendingUnavailable ? 'unknown'
      : (Number(view && view.pending) > 0 ? 'some' : 'none'));
    desk.setAttribute('data-working', view && view.workingUnavailable ? 'unknown'
      : (view && view.working === true ? 'yes' : (view && view.working === false ? 'no' : 'unknown')));
  }

  // ------------------------------------------------------------- persona
  // A READER of /api/desk/persona. It renders what the resolver decided and nothing else: there is no
  // control on this page that can set a persona, and the PREVIEW tag is the resolver's own flag passed
  // through. Built with createElement/textContent, so no persona string can inject markup.
  function paintPersona(view) {
    var holder = el('persona');
    if (!holder) return;
    while (holder.firstChild) holder.removeChild(holder.firstChild);
    var line = view && typeof view === 'object' ? view : null;
    var name = line && typeof line.persona === 'string' ? line.persona : '';
    var status = line && typeof line.status === 'string' ? line.status : '';
    var preview = line ? line.preview === true : false;
    document.documentElement.setAttribute('data-identity', line && typeof line.id === 'string' ? line.id : 'unavailable');

    // THE PERSONA SLOT HOLDS A PERSONA OR NOTHING. A status mode never goes here - it is rendered as a
    // separate element below - so the five allowed names are the only strings that can occupy this slot.
    holder.setAttribute('data-persona', name);
    holder.setAttribute('data-preview', preview ? 'true' : 'false');
    if (name !== '') {
      var text = document.createElement('span');
      text.className = 'persona-name';
      text.textContent = name;
      holder.appendChild(text);
      var tag = document.createElement('span');
      tag.className = 'persona-tag';
      tag.setAttribute('data-hidden', preview ? 'false' : 'true');
      tag.textContent = 'PREVIEW';
      // The tag is only ever a label. It carries no capability, and the server's payload says
      // authorizesExecution is false: this is the presentation of a presentation choice.
      holder.appendChild(tag);
    }
    if (line && line.reason) holder.setAttribute('title', String(line.reason));
    else if (line && line.unavailable) holder.setAttribute('title', String(line.unavailable));

    // THE STATUS SLOT, SEPARATE. ENGAGED appears here while a real incident is present and does not displace
    // the persona: under lockdown the desk shows EDITH *and* ENGAGED, because the machine is both in the
    // EDITH posture and in a critical state, and collapsing two facts into one word loses one of them.
    var statusHolder = el('persona-status');
    if (!statusHolder) return;
    statusHolder.textContent = status;
    statusHolder.setAttribute('data-status', status);
  }

  function refreshPersona() {
    return api('GET', '/api/desk/persona').then(function (result) {
      if (!result.ok || !result.body) { paintPersona(null); return; }
      if (streamDegraded) return;
      paintPersona(result.body);
    });
  }

  function paintAttention(items) {
    var holder = el('attention');
    while (holder.firstChild) holder.removeChild(holder.firstChild);
    var shown = Array.isArray(items) ? items.slice(0, 3) : [];
    holder.setAttribute('data-count', String(shown.length));
    for (var i = 0; i < shown.length; i += 1) {
      var item = shown[i];
      var wrap = document.createElement('div');
      wrap.className = 'attn-item';
      wrap.setAttribute('data-sev', String(item.severity || 'low'));
      var dot = document.createElement('span');
      dot.className = 'attn-dot';
      wrap.appendChild(dot);
      var title = document.createElement('div');
      title.className = 'attn-title';
      title.textContent = String(item.title || '');
      wrap.appendChild(title);
      var why = document.createElement('div');
      why.className = 'attn-why';
      why.textContent = String(item.why || '');
      wrap.appendChild(why);
      holder.appendChild(wrap);
    }
  }

  function displayBytes(value) {
    if (!Number.isFinite(value) || value < 0) return null;
    if (value >= 1024 * 1024 * 1024) return (value / (1024 * 1024 * 1024)).toFixed(1) + ' GiB';
    if (value >= 1024 * 1024) return (value / (1024 * 1024)).toFixed(1) + ' MiB';
    return Math.round(value / 1024) + ' KiB';
  }

  function appendRailRow(list, label, value) {
    var row = document.createElement('li');
    row.className = 'desk-rail-row';
    var key = document.createElement('span');
    key.className = 'rail-label';
    key.textContent = label;
    var reading = document.createElement('span');
    reading.className = 'rail-value';
    reading.textContent = value;
    row.appendChild(key);
    row.appendChild(reading);
    list.appendChild(row);
  }

  function paintRail(sectionId, rowsId, stampId, rows, reason, at) {
    var section = el(sectionId);
    var list = el(rowsId);
    var stamp = el(stampId);
    if (!section || !list) return;
    var hasRows = Array.isArray(rows) && rows.length > 0;
    section.setAttribute('data-state', hasRows ? 'available' : 'unavailable');
    if (at) section.setAttribute('data-updated-at', at);
    else section.removeAttribute('data-updated-at');
    if (stamp) stamp.textContent = hasRows ? 'MEASURED · ' + (at || 'read just now') : 'UNAVAILABLE';
    list.textContent = '';
    if (!hasRows) {
      var empty = document.createElement('li');
      empty.className = 'rail-empty';
      empty.textContent = reason ? 'Reading unavailable — ' + reason : 'Reading unavailable — source returned no values.';
      list.appendChild(empty);
      return;
    }
    for (var i = 0; i < rows.length; i += 1) appendRailRow(list, rows[i].label, rows[i].value);
  }

  function paintTelemetryRails(rails) {
    var source = rails && typeof rails === 'object' ? rails : null;
    var host = source && source.host && typeof source.host === 'object' ? source.host : null;
    var resources = host && host.resources && typeof host.resources === 'object' ? host.resources : null;
    var processRead = host && host.processes && typeof host.processes === 'object' ? host.processes : null;
    var rows = [];
    var cpu = resources && resources.cpu;
    if (cpu && cpu.available === true) {
      var cpuCount = Number.isSafeInteger(cpu.logicalCount) ? String(cpu.logicalCount) + ' logical' : 'count unavailable';
      var load = Number.isFinite(cpu.loadPerCpu1m) ? cpu.loadPerCpu1m.toFixed(2) : 'unavailable';
      rows.push({ label: 'CPU', value: cpuCount + ' · load/core ' + load });
    }
    var memory = resources && resources.memory;
    if (memory && memory.available === true && Number.isFinite(memory.totalBytes) && memory.totalBytes > 0
      && Number.isFinite(memory.freeBytes) && memory.freeBytes >= 0) {
      var used = Math.max(0, memory.totalBytes - memory.freeBytes);
      rows.push({ label: 'Memory', value: Math.round((used / memory.totalBytes) * 100) + '% used · ' + displayBytes(used) });
    }
    var storage = resources && Array.isArray(resources.storage) ? resources.storage : [];
    var volume = storage.find(function (entry) {
      return entry && entry.reported === true && Number.isFinite(entry.totalBytes) && entry.totalBytes > 0
        && Number.isFinite(entry.availableBytes) && entry.availableBytes >= 0;
    });
    if (volume) {
      var diskUsed = Math.max(0, volume.totalBytes - volume.availableBytes);
      rows.push({ label: 'Storage', value: Math.round((diskUsed / volume.totalBytes) * 100) + '% used · ' + displayBytes(volume.availableBytes) + ' free' });
    }
    var network = resources && resources.network;
    if (network) {
      if (network.available === true && network.rateAvailable === true
        && Number.isFinite(network.rxPerSecond) && Number.isFinite(network.txPerSecond)) {
        rows.push({ label: 'Network', value: 'RX ' + (network.rxPerSecond / 1024).toFixed(1) + ' · TX ' + (network.txPerSecond / 1024).toFixed(1) + ' KiB/s' });
      } else if (network.available === true) {
        rows.push({ label: 'Network', value: 'sampling · second reading pending' });
      } else {
        rows.push({ label: 'Network', value: 'unavailable · ' + String(network.reason || 'source unreadable') });
      }
    }
    var battery = resources && resources.battery;
    if (battery && battery.available === true && Number.isFinite(battery.capacity)) {
      rows.push({ label: 'Battery', value: battery.capacity + '% · ' + (battery.charging ? 'charging' : 'discharging') });
    } else if (battery && battery.reason && battery.reason !== 'NO_BATTERY') {
      rows.push({ label: 'Battery', value: 'unavailable · ' + String(battery.reason) });
    }
    var top = processRead && processRead.available === true && Array.isArray(processRead.top) ? processRead.top : [];
    if (top.length > 0) {
      var names = top.slice(0, 2).map(function (item) {
        return String(item && (item.name || item.command || item.pid) || 'process');
      });
      rows.push({ label: 'Processes', value: names.join(' · ') + (top.length > 2 ? ' · +' + (top.length - 2) : '') });
    }
    var hostReason = host && (host.reason || resources && resources.unavailable || processRead && processRead.reason);
    paintRail('host-rail', 'host-rows', 'host-stamp', rows, hostReason, resources && resources.at || source && source.at);

    var workspace = source && source.workspace && typeof source.workspace === 'object' ? source.workspace : null;
    var workspaceRows = [];
    if (workspace && workspace.available === true) {
      if (typeof workspace.branch === 'string' && workspace.branch) workspaceRows.push({ label: 'Branch', value: workspace.branch });
      if (typeof workspace.head === 'string' && workspace.head) workspaceRows.push({ label: 'HEAD', value: workspace.head });
      if (Number.isSafeInteger(workspace.dirtyFiles) && Number.isSafeInteger(workspace.untrackedFiles)) {
        workspaceRows.push({ label: 'Working tree', value: workspace.dirtyFiles + ' modified · ' + workspace.untrackedFiles + ' untracked' });
      }
    }
    paintRail('workspace-rail', 'workspace-rows', 'workspace-stamp', workspaceRows,
      workspace && (workspace.reason || (workspace.available === true ? 'workspace fields are incomplete' : 'workspace sensor unavailable')),
      workspace && (workspace.readAt || source && source.at));
  }

  function paintTaskProgress(progress) {
    var reading = progress && typeof progress === 'object' ? progress : null;
    var note = el('task-progress-note');
    var blocks = document.querySelectorAll('.task-progress-block');
    var state = 'unavailable';
    var filled = 0;
    var text = 'task progress unavailable — task-store reading unavailable';
    if (reading && reading.available === true && reading.activeTasks === 0) {
      state = 'idle';
      text = 'task progress idle — no active tasks';
    } else if (reading && reading.available === true && Number.isSafeInteger(reading.activeTasks) && reading.activeTasks > 0
      && Number.isSafeInteger(reading.completedSteps) && Number.isSafeInteger(reading.totalSteps)
      && reading.totalSteps > 0 && reading.completedSteps >= 0 && reading.completedSteps <= reading.totalSteps) {
      state = 'available';
      filled = Math.round((reading.completedSteps / reading.totalSteps) * ${DESK_PROGRESS_BLOCKS});
      text = 'task progress ' + reading.completedSteps + '/' + reading.totalSteps + ' completed steps · ' + filled + '/' + ${DESK_PROGRESS_BLOCKS} + ' blocks';
    } else if (reading && typeof reading.reason === 'string' && reading.reason) {
      text = 'task progress unavailable — ' + reading.reason;
    }
    if (note) {
      note.setAttribute('data-state', state);
      note.textContent = text;
    }
    desk.setAttribute('data-progress', state);
    for (var i = 0; i < blocks.length; i += 1) blocks[i].setAttribute('data-on', state === 'available' && i < filled ? 'true' : 'false');
  }

  // ------------------------------------------------------- live refresh
  // THE SAME STREAM THE SCENE USES. This is not a second transport: /api/events is the server's own SSE
  // stream, with a heartbeat every EVENT_HEARTBEAT_MS (500 ms) and state-changed frames on every owner-visible
  // change. Reusing it means the desk is woken by the engine rather than by a timer, and it inherits the
  // stream's own semantics instead of inventing a parallel one.
  //
  // EventSource cannot set an Authorization header, so the token travels in the query string - the ONE route
  // the server accepts it that way (server.js restricts it to /api/events). It is read from the page's own
  // URL, because that is how the page was authorised in the first place.
  //
  // STALENESS. STALE_AFTER_MS is 1500 ms, deliberately wider than the 500 ms heartbeat so a slow tick is not
  // mistaken for a cut, and inside the 2 s the brief's timing requirement allows. When no frame of any kind
  // has arrived for longer than that, the stream is called cut, the note appears, and the Core is moved to
  // DEGRADED - a page whose readings stopped arriving does not get to keep showing the last ones as current.
  var STALE_AFTER_MS = 1500;
  var streamSeen = false;
  var streamDegraded = false;
  var lastFrameAt = 0;
  var streamNoteTimer = null;
  var eventSource = null;

  function noteFrame() {
    lastFrameAt = Date.now();
    streamSeen = true;
    desk.setAttribute('data-stream', 'live');
    if (streamDegraded) {
      // Recovery is a DELIBERATE re-read, not a repaint of stale state, and the note goes away only after
      // the fresh reading has landed.
      streamDegraded = false;
      el('stream-note').setAttribute('data-stale', 'false');
      refresh();
      refreshPersona();
    }
  }

  function markStale(reason) {
    streamDegraded = true;
    desk.setAttribute('data-stream', 'stale');
    el('stream-note').setAttribute('data-stale', 'true');
    el('stream-note').textContent = reason;
    // DEGRADED, and the reason is stated. Not IDLE: a page that cannot hear the engine does not know it
    // is idle, and not the previous word either - the previous word was a claim about a machine we can no
    // longer hear.
    desk.setAttribute('data-state', 'DEGRADED');
    el('core-word').textContent = 'DEGRADED';
    el('core-sub').textContent = reason;
  }

  function checkStaleness() {
    if (!streamSeen) return;
    var age = Date.now() - lastFrameAt;
    if (age > STALE_AFTER_MS && !streamDegraded) {
      markStale('no live reading for ' + Math.round(age / 1000) + 's');
    }
  }

  function connectStream() {
    if (typeof window.EventSource !== 'function') {
      // No EventSource is a real limitation of the browser, and it is reported, not papered over with a
      // poll that would make the page look live when it is not.
      markStale('this browser cannot open the live stream');
      return;
    }
    // The token is normally NOT in this page's URL: the /desk route exchanges it for the apex_ui cookie and
    // redirects to a clean /desk, so the credential is not left in the address bar. presented() on the
    // server accepts that cookie for /api/events, so this is the normal path. The query-string form is kept
    // for the case where the page was opened with a token still present (a direct load), because the server
    // accepts it on this one route.
    var token = '';
    try { token = new URLSearchParams(window.location.search).get('token') || ''; } catch (e) { token = ''; }
    var url = '/api/events' + (token ? '?token=' + encodeURIComponent(token) : '');
    try { eventSource = new window.EventSource(url); } catch (e) {
      markStale('the live stream could not be opened');
      return;
    }
    // Every frame type proves the stream is alive, so every handler calls noteFrame.
    var types = ['hello', 'heartbeat', 'telemetry', 'state-changed', 'reconcile', 'command', 'chat',
      'system', 'neural', 'cognition', 'council', 'workshop', 'playbook', 'progress'];
    for (var i = 0; i < types.length; i += 1) {
      (function (name) {
        eventSource.addEventListener(name, function () {
          noteFrame();
          // A heartbeat proves liveness but changes nothing, so it does not trigger a re-read. Anything
          // that names a real owner-visible change does.
          if (name !== 'heartbeat' && name !== 'hello') { refresh(); refreshPersona(); }
        });
      }(types[i]));
    }
    // An error means the stream dropped. EventSource retries on its own; until it succeeds the watchdog
    // is what stops the page presenting the last reading as current.
    eventSource.addEventListener('error', function () {
      if (!streamDegraded && streamSeen) markStale('the live stream dropped');
    });
  }

  function refresh() {
    return api('GET', '/api/desk/state').then(function (result) {
      // THE STALENESS MARK OUTRANKS *BOTH* OUTCOMES, SUCCESS AND FAILURE.
      //
      // The first version guarded only the success path. When the server stopped, an in-flight read could
      // settle as a failure and paint its own word over the watchdog's - so the page flickered between two
      // different words for the same condition, and a test that waited for one of them saw whichever landed
      // last. Both words were honest, which is exactly why the bug was easy to miss: the page was never
      // lying, it was just unstable, and an unstable marker is one a reader stops believing.
      //
      // Now the watchdog owns the word while the stream is cut, and the failure path simply does not paint.
      // The guard runs at resolution time, so a promise that settles after the mark is dropped either way.
      if (streamDegraded) return;
      if (!result.ok || !result.body) {
        // DEGRADED, the same word the watchdog uses, with the detail in the sub-line. One condition, one word.
        paintState({ lock: { state: 'unknown', label: 'Latch unavailable' },
          core: { state: 'DEGRADED', word: 'DEGRADED', reason: 'the desk state could not be read' },
          caption: 'The engine is not answering, so nothing here should be trusted as current.' });
        paintTelemetryRails(null);
        paintTaskProgress(null);
        return;
      }
      paintState(result.body);
      paintAttention(result.body.attention);
      paintTelemetryRails(result.body.rails);
      paintTaskProgress(result.body.taskProgress);
      refreshCloud();
    });
  }

  // ------------------------------------------------------------------ dock
  function setDock(open) {
    var next = open ? 'open' : 'closed';
    desk.setAttribute('data-dock', next);
    el('dock').setAttribute('aria-hidden', next === 'open' ? 'false' : 'true');
    if (next === 'open') {
      var input = el('dock-input');
      if (input) input.focus();
    }
  }

  function wire() {
    el('command-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = el('command-input');
      var line = input.value;
      input.value = '';
      submitLine(line);
    });

    el('dock-form').addEventListener('submit', function (event) {
      event.preventDefault();
      var input = el('dock-input');
      var line = input.value;
      input.value = '';
      submitLine(line);
    });

    el('dock-close').addEventListener('click', function () { setDock(false); });

    var cloudPill = el('cloud-pill');
    if (cloudPill) {
      cloudPill.addEventListener('click', function () {
        var turningOff = cloudPill.getAttribute('aria-pressed') === 'true';
        cloudPill.disabled = true;
        // One click off stops EVERY model tier (the umbrella line); turning on from off enables the
        // cloud tier — each enablement is its own owner action through the ECP either way.
        submitLine(turningOff ? 'model thinking off' : 'cloud thinking on')
          .then(function () { return refreshCloud(); })
          .then(function () { cloudPill.disabled = false; });
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Tab') {
        // Tab opens the transcript. It is the brief's binding, and this page has no other focus order to break.
        var focused = document.activeElement;
        var inField = focused && (focused.tagName === 'INPUT' || focused.tagName === 'TEXTAREA');
        if (!inField) {
          event.preventDefault();
          setDock(desk.getAttribute('data-dock') !== 'open');
        }
        return;
      }
      if (event.key === 'Escape') { setDock(false); }
    });

    window.addEventListener('resize', function () {
      sizeCanvas();
      if (reduce.matches) draw(0);
    });
  }

  // A numbered clarification is answered by typing the number; the engine accepts the digit itself, so the desk
  // does not have to map it. Nothing is auto-sent: the owner still presses Enter on their own words.
  function notePending() {
    if (!pendingAnswer) return;
    var hint = el('command-hint');
    hint.textContent = 'Answer with ' + pendingAnswer.map(function (o) { return String(o.number); }).join(' or ');
  }

  function boot() {
    tickClock();
    window.setInterval(tickClock, 10000);
    wire();
    syncMotion();
    // One read to paint the first frame, then the stream drives every subsequent change. The 250 ms
    // watchdog is a LOCAL TIMER, not a poll: it reads no network, it only compares the clock against the
    // last frame received, and its threshold is the 1500 ms the requirement allows.
    refresh();
    refreshPersona();
    connectStream();
    streamNoteTimer = window.setInterval(function () { checkStaleness(); notePending(); }, 250);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}());
`;

/**
 * Map the EXISTING identity resolver's decision onto the owner's five persona names.
 *
 * ────────────────────────────────────────────────────────────────────────────────────────────────────────
 * WHAT WAS AND WAS NOT INVENTED.
 *
 * Every input here is read from the running app by the same code `/scene/identity` uses. No new signal was
 * manufactured, and there is no selector: a persona is a RUNTIME TRAIT, and this function takes a decision the
 * resolver already made.
 *
 * The owner's list is JARVIS / FRIDAY / EDITH / ULTRON / VISION. The engine's own vocabulary (src/ui/scene.js
 * IDENTITIES, built from src/cognition/persona-comms.js PERSONAS) is:
 *
 *   classic    -> JARVIS              real EXEC_MODE, owner-selectable on the scene
 *   tactical   -> FRIDAY              real EXEC_MODE
 *   overwatch  -> EDITH               real EXEC_MODE, and also the LOCKDOWN identity
 *   synthesis  -> Vision              real EXEC_MODE; the source spells it "Vision"
 *   quiet      -> no desk persona      real EXEC_MODE without an owner-approved label
 *   ultron     -> ULTRON              STATE-DRIVEN: a standing-order routine has run. Not selectable.
 *   engaged    -> ENGAGED             STATE-DRIVEN: a critical incident. Not in the owner's list of five.
 *
 * Two honest consequences, both reported rather than papered over:
 *
 *   1. "Vision" is displayed as VISION, because the owner's sheet spells it that way and the resolver's
 *      `persona` string is a label. The mapping is a LABEL NORMALISATION, not a new identity.
 *   2. ULTRON is a state, and `resolveIdentity` returns it only when a real standing order has actually run.
 *      It therefore appears here only when the engine says it is running - never because a menu asked.
 */
export const DESK_PERSONAS = Object.freeze({
  classic: 'JARVIS',
  tactical: 'FRIDAY',
  overwatch: 'EDITH',
  synthesis: 'VISION',
  ultron: 'ULTRON',
});

/**
 * THE FIVE ALLOWED PERSONA NAMES, IN THE OWNER'S ORDER.
 *
 * Exactly five. Two of the resolver's outputs are deliberately NOT personas:
 *
 *   quiet   -> the resolver's default presentation. There is no owner-approved name for it, so the desk
 *              shows NO PERSONA. It does not invent a new name and it does not borrow JARVIS to fill the gap: a
 *              persona name is a claim about a runtime trait, and a default would be a fabricated one. A
 *              neutral replacement word would have been an invention too, so the line collapses.
 *
 *   engaged -> a STATUS MODE ("a critical incident is in progress"), surfaced separately in `status` while
 *              a real incident is present. It never occupies the persona slot. Under lockdown the resolver
 *              reports `overwatch`, which IS EDITH, so the desk shows EDITH *and* the status beside it.
 */
export const DESK_PERSONA_NAMES = Object.freeze(['JARVIS', 'FRIDAY', 'EDITH', 'ULTRON', 'VISION']);

/**
 * Identity ids that are STATUS MODES rather than personas.
 *
 * Exported so a test can assert the two sets are disjoint and that the persona set is exactly the five.
 */
export const DESK_STATUS_MODES = Object.freeze({ engaged: 'ENGAGED' });

/**
 * The persona line for the desk.
 *
 * Returns `{ persona, id, preview, reason, locked }` or `{ persona: null, unavailable: '<why>' }`. An identity
 * that could not be resolved is reported as unavailable and the desk says so - it does not fall back to JARVIS,
 * because a silent default is a fabricated reading of a runtime trait.
 *
 * `preview` is carried straight through from the resolver. If it is true the page MUST render the PREVIEW tag;
 * the client does that, and a test asserts the pairing.
 */
export function personaLine(identity) {
  const none = (extra) => ({ persona: null, id: null, preview: false, reason: null, status: null, ...extra });
  if (identity === null || typeof identity !== 'object' || Array.isArray(identity)) {
    return none({ unavailable: 'identity unavailable' });
  }
  if (identity.unavailable === true) {
    return none({ unavailable: typeof identity.error === 'string' ? identity.error : 'identity unavailable' });
  }
  const id = typeof identity.id === 'string' ? identity.id : null;
  const reason = typeof identity.reason === 'string' ? identity.reason : null;

  // A STATUS MODE owns the STATUS slot. The resolver also tells us which persona owns the persona slot:
  // during lockdown+incident it returns id 'overwatch' (EDITH) with statusMode 'ENGAGED', so EDITH and
  // ENGAGED are shown together in distinct elements. `statusMode` from the resolver wins over the id-derived
  // status, because it is the field that carries the second fact rather than replacing the first.
  const statusFromResolver = typeof identity.statusMode === 'string' ? identity.statusMode : null;
  if (id !== null && Object.hasOwn(DESK_STATUS_MODES, id)) {
    return {
      persona: null, id, preview: false, reason,
      status: statusFromResolver ?? DESK_STATUS_MODES[id],
      locked: identity.locked === true,
      drivenBy: typeof identity.drivenBy === 'string' ? identity.drivenBy : null,
    };
  }

  const persona = id !== null && Object.hasOwn(DESK_PERSONAS, id) ? DESK_PERSONAS[id] : null;
  if (persona === null) {
    // `quiet` lands here, and so does any id the desk does not know. Refusing to name an identity is always
    // available; guessing one never is.
    return none({ id, reason, unavailable: id === null
      ? 'no identity was resolved'
      : `no persona is defined for identity id: ${id}` });
  }
  return {
    persona,
    id,
    // The resolver's own tag. A manual selection is ALWAYS preview, and preview is never an authorization.
    preview: identity.preview === true,
    reason,
    // THE SECOND FACT. Non-null only when the resolver reports one, which today means a real critical
    // incident - including underneath a lockdown, where the persona above stays EDITH.
    status: statusFromResolver,
    locked: identity.locked === true,
    drivenBy: typeof identity.drivenBy === 'string' ? identity.drivenBy : null,
  };
}
