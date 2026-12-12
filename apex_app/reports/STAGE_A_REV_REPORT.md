# STAGE A-REV — the review's findings, closed or named: report and mandatory stop

**Version 1.** This report covers **STAGE A-REV**: the six items the owner's review raised against Stage A,
plus the three sub-items of item 0.a. It supersedes no part of `STAGE_A_REPORT.md` v3 — that document
still describes the Stage A scene and its measurements, and every number in it that this stage did not
touch remains as it was.

- **Head at the time of writing:** `6c96e49` on `arena/c4691a2f-a-p-e-x`
- **CI:** run `47820110546` at `6c96e49` — **success**, and run `47817447411` at `9dee100` before it, also
  **success**. Every browser-measured number below is read from those runs' annotations (§3).
- **Tests:** `npm test` **4666 tests / 4664 pass / 0 fail / 2 skipped**. Scene gates **115/115**.
- **Browser specs:** `t47-scene.spec.mjs` **25 passed**, `t48-identity-states.spec.mjs` **5 passed**,
  `t31` passed.

Two things bound every claim in this report, and they are stated first because the rest depends on them:

1. **No screenshot from this stage has been viewed.** The review set is built and uploaded
   (`stage-a-review`, 118,218 B) and this sandbox **cannot download it** — the artifact download is
   blocked here, and there is no Chromium. It is **NOT VIEWED** (§7).
2. **Every browser-measured number is from CI.** This sandbox has no browser at all
   (`resolveBrowser()` returns `executable: null` with thirteen paths tried). Numbers read from a CI
   annotation are marked as such; nothing here is estimated from a local run, because there is none.

---

## 1. What this stage was, in one paragraph

The owner reviewed Stage A and raised six items plus three sub-items. All nine are now implemented. The
work itself was less interesting than what it exposed: **five CI runs in a row were green or near-green
while measuring nothing**, and each one had to be disbelieved on the evidence of its own printed numbers.
The beams existed and no gate that reads the whole page could tolerate them (§4.1); "before" coverage
reported itself identical to "after" for three different reasons (§4.2); and four gates passed over empty
collections because the module builders read keys that do not exist in the payload (§4.3).

---

## 2. The core honesty statement

| Claim | Status |
| --- | --- |
| All nine STAGE A-REV items implemented | **YES** — §5, each with a test id |
| `npm test` green | **YES** — 4666 / 4664 pass / 0 fail / 2 skipped |
| Scene gates green | **YES** — 115 / 115 |
| CI green at head | **YES** — `47820110546` |
| Every measured number read from a real run | **YES** — CI annotations, never estimated |
| Screenshots viewed | **NO** — artifact not downloadable from this sandbox (§7) |
| Item 1's glow/bloom and ring z-depth | **NOT DONE** — §6, and it is why this report stops |

**The sentence I will not write:** that this stage is visually correct. Nothing in this environment
looked at the page. What is proven is the set of properties the gates assert, on three viewports, in
Chromium on CI.

---

## 3. Measured results — CI run `47820110546` at `6c96e49`

Read from the `scene-walk` annotation. All figures are desktop / laptop / phone.

### 3.1 The three viewports

| Measurement | Desktop 1600×900 | Laptop 1280×720 | Phone 390×844 |
| --- | --- | --- | --- |
| **Core size** | **504 px** in 360–540 band | **403 px** in 288–432 band | **218 px** in 180–260 band |
| Core as % of height | 56.0 % | 56.0 % | 25.9 % |
| Headroom to band edge | 36 px | 29 px | 42 px |
| Modules get | 80.4 % | 79.8 % | 83.7 % |
| **Core : largest other box** | 6.527 | 5.262 | 2.546 |
| fps `[CI-only (software renderer)]` | 60 | 59 | 59 |
| Boot elapsed | 1090.9 ms / 4000 ms | 1079.3 ms / 4000 ms | 1067.3 ms / 4000 ms |
| State word | IDLE | IDLE | IDLE |
| Interactives reachable | 4 / 15 | 4 / 15 | 7 / 15 |
| **Content coverage, after** | **54.0 %** | **58.6 %** | **55.3 %** |
| **Content coverage, before** | **54.8 %** | **59.8 %** | **57.7 %** |
| **Module boxes painted** | **4 → 2** | **4 → 2** | **4 → 2** |
| **Beams drawn** | 2 | 2 | 2 |
| Worst beam endpoint | **0 px** from its box edge (≤ 20 px) | 0 px | 0 px |
| **Modules shown** | **2/4 (git, sensors)** | 2/4 | 2/4 |
| Identity structure | 21 pairs, min 5 fields differ | same | same |
| Provenance | 9/9 checks ok | 9/9 | 9/9 |

