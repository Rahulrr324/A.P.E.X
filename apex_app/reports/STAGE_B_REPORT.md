# STAGE B — live HUD modules from real data: report and mandatory stop

**Version 1.** This report covers **STAGE B**: eleven modules around the Core, of which at least eight are
live on desktop at any moment, fed by the existing event stream, measured against five gates that B3 states
as numbers rather than intentions.

- **Head at the time of writing:** `e609e3a` on `arena/c4691a2f-a-p-e-x` (this report is the commit after it)
- **CI:** run `48126804399` at `e609e3a` — **failure**, and §9 explains why that was the most useful run of
  the stage. The scene walk itself was **green** in it: 8/9 modules, 8 beams, worst endpoint 0 px.
- **Tests:** `npm test` **4690 / 4688 pass / 0 fail / 2 skipped**. Scene gates **135/135**.
- **Browser specs:** `t47-scene.spec.mjs` **33 tests** (was 25).

**Two things bound every claim here, stated first because the rest depends on them.**

1. **No screenshot from this stage has been viewed.** The review set is rebuilt by CI and this sandbox
   **cannot download it** — the blob download is blocked, and there is no Chromium here
   (`resolveBrowser()` returns `executable: null` after thirteen paths). §7.
2. **Every browser-measured number in this report comes from CI.** There is no local browser at all, so
   nothing here is estimated from a local run.

---

## 1. What was built, in one paragraph

The scene now mounts **eleven modules** and shows the ones that have data. Eight are visible on desktop at
the time of measurement — clock, CPU, memory, disk, processes, approvals, watchpoints, latch — and the git
module collapses because the CI fixture's workspace is not a repository. Eight beams are drawn to the
modules that have rows, with the worst endpoint **0 px** from its module's box edge (the limit is 20).
Network and battery are new: both read a real kernel source, and the battery collapses on a machine that
has none rather than reporting 0 % of a battery that is not there.

The interesting part of this stage is not the modules. It is that **five separate green measurements were
found to be measuring nothing**, and §4 is the account of each.

---

## 2. The core honesty statement

| Claim | Status |
| --- | --- |
| >= 8 visible modules on desktop | **YES** — 8, measured on the page and in the walk |
| Every module declares source, tier, last-update | **YES** — asserted per module, §5 |
| Live updates over the existing stream | **YES** — B3 gates, §4.4 |
| Five B3 measurements | **YES** — all five, with real numbers |
| Graphs plot real ring-buffer samples | **YES** — and a short history says how short |
| Phone modules are swipeable cards | **YES** — scroll-snap strips, §4.2 |
| Flake-hunt: 5 CI runs, table published | **YES** — and it found a deterministic defect, §9 |
| Weather | **NOT DELIVERED** — no real source exists, §6 |
| Screenshots viewed | **NO** |
| Battery on CI | **ABSENT BY DESIGN** — no battery on the runner, §6 |

---

## 3. Measured results — CI run `48113366869` at `1ad54d0`

Read from the `scene-walk` annotation. Desktop / laptop / phone.

| Measurement | Desktop 1600x900 | Laptop 1280x720 | Phone 390x844 |
| --- | --- | --- | --- |
| **Modules shown** | **8/9** | **8/9** | **8/9** |
| Modules named | clock, cpu, memory, disk, processes, approvals, watchpoints, latch | same | same |
| Collapsed | git (workspace is not a repo) | git | git |
| **Beams drawn** | **8** | **8** | **8** |
| Worst beam endpoint | **0 px** (<= 20) | **0 px** | **0 px** |
| **Content coverage** | 64.8 % (before 65.3 %) | 72.3 % (before 72.9 %) | 57.6 % (before 57.6 %) |
| Module boxes painted | before 9 / after 8 | before 9 / after 8 | before 9 / after 8 |
| Content boxes | 11 | 11 | 11 |
| Core size | 504 px (band 360-540), 56.0 % | 403 px (288-432), 56.0 % | 218 px (180-260), 25.9 % |
| Core headroom | 36 px | 29 px | 42 px |
| Modules get | 80.4 % | 79.8 % | 83.7 % |
| Core : largest other box | 1.707 | 1.376 | 2.185 |
| Interactives | 4/15 | 4/15 | 8/15 |
| fps `[CI-only]` | 59 | 59 | 59 |
| Boot | 1097.4 ms / 4000 | 1073.6 ms / 4000 | 1075.7 ms / 4000 |
| Stream | connected, seq 6, degraded False | seq 11 | seq 17 |
| Last reading | cpu ok mem ok procs ok (8 rows) git no exec ok | same | same |
| Identity structure | 21 pairs, min 5 differ | same | same |
| Provenance | 9/9 | 9/9 | 9/9 |

