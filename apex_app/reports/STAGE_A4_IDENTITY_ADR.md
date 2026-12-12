# ADR: the six presentation identities

- **Status:** **implemented** on 2026-12-01 for Stage A4. Implementation: `src/ui/scene.js`
  (`IDENTITIES`, `resolveIdentity`, `identityFingerprint`, `fingerprintKey`, `ACCENT_BY_IDENTITY`,
  `SPEED_BY_IDENTITY`), the `/scene/identity` route in `src/ui/server.js`, and the client block in
  `SCENE_CLIENT`.
- **Date:** 2026-12-01
- **Decision owner:** the build agent, under the charter's A4 text. The charter names six identities and
  three rules (state-driven ULTRON/ENGAGED, PREVIEW tag for manual selection, fingerprints must differ);
  it does **not** name the six. That gap is the first thing this record settles.
- **Applies to:** presentation only. No identity changes authority.

## Context

The charter requires six identities, a fingerprint that differs for all six, ULTRON and ENGAGED driven
by state, and a visible PREVIEW tag whenever an identity was chosen by hand.

The repository already ships five presentations. `src/cognition/persona-comms.js` defines `EXEC_MODES`
and `PERSONAS`, and `GET /api/comms` returns all five framings with `presentationOnly: true` and
`authorizesExecution: false`:

| mode | persona | framing |
| --- | --- | --- |
| `classic` | JARVIS | composed executive synthesis |
| `tactical` | FRIDAY | telemetry first, action, status, next gate |
| `overwatch` | EDITH | perimeter, resources and sovereignty |
| `synthesis` | Vision | observed, inferred and open risk, stated apart |
| `quiet` | Her | one calm line |

`docs/APEX_V2_REQUIREMENTS.md` names four of these against V2 requirements (V2-0102 JARVIS, V2-0103
FRIDAY, V2-0104 EDITH, V2-0105 ULTRON), which is independent evidence that these are the project's own
names and not a set chosen for this document.

## Decision

**The six identities are the five shipped personas plus ENGAGED.**

ENGAGED is deliberately **not** a sixth personality. It is the posture the scene takes when a standing
order is running, and `resolveIdentity()` returns it only from the `engaged` input, never from a
selection. A selector that could put the machine into ENGAGED would be a menu item that changes what the
machine *is doing*, which is the boundary this ADR exists to keep.

### Why not six personalities

Inventing a sixth persona would have produced a name in a list that nothing else in the codebase knows
about: no framing function, no comms tests, no requirement row. The scene would then be the only place
that name existed, and the "identity" would be a word with no behaviour behind it. The charter's own
A4 text asks for ULTRON and ENGAGED to be *state-driven*, which is the same point from the other side:
the sixth slot is a state, so it should not be filled with a personality.

### The fingerprint is built from rendered values, not from the id

`identityFingerprint(id)` returns the persona word, the accent, the ring directions, the motion scale,
and whether the identity is state-driven. It does **not** simply return the id.

This is the difference between a gate and a decoration. A fingerprint derived from the id differs for six
identities no matter what the six screens look like, so it would pass while all six rendered identically.
Because the fingerprint is built from what is actually painted, two identities that render the same way
produce the same fingerprint, and the A4 gate fails. The broken fixture in
`tests/stage-a-scene-gates.test.js` proves this by forcing two identities to render alike and asserting
their fingerprint components collide.

Measured: all six fingerprints differ (6 of 6 distinct keys).

### Precedence lives on the server, once

`resolveIdentity()` is a pure function in `src/ui/scene.js` and is reached from the browser through
`GET /scene/identity`. The client does not carry a copy of the precedence rule.

1. **LOCKDOWN** wins over everything. It resolves to `overwatch` with `locked: true`. This is asserted
   for **every** selectable identity, not one example, because a precedence bug that affects one branch
   survives a spot check.
2. **ENGAGED** (a running standing order) wins over any manual selection, and cannot itself be selected.
3. A **manual selection** applies and is always `preview: true`.
4. Otherwise the default is `classic` / JARVIS.

The browser asks rather than decides because rule 1 is a safety rule. A second implementation in the
client is a second thing to keep correct, and the drift would be invisible until a lockdown failed to
override a menu.

### The PREVIEW tag ships hidden, not absent

`#scene-preview-tag` is in the markup with the `hidden` attribute and is unhidden only when a resolved
identity has `preview: true`. A tag created on demand can be forgotten by the code path that needs it,
and an unmarked manual selection is an identity change the owner did not authorize.

### Stored-mode migration

The deck this scene replaces stored its presentation mode under `apex.mode`. That value is read once,
mapped through the identity table (by mode id or by upper-case persona word), written to
`apex.scene.identity`, and **removed**.

An unrecognised stored value is **discarded**, and `data-mode-migrated="discarded"` records that. The
alternative — quietly falling back to the default — produces an identity the owner never selected, with
no evidence that anything was dropped. `localStorage` that throws is treated as "no selection", not as
"the default was chosen for you".

### The accent reaches the Core

Each identity sets `--accent`, and the Core's rings, ticks and glyph stroke read it. Without this, six
identities would be six words in one badge. The motion scale is a second visible difference, and
ENGAGED's scale is **0**: a state may not animate on its own behalf.

## Consequences

- An identity change is visible on the Core, and it is still only a change of presentation. No identity
  reaches a mutating route; the A4 gate asserts that the identity block contains no `authoriz`-style
  capability and no POST route.
- Adding a seventh persona means editing `persona-comms.js` (its framings, its tests) **and** the accent
  and speed tables. That friction is intended: the identity table is deliberately not a place where a
  new personality can be added by editing one list.
- **NOT VERIFIED IN A BROWSER.** This sandbox has no Chromium. The precedence table, the fingerprint
  uniqueness, the migration branches and the markup are unit and static results. That the accent is
  visible, the tag appears, and the selector disables under a lockdown are asserted against the served
  CSS and client text, not against a rendered page. The `t47` scene walk runs in CI and does not yet
  assert identity behaviour; that gap is recorded in the Stage A report under NOT DELIVERED.
