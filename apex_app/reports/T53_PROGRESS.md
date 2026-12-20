# T-53 Progress

**Branch:** `arena/8cc53870-a-p-e-x`  
**Base:** `12089b27db1369888efeee865797bb18203c7c92`
**PR:** #6 is open. No merge performed.

## Step 0 — preserved follow-up patches

**Status: pushed in commit `2a0fdbd5dde91d86887613db3b4bf9252d161631`; CI observed.**

- Daemon stop requires both cleared daemon state and a dead PID; `P3-DAEMON-REAL-LIFECYCLE` was run 50 consecutive times in this session: 50/50 green. Its test source is untouched. The supplied mutation-race reproduction figures (8/8 old condition, 0/8 fixed condition) are preserved as historical evidence, not claimed as a rerun here.
- `/desk` approval-stage mapping follows ECP `allow` / `deny` vocabulary.
- WinForms SendInput/UIA proof was added. Current-head Actions run `50517121001` succeeded, but Notepad could not be shown/focused and WinForms UIA readback missed the exact text; both proof results remain **UNVERIFIED**. Toast was not shown on the headless runner.
- Supplied historical `/desk` probe and merge report are saved with provenance in `reports/`.
- Before Step 1 edits, syntax passed for 724 JS/MJS files and generated `SCENE_CLIENT`/`DESK_CLIENT` parsed. Focused Step 0 tests passed 199/199. Full Node suite passed 5,022 tests / 759 suites / 5,020 pass / 0 fail / 2 skipped.
- Browser: UNVERIFIED. Playwright's browser download from `cdn.playwright.dev` failed due connection reset. A Chromium package from npm was unpacked, but it cannot launch because the environment lacks `libnspr4.so`, `libnss3.so`, and `libnssutil3.so`; outbound access does not include Debian package hosts. No current-head screenshots or browser measurements were captured.

## Step 1 — Iron Man Look

**Status: Step 1 implementation and automated CI gates pass on source commit `6dd61a0`; PR #6 remains open and unmerged.** `/scene` and `/desk` identity/layout changes are verified by the current-head real-browser CI and the four-viewport Stage A scene walk. The screenshots were captured as CI artifacts but could not be downloaded (EOF) or visually inspected, so visual review remains explicitly unverified. Do not merge; Step 2 remains deferred pending reviewer go-ahead.

