# /scene consumes the shared persona/status result — 2026-12-12

**Branch** `arena/c4691a2f-a-p-e-x` · **base** `e7e4bb1` · `main` untouched at `fb09e73f2d875fe8697d731c9b9845dd054a0465`.
`/desk` remains provisional and non-default. No cutover, no merge, no old-UI deletion, no DESK-2.
**No visual acceptance is claimed anywhere in this document. Appearance remains gated on the owner's review.**

## 1. What the review found, and what was already true

The resolver (`src/ui/scene.js`) already returned `statusMode`, and `/scene/identity` already delivered it to
the browser. Verified over real HTTP before any edit:

| situation | `id` | `statusMode` | `drivenBy` |
|---|---|---|---|
| plain | `classic` | `null` | `null` |
| incident only | `engaged` | `ENGAGED` | `critical-incident` |
| lockdown + incident | `overwatch` | `ENGAGED` | `lockdown` |
| lockdown only | `overwatch` | `null` | `lockdown` |

So **no resolver and no route change was needed.** The gap was purely that the page never read the field.

## 2. Why this was stopped for an owner decision

There was **no existing place on /scene to show this without a design decision**:

1. **`#scene-state-tag` is contractually reserved.** `STAGE_A_REPORT.md` states it is *"hidden with empty text
   whenever no state is driving the identity (no state, no claim)"*, and `stage-a-scene-gates.test.js:1095`
   pins *"a state-driven identity is the only thing that may show the tag."* During lockdown the identity is
   `overwatch` — a presentation posture with `stateDriven: false` — so reusing that tag would have required
   editing a gate to make a test pass.
2. **`#scene-status` is a dead badge** (markup + `display:none`, never written by any code). Reviving it would
   invent a purpose it never had.
3. **The latch module conflates two conditions** — it already reports the latch, and an incident is separate.
4. **The header is a fixed 48 px nowrap row** already hiding two badges below 720 px.

**Owner decisions taken:** add a **new separate chip**, and **keep** the existing incident-alone behaviour.

## 3. The change (two files, additive)

**`src/ui/scene.js`**
- New badge `#scene-persona-status` in the header, beside the persona slot — a separate element, explicitly
  **not** the reserved state tag.
- `.persona-status` styling: critical colour, and it **shrinks** (`flex: 0 1 auto; min-width: 0`) for the same
  reason the state tag does, so a seventh badge cannot break the 48 px row. Hidden below 720 px with the other
  space-bound badges.
- `applyIdentity()` paints `statusMode` into the chip and **publishes it in its return value**, beside `id`.
  It returns `null` (not `''`) when there is no status, so the field speaks the resolver's own vocabulary.
- **A real defect fixed on the way:** a submitted command called `refresh()` but **not** `refreshIdentity()`.
  Identity is not polled (B3 removed the 2 s timer), so a typed `lockdown` would have left the page showing the
  pre-command persona until a storage event, a tab switch or a reload. Found by driving the command line — the
  same class of staleness bug previously fixed on `/desk`. A stale comment in `refresh()` claiming identity was
  re-read there is corrected (it never was).

**`tests/e2e/t48-identity-states.spec.mjs`** — 4 tests appended to the **existing** registered spec
(`testMatch` untouched at 19 entries). Spec now has 9 tests.

## 4. The four required proofs

Real fixtures only: the incident is the injected `ResourceFabric` reporting 98 % memory, from which the
**product** derives `critical`; the lockdown is engaged by **typing the command into the scene's own input**,
so the ECP latch is genuinely set. Nothing sets `statusMode` by hand and no signal is invented.

| # | Requirement | Test | Result |
|---|---|---|---|
| 1 | lockdown alone does not invent ENGAGED | `a lockdown ALONE shows EDITH and does NOT invent ENGAGED` | persona `EDITH`, chip **empty and hidden**, `statusMode: null` |
| 2 | incident alone reports ENGAGED without replacing existing identity semantics | `an incident ALONE reports ENGAGED with the existing identity semantics unchanged` | persona slot **still `ENGAGED`** (unchanged), chip `ENGAGED` |
| 3 | lockdown + real incident shows the lockdown identity and ENGAGED separately | `lockdown PLUS a real incident keeps the lockdown identity and shows ENGAGED separately` | persona `EDITH`, chip `ENGAGED`, distinct and non-nested nodes, persona never the status word |
| 4 | existing behaviour intact with no status mode | `with no incident and no lockdown, nothing claims ENGAGED` | chip hidden, state tag hidden, persona `JARVIS` |

