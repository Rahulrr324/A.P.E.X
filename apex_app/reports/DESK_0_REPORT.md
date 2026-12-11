# DESK-0 REPORT

**Verdict first, in plain words:**

> **All four parts are delivered. Nothing is accepted and nothing is enabled.**
>
> The mockup exists and runs, the tool evaluation was read from the repositories rather than remembered, the
> environment probe works and has been run on this machine, and five draft ADRs are written. **No inference code
> and no audio code was added** — DESK-0 is a design stage. `main` is untouched. The suite moved by exactly the
> twelve tests Part C added and by nothing else.
>
> **Two things I could not do, stated at the top rather than buried:** the **JPEG screenshots were NOT PRODUCED**
> (no browser binary exists in this environment and I may not download one), and **I have not looked at the
> mockup** — I drove it headlessly and verified its state machine, but no human eye has seen it. **The owner is the
> first person who will.**
>
> **One finding needs the owner before anything else is read:** a claim in the persona documents is **false**.
> `Windows.Media.Ocr` cannot be used from a non-packaged desktop app. The other claim they make — the
> `2026-07-28` MCP specification — **is real**.

---

## 1 · HEAD, branch, and the state of the tree

```
$ git rev-parse HEAD
24bc06d   DESK-0: design artefacts, tool evaluation, environment probe, draft ADRs

$ git status -sb
## arena/c4691a2f-a-p-e-x
                    (clean — nothing modified, nothing untracked)

$ git rev-parse main
fb09e73f2d875fe8697d731c9b9845dd054a0465   ✅ matches the required fb09e73, untouched
```

```
$ git log --oneline -n 8
24bc06d DESK-0: design artefacts, tool evaluation, environment probe, draft ADRs
92e0c4e Stage D closure report: CI 48601241222 8/8, D5 browser walk 7/7
b7031c0 T-43: assert what the panel guarantees, not what a socket count held still
9c7492d T-46: the third shape of the outage-window console error
f178932 D5 spec: open the token-gated deck the way the owner does
75052e2 Debounce the attention refresh on dispatch
ae70d48 Stage D closure report: charter items, local totals 4838/4836/0/2
a1f101f Stage D closure: register the D5 spec and strengthen the needs-model wording test
```

| Check | Result |
|---|---|
| `node --check`, every `.js` under `src/ bin/ tools/ tests/` | **579 checked, 0 failures** |
| `UI_CLIENT` parses via `new Function` | **PASS — 482,388 chars** |
| New branches / tags / force pushes / resets / cleans / stashes / rebases | **none** |

---

## 2 · Full suite — unchanged apart from Part C

```
# tests 4850
# pass 4848
# fail 0
# cancelled 0
# skipped 2
# todo 0
EXIT=0
```

| | Before DESK-0 | After DESK-0 | Delta |
|---|---|---|---|
| tests | 4838 | **4850** | **+12** |
| pass | 4836 | **4848** | **+12** |
| fail | 0 | **0** | 0 |
| skipped | 2 | **2** | 0 |

**The delta is exactly the twelve `BE-*` tests in `tests/bench-env.test.js` and nothing else.** No test was deleted,
no assertion was removed, and no existing test changed its result. `grep -c "^not ok"` over the full log returns 0.

---

## 3 · Part A — the static mockup

**`apex_app/design/desk-mockup/`** — `index.html`, `desk.css`, `desk.js`. Opens by double-click. No dependencies.

| Requirement | Status |
|---|---|
| No inline handlers (`on*=`), no inline styles (`style="`) | ✅ **0 and 0** — and **0 runtime `.style.` writes**: the level meter was moved from JS-set heights to pure CSS `:nth-child` animation to make that strictly true |
| Never served, never on a product route | ✅ **verified, not asserted** — no module under `src/` references `design/`, `src/ui/server.js` never mentions it, and it is outside every static route |
| Void `#05080F`, faint grid, texture, no cards, no page scroll | ✅ `overflow: hidden` on `html, body` |
| Core centred, ~60–62% viewport height | ✅ `61vh` square, centred on the **viewport** — it does **not** move when the dock opens |
| ≥ 5 ring layers | ✅ tick ring, sense tiles, two dashed counter-rotating rings, striped inner ring, progress arc, satellites, centre mark |
| Fine tick ring ≥ 60 | ✅ **96** |
| 12 segmented sense tiles with labels | ✅ CPU MEM DISK NET BATT DOWNLOADS PORTS GIT FOCUS CAL MIC EYES |
| Tiles are status, not buttons | ✅ dim = off, lit = watching, **amber hatch = unavailable** (a texture, so it is not colour-only) |
| ~20-block progress arc | ✅ 20, with bloom on the **leading block only** |
| Original centre mark, not a triangle | ✅ an aperture **lens** — two opposed arcs and a slit |
| Top bar: clock/date, wordmark, latch + mic pill | ✅ nothing else |
| Left thin arc gauges, battery shows "unavailable" | ✅ battery is the unavailable variant — the common desktop case |
| Right: ≤ 3 leader-line items, 4th never shown, critical variant | ✅ 3, with dot, leader line toward the Core, title and reason |
| Bottom: one-sentence caption + thin glowing command line | ✅ |
| Chat dock ~30% width, Tab, closed by default, Core stays central | ✅ translucent, `30%`, Core unmoved |
| Transcript, evidence cards, numbered clarification, approval card, listening state | ✅ all five present |
| Hold Space → LISTENING, mic pill states, level meter tagged MOCKUP | ✅ |
| State switcher 1–9, nine states | ✅ IDLE THINKING EXECUTING AWAITING APPROVAL DEGRADED LOCKDOWN INITIALIZING LISTENING PREVIEW |
| Identities: JARVIS, FRIDAY, EDITH, VISION, ULTRON + limits strip, ENGAGED | ✅ six, **ULTRON carries a visible limits strip** naming sandbox / write-lock / latch / audit |
| Flash guard ≤ 3 Hz, reduced motion honoured | ✅ fastest cycle 900 ms (~1.1 Hz); `prefers-reduced-motion` stops the rAF loop, not only the CSS |
| Every value tagged MOCKUP | ✅ 16 tags including a stage-wide banner stating no reading is real |

