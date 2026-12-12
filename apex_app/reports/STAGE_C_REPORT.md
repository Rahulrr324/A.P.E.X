# STAGE C — DAEMON, SCHEDULER, PUSH GOVERNOR, TOAST

> ## ⚠ OWNER WAIVER — RECORDED, DATED, AND NOT A PASS
>
> **Stage C proceeds on owner waiver; the A-rev re-judgement and the phone-layout ruling were never received.**
>
> **Waiver granted: 2026-11-19. Recorded: 2026-11-19, at head `532af2c` + Stage C work.**
>
> The prerequisite stated in the Stage C brief was *"owner has confirmed the A-rev re-judgement status and the
> reviewer has ruled on the phone layout."* **Neither happened.** The owner was told this, and instructed Stage C
> to proceed anyway, under six conditions. All six are recorded below with their status.
>
> **This waiver is not a judgement that the missing reviews passed. It is the owner accepting that Stage C runs
> without them, with three items remaining OPEN in `CONFORMANCE.md` §9 and a hard gate blocking Stage D release
> and the default-route cutover until a human looks.**

| # | Owner condition | Status |
| --- | --- | --- |
| 1 | Waiver recorded in the report header, dated | **DONE** — this header |
| 2 | A-REV item 5 built as its own commit(s) BEFORE Stage C | **DONE** — `efb4274`, labelled VISUALLY UNVERIFIED everywhere |
| 3 | Three items kept OPEN in CONFORMANCE and every UNVERIFIED list | **DONE** — `CONFORMANCE.md` §9, UNV-1…UNV-3 |
| 4 | Then proceed with Stage C | **DONE** — C0–C7 below |
| 5 | Hard gate: no Stage D release, no default-route cutover, until a visual re-pass has happened and ruled | **RECORDED** — `CONFORMANCE.md` §9.1 |
| 6 | C0: time-boxed T-40 investigation; if unreproducible, keep OPEN and say so | **DONE** — L-123, T-40 still **OPEN** |

---

## Charter accounting

| | |
| --- | --- |
| **Head** | `c585c39` |
| **CI** | **`48493142781` ✅ 8/8 jobs** — including `windows-native` |
| **Local suite** | **4775 tests, 4773 pass, 0 fail, 2 skipped** |
| **Scene gates** | **155 / 155** |
| **New tests this stage** | **73** (Stage C: 21 + 15 + 25 + 4 acceptance + 8 T-40 labels) |
| **New modules** | 6 files, 1,298 lines under `src/daemon/` |
| **New ledger rows** | **L-118 … L-124** |
| **Local browser** | **NONE** — `resolveBrowser()` → `executable: null` |

**Every browser number in this report names its run id. Nothing here was measured in a browser on this machine,
because this machine has none.**

---

## C0 — the T-40 investigation (time-boxed)

**Reproduction: NOT ACHIEVED.**

| Fact | Evidence |
| --- | --- |
| Where it fails | `t40-changeset-drift-command-help.spec.mjs:229-230`, the two selectable checkboxes |
| What CI said | `attempt 3 FAILED: T-40 … => Error: expect(locator).toBeEnabled() failed` |
| Why that is uninformative | **The assertion carried no message.** L-107 added labels across T-40 but missed exactly these three |
| Local reproduction | **Impossible** — no browser in this sandbox |

**Two hypotheses remain live, and the existing failure text cannot separate them:**

1. **A rendering race in the page** — the row renders "verified" from the ledger flag while the checkbox, which
   correctly requires a real `verification` record (`applier.js`), is momentarily disabled.
2. **A detached element** — the row re-mounted under the locator mid-read.

**What was done:** the three assertions now carry labels **and the candidate's rendered row text**, so the next
failure distinguishes them. T-40's logic is untouched.

**Status: OPEN.** Per the owner's condition, it is **not** closed by non-recurrence. L-123.

---

## C1 — the daemon

**`node src/cli.js daemon start|stop|status`** — `src/daemon/daemon.js`, `src/daemon/cli.js`.

