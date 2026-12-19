# ADR-INFERENCE — local inference behind a loopback sidecar

**Status: PROPOSED. NOT ACCEPTED. No code in DESK-0 implements any of this.**

**Date:** 2026-12-11
**Decision owner:** the human owner. This document argues a case; it does not decide one.

---

## Context

APEX today contains **no inference**. That is not an accident or an oversight: it is a deliberate property, and it
is visible in the product. `src/neural/contract.js` opens with

> *"Neural runtime boundary: a versioned, typed contract for an external runtime that **may only propose**. No
> runtime is connected in this build. Nothing here spawns a process, imports the research tree, contacts an
> endpoint, writes a store, or executes a proposal."*

and the CLI documents every model-touching command as *"no inference"*. The rule is enforced by tests, not by habit.

The owner's desk design wants an assistant that can *grow* — which eventually means a local model that can read a
sentence and propose what to do about it. That collides with the no-inference rule.

**The collision must be resolved by the owner, explicitly, not by a quiet slide.** This ADR is that conversation.

---

## What is being proposed

1. **Relax the absolute no-inference rule to a conditional one.** Inference becomes possible, never automatic.
2. **Loopback sidecar only.** The runtime is a separate process the owner installs and starts. APEX never installs
   it, never bundles it, never spawns it, and never reaches it over anything but `127.0.0.1`.
3. **Closed JSON schema, validated twice.** The sidecar answers in a closed schema; the **registry** validates what
   is proposed and the **ECP** decides whether it may happen. A model's output is *untrusted data*, exactly as an
   unknown user's typed line is.
4. **Tier vocabulary T0 / T1 / T2**, as a shared way to *talk* about speed — **with no numbers attached**. Numeric
   budgets are unapproved hypotheses for the owner to decide after DESK-2 measurement (below).
5. **Default OFF.** With no sidecar configured the feature does not exist and every test runs against a fake.

---

## Tiers — vocabulary only, and NO numbers

**THE EARLIER VERSION OF THIS ADR PUT NUMBERS HERE (`< 50 ms`, `≤ 800 ms`, `≤ 4000 ms`) AND CALLED THEM CEILINGS.
THAT WAS WRONG AND IT HAS BEEN WITHDRAWN.** Those figures were invented for this document. Nothing measured them,
the owner never agreed to them, and calling them "a ceiling, not an aspiration" would have turned a guess into a
product requirement — which is the exact failure this project treats as worse than an omission.

**What the owner has actually said:** the target is *realtime* — roughly **under 1–2 seconds** for a reply. That
is the owner's stated **target**, not a measurement, and this ADR does not convert it into a service-level
guarantee. It is recorded here so the numbers below have something honest to be compared against later.

### The three tiers, as names for a shape rather than a contract

| Tier | Meaning | Budget |
|---|---|---|
| **T0 — deterministic** | No model involved. The matcher, the registry, the governor. | **none stated** |
| **T1 — model in the reply path** | A local model contributes to an answer the owner waits for. | **none stated** |
| **T2 — model behind a wait** | A local model works while the desk shows it is working. | **none stated** |

**Why keep the names at all?** Because a conversation needs a word for "the fast one" and "the slow one", and
because the distinction between *in the reply path* and *behind a wait* is a real design difference that does not
depend on any millisecond figure. **The names carry no promise.**

### What must happen before any number is attached

1. **DESK-2 measurement.** `design/BENCH_PLAN.md` defines two model classes to run — a 1.5B–4B model fully on the
   4 GB GPU, and a 7B–8B model with partial offload — measuring prompt-eval and generation separately. **Not one
   of those runs has happened.**
2. **The owner reads the results and sets the target**, or declines to set one.
3. **Only then** does a number appear in a document, and it appears as an *observation on a named machine*, not as
   a promise made to every owner.

### Suggested tier budgets — UNAPPROVED HYPOTHESES, for the owner to decide after DESK-2

