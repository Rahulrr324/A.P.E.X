# T-46 STEP 0 — Baseline and gates (2026-11-19)

Baseline is measured **in CI**, in a real Chromium build, on the shipped page at the shipped
commit. The development sandbox has no browser binary and no way to download one, so no number in
the *Measured* column below was produced here. What this file records is: the gates as code, the
harness that produces the numbers, and the honest statement of what has and has not run.

- Branch: `arena/c4691a2f-a-p-e-x`, from `5a1fd56` (T-45 close-out). `main` stays `fb09e73`.
- Spec: `apex_app/tests/e2e/t46-experience.spec.mjs`
  (the brief names `t46-experience.spec.js`; every suite in this tree is `.spec.mjs`, so the file
  follows the tree's convention — a deviation from the brief's filename, not from its intent).
- Wiring: `apex_app/playwright.config.mjs` `testMatch` (the brief calls it `playwright.config.js`),
  `apex_app/tests/real-browser-harness.test.js` (the brief calls it `t31-browser-suite-wiring.test.js`),
  `.github/workflows/apex-app-tests.yml` (the brief calls it `ci.yml`).
- Fixture: `apex_app/tests/e2e/t46-fixtures.mjs`.
- Summary written by the run: `apex_app/reports/t46-experience.json`.
- Screenshots: `apex_app/artifacts/t46/` (uploaded as a workflow artifact).

## The gates, as code

`T46_GATES` in `tests/e2e/t46-fixtures.mjs` is the single definition; the spec, the baseline report
and the CI annotation all quote it.

| Gate | Value | Measured on |
| --- | --- | --- |
| Header height, desktop | ≤ 64 px, one row | 1600×900, 1280×720 |
| Core centre horizontally | within 5 % of viewport centre | 1600×900, 1280×720 |
| Core is the largest element | widest painted element in the deck | 1600×900, 1280×720 |
| Document scroll height | ≤ `innerHeight` | 1600×900, 1280×720 |
| Deck height | ≤ 100 vh | 1600×900, 1280×720 |
| Command bar | visible without scrolling, docked bottom | 1600×900, 1280×720 |
| Panels scroll internally | every panel's overflow is inside the panel | both desktop viewports |
| Mobile | Core top, cards stacked, bottom bar, no horizontal scroll | 390×844 |
| Contrast | ≥ 4.5 : 1 | every viewport |
| Boot sequence | ≤ 4000 ms, ≤ 3 Hz flash, real sources, skippable | 1280×720 |
| Mode pairs | differ in ≥ 3 of 5 properties, and ≥ 2 % of pixels | 1280×720 |
| Overlay tags | 0 with no records, N with N records, every id resolves, every tier agrees with its record | 1280×720 |
| Workshop | accept/reject, select, pan/zoom clamped to 0.5..3, path escape refused | 1280×720 |
| Composition map | draws the stored sheet, marks cycles, reports orphans, publishes its bounds | 1280×720 |
| Evidence brackets | cap 12 + "+k more", id-less not framed, empty hidden, four corners, visible | 1280×720 |

## Measured

Every cell below is copied from the CI annotation `t46-experience-pass` of run **`46438804420`**
(head `44e727a`, browser `158.0.4370.33`, platform `linux`), whose last field reads
**`gates 138/138 passed`** — STEP 1 through STEP 5 in one walk. Nothing here is estimated, and the one
cell the annotation does not carry says so instead of guessing.

This section was first measured at run `46051793546` (`gates 53/53 passed`, STEP 1 alone). The table has
not changed since — the geometry held across every later run — but the citation now points at the
run that also carries the boot, mode and bracket evidence, so a reader who checks any one number is
checking it against the same walk as the rest of this file.

**A correction, added 2026-12-01: this table is NOT a pre-fix baseline, and it was never measured on the
pre-fix commit.**

`46051793546` ran at head `c817d0d` — *T-46 STEP 1 round 14* — which is fourteen iterations of T-46
layout work **after** `5a1fd56`. The numbers above therefore describe the deck *after* it was fixed, on
the last round of STEP 1. They are the settled geometry, not the starting geometry.

Nothing was ever measured on `5a1fd56`, and nothing could have been: the T-46 walk does not exist in that
tree. The first T-46 commit is `b5417c8` (*STEP 0+1*), which is where the measuring instrument itself
landed, and every run in this file has a head that is a descendant of it:

