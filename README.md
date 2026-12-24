# APEX — Adaptive Personal Executive eXocortex

APEX is the intended **whole cognitive and executive system**, not a new name for
one model or the neural engine. Historical STARK names and milestone IDs are
preserved for provenance.

## What runs today

- C++17 neural research under `stark/`: adaptive-threshold cells, synapses, sparse
  networks, plasticity, learning and contextual-memory experiments, with CMake/CTest
  regression tests in that tree.
- Preserved Phase-1 hardware/measurement programs and append-only experimental record
  files, kept as historical evidence.
- The runnable **APEX Local Alpha** application in [`apex_app/`](apex_app/README.md):
  a Node.js CLI with a Cognitive Controller, personal memory, an explicit knowledge
  store, independent verification, audit records, crash recovery, and a bounded task
  planner. It can also state, from the records alone and with no model, what it currently
  holds as belief and what contradicts what: `apex world` is a **read-only projection**
  of the memory and knowledge stores, not the persistent World Model. The World Model is a
  separate append-only store (`world-model.jsonl`) of entities, facts, relationships, events,
  and evidence the user records; neither projection nor model output can write it. A deterministic
  cognition layer reads those records, labels claims and contradictions, classifies uncertainty,
  asks a clarifying question before any model call, and validates any structured model response
  against the evidence it was actually given; it adds no model, no store, and no authorization.
  Adaptive planning sits on top of the same records: `apex plan candidates <goal-id>` generates the
  approaches a recorded goal supports, gates and compares them under a disclosed rule with no score or
  probability, and prints them as drafts - every step names an action the registry already holds, and
  recording or approving one is a separate user act. `apex plan outcome <plan-id>` then answers seven
  separate questions about what a run established and what it left open, citing the audit operation
  behind each, and `apex plan assess <plan-id>` records that derived verdict without changing the plan's
  bytes, approval, or any goal's status. One recorded, user-approved adaptation can move which candidate
  leads that comparison, and the answer states the decision the same rule would have taken without it,
  with the rule, version and evidence named; retiring the adaptation restores the unadapted decision.
  A completed evaluation of a prediction the user recorded can also become such an adaptation, but only
  after the user inspects and approves a bounded candidate derived from it; the decision then says
  whether the evidence behind the ordering was feedback-derived, prediction-derived, both, or rejected.
  `apex prediction longitudinal` describes repeated, alternating or directional recorded outcomes for one
  capability with a closed vocabulary and no causal claim; a directional pattern may become a candidate,
  but only the user's approval lets it reach the same disclosed comparison. `apex adaptation effectiveness`
  traces each approved rule through the comparisons it actually changed to the plans that ran, what their
  execution and verification recorded, and the assessments that followed, then classifies what the records
  show - separating approval from application, application from success, and success from cause. It never
  estimates an unexecuted baseline, claims a cause, changes a rule, retires an adaptation, or runs anything.
  Execution success is never reported as real-world success, and none of this grants permission.
  `apex health` composes one read-only view from the reads every subsystem already exposes, so a
  damaged store, a blocked task, a damaged checkpoint, or an unreadable area is stated rather than
  hidden; a fresh install is healthy because an uncreated store is a valid absence, a configured
  but unprobed model is advisory, and a successful process start is never reported as proof that
  everything is well. Batch T-14 then drove the assembled application through restart, dependency, document,
  external-observation, interruption, sustained-failure, and adversarial workflows, repaired the
  one integration defect they exposed, and measured documents and evidence at 100, 1,000 and 5,000
  records with no model. Batch T-15 then evaluated the assembled application as a user would: 26
  synthetic end-to-end scenarios across seven areas, four of them blind, with separate correctness,
  completeness, safety, continuity and UX dimensions and no composite score. It repaired six defects
  the evaluation and the CLI walkthrough exposed, reduced the situational read cost behind document
  ingest, and reconciled every capability claim to one of seven explicit labels. No inference was
  configured or run, and nothing was exercised against a real external system or real user data.
  It answers
  deterministic requests with no model and sends
  everything else to a local model backend **you** configure; without one it still answers from its
  stored records when they support a conclusion - a cited, bounded, deterministic reading, not generated
  prose - and otherwise reports `model_unavailable`. A task that belongs to a plan now brings that plan's
  recorded outcomes and status up to date when it is run, resumed, or retried, so the executive loop closes
  without a manual reconcile. Its model-path tests use local stand-in
  servers, and the only real-model observations are the dated ones recorded in its README
  (the most recent bounded local run is dated 2026-10-31).

