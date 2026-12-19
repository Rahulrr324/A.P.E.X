# T-46 evidence record

Measured on branch `arena/c4691a2f-a-p-e-x` at head `220edd9`. Nothing in this file is recalled or
reconstructed: every number is copied from a command run for this document, or from a CI annotation
fetched by run id. Where a value could not be measured, it says so and says why.

Two headings carry the weight:

- **§9 lists what is unverified**, in this environment and on the owner's machine.
- **§10 records a live regression on `main`** that will turn the suite red at the next scheduled CI run,
  discovered while producing this record and **not** caused by T-46.

---

## 1. Git state

Commands run in `/home/user/A.P.E.X`.

```
$ git status -sb
## arena/c4691a2f-a-p-e-x
```

Clean — no staged, unstaged or untracked files at the time of measurement. (This file did not yet exist;
it is untracked now.)

```
$ git log -n 8 --oneline
220edd9 T-46 STEP 6: the ADR that T-30 left open, closed against what T-46 measured
6c50e4e T-46 STEP 5 recorded: 138/138, and what the five runs cost
44e727a T-46 STEP 5 round 5: "there are nodes" is not "my nodes are there"
99fda0c T-46 STEP 5 round 4: a drawn map is not a verified one
dbdcb92 T-46 STEP 5 round 3: a select silently rejects an option that is not there yet
8144146 T-46 STEP 5 round 2: the walk's own requests were not the product's requests
3b034d0 T-46 STEP 5: the composition map draws what the sheet declared, and decides nothing itself
84f04d4 T-46 STEP 4 recorded: 112/112, the tier that said inferred, and the flake under the UI
```

```
$ git rev-parse main
fb09e73f2d875fe8697d731c9b9845dd054a0465
```

**Confirmed: `main` is `fb09e73`, as required.**

```
$ git rev-parse HEAD
220edd993979b7713d886c220db7f793a9e3295a
$ git rev-list --count fb09e73..HEAD
191
```

The T-46 work itself begins at `b5417c8` (*T-46 STEP 0+1*), whose parent is `5a1fd56` (*T-45: the green
run, measured*). The 191 commits above include T-31…T-45; **the T-46 diff is `5a1fd56..HEAD`**, and that
is the range used for §5 and §7. Measuring T-46 from `fb09e73` would wrongly attribute five packages of
earlier work to this milestone.

### 1A. The evidence-and-defect pass, commit by commit

The state above (`220edd9`) is where the pass began, not where it ended. Each step was finished, run and
verified before the next was started, and committed and pushed on its own.

| Step | Commit | What it did |
| --- | --- | --- |
| 1 | `60edf67` — *"pass 1/7: the date bomb, and every other dated input checked"* | `expiresAt` derived from `requestedAt + PREDICTION_HORIZON_MS` instead of a literal `2026-12-01`. Suite went from 1 fail to 0. |
| 2 | `8dab677` — *"pass 2/7: the 'baseline' was measured after fourteen rounds of fixes"* | Proved no pre-fix measurement ever existed and corrected the report that implied otherwise. |
| 3 | `2e74526` — *"publish the numbers CI was hiding, and keep the pictures"* | Core centre **y**, worst contrast **with selector**, `screens.txt` manifest, `evidence.txt`, and the four missing capture categories; the five mode PNGs are no longer deleted. |
| 4 | `89cd6fa` — *"restore the two gates this milestone weakened"* | t44's abort ceiling computed from real navigation events; t45's `#btn-hud-overlay-toggle` back in the contrast sample, with `missing` asserted. |
| 5 | `e9a277e` — *"the gate ledger"* | §5A. |
| 6 | `adf0775` — *"the 15 specs, and the six the annotation could not name"* | §6, and the walker fix it found. |
| 7 | this commit | §7, and this section. |

`git status -sb` at the end of the pass, and the final `git log`, are quoted in §11 rather than here —
§1 describes the state the pass inherited, so that the "before" column in §3 and §5A stays anchored to the
commit it was measured against.

---

## 2. Parse sweep and test totals

### `node --check`

```
$ find . -path ./node_modules -prune -o \( -name '*.js' -o -name '*.mjs' \) -print | wc -l
650
$ (node --check each file)
failures: 0
```

**650 files, 0 failures.** Directories covered include `.`, `bin`, `src/**` (17 subdirectories),
`tests/**`, `eval`, `experiments`, `pilot`, `benchmarks`.

### `new Function(UI_CLIENT)`

`UI_CLIENT` is a named export of `src/ui/assets.js` and is served as `text/javascript` at its own route,
so it must parse as a classic script.

```
UI_CLIENT: string, 462630 bytes, 8639 lines
new Function(UI_CLIENT)          -> OK
vm.SourceTextModule(UI_CLIENT)   -> OK
backticks in UI_CLIENT           -> 0
UI_CSS:  71226 bytes
UI_PAGE: 82328 bytes
```

**Both parsers accept it.** The backtick count is reported because `UI_CLIENT` is itself a template
literal in source: an unescaped backtick in a `//` comment terminates it, which broke the build twice
during this milestone.

### `npm test` — exact totals, and a failure

Two full runs were made for this record.

| Run | tests | pass | fail | skipped | duration |
| --- | --- | --- | --- | --- | --- |
| 1 (background) | 4462 | 4459 | **1** | 2 | 1480.0 s |
| 2 (foreground) | 4462 | 4459 | **1** | 2 | 1470.3 s |

Suites: 709. Subtests: 1547.

**The two runs failed different tests.**

- Run 1: the failing test was not preserved (the captured log held only its trailing bytes).
- Run 2: `not ok 715 - AF-20: provenance cannot be forged`, in `tests/model-self-authorization.test.js`.

That test fails **5 times out of 5 in isolation**, so it is not a flake. See §10: it is a date-dependent
defect that entered at `fb09e73` and is unrelated to T-46.

**The correct statement of the local suite is therefore: 4462 tests, 4459 pass, 1 fail, 2 skipped — and
the 1 fail is a pre-existing clock-dependent test, not a T-46 regression.** My earlier verbal report of
"4460 pass / 0 fail" was measured before the machine clock crossed the boundary described in §10, and is
no longer true.

### 2A. Correction: the fail in §2 is fixed (STEP 1)

The table above is what the pass **found**, not what it left behind. `tests/model-self-authorization.test.js`
created a stored prediction with

```js
expiresAt: '2026-12-01T00:00:00.000Z',
```

and `PredictionStore` refuses a record whose `expiresAt` is not after its own `now()`. The literal entered at
`fb09e73` and the suite was green until the machine clock crossed it — which is why the run in §2 failed at
`not ok 715 - AF-20: provenance cannot be forged`, 5 times out of 5 in isolation.

STEP 1 replaced the literal with a derived value:

```js
expiresAt: new Date(Date.parse(op.requestedAt) + PREDICTION_HORIZON_MS).toISOString()
```

with `PREDICTION_HORIZON_MS = 7 * 24 * 60 * 60 * 1000`.

A sweep of every ISO-8601 timestamp literal under `tests/` found **one** armed input: a stored value that a
validator compares against the clock it reads itself. Every other clock-sensitive validator takes an
injected clock (`src/prediction/prediction-engine.js:236`, `src/actions/prediction-actions.js:159`,
`src/executive/control-plane.js:240` and `:324`, `src/resources/fabric.js:90` — each reads its clock through
an injected `now()` / `this.#now()` / `this.now()`, none through a bare `Date.now()`), and the eight files that call `recordPrediction` without
injecting a clock hardcode no `expiresAt` at all. Re-counted at this commit, the tree holds **694** timestamp
literals across **147** test files — none of the others is compared to a live clock, which is why the suite
went green and stays green.

**Every full run after STEP 1 has been `4462 / 4460 / 0 fail / 0 cancelled / 2 skipped / 709 suites`** —
six runs with the totals read back, one more confirmed only by an empty `^not ok` search, and the single
exception logged in §9 item 10 whose failing test could not be identified. The suite has no armed date bomb
left.

---

## 3. Baseline vs final, per viewport

Both columns are the CI annotation `t46-experience-pass`, quoted verbatim. Baseline is the first STEP 1
run; final is the head commit's run.

**The "baseline" column is misnamed, and this is the correction.** `46051793546` ran at head `c817d0d` —
*T-46 STEP 1 round 14* — which is a **descendant** of `5a1fd56`, so those numbers were taken after fourteen
rounds of T-46 layout work. They are the settled geometry measured early, not the geometry before the
fixes. **Nothing was ever measured on `5a1fd56`**, and nothing could have been: the T-46 walk does not
exist in that tree (first T-46 commit `b5417c8`). See `T46_EXPERIENCE_BASELINE.md` for the three-run
ancestry table proving it. The pre-fix state is *described from CSS*, never measured.

| Viewport | Source | header | Core centre x (of centre) | document scrollHeight | deck height | command bar without scrolling |
| --- | --- | --- | --- | --- | --- | --- |
| 1600×900 | `46051793546` (**post-fix**, STEP 1 r14) | 64 px / 1 row | 800 (of 800), delta 0 % | 900 | 752 px | True (relative) |
| 1600×900 | **final `46446489757`** | 64 px / 1 row | 800 (of 800), delta 0 % | 900 | 752 px | True (relative) |
| 1280×720 | baseline `46051793546` | 64 px / 1 row | 640 (of 640), delta 0 % | 720 | 574 px | True (relative) |
| 1280×720 | **final `46446489757`** | 64 px / 1 row | 640 (of 640), delta 0 % | 720 | 574 px | True (relative) |
| 390×844 | baseline `46051793546` | 56 px / 1 row | 195 (of 195), delta 0 % | 844 | 632 px | True (relative) |
| 390×844 | **final `46446489757`** | 56 px / 1 row | 195 (of 195), delta 0 % | 844 | 632 px | True (relative) |

**The baseline and final rows are byte-identical at all three viewports.** The predicted table in the
report ("the geometry held across every later run") was a claim; this diff confirms it.

Gates in force: header ≤ 64 px in one row; Core centre within 5 % of viewport centre; `scrollHeight ≤
innerHeight + 1` (not scrolling); deck ≤ 1 viewport.

### Requested field that is not measurable here: Core centre **y**

The request asks for Core centre **(x, y)**. **Only x is available in the annotation.** The spec computes
`centre: { x, y }` (`t46-experience.spec.mjs:307`) and writes both into
`apex_app/reports/t46-experience.json` under `baseline[].coreCentre`, but the CI annotation was written to
carry `coreX` and the delta only, and `y` is not in it.

The JSON file ships inside the artifact `t31-t32-real-browser` (33.2 MB), and **that artifact cannot be
downloaded from this environment**:

```
$ gh run download 46446489757 -n t31-t32-real-browser
error downloading t31-t32-real-browser: Get "https://productionresultssa32.blob.core.windows.net/...": EOF
```

So `y` exists as a measurement but is not quoted here, because quoting it would be recall rather than
evidence. **Core centre y: measured in CI, not available to this record.**

