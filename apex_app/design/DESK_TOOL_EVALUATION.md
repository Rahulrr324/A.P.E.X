# DESK — TOOL EVALUATION

**Status: PROPOSED. Read-only evaluation. Nothing was installed, vendored, built or run.**

**Every repository row below was read from the GitHub REST API on 2026-12-11 (UTC).** Where a fact could not be
read from an authoritative source, the row says **NOT READ** or **UNVERIFIED** and does not guess.

**This document does not approve anything.** It answers one question — *if the owner later wants local speech and a
local model, what is actually out there and what does it cost?* — and it records the risks honestly enough that the
owner can say no.

---

## 0. The constraint that shapes every row

APEX today has **zero runtime dependencies**. `package.json` declares none, the test suite is hermetic, and the
product ships as files a person can read. Every candidate below is a *native binary or a Python stack*, which means
**none of them can be a dependency of APEX**. They can only ever be:

> an **owner-installed sidecar** — a separate process the owner downloads and runs, which APEX reaches over
> **loopback only**, behind a **Transport interface** that has a fake implementation for tests.

That is ADR-INFERENCE's proposal, and this evaluation exists to show it is the only shape that fits. Anything that
requires `npm install` or `pip install` *inside the product tree* is disqualified before the table starts.

---

## 1. What was verified, and how

| Claim | Verdict | Basis |
|---|---|---|
| **MCP specification version `2026-07-28` exists** | ✅ **VERIFIED** | `modelcontextprotocol/modelcontextprotocol` publishes a release tagged **`2026-07-28`**, published **2026-07-28T16:47:49Z**. A `2026-07-28-RC` preceded it on 2026-05-29. The version string in the persona documents is real, not invented. |
| **`Windows.Media.Ocr` usable from a non-packaged desktop app** | ❌ **VERIFIED FALSE** | Microsoft's own WinRT reference states: *"APIs in the `Windows.Media.Ocr` namespace are **only supported for desktop apps with package identity**. This means that the app is installed and run from an MSIX package."* The class list that requires package identity explicitly includes `OcrEngine`, `OcrLine`, `OcrResult`, `OcrWord`. There is an **open-then-closed, unimplemented** proposal (`microsoft/WindowsAppSDK#867`) to relax this; it did not land. **The persona document's claim is wrong and must be corrected before it is relied on.** |
| Windows speech APIs (`Windows.Media.SpeechRecognition`) | ❌ same restriction | The same package-identity list includes `SpeechContinuousRecognitionSession`, `SpeechRecognitionCompilationResult` and their event args. A non-packaged sidecar cannot use them. |

**Consequence for design:** the "EYES" sense tile in the mockup cannot be fed by the built-in OCR engine from an
unpackaged app. If the owner ever wants screen reading it needs a different source, and the persona documents must
stop claiming otherwise.

---

## 2. Speech-to-text candidates

### 2.1 `snakers4/silero-vad` — voice activity detection

| Field | Value |
|---|---|
| **URL** | https://github.com/snakers4/silero-vad |
| **Licence** | **MIT** (SPDX, read from the API) |
| **Latest release** | **`v6.3`**, published **2026-11-23** |
| **Last commit** | **2026-11-26** — actively maintained |
| **Windows support** | ✅ **Yes**, via ONNX Runtime, which is cross-platform. The README states the ONNX path runs "on any other system architectures where [onnxruntime] is supported". |
| **Runtime needed** | Python + `onnxruntime` (pip), **or** any ONNX Runtime binding. The README also documents a **JIT** path. |
| **Model size** | **JIT model ≈ 2 MB** — stated in the README. (ONNX variant not stated in the README; **not measured here**.) |
| **Speed** | README claims **< 1 ms per 30 ms audio chunk on one CPU thread**. **UNVERIFIED — a vendor claim, not a measurement.** |
| **Network at runtime** | **No**, once the weights are on disk. Weights are cached from a URL on first use unless pre-placed. |
| **Loopback sidecar fit** | **Excellent.** Smallest artefact of any candidate, stateless, trivially fakeable in tests. It is the natural **gate** in front of STT, not the transcriber. |
| **Risks** | The Python package pulls `onnxruntime` + `numpy` — a real install. Weights fetch on first run unless pinned to a local file. |

### 2.2 `SYSTRAN/faster-whisper` — speech to text

