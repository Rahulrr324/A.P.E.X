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

## 2. Language model — `llama.cpp`

**Owner does this, once:**

1. Download a `llama.cpp` Windows release binary.
2. Download a GGUF model and **write down the quantisation** — Q4_K_M and Q8_0 differ by roughly 2× in speed and
   in quality, and a number without the quantisation is meaningless.

```powershell
.\llama-server.exe -m <model>.gguf --host 127.0.0.1 --port 8080 -c 4096 -ngl <layers>
```

`-ngl 0` is CPU only. Any other value offloads layers to the GPU; **state which** in the template.

**Measure prompt-eval and generation separately.** They are different costs and only the second is what a
conversation feels like.

```powershell
.\llama-bench.exe -m <model>.gguf -p 512 -n 128 -r 3
```

`-p 512` is prompt-eval tokens, `-n 128` is generation, `-r 3` is three repetitions.

### Results template — LLM

| Field | Value |
|---|---|
| Machine digest | |
| llama.cpp version | |
| Model + quantisation | |
| Context size | |
| GPU layers offloaded (`-ngl`) | |
| **Prompt eval, tokens/sec** | |
| **Generation, tokens/sec** | |
| Time to first token (from `llama-server`, measured separately) | |
| Peak VRAM / RAM | |

**Why both matter to this product:** the desk answers in one or two sentences. A model that generates 40 tok/s
finishes a 30-token reply in ~0.75 s, which reads as immediate. A model at 8 tok/s takes ~3.75 s, which reads as
broken no matter how good the answer is. **That judgement is the owner's, made on the owner's machine, and this
document does not make it.**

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
| STT real-time factor | — | — | **NOT RUN** | |
| LLM prompt eval tok/s | — | — | **NOT RUN** | |
| LLM generation tok/s | — | — | **NOT RUN** | |

**UNVERIFIED: every latency figure in this project.** Nothing in this file has been measured, and the evaluation in
`DESK_TOOL_EVALUATION.md` quotes no speed number of its own.
