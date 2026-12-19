# CONFORMANCE.md — APEX against its vision

**Status:** OPEN · **Created:** 2026-12-01 · **Head at audit:** `2f9fb0d`
**Branch:** `arena/c4691a2f-a-p-e-x` · **`main`:** `fb09e73` (untouched)

---

## How this document works

Every row is a **measured fact** about the real app at the audited head — not an opinion, not a plan, not
something a test name implies. Where I could not measure at the audited head, the row says so rather than
asserting.

**The vision being audited against**, in one sentence each:

> APEX is a resident executive for one person's Windows computer. It always runs, knows what is happening on
> the machine and in the owner's work, tells the owner what matters before being asked, understands ordinary
> requests, does bounded things, proves what it did, can undo, and can be stopped instantly. The UI is calm
> when nothing matters, dense on demand, never untrue.

Classification: **KEEP** (meets the vision, leave alone) · **ADAPT** (right idea, wrong shape) · **REBUILD**
(the concept is required and this implementation does not deliver it) · **RETIRE** (superseded by a working
replacement, or measured broken beyond adapt).

**RETIRE discipline (addendum item 2):** RETIRE applies only to code superseded by a working replacement.
Phase 2 capabilities — git executive, checkpoints, process/port inspector, playbooks, watchpoints, standing
orders — are **ADAPT or KEEP** unless the row below carries measured proof they are broken. No Phase 2 item
is proposed for RETIRE in this document.

**Reports, ledgers and ADRs are annotated with status and date, never deleted.**

---

## §0 · Measurement basis, and its one honest limitation

**What is measured directly:** the DOM and CSS as served — element counts, declared sizes, which rules exist,
which selectors set height, whether a timer touches a subsystem.

**What is measured from CI:** geometry (header height, Core centre, scrollHeight) and contrast, at the three
viewports, on the real deck in real Edge. These are quoted from the `t46-experience-pass` annotation of run
`46801553687` (head `2f9fb0d`, conclusion `success`).

**What is NOT measured:** I cannot see the app. There is no browser in this environment, the artifact returns
`EOF`, and `gh api …/logs` returns 0 bytes. Every claim about *appearance* is therefore a claim about
**computed geometry and declared CSS**, never about what it looks like. This is stated once here and not
repeated in every row; where a row depends on appearance, it says "geometry only".

### Measured baseline at `2f9fb0d` (run `46801553687`)

| Viewport | Header | Core centre x, y | Core widest | scrollHeight / innerHeight | Deck height |
| --- | --- | --- | --- | --- | --- |
| 1600×900 | **64 px**, 1 row | 800, 298 | `true` | 900 / 900 (no scroll) | 752 px |
| 1280×720 | **64 px**, 1 row | 640, 228 | `true` | 720 / 720 (no scroll) | 574 px |
| 390×844 | **56 px**, 1 row | 195, 304 | `true` | 844 / 844 (no scroll) | 632 px |

Worst contrast **6.77:1 at `#briefing-status`** at all three viewports. `gates 138/138`. `screenshots 11`.

| Measurement the brief asks for | Value at `2f9fb0d` |
| --- | --- |
| Core **diameter** | **not measured** — 0 occurrences of "diameter" in the walk |
| Core **area vs largest other element** | **not measured** — `isWidest` compares width only |
| Visible **interactive element count** | **not measured** — 0 occurrences; markup holds **128** interactive tags |
| Horizontal **overflow at 390×844** | **not measured** as such; `coreWidest`/`scrolls` are checked, overflow is not |
| **Clipped content** | measured but not gated (F-02) |

---

## §1 · The two findings that govern every layout row

### F-01 · `body { overflow: hidden }` makes the no-scroll gate unfalsifiable

`src/ui/assets.js:1620`:

```css
html, body { height: 100%; overflow: hidden; }
```

Enumerating **every** `overflow: hidden` in the shipped CSS gives exactly three selectors: `.visually-hidden`
(a 1 px screen-reader element), `html`, and `html, body`.

The walk's no-scroll gate is `documentScrolls: doc.scrollHeight > window.innerHeight + 1`. With the document
clamped, `scrollHeight` equals the viewport **whether or not content is clipped**, so the gate returns
`false` for both "everything fits" and "everything that did not fit was cut off". A gate that cannot
distinguish those two states is not evidence of the first.

**Status:** **OPEN.** Repair is owned by Step A item 4 / Step B.

### F-02 · The panel-reachability rule counts clipped content as reachable

`tests/e2e/t46-experience.spec.mjs:506`:

```js
reachable: clippedContent === 0 || scrollable || (!clipping && scrollingAncestor) || scrollingAncestor,
```

The trailing `|| scrollingAncestor` is true for a panel that clips (`clipping === true`) whenever any ancestor
scrolls, overriding the `(!clipping && scrollingAncestor)` term that was written to exclude exactly that
case. `clippedContent` is computed and reported but does not gate.