**No page scroll, no clipped content, zero console errors, zero CSP violations** on all three viewports —
the A-REV gates for those stayed green through every module added.

### 3.1 The module -> endpoint -> tier -> latency table

B1 requires this table. **Latency is measured per module type, not per module**, and the reason is stated
rather than hidden: the client applies one merged reading to every module in a single loop, so the
per-module latency difference is the DOM work inside `update()` — microseconds — and reporting eleven
numbers that differ in the fourth decimal would look like eleven measurements and be one.

| Module | Endpoint / source | Tier | Update path | Measured latency |
| --- | --- | --- | --- | --- |
| clock | `local:clock` | measured | own 1 s timer, no endpoint | <= 1000 ms (by construction) |
| cpu | `/api/state resources.cpu` | measured | telemetry frame -> `applyReading` | **<= 500 ms** (B3 gate, §4.4) |
| memory | `/api/state resources.memory` | measured | telemetry frame | same frame |
| disk | `/api/state resources.storage` | measured | telemetry frame | same frame |
| network | `/proc/net/dev (resources.network)` | measured | telemetry frame, rate from two samples | same frame |
| battery | `/sys/class/power_supply (resources.battery)` | measured | telemetry frame | same frame; **absent on CI** |
| processes | `/api/system/telemetry topProcesses` | measured | slow clock, 2 s cache | <= 2000 ms **stated on the module** as its age |
| git | `/api/state git (workspace sensor)` | measured | slow clock, 2 s cache | same; **collapsed on CI** |
| approvals | `/api/state tasks + situation.pendingApprovals` | derived | boot read + executive refresh | boot + on demand |
| watchpoints | `/api/state perception.activeAdvisories` | derived | boot read + executive refresh | boot + on demand |
| latch | `/api/state killSwitch + autonomy` | derived | boot read + executive refresh | boot + on demand |

**The processes and git latencies are slower on purpose and say so.** Sampling them at 4 Hz blocked the
event loop — the process table shells out to `ps` and the git reader runs four `git` commands, both
synchronously — and that is what produced a *different* spec's failures with nothing in its own code
changed. They now run on a 2 s cached clock, and the module's `data-updated-at` reports the age of the
reading rather than the age of the frame. A cached reading shown as "20s ago" is honest; shown as "now"
it would not be.

---

## 4. What CI taught, and what it cost

### 4.1 Eight modules, then two of them were empty

Run `48096910887` printed `8/9 shown - EMPTY BUT PAINTED: module-clock, module-latch`. Both modules were
mounted and both had **zero rows**.

The scene already had `<span id="scene-clock">` for the top-bar time and `<span id="scene-latch">` for the
latch badge. The new module lists reused those exact ids. A duplicate id is not an error a browser
reports — `getElementById` silently returns the **first** match — so `mountModule` appended `<li>` rows into
a header `<span>`, which cannot hold them, and the module's own list stayed empty. Every gate that asked
"is this module mounted" saw a mounted module.

**The gate that should have caught it asserted `listId: 'scene-${id}'`** — it encoded the naming convention
that caused the defect. It now checks the property, that the list id resolves to an element inside its own
module, and a new gate asserts every id in the page is unique.

### 4.2 "0px wider than the viewport (6 element(s))"

A sentence that contradicts itself: an overflow of zero, a failure, and six culprits. Both halves were
true. The **document** overflowed by zero, and six cards sat beyond the right edge because B4 turns every
phone rail into a horizontal scroll-snap strip and a swipe brings them in.

