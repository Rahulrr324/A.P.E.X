# Mission T-50 — Step 1 correction report

**Status:** Step 1 implementation and CI verification complete; stopping for reviewer verdict. `/desk` remains **PROVISIONAL**. Steps 2–4 have not started.

## Revision and workspace

- **Branch:** `arena/c4691a2f-a-p-e-x` (`pr_open`)
- **Step 1 code head tested by CI:** `3928d5d0b2b013ec9108eb80619eec1480dc9bc1`
- **CI run:** `49807682818` — conclusion **success**
- **Git status at report completion:** only `?? .arena/` (Arena session metadata; not part of this change).
- **`node --check`:** 4/4 changed JavaScript files passed.
- **Focused tests:** 60 passed, 0 failed, 0 cancelled, 0 skipped.
- **Full local `npm test`:** 4,945 tests; 4,943 passed, 0 failed, 0 cancelled, 2 skipped; exit 0. The final full Node suite also passed in CI run `49807682818`.
- **CI checks:** Node.js test suite `153456068306` success; Windows native adapters `153456068701` success; flake attempts `153456068717`, `153456068756`, `153456068789`, `153456068856`, `153456069080` all success; flake table `153459152607` success. The table reports 83 distinct tests, 0 flaky, 0 always failing, 83 always passing.
- **Browser suite:** system Microsoft Edge 158.0.4370.45, headless CI. `/desk` parity spec reported 7 passed. The four-viewport measurements are in `desk-parity-measurements.json` and derive from the per-viewport CI annotations for run `49807682818`.

## Corrections

- Reworked small-screen header, readiness-note, telemetry-rail, Core and command/caption geometry. The readiness banner no longer intersects the clock or latch; the Core and command remain inside the viewport.
- Positioned Core state text above the canvas lens-mark bounds instead of over the center glyph.
- Removed the `state.runtime.presentationMode` signal path. `identitySignalsFrom` now emits only real server-resolved condition signals, and `resolveIdentityWithSignals` does not forward the legacy client-shaped mode. Regression coverage supplies each of the five old values and proves none selects a persona.
- Extended real-browser evidence to record clock/latch/banner/Core/command rectangles; exact `scrollHeight`; viewport overflow; Core, command and input clipping; and 13 overlap predicates. This includes a measured center-glyph bound derived from the canvas lens drawing, not only the old opaque-background check.
- Ledger L-140 now inventories all 35 test files changed since `fed5ac1`; the three formerly missing modified tests are `executive-playbooks.test.js`, `standing-orders.test.js`, and `t38-values-metadata.test.js`.

## Real-browser measurements

All four target viewports reported `scrollHeight === viewport.height`, zero horizontal/vertical overflow, and all 13 measured overlap/clipping predicates false. Coordinates below are CSS pixels; boxes are `x, y → right, bottom`.

| Viewport | Document scrollHeight | Core box | Command box | State text bottom → center-glyph top | Result |
|---|---:|---|---|---:|---|
| 390×844 | 844 | 102.16, 396.68 → 287.83, 582.35 | 8.00, 797.34 → 382.00, 831.34 | 435.60 → 461.66 (26.06 px gap) | Pass |
| 768×1024 | 1024 | 261.13, 481.29 → 506.88, 727.04 | 215.05, 974.64 → 552.95, 1008.64 | 544.10 → 567.30 (23.20 px gap) | Pass |
| 1280×720 | 720 | 422.20, 142.20 → 857.80, 577.80 | 358.41, 679.61 → 921.59, 705.61 | 268.59 → 294.66 (26.07 px gap) | Pass |
| 1600×900 | 900 | 527.75, 177.75 → 1072.25, 722.25 | 490.00, 852.31 → 1110.00, 882.00 | 343.47 → 368.33 (24.86 px gap) | Pass |

At 390×844, the banner box was y=62.00–174.92 and the rails started at y=228.00; the previous reported 900px document height is now 844px. At 768×1024, the banner was y=76.80–180.05 and rails started at y=276.47; the previous reported 1080px document height is now 1024px. At every viewport, the readiness banner missed both clock and LATCH, and the Core word missed the measured center-glyph square.

The full per-element boxes and Boolean predicates are recorded in `apex_app/reports/desk-parity-measurements.json`.

## Test-ledger/assertion reconciliation

The previous audit cited 148 assertion lines removed. The line-start accounting now recorded in L-143 is 144 removed lines beginning with direct assertion calls plus 4 removed `await expect(...)` Playwright lines, for the reported 148. The scan definition and its variance (an inline loop assertion and chained matcher lines) are stated explicitly; chained-call regexes can count the same Playwright assertion more than once. All 35 changed test files are now listed in L-140. This is a test-file/assertion-line inventory, not approval to weaken or delete any other gate.

## Unverified and review boundary

- Owner visual acceptance and pixel/screenshot review remain **UNVERIFIED**. The CI evidence is measured headless layout and bounding boxes, not owner review.
- Local real-browser execution was unavailable: no browser was discoverable; the sandbox `/tmp/chromium` could not start because `libnspr4.so` is absent. The final browser result therefore comes from CI's installed Edge.
- No assertion is made here about Steps 2–4, command understanding, guarded typing enablement, or `/scene` fidelity.
- No merge, cutover, default-route change, old-UI deletion, or DESK-2. `/desk` stays PROVISIONAL.

**Reviewer verdict requested.**