**Status:** **OPEN.** Owned by Step A item 4.
**Live exposure:** low but not zero — the only shipped `overflow: hidden` outside `.visually-hidden` is on
`html`/`body`, so no *current* panel is silently clipped. The rule would not notice if one were.

---

## §0a · STAGE 0 classification — the 21 required surfaces

One measured fact each, taken from the real app at head `1a047e0` **before** any Stage A change. Every
row cites something I ran or read in the shipped source, never a test's name.

| Surface | Class | One measured fact |
| --- | --- | --- |
| **ECP** | **KEEP** | Sole authorization authority; `403 STANDING_ORDER_CAPABILITY_FORBIDDEN` observed in t44 at this head. No change needed. |
| **Audit** | **KEEP** | `operations.jsonl` appended by every act; t45 `trace complete=True namesEveryOperation=True`. |
| **Kill switch** | **KEEP** | `POST /api/safety/lockdown` at `server.js:2834`; t31 asserts `data-mode="lockdown"` then release. |
| **Event stream** | **KEEP** | SSE at `server.js:1695` (`text/event-stream`); t31 degrades the Core within 2 s when the stream stops. |
| **Sensors** | **KEEP** | `app.perception.sense()` returns a real reading: `{available:true, branch:"main", head:"848f837", dirtyFiles:0, untrackedFiles:1}` on a deliberately dirty fixture. |
| **Push governor** | **KEEP** | `budget {limit:3, used:0, remaining:3, windowMs:3600000}` measured on `/api/briefing`; the accounting identity `remaining+used===limit` holds on a dirty tree. |
| **Watchpoints** | **ADAPT** | Mechanism proven (`t45:430` waits for `data-wp-state="breached"` on a real reading) but cannot fire unprompted — see C-05. |
| **Standing orders** | **ADAPT** | `403` refusal proven at `t44:374`; evaluation reachable only from click handlers at `assets.js:9362/9380/9384`. |
| **Playbooks** | **KEEP** | `t45:316` lists 3 templates; `t45:359` asserts all three steps `verified`. |
| **Git executive** | **KEEP** | Reads a real repo; t43 green at this head. |
| **Checkpoints** | **KEEP** | Restore asserted by t43; checkpoints land in the data dir, not the workspace. |
| **Process/port inspector** | **KEEP** | t37 walks `system.inspect_ports` / `system.inspect_processes`. |
| **Router** | **REBUILD** | `command-router.js:11` states in its own words: *"no fuzzy score and no 'best match'"*. 0 conversation-state hits in `src/runtime/`. |
| **Workshop** | **ADAPT** | Real map view (`nodes 3 links 2`, zoom, pan) but composition input is a text form. |
| **Header** | **ADAPT** | **64 px** at 1600×900 and 1280×720; 56 px at 390×844. `height:56px` is declared **only** under `body[data-layout="mobile"]` (`assets.js:1514`), so desktop has **no height rule at all** — 64 px is the natural content height. |
| **Core** | **REBUILD** | Diameter 544/425/351 px vs `min(52vh,38vw)` = 468/374/148; **area ratio 0.811/0.751/0.552** — it is NOT the largest element by area at any viewport. Plain SVG rings: **3 `@keyframes` total** (`spin`, `breathe`, `particle-drift`), **0 `<canvas>`, 0 `requestAnimationFrame`** in UI_CLIENT. |
| **Modes** | **ADAPT** | All six mode blocks are custom-property declarations. `--ui-density` **is** consumed by 3 layout rules (`assets.js:1296,1298,1300`), so spacing changes; but **no mode rule changes structure**. `radial ticks`/`beam lines` do not exist in any mode. |
| **Boot** | **KEEP** | Boot sequence walk green (t36), 6 boot rows all `ok`, lands on a real machine. |
| **Overlay** | **KEEP** | Tactical strip exists; `t45` toggles it and the contrast sample covers it. |
| **Desktop command** | **KEEP** | `node bin/apex.js desktop` with `--dry-run`, `--print-launch-spec`; launcher only, not an authority. |

**Exit count: KEEP 14, ADAPT 6, REBUILD 2, RETIRE 0.** No Phase 2 capability is retired (addendum item 2).

### The one overlap finding, measured

The charter names "Core … overlapped by the Executive comms card". The overlap measurement
(`evaluateCoreContainment`, 9 `elementFromPoint` samples) and the card-box chain
(`evaluateCoreCardFree`) are now taken on the real deck every run and published as
`core-anatomy-<viewport>` checkpoints. At head `1a047e0` the Core's own box was measured at
`y=298` centre with the deck 752 px tall; whether a card covers it is now a number in
`artifacts/t46/evidence.txt` rather than an impression.

