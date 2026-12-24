# APEX Status

Truth ledger per `docs/APEX_MASTER_BUILD_SPEC.md` Section 5.8. Status words are
only **built / verified / broken / blocked**. "CI green" is not verified;
verified requires an owner-run report under `reports/laptop/<date>-<sha>/`.
Anything not observed in a run is written NOT RUN — never inferred, never a
percentage.

## Current state (M1 "The Loop", 2026-12-24)

**APEX core / ECP loop** — built · propose → approval → approve/deny → execute
→ verify proven end-to-end over HTTP in `apex_app/tests/m1-loop.test.js`
(13/13) and the full suite below. NOT verified (no owner-laptop report yet).

**One real local model** — built (gateway + `apex_app/tools/m1-model-eval.mjs`
20-question harness with TTFT / tokens-per-s / RAM-VRAM measurement and the
Section 4 latency gate). Measured eval NOT RUN in this sandbox: no Ollama
answers here. The run was executed and records `NOT_RUN` honestly in
`reports/m1/02-model-eval.json`; the exact laptop command is
`cd apex_desktop && npm run verify:laptop` (row `m1 model eval 20-question`)
or `cd apex_app && node tools/m1-model-eval.mjs` after
`ollama pull qwen2.5:3b`.

**One real approved action** — built · the full path (proposal, approval
surface `/api/approvals`, approve, deny, lockdown mid-action) is tested in
the harness with a verified store write as the executable action. The real
Notepad UI Automation run (10/10) is NOT RUN here: Windows-only. `verify:laptop`
now attempts it for real on win32 via `apex_app/tools/windows-sendinput-check.mjs`
(PASS only on a `VERIFIED: isolated Notepad` readback) and records NOT RUN
elsewhere with the reason.

**Taint and step-up** — built · end-to-end tests pass: model-origin proposals
are denied `ORIGIN_NOT_PERMITTED` (smuggled authority fields change nothing,
nothing is stored, nothing reports verified); lockdown release needs a typed
reason + confirmation and never resumes a task; with step-up configured the
UI token alone (and a wrong proof) is refused while the latch stays active.

**Boot honesty and Core states** — built · token required (401 without/with
wrong token), loopback-only bind, truthful health model area; precedence
table tested including a 2048-combination sweep proving reserved states
(dormant/listening/speaking) unreachable; killing the model server degrades
the Core within 2 s with the true reason now wired through a cached
Ollama-only availability probe (observed ~0.8 s against a stub server);
reconnect reconciles from a fresh `/api/state` read.

**Desktop shell** — built · unit tests 52/52; window/single-instance smoke
and all interactive rows (tray, hotkey, autostart, overlay, close-to-tray,
clean quit) NOT RUN in this Linux sandbox (no Electron binary, no Windows
session). Owner laptop run pending.

**UI v3** — built · browser suite below; real-GPU frame rate NOT RUN
(headless SwiftShader only); honest conversation-turn screenshot NOT RUN
(no recorded conversation turn exists). M2 has not started.

**C++ research (stark/)** — built · CTest NOT RUN in the M1 sandbox run;
must remain present in CI.

**Voice, microphone, overlay, Council, Evolution Lab, Workshop, Presence
Mesh, Sentinel** — NOT built; frozen per spec Section 11.

## Exact suite totals (fresh M1 re-run, 2026-12-24, cloud sandbox)

Tree: `35ae8c4` (main after PR #9 merge) + M1 changes on
`arena/2bf319e5-a-p-e-x` (spec doc fixes, model-probe product change gated to
Ollama backends, eval harness, loop tests, verify:laptop rows).

| Suite | Command | Result |
|---|---|---|
| Syntax guard | `cd apex_app && npm run test:syntax` | 49/49 tests pass; then `node tools/check-syntax.mjs` — 679 .js/.mjs files parse, served UI client parses |
| M1 loop tests | `node --experimental-vm-modules --test tests/m1-loop.test.js` | 13 pass / 0 fail |
| Node suite | `cd apex_app && npm test` | 5074 tests / 5072 pass / 0 fail / 2 skipped (an earlier sandbox run failed `stage-a-scene-gates` at load for missing `playwright` dev dependency; fixed by `npm ci --ignore-scripts`, file then 160/160) |
| Browser suite | `npx playwright test --project=chromium --workers=2` | 95 passed, 1 failed: T-43 hit the sandbox port-bind flake (`port … bound to loopback: 169.254.0.21`) under parallel workers and passes solo (1/1). T-51 initially failed on the first probe cut (extra mock calls); fixed by gating the probe to Ollama backends — passes in-suite |
| Desktop unit | `cd apex_desktop && node --test tests/index.js` | 52 pass / 0 fail |
| Laptop verify | `cd apex_desktop && npm run verify:laptop` | PASS 3 · FAIL 0 · NOT RUN 11 — report `reports/laptop/2026-12-24-35ae8c4/result.json` (Electron smokes + interactive rows NOT RUN here; Notepad UIA row NOT RUN: non-Windows; M1 eval row NOT RUN: no Ollama) |
| Model eval | `cd apex_app && node tools/m1-model-eval.mjs` | NOT RUN (exit 2, no Ollama answering) — `reports/m1/02-model-eval.json` |

CI on this M1 PR: see the PR checks (recorded there, not pre-claimed here).

## M1 exit checklist (spec Section 8)

- Laptop report PASS for the shell: NOT RUN (owner laptop; command ready).
- Eval file with measured numbers: NOT RUN (harness built and run; no Ollama
  in sandbox — no numbers invented).
- 10/10 real action runs (or documented fallback): harness fallback path
  verified end-to-end; real Notepad 10/10 NOT RUN (Windows laptop row added).
- Taint + step-up tests: done (`tests/m1-loop.test.js`).
- Core state tests: done (precedence table, reserved-state sweep, kill test).
- Screenshots + recording under `reports/m1/`: NOT RUN in this sandbox
  (existing v3 evidence: `apex_app/reports/evidence/apex-ui-v3/`).

## History

M0 (merged in PR #9, merge commit `35ae8c4`): master spec added, root PDFs/
progress docs archived to `docs/archive/`, syntax guard added to
`test:syntax`, `verify:laptop` added. M0 totals were: Node 5061/5059/0/2,
syntax 49/49 + 677 files, browser 96/96, desktop 52/52, verify:laptop
PASS 3 / FAIL 0 / NOT RUN 10; CI 9/9 on `67dc148`.

## Next

Owner pulls and runs `cd apex_desktop && npm run verify:laptop` on the laptop
(with Ollama + one pulled model for the measured rows). Any FAIL there is
fixed in isolation. M2 has not started.
