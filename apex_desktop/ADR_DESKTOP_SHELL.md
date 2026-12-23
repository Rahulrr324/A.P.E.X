# ADR: Electron desktop shell — `apex_desktop` (Part 9.2 record)

- **Status:** **recorded** 2026-12-21 as Step 0 (decision record + package skeleton only);
  Step 1 (same day) adds `main.js`, `preload.js` and their tests, wired to the Step 0 policies.
  The Electron runtime itself remains **UNVERIFIED** — the binary could not be downloaded in
  this environment (see "Step 1" below).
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

Everything below is **UNVERIFIED**. None of it is claimed. This list is the Step 0 state, kept
as recorded; the **Step 1** section below re-states what is still UNVERIFIED after the main
process landed:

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

## Step 1 (2026-12-21): main + preload wired to the Step 0 policies

What exists now:

- **`main.js`** — the Electron entry point (`package.json` `main` field). It resolves the UI
  URL from `APEX_UI_URL` or `--url` (`src/ui-url.js`; the argument wins over the environment)
  and validates it with `isLoopbackUrl()`, exiting 1 with a clear stderr message when it is
  missing or not loopback — before any window exists. It then creates exactly one
  `BrowserWindow` using `resolveWindowSize()` (the default, 1600×900) and
  `requiredWebPreferences()` plus the preload path — no other `webPreferences` overrides —
  wires `will-navigate` to `navigationDecision()` and `setWindowOpenHandler` to
  `windowOpenDecision()`, and loads the URL. It contains no tray, hotkey, overlay, autostart,
  server start, `dataDir` read, token handling, shell chrome, or extra flags.
- **`preload.js`** — comments only; exposes nothing to the page: no `contextBridge`, no IPC,
  no Node APIs, no globals.
- **`src/ui-url.js` + `tests/ui-url.test.js`** — pure parsing of `--url`/`APEX_UI_URL` (both
  `--url=value` and `--url value`; missing value is an error, not a fall-through). The
  loopback judgment stays in `isLoopbackUrl()` in the main process, not in the parser.
- **`apex_desktop/.gitignore`** — ignores `node_modules/` (the root ignore already covered
  it; the rule now also lives inside the package).
- **`package-lock.json`** — committed; `npm install` ran inside `apex_desktop/` only.

Verification: `node --check` exits 0 on every `.js` file in the package; `node --test
apex_desktop/tests/` passes **23/23** (14 from Step 0, 9 new).

Smoke run — **skipped, blocked on network.** `npm install` exits 0 (13 JavaScript packages),
but Electron 45 downloads its binary lazily from GitHub release assets, and every route to
that binary ends on a host this environment cannot reach: `github.com` is reachable and 302s
to `objects.githubusercontent.com` / `release-assets.githubusercontent.com`, both of which
reset the TLS connection (curl exit 35; Node fetch `ECONNRESET`), and the GitHub API asset
endpoint 302s to the same blocked host. No Electron binary exists anywhere on this machine.
Per the Step 1 plan the run was skipped rather than faked; `package-lock.json` was committed
because `npm install` itself succeeded.

Still **UNVERIFIED** after Step 1 — nothing below is claimed:

- **Real Electron runtime** — `main.js` has never been executed by Electron; no
  `BrowserWindow` was ever created; no page was ever displayed; the smoke run was skipped
  (above). Revisit trigger 1 is only half done: the policies are wired, not re-verified
  against a real window.
- **Tray, global hotkey, overlay, autostart** — not built, not run (unchanged from Step 0).
- **Live policy wiring** — `will-navigate` and `setWindowOpenHandler` exist in code but were
  never executed in a running window; the policies remain verified as pure functions only.
- **Windows and macOS** — no run of any kind on either platform; all tests ran on Linux only.

## Step 2 (2026-12-21): smoke script committed; the run is blocked in this environment