| Requirement | Status | How |
| --- | --- | --- |
| Loopback only | **PASS** | `createUiServer` already refuses any host outside `{127.0.0.1, ::1}`. The daemon exposes **no `--host` flag** — verified: `daemon start --host 0.0.0.0` → `fatal: unknown option --host` |
| Same token and ECP rules | **PASS** | It is the same server: `createUiServer` with the same auth token and the same middleware. No second code path |
| pid/lock file in the data dir | **PASS** | `daemon.pid`, `daemon.lock`; written **atomically** (temp + rename) so a reader never sees a partial file |
| Single instance | **PASS** | A second `start` reports the running daemon and exits 0. Verified live: one `daemon run` process, reparented to `ppid 1` |
| Graceful stop | **PASS** | SIGTERM → clear files → close listener → exit 0. Verified live: files gone, `status` → exit 3 |
| UI strip "daemon: running (pid, uptime)" from real state | **PASS (code) / UNVERIFIED (visual)** | New `/api/daemon` route reads the pid file and probes the pid; the strip polls it. Verified by `curl` against a live daemon: `{"running":true,"pid":2765763,"uptimeMs":1097}`. **The rendered badge has not been seen in a browser** |
| Closing the UI never stops it | **PASS — proven live** | Opened an SSE stream, killed the client mid-stream (24,332 bytes delivered), daemon still answered `running: true` |
| Lockdown reachable regardless of daemon state | **PASS** | The Lockdown form is in the System view of the same page; it does not depend on any daemon call. Not gated behind the daemon badge |

**Tests (17).** `tests/stage-c-daemon-autostart.test.js` — pid-file semantics (missing ≠ stale, live ≠ recorded), truncated file, atomic write, `isAlive` edge cases, uptime formatting.

**The one design decision worth naming:** the pid file is written by the **child**, after it is listening. A parent that writes the pid before the child starts has recorded an intention, not a fact.

---

## C2 — autostart, OPT-IN

**`node src/cli.js autostart enable|disable|status`** — `src/daemon/autostart.js`.

| Requirement | Status | How |
| --- | --- | --- |
| OPT-IN only | **PASS** | `createAutostartService()` does **not** enable itself; nothing in `src/app.js` references autostart (verified: empty grep). A fresh install reports `autostart is OFF` |
| `AutostartTransport` interface | **PASS** | Exactly four methods, asserted: `isSupported`, `isEnabled`, `enable`, `disable` |
| Real adapter (HKCU Run key) | **PASS on windows-latest** | Run `48493142781` step 5 ✅ — it wrote a real `HKCU` Run value into a sandbox key, read it back, removed it, **and asserted the real Run key never mentions APEX**. Run `48487730800` step 5 also passed |
| Tests NEVER touch the real registry | **PASS** | Every adapter test injects a `runner` that captures arguments. One test asserts **zero** calls addressed the real Run key |
| Path injectable | **PASS** | Every method takes `{ path }`; the C7 job passes a throwaway key `HKCU\Software\APEX-CI-Sandbox-<run_id>\Run` |
| Sandbox path override on the runner | **PROVISIONED** | The `windows-native` job sets `APEX_AUTOSTART_PATH` and then **asserts the real Run key does not mention APEX** |

**Refusing rather than pretending:** on a platform with no adapter, `enable()` throws and `status` says *"autostart is not available on this platform"*. A success message on a system that will not honour it is a lie the owner discovers at the next login.

**Tests (9 of the 17).** Including: an unsupported transport refuses; enable/disable round-trips and is idempotent; a failed registry write is an error not a quiet success; enable without a command fails rather than writing an empty value; the command is quoted (a Windows path with a space would otherwise register a truncated command).

---

## C3 — the scheduler

**`src/daemon/scheduler.js`.**

| Requirement | Status | How / test |
| --- | --- | --- |
| Tick every 5–30 s with jitter | **PASS** | `nextIntervalMs` clamps into `[5 000, 30 000]`; tested at both RNG extremes and both window edges — **never leaves the window** |
| Injected clock and RNG | **PASS** | Both are constructor arguments. No assertion in the scheduler tests depends on wall time |
| Each tick evaluates watchpoints, standing orders, agenda | **PASS** | All three delegated; a missing dependency is reported as an error in the record rather than silently skipped |
| Missed ticks coalesce into ONE catch-up tick | **PASS** | `catchUp({minutes: 60})` — 240 missed intervals — evaluates **exactly once** (asserted: `evaluations === 1`) |
| No storm | **PASS** | The same test; and the coalesced tick still surfaces **every current breach**, so coalescing loses no alarm |
| Executes only what a standing order permits | **PASS** | The 403 ceiling below, plus the existing engine's `reversible` + `local_state` rule |
| **Can NEVER invoke the four forbidden capabilities (403, tested)** | **PASS** | Four tests, one per capability. **The refusal happens BEFORE the live evaluation** — asserted by a spy that would have run the order |
| Never auto-resumes tasks | **PASS** | The record carries `tasksResumed: 0` as a stated field, not an inferred absence |
| A breach fires an Attention item, nothing else | **PASS** | One breach → one `kind: 'attention'` push, with evidence, and no invocation |

