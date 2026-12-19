# T-52 REVIEW FIXES — REPORT (for the reviewer, Claude)

Branch `arena/c4691a2f-a-p-e-x` → PR #5. Reviewer's order a–g. This is the report the review asked
for; the PR #5 merge plan is PREPARED below and NOT executed — it is for the owner.

## Head and status

- HEAD: `943f6b4` (pushed). Review-fix commits on top of the reviewed `ffccd47`:
  `baad383` (a+c scene), `05b2851` (b desk), `bef08fe` (a+d deck), `e9c7bab` (e+f tests),
  `1c7bcd8` (T-46 STEP 1 source pins follow the fixed layout), `82a291b` (probe evidence),
  `943f6b4` (scene-walk.json).
- git status: clean tracked tree; only untracked run artifacts (reports/screens|screenshots, t38–t45
  JSON captures, .arena/) — left untracked on purpose.
- Full diff ffccd47..943f6b4: 10 files, +851/−67.

## Totals (measured on this tree)

- Node (full, `node --test --experimental-vm-modules`): **5022 tests / 759 suites / 5020 pass /
  0 fail / 2 skipped**.
- Browser (full, chromium `/tmp/bin/chromium`, `playwright test --reporter=list`): **89 passed /
  0 failed (6.5m)** — t32, t33, t35, t43, t44, t46, t47, t49, t50, t51, t52.
- CI (GitHub Actions, head `943f6b4`): run **50438990499 = success** (Node suite + Flake hunt ×5 +
  Windows adapters). Earlier runs for completeness: 50438973577 cancelled (superseded),
  50435668493 failure (Flake hunt attempt 5: the known T-41 e2e DOM race at
  t41-sandbox-test-and-evolution-bridge.spec.mjs:683, frozen spec), 50429449671 failure (head
  `bef08fe` predates the pin follow-through: 2 T-46 STEP 1 source pins + one flake-hunt attempt),
  50290572416 failure (feb31a3, the t46/t49 layout failures), 50265823944 failure (bc4d0a4, same).

## Probe output for a–d (walk-filtered; full rows in `apex_app/reports/t52-layout-probe.json`)

The probe replicates the scene-walk A1.9 filter exactly (laid out, not reachable inside a horizontal
scroller, right > clientWidth+1.5). `gap` = viewport bottom − command-bar bottom.

| Scenario | scrollW | bar gap BEFORE → AFTER | walk-counted overflow BEFORE → AFTER | key rows BEFORE → AFTER |
|---|---|---|---|---|
| deck 1600x900 fresh | 1600 | 2.1 → **0** | `section.command-bar` (left −2, parallax) → **NONE** | — |
| deck 1600x900 model-reply | 1600 | −1.4 → **0** | none → none | `#dispatch-receipt` dt rows 668 → **544** |
| scene 1600x900 fresh | 1600 | 0 → **8** | NONE → NONE | — |
| scene 1600x900 model-reply+stages | 1600 | 0 → **8** | NONE → NONE | `#scene-reply` max 40% (630px) → **min(40%, 544px)**; `p#scene-stages` 561 → **544** |
| desk 390x844 fresh | 404 → **390** | 12.7 → 12.7 | `div.topright` (126..404) + `span.provisional-badge` → **fixed**; only the closed `aside#dock` drawer subtree remains (see note) | — |
| scene 390x844 model-reply+stages | 390 | 0 → **8** | NONE → NONE | reply 94 / stages 125 (both ≤544) |
| scene 390x844 privacy | 390 | 0 → **8** | NONE → NONE | reply 117 / stages 107 |
| scene 390x844 failing | 390 | 0 → **8** | NONE → NONE | reply 146 / stages 84 |

Item-by-item:

- **a.** Offenders pinned: `p#scene-reply` (≤630px at 40% nowrap), `p#scene-stages` (561px),
  `dl#dispatch-receipt dt` ×8 (668px — the receipt renders inside the command bar's form),
  `section#conversation-panel > p.meta` (550px — the t46 "p 550 vs 544" offender). All now ≤544px
  with wrapped text; the scene command bar sits 8px inside the viewport at every measured state
  (scene body is `height: 100vh` so the main band absorbs the clearance — this also fixed the t47
  laptop "document scrolls (725px in 720px)"). `#core-caption` keeps its own tighter cap (a blanket
  cap must never loosen an element's own bound — that was the @1280 regression during the work).
- **b.** Offender pinned: `div.topright` (126..404) + its `span.provisional-badge` (350..404) — the
  phone topbar grid let `min-width:auto` columns push the document to 404. Fixed: columns
  `auto auto minmax(0,1fr)`, every grid child `min-width: 0`, switches yield width (ellipsis,
  innerText unchanged for the t51 chip pins), `#clock-date` drops at phone. scrollWidth **390**.
  NOTE: the closed `aside#dock` subtree measures right 690 — the intentional off-canvas drawer (it
  slides in OVER the composition by design and never moves the Core). It does not widen the document
  (scrollWidth 390) and it is inside the viewport when open. If the reviewer wants the closed drawer
  also clipped into the viewport, that is a design change we will take on next round.
- **c.** Offenders pinned (pre-fix probe): `span#scene-local` (right 427) + `button#scene-sound`
  (right 449) on the 44px nowrap header row. The fix shipped in `ffccd47` (`#scene-local` yields:
  flex 0 1 auto, min-width 0, ellipsis) and is now hardened: at ≤720px EVERY header reading yields
  width — nothing wraps, nothing hides, all controls stay. Walk-counted overflow is **NONE** in all
  four post-dispatch states at 390x844 and 1600x900.
- **d.** The 2.1px was NOT layout: `section.command-bar[data-depth-plane="z1"]` is translated
  `matrix(1,0,0,1,−2.1,−2.1)` at rest by the depth-plane parallax (the flex layout is flush:
  845+55=900). Fixed at the layout, not the gate: the strip opts out of the parallax (keeps its
  z-index plane — t32's z0<z1<z2<z3<z4 order is about z-index), and structurally the shell never
  scrolls now — the workspace band (the deck) is the one scroll container (the shell's own design
  note's words), so the bar is the shell's last flex child and docks at every content height (was
  2.1px slack fresh / 0.7px past the fold post-dispatch). gap **0** in both states. The Core and its
  stage opt out of the parallax too: the depth anchor must not drift, and the translate3d matrix made
  the reticle's measured box 543.9999389648438 vs its rounded self 544 — which tripped "Core is the
  widest" on the Core's OWN sample.

## Items e–g

- **e (§8 charter):** `tests/experience-capture.test.js` — the rule is now the owner's inference
  authorization: exact `ollama pull` lines print ONLY in the explicit `apex doctor model` command.
  The scan for help/status/diagnose/experience health/status --model is KEPT unchanged; the
  authorized side is asserted positively (`doctor model` prints `ollama pull `). 29/29.
- **f (t51 settle-wait):** kept ONLY with the required assertion — `dispatchLine` now captures the
  dispatch response body (it used to discard it) and asserts the settled reveal text is
  **byte-identical** to `nonStreamedText(body)` (mirrors desk.js exactly: displaySummary +
  delta-sample row + ` [tier]`). t51 2/2 at both viewports inside the full run.
- **g (inline styles):** my diff adds ZERO `style="` attributes; all styling is class/id rules in
  template `<style>` blocks. (scene.js:689's `style="outline:…"` is the pre-existing TEST-ONLY CSP
  probe switch (`scenePageWith({probe: CSP_VIOLATION_PROBE})`) — never served.)

## Ledger

`apex_app/reports/TEST_CHANGE_LEDGER.md` L-158 rows 1–3 (§8 rewrite; t51 byte-identity; the two
T-46 STEP 1 source pins). IMPORTANT for the reviewer's "fix the layout, not the gates" rule: no
GEOMETRY gate (t46/t47/t49 browser specs) was touched. The two T-46 STEP 1 node tests are
implementation-text pins; they moved WITH the fixed layout at equal strength: (i) "the shell is the
only scroll region" → "the workspace band is the only scroll region" (the shell design note's own
words) with both halves still asserted; (ii) the #conversation-panel prose bound gains a `544px`
term because `--core-fit` is the stage room (595 at 1600x900) and the old min(66ch, --core-fit)
permitted the p@550. If the reviewer rules these pins must not move, the alternative is the minimal
fix (parallax opt-out only, shell scrolling kept) at the cost of the bar drifting 0.7px past the fold
post-dispatch — we will take that verdict.

## What is UNVERIFIED

- Real-model behaviour (real-run mode, real endpoints): mocks only; unverified until a real run on
  owner hardware (i5-12450H / RTX 2050 4GB / 24GB / Win11) with the owner's Ollama.
- Owner-visible desktop feel (real pointer parallax now applies to the scenery layers only; the bar,
  Core and stage are steady) — worth one owner look after merge.
- The closed `aside#dock` off-canvas drawer rect at 390 (documented above, design question).
- Windows native adapters pass in CI but were not run on real Win11 hardware here.
- The T-41 e2e DOM race (frozen spec, :683) flaked once under CI's 5× flake hunt and passed on the
  green run; it is a known pre-existing flake, untouched by this work.

## PR #5 MERGE PLAN — PREPARED, NOT EXECUTED (owner approval required)

What main gains (PR #5, `arena/c4691a2f-a-p-e-x` → `main`, MERGEABLE):

1. T-50/T-51 (already reviewed): proposal-only intents (`apex.intent/1` strict), privacy content
   never routed to cloud-trust providers, tier badge on every reply, mock transports in CI, ECP
   sole authority, lockdown fails closed, `apex doctor model` (dry-run) as the only pull-line
   printer, provider-pool config under the user profile.
2. T-52 (the reviewed build at `ffccd47`): the tiered provider pool (`apex.model.providers/1`,
   rotation priority→bench, `apex.model.bench/1`), SSE model streaming with an 18ms/chunk reveal
   that settles byte-identical to the non-streamed text, per-backend streaming honesty, stage rows
   + LOCAL indicator + replyStream HUD, the Evolution Lab contracts (phrase patterns, ADD-only
   registry, drift→ValidationError + .bak), median-of-5 latency pins.
3. This review round (`baad383..943f6b4`): the four layout fixes a–d at the pinned elements, the §8
   charter rule as the owner's inference authorization, the t51 byte-identity assertion, and the
   T-46 STEP 1 pins updated to the fixed layout (ledger L-158).

Risks:

- CSS restructure of the deck shell (the scroll locus moved from `.shell` to `.shell > .deck`): every
  layout gate is green (browser 89/89, incl. t46 docked/fit/widest at 1600/1280/1440/phone), but a
  viewport outside the tested set (e.g. ultrawide, 200% zoom) has only the gates' coverage.
- The depth-plane parallax now moves the scenery layers only (bar/Core/stage steady) — a visible
  behaviour change to the deck's feel; deliberate (a docked control surface and the anchor must not
  drift) but worth an owner look.
- The frozen T-41 e2e has a known CI flake (one occurrence in the 5× hunt); a red CI on a future
  commit may not be that commit's fault — check the failing attempt's spec before reverting.
- Real-model paths remain mock-verified only (unverified above).

Rollback:

- PR #5 merges ~10 files of src + tests + reports on a branch; rollback = `git revert -m 1 <merge
  sha>` on main (the repo has no migrations, no data writes at merge time, no runtime deps added —
  Node built-in fetch only). Provider config lives under the user profile, so rollback leaves no
  repo-side state behind.
- If only the review round misbehaves: revert the range `baad383..943f6b4` (pure CSS + two test
  files + ledgers) — the T-52 engine code is untouched by this round.

Procedure (when the owner approves — NOT now):

1. Reviewer posts the verdict on PR #5.
2. `gh pr merge 5 --merge` from this branch (merge commit, matching the repo's history style).
3. Watch CI on `main` (`gh run list --branch main`); if the T-41 flake fires, re-run the flake-hunt
   job before judging.
4. Post-merge: one owner pass on the deck feel (parallax scope, dock drawer) and a real-model run
   when the owner's endpoints are configured — until then every model claim stays "unverified".
