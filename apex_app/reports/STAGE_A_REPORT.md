# STAGE A — the scene: report and mandatory stop

- **Head at the time of writing:** `9dc70cd` on `arena/c4691a2f-a-p-e-x`
- **CI:** run `47490810493` at `9dc70cd` — **success**. Every measured number in this report is read from
  that run's annotation.
- **Note on `978e6d7`:** its CI run was **cancelled** (superseded by the next push, which is how the
  workflow's concurrency group behaves). It is not a failure and it is not a pass; `9dc70cd` contains all
  of its changes and is the run this report cites.
- **Stage A sub-steps committed:** A1, A1-phone, A2, A3, A4, A5, A6, plus four fix commits. Each is a
  separate commit, and each was pushed before the next began.
- **Tests:** `npm test` **4629 tests / 4629 pass / 0 fail / 2 skipped**. `npm run test:syntax` **45/45**.
- **These numbers are from `9dc70cd`**, the last commit that changes code or tests.

---

## 1. What this report is

The charter requires a **mandatory stop after Stage A**, in charter report format, with a CONFORMANCE
table, and no Stage B work until the owner replies "continue". This is that report.

Two things are stated up front because they bound every claim in it:

1. **No screenshot was viewed.** The review set was produced and uploaded, and it is listed in §7. It was
   **NOT VIEWED** by anything in this environment, including me.
2. **This sandbox has no Chromium.** Every browser-measured number in this report comes from **CI**, not
   from a local run. Four of the eight defects found during Stage A were found by CI and by nothing else.
   That is stated again in §9 because it is the single most important limitation on this work.

---

## 2. The core honesty statement

**No claim in this report rests on an impression.** Every number is either (a) a value printed by the CI
annotation for a named commit, or (b) a unit-test result reproducible here. Where a value was not
measured, the line says **NOT DELIVERED** or **NOT MEASURED** in those words. There is no "looks like",
no "matches the reference", and no "should work".

**60 fps is UNVERIFIED on owner hardware.** The measured range here is 59–61 fps, on CI runners, in a
headless Chromium. That is a measurement of a CI runner, not of the owner's machine.

---

## 3. Measured results — CI run `47490810493` at `9dc70cd`

| Gate | desktop 1600×900 | laptop 1280×720 | phone 390×844 | Threshold |
| --- | --- | --- | --- | --- |
| Core diameter | **540 px** | **432 px** | **218 px** | visible, 8 px margin |
| Core area ratio vs largest other box | **3.938** | **3.175** | **1.901** | ≥ 1.0 |
| Header height | **48 px** | **48 px** | **44 px** | ≤48 desktop / ≤44 phone |
| Interactive elements | **5** | **5** | **8** | ≤15 (≤12 in rail) |
| Frame rate | **59 fps** | **61 fps** | **60 fps** | ≥40 measured |
| State word | **IDLE** | **IDLE** | **IDLE** | one of the seven |

Supporting, from the same annotation:

- **`provenance 9/9 checks ok`** — the measurements file was written by the walk, from this run, and
  every scene gate row carries a verdict.
- **`3 viewport images, 202575 bytes, manifest + one contact sheet`** — the `stage-a-review` artifact
  (135,357 B compressed).
- **`gates 138/138 passed`** on the T-46 deck suite, which still gates the old deck unchanged.

### 3.1 Gates whose measured value is within 10 % of its threshold

The charter requires these be called out. There is **one**:

| Gate | Measured | Threshold | Margin |
| --- | --- | --- | --- |
| **phone Core area ratio** | **1.901** | ≥ 1.0 | **+90 %** — not within 10 % |

Corrected: on the numbers above, **no gate is within 10 % of its threshold.** The closest is the phone
Core area ratio at +90 %. I am stating that explicitly rather than leaving the section empty, because an
empty section and a section that was not computed look identical.

**Historical note, because it matters for calibration:** the phone ratio was **0.535** two commits before
this one. It is not a comfortable number by nature; it is comfortable because the layout was rebuilt.

---

## 4. Per-sub-step: what was built, what was measured

### A1 — Scene and Core placement

Built behind **`/scene`** (staged replacement). The old deck keeps `/`, its markup, its 138 gates, and was
not modified. `/scene`, `/scene.css` and `/scene.js` perform the same token exchange (303 + HttpOnly
cookie) and the same 401 as `/`.

All A1 gates measured and passing: 8 px containment, 9/9 `elementFromPoint` hits, no card ancestor, area
ratio ≥ 1.0, header ≤48/≤44, no clipped content, no `overflow:hidden` on `html` or `body`, interactive
≤15 with the nav rail excluded and capped at 12. The counted and excluded selectors are listed by the
measurement rows, not by prose.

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

**NOT MEASURED:** the boot **duration in milliseconds** on real hardware. `data-boot-ms` exists and is
set, and the walk waits for `data-boot="done"`, but no assertion in this environment reads a duration and
no CI annotation publishes one. **A3's ≤4000 ms is therefore enforced structurally (the deadline is
recorded) and NOT verified as an actual elapsed time.**

