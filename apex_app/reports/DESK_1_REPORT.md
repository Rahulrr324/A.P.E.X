# DESK-1 REPORT — `/desk`, a provisional front end on the real engine

**Status: built, wired, tested, pushed, CI green. NOT the default route. Visual design NOT locked.**

Written 2026-11-19. This report is additive; nothing in DESK-0's report was edited.

---

## 1. Repository state

| Fact | Value |
|---|---|
| Branch | `arena/c4691a2f-a-p-e-x` |
| HEAD | `db47f8e5b7036c5a2bf160274fe12300c7c17b39` |
| Remote head | `db47f8e…` — **local == `origin`, verified after `git fetch`** |
| `main` | `fb09e73f2d875fe8697d731c9b9845dd054a0465` — **untouched** |
| `git status -sb` | `## arena/c4691a2f-a-p-e-x` (clean, no divergence marker) |
| Push | `ad6b9a7..db47f8e`, fast-forward, no force |

Last 8 commits:

```
db47f8e DESK-1: /desk front end wired to the real engine
ad6b9a7 DESK-0 report §13: CI 48719513162 failed on the correction commit
d5422f1 DESK-0 review corrections: six ADRs, no overflow:hidden, bench plans, ADR fixes
c1900d1 DESK-0 report: CI 48704470114 8/8, all five flake hunts green
24bc06d DESK-0: design artefacts, tool evaluation, environment probe, draft ADRs
92e0c4e Stage D closure report: CI 48601241222 8/8, D5 browser walk 7/7
b7031c0 T-43: assert what the panel guarantees, not that a socket count held still
9c7492d T-46: the third shape of the outage-window console error
```

### Changed files — `db47f8e`, 3 files, **+1218 / −0**

| File | Change | What it is |
|---|---|---|
| `apex_app/src/ui/desk.js` | **new**, 773 lines | Page, stylesheet, client, and the pure state derivations |
| `apex_app/src/ui/server.js` | **+118 / −0** | `/desk`, `/desk.css`, `/desk.js`, `GET /api/desk/state` |
| `apex_app/tests/desk-1.test.js` | **new**, 327 lines, 19 tests | Real-HTTP reachability and CSP discipline |

**Zero deletions anywhere.** `git diff -U0` on `server.js` reports 0 removed lines. No existing test, gate, assertion or ledger row was touched (`TEST_CHANGE_LEDGER.md` is not in the diff; it still ends at **L-127**).

### Ledger rows owed: **none**

The ledger exists to record weakening of an existing check. Nothing existing was modified — the server change is purely additive and inserted above the current branches — so there is no before/after to record. No verbatim old/new pair exists to write.

---

## 2. What was built

### 2.1 `src/ui/desk.js` — the desk

Exports `DESK_SCHEMA` (`apex.desk/1`), `DESK_STATES` (9), `DOCK_STATES`, `EPISTEMIC`, `classifyReceipt`, `receiptLabel`, `readLatch`, `coreState`, `caption`, `DESK_PAGE`, `DESK_CSS`, `DESK_CLIENT`.

The rules the brief set are implemented as **pure functions the tests call directly**, not as strings buried in a template:

- **`receiptLabel()`** cannot produce a completion claim before `verified: true`. A receipt that says "done" while carrying `verified: false` is labelled `asserted — not verified`; only `verified: true` yields `observed — verified`. Nothing is ever labelled merely `complete`. A `clarify` route is `needs your answer`.
- **`readLatch()`** fails closed. `null`, `undefined`, `{}`, `[]`, `{active:'yes'}`, `{unavailable:true}` and `{policyUnavailable:true}` *all* map to `state: 'unknown'`, `failClosed: true`. `{active:false, policyUnavailable:true}` is **unknown**, not clear — an absent ECP wearing a `false` is not evidence of an unlocked machine.
- **`coreState()` / `caption()`** encode the ordering as the safety property: `LOCKDOWN` outranks everything; an **unknown** latch outranks a clear one *and* outranks pending work, so the desk cannot say "awaiting you" while it cannot read whether the machine is refusing every action.

