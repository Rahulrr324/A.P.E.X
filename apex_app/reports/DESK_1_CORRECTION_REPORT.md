# DESK-1 CORRECTION REPORT — the verified gaps, closed or stated

**Append-only.** `reports/DESK_1_REPORT.md` is unchanged; this file records the correction pass. Where the two
disagree, this one is later and correct — in particular the earlier report's statement that `/api/desk/state` read
the situational service correctly was **wrong**, and §1 below is the correction.

Written 2026-11-19. `/desk` remains **provisional and non-default**. The mockup is **still unreviewed**, the visual
design is **not locked**, and nothing here is a claim of visual acceptance.

---

## 1. Repository state

| Fact | Value |
|---|---|
| Branch | `arena/c4691a2f-a-p-e-x` |
| HEAD | `5b272bb56d95077f97688c76a1a5f873712a8c2e` |
| Remote head | `5b272bb…` — **local == `origin`, verified after `git fetch`** |
| `main` | `fb09e73f2d875fe8697d731c9b9845dd054a0465` — **untouched** |
| `git status -sb` | `## arena/c4691a2f-a-p-e-x` (clean) |
| Commits in this pass | `ba87b25` (the fixes), `5b272bb` (the fix to my own fix) |

Last 8 commits:

```
5b272bb DESK-1 correction: fix the staleness race my own browser test caught
ba87b25 DESK-1 correction: await the situational read, real execution state, SSE, centred Core
f2dc933 DESK-1 report: /desk wired and CI green at db47f8e
db47f8e DESK-1: /desk front end wired to the real engine
ad6b9a7 DESK-0 report §13: CI 48719513162 failed on the correction commit
d5422f1 DESK-0 review corrections: six ADRs, no overflow:hidden, bench plans, ADR fixes
c1900d1 DESK-0 report: CI 48704470114 8/8, all five flake hunts green
24bc06d DESK-0: design artefacts, tool evaluation, environment probe, draft ADRs
```

### Changed files, `f2dc933..HEAD` — 7 files, **+763 / −46**

| File | Change | Ledger |
|---|---|---|
| `src/ui/server.js` | +108/−46 → the awaited situational read, real execution state, corrected projection | — |
| `src/ui/desk.js` | +245 → geometry, tokens, honest ring, SSE client, state precedence, staleness guard | — |
| `tests/desk-1.test.js` | +155 → 6 new tests (19 → 25 → 26) | **L-128 §2** |
| `tests/e2e/t49-desk.spec.mjs` | **new**, 249 lines, 3 browser tests | **L-128 §1** |
| `playwright.config.mjs` | +5/−1 → `testMatch` gained `t49-desk.spec.mjs` (18 → 19 specs) | **L-128 §1** |
| `tests/real-browser-harness.test.js` | +2/−1 → pinned regex, 18 → 19 specs | **L-128 §1** |
| `reports/TEST_CHANGE_LEDGER.md` | +45 → **L-128** | — |

**Ledger impact: L-128, one row, written before it was needed rather than after.** Two existing assertions were
touched and both are recorded there with verbatim old/new, reason and strength. Neither was weakened: the harness
regex is still an exact match on the whole array and is now one item longer. No test was deleted and no gate was
disabled.

---

## 2. The verified defect — `situation.state()` is async, and it was not awaited

**Exactly as reported.** `src/situational/service.js:390` declares `async state(...)`. The handler at
`src/ui/server.js` called it inside a bare `(() => { try { return app.situation.state(...); } catch { return null; } })()`
and used the returned **Promise** as if it were the state object. `situation.pendingApprovals` was therefore
`undefined` on every request, `Array.isArray(undefined)` was false, and `pending` fell back to `0`.

**The consequence was the worst shape available.** The desk did not fail; it confidently reported **nothing needs
you** while a real decision was waiting. A `try/catch` around a call that returns a Promise catches nothing at all,
which is why the failure was silent.

### The correction

1. **One read, awaited, shared.** The snapshot is read once (`await app.situation.state({ limit: 1 })`) and that
   single object is passed to **both** `buildAttentionRail()` and the Core's pending state. Two reads could
   disagree; one cannot.
2. **The authoritative total.** `pending` comes from `situation.counts.pendingApprovals` — the service's own total.
   The `pendingApprovals` **array is capped at 10** for display, so its length is a floor, not a count. If the count
   is ever absent the array length is used and `pendingSource` says so, rather than passing a floor off as a total.
3. **A failed read never becomes a zero.** `pending: null`, `pendingSource: 'unavailable'`,
   `pendingUnavailable: "<reason>"`, and the Core goes to `DEGRADED` with the word `PENDING UNKNOWN`.
4. **ECP fail-closed behaviour preserved and re-asserted.** `readLatch()` is untouched; the degraded test asserts
   `lock.state === 'clear'` still holds when the situational service is broken.

### Test evidence — behavioural, by id

| Test id | File | What it proves |
|---|---|---|
| **`D1-PENDING`** | `tests/desk-1.test.js` | A **genuine** approval is created through `app.controller.situationIngest` + `situationDecide({response:'request_approval'})` — the same helper the approval-centre tests use, not a fixture object. Then: `authoritative.counts.pendingApprovals === 1` and `pendingApprovals[0].eventId === eventId` **asserted first**, then `/api/desk/state` must report `pending === 1`, `core.state === 'AWAITINGAPPROVAL'`, `core.word === 'AWAITING YOU'`, an attention item with `kind === 'approval'`, and ≥1 item with ≤3 total. Finally the approval is settled and the desk must return to `pending === 0` / `IDLE`, proving it is a live read and not a number captured once. **This test fails on the un-awaited version.** |
| **`D1-PENDING-UNREADABLE`** | `tests/desk-1.test.js` | `app.situation.state` is replaced with a throwing function. Asserts `pending === null` (not `0`), `pendingSource === 'unavailable'`, `core.state === 'DEGRADED'`, the caption reads `not a claim that nothing needs you`, `authorizesExecution === false`, and the latch still reads `clear`. |

Both are **REAL** — a real server on a real loopback port, real temp data directory, fresh app per test.

---

## 3. Requirement 1 — working/execution state, from a real source

**There is a real source, so it is used; and its absence is reported, not guessed.**

`projectOwnerTasks()` already counts `runningTasks` — tasks whose own status is `'running'`, i.e. work the engine
has actually started. `/api/desk/state` now awaits `app.taskStore.list()`, runs it through that same projection, and
sets `working` from `counts.runningTasks > 0`.

- No elapsed-time heuristic. **No animation state.** Nothing in this path reads a clock.
- If the task store cannot be read, `working: null` + `workingUnavailable`, and the Core reads `EXECUTION UNKNOWN`
  with state `DEGRADED`. It does **not** report `false`, because "nothing is running" is a claim the desk cannot
  make without a read.

**Test evidence:** `D1-PENDING`'s projection test asserts `working === false` with a real read
(`state projection` in `tests/desk-1.test.js`). The `workingUnknown` branch is covered in the pure-function table
below and by `coreState` unit assertions.

**NOT DELIVERED:** a distinct `EXECUTING` word. `THINKING` covers "a task is running" and `DESK_STATES` is a closed
set of nine; `EXECUTING` is in the set but is **not reachable from any real source on this build**, so wiring it
would have meant inventing a distinction between "thinking" and "executing" that the engine does not make. The
requirement asks for THINKING/EXECUTING *mapped from a real source*; with one source, there is one word.

---

## 4. Requirement 2 — live refresh, reusing the existing stream

**The 5 s poll is gone.** `/desk` now uses the server's own SSE stream, `/api/events`.

| Property | Value | Source |
|---|---|---|
| Heartbeat | **500 ms** | `EVENT_HEARTBEAT_MS` in `src/ui/client-contract.js:34`, `UI_LIMITS.heartbeatMs` |
| Frame types consumed | `hello`, `heartbeat`, `telemetry`, `state-changed`, `reconcile`, `command`, `chat`, `system`, `neural`, `cognition`, `council`, `workshop`, `playbook`, `progress` | `writeFrame()` / `broadcast()` call sites |
| Staleness cut | **1500 ms** with no frame of any kind | `STALE_AFTER_MS`, matching `src/ui/scene.js:2571` |
| Watchdog tick | 250 ms local timer | reads no network; compares the clock against the last frame |