**Everything in this subsection is a hypothesis. None of it is a ceiling, a promise, or a product requirement, and
none of it may be cited as one.** It is written down only so the owner has a starting point to accept, amend or
throw away.

| Hypothesis | Suggested figure | Status |
|---|---|---|
| H1 — a reply that includes a model should feel immediate | somewhere **under the owner's 1–2 s target**, not a separate number | **UNAPPROVED** — the owner's target is the only figure with the owner's authority behind it |
| H2 — deterministic (T0) paths should be imperceptible | a figure to be proposed after measurement | **UNAPPROVED, and deliberately blank** — proposing a millisecond count here would be the same error as before |
| H3 — anything slower than the owner's target should show a working state | yes/no, not a number | **UNAPPROVED** — this is a design opinion, not a measurement |

**If the owner never sets a budget, that is a valid outcome** and the desk ships without one. A product with no
published latency promise is more honest than one with a published promise it has never measured.

### The one rule that survives without any number

**T0 is the floor.** A line the deterministic path can answer must never be routed through a model. This needs no
millisecond figure to be true, and it is unchanged from today's behaviour.

---

## What this changes in existing rules

| Existing rule | Where | What this ADR changes |
|---|---|---|
| "No runtime is connected in this build" | `src/neural/contract.js` header | Becomes *"no runtime is connected **by default**; one may be connected by the owner"*. **The code comment must change with the behaviour**, or the file becomes a lie in its first sentence. |
| "no inference" on every model-facing CLI command | `src/cli.js` help text | Stays **true** for those commands. This ADR adds a *separate* opt-in path; it does not convert the existing ones. That distinction must survive into the documentation. |
| The no-inference test coverage | various | Those tests still pass unchanged, because default-off means no inference. If any of them must change, the ADR is not accepted yet. |
| Tier 0 is the floor | `understanding-gate.js` / `command-router.js` | Unchanged, and this ADR makes it explicit: **T1/T2 may never intercept a line T0 can answer.** |
| Zero runtime dependencies | `package.json` | Unchanged. The sidecar is not a dependency; it is a peer process with a Transport interface that has a fake. |

---

## The Transport interface (the part that makes it safe)

```
APEX ──▶ Transport.propose(text, limits) ──▶ { proposals: [...] }   ← untrusted
                                                    │
                          registry validates each ──┘
                                    │
                          ECP decides ──▶ execute | clarify | refuse
```

**Every test uses a fake Transport.** The real one is a thin HTTP client to `127.0.0.1`, selected only by explicit
configuration. A test can never reach a real model, because the fake is the default and the real one needs a URL
that a test does not have.

---

## What the owner must decide

1. **Accept or reject the relaxation.** This is the whole ADR. Everything else is downstream.
2. **If accepted: what latency target does the owner actually want?** The owner has said *realtime, roughly under
   1–2 seconds*. That is a target and not a measurement, and whether it becomes a published promise is the owner's
   call — **after DESK-2, not before.**
3. **Who may start the sidecar?** Owner-only, manually, every session? Or may APEX offer to start an already-
   installed one? *This document recommends: owner-only. A process APEX can start is a process APEX can be tricked
   into starting.*
4. **What happens when the sidecar is present but wrong** — crashes mid-request, returns malformed JSON, hangs?
   *Recommended: degrade to T0 and say so. Never retry silently.*

## Risks this ADR does not dissolve

- A local model is **still a model**: it can be confidently wrong. Gating through the registry and ECP limits the
  *damage*, not the *wrongness*. A proposal that passes schema validation can still be a bad idea.
- The sidecar is a **second process** with its own bugs, its own privileges and its own network surface. Loopback
  narrows that surface; it does not remove it.
- **Nothing here has been benchmarked.** All tiers are targets. `BENCH_PLAN.md` is how they become facts.

## Consequences if rejected

The deck works exactly as it does today: T0 only, no sidecar, no growth. That is a complete product and the owner
may reasonably prefer it. **Rejection is a valid outcome and requires no mitigation.**
