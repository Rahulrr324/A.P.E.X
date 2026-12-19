# T-53 Progress

**Branch:** `arena/8cc53870-a-p-e-x`  
**Base:** `12089b27db1369888efeee865797bb18203c7c92`

## Step 0 — preserved follow-up patches

**Status: done locally; push/PR and CI observation pending.**

- Daemon stop requires both cleared daemon state and a dead PID; `P3-DAEMON-REAL-LIFECYCLE` was run 50 consecutive times in this session: 50/50 green. Its test source is untouched. The supplied mutation-race reproduction figures (8/8 old condition, 0/8 fixed condition) are preserved as historical evidence, not claimed as a rerun here.
- `/desk` approval-stage mapping now follows ECP `allow` / `deny` vocabulary.
- WinForms SendInput/UIA proof added; Linux dry-run reported Notepad `UNVERIFIED` and did not exercise Windows proof execution.
- Supplied historical `/desk` probe and merge report are saved with provenance in `reports/`.
- Syntax: `node --check` passed for 724 JS/MJS files. Generated `SCENE_CLIENT` and `DESK_CLIENT` parsed with `new Function`.
- Affected tests: 199/199 pass (UI server, scene gates, daemon file); 50/50 lifecycle repetitions pass.
- Full suite: 5,022 tests / 759 suites / 5,020 pass / 0 fail / 2 skipped.
- Browser: UNVERIFIED. Playwright's browser download from `cdn.playwright.dev` failed due connection reset. A Chromium package from npm was unpacked, but it cannot launch because the environment lacks `libnspr4.so`, `libnss3.so`, and `libnssutil3.so`; outbound access does not include Debian package hosts. No screenshots or current-head browser measurements were captured.
- Windows SendInput/WinForms and real Notepad execution remain UNVERIFIED on this Linux host.

## Step 1 — Iron Man Look

**Next.** Start with `/scene`, then `/desk`. Inspect and implement missing visual requirements, add measured browser gates, and save four-viewport probe and screenshot manifest. Chromium/OS library availability is the current blocker for real-browser measurements.

## Step 2 — Desktop shell

**Queued; do not start until reviewer go-ahead after Step 1.**

## Blockers

- Current browser execution is blocked by missing NSS/NSPR system libraries, and installing them from Debian hosts is outside the sandbox's permitted outbound hosts. Do not mark UI as verified unless Chromium is available and the real browser suite passes.
- Windows-only proof is not runnable on this host.
- GitHub CI/PR status is pending the Step 0 push.