| Run | Head | Position relative to `5a1fd56` |
| --- | --- | --- |
| `46051793546` | `c817d0d` | after — *STEP 1 round 14* |
| `46178907999` | `d95bb31` | after — *STEP 2 round 7* |
| `46261011711` | `58e5c65` | after — *STEP 3* |

So the pre-fix state of this deck is **described, not measured**: §*The defects this milestone is
answering* reads the shipped CSS at `5a1fd56` (a grid header, `min(260px,70vw)` Core, ~2 000 px document)
and says outright that "nothing in the tree has ever measured it". That is the honest limit of the
baseline claim: causes read from source at `5a1fd56`, effects measured only after the fixes.

To obtain a true pre-fix baseline, the walk would have to be run against `5a1fd56`'s CSS — which means
checking out that tree, carrying the T-46 spec into it, and running CI there. That has not been done, and
this file does not simulate it.

The annotation, verbatim:

```
desktop 1600x900 header 64px/1row coreX 800 delta 0% coreWidest True scroll 900/900 scrolls False deck 752px barOnScreen True (relative)
laptop  1280x720 header 64px/1row coreX 640 delta 0% coreWidest True scroll 720/720 scrolls False deck 574px barOnScreen True (relative)
phone   390x844  header 56px/1row coreX 195 delta 0% coreWidest True scroll 844/844 scrolls False deck 632px barOnScreen True (relative)
heartbeat beats=3 firstMs=60 degradedMs=3 recovered=Connected
tags seeded 2/2 drawn visible 2 corners [4] tiers ['inferred', 'observed'] resolved 2/2 (server holds 2)
tiers agree 2/2 pairs ['model_conclusion->inferred', 'user_fact->observed']
tags empty 0 drawn hidden True
tags capped 12 of 30 more +18
tags idless 1 drawn ids ['mem_real_1']
workshop sheet ws-4ac93d9461d3ad08 nodes 3 links 2 cycled 2 blank 0
zoom start 1 top 3 bottom 0.5 label 300%
pan keyed 40,40 clamped 400
decline declined reason 'refused in the T-46 walk: the cycle is real'
console 0 page 0 requests 0 reloadAborts 32
gates 138/138 passed
```

| Measurement | 1600×900 | 1280×720 | 390×844 |
| --- | --- | --- | --- |
| Header height (px) / rows | **64 / 1** | **64 / 1** | **56 / 1** |
| Core centre (x, of viewport centre) | **800 (of 800), delta 0 %** | **640 (of 640), delta 0 %** | **195 (of 195), delta 0 %** |
| Core is largest element in the deck | **True** | **True** | **True** |
| `documentElement.scrollHeight` / `innerHeight` | **900 / 900, scrolls False** | **720 / 720, scrolls False** | **844 / 844, scrolls False** |
| Deck height (px) | **752** | **574** | **632** |
| Command bar visible without scrolling | **True (in flow, not fixed)** | **True (in flow, not fixed)** | **True (in flow, not fixed)** |
| `scrollWidth === clientWidth` | **True** | **True** | **True** |
| Contrast, worst sample | not in this annotation — see note | not in this annotation — see note | not in this annotation — see note |

**The contrast note.** The spec measures it and gates it at ≥ 4.5 : 1 on every viewport, and the gate
passed (it is one of the 53). The measured minima are written to
`apex_app/reports/t46-experience.json`, which ships inside the `t31-t32-real-browser` artifact, and the
artifact's blob store is not a host this environment can reach — so the *number* is not quoted here
rather than being repeated from memory. The T-45/T-32 walk, which does print its minimum in an
annotation, reports `contrastChecked 5544` samples over `1600x900, 1280x720, 390x844` with
`failures []` in the same run.

**What was fixed to get here, in order.** Each of these was a real defect the hosted walk found and the
local suite could not: the phone `.stage` had a 0 flex-basis and measured 250 px while containing
1,336 px of children, so it painted the Core past its own bottom edge and the rails landed on top of it
(`flex: 0 0 auto` fixed it); the caption had two rules and the older `max-width: 24rem` won; prose was
bounded by a character count that measured 526 px under a 425 px reticle, and is now bounded by the
Core's own fit; the bar and the navigation were both `order: 4`, and equal orders fall back to document
order, so the bar painted above the nav. The instrument's own defects are in the next section.

