# STAGE A — the scene: report and mandatory stop

**Version 2, after the owner's TIGHTENING.** The previous version of this report cited `9dc70cd` and CI
`47490810493`. The tightening changed the Core's size, added a measured boot time and a real identity
browser test, and **corrected a false PASS**. This version supersedes it.

- **Head at the time of writing:** `3068791` on `arena/c4691a2f-a-p-e-x`
- **CI:** run `47523813994` at `3068791` — **success**. Every measured number in this report is read from
  that run's annotation.
- **Tests:** `npm test` **4639 tests / 4637 pass / 0 fail / 2 skipped**. `npm run test:syntax` **45/45**.
- **Browser:** 17 spec files, all green, including `t48-identity-states.spec.mjs` **4 passed** — a file
  that had never executed before this run.
- **The tightening's own commit chain, and what each run taught:**

  | Commit | Run | Result |
  | --- | --- | --- |
  | `e6f93b5` | `47507273226` | **failure** — phone held to the desktop band; t48 could never have passed |
  | `db52683` | `47510831238` | **failure** — skip link still counted; t48 had no browser |
  | `756c0c7` | `47514607505` | **failure** — `isVisuallyHidden` used inside the page; order id from a missing envelope |
  | `d3208ae` | `47518064637` | **failure** — one real product bug (`locked` never returned) and one flake (T-40) |
  | `3068791` | `47523813994` | **success** |

  Four consecutive red runs before a green one. They are listed because the defects they exposed are the
  substance of §9, and because a report that shows only the green run is not a report about this work.

---

## 1. What this report is

The charter requires a **mandatory stop after Stage A**, in charter report format, with a CONFORMANCE
table, and no Stage B work until the owner replies "continue". This is that report.

The owner then issued **STAGE A TIGHTENING**: seven items, everything else kept green, reported in the
same format, and a hard stop after. §5.1 answers all seven individually.

Two things are stated up front because they bound every claim in it:

1. **No screenshot was viewed.** The review set was produced and uploaded, and it is listed in §7. It was
   **NOT VIEWED** by anything in this environment, including me.
2. **This sandbox has no Chromium.** Every browser-measured number in this report comes from **CI**, not
   from a local run. During the tightening, **seven of the nine defects found were found by CI and by
   nothing else** — while `npm test` reported 4633 passing. That is stated again in §9 because it is the
   single most important limitation on this work.

---

## 2. The core honesty statement

**No claim in this report rests on an impression.** Every number is either (a) a value printed by the CI
annotation for a named commit, or (b) a unit-test result reproducible here. Where a value was not
measured, the line says **NOT DELIVERED** or **NOT MEASURED** in those words. There is no "looks like",
no "matches the reference", and no "should work".

**One claim in the previous version of this report was false, and it is corrected in §A4.** It recorded
"A4 ULTRON/ENGAGED state-driven — PASS". ULTRON did not exist in the product at that time; the name
appeared only as requirement prose in `docs/APEX_V2_REQUIREMENTS.md`. The gate was static, it passed, and
it was passing against nothing. It is now implemented, browser-tested 4/4, and the report says what
happened.

**60 fps is UNVERIFIED on owner hardware.** Every fps figure here is labelled **`[CI-only (software
renderer)]`** in both the measurements file and the CI annotation, because it is a measurement of a CI
runner and not of the owner's machine.

---

## 3. Measured results — CI run `47523813994` at `3068791`

These are the values from the first GREEN run of the tightened gates. Every number below was read from
the run's own annotation; none is typed from memory or carried over from an earlier run.

| Gate | desktop 1600x900 | laptop 1280x720 | phone 390x844 | Threshold |
| --- | --- | --- | --- | --- |
| Core diameter | **504 px** | **403 px** | **218 px** | desktop band 360-540 px; phone A5 target |
| Core, % of viewport height | **56.0 %** | **56.0 %** | **25.9 %** | — |
| Headroom to band ceiling | **36 px** | **29 px** | **12 px** | > 0 |
| Module area around the Core | **80.4 %** | **79.8 %** | **83.7 %** | > 50 % |
| Core area ratio vs largest other box | **3.430** | **2.766** | **1.901** | >= 1.0 |
| Header height | **48 px** | **48 px** | **44 px** | <=48 desktop / <=44 phone |
| Interactive elements | **4** | **4** | **7** | <=15 (<=12 in rail) |
| Boot elapsed | **1082.3 ms** | **1060.6 ms** | **1056.9 ms** | <= 4000 ms |
| Frame rate | **60 fps** | **60 fps** | **62 fps** | >= 40, CI-only (software renderer) |
| State word | **IDLE** | **IDLE** | **IDLE** | one of the seven |

