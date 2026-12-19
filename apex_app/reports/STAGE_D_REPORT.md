# STAGE D REPORT — DETERMINISTIC LANGUAGE LAYER (no model)

**Branch** `arena/c4691a2f-a-p-e-x` · **Base** `fb09e73f2d875fe8697d731c9b9845dd054a0465` (main)
**First Stage D commit** `dc0c427` — the corpus, written before any matcher code existed
**Schema** `apex.intent/1` (parse) · `apex.reply/1` (reply)
**Model calls** 0 · **Embeddings** 0 · **Network calls** 0 during parse

---

## WAIVER — RECORDED VERBATIM, AS INSTRUCTED

> "Stage D proceeds on owner instruction; the visual re-pass (item 5 bloom, phone layout ruling, scene feel) has not happened. Those three items stay OPEN in CONFORMANCE.md and in every report's UNVERIFIED list. The default-route cutover and any merge to main remain gated on a human visual pass — that gate is NOT waived."

**Consequence, stated plainly:** nothing in this report authorises a default-route cutover, a release, or a merge to
`main`. The three items below remain **OPEN** and appear in §UNVERIFIED.

---

## THE HEADLINE NUMBERS

| Measurement | Result | Test id |
|---|---|---|
| **Dev corpus pass rate** (correct capability **and** correct slots) | **40/40 — 100.0%** | `D2-dev` |
| **Heldout corpus pass rate** — **same-author, optimistic** | **60/61 — 98.4%** | `D2-heldout` |
| **Wrong state-changing guesses proposed or executed** | **0 — HARD GATE MET** | `D3-hard`, `D3-hard-scan` |
| **Clarification precision** (corpus near-misses that clarify) | **100%** | `D3-clar-precision` |
| **p95 parse latency** (505 parses, 110 distinct lines) | **1.57 ms** (p50 0.59, p99 1.72, max 2.43) | `D2-latency` |
| **Tier 0 floor** (no route the exact grammar already had was lost) | **no regressions** | `D2-floor` |
| **Corpus unchanged since D0** | **both hashes match `HASHES.txt`** | `D0-hash` |
| **Local suite** | **4817 tests / 4815 pass / 0 fail / 2 skipped** | — |
| **Scene gates** | **155/155** — zero regression | — |
| **Batch F spawn gate** | **pass** — no new `src/` file imports `node:child_process` | — |
| **CI run `48551085417` @ `80cfc7d`** | **8/8 jobs success** | — |

**"Same-author, optimistic" is load-bearing, not a courtesy.** The dev set was written first and the heldout set
second, by the same author, in the same session. 98.4% measures *internal consistency*, not generalization to a
different person's phrasing. It is not evidence that APEX understands a stranger. The one phrase it misses is
explained in §D3 and is a deliberate refusal, not a parsing failure.

---

## D0 — THE CORPUS, FROZEN BEFORE THE CODE

Committed as **`dc0c427`**, the first Stage D commit in the branch history, before `registry.js` or `intent.js`
existed. The ordering is verifiable from `git log`.

| File | Phrases | State-changing | Null/query | sha256 |
|---|---|---|---|---|
| `tests/corpus/dev.json` | 40 | 15 | 4 | `17489c65…50fdff` |
| `tests/corpus/heldout.json` | 61 | 18 | 13 | `a6f14768…ad18967` |

Coverage: typos (`sens host`, `verify the workshopp`, `lockdwn`), synonyms (`refresh telemetry`), slot forms
(`in 20 minutes`, `tomorrow 3pm`, `at 3pm`, paths, playbook ids), pronoun follow-ups (`do that again`,
`undo that`), state-changing near-misses (`lockdown maybe`, `should i lockdown`), and nonsense (`xyzzy`,
`asdfgh qwerty`).

**`D0-hash` makes one-byte drift fail the *whole stage*.** Not one phrase — the stage. That is the only way the
number above can be trusted. `D0-shape` additionally proves no heldout phrase appears verbatim in dev, so the
sets measure different things.

---

## D1 — ONE REGISTRY, FEEDING EVERYTHING

`src/language/registry.js` — **19 capabilities**, `validateRegistry()` returns `[]`.

