// Security policy for the apex_desktop BrowserWindow. Pure Node, no Electron import, so
// `node --test` can run this module without the runtime; the main process (not built yet)
// is the code that will apply these decisions.
//
// The policy encodes two rules from ADR_DESKTOP_SHELL.md:
//   1. the renderer loads only the loopback UI URL that apex_app serves, and
//   2. the renderer never gets a new window (no popups, no second authority surface).

// The loopback hosts, mirroring LOOPBACK_HOSTS in apex_app/src/ui/server.js: the UI server
// refuses any Host header outside this set, so the shell must not navigate to anything else
// either. `localhost` is deliberately absent — apex_app does not answer to it, and a policy
// that allows a name the server rejects is a policy with two truths.
export const LOOPBACK_HOSTS = Object.freeze(['127.0.0.1', '::1']);

// The required webPreferences for every BrowserWindow this package creates.
// contextIsolation keeps the preload bridge out of the page's reach; nodeIntegration off
// keeps Node out of the page; sandbox keeps the renderer process in the OS sandbox.
export function requiredWebPreferences() {
  return Object.freeze({
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  });
}

// True only for an `http://` URL on a loopback host, with no embedded credentials.
// The apex_app UI is plain HTTP on 127.0.0.1 or ::1 with a kernel-chosen port, so the port
// is free to vary while scheme and host are pinned. Anything else — https, localhost, file,
// javascript, data, a remote host, a look-alike hostname — is not the loopback UI URL.
export function isLoopbackUrl(value) {
  if (typeof value !== 'string' || value === '') return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:') return false;
  if (url.username !== '' || url.password !== '') return false;
  // WHATWG URL keeps the brackets on an IPv6 hostname (`[::1]`); strip them before compare.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return LOOPBACK_HOSTS.includes(host);
}

// A navigation decision for `will-navigate`-style checks: allow exactly the loopback UI URL,
// deny everything else.
export function navigationDecision(targetUrl) {
  return Object.freeze(isLoopbackUrl(targetUrl) ? { action: 'allow' } : { action: 'deny' });
}

// The decision for `setWindowOpenHandler`: deny every new window, for every URL. The shell
// has no popup surface; the renderer talks to one loopback page and nothing else.
export function windowOpenDecision() {
  return Object.freeze({ action: 'deny' });
}
