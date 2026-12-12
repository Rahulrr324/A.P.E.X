# /scene consumes the shared persona/status result — 2026-12-12

**Branch** `arena/c4691a2f-a-p-e-x` · **base** `e7e4bb1` · `main` untouched at `fb09e73f2d875fe8697d731c9b9845dd054a0465`.
`/desk` remains provisional and non-default. No cutover, no merge, no old-UI deletion, no DESK-2.
**No visual acceptance is claimed anywhere in this document. Appearance remains gated on the owner's review.**

## 1. What the review found, and what was already true

The resolver (`src/ui/scene.js`) already returned `statusMode`, and `/scene/identity` already delivered it to
the browser. Verified over real HTTP before any edit:

| situation | `id` | `statusMode` | `drivenBy` |
|---|---|---|---|
| plain | `classic` | `null` | `null` |
| incident only | `engaged` | `ENGAGED` | `critical-incident` |
| lockdown + incident | `overwatch` | `ENGAGED` | `lockdown` |
| lockdown only | `overwatch` | `null` | `lockdown` |

So **no resolver and no route change was needed.** The gap was purely that the page never read the field.

## 2. Why this was stopped for an owner decision

There was **no existing place on /scene to show this without a design decision**:

1. **`#scene-state-tag` is contractually reserved.** `STAGE_A_REPORT.md` states it is *"hidden with empty text
   whenever no state is driving the identity (no state, no claim)"*, and `stage-a-scene-gates.test.js:1095`
   pins *"a state-driven identity is the only thing that may show the tag."* During lockdown the identity is
   `overwatch` — a presentation posture with `stateDriven: false` — so reusing that tag would have required
   editing a gate to make a test pass.
2. **`#scene-status` is a dead badge** (markup + `display:none`, never written by any code). Reviving it would
   invent a purpose it never had.
3. **The latch module conflates two conditions** — it already reports the latch, and an incident is separate.
4. **The header is a fixed 48 px nowrap row** already hiding two badges below 720 px.

**Owner decisions taken:** add a **new separate chip**, and **keep** the existing incident-alone behaviour.

## 3. The change (two files, additive)

**`src/ui/scene.js`**
- New badge `#scene-persona-status` in the header, beside the persona slot — a separate element, explicitly
  **not** the reserved state tag.
- `.persona-status` styling: critical colour, and it **shrinks** (`flex: 0 1 auto; min-width: 0`) for the same
  reason the state tag does, so a seventh badge cannot break the 48 px row. Hidden below 720 px with the other
  space-bound badges.
- `applyIdentity()` paints `statusMode` into the chip and **publishes it in its return value**, beside `id`.
  It returns `null` (not `''`) when there is no status, so the field speaks the resolver's own vocabulary.
- **A real defect fixed on the way:** a submitted command called `refresh()` but **not** `refreshIdentity()`.
  Identity is not polled (B3 removed the 2 s timer), so a typed `lockdown` would have left the page showing the
  pre-command persona until a storage event, a tab switch or a reload. Found by driving the command line — the
  same class of staleness bug previously fixed on `/desk`. A stale comment in `refresh()` claiming identity was
  re-read there is corrected (it never was).

**`tests/e2e/t48-identity-states.spec.mjs`** — 4 tests appended to the **existing** registered spec
(`testMatch` untouched at 19 entries). Spec now has 9 tests.

## 4. The four required proofs

Real fixtures only: the incident is the injected `ResourceFabric` reporting 98 % memory, from which the
**product** derives `critical`; the lockdown is engaged by **typing the command into the scene's own input**,
so the ECP latch is genuinely set. Nothing sets `statusMode` by hand and no signal is invented.

| # | Requirement | Test | Result |
|---|---|---|---|
| 1 | lockdown alone does not invent ENGAGED | `a lockdown ALONE shows EDITH and does NOT invent ENGAGED` | persona `EDITH`, chip **empty and hidden**, `statusMode: null` |
| 2 | incident alone reports ENGAGED without replacing existing identity semantics | `an incident ALONE reports ENGAGED with the existing identity semantics unchanged` | persona slot **still `ENGAGED`** (unchanged), chip `ENGAGED` |
| 3 | lockdown + real incident shows the lockdown identity and ENGAGED separately | `lockdown PLUS a real incident keeps the lockdown identity and shows ENGAGED separately` | persona `EDITH`, chip `ENGAGED`, distinct and non-nested nodes, persona never the status word |
| 4 | existing behaviour intact with no status mode | `with no incident and no lockdown, nothing claims ENGAGED` | chip hidden, state tag hidden, persona `JARVIS` |

