# ADR-AUTONOMY — per-capability permission levels, and why APEX can never raise its own

**Status: PROPOSED. NOT ACCEPTED. The owner has not agreed to any of this, and no code implements it.**

**Date:** 2026-12-11
**Decision owner:** the human owner.

---

## Context

The desk design asks for an assistant that is *fast* — fast enough that asking for confirmation before every step
would make it useless. The obvious answer is "let it act on its own sometimes". That answer contains a hazard:

> **A confirm-everything rule that is annoying gets switched off altogether.** A permission model that is not usable
> is not a permission model — the owner turns it off and then there is no model at all.

So the interesting question is not *whether* APEX may act without asking. It is **which capabilities** may act
without asking, **how narrowly**, and **what guarantees that the answer cannot be changed by the thing it governs**.

This ADR proposes four levels and three invariants. **It does not enable anything.** The default everywhere is
`ask every time`, which is exactly what APEX does today.

---

## The proposal: a level per capability, not per assistant

The unit of permission is the **capability** — the registered action — and not the assistant as a whole. "APEX may
act autonomously" is not a setting this document proposes, because it is not a setting that can be reasoned about.
`filesystem.read` and `safety.lockdown` are not the same kind of thing and must not share a switch.

| Level | Name | Behaviour | Default |
|---|---|---|---|
| **0** | **Ask every time** | The capability runs only after an explicit approval for that specific invocation. Nothing is remembered between invocations. | ✅ **The default for every capability.** |
| **1** | **Ask once per session** | The owner approves once for this capability; later invocations in the same session run without asking. The grant dies with the session and is never written to disk. | Opt-in, per capability |
| **2** | **Auto — reversible only** | Runs without asking **if and only if** the capability is declared reversible **and** the action carries an undo that has been demonstrated to work. | Opt-in, per capability |
| **3** | **Never** | The capability does not run, full stop. Not "asks and is usually approved" — **does not run.** | Assignable to any capability, overrides all others |

**Reversibility is a property of the capability, not a promise by the model.** A capability claims `reversible`
only if its own implementation can prove it: the workshop's quarantine-and-restore and the git-executive's
branch-and-discard are reversible in this sense. "It can probably be undone by hand" is not reversible, and a
capability that claims level 2 on that basis is mis-declaring.

---

## The three invariants

These are the load-bearing part. The levels are merely convenient; **these are what make the levels safe.**

### Invariant 1 — APEX cannot raise its own permission level

- A model proposal **never** carries a permission level. It is untrusted data (see ADR-INFERENCE) and a field that
  claims authority is refused whole, not ignored — the existing neural boundary already does this.
- Only the **owner**, through an explicit owner action, may move a capability from level 0 upward.
- **Level changes are themselves audited**, with the old level, the new level, the capability and the time.
- APEX may **propose** that a level change would help ("you have approved this eleven times"). It may never
  **effect** one. That distinction is the same one ADR-SELF-CHANGE draws at L4/L5.

### Invariant 2 — The owner can revoke, and revocation is immediate

- The owner may move any capability down at any time, including to level 3.
- **Revocation takes effect on the next invocation**, not at the next session, not after a restart.
- A revocation cannot be vetoed, delayed, or softened by APEX. There is no "are you sure" on the revocation path —
  a confirmation dialogue on the safe direction is a way to make the safe direction hard.

### Invariant 3 — Some capabilities may never leave level 0

Regardless of what the owner might wish to configure, **these stay at level 0, and a configuration that tries to
raise them is rejected rather than honoured:**

- **Lockdown** — engaging it and clearing it.
- Anything that modifies the **audit record**.
- Anything that modifies **redaction**.
- Anything on ADR-SELF-CHANGE's **protected set**.

**This is the one place this ADR constrains the owner.** It does so because these capabilities are the mechanism by
which every other permission is enforced: an autonomy setting on the audit record means the record of what was
auto-approved can be changed, and then no level above 0 can be trusted. *The owner may reasonably disagree with
this list — but if they remove it, levels 1 and 2 stop meaning anything, and that consequence should be accepted
knowingly rather than discovered later.*

---

## Risks

