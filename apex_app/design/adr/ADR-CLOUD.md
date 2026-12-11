# ADR-CLOUD — a remote model is off by default, and only ever sees redacted text

**Status: PROPOSED. NOT ACCEPTED. No remote call exists in DESK-0.**

**Date:** 2026-12-11
**Decision owner:** the human owner.

---

## Context

APEX is a local product. Its data stays on the owner's machine: the audit record, the conversation, the memory, the
workspace contents. Sending any of it to someone else's server changes what the product *is*, not merely what it
costs.

The desk design wants a fast assistant. A hosted model is the fastest one available and the only one that needs no
download. That is a genuine argument and it deserves a real answer rather than a reflexive no.

**This ADR's answer is: off, and if ever on, text only and redacted.** The reasoning is below; the decision is the
owner's.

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

1. **Accept cloud capability at all?** *Recommendation: no. The product's honesty about locality is one of its few
   claims that is unambiguously true, and this is what would end it.*
2. **If accepted: which provider, and does the owner accept that provider's terms?** That is a contract the owner
   enters, not APEX.
3. **Is a per-request confirmation wanted, or a session toggle?** *Recommendation: per-request for the first ten
   requests, then a session toggle — so the habit is formed before the friction is removed.*
4. **What happens on a provider outage?** *Recommended: degrade to T0 and say so. Never retry silently, never fall
   back to a different provider.*

## Risks this ADR does not dissolve

- **Redaction is not perfect.** A name, an address, a project codename that is not in the pattern list will leave.
  Redaction lowers the leak rate; it does not reach zero, and no honest document claims it does.
- **A hosted model can be better.** The owner may genuinely prefer the quality. That is a legitimate trade this
  ADR argues against but cannot settle.
- **Once data has left, it cannot be recalled.** No setting change undoes a request. The permanence is the argument.
- **Provider terms change.** What was acceptable at the time of the decision may not be later, and the owner will not
  be re-asked.

## Consequences if rejected

APEX is a local product, permanently, and every document may say so without a qualifier. **This is the simplest
possible outcome and requires no further work.**