Case 3 additionally asserts the reserved state tag stays **hidden** (its contract is not bent), and that the
header stays **≤ 48.5 px with zero horizontal overflow** with the chip shown.

## 5. Evidence

**Executed locally against the real route and the real page client** (a violation-free DOM stub driving the
shipped `SCENE_CLIENT` over HTTP; no browser is installed on this host):

```
CASE 1 plain             persona=JARVIS  statusText=""        chipHidden=true   stateTagHidden=true
CASE 2 lockdown alone    persona=EDITH   statusText=""        chipHidden=true   stateTagHidden=true
CASE 3 incident alone    persona=ENGAGED statusText=ENGAGED   chipHidden=false  stateTagHidden=false
CASE 4 lockdown+incident persona=EDITH   statusText=ENGAGED   chipHidden=false  stateTagHidden=true
```

| Check | Command | Result |
|---|---|---|
| focused gates | `node --experimental-vm-modules --test stage-a-scene-gates t48-identity-states source-syntax t46-spec-syntax t46-gate-integrity real-browser-harness desk-1` | **261/261 pass, 0 fail** |
| full suite | `npm test` | **4901 tests, 4899 pass, 0 fail, 2 skipped, EXIT=0** (759 suites) — totals unchanged, so the change is additive |

`git diff` on `tests/` removes **zero** lines: the tests are purely additive, so **no ledger row is owed** and
no existing gate was edited.

## 6. NOT DELIVERED / UNVERIFIED

- The four browser tests **have not run in a browser on this host** (none installed). Their first real
  execution is CI; the run ID and job result are reported in the response, not assumed.
- **No visual acceptance.** The chip's placement, colour and legibility have not been reviewed. `/scene`
  appearance, `/desk` appearance, the mockup, screenshots, bloom, phone layout, scene feel, rail and toast
  appearance are all **UNVERIFIED**, and **no owner-hardware latency claim** is made.
- The chip is **hidden below 720 px**. Whether ENGAGED should be visible at phone width on /scene is an
  **owner design decision, not taken here**; the state tag's existing phone behaviour is unchanged.
- `#scene-status` remains the dead badge it was; this pass did not revive or remove it.
- **T-41 and T-39 remain OPEN** — untouched, no root-cause evidence produced or consumed.

## 7. CI result — the four tests really ran in a browser

Run **`48978754301`** at **`72e97a5`**: **success, 8 of 8 jobs** (Node.js test suite, all five flake-hunt
attempts, Windows native adapters, flake table).

```
each attempt: 82 test(s), 0 failed, 0 skipped      (was 78 before this pass - +4, exact)
t48-identity-states.spec.mjs -> 9 passed           (5 existing + 4 new)
t49-desk.spec.mjs            -> 6 passed
t41-sandbox-test-and-evolution-bridge.spec.mjs -> 1 passed
flake table: 82 distinct test(s): 0 flaky, 0 always failing, 82 always passing
```

**`0 skipped` is the load-bearing part.** The four tests launch a real Edge/Chromium on the runner and drive
the shipped page, so this is browser evidence and not the local DOM-stub result re-stated. The +4 delta
confirms the new tests were collected, executed and passed.

**What this proves:** on a real browser, with a real incident fixture and a real lockdown typed into the
scene's own command line, `#scene-mode` reads **EDITH** while `#scene-persona-status` reads **ENGAGED**, in two
distinct non-nested elements — and the three controls (plain, lockdown alone, incident alone) hold.

**What this does NOT prove:** that the chip *looks* right. No screenshot review, no mockup comparison, no
bloom/phone-layout judgement. `/scene` appearance stays **UNVERIFIED** and no owner-hardware latency claim is
made. T-41 and T-39 remain **OPEN**.

