# BENCH PLAN

**Nothing in this document has been run.** It contains no measured figure, and no number here may be quoted as a
result. Every table cell that would hold a measurement is empty on purpose, so that an unfilled template cannot be
mistaken for a finished one.

**Why it exists:** every latency claim in this project is currently UNVERIFIED. A number produced on an
unidentified machine means nothing, so step 1 identifies the machine and every later step records the digest of
that identification alongside its results.

---

## 0. Before anything: identify the machine

```powershell
cd <repo>/apex_app
node bin/apex.js bench-env --write env.json
```

This runs **now** and needs no downloads. It prints the CPU model, core count, RAM, GPU and adapter memory, OS
edition and AVX2, writes `env.json`, and exits. It starts nothing and measures no speed.

**Record the `head` and `digest` from that file next to every result below.** A result whose machine digest is
missing is not a result.

> On this development machine the probe reports **GPU: NOT READ**, because `lspci` is not installed. That is the
> probe refusing to claim "no GPU" from an absent tool, and it is the correct behaviour. On the owner's Windows
> machine the DirectML/CIM route supplies it.

---

## 1. Speech to text — `whisper.cpp`

The proposed sidecar is a **separate, owner-installed** process. Nothing here is installed by APEX.

**Owner does this, once:**

1. Download a whisper.cpp Windows release binary (see `DESK_TOOL_EVALUATION.md` for why this one).
2. Download a quantised GGML model. **Choose the model before measuring and write the filename below**, because
   comparing two models is a different experiment.
3. Start it on loopback:

```powershell
.\whisper-server.exe -m <model>.bin --host 127.0.0.1 --port 8178 --threads <N>
```

`--host 127.0.0.1` is not optional. A server on `0.0.0.0` is reachable from the network and is a different product.

**Measure:**

```powershell
# 30 s of speech, 16 kHz mono WAV. Use the owner's own voice, not a sample file:
# the thing being measured is how THIS machine handles THIS speaker.
.\whisper-cli.exe -m <model>.bin -f sample-30s.wav -t <threads> --print-timings
```

Read `encode time` and `decode time` from the output. **Real-time factor = (encode + decode) / audio seconds.**
A figure below 1.0 means it transcribes faster than speech arrives.

**Run it three times.** Report all three, not the best one. The first run includes model load from disk and is
reported separately rather than discarded.

### Results template — STT

| Field | Value |
|---|---|
| Machine digest (from `env.json`) | |
| whisper.cpp version | |
| Model file + quantisation | |
| Threads | |
| CPU or GPU | |
| Run 1: encode ms / decode ms | |
| Run 2: encode ms / decode ms | |
| Run 3: encode ms / decode ms | |
| **Real-time factor** (median of 3) | |
| First-load time (cold, reported separately) | |
| Peak RSS | |

---

## 2. Language model — `llama.cpp`, TWO model classes

The owner asked for a **model-size comparison**, so this section plans **two separate later runs** and not one
generalised one. They fit differently, they fail differently, and a result from one says nothing about the other.

**Both runs are NOT RUN.** Nothing below has been measured, no model has been downloaded, and no model speed or
file size is stated anywhere in this plan — because none has been observed.

### What is deliberately NOT stated here

- **No model speeds.** Not even as examples. An illustrative "a 3B generates about N tok/s" is a fabricated
  benchmark with a friendly face, and the whole point of this plan is that such numbers come from measurement.
- **No model file sizes in bytes.** GGUF size depends on the quantisation and on the model, and neither has been
  downloaded here. The template has a field for it; the field stays empty until the owner fills it.
- **No claim that one quantisation is "about N× faster" than another.** That comparison is exactly what run B is
  for, and pre-stating it would pre-decide the result.

### Shared preparation (both plans)

```powershell
cd <repo>/apex_app
node bin/apex.js bench-env --write env.json     # the machine digest travels with every result
```