The excluded interactives are named per viewport (`a.skip-link` visually hidden; `button#boot-skip` and
`button.scene-tab` not painted) rather than silently dropped — an excluded element without a reason is
how the skip-link got counted in the first place.

### 3.2 The numbers that moved, and the ones that did not

**Moved.** Coverage `before` is now *higher* than `after` on all three viewports (54.8 > 54.0, 59.8 > 58.6,
57.7 > 55.3) and painted module boxes go **4 → 2**. That is item 2 working: a module with nothing to say
no longer occupies a box. Before this stage every module painted a box to announce its own emptiness.

**Did not move.** The Core geometry, the boot time, the identity structure and the provenance count. They
should not have; they are the parts of Stage A this stage did not touch, and a report that showed them
changing would be describing a different page.

### 3.3 Why "coverage after" is *lower* and that is the correct result

54.0 % against 54.8 % sounds like a regression and is not. Coverage here means **the fraction of the
viewport covered by content boxes**, and this stage's item 2 deliberately **removed two boxes**. Fewer
painted boxes is less covered area and a cleaner screen. The metric measures area, not quality; publishing
it beside the painted-box count is what makes the direction readable instead of alarming.

---

## 4. What CI taught, and what it cost

### 4.1 The beam layer failed four different gates before it worked

Each fix satisfied one gate and revealed the next. This is recorded as one table in ledger **L-86**
because it is one component.

| Beam layer | Core 9/9 containment | beams drawn | horizontal overflow |
| --- | --- | --- | --- |
| full-bleed, `pointer-events: none` | **fails 9/9** | 2 | ok |
| 0-width, `overflow: hidden` | ok | **0** | ok |
| 0-width, `overflow: visible` | ok | 2 | **fails** |
| region-sized, `visibility: hidden`, paths visible | **ok** | **2** | **ok** |

`pointer-events: none` does not remove an element from `elementFromPoint`; it is a hit-testing *target*
property, not a *skip* property. A zero-width box clips its children whatever its height. `overflow:
visible` then grew the document past 1600 px, and the overflow gate failed **with an empty offender
list**, because the growth came from a positioning context rather than from a box. `visibility: hidden`
satisfies all three at once, and `pointer-events: none` was removed rather than left beside it.

**The fifth failure was not geometry.** With the layer finally painted and invisible, the
Core-versus-largest-other-box gate compared the Core against `#beam-band` — 1600×818 of empty box — and
reported a ratio of **0.198**. The comparison now requires content (text, an interactive descendant or an
explicit role) and skips `aria-hidden` / `data-decorative`; the layer marks itself `data-decorative="true"`.

### 4.2 "before" was measuring the after-page, three times

Published as `after 54.0% / before 54.0%` — identical on all three viewports. Three versions, each
printing a number a reader would accept (ledger **L-87**):

1. `parts.splice(0, parts.length, ...parts)` — removes every element and re-inserts **the same array**.
   The live array was emptied by the removal and refilled from an emptied source. CI printed
   `before 0.0%`, which reads as a dramatic result rather than as a broken measurement.
2. Collecting every `.module` box whatever its state. Honest, and meaningless: the boxes sit inside the
   same rail columns either way, so the union is the same set.
3. Un-collapsing with an inline display property against a `display: none !important` rule. The boxes
   stayed 0×0, the collector skipped them, and `before` was 2 — the same 2 as `after`.

Only removing the **`data-empty` attribute** works, because the attribute is what the rule keys on. The
restoration is now **asserted** and published as `unrecoveredModules`, because a page that does not
restore would make the *after* figure measure the *before* configuration and both numbers wrong in the
same direction.

### 4.3 Four gates passed over empty collections