| Risk | Why it is real | What this ADR does about it |
|---|---|---|
| **Level 2 is a judgement, not a fact.** "Reversible" is declared by the capability's author, who may be wrong. | An undo that fails after the fact is worse than a confirmation before it. | Claims must be demonstrated by a test, not asserted. **This is not yet enforced anywhere and must be before level 2 ships.** |
| **Habit formation.** Approving the same thing repeatedly trains the owner to stop reading. | This is the actual mechanism by which confirmations become useless. | Level 1 exists precisely for this — it converts an ignored dialogue into a declared grant with a record. |
| **A level is broad and an action is narrow.** Level 2 on `filesystem.write` covers a small edit and a mass deletion. | The blast radius is not uniform within a capability. | **Unresolved.** A per-argument ceiling (path scope, size) is likely needed and is not designed here. |
| **Session grants outlive the owner's attention.** | A session opened in the morning may still be running at night. | Grants die with the session, and the session's lifetime is a decision the owner must make. |
| **The audit record is the only witness.** | If a level change is not recorded, there is no way to reconstruct why an action ran. | Level changes are audited. **This is a requirement, not an implementation.** |

---

## Alternatives considered

| Alternative | Why it is not proposed |
|---|---|
| **One global autonomy setting** (off / low / high) | It cannot express "read freely, never write". Every real owner wants that asymmetry, and a single dial forces them to choose the permissive setting to get the useful half. |
| **A time budget** ("may act automatically for 30 seconds after an approval") | Time is the wrong axis. A fast destructive action is not safer than a slow one, and the owner cannot see a clock. |
| **Model-judged risk** ("APEX decides when it is safe to skip asking") | The thing being constrained would be choosing its own constraints. This is rejected outright, not weighed. |
| **Ask every time, always, with no exceptions** | The honest fallback, and **entirely defensible**. See "consequences of rejection". |
| **No confirmation for read-only, confirmation for everything else** | This is close to level 2 restricted to reads, and is a reasonable subset. It is not a separate proposal so much as the first thing an owner would configure. |

---

## What this changes in existing rules

| Existing rule | Effect |
|---|---|
| ECP decides every action | **Unchanged.** A level-2 capability still passes through ECP; the level decides whether *approval is required*, never whether *authorisation is granted*. **These are different questions and conflating them would be the defect.** |
| The audit record | **Extended**: level changes join the record. |
| ADR-SELF-CHANGE's protected set | **Referenced and reused**, not duplicated — one list, two ADRs, so they cannot drift. |
| Nothing runs without the owner | **Preserved at the default.** Level 0 is today's behaviour exactly. |

---

## What the owner must decide

1. **Accept the idea of per-capability levels at all**, or keep ask-every-time forever.
2. **If accepted: which capabilities may be level 2, and is the reversibility claim demonstrated or asserted?**
   *Recommendation: nothing above level 1 until a reversibility test exists.*
3. **Confirm or amend the never-above-0 list.** *Recommendation: keep it whole.*
4. **How long is a session?** Level 1 grants die with it, so its length is a safety parameter, not a convenience.
5. **Where does the owner change a level?** Not decided here. A settings file the owner edits and a button in the
   deck are very different attack surfaces.

---

## Consequences

### If accepted
APEX becomes usable at speed for the capabilities the owner grants, with a record of every grant and every
revocation. The cost is that **"reversible" becomes a load-bearing claim that must be tested**, and the
never-above-0 list must be enforced mechanically rather than trusted.

### If rejected
APEX asks every time, forever. That is slower and more tiring, and it is **exactly what the product does today** —
so rejection costs nothing in safety and requires no mitigation. It has one honest cost: an owner who finds
confirmation fatigue unbearable may stop using APEX, and a tool that is not used has no safety properties at all.

**A middle path exists and is not this ADR:** level 2 restricted to capabilities that cannot change durable state
(reads, queries, inspection). That is a smaller proposal, and the owner may prefer it. It is noted here so it is not
mistaken for something already decided.

---

## What this ADR is NOT

- **Not an approved policy.** Every level above 0 is opt-in and none is configured anywhere.
- **Not implemented.** No code reads a permission level, and the default remains ask-every-time.
- **Not a claim that autonomy is safe.** It is a proposal for making it *bounded*, *revocable* and *recorded* —
  three things it currently does not need to be, because it currently does not exist.