**How I know it works without a browser.** I booted `desk.js` against a hand-written DOM shim: **2,782 canvas draw
calls**, 26 meter bars built, all **nine** state values distinct and CSS-selectable, Tab toggles the dock, `0`
switches identity, and all 14 keys dispatch without throwing. A key bug was found by doing this: the state value
derivation went through an `AWAITINGAPPROVAL` special case that the CSS could not select; it is now a plain
space-strip.

### Screenshots — NOT PRODUCED

```
$ node -e "require('playwright').chromium.launch()"
LAUNCH FAILED: Executable doesn't exist at
  /home/user/.cache/ms-playwright/chromium_headless_shell-1255/...
```

No Playwright browser cache, no system Chrome/Chromium/Edge, and `resolveBrowser()` returns `executable: null` —
the same absence Stage D recorded. Downloading one is outside my permitted hosts, so **no JPEGs exist and
`design/desk-mockup/shots/` is empty.** The directory is committed so the path is real rather than promised.

**I HAVE NOT LOOKED AT THE MOCKUP.** I verified its structure, its state machine and its constraints. I cannot tell
you whether it is beautiful, whether the Core is too bright, or whether the dock steals the centre on your screen.
That judgement is yours and it is the entire point of the artifact.

---

## 4 · Part B — the tool evaluation

`design/DESK_TOOL_EVALUATION.md`. **Every repository row was read from the GitHub REST API**, not recalled.

| Tool | Licence | Latest release | Last commit | Windows | Runtime | Net | Verdict |
|---|---|---|---|---|---|---|---|
| silero-vad | MIT | v6.3 (2026-11-23) | 2026-11-26 | ✅ ONNX | Py+onnxruntime | no | **strong** — VAD gate, ~2 MB JIT |
| whisper.cpp | MIT | v1.9.6 (2026-11-23) | 2026-12-10 | ✅ MSVC+MinGW | **none** | no | **strongest STT** |
| faster-whisper | MIT | v1.2.1 (2025-10-31) | 2026-11-12 | ✅ | Py+CTranslate2 | no | good, heavier |
| llama.cpp | MIT | v1.1.1 (2026-12-04) | 2026-12-11 | ✅ | **none** | no | **strongest LLM** |
| onnxruntime-genai | MIT | v0.20.0 (2026-11-14) | 2026-12-11 | ✅ DirectML | native lib | no | fair — library, not a server |
| kokoro | Apache-2.0 | **none** | 2025-08-06 | ⚠️ inferred | Py+PyTorch | no | fair — heaviest, quietest |
| piper (rhasspy) | MIT | 2023.11.14-2 | 2025-08-26 | ✅ | none | no | ❌ **archived** |
| piper1-gpl (successor) | **GPL-3.0** | v1.9.0 (2026-12-03) | 2026-12-10 | NOT READ | Py | no | ⚠️ **licence decision needed** |

**Three findings the owner should see:**

1. **The MCP `2026-07-28` specification EXISTS.** `modelcontextprotocol/modelcontextprotocol` publishes a release
   tagged `2026-07-28`, published that date. The persona document is **correct** on this one.
2. **`Windows.Media.Ocr` from a non-packaged app is FALSE.** Microsoft's own WinRT reference: *"APIs in the
   `Windows.Media.Ocr` namespace are only supported for desktop apps with package identity."* `OcrEngine`,
   `OcrLine`, `OcrResult` and `OcrWord` are all on the package-identity list. **The persona document is wrong.**
   The same restriction applies to `Windows.Media.SpeechRecognition`, so the same correction is needed there.
