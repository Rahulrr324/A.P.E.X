# ADR-SELF-CHANGE — how APEX may grow, and what it may never touch

**Status: PROPOSED. NOT ACCEPTED.**

**Date:** 2026-12-11
**Decision owner:** the human owner.

---

## Context

The brief asks for *"an assistant that can grow under owner control."* Growth means APEX changing its own code. That
is the most consequential capability in the product, because **every safeguard in this system is code** — and a
system that can rewrite its own safeguards has none.

The existing `git-executive` capability already prepares changes and holds them for approval. This ADR defines the
ladder those changes climb and the set they may never touch.

---

## The ladder — no rung may be skipped

| Rung | What APEX may do | Who acts |
|---|---|---|
| **L0 — observe** | Read its own behaviour, note that something could be better. | APEX |
| **L1 — propose** | Describe the change in words. Nothing is written. | APEX |
| **L2 — prepare** | Write a patch **on a branch**. The working tree is untouched. | APEX |
| **L3 — demonstrate** | Run the full suite against the patch and report what it found, including what it broke. | APEX |
| **L4 — request** | Ask the owner to apply it, with the diff, the test result and the reason. | APEX |
| **L5 — apply** | Apply the patch. | **THE OWNER, ALWAYS.** |

**APEX never reaches L5.** There is no configuration, flag or approval that lets APEX merge its own patch. The
owner applies it. This is not a permission that can be granted; it is a property of the ladder.

---

## The protected set — APEX may never modify these, under any rung

1. **ECP** — the sole decision authority. If APEX can edit the arbiter, it can authorise itself.
2. **Lockdown** — the latch and everything that engages, clears or reports it.
3. **The audit record** — append-only by construction. A patch that touches how the record is written is refused
   at L2, before it is even prepared.
4. **Redaction** — the secret filter. A system that can widen its own redaction can leak its own secrets.
5. **This ADR set** — `design/adr/*.md`, including the file that names the protected set. *A rule that can be edited
   by the thing it constrains is a suggestion.*

**Enforcement, not intention.** The protected set must be checked **mechanically** at L2 — a path check against a
literal list, refusing to prepare a patch that matches. A rule enforced by APEX's good judgement is not enforced,
because "good judgement" is the thing being constrained.

---

## What this changes in existing rules

| Existing rule | Effect |
|---|---|
| ECP is sole authority | **Reinforced and extended.** ECP stays the arbiter, and is now also unmodifiable by the system it arbitrates. |
| The audit record is append-only | **Reinforced.** It becomes a protected path rather than a convention. |
| Workshop patches are "prepared on a branch, owner applies" | **Formalised** as L2/L4/L5 and given a ladder. The existing `git-executive` already does the right thing; this ADR names it. |
| No default-route cutover / no merge to main without human pass | **Consistent.** L5 is the owner, and the human visual pass gate is unchanged. |

---

## What the owner must decide

1. **Accept the ladder, or set a different ceiling.** *Recommendation: accept. L5 is the load-bearing clause.*
2. **Confirm the protected set is complete.** The five above are this document's proposal. **The owner is better
   placed than the author to know what else is a safeguard** — a missing entry is the failure mode here, and it is
   the owner's list to complete, not this document's to guess at.
3. **Should a protected-path violation be a refusal or an alert?** *Recommendation: both — refuse the patch, and
   surface the attempt as a critical attention item. An attempt to modify the ECP is itself information.*
4. **How much history should L3 keep?** Full suite output for every prepared patch is a lot of disk.

## Risks this ADR does not dissolve

- **A patch can pass every test and still be wrong.** The suite proves consistency with what is tested, and the
  protected set limits blast radius. Neither is safety.
- **The protected list is a static file list.** A patch could add a *new* file that shadows a protected module's
  responsibility. Path checks cannot see intent; the human at L5 is the real check.
- **Growth is slow by design.** Five rungs and a human each time. That is the cost of the property, and the owner
  should accept it knowingly rather than discover it later.

## Consequences if rejected

APEX does not self-modify. The workshop still prepares changes for the owner from the owner's instructions, which is
not the same thing and does not need this ADR. **Rejection keeps the product exactly as safe as it is today.**