Client discipline: DOM built only with `createElement`/`textContent` (**no `innerHTML`, no `insertAdjacentHTML`, no `document.write`**), listeners only via `addEventListener`, **no CSSOM writes and no `style` attribute** — appearance is carried on `data-*` and the stylesheet decides. The Core is a `<canvas>` drawn from primitives (tick ring, dashed ring, lens mark); no borrowed emblem, no film assets, no sound.

### 2.2 `src/ui/server.js` — the routes (+118 / −0)

| Route | Behaviour |
|---|---|
| `GET /desk` | Token→cookie exchange (303 + `apex_ui`, `HttpOnly`, `SameSite=Strict`), 401 without auth, CSP `default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'` |
| `GET /desk.css`, `GET /desk.js` | Same-origin assets via the same auth check, `no-store` |
| `GET /api/desk/state` | Read-only projection; `authorizesExecution: false` |

The page route is compared against the **normalised `scenePath`** variable (line 2404), not `url.pathname` — the fix for the class of bug that once made `/scene` fall through into the `/` branch. Ordering verified: `/desk` at 2408 **precedes** `/scene` at 2435 and `/` at ~2537, and carries its own auth check first.

`/api/desk/state` **re-projects state the server already owns** — it calls `deskReadLatch()` on the live ECP status and calls `buildAttentionRail()` (the same function the rail route uses) rather than keeping a second copy of the ranking. No second ledger, no cached snapshot, no invented numbers. Where a producer is absent the desk is told it is `DEGRADED`, because "I could not tell" and "nothing needs you" are different answers.

`/` and `/scene` are untouched. Both are asserted unchanged by real HTTP in the test file.

---

## 3. Module / caller table

The recurring failure in this project has been a module with no live caller. Every row below is proven by a **call site**, not by a comment.

| Module | Export | Live caller | How proven |
|---|---|---|---|
| `src/ui/desk.js` | `DESK_PAGE` | `src/ui/server.js` `/desk` → `res.end(DESK_PAGE)` | test greps the server source for `from './desk.js'` **and** the symbol |
| | `DESK_CSS`, `DESK_CLIENT` | `/desk.css`, `/desk.js` | same; plus the served body is asserted `=== DESK_CLIENT` |
| | `DESK_SCHEMA` | `/api/desk/state` → `schema` | asserted `'apex.desk/1/state'` over HTTP |
| | `deskReadLatch` | `/api/desk/state` latch projection | asserted against `app.ecp.killSwitchStatus()` |
| | `deskCoreState`, `deskCaption` | `/api/desk/state` `core` + `caption` | asserted `IDLE` → `LOCKDOWN` after a real latch |
| `src/ui/attention-rail.js` | `buildAttentionRail` | reused by `/api/desk/state` | the rail is not reimplemented — same function, third caller |
| `src/cognition/command-router.js` | `dispatch` | `/api/command/dispatch` ← the desk's command line and dock | real socket, real receipt |

`DESK_CLIENT` is shipped to the browser and is **not** importable by the suite, so it is proven two ways: it is byte-compared against the HTTP response body, and the checks below were run as established (`new Function(DESK_CLIENT)`).

---

## 4. Real-HTTP reachability evidence

Every claim below came from a real server on a real loopback port, with a fresh app, a fresh temp data directory and its own port per test — because the ECP latch is process-wide and irreversible, so a shared app would make results order-dependent.

The decisive test, in order:

1. `GET /api/desk/state` → `lock.state === 'clear'`.
2. `POST /api/command/dispatch` `{"line":"lockdown because a desk test needs it"}` → 200.
3. **`app.ecp.killSwitchStatus().active === true`** — asserted against the authoritative ECP *first*.
4. `GET /api/desk/state` → `lock.state === 'latched'`, `core.state === 'LOCKDOWN'`, `caption` matches `/release the lockdown/`.