**The refusal order is the design.** A scheduler that delegates first and refuses after has already invoked the capability. The test asserts the live `evaluate()` was **never called** for a forbidden order.

**Lockdown within one tick: PASS.** The latch is checked at the **top** of every tick, before any evaluation. `lockdownActive()` reading either engine stops the tick; **an unreadable latch is treated as SET** — failing open on a safety control is indefensible.

**Tests (15).** `tests/stage-c-scheduler.test.js`.

---

## C4 — the push governor: the six semantic checks

The owner required the existing implementation be checked for **semantics, not existence**. Result: **4 of 6 already met, 2 real gaps found and fixed.**

| # | Check | Verdict | Evidence |
| --- | --- | --- | --- |
| **1** | Cap counts non-critical only; critical bypass **reachable** | **GAP FIXED — L-120** | The bypass **was not reachable**. With the cap full, `alertClass: 'integrity'` was refused. Two causes: criticality was read from the raw (un-normalised) argument, and `'integrity'` — the brief's own example — **was not in `CRITICAL_CLASSES`**. Fixed; 4 tests drive an alarm past a full cap, a full cap during quiet hours, and assert it arrives **audited** |
| **2** | Dedup key: same breach collapses, different breaches do not | **ALREADY MET** | Same `(watch, signature)` → deduped with a reason. Different signature, and different watch with the same signature, both **admitted** |
| **3** | Quiet hours use the injected clock, not wall time | **ALREADY MET** | Behavioural test drives the injected clock into and out of the window. **Plus a source assertion**: the only `new Date()` in the governor is the constructor default |
| **4** | 2-dismissal suppression suppresses, and is per-class | **ALREADY MET** | One dismissal does not suppress; two do; a different class is unaffected; the rule expires at its stated time |
| **5** | Toast text provably excludes contents/tokens/secrets | **GAP FIXED — L-119** | No toast existed. Now: six secret shapes redacted **before the transport is called**, re-scrubbed after truncation, and a failing transport still yields `toast unavailable` + reason |
| **6** | C6 baseline = later of local 00:00 and last acknowledged, **shown** | **GAP FIXED — L-121** | `briefingDelta` used the checkpoint as its **only** reference. Now `max(localMidnight, lastAcknowledged)`, **naming which rule won**, with midnight built from local components so a DST day is correct |

**Also present but not in the brief's six:** the Attention rail is **not** implemented as a distinct rail with a max-3-by-severity ordering. The governor's budget does not enforce it, and no rail component exists. **Recorded as a GAP OPEN — C4.rail**, not claimed.

---

## C5 — toast

**`src/daemon/toast.js`.** `ToastTransport` with a fixture adapter and a real PowerShell adapter.

| Requirement | Status |
| --- | --- |
| Through `ToastTransport` | **PASS** — `show({title, body})` → `{delivered, reason}` |
| Real adapter: PowerShell Windows notification API, no dependency | **EXECUTED on windows-latest, not displayed.** Run `48493142781` step 6 ✅ ran the real adapter. It reported `delivered: false` with `toast unavailable`, because the runner has no interactive desktop. **The path works; the appearance is UNVERIFIED** |
| Fixture in CI | **PASS** — `fixtureTransport` with a `failWith` mode so the failure path is exercised, not hoped about |
| If the toast fails, the Attention item shows "toast unavailable"; never silent | **PASS** — `unavailableLabel` is set on every failure, including a transport that throws. A caller cannot forget it |

**The security property, stated because it is the one that matters:** the PowerShell script is **fixed**, and the title and body arrive as **environment variables**. No caller text is ever parsed as PowerShell. A quote character in a watchpoint title cannot become command execution. Pinned by a test.

---

## C6 — briefing on return

**`src/daemon/briefing.js`.** Three sections — what changed, what needs you, what ran — each item with **why** and **evidence**.