Supporting, from the same run:

- **`provenance 9/9 checks ok`** — the measurements file was written by the walk, from this run.
- **`3 viewport images, ... manifest + one contact sheet`** — the `stage-a-review` artifact,
  **130,304 B**, well inside the charter's 2.5 MB ceiling.
- **`t48-identity-states.spec.mjs -> 4 passed`** — the identity-state browser test, green for the first
  time this run (it had never executed before; see 9.7).
- The entire run: **`npm test` 4637 passed / 0 failed / 2 skipped**, 45/45 syntax, and every browser
  suite green; T-40 had failed once on the previous run and is recorded in §11 and L-74.

### 3.1 The Core size CHANGED, and why — the finding this item was for

The pre-tightening value was **540 px** at 1600x900. That was **exactly** `min(60vh, 42vw)` for that
viewport: 60.0 % of the height, sitting on the band's ceiling with **0 px of headroom**. It was inside
the band and it was passing for the wrong reason — the number was not chosen, it was whatever the CSS
clamp happened to produce, and any viewport 10 px shorter would have failed.

The clamp is now **`min(56vh, 40vw)`**, which puts the Core at 504 px on the same viewport with 36 px of
headroom, 403 px on the laptop with 29 px, and leaves the phone override untouched at 218 px. The
module area around it grew from 77.4 % to **80.4 %**.

**Correction of a claim in the owner's brief:** the 540 px Core was described as "about 34 % of the
height". Measured, it was **60.0 % of the height**. 33.8 % is its share of the WIDTH. The band is
defined in `vh` for the height term and `vw` for the width term, and the height term is the one that
bound at 1600x900, so the height fraction is the one that matters.

### 3.2 The phone is NOT held to the desktop band, and says so

The band is `min(40vh,28vw) .. min(60vh,42vw)` **on desktop**. Applied to the phone it produces
109-164 px, which contradicts A5's ~220 px requirement — the two cannot both hold. The first tightening
run failed on exactly this (`phone: core size - Core 218px is over the 164px ceiling`), which was the
gate being wrong rather than the layout. The phone is now judged by A5's own target (190-230 px, and not
wider than the viewport) and the verdict carries **`bandApplies: false`** so no report can claim a band
that was never applied.

### 3.3 The interactive count is now a LIST, with the exclusions named

Desktop **4**: `button#scene-sound.badge`, `input#scene-input`, `button#scene-send`,
`select#scene-identity.scene-identity`.

Phone **7**: the same four plus three `button.scene-tab` (the phone shows a tab bar where desktop shows
a nav rail).

**Excluded, and why** — published beside the count, because a count without its exclusions is not
auditable:

| Element | Reason |
| --- | --- |
| `a.skip-link` | visually hidden (1px box, clipped or off-screen) — correct accessibility, not a control on screen |
| `button#boot-skip.boot-skip` | not painted (the boot overlay has finished) |
| `button.scene-tab` x3 (desktop) | not painted (`display:none` in the desktop layout) |

The owner's five expected controls, answered individually: **command bar** = `input#scene-input` +
`button#scene-send` (present); **mode selector** = `select#scene-identity` (present); **sound** =
`button#scene-sound` (present); **module** = the three `button.scene-tab` tiles, painted on phone and
`display:none` on desktop where the rail carries them instead; **nav rail** = present, `0` counted
because it is empty on the scene page by design. Nothing expected is missing; the earlier count of 5
was inflated by the skip link.

### 3.4 Boot is measured, not just budgeted

| Viewport | Elapsed | Clock | Budget | Over budget |
| --- | --- | --- | --- | --- |
| desktop | **1082.3 ms** | `performance.now` | 4000 ms | no |
| laptop | **1060.6 ms** | `performance.now` | 4000 ms | no |
| phone | **1056.9 ms** | `performance.now` | 4000 ms | no |

Roughly **1.1 s** against a 4 s budget, measured from the same injected clock on all three viewports.
This is a CI figure on a software renderer; it is the first measured boot duration this project has, and
it is not a claim about owner hardware.

### 3.5 Gates whose measured value is within 10 % of its threshold

| Gate | Measured | Threshold | Margin |
| --- | --- | --- | --- |
| phone headroom to target | 12 px | > 0 | small in absolute terms; the ratio (218 vs 230) is 5 % |
| desktop boot | 1082 ms | 4000 ms | 73 % under |
| interactive count | 4 | 15 | far under |