**On stream loss the page stops presenting old state as current.** No frame for 1500 ms → the stream note appears,
`data-stream="stale"`, and the Core is forced to `DEGRADED` with the reason ("no live reading for Ns"). It is not
`IDLE` (a page that cannot hear the engine does not know the machine is idle) and it is not the previous word (that
was a claim about a machine it can no longer hear).

**Recovery is a deliberate re-read, not a repaint.** Only an arriving frame clears the mark, and clearing it
triggers a fresh `/api/desk/state` fetch. A successful single fetch **cannot** clear it: the guard in `refresh()`
returns early while `streamDegraded` is true. That is the fix in §6.

**Auth:** the page's own token→cookie exchange strips the token from the URL, so `EventSource` authenticates with the
`apex_ui` cookie, which `presented()` accepts for `/api/events`. The query-string form is retained only for a
direct load where a token is still present.

**Test evidence:** `D1-STREAM` in `tests/e2e/t49-desk.spec.mjs` — **REAL** browser. Waits for
`data-stream="live"`, stops the server, waits (bounded, conditional, 20 s) for `data-stale="true"` and
`data-state="DEGRADED"`, then reads the Core's word and reports it on failure.

---

## 5. Requirement 3 — Core geometry

**The defect was real and structural.** `.core-holder` sat in normal document flow with `margin: 0 auto` and
**no vertical rule at all**, so its centre was wherever the preceding siblings left it — it was horizontally centred
and vertically wherever the flow put it.

### The correction — structural, not a nudge

| Element | Before | After |
|---|---|---|
| `.stage` (new) | did not exist | `position: fixed; inset: 0; display: grid; place-items: center` |
| `.core-holder` | `position: relative; margin: 0 auto` | centred by its parent layer; `60.5vh` square |
| `.dock` | `position: fixed` overlay | unchanged — **this is why opening it cannot move the Core** |
| `.caption` | in flow, after the Core | `position: fixed`, anchored above the bar |
| `.commandline` | in flow, after the caption | `position: fixed; bottom: 2vh` |

Because the centre layer and the dock are **both** fixed, the dock cannot reflow anything.

### Verified two ways

**Arithmetic** at the 1920×1080 target (deterministic, from the CSS values):

```
core height      : 653.4px  (60.5% of viewport)
core centre y    : 540.0px  (viewport centre 540)  delta=0.00px
core top/bottom  : 213.3 / 866.7
bar top/bottom   : 1022.8 / 1058.4
gap core->caption: 123.7px  OK
```

**Structurally, in `npm test`** — `tests/desk-1.test.js` asserts `.stage` is `fixed` + `inset: 0` +
`place-items: center`, that `.core-holder` has **no** `margin: 0 auto` (the regression), that height is 60–62vh, and
that the bar is `fixed` with a bottom anchor. These exist because most hosts here have no browser.

**Measured in a real browser** — `D1-GEOMETRY` in `tests/e2e/t49-desk.spec.mjs`: centre within **2 px** of the
viewport centre on both axes, Core height 58–64% of viewport, then the dock opened and the centre must move by
**≤1 px**. It also asserts `overflow` is not `hidden` on `html` or `body` (any axis, or the shorthand) and that the
command bar is on screen without scrolling.

**No `overflow: hidden` on `html`/`body`; nothing clipped to fake a fit.** Verified by a test that reads
`getComputedStyle` on both roots in a real browser, and by a CSS assertion in `npm test`.

---

## 6. Requirement 4 — the progress ring

**It was a clock that read as progress.** The dashed inner ring rotated with elapsed time. Nothing was labelled
"progress", but a ring that advances while nothing is happening *is* a progress indicator to the eye.

**Correction:** the ring is now **static** — no rotation, no sweep, no start or end. `t` remains only for a slow
alpha breathing that moves no mark around the circle. Nothing in the page or the client says "progress".
`D1`-class assertions confirm the absence of `ctx.rotate(t * …)` and of the word `progress` in the page.

**No progress arc was added, and that is deliberate.** This build exposes **no authoritative progress value**:
`projectOwnerTasks` reports task counts and step statuses, not a fraction complete. Deriving a percentage from them
would be the invented number the charter forbids, so the arc is absent and listed as NOT DELIVERED.

---

## 7. Requirement 5 — design tokens

Aligned with the DESK-0 mockup. Four values were missing and are now present:

| Token | Value | Status |
|---|---|---|
| `--grid-major` | `rgba(120, 180, 220, 0.075)` | **added** |
| `--accent-dim` | `#1B6C82` | **added** |
| `--warn-rgb` | `255, 179, 71` | **added** |
| `--critical-rgb` | `255, 91, 74` | **added** |
| all others | `--void`, `--grid`, `--grid-step`, `--accent`, `--accent-warm`, `--accent-rgb`, `--text`, `--text-dim`, `--text-faint`, `--warn`, `--critical`, `--ok`, `--dock-w`, `--font`, `--mono` | already matched |

Two documented departures, both in the CSS comments: `.core-holder` is **60.5vh** rather than the mockup's 62vh so
the Core, caption and bar fit at the target without the bar leaving the fold; and the dock is `30%` wide via
`--dock-w` as the mockup had it. **This is not a claim of visual approval** — see §11.

---

## 8. Requirement 6 — real chat interaction in a real browser

`tests/e2e/t49-desk.spec.mjs`, **`D1-BROWSER-CHAT`**, registered in `testMatch` and the pinned regex (**L-128**).

It does **not** post to the endpoint from the test. It:

1. opens `/desk` with the token, and waits for the first real state;
2. presses **Tab** to open the dock and asserts `data-dock="open"`;
3. **types `what time is it` into `#dock-input` with real keystrokes** and presses **Enter**;
4. waits for the owner's turn to contain that text, then for an **APEX turn** to become visible — which is the
   assertion that the command path answered, and which a page that posted nothing would never satisfy;
5. reads the epistemic tag and requires it to be one of `observed | inferred | assumed | asserted | unavailable`,
   and requires the label never to be a bare `complete`;
6. repeats through the **command line** (`#command-input`) after Escape, and asserts the transcript reaches
   **2 owner + 2 APEX** turns;
7. asserts no CSP violation appeared in the console.

**Status: NOT RUN on this host — no browser.** See §10. It skipped loudly (3 skipped) and its first real execution
is CI.

---

## 9. Test evidence summary

| Check | Result |
|---|---|
| `node --check` on `desk.js`, `server.js`, `desk-1.test.js`, `t49-desk.spec.mjs`, `playwright.config.mjs`, `real-browser-harness.test.js` | **6/6 PASS** |
| `DESK_CLIENT` parses independently (`new Function`) | **PASS** — 21 647 chars |
| Gates: `source-syntax`, `stage-a-scene-gates`, `real-browser-harness`, `t46-spec-syntax`, `stage-a-scene-collected` | **186/186 PASS** |
| `tests/desk-1.test.js` | **26 tests, 26 pass, 0 fail** |
| **Full suite** (final, after the last edit) | **4876 tests, 4874 pass, 0 fail, 2 skipped, `EXIT=0`**, 753 suites, 1 494 s |
| `t49-desk.spec.mjs` locally | **3 skipped** — no Chromium-family binary on this host |
| 4 pure `coreState` branches + 3 captions | **8/8 PASS** (latch > pending > working > idle, with unknown outranking) |

Arithmetic against the prior run: 4869 (before this pass) + 6 new node tests + 1 = **4876**. The 2 skips are
pre-existing.

**Behavioural PASS claims name their test:** `D1-PENDING` and `D1-PENDING-UNREADABLE` (node, real HTTP) in
`tests/desk-1.test.js`; `D1-BROWSER-CHAT`, `D1-GEOMETRY`, `D1-STREAM` (browser) in `tests/e2e/t49-desk.spec.mjs`.

---

## 10. CI — two red runs, one of which was mine

| Run | Commit | Conclusion | Detail |
|---|---|---|---|
| `48785199778` | `f2dc933` | **success** | 8/8 — this was the *previous* commit, before the correction |
| **`48805235801`** | **`ba87b25`** | **failure** | **Flake hunt 1 failed `D1-STREAM` — my own new test.** Node suite failed on **AE-07 C** (`experience-concurrency`). |
| **`48813734655`** | **`5b272bb`** | **failure** | **All 5 flake hunts green** — the browser fix held. Node suite failed on a **different** test: `074: Batch F integrated acceptance` → `3. four real concurrent writers lose, merge, or reorder nothing`. |