## 8. A later run on a report-only commit FAILED — T-41 (2026-12-12, recorded additively)

Immediately after §7, a CI run on the **next** commit finished red. It is recorded here rather than
replacing anything above. **§7 remains a true statement about the commit it names.**

**Run `48979947804` at `40a7607` — overall: failure, 8 jobs, 1 failed.**

| Job | Result |
|---|---|
| Flake hunt (run 1 of 5) | success |
| Flake hunt (run 2 of 5) | success |
| Flake hunt (run 3 of 5) | success |
| Flake hunt (run 4 of 5) | success |
| **Flake hunt (run 5 of 5)** | **failure** |
| Node.js test suite | success |
| Windows native adapters | success |
| Flake table | success |

The failed job's own annotation, quoted verbatim:

```
attempt 5: failure - 82 test(s), 1 failed, 0 skipped
attempt 5 FAILED: T-41: the governance boundary refuses, a failing sandbox test blocks the apply,
  a passing one allows it, and the trace holds the chain
  => Error: the row must state the runner's counts: src/greeting.js
```

That run's flake table classifies it exactly as a flake, and its own counts are the primary evidence:
`82 distinct test(s): 1 flaky, 0 always failing, 81 always passing`, with
`#1=passed; #2=passed; #3=passed; #4=passed; #5=failed`.

### The commit difference is nil

`72e97a5` (run `48978754301`, **success 8/8**) → `40a7607` (run `48979947804`, **failure**):

```
git diff --stat 72e97a5 40a7607
 apex_app/reports/SCENE_STATUS_PAIR_REPORT.md | 25 +++++++++++++++++++++++++
 1 file changed, 25 insertions(+)
```

**The only changed file is this report.** No product code, no test, no gate, no assertion, no fixture, no
config differs between the green run and the red one. `40a7607` is `72e97a5` plus a single report commit —
`git merge-base --is-ancestor 72e97a5 40a7607` confirms the linear relationship.

### What this is, and what it is not

**It is a repeat failure signal.** T-41 has now failed on two separate runs of this branch
(`48839534611`@`9e7711d` and `48979947804`@`40a7607`), and in the second one four of five identical attempts
passed. A test that fails intermittently on a commit that differs from a green one only by a Markdown file is
telling us something about the test or the machine it runs on.

**It is not an established root cause.** No cause is established, claimed or implied here. Two observations
are recorded as facts, not as an explanation:

1. The failure is intermittent within a single run: attempts 1–4 passed, attempt 5 failed, same code.
2. The two occurrences do **not** name the same assertion site. `9e7711d` failed at
   `t41-sandbox-test-and-evolution-bridge.spec.mjs:458` on `expect(bridgedCounts, 'the row states the
   runner's counts…')`, whereas `40a7607` names the differently-worded assertion at
   `.spec.mjs:301`, `expect(passedMatch, "the row must state the runner's counts: …")`. Note the wording
   difference — `states` versus `must state` — because it identifies which of the two sites fired.

**Recording that the sites differ is not a diagnosis.** It is the reason a diagnosis is still owed: a single
root cause would have to explain both.

### Standing constraints, unchanged

- **T-41 remains OPEN.** T-39 remains OPEN. Neither is resolved by this entry.
- **The assertion was not edited, weakened or skipped**, and no product code, test, gate or fixture was
  changed by this pass. This entry is report-only.
- **The green run does not cancel the failure.** `48978754301` proves what it ran; `48979947804` is a later,
  separate result on a later commit. Both stand, side by side.
- No cause is inferred from the annotation text, and no fix is proposed here.
- **`/desk` and `/scene` visual appearance remain explicitly UNVERIFIED**, pending owner review. This entry
  adds no visual claim of any kind.

## 9. T-41 diagnostics: the instrument fired, and it separated the sites (2026-12-12)

Test-only diagnostic change, commit `1cb17a5`. **No product code, no root-cause claim, no assertion condition
altered.** Recorded here because the result changes what is known about T-41.

### What was added, and why in this shape

