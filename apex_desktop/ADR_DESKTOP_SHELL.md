# ADR: Electron desktop shell — `apex_desktop` (Part 9.2 record)

- **Status:** **recorded** 2026-12-21 as Step 0 (decision record + package skeleton only). No
  shell code runs yet; see "What is NOT verified".
- **Date:** 2026-12-21
- **Authority:** Part 9.2 of the master project document (Dec 2026) decides Electron, packaged
  as a separate `apex_desktop` package. This record restates that decision for the repository.
- **Supersedes:** the desktop-shell *direction* of the two 2026-11-19 records —
  `apex_app/reports/T30_P5_DESKTOP_SHELL_ADR.md` (option A, thin `--app=` shell) and
  `reports/ADR_NATIVE_SHELL.md` (option A confirmed). Both originals are kept unchanged below
  their additive supersession notes; their measurements (T-46 gates, loopback authority) remain
  the evidence this decision builds on.
- **Applies to:** the new `apex_desktop/` package only. `apex_app/` is untouched: it stays
  zero-runtime-dependency, and its browser UI remains a supported, first-class way to reach APEX.

## Decision

1. **Separate package.** The desktop shell lives in `apex_desktop/` at the repository root, with
   its own `package.json`, tests and dependency budget. Electron is a `devDependency` of this
   package only, pinned to an exact version (`45.8.2` in Step 0), and is never added to
   `apex_app`. The two packages do not share code except by import of pure modules and by the
   HTTP contract apex_app already serves.
2. **main / preload / renderer split.**
   - The **main** process is the only process with Node and Electron privileges. It creates the
     `BrowserWindow`, applies the window size and the security policy below, and loads the UI.
   - The **preload** script runs with limited, reviewed API access and exposes nothing to the
     page that the page does not need. It is not a general bridge.
   - The **renderer** is the existing loopback UI of `apex_app`, loaded as a page. It keeps no
     Node access and gains no shell-specific authority.
3. **Hardened `webPreferences`, required for every window:**
   - `contextIsolation: true`
   - `nodeIntegration: false`
   - `sandbox: true`

   These are encoded in `src/security-policy.js` (`requiredWebPreferences()`), a pure module
   with no Electron import, so `node:test` verifies the policy without the runtime.
4. **The ECP is the only authority.** The Executive Control Plane
   (`apex_app/src/executive/control-plane.js`) remains the sole authorization authority. The
   shell proposes nothing to itself, grants nothing, and is not an identity: a UI token is never
   owner identity. Nothing in `apex_desktop` talks to stores, files or the ECP on the renderer's
   behalf.
5. **The shell never reads `dataDir`, and never holds a token the renderer can read.** The shell
   starts no second data path: no direct filesystem access to APEX state, no copy of any token in
   `localStorage`, in the preload bridge, in a URL, or anywhere else the page can reach. The
   renderer authenticates to the loopback HTTP API exactly as a browser tab would.
6. **The renderer loads only the loopback UI URL.** Navigation is restricted to `http://` URLs
   on `127.0.0.1` or `::1` (mirroring `LOOPBACK_HOSTS` in `apex_app/src/ui/server.js`, which is
   what the server answers to), with any port because the port is kernel-chosen. Every other
   URL — remote hosts, `localhost`, `file:`, `javascript:`, credentials in the URL — is denied,
   and **every new window is denied** (`setWindowOpenHandler` → `{ action: 'deny' }`). The
   policy is `src/security-policy.js`, tested in `tests/security-policy.test.js`.
7. **Window sizes are T-46 measured sizes, stated explicitly.** `src/window-config.js` exposes
   exactly 1600×900 and 1280×720 — the two desktop viewports T-46 measured the deck's gates at —
   with an explicit default of 1600×900. An unmeasured size is refused, not guessed. This
   implements ADR_NATIVE_SHELL.md constraint 2 as a decision of this package.

## Alternatives considered

- **Thin `--app=` shell (option A)** — the decision of both 2026-11-19 ADRs: a minimal browser
  application window around the loopback UI, no second runtime. Considered again here and
  superseded for the desktop-shell direction by Part 9.2: it cannot provide the shell surfaces
  the direction now requires, and the window size and viewport constraints it left outstanding
  are exactly what this package states explicitly. Its security posture (one HTTP boundary, no
  shell privileges) is retained unchanged as this package's posture.
- **Tauri** — Rust host, system webview, small binary; judged the right answer earlier for
  signed distribution and native surfaces. Considered and not chosen: it adds a Rust toolchain
  and a second command surface to review, while Part 9.2 selects Electron as a separate package.
- **Electron (chosen)** — Chromium + Node bundled. Rejected in 2026-11-19 for footprint, patch
  cadence and attack surface; now chosen by Part 9.2, with those exact costs addressed by the
  constraints above: a separate package so the bundled runtime never touches `apex_app`, a
  hardened renderer so Node never reaches the page, and a single loopback URL so the
  authorization boundary stays the HTTP API behind the ECP.

## What Step 0 contains

- `package.json` — name `apex_desktop`, `private`, `type: module`, Node `>= 22`, Electron pinned
  in `devDependencies` only, `start` and `test` scripts. **`npm install` was deliberately not
  run**; no lock file and no `node_modules` exist for this package.
- `src/window-config.js`, `src/security-policy.js` — pure Node modules with **no Electron
  import**, so `node --test` runs them without the runtime.
- `tests/window-config.test.js`, `tests/security-policy.test.js` — `node:test` suites, one per
  module.
- This record.

There is **no main, preload or renderer file yet** — `npm start` (`electron .`) cannot run until
they exist and Electron is installed.

## What is NOT verified

Everything below is **UNVERIFIED**. None of it is claimed:

- **Tray** — no tray icon, no tray menu, none built, none tested.
- **Global hotkey** — none registered, none tested.
- **Overlay** — no overlay window, none tested.
- **Autostart** — no login-item / Run-key / startup registration of any kind.
- **Real Electron runtime** — Electron was never installed (`npm install` not run), no
  `BrowserWindow` was ever created, no `main`/`preload`/`renderer` code exists, and `npm start`
  has never run. Only the pure modules above were executed, under `node --test`, on Linux.
- **Windows and macOS** — no run of any kind on either platform; the tests ran on Linux only.
- The navigation policy is verified as a pure function only; no Electron event
  (`will-navigate`, `setWindowOpenHandler`) was ever wired to it in a live window.

## Revisit triggers

1. The first main-process file lands: wire `requiredWebPreferences()`, `navigationDecision()` and
   `windowOpenDecision()` and re-verify against a real window before claiming anything above.
2. Part 9.2 of the master document changes or is revised.
3. Any proposal to let the shell read `dataDir`, hold a renderer-readable token, or navigate off
   the loopback origin — refused here; reopening it requires a new ADR against the ECP, not
   around it.