## The defects this milestone is answering

Read from the shipped CSS at `5a1fd56`, not guessed. Each is a cause of a review finding, and each
has a gate above that fails until it is fixed.

1. **The header is a grid, not a row.** `.topbar{display:grid;grid-template-columns:auto 1fr auto}` with
   `padding:.85rem 1.25rem`. The middle column holds `.topbar-meta` — nine badges that `flex-wrap` —
   and the third holds `.topbar-actions` — eleven controls that also wrap. At 1600 px the middle column
   carries a nine-badge run and the action column an eleven-control run, so the header is several rows
   tall. There is no height gate on it at all today; nothing in the tree has ever measured it.
2. **The Core is not centred and is not large.** `.deck{grid-template-columns:minmax(18rem,1fr) minmax(22rem,1.35fr) minmax(18rem,1fr)}`
   and `.core{width:min(260px,70vw)}`. The Core sits in the middle column of a three-column grid at a
   fixed 260 px, so it is neither the widest thing on the deck nor necessarily at the viewport's centre.
3. **The document scrolls.** `.deck` carries `padding: 1rem 1.25rem 6rem` and stacks panels in three
   columns whose natural heights sum well past 900 px, and the command bar sits *after* the deck in
   document order — so the bar an owner types into is at the bottom of a ~2 000 px document rather
   than docked. Reaching it means scrolling past every panel.
4. **The phone layout is the desktop layout, narrower.** The only answer to a 390 px viewport today is
   `@media (max-width: 720px)` adjustments; the deck keeps its three-column intent, the rails keep
   their order, and the command bar is still wherever the document puts it.

## STEP 2 — boot: measured

The gates are in the same walk as STEP 1, so the numbers below come from the same annotation. Run
**`46178907999`** (head `d95bb31`, browser `158.0.4370.33`), which is the first run in the milestone
that is green **end to end** — every suite t31..t46 at `notice`, not only T-46:

```
gates 70/70 passed
heartbeat beats=3 firstMs=82 degradedMs=2 recovered=Connected
console 0 page 0 requests 0 reloadAborts 4
```

| Gate | Value | Measured |
| --- | --- | --- |
| Runs per browser session | once — `sessionStorage apex.boot.shown` | marker written at start |
| A reload replays it | **no** | second load in the same context |
| Steps reported | **6**, every one a real state | 2 read by the doctor, 4 reported *not run* by the read-only reveal |
| A forced replay reads | **6 of 6** | `?boot=1` — a replay *is* a bootstrap |
| Finishes inside the budget | yes, ≤ **4000 ms** | the sequence's own clock, gated |
| `?quick=1` | skips | connectivity still reported |
| `?boot=0` | skips | — |
| Reduced motion | skips, no pacing | `prefers-reduced-motion` context |
| A failed bootstrap still leaves | yes | `?boot=fail` — an ordinary failed request |
| Flash | **0 changes in 1.2 s** | sampled live, while the overlay is visible |

### The reading I chose, and why

The brief says "per-session" without saying per what. **Once per browser session**: not per page load,
because a refresh is the same session and replaying a four-second check on every refresh is the thing an
owner complains about; not per workstation, because the first thing a returning owner sees should not be
a boot screen. The marker is written when the sequence *starts*, so a failed sequence is not retried in
a loop. An unseeded directory is unchanged (T-36): it shows on every load, because setting up a
workstation is not a per-session event.

### What STEP 2 found, in the order it found it

Each of these was a real defect, and each was found by a hosted run rather than by reading:

1. **A session reveal took the "a sequence is running" slot.** When the first read then reported an
   *unseeded* directory, T-36's genuine wake was refused and the workstation looked awake before it had
   been set up. The decision and the start moved into the snapshot handler.
2. **A session reveal held the Core at Dormant** — a Core *hiding* a Degraded, which the brief forbids.
   `maskCore` is a parameter now: only a genuine wake may claim the Core.
3. **`bootSkipReason()` was never called.** The rules were written, described in a comment, pinned by
   tests that asserted they existed — and nothing ever asked it. `?quick=1` did nothing.
4. **The token exchange dropped every page parameter.** `location: '/'` on the 303, so the client's
   `location.search` was always empty. Two rounds of "`?quick=1` does nothing" were this.
