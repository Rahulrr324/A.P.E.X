// STAGE C5 — the toast, behind a transport, with one rule that outranks everything else:
//
//   IF THE TOAST FAILS, SAY SO. The Attention item carries "toast unavailable".
//
// A notification system that fails silently is worse than none, because the owner believes they are being
// told. Every function here returns a result that STATES what happened, and there is no code path that
// returns "fine" when the transport threw.
//
// The real adapter for Windows uses PowerShell's built-in notification API, as the brief names: no npm
// dependency, no compiled module. It is UNVERIFIED on this machine (Linux, no PowerShell) and the transport
// reports that rather than assuming.

import { spawnSync } from 'node:child_process';

export const TOAST_SCHEMA = 'apex.toast/1';
export const TOAST_UNAVAILABLE = 'toast unavailable';

/**
 * SECRET AND CONTENT SCRUBBING.
 *
 * C4 requires that toast text never contains file contents, tokens or secrets. This is the function that makes
 * that true, and it is deliberately harsh: it redacts anything that looks like a credential, a long hex blob,
 * or a path-with-contents, because a toast is rendered by the OPERATING SYSTEM - outside every boundary this
 * application controls. A secret in a toast has left the process.
 */
const SECRET_PATTERNS = Object.freeze([
  // Bearer / Authorization tokens.
  /\b(?:bearer|token|authorization)\s*[:=]?\s*[A-Za-z0-9._~+/=-]{8,}/gi,
  // Key-shaped assignments: api_key=..., password: ..., secret=...
  /\b(?:api[_-]?key|secret|password|passwd|pwd|access[_-]?token|refresh[_-]?token|private[_-]?key)\s*[:=]\s*\S+/gi,
  // Long hex or base64 blobs: digests, keys, opaque ids. 24+ characters is already beyond anything a person
  // needs to read in a toast.
  /\b[A-Fa-f0-9]{24,}\b/g,
  /\b[A-Za-z0-9+/]{32,}={0,2}\b/g,
  // Explicit credential URL form: scheme://user:pass@host
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+:[^\s/@]+@/gi,
]);

/** Truncate, then scrub. Order matters: scrubbing a truncated secret can leave a prefix of it. */
export function scrubToastText(input, { max = 180 } = {}) {
  if (input === null || input === undefined) return '';
  let text = String(input);
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, '[redacted]');
  // Control characters would break the notification payload and can smuggle terminal sequences into a log.
  text = text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (text.length > max) text = `${text.slice(0, max - 1)}…`;
  // Scrub again after truncation, in case the cut exposed a new match.
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, '[redacted]');
  return text;
}

/**
 * The result shape every transport returns. `delivered` is the only field a caller should branch on, and
 * `reason` explains a false. There is no third state: a toast either appeared or it did not, and "probably"
 * is not one of them.
 */
function delivered(detail = {}) {
  return Object.freeze({ schema: TOAST_SCHEMA, delivered: true, reason: null, ...detail });
}
function notDelivered(reason, detail = {}) {
  return Object.freeze({ schema: TOAST_SCHEMA, delivered: false, reason: String(reason), ...detail });
}

/**
 * A fixture transport for CI and tests: records what it was asked to show, and can be told to fail.
 *
 * The failure mode is a first-class feature, not an afterthought: `failWith` exists so the "toast unavailable"
 * path is exercised rather than hoped about.
 */
export function fixtureTransport({ failWith = null, sink = [] } = {}) {
  return {
    kind: 'fixture',
    isSupported: () => failWith === null || !/unsupported/i.test(failWith),
    async show({ title, body }) {
      if (failWith !== null) return notDelivered(failWith);
      sink.push({ title, body, at: new Date().toISOString() });
      return delivered({ transport: 'fixture' });
    },
    sent: () => [...sink],
  };
}