The failure logs are still unreachable from this environment (`productionresultssa0.blob.core.windows.net`
answers `EOF`), and flake-hunt publishes `error.message[:300]`. **Measured:** the earlier failing message was
**62 characters** — far under the cap — so it was **not truncated**; the row genuinely rendered as just
`src/greeting.js`. The problem was never truncation, it was that 62 characters carried no evidence about
*which source* produced the "verified" badge.

So both counts assertions now compute a diagnostic **only after the regex has already failed**:
`counts=`, `verified-by=` (read from the product's own ledger `title`, which it sets only on the
ledger-derived badge), `sandbox-meta=`, `proposal-attr=`, `id=`, `row=`. Measured line lengths 137–142 chars.

### Run `48990246445` at `1cb17a5` — failure, and the diagnostic reported

**Attempt 2 of 5** failed at the **bridge** site, and published:

```
Error: the row states the runner's counts:
  counts=2 passed, 0 failed
  verified-by=PAGE-VERIFICATION
  badge=verified
  sandbox-meta=sandbox test · exit 0 · 2 passed, 0 fail
  proposal-attr=yes
  id=wsc-8b38ebb5837c
  row=src/greeting.jswsc-8b38ebb5837cverifiedVerifyPromoteInspect DiffApply to Workspacebase c69
```

### FACT: the assertion failed on a row that DID carry the counts

This is the decisive observation, and it is internal to the published evidence. The message is built **only
when the regex returned null**, yet the diagnostic's own regex — run on the same row, moments later — returned
`2 passed, 0 failed`. The pattern is identical in both places, so text present at the second read was present
at the first. Two conclusions follow directly and are **facts, not inference**:

1. **Neither explanation (1) nor (2) is what happened.** `verified-by=PAGE-VERIFICATION` rules out the
   ledger-derived badge, and `sandbox-meta=` is present, so the row was not missing its verification data.
2. **The failure is assertion-specific** — explanation (3) — and it is **not** a missing counts line.

### HYPOTHESIS (unproven)

The only mechanism I can account for is a **live-locator re-evaluation**: `bridgedCard` is a Playwright locator
scoped by `[data-candidate-id]`, and the row is rebuilt by `renderCandidates()` → `replaceChildren()`. The page
does this on its own SSE-driven refreshes. A read taken across a rebuild would see a **different, attached**
`<li>` without the counts yet.

**This is consistent with the evidence, not established by it.** The diagnostic does not record whether a
rebuild occurred between the two reads, so it cannot distinguish this from any other mechanism that makes one
read miss and the next hit.

### The other thing this run showed — and a discrepancy I will not smooth over

- **Attempt 5 failed on a DIFFERENT test**: `T-37 … console errors: Failed to load resource: … 503
  (Service Unavailable)`. Unrelated to T-41 and untouched here.
- **The Node job passed T-41** (`passingTest … verified=True passed=2 failed=0`); `t41-diagnostics` was absent,
  as designed — nothing fired on a green run.
- **Two summaries are truncated at ~300 chars and disagree with their own counts**: attempt 5 reports
  `2 failed` but lists one, and the flake table reports `2 flaky` but names one. Both artifacts are
  undownloadable from here, so the second failure is **unidentified**. Recorded as a gap, not explained.

### Standing

**T-41 remains OPEN. No product fix was made and none is justified by this evidence yet** — the next step needs
a diagnostic that captures **whether the row was rebuilt between the two reads** (for example the row's
`data-candidate-id` and a rebuild counter sampled at both reads), which is a further test-only change.
T-39 remains OPEN. `/desk` and `/scene` appearance remain **UNVERIFIED** pending owner review.

## 10. Run on the same-snapshot diagnostic: T-41 passed, T-38 failed (2026-12-12)

Additive. §9 and everything above stand. This entry records CI run **`48995471736`** on **`19b5642`**, the
commit that replaced the live-locator re-read with a single shared-evaluation snapshot (`takeRowSnapshot`).

**Overall: failure. 8 jobs, 1 failed.**

| Job | Result |
|---|---|
| Node.js test suite | **FAILED** |
| Flake hunt (run 1 of 5) | success |
| Flake hunt (run 2 of 5) | success |
| Flake hunt (run 3 of 5) | success |
| Flake hunt (run 4 of 5) | success |
| Flake hunt (run 5 of 5) | success |
| Windows native adapters (toast, autostart, daemon) | success |
| Flake table | success |