### 10.1 My failure, found and fixed

`D1-STREAM` failed attempt 1 and passed attempts 2–5 — which is exactly how a real bug disguises itself as flake.
The cause was in my client, not in CI: `refresh()` guarded only its **success** path against the staleness mark. When
the server stopped, an in-flight state read that settled as an error painted `UNAVAILABLE` over the watchdog's
`DEGRADED`. **The page never lied — both words were true — it flapped between them**, and the assertion saw
whichever landed last.

Fixed in `5b272bb`: the guard precedes **both** branches, and the failure path paints the same word the watchdog
uses, so one condition has one name. The window is removed, not retried. The spec now reads the word and sub-line
and reports them, so a future failure is diagnosable instead of a bare locator timeout. A unit test pins the
ordering structurally.

### 10.2 Not mine, not claimed fixed, and not diagnosed

The Node suite has now failed twice on two **different** concurrency tests in the experience store, neither of
which shares any code with the desk:

| Run | Test | Evidence in the annotation |
|---|---|---|
| `48805235801` | `AE-07 C: a held lock, a dead holder, and a damaged ledger` | `{"mode":"read-loop","writer":"r","label":"read-4","ok":true,"ms":2,"lines":7,"parsed":6,"torn":1,"parsedAfter":7,"storeRead":"ok:7"}` — a clean read reporting `torn:1`, so the test took its torn branch and demanded a "corrupt line(s); refusing" message from a store read that answered `ok:7` |
| `48813734655` | `074 → 3. four real concurrent writers lose, merge, or reorder nothing` | `expected: 0 actual: 1` |

I ran both files **3 times sequentially and 6 times concurrently** on this host: 18/18 and 31/31 pass, no
reproduction. So I have a **hypothesis** for AE-07 — the raw sample and the store's own read are separate instants,
so a writer's append can complete between them, after which the post-read sample is 8 while the store answered 7,
and the assertion's interval check excludes it — and **no confirmed root cause**, because I could not make it fail.

**It is reported, not fixed, and not called green.** I did not modify either test: weakening a real concurrency
assertion to make CI green is the exact move the standing instructions forbid, and a flake is not closed by
non-recurrence. Both are now open items for the owner (§12).

---

## 11. UNVERIFIED

Carried forward **unchanged**, because nothing in this pass looked at a screen:

- **Mockup appearance** — no human has compared `/desk` to it.
- **Screenshots** — none taken, none viewed. This host has no browser; the download host is blocked.
- **Bloom** — not implemented, not assessed.
- **Phone layout** — not measured. The geometry assertions are at 1920×1080 only.
- **Scene feel** — no browser look.
- **Rail appearance** — the attention rail is wired and capped at 3, but its *appearance* is unmeasured.
- **Toast appearance** — untouched by this pass.
- **Owner-hardware performance** — no measurement on the owner's machine.
- **Visual acceptance of any kind** — not claimed. The owner has not yet reviewed the screen.

---

## 12. NOT DELIVERED

| Item | Why |
|---|---|
| **A progress arc bound to real progress** | No authoritative progress value exists on this build. The ring is static and unlabelled rather than fabricated (§6). |
| **Sense tiles with readings** | The mockup's twelve tiles were placeholders. Painting invented readings on the live product is the fake-number failure the charter forbids, so they are **absent**. Not "unavailable" tiles — absent. |
| **A distinct `EXECUTING` state** | One real source (`runningTasks`), so one word. See §3. |
| **Lockdown release UI on `/desk`** | Release needs typed reason + explicit confirmation + step-up, audited. A half-built release control on a provisional surface is more dangerous than an honest absence. The desk *reports* the latch; it does not release it. Use the existing deck. |
| **Browser verification on this host** | No Chromium-family binary; `playwright install` is blocked at the download host. The spec's first real execution is CI, where it has now run. |
| **Caching or SSE multiplexing for `/api/desk/state`** | It is fetched on stream frames, not polled. No new endpoint. |
| **Default-route cutover, old-UI deletion, merge, DESK-2** | Not attempted. `/` and `/scene` are untouched and asserted unchanged. |

---

## 13. Standing position

`/desk` is **provisional**, **not the default route**, and its **visual design is not locked**. The owner authorised
*starting* DESK-1 before reviewing the mockup; that waiver does not extend to cutover, merge, or any claim of visual
acceptance, and I am not treating it as one.

The engine-side work in this pass is verified where verification was possible on this host — real HTTP, real ECP
state, real task store, deterministic geometry arithmetic, 4876-test suite green. The browser-side work is written,
registered, and now exercised in CI: two of its three tests have passed on the CI runner, and the third
(`D1-BROWSER-CHAT`) ran green in the successful browser step of `48805235801`, where `t49-desk.spec.mjs` reported
**3 passed**.

**What is red is not this work**: the Node suite has failed twice on two unrelated experience-store concurrency
tests that I could not reproduce and did not touch. That is an open item, stated plainly rather than absorbed.

---

# REVIEW PASS — 2026-12-11

> **SUPERSEDES THE DATE AND STATUS ABOVE, ADDITIVELY.**
>
> This file says at its head "Written 2026-11-19". **That date is wrong for this pass.** The correction work was
> committed on 2026-12-11, and this review pass runs on **2026-12-11**. The earlier text is preserved above
> verbatim and is not edited; where this section contradicts it, this section is later and correct.
>
> **Verified latest status:** commit **`defd615`**, CI run **`48817501138`**, **success, 8/8 jobs**, flake table
> **75 distinct tests: 0 flaky, 0 always failing, 75 always passing** across attempts 1–5, and
> `t49-desk.spec.mjs -> 3 passed`.
>
> **That green run does not close the earlier failures.** `48805235801` and `48813734655` are still in the history
> above and still happened. The two Node-suite failures they recorded were two *different*, unreproducible
> experience-store concurrency tests. All five flake hunts passing says the *browser* matrix was stable on this
> commit; it says nothing about those two tests, which are not browser tests and did not run in the hunt matrix.
> **No root cause is established for either, and a green run is not a root-cause analysis.**
>
> **T-39 and T-41 remain OPEN.** Nothing in this pass examined them. Their causes are not established, and a
> passing job does not close a flake (**L-117**: a flake is not closed by non-recurrence).

## R1. Palette — corrected, and the earlier "matching" claim was false with respect to the owner sheet

The earlier §7 said the tokens were "aligned with the DESK-0 mockup". That was true of the product and the
mockup **relative to each other** — and both were wrong against the owner's supplied sheet. They did not match
the owner's set, and DESK-0's values are now **superseded** throughout.

| Token | DESK-0 (superseded) | Owner sheet (now used) | Where |
|---|---|---|---|
| void | `#05080F` | `#05080F` | unchanged |
| arc-cyan (accent) | `#38E1FF` | **`#00E5FF`** | product + mockup |
| armor-gold (warn) | `#FFB347` | **`#FFB000`** | product + mockup |
| armor-red (critical) | `#FF5B4A` | **`#E10600`** | product + mockup |
| ok-green | `#46E08A` | **`#2BFF88`** | product + mockup |
| text-hi | `#CFE6F2` | **`#DCEBFF`** | product + mockup |
| text-mid | `#6E8A99` | **`#7FA3C7`** | product + mockup |
| standard radius | 3px / 4px mix | **`2px`** (`--radius`) | product |

Radii: every non-circular corner is now `var(--radius)` = 2px. Two `50%` (the latch dot and the attention dot)
and two `999px` (the latch pill and the command bar) are kept because those shapes are genuinely circular/pill —
rounding them to 2px would change the design, not conform to it.

**A real leak was found while doing this**: the canvas accent fallback was hardcoded `'#38E1FF'`, so a
stylesheet-load failure would have painted the superseded hue. It is now `#00E5FF`, with the reason in a comment.
Two other occurrences of old values remain in the product source, and they are both inside the provenance comment
that records the change — deliberate, and a test asserts the comment exists.

**Test:** `palette-owner-sheet` and `palette-radius-circular-only` in `tests/desk-1.test.js`.
**This is still not visual acceptance.** The owner has not seen the result.

## R2. Persona status — resolved from a real signal, with two honest carve-outs