1. Download a `llama.cpp` Windows release binary. Record its version.
2. Download the GGUF for the plan below. **Record the exact filename and the quantisation** — `Q4_K_M` and `Q8_0`
   are different experiments, and a tokens/sec figure without the quantisation is not comparable to anything.
3. Start the server on **loopback only**:

```powershell
.\llama-server.exe -m <model>.gguf --host 127.0.0.1 --port 8080 -c 4096 -ngl <N>
```

`--host 127.0.0.1` is not optional. A server on `0.0.0.0` is reachable from the network and is a different
product.

`-ngl` is the **number of layers offloaded to the GPU** — this is the setting that distinguishes the two plans,
and it is the field most often left out of a reported result. Both `llama-server` and `llama-bench` print
`offloaded N/M layers to GPU` at startup: **copy N and M into the template.** If the printed number is not the
number you asked for, the runtime silently adjusted it and the result is not the one you think you measured.

---

### Plan A — a 1.5B–4B model fully resident on the 4 GB GPU

**Intent:** every layer on the GPU, no CPU fallback, largest context that still fits. This is the "fast tier"
candidate, and its whole value is that it fits entirely.

```powershell
# -ngl 999 is llama.cpp's idiom for "offload every layer"; the startup line confirms N == M.
.\llama-bench.exe -m <model-1.5B-to-4B>.gguf -ngl 999 -p 512 -n 128 -r 3
```

`-p 512` measures **prompt evaluation** (how fast the model reads the input); `-n 128` measures **generation**
(how fast it writes the answer); `-r 3` is three repetitions. They are different costs and both are recorded.

**Confirm it is genuinely fully offloaded.** After the benchmark, check the startup line said `offloaded N/N layers`
and that VRAM did not spill:

```powershell
nvidia-smi --query-gpu=memory.used,memory.total --format=csv
```

If N < M, or if VRAM is at the card's limit, the model is partially on the CPU and **the run belongs to Plan B's
interpretation, not Plan A's.** Say so in the notes rather than reporting it as a fully-resident result.

**Also measure the server, not only the bench.** `llama-bench` measures raw throughput; the desk's felt latency is
time-to-first-token from `llama-server`. Time one request by hand and record it.

#### Record for Plan A

| Field | Value |
|---|---|
| Machine digest (from `env.json`) | |
| llama.cpp version | |
| **Model name** (exact GGUF filename) | |
| **Quantisation** (`Q4_K_M` / `Q5_K_M` / `Q8_0` / …) | |
| **File size on disk** (bytes / GiB) | |
| Context size (`-c`) | |
| **Offloaded layers** (`-ngl`, as requested) | |
| **Offloaded layers as printed** (`N/M`) | |
| **Prompt-eval time** for 512 tokens (ms) | |
| **Prompt eval, tokens/sec** | |
| **Generation time** for 128 tokens (ms) | |
| **Generation, tokens/sec** | |
| Time to first token from `llama-server` (ms) | |
| **Peak VRAM** used (MiB) | |
| **Peak system RAM** used (MiB) | |
| Spilled to CPU? (yes/no, and why) | |
| Run 1 / 2 / 3 generation tok/s | |
| Result | **NOT RUN** |

---

### Plan B — a 7B–8B model with partial GPU offload

**Intent:** a larger model that does not fit in 4 GB, so some layers run on the GPU and the rest on the CPU. This is
the "quality tier" candidate. **It is the harder measurement and the more interesting one**, because the split
point is a choice and every split point is a different product.

**Finding the split point is part of the experiment, not a preliminary.** `-ngl` must be chosen so VRAM is used
without spilling into shared memory, and the largest value that fits is a property of the card, the driver and the
context size — none of which this document can know.

```powershell
# Start from a fraction of the layer count the model reports, then raise it while VRAM stays under the limit.
# The startup line tells you M; -ngl below that leaves the remainder on the CPU.
.\llama-server.exe -m <model-7B-to-8B>.gguf --host 127.0.0.1 --port 8080 -c 4096 -ngl <N-partial>
```

**Calibration, recorded as you go** (this table is the deliverable for Plan B — not just the final number):