5. **A splash screen ran a governed write.** The session reveal called `POST /api/system/bootstrap`, so
   under lockdown it was refused, the browser logged a failed resource, and every walk asserting an
   empty console recorded it. `readOnly` is now a second axis beside `maskCore`.
6. **Chrome logs *every* non-2xx as a console error** — 409 as well as 400. Changing the code was not a
   fix; removing the write was.

## STEP 3 — modes: measured

The gates are in the same walk. Run **`46261011711`** (head `58e5c65`) reported **`gates 95/95 passed`**
— STEP 1, STEP 2 and STEP 3 together — with the mode table below measured from computed style in a real
Chromium. The annotation, verbatim:

```
desktop 1600x900 header 64px/1row coreX 800 delta 0% coreWidest True scroll 900/900 scrolls False deck 752px barOnScreen True (relative)
laptop  1280x720 header 64px/1row coreX 640 delta 0% coreWidest True scroll 720/720 scrolls False deck 574px barOnScreen True (relative)
phone   390x844  header 56px/1row coreX 195 delta 0% coreWidest True scroll 844/844 scrolls False deck 632px barOnScreen True (relative)
heartbeat beats=3 firstMs=16 degradedMs=4 recovered=Connected
console 0 page 0 requests 0 reloadAborts 6
gates 95/95 passed
```

Every suite t31..t46 reports `notice` on that run and the workflow conclusion is `success`.

| Mode | palette | density | motion (panel) | shape | surface |
| --- | --- | --- | --- | --- | --- |
| classic | `--cyan #00e5ff` | 1 | 260 ms | 2 px | 0.55 |
| tactical | `#2fd0ff` | 0.82 | 182 ms | 0 px | 0.62 |
| overwatch | `#ff4d3d` | 1.25 | 416 ms | 4 px | 0.72 |
| synthesis | `#ffd166` | 1.1 | 624 ms | 8 px | 0.40 |
| quiet | `#c9d6e4` | 0.92 | 0 ms | 6 px | 0.30 |

Ten pairwise gates (five modes, every pair) each assert **≥ 3 of the 5 properties differ** *and* that the
two screenshots differ at byte level. Lockdown is gated separately: it overrides the picker, a mode chosen
while the latch is on does not take effect, and the owner's mode returns on release.

### Two defects STEP 3 found, both of the same shape

**The density axis lost the cascade.** The rules deriving gap and padding from `--ui-density` were placed
*before* `.rail`/`.panel`, so `.rail`'s own `gap` and `padding` overrode them. Every mode declared a
density, no mode's density did anything, and the pairwise gates passed anyway — because a custom property
that is *set* reads back as set whether or not anything consumes it. The rules now follow the ones they
override, and the local test asserts their position in the stylesheet.

**A `calc()` in a custom property is not a value.** `--motion-panel: calc(260ms * var(--ui-motion, 1))`
works at every use site and reads back from `getComputedStyle` as the literal string `calc(260ms * 1)`,
because custom properties are substituted as tokens and not computed. The four durations are literal now,
each mode states its own, and the mode gate reads the panel's **resolved** `transitionDuration` as well as
the token.

### An honest note on the credential, and how it closed

For part of one session the sandbox's GitHub credential stopped authenticating: `gh api user` answered
"Requires authentication" and `git push` answered "could not read Username", against a `GH_TOKEN` that
was a 24-character placeholder rather than a credential. Two commits (`84197cc`, `58e5c65`) sat locally
for that period, and this file said so instead of claiming a run that had not happened.

When the connection was restored they pushed and ran: **`46261011711` is green end to end**, and the
95/95 above is that run, not an earlier one. The note is kept because a baseline that silently rewrites
its own history is worth less than one that records a gap and then closes it.

## STEP 4 — the evidence brackets: measured

Run **`46288431453`** (head `a50d927`) reported **`gates 112/112 passed`** — STEP 1 through STEP 4 in one
walk — and its notice carried STEP 4's own measurements. Verbatim:

```
tags seeded 2/2 drawn visible 2 corners [4] tiers ['inferred', 'observed'] resolved 2/2 (server holds 2)
tiers agree 2/2 pairs ['model_conclusion->inferred', 'user_fact->observed']
tags empty 0 drawn hidden True
tags capped 12 of 30 more +18
tags idless 1 drawn ids ['mem_real_1']
console 0 page 0 requests 0 reloadAborts 11
gates 112/112 passed
```