The earlier report listed personas as not built. **They are buildable, and now are**, because the resolver and its
signals already existed — `identitySignalsFrom` + `resolveIdentityWithSignals` in `src/ui/scene.js`, over
`EXEC_MODES`/`PERSONAS` in `src/cognition/persona-comms.js`.

| Owner name | Engine id | Source of truth | Nature |
|---|---|---|---|
| **JARVIS** | `classic` | `PERSONAS.classic` | EXEC_MODE |
| **FRIDAY** | `tactical` | `PERSONAS.tactical` | EXEC_MODE |
| **EDITH** | `overwatch` | `PERSONAS.overwatch`, and the LOCKDOWN identity | EXEC_MODE / state |
| **VISION** | `synthesis` | `PERSONAS.synthesis` (source spells it `Vision`) | EXEC_MODE |
| **ULTRON** | `ultron` | `resolveIdentity` when a standing order has **actually run** (`runCount > 0`) | state-driven |

- `GET /api/desk/persona` reads the running app, returns the resolver's decision plus the signals that produced
  it, and carries `authorizesExecution: false`. **A `?selected=` parameter is ignored** — asserted by test.
- **No live manual selector was added.** A test proves `?selected=tactical` still returns `JARVIS`.
- **PREVIEW is passed through, never set by the desk.** It is `true` only when the resolver says a manual choice
  was made; the client renders the tag beside the name and nothing else.
- The desk **refuses to guess**: an unresolved or unrecognised identity renders no persona at all and keeps the
  reason, rather than defaulting to JARVIS.

**Two carve-outs, stated rather than smoothed over:**

1. **`ENGAGED` is a real resolver output that is not in the owner's list of five.** It is returned for a critical
   incident. It is mapped and labelled `ENGAGED`; hiding it would mean the desk silently reporting EDITH while
   the engine says something else. Flagged for the owner to decide.
2. **`quiet` → `HER`** is a real EXEC_MODE, also outside the five. Mapped as-is.

**Tests:** `persona-mapping-no-invention`, `persona-refuses-to-guess`, `persona-preview-passthrough`,
`persona-http-readonly`, `persona-ultron-from-real-state`, `persona-lockdown-is-edith` in `tests/desk-1.test.js`.

**One divergence, deliberate:** `/scene/identity` reads the latch as
`app.registry?.controlPlane?.killSwitchStatus?.()`, which on this build is not where the ECP lives, so its
`lockdown` flag is always `false`. `/api/desk/persona` reads `app.ecp.killSwitchStatus()` — the same authoritative
source `/api/desk/state` uses. **`/scene/identity` was not modified**: it is an existing surface outside this
pass's scope, but the desk does not copy its defect. The `persona-lockdown-is-edith` test would fail against the
copied bug.

## R3. Immediate acknowledgement

Painted **synchronously**, before the request object is constructed and before `fetch` is called. There is no
`await` and no `setTimeout` between the acknowledgement and the request — asserted mechanically, because a timing
assertion on an unknown machine proves nothing about ordering.

| Property | Implementation |
|---|---|
| Text | `Sent — <line> · waiting for the engine · not yet verified` |
| Forbidden words | `done`, `complete`, `succeeded`, `success` — asserted absent from the acknowledgement body |
| Role | `role="status"`, `aria-live="polite"` |
| Visibility | the dock is opened if closed, so the acknowledgement is never painted into a hidden panel |
| On success | replaced by real receipt turns; the line clears |
| On failure | `Unavailable — the command endpoint did not answer. Nothing was confirmed.` — it stops saying "waiting" |

**Tests:** `ack-order-before-request`, `ack-never-claims-outcome`, `ack-failure-is-unavailable`,
`ack-reachable-not-hidden` in `tests/desk-1.test.js`, plus **`SD-ACK`** which holds a real request open at the
transport layer (the router is `Object.isFrozen`, so latency cannot be injected by patching it) and asserts the
response is genuinely outstanding while the acknowledgement is the current state.

**SIMULATED.** `SD-ACK` simulates latency. **No owner-hardware latency was measured**, and no claim is made that
the 150 ms target was met on the owner's machine.

## R4. Scenario table — every PASS names its test id and file

Every id below is copied from the test source; none is inferred.

| # | Scenario | Status | Test id | File |
|---|---|---|---|---|
| 1 | One awaited situational read feeds rail and Core | **PASS** | `D1-PENDING` | `tests/desk-1.test.js` |
| 2 | Authoritative total (`counts.pendingApprovals`), not the capped array | **PASS** | `D1-PENDING` | `tests/desk-1.test.js` |
| 3 | Failed situational read degrades, never zero | **PASS** | `D1-PENDING-UNREADABLE` | `tests/desk-1.test.js` |
| 4 | Latch fails closed on every unreadable shape | **PASS** | `maps every unreadable latch to unknown rather than clear` | `tests/desk-1.test.js` |
| 5 | Unknown latch outranks clear latch and pending work | **PASS** | `lets an unknown latch outrank a latched one in the Core…` | `tests/desk-1.test.js` |
| 6 | Never "complete" before `verified:true` | **PASS** | `never renders a completion claim before the receipt is verified` | `tests/desk-1.test.js` |
| 7 | State projection carries provenance and `working` | **PASS** | `reports the authoritative latch and never authorizes execution` | `tests/desk-1.test.js` |
| 8 | Attention capped at 3 | **PASS** | `carries at most three attention items` | `tests/desk-1.test.js` |
| 9 | Unauthenticated `/desk` and `/desk.css` → 401 | **PASS** | `serves the page, the stylesheet and the client under the CSP…` | `tests/desk-1.test.js` |
| 10 | Token→cookie 303 + HttpOnly | **PASS** | `exchanges a token for a cookie exactly as /scene does` | `tests/desk-1.test.js` |
| 11 | `/` and `/scene` unchanged | **PASS** | `leaves "/" and "/scene" alone` | `tests/desk-1.test.js` |
| 12 | CSP has no `unsafe-*` | **PASS** | `serves the page, the stylesheet and the client under the CSP…` | `tests/desk-1.test.js` |
| 13 | No inline handler / style / CSSOM write / `innerHTML` | **PASS** | `has no inline handler…`, `never writes style from the client` | `tests/desk-1.test.js` |
| 14 | No `overflow:hidden` on `html`/`body` | **PASS** | `does not hide content to satisfy a gate` | `tests/desk-1.test.js` |
| 15 | Module is imported and called by the server | **PASS** | `is imported and called by the running server` | `tests/desk-1.test.js` |
| 16 | Geometry is structural (fixed centre layer) | **PASS** | `centres the Core in a fixed viewport layer, not in document flow` | `tests/desk-1.test.js` |
| 17 | Core 60–62vh, bar anchored | **PASS** | `expresses the Core at 60-62% of viewport height…` | `tests/desk-1.test.js` |
| 18 | No time-driven sweep read as progress | **PASS** | `draws no time-driven sweep that could be read as progress` | `tests/desk-1.test.js` |
| 19 | Staleness mark outranks failed read | **PASS** | `lets the staleness mark outrank a failed read…` | `tests/desk-1.test.js` |
| 20 | No backtick in any template body | **PASS** | `contains no backtick inside any template body` | `tests/desk-1.test.js` |
| 21 | Owner tokens exact | **PASS** | `palette-owner-sheet` (`carries the exact tokens…`) | `tests/desk-1.test.js` |
| 22 | Standard 2px radius, circles preserved | **PASS** | `keeps only genuinely circular geometry out of the standard radius` | `tests/desk-1.test.js` |
| 23 | Persona mapping invents nothing | **PASS** | `maps the engine vocabulary onto the owner names…` | `tests/desk-1.test.js` |
| 24 | Persona refuses to guess | **PASS** | `REFUSES to guess when the resolver could not answer` | `tests/desk-1.test.js` |
| 25 | PREVIEW passed through, never self-set | **PASS** | `passes PREVIEW through and never sets it itself` | `tests/desk-1.test.js` |
| 26 | Persona over real HTTP, read-only, selector ignored | **PASS** | `serves the persona over real HTTP from the running app, read-only` | `tests/desk-1.test.js` |
| 27 | ULTRON only from a real routine | **PASS** | `reports ULTRON only when a real standing-order routine has run` | `tests/desk-1.test.js` |
| 28 | Latch → EDITH via ECP | **PASS** | `surfaces the latch as EDITH, from the ECP and not from a default` | `tests/desk-1.test.js` |
| 29 | Acknowledgement ordered before the request | **PASS** | `writes the acknowledgement before it can await anything` | `tests/desk-1.test.js` |
| 30 | Acknowledgement never claims an outcome | **PASS** | `never lets the acknowledgement claim an outcome` | `tests/desk-1.test.js` |
| 31 | Acknowledgement on failure reads unavailable | **PASS** | `replaces the acknowledgement with unavailable when the command fails` | `tests/desk-1.test.js` |
| 32 | Acknowledgement reachable, not hidden | **PASS** | `makes the acknowledgement reachable, not hidden in a closed dock` | `tests/desk-1.test.js` |
| 33 | Delayed response: ack is current state while outstanding | **PASS (SIMULATED)** | `SD-ACK` | `tests/desk-1.test.js` |
| 34 | Real keystrokes reach the live command path | **PASS** | `D1-BROWSER-CHAT` | `tests/e2e/t49-desk.spec.mjs` |
| 35 | Core centred, dock does not move it, nothing clipped | **PASS** | `D1-GEOMETRY` | `tests/e2e/t49-desk.spec.mjs` |
| 36 | Stream drives the page; cut marks DEGRADED | **PASS** | `D1-STREAM` | `tests/e2e/t49-desk.spec.mjs` |
| 37 | Persona rendered in the DOM, PREVIEW tag pairing | **NOT RUN** | — | browser assertion not written this pass |
| 38 | Acknowledgement visible in a browser within 150 ms | **NOT RUN** | — | ordering is asserted on source; wall-clock is not |
| 39 | Progress arc bound to real progress | **NOT DELIVERED** | — | no authoritative source exists |
| 40 | Sense tiles with real readings | **NOT DELIVERED** | — | no real source; deliberately absent |

