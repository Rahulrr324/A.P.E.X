// Entry point for `node --test apex_desktop/tests/`.
//
// On Node 22 a bare directory argument to `--test` is resolved as a module entry, not scanned
// for test files (it throws MODULE_NOT_FOUND without this file). Importing the suites here makes
// the directory load as one test entry while each suite keeps its own file.
import './window-config.test.js';
import './electron-binary.test.js';
import './security-policy.test.js';
import './ui-url.test.js';
import './tray-policy.test.js';
import './hotkey-policy.test.js';
import './autostart-policy.test.js';
import './overlay-policy.test.js';
import './instance-policy.test.js';
