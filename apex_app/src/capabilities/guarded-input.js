// PRIORITY 2 — Guarded type-into-app capability (Windows SendInput adapter).
//
// Integrates with APEX's capability/approval model (`type-into-app`):
//   - Owner explicitly arms a named allowlisted application for a bounded time window.
//   - Authorization is bound to exact app/window identity and expires reliably.
//   - Every arm, use, expiry, denial, and kill-switch event is audited — NEVER logging the typed text.
//   - Kill switch immediately stops further input and invalidates any active arm.
//   - Fails closed if focus/target identity cannot be verified, or if the target is a password field,
//     UAC prompt, or secure desktop, or if password-field detection cannot be trusted.

import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

export const GUARDED_INPUT_SCHEMA = 'apex.guarded-input/1';
export const CAPABILITY_ID = 'type-into-app';
export const DEFAULT_ALLOWLIST = Object.freeze(['notepad.exe']);
export const MIN_TTL_MS = 1_000;
export const MAX_TTL_MS = 300_000;
export const DEFAULT_TTL_MS = 60_000;

function normalizeApp(name) {
  if (typeof name !== 'string') return '';
  const trimmed = name.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.endsWith('.exe') ? trimmed : `${trimmed}.exe`;
}

/**
 * Default Windows surface probe using PowerShell + Win32 + UI Automation.
 * Checks secure desktop, UAC (consent.exe), foreground process/PID, and UIA IsPassword.
 * Fails closed on non-Windows or if the probe cannot be trusted.
 */
export function defaultWindowsSurfaceProbe({ platform = process.platform } = {}) {
  if (platform !== 'win32') {
    return {
      trusted: false,
      passwordDetectionTrusted: false,
      isSecureDesktop: false,
      isUacPrompt: false,
      isPasswordField: false,
      focusedApp: null,
      focusedPid: null,
      reason: `surface probe unavailable on ${platform}`,
    };
  }
  const script = `
Add-Type -AssemblyName UIAutomationClient
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ApexWin32Probe {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool CloseDesktop(IntPtr hDesktop);
}
"@
$desk = [ApexWin32Probe]::OpenInputDesktop(0, $false, 0x0001)
if ($desk -eq [IntPtr]::Zero) {
  @{ trusted = $true; passwordDetectionTrusted = $true; isSecureDesktop = $true; isUacPrompt = $false; isPasswordField = $false; focusedApp = $null; focusedPid = $null; reason = "OpenInputDesktop failed (secure desktop or non-interactive session)" } | ConvertTo-Json -Compress
  exit 0
}
[void][ApexWin32Probe]::CloseDesktop($desk)
$hwnd = [ApexWin32Probe]::GetForegroundWindow()
if ($hwnd -eq [IntPtr]::Zero) {
  @{ trusted = $false; passwordDetectionTrusted = $false; isSecureDesktop = $false; isUacPrompt = $false; isPasswordField = $false; focusedApp = $null; focusedPid = $null; reason = "no foreground window" } | ConvertTo-Json -Compress
  exit 0
}
[uint32]$pid = 0
[void][ApexWin32Probe]::GetWindowThreadProcessId($hwnd, [ref]$pid)
$proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
$appName = if ($proc) { "$($proc.ProcessName).exe".ToLower() } else { $null }
$windowId = $hwnd.ToInt64().ToString()
$isUac = ($appName -eq "consent.exe")
$isPwd = $false
$pwdTrusted = $false
try {
  $el = [System.Windows.Automation.AutomationElement]::FocusedElement
  if ($el -ne $null) {
    $isPwd = [bool]$el.Current.IsPassword
    $pwdTrusted = $true
  }
} catch {
  $pwdTrusted = $false
}
@{ trusted = $true; passwordDetectionTrusted = $pwdTrusted; isSecureDesktop = $false; isUacPrompt = $isUac; isPasswordField = $isPwd; focusedApp = $appName; focusedPid = [int]$pid; windowId = $windowId; reason = "ok" } | ConvertTo-Json -Compress
`;
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (res.status !== 0 || !res.stdout) {
    return {
      trusted: false,
      passwordDetectionTrusted: false,
      isSecureDesktop: false,
      isUacPrompt: false,
      isPasswordField: false,
      focusedApp: null,
      focusedPid: null,
      reason: `probe failed (exit ${res.status ?? 'unknown'})`,
    };
  }
  try {
    return JSON.parse(res.stdout.trim());
  } catch {
    return {
      trusted: false,
      passwordDetectionTrusted: false,
      isSecureDesktop: false,
      isUacPrompt: false,
      isPasswordField: false,
      focusedApp: null,
      focusedPid: null,
      reason: 'probe returned unparseable output',
    };
  }
}