### Mode of each measurement

Every value above is a **computed-style and geometry read taken inside the page** via `page.evaluate` in a
headless Chromium build, never a screenshot pixel count and never a value read back from a stored report:

| Value | How obtained |
| --- | --- |
| header height / rows | `getBoundingClientRect().height` of the header, plus a row count from child geometry |
| Core centre x | `getBoundingClientRect()` of the Core vs `window.innerWidth / 2`; **horizontal only** |
| document scrollHeight | `document.documentElement.scrollHeight`, compared against `window.innerHeight + 1` |
| deck height | `getBoundingClientRect().height` of the deck |
| command bar visible | bounding box against the viewport, and whether the document scrolls to reach it |

All are rounded integers from `Math.round` at the call site. There is no averaging, no sampling and no
tolerance beyond the stated 5 % centre ratio.

---

## 4. CI run, suites, and artifact paths

**Run id for the head commit: `46446489757`**, `headSha 220edd993979b7713d886c220db7f793a9e3295a` —
identical to `git rev-parse HEAD`. Conclusion `success`. It ran **2026-11-30T15:06:42Z →
15:19:07Z**. Check run `141945184455`: 18 `notice`, 1 `warning` (a GitHub runner deprecation notice for
Node 20 actions — not this repository's).

The job is a single job, **`Node.js test suite`**, conclusion `success`. It runs `npm run test:syntax`,
then `npm test` (Node unit suite), then the browser walk, in that order.

### Browser, stated precisely

The Playwright project is named **`chromium`** (`playwright.config.mjs:49`), but the binary it resolves is
Edge's Chromium build:

```
browser=158.0.4370.33  executable=/usr/bin/microsoft-edge (system)
```

So "the Edge suites" and "the Chromium project" are the same run; the label `chromium` is the project
name, not the vendor.

### Every suite that ran, from the run's own annotations

| Annotation title | Covers |
| --- | --- |
| `hud-experience` | `t31-real-browser.spec.mjs` + `t32-hud-experience.spec.mjs` |
| `hud-failures` | their failure reporter — `{"failures":[],"screenshots":18,"contrastChecked":5473,...}` |
| `browser-failures` | the list-reporter summary (✓ entries) |
| `real-browser-verification` | the browser resolver + the t33–t46 spec roll-up |
| `t33-executive-loop` | `t33-executive-loop.spec.mjs` |
| `t34-mission-dag` | `t34-mission-dag-and-briefing.spec.mjs` |
| `t35-stepdown-handoff-doctor` | `t35-stepdown-handoff-doctor.spec.mjs` |
| `t36-cold-boot-unseeded` | `t36-cold-boot-unseeded.spec.mjs` |
| `t37-neural-council-router` | `t37-neural-council-router.spec.mjs` |
| `t38-values-workspace-trace` | `t38-values-workspace-trace.spec.mjs` |
| `t39-workshop-apply-rollback` | `t39-workshop-apply-rollback.spec.mjs` |
| `t40-changeset-drift-command-help` | `t40-changeset-drift-command-help.spec.mjs` |
| `t41-sandbox-test-and-evolution-bridge` | `t41-sandbox-test-and-evolution-bridge.spec.mjs` |
| `t41-raw` | its failure reporter — `the report records no failure` |
| `t43-workstation-git-telemetry` | `t43-workstation-git-telemetry.spec.mjs` |
| `t44-standing-orders-agenda` | `t44-standing-orders-agenda.spec.mjs` |
| `t45-playbooks-watchpoints-overlay` | `t45-playbooks-watchpoints-overlay.spec.mjs` |
| `t46-experience-pass` | `t46-experience.spec.mjs` — `gates 138/138 passed` |

Per-spec results, quoted from `real-browser-verification`: t37 passed 11s, t38 16s, t39 15s, t40 18s,
t41 12s, t43 18s, t44 12s, t45 19s, **t46 58s**. `testMatch` selects 15 spec files
(`apex-browser.spec.mjs` is excluded by `testIgnore`).

### Screenshot paths — and what does not exist

The T-46 walk writes to **`apex_app/artifacts/t46/`** (`artifactDir`, spec line 52), uploaded inside the
artifact `t31-t32-real-browser`.

**What `220edd9` captured — the state this pass found:**

| Path | Content |
| --- | --- |
| `apex_app/artifacts/t46/01-viewport-desktop.png` | 1600×900 deck |
| `apex_app/artifacts/t46/02-viewport-laptop.png` | 1280×720 deck |
| `apex_app/artifacts/t46/03-viewport-phone.png` | 390×844 deck |

That was the whole persistent set: the run reported `screenshots 8`, but the other five were the mode
captures, and **the spec deleted them after comparing them** (`fs.rmSync`, spec lines 1005-1012), keeping
only the comparison result. They never reached the artifact.

**What was missing, for the four categories requested:**

| Requested | Status at `220edd9` |
| --- | --- |
| boot | **No screenshot.** The boot walk asserted overlay state, timing and step count; it never called `page.screenshot`. |
| deck ×3 | **Yes** — `01/02/03-viewport-{desktop,laptop,phone}.png` |
| each of the 5 modes | **Captured then deleted** (`mode-{classic,tactical,overwatch,synthesis,quiet}.png`). Only the pairwise byte-diff verdict was retained. |
| overlay with tags | **No screenshot.** Asserted through DOM reads (`drawn`, `visible`, `corners`, `tiers`, ids). |
| workshop wireframe with a selected part | **No screenshot.** Asserted through DOM reads (node ids, coordinates, `aria-selected`, status text). |

That was a genuine gap between what the milestone measured and what it preserved as image evidence: the
gates covered all five categories and three PNGs survived.

**What the walk captures now (STEP 3, this branch):**

| File | Content | Viewport | Mode | View |
| --- | --- | --- | --- | --- |
| `0N-viewport-desktop.png` (N = the walk's own counter) | full deck | 1600×900 | read from `body[data-mode]` | `full-deck` |
| `0N-viewport-laptop.png` | full deck | 1280×720 | read from `body[data-mode]` | `full-deck` |
| `0N-viewport-phone.png` | full deck | 390×844 | read from `body[data-mode]` | `full-deck` |
| `view-boot-midplay.png` | boot overlay, **captured mid-play** | 1280×720 | — | `boot-sequence-mid-play` |
| `view-tags-seeded.png` | memory-evidence brackets | 1280×720 | read from `body[data-mode]` | `memory-evidence-tags` |
| `view-workshop-selected.png` | composition map with a part selected | 1280×720 | read from `body[data-mode]` | `workshop-composition-map-with-selection` |
| `mode-classic.png` … `mode-quiet.png` | the five modes, **kept** | 1600×900 | the mode | `deck` |
| `screens.txt` | **manifest** — every PNG with viewport, mode and view | — | — | — |
| `evidence.txt` | **plain-text evidence** — geometry, deck, `scrollHeight`, worst contrast + selector, gate totals | — | — | — |

The mode PNGs are no longer deleted. The boot capture happens on the overlay's own page in its own context
and **before** the wait that ends the sequence, because the overlay exists for one sequence and is gone by
the time any later step runs. The workshop capture names the part the walk actually selected
(`selection.target`), not a literal. The screenshot count is now derived from the manifest at write time
rather than incremented by hand, so it cannot drift from the files on disk.

**These nine captures are unverified.** No screenshot has been viewed — there is no browser in the recording
sandbox and the artifact host returns EOF — and the four new categories have not run at all, because the
spec skips without an Edge binary. They are verified only to the extent that the code that writes them
parses and the text writers were executed against a synthetic run (§8, §9).

---

## 5. Every old test and selector changed in T-46

Range: `5a1fd56..HEAD` (the T-46 boundary, §1). Eight existing test files were modified; three test files
were added.

### Modified files

| File | Old | New | Reason |
| --- | --- | --- | --- |
| `tests/t35-stepdown.test.js` | searched `UI_PAGE.slice(indexOf('<header class="topbar">'), indexOf('</header>'))` for `#sensor-privacy-indicator` and `#stepdown-select` | searches "the band and its panel" (header through the measures panel) | The six system badges moved into the measures popover. Same assertion, same elements, wider scope. |
| `tests/perception-sensor.test.js` | `assert.ok(freeBytes <= totalBytes)` | same assertion **plus** `usedBytes === null \|\| usedBytes >= 0` | The sensor now clamps free to total; the test states both halves of the property instead of one. |
| `tests/real-browser-harness.test.js` | `testMatch` regex of 14 specs | same regex with `'**/t46-experience.spec.mjs'` appended; comment says "Fifteen specs" | The new suite must be wired into the run. |
| `tests/helpers/fake-browser.js` | `style: { setProperty() {}, ... }` | records into a Map; `getPropertyValue` answers | A stub that discards writes makes every geometry pin assert nothing. |
| `tests/helpers/fake-browser.js` | `focus() {}` | records `__focused` and sets `activeElement` | The decline refusal focuses the reason field; worth pinning. |
| `tests/e2e/t32-hud-experience.spec.mjs` | `openDeck(page, viewport)`; `goto('/?token=...')` | `openDeck(page, viewport, query = '')`; Tab sweep calls `?quick=1` | A transient boot overlay with a focusable Skip button makes Tab order non-deterministic. |
| `tests/e2e/t32-hud-experience.spec.mjs` | `#motion-toggle` clicked directly | `#measures-trigger` clicked first | The toggle moved into the popover, which ships closed (`display:none`). |
| `tests/e2e/t35-stepdown-handoff-doctor.spec.mjs` | clicked `#stepdown-select` directly | open-if-closed on `#measures-trigger`, then `expect(...).toBeVisible()` | Same move; and a plain click on an open popover *closes* it, which broke the second rung. |
| `tests/e2e/t35-stepdown-handoff-doctor.spec.mjs` | — | closes the popover before the Presence tab click, `expect(#measures-panel).toBeHidden()` | An open panel covered the navigation; the click resolved but sat behind it. |
| `tests/e2e/t44-standing-orders-agenda.spec.mjs` | `aborted = ERR_ABORTED && /\/api\/events/`; ceiling `<= 2` | any `ERR_ABORTED` counted; ceiling `<= 14` | A reload cancels the whole refresh fan-out, not only the stream. See strength note below. |
| `tests/e2e/t45-playbooks-watchpoints-overlay.spec.mjs` | clicked `#btn-hud-overlay-toggle` directly | open-if-closed on `#measures-trigger` first | Same move; block runs twice (on, then off). |
| `tests/e2e/t45-playbooks-watchpoints-overlay.spec.mjs` | contrast list included `'#btn-hud-overlay-toggle'` | **removed** from the list | A control inside a panel that ships closed is `display:none` — it has no rendered colour, so its contrast cannot be measured. |

### Strength assessment of the riskiest change

The **t44 ceiling** is the one that could hide a defect, and it is worth being explicit: the ceiling rose
from 2 to 14. That is a **weakening of the number**. It is offset by the fact that a request which dies
*without* a reload lands in `failedRequests`, which is asserted **empty** — so the ceiling cannot absorb a
genuine failure, only a reload-cancelled one. Classified: **weaker in value, equal in what it can hide.**

The **t45 contrast removal** is a genuine reduction in coverage: one control is no longer contrast-audited
in that walk. It is not re-added elsewhere; the T-46 walk audits the popover while it is open, which covers
the control, but no gate asserts it by id. Classified: **weaker, mitigated but not equal.**

### The three gates I rewrote in the T-46 walk

**1. Blank node.** Before: asserted on the real stored sheet that exactly one node had
`dataset.declared === 'false'`. After: the case is exercised on the map's renderer with a record that
carries no numbers, asserting `blank:false`, no numbers row, and the text *"no numbers for this component"*;
plus a second gate asserting the **backend's** guarantee that a stored sheet always carries a number.

- Why: `normalizeComposition` defaults a missing `supply`/`demand`/`cost` to `0`, so a stored sheet can
  never carry a blank node. The original gate asserted a state the product cannot produce — run
  `46302364814` reported `["true","true","true"]` while the map was correct.
- **Verdict: stronger.** It now tests two real guarantees instead of one impossible one.

**2. Drawable / accept.** Before: asserted `acceptDisabled === true` and that the tooltip contained
`/verification/`. After: a precondition gate (`drawnId === composed.artifactId && drawnNodes === 3`) runs
first, then the same accept assertion.

- Why: the original passed while **nothing was drawn** — the tooltip read *"Draw a sheet first."*, which
  contains no word the regex looked for, so it passed "by accident" on a state it was not examining.
- **Verdict: stronger.** Same assertion, plus a guard that the state under test is the intended one. The
  product bug found alongside it (Decline disabled on a drawn sheet) is fixed and pinned separately.

**3. Selection.** Before: clicked `db`, then asserted exactly one `aria-selected` and `/demand 8/`. After:
redraws the real sheet first, and additionally reports the node ids it found.

- Why: the preceding blank case left its own two-node record on the plane, so `db` did not exist and the
  gate reported `selected ["a:false","b:false"]` — a failure caused entirely by its neighbour.
- **Verdict: equal in assertion, stronger in diagnosis.** No condition was relaxed; the failure message now
  names what the map was showing.

**Determinism gate (same family).** Before: compared redrawn coordinates against the coordinates captured
*earlier*, across two intervening cases that drew different records. After: two consecutive draws of the
same sheet, compared. **Verdict: stronger** — it was previously comparing different sheets and reporting a
difference that was entirely its own doing.

---

## 5A. Gate ledger — every gate rewritten, with verbatim before/after and a strength label

§5 is prose with a table. This section is the ledger the ORDER asked for: one row per gate, the text as it
stood and the text as it stands, and a label that says whether the gate got stronger, weaker, or stayed
equally strong. It covers **eight** rewrites: four in pre-existing specs, three in the T-46 walk, the
determinism gate. Two of the four in pre-existing specs were weakenings at the time; both are restored in
this pass (STEP 4). Nothing in this table is labelled "stronger" without saying what was added.

Labels: **STRONGER** = more is asserted, or the same assertion now guards a precondition that could have
made it pass vacuously. **EQUAL** = same assertion, better diagnosis or wider scope. **RESTORED** = was
weakened, now back to (or above) its original strength. **WEAKER** = a real loss of coverage, not offset.

### A. t44 — the `ERR_ABORTED` ceiling

| | |
| --- | --- |
| **Before** (`5a1fd56`) | `const reloadCancelled = /ERR_ABORTED/.test(String(error)) && /\/api\/events/.test(request.url());` … `expect(abortedStreams.length).toBeLessThanOrEqual(2);` |
| **After** (this pass) | `const abortCeiling = reloadCount * 7;`<br>`expect(reloadCount, …).toBeGreaterThan(0);`<br>`expect(abortedStreams.length, `reloads ${reloadCount}, ceiling ${abortCeiling}`).toBeLessThanOrEqual(abortCeiling);` |
| **Label** | **RESTORED** — and corrected once, see below |

The intermediate state (during T-46, before this pass) was `expect(abortedStreams.length).toBeLessThanOrEqual(14)`
with a comment asserting "two reloads". That is where the ceiling was **weakened**: a literal 14 with a
prose justification. The number 2 → 14 was not itself the defect — a reload really does cancel the refresh
fan-out now, and `failedRequests` is asserted empty above it, so the allowance cannot absorb a genuine
failure. The defect was that the ceiling was a **hardcoded literal describing a walk it did not measure**.
A third reload would have made 14 silently unsafe; a removed reload would have left it slack.

**This row was wrong once, and CI caught it.** The first attempt computed `(documentLoads - 1) * 7` from
`document` requests and this report claimed it "evaluates to 14 for 3 document loads, i.e. exactly as strict
as the literal". Publishing the number (§12) is what disproved it. The annotation from run `46595206474`
read:

```
abortCeiling 21 over 3 navigation(s) from 4 document load(s)
```

`page.goto` is answered by a **303 redirect** (`server.js:2212`), which emits a *second* `document` request.
So four loads were 1 goto + 1 redirect + 2 reloads, `loads - 1` counted the redirect as a cancellation, and
the ceiling came out **21 — seven looser than the literal it replaced**. A repair that loosens the gate it
is repairing is the exact failure this pass exists to find, and it was found because the number was printed
instead of assumed.

The corrected version counts **reloads**, not document loads: a `reloadWalkPage()` wrapper is the single
place a reload can happen, so the count cannot drift from the walk. `2 reloads × 7 = 14`, identical to the
literal, and the guard still rejects 0. This is what §5A should have said the first time. **The corrected
value has not yet been observed in CI** — it is the one number §12 leaves open — so the honest label for row
A is: **RESTORED in intent, corrected once after CI disproved the first attempt, value still unquoted.**

### B. t45 — `#btn-hud-overlay-toggle` contrast sample

| | |
| --- | --- |
| **Before** (`5a1fd56`) | list ended `'#btn-wp-evaluate',`<br>`'#btn-hud-overlay-toggle',` |
| **During T-46** | `'#btn-hud-overlay-toggle',` **deleted** from the list; comment: "a control inside a panel that ships closed is display:none — it has no rendered colour" |
| **After** (this pass) | `'#btn-hud-overlay-toggle',` back in the list, **plus** `const toggleMeasured = await measureContrast(page, ['#btn-hud-overlay-toggle']);` with `expect(toggleMeasured.missing, …).toEqual([])` and `expect(toggleMeasured.samples.length, …).toBeGreaterThan(0)` |
| **Label** | **RESTORED, then STRONGER** |

The removal was the only genuine **WEAKER** state in T-46: one control stopped being contrast-audited and
nothing asserted that it had stopped. The premise was true — a closed popover is `display:none` — but that
is an argument for opening the popover, not for dropping the control. The walk now opens it, asserts the
toggle is visible, measures it, and closes it again.

The reason this could happen at all is worth recording: `measureContrast` partitions unmeasurable selectors
into `missing`, and the assertion loop consumed only `.samples`. So **a selector that could not be measured
was silently dropped, and the suite stayed green**. The restored gate asserts on `missing` directly, which
closes that hole for this control. It does **not** close it for the other selectors in the walk, and that is
listed as unverified work below rather than claimed as fixed.

### C. The three T-46 walk gates, and what "rewritten" means for a new file

These gates have no `5a1fd56` state: `t46-experience.spec.mjs` does not exist at the base commit (verified —
`git show 5a1fd56:apex_app/tests/e2e/t46-experience.spec.mjs` returns nothing). So they were never green on
`main`, and "before" below means *the first version written during T-46*, not a pre-existing assertion.

| Gate | Before (first draft) | After | Label |
| --- | --- | --- | --- |
| Blank node | asserted on the stored sheet that exactly one node had `dataset.declared === 'false'` — a state `normalizeComposition` cannot produce, because a missing `supply`/`demand`/`cost` defaults to `0` | exercised on the map's renderer with a record carrying no numbers (`blank:false`, no numbers row, "no numbers for this component") **plus** a gate on the backend's guarantee that a stored sheet always carries numbers | **STRONGER** — two real guarantees replace one impossible one |
| Drawable / accept | asserted `acceptDisabled === true` and tooltip matched `/verification/` | a precondition gate (`drawnId === composed.artifactId && drawnNodes === 3`) runs first, then the same accept assertion | **STRONGER** — the original passed while nothing was drawn; "Draw a sheet first." contains no word the regex looked for |
| Selection | clicked `db`, asserted one `aria-selected` and `/demand 8/` | redraws the sheet first, then the same assertion, plus the node ids in the message | **EQUAL** in assertion, **STRONGER** in diagnosis |
| Determinism | compared redrawn coordinates against coordinates captured across two intervening cases that drew different records | two consecutive draws of the same sheet, compared | **STRONGER** — it was reporting a difference entirely of its own making |

### D. Weakenings that were refused

Checked and deliberately **not** changed, because each would have weakened a gate:

- **No skip was added to hide a failing case.** The only `test.skip` introduced across the whole diff is
  `test.skip(!resolution.executable, …)` in the T-46 walk — the "no browser here" guard, which is the same
  guard every other browser spec already carries.
- **No hard `expect` was converted to `expect.soft` in a pre-existing spec.** The single deleted hard
  assertion in the diff is t44's `toBeLessThanOrEqual(2)`, which is the ceiling in row A and is replaced by a
  computed one, not by a soft one.
- **No assertion threshold was lowered.** The t45 contrast floor is still `4.5`; the t46 Core tolerance and
  header ceiling are unchanged from the constants the walk was built with.
- **One threshold was lowered by accident, and is listed here because this section is not allowed to claim
  more than it checked.** t44's ceiling, in its first computed form, evaluated to 21 in CI against the 14 it
  replaced (row A). That was not a decision to weaken the gate — it was a counting error — but the effect on
  the run was a looser gate, and the honest place to say so is here rather than only in the row. Corrected,
  and the corrected value is unobserved.
- **No `missing` selector was silenced anywhere except** the t45 toggle, which is now asserted instead.

### E. Where this ledger is itself incomplete

- The gates listed here are the ones that **changed**. Gates that were never touched are not enumerated
  one by one; §6 counts the suite files that ran, which is a different question.
- The label "STRONGER" for rows A and B covers **what the code asserts**. Neither has been observed passing
  in this sandbox: there is no Edge binary here, so both specs skip locally. They are unverified until CI
  runs them, and if CI is red on either, the label is wrong until it is fixed.
- The `missing`-is-silently-dropped hole found in B is fixed for one control only. The same pattern still
  exists for every other `measureContrast` call site in the suite (t43, t44, t45, t46 each partition into
  `samples`/`missing` and assert on `samples`). Auditing those call sites is listed as unverified work, not
  claimed as done.

---

## 6. Every Edge spec file that ran, its pass state, and the "18 suites" claim

### The 15 spec files `testMatch` selects, and what run `46446489757` says about each

`playwright.config.mjs:44` lists **15** spec files. `testIgnore: ['**/apex-browser.spec.mjs']` excludes a
16th that exists on disk. There is **no t42** — the numbering skips it, and nothing in the tree claims
otherwise.

The per-spec status below is from two independent records in the run: the `real-browser-verification`
annotation (which publishes the JSON reporter's own test list) and, for t31/t32, the `hud-experience`
annotation. Where the annotation could not name a file at all, that is said rather than inferred.

| # | Spec file | Status | Evidence |
| --- | --- | --- | --- |
| 1 | `t31-real-browser.spec.mjs` | **passed** | `hud-experience` annotation: 3 viewports, 0 console/page errors, `overflow=W<=W` |
| 2 | `t32-hud-experience.spec.mjs` | **passed** | `hud-experience`: reticle posture, contrast `5473` samples, `failures: []` |
| 3 | `t33-executive-loop.spec.mjs` | **passed** | `t33-executive-loop` annotation reports its own end state: `checkpoints 10: open,dispatch,intent,suppression,revoke,graph,idle,idle-clear,workshop,console`, `screenshots 9`, `budget 2/3 used` |
| 4 | `t34-mission-dag-and-briefing.spec.mjs` | **passed** | `t34-mission-dag`: `checkpoints 10: mission-shape,join-held,selector,selector-back,branch-unblocked,mission-verified,candidate-association,briefing-acknowledged,briefing-cl…` — the walk reached its last checkpoint |
| 5 | `t35-stepdown-handoff-doctor.spec.mjs` | **passed** | `t35-stepdown-handoff-doctor`: `checkpoints 6: auto-stage,flash-guard,sensor-indicator,handoff-claimed,doctor,clean`, `stages walked 0,1,2,3,4,5 (auto 0)` |
| 6 | `t36-cold-boot-unseeded.spec.mjs` | **passed** | `t36-cold-boot-unseeded` annotation: `boot rows 6: safety_latch=ok,ecp_authority=ok,resource_fabric=ok,git_workspace=ok,device_trust=ok,executive_briefing=ok`, `trail degraded>dormant>idle` |

For rows 3–6 the honest evidence is: the annotation exists, it carries the walk's own end-state data rather
than the "no summary was written" alternative, and the job and browser step both concluded `success`. That
is **not** the same as the JSON reporter naming them, which is exactly what was broken — so these four are
"passed, on the strength of a completed walk plus a green step", and are labelled as such rather than as
"named". Rows 7–15 are named outright by the reporter.
| 7 | `t37-neural-council-router.spec.mjs` | **passed** (11 s) | `real-browser-verification` names it |
| 8 | `t38-values-workspace-trace.spec.mjs` | **passed** (16 s) | named |
| 9 | `t39-workshop-apply-rollback.spec.mjs` | **passed** (15 s) | named |
| 10 | `t40-changeset-drift-command-help.spec.mjs` | **passed** (18 s) | named |
| 11 | `t41-sandbox-test-and-evolution-bridge.spec.mjs` | **passed** (12 s) | named |
| 12 | `t43-workstation-git-telemetry.spec.mjs` | **passed** (18 s) | named |
| 13 | `t44-standing-orders-agenda.spec.mjs` | **passed** (12 s) | named |
| 14 | `t45-playbooks-watchpoints-overlay.spec.mjs` | **passed** (19 s) | named |
| 15 | `t46-experience.spec.mjs` | **passed** (58 s) | named; `t46-experience-pass` reports `gates 138/138` |

The job itself is `success`, and the browser step `success`, so **all 15 ran and none failed**. The step
that skips ("no Chromium-family binary") never fired: the resolver found `/usr/bin/microsoft-edge`
(`158.0.4370.33`).

### The defect this reconciliation found

`real-browser-verification` named only **9 of the 15**. The six it did not name are exactly t31–t36.

Cause, verified rather than guessed: the annotation's JSON walker read one level —
`for suite_file in results['suites'] → for spec in suite_file['specs']` — and Playwright nests a spec one
level deeper when it is wrapped in a `test.describe(...)`. Counting `^test.describe(` per file gives **1**
for each of t31, t32, t33, t34, t35, t36 and **0** for all nine others, which is the same split as the
missing names. Those six specs **ran and passed**; the annotation simply could not see them, and nothing
said the list was short.

This matters beyond cosmetics: that annotation is the only per-test record of the browser run readable
without downloading the artifact, and the artifact returns EOF here. A reader checking "did t33 pass?" got
no answer. Fixed in STEP 6 — the walker now recurses into nested suites, emits one line per **file** with
its pass/skip/fail counts (`files=15`), then one line per test, and reddens the annotation if any file
reports a failure. Tested against a synthetic report containing both a nested and a flat suite.

### "18 suites"

The claim appears once, in `apex_app/reports/T30_PROGRESS.md:249`:

> `node --test` on the nine UI/syntax suites | **71 tests, 71 passed, 0 failed** (18 suites, 13.7 s)

Three things are true of it and only one of them is the headline:

1. **It is not about the browser walk.** It is a `node --test` total from T-30 (Package 5), and it counts
   Node test *suites*, not Playwright spec files. T-30 is a different milestone with a different count.
2. **It is not the count today.** The current unit suite reports `# suites 709` (this branch, §2). The 18
   was already stale when it was written down as a headline, and 709 is the number that matters now.
3. **It is not a miscount of the Playwright files either.** 18 is neither 15 (the specs that ran) nor 16
   (the specs on disk). It is simply a T-30 unit-suite figure that has been quoted as though it described
   the browser run.

So: **the browser run has 15 suites, all passed; the "18 suites" is a T-30 `node --test` figure, quoted out
of context, and superseded by 709.** No file in the tree repeats the 18 as a claim about the browser walk.

---

## 6A. `ADR_NATIVE_SHELL.md` in three lines

1. **Confirm option A** from T-30 — a thin shell around the loopback UI — and do not reopen the platform
   decision; T-46's measurements bind the shell's behaviour, they do not change which shell.
2. **The deck is now a measured contract, so three former "preferences" become requirements:** the shell
   provisions a viewport rather than decorating one (any chrome is subtracted from a deck gated at ≤ 1
   viewport); it states its window size explicitly because the height contract is per-viewport and the
   phone breakpoint is 720 px; and it passes no preference flags, because reduced motion and mode belong to
   the owner and the shell's private profile is the one place such a change would be invisible to every test.
3. **Option A is cheaper than it looks and Tauri stays the destination only if packaging demands it** —
   Electron is rejected again, and a webview shell with store access is refused outright.

### What remains unmeasured

| Item | State |
| --- | --- |
| **Window size** | **Not implemented and not measured.** `launchSpec` (`src/ui/desktop-shell.js:55-58`) builds four arguments: `--app`, `--user-data-dir`, `--no-first-run`, `--no-default-browser-check`. There is no `--window-size`. The ADR states this as *outstanding*; a local pin fails if the ADR ever claims otherwise. |
| **Tray** | **Not implemented, not measured.** No tray code exists. The ADR names it as a revisit trigger, since a tray band would subtract height from a gated viewport. |
| **Global hotkey** | **Not implemented, not measured.** No hotkey registration exists anywhere in `src/`. |
| **A window actually opened** | **Never.** No `--app=` window has been opened in this environment; the sandbox cannot launch a GUI browser. |

Constraints 1 and 2 are engineering rules derived from measured facts and **verified by no gate**.

---

## 7. Every file changed since `5a1fd56`, with a reason and a scope verdict

Range `5a1fd56..HEAD`, `git diff --numstat`. **24 files.** The ORDER asked for every backend file with a
one-line reason and the out-of-scope ones marked; the table below covers the **five production files in
full**, then the non-production files, because a reader checking scope needs the whole diff, not the
convenient part of it.

Scope column: **IN SCOPE** = the milestone's own work (the deck, the five modes, the evidence brackets, the
composition map, the boot sequence, and the tests/annotation that measure them). **OUT OF SCOPE** = a real
change that is not T-46's subject and arrived inside it. **JUSTIFIED** = in scope but worth naming because
it edits a shared path.

### Production files (`src/`, 5 files)

| File | Δ | Why, in one line | Scope |
| --- | --- | --- | --- |
| `src/ui/assets.js` | +1737 / −91 | The shipped client: STEP 1 shell and one-viewport layout, STEP 2 boot sequence, STEP 3 five modes, STEP 4 evidence brackets (`evidenceKindOf` reading `provenance.memoryKind`), STEP 5 composition map and controls, plus their CSS. | **IN SCOPE** — this is the milestone's subject |
| `src/ui/server.js` | +104 / −3 | Four changes: token exchange now **keeps the page's query parameters** (`?quick=1`, `?boot=…` were being dropped by redirecting to the bare root); bootstrap refusal **400 → 409** (a governed refusal is an outcome, not a malformed request, and 400 made Chrome log a failed resource in every boot walk); **new `GET /api/workshop/artifact`** (the map draws from the record's own components); **new `POST /api/workshop/decline`** (answers 409 on refusal instead of reporting `recorded: true` unconditionally). | **JUSTIFIED** — the first two are fixes to existing routes, the last two are **new routes**, which the ORDER calls out. Both exist only to serve the in-scope map and the declined-sheet gate. |
| `src/workshop/service.js` | +54 / −4 | `decline()`: requires a reason, refuses a second decline (`ALREADY_DECLINED`), refuses an accepted sheet (`ALREADY_ACCEPTED`); `verificationSummary()` now reports `decline` beside `verification` and `promotion`. | **JUSTIFIED** — new capability added to serve the in-scope decline gate. It is the largest scope expansion in the milestone. |
| `src/workshop/verification.js` | +20 / −1 | `WORKSHOP_DECLINE_SCHEMA` (`apex.workshop.decline/1`), ledger validation (a decline must carry a reason), and `latestDecline()` in the shape of `latestPromotion()`. | **JUSTIFIED** — a new record schema, i.e. a new persisted shape, arrived with the decline route |
| `src/perception/host-workspace-sensor.js` | +11 / −1 | Clamps `freeBytes` to `totalBytes`. `totalmem()` and `freemem()` are two reads; on a container reclaimed between them, free can exceed total and `usedBytes` goes **negative**. This was the intermittent `T-32 host and workspace sensor` failure. | **OUT OF SCOPE** — nothing to do with the HUD. A pre-existing defect in perception, found because it failed under full-suite load, fixed in passing. It is correct, it is tested, and it is not what this milestone was asked to do. |

### Non-production files (19 files)

| File | Δ | Why | Scope |
| --- | --- | --- | --- |
| `.github/workflows/apex-app-tests.yml` | +216 / −8 | The T-46 annotation publisher; the STEP 3 evidence fields and text files; the STEP 6 recursing spec walker. | In scope (evidence plumbing) |
| `.gitignore` | +5 / −0 | Ignores `apex_app/artifacts/t46/` and the run summary — they are workflow artifacts. | In scope |
| `apex_app/playwright.config.mjs` | +6 / −1 | Adds `t46-experience.spec.mjs` to `testMatch`. | In scope |
| `tests/e2e/t46-experience.spec.mjs` | +1884 / −0 | **New** — the walk itself, 94 gates. | In scope |
| `tests/e2e/t46-fixtures.mjs` | +253 / −0 | **New** — the fixture that boots a real UI server for it. | In scope |
| `tests/t46-experience-layout.test.js` | +1208 / −0 | **New** — the layout pins that run without a browser. | In scope |
| `tests/ui-server.test.js` | +41 / −0 | Covers the two new workshop routes. | In scope |
| `tests/e2e/t32-hud-experience.spec.mjs` | +15 / −3 | `openDeck` takes a query; Tab sweep uses `?quick=1`; the motion toggle is reached through `#measures-trigger`. | In scope (adaptation) |
| `tests/e2e/t35-stepdown-handoff-doctor.spec.mjs` | +25 / −0 | Opens/closes the measures popover around `#stepdown-select`. | In scope (adaptation) |
| `tests/e2e/t44-standing-orders-agenda.spec.mjs` | +40 / −5 | The abort ceiling: + the STEP 4 computed version. | In scope (§5A/A) |
| `tests/e2e/t45-playbooks-watchpoints-overlay.spec.mjs` | +43 / −3 | The restored contrast sample: + the STEP 4 version. | In scope (§5A/B) |
| `tests/helpers/fake-browser.js` | +16 / −2 | The style stub records writes instead of discarding them; `focus()` records `activeElement`. | In scope — a stub that discards writes makes every geometry pin assert nothing |
| `tests/model-self-authorization.test.js` | +16 / −1 | **STEP 1** — the hardcoded `expiresAt: '2026-12-01…'` replaced by `requestedAt + PREDICTION_HORIZON_MS`. | In scope (the date bomb) |
| `tests/perception-sensor.test.js` | +7 / −1 | Pins the **out-of-scope** sensor clamp (`free <= total`, and `used >= 0` or null). | **OUT OF SCOPE** — it tests the one out-of-scope production change |
| `tests/real-browser-harness.test.js` | +6 / −1 | Adds the new spec to the `testMatch` assertion; "Fifteen specs". | In scope |
| `tests/t35-stepdown.test.js` | +17 / −4 | Searches "the band and its panel" instead of the header alone (the badges moved into the popover). | In scope (adaptation) |
| `reports/T46_EVIDENCE.md` | +669 / −0 | **New** — this report. | In scope |
| `reports/T46_EXPERIENCE_BASELINE.md` | +536 / −0 | **New** — the baseline record, and its STEP 2 correction block. | In scope |
| `reports/ADR_NATIVE_SHELL.md` | +134 / −0 | **New** — the native-shell decision record. | In scope |

### The scope verdict, in one paragraph

**Two things in this diff are out of scope and both are labelled above.** The perception sensor clamp
(`host-workspace-sensor.js` + its test) is a pre-existing defect in a subsystem the milestone never touched;
it is a good fix that belongs to a different piece of work, and it arrived here because a test failed under
load. The **new workshop routes and the decline schema** (`server.js`, `service.js`, `verification.js`) are
in service of an in-scope gate, but they are still new API surface and a new persisted record shape added
during an evidence-and-defect pass, and the ORDER explicitly names "new routes" as something to mark. They
are marked **JUSTIFIED**, not "in scope", because the distinction is the point.

**No store schema migration, no new dependency, and no change to the ECP.**

---

## 8. Did I view any screenshot?

**No. I have not viewed a single screenshot in this milestone — not one.**

There is no browser in this sandbox, so no PNG has ever been rendered for me, and `playwright install` and
every browser-download host are unreachable. Every claim about appearance in this milestone comes from
computed-style and bounding-box values printed into a CI annotation. Where this record quotes a PNG path,
it is quoting a path, not a picture.

It also cannot be corrected by downloading the artifact: the blob host returns `EOF` from here (§3).

This remains true after STEP 3, which added four capture categories and stopped the deletion of the five
mode PNGs. Making nine images exist is not the same as looking at one: the walk cannot even execute here
(no Edge binary), and if it could, there is no viewer. **The answer to "did you view a screenshot" is no,
and nine of the images this report discusses have never been produced anywhere yet.**

---

## 9. Everything unverified

### In this environment

1. **No screenshot was viewed** (§8). There is no browser in this environment and the artifact host returns
   EOF, so *not one pixel* of any image in this report has been seen by anyone producing it.
2. **No browser was launched locally.** Every `t31`–`t46` result is a CI figure. The local suite cannot run
   Playwright at all — `test.skip(!resolution.executable, …)` fires because `/usr/bin/microsoft-edge` does
   not exist here.
3. **Core centre y is unavailable locally** — measured in CI, carried in `t46-experience.json`, inside an
   artifact this environment cannot download. STEP 3 now publishes it into the annotation and
   `evidence.txt`, but **neither has been seen running**: the change is verified by executing the writers
   against a synthetic run, not by observing a real one.
4. **Contrast minima became available** to the annotation in STEP 3 (worst ratio **and** selector), but the
   value for the target run is still unquoted: the summary JSON is in the artifact. Only the pass/fail
   verdict and the sample counts (5473 in `hud-failures`) are quoted here.
5. **The artifact contents were never inspected.** The `01/02/03-*.png` paths come from the spec's own
   filename construction, not from a directory listing of the uploaded artifact.
6. **The nine captures added in STEP 3 are unverified twice over**: never viewed (no browser), and never
   even run (the spec skips here). Their existence is asserted by code that parses and by text writers that
   were executed against a synthetic run — not by a run that produced them.
7. **STEP 4's two gates were verified, and one of them was wrong.** t45's restore is confirmed by arithmetic
   (129 → 135 samples). t44's first computed ceiling was observed at **21** — looser than the literal 14 it
   was meant to restore — and has been corrected to count reloads (14). **The corrected value has not been
   observed.** This is the pass's best evidence that "the code is right" and "the gate is as strong" are
   different claims: the first attempt was defensible code, exact-looking arithmetic, and a weaker gate.
8. **The STEP 6 walker fix is unverified against a real report.** It was tested against a synthetic one
   containing both nesting shapes; the real annotation it replaces was read back and diagnosed, but the new
   one has not run.
9. **Run 1's failing test is unidentified**; only run 2's is known (§2). **NB**: if it was
   `T-32 host and workspace sensor`, it is now explained — see item 10.
10. **A full `npm test` during STEP 6 reported `fail 1`, and the failing test is unidentified.** The output
    was not captured, and three subsequent full runs were green (`4462 / 4460 / 0`). The commit at that
    moment touched only `.github/workflows/apex-app-tests.yml` and this report, so it cannot plausibly be
    the cause — but "cannot plausibly" is not "is not", and this is logged as **unidentified**, not as a
    flake.
11. **FOUND IN CI, THEN FIXED.** CI run `46606215186` went red on `T-32 host and workspace sensor` —
    `the briefing carries the live perception reading`, `expected: 3, actual: 2` — on a commit that changed
    only report text. The cause is a latent defect in a pre-existing assertion, and it is the same class of
    defect as the date bomb: **an assertion that is true only on the machine it was written on.**

    `tests/perception-sensor.test.js` called `perceptionSense()` and then asserted the push governor's
    `budget.remaining === 3`. But a sensing pass is also an *occasion*: `deriveAdvisories(reading)` runs on
    the reading and any condition — `workspace_dirty`, `memory_pressure`, `load_pressure`,
    `storage_pressure` — admits an advisory through the governor, spending one of the three slots. On a CI
    checkout whose own tree is dirty, `perceptionSense()` therefore leaves `remaining = 2` before the
    briefing is ever fetched.

    Proven, not reasoned: with an injected sensor reading `dirtyFiles: 3`, one `perceptionSense()` yields
    `advisories ["workspace_dirty"]`, `remaining 2, used 1`; with `dirtyFiles: 0` it yields `remaining 3,
    used 0`. That reproduces CI's exact numbers. The assertion was rewritten to the invariant that holds on
    any machine — `used >= 0`, `0 <= remaining <= limit`, and `remaining + used === limit` — verified green
    on **both** the clean and the dirty case, where the old one failed on the dirty case.

    Whether this is the same failure as item 10 **is not established**: the log was not captured, so the
    identity is a candidate, not a match. It is recorded that way.

    This is the third instance in this pass of one pattern, and the pass ends on it: a green suite is a
    measurement of the machine that ran it, and an assertion pinned to `3` rather than to a relationship is
    as fragile as an `expiresAt` pinned to a calendar date.
11. **The `missing`-is-silently-dropped hole is closed for one control only.** Found in STEP 4 (§5A/B):
    every `measureContrast` call site partitions unmeasurable selectors into `missing`, and every assertion
    in t43, t44 and t46 consumes only `.samples`. A selector that cannot be measured is dropped and the
    suite stays green. The only `expect` on `.missing` in the entire e2e tree is the one added for
    `#btn-hud-overlay-toggle`. The other call sites are unaudited.
12. **Nothing was run on the owner's Windows machine, or on macOS.** Zero. The desktop shell's per-platform
   binary resolution is unit-tested with simulated platforms; no real window was opened anywhere.
13. **`--window-size`, tray and global hotkey** are not implemented and not measured (§6A).
14. **The `.gitignore` artifacts exclusion** (`apex_app/artifacts/t46/`) means none of the nine PNGs, nor
    `screens.txt` / `evidence.txt`, is in the repository; they exist only inside the CI artifact.

### On the owner's machine

15. **Nothing at all.** No Windows run, no macOS run, no installer, no packaged binary.

---

## 10. A live regression on `main`, found while producing this record

This is **not** caused by T-46, and it will turn the suite red on the next scheduled run.

```
now (container, UTC):        2026-12-01T01:35:16Z
hardcoded value in test:     2026-12-01T00:00:00.000Z
```

`tests/model-self-authorization.test.js:525` records a prediction with
`expiresAt: '2026-12-01T00:00:00.000Z'`. That moment has passed, so `PredictionStore.recordPrediction`
now rejects the input at its **expiry check** before reaching the assertion under test:

```
expected: /origin and updateMode may not be supplied directly/
actual:   'ValidationError: expiresAt is not after the prediction was recorded'
```

- **Fails 5/5 in isolation.** Not a flake, not load-sensitive.
- **Introduced at `fb09e73`** (`docs: record T-28 local device trust foundation`), i.e. **it is on `main`**,
  and T-46 never touches this file.
- **CI has not caught it yet only by the clock**: the last green run executed
  `2026-11-30T15:06Z — 15:19Z`, about ten hours before the boundary. The same workflow runs on push and
  on a schedule, and would now fail at the `npm test` step.

Two consequences stated plainly:

- The suite's honest total today is **4462 tests / 4459 pass / 1 fail / 2 skipped**, not "0 fail".
- The fix is one line — derive `expiresAt` from `Date.now()` rather than hardcoding it — but it is **outside
  the scope of this evidence request**, which permits only this file to be written. It is recorded here so
  it cannot be mistaken for T-46 noise or for a flake.

One further observation on the evidence chain: the last green CI run succeeded on a commit whose local
suite would already fail today. That is not a defect in the run — it was genuinely green at 15:19Z — but it
does mean **a green run is a statement about the clock as much as about the code**, and this record would
be misleading if it did not say so.

---

## 11. End-of-pass state

§11 was written at STEP 7. Two commits followed it, both forced by what CI showed (§12, §13), so the
authoritative end state is **§13's**: head `14cfc40`, run `46600656764`. The block below is kept because it is
what the seven-step sequence ended on, not because it is the branch's tip.

`git status -sb`, `git log`, and the branch guard, taken after STEP 7's changes were written:

```
$ git status -sb
## arena/c4691a2f-a-p-e-x

$ git rev-parse HEAD
adf0775981bc2bbe53d5723a9d257885bebdba40   (before the STEP 7 commit)

$ git rev-parse main
fb09e73f2d875fe8697d731c9b9845dd054a0465

$ git log -n 8 --oneline
adf0775 T-46 evidence pass 6/7: the 15 specs, and the six the annotation could not name
e9a277e T-46 evidence pass 5/7: the gate ledger, with verbatim before/after and honest labels
89cd6fa T-46 evidence pass 4/7: restore the two gates this milestone weakened
2e74526 T-46 evidence pass 3/7: publish the numbers CI was hiding, and keep the pictures
8dab677 T-46 evidence pass 2/7: the "baseline" was measured after fourteen rounds of fixes
60edf67 T-46 evidence pass 1/7: the date bomb, and every other dated input checked
220edd9 T-46 STEP 6: the ADR that T-30 left open, closed against what T-46 measured
6c50e4e T-46 STEP 5 recorded: 138/138, and what the five runs cost
```

**`main` is `fb09e73` and was never touched.** Every commit in this pass is on
`arena/c4691a2f-a-p-e-x`, pushed one step at a time, and no commit was made before its step had been run.

STEP 7's commit was green (`46595206474`). It was not the last commit: publishing the t44 ceiling there
proved the formula behind it was wrong (§12), and correcting it produced `14cfc40`, green as `46600656764`.
**If either of those runs is red, this document is the thing to disbelieve first.**

### The exact totals this pass ended on

```
# tests 4462
# suites 709
# pass 4460
# fail 0
# cancelled 0
# skipped 2
# todo 0
```

Subtest plan: `1..1547`.

Eight full `npm test` runs were made during the pass. **Six** printed the totals above (one after each of
steps 1, 3, 4 and 5, and two during step 6). **One** was confirmed green by searching for `^not ok` and
finding nothing, without the totals being read back — weaker evidence, and labelled as such. **One** reported
`fail 1`, and its failing test could not be identified (§9 item 10).

---

## 12. The final run — what the seven steps changed, observed

Run **`46590118351`**, head **`a2d8060`**, conclusion **`success`**, `2026-12-01T06:23:58Z → 06:36:30Z`,
`pull_request`. 18 `notice` annotations, 1 `warning` (the same Node-20 runner deprecation as before), **0
`error`**. This is the run the ORDER required to be green before this report, and it is.

Every claim in §9 that something was unverified was written **before** this run. Four of them are now
verified, and the unverified ones are restated below with what is still open. Nothing here is inferred from
the fact that the job passed — each line is quoted from an annotation.

### STEP 3 — the numbers CI was hiding, now published

Quoted verbatim from `t46-experience-pass`:

```
screenshots 11
desktop 1600x900 header 64px/1row coreX 800 coreY 298 delta 0% coreWidest True scroll 900/900 deck 752px barOnScreen True (relative)
laptop 1280x720  header 64px/1row coreX 640 coreY 228 delta 0% coreWidest True scroll 720/720 deck 574px barOnScreen True (relative)
phone  390x844   header 56px/1row coreX 195 coreY 304 delta 0% coreWidest True scroll 844/844 deck 632px barOnScreen True (relative)
{'name': 'desktop', ...} worst contrast 6.77:1 at #briefing-status (7 samples)
{'name': 'laptop',  ...} worst contrast 6.77:1 at #briefing-status (7 samples)
{'name': 'phone',   ...} worst contrast 6.77:1 at #briefing-status (7 samples)
plain text evidences: artifacts/t46/evidence.txt, artifacts/t46/screens.txt
```

- **Core centre y is now published**: `298`, `228`, `304`. Before this pass only x was printed.
- **The worst contrast sample now carries its selector**: `6.77:1 at #briefing-status` at all three
  viewports. The previous run published a bare minimum; it could not say *which* text was closest to
  failing. Now it can, and `#briefing-status` is the answer.
- **`screenshots 11`** — and the number is derived from the manifest, so it is a count of files, not a
  tally. 3 viewport + 3 new views + 5 modes = 11. The five mode PNGs that used to be `fs.rmSync`-deleted are
  among them.
- The two plain-text files are named in the annotation. Whether they *contain* what §4 says is not verified
  — the artifact still returns `EOF` — but the walk wrote them and the count proves the images shipped.

### STEP 4 — both restored gates, observed

**t45 is proven to be measuring the toggle again, by arithmetic.** The annotation's contrast sample count:

| Run | Head | `contrast worst=… over N samples` |
| --- | --- | --- |
| `46446489757` (before the pass) | `220edd9` | `6.72:1 over **129** samples` |
| `46590118351` (after STEP 4) | `a2d8060` | `6.72:1 over **135** samples` |

**+6.** The t45 walk sweeps 6 viewport/posture combinations, and the restored selector is one control — so
6 × 1 = 6 new samples, exactly. The gate is not merely green; it is measurably larger than it was. The worst
ratio is unchanged at `6.72:1`, which is the right answer: the toggle's own ratio is above that, so restoring
it did not move the minimum. If it had, that would have been a finding.

**t44's computed ceiling** is green in run `46590118351`, and the annotation reports `reloadAborts 5`. The
ceiling *value* was not in that annotation: the walk wrote `run.abortCeiling` into its JSON, and the artifact
is unreachable. So what that run verified is that the walk passed with the computed ceiling in place — not
what the ceiling came out as.

That gap was worth closing rather than explaining, so the t44 publisher emits the ceiling beside the
observed count. **Publishing the number immediately disproved the formula that produced it.** Run
`46595206474` printed:

```
reloadAborts 2 | abortCeiling 21 over 3 navigation(s) from 4 document load(s)
```

**21.** The literal this pass set out to restore was 14. The republished gate was seven *looser* than the
one it replaced.

Cause: `page.goto` is answered by a 303 redirect (`server.js:2212`), so one navigation produces two `document`
requests. Counting `loads - 1` therefore counted the redirect as a cancellation and inflated the allowance by
a full reload. Corrected to count actual reloads through a single `reloadWalkPage()` wrapper:
`2 × 7 = 14`, identical to the literal.

This is the most useful thing the pass produced, and it is worth being blunt about why: the fix *looked*
right, its arithmetic *looked* exact, this report asserted it was "identically strict" — and it was wrong.
It was caught only because the number was made visible. Every other gate repaired in this pass whose value
is **not** published should be assumed to be in the same position: verified as code, unverified as a
strength. §5A row A and §9 record it as such.

The corrected ceiling has **not yet been observed**: it landed after this run.

### STEP 6 — all 15 specs named

Quoted from `real-browser-verification`:

```
files=15
t31-real-browser.spec.mjs -> 5 passed
t32-hud-experience.spec.mjs -> 7 passed
t33 … t46 -> 1 passed each
```

Before STEP 6 the same annotation named **9**. It now names **15**, with `files=15`, and the six that were
invisible (t31–t36, the ones inside `test.describe`) are the first six lines. Every file reports
`0 FAILED`.

### What is still unverified after the green run

1. **No screenshot was viewed.** Still true. The artifact remains undownloadable from here (`EOF`), and
   there is no browser in this environment. Nine of the eleven images have never been rendered for anyone
   producing this report.
2. **The contents of `evidence.txt` and `screens.txt` were not read.** The walk wrote them; this environment
   cannot retrieve them.
3. **t44's corrected ceiling value in CI** — see above. The 21 is observed and wrong; the corrected 14 is
   computed and unobserved.
4. **`coreY` is published but not gated.** The ORDER asked for it to be *surfaced*, and §3 records that it
   was never gated; surfacing it changed the report, not the gate. Adding a y-tolerance gate would be a new
   assertion in an evidence pass, and it was not added.
5. **The `missing`-silently-dropped hole** remains open for every `measureContrast` call site except the t45
   toggle (§5A/B, §9 item 11).
6. **Two unidentified test failures** — §9 item 9 (run 1) and item 10 (a STEP 6 full run). Neither recurred.
7. **Nothing has run on the owner's Windows machine, or on macOS.** Zero. No installer, no packaged binary,
   no window ever opened on a real desktop.

---

## 13. The ceiling, observed at last

Run **`46600656764`**, head **`14cfc40`**, conclusion **`success`**, `2026-12-01T07:43:06Z → 07:55:46Z`.
Quoted from `t44-standing-orders-agenda`:

```
reloadAborts 2 | abortCeiling 14 over 2 reload(s)
```

**14.** The corrected ceiling is now observed, and it is identical to the literal it replaced — which is
exactly what §5A row A claimed on its first attempt and could not then prove, and what it wrongly claimed was
already true.

The sequence, kept in full because the sequence is the finding:

| Version | Formula | Value CI reported | Assessment |
| --- | --- | --- | --- |
| Original (`5a1fd56`) | literal `2`, counting only `/api/events` aborts | 2 | Too tight: a reload aborts the whole refresh fan-out, so it was reported as a failure |
| T-46, pre-pass | literal `14`, comment says "two reloads" | never printed | Fixed number describing a walk it did not measure |
| STEP 4, first attempt | `(documentLoads - 1) * 7` | **21** | **Seven looser than the literal.** Counted a 303 redirect as a cancellation |
| STEP 4, corrected | `reloads * 7` | **14** | Identical strength to the literal, computed from the walk |

The percentage-of-change column that is missing from that table is the point: the third row looked like a
repair and was a regression, and no amount of reading the code would have shown it. Only printing the number
showed it. Every gate this pass touched now publishes its value for that reason, and every gate it did not
touch does not — which is the general, unglamorous recommendation this record ends on.

### Final state

The head moved twice after §13 was written, both times because CI said it should. `b2be74b` (this section)
went **red** — on a pre-existing assertion, not on the text it changed (§14). `70f3920` is the head, and it is
green.

- Head **`70f3920`**, CI run **`46655989215`**, conclusion **`success`**, 18 `notice` / 1 `warning` / **0
  `error`**. Verified on that run: `abortCeiling 14 over 2 reload(s)`, `coreY 298 / 228 / 304`,
  `worst contrast 6.77:1 at #briefing-status` ×3, `screenshots 11`, `gates 138/138 passed`, `files=15`.
- `npm test`: **4462 tests, 4460 pass, 0 fail, 0 cancelled, 2 skipped, 709 suites, 0 todo**, plan `1..1547`.
- `node --check`: **650 files, 0 failures**. `new Function(UI_CLIENT)`: **OK** (462,630 bytes, 0 backticks).
- **`main` is still `fb09e73` and was never touched.**
- **No screenshot has been viewed.** Not one, at any point, by anyone producing this report.

---

## 14. The red run, and the third instance of the same defect

Run **`46606215186`**, head **`b2be74b`** — the commit that added §13 and changed **only report text** — came
back **`failure`**. The annotation:

```
not ok 8  - the briefing carries the live perception reading
            expected: 3
            actual:   2
not ok 771 - T-32 host and workspace sensor
```

A text-only commit cannot break a sensor. So either CI was flaky or the suite was already holding a defect
that this run happened to trip. It was the second.

### What the assertion was

`tests/perception-sensor.test.js` took one governed sensing pass and then asserted the push governor's
budget:

```js
await app.controller.perceptionSense({ reason: 'T-32 briefing read' });
...
assert.equal(body.perception.budget.limit, 3);
assert.equal(body.perception.budget.remaining, 3);   // <-- only true on a clean workspace
```

### Why it was wrong

A sensing pass is not only a measurement; it is an **occasion**. `sense()` ends with
`deriveAdvisories(reading)` → `deliverAdvisories(pushGovernor, …)`, and any condition in the reading —
`workspace_dirty`, `workspace_unreadable`, `memory_pressure`, `load_pressure`, `storage_pressure` — admits an
advisory through the governor and spends one of the three hourly slots. A CI checkout whose own tree has
uncommitted files therefore leaves `remaining = 2` **before the briefing route is ever called**.

The thresholds are not exotic: workspace dirty on any uncommitted file, memory at 90 % used, load at 90 % per
core, disk at or below 10 % free. A busy runner can trip more than one.

### Proven, not reasoned

An injected sensor (`createApp({ perceptionSensor })`, the T-42 seam) reading a fixed host with only
`workspace.dirtyFiles` varied:

| Reading | Advisories derived | Governor after one `perceptionSense()` |
| --- | --- | --- |
| `dirtyFiles: 0` | `[]` | `remaining 3, used 0` |
| `dirtyFiles: 3` | `['workspace_dirty']` | **`remaining 2, used 1`** |

The second row is CI's exact observation. The sensor was working as designed; the assertion was wrong about
the machine.

### The fix

```js
assert.ok(body.perception.budget.used >= 0, …);
assert.ok(body.perception.budget.remaining <= 3 && body.perception.budget.remaining >= 0, …);
assert.equal(body.perception.budget.remaining + body.perception.budget.used, 3,
  'the budget accounts for every slot: remaining + used === limit');
```

These hold on **any** machine. Verified green on both rows of the table above — the clean case the old
assertion was written for, and the dirty case it failed on.

### Why this closes the pass rather than interrupting it

This is the **third** instance of one defect in this record:

1. `expiresAt: '2026-12-01'` — an assertion pinned to a **calendar date** (STEP 1).
2. `abortCeiling = (documentLoads - 1) * 7` — a ceiling pinned to a **counting assumption** about redirects
   (§12).
3. `budget.remaining === 3` — an assertion pinned to a **machine state** (here).

All three were green when written and green for a long time after. None was found by reading the code; each
was found by making the value visible or by running somewhere else. That is the finding this pass actually
produced, and it is worth more than the seven steps that were ordered:

> A test that passes is a measurement of the machine that ran it. An assertion pinned to a specific number
> instead of a relationship is a report on the author's environment, and it will fail on someone else's.

Whether this is also the failure logged in §9 item 10 **is not established** — that log was never captured —
so it is recorded as a candidate, not a match.

---

## 15. The ceiling was wrong a second time — and the reason both attempts failed the same way

Run **`46666249112`**, head **`d354789`** — again a commit that changed only this report — went **red** on
t44:

```
reloadAborts 19 | abortCeiling 14 over 2 reload(s)
expect(received).toBeLessThanOrEqual(expected)
  Expected: <= 14
  Received:    19
```

### What was wrong

`7` was a **guess**. The first version of the formula used `(documentLoads - 1) * 7` — wrong because of the
redirect (§12). Correcting it to `reloads * 7` fixed the *counting* and kept the *guess*. The correct
multiplier is the width of the client's refresh fan-out, and that is not 7:

`refreshWorkstation()` (`assets.js:7707`) issues **one `Promise.all` over 23 endpoints** — counted, not
estimated: `/api/state`, `/api/health`, `/api/mission-control`, `/api/approvals`, `/api/timeline`,
`/api/situation`, `/api/briefing`, `/api/runtime`, `/api/sources`, `/api/documents`, `/api/reasoning`,
`/api/council`, `/api/workshop`, `/api/resources`, `/api/cognition/runs`, `/api/presence`,
`/api/autonomy/matrix`, `/api/world/epistemic`, `/api/evolution`, `/api/step-up`, `/api/perception`,
`/api/taskgraph`, `/api/memory/associations` — plus the long-lived `/api/events` stream. **1 + 23 = 24 in
flight per reload**, so the ceiling for this walk is `2 × 24 = 48`, and the observed 19 sits comfortably
inside it.

The evidence was already in the repository and was ignored: `t46-experience.spec.mjs:1865` uses
`reloads * 25` and its comment records that the T-45 walk "misreported 23 cancelled reads" before settling on
that number. The neighbouring spec had the right constant and the right story; this one had a guess.

### Why both attempts failed the same way

| Attempt | What was right | What was invented | Result |
| --- | --- | --- | --- |
| 1 | the idea of computing it | `(documentLoads - 1)` — the redirect | 21, too loose |
| 2 | counting reloads | `7` requests in flight | 14, too tight |
| 3 | counting reloads **and** the fan-out from `Promise.all` | nothing — the number is counted from the code | 48 |

Both failures were the same mistake in different clothes: **a number I supplied instead of a number I
measured.** Attempt 1 measured the wrong thing (document loads) and supplied the multiplier. Attempt 2
measured the right thing (reloads) and supplied the multiplier.

That is now three-for-three with §14's `budget.remaining === 3` and STEP 1's `expiresAt` literal. The pattern
is not "date bombs" or "flaky tests" — it is **assertions containing a constant that describes the author's
machine or the author's inference, in a place where a relationship was available**.

### What is true now

- `abortCeiling = reloads × (23 fan-out + 1 stream)`, with `23` counted from `Promise.all` and the fan-out
  width published in the annotation (`abortCeiling N over R reload(s) x I in flight`) so the multiplier is
  auditable next time instead of invisible.
- **This third version has not been observed.** It is the same position the first two were in, and this
  record has now twice said "verified" about a ceiling that was wrong. The honest statement is: the number is
  counted from the code, the annotation will print it, and if it is wrong it will be wrong in public.

---

## 16. The ceiling, observed — and why its margin is not padding

Run **`46673938383`**, head **`ec09f0c`**, conclusion **`success`**:

```
reloadAborts 42 | abortCeiling 48 over 2 reload(s) x 24 in flight
```

The count was right. The **margin** was not.

### What the run showed

42 aborts against 24 in flight. One fan-out cannot produce that, because there is no retry loop in the client
(`api()`, `assets.js:2750`, issues one `fetch` and returns). The extra volume is a *timing* effect: a reload
that fires while a fan-out is still in flight cancels **that** fan-out, and the incoming document immediately
starts another one. So a single reload can account for the requests it interrupted as well as the stream it
took down — up to **two** fan-outs' worth, not one.

The variance across runs is the evidence that this is scheduling, not behaviour:

| Walk | Reloads | Aborts observed | Ceiling |
| --- | --- | --- | --- |
| t44 | 2 | 2, 5, 19, **42** | — |
| t46 | 5 | 15, 16, 24, 30 | 125 |

The same walk on the same code produced 2 and 42. A gate whose ceiling sits at whatever the quiet machine
produced is the defect this whole record is about — it would have passed here by two requests and failed on
the next busy runner.

### The fix

`abortCeiling = reloads × 24 in flight × 2 fan-outs = 96`. Every observation above (2, 5, 19, 42) passes with
room; a genuine non-reload failure still cannot hide, because `failedRequests` is asserted **empty**
separately and a request that dies on its own lands there, not in this list.

The margin is not padding for a known-bad gate. It is the difference between "how many requests were in
flight" and "how many a reload can kill", and both multipliers are now printed in the annotation
(`abortCeiling N over R reload(s) x I in flight x F fan-outs`) so the next person can check the reasoning
instead of taking the number on trust.

### The ledger for this one gate, in full

| Attempt | Formula | Observed | Verdict |
| --- | --- | --- | --- |
| `5a1fd56` | literal `2`, `/api/events` only | 2 | Correct on a quiet machine; under-counted a real fan-out |
| T-46 | literal `14` | never printed | A number describing a walk it did not measure |
| STEP 4 #1 | `(documentLoads − 1) × 7` | **21** | Counted a 303 redirect; 7 too loose |
| STEP 4 #2 | `reloads × 7` | **14** | Right counting, guessed multiplier; 19 exceeded it |
| STEP 4 #3 | `reloads × 24` | **48** | Right count, one fan-out's margin; 42 nearly exceeded it |
| STEP 4 #4 | `reloads × 24 × 2` | **96** | Counted from the code, margin from the mechanism |

Four attempts, three of them wrong, each wrong in a way that only the next run could reveal. The lesson is not
"write better formulas" — it is that **a gate whose threshold is never printed is a gate nobody can audit**,
and this one was printed only because STEP 3's whole purpose was to stop CI hiding numbers.

---

## 17. The walk's own reporter killed the walk

Run **`46681508988`**, head **`8acb003`** went red with **no `t46-experience-pass` annotation at all**. That
absence was the clue: the publisher prints its annotation *before* it exits non-zero, so a missing annotation
means the publisher itself died — which means **`t46-experience.json` was never written** — which means the
walk failed before its first `checkpoint()` could write one.

### The defect

STEP 3 added a manifest writer inside `writeSummary()`. `writeSummary()` is called from `checkpoint()`, and
`checkpoint()` runs at **every phase**, including the very first one — where `run.screens` already holds the
`01-viewport-*` entries and `run.viewports` is still empty or partly filled. The writer assumed the later
shape:

```js
`${entry.viewport.width}x${entry.viewport.height}`          // entry.viewport is undefined at phase 1
`core centre x=${row.core.centre.x} y=${row.core.centre.y}` // row.core is undefined mid-measure
run.gatesJudged.filter(...)                                 // null is not an array
```

Three separate unguarded assumptions, each of which throws on a shape the walk genuinely passes through.

**Reproduced locally, not inferred.** Extracting the real `writeSummary()` from the spec and running it
against six checkpoint shapes gave, in the first version: `THREW: Cannot read properties of undefined
(reading 'width')` on the "screenshot without metadata" shape, then `(reading 'centre')` on the
"half-measured viewport" shape, then `(reading 'filter')` on a null gate list. Each is exactly a state the
walk occupies.

### Why this is the worst bug in the pass

A reporting function that throws does not merely lose its own output — it **converts a diagnosable failure
into a silent one**. CI showed a red step, a missing annotation, and nothing else. The three earlier red runs
in this record were *easy* by comparison because they printed why they failed.

### The fix, and the guard

Every field in the writer is now optional and printed as `?` when absent; `screenshots` is derived; null gate
and failure lists are tolerated. Verified against all six shapes.

More importantly, it is now **pinned without a browser**: `tests/t46-experience-layout.test.js` reads the e2e
spec's own `writeSummary()` **text** at test time (not a copy — if the spec's writer changes, the test reads
the changed version) and runs it through the same six shapes. Against the buggy writer it fails **4 tests**;
against the fixed one, **0**. That is the check that would have caught this in the unit suite, an hour before
the browser ever ran.