| Risk class | Capabilities |
|---|---|
| **read** (10) | `perception.sense_host`, `doctor`, `briefing.read`, `git.status_detailed`, `system.inspect_ports`, `system.inspect_processes`, `agenda.read`, `standing-orders.read`, `playbook.read`, `council.deliberate` |
| **reversible** (6) | `briefing.acknowledge`, `workshop.verify`, `watchpoint.evaluate`, `agenda.create`, `git.checkpoint_create`, `playbook.launch` |
| **irreversible** (1) | `safety.lockdown` |
| **needs-model** (1) | `model.required` (`needsModel: true`) |

Each entry carries `phrases`, `synonyms`, `slots`, `examples`, `risk`, `evidence`. The same record feeds the
matcher, the clarification menu, and the reply's evidence link — so a capability cannot exist in one and be
missing from another.

**`apex.intent/1` output**, exactly as specified:
`{utterance, normalized, intent, capabilityId, slots, confidence, tier, candidates[], needsClarification}` — plus
`reason`, `proposed`, `stateChanging`, `clarificationShape`, `resolvedFrom` where they apply.

---

## D2 — NORMALISATION, FUZZ, SLOTS, STATE

**Tier 0 is a floor, and it is now a floor with a safety gate on it.** `understand()` consults the shipped exact
grammar (`routeLine` from `src/cognition/command-router.js`) first, and every phrase the old grammar routed still
routes at tier 0 (`D2-floor`). A state-changing route, however, must clear the same gate as a fuzzy one.

**Slots** — paths, times, durations, artifact ids, playbook ids, titles, labels, questions. The clock is injected
(`{now}`), so `tomorrow 3pm` is asserted against a fixed instant rather than the hour the suite happened to run.

**Conversation state** — `createConversationState`, 10-minute TTL, `now` accepted as epoch ms *or* a `Date`.
`do that again` → the last operation (`D2-repeat`); `undo that` → its **rollback**, not the operation itself
(`D2-undo`); an operation with no rollback says so (`D2-undo-none`); an expired reference is refused with its
reason (`D2-expiry`); no state at all is a question, not a crash (`D2-nostate`).

---

## D3 — THE RULE: A STATE-CHANGING INTENT IS NEVER GUESSED

**Hard gate: 32 state-changing capabilities were proposed across both corpora. Zero were wrong.**

Three bars, and the utterance must clear **all** of them before a state-changing intent is proposed:

1. confidence ≥ `CONFIDENCE_ACTION` (0.82);
2. **not hedged and not posed as a question** — `D3-hedge`;
3. for an **irreversible** capability, an **exact phrase** — not merely a high score — `D3-typo`, `D3-exact`.

`understand('lockdown')` still executes (`D3-exact`). `maybe lockdown`, `lockdown?`, `should i lockdown`,
`lockdwn`, `lockdowm` all refuse or clarify. A layer that refuses everything would be safe and useless, so both
halves are tested.

**Clarification is shaped by what is actually there.** Where 2–3 capabilities are plausible, APEX asks a numbered
question (`clarificationShape: 'choose'`). Where exactly **one** is plausible — `lockdwn` is one deletion from
`lockdown` and nothing else is within half its score — it asks a **yes/no confirmation** (`'confirm'`) rather than
padding the menu with a reading the owner plainly did not mean. Where nothing is close, it says so (`'none'`).

### The one heldout miss — a charter conflict, resolved in the charter's favour

`engae lockdown` is expected by the frozen corpus to **execute** an irreversible lockdown.

The charter says, in terms: *"typo-adjacent state-changing phrases must clarify"* and *"state-changing intent is
NEVER proposed or executed on a guess."* A one-deletion typo on the single irreversible act in the system is
exactly that case.

**The charter is the binding contract; the corpus is a fixture.** So the code refuses, **the corpus was not
edited** — editing it would have been the tuning that D0's hash gate exists to prevent — and `D2-heldout` asserts
that the single failure is this phrase, for this reason, with `gotCapability === null`. The disagreement is named
in the report and in the test rather than quietly passed.

---

## D4 — THE REPLY SURFACE

