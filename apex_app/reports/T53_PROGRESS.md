# T-53 Progress — Step 1 review fixes

**Branch:** `arena/8cc53870-a-p-e-x`  
**PR:** [#6](https://github.com/Rahulrr324/A.P.E.X/pull/6), open and unmerged
**Authoritative project record date:** `2026-12-11 UTC`; GitHub's December 20 timestamps remain unreconciled.
**Review task starting head:** `d9242fea9639f0fabacd725561feabb3a28d336b` on `arena/8cc53870-a-p-e-x`.
**Latest workflow before this review task:** [50637437131](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50637437131) passed all jobs on the starting head; this run does **not** validate the review changes below.
**Current review-change workflow:** none. No commit or push has been made for these changes.
**Current browser totals for this task:** not available. Local Playwright focused run failed before launch because no Chromium-family executable is installed. The full real-browser four-viewport suite has not run on the changed tree.
**Screenshot review:** **UNVERIFIED**; `imagesViewed: false`. The existing screenshot artifact retrieval failure remains in force; no screenshot was inspected.

## Ordered PR review fixes — implementation attempt and stop condition

The review requested four ordered fixes. This working tree contains the hook-gating/refactor, byte-identical T-39/T-41 restorations, ledger entry, and new browser assertions, but **beam/label clearance is not verified** and the task is **stopped for reviewer direction** rather than committed or pushed.

### `window.__apexScene` inventory and test-only boundary

Independent source enumeration on the starting tree found these assigned properties: `applyIdentity`, `applyReading`, `applyStructure`, `beams`, `boot`, `cutStream`, `defineModule`, `finishReply`, `identityIds`, `lastRead`, `lastReading`, `live`, `markStale`, `moduleState`, `noteFrame`, `positionBeams`, `ready`, `refresh`, `refreshExecutive`, `refreshIdentity`, `renderModule`, `reopenStream`, `resourcesSnapshot`, `setProgress`, `setState`, `sound`, `stream`, `tabs`, and `typeReply`; the initial object additionally exported `readFps`, `ringCount`, `tickCount`, `blockCount`, `stage`, `maxStage`, `stepdown`, `dropped`, `setStage`, `angles`, `startAngles`, and `reducedMotion`. Production code called the global only to reposition beams and set the step-down stage. Those internal calls are now lexical (`positionBeams()` / `setStage(stage)`).

The current page exports `window.__apexScene` and `window.__apexFps` only when the server renders `data-apex-scene-test-mode="1"`; normal `/scene` responses do not contain that marker and URL query parameters cannot create it. `createUiServer()` defaults `sceneTestMode` to `false`. Playwright's spawned server requires the paired explicit `APEX_TEST_HARNESS=1` and `APEX_SCENE_TEST_MODE=1` environment flags; T-35/T-44 fixtures opt in by server argument. The test-mode API retains browser-consumed controls only: `readFps`, `ringCount`, `tickCount`, `blockCount`, `stage`, `startAngles`, `reducedMotion`, `setProgress`, `applyReading`, `lastReading`, `resourcesSnapshot`, `live`, `finishReply`, `cutStream`, `reopenStream`, `stream`, `refresh`, `applyIdentity`, `identityIds`, `beams`, `positionBeams`, `refreshIdentity`, `boot`, and `ready`. New real-browser assertions cover normal mode, a query-string bypass attempt, and explicitly configured test mode. The real-browser run did not start locally, so these DOM assertions are pending browser execution.

### T-39 / T-41 restoration

Both parked specs were restored from `origin/main` and compared byte-for-byte: `git diff origin/main -- apex_app/tests/e2e/t39-workshop-apply-rollback.spec.mjs apex_app/tests/e2e/t41-sandbox-test-and-evolution-bridge.spec.mjs` is empty. The exact old/restored selectors and unchanged assertions are recorded in `TEST_CHANGE_LEDGER.md` under L-161. Duplicate-candidate reproduction and restored-spec browser results are **UNVERIFIED** because no real browser is available; neither old test was edited or weakened.

### Beam / label collision — blocked, coordinates unavailable

Added a non-vacuous real-browser assertion to T47 that waits for actual served telemetry (`live().seq > 0`), requires at least one rendered SVG beam and both rendered ENGAGED/EXECUTING labels at 1600×900, 1280×720, 768×1024 and 390×844, and samples each rendered path against transformed SVG glyph bounding boxes. Clearance is conservatively reduced by half the sampling step before the ≥3 CSS px assertion. However, local Playwright failed before browser launch: no Chromium-family executable was found at the configured Playwright, system, or PATH locations. Therefore the reviewer-reported crossing was neither reproduced nor disproved, and **no viewport coordinates or clearance measurements exist**. Do not infer a pass or a failure from source geometry. Reviewer/browser execution is required before deciding any routing/spacing change.

### Stop status / validation boundary

After correcting the server-mode test's token setup, the full local Node suite was run once more and passed: **5,028 tests, 5,026 passed, 0 failed, 2 skipped; 760 suites**. Exit code was 0. Complete output was captured outside Git at `/tmp/apex-node-full-review-20261220T161031Z.log`. The focused server-mode regression then passed **1/1**.

`node --check` passed for all **13 modified JS/MJS files**; `git diff --check` passed; `git diff origin/main --` the T-39 and T-41 specs is empty. The Playwright review-selection attempt collected 54 cases, but the two restored T-39/T-41 cases were skipped by the no-browser guard and T47's first scene-walk case failed with `NO BROWSER`; 51 remaining cases did not run due `--max-failures=1`. The focused new-hook/beam invocation also failed before browser launch. No four-viewport measurement, duplicate-candidate reproduction, or resulting-commit browser run exists. Because the collision cannot be measured as requested, work stops for review: **no commit, push, merge, Step 2, cutover, or default-route change**. Current local diff/status must be reviewed before any continuation.

## Step 1 — prior implementation and evidence record

All six requested visual-fidelity items were implemented in order in `/scene` and covered with regression tests:

1. `PERSONA UNAVAILABLE` remains the honest no-signal chip; its Core, ring and bloom now use the JARVIS cyan palette. Ordinary identities still resolve only from runtime signals.
2. Desktop rails distribute live line-art modules into the lower scene area; CPU/memory sparklines are larger; Git and missions retain explicit live/unavailable/idle readings; beams start at the circular Core-ring edge.
3. Left-rail headings, values and rows have consistent spacing, with narrower tablet spacing tuned to keep panel content reachable.
4. Segmented blocks are visibly inside the SVG and progress is clamped to `[0,1]`. A browser regression test measures `getTotalLength()` at `0`, `0.5`, and `1.0`.
5. Beam strokes follow `--accent`, not gold.
6. The requested four-viewport scene walk, injected identity-state checks and `/desk` checks completed in CI.

### Current validation and historical stage provenance

- **Current head `dc3767c3de06be1f6b8aa88ffd0068a7fac6089f`:** run [50632758211](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50632758211) passed all eight jobs. Its real-browser suite passed **94/94** with **0 skipped**; `t50-command-bar.spec.mjs` passed **3/3**, including T53-7. All five flake-hunt jobs, the full Node.js test-suite job, and the Windows native-adapter job passed. The exact Node TAP count is **UNVERIFIED** because retrieving the run log failed with EOF.
- **T53-5 historical evidence:** run [50614574587](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50614574587), head `4945e237b237e82493434d0e59430c3a7ae5919c`; its browser evidence was 92/92 and `t53-task-progress.spec.mjs -> 1 passed`. Its overall workflow failed in a flake-hunt attempt, as described in the T53-5 section below. This is stage-specific historical evidence, not the current workflow result.
- **T53-6 historical evidence:** run [50619923168](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50619923168), head `a6e23572df660a3c10e61bc3eaf2a7c74b9edec7`; its browser suite passed 93/93 and `t47-scene.spec.mjs -> 38 passed`, including T53-6. Per-viewport geometry and provenance remain in the T53-6 section below.
- **T53-7 evidence:** the latest run above passed the T50 spec 3/3 and published all 12 receipt/UI records. The exact receipt fields and visible replies are recorded in the T53-7 section below.
- **Local browser availability:** no Chromium-family executable is installed in this sandbox. The focused Playwright collection was skipped locally; real-browser verification is from CI Edge.

### Screenshot evidence and remaining verification

`T53_STEP1_SCREENSHOT_MANIFEST.json` remains `AUTOMATED_CAPTURED_IN_CI; VISUAL_REVIEW_UNVERIFIED`, with `imagesViewed: false`. It records screenshot provenance from historical run `50600430541`, source head `b1bd48b2f701d16412436ae75c8d0d3cd5ee5cd7`: the `stage-a-review` artifact reported four `/scene` viewport images and a contact sheet, while T49 reported eight `/desk` captures. Retrieval of that artifact failed with EOF; the images were not retrieved or visually inspected. Later passing workflows do not constitute screenshot review, and no later screenshot artifact is claimed as inspected. Subjective appearance review remains **UNVERIFIED**.

The Windows native-adapter job passed, but Notepad focus/UIA exact-text readback remains **UNVERIFIED** on the headless runner. This is carried-over Step 0 evidence, outside the requested T-53 visual fixes.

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

**Record date:** 2026-12-11 UTC (authoritative; GitHub December 20 timestamps remain unreconciled). **Latest browser evidence:** GitHub Actions run [50632758211](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50632758211), exact head `dc3767c3de06be1f6b8aa88ffd0068a7fac6089f`. Browser: Microsoft Edge **159.0.4402.55** (`/usr/bin/microsoft-edge`, system). The dedicated T53-7 case passed on real Edge in all four surface/viewport combinations. `t50-command-bar.spec.mjs`: **3 passed** (2 existing T50 cases plus T53-7). Real-browser suite: **94 passed, 0 failed, 0 skipped**. The full Node.js test-suite job and all five flake-hunt jobs passed; its exact TAP count is **UNVERIFIED** because the run log was unavailable (EOF).

### Fixture and assertions

Added the separate test **T53-7: exact git, unsupported, and owner-approval phrases return truthful receipts on both command bars** to `tests/e2e/t50-command-bar.spec.mjs`, preserving all existing T50 samples/assertions. It reuses `startT44Ui({ withRepo: true })`: isolated temporary Git repository/data directory, local test app, and no backend. For each phrase it checks both `/scene` and `/desk` at **1280×720** and **768×1024**. `git status`'s verified flag is compared with an independent `git status --porcelain=v1` read from the fixture repo. The other phrases assert no action/authorization, no operation-ledger growth, refusal/non-completion wording, and receipt-to-visible-answer parity. No production source was changed. T53-7 itself does not type into Notepad, create reminders, or operate the owner machine.

### Actual browser receipts and displayed replies

The following actual CI records were captured from all **12** phrase/surface/viewport submissions in latest run `50632758211` on head `dc3767c3de06be1f6b8aa88ffd0068a7fac6089f`. For each phrase the receipt fields and summary below were identical across both surfaces and both viewport sizes; only the UI's surface-specific suffix differs. The Git fixture read was ` M src/phase.js\n` (one modified file in the temporary repo).

| Exact phrase | Actual receipt fields | Actual receipt summary | `/scene` visible reply, at both viewports | `/desk` visible reply, at both viewports |
| --- | --- | --- | --- | --- |
| `git status` | `routeKind=git`; `actionInvoked=git.status_detailed`; `ecpDecision=allow`; `verified=true`; `authorizesExecution=false`; `result=null` | `Repository read: git: main @ 465b1f0 · 1 changed (verified)` | `Repository read: git: main @ 465b1f0 · 1 changed (verified) (git) [deterministic]` | `Repository read: git: main @ 465b1f0 · 1 changed (verified) [deterministic]` |
| `make me a sandwich` | `routeKind=unsupported`; `actionInvoked=null`; `ecpDecision=not_applicable`; `verified=false`; `authorizesExecution=false`; `result=null` | `Unsupported command: “make me a sandwich”. I can't do that yet; missing capability: no deterministic handler is registered. No action was run.` | `Unsupported command: “make me a sandwich”. I can't do that yet; missing capability: no deterministic handler is registered. No action was run. (unsupported) [deterministic]` | `Unsupported command: “make me a sandwich”. I can't do that yet; missing capability: no deterministic handler is registered. No action was run. [deterministic]` |
| `type this in notepad hello` | `routeKind=unsupported`; `actionInvoked=null`; `ecpDecision=not_applicable`; `verified=false`; `authorizesExecution=false`; `result={completed:false,status:approval_required}` | `Guarded typing needs an active owner-confirmed Notepad approval. Open the intended Notepad window and arm that exact window for a short timed window first. No text was sent.` | `Guarded typing needs an active owner-confirmed Notepad approval. Open the intended Notepad window and arm that exact window for a short timed window first. No text was sent. (unsupported) [deterministic]` | `Guarded typing needs an active owner-confirmed Notepad approval. Open the intended Notepad window and arm that exact window for a short timed window first. No text was sent. [deterministic]` |

These records establish the requested conditions in the isolated fixture: Git read verification was true only alongside the real fixture Git read; the unsupported phrase invoked no action and made no completion claim; and typing was refused for lack of owner-confirmed approval, with no typing action invoked and no text sent.

### Validation, limitations, and CI history

`node --check tests/e2e/t50-command-bar.spec.mjs`, the focused embedded workflow-publisher Python syntax check, and `git diff --check` passed. Focused `tests/desk-1.test.js` plus `tests/real-browser-harness.test.js`: **64 passed, 0 failed, 0 skipped**. The local focused Playwright command collected the T53-7 case but skipped it because no Chromium-family executable is installed; a local Playwright Chromium install attempt failed when the browser CDN connection reset. Thus the browser evidence above is from real Edge on CI, not local execution.

Historical run [50629638544](https://github.com/Rahulrr324/A.P.E.X/actions/runs/50629638544) passed T53-7 but had an unrelated T-41 browser timeout. The latest run cited above passed the full browser suite and supersedes that workflow status. No T-38/T-39/T-41 tests or reports were edited. Screenshot appearance, visual acceptance, and owner-hardware behavior remain **UNVERIFIED**.