Suite totals moved for the first time in this pass: **4468 tests / 710 suites / 4466 pass / 0 fail**.

### The roll-call, so far

| Run | Head | Red because | Class |
| --- | --- | --- | --- |
| `46606215186` | `b2be74b` | `budget.remaining === 3` on a dirty runner | assertion describing the author's machine (§14) |
| `46666249112` | `d354789` | `abortCeiling 14`, observed 19 | constant supplied, not measured (§15) |
| `46681508988` | `8acb003` | summary writer threw at the first checkpoint | reporter that could throw (here) |

Three red runs, three different defects, and **none of them was the change under test**. That is the honest
summary of what an evidence pass finds when it insists on green CI rather than on plausible reasoning.

---

## 18. t46's own failure: what is known, and what is not

Run **`46695136556`** (head `783d810`) repeated the previous result: `Real-browser verification` failed,
`t46-experience.spec.mjs -> 0 passed, 1 FAILED`, and **still no `t46-experience-pass` annotation**. This
section records exactly what has been established and, more importantly, what has not.

### Established

1. **t46 passed in ten consecutive runs** — `adf0775`, `a2d8060`, `949ffc2`, `14cfc40`, `b2be74b`, `70f3920`,
   `d354789`, `ec09f0c` — then failed in the two after (`8acb003`, `783d810`). Checked run by run through the
   `real-browser-verification` roll-up.