Step 3 precedes step 4 deliberately: the assertion is not allowed to trust the receipt's or the projection's own sentence. A receipt that announced an outcome it did not achieve would pass a receipt-shaped test and fail this one.

Also asserted over HTTP: unauthenticated `/desk` → **401**; `/desk.css` → 401; token exchange → **303** + `apex_ui` cookie; page carries the CSP and **no `unsafe-inline`/`unsafe-eval`**; `/` still 200 and **not** the desk; `/scene` still 200 and **not** the desk; `/api/desk/state` returns `authorizesExecution: false` and **≤ 3** attention items.

---

## 5. Verification

| Check | Result |
|---|---|
| `node --check` on all touched files | **PASS** — `desk.js`, `server.js`, `desk-1.test.js` |
| `source-syntax.test.js` (walks every `src/**`) | **PASS** — 156/156 gates, includes the new `desk.js` |
| `stage-a-scene-gates.test.js` (A-REV 5) | **PASS** — no new inline-style / CSSOM-write violations |
| `DESK_CLIENT` parses independently | **PASS** — `new Function(DESK_CLIENT)`, 13 998 chars |
| `DESK_PAGE` 2 776 chars · `DESK_CSS` 10 705 chars | parsed |
| `tests/desk-1.test.js` | **19 tests, 19 pass, 0 fail** |
| **Full suite** | **4869 tests, 4867 pass, 0 fail, 2 skipped, `EXIT=0`**, 752 suites, 1 506 s |

The 2 skips are the pre-existing skips; the arithmetic is exact — 4850 (prior) + 19 (new) = 4869, and pass 4848 + 19 = 4867. The suite was run **once**, after the last edit; earlier targeted runs were narrower and are not being presented as the suite.

---

## 6. CI

| Run | Commit | Conclusion | Jobs |
|---|---|---|---|
| **`48782875277`** | **`db47f8e`** | **success** | **8/8 green** |
| `48776942980` | `ad6b9a7` | **failure** | 7 success, `Flake hunt (run 2 of 5)` failed |
| `48719513162` | `d5422f1` | **failure** | as recorded in DESK-0 §13 |

Run `48782875277` job detail — Node.js test suite, Windows native adapters, Flake hunt 1–5, Flake table: **all success**.

**On `48776942980`:** it is a run on the DESK-0 report commit that I did not previously have in the record; it is reported here because it exists, and it is **not called green**. Its single failure is in flake-hunt run 2, the same pre-open T-39/T-41 family recorded in DESK-0 §13, and it is superseded by the green run on `db47f8e`. I did not investigate it further — DESK-1 has no instruction to reopen T-39/T-41, and inventing a root cause I did not observe would be exactly the failure this project keeps correcting.

---

## 7. Scenario table

| # | Scenario | Status | Real / Simulated |
|---|---|---|---|
| 1 | Typed line reaches live command path, returns a receipt | **PASS** | REAL |
| 2 | Lockdown through live path moves Core to LOCKDOWN, checked against ECP | **PASS** | REAL |
| 3 | Unreadable latch → Degraded/Unknown, never "unlocked" | **PASS** | REAL (unit, pure fn) |
| 4 | Unknown latch outranks clear latch and pending work | **PASS** | REAL |
| 5 | Never "complete" before `verified:true` | **PASS** | REAL |
| 6 | Clarification rendered as a question, not an outcome | **PASS** | REAL |
| 7 | Unauthenticated `/desk`, `/desk.css` → 401 | **PASS** | REAL |
| 8 | Token→cookie exchange → 303 + HttpOnly cookie | **PASS** | REAL |
| 9 | CSP carries `script-src 'self'` / `style-src 'self'`, no unsafe-* | **PASS** | REAL |
| 10 | No inline `on*=`, no inline `style=`, no CSSOM write, no `innerHTML` | **PASS** | REAL |
| 11 | `/` and `/scene` unchanged, not desk | **PASS** | REAL |
| 12 | Attention rail capped at 3 | **PASS** | REAL |
| 13 | `authorizesExecution:false` on both receipt and projection | **PASS** | REAL |
| 14 | Release/lockdown buttons, step-up flow, typed-reason UI | **NOT RUN** | — |
| 15 | Dock-open keeps Core on viewport centre | **NOT RUN** | — |
| 16 | Typed chat answered by model inference | **NOT RUN** — *out of scope by instruction* | — |
| 17 | Voice / audio | **NOT RUN** — *out of scope by instruction* | — |
| 18 | Autonomy permission levels | **NOT RUN** — *out of scope by instruction (ADR PROPOSED)* | — |
| 19 | Standalone flake-hunt runs on this commit | **NOT RUN** — CI ran all 5 and they passed; not re-run locally | — |