### R4a. CI on the review commit

| Run | Commit | Conclusion | Evidence |
|---|---|---|---|
| **`48837127541`** | **`ceef7a2`** | **success — 8/8 jobs** | flake table **75 distinct: 0 flaky, 0 always failing, 75 always passing**; `t49-desk.spec.mjs -> 3 passed` |
| `48817501138` | `defd615` | success — 8/8 jobs | the run that closed the previous pass; same flake table shape |
| `48805235801` | `ba87b25` | **failure** | mine: `D1-STREAM` attempt 1 (fixed in `5b272bb`); Node suite on AE-07 C |
| `48813734655` | `5b272bb` | **failure** | Node suite on Batch-F `074 → 3`; all 5 flake hunts green |

**A green run does not close the two Node-suite failures.** Those were two different, unreproducible experience-store
concurrency tests. The flake-hunt matrix is a **browser** matrix: it does not run the Node suite, so 0 flaky there is
evidence about the browser suites only. Neither failure is reproduced, diagnosed, or claimed fixed, and this pass was
instructed not to investigate them. T-39 and T-41 remain **OPEN**.

## R5. Validation run

| Check | Result |
|---|---|
| `node --check` on `desk.js`, `server.js`, `desk-1.test.js` | **PASS 3/3** |
| `DESK_CLIENT` parses; no backtick in any of the three template bodies | **PASS** |
| `tests/desk-1.test.js` | **40 tests, 40 pass, 0 fail** |
| Full suite (once, after the final edit) | **4890 tests, 4888 pass, 0 fail, 2 skipped, `EXIT=0`** — 757 suites, 1 506 s. Exactly +14 over the previous 4876: 11 new desk tests + 3 from the new persona/palette/ack suites counted per subtest. The 2 skips are pre-existing. |

## R6. Ledger impact

**No new ledger row.** This pass added tests and changed no existing gate: `playwright.config.mjs` and the pinned
regex in `tests/real-browser-harness.test.js` were already updated in **L-128** and are untouched here. The
`/desk` palette and persona changes are product changes with new tests and no modified assertion.
`tests/desk-1.test.js` is the same stage's own file; its eleven new tests are additive.

## R7. NOT DELIVERED and UNVERIFIED

**NOT DELIVERED:** progress arc (no authoritative progress value); sense tiles with readings (no real source —
deliberately absent, not faked); `ENGAGED`/`HER` reconciliation with the owner's five-name list (flagged, not
resolved); a browser assertion for the persona line and for acknowledgement wall-clock; `/scene/identity`'s
latch-read defect (out of scope, not copied).

**UNVERIFIED — carried forward unchanged, no screenshots and no visual pass exist:**

- **mockup appearance** — still unreviewed
- **`/desk` appearance** — nobody has looked at the new palette on a screen
- **bloom** — not implemented, not assessed
- **phone layout** — not measured; geometry asserted at 1920×1080 only
- **scene feel** — no browser look
- **rail appearance** — wired and capped, appearance unmeasured
- **toast appearance** — untouched
- **owner-hardware performance** — no measurement, and the 150 ms acknowledgement target is **not** claimed met
  on the owner's machine

`/desk` remains **provisional and non-default**. No cutover, no merge, no old-UI deletion, no DESK-2.

---

# FINAL REVIEW PASS — 2026-12-11 (second entry, same day)

> Additive. Everything above is preserved. Where this section contradicts an earlier one, this section is later.

## F1. CI status — the remote head is NOT green, and I am not calling it green

| Run | Commit | Conclusion | Detail |
|---|---|---|---|
| `48837127541` | **`ceef7a2`** (code) | **success — 8/8** | flake table 75 distinct, 0 flaky; `t49-desk` 3 passed |
| **`48839534611`** | **`9e7711d`** (report-only) | **FAILURE** | **Node.js test suite** job: `Real-browser verification` failed on **T-41**; the other 7 jobs passed |

**What failed, precisely.** In `tests/e2e/t41-sandbox-test-and-evolution-bridge.spec.mjs:458`, the row-count
assertion returned `null`:

```
expect(bridgedCounts, `the row states the runner's counts: …`).toBeTruthy();
```

The bridged candidate row rendered as `… verified Verify Promote Inspect Diff Apply to Workspace …` but the
regex `/(\d+) passed, (\d+) failed/` found no counts in that text. The run reports **1 failed, 74 passed**, and
`t49-desk.spec.mjs -> 3 passed` — so the desk suite was green in the same run that failed on T-41.

**Why this is a flake signal and not a desk regression.** `9e7711d` is a **report-only** commit: between
`ceef7a2` and `9e7711d` the only changed file is this report, with no change to `src/`, `tests/`, or the spec.
T-41 **passed** (`1 passed`) on `48837127541` at `ceef7a2` and **failed** on `48839534611` at `9e7711d`. Same
test, same code path, opposite outcomes, no code difference between the commits.

**T-41 stays OPEN.** I have **not** weakened or rewritten its assertion, and I am **not** claiming a root cause.
The annotation shows the symptom and not the cause: it does not explain why the counts were absent from a row
whose badge already read `verified`. A candidate explanation exists — the counts render after verification
settles, and line 457 checks the badge while line 458 reads the row text in the same moment — but that is a
**hypothesis I did not test**, and under **L-117** a flake is not closed by non-recurrence or by a plausible
story. T-39 likewise remains **OPEN** and was not touched.

**Correction to the earlier section:** "the owner's five flake hunts passed" is not "the branch is green".
The flake-hunt matrix is a **browser** matrix; it does not run the Node suite, and the Node suite job is exactly
the job that carries the T-41 browser step. **A green flake-hunt matrix does not cancel a failure in another
job**, and the latest CI on this branch is **red**.

## F1a. CI on the final review commit — RUN AND GREEN, and still not a root-cause analysis

| Run | Commit | Conclusion | Detail |
|---|---|---|---|
| **`48915397140`** | **`b921074`** (final code) | **success — 8/8 jobs** | `t41-sandbox-…spec.mjs -> 1 passed`, `t49-desk.spec.mjs -> 5 passed`, flake table **77 distinct: 0 flaky, 0 always failing, 77 always passing** |

All eight jobs green, including **Node.js test suite** — the job that carries the real-browser step and therefore
the T-41 assertion that failed on `48839534611`. Both new desk browser tests (`D1-PERSONA`, `D1-ACK`) ran and
passed in a real Chromium, which is the first execution of either.

**This does not close T-41.** It passed here, passed on `48837127541`, and failed once on `48839534611` with no
code difference between those two commits. That is a flake observed three times in one direction and once in the
other; **the cause is still not established** and the assertion is still not touched. Under **L-117** a flake is
not closed by non-recurrence, and a green run is not a root-cause analysis. T-39 is likewise still **OPEN** and
was not examined.

## F2. Superseded literal colours removed from active CSS

The token declarations were correct but **three active rules still hardcoded DESK-0's reds and ambers**. That
made the earlier §R1 claim ("palette corrected") true of the variables and **false of the rendering**.

| Rule | Was | Now |
|---|---|---|
| `.latch-pill[data-latch="latched"]` | `rgba(255,91,74,0.55)` / `0.10` / `#FFD8D3` | `rgba(var(--critical-rgb), …)` / `var(--text)` |
| `.latch-pill[data-latch="unknown"]` | `rgba(255,179,71,0.55)` / `0.10` / `#FFE0B0` | `rgba(var(--warn-rgb), …)` / `var(--text)` |
| `.desk[data-state="LOCKDOWN"]::after` | `rgba(255,91,74,0.55)` / `0.12` | `rgba(var(--critical-rgb), …)` |