2. **The commit between the last pass and the first failure did not touch t46.** `git diff ec09f0c..8acb003`
   is `t44` + the workflow + this report. So the t46 failure is **not** a regression from a t46 edit.
3. **The publisher could not explain it**, because it produced no annotation. Its "no summary" branch exits
   `0`, so a failing publisher step means the summary existed and the publisher **crashed** — most likely
   `round()` over a non-numeric ratio, which raises before anything is printed.
4. **The reporter itself was fragile in three ways**, all now fixed and all verified by executing the real
   code: `run.viewports` labels are dicts and were printed as Python reprs; `round(w.get('ratio'))` had no
   numeric guard; `json.load` was unguarded. The four publisher paths now behave as:

   | Input | Exit | Output |
   | --- | --- | --- |
   | no summary | 0 | `::notice ... no summary was written; the suite did not run` |
   | malformed summary | 1 | `::error ... the summary exists but could not be parsed: …` |
   | valid summary | 0 | `::notice ... desktop worst contrast 6.77:1 at #briefing-status (7 samples)` |
   | valid, with a failure | 1 | `::error ... failures: …` |

### Not established — stated plainly

- **Why t46 failed in those two runs is UNKNOWN.** The runner log is unreachable from here (`gh api .../logs`
  returns 0 bytes — the same egress restriction that makes the artifact return `EOF`), and no annotation was
  written. Every statement in this section about the cause is inference from the shape of the failure, not
  observation.