| Field | Value |
|---|---|
| **URL** | https://github.com/SYSTRAN/faster-whisper |
| **Licence** | **MIT** (SPDX, read from the API) |
| **Latest release** | **`v1.2.1`**, published **2025-10-31** |
| **Last commit** | **2026-11-12** — actively maintained |
| **Windows support** | ✅ Yes. It runs on CTranslate2, which ships Windows wheels; CPU and CUDA. **Not independently verified here** — no wheel was downloaded. |
| **Runtime needed** | **Python** + `ctranslate2` + `tokenizers` + `onnxruntime` (for VAD). Wheels exist; no compiler needed on a normal machine. |
| **Model size** | **NOT READ.** The README does not state per-model sizes and this evaluation did not download weights. Whisper-family model sizes are widely published, but **quoting them from memory would be guessing**, so this row stays NOT READ. |
| **Network at runtime** | **No**, after weights are local. Model ids resolve to the Hugging Face cache on first use. |
| **Loopback sidecar fit** | **Good.** A small Python HTTP process on `127.0.0.1` that accepts a WAV and returns text + confidence. Behind a Transport interface it is replaceable by a fake. |
| **Risks** | Heaviest runtime of the STT options (Python + CTranslate2). Models are large. GPU helps a lot and is optional. |

### 2.3 `ggml-org/whisper.cpp` — speech to text, C/C++, no Python

| Field | Value |
|---|---|
| **URL** | https://github.com/ggml-org/whisper.cpp |
| **Licence** | **MIT** (SPDX, read from the API) |
| **Latest release** | **`v1.9.6`**, published **2026-11-23** |
| **Last commit** | **2026-12-10** — very actively maintained |
| **Windows support** | ✅ **Yes, explicitly**: the README lists Windows under both **MSVC** and **MinGW** as supported and CI-tested. |
| **Runtime needed** | **None.** A single native executable. Optional acceleration via Vulkan / CUDA / CoreML. This is the decisive advantage: no Python, no pip, no virtualenv. |
| **Model size** | **NOT READ** as an exact figure. The README documents **integer quantisation** and ships converters; quantised GGML models are the intended distribution. Exact byte sizes were not read and are not quoted. |
| **Network at runtime** | **No.** A binary plus a model file. |
| **Loopback sidecar fit** | **Best of the STT options.** One `.exe` + one model file, owner-installed, run with `--server` on a loopback port. Nothing else to install. |
| **Risks** | A native binary must be *trusted* — the owner is running someone else's executable. That is a **bigger** trust decision than a wheel, and should be written as such. Binary provenance (who built it, from which commit) is the owner's call. |

**Recommendation for STT, if the owner ever enables it:** `whisper.cpp` behind the Transport interface, gated by
`silero-vad`. Both MIT. No Python on the product machine. This is a **proposal**, not a decision.

---

## 3. Text-to-speech candidates

### 3.1 `hexgrad/kokoro` — TTS

| Field | Value |
|---|---|
| **URL** | https://github.com/hexgrad/kokoro |
| **Licence** | **Apache-2.0** — confirmed twice, from `repos/…` and `repos/…/license`. The README states the weights are Apache-licensed too. |
| **Latest release** | **NONE.** The repository publishes **no GitHub releases** (the `releases/latest` call returns 404). Versioning is by tag/commit only. |
| **Last commit** | **2025-08-06** — **the least active repository in this evaluation; ~4 months quiet at the time of reading.** |
| **Windows support** | ⚠️ **Inferred only.** It is a PyTorch model distributed as `pip install kokoro`; PyTorch supports Windows, so it *should* run. **Not verified by installing.** |
| **Runtime needed** | **Python + PyTorch.** This is the heaviest runtime of every candidate here. |
| **Model size** | **82 M parameters**, stated in the README. Byte size on disk **NOT READ**. |
| **Network at runtime** | **No** after weights are local. |
| **Loopback sidecar fit** | **Fair.** Works, but demands a PyTorch install; the largest footprint for the smallest model. |
| **Risks** | Requires **espeak-ng** phonemisation in the standard pipeline, which is a separate native dependency (and **GPL** in its usual distribution — the licence interaction must be checked by the owner before shipping anything). Repository activity is low. |

### 3.2 `rhasspy/piper` → `OHF-Voice/piper1-gpl` — TTS

