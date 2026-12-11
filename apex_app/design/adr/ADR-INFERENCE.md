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
4. **Speed tiers T0 / T1 / T2**, declared rather than assumed (below).
5. **Default OFF.** With no sidecar configured the feature does not exist and every test runs against a fake.

---

## Speed tiers — what the desk promises at each

The desk's replies must be *fast*. That is a product requirement, so it needs a declared budget rather than a hope.

| Tier | Meaning | Budget | Desk behaviour |
|---|---|---|---|
| **T0 — deterministic** | No model involved. The matcher, the registry, the governor. | **< 50 ms** | Everything that can be answered without inference must be. This is the default and the floor. |
| **T1 — fast model** | A small local model for classification and phrasing. | **≤ 800 ms to first token** | May replace a T0 answer only when T0 has no answer. Never blocks a T0 path. |
| **T2 — slow model** | A larger model for synthesis and planning. | **≤ 4000 ms** | Must show a working indicator. Must be interruptible. Must never sit between the owner and Lockdown. |

**A tier is a ceiling, not an aspiration.** If a model cannot meet T1 it is demoted to T2 and the desk says so.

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
2. **If accepted: which tier is the product's promise?** A T1-only deck and a T2-capable deck are different products.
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