Active CSS now contains **0** superseded literals and **18** `var(--critical…)`/`var(--warn…)` uses. The
provenance comment that names the old hexes is retained deliberately — it is the record of the change, not a
usage — so the check **strips CSS comments first** rather than forcing the history to be deleted.

**The palette itself was not altered to satisfy the test**, and **no visual pass happened**.

**Test:** `PS-CSS: no superseded literal colour survives in active CSS` in `tests/desk-1.test.js`.

## F3. The five personas are distinct from status modes

`DESK_PERSONAS` previously contained `quiet -> HER` and `engaged -> ENGAGED`. Both were wrong: HER was an
invented sixth name, and ENGAGED is a **status**, not an identity.

| Identity id | Now | Behaviour |
|---|---|---|
| `classic` | `JARVIS` | persona |
| `tactical` | `FRIDAY` | persona |
| `overwatch` | `EDITH` | persona — and the lockdown posture, so EDITH **keeps** the slot under lockdown |
| `synthesis` | `VISION` | persona (source spells it `Vision`) |
| `ultron` | `ULTRON` | persona, **only** when a real routine has run (`runCount > 0`) |
| `quiet` | **no persona** | the slot collapses; the reason is recorded, no substitute name is shown |
| `engaged` | **status `ENGAGED`** | a separate element, beside the persona, never in its place |

`DESK_PERSONA_NAMES` is exported as the frozen list of exactly five, and `DESK_STATUS_MODES` holds the status ids
separately, so a test can prove the two sets are disjoint. There is still **no live manual selector**, and
PREVIEW is still passed straight through from the resolver.

**Tests:** `PS-SEP`, `PS-STATUS`, `PS-DISJOINT`, `PS-EDITH`, `PS-ULTRON` in `tests/desk-1.test.js`; the
five-name invariant is also pinned in `maps the engine vocabulary onto the owner names without inventing an
identity`. **Browser:** `D1-PERSONA` in `tests/e2e/t49-desk.spec.mjs` reads the live `/desk` DOM and asserts the
persona slot holds one of the five **or is empty**, never `HER` and never `ENGAGED`.

## F4. The acknowledgement, verified in the browser

**Test:** `D1-ACK` in `tests/e2e/t49-desk.spec.mjs` — added to the **existing** T49 spec, so the `testMatch`
contract in `tests/real-browser-harness.test.js` is **unchanged** (still nineteen entries) and no new spec file
was created.

It routes `**/api/command/dispatch` through a bounded relay that holds the request open, types with real
keystrokes, and then asserts, **while the response is still outstanding**: `#dock-pending` has
`data-pending="true"`, is **visible** in a real layout, its text contains "waiting for the engine" and "not yet
verified", contains **no** `done`/`complete`/`success`, and **no APEX turn has rendered yet** — which is what
proves the acknowledgement preceded the answer. On release, the real receipt appears and the line clears.

**SIMULATED.** The delay is inserted by the test. **No owner-hardware latency was measured**, and the 150 ms
target is **not** claimed met.

**A defect I introduced and fixed while adding these:** `D1-STREAM` stops the shared fixture to prove the
staleness watchdog fires. Appending tests after it would have run them against a dead server. `openDesk` now
starts a fresh fixture when the previous one was stopped, so the suite is order-independent. This changes **no
assertion** — it makes the helper self-sufficient.

## F5. Validation

| Check | Result |
|---|---|
| `node --check` — `desk.js`, `server.js`, `desk-1.test.js`, `t49-desk.spec.mjs` | **PASS 4/4** |
| `DESK_CLIENT` parses; zero backticks in all three template bodies | **PASS** |
| `tests/desk-1.test.js` | **46 tests, 46 pass, 0 fail** |
| Gate subset (`t46-spec-syntax`, `stage-a-scene-collected`, `real-browser-harness`) | **30/30 PASS** |
| `t49-desk.spec.mjs` locally | **5 skipped** — no Chromium-family binary on this host |
| Full suite (once, after the final code edit) | **4896 tests, 4894 pass, 0 fail, 2 skipped, `EXIT=0`** — 758 suites, 1 513 s. Exactly +6 over the previous 4890, matching the six new persona/separation/CSS tests. The 2 skips are pre-existing. |

## F6. Ledger impact — no row owed

No existing gate, test or assertion was modified. `testMatch` and the pinned regex are untouched (still 19
specs); `tests/desk-1.test.js` is the same stage's own file and its changes are additive plus one corrected
expectation that the review pass itself ordered (`quiet` is no longer a persona, so the PREVIEW case moved to a
mapped id). No assertion was weakened and none was deleted.

## F7. Status of this pass

- Behavioural PASS claims above name their exact test id and file.
- **NOT DELIVERED:** a progress arc (no authoritative source); sense tiles with readings (no real source);
  a root cause for T-41 or T-39 (neither established, neither touched); a neutral replacement word for the
  quiet mode (an invention the owner did not authorise, so the slot stays empty).
- **UNVERIFIED, unchanged:** mockup appearance; **`/desk` appearance**; screenshots; bloom; phone layout;
  scene feel; rail appearance; toast appearance; owner-hardware performance. **No screenshots and no visual
  pass exist.** The owner has deferred visual review.
- `/desk` remains **provisional and non-default**. No cutover, no merge, no default-route change, no DESK-2.

---

# FOLLOW-UP — browser proof of EDITH + ENGAGED (2026-12-11, third entry)

> Additive. Everything above is preserved. This entry records a change to **`src/ui/scene.js`**, so it is
> larger in blast radius than the earlier desk-only passes and is stated as such.

## G1. The blocker that was found before any edit — and the decision taken

The request was to prove in a browser that `#persona` shows **EDITH** and `#persona-status` shows **ENGAGED** at
the same time. Investigation established that **the shipped resolver could not produce that state**:

```
resolveIdentity({ incident: true })                        -> { id: 'engaged' }      // ENGAGED, no persona
resolveIdentity({ lockdown: true })                        -> { id: 'overwatch' }    // EDITH
resolveIdentity({ lockdown: true, incident: true })         -> { id: 'overwatch' }    // incident DISCARDED
```

Rule 1 (lockdown) outranks rule 2 (incident) and returns a **single id**, so `personaLine()` could never see
both facts. During a real lockdown the route *did* compute `signals.incident = true` but never passed it
onward — the incident was visible in diagnostics and never in the DOM.

I stopped and asked rather than picking a reading, because the two available readings implied different
product behaviour. **The owner chose: change the resolver, and let EDITH own the persona slot during
lockdown + incident.**

## G2. The resolver change — one additive field, `id` untouched

`resolveIdentity()` now also returns **`statusMode`**, which carries the second fact:

| Input | `id` (unchanged) | `statusMode` (new) |
|---|---|---|
| `{}` | `classic` | `null` |
| `{ incident: true }` | `engaged` | `ENGAGED` |
| `{ lockdown: true }` | `overwatch` | `null` |
| **`{ lockdown: true, incident: true }`** | **`overwatch`** | **`ENGAGED`** |
| `{ standingOrderRunning: true }` | `ultron` | `null` |
| `{ selected: 'tactical' }` | `tactical` | `null` |

**`id` is deliberately unchanged**, which is why every pre-existing gate still passes unmodified: the four
resolution assertions in `tests/stage-a-scene-gates.test.js` (including
`resolveIdentity({lockdown:true,incident:true,standingOrderRunning:true}).id === 'overwatch'`) were not touched
and still hold. A lockdown alone is still **not** ENGAGED — the status is reported only when a real incident
exists beneath it.