| Field | Value |
|---|---|
| **URL** | https://github.com/rhasspy/piper → **moved to** https://github.com/OHF-Voice/piper1-gpl |
| **Licence** | `rhasspy/piper`: **MIT**. **Successor `OHF-Voice/piper1-gpl`: `GPL-3.0`.** |
| **Latest release** | `rhasspy/piper`: **`2023.11.14-2`**, published **2023-11-14** — three years stale. Successor: **`v1.9.0`**, published **2026-12-03**. |
| **Last commit** | `rhasspy/piper`: **2025-08-26**. Successor: **2026-12-10** — actively maintained. |
| **Repository state** | `rhasspy/piper` is **ARCHIVED** (`archived: true`, read from the API). Its README says only: *"Development has moved: https://github.com/OHF-Voice/piper1-gpl"*. |
| **Windows support** | The archived repo shipped prebuilt Windows binaries. **The successor's Windows story was NOT READ in detail.** |
| **Runtime needed** | None for the old standalone binary. The successor is a Python package with native code. |
| **Model size** | **NOT READ.** |
| **Network at runtime** | **No.** |
| **Loopback sidecar fit** | Mechanically fine — but see the licence. |
| **Risks** | **THE DECISIVE ONE: the maintained successor is GPL-3.0.** The archived MIT repo is a dead end that receives no fixes. This is a **licence question for the owner, not a technical one**: GPL-3.0 code invoked as a separate process over loopback is generally regarded as a separate work, but *"generally regarded"* is not a legal opinion, and this document does not give one. **Do not adopt Piper without the owner deciding the licence question explicitly.** |

---

## 4. Language-model candidates

### 4.1 `ggml-org/llama.cpp`

| Field | Value |
|---|---|
| **URL** | https://github.com/ggml-org/llama.cpp |
| **Licence** | **MIT** (SPDX, read from the API) |
| **Latest release** | **`v1.1.1`**, published **2026-12-04** |
| **Last commit** | **2026-12-11** — the most active repository in this evaluation (~138,700 stars). |
| **Windows support** | ✅ **Yes** — prebuilt Windows binaries in the releases, plus MSVC build. **Not verified by downloading.** |
| **Runtime needed** | **None** for the prebuilt binaries. Optional CUDA / Vulkan. |
| **Model size** | **Depends entirely on the GGUF chosen — NOT READ, and deliberately not guessed.** The owner picks the quantisation; that choice is the whole speed/quality trade-off and belongs in `BENCH_PLAN.md`, not here. |
| **Network at runtime** | **No.** `llama-server` binds a local port and serves an OpenAI-shaped API. |
| **Loopback sidecar fit** | **Excellent, and already the shape APEX needs** — APEX has a *provider contract* concept already (`model contracts`), and `llama-server` speaks a compatible surface on `127.0.0.1`. Behind a Transport interface, the fake and the real provider are interchangeable. |
| **Risks** | Model files are **multi-gigabyte** and dominate everything else. GPU/VRAM is the real constraint. Prompt-eval speed varies enormously by CPU and quantisation — **all latency figures are UNVERIFIED until `BENCH_PLAN.md` is run on the owner's machine.** |

### 4.2 `microsoft/onnxruntime-genai`

| Field | Value |
|---|---|
| **URL** | https://github.com/microsoft/onnxruntime-genai |
| **Licence** | **MIT** (SPDX, read from the API) |
| **Latest release** | **`v0.20.0`**, published **2026-11-14** |
| **Last commit** | **2026-12-11** — actively maintained |
| **Windows support** | ✅ **Yes**, and with the widest accelerator list of anything here: **CPU, CUDA, DirectML, TensorRT-RTX, OpenVINO, QNN, WebGPU**. DirectML is notable because it is the only practical AMD-GPU path on Windows in this list. |
| **Runtime needed** | A native library via NuGet, or a Python wheel. |
| **Model size** | Model-dependent, **NOT READ**. |
| **Network at runtime** | **No.** |
| **Loopback sidecar fit** | **Fair.** It is a **library**, not a server, so it does not give APEX a loopback endpoint for free — someone has to write and ship the host process. `llama.cpp` gives the server for nothing. |
| **Risks** | ⚠️ **ANOMALY, RECORDED AS READ AND NOT INTERPRETED:** the API reports **4 stars, 1 watcher, 12 forks** for a Microsoft repository that the README says *"powers Foundry Local, Windows ML, and the Visual Studio Code AI Toolkit."* That combination is implausible for a healthy flagship repo. **This evaluation records the number it read and draws no conclusion from it** — it may be an API artefact, a transfer, or something else. The owner should confirm the repository is the intended one before relying on it. **This is exactly the kind of discrepancy that should be surfaced rather than smoothed over.** |