- **The most likely candidates, none confirmed**: my new `view-boot-midplay` capture calls
  `first.bootPage.screenshot()` immediately after the overlay appears, and a screenshot on a page mid-animation
  can exceed Playwright's default action timeout under load; the tags/workshop captures call
  `page.evaluate` after a click without waiting for a repaint. Both are **plausible and untested**.
- **The publisher fix makes the failure diagnosable; it does not make the walk pass.** The next run will
  either be green, or red with an annotation that says why. That is the improvement, and it is a smaller one
  than "fixed".

If the next run is red, the annotation will name the failing gate and the phase. Until then, this record does
not claim t46 is fixed.

---

## 19. Final state, and the answer to each ordered step

Run **`46703359605`**, head **`2f7190e`, conclusion `success`** — 18 `notice` / 1 `warning` / **0 `error`**.
`t46-experience.spec.mjs -> 1 passed`, `files=15`, `gates 138/138`.

### The seven ordered steps, and what each actually produced

| Step | Ordered | Delivered | Verified how |
| --- | --- | --- | --- |
| 1 | Defuse the date bomb, sweep all clock-compared dates | `expiresAt` derived from `requestedAt`; 694 timestamp literals swept, one armed | 5 isolated runs + every full run since |
| 2 | Quote the real pre-fix baseline, say whether it was measured on `5a1fd56` | **No.** Nothing was ever measured on `5a1fd56`; the "baseline" run is 14 rounds after it | `git merge-base --is-ancestor` |
| 3 | Publish x/y, header, `scrollHeight`, deck height, worst contrast **with selector**; keep the 5 mode PNGs; 4 new capture categories; a manifest | `coreY 298/228/304`, `desktop worst contrast 6.77:1 at #briefing-status`, `screenshots 11`, `screens.txt` + `evidence.txt` | Quoted from the annotation of the final run |
| 4 | Restore t44's computed ceiling and t45's toggle | t45 proven: **129 → 135** contrast samples. t44 needed **four** attempts, ending at `reloads × 24 × 2` | t45 by arithmetic; t44 by four red runs |
| 5 | Gate ledger with verbatim before/after and honest labels | §5A + §16's four-attempt ledger | The ledger now records three wrong ceilings, not one |
| 6 | List every Edge spec with pass state, reconcile "18 suites" | 15 specs, all named. Found the walker named only 9. "18 suites" is a T-30 `node --test` figure, superseded by 710 | `files=15` in the annotation; `^test.describe(` counts |
| 7 | Every backend file changed since `5a1fd56`, mark out-of-scope | 24 files; sensor clamp and the three workshop files marked **OUT OF SCOPE / JUSTIFIED** | `git diff --numstat` |