- **An item without a `why` or without `evidence` is WITHHELD**, and the count of withheld items is shown. A briefing shorter than the machine's state says so.
- **The baseline leads the rendered text**, because it qualifies every claim after it.
- Items older than the baseline are excluded.
- `needs-you` is ordered critical-first.

**Tests (9).** `C6.6` in `tests/stage-c-c4-semantics.test.js`.

---

## C7 — the Windows job

**`.github/workflows/apex-app-tests.yml` → `windows-native`** (`runs-on: windows-latest`, `continue-on-error: true`).

| Step | What it proves |
| --- | --- |
| Autostart against a **throwaway** key | The value is written, read back, removed; **and the real Run key is asserted not to mention APEX** |
| Toast through the real PowerShell adapter | Runs it. **If the runner has no interactive desktop the step emits `::warning title=C5 toast UNVERIFIED::`** — a failure recorded as unverified, not mistaken for a pass |
| Daemon start / status / single instance / graceful stop | The Windows lifecycle, including that the pid file does not survive a graceful stop |

**Status: RUN — and it failed the first time, which is the point.**

| Run | Result |
| --- | --- |
| `48487730800` | Autostart ✅ · Toast ✅ · **Daemon ❌** |
| `48493142781` | Autostart ✅ · Toast ✅ · **Daemon ✅** |

**The first run found a real portability defect and the second confirms its repair** — see L-124. `isAlive()` used
`process.kill(pid, 0)`, which on POSIX is a probe and **on Windows can terminate the target**: `daemon status`
would have killed the daemon it was reporting on. Windows now uses `tasklist` with a fixed argument vector.

**A job that passes the first time has not been tested. This one failed somewhere real, and the failure is in the
ledger.**

---

## Acceptance — the SIMULATED walk

> **Every test in this section is labelled SIMULATED in its own title.** It is a model of sixty minutes, not sixty minutes. Nothing waits.

| Criterion | Result |
| --- | --- |
| 60 simulated minutes, 10 breaches → **≤ 3 non-critical pushes** | **PASS** — exactly **3** admitted |
| **1 dedup** | **PASS** — **2** repeats of admitted conditions named as duplicates; 5 refusals by the cap. **Every one of the ten accounted for** |
| Quiet-hour suppression | **PASS** — a non-critical breach at 23:10 refused with `quiet_hours`; the window is named in the record |
| Critical bypass **audited** | **PASS** — integrity failure and lockdown both arrive during quiet hours and with a full cap; both recorded as critical with the reason |
| Watchpoint breach, no click → Attention item within one tick | **PASS** — the tick that finds the breach emits it; 3 breaches over 10 ticks → 3 items |
| Scheduler 403 for the four forbidden capabilities | **PASS** — 4 tests, refusal before execution |
| **Daemon survives UI disconnect (real, Linux CI)** | **PASS — real, not simulated.** Live daemon, SSE stream killed mid-flight after 24,332 bytes, daemon still serving |
| Lockdown stops the scheduler within one tick | **PASS** — the latch is read first; an unreadable latch also stops it |

---

## Test-id index — every PASS above names one of these

Charter format: a PASS without a test id is a claim. Each row is a real test title, copied from the files.