/**
 * Default Windows SendInput transport using Win32 SendInput (KEYEVENTF_UNICODE).
 * Never runs on non-Windows.
 */
export function defaultWindowsSendInput({ text, platform = process.platform } = {}) {
  if (platform !== 'win32') {
    return { ok: false, reason: `SendInput unsupported on ${platform}` };
  }
  const b64 = Buffer.from(String(text ?? ''), 'utf8').toString('base64');
  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ApexSendInput {
  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT { public uint type; public InputUnion u; }
  [StructLayout(LayoutKind.Explicit)]
  public struct InputUnion { [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [DllImport("user32.dll", SetLastError=true)]
  public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  public static uint TypeUnicode(string s) {
    var list = new System.Collections.Generic.List<INPUT>();
    foreach (char c in s) {
      var down = new INPUT { type = 1, u = new InputUnion { ki = new KEYBDINPUT { wVk = 0, wScan = (ushort)c, dwFlags = 0x0004 } } };
      var up   = new INPUT { type = 1, u = new InputUnion { ki = new KEYBDINPUT { wVk = 0, wScan = (ushort)c, dwFlags = 0x0004 | 0x0002 } } };
      list.Add(down); list.Add(up);
    }
    if (list.Count == 0) return 0;
    return SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
  }
}
"@
$str = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String("${b64}"))
$sent = [ApexSendInput]::TypeUnicode($str)
@{ ok = ($sent -eq ($str.Length * 2)); eventsSent = [int]$sent; expectedEvents = [int]($str.Length * 2) } | ConvertTo-Json -Compress
`;
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  if (res.status !== 0 || !res.stdout) {
    return { ok: false, reason: `SendInput invocation failed (exit ${res.status ?? 'unknown'})` };
  }
  try {
    const parsed = JSON.parse(res.stdout.trim());
    return parsed.ok
      ? { ok: true, eventsSent: parsed.eventsSent }
      : { ok: false, reason: `SendInput sent ${parsed.eventsSent}/${parsed.expectedEvents} events` };
  } catch {
    return { ok: false, reason: 'SendInput returned unparseable output' };
  }
}

export function guardedInputActions(service) {
  if (!service || typeof service.arm !== 'function' || typeof service.typeText !== 'function') throw new TypeError('guardedInputActions requires GuardedInputService');
  const base = (name, description, validate, execute) => ({
    name, description, inputHint: '{"appName":"notepad.exe","pid":123,"windowId":"verified-window","ttlMs":60000}',
    permission: 'write', origins: ['user'], plannable: false, domain: 'system', autonomyLevel: 'L2',
    reversibility: 'reversible', blastRadius: 'local_state',
    validate(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(`${name} expects an object`);
      return validate(input);
    },
    async execute(_ctx, input) { return execute(input); },
    async verify(_ctx, _input, result) {
      const data = result?.data;
      return data?.ok === true && data?.completed !== false
        ? { ok: true, detail: 'the guarded input adapter confirmed the operation' }
        : { ok: false, detail: data?.message ?? 'the guarded input adapter did not confirm completion' };
    },
  });
  return [
    base('input.arm', 'Owner-authorized bounded arming of an exact allowlisted process and window for guarded text input.', (input) => {
      const { appName, pid, windowId, ttlMs = DEFAULT_TTL_MS } = input;
      if (Object.keys(input).some((key) => !['appName', 'pid', 'windowId', 'ttlMs', 'windowTitle'].includes(key))) throw new Error('unexpected input.arm field');
      if (typeof appName !== 'string' || !Number.isInteger(pid) || typeof windowId !== 'string') throw new Error('appName, pid, and windowId are required');
      return { appName, pid, windowId, ttlMs, windowTitle: input.windowTitle ?? null };
    }, (input) => {
      const data = service.arm({ ...input, armedBy: 'ecp-owner-action' });
      return { summary: data.message, data, display: data.message };
    }),
    base('input.type', 'Type owner-provided text into the exact armed foreground app/window; fail closed on protected or unverified surfaces.', (input) => {
      if (Object.keys(input).some((key) => !['appName', 'text'].includes(key))) throw new Error('unexpected input.type field');
      if (typeof input.appName !== 'string' || typeof input.text !== 'string' || input.text.length === 0 || input.text.length > 500) throw new Error('appName and 1-500 text characters are required');
      return { appName: input.appName, text: input.text };
    }, (input) => {
      const data = service.typeText(input);
      return { summary: data.message, data, display: data.message };
    }),
    base('input.kill', 'Invalidate the active guarded-input arm and stop further input immediately.', (input) => {
      if (Object.keys(input).some((key) => key !== 'reason')) throw new Error('unexpected input.kill field');
      return { reason: typeof input.reason === 'string' ? input.reason.slice(0, 120) : 'owner_kill_switch' };
    }, ({ reason }) => {
      const data = service.kill({ reason });
      return { summary: 'Guarded input kill switch active', data: { ...data, completed: true }, display: 'Guarded input capability invalidated.' };
    }),
  ];
}

export class GuardedInputService {
  constructor({
    dataDir = null,
    now = () => Date.now(),
    allowlist = DEFAULT_ALLOWLIST,
    probeSurface = defaultWindowsSurfaceProbe,
    sendInput = defaultWindowsSendInput,
  } = {}) {
    this.dataDir = dataDir;
    this.now = now;
    this.allowlist = new Set(allowlist.map(normalizeApp).filter(Boolean));
    this.probeSurface = probeSurface;
    this.sendInput = sendInput;
    this.activeArm = null;
    this.killed = false;
    this.auditLog = [];
  }

  #audit(event, detail = {}) {
    // SECURITY INVARIANT: typed text is NEVER written to the audit log.
    const safeDetail = { ...detail };
    delete safeDetail.text;
    const entry = {
      schema: GUARDED_INPUT_SCHEMA,
      capabilityId: CAPABILITY_ID,
      event,
      at: new Date(this.now()).toISOString(),
      ...safeDetail,
    };
    this.auditLog.push(entry);
    if (this.dataDir) {
      const file = join(this.dataDir, 'guarded-input-audit.jsonl');
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, `${JSON.stringify(entry)}\n`);
    }
    return entry;
  }

  status() {
    const nowMs = this.now();
    if (this.activeArm && nowMs >= this.activeArm.expiresAt) {
      const expired = this.activeArm;
      this.activeArm = null;
      this.#audit('expiry', { appName: expired.appName, pid: expired.pid ?? null });
    }
    return {
      schema: GUARDED_INPUT_SCHEMA,
      capabilityId: CAPABILITY_ID,
      killed: this.killed,
      armed: this.activeArm !== null,
      activeArm: this.activeArm ? { ...this.activeArm } : null,
      allowlist: [...this.allowlist],
    };
  }

  arm({ appName, pid = null, windowId = null, windowTitle = null, ttlMs = DEFAULT_TTL_MS, armedBy = 'owner' } = {}) {
    const normalized = normalizeApp(appName);
    if (!normalized || !this.allowlist.has(normalized)) {
      this.#audit('denial', { reason: 'APP_NOT_ALLOWLISTED', appName: normalized || null });
      return { ok: false, code: 'APP_NOT_ALLOWLISTED', message: `Application "${appName ?? ''}" is not in the allowlist.` };
    }
    if (!Number.isFinite(ttlMs) || ttlMs < MIN_TTL_MS || ttlMs > MAX_TTL_MS) {
      this.#audit('denial', { reason: 'INVALID_TTL', appName: normalized, ttlMs });
      return { ok: false, code: 'INVALID_TTL', message: `Arm window must be between ${MIN_TTL_MS}ms and ${MAX_TTL_MS}ms.` };
    }
    if (!Number.isInteger(pid) || pid <= 0 || typeof windowId !== 'string' || windowId.length === 0) {
      this.#audit('denial', { reason: 'TARGET_IDENTITY_REQUIRED', appName: normalized });
      return { ok: false, code: 'TARGET_IDENTITY_REQUIRED', message: 'Refused: verified process and exact window identity are required.' };
    }
    let surface;
    try { surface = this.probeSurface(); } catch { surface = null; }
    if (!surface || surface.trusted !== true || surface.passwordDetectionTrusted !== true
      || surface.isPasswordField === true || surface.isUacPrompt === true || surface.isSecureDesktop === true
      || normalizeApp(surface.focusedApp) !== normalized || surface.focusedPid !== pid || surface.windowId !== windowId) {
      this.#audit('denial', { reason: 'TARGET_NOT_VERIFIED_AT_ARM', appName: normalized, pid });
      return { ok: false, code: 'TARGET_NOT_VERIFIED_AT_ARM', message: 'Refused: exact foreground process/window or protected-surface status could not be verified.' };
    }
    this.killed = false;
    const nowMs = this.now();
    this.activeArm = {
      appName: normalized,
      pid,
      windowId,
      windowTitle: typeof windowTitle === 'string' ? windowTitle.slice(0, 120) : null,
      armedBy,
      armedAt: nowMs,
      expiresAt: nowMs + ttlMs,
    };
    this.#audit('arm', {
      appName: normalized,
      pid: this.activeArm.pid,
      ttlMs,
      expiresAt: new Date(this.activeArm.expiresAt).toISOString(),
      armedBy,
    });
    return { ok: true, activeArm: { ...this.activeArm } };
  }

  kill({ reason = 'owner_kill_switch', triggeredBy = 'owner' } = {}) {
    const previous = this.activeArm;
    this.killed = true;
    this.activeArm = null;
    this.#audit('kill_switch', {
      reason,
      triggeredBy,
      invalidatedApp: previous?.appName ?? null,
      invalidatedPid: previous?.pid ?? null,
    });
    return { ok: true, killed: true };
  }

  typeText({ appName, text } = {}) {
    const normalized = normalizeApp(appName);
    const payload = typeof text === 'string' ? text : '';
    if (!payload) {
      this.#audit('denial', { reason: 'EMPTY_TEXT', appName: normalized || null });
      return { ok: false, completed: false, code: 'EMPTY_TEXT', message: 'Refused: no text provided.' };
    }
    if (this.killed) {
      this.#audit('denial', { reason: 'KILL_SWITCH_ACTIVE', appName: normalized || null });
      return { ok: false, completed: false, code: 'KILL_SWITCH_ACTIVE', message: 'Refused: kill switch is active.' };
    }
    if (!this.activeArm) {
      this.#audit('denial', { reason: 'NOT_ARMED', appName: normalized || null });
      return { ok: false, completed: false, code: 'NOT_ARMED', message: `Refused: ${CAPABILITY_ID} is not armed for ${normalized || 'any app'}.` };
    }
    const nowMs = this.now();
    if (nowMs >= this.activeArm.expiresAt) {
      const expired = this.activeArm;
      this.activeArm = null;
      this.#audit('expiry', { appName: expired.appName, pid: expired.pid });
      this.#audit('denial', { reason: 'ARM_EXPIRED', appName: normalized || null });
      return { ok: false, completed: false, code: 'ARM_EXPIRED', message: 'Refused: armed capability window has expired.' };
    }
    if (normalized !== this.activeArm.appName) {
      this.#audit('denial', { reason: 'APP_MISMATCH', requestedApp: normalized, armedApp: this.activeArm.appName });
      return { ok: false, completed: false, code: 'APP_MISMATCH', message: `Refused: armed for ${this.activeArm.appName}, not ${normalized}.` };
    }

    // Fail-closed surface & focus verification.
    let probe;
    try {
      probe = this.probeSurface();
    } catch (err) {
      this.#audit('denial', { reason: 'SURFACE_PROBE_ERROR', appName: normalized });
      return { ok: false, completed: false, code: 'SURFACE_PROBE_ERROR', message: `Refused: surface probe failed (${err?.message ?? 'error'}).` };
    }
    if (!probe || probe.trusted !== true) {
      this.#audit('denial', { reason: 'UNTRUSTED_SURFACE_PROBE', appName: normalized, detail: probe?.reason ?? 'untrusted' });
      return { ok: false, completed: false, code: 'UNTRUSTED_SURFACE_PROBE', message: `Refused: target surface could not be verified (${probe?.reason ?? 'untrusted'}).` };
    }
    if (probe.isSecureDesktop === true || probe.isUacPrompt === true) {
      this.#audit('denial', { reason: 'PROTECTED_SURFACE_UAC_OR_SECURE_DESKTOP', appName: normalized });
      return { ok: false, completed: false, code: 'PROTECTED_SURFACE_UAC_OR_SECURE_DESKTOP', message: 'Refused: target is a UAC prompt or secure desktop.' };
    }
    if (probe.passwordDetectionTrusted !== true || probe.isPasswordField === true) {
      this.#audit('denial', { reason: 'PROTECTED_SURFACE_PASSWORD_FIELD', appName: normalized });
      return { ok: false, completed: false, code: 'PROTECTED_SURFACE_PASSWORD_FIELD', message: 'Refused: target is a password field or password detection cannot be trusted.' };
    }
    if (normalizeApp(probe.focusedApp) !== this.activeArm.appName) {
      this.#audit('denial', { reason: 'FOCUS_MISMATCH', armedApp: this.activeArm.appName, focusedApp: probe.focusedApp ?? null });
      return { ok: false, completed: false, code: 'FOCUS_MISMATCH', message: `Refused: focused app (${probe.focusedApp ?? 'none'}) does not match armed app (${this.activeArm.appName}).` };
    }
    if (probe.focusedPid !== this.activeArm.pid) {
      this.#audit('denial', { reason: 'PID_MISMATCH', armedPid: this.activeArm.pid, focusedPid: probe.focusedPid ?? null });
      return { ok: false, completed: false, code: 'PID_MISMATCH', message: `Refused: focused PID (${probe.focusedPid ?? 'none'}) does not match armed PID (${this.activeArm.pid}).` };
    }
    if (probe.windowId !== this.activeArm.windowId) {
      this.#audit('denial', { reason: 'WINDOW_MISMATCH', armedWindowId: this.activeArm.windowId, focusedWindowId: probe.windowId ?? null });
      return { ok: false, completed: false, code: 'WINDOW_MISMATCH', message: 'Refused: the foreground window is not the exact armed window.' };
    }

    // Re-check kill switch right before dispatch.
    if (this.killed) {
      this.#audit('denial', { reason: 'KILL_SWITCH_ACTIVE', appName: normalized });
      return { ok: false, completed: false, code: 'KILL_SWITCH_ACTIVE', message: 'Refused: kill switch is active.' };
    }

    let result;
    try {
      result = this.sendInput({ appName: normalized, pid: this.activeArm.pid, text: payload });
    } catch (err) {
      this.#audit('use', { appName: normalized, pid: this.activeArm.pid, charCount: payload.length, ok: false, reason: 'SEND_ERROR' });
      return { ok: false, completed: false, code: 'SEND_ERROR', message: `Typing failed: ${err?.message ?? 'error'}` };
    }

    const ok = result?.ok === true;
    this.#audit('use', {
      appName: normalized,
      pid: this.activeArm.pid,
      charCount: payload.length,
      ok,
      reason: ok ? 'completed' : (result?.reason ?? 'send_failed'),
    });
    if (!ok) {
      return { ok: false, completed: false, code: 'SEND_FAILED', message: `Typing failed: ${result?.reason ?? 'adapter did not confirm completion'}` };
    }
    return {
      ok: true,
      completed: true,
      code: 'OK',
      appName: normalized,
      pid: this.activeArm.pid,
      charCount: payload.length,
      message: `Typed ${payload.length} character(s) into ${normalized}.`,
    };
  }
}