`smoke/smoke.mjs` exists and is runnable from the repo root (`node apex_desktop/smoke/smoke.mjs`).
It starts the repo's own server (`node apex_app/bin/apex-serve.js`, cwd `apex_app`) in an
isolated temp data dir (`APEX_DATA_ISOLATED=1`, `APEX_UI_PORT=0`, `APEX_UI_HOST=127.0.0.1`,
`APEX_EXPERIENCE_CAPTURE=off`), reads the printed `Open: http://127.0.0.1:<port>/…` line and
refuses anything not on `127.0.0.1`, launches `apex_desktop/node_modules/.bin/electron .`
(cwd `apex_desktop`) with `APEX_UI_URL`, fetches the page once from the same machine (the
server's token → `apex_ui` cookie exchange, then 200 text/html on the cookie), holds the
window open for 5 s, SIGTERMs Electron, then SIGTERMs the server. It prints each step and
prints `SMOKE OK` only when every step passed; any failure exits 1 with the captured child
output. It is bounded by an overall watchdog and cleans up its temp data dir.

What actually ran here (2026-12-21; Linux 6.1.158+ x86_64, Node v22.22.3):

- `node --test apex_desktop/tests/` → **exit 0, 23/23 pass**.
- `npm install` (cwd `apex_desktop/`) → **exit 0**, JavaScript packages only.
- `./node_modules/.bin/electron --version` → **exit 1**: `Downloading Electron binary...`
  then `TypeError: fetch failed` — this environment cannot reach the GitHub release hosts
  the Electron binary is downloaded from.
- `node apex_desktop/smoke/smoke.mjs` → **exit 1, blocked at the Electron step.** The server
  steps all passed (temp dir created; `Open: http://127.0.0.1:39799/?token=…` read;
  `127.0.0.1`, not `localhost`, confirmed; launcher spawned), then Electron exited code 1
  during startup with the same binary-download failure above. The page fetch was never
  reached. `$DISPLAY` is empty and neither `xvfb-run` nor `Xvfb` exists — no display either.
- Server side, checked separately with the same command and env:
  `node apex_app/bin/apex-serve.js` printed `Open: http://127.0.0.1:36875/?token=…`, a
  same-machine fetch of that URL returned **200 text/html, 83 357 bytes** after the cookie
  exchange, and `SIGTERM` stopped it with **exit 0** (`APEX interface stopped (SIGTERM)`).

What stays UNVERIFIED: the script is committed and waiting for the owner's local run. **The
Electron runtime is UNVERIFIED** — no Electron binary was ever obtained here, no window was
ever created or displayed, and `will-navigate` / `setWindowOpenHandler` were never executed
in a live window. Tray, global hotkey, overlay, autostart, and Windows/macOS remain
UNVERIFIED, exactly as in Step 1. Nothing above claims a successful smoke.

Owner run, from the repo root:

```
cd apex_desktop && npm install
node apex_desktop/smoke/smoke.mjs
```

## Step 3 (2026-12-21): the tray — one icon, two menu items

What it does:

- **`src/tray-policy.js`** (pure, no Electron import) defines `TRAY_TOOLTIP = 'APEX'`, an
  inline `data:image/png;base64,…` 16×16 PNG icon (no binary asset file ships with the
  package), `trayMenuTemplate()` — exactly two frozen items, `Open APEX` → `show` and
  `Quit APEX` → `quit`, in that order — and `trayClickAction()` → `show`.
- **`main.js`** wires it after `app` ready: a `Tray` built from the policy's data URL and
  tooltip, the context menu built from `trayMenuTemplate()`, `show` → restore/show/focus the
  existing window, `quit` → `app.quit()`, a plain tray click → the same as `show`, and the
  tray is destroyed on `quit`. Window behavior is unchanged: closing the window still quits
  the app.
- **`tests/tray-policy.test.js`** (listed in `tests/index.js`) covers the two items'
  order/labels/actions, menu immutability, the tooltip, the click action, the data URL
  (prefix, and that it decodes to a real PNG signature and IEND trailer), and that the
  module's output contains no token, dataDir, or server-start wording.

What it does NOT do: no token, no dataDir read, no server start, no global hotkey, no
overlay, no autostart, no new dependency, no third menu item, and no change to any existing
window behavior.

Checks, exactly as run (Linux 6.1.158+ x86_64, Node v22.22.3):

- `find apex_desktop -name '*.js' -o -name '*.mjs' | grep -v node_modules` → 12 files;
  `node --check` on each → **all exit 0**.
- `node --check apex_desktop/smoke/smoke.mjs` → **exit 0**.
- `node --test apex_desktop/tests/` → **exit 0, 29/29 pass** (23 from Steps 0–2, 6 new).
- `git diff --check` → **exit 0**.
- `./node_modules/.bin/electron --version` → **exit 1** (`Downloading Electron binary...`,
  `TypeError: fetch failed`); `$DISPLAY` empty, `xvfb-run` NOT FOUND, `Xvfb` NOT FOUND.

What stays UNVERIFIED: **the tray itself was never displayed** — no tray icon or menu was
ever shown here, because the Electron runtime still cannot run in this environment (binary
not obtainable, no display); **the Electron runtime remains UNVERIFIED**; **tray on Windows
and macOS is UNVERIFIED** (no run on either platform). No tray run is claimed.

Owner local run steps stay as in Step 2:

```
cd apex_desktop && npm install
node apex_desktop/smoke/smoke.mjs
```

## Step 4 (2026-12-21): the global hotkey

What it does:

- **`src/hotkey-policy.js`** (pure, no Electron import) defines
  `HOTKEY_ACCELERATOR = 'CommandOrControl+Shift+Space'` and `hotkeyAction()` → `'show'` —
  the same action, on the same single window, as the tray click.
- **`main.js`** registers exactly that one shortcut after `app` ready, in the same scope as
  the tray, reusing the existing `showWindow()` (restore/show/focus). If the registration is
  refused, it writes **one** `console.error` line and continues: no throw, no retry, no
  change to window or tray behavior. `app.on('will-quit', …)` calls
  `globalShortcut.unregisterAll()` so nothing outlives the process.
- **`tests/hotkey-policy.test.js`** (listed in `tests/index.js`) checks: the accelerator is
  a non-empty string carrying the `CommandOrControl` modifier and the `Space` key;
  `hotkeyAction()` is `'show'` and equal to `trayClickAction()`; and the module's output
  contains no token, datadir, data_dir, server, spawn, or listen wording.

What it does NOT do: no second window, no second `showWindow`, no token, no dataDir read,
no server start, no overlay, no autostart, no new dependency, no change to the tray, the
window rules (closing the window still quits), or any behavior beyond this one shortcut.

Checks, exactly as run (Linux 6.1.158+ x86_64, Node v22.22.3):

- `find apex_desktop -name '*.js' -o -name '*.mjs' | grep -v node_modules` → 14 files;
  `node --check` on each → **all exit 0**.
- `node --test apex_desktop/tests/` → **exit 0, 32/32 pass** (29 from Steps 0–3, 3 new).
- `git diff --check` → **exit 0**.
- `./node_modules/.bin/electron --version` → **exit 127** (`No such file or directory` —
  the platform workspace reset dropped `node_modules`); after `npm install` (exit 0), the
  same command → **exit 1**: `Downloading Electron binary...` / `TypeError: fetch failed`.
  `$DISPLAY` empty, `xvfb-run` NOT FOUND, `Xvfb` NOT FOUND.

What stays UNVERIFIED: **the hotkey was never registered or pressed** — no Electron process
ever ran here, so `globalShortcut.register` was never executed; **the Electron runtime
remains UNVERIFIED**; **the hotkey on Windows and macOS is UNVERIFIED** (no run on either
platform). No hotkey run is claimed.

Owner local run steps stay as in Step 2:

```
cd apex_desktop && npm install
node apex_desktop/smoke/smoke.mjs
```

## Step 5 (2026-12-21): autostart — owner toggle in the tray

What it does:

- **`src/autostart-policy.js`** (pure, no Electron import): `AUTOSTART_LABEL = 'Start APEX
  at login'`, `AUTOSTART_ACTION = 'toggle-autostart'`, `autostartMenuItem(checked)` → a
  frozen checkbox item where only an explicit `true` checks the box (default OFF),
  `loginItemSettings(enabled)` → a frozen `{ openAtLogin: enabled === true }` with exactly
  that one key, and `autostartSupported(platform)` → true only for `win32` and `darwin`.
  Autostart is a login-item setting only: the shell starts no server, holds no token,
  reads no dataDir.
- **`src/tray-policy.js`**: `trayMenuTemplate()` now returns **three** frozen items in
  order — `Open APEX` → `show`, `Quit APEX` → `quit`, and `autostartMenuItem(false)`.
  **This supersedes Step 3's "exactly two items" rule**; the two original items and their
  order are unchanged, the immutability guarantee still holds for all three, and
  `tests/tray-policy.test.js` now asserts the three-item shape with the checkbox OFF.
- **`main.js`** (same `whenReady` scope as the tray): reads
  `const autostartOn = app.getLoginItemSettings().openAtLogin === true;` once at startup,
  builds the menu from `trayMenuTemplate()` with `autostartMenuItem(autostartOn)`, and on
  the checkbox click reads the new state from the MenuItem (`menuItem.checked`) and calls
  `app.setLoginItemSettings(loginItemSettings(menuItem.checked))`. If
  `!autostartSupported(process.platform)` it logs **one** `console.error` line, puts the
  checkbox back (the setting did not change), and does not call `setLoginItemSettings` —
  no throw, no retry. Window rules, hotkey, and tray click are unchanged: closing the
  window still quits the app.

What it does NOT do: **no autostart by default** (the box starts unchecked; only the owner
can check it), **no server start by the shell** (the login item launches the app, which
then loads the loopback URL it is given — the shell itself still starts nothing), **no
Linux support** (`autostartSupported('linux')` is false; the toggle is refused with one
stderr line), no token, no dataDir read, no overlay, no new dependency, no hotkey change,
no window-rule change.

Checks, exactly as run (Linux 6.1.158+ x86_64, Node v22.22.3):

- `find apex_desktop -name '*.js' -o -name '*.mjs' | grep -v node_modules` → 16 files;
  `node --check` on each → **all exit 0**.
- `node --test apex_desktop/tests/` → **exit 0, 37/37 pass** (32 from Steps 0–4, 5 new).
- `git diff --check` → **exit 0**.
- `git status --short --branch` at the end → clean.
- `./node_modules/.bin/electron --version` → **exit 1**: `Downloading Electron binary...` /
  `TypeError: fetch failed` (the binary remains unobtainable here); `$DISPLAY` empty,
  `xvfb-run` NOT FOUND, `Xvfb` NOT FOUND.

What stays UNVERIFIED: **autostart was never toggled and never tested after login** — no
Electron process ever ran here, so `getLoginItemSettings()` and `setLoginItemSettings()`
were never executed, the checkbox was never clicked, and no login on any platform ever
started the app; **the Electron runtime remains UNVERIFIED**; **autostart on Windows and
macOS is UNVERIFIED** (no run on either platform; Linux is refused by design and that
refusal path was never exercised either). No autostart run is claimed.

Owner local run steps stay as in Step 2:

```
cd apex_desktop && npm install
node apex_desktop/smoke/smoke.mjs
```

## Step 6 (2026-12-21): the overlay window

What it does:

- **`src/overlay-policy.js`** (pure, no Electron import): `OVERLAY_LABEL = 'Show overlay'`,
  `OVERLAY_ACTION = 'toggle-overlay'`, `OVERLAY_SIZE = Object.freeze({ width: 420,
  height: 160 })`, `overlayWindowOptions()` → a frozen object with **exactly** these eight
  keys and values — `{ width: 420, height: 160, frame: false, alwaysOnTop: true,
  resizable: false, skipTaskbar: true, show: false, hasShadow: false }` — and
  `overlayMenuItem(shown)` → a frozen checkbox item checked only for a literal `true`
  (default OFF). The overlay is a second view of the same loopback UI URL: the shell adds
  no HTML, no renderer code, no token, no dataDir, no server start.
- **`src/tray-policy.js`**: `trayMenuTemplate()` now returns **four** frozen items in
  order — `Open APEX` → `show`, `Quit APEX` → `quit`, `autostartMenuItem(false)`,
  `overlayMenuItem(false)`. **This replaces Step 5's three-item rule** (which had already
  replaced Step 3's two-item rule); both checkboxes are OFF in the template, the
  immutability guarantee still holds for all four, and `tests/tray-policy.test.js` asserts
  the four-item shape with both checkboxes OFF.
- **`main.js`**: `toggleOverlay(show)` lives in the `whenReady` scope next to `showWindow`
  and `autostartOn`. Hide → `overlayWin.destroy()` and null (or nothing if there is no
  overlay); show → `overlayWin.show()` if it exists, else a new `BrowserWindow` from
  `overlayWindowOptions()` plus `requiredWebPreferences()` and the preload path. The
  overlay carries the **same two guards as the main window** — `setWindowOpenHandler(() =>
  windowOpenDecision())` and `will-navigate` denied unless `navigationDecision(url)` allows
  it — then `loadURL(uiUrl)`, shown only after the load resolves. A load failure logs
  **one** `console.error` line, destroys the overlay, nulls it, and puts the tray checkbox
  back to OFF; it never calls `app.exit`. The tray's `OVERLAY_ACTION` branch calls
  `toggleOverlay(menuItem.checked)`. On the main window's `closed` event any overlay is
  destroyed and nulled, so `window-all-closed` still quits the app. Hotkey, window size
  rules, autostart logic, and tray click are unchanged; closing the main window still quits.

What it does NOT do: **no overlay at startup** (the template checkbox starts OFF and only
the owner can check it), **no second URL** (same loopback UI URL, same validation), **no
HTML file or renderer code of its own**, no click-through, no cursor capture, no screen
capture, no keyboard forwarding, no position/size override beyond the fixed 420×160, no
server start by the shell, no token, no dataDir read, no new dependency, no change to
`apex_app/**`, `package.json`, `smoke.mjs`, the hotkey, or the window size rules.

Checks, exactly as run (Linux 6.1.158+ x86_64, Node v22.22.3):

- `find apex_desktop -name '*.js' -o -name '*.mjs' | grep -v node_modules` → 18 files
  (16 from Step 5 plus the two new Step 6 files; the brief expected 17 — the real count
  is reported honestly here); `node --check` on each → **all exit 0**.
- `node --test apex_desktop/tests/` → **exit 0, 42/42 pass** (37 from Steps 0–5, 5 new).
- `git diff --check` → **exit 0**.
- `git diff --stat` / `git diff --name-only 3cbaaab..HEAD` → only the seven staged paths.
- `git status --short --branch` at the end → clean.
- `./node_modules/.bin/electron --version` → **exit 1**: `Downloading Electron binary...` /
  `TypeError: fetch failed` (the binary remains unobtainable here).

What stays UNVERIFIED: **the overlay window was never shown** — no Electron process ever
ran here, so `overlayWindowOptions()` was never applied to a real window, the checkbox was
never clicked, and `loadURL` for the overlay never executed; **the Electron binary still
cannot be downloaded in this environment**; **nothing on Windows or macOS was run** (no
frameless/alwaysOnTop behavior, no tray, no hotkey, no autostart on either platform). Also
still UNVERIFIED from earlier steps: the tray was never displayed, the global hotkey was
never registered or pressed, the autostart toggle was never set or tested after login, no
live window has ever been displayed, and the `will-navigate` / `setWindowOpenHandler`
guards have never executed against a live renderer. No overlay run is claimed.

Owner local run steps stay as in Step 2:

```
cd apex_desktop && npm install
node apex_desktop/smoke/smoke.mjs
```

## Step 7 (2026-12-22): the single-instance lock

What it does:

- **`src/instance-policy.js`** (pure, no Electron import): `SECOND_INSTANCE_ACTION =
  'show-main-window'`, `instanceLockDecision(gotLock)` → a frozen
  `{ keepRunning: gotLock === true }` — only a literal `true` keeps the process running
  (`false`, `undefined`, `0`, `1`, `'true'`, `null` all become `keepRunning: false`) — and
  `secondInstanceAction(hasMainWindow)` → a frozen `{ action: hasMainWindow === true ?
  SECOND_INSTANCE_ACTION : 'ignore' }`. This file holds no token, no dataDir, starts no
  server, and the shell runs no daemon.
- **`main.js`**: the lock is taken **before** the URL gate —
  `const lock = instanceLockDecision(app.requestSingleInstanceLock())`. When
  `lock.keepRunning` is false (a second launch), `app.quit()` is the only thing that
  runs: no URL check, no window, no tray, no hotkey, no autostart read, no
  `console.error`, no `app.exit(1)` — the duplicate hands focus to the first instance and
  exits 0. When it is true, the existing path is unchanged: URL gate, `whenReady`, main
  window, tray, hotkey, autostart, overlay, and the three shutdown handlers (which are
  now registered only in the instance that keeps the lock). Inside `whenReady`, after
  `showWindow` exists, `app.on('second-instance', …)` computes
  `hasMainWindow = !win.isDestroyed()`, calls `secondInstanceAction`, and calls the
  existing `showWindow()` (restore if minimized, show, focus) **only** when the action is
  `SECOND_INSTANCE_ACTION`; every other case does nothing. The handler never creates a
  window, never touches the overlay, never re-registers the hotkey, and never re-reads
  autostart, and it cannot throw when the window is already gone.

What it does NOT do: no daemon, no server, no token, no dataDir, **no second window** (the
duplicate process exits instead of opening one), **no IPC payload between instances**
beyond Electron's own `second-instance` event — the handler does not read argv — and
**nothing in `apex_app`** (the daemon keeps its own pid/lock; `apex_app/**` is untouched).
No change to the tray items, hotkey policy, overlay, autostart logic, window size rules,
security-policy use, URL gate, preload, `package.json`, or `smoke.mjs`.

Checks, exactly as run (Linux 6.1.158+ x86_64, Node v22.22.3):

- `find apex_desktop -name '*.js' -o -name '*.mjs' | grep -v node_modules` → 20 files
  (18 from Step 6 plus the two new Step 7 files); `node --check` on each → **all exit 0**.
- `node --test apex_desktop/tests/` → **exit 0, 47/47 pass** (42 from Steps 0–6, 5 new).
- `git diff --check` → **exit 0**.
- `git diff --name-only f313bc0..HEAD` → exactly the five Step 7 paths (ADR, main.js, the
  new policy module, its test, tests/index.js); `git diff --stat` reported in the hand-off.
- `git status --short --branch` at the end → clean.
- `./node_modules/.bin/electron --version` → **exit 1**: `Downloading Electron binary...`
  / `TypeError: fetch failed` (the binary remains unobtainable here).

What stays UNVERIFIED: **the single-instance lock and the second-instance path were never
exercised** — no Electron process ever ran here, so `requestSingleInstanceLock()` never
acquired or refused a lock, the `second-instance` handler never fired, and no duplicate
launch ever exited; **no Electron process ran at all** (the binary still cannot be
downloaded in this environment); **nothing on Windows or macOS was run** — lock behavior
on those platforms is unverified. Also still UNVERIFIED from earlier steps: the overlay
window was never shown, the tray was never displayed, the global hotkey was never
registered or pressed, the autostart toggle was never set or tested after login, no live
window has ever been displayed, and the `will-navigate` / `setWindowOpenHandler` guards
have never executed against a live renderer. No lock run is claimed.

Owner local run steps stay as in Step 2:

```
cd apex_desktop && npm install
node apex_desktop/smoke/smoke.mjs
```

## Step 8 (2026-12-22): the Electron smoke in CI

What it does:

- **`.github/workflows/apex-app-tests.yml`**: one new job appended at the end of the
  `jobs:` map — `desktop-smoke`, display name "Desktop shell smoke (Linux, xvfb)",
  `if: ${{ !cancelled() }}`, `runs-on: ubuntu-latest`, `timeout-minutes: 15`, five steps
  in order: `actions/checkout@v4`; `actions/setup-node@v4` with `node-version: 22`;
  `npm ci` in `apex_desktop/` (**no** `--ignore-scripts`, so Electron's postinstall can
  download its binary); `npm test` in `apex_desktop/` (the same 47 pure-Node tests, run
  here too); and `xvfb-run -a node apex_desktop/smoke/smoke.mjs` from the repo root — no
  env changes, no extra Electron flags, no `--no-sandbox`. Each step runs only if the
  previous one succeeded (the default). No existing job, trigger, permission,
  concurrency group, or matrix was changed.
- Why: the environment Steps 1–7 were written in cannot download the Electron binary
  (its postinstall `fetch` fails), so the shell had never actually run. A GitHub runner
  can download it and provides xvfb, which is the one thing the smoke needs to open a
  window. The job carries a comment stating it must not be weakened to pass.
- **Unchanged**: `apex_desktop/smoke/smoke.mjs`, `main.js`, everything under
  `apex_desktop/src/**`, `apex_desktop/package.json`, `package-lock.json`, and
  `apex_app/**` — this step adds no JavaScript at all.

Checks, exactly as run (Linux 6.1.158+ x86_64, Node v22.22.3):

- `find apex_desktop -name '*.js' -o -name '*.mjs' | grep -v node_modules` → 20 files;
  `node --check` on each → **all exit 0** (this step adds no JS).
- `node --test apex_desktop/tests/` → **exit 0, 47/47 pass**.
- `git diff --check` → **exit 0**.
- `git diff --name-only 7a63971..HEAD` → exactly the two Step 8 paths (this file and the
  workflow); `git diff --stat` reported in the hand-off.
- `git status --short --branch` at the end → clean.
- The workflow file parses as YAML (checked locally before commit).

CI result: this ADR section ships inside the very commit whose CI run it would describe —
the workflow and the ADR are staged together in the one Step 8 commit, and the run starts
only when that commit is pushed — so the outcome of that run (pass, or the exact failing
step and log tail) is recorded in the PR hand-off for the run itself rather than here.
The job's own steps print the smoke's `[smoke]` lines and `SMOKE OK` on success.

What stays UNVERIFIED regardless of the job's result: nothing on Windows or macOS; the
live tray, hotkey, autostart, overlay, and single-instance lock behavior — the smoke only
proves the shell starts, serves the page, and stays open ~5 seconds; it does not click the
tray or press the hotkey, never opens the overlay, never toggles autostart, and never
launches a second instance. A passing job proves only what the smoke prints.

## Step 9 (2026-12-22): show the smoke output in CI annotations

What changed: in the `desktop-smoke` job only. The last step keeps its name ("Desktop
shell smoke under xvfb") and now runs
`bash -o pipefail -c 'xvfb-run -a node apex_desktop/smoke/smoke.mjs 2>&1 | tee smoke-output.txt'`
— the smoke's stdout and stderr are teed to `smoke-output.txt`, and `pipefail` keeps the
step's exit code exactly the smoke's own exit code. One step is added after it: "Show
smoke output on failure", `if: failure()`, which reads `smoke-output.txt` (tail capped
at 4000 chars, with `%`, CR and LF percent-encoded) and prints it as a single
`::error title=smoke-output::` annotation — or an explicit "smoke-output.txt was missing
or empty" annotation if the file is not there. No other job, trigger, matrix, permission,
concurrency setting, step, timeout, `if:`, or job name was touched; the checkout,
setup-node, `npm ci`, and `npm test` steps are unchanged.

Why: the Step 8 run (51088557259) failed in "Desktop shell smoke under xvfb", but a
job's full log is only readable with GitHub admin/sign-in rights, so the failure text
could not be read publicly. Job annotations are readable without login (the bare
"Process completed with exit code 1." annotation was), so surfacing the smoke output as
an annotation makes the failure text public.

Unchanged: the smoke's behavior and its exit code — `smoke.mjs`, `main.js`,
`apex_desktop/src/**`, all tests, `package.json`, `package-lock.json`, and `apex_app/**`
are untouched; no `--no-sandbox`, no new Electron flags, no env changes, no skipped
step. Run **51088557259 is not changed and not rerun** — this step only affects future
runs of the job.

Checks, exactly as run (Linux 6.1.158+ x86_64, Node v22.22.3):

- `find apex_desktop -name '*.js' -o -name '*.mjs' | grep -v node_modules` → 20 files;
  `node --check` on each → **all exit 0** (no JS changes in this step).
- `node --test apex_desktop/tests/` → **exit 0, 47/47 pass**.
- `npx --yes js-yaml .github/workflows/apex-app-tests.yml` → **exit 0**; jobs =
  flake-hunt, flake-summary, windows-native, test, desktop-smoke; the smoke step's
  `run:` and the new step verified verbatim against this section's text.
- `git diff --check` → **exit 0**.
- `git diff --name-only 5f2acc9..HEAD` → exactly the two Step 9 paths (this file and the
  workflow); `git diff --stat` reported in the hand-off.
- `git status --short --branch` at the end → clean.

What stays UNVERIFIED: the annotation mechanism itself has not yet been observed firing
in a real failed run at the time this section was written (it is exercised by the next
CI run of this commit, reported in the hand-off); the smoke failure of run 51088557259
remains unexplained here (its log was not readable and is not rerun); nothing on Windows
or macOS; the live tray, hotkey, autostart, overlay, and single-instance lock behavior —
even a passing smoke only proves the shell starts, serves the page, and stays open ~5
seconds. No run, log line, or exit code is claimed that did not happen.

## Step 10 (2026-12-22): configure the Electron SUID sandbox helper in CI

What changed: one new step in the `desktop-smoke` job only, directly after "Install
Electron (apex_desktop devDependency)" and before "Desktop unit tests" — "Install
Electron binary and configure the SUID sandbox helper", `working-directory: apex_desktop`:

```
node node_modules/electron/install.js
sudo chown root:root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
stat -c '%U:%G %a %n' node_modules/electron/dist/chrome-sandbox
```

Why: the Step 9 run (51096183186) made the cause public in its `smoke-output`
annotation — Electron aborted at launch with
`FATAL:sandbox/linux/suid/client/setuid_sandbox_host.cc:172 The SUID sandbox helper
binary was found, but is not configured correctly … owned by root and has mode 4755`.
The checked-out `chrome-sandbox` is owned by the runner user, so Electron refuses to
run. Also, **electron@45.8.2 has no postinstall script** (its `scripts` map is empty,
verified in `node_modules/electron/package.json`), so `npm ci` does not download the
binary — it is fetched lazily at first launch (the "Downloading Electron binary..."
line in the same annotation). The new step therefore downloads the binary
deliberately first (`node node_modules/electron/install.js`), then gives the helper the
owner and mode Electron requires (`sudo chown root:root`, `sudo chmod 4755`), and prints
`stat -c '%U:%G %a %n' …` so the configured owner and mode are visible in the step log.

The sandbox stays enabled: no `--no-sandbox`, no Electron flags, no env changes, no
disabled security. `apex_desktop/smoke/smoke.mjs`, `main.js`, `apex_desktop/src/**`,
`package.json`, `package-lock.json`, `apex_app/**`, and all tests are unchanged; the
smoke step (`bash -o pipefail -c '… | tee smoke-output.txt'`), the "Show smoke output
on failure" annotation step, job name, `if:`, `runs-on`, `timeout-minutes`, and every
other job, trigger, matrix, permission, and concurrency group are untouched. Run
**51096183186 is not rerun** in this step.

Checks, exactly as run (Linux 6.1.158+ x86_64, Node v22.22.3):

- `npx --yes js-yaml .github/workflows/apex-app-tests.yml` → **exit 0**; desktop-smoke
  step order printed and the new step verified verbatim.
- `node --check` on the 20 files under `apex_desktop` (excluding `node_modules`) →
  **all exit 0** (no JS changes).
- `node --test apex_desktop/tests/` → **exit 0, 47/47 pass**.
- `git diff --check` → **exit 0**.
- `git diff --name-only 871f47a..HEAD` → exactly the two Step 10 paths;
  `git diff --stat` reported in the hand-off.
- `git status --short --branch` at the end → clean.

The result of the CI run for this commit is recorded in the hand-off (this section
ships inside the commit whose run it would describe, so it cannot contain that run's
outcome). What stays UNVERIFIED regardless: nothing on Windows or macOS; the live tray,
hotkey, autostart, overlay, and single-instance lock behavior — even a passing smoke
only proves the shell starts, serves the page, and stays open ~5 seconds, and this step
claims no such pass in advance.

## Step 11 (2026-12-22): show the smoke output on success too

What this adds: one step in the `desktop-smoke` job, directly after "Show smoke output
on failure" — **"Show smoke output on success"**, `if: success()`, with the same body as
the failure step except it prints `::notice title=smoke-output::` instead of `::error`
(same 4000-char tail cap, same `%`/CR/LF percent-encoding, same "smoke-output.txt was
missing or empty" fallback). The job now has eight steps in order — check out, set up
Node 22, `npm ci`, the SUID-sandbox-helper step, `npm test`, the pipefail smoke step,
the failure annotation (`if: failure()`, untouched), and this success notice last. No
other step, job, trigger, matrix, permission, or comment in the workflow changed
(workflow diff: **+14/−0**, zero removed lines — the failure step is byte-identical).

Why: the Step 10 run proved the smoke passes, but its own output (`[smoke] …` lines and
the literal `SMOKE OK`) lives only in the job log, which needs admin/sign-in access to
read. Job annotations are public without login (Step 9's failure text was read that
way), so this step makes the passing smoke output — including `SMOKE OK` — publicly
readable.

Recorded data from Step 10 (run 51101214569):

- Job **Desktop shell smoke (Linux, xvfb)** (id **157796575230**): **success** — the
  "Install Electron binary and configure the SUID sandbox helper" step, "Desktop unit
  tests", and "Desktop shell smoke under xvfb" all passed; the failure-only "Show smoke
  output on failure" step was **skipped** (`if: failure()`).
- The **Node.js test suite** job failed in the same run at **T-38**
  (`tests/e2e/t38-values-workspace-trace.spec.mjs:121`, `toContainText('exit 0')`
  timeout after the locator poll; **1 failed / 88 passed**). The Step 10 diff touched
  only the `desktop-smoke` job and this ADR, so this failure is not from the desktop
  shell. It was **not rerun**.

What stays unchanged: `apex_desktop/smoke/smoke.mjs`, `main.js`,
`apex_desktop/src/**`, `package.json`, `package-lock.json`, `apex_app/**`, all tests,
and every other job; **no `--no-sandbox`, no new Electron flags, no env changes** —
nothing that runs Electron changes, and the sandbox stays enabled.

Checks, exactly as run (exit codes and counts):

- `npx --yes js-yaml .github/workflows/apex-app-tests.yml` → **exit 0**; desktop-smoke
  printed with **8** step names in order, the new step **last** with
  `if: success()` and the `::notice title=smoke-output::` body; workflow diff
  **+14/−0**.
- `node --check` on all **20** files under `apex_desktop` (excluding `node_modules`) →
  **all exit 0**.
- `node --test apex_desktop/tests/` → **exit 0, 47/47 pass**.
- `git diff --check` → **exit 0**.
- `git diff --name-only a2182ce..HEAD` → exactly the two Step 11 paths;
  `git diff --stat` reported in the hand-off.
- `git status --short --branch` at the end → clean.

The notice's existence is **not claimed here**: this section ships in the commit whose
run would produce it, so whether `::notice title=smoke-output::` appears and contains
`SMOKE OK` is recorded in the hand-off for that run.

What stays UNVERIFIED: whether the new notice step actually fires and what it contains
(observed only in the run reported in the hand-off); nothing on Windows or macOS; the
live tray, hotkey, autostart, overlay, and single-instance lock — even a passing smoke
only proves the shell starts, serves the page, and stays open ~5 seconds; no local
Electron run in this sandbox (the binary remains unobtainable here). No run, log line,
or exit code is claimed that did not happen.

## Step 12 (2026-12-22): verify the single-instance lock in the real Electron runtime

Recorded data from Step 11 (run **51107612326**): **9/9 jobs success**; the job
**Desktop shell smoke (Linux, xvfb)** (id **157819106778**) was **success** — its
public `smoke-output` notice carried the whole smoke log and **ended with `SMOKE OK`**.
Steps 10–11 therefore stand as: the shell starts in CI, serves the page, keeps one
window open ~5 s, exits cleanly, and its output is publicly readable.

What this step adds:

- **`apex_desktop/smoke/instance-smoke.mjs`** (new, Node built-ins only, no new
  dependency, same launch pattern as `smoke.mjs`, 120 s watchdog): makes a temp data
  dir, starts `apex_app/bin/apex-serve.js` with the same env contract, requires the
  `Open: http://127.0.0.1:…` line, fetches the page once (303 exchange → 200), then
  launches the **first** shell and requires it still runs after 2 s (prints its pid),
  launches a **second** shell with the same cwd and env and requires it to exit with
  **code 0 and signal null within 10 s** (prints the code), waits 1 s and requires the
  **first shell still running** (the second must not replace or kill it), then SIGTERMs
  the first shell and the server and removes the temp dir. Prints `[instance] …` lines
  and **`INSTANCE SMOKE OK`** only when every step passes; any failure prints
  `[instance] FAIL: <reason>` plus the child output tail, cleans up both shells and the
  server, and exits 1.
- **`.github/workflows/apex-app-tests.yml`**: one new step in `desktop-smoke`, directly
  after "Desktop shell smoke under xvfb" and before "Show smoke output on failure" —
  `Instance smoke under xvfb`, running
  `bash -o pipefail -c 'xvfb-run -a node apex_desktop/smoke/instance-smoke.mjs 2>&1 | tee -a smoke-output.txt'`
  (`tee -a` appends, so the existing failure and success annotation steps show both
  logs). The failure step, the success step, the smoke step, and every other job are
  untouched (workflow diff: **+2/−0**).

Why: Steps 10–11 proved the shell runs; the single-instance lock (Step 7) had never
been exercised in a real Electron runtime. This proves, in CI, that a second launch
exits 0, no second window appears, and the first instance survives.

What stays unchanged: `main.js`, `smoke.mjs`, `apex_desktop/src/**`,
`package.json`, `package-lock.json`, `apex_app/**`, all tests; the sandbox stays
enabled — no `--no-sandbox`, no new Electron flags, no env changes; no other job,
trigger, matrix, permission, or concurrency group changed.

Checks, exactly as run (exit codes and counts):

- `npx --yes js-yaml .github/workflows/apex-app-tests.yml` → **exit 0**;
  `desktop-smoke` has **9 steps** in order: 1 Check out repository · 2 Set up Node.js
  22 · 3 Install Electron (npm ci) · 4 Install Electron binary and configure the SUID
  sandbox helper · 5 Desktop unit tests · 6 Desktop shell smoke under xvfb ·
  **7 Instance smoke under xvfb (new)** · 8 Show smoke output on failure
  (`if: failure()`) · 9 Show smoke output on success (`if: success()`); workflow diff
  **+2/−0**.
- `node --check` on all **21** files under `apex_desktop` (the 20 old ones plus the new
  `.mjs`, excluding `node_modules`) → **all exit 0**.
- `node --test apex_desktop/tests/` → **exit 0, 47/47 pass**.
- `git diff --check` → **exit 0**.
- `git diff --name-only 3138f24..HEAD` → exactly the three Step 12 paths;
  `git diff --stat` reported in the hand-off.
- `git status --short --branch` at the end → clean.

The result of the run for this commit is **not claimed here** — it goes in the
hand-off (this section ships inside the commit whose run would produce it).

What stays UNVERIFIED: the tray was never displayed; the global hotkey was never
registered or pressed; autostart was never toggled or tested after login; the overlay
was never shown; window visuals were never inspected (the smoke asserts liveness and
HTTP only); nothing was run on **Windows or macOS** — these need the owner's desktop.
No run, log line, or exit code is claimed that did not happen.

## Revisit triggers

1. The first main-process file lands: wire `requiredWebPreferences()`, `navigationDecision()` and
   `windowOpenDecision()` and re-verify against a real window before claiming anything above.
2. Part 9.2 of the master document changes or is revised.
3. Any proposal to let the shell read `dataDir`, hold a renderer-readable token, or navigate off
   the loopback origin — refused here; reopening it requires a new ADR against the ECP, not
   around it.