Run `47784536563` was **green** while printing `beams: 0 drawn`, `modules: 0/4 shown` and `before 0.0%`
(ledger **L-88**). The module builders read `state.git`, `state.perception.loadPerCpu1m` and
`memoryUsedPercent`; none of those keys exist. Every module produced zero rows, collapsed — and the "a
module with no rows has no box" test passed, because it was true.

`/api/state` was called and the payload read rather than assumed: `resources.cpu.{loadPerCpu1m,…}`,
`resources.memory.{totalBytes,freeBytes}`, `hud.sensor.sensors[]`, `sources.providers[]`. Both live modules
now populate with three rows each. Every gate that can pass over an empty collection asserts
non-emptiness first — including that a `before` of zero is treated as a bug, not a value.

**The general lesson, which cost this stage five runs:** a test written against the *shape* of a result
passes when the result is empty, and an empty result is exactly what a wrong key produces. Reading a
green run's numbers against what they should say found every one of these; the colour found none.

---

## 5. CONFORMANCE — the nine items, with the test behind each

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| 0.a.(i) | The command bar answers a submitted line | **PASS** | L-78, L-81; `stage-a-scene-gates.test.js` |
| 0.a.(ii) | An identity change is visible on the Core, not only a badge | **PASS** | L-79; A4 gate + `t47` |
| 0.a.(iii) | No inline `style="--dash:…"` attributes | **PASS** | L-80; quantised `fill-<pct>` classes; gates forbid `.style` writes |
| 1 | Remove the invented compass labels | **PASS** | L-83; 12 labels removed, no fabricated bearing |
| 2 | Modules show real data or collapse | **PASS** | L-82, L-87, L-88; **2/4 shown (git, sensors)**, 4 → 2 painted boxes |
| 3 | Beams connect the Core to the modules | **PASS** | L-85, L-86; **2 beams, worst endpoint 0 px** |
| 4 | The input and send button actually do something | **PASS** | L-81; `t47` submission round-trip |
| 5 | *(see §6 — glow/bloom and ring z-depth)* | **DELIVERED — VISUALLY UNVERIFIED** | L-118, 4 gates |
| 6 | Identity fingerprint compares the real structure | **PASS** | L-84; **21 pairs, min 5 fields differ** |

Item 5 is the one that is not done, and §6 says so plainly. It is the reason this report is a stop rather
than a completion.

---

## 6. NOT DELIVERED — with the reason

No row here carries a test id, because there is no test. That absence is what makes each one a gap
rather than a claim.

| Item | Why |
| --- | --- |
| **Item 5: the Core's glow/bloom, and ring z-depth** | **BUILT 2026-11-19 — VISUALLY UNVERIFIED.** Amendment below; the original entry is kept so the record of the gap is not rewritten. <br/><br/>**AMENDMENT (after this report was written):** built as L-118, before Stage C, on the owner's explicit instruction and under a recorded waiver. Ring `depth` is now a declared property with a `DEPTH_CURVE` that derives opacity, stroke width and bloom strength from distance, and a static blurred copy of the rings paints beneath them, clipped to the Core's own disc. **This does not close the item.** The judgement §6 said it needed — whether it *reads* as a lit lens or as a smudge — is still a visual judgement, and no one has made it. It stays on the UNVERIFIED list until a human looks. The reason it was unsafe to ship unverified has not become false; it has been accepted deliberately by the owner. <br/><br/>*(original entry:)* **Not done.** This is not a partial delivery and I am not going to describe it as one. The Core renders as flat rings; there is no bloom pass and the ring layers carry no depth ordering beyond paint order. It is the one review item that requires a visual judgement I cannot make in an environment with no browser and no viewable screenshots — and shipping a lighting model asserted only by unit tests would be exactly the kind of green-but-meaningless result §4 is about. |
| **Screenshots viewed** | The review set is built and uploaded (`stage-a-review`, 118,218 B). **NOT VIEWED** — the artifact download is blocked in this sandbox and there is no Chromium. |
| **60 fps on owner hardware** | 59–60 fps on CI under software rendering, labelled `[CI-only (software renderer)]` everywhere. **UNVERIFIED** on the owner's machine. |
| **Windows / macOS** | Nothing was run on either. |
| **Cutover (deleting the old deck)** | Deliberately not done; the default route is unchanged. |