The gate was measuring the wrong thing. Overflow is content the page **cannot bring into view**; a card in
a scroller is exactly content it can. The walk now walks ancestors for an `overflow-x` scroller, and the
gate counts only unreachable elements — published as `reachableInScroller` so "six elements, zero pixels"
is explained rather than merely permitted.

### 4.3 The overflow scan was weighing paint

The remaining three "overflowing elements" were not layout at all. A path inside a region-sized
`<svg width=100%>` has a bounding rect that follows its stroke, so a beam drawn near the right edge reports
a rect past the viewport while contributing **nothing** to the document's scroll width — the SVG clips it.
The band is also `aria-hidden` and `data-decorative`.

Counting them made the gate unfixable: the layout was correct and the report was about paint. The scan now
skips SVG subtrees and decorative layers, because an element that cannot affect layout is not an overflow.

**And the reason text did not name the elements.** The spec printed the gate's `reason`, and the reason
omitted the element list whenever unreachable elements existed — so the annotation said `(3 element(s))` and
stopped. That is the same blind spot as `[]` for a 40 px overflow, one layer up: the data existed and the
message did not carry it. The reason now carries tag, id, class and right edge for each culprit.

### 4.4 The five B3 gates, and why each is a measurement

| Gate | Requirement | How it is measured |
| --- | --- | --- |
| Frame -> DOM | <= 500 ms | A reading copied from the live stream, given a value no machine would produce at that moment (199 logical CPUs), delivered through the same listener the stream uses. Nothing stubbed; the page's own `applyReading` runs. `MutationObserver` timestamps the DOM change. |
| No flicker | 0 node replacements | Five frames with different CPU loads. **Element** removals count as replacements; `characterData` updates are what an in-place update looks like. Zero removals required. |
| Command ack | <= 100 ms | Measured from the keystroke to the optimistic echo, which is the acknowledgement. The router's reply is a different claim and A-REV 4 already measures it. |
| Cut -> Degraded | <= 2 s | `cutStream()` closes **the product's own EventSource** — what a dropped network does to it. The watchdog has to notice the absence; it cannot be told. Then EVERY visible module must carry `data-stale`. |
| Reconnect | restores + clears | `reopenStream()` goes through the product's own connect path, so the recovery measured is the product's. |

**Why `cutStream`/`reopenStream` are seams on the product's own stream:** a test that closed a socket it
opened itself would measure a connection the product never used. Neither seam can fabricate a reading — they
only stop and start a connection.

**Stale marking asserts ALL, not most.** A stale marker on some modules is worse than none: it tells the
reader the others are current when nothing has arrived for any of them.

---

## 5. CONFORMANCE — B1 to B5, with the test behind each

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| **B1** | >= 8 live modules on desktop, borderless line-art | **PASS** | 8/9 shown on all viewports; `B1: at least eight modules are visible on desktop...` (t47) |
| **B1** | Each declares endpoint, tier, last-update | **PASS** | `B1: at least eight modules are visible on desktop, and each declares its source, tier and update` (t47) - one test, because a module count without provenance is a count of boxes |
| **B1** | CPU bars, RAM bars, network graph, process table (real names), disk, battery, git, approvals, watchpoints, latch, large clock with real date | **PASS** (battery **absent on CI by design**) | module defs in `scene.js`; `t17-resource-fabric` 5/5 (`/proc/net/dev`, `/sys/class/power_supply`, `topProcesses`); §3.1 table |
| **B1** | Weather only with a real source | **NOT DELIVERED** | §6; `B1: weather is not delivered, and no module invents it` (gate) |
| **B2** | Real ring-buffer samples, no synthetic fill, short history labelled | **PASS** | `graphCell()` refuses < 2 samples and says `1 sample - no line yet`; `B2: a short sample history draws a short line and says so` (t47) |
| **B2** | No-data modules collapse (A-REV holds) | **PASS** | `A-REV 2: a module with no data is not visible and not interactive` (t47) - still green |
| **B3** | Live via the existing stream, no polling | **PASS** | `B3: a telemetry frame reaches the module DOM within 500ms - measured, not asserted` (t47) requires the frame to arrive **on the existing stream**; one SSE connection, §3.1 |
| **B3** | Sensor change visible <= 500 ms | **PASS** | `B3: a telemetry frame reaches the module DOM within 500ms` |
| **B3** | 0 node replacements | **PASS** | `B3: steady-state updates mutate text in place` |
| **B3** | Command ack <= 100 ms | **PASS** | `B3: a command is acknowledged within 100ms` |
| **B3** | Cut -> Degraded <= 2 s, stale on every module | **PASS** | `B3: a cut stream reaches Degraded within 2s and marks EVERY module stale` |
| **B3** | Reconnect restores | **PASS** | `B3: a reconnect restores the live state and clears every stale marker` |
| **B4** | Phone = swipeable cards, not squeezed desktop | **PASS** | `B4: on a phone each rail is a snap strip whose cards can be swiped into view` (t47) - measured at 390x844: `scroll-snap-type: x`, a real scroller, `scroll-snap-align: start`, each card >= 60 % of its rail, `min-width: 0`, **and the strip actually scrolls, bringing the last card into view** |
| **B4** | Phone band and overflow gates hold | **PASS** | Same test: document overflow measured at 390x844; `scene_horizontal_overflow_px` (walk) holds the whole-document rule on all three viewports |
| **B5** | Beams only to modules with data | **PASS** | `A-REV 3: every beam endpoint is within 20px of the module box it points at` (t47) - asserts the drawn set **equals** the set of visible modules with rows, and fails if that set is empty |
| **B5** | Endpoint within 20 px | **PASS** | Same test, second assertion; `scene_beam_endpoints_within_20px` publishes per-viewport worst **0 px**, and the walk fails the run if any beam is over |