Scenarios 14–15 are not gaps in diligence; they are controls the brief did not ask for and I did not build. **There is no lockdown-release control on `/desk`.** I deliberately did not add one: release needs typed reason + explicit confirmation + step-up, and a half-built release control on a provisional surface is more dangerous than an honest absence. The desk *reports* the latch; it does not release it. Use the existing deck for that.

---

## 8. NOT DELIVERED

- **Visual review.** No human has looked at `/desk`. The design is **NOT locked**.
- **Screenshots.** None taken, none viewed. This environment has no browser.
- **Bloom, phone layout, scene feel, rail appearance, toast appearance, owner-hardware performance** — all UNVERIFIED, all carried forward from DESK-0.
- **Default-route cutover.** `/` still serves the deck. Deliberate.
- **Old-UI deletion.** Nothing removed.
- **DESK-2.** Not started.
- **Model inference and audio.** No code. ADR-INFERENCE and ADR-VOICE remain PROPOSED.
- **Autonomy permission levels.** Not implemented. ADR-AUTONOMY remains PROPOSED.
- **Lockdown release UI.** See scenario 14 — absent by choice.
- **Persona/identity control.** Not built. The desk shows engine state; `resolveIdentity`'s PREVIEW-only manual control was not ported, so there is nothing to mislabel.
- **`/api/desk/state` caching or streaming.** It is polled at 5 s. No SSE.

**UNVERIFIED, explicitly:** that the Core *looks* right, that the composition matches the mockup's *intent* (I had the mockup's numbers, not the rendering), that the caption reads well at 1× on the owner's display, that the dock is comfortable.

---

## 9. What the owner should do next

`/desk` is **provisional and not the default**. It is reachable only by typing the URL with your token:

```
http://127.0.0.1:<port>/desk?token=<the token the server printed>
```

The token exchanges for a cookie and the URL is cleaned to `/desk` — the same mechanism as `/scene`.

Two things remain gated, and **this work does not unlock either**:

1. **Human visual review**, which DESK-0 still awaits on the mockup. The waiver you gave allowed me to *start* DESK-1; it was not a design approval and I am not treating it as one.
2. **Cutover and merge.** `/desk` is not merged to `main` and is not the default route.

If the visual pass changes direction, the surface is built to be cheap to revise: appearance lives in `DESK_CSS` and on `data-*` attributes, so a redesign is a stylesheet edit, not a rewrite of the wiring.

---

## 10. Honest summary

`/desk` exists, is wired to the real engine, and is proven over real HTTP that a typed line reaches the real command path and that the Core follows the authoritative ECP latch rather than a receipt's opinion. The safety rules the brief set — fail closed, never "complete" before verified, unknown is not clear, a receipt is not permission — are implemented as functions with tests that would fail if the rules were broken.

It has **not** been looked at by a human, has **no** screenshot evidence, is **not** the default route, and its design is **not** locked. Everything in §8 should be read as *not yet true*, not as *probably fine*.