| `-ngl` tried | Offloaded as printed | VRAM after load (MiB) | Spilled? | Usable? |
|---|---|---|---|---|
| | | | | |
| | | | | |

Stop at the largest `-ngl` that loads without spilling. **Record the ones that failed too** — "13 layers is the
most that fits" is only meaningful with "14 spilled" beside it.

Then benchmark the chosen split:

```powershell
.\llama-bench.exe -m <model-7B-to-8B>.gguf -ngl <N-partial> -p 512 -n 128 -r 3
```

**Report `-ngl` and the printed `N/M` for every number.** A 7B at 20/32 layers and the same model at 24/32 are
different machines, and a tokens/sec figure without the split is unreproducible.

#### Record for Plan B

| Field | Value |
|---|---|
| Machine digest (from `env.json`) | |
| llama.cpp version | |
| **Model name** (exact GGUF filename) | |
| **Quantisation** | |
| **File size on disk** (bytes / GiB) | |
| Context size (`-c`) | |
| **Offloaded layers** (`-ngl`, chosen) | |
| **Offloaded layers as printed** (`N/M`) | |
| Largest `-ngl` that did not spill | |
| Smallest `-ngl` that did spill (and the VRAM it reached) | |
| **Prompt-eval time** for 512 tokens (ms) | |
| **Prompt eval, tokens/sec** | |
| **Generation time** for 128 tokens (ms) | |
| **Generation, tokens/sec** | |
| Time to first token from `llama-server` (ms) | |
| **Peak VRAM** used (MiB) | |
| **Peak system RAM** used (MiB) | |
| Run 1 / 2 / 3 generation tok/s | |
| Result | **NOT RUN** |

---

### Comparing the two plans

Fill this in **only after both have run**, and only from the two tables above. It is here so the comparison cannot
be made from memory.

| | Plan A (1.5–4B, fully on GPU) | Plan B (7–8B, partial) |
|---|---|---|
| Model + quantisation | | |
| Offloaded layers | | |
| Prompt eval tok/s | | |
| Generation tok/s | | |
| Time to first token | | |
| Peak VRAM | | |
| Peak RAM | | |
| **Verdict for this desk** | **NOT RUN** | **NOT RUN** |

**The owner's target is realtime, roughly under 1–2 seconds for a reply.** That is the owner's stated target and it
is **not a measured figure**; the tables above are how it would become one. **This document does not decide which
plan wins, and it will accept a result where neither plan meets the target** — that outcome is information, not a
failure of the benchmark.

---

## 3. What to do with the numbers

Nothing is tuned against a benchmark before it is taken. The rules this plan inherits:

- **A benchmark is a measurement, not a target.** If a figure disappoints, the answer is a smaller model or a
  different trade-off, decided by the owner — not a re-run until the number improves.
- **All three runs are reported.** A best-of-three is a number chosen for looking good.
- **The machine digest travels with the number.** A result without it is not comparable to anything.

---

## 4. Results — EMPTY

No run has been performed. This section is where they go, and it is deliberately blank.

| Experiment | Date | Machine digest | Result | Notes |
|---|---|---|---|---|
| STT real-time factor | — | — | **NOT RUN** | section 1 |
| LLM Plan A — 1.5–4B, fully on GPU: prompt eval tok/s | — | — | **NOT RUN** | section 2 |
| LLM Plan A — 1.5–4B, fully on GPU: generation tok/s | — | — | **NOT RUN** | section 2 |
| LLM Plan B — 7–8B, partial offload: prompt eval tok/s | — | — | **NOT RUN** | section 2 |
| LLM Plan B — 7–8B, partial offload: generation tok/s | — | — | **NOT RUN** | section 2 |
| Which plan meets the 1–2 s target | — | — | **NOT RUN** | owner's decision |

**UNVERIFIED: every latency figure in this project.** Nothing in this file has been measured, and the evaluation in
`DESK_TOOL_EVALUATION.md` quotes no speed number of its own.