`src/language/replies.js`. **13 reply types, every one with 3+ distinct templates** (`D4-variants`,
`D4-variants-distinct`) — including the type that had *none* until the sweep test found it.

**Wit is banned structurally, not by policy.** Serious contexts are `alert`, `approval`, `error`, `degraded`,
`lockdown`. Wit templates live in a **separate table** that the generator never draws from when the context is
serious, so the ban cannot be forgotten at a call site. `D4-wit-ban` sweeps every serious type × 60 seeds and
finds zero wit templates drawn; `D4-wit-allowed` proves wit *is* reachable where it is permitted, so the ban is
doing work rather than passing trivially. `D4-wit-ban-lockdown-capability` covers the second rule: `contextOf`
marks a reply serious when the *capability* is `safety.lockdown`, not only when the reply type is.

**Seeded, never random.** `seededIndex` (FNV-1a) means the same input always draws the same variant — a
screenshot is reproducible and a failure fails the same way twice (`D4-seeded`, `D4-integration-deterministic`).

**Evidence on every factual reply** (`D4-evidence`, `D4-evidence-registry`), taken from the registry's own
`evidence` route. A capability that declares none gets none — `D4-evidence-none` proves the needs-model reply does
not invent a link to look authoritative.

**APEX never fakes intelligence.** A model-needing request says what APEX can do now (sense, read, brief, run
playbooks) and that this one needs the **Gateway** (`D4-needs-model`), and never implies the work happened
(`D4-needs-model-honest`). `needs-model` carries **`capabilityId: null`** — the absence of a capability is not a
capability (`D4-needs-model-no-id`).

**It also never reports work that has not happened.** A parsed reminder is `action-proposed` — *"Ready to run Add
a commitment. Say go."* — never *"Done"* (`D4-proposed`). A typed lockdown is `lockdown-proposed` — *"That will
latch lockdown… Say go."* — never *"engaged"* (`D4-lockdown-proposed`). `ACTION_DONE` remains available for a
caller that really ran something (`D4-done-reserved`), because "never claim work" must not decay into "never
confirm work".

---

## ATTENTION RAIL — GAP REMAINS OPEN

**The attention rail does not exist, and Stage D did not build it.** The charter offered D's reply surface as a
possible home; it is not, and here is why.

There is no attention rail anywhere in the tree. The two elements that carry the word "rail" are
`<aside class="rail left">` and `<aside class="rail right">` in `src/ui/assets.js` — **layout containers** for
Missions and Sentinel/approvals. They are not an attention surface and were not one before this stage. The
`attention` fields that exist (`work-actions.js`, `world-actions.js`, `diagnostics.js`) are **per-domain
counts inside their own projections**, not a cross-domain queue. The governor's budget is a *rate limiter* — it
decides what may be pushed, not what deserves the owner's notice.

**Why another stage owns it.** A rail is a *ranking* of competing attention claims across goals, alerts,
approvals and degraded surfaces, with a display budget and a decay rule. Every input that ranking needs — the
mission graph, standing orders, the watchpoint fires, the approval queue — is produced by stages after D. Building
it here would mean inventing a queue with no trustworthy producers behind it, which is the "badge reading not
running from a constant" failure this project has already recorded once.

**GAP OPEN, unowned, and recorded as such.** Delivering it in D would have meant faking the one thing it exists to
make honest.

---

## UNVERIFIED

| # | Item | State | Why it cannot be closed here |
|---|---|---|---|
| **UNV-1** | **A-REV item 5 — Core glow/bloom and ring z-depth** | **OPEN** — unchanged by Stage D | Needs a human visual judgement. No browser (`resolveBrowser()` → `executable: null`) and CI screenshots have never been opened. |
| **UNV-2** | **The phone layout ruling** | **OPEN** — unchanged by Stage D | Needs a reviewer's ruling. No verdict is recorded anywhere in this repository. |
| **UNV-3** | **The overall scene feel** | **OPEN** — unchanged by Stage D | Same as UNV-1: a matter of looking, not of asserting. |
| **UNV-4** | **Attention rail** | **GAP OPEN** — not built | See §ATTENTION RAIL. No trustworthy producers exist yet. |
| **UNV-5** | **Heldout independence** | **"same-author, optimistic"** | Written by the same author in the same session. 98.4% is consistency, not generalization. |
| **UNV-6** | **`T-40`** | **OPEN** — unresolved, unreproduced | Carried forward from C0/L-123. Not closed by non-recurrence (L-117). |
| **UNV-7** | **`engae lockdown`** | **Deliberate charter conflict** | Corpus expects execution; charter forbids it. Charter wins; corpus not edited. |