3. **Piper's maintained successor is GPL-3.0** and the MIT repository is **archived**. Flagged as a licence
   question for the owner, not a technical one, and not answered by this document.

**An anomaly recorded rather than smoothed over:** `microsoft/onnxruntime-genai` reports **4 stars, 1 watcher**,
which is implausible for a repository its own README says powers Foundry Local and Windows ML. The evaluation
records what it read, says it did not interpret it, and asks the owner to confirm the repository is the intended
one.

`NOT READ` rows were left as `NOT READ`: exact model byte sizes for five of the seven, and the successor Piper's
Windows story.

---

## 5 · Part C — the environment probe

**`node src/cli.js bench-env [--json] [--write <file>]`** — `src/system/bench-env.js`.

Run on this machine, verbatim:

```
Bench environment (apex.bench.environment/1)
  platform        linux x64
  edition         Debian GNU/Linux 12 (bookworm)
  kernel          6.1.158+
  cpu             Intel(R) Xeon(R) Processor @ 2.60GHz
  cores           2 logical
  avx2            yes
  avx-512         yes
  memory          3940 MiB total, 3106 MiB available
  gpu             NOT READ (no probe available on this platform)
  not readable    cpu.physicalCores, gpu
  head            92e0c4e12820b784dc6c5953b150aa72dc982ac4
  digest          5b937d1c568b65996429dd89df508faf9cd14840be941445a17450450c1b5a18

Read only. Nothing was downloaded, started or measured for speed.
```

| Requirement | Status |
|---|---|
| CPU model / cores / RAM / GPU+adapter memory / OS edition / AVX2 | ✅ (GPU correctly reports **NOT READ** here — `lspci` is absent) |
| Writes a measurement file with head hash | ✅ `--write env.json`, digest over the whole record, real head hash |
| Fixture tests for parsing | ✅ **12 tests, 12 pass** |
| Never downloads, starts a model, opens the network | ✅ `BE-7` asserts no `node:http/https/net/tls/dns/http2`, no `fetch`, no dynamic import, no shell |
| Hermetic | ✅ `BE-1`–`BE-8b` are pure functions over literal strings |

**Five defects were found while writing it — four by tests, one by running it:**

| # | Defect | Consequence | Fixed |
|---|---|---|---|
| 1 | `String.match(/…/g)` returns `null` on no match | **crash** on a CPU without the expected block | `matchAll().length` |
| 2 | Windows CIM two-line `Caption` form | reported the literal word **"Caption"** as the OS | three forms handled |
| 3 | MiB rounded | reported **3942** for 3941 whole MiB — overstated capacity | floored |
| 4 | CSV quotes kept | device name printed with quote marks | stripped |
| 5 | **absent `lspci` → empty list** | printed **"gpu none reported"** — a claim about hardware from a missing tool | `null` (unread) vs `[]` (none) now distinct, `BE-8b` pins it |

Defect 5 is the one that matters: **an omission was being rendered as a finding.** It is the same class of error as
calling a working directory a sandbox — see ADR-ISOLATION — which is why it is in the ledger at that length.

**`design/BENCH_PLAN.md`** gives the exact owner commands for whisper.cpp (`--print-timings`, real-time factor) and
llama.cpp (`llama-bench -p 512 -n 128 -r 3`, prompt-eval and generation separately), an empty results template, and
the rule that **all three runs are reported** and a best-of-three is a number chosen for looking good. **It has not
been run.**

---

## 6 · Part D — the draft ADRs

`design/adr/`. **All five are `PROPOSED`, not accepted, and no code implements any of them.**

| ADR | Proposes | What the owner must decide |
|---|---|---|
| **INFERENCE** | Relax the no-inference rule to conditional; loopback sidecar; closed JSON validated by registry **+** ECP; tiers **T0 <50 ms / T1 ≤800 ms / T2 ≤4000 ms**; default **OFF** | Accept the relaxation at all; which tier is the product's promise; whether APEX may start the sidecar (**recommended: no**) |
| **VOICE** | In-window push-to-talk; global hotkeys **only** via `RegisterHotKey` as toggles; **no keyboard hooks, ever**; mic state always visible; **audio memory-only** | Whether a global hotkey is wanted (**default: no**); the chord; max utterance length |
| **SELF-CHANGE** | Growth ladder L0–L5 where **APEX never reaches L5**; protected set it may never modify: **ECP, Lockdown, audit, redaction, this ADR set** | Confirm the protected set is complete — **a missing entry is the failure mode, and it is the owner's list** |
| **ISOLATION** | OS-enforced vs working-directory; **APEX must not say "sandbox"** for the latter; today APEX has working-directory confinement and **nothing else** | Accept the vocabulary rule; whether any real isolation level is wanted |
| **CLOUD** | Default **OFF**; redacted text only; audit record, file contents, paths, identity, audio never sent; redaction **before** the request is built | Whether cloud is acceptable at all (**recommended: no**); per-request vs session |