`personaLine()` now passes `statusMode` through instead of synthesising a status from the id, so:

- lockdown + incident → `persona: 'EDITH'`, `status: 'ENGAGED'` (distinct slots)
- incident alone → `persona: null`, `status: 'ENGAGED'`
- everything else → unchanged from the previous pass

**Also fixed while testing:** a submitted command re-read the state but **not** the persona, so a lockdown
typed into the desk would only have updated the persona slot if an unrelated stream frame happened to arrive
afterwards. `submitLine` now re-reads the persona too. This was a real staleness bug that the new browser test
would have exposed.

## G3. The browser test — real signals end to end, no fakes

**`D1-PERSONA-PAIR`** in `tests/e2e/t49-desk.spec.mjs` (existing spec; `testMatch` untouched at 19 entries):

1. starts the fixture with **`withIncident: true`** — `criticalIncidentFabric()` states the machine's *numbers*
   (98% memory used) and the shipped fabric derives `critical` through its own threshold, so `incident: true`
   is a real reading, not a flag;
2. asserts the incident alone gives `#persona` **empty** and `#persona-status` **ENGAGED** — a status must not
   occupy the persona slot;
3. **types a real `lockdown …` command** into `#command-input` and presses Enter, so the ECP latch is really
   set by the product;
4. asserts `#persona` is **EDITH** and `#persona-status` is **ENGAGED** simultaneously, that they are
   **different DOM nodes**, and that their boxes **do not overlap** — so neither hides the other;
5. asserts the persona text is one of the five and never the status word.

**Verified the path before writing the test**, over real HTTP:

```
incident, no lockdown : persona=null    status=ENGAGED  signals.incident=true
after lockdown        : persona=EDITH   status=ENGAGED  id=overwatch
                        signals {standingOrderRunning:false, incident:true, lockdown:true, pressureLevel:critical}
```

## G4. Validation

| Check | Result |
|---|---|
| `node --check` — `scene.js`, `desk.js`, `server.js`, `t49-desk.spec.mjs` | **PASS 4/4** |
| `DESK_CLIENT` parses | **PASS** |
| Gate subset incl. `stage-a-scene-gates` (A4 identity rules), `source-syntax`, `t46-spec-syntax`, `stage-a-scene-collected`, `real-browser-harness` | **186/186 PASS** |
| `tests/desk-1.test.js` | **51 tests, 51 pass, 0 fail** |
| Full suite (once, after the final code edit) | **4901 tests, 4899 pass, 0 fail, 2 skipped, `EXIT=0`** — +5 exact |
| `t49-desk.spec.mjs` locally | **6 skipped** — no Chromium-family binary on this host |

**No assertion was removed or weakened** (`git diff` on `tests/` shows only an import line and two helper
signatures extended). **No gate and no ledger row was changed**, so no ledger row is owed.

## G5. Ledger impact

**None.** `tests/stage-a-scene-gates.test.js`, `tests/source-syntax.test.js`,
`tests/t46-spec-syntax.test.js`, `tests/real-browser-harness.test.js` and `playwright.config.mjs` are
**unmodified**, and the resolver change is additive — a new field beside an unchanged `id`.

## G6. Remaining UNVERIFIED, and what stays open

- **`D1-PERSONA-PAIR` has not run in a browser on this host** (no Chromium here). Its first real execution is
  CI; the run ID and job result are recorded in the response, not assumed.
- **`/desk` appearance** with both chips on screen: **UNVERIFIED**. The test asserts the boxes do not overlap;
  it does not assert that they look right. No visual pass exists.
- **`/scene`'s own use of `statusMode`:** the field is available to it but `/scene` does not consume it in this
  pass. Whether the scene *should* show the incident during lockdown is a separate decision, not taken here.
- **T-41 and T-39 remain OPEN** — no root-cause evidence, neither touched.
- **T-39, mockup appearance, screenshots, bloom, phone layout, scene feel, rail appearance, toast appearance,
  owner-hardware performance:** all still **UNVERIFIED**.
- **No owner-hardware latency claim** of any kind is made.
- `/desk` remains **provisional and non-default**. No cutover, no merge, no old-UI deletion, no DESK-2.

## G7. The first CI run failed — the harness was wrong, the product was right (2026-12-12)

Run **`48935867733`** at `fe89482` finished **failure**, 6 of 8 jobs red. This section records it rather than
replacing the claim above.

**What failed:** `D1-PERSONA-PAIR`, in **all five** flake-hunt attempts plus the Node.js job — identical every
time, so not a flake:

```
attempt N: failure - 78 test(s), 1 failed, 0 skipped
attempt N FAILED: D1-PERSONA-PAIR: a real incident under a real lockdown shows EDITH and ENGAGED at once
                  => TimeoutError: page.waitForFunction: Timeout 20000ms exceeded.
```

The 20.4 s duration matched the **first** wait — the one for `#persona-status` to read `ENGAGED` — so the
incident never reached the DOM at all. The typed-lockdown half had not even been reached.

**The cause was my test harness, not the product.** `openDesk()` only started a fixture when `fixture === null`.
D1-STREAM retires the shared fixture, so D1-PERSONA and D1-ACK each started a **plain** one, and by the time
PAIR asked for `{ incident: true }` a fixture already existed — so PAIR silently reused a server with **no
resources fabric**. A fabric cannot be attached to a running server, so the page correctly showed no incident
and the wait ran out. Every other T49 test passed (5 of 6), which is exactly what a fixture mix-up looks like.

**The fix** tracks whether the live fixture was started with a fabric (`fixtureIncident`) and **retires a
fixture whose incident-ness does not match the request**. A test that needs a real incident can now never
inherit a server that cannot have one.

**Verified locally, without re-running CI:** replaying the suite's own fixture sequence against real HTTP gives

```
BROWSER-CHAT/GEOMETRY/STREAM/PERSONA/ACK  -> JARVIS, status null, incident false   (fixtureIncident=false)
PAIR                                      -> status ENGAGED, incident true         (fixtureIncident=true)
typed lockdown command (200)              -> persona EDITH, status ENGAGED, id overwatch
```

**Second correction, to my own test.** The first version also asserted the two boxes did not *overlap*. That is
a claim about **layout and appearance**, and it cannot be checked on this host (no Chromium) — so it would have
been an unverified visual claim dressed as a test. It is replaced by structural assertions that discharge the
same requirement without guessing pixels: both elements **visible** at the same time (each is `display: none`
while empty, so visible is real), **not the same node**, **neither nested inside the other**, and each holding
its own attribute (`EDITH` / `ENGAGED`). **The EDITH+ENGAGED requirement itself was not weakened** — it is
asserted twice, on the attributes and again on the rendered persona text.

**Judgement on job count:** the run reports 8 jobs, 6 red — but only **one** is a real failure. `Flake hunt 1–5`
all fail on the same single test, and the Node.js job's `apex-test-failures` annotation reads *"the suite failed
without a 'not ok' line"*, which is that job's own wording for *the unit suite passed and this annotation has
nothing to report*; `hud-experience` and `real-browser-verification` are red only because the browser step they
summarise exited non-zero. Job counts are not test counts, and this run is stated that way.

**G6's UNVERIFIED items stand unchanged**, and the `/desk` appearance claim remains unmade.

## G8. Second CI run — green, with the browser test really executed (2026-12-12)

Run **`48937559774`** at **`8a0cc6f`**: **success, 8 of 8 jobs**.

| Job | Result |
|---|---|
| Node.js test suite | **success** |
| Flake hunt (run 1 of 5) | **success** |
| Flake hunt (run 2 of 5) | **success** |
| Flake hunt (run 3 of 5) | **success** |
| Flake hunt (run 4 of 5) | **success** |
| Flake hunt (run 5 of 5) | **success** |
| Windows native adapters | **success** |
| Flake table | **success** |

Each attempt: `78 test(s), 0 failed, 0 skipped`. **Not skipped** — the browser ran, so the new assertions
were really executed.

```
t49-desk.spec.mjs -> 6 passed          (D1-PERSONA-PAIR among them)
t41-sandbox-test-and-evolution-bridge.spec.mjs -> 1 passed
flake table: 78 distinct test(s): 0 flaky, 0 always failing, 78 always passing
```