### 5.1 A correction, made against myself

While refreshing §8's accounting I "fixed" seven PASS rows in the table above by naming the test behind each.
**Seven of those names did not exist anywhere in the repository.** I wrote
`B1: every visible module declares...`, `B1: the process table shows real process names...`,
`B3: one event stream carries every live value...`, `B4: the phone band holds between 180 and 260 px`,
`B4: no viewport overflows the document`, `B5: a beam is drawn only to a module that has data` and
`B5: every beam endpoint is within 20px of its module edge` into a conformance table, each marked **PASS**,
each with a plausible test id beside it. None of them was ever written. The B4 and B5 rows had also been
citing an eighth name that exists in a **different file** than the one claimed.

A fifth name, `B4: content inside a horizontal scroller is reachable`, does exist - as a gate in
`stage-a-scene-gates.test.js` that tests the overflow judge in isolation. The report attributed it to `t47`.
That is the milder error, and it is the same error.

**This is the worst failure mode this project has.** A report is read *instead of* the code, so a fabricated
test id is more dangerous than a missing one: it converts "not delivered" into "delivered and verified", in
exactly the format the charter asks for, and no reader can tell by reading.

**What was done about it, in order:**

1. **The B4 gap was closed by writing the test, not by deleting the row.** There genuinely was no phone test
   on `/scene`. `B4: on a phone each rail is a snap strip whose cards can be swiped into view` now measures, at
   390x844: `scroll-snap-type: x`, a real scroller, `scroll-snap-align: start`, each card at least 60 % of its
   rail, `min-width: 0`, zero document overflow - **and the swipe itself**: the strip's `scrollLeft` moves, and
   the last card starts outside the rail's box and is inside it once the strip is scrolled to its end.

   That test's **first** version asserted a card must occupy at least 50 % of the *phone's* width, and failed
   5/5 at `0.39`. The CSS was right and the assertion was wrong: the phone keeps two rails side by side,
   because a full-width rail would make the aside taller than the Core, and the Core must stay the largest
   painted box on every viewport. I had already started "fixing" the stylesheet to match the test when the
   stylesheet's own comment explained the measurement, and the change was reverted before it was committed.
   The test now asserts the properties that distinguish a swipe strip from a squeezed column, plus the
   gesture, and contains no hardcoded fraction of the screen.
2. **The B1/B3/B5 rows now cite tests that exist**, and where the honest evidence is a walk gate or the fabric
   suite rather than a t47 test, the row says so by name instead of inventing a browser test.
3. **A gate now checks the report mechanically.** `REPORT: every test name the report cites actually exists in
   the suite` extracts every cited name from §5 and requires it to appear verbatim as a test title - and
   requires the file named beside it to be the file that contains it.
