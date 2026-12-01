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

**What is captured:**

| Path | Content |
| --- | --- |
| `apex_app/artifacts/t46/01-viewport-desktop.png` | 1600×900 deck |
| `apex_app/artifacts/t46/02-viewport-laptop.png` | 1280×720 deck |
| `apex_app/artifacts/t46/03-viewport-phone.png` | 390×844 deck |

That is the whole persistent set: the run reports `screenshots 8`, but the other five are the mode
captures, and **the spec deletes them after comparing them** (lines 1005-1012), keeping only the
comparison result. They never reach the artifact.

**What does not exist, for the four categories requested:**

| Requested | Status |
| --- | --- |
| boot | **No screenshot.** The boot walk asserts overlay state, timing and step count; it never calls `page.screenshot`. |
| deck ×3 | **Yes** — `01/02/03-viewport-{desktop,laptop,phone}.png` |
| each of the 5 modes | **Captured then deleted** (`mode-{classic,tactical,overwatch,synthesis,quiet}.png`). Only the pairwise byte-diff verdict is retained. |
| overlay with tags | **No screenshot.** Asserted through DOM reads (`drawn`, `visible`, `corners`, `tiers`, ids). |
| workshop wireframe with a selected part | **No screenshot.** Asserted through DOM reads (node ids, coordinates, `aria-selected`, status text). |

This is a genuine gap between what the milestone measured and what it preserved as image evidence. The
gates cover all five categories; only three PNGs survive.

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
| **After** (this pass) | `const navigations = Math.max(0, documentLoads.length - 1);`<br>`const abortCeiling = navigations * 7;`<br>`expect(abortCeiling, …).toBeGreaterThan(0);`<br>`expect(abortedStreams.length, `navigations ${navigations}, ceiling ${abortCeiling}`).toBeLessThanOrEqual(abortCeiling);` |
| **Label** | **RESTORED, then STRONGER** |

The intermediate state (during T-46, before this pass) was `expect(abortedStreams.length).toBeLessThanOrEqual(14)`
with a comment asserting "two reloads". That is where the ceiling was **weakened**: a literal 14 with a
prose justification. The number 2 → 14 was not itself the defect — a reload really does cancel the refresh
fan-out now, and `failedRequests` is asserted empty above it, so the allowance cannot absorb a genuine
failure. The defect was that the ceiling was a **hardcoded literal describing a walk it did not measure**.
A third reload would have made 14 silently unsafe; a removed reload would have left it slack. Computing
`(documentLoads - 1) * 7` from the browser's own navigation events, and publishing `run.navigations` and
`run.abortCeiling`, makes the ceiling a function of the walk. Today it evaluates to **14 for 3 document
loads**, i.e. exactly as strict as the literal — and a broken counter yields 0, which the `toBeGreaterThan(0)`
guard rejects rather than silently emptying the gate.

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

## 6. `ADR_NATIVE_SHELL.md` in three lines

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

## 7. Every backend file touched in T-46

Range `5a1fd56..HEAD`. Five non-test production files.

| File | Δ | Why |
| --- | --- | --- |
| `src/ui/server.js` | +104 / −3 | **Token exchange kept the page's parameters** (`?quick=1`, `?boot=1`, `?boot=0`, `?boot=fail` were silently dropped by redirecting to the bare root — two hosted gates failed on it, correctly). **Bootstrap refusal 400 → 409** (a governed refusal is an outcome, not a malformed request; 400 made Chrome log a failed resource in every walk that opened a boot screen). **New `GET /api/workshop/artifact`** so the map draws geometry from the record's own components rather than from a summary. **New `POST /api/workshop/decline`**, which spreads the service result and answers 409 on a refusal instead of reporting `recorded: true` unconditionally. |
| `src/ui/assets.js` | +1828 / −? | The shipped client. STEP 1 shell/layout, STEP 2 boot, STEP 3 five modes, STEP 4 evidence brackets (incl. `evidenceKindOf` reading `provenance.memoryKind`), STEP 5 composition map and its controls, and the STEP 4/5 CSS. |
| `src/workshop/service.js` | +54 / −4 | `decline()`: requires a reason, refuses a second decline with `ALREADY_DECLINED`, refuses an accepted sheet with `ALREADY_ACCEPTED`, and `verificationSummary()` now reports `decline` alongside `verification` and `promotion`. |
| `src/workshop/verification.js` | +20 / −1 | `WORKSHOP_DECLINE_SCHEMA` (`apex.workshop.decline/1`), its ledger validation (a decline must carry a reason), and `latestDecline()` in the shape of `latestPromotion()`. |
| `src/perception/host-workspace-sensor.js` | +11 / −1 | Clamps `freeBytes` to `totalBytes`. `totalmem()`/`freemem()` are two reads; on a container reclaimed between them free can exceed total, producing a negative `usedBytes`. This was the intermittent `T-32 host and workspace sensor` failure, reproducible only under full-suite load. |

Also touched, non-production: `.github/workflows/apex-app-tests.yml` (+139, the T-46 annotation publisher),
`apex_app/playwright.config.mjs` (wires the new spec), `.gitignore` (+5, ignores the artifacts directory),
and `reports/T46_EXPERIENCE_BASELINE.md`, `reports/ADR_NATIVE_SHELL.md` (new).

**No store schema migration, no new dependency, and no change to the ECP.**

---

## 8. Did I view any screenshot?

**No. I have not viewed a single screenshot in this milestone — not one.**

There is no browser in this sandbox, so no PNG has ever been rendered for me, and `playwright install` and
every browser-download host are unreachable. Every claim about appearance in this milestone comes from
computed-style and bounding-box values printed into a CI annotation. Where this record quotes a PNG path,
it is quoting a path, not a picture.

It also cannot be corrected by downloading the artifact: the blob host returns `EOF` from here (§3).

---

## 9. Everything unverified

### In this environment

1. **No screenshot was viewed** (§8).
2. **No browser was launched locally.** Every `t31`–`t46` result is a CI figure. The local suite cannot run
   Playwright at all.
3. **Core centre y is unavailable** — measured in CI, carried in `t46-experience.json`, and that file is
   inside an artifact this environment cannot download (§3).
4. **Contrast minima are unavailable** for the same reason; only the pass/fail verdict and the sample
   counts (5473 in `hud-failures`) are quoted.
5. **The artifact contents were never inspected.** The `01/02/03-*.png` paths in §4 come from the spec's
   own filename construction, not from a directory listing of the uploaded artifact.
6. **The five mode PNGs cannot be inspected even in principle** — the spec deletes them (§4).
7. **Run 1's failing test is unidentified**; only run 2's is known (§2).
8. **Nothing was run on the owner's Windows machine, or on macOS.** Zero. The desktop shell's per-platform
   binary resolution is unit-tested with simulated platforms; no real window was opened anywhere.
9. **`--window-size`, tray and global hotkey** are not implemented and not measured (§6).
10. **The `.gitignore` artifacts exclusion** means the three deck PNGs are not in the repository; they exist
    only inside the CI artifact.

### On the owner's machine

11. **Nothing at all.** No Windows run, no macOS run, no installer, no packaged binary.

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