**All five flake-hunt attempts passed**, each reporting `82 test(s), 0 failed, 0 skipped`, and the table over
them reads `82 distinct test(s): 0 flaky, 0 always failing, 82 always passing`.

### The failure is T-38, and its cause is unknown

The Node.js job's real-browser verification failed on **T-38**, not T-41:

```
t38-values-workspace-trace.spec.mjs -> 0 passed, 1 FAILED
```

The annotation reads, quoted verbatim:

```
failures: [broken candidate caught and refused] locator.click: Target page, context or browser has been
closed Call log:  - waiting for locator('#ws-candidates li').first().locator('button').filter({ hasTe
```

The same annotation records `screenshots 0`, `trace results None kinds  chain None complete=None`,
`console 0 page 0 requests 0 reloadAborts 0`.

**T-38's cause is UNKNOWN.** No cause is inferred here. In particular, *no teardown explanation is claimed*:
the message says the page, context or browser had closed, and that is recorded as what the error says — not
as a diagnosis of why it closed or of which step closed it. T-38 was not investigated, and no code, test,
assertion or fixture was changed in this pass. **T-38 is a different test from T-41**; the two are recorded
separately and neither explains the other.

### T-41 passed, and its diagnostic stayed silent

```
t41-sandbox-test-and-evolution-bridge.spec.mjs -> 1 passed      (annotation level: notice)
t41 diagnostics fired: False
```

The snapshot diagnostic reports only when a counts regex fails, so silence on a green run is its designed
behaviour and is evidence of nothing else. **T-41 did not reproduce in this run.**

### T-41 remains OPEN

**Not reproducing is not resolution.** The new instrument has still never fired on a real failure — the only
run that exercised it, `48990246445`, used the superseded revision-1 live-locator read. T-41 stays **OPEN**
because no diagnostic has yet captured the DOM snapshot at the moment a counts assertion fails. **T-39 also
remains OPEN.**

No CI was rerun for this entry, and no code, test, assertion or product change was made. **`/desk` and
`/scene` visual appearance remain UNVERIFIED** pending the owner's review. No cutover, no merge, no old-UI
deletion, no DESK-2.

## 11. T-41: a state observed historically, and a reachability demonstrated later (recorded additively)

**This section separates three things that must not be merged:** what one historical failure actually recorded, what that record does *not* reveal, and what a later controlled test demonstrated. It does not identify a cause, and it does not resolve T-41.

**All line references are qualified by commit.** They are not interchangeable: the spec file differs across the commits cited here.

### 1. Historical observation — the rendered state, directly recorded

The failure behind T-41 is run **`49051974523`**, at spec commit **`057cde6`**. Measured directly: conclusion `failure`, one failed job — *Flake hunt (run 5 of 5)* — whose annotation at level `warning` reads:

> `attempt 5: failure - 82 test(s), 1 failed, 0 skipped ~ attempt 5 FAILED: T-41: the governance boundary refuses, a failing sandbox test blocks the apply, a passing one allows it, and the trace holds the chain => Error: the row must state the runner's counts: counts=none verified-by=FROM-LEDGER badge=verified sandbox-meta=none proposal-attr=no id=wsc-9aa104398862 chars=181`

**This is direct evidence of the rendered state at the moment the assertion failed:** badge text `verified`, title on the ledger branch (`verified-by=FROM-LEDGER`), and no counts line (`counts=none`). Those three facts were **observed**, in CI, on one specific occasion. They are not a construction and not an inference.

The diagnostic was produced by a single-evaluation snapshot helper so that the evidence describes the same DOM read the assertion judged; at `057cde6` that helper is `takeRowSnapshot` (`L120`–`L136`), consumed once at **L372** and judged at **L375**.

### 2. Historical cause and event order — not revealed

**The diagnostic records a state, not a sequence.** It carries no timestamp, no request-in-flight flag, no listing-refresh counter and no ordering record. From this single line it is **not possible to determine**:

- whether the page's own Verify response had already landed, was still pending, or had landed and been written somewhere the row did not render from;
- whether a candidate-listing refresh had run, and whether one had replaced or re-merged the candidate objects;
- what order the response, the SSE event, the refresh and the render actually occurred in.