- `/scene`: added identity palette/structure mappings and live per-identity ring speeds, Core state-label/cell rings, a real active-run-only ULTRON signal, listening-ports + mission + attention modules, and a stored-Workshop topology viewer with pointer/keyboard controls. Missing or historical-only signals do not invent a persona; past `runCount` is not treated as a currently running routine.
- `/desk`: palette CSS consumes the authoritative identity on `<html>`; no manual identity selector was introduced.
- Tests: updated only assertions whose accepted state/count/palette/module inventory changed; details and old/new assertion evidence are in L-160 of `reports/TEST_CHANGE_LEDGER.md`. Existing EDITH calmer/structure gate remains; VISION now has its own equivalent gate.
- Syntax: `node --check` passed for 724 JS/MJS files and generated scene/desk clients parsed before the checkpoint. Current corrective edits also pass `node --check` for touched JS/MJS files.
- Focused checks before browser CI: 296/296 scene, desk, UI-server, process-port, daemon mapping and Workshop tests passed. After follow-up fixes, standing-order + scene gate + desk focused suites passed **236/236**; all identity pairs also passed a structural-difference check.
- Full Node suite on checkpoint `d803c65`: **5,023 tests / 759 suites / 5,021 pass / 0 fail / 2 skipped** (duration 1,540,372 ms).
- Post-correction local full Node suite exited 0: **5,024 tests / 760 suites / 5,022 pass / 0 fail / 2 skipped** (duration 1,546,902 ms). This includes the new live active-run regression test. The touched syntax checks and focused scene/standing-order tests also pass. Browser layout remains unverified locally.
- `t53Current` in `reports/t52-layout-probe.json` remains the local probe and is still null/UNVERIFIED; it is not replaced by CI annotation data. On CI run `50578574106`, the Stage A scene walk passed at desktop 1600x900, laptop 1280x720, tablet 768x1024, and phone 390x844. Published live measurements: Core diameters 504/403/307/218px, area ratios 1.279/1.289/1.707/2.185, fps 55/60/59/59, boot 1069/1031.4/1067.7/973.1ms respectively; the identity judge checked 21 pairs with at least five structural fields differing. CI reports the scene walk and screenshot-build steps succeeded.
- The same current-head real-browser job passed T31 checks at 1600x900, 1280x720, and 390x844 with zero console/page errors and no horizontal overflow; the HUD audit checked 5,726 text runs with zero contrast violations. T49 `/desk` live + unavailable-state captures and parity measurements passed at the same four requested target sizes.
- CI artifacts contain the four `/scene` viewport images and `/desk` live/unavailable screenshots. Artifact downloads returned EOF, so none were retrieved or visually reviewed. `reports/T53_STEP1_SCREENSHOT_MANIFEST.json` records capture as CI artifact evidence while retaining `imagesViewed: false` and visual-review status UNVERIFIED. Local browser remains unavailable because this environment lacks NSS/NSPR libraries. Do not substitute the historical T-52 probe for the current-head CI measurements.
- Four-target `/scene` gates cover core/header/module sizing, load time, fps, overflow/page scroll, live signal, accessibility/interactivity, identity structure, and screenshot production. Automated browser acceptance is verified in CI; subjective visual appearance remains unreviewed.
- ULTRON requires explicit `running: true`; no inference from `runCount` is permitted. The checkpoint producer omitted that active-run field; the current corrective working tree adds in-memory active-run tracking to `StandingOrdersEngine.list()` and a deferred-execution regression test. The signal is false outside an in-flight invocation.
- PR run `50569031300` on `d803c65` failed five browser flake runs; recurring failures included laptop Core-to-rail ratio `0.913`, laptop document height `782px/720px`, tablet sound control at `x=778` in a 768px viewport, pairwise identity shape differences, and unavailable active-run signal.
- Follow-up PR run `50572682509` on `b956270` had five failed browser flake runs: tablet Core-to-rail area ratio `0.712`, the ULTRON test awaiting the invoke response before observing an active run, and a stale ENGAGED expectation for `data-accent="red"` instead of semantic key `engaged`. One unrelated T-40 attempt also flaked once. The Windows native adapter job passed; Notepad UIA proof remains UNVERIFIED.
- PR run `50573643266` on `0dddb67` passed its full Node suite and Windows native adapter job. Tablet/Core ratio and ENGAGED accent failures were absent; all five browser flake runs still failed on the ULTRON DOM assertion because the very fast invocation completed between API observation and the subsequent page refresh. The captured, real server-authored active snapshot is now fed through the page's ordinary `applyIdentity` renderer, then the live signal is confirmed to clear after invocation.
- Current-head run `50574559438` on `61d9504` concluded success: full Node suite, dedicated real-browser job, all five repeated browser attempts, and Windows native-adapter job passed. T31 annotation records 1600x900, 1280x720, and 390x844 checks with no overflow/errors; the HUD audit checked 5,663 text runs with zero contrast violations. Stage A reported a harness-only false failure because `quiet` deliberately aliases JARVIS/classic but the judge required unique accents for all seven IDs.
- The `a97fb6d` scene-judge correction exempts only the intentional `quiet` alias while retaining all 21 pairwise structure checks; focused scene/standing-order tests pass **183/183**. Subsequent run `50577256044` found an actual test-harness bug in T-41 (candidate locator matched nested `li` rows and produced two Verify buttons). T-39 had the same selector pattern; both now scope to direct `#ws-candidates > li` rows.
- Latest source commit `6dd61a0d6436fbd2b6c57bf2542b904aa98f9a71` passed current-head Actions run `50578574106`: full Node suite; real-browser verification including T-39/T-41; Stage A four-viewport `/scene` walk; all five independent flake attempts (89 tests each, 0 flaky/0 failed); and Windows native-adapter checks. The T31/HUD annotations report no overflow/errors and zero contrast violations. PR checks are green and merge state is CLEAN.
- CI produced scene and desk screenshots, but the GitHub artifact download redirected to `productionresultssa12.blob.core.windows.net` and failed EOF. None were viewed. The manifest now records `CAPTURED_IN_CI_ARTIFACT_NOT_RETRIEVED`; `imagesViewed` remains false, and appearance review remains UNVERIFIED.

## Step 2 — Desktop shell

**Queued; do not start until reviewer go-ahead after Step 1.**

## Blockers / next steps

1. Automated Step 1 CI acceptance is green on source commit `6dd61a0` (run `50578574106`), including full Node suite, real-browser T31/T32/T39/T41/T49 checks, Stage A scene walk at all four requested viewports, and five clean flake attempts.
2. Optional remaining evidence task: visually inspect the current CI screenshot artifacts. Retrieval failed with EOF; keep the manifest's `imagesViewed: false` and visual-review status UNVERIFIED until the images are actually obtained and seen. `t53Current` remains the local probe (UNVERIFIED) and must not be mistaken for CI measurements.
3. Keep PR #6 open and do not merge. Step 2 remains deferred until reviewer go-ahead.
4. Windows-only interactive UIA/SendInput readback remains UNVERIFIED even though the Windows native-adapter job passed.