The rules the walk gated, each as an assertion over the rendered page rather than a sentence in a
design note:

| Case | Rule | Measured |
| --- | --- | --- |
| seeded | one bracket per real record, every id resolving to a record the server holds | `2/2 drawn`, `resolved 2/2` |
| tiers | a bracket's tier is the record's origin: `user_fact` → observed, `model_conclusion` → inferred | `2/2 agree` |
| empty | no records draws no brackets, no "+k more", and hides the container rather than leaving a frame | `0 drawn`, `hidden True` |
| cap | 30 records draw the cap and say how many are behind them | `12 of 30`, `more +18` |
| id-less | a record with no id is not bracketed — a bracket has to point at something | `1 drawn`, `ids ['mem_real_1']` |
| visibility | a bracket must be visible to be a claim; a hidden one is evidence of nothing | `visible 2` of `2` |
| corners | every bracket is four corners, not one glyph standing in for a frame | `corners [4]` |

### Three defects STEP 4 found, all in the instrument or in the wiring

**The cap had two homes and the gate read the wrong one.** `T46_GATES.overlayTagCap` was 6 while the
client capped at 12, so the gate failed on a screen where the product was right — `drawn 12` beside a
requirement of 6. The client now publishes `window.__apexEvidenceTagCap`, the walk reads that value and
asserts the fixture agrees with the page, so the two cannot drift apart silently again.

**Two mock defects, both of which made a test look meaningful while measuring nothing.** `readApi()`
wraps every response as `{ ok: true, value: <body> }`, so a `page.route` mock must supply the *body* — one
level, not two. The first version double-wrapped, and the "empty" case drew 0 brackets for the wrong
reason while the "seeded" case reported `0 drawn, 0 total` beside a passing gate. And a route installed
after `page.goto` is not a mock at all: the page had already read the real records, so "empty" was
measuring the seeded list. Both are now stated where they are used, because the failure mode is a test
that is green about nothing.

**Every bracket said `inferred`, including the owner's own words.** This is the milestone's most useful
find, and it was found by the run's own annotation rather than by a failing gate. Run `46284896531` was
green at 110/110 and published `tiers ['inferred']` over a record the fixture had seeded as
`kind: 'user_fact'`. `/api/timeline` flattens every memory record's kind to the literal `'memory'` or
`'correction'` — that is what the *row* is — and keeps the record's real kind at
`provenance.memoryKind`. The client read the flattened kind, found nothing for `'memory'` in its tier
map, and fell through to `inferred` for every record on every screen. The tier was decoration, and it was
decoration in the direction that lies: the machine's guess promoted, the owner's statement demoted.

`evidenceKindOf()` now reads `provenance.memoryKind` first, then `provenance.source` (the store already
pairs `user_fact`↔`user`, `model_conclusion`↔`model`), and answers `inferred` when neither is recorded,
because a claim nobody can place is not evidence. `'memory'` and `'correction'` are named as *not kinds*,
so they can never decide a tier.

The gate that should have caught it now exists, and it is the reason the table above has a `2/2 agree`
row: it reads `/api/memory` — which returns the raw records, true kind intact — and asserts each bracket's
tier against its record's own kind. A second gate refuses a screen where every bracket carries the same
word over two or more records, because a single-tier walk cannot tell a working rule from a constant, and
that is exactly how the defect survived a green run.

### One defect under the UI, found by a flake

The suite intermittently failed `not ok 771 - T-32 host and workspace sensor` — never in isolation, only
in a full run. The sensor calls `os.totalmem()` and `os.freemem()` one after the other, and on a container
being reclaimed between the two calls free comes back *larger* than total: the reading was
self-contradictory, with a negative `usedBytes` and a free figure above the memory that exists. Free is
now clamped to total. `totalBytes` stays exactly what the platform reported, and the test states both
halves of the property — `free <= total`, `used >= 0` — instead of implying it with one comparison.

## STEP 5 — the workshop's composition map: measured

Run **`46438804420`** (head `44e727a`) reported **`gates 138/138 passed`** — STEP 1 through STEP 5 in one
walk. Its notice carried STEP 5's own measurements. Verbatim:

```
workshop sheet ws-4ac93d9461d3ad08 nodes 3 links 2 cycled 2 blank 0
zoom start 1 top 3 bottom 0.5 label 300%
pan keyed 40,40 clamped 400
decline declined reason 'refused in the T-46 walk: the cycle is real'
console 0 page 0 requests 0 reloadAborts 32
gates 138/138 passed
```