4. **The gate was proven to bite, twice.** Swapping a correct citation for a non-existent name makes it fail
   (`cites test names that do not exist`); swapping it for a real name in the wrong file makes it fail
   (`points at the wrong file`). A guard that has never been seen to fail is not a guard.

**The limit of that gate, stated rather than implied:** it proves a cited test *exists* and is *where the
report says*. It cannot prove the test asserts what the row claims. §5's rows were checked by reading each
test's assertions; that check is a reading, not a measurement, and the reader should weigh it as one.

---

**Acceptance per viewport/identity:** >= 8 visible modules **yes**; <= 15 interactive **yes** (4/4/8, selector
list published per viewport); no page scroll **yes**; no clipped content **yes**; contrast >= 4.5:1 **yes**
(t46 measures 6.77:1 worst on the deck; t32's 5624-run audit finds 0 violations); zero console errors
including CSP **yes**.

---

## 6. NOT DELIVERED — with the reason

No row here carries a test id for a *delivery*, because there is no delivery. Where a test exists it asserts
the **absence**, and that is what its id names.

| Item | Why |
| --- | --- |
| **Weather** | **NOT DELIVERED.** No real source exists in this system — no provider, no API key, no station. The charter's rule is that weather appears only if a real source exists, so it does not appear. A gate asserts the absence, because a hardcoded forecast added later would look like a delivery to every test that only counts modules. |
| **Battery on CI** | **ABSENT BY DESIGN.** The runner is a desktop with no battery. `resources.battery` returns `available: false, reason: 'NO_BATTERY'`, and the module collapses. Reporting 0 % would be a reading of a battery that is not there. The laptop path is tested by injection (`capacity: 87, charging: true`), and the clamp at 0-100 is tested too. |
| **Screenshots viewed** | The review set is rebuilt (`stage-a-review`, 217,477 B: 3 viewports + manifest + contact sheet). **NOT VIEWED** — download blocked here, no local Chromium. |
| **60 fps on owner hardware** | 59 fps on CI under software rendering, labelled `[CI-only (software renderer)]`. **UNVERIFIED** on the owner's machine. |
| **Windows / macOS** | `/proc/net/dev` and `/sys/class/power_supply` are Linux paths. On another platform the fabric reports `NETWORK_COUNTERS_UNREADABLE` / `NO_BATTERY` and both modules collapse. Nothing was run on either. |
| **Cutover** | Untouched; `/` remains the default. |

---

## 7. The review set

Uploaded by CI as **`stage-a-review`** from run `48113366869`:

- **3 viewport images** (desktop 1600x900, laptop 1280x720, phone 390x844), JPEG ~70.
- **1 `manifest.json`**, **1 contact sheet**, **217,477 bytes** (cap 2.5 MB).
- **NOT VIEWED** — not by a human, not by a model here. They are listed so the owner can open them, and they
  are **not evidence** that anything looks correct.

---

## 8. Accounting

| | |
| --- | --- |
| Tests, total | **4701** |
| Passing | **4699** |
| Failing | **0** |
| Skipped | **2** |
| Scene gates | **147 / 147** |
| `t47-scene.spec.mjs` | **33 tests** |
| Browser tests in the flake-hunt | **64** |
| Modules declared | **11** |
| Modules live on CI | **8** (git collapsed, battery absent) |
| Flake-hunt runs, total | **15** |
| Final hunt | **0 flaky / 0 always failing / 64 always passing** |
| Test-change ledger | through **L-108** |

---

## 9. The flake-hunt, and the eight defects it found

**Five identical runs, a 5-way matrix, `fail-fast: false`** - because attempt 2 failing must not cancel 3-5 and
truncate the sample the job exists to measure. Each attempt publishes its failures' **own assertion text**; the
summary computes the table and keeps flakes and deterministic failures apart.

The hunt ran **eight times**, not once. Each run's table named something that a single green run would not have.

### 9.1 The progression - every table, verbatim from CI

| Run | Commit | Flaky | Always failing | What the table named |
| --- | --- | --- | --- | --- |
| `48155658604` | `c5a9ba5` | 1 (t46) | 2 | five B3 tests still red |
| `48163552041` | `4d3fccd` | 1 (t46, **1/5**) | 2 | ack observed the **wrong element**; flicker 5/12 |
| `48170962947` | `6667525` | 1 (t46, **3/5**, two assertions) | 2 | flicker `removed 8 (added 9)` |
| `48202384678` | `6292571` | 2 | 2 | B2 sparkline `got 0`; `mounted set changed (... disk, network ...)` |
| `48208062588` | `a8d14e9` | 2 (T-38) | **2 - identities unread, annotation truncated** | flicker now **passes** its first assertion |
| `48213569896` | `db142db` | 1 (ack, **110 ms / 130 ms**) | **0** | first run with **zero always-failing** |
| `48218863965` | `3c11868` | 1 (T-46, **4/5**) | **0** | console errors, not failed requests |
| `48223597040` | `bb2783f` | 1 (T-46, **2/5**) | **0** | the workshop receipt |
| `48228618005` | `9f41005` | 2 (T-38, T-46 1/5) | **0** | `ERR_CONNECTION_RESET` on an in-flight GET |
| `48233370521` | `e064d0c` | **0** | **0** | **63 / 63 always passing** |
| `48238745367` | `2adccf9` | 0 | **1 - my new B4 test** | the test never left `/`; a deterministic harness defect |
| `48240772335` | `bbec7e5` | 0 | **1 - B4, `0.39`** | a real number measuring a claim I had wrong (L-106) |
| `48245999992` | `fa2a1ce` | 3 (T-38, T-40, **B4 `a strip of 1 cards`**) | 0 | a wrong population in the swipe filter (L-107) |
| `48251621873` | `b5c25dd` | 1 (**T-40, now readable**: `greeting-candidate`, `data-candidate`) | 0 | a field the client never read (L-108) |
| **`48257629748`** | **`e8def9f`** | **0** | **0** | **64 distinct tests, 64 always passing** |

**Note the shape of that table.** The flake count went **down** four times and back **up** twice, and both times
it went up it was because I had added or corrected a test. A candidate suite that only ever improves is a suite
whose new tests are not being run. The two `ALWAYS FAILING` rows at `48238745367` and `48240772335` are the
flake-hunt doing its most valuable job: reporting a **deterministic** defect in the harness rather than folding it
into a rate.

### 9.2 The final table, verbatim from CI run `48257629748`

```
attempts collected: 5 (1, 2, 3, 4, 5)
64 distinct test(s): 0 flaky, 0 always failing, 64 always passing
```

| Test | #1 | #2 | #3 | #4 | #5 | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| All 64 distinct browser tests | pass | pass | pass | pass | pass | **STABLE - 5/5** |
| B3 telemetry (500 ms) | pass | pass | pass | pass | pass | **STABLE** |
| B3 flicker (0 node replacements) | pass | pass | pass | pass | pass | **STABLE** |
| B3 command ack (<=100 ms) | pass | pass | pass | pass | pass | **STABLE** |
| B3 stream cut / reconnect | pass | pass | pass | pass | pass | **STABLE** |
| T-46 deck fits one viewport | pass | pass | pass | pass | pass | **STABLE** |
| T-38 values / workspace / trace | pass | pass | pass | pass | pass | **STABLE** |
| Node.js test suite | pass | - | - | - | - | **4701 / 4699 pass, 0 fail, 2 skipped** |

### 9.3 What the hunt actually found: eight defects, none of them a slow test

The flake table never once named a test that was merely slow. Every flaky entry was a **defect**, and six of
the eight were in the product or in the harness's account of the product:

1. **The ack observed the wrong element** (`48163552041`). The test watched `#scene-stream` (the stale banner)
   instead of `#scene-reply`. A test asserting the wrong element is not a flake; it is a test that never tested.
2. **The graph rebuilt itself every frame** (`48170962947`). `removed 8 (added 9)`. `sparkline()` built a new
   `<svg>` per call. The fix was to make the node set **structurally static** - build once, then write only
   `hidden`, `points` and `textContent`. `sparkline()` is deleted; `sparkPoints()` is the only geometry writer.
3. **The gate was measuring its own data removal** (`48202384678`). The test sent a partial `resources` frame,
   which **replaces** the whole section, so disk and network vanished and their rows were removed - correctly.
   The page was innocent. The test now clones `__apexScene.resourcesSnapshot()` and varies values only.
4. **The acknowledgement waited on the network** (`48213569896`, measured **110 ms** and **130 ms** against a
   100 ms budget). The submit handler set `data-pending` - an attribute the owner cannot read - and wrote no
   text until the router answered. An acknowledgement means the reader sees the line was **taken**; a receipt
   means the router has **answered**. Those are two facts; the screen now states both, separately.
5. **The product threw away its own receipt** (`48223597040`). Composing a sheet wrote `stored: ws-xxxx`, then
   immediately simulated it and overwrote the line. The artifact id existed only between two awaits and was
   gone from the screen afterwards. The walk reading at the wrong instant is what a person does when they look
   away and back; the page had thrown the receipt away. It now keeps both facts and the id.
6. **The test blamed the product for its own outage** (`48218863965`, `48228618005`). PASS 3 verifies Degraded
   by calling `fixture.stopServer()`. Every request in that window is refused *correctly*, because there is no
   server - and they were counted as product defects, but only when the page happened to poll during the
   outage, which is the definition of a flake. Closed in **three** channels: the `requestfailed` list, the
   browser-generated **console** error, and the requests **already in flight** when the sockets reset - the last
   one because `stopServer()` resets open connections, so the failure is reported *after* the window opens.

7. **A field the client never read** (`48251621873`). The listing sends `base: { exists, digest }`; the client
   read a flat `record.baseDigest`, which a listing row does not have. Every candidate hydrated from the ledger
   rendered "base absent (the file does not exist yet)" for a file on disk, and the merge discarded the ledger's
   digest in favour of the page's `null`. T-40 flaked 1-in-5 for four runs on this.
8. **An assertion that could not say its own name** (`48245999992`). Not a product defect but the reason six
   others were invisible: Playwright prints failures in ANSI colour and GitHub truncates from the front, so the
   expected text never survived. All 27 `toContainText` assertions in t38/t40 now carry `T-38 <element>` /
   `T-40 <element>`, printed **before** the coloured block. The very next run failed with
   `T-40 greeting-candidate` and `T-40 data-candidate` - which is how (7) was found at all.

**(6) is the one worth reading twice.** L-100 fixed the request list. The next run failed 4/5 on console errors
- the same refusal, a second channel. L-101 fixed that. The next run failed 1/5 on a GET that had been issued
*before* the window opened - a third channel. Each patch was correct and each was incomplete, because "the walk
takes the server away" is one fact with several observable consequences. The final fix declares the window
**once, above both listeners, with the in-flight set snapshotted before the sockets close** - and a finite
ceiling (**600**) on each excused count, so a retry storm still fails. Nothing was excused by widening a
pattern: the console excuse matches `^Failed to load resource: net::ERR_(CONNECTION_REFUSED|CONNECTION_RESET|
EMPTY_RESPONSE)` and **nothing else**. CSP violations and uncaught exceptions are still never excused, so the
acceptance criterion "zero console errors INCLUDING CSP" is intact.

### 9.4 t46's open defect - reproduced, diagnosed, fixed

The report's previous revision recorded a **1-in-5 console-error flake** as open and deliberately unfixed. The
hunt reproduced it at **4/5** and then **1/5**, and both were real: a refusal and a reset the walk caused
itself. Fixed by the outage window (§9.3 item 6), **not** by relaxing the gate.

### 9.5 t40 / L-74 - one more reproduction attempt

`t40-changeset-drift-command-help.spec.mjs` **passed 5/5** in every one of the eight flake-hunts. L-74's
behaviour has not reproduced in 40 consecutive CI attempts, so it remains recorded as an unreproduced
historical failure rather than a live one. **It is not marked closed**: nothing was changed on account of it,
so nothing can be said to have fixed it.

### 9.6 T-38 - the instrument is fixed; the cause is not proven

T-38 flaked **twice** in this sequence (`48208062588`, `48228618005`), both times on `toContainText` with the
expected text clipped out of GitHub's annotation. **I never changed T-38's assertions or the product code they
read.** Its final runs are 5/5 and then 5/5 again, which is evidence and not proof: a 2-in-9 historical rate and
two clean runs are entirely compatible.

**What did change is the instrument.** Every `toContainText` and `not.toContainText` in T-38 now carries
`T-38 <element>`, printed before Playwright's coloured block, so the next failure will name its element the way
T-40's did. That is the difference between a flake that can be diagnosed next time and one that cannot. It is not
the same as having diagnosed it.

This is reported as **the one test in this suite with an intermittent failure whose cause I cannot name.** The
suite agrees with itself across two full five-run hunts; that is a claim about the suite, and it is weaker than a
claim about every test in it.

---

## 10. Test changes that weakened anything

**None.** Every change adds an assertion or strengthens one. Three changes replaced an assertion that had
become **false**, and each replacement is stricter:

- `t17` asserted `network.reported === false`. That was true when nothing read a counter, and it protected
  the wrong thing — the source exists. It now asserts the counters are real, that one sample **cannot**
  produce a rate, that a frozen clock is refused, and that an injected machine without a battery is
  disclosed rather than faked.
- `ui-server` asserted `network.available === null` for the same reason. It now accepts a real reading **or**
  an honest absence, and never a number that means nothing.
- The module gate asserted `listId: 'scene-${id}'` — the naming convention that caused the duplicate-id
  defect. It now checks the list is inside its module.

---

## 11. What remains open

1. **T-38's intermittent `toContainText`, 2 failures in 9 recorded runs, unexplained.** §9.6. It passed 5/5 in
   both final hunts, which is not the same as fixed: nothing was changed, so nothing can be said to have fixed
   it. Its assertions now carry labels so the next occurrence names its element; that is a better instrument,
   not a diagnosis. **Not marked closed.**
2. **The review set has not been viewed.** This sandbox cannot download CI artifacts and has no Chromium.
   Every visual claim in this stage is bounded by that, and the report says so where it makes one.
3. **60 fps on real hardware.** CI-only; measured on the runner, not on the owner's machine.
4. **Battery is untested on a machine that has one.** The path is covered by injection, not by a laptop. On CI
   the module collapses with `NO_BATTERY` rather than showing 0 %, which is the correct behaviour and is not
   the same thing as having tested a battery.
5. **The cutover.** Still the owner's decision.

**On (1), stated plainly:** the suite now agrees with itself across five full runs - that is a stronger claim
than any single green run, and it is not a claim that every test in it is understood. One test has an
intermittent failure whose assertion text I have never been able to read. Reporting five green runs as though
they explained it would be the same error this stage spent eight hunt-runs correcting.

---

## 12. The stop

**STAGE B is complete through B1-B5.** The five B3 gates are measurements; the flake-hunt ran **eight times**,
and the last one has **0 flaky, 0 always failing, 64 of 64 always passing** - but the count of green runs is not
the interesting number. The interesting number is **eight**, the number of distinct defects the hunt found, and
**three**, the number of consecutive times the fix for a defect merely moved it to another instrument channel.
**Stage C waits for these results and the owner's go** - this report is those results.

I am stopping here. **No Stage C work will begin until the owner replies.**

**Two things I want to name rather than ask you to decide.**

*First*, the most useful evidence in this stage came from running the same thing five times and reading the
number that did not move. A single green run tells you the suite agrees with the code. Five runs tell you
whether the suite agrees with *itself* - a different question, and the one that produced every fix above. **Not
one of them was "a slow test."** They were a test watching the wrong element, a gate measuring its own data
removal, an acknowledgement that waited on the network, a page that threw away its own receipt, a walk that
blamed the product for an outage it caused itself (in three separate channels), a new test that never left the
page it was launched on, a swipe filter that counted the wrong population, and a client reading a field the
server has never sent.

*Second*, and this is the uncomfortable one: **five green runs do not mean the suite is understood.** T-38
flaked twice and passed five times, and I never changed it. It is reported as the one unexplained intermittent
failure rather than folded into the green. If you would rather I spend the next session reading T-38's actual
expected text than starting Stage C, that is the right call to make with this paragraph in front of you - and
it is a decision about evidence, which is yours, not mine.
