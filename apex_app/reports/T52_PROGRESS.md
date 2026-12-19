# T-52 REVIEW FIXES — PROGRESS

Reviewer: Claude. Branch `arena/c4691a2f-a-p-e-x`. Order a→g; checkpoint after each of a–d.

## Status

### a. /scene @1600x900 post-dispatch rows + command-bar clearance — DONE (commit: scene.js + assets.js)
- `p#scene-reply` capped `min(40%, 544px)`, wraps (was 40% + nowrap ellipsis → up to 630px).
- `p#scene-stages` capped 544px + wrap (was 561px). Delta reply cap `none` → 544px.
- Deck rows the review names are capped at 544px + wrap: `#dispatch-receipt` dt/dd (was 668px — the
  receipt renders inside the command bar's form), `#conversation-panel p` (was 550.48px via
  `min(66ch, --core-fit)`; now `min(66ch, 544px, --core-fit)`), and a blanket `.deck p/pre/dd/dt/
  li > span/…` cap. The Core's caption keeps its own tighter cap at higher specificity (a blanket cap
  must never LOOSEN an element's own bound — that was the @1280 regression).
- `form#scene-command` bottom sits 8px inside the viewport (margin-bottom 8px; body is `height:100vh`
  so the main band absorbs the clearance instead of the document growing — the t47 laptop fix).
- Probe (walk-filtered): reply ≤544 (cap `min(40%, 544px)`), stages 544, receipt 544, bar gap 8.

### b. /desk @390x844 horizontal overflow — DONE (commit: desk.js)
- Offender pinned: `div.topright` (126..404 → scrollWidth 404 vs 390) + `span.provisional-badge`.
- Fix: phone topbar `auto auto minmax(0,1fr)` grid, every grid child `min-width: 0`, switches yield
  width (flex 0 1 auto, overflow hidden + ellipsis), `#clock-date` drops at phone (redundant).
- Probe: scrollWidth 390. Remaining `aside#dock` rects (right 690) are the CLOSED off-canvas drawer
  by design (it slides in over the composition and never moves the Core); it does not widen the
  document (scrollWidth stays 390) and it is inside the viewport when open.

### c. /scene @390 overflow in every post-dispatch state — DONE (fixed at ffccd47; verified now)
- Offenders pinned (pre-fix probe): `span#scene-local` right 427 + `button#scene-sound` right 449 —
  the header's 44px nowrap row with `flex: 0 0 auto` items.
- Fix (already in ffccd47): `#scene-local` yields (`flex: 0 1 auto; min-width: 0; overflow: hidden;
  text-overflow: ellipsis`). Hardened now: at ≤720px EVERY header reading yields width (nothing wraps
  or hides — the row stays 44px and all controls stay visible).
- Probe walk-counted overflow (the scene-walk A1.9 filter): NONE in all four post-dispatch states
  (model reply + stages, privacy, failing) at 390x844 and at 1600x900.

### d. Deck input bar 2.1px inside the viewport — DONE (commit: assets.js)
- NOT a layout gap: `section.command-bar` carries `data-depth-plane="z1"` and the parallax rule
  translates it `matrix(1,0,0,1,-2.1,-2.1)` at rest. The flex layout is flush (offsetTop 845 + 55 = 900).
- Fix: the command strip opts out of the depth-plane parallax (`transform: none`; it keeps its z-index
  plane — t32's z0<z1<z2<z3<z4 order is about z-index). Structural fix too: the shell never scrolls;
  the deck band is the one scroll container, so the bar is docked by construction at every content
  height (was: short content left 2.1px slack, tall content pushed the bar past the fold).
- The Core and its stage opt out of the parallax as well (the depth anchor must not drift; the
  translate3d matrix made the reticle's measured box 543.9999389648438 vs its rounded self 544, which
  tripped "Core is the widest" on the Core's OWN sample).
- Probe: deck bar bottomGap 0 fresh AND post-dispatch (was 2.1 / -1.4).

### Checkpoint log
- `baad383` a+c (scene.js + reports) — t46+t47+t49 43/43.
- `05b2851` b (desk.js) — same run.
- `bef08fe` a+d (assets.js) — same run; pushed ffccd47..bef08fe.
- e+f done: §8 authorization boundary two-sided (experience-capture 29/29); t51 settle-wait kept WITH
  the byte-identity assertion vs nonStreamedText(body) (t51 2/2). Ledger L-158 rows 1-2.

## DONE — all seven review items

- g. Inline-style audit: my diff adds ZERO `style="` attributes (git diff count 0); all styling is
  class/id rules in template <style> blocks. scene.js:689's `style="outline:..."` is the TEST-ONLY
  CSP probe switch (scenePageWith({probe: CSP_VIOLATION_PROBE})), never served.
- Full node (`--experimental-vm-modules`): 5022 tests / 759 suites / 5020 pass / 0 fail / 2 skipped.
- Full browser (chromium /tmp/bin/chromium): 89 passed / 0 failed (6.5m).
- Final probe: reports/t52-layout-probe.json (before + after) — ALL-OK (see the review report).
- Review REPORT + PR #5 merge plan: reports/T52_REVIEW_FIX_REPORT.md (prepared, NOT executed).

## Test evidence so far

- Probe: `apex_app/reports/t52-layout-probe.json` (walk-filtered before/after per state).
- Browser targeted: t46 + t47 + t49 = 43/43 passed (1.8m) at this checkpoint.