**The t46 open defect remains OPEN.** Runs `46681508988` and `46695136556` failed t46 with no usable
annotation. §6/D-01 records it, with a Stage B addendum: **probably explained; non-recurrence is evidence, not
proof.** Stage B reproduced a class of t46 failure where the walk blamed the product for an outage the walk
caused itself (ledger L-100/L-101/L-103), which is a plausible cause of intermittency in the same test — but
the two original runs left no text to compare against, and t46 has since passed ten consecutive attempts.
Cause is **not** proven; the row is not closed.

## §1a · Safety invariants (Stage A audit, 2026-12-01)

The Master Charter makes these binding. Each was checked, not assumed.

| Invariant | Status | Measured evidence |
| --- | --- | --- |
| No audio capture, wake word, STT, fake push-to-talk | **PASS, now enforced** | 0 capture calls in `src/` with comments stripped. `getUserMedia`/`MediaRecorder`/`SpeechRecognition` absent from `assets.js`. The `Listening` core state is declared `reserved, not reachable` with rationale *"No audio capture, wake-word or push-to-talk pipeline exists"*. **Strengthened:** `Permissions-Policy: microphone=(), camera=(), display-capture=()` now on the page and every API response (`server.js:baseHeaders`). |
| ECP is the sole authorization authority | **PASS** | Unchanged and heavily pinned (`model-self-authorization`, action-authorization suites, t44's `403 STANDING_ORDER_CAPABILITY_FORBIDDEN`). Not touched by this stage. |
| Lockdown fails closed; release needs confirmation + typed reason | **PASS** | t31/t32 assert the state machine in a real browser; t44 shows `lockdown invoke=423 LOCKDOWN_ACTIVE`. Not touched. |
| Nothing shows complete before `verified: true`; unknown reads "unavailable" | **PASS** | Writer guard suite (`tests/t46-experience-layout.test.js`) and the `unavailable` rendering paths. Not touched. |
| No model inference unless the Gateway is enabled (default OFF) | **PASS** | `NoBackend` is the CI default; the Gateway is off unless the owner enables it. Not touched. |
| Zero runtime dependencies | **PASS** | `package.json` `dependencies: {}` — now asserted by a test. |
| No inline `on*=` handlers in UI_CLIENT/UI_PAGE | **PASS** | 0, with the pattern anchored to a tag (a bare pattern falsely matched `onExpired =` in JS). Now asserted by a test. |
| Never meet a gate by hiding content | **PASS for the gates I touched** | The four new gates measure *visible* elements and fail on clipping. `body{overflow:hidden}` is flagged as `bodyClamped` rather than silently accepted — see §1/F-01. |

**One correction to an earlier claim in this document.** §0 said the `Listening` state and the absence of
capture were "prose in the charter". They were prose in the *code's* rationale too. Neither was enforced at
any boundary before this stage. It is now, and the enforcement is proved by removing the header and
watching two tests fail.

## §2 · Resident-executive capabilities

The vision's first clause is *"always runs"*. These rows test that clause.

| # | Capability | Class | Measured evidence at `2f9fb0d` |
| --- | --- | --- | --- |
| C-01 | **Resident daemon** | **REBUILD** | No daemon exists. `grep -rli daemon src/` → **0 files**. `bin/apex-serve.js` contains **no reference to the runtime at all** (`grep -n 'runtime\|ExecutiveRuntime' bin/apex-serve.js` → empty); it starts the UI server and nothing else. There is no supervisor, no restart-on-exit, no service registration. |
| C-02 | **Autostart on login** | **REBUILD** | `grep -rliE 'autostart\|auto-start'` → **0 files**. Nothing installs a Run-key entry, a Startup-folder shortcut, or a scheduled task. On Windows the app runs only while a terminal is open. |
| C-03 | **Scheduler tick** | **ADAPT** | A real runtime exists and ticks — **but nothing starts it for the owner.** `ExecutiveRuntime.start()` sets `setInterval` (`executive-runtime.js:135`) with an injectable `intervalMs`; it is reachable **only** through an explicit operator command, `node bin/apex.js runtime start [--interval <ms>]` (`src/runtime/cli.js:27`), which defaults to 5000 ms, runs **in the foreground**, and is described in its own help text as *"the opt-in executive runtime"* (`src/cli.js:139`). The server never calls it. So the tick is opt-in and foreground by construction, which is the opposite of "always runs". |
| C-04 | **The tick's actual workload** | **ADAPT** | Read line by line (`#tick`, `:225`–`:305`), one cycle does: `integrations.pollDue`, `documents.ingestDue`, `#publishLifecycle`, `#monitorDeadlines`, `#processEvents`, `#collectNotifications`, then `#schedule` (plan execution). That is substantial, correct work — and it contains **zero** references to `watchpoint`, `standingOrder`, `standing_order` or `playbook` (`grep -niE` over `:225`–`:400` → no hits). The engine that could notice things for the owner is not wired to the things the owner asked to be told about. |
| C-05 | **Watchpoints act unprompted** | **ADAPT** | They do not. Evaluation is reachable only from the UI: `assets.js:9362/9380/9384` call `evaluateStandingOrders(...)` from **click handlers**. Combined with C-01 (no daemon), C-02 (no autostart) and C-04 (the tick does not call them), a watchpoint cannot fire unless the owner is looking at the window and clicks. The watchpoint mechanism itself is sound (P-05) — the *scheduling* is absent. |
| C-06 | **Standing orders act unprompted** | **ADAPT** | Same evidence as C-05 — the same click handlers drive them. Per item 2's ceiling, this is **ADAPT, not RETIRE**: the capability is correctly built and ECP-governed — `t44:374` asserts a forbidden capability is refused with status **403** and code `STANDING_ORDER_CAPABILITY_FORBIDDEN` (`t44:375`); it is *unscheduled*, not broken. |
| C-07 | **Toast / notification transport** | **REBUILD** | The policy half is built and real: `deliverAdvisories(governor, advisories, { at })` (`perception/advisories.js:161`) runs each advisory through `governor.admit({ …, critical, alertClass })` and returns an **immutable delivery record** (`admitted`, `reason`, `pushId`, `at`); `createPerceptionService` constructs `PushGovernor({ now, quietHours })` (`:67`) and calls it every cycle (`:157`). **But delivery terminates there.** The record surfaces in the UI as a *count and a list* (`assets.js:4075` — `'Sentinel advisories: ' + n`). `grep -rli toast` over the entire repository, not just `src/`, returns **0 files**: there is no OS-level surface, so an advisory the governor admitted while the window is minimised reaches nobody. The budget/dedup/quiet-hours machinery is right; the last hop to the owner does not exist. |
| C-08 | **Injected clock for time logic** | **ADAPT** | The pattern exists and is wired: `createPerceptionService({ …, now: clock })` (`app.js:449`), `PushGovernor({ now })`, `ExecutiveRuntime` taking an injectable `intervalMs` and `now`. Coverage is **partial** — the two hermeticity defects found this pass (`expiresAt` literal, `budget.remaining === 3`) were both time/machine dependence this pattern did not reach. |

---

## §3 · Understanding ordinary requests

| # | Capability | Class | Measured evidence at `2f9fb0d` |
| --- | --- | --- | --- |
| C-09 | **Fuzzy / typo tolerance** | **REBUILD** | None, and deliberately so. `src/cognition/command-router.js:11` states in its own words: *"There is no model call, no embedding, no fuzzy score and no 'best match'."* A request with one transposed letter does not route. The only fuzzy logic in the tree is `FUZZY_MIN_SIMILARITY = 0.6` in `memory-store.js:30`, which is memory retrieval, not command routing. |
| C-10 | **Conversation state** | **REBUILD** | No conversation state on the routing path. `grep conversationState\|conversation_state` in `src/runtime/` → no hits. Each command is evaluated standalone; "do that again" and "the second one" have nothing to bind to. |
| C-11 | **Bounded action through ECP** | **KEEP** | Every write routes through the controller and the ECP registry; this is the project's strongest invariant and is pinned by tests (`model-self-authorization`, action authorization suites). Do not touch. |
| C-12 | **Proves what it did** | **KEEP** | Operation log + receipts + `trace` rendering; the t44 walk reads `trace entries=6 … namesOperation=True`, t45 `trace complete=True namesEveryOperation=True`. Measured, real. |

---

## §4 · UI surfaces

Counts are from the served markup, not from a running browser.

| # | Surface | Class | Measured evidence at `2f9fb0d` |
| --- | --- | --- | --- |
| U-01 | **First screen is calm** | **REBUILD** | It is a dashboard. Baseline: deck **752 px** tall at 1600×900 inside a 900 px viewport, i.e. the deck alone consumes 84 % of the screen before the command bar. 15 `data-view` surfaces exist and the deck renders their panels together. |
| U-02 | **Header: one compact row, ~48 px** | **ADAPT** | Measured **64 px** at 1600×900 and 1280×720; **56 px** on the phone. Geometry says one row (`rows 1`), so it does not wrap — but it is **no height rule at all on desktop**: `height: 56px` is declared *only* under `body[data-layout="mobile"]` (`assets.js:1514`). The desktop 64 px is the natural content height, unbounded. Step B's 48 px target requires introducing a rule that does not exist. |
| U-03 | **Core centred and largest by area** | **ADAPT** | Centre is genuinely centred on x: `delta 0%` at all three viewports, Core centre x 800/640/195 against viewport centres 800/640/195. **y is low and unpublished until this pass** — 298 at 900 px tall puts the Core's centre 258 px below the viewport centre, i.e. **below the fold's midpoint**. `isWidest` compares width only; area and diameter are unmeasured, so "largest object" is unproven. |
| U-04 | **Core diameter ≈ min(52vh, 38vw)** | **REBUILD** | No diameter exists as a concept in the code; 0 occurrences. The Core is a box whose size is not governed by the rule the brief asks for. Nothing to adapt — the sizing rule must be built. |
| U-05 | **Visible interactive elements ≤ 15** | **REBUILD** | The markup contains **128** interactive tags (`button`, `select`, `input`, `a`, `textarea`). The visible-on-first-screen subset is unmeasured (**F-03**), but 128 total against a ceiling of 15 means the first screen must hide ~90 % of controls behind progressive disclosure. That is a structural change, not a trim. |
| U-06 | **Missions rail left, attention rail right, ≤ 3 items, panels scroll inside** | **ADAPT** | Rails exist (`.rail`, `.deck .rail` with `aria-label`; the walk measures `railsBeside`). No cap of 3 is enforced anywhere; `rail .panel { overflow-y: auto }` exists so inner scrolling is possible. Needs a cap and a measurement. |
| U-07 | **Docked command bar with three context suggestions** | **ADAPT** | The bar docks (`commandBar.onScreen: true`, `dockedToBottom` measured; baseline `position: relative`). **Three context suggestions do not exist** — nothing derives suggestions from live state. |
| U-08 | **Page never scrolls and nothing is clipped** | **REBUILD** | `scrolls False` at all three viewports — but per **F-01** that reading is produced by `overflow: hidden` on `body`, so it cannot distinguish "fits" from "clipped". The gate as it stands is not evidence. |
| U-09 | **390×844 purpose-built layout** | **ADAPT** | Partially built: `body[data-layout="mobile"]` declares a 56 px header and the walk measures `nav.atBottom` and stacked cards. But **horizontal overflow at 390 is unmeasured**, and the header target for the phone in Step B is 44 px against a measured 56. |
| U-10 | **Five modes differ in structure and density, not colour** | **ADAPT** | The walk's gate requires 3 of 5 properties to differ — but the five are `palette`, `density`, `motion`, `shape`, `surface`, and only `density` is structural. Three-of-five can be satisfied by `palette + motion + surface`, i.e. **entirely by colour and motion**. Structural difference is not currently required, let alone proven. |
| U-11 | **All text contrast ≥ 4.5:1** | **KEEP** | Worst measured **6.77:1 at `#briefing-status`** across all three viewports at `2f9fb0d`, against a 4.5 floor. The audit is real rather than nominal: `t32:94` computes `contrastChecked` by summing `entry.checked` over every sampled run, and the same spec carries `failures: []`. Sample size is **1,290** by construction — 43 selectors (`t32`'s own list) × 30 runs — **not** the larger figure quoted for a broader run; the smaller number is the one this head supports, and it is stated rather than inflated. Ledger L-02 restored `#btn-hud-overlay-toggle` to the sample during T-46, so the list is not silently shortened. |
| U-12 | **Lockdown overrides every mode** | **KEEP** | Asserted in the real browser, not the source: `t31` invokes `/api/safety/lockdown` (`t31:270`), waits for `document.body.dataset.coreState === 'lockdown'` (`:278`), asserts `data-mode="lockdown"` (`:280`), records `modeLockedByLockdown = true` (`:281`), then waits for the state to clear (`:294`) and records the release. Real refusal codes on the API side. |
| U-13 | **All existing capabilities remain reachable** | **KEEP (guard)** | 15 `data-view` surfaces: approvals, cognition, conversations, council, deck, documents, integrations, memory, missions, presence, reasoning, sentinel, system, tasks. Step B's cutover must prove this set is still reachable — recorded here as the list to check against. |
| U-14 | **Workshop is a text form** | **ADAPT** | It is. The map view exists (`t46` reads `workshop sheet … nodes 3 links 2`, zoom, pan, selection) but composition input is a form of text fields. The vision wants ordinary requests; the capability is sound, the input surface is not. |

---

## §5 · Phase 2 capabilities (addendum item 2)

**None of these is RETIREd.** Each is measured working, and the deficit attributed to it is a *scheduling*
deficit (C-01…C-05), not a fault in the capability.

| # | Capability | Class | Measured evidence at `2f9fb0d` |
| --- | --- | --- | --- |
| P-01 | **Git executive** | **KEEP** | Not re-walked at `2f9fb0d` beyond confirming its surface is live: the t46 fan-out reads `git/checkpoints` on the real deck, and `t43` is one of the 15 selected spec files. Recorded as **verified by its own spec, not re-measured this pass** — stated rather than implied. |
| P-02 | **Checkpoints** | **KEEP** | Same basis as P-01: live in the t46 fan-out; restoration is asserted by `t43`, which was green at the audited head. Not re-measured this pass. |
| P-03 | **Process / port inspector** | **KEEP** | Same basis: `t37` walks `system.inspect_ports` / `system.inspect_processes`; green at the audited head. Not re-measured this pass. |
| P-04 | **Playbooks** | **KEEP** | Measured in `t45` at this head: the panel lists **three templates** (`t45:316`), and a run completes with all three steps `verified` (`t45:359`) — asserted on step status, not on a label. |
| P-05 | **Watchpoints** | **ADAPT** | The mechanism is correct and proven: `t45:430` waits for a real watchpoint to reach `data-wp-state="breached"` against a real reading (`apex_rss_mb gt 1` breached by any running APEX, `gt 999999` nominal — `t45:14`). What is missing is that it cannot fire unprompted (C-05). Adapt = schedule it; the watchpoint itself is not broken. |
| P-06 | **Standing orders** | **ADAPT** | Correctly governed, measured: a forbidden capability is refused with **403** and code `STANDING_ORDER_CAPABILITY_FORBIDDEN` (`t44:374`, `t44:375`; the code constant also exists at `standing-orders.js:87`). Like P-05 it cannot fire unprompted. Adapt = schedule it. |

---

## §5a · MEASURED at Step A (2026-12-01) — the numbers the gates produced

These are the first measurements of the four things the brief asked for and the walk never took. Run
`46821662583`, head `9186429`, real Edge 158, on the real deck.

| Viewport | Visible interactive (≤15) | Core diameter vs min(52vh,38vw) | Ratio | Area vs largest other | Clipped | bodyClamped |
| --- | --- | --- | --- | --- | --- | --- |
| 1600×900 | **22** | 544 px vs 468 px | **1.162** | **0.811** | 80 | `true` |
| 1280×720 | **21** | 425 px vs 374 px | **1.135** | **0.751** | 96 | `true` |
| 390×844 | **21** | 351 px vs 148 px | **2.368** | **0.552** | 16 | `true` |

### The three findings these numbers produce

**1. The interactive count is 22/21/21 against a ceiling of 15.** U-05 estimated from 128 interactive tags
in the markup that ~90 % would have to go. The measured first screen is 22, so the deck must lose **7
controls at desktop (32 %)** and 6 at the phone — a real change, but far smaller than the markup count
implied. This is why measuring rather than inferring from source matters: the estimate was wrong by a
factor of three.

**2. The Core is LARGER than the brief's own target, not smaller.** U-04 assumed the Core needed to grow
to reach `min(52vh, 38vw)`. The measurement says the opposite: at 1600×900 the Core is **116 %** of the
target, and on the phone it is **237 %**. Applying Step B's rule as literally written would *shrink* the
Core on every viewport. This is recorded as a question for the owner, not acted on — a target that
contradicts its own measurement is a decision, not an implementation detail.

**3. The Core is NOT the largest thing on screen by area.** `areaRatio` is **0.811 / 0.751 / 0.552**: the
largest other element beats the Core by area at every viewport. U-03 flagged that `isWidest` compared
widths only; the area measurement confirms the width gate was measuring the wrong thing. On the phone the
Core has barely half the area of the biggest other box.

**4. F-01 is confirmed in the field.** `bodyClamped` is `true` at all three viewports, with 80/96/16
visible elements painted outside a box that cannot scroll to them. The old no-scroll gate reported
`scrolls False` for all three and called it a pass. This is exactly the blindness F-01 described, now
measured rather than argued.

### Correction, recorded rather than quietly fixed

An earlier revision of this section stated the interactive counts as **76 / 73 / 51**. Those numbers were
**not measured** — they do not appear in any run. The published annotation from run `46826923980` (head
`69421da`, the green run) reads `interactive 22/15 (OVER)`, `21/15 (OVER)`, `21/15 (OVER)`. The figures in
the table above are those measured values.

The error was mine and it is left visible here on purpose: a report that silently rewrites a wrong number
gives a reader no way to know which of its other numbers were checked. Every figure in §5a is now quoted
from the annotation or from `evidence.txt`, and the run id that produced it is named.

### What is enforced and what is not — stated, not implied

**Nothing above is enforced yet.** All four verdicts are *recorded*. Enforcing Step B's layout targets
against today's deck would turn CI red for a layout nobody has built, which would make Step A fail at its
own stated task. The ledger row for each says `recorded, not enforced`, and the summary and `evidence.txt`
carry the numbers so Step B can watch each one change.

The gates themselves ARE proved: `tests/t46-gate-integrity.test.js` drives each function with a
deliberately broken fixture — a clipped panel (7 children cut off, inside a scrolling ancestor), 20
buttons, a 144 px Core, a 600×40 sliver that wins on width and loses on area, and a clamped body with
clipped content — and asserts each returns `ok:false`, with the good shape returning `ok:true`.

## §6 · Open defects

### D-01 · t46-experience failed twice with no annotation — **cause UNKNOWN, not fixed**

Runs **`46681508988`** (head `8acb003`) and **`46695136556`** (head `783d810`) reported
`t46-experience.spec.mjs -> 0 passed, 1 FAILED` and produced **no `t46-experience-pass` annotation at all**.

Established:

- `t46` passed in **ten consecutive runs** before these two (`adf0775` … `ec09f0c`) and in every run after
  (`2f7190e`, `2f9fb0d`). Checked run by run.
- `git diff ec09f0c..8acb003` touches `t44`, the workflow and a report — **not** `t46`. So the first failure is
  not a regression from a t46 edit.
- The publisher's "no summary" branch exits `0`; a failing publisher step therefore means the summary
  **existed and the publisher crashed**, most likely `round()` over a non-numeric ratio.
- Three publisher fragilities were found and repaired (ledger L-11); `writeSummary()` was made total
  (ledger L-09) with a six-shape guard test that fails 4 tests against the old writer.

**Status: OPEN.** Step A item 3 requires reproducing it or recording it here. This row records it. **It is not
described as fixed.** The repairs make a recurrence *diagnosable*; they do not explain these two runs. The
runner log is unreachable from this environment (`gh api …/logs` → 0 bytes), so the cause may never be known
from here.

#### D-01 addendum (Stage B supplementary, 2026-12-09) — **probably explained; non-recurrence is evidence, not proof**

Stage B's flake-hunt found a class of defect in t46 that did **not** exist when these two runs failed, and it
found it by reproducing it: the walk **stops the fixture's server on purpose** to verify the Degraded
transition, and every request the page issues during that window is refused — correctly — because there is no
server. Those refusals (and the browser's own console error for each one) were counted as **product** failures
and failed the walk's final assertion. They land only when the page happens to poll during the outage, which
is why the symptom is intermittent rather than constant. That is defect 6 of §9.3 in `STAGE_B_REPORT.md`,
closed in three channels by ledger **L-100**, **L-101** and **L-103**.

**Labelling, stated exactly: this defect is PROBABLY the explanation, and non-recurrence is evidence, not
proof.** The reasons it is not a proof:

- the two original runs produced **no annotation at all** (that was L-17's bug), so their failure text is
  unknown and cannot be compared with the reproduced one;
- the defect **postdates** those runs in the code I can read — the modules and the outage-verification pass
  were added in Stage B — so it cannot be the cause of them unless the same pattern existed earlier in the
  deck walk, which I have not established;
- t46 has since passed **five of five** in two consecutive flake-hunts (`48257629748`, `48264033604`). That is
  ~10 consecutive green attempts, and a 1-in-5 rate would produce that about once in five hundred. Strong,
  not conclusive.

**What would turn this into a proof:** one recurrence with a readable annotation naming a refusal or reset the
walk caused itself. Until then this row stays OPEN and the label above is the strongest claim the evidence
supports.

---

## §7 · What Step A and Step B must therefore do

Derived strictly from the rows above, not from preference.

**Step A (gates must be trustworthy before Step B relies on them):**

1. Make the no-scroll gate falsifiable — it must fail when content is clipped, not merely when `scrollHeight`
   exceeds the viewport (F-01, U-08).
2. Make panel reachability actually reachability: `scrollHeight > clientHeight` **and** `overflow-y: auto|scroll`
   **and** the last child scrolled into view **and** visible. A panel that clips without a working scroller
   fails (F-02).
3. Add the **visible-interactive counter** (U-05, F-03) and the **Core diameter / area-ratio** measurement
   (U-03, U-04, F-04).
4. Prove each new gate **fails** on a deliberately broken fixture — a clipped panel, 20 buttons, a tiny Core —
   before it is trusted green on the real deck. A gate that has never failed is an untested gate.

**Step B (presentation), targets that differ from today's measurement:**

| Target | Today | Where the gap is |
| --- | --- | --- |
| Header ~48 px, one row | 64 px desktop (no rule at all) | U-02 |
| Core diameter ≈ min(52vh, 38vw) | unmeasured, no rule | U-04 |
| Core is the largest object **by area** | width-only `isWidest` | U-03 |
| ≤ 15 visible interactive on first screen | 128 interactive tags in markup | U-05 |
| Nothing clipped | gate cannot tell | U-08, F-01 |
| 5 modes differ **structurally** | 3-of-5 can be colour + motion | U-10 |
| 390×844: 44 px header, 220 px Core, no h-overflow | 56 px header, h-overflow unmeasured | U-09 |

**Kept untouched by Step B**, because these already meet the vision and carry measured proof: ECP-bounded
actions (C-11), proof of work (C-12), contrast (U-11, 6.77:1 worst), Lockdown override
(U-12), and all six Phase 2 capabilities (P-01…P-06).

---

## §8 · Annotations on prior records

- `reports/T46_EVIDENCE.md` — **complete for what it measured** (2026-12-01). Its §8 statement that no
  screenshot was viewed stands. Annotated here because §4/U-08's reliance on the no-scroll gate is now known
  to be unsound (F-01).
- `reports/T46_EXPERIENCE_BASELINE.md` — **annotated**: the "baseline" column was measured 14 rounds after
  `5a1fd56`, never on it. Status unchanged.
- `reports/TEST_CHANGE_LEDGER.md` — **open** (2026-12-01), 11 rows, 4 findings F-01…F-04.
- `reports/ADR_NATIVE_SHELL.md` — **KEEP** as recorded; `--window-size`, tray and global hotkey remain
  unimplemented and unmeasured on Windows.
- `reports/T30_PROGRESS.md` — **read for this audit**. Its browser-unverified blocker (2026-11-19) is now
  **superseded**: real Edge runs the suites in CI, and `t46` reports 128 gates. The document is not edited;
  this line is the annotation.

---

*Audited at `2f9fb0d`. Next: Step A.*

---

## §9 · UNVERIFIED — the three items Stage C cannot close (2026-11-19, at `532af2c` + Stage C work)

Recorded here on the owner's instruction. **None of these can be closed by a test, a commit or a CI run.** They
close only when a human looks and rules. They stay in this section until then.

| # | Item | What is done | What is missing | Who closes it |
| --- | --- | --- | --- | --- |
| **UNV-1** | **A-REV item 5 — the Core's glow/bloom and ring z-depth** | **Built** (L-118): depth derived from ring position, a static blurred copy beneath the rings clipped to the Core's disc, 4 new gates, 155/155 scene gates, `npm test` 4710/4708/0/2. The `viewBox`, SVG count and Core box are unchanged, so no geometry gate moved. | **The visual judgement.** Whether the result reads as a lit lens or as a smudge is not answerable from code. No browser here (`resolveBrowser()` → `executable: null`) and CI screenshots have never been opened. | Reviewer or owner, by looking. |
| **UNV-2** | **The phone layout ruling** | Measured and asserted: two half-width rails with snap strips that scroll and bring the last card into view (`B4`), geometry only. Deviation from the brief's full-width swipeable strip recorded in S4.2 with the CSS rationale quoted. | **A ruling.** The reviewer has not seen it and has not ruled on it. No message, row, commit or report anywhere in this repository records a verdict. | Reviewer. |
| **UNV-3** | **A full scene re-pass at current head** | Individual gates pass at current head; the walk and review artifacts are produced by CI. | **A re-pass a human has actually reviewed** at this head. The last review set that exists was never viewed. | Reviewer or owner. |

### §9.1 · The hard gate this creates

**No Stage D release, and no default-route cutover, until a visual re-pass has happened and ruled on UNV-1, UNV-2
and the overall scene feel.** The cutover retires 138 gates; it does not happen on a look nobody has verified.
This is the owner's instruction and it is recorded here as a condition on later stages, not as a note.

---

## §10 · CORPUS PROVENANCE — `heldout.json` is CONTAMINATED, and only citable with that label

**Recorded 2026-11-19 on the owner's instruction. The file is not edited; its status is.**

| Field | Value |
| --- | --- |
| File | `tests/corpus/heldout.json` (61 phrases, 19 capabilities) |
| sha256 | `a6f14768e9c7de59536131fb4186a5829b690c93b91d7d4a7c5afdf46ad18967` |
| Frozen at | `dc0c427` — committed **before any matcher code existed** |
| Authorship | **same-author**: written by the same author as `dev.json`, in the same session |
| Status | **CONTAMINATED** |
| Ledger row | **L-126** |

### Why it is contaminated

It was frozen correctly and it has never been edited — the D0 hash gate proves that, byte for byte. Contamination
happened **after** the freeze, in D2: the heldout failures were **read**, and their root causes were **fixed**. Once
a failing case has been looked at and repaired, it is no longer a test of generalization; it is a test of a fix that
was written to satisfy it.

The specific repairs made after reading heldout failures include the word-level scorer (which fixed `verify the
workshopp`-class typos generally) and the `needs-model`/`CONFIDENCE_FLOOR` boundary. Each was a correct fix, and each
means the phrase that prompted it can no longer be counted as evidence that the layer generalizes.

### The citation rule

**The 60/61 (98.4%) heldout figure may be quoted ONLY with all three labels attached:**

> **"60/61 — same-author, CONTAMINATED (failures were read and their causes fixed during D2), optimistic."**

Stated without those labels it overstates what was measured. It is not an independent pass rate and it is not
evidence that the layer understands a stranger's phrasing. It remains valuable as a **regression** figure — the
behaviour on those phrases is pinned, and it must not get worse.

### What would replace it

`tests/corpus/owner.txt` — the owner-supplied set, scored by `tools/score-owner-set.mjs` against answers the owner
supplies separately, and **not tuned against once received**. Until that file exists, the honest report line is:

> **owner set: NOT RECEIVED**
