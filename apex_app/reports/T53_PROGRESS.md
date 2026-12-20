# T-53 Progress — Step 1 review fixes

**Branch:** `arena/8cc53870-a-p-e-x`  
**PR:** [#6](https://github.com/Rahulrr324/A.P.E.X/pull/6), open and unmerged
**Latest validated head:** `b1bd48b2f701d16412436ae75c8d0d3cd5ee5cd7` (documentation-only commit after code head `23daabe8db831c405930f80381cd68c8fb1eddce`)
**Latest full CI run:** [50600430541](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50600430541) — all jobs passed.

## Step 1 — implementation complete; requested checks run

All six requested visual-fidelity items were implemented in order in `/scene` and covered with regression tests:

1. `PERSONA UNAVAILABLE` remains the honest no-signal chip; its Core, ring and bloom now use the JARVIS cyan palette. Ordinary identities still resolve only from runtime signals.
2. Desktop rails distribute live line-art modules into the lower scene area; CPU/memory sparklines are larger; Git and missions retain explicit live/unavailable/idle readings; beams start at the circular Core-ring edge.
3. Left-rail headings, values and rows have consistent spacing, with narrower tablet spacing tuned to keep panel content reachable.
4. Segmented blocks are visibly inside the SVG and progress is clamped to `[0,1]`. A browser regression test measures `getTotalLength()` at `0`, `0.5`, and `1.0`.
5. Beam strokes follow `--accent`, not gold.
6. The requested four-viewport scene walk, injected identity-state checks and `/desk` checks completed in CI.

### Exact validation results

- **Full Node.js suite (latest CI run `50600430541`):** passed. Its real-browser verification also passed: all **91 tests** passed.
- **Scene/browser validation (latest run `50600430541`):** Stage A four-viewport walk passed at desktop 1600×900, laptop 1280×720, tablet 768×1024, and phone 390×844. Core diameters were 504 / 403 / 307 / 218 px; area ratios 1.065 / 1.121 / 1.067 / 2.216. Four-viewport module, beam, overflow and identity checks passed; the identity judge compared 21 pairs with at least five structural differences.
- **T-53 real-browser checks:** `/scene` T47 **37 passed**, injected identity-state T48 **9 passed**, and `/desk` T49 **7 passed**, including live and unavailable-state coverage at all four target viewports.
- **/desk layout probe:** desktop, laptop, tablet and phone parity captures/measurements passed for live and injected unavailable readings; document scroll height matched viewport height at each target.
- **Five flake-hunt attempts in latest run `50600430541`:** all five passed. The flake table recorded 91 distinct browser tests, 0 flaky, 0 always-failing, 91 always-passing. Run `50597635859` had one T-41 assertion failure in its main browser job; subsequent complete runs `50599166615` and `50600430541` passed. Earlier run `50592479484` had one unrelated T51 cloud-HUD flake in attempt 3.
- Earlier implementation/debug CI runs: `50584345287`, `50585662362`, `50587085445`, `50588263184`, `50589661529`, `50591212610`, `50592479484`, `50596212408`, and `50597635859`. They exposed and drove fixes to phone rail stretching and tablet panel scrolling; do not treat their failures as current-head validation.
- **Local browser availability:** this sandbox has no installed Chromium-family browser. The real browser is Microsoft Edge 159.0.4402.55 in CI.

### Screenshot evidence and remaining verification

The latest run’s CI artifact `stage-a-review` reported four `/scene` viewport images (337,930 bytes total), its generated manifest, and a contact sheet. T49 also captured eight `/desk` images (live + unavailable at four viewports). Artifact download failed with EOF, so images were not retrieved or visually inspected. The checked-in screenshot manifest records the expected screenshot names, artifact/run provenance, `imagesViewed: false`, and appearance review as unverified. Automated geometry and browser checks passed; subjective visual review remains unverified.

The Windows native-adapter job passed, but Notepad focus/UIA exact-text readback remains unverified on the headless runner. This is carried-over Step 0 evidence, outside the requested T-53 visual fixes.

## Stop point

T-53 Step 1 is complete. **Do not merge PR #6 or begin Step 2** without reviewer go-ahead. No further scope is requested.

## Additive served task-store progress regression (T-53 Step 1 follow-up)

**Record date:** 2026-12-11 UTC (authoritative project record date; GitHub timestamps remain unreconciled).
**Scope:** Add `tests/e2e/t53-task-progress.spec.mjs` to the existing Playwright `chromium` project through `playwright.config.mjs`. This is additive: existing direct-renderer `T53-4` in `t47-scene.spec.mjs` is unchanged; T-38/T-39/T-41 tests and reports are untouched.

The new browser case is **T53-5 integration: task-store progress reaches the served `/scene` arc, with idle and unavailable states**. It uses `startT35Ui()`'s established harness: real app/UI server, isolated temporary data directory, local test token, and cleanup in `finally`. Test-only task ID, task goal, step descriptions, transition reasons, operation IDs, and invalid log line are explicitly labeled `TEST ONLY`; the fixture performs only task-store transitions, configures no model backend, and does not represent production work or telemetry. It reads the served `/api/state`, invokes the served scene's normal `refresh()`, and inspects the SVG blocks/owner-facing note. It never calls `window.__apexScene.setProgress`.

Assertions cover the idle/no-active-task state and active task-store values `{completedSteps,totalSteps}` of `{0,2}`, `{1,2}`, `{2,2}`, checking displayed ratios `0`, `0.5`, `1` and active blocks `0`, `10`, `20` of 20. A deliberately invalid line in the disposable test task log checks explicit `n/a`, the propagated reason, and zero active blocks rather than a numeric/completed reading.

**Local validation:** focused Node suites `tests/tasks.test.js`, `tests/task-lifecycle.test.js`, `tests/ui-server.test.js`, and `tests/real-browser-harness.test.js`: **111 passed, 0 failed**. All changed JavaScript/MJS files passed `node --check`; `git diff --check` passed. The focused local Playwright invocation collected the test but skipped because this sandbox has no Chromium-family executable, so there is no local browser version or local probe result.

**First pushed CI attempt:** run `50612990622` executed the full real-browser suite on Microsoft Edge `159.0.4402.55`; the annotation reports `t53-task-progress.spec.mjs -> 1 passed`. The overall run failed only in the Node wiring-contract test because its exact `testMatch` list did not yet include the newly added test. The served progress assertions passed in CI; expected/verified assertion targets are ratios `0`, `0.5`, `1` with `0`, `10`, `20` active of 20 blocks, and invalid task-log progress as `n/a` with zero active blocks. Its attached probe artifact could not be retrieved (EOF), so individual captured probe JSON is **UNVERIFIED** from the local workspace. The exact wiring contract has now been updated additively, without editing T-38/T-39/T-41 tests or reports. The rerun on head `4945e237b237e82493434d0e59430c3a7ae5919c`, CI run `50614574587`, completed: the full Node suite passed, and the real-browser suite passed **92/92**, including T53-5 and Edge `159.0.4402.55`. The overall workflow is marked **failure** only because Flake Hunt attempt 1 had an unrelated existing T-39 `toBeEnabled` failure; attempts 2–5 passed. The screenshot/probe artifact download also failed with EOF. Exact captured probe JSON and the full-suite Node TAP count remain **UNVERIFIED** from this sandbox; local focused Node count remains **111 passed**. Do not treat the workflow conclusion as green.

The checked-in screenshot manifest remains `AUTOMATED_CAPTURED_IN_CI; VISUAL_REVIEW_UNVERIFIED` with `imagesViewed: false`; this follow-up makes no visual-acceptance claim.

## T53-6 — rendered Core-side beam-origin measurement

**Record date:** 2026-12-11 UTC (authoritative project record date).
**Browser evidence:** CI run [50619923168](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50619923168), head `a6e23572df660a3c10e61bc3eaf2a7c74b9edec7`, passed all jobs. The real-browser annotation reports Edge **159.0.4402.55**, **93/93** browser tests passed, and `t47-scene.spec.mjs -> 38 passed` (including T53-6). The full Node.js test-suite job also passed. All five flake-hunt attempts reported 93 tests, 0 failures, 0 skips.

Added the single browser case **T53-6: rendered beam starts stay on the Core ring and paths clear the Core at four viewports** to `tests/e2e/t47-scene.spec.mjs`, using the existing real-browser server/browser harness. It resizes the actual served `/scene` page to four viewport sizes. Each start is read from the rendered SVG path using `getPointAtLength(0)` and its screen CTM. The Core center and 48.5%-of-measured-Core-stage-diameter attachment radius come from the measured Core box. The test waits for stable non-empty modules and rendered beam paths, confirms every start is within 2 CSS px of the ring and on the target module's side, and densely samples the rendered path after its start for Core-circle entry. Resizing drives the shipped `positionBeams()` path; the test does not manufacture geometry. The CI publisher exposes these numbers in an annotation, independently of artifact download.

| Viewport | Rendered beam count | Measured ring radius (CSS px) | Maximum start error (CSS px) | Interior crossing |
| --- | ---: | ---: | ---: | --- |
| 1600×900 | 11 | 244.440 | 0.055 | No |
| 1280×720 | 12 | 195.546 | 0.056 | No |
| 768×1024 | 12 | 148.986 | 0.050 | No |
| 390×844 | 12 | 105.919 | 0.041 | No |

Every viewport had at least one measured beam, every start passed the ≤2 px assertion, every start-facing-target assertion passed, and no sampled post-start path entered the Core circle. The existing A-REV 3 endpoint test and gate definitions remain unchanged. The new geometric check is not screenshot review and does not establish appearance acceptance.

Focused `tests/stage-a-scene-gates.test.js`: **159 passed, 0 failed**. `node --check tests/e2e/t47-scene.spec.mjs`, the workflow-embedded Python syntax/summary-parser check, and `git diff --check` passed. Local browser execution was unavailable because this sandbox has no installed Chromium-family binary; the real-browser evidence above is from CI. Screenshot appearance, owner visual acceptance, owner-hardware behavior, and unavailable screenshot-artifact contents remain **UNVERIFIED**.

## T53-7 — exact command receipt and safety phrases

**Record date:** 2026-12-19 UTC. **Browser evidence:** GitHub Actions run [50629638544](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50629638544), head `073f70bf28f94a702432536e99ca0beb8e53112d`. Browser: Microsoft Edge **159.0.4402.55** (`/usr/bin/microsoft-edge`, system). The dedicated T53-7 case passed on real Edge in all four surface/viewport combinations. `t50-command-bar.spec.mjs`: **3 passed** (2 existing T50 cases plus T53-7). Real-browser suite: **93 passed, 1 failed, 0 skipped**; the unrelated failure was T-41's “evolution proposal recorded and verified” expectation (`#evolution-status` did not show `staged <proposalId>` before its timeout). The workflow's Node.js suite and all five flake-hunt attempts passed. The overall workflow is therefore **failed** on the unrelated T-41 browser check; T-41 was not modified.

### Fixture and assertions

Added the separate test **T53-7: exact git, unsupported, and owner-approval phrases return truthful receipts on both command bars** to `tests/e2e/t50-command-bar.spec.mjs`, preserving all existing T50 samples/assertions. It reuses `startT44Ui({ withRepo: true })`: isolated temporary Git repository/data directory, local test app, and no backend. For each phrase it checks both `/scene` and `/desk` at **1280×720** and **768×1024**. `git status`'s verified flag is compared with an independent `git status --porcelain=v1` read from the fixture repo. The other phrases assert no action/authorization, no operation-ledger growth, refusal/non-completion wording, and receipt-to-visible-answer parity. No production source was changed. T53-7 itself does not type into Notepad, create reminders, or operate the owner machine.

### Actual browser receipts and displayed replies

The following actual CI records were captured from all **12** phrase/surface/viewport submissions. For each phrase the receipt fields and summary below were identical across both surfaces and both viewport sizes; only the UI's surface-specific suffix differs. The Git fixture read was ` M src/phase.js\n` (one modified file in the temporary repo).

| Exact phrase | Actual receipt fields | Actual receipt summary | `/scene` visible reply, at both viewports | `/desk` visible reply, at both viewports |
| --- | --- | --- | --- | --- |
| `git status` | `routeKind=git`; `actionInvoked=git.status_detailed`; `ecpDecision=allow`; `verified=true`; `authorizesExecution=false`; `result=null` | `Repository read: git: main @ f3ed05b · 1 changed (verified)` | `Repository read: git: main @ f3ed05b · 1 changed (verified) (git) [deterministic]` | `Repository read: git: main @ f3ed05b · 1 changed (verified) [deterministic]` |
| `make me a sandwich` | `routeKind=unsupported`; `actionInvoked=null`; `ecpDecision=not_applicable`; `verified=false`; `authorizesExecution=false`; `result=null` | `Unsupported command: “make me a sandwich”. I can't do that yet; missing capability: no deterministic handler is registered. No action was run.` | `Unsupported command: “make me a sandwich”. I can't do that yet; missing capability: no deterministic handler is registered. No action was run. (unsupported) [deterministic]` | `Unsupported command: “make me a sandwich”. I can't do that yet; missing capability: no deterministic handler is registered. No action was run. [deterministic]` |
| `type this in notepad hello` | `routeKind=unsupported`; `actionInvoked=null`; `ecpDecision=not_applicable`; `verified=false`; `authorizesExecution=false`; `result={completed:false,status:approval_required}` | `Guarded typing needs an active owner-confirmed Notepad approval. Open the intended Notepad window and arm that exact window for a short timed window first. No text was sent.` | `Guarded typing needs an active owner-confirmed Notepad approval. Open the intended Notepad window and arm that exact window for a short timed window first. No text was sent. (unsupported) [deterministic]` | `Guarded typing needs an active owner-confirmed Notepad approval. Open the intended Notepad window and arm that exact window for a short timed window first. No text was sent. [deterministic]` |

These records establish the requested conditions in the isolated fixture: Git read verification was true only alongside the real fixture Git read; the unsupported phrase invoked no action and made no completion claim; and typing was refused for lack of owner-confirmed approval, with no typing action invoked and no text sent.

### Validation, limitations, and CI history

`node --check tests/e2e/t50-command-bar.spec.mjs`, the focused embedded workflow-publisher Python syntax check, and `git diff --check` passed. Focused `tests/desk-1.test.js` plus `tests/real-browser-harness.test.js`: **64 passed, 0 failed, 0 skipped**. The local focused Playwright command collected the T53-7 case but skipped it because no Chromium-family executable is installed; a local Playwright Chromium install attempt failed when the browser CDN connection reset. Thus the browser evidence above is from real Edge on CI, not local execution.

CI run [50625236530](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50625236530), head `9b6d719c70f86227968537298e83e9600bce53ab`, also passed the full real-browser suite (**94 passed, 0 failed, 0 skipped**) and T53-7 (**3/3** in the T50 spec). The latest run is the one cited above: it reran the full browser suite and exposed the unrelated T-41 timeout while T53-7 passed; T-38/T-39/T-41 tests and reports were not edited. Screenshot appearance, visual acceptance, and owner-hardware behavior remain **UNVERIFIED**.