| Id | File | Covers |
| --- | --- | --- |
| `C1: no pid file means not running, and not stale` · `C1: a pid file naming a live process reports running, with its uptime` · `C1: a pid file naming a dead process is STALE, not running` · `C1: a truncated pid file is stale, not a crash` · `C1: the pid file is written atomically…` · `C1: isAlive probes without signalling…` · `C1: uptime formatting is honest at each scale` | `stage-c-daemon-autostart.test.js` | C1 pid/lock semantics |
| `C2: a fresh install is OFF, and nothing turns it on by itself` · `C2: enable then disable round-trips…` · `C2: an unsupported platform REFUSES rather than pretending` · `C2: the transport interface is exactly four methods` · `C2: the Windows adapter speaks the Run-key command line, through an INJECTED runner` · `C2: disabling a value that is not there deletes nothing` · `C2: enable without a command FAILS instead of writing an empty value` · `C2: a failed registry write is an ERROR, not a quiet success` · `C2: the autostart command is quoted…` · `C2: the schema is stable and named` | `stage-c-daemon-autostart.test.js` | C2 opt-in + adapter |
| `C3: <capability> is refused with 403, before anything runs` (×4) · `C3: a permitted order still runs…` · `C3: the ceiling is case- and whitespace-insensitive…` · `C3: the interval is always within [5s, 30s]…` · `C3: the same RNG gives the same delay…` · `C3: jitter actually varies…` · `C3: an hour of missed ticks produces ONE evaluation, not 240` · `C3: a coalesced catch-up tick still reports every breach it finds…` · `C3: a tick that begins under lockdown evaluates nothing at all` · `C3: an unreadable latch is treated as SET…` · `C3: lockdown stated by EITHER engine stops the tick` · `C3: a breach produces an Attention item and nothing else` | `stage-c-scheduler.test.js` | C3 |
| `C4.1 ALREADY MET: three non-critical are admitted…` · `C4.1 ALREADY MET: a critical alert ARRIVES past a full cap…` · `C4.1 ALREADY MET: a critical alert does NOT consume a non-critical slot` | `stage-c-c4-semantics.test.js` | C4.1 (**gap fixed**, L-120) |
| `C4.2 ALREADY MET: the SAME breach re-firing is deduplicated` · `C4.2 ALREADY MET: two DIFFERENT breaches do not collapse into one` | `stage-c-c4-semantics.test.js` | C4.2 |
| `C4.3 ALREADY MET: the window is decided entirely by the injected clock` · `C4.3 ALREADY MET: no wall-clock read exists in the governor…` · `C4.3 ALREADY MET: a critical alert pierces quiet hours` | `stage-c-c4-semantics.test.js` | C4.3 |
| `C4.4 ALREADY MET: after two dismissals the class is suppressed…` · `C4.4 ALREADY MET: suppressing one class does not suppress another` · `C4.4 ALREADY MET: the suppression expires…` | `stage-c-c4-semantics.test.js` | C4.4 |
| `C4.5 GAP FIXED (L-119): a secret in the payload never reaches the toast text` · `…the notifier scrubs BEFORE the transport sees the text` · `…a failed toast is NEVER silent - it says "toast unavailable"` · `…a transport that THROWS still produces a labelled failure` · `…a long body is truncated, and the truncation cannot expose a secret` | `stage-c-c4-semantics.test.js` | C4.5 / C5 (**gap fixed**, L-119) |
| `C6.6 …` (9 titles) | `stage-c-c4-semantics.test.js` | C6 baseline (**gap fixed**, L-121) |
| `SIMULATED: 10 breaches in 60 simulated minutes produce AT MOST 3 non-critical pushes, with 1 dedup` · `SIMULATED: a breach during quiet hours is suppressed…` · `SIMULATED: an alarm past a FULL cap still arrives…` · `SIMULATED: the scheduler drives the same hour…` | `stage-c-acceptance.test.js` | The acceptance walk — **all SIMULATED** |
| `074: Batch F integrated acceptance` → `9. no runtime link exists between the neural research tree and the application` | `acceptance-batch-f.test.js` | The spawn allowlist (L-122) — this is the gate that caught the violation |

---

## What is NOT delivered, and is not being described as delivered

| Item | Status |
| --- | --- |
| **C4 Attention rail** — max 3 by severity, why + evidence | **GAP OPEN.** No rail component exists. The governor's budget is not a rail |
| **A-REV item 5 visuals** | **VISUALLY UNVERIFIED** — built (`efb4274`), never seen |
| **Phone layout ruling** | **OPEN** — never reviewed, never ruled on |
| ~~Autostart real adapter on Windows~~ | **VERIFIED** — `48493142781` step 5, on windows-latest, sandbox key, real-Run-key assertion |
| Toast **display** on Windows | **UNVERIFIED** — the adapter RAN (`48493142781` step 6 ✅) and reported `UNVERIFIED` itself, correctly: a hosted runner has no interactive desktop, so no toast was shown. The code path is exercised; the appearance is not |
| ~~C7 job~~ | **RUN — ✅ all three Windows steps pass** (`48493142781`) |
| **T-40** | **OPEN** — cause unproven; the next failure will name its element |
| **The daemon badge's appearance** | **UNVERIFIED** — the route and polling are proven by `curl`; the rendered badge has not been seen |

**Nothing in this report closes a visual defect. The waiver does not make the unverified verified.**

---

*Stage C complete. **MANDATORY STOP.** Stage D waits for the owner's go.*

**Stage D is additionally blocked by `CONFORMANCE.md` §9.1:** no Stage D release and no default-route cutover
until a visual re-pass has happened and ruled on A-REV item 5, the phone layout, and the overall scene feel.
