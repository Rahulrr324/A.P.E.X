# ADR: the native shell after T-46 (2026-11-19)

> Superseded for the desktop-shell direction by Part 9.2 of the master document (Dec 2026). This original record is kept unchanged.

- **Status:** **accepted** — this record re-evaluates the T-30 decision (`apex_app/reports/T30_P5_DESKTOP_SHELL_ADR.md`,
  option A, implemented) against what T-46 actually measured. It **confirms** option A and **narrows**
  its scope in three places where T-46's own gates now bind the shell's behaviour. It changes no code by
  itself: the shell is already built, and every claim below is checked against the shipped tree.
- **Date:** 2026-11-19
- **Decision owner:** the project owner. Where this record contradicts a measurement, the measurement
  wins and this record is wrong.
- **Applies to:** how the owner reaches APEX on their own machines, and what the shell is forbidden to do
  to a deck whose layout is now gated.

## Why this record exists at all

T-30 decided **how** the owner reaches APEX: a thin shell around the loopback UI, rejecting a bundled
Chromium and rejecting a second command surface. That decision stands and this record does not reopen it.

T-46 changed the thing the shell displays. Before T-46 the deck was a page that scrolled; the T-30 ADR
could reasonably treat the UI as an opaque URL. After T-46 the deck is a **measured contract**:

| T-46 gate | Value | Consequence for a shell |
| --- | --- | --- |
| Header height | ≤ 64 px, exactly one row | a shell-injected title bar is a second row unless it is accounted for |
| Core centred | within 5 % of viewport centre | the viewport the shell gives the page is the one measured |
| **Document does not scroll** | `scrollHeight ≤ innerHeight + 1` | the page assumes its window is the whole viewport |
| Deck height | ≤ 1 viewport (`deckMaxHeightScreens: 1`) | a window shorter than the content clips a panel, not scrolls it |
| Command bar | visible without scrolling, docked bottom | the bar must be inside the viewport the shell provisions |
| Overlay/boot/mode behaviour | measured at 1280×720 and 390×844 | the shell's default window size is now a product decision |

Those gates were measured in a headless Chromium at three viewports. **They were not measured in a
`--app=` window**, and that gap is what this record is about.

## What the shell does today

`src/ui/desktop-shell.js` (316 lines, `apex.desktop.shell/1`):

- starts the existing UI server on loopback, waits for `/api/state` with a bounded readiness timeout,
- resolves a browser binary per platform, then spawns it with `--app=<url>`, a private `--user-data-dir`
  under `dataDir/desktop-profile`, `--no-first-run`, `--no-default-browser-check`,
- supervises the server (starts it, stops it, drains it on quit) and reports either side's crash,
- supports `--dry-run` and `--print-launch-spec`, and falls back to opening a normal browser window when
  no `--app=`-capable binary resolves.

Authority is unchanged and must stay unchanged: the ECP is the sole authority, the UI token is never
owner identity, and the shell holds no token the renderer can read.

## Decision

**Confirm option A. The shell is a window onto the gated deck, not a participant in it.** Three
narrowings follow from T-46's measurements, and each is stated here as a constraint on any future shell
work rather than as a description of the current binary.

### 1. The shell must provision a viewport, not decorate one

A `--app=` window in Chromium still has no title bar drawn by the page, which is why the current launch
spec is compatible with T-46's header gate — there is no extra row. But a shell that later adds its own
chrome (a title strip, a tray band, a status ribbon) **subtracts height from a deck that is gated at
≤ 1 viewport**, and the gate would then be failing in the only environment the owner actually uses.

The constraint: **any shell chrome is either outside the viewport the page is given, or the T-46 gates
are re-measured with it present.** Adding a 32 px strip and hoping is exactly the class of defect T-46
spent five CI runs on — a decoration that changes a measured fact and no gate noticing.

### 2. The default window size is a product decision, not a preference

T-46 measured 1600×900, 1280×720 and 390×844, and the deck does not scroll at any of them. The shell
currently opens at whatever the resolved browser's `--app=` default is, which is **unmeasured**. Two
facts make this more than pedantry:

- the deck's height contract is `≤ 1 viewport`, so a window shorter than 720 px is a shape no gate has
  covered;
- the phone layout is keyed to a 720 px breakpoint, so a narrow `--app=` window can silently enter the
  mobile layout on a desktop — a shape that *is* measured, but at 390×844 with touch expectations, not
  at 700×900 with a mouse.