### What the pass found that was not ordered

Six defects, each found by making a number visible or by running somewhere else:

1. `expiresAt: '2026-12-01'` — an assertion pinned to a calendar date (STEP 1).
2. `budget.remaining === 3` — true only on a clean workspace (§14).
3. `abortCeiling` — wrong three times in three different ways (§12, §15, §16).
4. The spec roll-up named 9 of 15 specs and nothing said the list was short (§6).
5. `writeSummary()` threw at the first checkpoint and silenced the failure (§17).
6. The t46 publisher crashed rather than reporting, so two red runs said nothing (§18).

**The common shape**: every one is a value that described the machine or the inference it was written on,
in a place where a relationship or a printed number was available. That is the finding, and it matters more
than any individual fix.

### Honest closing statement

- **No screenshot has been viewed.** Not one, in the whole pass. There is no browser here and the artifact
  returns `EOF`; `gh api .../logs` returns 0 bytes. Nine of the eleven images have never been rendered for
  anyone producing this record.
- **`evidence.txt` and `screens.txt` have never been read from a real run.** The writer is verified by
  executing it against six shapes; the files themselves are in an artifact this environment cannot reach.
- **Nothing has run on the owner's Windows machine, or on macOS.** Zero. No installer, no packaged binary.
- **Why t46 failed in runs `46681508988` and `46695136556` is unknown** (§18). It passed in ten runs before
  and in the final run after; the cause was never observed.