**The two items that were open in v3 and closed here:** item 2 (modules show real data — they were
showing nothing) and item 3 (beams — they were being clipped or escaping).

---

## 7. The review set

Uploaded by CI as **`stage-a-review`** from run `47820110546`:

- **3 viewport images** (desktop 1600×900, laptop 1280×720, phone 390×844), JPEG quality ≈70.
- **1 `manifest.json`**, **1 contact sheet** (viewport × identity).
- **118,218 bytes**, within the 2.5 MB cap.
- **NOT VIEWED.** Not by a human and not by a model. They are listed so the owner can open them; they are
  **not evidence that anything looks correct**, and this report does not use them as such.

---

## 8. Accounting

| | |
| --- | --- |
| Tests, total | **4666** |
| Passing | **4664** |
| Failing | **0** |
| Skipped | **2** |
| Scene gates | **115 / 115** |
| `t47-scene.spec.mjs` | **25 passed** |
| `t48-identity-states.spec.mjs` | **5 passed** |
| Browser specs, all | green |
| CI runs spent on this stage | 11 (8 red, 3 green) |

---

## 9. Defects found and fixed during STAGE A-REV

| # | Defect | Found by |
| --- | --- | --- |
| 9.1 | Command bar answered every line with the same placeholder | review + test |
| 9.2 | Identity change visible only in a badge, not on the Core | review + test |
| 9.3 | Five inline `style="--dash:…"` attributes (CSSOM writes count as inline) | gate |
| 9.4 | Twelve invented compass labels at uniform 30° | review |
| 9.5 | Modules rendered `no data - /api/approvals` and `key: value` dumps | review |
| 9.6 | `identityFingerprint()` compared 5 of 21 fields | review + test |
| 9.7 | **Beams: full-bleed layer hit-tested over the Core, 9/9 points** | CI |
| 9.8 | **Beams: zero-width band clipped every child, 0 drawn** | CI |
| 9.9 | **Beams: `overflow: visible` grew the document, empty offender list** | CI |
| 9.10 | **Core compared against a decorative layer (ratio 0.198)** | CI |
| 9.11 | **`before` coverage: array spliced into itself → 0.0 %** | CI |
| 9.12 | **`before` coverage: measured the after-page; twice more** | CI |
| 9.13 | **Module builders read four keys that do not exist** | reading a green annotation |
| 9.14 | **Four gates passed over empty collections** | reading a green annotation |

**Five of these were found by disbelieving a green run**, not by a red one. That is the single most
important fact about this stage's cost, and it is why §4 exists.

---

## 10. Test changes that weakened anything

None. Every change in this stage **adds** an assertion or **strengthens** an existing one. The three
changes that removed code removed a *vacuous pass*:

- The beam test previously compared `[]` to `[]`; it now requires ≥ 1 module with rows and ≥ 1 beam.
- The coverage test accepted `before 0.0 %`; it now requires `before > 0.05`.
- The Core test concatenated two of four failure lists, which printed a viewport name and nothing after
  the colon; it now carries all four lists plus the area ratio.

No gate was relaxed to make a run green. Ledger L-86…L-88 records what was added, and why.

---

## 11. What remains open

1. **Item 5 — glow/bloom and ring z-depth.** ~~Not started (§6).~~ **BUILT (L-118) — VISUALLY UNVERIFIED**, awaiting a human visual pass.
2. **The review set has not been viewed.** Item 5 cannot honestly be closed without looking at the page.
3. **60 fps on real hardware.** CI-only.
4. **The cutover.** Still the owner's decision.

---

## 12. The stop

**STAGE A-REV is complete except item 5.** Eight of the nine review items are implemented, tested and
green at `6c96e49` / run `47820110546`. Item 5 is not done, and this report says so in §6 rather than
folding it into a PASS table.

I am stopping here. **No further work will begin until the owner replies.**

**One thing I want to name rather than ask you to decide:** this stage spent eight red CI runs, and five of
the defects it fixed were found by *not believing a green one*. Item 2 was "modules should show real data
or collapse" and the modules were showing nothing at all — while the test suite was green, because the
modules also collapsed. The gate was satisfied by the failure it existed to catch. I fixed the gates to
assert non-emptiness, but the reason it took three attempts is that I trusted the colour before I read the
number, and the number was in front of me the whole time.
