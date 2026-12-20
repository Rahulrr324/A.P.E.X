# T-53 Progress

**Branch:** `arena/8cc53870-a-p-e-x`  
**Base:** `12089b27db1369888efeee865797bb18203c7c92`
**PR:** #6 is open; last reported merge state `CLEAN`. No merge performed.

## Step 0 — preserved follow-up patches

**Status: pushed in commit `2a0fdbd5dde91d86887613db3b4bf9252d161631`; CI observed.**

- Daemon stop requires both cleared daemon state and a dead PID; `P3-DAEMON-REAL-LIFECYCLE` was run 50 consecutive times in this session: 50/50 green. Its test source is untouched. The supplied mutation-race reproduction figures (8/8 old condition, 0/8 fixed condition) are preserved as historical evidence, not claimed as a rerun here.
- `/desk` approval-stage mapping follows ECP `allow` / `deny` vocabulary.
- WinForms SendInput/UIA proof was added. Current-head Actions run `50517121001` succeeded, but Notepad could not be shown/focused and WinForms UIA readback missed the exact text; both proof results remain **UNVERIFIED**. Toast was not shown on the headless runner.
- Supplied historical `/desk` probe and merge report are saved with provenance in `reports/`.
- Before Step 1 edits, syntax passed for 724 JS/MJS files and generated `SCENE_CLIENT`/`DESK_CLIENT` parsed. Focused Step 0 tests passed 199/199. Full Node suite passed 5,022 tests / 759 suites / 5,020 pass / 0 fail / 2 skipped.
- Browser: UNVERIFIED. Playwright's browser download from `cdn.playwright.dev` failed due connection reset. A Chromium package from npm was unpacked, but it cannot launch because the environment lacks `libnspr4.so`, `libnss3.so`, and `libnssutil3.so`; outbound access does not include Debian package hosts. No current-head screenshots or browser measurements were captured.

## Step 1 — Iron Man Look

**Status: implementation in progress; not yet checkpointed.** `/scene` received the first pass; `/desk` now reads persona identity on the document root so the canvas and inherited palette share the resolver's real signal. `/desk` otherwise remains largely its existing DESK-1 design pending the browser gates/review.

- `/scene`: added identity palette/structure mappings and live per-identity ring speeds, Core state-label/cell rings, a real active-run-only ULTRON signal, listening-ports + mission + attention modules, and a stored-Workshop topology viewer with pointer/keyboard controls. Missing or historical-only signals do not invent a persona; past `runCount` is not treated as a currently running routine.
- `/desk`: palette CSS consumes the authoritative identity on `<html>`; no manual identity selector was introduced.
- Tests: updated only assertions whose accepted state/count/palette/module inventory changed; details and old/new assertion evidence are in L-160 of `reports/TEST_CHANGE_LEDGER.md`. Existing EDITH calmer/structure gate remains; VISION now has its own equivalent gate.
- Syntax: `node --check` passed for 724 JS/MJS files; generated scene and desk clients parse. (A final syntax pass remains after the most recent contrast CSS adjustment.)
- Focused checks: 296/296 scene, desk, UI-server, process-port, daemon mapping and Workshop tests passed.
- Full suite: the first attempt found one regression (identity source surfaced client-shaped presentationMode); that signal path was removed and the explicit-running tests pass. The final full run passed **5,023 tests / 759 suites / 5,021 pass / 0 fail / 2 skipped** (duration 1,540,372 ms). This run includes the contrast-focused CSS adjustment.
- Current four-target probe is recorded under `t53Current` in `reports/t52-layout-probe.json`; all real browser measurements are explicitly null/UNVERIFIED. `reports/T53_STEP1_SCREENSHOT_MANIFEST.json` lists eight expected `/scene` and `/desk` screenshots, all `NOT_CAPTURED`; no image was viewed.
- Real-browser gates remain UNVERIFIED locally. Chromium cannot launch in this environment due missing NSS/NSPR libraries. No current `/scene` or `/desk` viewport measurements/screenshots have been made. Do not describe screenshots as viewed or treat the historical T-52 probe as current evidence.
- Four-target `/scene` browser list is being expanded to desktop 1600x900, laptop 1280x720, tablet 768x1024, and phone 390x844. Any local/CI browser result must still be checked for load time, fps, overflow/page scroll, contrast, console errors, reduced motion, and screenshot production.
- ULTRON currently requires an explicit `running: true` in the standing-order reading. The current `StandingOrderService.list()` does not expose an active-run field, so ULTRON can remain unavailable from that producer until it supplies a real signal; no inference from `runCount` is permitted.

## Step 2 — Desktop shell

**Queued; do not start until reviewer go-ahead after Step 1.**

## Blockers / next steps

1. Wait for the full Node suite; fix any failures and rerun affected tests. Do not commit unexecuted code.
2. Confirm the four-viewport browser workflow on current code. Local browser is blocked by missing system libraries; if hosted CI does not provide usable measurements/artifacts, report UI UNVERIFIED rather than synthesizing values or screenshots.
3. Save a current T-53 probe/screenshot manifest with explicit unavailable fields if browser evidence cannot be captured; preserve the historical T-52 probe rather than relabeling it.
4. Complete the required report, commit and push only to `arena/8cc53870-a-p-e-x`, update this progress file, and stop before Step 2.
5. Windows-only proof remains UNVERIFIED unless a real interactive Windows UIA/SendInput run proves it.
