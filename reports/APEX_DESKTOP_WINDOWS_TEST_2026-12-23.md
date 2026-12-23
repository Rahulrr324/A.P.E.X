# APEX desktop shell: Windows test and UI feedback

Tested on 2026-12-23 at `3be59eca8236ffb1da3371d08ba477b0150f8a7c` on Windows, with Node.js 26.12.1 and npm 11.20.0. The working tree was clean and `main` was up to date with `origin/main`. Compared with `7cbfab67bf1f1820b2789e0aa70f45a2e209e77a`, the only changed path was `updated_APEX_Master_Project_Document.pdf`.

## UI and UX assessment

The owner described the UI and UX as the worst they had seen. The observed deck supports a direct concern: it is difficult to read and visually crowded. Very small, stylized text, dense status badges, bright cyan and gold accents, and numerous boxed panels compete for attention. The main visual takes substantial space while the useful text is compressed into small areas. Several panels show prominent light scrollbars against the dark interface, and the startup/status card covers part of the lower content. The hierarchy does not make it easy to find the next useful action or understand the application's state at a glance.

These are observations from one Windows session, not a formal usability study. No UI or application code was changed as part of this test.

- [Initial deck screenshot](evidence/apex-desktop-windows-2026-12-23/apex-window.png)
- [Restored window screenshot](evidence/apex-desktop-windows-2026-12-23/apex-hotkey.png)

## Results

| Check | Result | Evidence and limits |
| --- | --- | --- |
| `npm install` | PASS on retry | First attempt exited 1 because the sandbox could not resolve `registry.npmjs.org`. A network-enabled retry exited 0, adding 13 packages and auditing 14. Electron is the sole direct dependency; its runtime download is lazy. |
| `node apex_desktop/smoke/smoke.mjs` | FAIL, exit 1 | Electron did not start. The launcher treated the space in `C:\Users\Rahul R R\...` as an argument boundary: `'C:\Users\Rahul' is not recognized as an internal or external command, operable program or batch file.` |
| `node apex_desktop/smoke/instance-smoke.mjs` | FAIL, exit 1 | The server returned HTTP 200, but the first shell failed during startup with the same path parsing error. |
| Manual server and shell | PASS, with installation retry | The isolated server printed a loopback URL and the deck opened. Electron's first runtime download failed with `ECONNRESET`; the official 45.8.2 archive was downloaded separately and installed with Electron's installer and its checksum validation. |
| Window | FAIL for the requested visual check | The screenshot measured 1536 x 864 on this display; no independent logical window-size measurement was recorded. Panel scrollbars were visible. A page-level scrollbar was not separately verified. |
| Tray and menu | NOT TESTED | The desktop-control interface did not expose the notification area. The icon, tooltip, and menu were not observed. |
| Hotkey | PASS | After minimizing APEX and bringing Chrome forward, Ctrl+Shift+Space brought the same APEX window ID `6097154` to the front; one APEX window was listed. |
| Autostart | NOT TESTED | The checkbox could not be accessed. No matching APEX or Electron desktop entry was found in the current user's Windows Run key, but toggling and login behavior were not tested. |
| Overlay | NOT TESTED | The tray checkbox could not be accessed. |
| Second launch | PARTIAL | The second `npx electron .` command exited 0 and the original APEX window was first in the window list afterward. A transient second window during launch was not ruled out. Electron also logged `Unable to move the cache: Access is denied. (0x5)`. |
| Quit via tray | NOT TESTED | The tray menu could not be accessed. |
| Cleanup | PASS | The test shell and server were stopped, no matching Electron or APEX server/desktop Node processes remained, and the isolated temporary data directory was removed. Tray-quit behavior remains unverified. |

The smoke output contained temporary access-token URLs; those tokens are omitted from this report. Complete output was provided in the test handoff and saved locally. No screenshot of the smoke error was captured.