**APEX Local Alpha is a vertical slice, not the whole system.** It has a persistent World
Model, but there is still no general-purpose planner, no persistent learning, no voice, and no
hosted or multi-user interface - only the loopback-only page it documents for this machine - and
no implemented neural–cognitive bridge. `stark/` remains separate experimental research;
`apex_app/` does not import it. Do not read a passing test suite or a milestone number
as evidence that the broader APEX vision is complete.

The historical `record_inspector` binary and the Python validation harness named in older
revisions were developed on research branches and are not present in this checkout. No command
below asks you to install, download, or build them.

**Security and integrity posture.** `apex_app/` states in writing what its credential masking covers,
what it deliberately does not cover, what a damaged store does, and what its lock protocols refuse to
promise:
[Batch AF: what stops a credential, what survives damage, and what none of it claims](apex_app/README.md#batch-af-what-stops-a-credential-what-survives-damage-and-what-none-of-it-claims).
Two statements from that section hold everywhere in this repository: the masking is a pattern heuristic
over what APEX **persists and prints**, so it does not protect the request that leaves for a model
endpoint you configured, and no passing test suite is evidence that anything is secure or that an action
ran exactly once. Model output remains untrusted input, and it is never authorization. Historical
`operations.jsonl` lines are never rewritten: read them as holding what was typed, and treat their
repair as an operator decision made outside the application.

The recorded states remain **G7 FAIL / M0 FAIL (NOT ACCEPTED) / M1 LOCKED**.
`stark/reports/M0_FINAL_REPORT_v2.4.md` §Q7 explicitly forbids starting M1 before
M0 acceptance. A development exception needs an explicit owner decision; a passing
build does not unlock it. This repository's records are not being rewritten.

## Cognitive and executive architecture

[`apex_app/ARCHITECTURE.md`](apex_app/ARCHITECTURE.md) is the consolidated map of the implemented
cognitive runtime, the executive system, the evidence stores, and the authority boundary. It states
which guarantees are enforced by code, which are established by tests, and which remain descriptive
or unimplemented. The short version:

- request interpretation, retrieval, claims, contradiction handling, deliberation, grounded response
  construction, and model-output validation are deterministic and read-only;
- model output is a typed proposal, never approval;
- the action registry is the only authorization owner; every task step is authorized again when it
  runs;
- the independent verifier, not the executor, decides whether a result is verified;
- audit finalization is a separate, fallible step, and a failed append cannot become a success;
- missing records are unknown, not success; an uncertain effect is never replayed;
- diagnostics and executive handoffs record observations and always say `authorizes: false`.

## Build and test (CMake >= 3.15, C++17)

```sh
cmake -S stark -B /tmp/apex-build -DCMAKE_BUILD_TYPE=Release
cmake --build /tmp/apex-build --config Release --parallel 2
(cd /tmp/apex-build && ctest -C Release --output-on-failure)
```

Windows users should choose a native build path instead of `/tmp`. The generated
binaries may be under `Release/` for multi-configuration generators. GNU runtime
link flags are no longer passed to MSVC. Windows validation is **not claimed**
until actually executed.

Research drivers and production CLIs are explicit targets in `stark/CMakeLists.txt`
(for example `profiler_cli` and `run_baseline`). The historical
`STARK_BUILD_RESEARCH_DRIVERS` / `STARK_BUILD_DIAGNOSTICS` option flags are not present in
this checkout's CMake configuration, so no command here relies on them. Building a research
program does not execute it.

## Developer checks in this checkout

`apex_app/` is validated with its built-in test runner (Node.js 22 or later, no install step):

```sh
cd apex_app
npm test
npm run test:syntax   # node --check on every .js/.mjs + a parse of the served UI client
```

The C++ research tree is validated with CMake/CTest using the commands above. The Python
validation harness described in historical tooling commits is not present in this checkout,
so no command here invokes it. The governing spec is
[`docs/APEX_MASTER_BUILD_SPEC.md`](docs/APEX_MASTER_BUILD_SPEC.md); live status is in
[`docs/STATUS.md`](docs/STATUS.md). The pre-spec vision archive (old PDFs, progress docs,
workflow notes) is under [`docs/archive/`](docs/archive/README.md) — superseded, vision only.

### Owner-laptop verification (M0 exit, spec Section 10)

```sh
cd apex_desktop
npm install   # Electron dev dependency, once
npm run verify:laptop
```

An isolated run (temporary data dir, `APEX_DATA_ISOLATED=1`,
`APEX_EXPERIENCE_CAPTURE=off`, kernel-picked free loopback port; no API keys, no real
data) that prints environment info, runs the desktop unit tests, launches the real
Electron shell against a real local APEX server through the smoke harnesses, snapshots
the offline UI server, checks the ECP lockdown latch, and tries an optional local
Ollama probe. Every row is reported PASS / FAIL / NOT RUN — interactive surfaces that
need a human session (tray click, global hotkey, overlay toggle, close-to-tray, clean
quit) are marked NOT RUN with the reason, never silently skipped. On Windows the
Notepad UI Automation proof is attempted for real (PASS only on a verified
readback); the M1 20-question model eval row runs the local-model harness
whenever Ollama answers and is NOT RUN with the reason otherwise. Results and
screenshots land in `reports/laptop/<date>-<sha>/result.json`. Exit code is 1 only
when a row FAILs.

## Historical record tooling

The `record_inspector` binary and its storage-safety document named in older revisions are not
built or present on `main`. Historical record files remain preserved under `stark/` and `work/`;
they are evidence, not input to a current benchmark. Record writing in the research tree refuses
duplicate or path-like IDs (see the target's own source and tests), but this README does not ask
you to run it.

## Running the assistant

```sh
cd apex_app
node bin/apex.js help
node bin/apex.js status
node bin/apex.js health
```

There is no dependency install and nothing is downloaded. Without a model endpoint the
application answers deterministic requests and reports `model_unavailable` for model-shaped
requests; it does not fabricate an answer. Commands, data location, and the optional endpoint you
configure are documented in the [application README](apex_app/README.md).

## Historical evidence

`stark/design/`, `stark/reports/`, `stark/fixtures/` and `work/` contain frozen
protocols, historical outputs and acceptance records. Do not overwrite or clean
them. On 2026-12-21 the owner approved untracking generated files: the dependency
tree (`apex_app/node_modules/`), generated build trees (`stark/build*`), compiled
binaries, scratch run output (`build/`, `p63*`), root diagnostic text files and
duplicate chat attachments under `.opencode/omnirush/inbox/`. Those files remain
in earlier commits and Git history. See
[`reports/REPO_CLEANUP_2026-12-21.md`](reports/REPO_CLEANUP_2026-12-21.md).
Install dependencies with `npm ci` in `apex_app/`. Never use this repository as
the data directory for a future personal assistant without a separately reviewed
storage design.

C++ build details: `stark/CMakeLists.txt` and `stark/CTestTestfile.cmake`.
Implemented application capabilities, tests, and limitations:
[`apex_app/README.md`](apex_app/README.md).
Consolidated architecture and authority boundary:
[`apex_app/ARCHITECTURE.md`](apex_app/ARCHITECTURE.md).

## Next recommended milestone

Batch AP implemented the bounded form of the application roadmap's stage-6 recommendation: one recorded,
eligible, user-approved adaptation changes exactly one later, disclosed decision - which candidate leads a
comparison of approaches that already passed every gate - reversibly and with an audit record, and no
component gained authority ([details](apex_app/README.md#batch-ap-one-disclosed-reversible-decision-from-recorded-evidence-as-implemented)).
Batch AP-02 then extended that same one decision to a completed evaluation of a prediction the user
recorded: the evaluation can become a bounded, typed candidate, the user must inspect and approve it
through the existing decision record, and only then can it re-order the same comparison, with the decision
naming whether the evidence was feedback- or prediction-derived
([details](apex_app/README.md#batch-ap-02-one-evaluated-prediction-one-approved-candidate-one-disclosed-influence-as-implemented);
tests: `tests/prediction-adaptation-learning.test.js`, 21 cases). Batch AP-03 then described repeated
recorded outcomes rather than single ones: a closed eight-kind pattern analysis over one capability's
bounded history, kept separate from calibration and from approval, from which a directional pattern may
become an unapproved candidate citing its observations
([details](apex_app/README.md#batch-ap-03-repeated-recorded-outcomes-described-and-never-assumed-as-implemented);
tests: `tests/longitudinal-outcome-analysis.test.js`, 29 cases). Batch AP-04 then made the lifecycle
auditable end to end: a read-only trace from an approved rule through the decision it influenced, the
plan recorded from that decision, its execution and verification, and the outcome evidence recorded
afterwards, classified into a closed vocabulary that keeps approval, application, execution, assessment
and cause apart and never manufactures an unexecuted baseline
([details](apex_app/README.md#batch-ap-04-adaptation-effectiveness-and-outcome-verification-as-implemented);
tests: `tests/adaptation-effectiveness.test.js`, 20 cases). Batch AP-05 then made the lifecycle
governable rather than only readable: a user-origin review can be opened against the exact evidence
the report held at that moment, inspected and reconciled later so every added, withdrawn, superseded,
stale, conflicting, missing or unreadable item is named, and decided with `keep_active`, `dismiss` or
`retire` - where `retire` reuses the existing `adaptation.retire` authority, a changed digest is a
difference rather than a verdict, and neither the read nor a model can approve, change a rule,
increase influence, or execute anything
([details](apex_app/README.md#batch-ap-05-adaptation-governance-evidence-reconciliation-and-controlled-lifecycle-decisions-as-implemented);
tests: `tests/adaptation-governance.test.js`, 41 cases). It needs no model and no new store.
Batch AP-06 then made the evidence those reports assemble provable rather than assumed: every report
that reads several append-only stores now certifies that no contributing file moved while it read,
names what it found in one closed ten-state vocabulary, and refuses a combination of records that did
not exist at one instant instead of reporting it; `evidence.integrity` exposes the cross-store check,
the effectiveness read now discloses when its 20-rule window clipped a stored rule, and a consistent
window is documented as a proof of quiescence rather than a transaction
([details](apex_app/README.md#batch-ap-06-evidence-fabric-scalability-and-cross-store-integrity-as-implemented);
tests: `tests/evidence-fabric.test.js`, 51 cases). It needs no model and adds no store.
Batch AP-07 then made the consistency consumer-wide and the window content-based: every consumer that
combines several stores into one answer - cognitive retrieval, world-state construction, the
prediction longitudinal read, plan candidate and outcome reads, goal assessment, and the existing
effectiveness and governance reports - now reads its contributing stores inside one content-certified
window and reports the outcome through one nine-state read contract, or states why it could not; the
window's identity now carries a SHA-256 of each file's bytes, so a same-size, same-mtime rewrite is a
detected change; a longitudinal pattern is withheld when its read was truncated or moved; and an
assessment whose evidence moved is refused as an execution failure rather than recorded
([details](apex_app/README.md#batch-ap-07-evidence-snapshot-integrity-and-consumer-wide-consistency-as-implemented);
tests: `tests/evidence-read-contract.test.js` and `tests/ap07-consistency.test.js`, 45 cases). It needs
no model, adds no store, and no verdict authorizes an action. This does not make every read in APEX
windowed: health reads and single-store lists remain atomic per store, and a window is still a proof
of quiescence, not a transaction.
Batch AP-08 then made a response say how far it may be trusted: every request now reports a fourteen-stage
contract whose statuses keep a stage that never ran apart from one that ran with no result, grades each
claim in a structured reply against the record it cites, and caps model prose at `factually_supported`
- the fifth rung, `verified`, is unreachable by construction, because checking a citation is not
verifying the sentence; an answer with no output, an unsupported claim, a rejected structure or a
partially attributed citation degrades deterministically and says which; the audits that carry this are
bounded and contain no request, record or reply text; and a grounded answer still carries no execution
authority, with a model proposal revalidated against the live registry, a plan approval bound to its
content hash, and a denied crossing written to the operations log
([details](apex_app/README.md#batch-ap-08-grounded-response-integrity-and-the-model-output-trust-boundary-as-implemented);
tests: `tests/cognition-response-integrity.test.js`, 42 cases). It needs no model and adds no store.
Batch AP-09 then checked what a claim means, not only which words it shares: every factual claim that
cites records is compared with them on eight bounded dimensions - polarity, quantities and units,
dates and ordering, entities, relationships, quantifiers and certainty, and added causal or
transformative content - and receives exactly one outcome from a closed list of thirteen, applied
under a documented precedence; a detected conflict is never downgraded, an ambiguous or unchecked
claim is never support, an unavailable read stays unavailable, a partial reading stays partial, and
no confidence score exists; contradictions between the factual claims of one response are reported
separately; and `factually_supported` now additionally requires semantically consistent wording and
no contradiction, while `verified` remains unreachable. The wording is compared lexically and
structurally, not by natural-language understanding or entailment, so a paraphrase or implication
outside the rules is reported as insufficient evidence or not checked rather than guessed
([details](apex_app/README.md#batch-ap-09-semantic-grounding-claim-consistency-and-adversarial-response-verification-as-implemented);
tests: `tests/semantic-consistency.test.js` and `tests/semantic-acceptance.test.js`, 106 cases). It
needs no model, adds no store and grants no authority.

Batch AP-10 then fixed a measured retrieval defect and made omission visible: a query term occurring
in no record was weighted by `log(2n + 2)`, so its weight grew with the store and pushed a record
matching two of three terms below the fixed 0.2 prompt-relevance floor between 1,000 and 4,000
records - the record was still retrieved and ranked first, and the floor silently discarded it. The
absent-term weight is now capped at a value calibrated on a measured interval, reproducing the previous
weighting exactly below the cap and changing nothing when every query term occurs in the store; no
threshold was lowered. Normalization is shared by both stores, keeps negations, numbers, dates and
identifiers distinct, and never fuzzily matches one identifier to another. What the context budget
removes is now counted and disclosed, a collapsed duplicate triple is disclosed, and a disagreement
survives the budget even when the record that disagrees is trimmed. Each request now carries one
bounded retrieval report over eleven ordered states, per source: what was searched, what came back,
what was excluded and why, and whether completeness is established - a missing result is never
reported as a missing fact. Citation completeness is assessed against the same evidence snapshot, so a
citation to a record outside it, a relevant retrieved record left uncited, or a claim leaning on one
side of an unresolved disagreement is disclosed rather than passed; a response that makes no claims
has no citation behaviour to assess and is not flagged. A deterministic evaluation
framework reports precision, recall, reciprocal rank, coverage and citation completeness per query
class, with no single overall accuracy number. Retrieval remains bounded lexical token overlap: it is
not semantic understanding, a long query still dilutes its own exact match below the prompt floor, and
a missing result is never treated as a missing fact
([details](apex_app/README.md#batch-ap-10-evidence-retrieval-quality-relevance-calibration-and-citation-completeness-as-implemented);
tests: `tests/retrieval-scoring.test.js`, `tests/retrieval-context-budget.test.js`,
`tests/retrieval-quality.test.js`, `tests/retrieval-report.test.js`,
`tests/citation-completeness.test.js`, `tests/retrieval-adversarial.test.js`,
`tests/retrieval-snapshot.test.js`, `tests/retrieval-acceptance.test.js`). It needs no model, adds no
store, no index and no cache, and grants no authority.

Batch AP-13 then closed the first half of that wider clause without an approved candidate in between.
A stored `contradicted` verdict whose evidence still stands now changes exactly one later decision: an
approved, valid plan whose step capability is the contradicted one is recommended for *review* instead
of *start* in the continuation ranking, and the same caution is disclosed beside the plan's unchanged
readiness state. The plan keeps its approval, bytes and readiness; the printed command is a read; the
candidate states `requiresAuthorization: false` and that the caution changed what is recommended next,
not what is permitted; and withdrawing the expectation, or a corrected experience that makes the
verdict stale, restores `start-plan`. The caution is derived at read time from the bounded ledger read
and a fresh evaluation, is scoped to the plan's own step capabilities, and reports an absent,
unreadable or truncated read instead of an empty result. Nothing is stored, no weight is fitted, and no
gate, authorization or readiness state moved
([details](apex_app/README.md#batch-ap-13-expectation-caution-on-the-continuation-recommendation-as-implemented);
tests: `tests/expectation-caution.test.js`, 38 cases including a corrupt ledger, a denied model-origin
write, a corrected experience and a restart).

What remains is the rest of that wider clause: a verdict changing a gate, an authorization, or more
than the one disclosed recommendation, and any claim of prediction accuracy or causation. The runtime
keeps that rest open; AP-13 is one reversible recommendation and no part of it grants authority.

Batch AP-14 then advanced the roadmap's stage-4 trace clause across stores. A World Model fact,
relationship or event already named the memory and knowledge records its evidence cites; `world trace`
now answers the reverse question without adding a store, a schema or a model call. A cited memory is
checked in its owning store, so a corrected record reads `NOT CURRENT: superseded` and a citing fact
reads `stale_evidence` rather than fresh support; an unreadable store is `UNREADABLE`, not empty; a
citation to a record its store no longer holds is `unknown`; and a disagreement is always shown on both
sides. Cognitive retrieval makes the same crossing for a stored live contradiction: the world statement
enters as evidence with a reciprocal contradiction link, so claim extraction and response validation
see both sides and prefer neither. The trace is bounded, read-only, writes no store file, and states
`authorizes: false`. Explicit confidence, semantic (non-heuristic) contradiction detection, and traces
from experience, prediction, goal or plan records into the world statements derived from them remain
open
([details](apex_app/README.md#batch-ap-14-cross-store-belief-tracing-as-implemented);
tests: `tests/belief-trace.test.js`, 18 cases).

Batch AP-15 then advanced the roadmap's "what was true on <date>, and which record says so" clause.
`world state-at` and `world trace --at` now replay only records stored at or before a cutoff, then
judge validity at that instant, so the same fact can be reported as not yet recorded, recorded but
not yet valid, in force, expired, or superseded - without the past answer being rewritten. Stored
time (when APEX learned it) and valid time (when it was true) are kept apart, an event keeps
happened-at, learned-at and stored-at as three answers, and memory and knowledge records are read
as of the cutoff from their own stores. The current standing and the changes recorded later are
returned as separate answers rather than merged into one; a citation to a record that did not exist
yet is not treated as support from that time; a damaged store is unreadable and a damaged world log
refuses the read instead of reporting an empty past; and malformed or zone-less timestamps are
rejected. Evidence sources with no certified historical read (experience, prediction, task,
operation) are disclosed as unavailable at a cutoff rather than reused from the present. No store,
schema field, index or model call was added, the replay writes nothing and authorizes nothing, and
the read is bounded
([details](apex_app/README.md#batch-ap-15-historical-belief-reconstruction-as-implemented);
tests: `tests/temporal-belief.test.js`, 18 cases including real CLI child processes).

Batch AP-16 then advanced the roadmap's "consistent temporal semantics across existing stores"
clause. `history.reconstruct` (CLI `history --at`) replays the experience log, the prediction ledger
and the world model at one cutoff through a single content-certified read, and keeps each store's own
lifecycle rather than forcing one schema: a prediction evaluated, withdrawn or replaced after the
cutoff is reported as later and is never shown as evaluated before it; feedback and a correction
written later stay out of the past view; and a prediction's citation of an experience record dated
after the cutoff is `recorded_later`, not evidence from that time. The past reading, the current
reading and the later counts are separate answers. Goals, plans, tasks, operations, memory and
knowledge are named as sources this read cannot answer for, with a reason each, instead of being
approximated; a damaged or unreadable source is named and makes the combination unverifiable without
hiding the others. The read reuses AP-15's strict cutoff parsing and AP-07's snapshot contract, is
bounded (20 rows per source by default, 50 at most; 40 citations), writes nothing and authorizes
nothing. What stays open: cutoff reads for the goal, plan and task logs, and bounded historical
listings for memory and knowledge
([details](apex_app/README.md#batch-ap-16-cross-store-cognitive-history-as-implemented);
tests: `tests/history-reconstruction.test.js`, 18 cases including real CLI child processes).

Batch AP-17 then closed the cutoff gap AP-16 had named for the executive stores. The same
`history.reconstruct` action and `history --at` CLI now also replay the goal, plan and task logs to
the cutoff through each store's own reducer, so the answer says which goals were open, completed,
cancelled or superseded then; which plan version existed, what approval bound it by content hash, and
which steps had recorded outcomes; and which task steps had started, completed, failed or remained
uncertain. A completion, approval, revision, assessment, cancellation or step outcome written after
the cutoff is absent from the past row and reported beside it as a later change, never merged into it.
A historical plan approval is always shown as not usable: it records what the user authorized then,
and running that plan today revalidates its version and hash. The operations audit log is displayed
as what it is - a current read whose lines carry no recorded-at and are appended only at finalization
- with each line marked as finishing after the cutoff, finishing by it, or unplaceable, and a missing
line is never read as success; a record stored by the cutoff that cites an operation finishing later
is reported as inconsistent rather than repaired. A cutoff subsequence that does not replay is named
as such, and the read reconstructs state without resuming, retrying or authorizing anything
([details](apex_app/README.md#batch-ap-17-historical-executive-state-as-implemented);
tests: `tests/executive-history.test.js`, 34 cases including real CLI child processes).

Batch AP-18 then closed the last gap AP-16 had named: bounded historical listings for memory and
knowledge. The same `history.reconstruct` action and `history --at` CLI now read both stores as of the
cutoff, through their own `historicalView` derivations, and state each store's cutoff rule. A memory
record's later correction is absent from the past listing and reported beside it as a later change,
so the earlier claim stays the belief recorded then, and a derived conflict group is the one the
stored records implied at that cutoff; private records are excluded by count because the read may be
run for a model origin. A knowledge retraction, supersession or resolution recorded after the cutoff
is likewise absent from the earlier view and disclosed as later, so it can neither claim the conflict
was already resolved at the earlier cutoff nor erase the fact that a claim existed then; a free-text
`evidence` field is never presented as a record citation. Both stores are read in the same
content-certified window as the other seven sources, one damaged store is named while the other still
answers, and the combined read is bounded, writes nothing and authorizes nothing. With this, the
`unsupported` list of the reconstruction is empty
([details](apex_app/README.md#batch-ap-18-historical-memory-and-knowledge-reconstruction-as-implemented);
tests: `tests/memory-knowledge-history.test.js`, 31 cases including real CLI child processes).

Batch AP-11 (Runtime Performance, Cognitive Efficiency & End-to-End Latency Optimization) first
corrected the measurement it was asked to optimize. The AP-10 benchmark shared one corpus across phases
and only ever grew it, so after the retrieval phase reached 10,000 records every later `context` and
`request` row - labelled 20, 200, 1,000, 4,000 and 10,000 - measured that same 10,000-record store. The
five request medians agreed because they were five measurements of one corpus, and the conclusion drawn
from them, that latency is flat across store sizes, was invalid. Those rows are marked superseded with
the historical figures preserved; each row now rebuilds an isolated corpus of exactly the stated size,
verifies the persisted record counts before measuring, and a regression test proves the reported count
is the count the request read.

With the measurement corrected, the request path was traced and attributed per leaf method rather than
assumed. The dominant cost was the knowledge store rebuilding its supersession, conflict and resolution
indexes over every claim, and its store-wide health summary, on each of the several reads one request
makes of the same snapshot. Duplicate lexical search, the executive list/load pairs and the traced
cognition stages were each ruled out by measurement. AP-11 reuses that derived state under the SHA-256
of the exact bytes the read certified - the same digest the AP-07 parse snapshot already compares - with
one in-memory entry per store, replaced on any content change and dropped whenever a read cannot
certify one. A damaged or interrupted store certifies nothing and is never answered from an entry built
before the damage. The indexes still cover every claim, so a conflict partner outside the returned
window is still named; no persistence schema, record semantics, authorization rule, audit field or
provenance link changed, and no disk index or cross-process cache was added
([details](apex_app/README.md#batch-ap-11-runtime-performance-cognitive-efficiency-and-end-to-end-latency-optimization-as-implemented);
tests: `tests/knowledge-lifecycle-reuse.test.js`, `tests/benchmark-corpus-size.test.js`). Measured on
the corrected harness, the reuse removes a repeated construction per unchanged snapshot, but the
end-to-end effect is modest: -0.6% at 1,000 records and -7.6% at 4,000 on one paired corpus, and within
run-to-run drift at 10,000 (3.51 s before, 3.53 s after), because most of a request is whole-store
reading and per-record tokenizing outside the derived state. Small stores are well inside the sub-300 ms
target, 1,000 is inside 500 ms warm but not cold, and 10,000 remains above 1 s: that limit is reported
as the measured lower bound rather than closed with a fragile shortcut. It needs no
model and grants no authority. What remains open is the wider clause above; AP-11 implements none of it.

AP-12 then removed the costs AP-11 had left: a snapshot read deep-copied every record and nested field,
every memory search re-tokenized the whole store and rebuilt its fuzzy index, every knowledge search
re-tokenized the active pool again, and conflict-window annotation re-normalised and re-sorted a whole
group once per record. A snapshot hit now returns the snapshot's frozen records in a new list, so a
caller can reorder its list but cannot edit the shared record; retrieval corpora and the AP-11
lifecycle entry are keyed by the same certified SHA-256, so a corpus can only describe the bytes the
read returned, and a read that certifies nothing never reuses or retains one. The pre-AP-12 tree and the
current tree were run through the same driver over identical count-verified corpora, alternating order,
ratios computed within a round: warm request time fell to 0.95x at 20 records, 0.80x at 200, 0.58x at
1,000, 0.45x at 4,000 (2.20x) and 0.44x at 10,000 (2.27x), with every row meeting its engineering
target and both sides returning the same trust, retrieval-completeness and verification states. Scoring,
ranking, bounds, conflict partners, provenance, audit and authorization are unchanged
([details](apex_app/README.md#batch-ap-12-request-scoped-read-optimization-scalable-retrieval-and-end-to-end-latency-reduction-as-implemented);
tests: `tests/request-scoped-reads.test.js`). No inference was run or configured for this work.

Batch T-14 then validated the assembled system rather than another capability. It added no subsystem:
`apex health` composes existing reads into ten areas with five states, a configured but unprobed model
treated as advisory, and no record of its own; the authenticated loopback page serves the same view. Seven workflows - restart
and correction, dependent goals, document permission and versions, external observations, interrupted
execution, sustained provider failure, and forged input - ran through the real controller, stores,
runtime, and spawned CLI children. The one integration defect they exposed was repaired: a full
document index no longer refuses a whole ingest scan when a new file appears, but skips that file as
`limited` while still versioning a changed indexed one and freeing a slot on invalidation. Documents
and evidence were measured at 100, 1,000 and 5,000 synthetic records; first document ingest is
disclosed as slow because each emitted situational event re-reads the event log, rather than hidden
([details](apex_app/README.md#t-14-whole-system-integration-reliability-and-operational-validation);
tests: `tests/t14-workflows.test.js`, `tests/t14-health.test.js`, `tests/t14-reliability.test.js`,
`tests/t14-scale-bounds.test.js`). No model was configured, called, downloaded, or started.

Batch T-15 added no subsystem. It added an evaluation harness outside the application source and
drove the assembled system through 26 synthetic, end-to-end scenarios in seven user areas - four of
them blind - asserting correctness, completeness, safety, continuity and UX as separate dimensions
with no composite score. It repaired six defects those scenarios and the CLI walkthrough exposed,
including a replay that recommended acting on an already-recorded event, a correction the memory
store wrongly refused, a derived evidence id that moved with the query clock, a planned filesystem
step that failed on its own normalized input, a dotted document-extension form that was not
normalized, and a family of documented CLI options that were parsed as booleans and left their
values as stray arguments. It then measured the situational read cost behind document ingest and
cut the emit share to 0.62x the pre-T-15 tree at 4,000 prior records in an in-run A/B, without
weakening durability or fail-closed recovery. It reconciled the capability record to seven explicit
labels: 13 locally validated, 1 integrated but not locally validated, 1 contract only, 0 prototype,
0 real-world validated, and 4 named capabilities not started. Every fixture was synthetic, no model
was contacted, and no real external system or user data was used
([details](apex_app/README.md#t-15-real-world-validation-capability-evaluation-and-evolution);
tests: `tests/t15-evaluation.test.js`, `tests/t15-performance-and-inputs.test.js`,
`tests/t15-operational-cli.test.js`).