**The historical test had no artificial test-route hold.** That absence must not be read as evidence either way: it says nothing about whether a *real* response could have been pending at that moment. Nothing in the record excludes a naturally pending response.

What can be said from source is narrower and worth stating precisely, because it bears on how the state can arise at all:

- A `workshop` SSE event triggers `refreshCandidateListing()` (`assets.js:10897` → `:10904`), which re-reads the ledger (`:6322`) and re-merges it (`:6323`).
- That merge **never synthesises a verification** — `verification: existing.verification ?? null` (`:6256`) — while it does carry the ledger flag, `verifiedFromListing: existing.verifiedFromListing === true || record.verified === true` (`:6259`).
- Therefore a listing refresh can put the ledger badge on the row **with no counts**, independently of whether this page's own response has arrived. The counts appear only when the response's continuation writes `current.verification = data` (`:6938`).
- At `057cde6` the test clicked Verify at **L359** and waited **only** for the badge text (**L360**). It had **no wait for the counts line** — that wait was added later (L-131) and first appears at `f1e4fda` — and **no request interception of any kind** (`VERIFY_ROUTE` first appears at `0cbe4ea`).

So the historical snapshot was taken at a point where the badge—not the counts—was the synchronisation. **A response still in flight is a live and consistent possibility.** It is not established: the record contains nothing that would confirm it, and this section does not assert it.

### 3. Controlled reproduction — reachability under a constructed ordering

The later test constructs the ordering deliberately, using only the real server and the existing fixture. The route block is untouched by the cleanup correction described below, so it carries identical line numbers in every commit cited:

- `page.route('**/api/workshop/verify-file', handler, { times: 1 })` — **L385** at `0cbe4ea`, `155ecf4`, `7940453`.
- The handler calls **`route.fetch()` first** — **L397** in all three. The real request reaches the real server: the parser and the real `node --test` runner execute, `verification.json` is written, the POST is answered, and the `workshop` SSE event is broadcast.
- `route.fetch()` resolves only once that response exists, so the ready signal at **L400** means **the server has already completed verification**.
- The handler then awaits a gate **before** `route.fulfill()` — **L401 → L403** — so browser delivery is held while the server has already answered.

Holding before `route.fetch()` would be broken on its own terms: the request would never reach the server, so there would be no record, no broadcast and no listing flag.

#### Run `49070408484` @ `0cbe4ea`

**Success, 8/8 jobs.** Flake table verbatim: `attempts collected: 5 (1, 2, 3, 4, 5) ~ 82 distinct test(s): 0 flaky, 0 always failing, 82 always passing`. All five hunts `82 test(s), 0 failed, 0 skipped` at level `notice`; the browser-verification annotation lists `t41-sandbox-test-and-evolution-bridge.spec.mjs -> 1 passed`.

With the response provably produced and provably undelivered, the test asserted against the **live page**, at that commit's line numbers:

| Assertion | Line at `0cbe4ea` | Result |
|---|---|---|
| badge text is `verified` | **L435** | passed |
| badge `title` matches `/candidate ledger/` | **L437** | passed |
| `countsLine` `toHaveCount(0)` | **L440** | passed |

The **title** is the discriminator, not the text: `assets.js:6416` writes it **only** on the `fromListing` branch (`:6413`). The counts text renders only when `candidate.verification` is non-null (`:6561`), emitted at exactly one place (`:6565`). The `assets.js` blob is identical at `057cde6`, `0cbe4ea`, `155ecf4` and `7940453`, so these renderer references are stable across every commit cited here.

**After release**, the response was fulfilled and the walk resumed: the counts line appeared (the wait added in L-131, **L496** at `0cbe4ea`), and the snapshot was re-read with both numeric guards unchanged — `>= 2` (**L513**) and `=== 0` (**L514**).

**This demonstrates reachability under a constructed ordering.** It does not reproduce the historical run's ordering, and it does not show that the historical run occurred in the order constructed here.

### 4. The cleanup correction, and which commit carries it

