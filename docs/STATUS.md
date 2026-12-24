# APEX Status

Truth ledger per `docs/APEX_MASTER_BUILD_SPEC.md` Section 5.8. Status words are
only **built / verified / broken / blocked**. "CI green" is not verified;
verified requires an owner-run report under `reports/laptop/<date>-<sha>/`.
Anything not observed in a run is written NOT RUN — never inferred, never a
percentage.

## Current state (M0 reconciliation, 2026-12-24)

**APEX core** — built · `apex_app` Node test suite passes (exact counts below,
re-run on the cloud runner at M0); NOT verified (no owner-laptop report yet).

**Desktop shell** — built · `apex_desktop` unit tests pass 52/52; window and
single-instance smoke NOT RUN in the M0 Linux sandbox (no Electron binary
installed); Windows interactive smoke NOT RUN (no Windows session available).

**UI v3** — built · browser suite passes 96/96; real-GPU frame rate NOT RUN
(headless SwiftShader measurements only); honest conversation-turn screenshot
NOT RUN (no recorded conversation turn exists).

**C++ research (stark/)** — built · CTest NOT RUN in the M0 sandbox run;
must remain present in CI.

**Voice, microphone, overlay, Council, Evolution Lab, Workshop, Presence
Mesh, Sentinel** — NOT built in M0; forbidden before M2 is verified
(spec Section 11).

## Exact suite totals (fresh M0 re-run, 2026-12-24, cloud runner)

Base: `6c00176` (v3 head) + M0 working tree (docs, archive moves, two new
script files, package.json script entries; no product code changed).

| Suite | Command | Result |
|---|---|---|
| Syntax guard | `cd apex_app && npm run test:syntax` | 49/49 tests pass; then `node tools/check-syntax.mjs` — 677 .js/.mjs files parse, served UI client parses |
| Node suite | `cd apex_app && npm test` | 5061 tests / 5059 pass / 0 fail / 2 skipped |
| Browser suite | `npx playwright test --project=chromium --workers=2` | 96 passed (5.0m) |
| Desktop unit | `cd apex_desktop && node --test tests/index.js` | 52 pass / 0 fail |
| Laptop verify | `cd apex_desktop && npm run verify:laptop` | PASS 3 · FAIL 0 · NOT RUN 10 — report `reports/laptop/2026-12-24-6c00176/result.json` (desktop unit PASS, offline UI snapshot PASS, lockdown latch PASS; Electron smokes NOT RUN here: binary not installed in sandbox; interactive tray/hotkey/autostart/overlay/close-to-tray/clean-quit NOT RUN: need a human session; Notepad proof NOT RUN: Windows-only; Ollama probe NOT RUN: none answering) |

CI on PR #9 at `6c00176`: run `51599507300`, 9/9 green. M0 will re-run CI on
push; the new run's outcome is recorded in the PR, not here.

## What M0 changed

- `docs/APEX_MASTER_BUILD_SPEC.md` added (the only spec; it wins on conflict).
- Old root PDFs/DOCX and progress/workflow Markdown moved to `docs/archive/`
  with the superseded banner line (binaries carry it via `docs/archive/README.md`).
- Syntax guard added to the test script (spec Section 8 M0): `test:syntax` now
  also runs `node tools/check-syntax.mjs` — `node --check` on every
  `.js`/`.mjs` in `src/`, `tests/`, `tools/`, `bin/` plus `playwright.config.mjs`,
  and a parse of the served UI client. Ledgered as L-164 (stronger).
- `cd apex_desktop && npm run verify:laptop` added (spec Section 10) and
  documented in `README.md`.

## Next

M1 has not started. Per the spec it begins only after M0 exit: this ledger
exists with exact totals, the archive is in place, the syntax guard is in the
test script, and `verify:laptop` is runnable.