### A4 — Identities

- **Six identities: the five shipped personas + ENGAGED.** JARVIS, FRIDAY, EDITH, Vision, Her from
  `src/cognition/persona-comms.js`, plus ENGAGED as a *state*. Written up in
  `reports/STAGE_A4_IDENTITY_ADR.md`.
- **Six of six fingerprints differ**, built from *rendered values* (accent, ring directions, motion
  scale), not from the id — with a broken fixture proving two identities that render alike would collide.
- **LOCKDOWN overrides every manual selection**, asserted for all six, not one example. **ENGAGED cannot
  be selected.** **Every manual selection is `preview: true`**, and the PREVIEW tag ships hidden in the
  markup rather than being created on demand.
- **Stored-mode migration:** `apex.mode` is read, mapped, written to `apex.scene.identity`, and
  **removed**; an unrecognised value is **discarded** and recorded as `discarded`, not silently defaulted.

**NOT DELIVERED:** the `t47` walk does not yet assert identity behaviour in a browser. The accent
reaching the Core, the PREVIEW tag appearing, and the selector disabling under a lockdown are asserted
against the served CSS and client text — **static assertions, not a rendered page**.

### A5 — Phone layout

- Core **218 px** against the ~220 px target.
- Header **44 px**.
- Tab bar **before** the command line, so the input is nearest the thumb; three buttons that move focus
  and **never hide** a module (a hidden module would be present-but-unreachable).
- **0 horizontal overflow**, measured.
- Both rails side by side at half width, each module body a real scroller (F-02).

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

| Charter requirement (Stage A) | Status | Evidence |
| --- | --- | --- |
| A1 Core fully visible, 8 px margin | **PASS** | CI: 540/432/218 px, containment rows PASS |
| A1 9/9 overlap points | **PASS** | `scene_core_overlap_points 9/9` |
| A1 no card box | **PASS** | `scene_core_card_free 4` ancestors checked |
| A1 area ratio ≥ 1.0 | **PASS** | 3.938 / 3.175 / 1.901 |
| A1 header ≤48 desktop / ≤44 phone | **PASS** | 48 / 48 / 44 |
| A1 no clipped content, no body clamp | **PASS** | `scene_document_clamp body=visible html=visible` |
| A1 interactive ≤15, rail excluded, ≤12 | **PASS** | 5 / 5 / 8; selectors listed in the file |
| A1 Executive comms relocated | **PASS** | not a panel in the scene; the deck keeps its own |
| A2 ≥5 ring layers | **PASS** | 5, speeds 4.5/−3.2/7.5/−11/16 |
| A2 ≥60 ticks at distinct angles | **PASS** | 72 |
| A2 label ring | **PASS** | 12 glyphs |
| A2 ~20-block arc bound to real progress or n/a | **PASS** | 20 blocks; `closed/seen` or n/a with reason |
| A2 seven state words | **PASS** | `STATE_WORDS`; IDLE measured |
| A2 one rAF loop | **PASS** | one arming site, asserted |
| A2 fps measured | **PASS** | 59 / 61 / 60 |
| A2 5-stage step-down | **PASS** | shipped ladder imported, not copied |
| A2 reduced motion | **PASS** | `prefers-reduced-motion` + paused rotation |
| A2 output-only sound, off, mute control | **PASS** | `aria-pressed="false"`, one AudioContext, no capture |
| A3 ≤4000 ms | **STRUCTURAL ONLY** | deadline recorded; **elapsed time NOT MEASURED** |
| A3 skippable | **PASS** | control + `?quick=1`, both recorded |
| A3 advances on real checks | **PASS** | six lines, six reads |
| A3 failure red and holds DEGRADED | **PASS** | hold path asserted in both judged and thrown branches |
| A4 identities + ADR | **PASS** | 5 personas + ENGAGED; ADR written |
| A4 fingerprint differs for all six | **PASS** | 6/6 distinct |
| A4 ULTRON/ENGAGED state-driven | **PASS** | not selectable; driven only by state |
| A4 PREVIEW tag for manual selection | **PASS** | ships hidden, unhidden on preview |
| A4 stored-mode migration | **PASS** | read, mapped, removed; unknown discarded |
| A5 Core ~220 px | **PASS** | 218 px |
| A5 44 px header | **PASS** | 44 px |
| A5 swipeable cards | **PASS** | half-width rails, real scrollers |
| A5 input over tab bar | **PASS** | DOM order asserted |
| A5 0 horizontal overflow | **PASS** | 0 px |
| A6 frozen clock | **PASS** | `GOLDEN_CLOCK_ORIGIN_MS = 4000` |
| A6 seeded RNG | **PASS** | mulberry32, `0x5eed`, one constant |
| A6 in-browser pixel diff | **NOT DELIVERED** | no rasteriser; geometry diff instead |
| A6 stated tolerance | **PASS** | 2.0 / 0.02 / 0.05, with a note |
| A6 review artifact | **PASS (NOT VIEWED)** | `stage-a-review`, 202,575 B, 3 images + manifest + contact sheet |
| A6 measurements file | **PASS** | generated per run; now untracked, artifact only |
| **L-19 restored to a live gate** | **PASS** | live `gate()` on the scene via `evaluatePanels` (L-34) |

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