The constraint: **the shell states its window size explicitly (`--window-size`), and the stated size is
one T-46 measured** — 1600×900 or 1280×720. An explicit size is reviewable; "whatever the browser chose"
is not. This is not implemented yet, and its absence is recorded here rather than assumed away.

### 3. Reduced motion and mode selection belong to the owner, not the shell

T-46 built five presentation modes and gated a reduced-motion path that zeroes animation and transition.
The shell must not select a mode, force `prefers-reduced-motion`, or override the OS preference in the
profile it spawns. A private `--user-data-dir` means the shell's profile is **not** the owner's normal
browser profile, so a shell that altered motion preferences would alter them in exactly one place — the
place the owner uses every day — while every test that measures reduced motion runs elsewhere.

The constraint: **the shell passes no preference flags.** The one flag it sets beyond the app URL is the
profile directory, which is what keeps the deck's storage separate from the owner's browsing.

## Considered and rejected again, with T-46's evidence

| Option | Why T-46 changes nothing about it |
| --- | --- |
| **(B) Tauri** | Still the right destination *if* the owner needs signed distribution, tray, or global hotkeys. But T-46 added a `< 150 ms` acknowledgement gate and a live-SSE recovery gate (`Degraded` inside 2 s). Both are measured through the same HTTP contract a Rust host would consume — so moving to Tauri keeps the contract and re-implements the supervision. The benefit is packaging, not behaviour, and no T-46 gate needs it. |
| **(C) Electron** | Rejected for the reason T-30 gives, and T-46 adds one: `reloadAborts` is a measured ceiling (32 in the green run; earlier steps misreported cancelled reads twice). A bundled Chromium on the owner's patch schedule makes that ceiling a function of a runtime APEX does not control. |
| **A shell that embeds the deck with a native webview and reads stores directly** | Refused on the standing rule. The ECP is the only authority, and T-46's workshop step made the point concrete: a composition map draws a *stored* record and refuses one that does not carry its components, because a renderer that fills gaps invents facts. A shell with store access is that failure mode with a filesystem. |

## Consequences

- **The browser stays a first-class target.** Every T-46 gate runs in a browser; the shell is a launcher.
  Nothing in this ADR permits a shell-only code path in the client.
- **The deck's viewport contract is now a shell requirement.** Recorded above as constraint 1. It is not
  enforced by a test today, because the sandbox cannot open a window — this is the honest gap, and it is
  the reason the constraint is written as a rule for future work rather than claimed as verified.
- **`--window-size` is outstanding.** Constraint 2 is a small change to `launchSpec` and has not been
  made. It is listed here so it is not mistaken for done.
- **No preference flags.** Constraint 3 holds today and must keep holding: `launchSpec`
  (`src/ui/desktop-shell.js:55-58`) builds exactly four arguments — `--app=<url>`,
  `--user-data-dir=<profile>`, `--no-first-run`, `--no-default-browser-check` — and `grep` over the shell,
  `bin/apex.js` and `src/cli.js` finds no `--window-size`, no forced motion preference and no contrast
  flag. `tests/desktop-shell.test.js:115-117` pins the first two and asserts that no argument is a shell
  fragment.

## What this record does not claim

- No `--app=` window was opened in this environment. The sandbox cannot launch a GUI browser, and the
  T-30 ADR says the same. Every number above comes from the headless Chromium runs cited in
  `reports/T46_EXPERIENCE_BASELINE.md`; none comes from a shell window.
- Nothing was run on Windows or macOS. The per-platform binary resolution is unit-tested; an actual
  window on the owner's machine is not.
- Constraints 1 and 2 are **not verified by any gate**. They are engineering rules derived from measured
  facts, and calling them "verified" would be the same error as a gate that passes because it only asked
  whether a word was one of two words.
- This record does not reopen T-30's platform decision. If the owner wants a different platform, that is a
  new decision with the same constraint list attached.

## Revisit triggers

1. The owner wants signed distribution or auto-update (unchanged from T-30).
2. The shell gains chrome, a tray, or a window preset — constraint 1 then needs a gate, not a paragraph.
3. `--window-size` lands: measure T-46's gates at that exact size, and add the size to the walk.
4. A T-46 gate is ever relaxed to accommodate a shell. That would be the shell editing the contract, and
   the answer is no.
