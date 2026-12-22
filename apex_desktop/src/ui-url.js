// Where the loopback UI URL comes from: the `--url` command-line argument or the
// APEX_UI_URL environment variable. Pure Node, no Electron import, so `node --test`
// runs this without the runtime.
//
// This module parses and reports; it does not judge the URL. The loopback gate is
// isLoopbackUrl() from security-policy.js, applied by the main process (main.js) before
// any window exists. A non-loopback value therefore parses fine here and is refused there.

// Returns { ok: true, url, source } or { ok: false, error }.
//
// The `--url` argument wins over APEX_UI_URL: an explicit argument is a decision, the
// environment is a default. If --url appears more than once, the first occurrence wins.
// Both `--url=<value>` and `--url <value>` are accepted; a `--url` whose value is missing
// or empty is an error, not a silent fall-through to the environment.
export function resolveUiUrl(argv = [], env = {}) {
  const flag = readUrlFlag(argv);
  if (flag.present) {
    if (flag.value === null || flag.value === '') {
      return {
        ok: false,
        error: 'the --url argument needs a value, e.g. --url=http://127.0.0.1:41234/',
      };
    }
    return { ok: true, url: flag.value, source: '--url' };
  }
  const fromEnv = env.APEX_UI_URL;
  if (fromEnv === undefined || fromEnv === null || fromEnv === '') {
    return {
      ok: false,
      error: 'no UI URL: pass --url=http://127.0.0.1:<port>/ or set APEX_UI_URL',
    };
  }
  return { ok: true, url: String(fromEnv), source: 'APEX_UI_URL' };
}

// Scan the whole argv: in development Electron's argv carries the app path, in a packaged
// build it does not, and neither position is where the flag lives. Scanning every token
// makes the parser independent of that difference.
function readUrlFlag(argv) {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (typeof token !== 'string') continue;
    if (token === '--url') {
      const next = argv[i + 1];
      // A URL never starts with `--`; treat the next flag as "no value given".
      if (next === undefined || next.startsWith('--')) return { present: true, value: null };
      return { present: true, value: next };
    }
    if (token.startsWith('--url=')) {
      return { present: true, value: token.slice('--url='.length) };
    }
  }
  return { present: false };
}