**What this proves:** on a real browser, against the shipped server, with a real incident fixture and a real
typed lockdown command, `#persona` reads **EDITH** and `#persona-status` reads **ENGAGED** at the same time, in
two distinct non-nested elements. That is the joint state the resolver previously could not express.

**What this does NOT prove, and is not claimed:** that the page *looks* right. The test asserts structure and
visibility, not appearance — no screenshot review, no mockup comparison, no bloom/phone-rail/toast judgement
exists. `/desk` appearance stays **UNVERIFIED**, and no owner-hardware latency claim is made.

## G9. Bounded responsive correction, measured CI evidence, and source audit (record date: 2026-12-11 UTC)

The responsive source inspection found that, at `max-width: 900px`, the readiness note and rails returned to
normal flow while the fixed stage added `43vh` top padding (`42vh` under `720px`); the Core was 35vh/32vh. The
bounded correction pins the review note and telemetry rails into a top band, eliminates the extra stage offset,
uses smaller offset Core geometry on tablet/phone, and places the mobile Core overrides after its base rules so
the intended sizes win the cascade. A high-opacity plate isolates the center-state text from canvas glyphs.

### Measured browser result

The current branch's CI run **`49788129364`** (head `39f2235334b834a77616992d29c5ec9ff1c81720`) ran Microsoft
Edge **158.0.4370.45** headless on the GitHub runner. T-49 `D1-PARITY-LIVE` passed and the flake table reported
**83 distinct browser tests: 0 flaky, 0 always failing, 83 always passing**. The four exact per-viewport
measurements are also saved in `reports/desk-parity-measurements.json`; that file includes all measured element
boxes, six overlap booleans, scroll heights, and center-text checks.

| Viewport | `documentElement.scrollHeight` | Readiness note (x,y,w,h) | Host rail (x,y,w,h) | Workspace rail (x,y,w,h) | Core (x,y,w,h) | Caption (x,y,w,h) | Command (x,y,w,h) | Overlap checks |
|---|---:|---|---|---|---|---|---|---|
| 1600×900 | 900 | 490, 63, 620, 87.625 | 32, 189, 288, 123.016 | 1280, 189, 288, 85.953 | 527.75, 177.75, 544.5, 544.5 | 460, 807.766, 680, 17.547 | 490, 852.312, 620, 29.688 | all 6 false |
| 1280×720 | 720 | 330, 50.391, 620, 80.453 | 25.594, 151.188, 230.391, 114.75 | 1024.016, 151.188, 230.391, 89.547 | 422.203, 142.203, 435.594, 435.594 | 345.602, 643.969, 588.797, 14.031 | 358.406, 679.609, 563.188, 26 | all 6 false |
| 768×1024 | 1024 | 12, 66.547, 744, 103.25 | 8, 266.234, 373, 169.094 | 387, 266.234, 373, 115.094 | 250.875, 501.755, 266.234, 266.234 | 207.367, 919.047, 353.266, 19.969 | 215.047, 969.75, 337.906, 33.781 | all 6 false |
| 390×844 | 844 | 12, 54.859, 366, 159.047 | 8, 219.438, 184, 169.094 | 198, 219.438, 184, 115.094 | 102.156, 413.556, 185.672, 185.672 | 105.305, 757.5, 179.391, 16.453 | 109.203, 799.281, 171.594, 27.844 | all 6 false |

All viewport assertions passed: horizontal overflow 0, vertical overflow 0, note/rails, note/Core, rails/Core,
Core/caption, progress-note/caption, and caption/command intersections all false. At **1600×900**, the measured
center-word box is within the Core, and its `rgba(5, 8, 15, 0.94)` knockout plate passes the opaque-plate
assertion. This is a geometry/style assertion, **not** a pixel-level segmentation audit or a visual acceptance.

**Earlier CI evidence and corrections:** `49780398403` found a tablet rails/Core overlap; `49782800507` showed
the mobile size declarations lost to later base CSS; `49785274212` exposed two reporting/harness issues (GitHub
truncated the combined annotation near 4 KB, and `route.fetch()` sometimes returned a disposed response). The
CSS overrides were moved after the base styles, annotations were split one per viewport, and the test now reads
the baseline state before installing its test-only outage route and gathers all viewport measurements before
asserting. The final measured run is `49788129364` above. The earlier known artifact-download EOF path was not
retried; the metrics here came from GitHub check annotations, not screenshots.

### Full test suite and CI

Before the owner classification decision, local `npm test` (4,944 total) reported **4,941 passed, 1 failed, 2 skipped**.
Its sole failure was `T-38 metadata: every write declares a blast radius that is not none`: expected 100, actual 103;
the isolated file confirmed 17 passed and that assertion failed at `tests/t38-values-metadata.test.js:130`. The owner
then chose to retain and classify the three writes. After that change, full local `npm test` completed **4,945 total:
4,943 passed, 0 failed, 2 skipped (exit 0)**. The current-code CI run **`49797086749`** (`c8adb33`) passed all
jobs, including the Node.js test suite, Windows native adapters, and all five browser flake-hunt attempts. Its
flake table reports 83 distinct tests, 0 flaky, 0 always failing and 83 always passing. The preceding CI run
`49788129364` predates the classification change and records the pre-fix T-38 failure. The passing Windows job's
annotations still mark actual foreground Notepad input and toast delivery **UNVERIFIED** on the non-interactive
runner; that is not desktop/owner-hardware evidence.

| CI run | Overall conclusion | Browser / relevant result |
|---|---|---|
| `49760255420` @ `d862bc6` | **failure** | T-38 mismatch; browser verification 83 passed, including T-49 7/7. |
| `49780398403` @ `3f53a89` | **failure** | T-49 tablet `railsCore` overlap; flake table: 83 distinct, 1 always failing, 82 passing. |
| `49782800507` @ `707bd88` | **failure** | T-49 still failed because the base 60.5vh rule overrode the earlier responsive size; T-38 also remained. |
| `49785274212` @ `584a8fc` | **failure** | T-38; flake table: 83 distinct, 2 flaky (T-49 disposed response 4/5 and T-40 1/5), 81 always passing. |
| `49788129364` @ `39f2235` | **failure** | T-38 only in the unit suite; browser verification succeeded; flake table: 83 distinct, 0 flaky, 0 always failing, 83 always passing. The measured T-49 viewport annotations are the source of `desk-parity-measurements.json`. |
| `49797086749` @ `c8adb33` | **success** | Main Node.js suite, Windows native-adapter check and all five flake hunts passed; flake table: 83 distinct, 0 flaky, 0 always failing, 83 always passing. The `/desk` browser checks also passed. Windows-host Notepad input and toast delivery remained explicitly **UNVERIFIED** because the runner had no interactive desktop. |

The Dec 16 GitHub run timestamps remain unreconciled with the authoritative record date **2026-12-11 UTC**.

### `runtime.presentationMode` production-writer audit

Searching all of `apex_app` outside dependencies and reports found only consumer reads in `src/ui/scene.js` and
`src/ui/assets.js`, plus a test fixture in `tests/p3-daemon-optin-pushes.test.js`. No production writer or
configuration was found in the searched tree. The client reads are documented as dormant unless an upstream
producer supplies the field. Fixture-driven mapping tests prove consumer mapping only, not production
reachability; no absence is claimed outside this repository tree.

### Open items and boundaries

- **T-38 classification decision applied:** retain `input.arm`, `input.type`, and `input.kill` as owner-only,
  unplannable ECP writes, each `reversible` / `local_state`, L2 Confirm per use with max autonomy 2. Each is
  explicitly forbidden for model origin, Standing Orders and Playbooks. The T-38 test now pins the exact 103
  write-action names and each guarded-input classification. Four focused suites passed 67/67; full `npm test`
  passed 4,943, failed 0, skipped 2 (4,945 total). CI for this code change is pending. T-38/T-39/T-41 E2E
  specs and fixtures remain untouched.
- `/desk` remains **PROVISIONAL / NOT READY TO SHIP**, separate and non-default. Owner screenshot review and
  visual acceptance, rendered pixel-level text/glyph collision inspection, owner-hardware behavior,
  Notepad readback and visible toast delivery remain **UNVERIFIED**. The Edge CI renderer is not owner hardware.
- T-39 and T-41 remain OPEN. No cutover, merge, default-route change, old-UI deletion, or DESK-2.
