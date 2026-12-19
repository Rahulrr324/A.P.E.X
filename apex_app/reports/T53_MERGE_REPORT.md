# T-53 preserved follow-up — merge report

**Source:** patch text supplied in the task; original branch `arena/c4691a2f-a-p-e-x`; base `12089b27db1369888efeee865797bb18203c7c92`.  
**Current work branch:** `arena/8cc53870-a-p-e-x`.

Historical measurements below were supplied in the patch/report. Current-session verification is explicitly identified separately.

## Preserved changes

- `src/daemon/daemon.js` already has the stop-lifecycle guard `!after.running && !isAlive(state.pid)`. The supplied report records pre-fix mutation reproduction of 8/8 stale stops, post-fix 0/8, and 50/50 green runs of the untouched `P3-DAEMON-REAL-LIFECYCLE` test. In this session the focused lifecycle test passed 50 consecutive runs. The old-condition mutation reproduction was not rerun.
- `src/ui/server.js` now maps ECP `allow` to `approve: done`, `deny` to `approve: refused`, and non-applicable/unknown/absent decisions to `approve: not-needed`.
- `tools/windows-sendinput-check.mjs` now attempts a WinForms TextBox proof after a Notepad-chain failure. It uses UIA process-name/title/class discovery, user32 `SendInput`, and UIA readback, and stores the result under `winformsProof`. This is separate from Notepad; real Notepad remains UNVERIFIED if its own chain fails.
- `reports/t53-item2b-probe.json` records the supplied `/desk` probe. Its timestamp and captured result are historical evidence from the supplied patch, not a browser run performed in this session.

## Current-session verification

- `node --check`: 724 JavaScript/MJS files passed.
- Generated UI clients `SCENE_CLIENT` and `DESK_CLIENT`: both parsed with `new Function`.
- Affected tests: 199/199 passed (UI server, daemon lifecycle file, and stage-A scene gates).
- Daemon lifecycle test: 50/50 consecutive focused runs passed; test source untouched.
- Full Node suite: **5,022 tests / 759 suites / 5,020 pass / 0 fail / 2 skipped** (duration 1,570,561.55 ms).
- Browser suite: **not run**. The Playwright download from `cdn.playwright.dev` failed with `ECONNRESET`. An npm-distributed Chromium was unpacked, but launch failed due missing OS libraries `libnspr4.so`, `libnss3.so`, and `libnssutil3.so`. Current UI is **UNVERIFIED**; no current-head screenshot or browser measurement is claimed.
- Windows WinForms proof and real Notepad typing: **UNVERIFIED** on this Linux host. Linux dry-run only confirms the script reports non-Windows UNVERIFIED.

## Historical measurements supplied with the patch

- Node: 5,022 tests / 759 suites / 5,020 pass / 0 fail / 2 skipped.
- Browser: 89 passed / 0 failed.
- CI: run `50440352707` reported success for `953a8a7`; run `50454717757` on `12089b2` was reported in progress with conclusion unavailable; run `50079321245` is historical failure evidence.
- WinForms Windows execution and real Notepad typing were reported pending/UNVERIFIED.

Those historical CI/browser results are not current-branch conclusions. The current branch push, PR, and CI verdicts are pending.
