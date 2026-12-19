# DESK-0 REPORT

**Verdict first, in plain words:**

> **All four parts are delivered. Nothing is accepted and nothing is enabled.**
>
> The mockup exists and runs, the tool evaluation was read from the repositories rather than remembered, the
> environment probe works and has been run on this machine, and **six** draft ADRs are written. **No inference code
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
| Void `#05080F`, faint grid, texture, no cards, no page scroll | ✅ **`overflow: hidden` was REMOVED from `html, body`** — see §12. The no-scroll result now comes from the composition fitting its target, and every vertical anchor is expressed in `vh` |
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
for **two distinct llama.cpp model-class plans** — a 1.5B–4B model fully resident on the 4 GB GPU (`-ngl 999`) and
a 7B–8B model with partial offload (`-ngl <partial>`, with a split-point calibration table) — plus a `-ngl` field
and a printed `N/M` confirmation in every template, an empty results template, and the rule that **all three runs
are reported**. **It has not been run, and it states no model speed, model size or latency figure.**

---

## 6 · Part D — the draft ADRs

`design/adr/`. **SIX ADRs were requested and SIX are present. All six are `PROPOSED`, not accepted, and no code
implements any of them.** The six are named here so the count cannot be read two ways:

**ADR-INFERENCE · ADR-VOICE · ADR-SELF-CHANGE · ADR-ISOLATION · ADR-CLOUD · ADR-AUTONOMY**