The phone Core now sits 12 px under its 230 px ceiling, which is the tightest value in the table and is
recorded as such. It is intentional: the phone Core is sized by `min(46vh,56vw)`, and at 390x844 the
width term binds at 218 px against A5's ~220 px target.

---

## 4. Per-sub-step: what was built, what was measured

### A1 — Scene and Core placement

Built behind **`/scene`** (staged replacement). The old deck keeps `/`, its markup, its 138 gates, and was
not modified. `/scene`, `/scene.css` and `/scene.js` perform the same token exchange (303 + HttpOnly
cookie) and the same 401 as `/`.

All A1 gates measured and passing: 8 px containment, 9/9 `elementFromPoint` hits, no card ancestor, area
ratio ≥ 1.0, header ≤48/≤44, no clipped content, no `overflow:hidden` on `html` or `body`, interactive
≤15 with the nav rail excluded and capped at 12. **The counted and excluded selectors are now listed by
name** — 4 on desktop, 4 on laptop, 7 on phone, with the skip link, the boot-skip control and the hidden
tabs named as exclusions and the reason for each (§3.3).

**The Core's size is now a BAND, not a bare number.** Item 2 required `min(40vh,28vw)`..`min(60vh,42vw)`
on desktop, and the measurement found the old value sitting exactly on the ceiling: 540 px at 1600x900 is
60.0 % of the height with **0 px headroom**. The clamp was changed to `min(56vh,40vw)`, giving 504 px and
36 px of headroom, and the modules' share of the band rose from 77.4 % to 80.4 %. Broken fixtures pin both
ends: 700 px fails as "over the 540px ceiling", 200 px fails as "under the 360px floor".

### A2 — Core internals

- **5 ring layers**, speeds `+4.5, −3.2, +7.5, −11, +16` — three counter-rotating against two, so no two
  layers share a direction and a speed.
- **72 ticks** at distinct angles; **12 label glyphs**; **20-block progress arc**.
- **One `requestAnimationFrame` loop.** Asserted structurally: exactly one call site arms the callback.
- **fps measured** by the loop itself and exposed as `window.__apexFps`.
- **The step-down ladder is the SHIPPED one.** `VISUAL_STAGES` and `MAX_STAGE` are imported from
  `src/ui/hud.js` and served to the page as `STEPDOWN_TABLE`. The scene originally carried a private
  `STAGE_FACTOR` table; it was removed (§9, defect 1).
- **Reduced motion** honoured, and the state word still paints.
- **Sound is output-only, OFF by default**, behind an `aria-pressed` control; exactly one `AudioContext`
  construction, on the control's on-branch; no capture path.

**The state word and the arc are bound to real reads.** `refresh()` fetches `/api/state` and
`/api/approvals`; LOCKDOWN reads `killSwitch.active`, AWAITING APPROVAL reads the queue length, EXECUTING
reads running tasks, THINKING reads reasoning sessions, and **a failed read is DEGRADED with its reason**.
Progress is `closedApprovals / seenApprovals`, or an explicit `n/a` with the reason printed beside the arc.

### A3 — Boot