| Case | Rule | Measured |
| --- | --- | --- |
| draw | every declared component and connection is drawn | `nodes 3 links 2` |
| cycle | the connections that form a cycle are marked as such | `cycled 2` |
| orphan | a connection naming a component the sheet does not hold is reported, not dropped | `1 drawn, 1 orphan` |
| determinism | the same sheet lays out to the same coordinates twice | identical coordinate lists |
| blank | a node the sheet declared no numbers for is drawn blank, not as three zeroes | `blank:false`, no numbers row |
| zoom | clamped to 0.5..3, and the badge states the scale in use | `start 1 top 3 bottom 0.5 label 300%` |
| pan | arrow keys and drag move the plane; past the bound it is clamped **and named** | `keyed 40,40 clamped 400` |
| select | selecting a node is a read that names its declared numbers, one at a time | one `aria-selected`, `demand 8` |
| accept | refused before the request unless the ledger verified this exact content | disabled, reason named in the tooltip |
| decline | recorded with the owner's own reason; a second decline is refused | `declined`, reason verbatim |
| escape | a path outside the workspace is refused and returns no content | 403 on three probes, empty bodies |

The bounds live in one place, `WORKSHOP_MAP_BOUNDS`, published on the window as
`__apexWorkshopMapBounds`; the walk reads the page's value and asserts the fixture agrees with it, for the
reason STEP 4 taught.

### What STEP 5 found, and the one that mattered

**Five gates failed for one reason: a drawn map is not a verified one.** The decision buttons keyed
"drawable" off the ledger entry rather than off the map. A freshly composed sheet has no ledger entry
until somebody verifies it, so three nodes sat visibly on the map while the tooltip said *"Draw a sheet
first."* and **Decline was disabled**. The decline gate then failed too, because the walk clicked a
disabled button and read a status line nothing had written. Drawn is a fact about the map; verified and
promoted are facts about the ledger. A drawn sheet can always be declined — that is the decision an owner
makes about something they have looked at.

**The walk asserted a state the backend cannot produce.** *"A node the sheet declared blank says so"* was
gated on a stored sheet, but `normalizeComposition` defaults a missing `supply`/`demand`/`cost` to `0`, so
a stored sheet always carries a number for every field. The run reported `["true","true","true"]` and the
gate was wrong, not the map. The case is now gated where it can occur — the map's renderer, given a record
without numbers — *and* the backend's guarantee is gated beside it, so the report says which side
guarantees what.

**Two defects in the decline path, found by probing a real server rather than the browser.** The route
nested the service's answer inside `decline` and reported `recorded: true` unconditionally, so a service
refusal read as success on the wire; and the ledger accepted a second decline, so the summary reported the
*second* reason as though it were the sheet's. A decision is recorded once: a second decline is now a 409
naming the decision that stands, and `latestDecline()` reads the first the way `latestPromotion()` reads
the promotion.

**Four gates were fooled by the case before them**, all in the same way: they asserted on state a previous
case had left behind. Determinism compared the real sheet against the blank case's geometry and reported
nondeterminism that did not exist — the product was deterministic throughout. Selection looked for `db` on
a two-node record. The cure for all four is one rule, now stated at each site: **state the precondition,
then assert on it.** The plane publishes which sheet it is showing (`data-artifact-id`) precisely so a
reader can tell *"there are nodes"* from *"my nodes are there"*.

### The instrument's own failures, in this step

Three of the six failing gates in run `46294830399` were the walk's own doing, not the product's: a raw
`page.evaluate` fetch of `/api/workshop/compose` omitted the `x-apex-ui` header every POST requires, so
the walk got a 403 and then measured an empty map; the path-escape probe ran *inside* the page, and Chrome
logs every non-2xx fetch as a console error, so a refusal proven from the page failed the console gate
that proves it; and the escape gate pinned `WORKSPACE_PATH_ESCAPE`, a code that belongs to the git
capability rather than the file reader. Each is now stated where it is used, because the failure mode —
a test that is red about its own instrumentation — is one this milestone has now hit in every step.

## STEP 6 — the ADR: what T-46 did to the shell's job

