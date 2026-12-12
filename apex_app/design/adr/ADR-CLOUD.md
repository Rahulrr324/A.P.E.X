# ADR-CLOUD — a remote model is off by default, and only ever sees redacted text

**Status: PROPOSED. NOT ACCEPTED. No remote call exists in DESK-0.**

**Date:** 2026-12-11
**Decision owner:** the human owner.

---

## Context

APEX is a local product. Its data stays on the owner's machine: the audit record, the conversation, the memory, the
workspace contents. Sending any of it to someone else's server changes what the product *is*, not merely what it
costs.

### The owner's locked decision, L11

**The owner has already locked a decision on this, and this ADR is written to sit inside it, not to relitigate it:**

> **L11 — cloud stays OFF by default. If it is ever enabled, it is enabled through the owner's own custom URL and
> the owner's own keys.**

Three things follow, and they constrain the rest of this document:

1. **OFF by default is settled.** It is not an open question and this ADR does not reopen it.
2. **There is no built-in provider list, and no "APEX account".** The owner supplies a URL and a key; APEX ships no
   endpoint, no vendor name, and no sign-in flow. Anything that resembles a bundled provider contradicts L11.
3. **The owner's keys are the owner's.** APEX stores no key it was not given, transmits none anywhere except to the
   URL the owner named, and never sends them to any other party — including for "validation".

The desk design wants a fast assistant. A hosted model needs no download and can be tried the same afternoon,
whereas a local one requires a multi-gigabyte file and a benchmark run before anyone knows whether it is usable.
That is a genuine argument and it deserves a real answer rather than a reflexive no.

**A claim this ADR does NOT make:** that a hosted model is *faster*. **Nothing in this project has measured a local
model's latency**, so there is no evidence for a comparison in either direction. Hosted models may well be faster;
that is exactly what `design/BENCH_PLAN.md` would settle, and it has not been run. The argument for cloud here is
**convenience and no download**, not speed.

**This ADR works within L11: off by default, and if it is ever enabled, only through the owner's own URL and
keys.** Everything this ADR adds on top of L11 — the redaction rule, the never-send list, the visible indicator —
is a **proposal for the owner to accept, amend or discard.**

---

## Decision (proposed)

### 1. Default OFF, and off means absent

With no provider configured there is **no cloud code path**. Not a disabled flag — an unreachable branch. A test
asserts that a default installation makes no outbound connection, and it must be a test that would fail if someone
adds a helpful fallback.

### 2. If enabled: redacted text only, and nothing else crosses

**What may be sent:** the minimum text of one turn, after the existing redaction pass.
**What may never be sent, under any configuration:**

| Never | Why |
|---|---|
| The audit record | It is the integrity evidence for everything APEX did. Shipping it hands over the whole history. |
| File contents | The owner's workspace is not context for someone else's model. |
| File paths | A path names the owner's directories. |
| Hostname, username, machine name | Identity, and useless to the model anyway. |
| Audio | Even when voice exists. Audio is memory-only per ADR-VOICE, and "memory-only" excludes the network. |
| Anything the redaction pass changed | If it looked like a secret, it does not leave the process at all. |
| Telemetry, usage counts, "anonymous" analytics | Not mentioned elsewhere, so it is forbidden explicitly here. |

### 3. Redaction runs BEFORE the request is built, not after

The redaction pass must run over the text **before** a request object exists. A design where the payload is built
and then filtered invites the filter being skipped in a new code path. *This is the same lesson as `L-100` in this
project: a door left open in a second place is the same bug.*

### 4. The owner is told, in the product, at the moment it happens

A visible indicator while a remote provider is in use. **Not a setting buried in a file.** The owner must be able to
look at the desk and know whether this request left the machine.

---

## What this changes in existing rules

| Existing rule | Effect |
|---|---|
| Redaction filters secrets for display | **Extended** to a boundary. Display redaction is a courtesy; boundary redaction is a control. |
| `APEX_MODEL_URL` accepts a configured endpoint | **Unchanged for loopback.** This ADR governs a **non-loopback** endpoint. A local `127.0.0.1` provider is ADR-INFERENCE, not this one, and must not need this ADR's consent. That distinction must be explicit in the code, or the local case is over-regulated and the remote case under-regulated. |
| The privacy posture ("nothing leaves the machine") | **This is the rule this ADR would break.** It cannot be broken by a setting; it needs this ADR accepted first. |

---

## What the owner must decide

**L11 has already settled the two biggest questions: OFF by default, and the owner's own URL and keys. Nothing
below reopens them.** These are the questions L11 leaves open.

1. **Whether cloud capability is built at all.** *This ADR's view: it is not needed for the desk to work, and not
   building it keeps the locality claim unqualified. **That is a proposal, not a decision, and rejection is a
   valid outcome.***
2. **If built: what exactly is enabled?** L11 fixes the *mechanism* (custom URL + owner's keys), not the scope of
   what may be sent. The never-send list in §2 above is this ADR's **proposal** for that scope, and the owner may
   amend it.
3. **Is a per-request confirmation wanted, or a session toggle?** *Proposal: per-request for the first ten
   requests, then a session toggle — so the habit is formed before the friction is removed. **Not a decision.***
4. **What happens on an outage?** *Proposal: degrade to T0 and say so. Never retry silently, never fall back to a
   different provider. **Not a decision.***

## Risks this ADR does not dissolve

- **Redaction is not perfect.** A name, an address, a project codename that is not in the pattern list will leave.
  Redaction lowers the leak rate; it does not reach zero, and no honest document claims it does.
- **A hosted model can be better.** The owner may genuinely prefer the quality. That is a legitimate trade this
  ADR argues against but cannot settle.
- **Once data has left, it cannot be recalled.** No setting change undoes a request. The permanence is the argument.
- **Provider terms change.** What was acceptable at the time of the decision may not be later, and the owner will not
  be re-asked.

## Consequences

### If this ADR is rejected (in whole or in part)
If the owner declines to build cloud at all, APEX is a local product, permanently, and every document may say so
without a qualifier — the simplest outcome, requiring no further work.

If L11 stays as it is but the owner rejects this ADR's **extra** proposals (the redaction rule, the never-send
list, the indicator), then cloud would be available through a custom URL with **none of those limits**, which is
the owner's right to choose — and this ADR records its disagreement rather than pretending the limits were agreed.
**Rejection is not treated here as already decided; it is an open outcome.**
