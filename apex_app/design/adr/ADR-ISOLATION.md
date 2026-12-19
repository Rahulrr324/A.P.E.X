# ADR-ISOLATION — what is OS-enforced, what is a working directory, and why the word matters

**Status: PROPOSED. NOT ACCEPTED.**

**Date:** 2026-12-11
**Decision owner:** the human owner.

---

## Context

The desk design describes APEX running in a *"sandbox"*. The workshop capability runs a simulation in one. The
ULTRON persona's own limits strip says *"Runs inside a working directory. That is not an OS boundary."*

Those two statements are true of this product, and only one of them is safe to put in front of an owner.

**This ADR exists because of a sentence, not a feature.** If APEX says "sandbox" about a directory it can leave
whenever it likes, it has told the owner something false about their safety — and the owner will make a real decision
on it. The word is the vulnerability.

---

## Decision (proposed)

### 1. Two words, and they are not interchangeable

| Term | Means | Test |
|---|---|---|
| **Working directory** | A path APEX has been *asked* to stay inside. The code does not go outside it. | A path check in APEX's own code. |
| **OS-enforced isolation** | The operating system *prevents* the access. APEX cannot leave even if its code is wrong. | A separate process, user, container, or job object that denies the operation. |

**These are different guarantees with different failure modes.** A working directory fails when the code has a bug.
OS isolation fails only when the kernel fails. Conflating them means a bug becomes a breach.

### 2. APEX must not use the word "sandbox" for a working directory

- ❌ `"APEX is running in a sandbox"` — **forbidden** when no OS boundary exists.
- ✅ `"APEX is working inside C:\work, and its code does not go outside that folder. This is not an operating-system
  boundary."`
- ✅ `"APEX is running in an OS-enforced sandbox (job object, memory and process limits)"` — permitted **only**
  when that is literally what is happening, and the message must name the mechanism.

**The UI, the CLI, the reports and the personas all follow this rule.** The ULTRON limits strip already does it
correctly and is the model: *"Runs inside a working directory. That is not an OS boundary."*

### 3. Today's actual position — stated plainly

**APEX currently has working-directory confinement and NOTHING else.** There is no job object, no container, no
separate user, no capability drop. The tests prove the code checks paths; they cannot prove the OS would stop it.

**Any claim stronger than that is false today**, and this ADR is the place that says so before someone writes a
sentence it cannot support.

---

## What this changes in existing rules

| Existing rule | Effect |
|---|---|
| The workshop "sandbox" | **The word is the problem, not the mechanism.** The path confinement stays; the label must become "working directory" unless an OS boundary is added. Every user-facing string that calls it a sandbox is in scope. |
| Redaction / audit | Unchanged. But note: if a "sandbox" breach is ever reported, the report must say *working directory*, or it overstates the severity of the failure in the same way it overstated the safety. |
| The persona documents | **Contain the same error.** They describe a sandbox and claim `Windows.Media.Ocr` works from an unpackaged app; both are wrong. Both must be corrected. |

---

## The ladder of what could actually be enforced, if the owner wants it

Honest ordering, cheapest first. **None of this is proposed for implementation** — it exists so the owner can see
the distance between what is said and what would be true.

| Level | Mechanism | What it actually stops | Cost |
|---|---|---|---|
| **0 (today)** | Path checks in APEX's code | A mistake in a caller. Nothing else. | None |
| **1** | Separate OS user for the sidecar/tools | A tool reading the owner's files as the owner | Low |
| **2** | Windows **Job Object** with memory/CPU/process limits | Runaway memory, process explosion | Medium |
| **3** | AppContainer / restricted token | Filesystem and network access the token denies | Medium-high |
| **4** | Container / VM | Most things, including kernel-adjacent bugs | High |

**Level 1 is the cheapest honest improvement**, and it is still not "a sandbox" for the main process — only for
what runs under the other user.

---

## What the owner must decide

1. **Accept the vocabulary rule.** This is the whole point and costs nothing but honesty.
2. **Is any level above 0 actually wanted?** If not, every future document says "working directory" and the word
   "sandbox" is retired from the product.
3. **If a level is wanted: which?** *Recommendation: level 2 for the sidecar only. It bounds the blast radius of the
   component most likely to misbehave, and does not complicate the main process.*
4. **Who audits the claim?** A vocabulary rule decays unless something checks it. *Recommendation: a test that fails
   on the word "sandbox" in user-facing strings where no OS boundary is configured.*

## Risks this ADR does not dissolve

- **Retiring the word loses a useful shorthand.** People will say "sandbox" in conversation regardless. The rule is
  about what the product *claims to the owner*, not about a code comment's vocabulary in internal discussion.
- **A working directory is genuinely useful.** It stops the common accident. It must not be dismissed as worthless
  simply because it is not isolation.
- **Level 1+ changes the install story**, which currently needs no administrator rights and no separate user.

## Consequences if rejected

APEX keeps describing a working directory as a sandbox, and the owner's mental model of their own safety is
systematically one level stronger than the reality. **That is the failure this ADR is named after, and rejecting it
is a decision to accept it.**