T-30 decided *how* the owner reaches APEX (a thin shell around the loopback UI, option A, implemented).
T-46 changed *what the shell displays*: the deck is no longer a page that scrolls, it is a measured
contract — header ≤ 64 px in one row, Core within 5 % of the viewport centre, and **the document does not
scroll** at any of the three measured viewports.

That turns three things a shell would ordinarily treat as preferences into requirements, and
`ADR_NATIVE_SHELL.md` records them: the shell must provision a viewport rather than decorate one (any
chrome it adds is subtracted from a deck gated at ≤ 1 viewport), it must state its window size explicitly
because the deck's height contract is per-viewport and its phone breakpoint is 720 px, and it must pass no
preference flags — reduced motion and mode selection belong to the owner, and the shell's private profile
is the one place a preference change would be invisible to every test.

The ADR **confirms** option A rather than reopening it, and it is checked rather than merely written:
five local pins in `tests/t46-experience-layout.test.js` assert that `launchSpec` still builds exactly four
arguments with no `--window-size` and no forced preference, that the ADR states `--window-size` as
*outstanding* rather than claiming it, that the gate table still quotes gates that exist, and that the T-30
decision still reads as it did.

Two things are named there instead of being smoothed over: **no `--app=` window was ever opened in this
environment**, so the shell's constraints are engineering rules derived from measured facts and are not
verified by any gate; and `--window-size` is a small change that has not been made.

## Old tests changed, and why (the complete list)

The additive rule says an old test may only change where it pinned the old layout, and that every such
change is listed with its reason. This is that list. **Five assertions in three spec files, one scope in
one unit test, and two stubs in the shared harness** — and, after the first hosted run, four of those five
sites became open-if-closed rather than a bare click, because a popover's trigger toggles. No test was
deleted, no assertion was dropped, and no element lost its id.

### `apex_app/tests/helpers/fake-browser.js` — 2 changes (the shared harness)

Neither is an assertion; both are stubs that discarded what the product wrote, and a stub that discards a
write makes the pins that read it assert nothing.

- `style.setProperty` was `setProperty() {}`. STEP 5's map writes its geometry as custom properties, so
  every geometry pin would have read `''` and passed. It records into a Map now, and `getPropertyValue`
  answers as a browser does. **Reason:** a harness that cannot hold the value cannot test it.
- `focus()` was `focus() {}`. The decline path moves the owner to the reason field when it refuses for
  want of one. It records the target now. **Reason:** a refusal that points at the field it needs is a
  behaviour worth pinning, and a no-op stub hides it.

Both are additive: nothing that read the old stubs expected them to stay empty, and the full suite passes
with the records in place.

### `apex_app/tests/t35-stepdown.test.js` — 1 change

The test asserted `#sensor-privacy-indicator` and `#stepdown-select` were inside `<header class="topbar">`.
The header is one 64px band carrying five readings now, and those two live in `#measures-panel` — the
header's own popover. **Changed:** the slice it searches, from "the `<header>` element" to "the band and
its panel". **Reason:** the two elements are still one band's worth of chrome, reachable from the band
without scrolling; the assertion and the elements are unchanged. The reason is also written in the test.

### `apex_app/tests/e2e/t32-hud-experience.spec.mjs` — 1 change

`#motion-toggle` moved into the measures popover, which ships closed. A closed panel is `display:none`,
so the toggle is not clickable until the owner opens it — the test timed out at 90 s waiting for a click
on an invisible button. **Changed:** one line added, `await page.locator('#measures-trigger').click();`
before the existing toggle click. **Reason:** the walk must open the product's own panel, as an owner
does; every assertion after it is untouched.

### `apex_app/tests/e2e/t35-stepdown-handoff-doctor.spec.mjs` — 2 changes

Same cause for `#stepdown-select`. **Changed:** a `#measures-trigger` click at the two places the walk
selects a stage (the ladder walk, and the return to `auto`). **Reason:** identical.

Both sites then needed a second, smaller change, and the hosted run is why. The ladder walk calls
`setStage` once per rung — six times — and a click on an **open** popover closes it. Rungs 0 and 1 passed;
rung 2 closed the panel and the `selectOption` after it waited on a hidden select until Playwright tore
the browser down (`stages walked 0`, `Target page, context or browser has been closed`). **Changed:** the
bare click became open-if-closed — click only when `aria-expanded` is not `true`, which is the product's
own state — plus a `toBeVisible` on the select so a future regression fails where it happens, not 90
seconds later in the teardown. The assertions that follow are untouched.