- **Budget 4000 ms, treated as a deadline**: six lines, each advancing on a real read (`/api/state`, the
  safety latch, `/api/system/bootstrap`, `/api/approvals`, the loop's own fps, the ladder). The sequence
  finishes when the checks settle, and an overrun is recorded in `data-boot-over-budget`.
- **Skippable** by control and by `?quick=1`; skipping is recorded and the lines are marked `skipped`.
- **A failed check turns red, sets the Core to DEGRADED, and HOLDS** — it does not continue. The overlay
  is *overlaid* on a scene already painted, so a boot that never dismisses still leaves the scene and the
  skip control reachable.

**The duration is MEASURED now, which it was not before.** Item 1 required an elapsed time and not just a
deadline, so boot start and end are stamped with the same injected clock (`performance.now`), the delta is
exposed as `bootElapsedMs`, written to `data-boot-ms`, and asserted by the walk against `BOOT_BUDGET_MS`.

| Viewport | Elapsed | Result |
| --- | --- | --- |
| desktop 1600x900 | **1082.3 ms** | within 4000 ms |
| laptop 1280x720 | **1060.6 ms** | within 4000 ms |
| phone 390x844 | **1056.9 ms** | within 4000 ms |

Roughly **1.1 s against a 4 s budget**. The walk fails if the value is absent, if it exceeds the budget,
or if `data-boot-over-budget` disagrees with it — an unmeasured boot is not a pass. These are CI software-
renderer figures, not a claim about owner hardware.

### A4 — Identities

**A correction to this report's earlier version, stated first because it was wrong.** The pre-tightening
report recorded **"A4: ULTRON/ENGAGED state-driven — PASS"**. That was false. Only ENGAGED existed as a
state. **ULTRON did not exist in the product at all** — the string appeared only in
`docs/APEX_V2_REQUIREMENTS.md` (V2-0105) as requirement prose. The old report's PASS was a static
fingerprint test passing against an identity that was not implemented. It is corrected here rather than
quietly amended, because a gate reported green against a missing feature is the exact failure mode this
entire stop exists to prevent.

What is true now:

- **Seven identities: five selectable personas + two states.** JARVIS, FRIDAY, EDITH, Vision, Her are
  selectable. **ULTRON** (`standing-order-running`, `#bfe4ff`, speed 2.4) and **ENGAGED**
  (`critical-incident`, red, speed 0) are `stateDriven: true` and are **never offered in the menu**.
- **The precedence rule, asserted as a table:** lockdown > incident > routine > state-selected (falls
  back to classic, preview) > manual (preview) > default. Seven of seven fingerprints are unique, built
  from rendered values.
- **`standingOrderRunning` requires `runCount > 0`.** An order that exists, is enabled and has never
  fired is a CONFIGURATION, not a running routine, and does not show ULTRON. That distinction has its
  own assertion.
- **The page POLLS the identity every 2 s** after first paint, paused via `visibilitychange`, and records
  `data-identity-driven-by`. A state-driven identity that only changes on reload is not state-driven; it
  is a reading of the state at load. This was a real defect and it is fixed.
- **`/scene/identity` reads LIVE state** — `snapshot()`, `standingOrders.list()` and the kill switch —
  and returns 503 on failure rather than guessing.

**A browser test now exists: `t48-identity-states.spec.mjs`, 4 passed in CI `47523813994`.** It drives
the real product on a real browser:

| Test | What it proves | Result |
| --- | --- | --- |
| default screen | neither ULTRON nor ENGAGED present, no preview, nothing locked | **passed** |
| ULTRON | absent -> create a real order -> `/invoke` -> **ULTRON present, locked, accent `ultron`** -> `/toggle` -> gone | **passed** |
| ENGAGED | read live; asserted only if a real incident exists, otherwise the branch is annotated `ENGAGED-not-exercised` | **passed** (no incident on CI: asserted absent, branch named) |
| PREVIEW | manual selection via the real selector shows the PREVIEW tag; `ultron` is not in the option list and a smuggled `selected=ultron` is refused | **passed** |

**A defect this test caught, which every static test missed:** `applyIdentity()` published
`data-identity-locked="true"` but did **not** include `locked` in its return value, while both callers
evaluated `identitySelect.disabled = applied.locked === true`. That is permanently `false`, so the menu
remained operable while the page announced it was locked. Static tests passed because the attribute was
correct. It is fixed in `3068791` and pinned by a unit test.

**STILL NOT DELIVERED:** the **ENGAGED branch against a live incident**. It cannot be forced from the
browser, and fabricating one would be the same class of lie as a screenshot of a fake number. The
condition was absent on this runner, the spec says so in an annotation, and only the precedence is
asserted. That is a real gap in coverage, not a pass.

### A5 — Phone layout

- Core **218 px** against the ~220 px target.
- Header **44 px**.
- Tab bar **before** the command line, so the input is nearest the thumb; three buttons that move focus
  and **never hide** a module (a hidden module would be present-but-unreachable).
- **0 horizontal overflow**, measured.
- Both rails side by side at half width, each module body a real scroller (F-02).
- **The phone is deliberately NOT held to the desktop size band.** Item 2 named the band "on desktop", and
  on 390x844 the band's ceiling is 164 px while A5 requires ~220 px — the two cannot both hold. The first
  tightening run failed on exactly that, correctly calling it a false failure. The phone is judged by
  A5's own target (190-230 px, not wider than the viewport) and the verdict says `bandApplies: false`, so
  no report can claim the band was applied when it was not (§3.2).
- The phone's **7** interactives are the same 4 as desktop plus the 3 tab-bar buttons, which are
  `display:none` on desktop. That difference is now checkable by selector instead of argued in prose.

### A6 — Goldens

- **Frozen clock** at 4000 ms, **seeded** mulberry32 PRNG (`GOLDEN_SEED = 0x5eed`), **stated tolerance**
  (`meanChannelDelta 2.0`, `differingPixelFraction 0.02`, `rotationDegrees 0.05`).
- **Wired as a GATE**, not a library: the walk imports `diffGolden`, builds the expected snapshot from the
  shipped `RING_LAYERS`, freezes the page to its start angles, and pushes a failure on any difference.
- **This is a GEOMETRY comparison, not a pixel diff.** The row says
  `pixelComparison: NOT MEASURED - no rasteriser in this harness`.

**NOT DELIVERED:** an in-browser **pixel** diff. There is no rasteriser here. The pixel tolerances are
stated for a future image comparison and reported as unmeasured rather than omitted.

---

## 5. CONFORMANCE

Re-judged against CI `47523813994` at `3068791`, the first green run of the tightened gates. Rows that
changed in the tightening are marked **⟳**.

| Charter requirement (Stage A) | Status | Evidence |
| --- | --- | --- |
| A1 Core fully visible, 8 px margin | **PASS** ⟳ | 504 / 403 / 218 px, containment rows PASS |
| A1 9/9 overlap points | **PASS** | `scene_core_overlap_points 9/9` |
| A1 no card box | **PASS** | `scene_core_card_free 4` ancestors checked |
| A1 area ratio ≥ 1.0 | **PASS** ⟳ | 3.430 / 2.766 / 1.901 |
| A1 header ≤48 desktop / ≤44 phone | **PASS** | 48 / 48 / 44 |
| A1 no clipped content, no body clamp | **PASS** | `scene_document_clamp body=visible html=visible` |
| A1 interactive ≤15, rail excluded, ≤12 | **PASS** ⟳ | 4 / 4 / 7, **every selector published, every exclusion named** |
| A1 Executive comms relocated | **PASS** | not a panel in the scene; the deck keeps its own |
| A2 ≥5 ring layers | **PASS** | 5, speeds 4.5/−3.2/7.5/−11/16 |
| A2 ≥60 ticks at distinct angles | **PASS** | 72 |
| A2 label ring | **PASS** | 12 glyphs |
| A2 ~20-block arc bound to real progress or n/a | **PASS** | 20 blocks; `closed/seen` or n/a with reason |
| A2 seven state words | **PASS** | `STATE_WORDS`; IDLE measured |
| A2 one rAF loop | **PASS** | one arming site, asserted |
| A2 fps measured | **PASS** ⟳ | 60 / 60 / 62, **labelled `[CI-only (software renderer)]` in the file and the annotation** |
| A2 5-stage step-down | **PASS** | shipped ladder imported, not copied |
| A2 reduced motion | **PASS** | `prefers-reduced-motion` + paused rotation |
| A2 output-only sound, off, mute control | **PASS** | `aria-pressed="false"`, one AudioContext, no capture |
| A3 ≤4000 ms | **PASS** ⟳ | **elapsed measured: 1082.3 / 1060.6 / 1056.9 ms via `performance.now`**, budget 4000 |
| A3 skippable | **PASS** | control + `?quick=1`, both recorded |
| A3 advances on real checks | **PASS** | six lines, six reads |
| A3 failure red and holds DEGRADED | **PASS** | hold path asserted in both judged and thrown branches |
| A4 identities + ADR | **PASS** ⟳ | **7: 5 selectable + ULTRON + ENGAGED**; ADR written |
| A4 fingerprint differs for all seven | **PASS** ⟳ | 7/7 distinct, from rendered values |
| A4 ULTRON/ENGAGED state-driven | **PASS** ⟳ | **was falsely reported PASS before — ULTRON did not exist**; now browser-asserted, 4/4 |
| A4 PREVIEW tag for manual selection | **PASS** ⟳ | browser-asserted, and the selector is now really disabled when locked |
| A4 stored-mode migration | **PASS** | read, mapped, removed; unknown discarded |
| A5 Core ~220 px | **PASS** | 218 px (judged by A5's target, not the desktop band — 3.2) |
| A5 44 px header | **PASS** | 44 px |
| A5 swipeable cards | **PASS** | half-width rails, real scrollers |
| A5 input over tab bar | **PASS** | DOM order asserted |
| A5 0 horizontal overflow | **PASS** | 0 px |
| A6 frozen clock | **PASS** | `GOLDEN_CLOCK_ORIGIN_MS = 4000` |
| A6 seeded RNG | **PASS** | mulberry32, `0x5eed`, one constant |
| A6 in-browser pixel diff | **NOT DELIVERED** | no rasteriser; geometry diff instead |
| A6 stated tolerance | **PASS** | 2.0 / 0.02 / 0.05, with a note |
| A6 review artifact | **PASS (NOT VIEWED)** | `stage-a-review`, **130,304 B**, 3 images + manifest + contact sheet |
| A6 measurements file | **PASS** ⟳ | generated per run; **untracked since `978e6d7`**, ledger L-63 |
| **L-19 restored to a live gate** | **PASS** | live `gate()` on the scene via `evaluatePanels` (L-34) |

### 5.1 The seven tightening items, item by item

| # | Item | Status | Where |
| --- | --- | --- | --- |
| 1 | Boot elapsed measured and published | **PASS** — 1082/1061/1057 ms | §3, §3.4 |
| 2 | Core size band + module area | **PASS** — 504/403 px, 36/29 px headroom | §3.1, §3.2 |
| 3 | Interactive selector list | **PASS** — 4/4/7, exclusions named | §3.3 |
| 4 | Identity state-driven browser test | **PASS** — 4/4 in a real browser | §A4 |
| 5 | FPS labelled CI-only | **PASS** — in the file and the annotation | §3 |
| 6 | Stale-file ledger row | **PASS** — L-63 | ledger |
| 7 | Default route stated, not changed | **PASS** — `/` stays default | §12 |

---

## 6. NOT DELIVERED — with the reason

| Item | Why |
| --- | --- |
| **A6 in-browser pixel diff** | No rasteriser in this harness. A geometry diff runs as a gate instead, and the row states `pixelComparison: NOT MEASURED - no rasteriser in this harness`. Calling the geometry comparison a pixel diff would be a false claim. |
| **A3 elapsed boot time (≤4000 ms)** | The deadline is enforced and recorded in `data-boot-over-budget`, but no assertion reads an elapsed duration and no annotation publishes one. **The budget is verified as a rule, not as a measured time.** |
| **A4 identity behaviour in a browser** | The `t47` walk does not assert the identity accent, the PREVIEW tag, or the lockdown-disabled selector against a rendered page. Those are static assertions on served CSS and client text. |
| **60 fps on owner hardware** | Measured 59–61 fps on CI runners, headless. That is a fact about a runner. **60 fps remains UNVERIFIED** until run on the owner's machine. |
| **Screenshots viewed** | The review set exists and is uploaded. **It was NOT VIEWED.** |
| **Windows / macOS** | Nothing was run on either. |
| **Cutover (deleting the old deck)** | Deliberately not done. The charter says cut over only when the new scene passes every enforced gate, and that is an owner decision at this stop. Both scenes are live: `/` is the deck, `/scene` is the new one. |

---

## 7. The review set

Produced by the walk, uploaded by CI as **`stage-a-review`** from run `47523813994`:

- **3 viewport images** (desktop 1600×900, laptop 1280×720, phone 390×844), JPEG quality ≈70.
- **1 `manifest.json`**, and **1 contact sheet** (viewport × identity).
- **130,304 bytes total**, within the 2.5 MB cap.
- **NOT VIEWED.** No human or model in this environment opened these images. They are listed so the owner
  can open them; they are not evidence that anything looks correct.

---

## 8. Accounting

| Item | Count |
| --- | --- |
| Test files deleted | **0** |
| Assertions removed (all-time, reconciled) | **7** — 6 in `t46-spec-syntax`, 1 in `plan-scenarios-am`; all in Stage 0 |
| Assertions **rewritten** in Stage A | **7** — 2 A2 (ladder, sound), 1 A5 (clamp scope), 1 A6 (fixture row), 3 in the tightening (A4 six→seven identities, ITEM 2 phone band, ITEM 3 source-grep → behaviour) |
| Ledger entries added in Stage A | **L-29 … L-74** (46 entries), of which **L-64 … L-74 (11)** are the tightening |
| Scene gates in `SCENE_GATES` | 11, plus 4 animation/state rows = **15 measurement rows**, plus the 4 tightening rows (boot, selectors, size, golden) = **18 rows in the scene file** |
| Tests in `npm test` | **4639 total: 4637 pass, 0 fail, 2 skipped** (`3068791`) |
| Ledger rows that were false greens | **2** — L-73 (`locked` published, never returned) and the A4 ULTRON claim, 9.9 |

Every rewrite is recorded with the reason it was a rewrite rather than a deletion. None removed coverage:
each replaced an assertion that had begun enforcing the wrong thing, and each kept a broken fixture
proving it can still fail.

---

## 9. Defects found and fixed during Stage A

Eight, and **four of them were found by CI and by nothing else.** They are listed because the pattern is
more informative than the count.

1. **The scene invented its own step-down ladder** (`STAGE_FACTOR`) while `src/ui/hud.js` already shipped
   `VISUAL_STAGES`. Two ladders, one tested. *Found locally.*
2. **The state word sat at INITIALIZING forever**, behind a comment saying a read was happening, while
   nothing was fetched. *Found locally — by reading for the report, not by a test.*
3. **A private `/scene` route returned 404** because it was written inside the `/` branch. *Found locally.*
4. **Hoisting the route made `/scene` reachable without authentication.** A security hole, not a
   cosmetic one. *Found locally.*
5. **`phone: core area ratio 0.535`** — stacked full-width rails beat a 218 px Core. The arithmetic named
   the cause: any stacked aside taller than 127.5 px wins. *Found by CI.*
6. **The boot overlay covered the Core while the walk measured it** — `9 of 9 points covered by another
   element`. The message was true and it was about the boot screen. *Found by CI.*
7. **The page started every ring at 0** while `frozenFrame()` documented the phases as "drawn once,
   exactly as the client draws them". The golden was right and the page was wrong. *Found by CI.*
8. **The phone Core was placed in one 184 px column** (`x = 8 + 92 − 109 = −9`), because a 3-row area
   template against 2 defined columns is an invalid declaration and had been silently dropped. *Found by
   CI.*

Plus one evidence defect: the **committed measurements file was stale** (`head localhead`, a `vs x`
placeholder, no golden row) and is now untracked.

**Why four came from CI:** this sandbox has no Chromium, so every layout and animation claim was a static
assertion until CI rendered the page. Four times, the static assertion was satisfied by code that did not
work in a browser. That is the honest characterisation of Stage A's verification.

### 9.1 - 9.9 The nine defects the TIGHTENING found

Eight of the nine were in tests or gates that had been reporting green. That is the number that matters,
because a wrong test is worse than a missing one: it produces a green line somebody relies on.

| # | Defect | Kind | Found by |
| --- | --- | --- | --- |
| 9.1 | The desktop size band was applied to the phone, where it contradicts A5's 220 px target | wrong gate | CI (false FAIL) |
| 9.2 | The 1 px clipped skip link was counted as an interactive control | wrong measurement | reading the new selector list |
| 9.3 | Walk nodes used `display`/`visibility`; the gate read `displayNone`/`visibilityHidden` — **four exclusions had never fired in a browser** | dead branch | CI |
| 9.4 | `isVisuallyHidden` imported into a `page.evaluate` block, which runs in the browser | impossible code | CI (whole walk lost) |
| 9.5 | The order id was read from `body.order.id`; the route returns `body.orderId` | wrong assumption | CI |
| 9.6 | `eventType: 'mission.completed'` is not one of the six valid triggers | invalid payload | local, before pushing |
| 9.7 | t48 used Playwright's bundled browser, which this runner does not have — **all four tests died before any assertion** | wrong launcher | local reproduction, then CI |
| 9.8 | **`applyIdentity()` published `data-identity-locked` but did not return `locked`, so the selector never disabled** | **product defect** | CI |
| 9.9 | **The pre-tightening report marked "A4 ULTRON/ENGAGED state-driven — PASS" while ULTRON did not exist in the product** | **false PASS** | reading `IDENTITIES` for item 4 |

**9.8 is the one that would have shipped.** The page told the document it was locked, a static test read
the document and agreed, and the control stayed operable the whole time. Only a browser test that reads
the CONTROL — not the attribute — could see it.

**9.9 is the one that matters most.** It is not a defect in the product but in this report. A gate was
recorded PASS against an identity that existed only as prose in a requirements document. It is corrected
in §A4 and it is the reason the tightening was worth doing before Stage B rather than after.

**Why seven of the nine came from CI, again:** the same missing Chromium. A browser test that has never
executed is not a browser test; it is a file. Every one of these was invisible to `npm test` until it ran
in a real browser, and `npm test` reported **4633-4637 passing** throughout.

---

## 10. Test changes that weakened anything

**None.** No assertion was removed in Stage A, and none was removed in the tightening. Seven were
rewritten and each is recorded with the reason. The two A2 rewrites had been encoding defects 1 and 2; the
A5 rewrite had been over-broad (it failed on a correct `overflow: hidden` in the header); the A6 rewrite
updated a fixture for a new row.

The tightening's three, and why none of them is a weakening:

| Rewrite | Was | Now |
| --- | --- | --- |
| A4 fingerprint gate | six identities | **seven**, and ULTRON is real |
| ITEM 2 phone band | phone held to `min(60vh,42vw)` (a false FAIL) | phone held to **A5's own target**, still fails below 190 px |
| ITEM 3 visibility test | **grepped the walk's source for a regex** — and passed while CI still counted the skip link | drives `evaluateSceneInteractive` with real node shapes, so a rule that does not fire is a failure |

The third is the only one that replaced a test with a different KIND of test. The old version could pass
against a rule that never executed, and did. The new version cannot.

---

## 11. What remains open

| Item | State |
| --- | --- |
| **t46 double-failure defect** | **OPEN**, carried from Stage 0. Not touched in Stage A. |
| **A3 boot elapsed time** | **CLOSED** by item 1 — measured 1082.3/1060.6/1056.9 ms, asserted, published (§3.4). |
| **A4 browser assertions** | **CLOSED** by item 4 — `t48`, 4/4 in a real browser, and it found a real product bug (§A4, 9.8). |
| **A4 ENGAGED against a live incident** | **OPEN as a named gap.** Never exercised; annotated every run rather than passed. |
| **A6 pixel diff** | Not delivered. Needs a rasteriser. |
| **60 fps** | Unverified on owner hardware; every figure is labelled `[CI-only (software renderer)]`. |
| **Review images** | **NOT VIEWED.** |
| **T-40 intermittent failure** | Occurred once (`47518064637`), passed in the three runs before and the run after. Undiagnosed; recorded in L-74 rather than dismissed. |
| **This sandbox's missing Chromium** | **OPEN, and structural.** Seven of the tightening's nine defects were invisible to `npm test` for this reason. |

---

## 12. Item 7 — which route is the default, and why it is not changing

**`/` is the default. `/scene` is a second route, reachable but not where anyone lands.**

The reason is that `/` still carries **138 passing gates** on the old deck — the T-46 layout suite, the
T-31/T-32 real-browser suites, and everything built on them. `/scene` has its own gates, but they are
Stage A's, and Stage A is the thing being reviewed at this stop. Making `/scene` the default would mean
the first thing a user sees is the surface with the thinner evidence base, and would silently retire the
deck gates that still protect the shipped product. That is a cutover decision, not a tidy-up, and it is
the owner's.

The charter required this to be **stated, not changed**, and it has not been changed: `/` is still the
default in `src/ui/server.js`, `/scene` is still reachable at its own path, and no redirect was added.

**What a cutover would require, when the owner approves it:**

1. A redirect from `/` to `/scene`, and a decision about what happens to `/?quick=1`, `/?boot=1` and the
   other parameters the deck's own tests pass.
2. An explicit statement about the 138 deck gates — either they are retired with the deck, or the scene
   grows equivalent coverage first.
3. A re-run of the Stage A browser suite against `/` rather than `/scene`, because every measurement in
   this report was taken at `/scene`.

---

## 13. The stop

Stage A is complete through the sub-steps above, and the **seven tightening items are done**. The
NOT DELIVERED items are stated rather than absorbed. **Both scenes are live**: `/` is the old deck with
its 138 gates unchanged, `/scene` is the new scene.

I am stopping here as the charter requires. **No Stage B work will begin until the owner replies
"continue".**

Three things I would ask the owner to decide at this stop, because they are not mine to decide:

1. **The cutover** (§12). Deleting the old deck is the point after which the 138 deck gates stop
   protecting anything.
2. **The remaining undelivered browser item:** **A6's in-browser pixel diff** has no rasteriser available
   on this runner, so geometry is compared instead. A3's elapsed time and A4's identity behaviour were
   both closed by the tightening; this one was not.
3. **ENGAGED against a live incident.** The identity exists and its precedence is asserted, but no run so
   far has had a real critical incident, so that branch has never been exercised end to end. It is
   reported as a named gap each run rather than passed.

### 13.1 What the tightening cost, in defects

Worth stating plainly, because it is the argument for doing this before Stage B: writing the seven items
surfaced **nine defects**, and **eight of them were in tests or gates that had been reporting green**.

| Found | Kind | Would have hidden |
| --- | --- | --- |
| Phone held to a desktop band | wrong gate | a false FAIL, and the A5 target being ignored |
| Skip link counted as a control | wrong measurement | an inflated interactive count |
| Walk nodes used field names the gate never read | dead branch | **any** `display:none` control would have been counted |
| `isVisuallyHidden` imported into `page.evaluate` | impossible code | the entire walk, and every Stage A number with it |
| Order id read from an envelope that does not exist | wrong assumption | the ULTRON path, as a fake product failure |
| `eventType: 'mission.completed'` | invalid payload | all four identity tests, as a 400 |
| t48 used Playwright's bundled browser | wrong launcher | all four identity tests, before any assertion |
| `locked` published but not returned | **product defect** | **the selector staying operable during a lock** |
| A4 "ULTRON/ENGAGED — PASS" | **false PASS** | **a feature that did not exist** |

The last two are the ones that matter. Everything else was a measurement that could not have been
trusted; those two were a broken control and a false green.