**The spec at `0cbe4ea` and at `155ecf4` are not the same file:** blob `f3db7c8` versus `2a9988a` — **20 insertions, 8 deletions**, all inside the settle/cleanup block.

At **`0cbe4ea`**, `handlerIsSettled` is declared **inside** the `finally` (**L463**), and the settle assertion sits **inside that same `finally`** at **L471**, immediately before the closing brace at **L472**. There it can throw a second error while a body error is already unwinding and thereby **replace the original failure**. The bounded wait also used `page.waitForTimeout(50)`, which requires a usable page.

At **`155ecf4`** — identically at **`7940453`**, same blob `2a9988a` — the declaration was hoisted outside the inner `try` (**L413**), the wait became a timer-based `sleep(50)`, and the assertion moved to **L484**, after the inner `try/finally`, which closes at **L478**. It runs on the normal path and is skipped when the body already holds an error. The cleanup verb **records** the settle rather than asserting it.

#### Run `49080571758` @ `155ecf4`

**Success, 8/8 jobs.** Flake table verbatim: `attempts collected: 5 (1, 2, 3, 4, 5) ~ 82 distinct test(s): 0 flaky, 0 always failing, 82 always passing`. All five hunts `82 test(s), 0 failed, 0 skipped`; `t41-…spec.mjs -> 1 passed`.

Held-state assertions sit at **L438** (badge), **L440** (title), **L443** (counts) — shifted +3 by the hoisted declaration. Post-release counts wait **L508**; numeric guards **L525**, **L526**.

**This run establishes only** that the corrected cleanup does not break the held-response block, and that T-41 passes in all six suite executions. It does **not** re-observe the held state independently.

### 5. What is proven, and what is not

| | Status |
|---|---|
| The rendered state (`verified`, ledger-derived title, no counts) occurred **historically**, in `49051974523` | **Observed** — directly recorded by the run's own diagnostic |
| The state is **reachable** under a constructed ordering — real response produced, browser delivery withheld | **Demonstrated** — runs `49070408484`, `49080571758` |
| The **event order** that produced the historical snapshot | **Unknown** — no artifact preserves it |
| Whether the real response was pending, delivered, or written to a stale object at that moment | **Unknown** — the diagnostic cannot distinguish these |
| A **root cause** | **Not established** |
| The historical failure being **fixed** | **Not claimed** — a green run cannot close a defect whose occurrence was never reconstructed |

The later test **does not distinguish between the orders** that would each produce this state. A pending response and a listing refresh that re-merged the record before delivery present identically at the assertion: same badge, same ledger title, same absent counts. Both orders are compatible with the historical record; neither is established as its cause.

### 6. What is still missing

The evidence for the constructed reproduction is the **passing assertions themselves**. No screenshot or DOM dump was captured during the held window, and the four screenshots sit at different lines per commit:

- At **`0cbe4ea`**: **L311, L349, L541, L597**; held window **L401 → L461**.
- At **`155ecf4`** / **`7940453`**: **L311, L349, L553, L609**; held window **L401 → L470**.

All four fall outside the held window in both revisions. The `run.ordering` record lives in `reports/t41-sandbox-test-and-evolution-bridge.json`, which **is not uploaded as an artifact**. For the historical failure, no artifact exists at all: the diagnostic line is the entire record.

### 7. A note on the run timestamps

Every run cited carries **GitHub's raw `created_at`, unmodified**: `49051974523` → `2026-12-13T01:36:21Z`; `49070408484` → `2026-12-13T05:11:58Z`; `49080571758` → `2026-12-13T07:12:19Z`. **All three are future-dated relative to this record's date of 2026-12-11 UTC.** The discrepancy is **unreconciled**: no explanation is offered and none is inferred. These values identify *which* runs are meant; they are not used to establish ordering and are not evidence about the tests. Nothing in this section depends on them.

### 8. Standing

**T-41 remains OPEN** — the rendered state was observed historically, but the ordering that produced it was not, and the later test demonstrates reachability only. **T-39 remains OPEN.** `/desk` remains **provisional and non-default**; **`/desk` and `/scene` visual appearance remain UNVERIFIED** pending owner review. No cutover, no merge, no old-UI deletion, and no DESK-2.