### `apex_app/tests/e2e/t45-playbooks-watchpoints-overlay.spec.mjs` — 3 changes

Same cause for `#btn-hud-overlay-toggle`, which moved into the popover's Posture group. The two blocks
run back to back (overlay on, then off), so a bare click is a toggle here too and the second block's
toggle was hidden — the same defect as t35's ladder walk, found by reading rather than by waiting for a
run. **Changed:** (a)
a `#measures-trigger` click before the toggle that turns the overlay on; (b) the same before the toggle
that turns it off; (c) the toggle's selector removed from one contrast sample list, because a control
inside a panel that ships closed has no rendered colour to measure — the popover's own controls are
audited by the T-46 walk while the panel is open. **Reason:** identical, plus the contrast sample would
otherwise measure a question the page cannot answer (the same rule the T-45 walk already applies to the
overlay strip, which it measures only in the posture that shows it).

## Defects in the instrument, found by using it

The first two hosted runs measured the page and were wrong about it twice. Both are recorded because a
baseline is worth what its instrument is worth.

1. **`coreWidest` compared the wrong things.** It matched every element in the deck, so a full-bleed
   `<h2>` (713 px) and a list item made of the column it sits in beat the reticle, and the gate reported
   `coreWidest False` on a page where the Core was visibly the largest thing on screen. It now compares
   the Core's painted width against text runs and painted instruments (`p`, `pre`, `table`, `svg`,
   `li > span`, …) and reports the margin, so a red run names the thing that outgrew it.
2. **`panels are reachable` misread a scrolling column.** A rail is a scroll container whose panels
   scroll inside it; the check only looked at each panel's own `overflow` and reported 24 unreachable
   elements in the Sentinel rail. Reachability is now "scrolls itself, does not clip, or its nearest
   clipping ancestor scrolls" — which is what a rail is.

And one defect in the product, found the same way: `#core-reticle` was a rectangle three times running
(260×144, then 260×260, then 357×277). The third failure named the cause — as a column-flex item its
automatic minimum height is content-based, so `height: auto` resolved to the width it had been given.
It is `flex: 0 0 auto` with an explicit `1 / 1` and `min-height: 0` now, and the fit is computed from the
stage's first track rather than from the wrapper that the fit itself sizes.

## Honesty statement

- No screenshot in this milestone has been looked at by the agent. The sandbox cannot launch a
  Chromium build (`playwright install` and every download host are unreachable; no system browser
  exists), so every pixel-level claim in the T-46 report comes from the CI run's measurements and
  artifact list, and the report says which ones were viewed by eye — none.
- Nothing has been run on the owner's Windows machine.
- One claim in this file was **wrong on a green run**, and the file now records it rather than the
  corrected version alone: from run `46264422117` until `46288431453`, every evidence bracket drew
  `inferred`, including records the owner had stated, and the gate passed because it only asked whether
  the tier was one of two words. 110/110 was true and the screen was misleading. The gate is now
  per-record, and the fixture seeds both kinds so a single-tier screen fails instead of passing.
- The STEP 4 and STEP 5 numbers in the *Measured* section come from the annotation, not from a local run:
  the local suite has no browser, so `138/138` is a CI figure and the local figure is `4457 tests /
  4455 pass / 0 fail / 2 skipped`.
- STEP 5 cost five CI runs to reach green (`46294830399` 122/136, `46298535319` 126/136, `46302364814`
  129/137, `46431563113` 137/138, `46438804420` 138/138). Three of those rounds were the walk measuring
  itself rather than the product, and each is recorded above with the mistake it made: a 403 from a fetch
  that was not the product's, a gate that asserted a state the backend cannot produce, and four gates that
  inherited a previous case's map. The product defects those runs exposed — every bracket reading
  `inferred`, a disabled Decline on a drawn sheet, a decline that overwrote its own reason — are the
  reason the runs were worth the cost, and none of them was visible from a local suite with no browser.
- One claim in the STEP 5 table is thinner than the others and is marked here rather than in the table:
  **the escape probe uses the context's request client, not the page's.** It proves the route refuses the
  path; it does not prove the *screen* would refuse it, because a non-2xx from inside the page trips the
  console gate that proves the page is clean. The product path for that refusal is a click that leads to
  the same route, and that click is not walked.