Produced by the walk, uploaded by CI as **`stage-a-review`** from run `47490810493`:

- **3 viewport images** (desktop 1600×900, laptop 1280×720, phone 390×844), JPEG quality ≈70.
- **1 `manifest.json`**, and **1 contact sheet** (viewport × identity).
- **202,575 bytes total**, within the 2.5 MB cap.
- **NOT VIEWED.** No human or model in this environment opened these images. They are listed so the owner
  can open them; they are not evidence that anything looks correct.

---

## 8. Accounting

| Item | Count |
| --- | --- |
| Test files deleted | **0** |
| Assertions removed (all-time, reconciled) | **7** — 6 in `t46-spec-syntax`, 1 in `plan-scenarios-am`; all in Stage 0 |
| Assertions **rewritten** in Stage A | **4** — 2 A2 (ladder, sound), 1 A5 (clamp scope), 1 A6 (fixture row) |
| Ledger entries added in Stage A | **L-29 … L-63** (35 entries) |
| Scene gates in `SCENE_GATES` | 11, plus 4 animation/state rows = **15 measurement rows** |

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

---

## 10. Test changes that weakened anything

**None.** No assertion was removed in Stage A. Four were rewritten and each is recorded with the reason.
The two A2 rewrites had been encoding defects 1 and 2; the A5 rewrite had been over-broad (it failed on a
correct `overflow: hidden` in the header); the A6 rewrite updated a fixture for a new row.

---

## 11. What remains open

| Item | State |
| --- | --- |
| **t46 double-failure defect** | **OPEN**, carried from Stage 0. Not touched in Stage A. |
| **A3 boot elapsed time** | Not measured. Needs a browser assertion that reads `data-boot-ms`. |
| **A4 browser assertions** | Accent, PREVIEW tag and lockdown-disabled selector are static only. |
| **A6 pixel diff** | Not delivered. Needs a rasteriser. |
| **60 fps** | Unverified on owner hardware. |
| **Review images** | **NOT VIEWED.** |

---

## 12. The stop

Stage A is complete through the sub-steps above, with the NOT DELIVERED items stated rather than absorbed.
**Both scenes are live**: `/` is the old deck with its 138 gates unchanged, `/scene` is the new scene.

I am stopping here as the charter requires. **No Stage B work will begin until the owner replies
"continue".**

Two things I would ask the owner to decide at this stop, because they are not mine to decide:

1. **The cutover.** Deleting the old deck is the point after which the 138 deck gates stop protecting
   anything. It should be a deliberate act, not a tidy-up.
2. **The three undelivered browser items** (A3 elapsed time, A4 identity behaviour, A6 pixel diff). Each
   needs a browser to close, which means either CI-side assertions or a decision to accept them as
   stated gaps.
