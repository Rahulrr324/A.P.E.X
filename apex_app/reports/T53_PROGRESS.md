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

**Status: implementation checkpoint pushed, not review-ready.** Commit `d803c65560f85d230add87704196a086b592e213` is on the branch and PR #6 remains open. `/scene` received the first pass; `/desk` now reads persona identity on the document root so the canvas and inherited palette share the resolver's real signal. CI exposed real-browser failures after that checkpoint; corrective working-tree changes are in progress and this is not ready to merge.

- `/scene`: added identity palette/structure mappings and live per-identity ring speeds, Core state-label/cell rings, a real active-run-only ULTRON signal, listening-ports + mission + attention modules, and a stored-Workshop topology viewer with pointer/keyboard controls. Missing or historical-only signals do not invent a persona; past `runCount` is not treated as a currently running routine.
- `/desk`: palette CSS consumes the authoritative identity on `<html>`; no manual identity selector was introduced.
- Tests: updated only assertions whose accepted state/count/palette/module inventory changed; details and old/new assertion evidence are in L-160 of `reports/TEST_CHANGE_LEDGER.md`. Existing EDITH calmer/structure gate remains; VISION now has its own equivalent gate.
- Syntax: `node --check` passed for 724 JS/MJS files and generated scene/desk clients parsed before the checkpoint. Current corrective edits also pass `node --check` for touched JS/MJS files.
- Focused checks before browser CI: 296/296 scene, desk, UI-server, process-port, daemon mapping and Workshop tests passed. After follow-up fixes, standing-order + scene gate + desk focused suites passed **236/236**; all identity pairs also passed a structural-difference check.
- Full Node suite on checkpoint `d803c65`: **5,023 tests / 759 suites / 5,021 pass / 0 fail / 2 skipped** (duration 1,540,372 ms).
- Post-correction local full Node suite exited 0: **5,024 tests / 760 suites / 5,022 pass / 0 fail / 2 skipped** (duration 1,546,902 ms). This includes the new live active-run regression test. The touched syntax checks and focused scene/standing-order tests also pass. Browser layout remains unverified locally.
- Current four-target probe is recorded under `t53Current` in `reports/t52-layout-probe.json`; all real browser measurements are explicitly null/UNVERIFIED. `reports/T53_STEP1_SCREENSHOT_MANIFEST.json` lists eight expected `/scene` and `/desk` screenshots, all `NOT_CAPTURED`; no image was viewed.
- Real-browser gates remain UNVERIFIED locally. Chromium cannot launch in this environment due missing NSS/NSPR libraries. No current `/scene` or `/desk` viewport measurements/screenshots have been made. Do not describe screenshots as viewed or treat the historical T-52 probe as current evidence.
- Four-target `/scene` browser list is desktop 1600x900, laptop 1280x720, tablet 768x1024, and phone 390x844. Browser gate coverage includes load time, fps, overflow/page scroll, contrast, console errors, reduced motion, and screenshot production.
- ULTRON requires explicit `running: true`; no inference from `runCount` is permitted. The checkpoint producer omitted that active-run field; the current corrective working tree adds in-memory active-run tracking to `StandingOrdersEngine.list()` and a deferred-execution regression test. The signal is false outside an in-flight invocation.
- PR run `50569031300` on `d803c65` failed five browser flake runs; recurring failures included laptop Core-to-rail ratio `0.913`, laptop document height `782px/720px`, tablet sound control at `x=778` in a 768px viewport, pairwise identity shape differences, and unavailable active-run signal.
- Follow-up PR run `50572682509` on `b956270` had five failed browser flake runs: tablet Core-to-rail area ratio `0.712`, the ULTRON test awaiting the invoke response before observing an active run, and a stale ENGAGED expectation for `data-accent="red"` instead of semantic key `engaged`. One unrelated T-40 attempt also flaked once. The Windows native adapter job passed; Notepad UIA proof remains UNVERIFIED.
- PR run `50573643266` on `0dddb67` passed its full Node suite and Windows native adapter job. Tablet/Core ratio and ENGAGED accent failures were absent; all five browser flake runs still failed on the ULTRON DOM assertion because the very fast invocation completed between API observation and the subsequent page refresh. The captured, real server-authored active snapshot is now fed through the page's ordinary `applyIdentity` renderer, then the live signal is confirmed to clear after invocation.
- Current-head run `50574559438` on `61d9504` concluded success: full Node suite, dedicated real-browser job, all five repeated browser attempts, and Windows native-adapter job passed. T31 annotation records 1600x900, 1280x720, and 390x844 checks with no overflow/errors; the HUD audit checked 5,663 text runs with zero contrast violations. Stage A reported a harness-only false failure because `quiet` deliberately aliases JARVIS/classic but the judge required unique accents for all seven IDs.
- Commit `a97fb6d` exempts only the intentional `quiet` alias from accent uniqueness while retaining 21 pairwise structural comparisons; a direct test was added. Focused scene/standing-order suite passes **183/183**. Run `50575962450` verified the correction: full Node suite, dedicated real-browser job, Stage A `/scene` walk, Windows native-adapter job, and four of five flake attempts passed. Scene-walk annotation reported 21 identity pairs, minimum five structural differences, and measurements at desktop/laptop/tablet/phone. The run failed on one unrelated T-39 timeout; failed-job rerun was rejected by GitHub. A report-only push started run `50577256044`: all five flake attempts, Windows, full Node suite, and Stage A scene walk passed, but the dedicated real-browser job failed T-41 because its locator for a staged candidate matched nested list rows and found two Verify buttons (strict-mode violation). The same ambiguous descendant-row selector pattern appears in T-39. Corrective test edits now scope candidate locators to direct `#ws-candidates > li` children; this latest fix still needs current-head CI. No hosted screenshots were viewed; an artifact download attempt failed with EOF, so visual screenshot review remains UNVERIFIED.

## Step 2 — Desktop shell

**Queued; do not start until reviewer go-ahead after Step 1.**

## Blockers / next steps

1. The full Node suite and four-target Stage A scene walk passed on `d00989a`; T31/HUD checks also passed there, but the main browser suite hit a strict-mode failure in T-41 before publishing a passing real-browser result.
2. Candidate selection in T-39/T-41 now uses direct child rows (`#ws-candidates > li`) rather than descendant `li` matching, removing the ambiguous nested-row match. Push this correction and verify fresh current-head CI, including the real-browser job and five repeated attempts. The prior run's five flake jobs passed; current screenshots remain unreviewed. Local browser remains blocked by missing NSS/NSPR libraries.
3. Preserve `t53Current` probe and screenshot manifest as UNVERIFIED until actual current-head images and measurements exist; do not use T-52 evidence as a substitute.
4. Keep PR #6 open and do not merge. Any further push is only to `arena/8cc53870-a-p-e-x`; Step 2 remains deferred until reviewer go-ahead.
5. Windows-only proof remains UNVERIFIED unless real interactive Windows UIA/SendInput readback is available.