Case 3 additionally asserts the reserved state tag stays **hidden** (its contract is not bent), and that the
header stays **≤ 48.5 px with zero horizontal overflow** with the chip shown.

## 5. Evidence

**Executed locally against the real route and the real page client** (a violation-free DOM stub driving the
shipped `SCENE_CLIENT` over HTTP; no browser is installed on this host):

```
CASE 1 plain             persona=JARVIS  statusText=""        chipHidden=true   stateTagHidden=true
CASE 2 lockdown alone    persona=EDITH   statusText=""        chipHidden=true   stateTagHidden=true
CASE 3 incident alone    persona=ENGAGED statusText=ENGAGED   chipHidden=false  stateTagHidden=false
CASE 4 lockdown+incident persona=EDITH   statusText=ENGAGED   chipHidden=false  stateTagHidden=true
```

| Check | Command | Result |
|---|---|---|
| focused gates | `node --experimental-vm-modules --test stage-a-scene-gates t48-identity-states source-syntax t46-spec-syntax t46-gate-integrity real-browser-harness desk-1` | **261/261 pass, 0 fail** |
| full suite | `npm test` | **4901 tests, 4899 pass, 0 fail, 2 skipped, EXIT=0** (759 suites) — totals unchanged, so the change is additive |

`git diff` on `tests/` removes **zero** lines: the tests are purely additive, so **no ledger row is owed** and
no existing gate was edited.

## 6. NOT DELIVERED / UNVERIFIED

- The four browser tests **have not run in a browser on this host** (none installed). Their first real
  execution is CI; the run ID and job result are reported in the response, not assumed.
- **No visual acceptance.** The chip's placement, colour and legibility have not been reviewed. `/scene`
  appearance, `/desk` appearance, the mockup, screenshots, bloom, phone layout, scene feel, rail and toast
  appearance are all **UNVERIFIED**, and **no owner-hardware latency claim** is made.
- The chip is **hidden below 720 px**. Whether ENGAGED should be visible at phone width on /scene is an
  **owner design decision, not taken here**; the state tag's existing phone behaviour is unchanged.
- `#scene-status` remains the dead badge it was; this pass did not revive or remove it.
- **T-41 and T-39 remain OPEN** — untouched, no root-cause evidence produced or consumed.

## 7. CI result — the four tests really ran in a browser

Run **`48978754301`** at **`72e97a5`**: **success, 8 of 8 jobs** (Node.js test suite, all five flake-hunt
attempts, Windows native adapters, flake table).

```
each attempt: 82 test(s), 0 failed, 0 skipped      (was 78 before this pass - +4, exact)
t48-identity-states.spec.mjs -> 9 passed           (5 existing + 4 new)
t49-desk.spec.mjs            -> 6 passed
t41-sandbox-test-and-evolution-bridge.spec.mjs -> 1 passed
flake table: 82 distinct test(s): 0 flaky, 0 always failing, 82 always passing
```

**`0 skipped` is the load-bearing part.** The four tests launch a real Edge/Chromium on the runner and drive
the shipped page, so this is browser evidence and not the local DOM-stub result re-stated. The +4 delta
confirms the new tests were collected, executed and passed.

**What this proves:** on a real browser, with a real incident fixture and a real lockdown typed into the
scene's own command line, `#scene-mode` reads **EDITH** while `#scene-persona-status` reads **ENGAGED**, in two
distinct non-nested elements — and the three controls (plain, lockdown alone, incident alone) hold.

**What this does NOT prove:** that the chip *looks* right. No screenshot review, no mockup comparison, no
bloom/phone-layout judgement. `/scene` appearance stays **UNVERIFIED** and no owner-hardware latency claim is
made. T-41 and T-39 remain **OPEN**.