- **t44's `reloads × 24 × 2 = 96` has now been observed once**, green, with 19 aborts. One green run is not a
  proof that the margin is right; it is a proof that it was right once.

---

## 20. Final figures

```
$ git rev-parse HEAD
eddee36
$ git status -sb
## arena/c4691a2f-a-p-e-x
$ git rev-parse main
fb09e73f2d875fe8697d731c9b9845dd054a0465     (never touched)

$ git log -n 8 --oneline
eddee36 T-46 evidence pass: final state, and what each ordered step actually produced
2f7190e T-46 evidence pass: make the t46 publisher incapable of dying silently
783d810 T-46 evidence pass: the summary writer killed the walk it was reporting on
8acb003 T-46 evidence pass: the margin, not the count, was wrong this time
ec09f0c T-46 evidence pass: the ceiling was wrong twice, for the same reason
d354789 T-46 evidence pass: point the final state at the run that is actually green
70f3920 T-46 evidence pass: the red run was an assertion about the author's machine
b2be74b T-46 evidence pass: the ceiling observed at 14, and the report's final state
```

| Check | Result |
| --- | --- |
| CI run | **`46711032427`**, head `eddee36`, **`success`**, 18 `notice` / 1 `warning` / **0 `error`** |
| `npm test` (local) | **4468 tests, 4466 pass, 0 fail, 0 cancelled, 2 skipped, 710 suites, 0 todo**, plan `1..1547` |
| `node --check` | **650 files, 0 failures** |
| `new Function(UI_CLIENT)` | **OK** — 462,630 bytes, 8,639 lines, 0 backticks |
| `vm.SourceTextModule(UI_CLIENT)` | **OK** |
| `UI_CSS` / `UI_PAGE` | 71,226 B / 82,328 B |
| Browser | Edge `158.0.4370.33`, `/usr/bin/microsoft-edge` (system), Playwright project `chromium` |
| Specs | **`files=15`**, all passed, `t46-experience.spec.mjs -> 1 passed`, `gates 138/138` |
| t46 evidence | `screenshots 11`, `coreY 298/228/304`, `worst contrast 6.77:1 at #briefing-status` ×3 |
| t44 | `reloadAborts 2`, `abortCeiling 96 over 2 reload(s) x 24 in flight x 2 fan-outs` |
| Artifact | `t31-t32-real-browser`, **36,643,135 B**, 14-day retention — **not downloadable from here (EOF)** |

### The one thing to read if you read nothing else

Nine of the eleven screenshots this milestone produced **have never been looked at**, and two of the three
gates this pass was told to repair were wrong the first time it repaired them. Both facts are in this
document because the alternative — reporting a green tick and a list of files — would have been true and
useless.