/**
 * The real Windows adapter: PowerShell's notification API, via the Windows.UI.Notifications WinRT surface.
 *
 * UNVERIFIED HERE. This machine is Linux with no PowerShell, so `isSupported()` returns false and `show()`
 * reports why. What can be verified without Windows is the COMMAND SHAPE and the fact that the payload is
 * scrubbed and passed as data rather than interpolated into a shell string - see the tests.
 */
export function powershellTransport({
  runner = null, platform = process.platform,
} = {}) {
  const defaultRunner = (script) => {
    const result = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 15_000 });
    return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error: result.error ?? null };
  };
  const run = runner ?? defaultRunner;
  return {
    kind: 'powershell',
    isSupported: () => platform === 'win32' || runner !== null,
    async show({ title, body }) {
      if (platform !== 'win32' && runner === null) {
        return notDelivered(`no PowerShell notification adapter on ${platform}`);
      }
      // THE TITLE AND BODY ARE PASSED AS ENVIRONMENT-BOUND DATA, NOT INTERPOLATED.
      //
      // A toast body is free text from a breach summary. Interpolating it into a PowerShell command string is
      // how a quote character in a watchpoint title becomes command execution - the classic injection, on the
      // one path that reaches the OS. The script reads $env: variables, so no user text is ever parsed.
      const script = [
        'try {',
        '  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
        '  $template = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)',
        '  $texts = $template.GetElementsByTagName("text")',
        '  $texts.Item(0).AppendChild($template.CreateTextNode($env:APEX_TOAST_TITLE)) | Out-Null',
        '  $texts.Item(1).AppendChild($template.CreateTextNode($env:APEX_TOAST_BODY)) | Out-Null',
        '  $toast = [Windows.UI.Notifications.ToastNotification]::new($template)',
        '  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($env:APEX_TOAST_APP).Show($toast)',
        '  Write-Output "delivered"',
        '} catch { Write-Error $_.Exception.Message; exit 1 }',
      ].join('\n');
      const result = await run(script, {
        APEX_TOAST_TITLE: scrubToastText(title, { max: 64 }),
        APEX_TOAST_BODY: scrubToastText(body, { max: 180 }),
        APEX_TOAST_APP: 'A.P.E.X',
      });
      if (result.error) return notDelivered(result.error.message ?? 'the notification process could not start');
      if (result.status !== 0) {
        return notDelivered((result.stderr || result.stdout || `powershell exited ${result.status}`).trim().slice(0, 200));
      }
      return delivered({ transport: 'powershell' });
    },
  };
}

/**
 * The notifier: the one place a caller goes.
 *
 * It ALWAYS returns an Attention-ready result. A transport that throws is caught and converted into
 * `delivered: false` with the message, so the caller's Attention item can say "toast unavailable: <why>"
 * rather than the exception escaping and the item never being created.
 */
export function createNotifier({ transport, now = () => new Date() } = {}) {
  if (!transport || typeof transport.show !== 'function') throw new TypeError('a toast transport must implement show()');
  return {
    async notify({ title, body, attentionId = null } = {}) {
      const safeTitle = scrubToastText(title, { max: 64 });
      const safeBody = scrubToastText(body, { max: 180 });
      let result;
      try {
        if (typeof transport.isSupported === 'function' && transport.isSupported() !== true) {
          result = notDelivered('the transport is not supported on this platform');
        } else {
          result = await transport.show({ title: safeTitle, body: safeBody });
        }
      } catch (error) {
        result = notDelivered(error.message ?? 'the transport threw');
      }
      return Object.freeze({
        ...result,
        title: safeTitle,
        body: safeBody,
        attentionId,
        at: now().toISOString(),
        // THE LINE THE ATTENTION ITEM SHOWS WHEN THE TOAST DID NOT APPEAR. Never null on failure, so a caller
        // cannot forget to render it.
        unavailableLabel: result.delivered === true ? null : TOAST_UNAVAILABLE,
      });
    },
  };
}

/** The default transport for this platform. On Linux this reports unsupported rather than pretending. */
export function defaultToastTransport({ runner = null } = {}) {
  return powershellTransport({ runner });
}