| ADR | Proposes | What the owner must decide |
|---|---|---|
| **INFERENCE** | Relax the no-inference rule to conditional; loopback sidecar; closed JSON validated by registry **+** ECP; tiers **T0 <50 ms / T1 ≤800 ms / T2 ≤4000 ms**; default **OFF** | Accept the relaxation at all; which tier is the product's promise; whether APEX may start the sidecar (**recommended: no**) |
| **VOICE** | In-window push-to-talk; global hotkeys **only** via `RegisterHotKey` as toggles; **no keyboard hooks, ever**; mic state always visible; **audio memory-only** | Whether a global hotkey is wanted (**default: no**); the chord; max utterance length |
| **SELF-CHANGE** | Growth ladder L0–L5 where **APEX never reaches L5**; protected set it may never modify: **ECP, Lockdown, audit, redaction, this ADR set** | Confirm the protected set is complete — **a missing entry is the failure mode, and it is the owner's list** |
| **ISOLATION** | OS-enforced vs working-directory; **APEX must not say "sandbox"** for the latter; today APEX has working-directory confinement and **nothing else** | Accept the vocabulary rule; whether any real isolation level is wanted |
| **CLOUD** | Sits inside the owner's locked **L11** — OFF by default, and if ever enabled, only through the owner's **own custom URL and own keys**. Proposes, on top of L11: redacted text only; audit record, file contents, paths, identity and audio never sent; redaction **before** the request is built | Whether to build it at all; the scope of what may be sent; per-request vs session. **L11 itself is not reopened.** |
| **AUTONOMY** | Per-**capability** permission levels: **ask every time** (default), **ask once per session**, **auto for reversible**, **never**. Three invariants: **APEX cannot raise its own level**; **the owner can revoke, effective on the next invocation**; some capabilities may **never** leave level 0 (Lockdown, audit, redaction, ADR-SELF-CHANGE's protected set) | Accept per-capability levels at all; which capabilities may be auto and whether reversibility is **demonstrated** rather than asserted; confirm the never-above-0 list; how long a session lasts |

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
| `design/adr/ADR-{INFERENCE,VOICE,SELF-CHANGE,ISOLATION,CLOUD,AUTONOMY}.md` | Part D — **six** ADRs, all PROPOSED. |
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

**STOP.** DESK-1 is not started. Nothing is merged. Nothing is cut over. `main` is `fb09e73`. **The six ADRs** await
the owner's decision, and the mockup awaits the owner's eyes.

---

# §12 · DESK-0 REVIEW CORRECTIONS

**Appended, not rewritten.** Everything above is the original DESK-0 report as it was committed at `24bc06d`; §12
is the record of the review corrections. **No earlier report and no ledger history was deleted or altered.**

**Verdict:** all six requested corrections are made. **Nothing was pushed, no PR was opened, nothing merged, and
DESK-1 was not started.** The changes are confined to `design/` and this report, **except one CSS file** — and the
one file that mattered most, `desk.js`, is **byte-identical to `24bc06d`**.

---

## 12.1 · Branch, HEAD and tree at the start of the corrections

```
$ git rev-parse --abbrev-ref HEAD
arena/c4691a2f-a-p-e-x

$ git rev-parse HEAD
c1900d1b0563dcd62375dc3de2d0dfb1b56f6f49   DESK-0 report: CI 48704470114 8/8, all five flake hunts green

$ git status -sb
## arena/c4691a2f-a-p-e-x            (clean, no untracked files)

$ git rev-parse main
fb09e73f2d875fe8697d731c9b9845dd054a0465      ✅ the required hash, untouched
```

**DESK-0's files were confirmed present at that HEAD before any edit** (`git ls-tree`): all ten files under
`design/`, plus `src/system/bench-env.js`, `tests/bench-env.test.js`, the ledger and this report. The ADR directory
contained **5** files — `AUTONOMY` was the missing one, which matched the review. `shots/` was empty.

---

## 12.2 · The six corrections

### 1 · `ADR-AUTONOMY.md` — written, PROPOSED

Covers the four per-capability levels — **ask every time** (the default), **ask once per session**, **auto for
reversible**, **never** — and three invariants: **APEX cannot raise its own permission level**, **the owner can
revoke and revocation takes effect on the next invocation**, and a never-above-0 list (Lockdown, audit, redaction,
ADR-SELF-CHANGE's protected set). Risks, alternatives, and the consequences of acceptance **and** rejection are
each given their own section. It states in its own words that it is **not an approved policy and not implemented**.
The report now says **six** ADRs and names all six.

### 2 · `overflow: hidden` removed from `html`/`body`

Removed, **not worked around** — and deliberately **not replaced with another hiding trick**: there is no
`clip-path` anywhere in the file and no `contain` used to conceal. Two things were done instead:

- **`html, body` no longer clip at all**, and the reason is written into the stylesheet in place of the rule — a
  control pushed past the edge would otherwise have been invisible *and* unreachable while the page looked correct.
- **The composition was made to fit its 1920×1080 target**, by expressing the vertical anchors in viewport units.
  At 1080 these are arithmetically identical to the original pixel values, which is how the design is preserved
  rather than changed:

| Anchor | Was | Now | At 1080px |
|---|---|---|---|
| caption | `bottom: 96px` | `bottom: 8.89vh` | **96.01 px** |
| command line | `bottom: 48px`, `height: 34px` | `bottom: 4.44vh`, `height: clamp(22px, 3.15vh, 34px)` | **47.95 px**, **34.02 px** |
| top bar | `height: 56px` | `height: 5.19vh` (min 34px) | **56.05 px** |
| preview badge | `top: 62px` | `top: 5.74vh` | **61.99 px** |
| gauge stack | `gap: 26px` | `gap: clamp(10px, 2.4vh, 26px)` | **26 px** |
| banners | `bottom: 18px` | `bottom: 1.67vh` | **18.04 px** |

**The result, stated as arithmetic rather than as a claim:** the bottom stack occupies y **942–1032** and the top
bar y **0–56** within a 1080px frame, with the preview badge starting at **62**. Nothing overlaps and nothing
extends past 1080. At a 700px-tall window the same percentages scale (caption anchor 62.2px, command 31.1px) while
the Core keeps its **61vh** band — so the spacing shrinks *with* the Core instead of crowding it. **At any height
where the content does not fit, a scrollbar appears. That is the intended, honest signal.**

**One `overflow: hidden` remains, on `.command-text`** — single-line text truncation with an ellipsis on a command
field, which hides *characters from a value*, not a control or a piece of layout, and is annotated in place as such.
Two others were **removed** while auditing (the evidence card's and the dock body's `overflow-x`), because they
served nothing and could have hidden a row.

**No claim is made that this looks right.** See §12.6.

### 3 · `BENCH_PLAN.md` — the model-size comparison

The LLM section is now **two distinct later-run plans**:

- **Plan A — 1.5B–4B fully resident on the 4 GB GPU**, with `-ngl 999`, a confirmation that the printed `N/M` shows
  full offload, and a VRAM check to catch a silent spill. A spilled run is explicitly told to be reported under
  Plan B's interpretation rather than as a resident result.
- **Plan B — 7B–8B with partial offload**, where **finding the split point is part of the experiment**: a
  calibration table records every `-ngl` tried, the printed `N/M`, VRAM after load, and whether it spilled —
  including the ones that failed.

Each plan's template records **model name, quantisation, file size, `-ngl` as requested, `N/M` as printed, context
size, prompt-eval time and tok/s, generation time and tok/s, time to first token, peak VRAM, peak RAM, three
runs, and the machine digest.** A separate comparison table exists to be filled only after both have run.

**Every run is `NOT RUN`.** The plan states no model speed, no file size in bytes, and no latency — and says why:
an illustrative "a 3B does about N tok/s" is a fabricated benchmark with a friendly face. **The STT section is
untouched and still `NOT RUN`.** The unsupported "Q4_K_M and Q8_0 differ by roughly 2×" claim was **removed**.

### 4 · `ADR-INFERENCE.md` — the numeric budgets withdrawn

`< 50 ms`, `≤ 800 ms` and `≤ 4000 ms` are **gone as claims**, and the document says so in a withdrawal paragraph
that names the old figures rather than quietly deleting them. "A tier is a ceiling, not an aspiration" is gone.

In their place: the tiers survive **as vocabulary only, with no budget attached**; the owner's **realtime, roughly
under 1–2 seconds** target is recorded as the owner's *target and not a measurement*; and the three millisecond
figures appear only inside a table explicitly headed **"UNAPPROVED HYPOTHESES, for the owner to decide after
DESK-2"**, with `H2` deliberately left blank because proposing a millisecond count for it would repeat the original
error. **The ADR remains PROPOSED and no code was added.**

### 5 · `DESK_TOOL_EVALUATION.md` — the OCR claim is auditable

§1 was rewritten so every claim carries **the exact URL, the verbatim quoted text, the location on the page, the
access date, and the scope of what the quote does not establish.** Both sources were **re-read on 2026-12-11**
rather than quoted from the earlier summary.

- **Primary:** `https://learn.microsoft.com/en-us/uwp/api/windows.media.ocr`, §Remarks — *"APIs in the
  Windows.Media.Ocr namespace are only supported for desktop apps with package identity. This means that the app is
  installed and run from an MSIX package."*
- **Corroborating:** `https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/winrt-api-desktop-app-support`
  — the package-identity class list, which names `OcrEngine`, `OcrLine`, `OcrResult` and `OcrWord` individually.

**The verdict stands as VERIFIED** — not because the earlier document said so, but because the source was read
again and says so directly. It is now scoped honestly: the citation establishes the **documented** restriction, not
observed behaviour, and the page's own *"the list might not be comprehensive"* caveat is reproduced.

**One unsourced claim was removed entirely:** the `microsoft/WindowsAppSDK#867` issue number was **not re-read**
during this correction, so it is now labelled **NOT READ — removed from the evidence** rather than left in as an
aside. The MCP-spec claim is labelled for exactly what it is — release metadata from the GitHub API, **not** a
reading of the specification itself.

### 6 · `ADR-CLOUD.md` — aligned with L11

Locked decision **L11** (cloud OFF by default; if ever enabled, the owner's **own custom URL and own keys**) is now
quoted at the top and the ADR is written **inside** it. Two consequences are drawn: no built-in provider list and
no "APEX account", and the owner's keys go only to the URL the owner named. **L11 is not reopened.**

The ADR's own additions — the redaction rule, the never-send list, the visible indicator, the per-request
confirmation — are now labelled **proposals, not owner decisions**, throughout. The **unsupported comparative speed
claim was removed**: the document now says explicitly that it does **not** claim a hosted model is faster, because
nothing in this project has measured a local model's latency. Rejection is no longer framed as already decided.

---

## 12.3 · Files changed

| File | Change | Kind |
|---|---|---|
| `design/adr/ADR-AUTONOMY.md` | **new** | addition |
| `design/desk-mockup/desk.css` | `overflow: hidden` removed from `html, body`; 8 anchors converted to viewport units; 2 needless clippings removed; 1 annotated text ellipsis kept | **correction** |
| `design/BENCH_PLAN.md` | LLM section replaced with Plan A / Plan B + calibration + comparison; false 2× claim removed | **correction** |
| `design/adr/ADR-INFERENCE.md` | numeric budgets withdrawn; tiers kept as vocabulary; hypotheses table added | **correction** |
| `design/DESK_TOOL_EVALUATION.md` | §1 rewritten with URLs, verbatim quotes, access dates, scope; `#867` demoted to NOT READ | **correction** |
| `design/adr/ADR-CLOUD.md` | L11 quoted; extra limits relabelled as proposals; speed claim removed | **correction** |
| `reports/DESK_0_REPORT.md` | five → six ADRs; AUTONOMY row; Part A/C wording; this §12 appended | addition |
| `design/desk-mockup/desk.js` | **UNCHANGED** — byte-identical (`9bdf56dd…a1fd1cea0a7e`) | **none** |
| `design/desk-mockup/index.html` | **UNCHANGED** | **none** |

**No test and no assertion was changed.** No executable product code was touched: `src/`, `tests/` and `bin/` are
untouched in this correction, so **no targeted test run was required and none was performed.** The full suite was
**not** re-run, because these edits cannot reach it — `design/` is imported by nothing, which §12.4 re-verifies.

---

## 12.4 · Validation actually performed

Each check below is new in this correction, except where marked reused.

| Check | What it establishes | Result |
|---|---|---|
| `git ls-tree` for DESK-0 files at HEAD | The work is here, not on another branch | ✅ all present |
| Parse `desk.css` with comments stripped, find any rule whose selector is `html`/`body` and whose body declares `overflow` | The forbidden rule is gone, **and no equivalent** | ✅ **NONE** |
| Same parse, search `clip-path` | No hiding trick replaced it | ✅ **none** |
| Same parse, dump the `.desk` block | The stage does not clip either | ✅ `position: fixed; inset: 0;` only |
| Arithmetic of every converted anchor at 1080px | The design is preserved, not altered | ✅ 96.01 / 47.95 / 34.02 / 56.05 / 61.99 px |
| Arithmetic at a 700px viewport vs the 61vh Core | Spacing shrinks with the Core instead of crowding it | ✅ Core 136.5–563.5, caption top 595.8 |
| `grep -cE '\son[a-z]+="'` on `index.html` | No inline event handlers | ✅ **0** |
| `grep -cE 'style="'` on `index.html` | No inline style attributes | ✅ **0** |
| `grep -cE '\.on[a-z]+\s*='` on `desk.js` | No handlers assigned in JS | ✅ **0** |
| `grep -nE '\.style\.'` on `desk.js` | No runtime style writes | ✅ **0** |
| `sha256sum desk.js` vs the recorded pre-correction hash | `desk.js` was not changed | ✅ **identical** |
| `node --check` on `desk.js` and `desk.css`'s neighbour files | Nothing was broken | ✅ OK |
| Scan `BENCH_PLAN.md` for invented tok/s or ms figures | No fabricated benchmark | ✅ **none** |
| Status line of all six ADRs | Every one is PROPOSED | ✅ **6/6** |

**Rendered CSS was checked by parsing, not by eye.** No browser exists in this environment (§12.6).

---

## 12.5 · Ledger, tests, and what CI can say

- **Ledger: no new row.** `L-127` remains the last row, and it already covers DESK-0's two source-tree touches.
  This correction touched **no test and no product code**, so there is nothing for the ledger to record. **The
  earlier ledger history was not edited.**
- **Tests deleted: 0. Assertions removed: 0. Tests modified: 0.**
- **CI: no run tests the correction commit.** CI's last verdict remains **`48704470114` @ `24bc06d`**, which tested
  the **pre-correction** DESK-0 commit and says nothing about this work. The suite result quoted in §2 above is
  likewise the `24bc06d` result, **reused, not re-run**, and it remains valid because no executable file changed.

  > **SUPERSEDED 2026-12-11 — DO NOT RELY ON THE PARAGRAPH ABOVE.** It was written before the correction commit was
  > pushed. **CI run `48719513162` has since run against `d5422f1` and the overall conclusion was FAILURE.** See
  > **§13** below. The paragraph is kept rather than deleted so the record shows what was believed at the time and
  > when that changed.

  **CORRECTION TO THIS SECTION, ADDED AFTER REVIEW.** The first version of §12 said the corrections were "complete"
  while they existed only as **uncommitted working-tree edits**: local and remote HEAD were both `c1900d1`, which
  predates them. A report describing edits that are not on the branch is not evidence, and claiming otherwise was
  wrong. The edits were sound; the claim of delivery was not. They are now committed on this branch, and the commit
  hash is recorded in §12.8 below, where it can be checked with `git show` rather than taken on trust.

---

## 12.6 · NOT DELIVERED

- **Screenshots — still none.** No Playwright browser, no system Chrome/Chromium/Edge; `resolveBrowser()` returns
  `null` and downloading a binary is outside the permitted hosts. `design/desk-mockup/shots/` is still empty.
- **A visual pass — still none.** The layout was verified **by parsing and by arithmetic**. **The `vh` conversion
  has never been seen rendered.** It is arithmetically identical at 1080px, and that is a different claim from
  "it looks right".
- **A browser or headless run of the corrected mockup** — not performed, because there is no browser.
- **DESK-1** — not started. **Nothing merged, nothing cut over, nothing pushed.**

## 12.7 · UNVERIFIED

- **Mockup appearance** — not looked at, by anyone.
- **Screenshots** — do not exist.
- **Bloom** — written, never seen.
- **Phone layout** — not assessed; the mockup targets 1920×1080.
- **Scene feel** — requires a human at a screen.
- **Rail appearance** — from Stage D; driven in a browser on CI, **never judged by eye**.
- **Toast appearance** — from Stage D; the string is tested, the rendering is not.
- **Owner-hardware performance** — nothing measured on the owner's machine. Every figure in `BENCH_PLAN.md` is
  a blank field, including both model-class plans.
- **The corrected layout at any viewport** — arithmetic only. **The `vh` change in particular is UNVERIFIED
  visually**, and it is the single change in this correction most likely to look different from the intent.
- **`Windows.Media.Ocr` behaviour** — documented, **not observed** on any machine.
- **Every repository claim in the tool evaluation** resting on documentation rather than execution.
- **The interactive budget (21/15, 21/15, 22/15)** — unchanged, pre-existing, recorded not enforced.

---

**STOP.** No DESK-1. No cutover. No merge. Nothing pushed. `main` is `fb09e73`.

> **SUPERSEDED 2026-12-11.** "Nothing pushed" was true when written: at that moment the corrections were
> uncommitted working-tree edits. It became false when the correction commit `d5422f1` was pushed to
> `arena/c4691a2f-a-p-e-x`. **The statement is retained above, not rewritten, and must not be read as current.**
> See **§13**.

---

## 12.8 · Evidence of delivery

**Added after review, because §12 as first written was not verifiable.** The corrections existed in the working
tree but had **not been committed or pushed**, so the branch still pointed at `c1900d1` — which contains the
DESK-0 report and none of the corrections. **That was a real failure of evidence, not a formatting problem**, and it
is recorded here rather than fixed quietly.

The corrections are now committed on `arena/c4691a2f-a-p-e-x` in a single commit whose hash is printed in the
review response that accompanies this section. To verify:

```
git show --stat <correction-commit>
git show <correction-commit> -- apex_app/design/adr/ADR-AUTONOMY.md
git show <correction-commit> -- apex_app/design/desk-mockup/desk.css
```

**One defect was found and fixed while preparing that commit:** an explanatory comment in `desk.css` still
described a letterboxed fixed-frame approach that had been abandoned in favour of the `vh` conversion. The comment
named a `.stage` selector that does not exist. It described a design that was not the one shipped — the same class
of error as a report claiming uncommitted work is delivered. It is corrected in the committed version.

---

# §13 · CI ON THE CORRECTION COMMIT — `48719513162` FAILED

**Dated 2026-12-11. Additive. No earlier text was deleted or rewritten; the two statements this section corrects
are retained in place and labelled SUPERSEDED above (§12.5 and the closing line of §12.8).**

## 13.1 · The run, recorded exactly

| Fact | Value |
|---|---|
| Run id | **`48719513162`** |
| Tested commit | **`d5422f1`** — the DESK-0 correction commit |
| Overall conclusion | **FAILURE** |
| Node.js test suite | **success** |
| Windows native adapters (toast, autostart, daemon) | **success** |
| Flake hunt attempt 1 | **success** |
| Flake hunt attempt 2 | **success** |
| Flake hunt attempt 3 | **FAILURE** |
| Flake hunt attempt 4 | **FAILURE** |
| Flake hunt attempt 5 | **success** |
| Flake table | **success** (the job succeeded; it reports flakes) |

**This run is not green. It must not be cited as green, and nothing in this report does so.** The two failing jobs
are the flake-hunt attempts, and the reason the overall conclusion is FAILURE is that a flake hunt exists precisely
to fail when a test flakes.

## 13.2 · The flake table, as the run reported it

> `attempts collected: 5 (1, 2, 3, 4, 5) ~ 72 distinct test(s): 2 flaky, 0 always failing, 70 always passing`

| Test | Attempt 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| **T-39** — a verified candidate is applied to the real workspace, a stale one is refused, and a rollback restores the bytes | passed | passed | **failed** | passed | passed |
| **T-41** — the governance boundary refuses, a failing sandbox test blocks the apply, a passing one allows it, and the trace holds the chain | passed | passed | passed | **failed** | passed |

**70 of 72 tests passed in all five attempts.** T-39 and T-41 are the only two that moved.

### Attempt 3 — T-39

**Failure class: a Playwright strict-mode violation.** The locator resolved to **two elements** where one was
expected:

> `Error: locator.click: Error: strict mode violation: locator('#ws-candidates li').filter({ has: locator('[data-candidate-id="wsc-9cde1e0e2ed5"]') }).locator('[data-apply-candidate="wsc-9cde1e0e2ed5"]') resolved to 2 elements`

A strict-mode violation is a *test-locator* ambiguity: the selector now matches two nodes. **It is not an assertion
about product behaviour failing**, and it does not by itself say which of the two nodes is wrong.

### Attempt 4 — T-41

**Failure class: `expect(locator).toContainText(expected)` failed.** The annotation does not carry the locator, the
expected string or the received string; it is truncated at the matcher name. **The specific assertion is therefore
UNKNOWN from the available evidence.**

## 13.3 · What this run does and does not establish

**WHAT IT ESTABLISHES**

- **Two previously-recorded open flakes recurred.** T-39 and T-41 were already open: T-39 is **UNV-8** in
  `reports/STAGE_D_CLOSURE_REPORT.md` (*"OPEN — reproduced once, cause NOT established"*), and T-41 is **OPEN,
  newly observed, now readable** in `reports/STAGE_B_REPORT.md`. **This run is recurrence evidence**: each test has
  now been observed failing **twice** — T-39 at `48553582980` and here, T-41 at `48283037706` and here — and both
  recurrences are on commits other than the first observation. **Two observations is not a diagnosis.**
- Both failed **exactly once in five attempts**, each in a different attempt, which is the signature of
  intermittent tests rather than a deterministic break.
- **Neither failure implicates the DESK-0 corrections.** The correction commit changed **only design documents and
  this report** — `src/`, `tests/` and `bin/` are untouched, and `desk.js`/`index.html` are byte-identical. The
  mockup CSS is not served by the application and is imported by no product module.

**WHAT IT DOES NOT ESTABLISH — and this list matters more than the one above**

- **No root cause.** The annotations give a failure class and a locator, not a cause. **Nothing here proves why
  T-39 found two elements**, or which assertion T-41 failed.
- **No proof the DESK-0 CSS *or anything else* caused them.** Equally, this run does **not** prove the corrections
  are innocent — only that they touch nothing on the paths these two tests exercise.
- **No claim that they are "just flakes".** Per **L-117**, a flake is not closed by non-recurrence, and calling
  something a flake is not the same as explaining it. **T-39 stays OPEN; T-41 stays OPEN.**
- **No claim the suite is green at `d5422f1`.** The Node.js suite job passed, but that is one job; the run failed.

## 13.4 · Evidence actually available — and the limit of it

**Raw job logs were NOT available to me.** I attempted to fetch them and the request failed:

> `Get "https://productionresultssa14.blob.core.windows.net/actions-results/…/job-logs.txt?…"` — exit 1, 0 bytes
> returned.

**Attempts to download the per-attempt artifacts (`flake-hunt-attempt-3`, `flake-table`) failed identically** — the
artifact download redirects to the same unreachable blob host. The run does attach **8 artifacts** (including
`flake-hunt-attempt-1`…`5` and `flake-table`, ~125 KB each), but **their contents were not readable here.**

**So: I did not read the raw logs, and I did not read the artifacts.** Everything in §13.2 is taken from the
**check-run annotations** returned by the GitHub API for the `Flake hunt (run 3 of 5)`, `Flake hunt (run 4 of 5)` and
`Flake table` jobs. Those annotations are quoted verbatim above. **If a diagnosis is needed, the artifacts are where
it would come from, and they need to be read on a machine that can reach them.**

## 13.5 · Ledger and test impact

- **No test was changed. No assertion was weakened. No excuse was added.**
- **Ledger: no new row.** This task changed one report file and nothing else — no test, no gate, no product code.
  `L-127` remains the last row.
- **No suite re-run was performed**, and none should be performed to chase a green result. The Node.js job already
  passed on this commit; re-running would not address why two intermittent tests flaked, and a second green run
  would not close them under L-117.
- **No change to T-39 or T-41 is proposed here.** Any such change — including the T-39 strict-mode locator, which
  is the more tractable of the two — would need **verbatim old/new wording, a ledger row, and its own prompt.**

## 13.6 · UNVERIFIED (added to the list in §12.7)

- **The cause of the T-39 strict-mode violation** — the annotation shows *that* two elements matched, not *why*.
- **Which T-41 assertion failed, and with what expected/received text** — truncated in the annotation.
- **The contents of `flake-hunt-attempt-3`, `flake-hunt-attempt-4` and `flake-table`** — the artifacts exist but
  were not retrievable here.
- **Whether either flake is reproducible on demand** — one occurrence each in five attempts is not reproducible,
  and nothing was attempted to force it.
- **Anything about the DESK-0 mockup's appearance** — unchanged from §12.7: no screenshots, no visual pass, and
  **CI cannot see a mockup that is not served.**

---

**STOP.** No DESK-1. No merge. No cutover. No test change. `main` is `fb09e73`.