Each ADR lists what it changes in existing rules and what happens if rejected. **Rejection is a valid outcome for
every one of them**, and each says so in its own words.

---

## 7 · Ledger

**One new row: `L-127`.** DESK-0 changes no product behaviour, but it did touch two existing test files, and both
are recorded rather than left to be found:

- `tests/acceptance-batch-f.test.js` — **one entry** added to the process-spawn allowlist for
  `src/system/bench-env.js`, on the same terms as every existing entry (fixed binary, fixed arguments, no caller
  text, timeout, `execFile` not `exec`, no shell). **No assertion weakened, no test removed.** Batch F remains
  **13/13**.
- `tests/bench-env.test.js` — the 12 new tests.

Also recorded there: the design artefacts are unreachable by construction, and the four defects the tests found.

---

## 8 · CI

**Run `48704470114` @ `24bc06d`: 8/8 success.**

| Job | Result |
|---|---|
| Node.js test suite | ✅ **success** |
| Windows native adapters (toast, autostart, daemon) | ✅ success |
| Flake hunt · runs 1, 2, 3, 4, 5 of 5 | ✅ **all five success** |
| Flake table | ✅ success |

**All five flake hunts green on the first attempt**, which is the first time that has happened since the T-46
outage-filter and T-43 telemetry fixes landed in Stage D closure. It does not by itself prove those fixes were
complete — that is what five independent runs are for — but it is the cleanest signal the matrix has produced.

**DESK-0 passed CI without a single red run**, which is worth noting precisely because Stage D closure took five runs
and four of them were red. The difference is that DESK-0 adds no product behaviour to get wrong: it adds documents,
a mockup nothing serves, and a read-only probe with fixture tests.

---

## 9 · Artifacts

| Path | What it is |
|---|---|
| `design/desk-mockup/index.html` | The mockup page. `MOCKUP` in its header and on its face. |
| `design/desk-mockup/desk.css` | 967 lines; layout, the void, every state skin, reduced motion. |
| `design/desk-mockup/desk.js` | 634 lines; the Core canvas, the state machine, the keys. |
| `design/desk-mockup/shots/` | **EMPTY** — screenshots were not produced (no browser binary). |
| `design/DESK_TOOL_EVALUATION.md` | Part B. Seven repos, read from the API. |
| `design/BENCH_PLAN.md` | Part C commands and an empty results template. |
| `design/adr/ADR-{INFERENCE,VOICE,SELF-CHANGE,ISOLATION,CLOUD}.md` | Part D, all PROPOSED. |
| `src/system/bench-env.js` | The probe. 337 lines, zero dependencies. |
| `tests/bench-env.test.js` | 12 fixture tests. |
| `src/cli.js` | `bench-env` command, help entry, three node imports. |
| `reports/TEST_CHANGE_LEDGER.md` | `L-127`. |
| `reports/DESK_0_REPORT.md` | This file. |

---

## 10 · NOT READ

- **Exact model byte sizes** for faster-whisper, whisper.cpp, kokoro, llama.cpp and onnxruntime-genai. Only
  Kokoro's **82 M parameters** and Silero's **~2 MB JIT** come from a README. **Nothing else was estimated.**
- **The successor Piper's Windows story** — not read in detail.
- **Any page of any model card** — no weights were inspected.
- **`microsoft/onnxruntime-genai`'s provenance** — the 4-star reading was recorded, not explained.

## 11 · UNVERIFIED

- **The mockup's appearance.** Not looked at. Structure and state machine verified; visual judgement impossible.
- **Bloom.** Written, never seen. No screenshot exists to check it against.
- **Phone layout.** The mockup is fixed at 1920×1080 by the brief; it was not assessed at 390×844.
- **Scene feel.** Requires a human at a screen.
- **All latency figures.** `BENCH_PLAN.md` has not been run. Every speed claim in Part B is a vendor statement or
  absent, and none was measured.
- **All repository claims** resting on documentation rather than execution — every "Windows support ✅" above is
  the project's word, not this machine's observation. Nothing was installed anywhere.
- **`bench-env`'s GPU and OS-edition paths on Windows.** The parsers are fixture-tested against real CIM output
  shapes; the live Windows path has never run.
- **The interactive budget (21/15, 21/15, 22/15)** carried over from Stage D remains exactly as it was: pre-existing,
  recorded not enforced, and unchanged by DESK-0.

---

**STOP.** DESK-1 is not started. Nothing is merged. Nothing is cut over. `main` is `fb09e73`. The five ADRs await
the owner's decision, and the mockup awaits the owner's eyes.