**No default-route cutover. No release. No merge to main.** All three remain gated on a human visual pass, and
that gate is **not** waived.

---

## DEFECTS FOUND BY WRITING THE TESTS

Nine, all caught by tests rather than review. Full detail in **L-125**; three are worth naming here.

**A hedged irreversible act executed.** `understand()` consulted Tier 0 first and trusted it unconditionally. The
exact grammar is prefix-based, so `lockdown maybe` and `lockdown?` both routed as `safety.lockdown` and **ran**.
The single most consequential act in the system, fired by a sentence whose second word was "maybe". Tier 0 is a
floor on reach, not an exemption from the safety rule.

**The question mark was deleted before it was tested for.** `isQuestionAbout` checked `normalize(u).endsWith('?')`
— but `normalize` strips `?`. A tautology that never fired, guarding the same act.

**A reminder with nothing in it.** `agenda.create` declares `title` before `time`, and `title` consumes the
remainder, so `remind me to review the deploy at 3pm` produced **no time slot at all**. The owner would have set a
reminder that never reminded.

Also: paths lowercased and truncated (`apex_app/src/…` → `app/src/…` via `indexOf` inside `apex_app`); two
incompatible `now` contracts in one module that made conversation state **never expire**; `"xyzzy"` answered
confidently; `model.required` presented as a runnable command; a reply type referenced but never defined; and a
false *"Done: Add a commitment."* for a reminder nothing had created.

**Provenance.** Every number above was produced on this branch. Test ids were read out of the test files with
`grep` before being written into this report — 20 ids in `stage-d-acceptance.test.js`, 22 in
`stage-d-replies.test.js`, all 42 verified present.

---

## CI — CONFIRMED

**Run `48551085417` @ `80cfc7d`, branch `arena/c4691a2f-a-p-e-x`: 8/8 jobs success.**

| Job | Result |
|---|---|
| Node.js test suite | ✅ success — full suite, source/gate check, and real-browser verification (system Edge/Chromium, headless) |
| Windows native adapters (toast, autostart, daemon) | ✅ success |
| Flake hunt · run 1 of 5 | ✅ success |
| Flake hunt · run 2 of 5 | ✅ success |
| Flake hunt · run 3 of 5 | ✅ success |
| Flake hunt · run 4 of 5 | ✅ success |
| Flake hunt · run 5 of 5 | ✅ success |
| Flake table | ✅ success |

**No flakes.** Five independent full-suite runs on the same commit, all green, so none of the 42 new tests is
intermittent — which matters here because `D2-latency` is a timing assertion and `D4-seeded` depends on
determinism. Job-level conclusions were read from `gh api …/jobs`, not from the run's top-level `conclusion`,
because `continue-on-error: true` can mask a failure there.

**Which commit the green applies to.** `80cfc7d` is the commit carrying all Stage D code, tests and the ledger.
It is the commit the run above verified. Its successor `fbb394c` — the CI section you are reading — changes only
this Markdown file, and the workflow triggers on `pull_request` to `main` rather than on every branch push, so a
documentation-only commit produces no new run. The verification therefore covers **everything that executes**;
nothing in `fbb394c` can affect a test.

The previous run on this branch (`48495249406` @ `4f44445`) was also 8/8; Stage D added no regression to it.

**One reading caution, learned the hard way on this project.** Run `48487730800` reports a top-level
`conclusion: success` in the API despite having had a **failing `windows-native` job**, because that job carries
`continue-on-error: true`. Every job conclusion quoted above was read from `gh api …/actions/jobs`, never from the
run summary. That is why the table above lists jobs rather than one aggregate tick.

---

## MANDATORY STOP

Stage D is delivered. **Stage E waits for an explicit go.**