---

## 5. Comparison

| Tool | Licence | Windows | Runtime to install | Net at runtime | Sidecar shape | Verdict for APEX |
|---|---|---|---|---|---|---|
| **silero-vad** | MIT | ✅ (ONNX) | Python+onnxruntime | No | Gate, tiny (~2 MB JIT) | **Strong** — VAD gate only |
| **whisper.cpp** | MIT | ✅ (MSVC+MinGW, CI) | **None** (binary) | No | `--server`, loopback | **Strongest STT** |
| **faster-whisper** | MIT | ✅ (CTranslate2) | Python+CTranslate2 | No | Small HTTP wrapper | Good, heavier |
| **llama.cpp** | MIT | ✅ | **None** (binaries) | No | `llama-server` loopback | **Strongest LLM** |
| **onnxruntime-genai** | MIT | ✅ (DirectML et al.) | Native lib / NuGet | No | Library, not a server | Fair — widest GPU support, no server |
| **kokoro** | Apache-2.0 | ⚠️ inferred | Python+PyTorch | No | Python HTTP | Fair — heavy, quiet repo |
| **piper (archived)** | MIT | ✅ binaries | None | No | Binary | ❌ **dead repo** |
| **piper1-gpl (successor)** | **GPL-3.0** | **NOT READ** | Python | No | Binary/py | ⚠️ **licence decision required** |

---

## 6. The shape all of this has to fit

If the owner ever says yes, the architecture this evaluation supports is:

```
APEX (zero deps, hermetic)  ──HTTP 127.0.0.1──▶  owner-installed sidecar
        │                                              │
        └── Transport interface ──▶ FakeTransport       ├─ whisper.cpp   (STT, MIT)
            (used by every test)                        ├─ silero-vad    (gate, MIT)
                                                        ├─ llama-server  (LLM, MIT)
                                                        └─ kokoro        (TTS, Apache)
```

Four rules this evaluation argues for, all of which would be decisions **for the owner**, in ADR-INFERENCE:

1. **Loopback only.** Bind `127.0.0.1`. Never `0.0.0.0`. A sidecar reachable from the network is a different product.
2. **Default OFF.** No sidecar configured means the feature does not exist, and every test runs against the fake.
3. **The sidecar is never trusted to decide.** It returns text; the **registry and ECP** decide what, if anything, is
   done with it — validated against a closed JSON schema. A model that hallucinates `lockdown` must be as inert as
   a user typo.
4. **Closed, validated JSON.** No free-form instructions crossing the boundary in either direction.

---

## 7. NOT READ — stated plainly, so nothing here looks more complete than it is

- **Exact model byte sizes** for faster-whisper, whisper.cpp, kokoro, llama.cpp, onnxruntime-genai — **NOT READ.**
  Only Kokoro's *parameter count* (82 M) and Silero's *JIT size* (~2 MB) came from a README.
- **Any measured latency, throughput or memory figure** — **NONE were measured.** Every speed claim above is either
  a vendor statement or absent, and is labelled as such.
- **Windows actual behaviour of any tool** — **nothing was installed or executed.** "Windows support" means the
  project's own documentation or CI says so, not that this evaluation observed it.
- **The successor Piper's Windows story** — **NOT READ** in detail.
- **Whether GPL-3.0 over loopback is acceptable** — **not a question this document can answer.** It is flagged.

## 8. UNVERIFIED

- All latency figures (prompt-eval ms, tokens/sec, real-time factor) — **UNVERIFIED**; `BENCH_PLAN.md` is how they
  get measured, and it has not been run.
- All model sizes not explicitly quoted from a README above — **UNVERIFIED**.
- Every "Windows support ✅" that rests on documentation rather than execution — **UNVERIFIED on this machine**
  (this machine is Linux, and no tool was installed anywhere).
- `microsoft/onnxruntime-genai`'s 4-star reading — **UNVERIFIED as meaningful**; recorded as read.
