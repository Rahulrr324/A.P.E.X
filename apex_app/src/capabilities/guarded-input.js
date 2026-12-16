// PRIORITY 2 — Guarded type-into-app is disabled pending a verified ECP owner-approval contract.
//
// There is no raw SendInput transport in this module. The service's arm/type methods only record a
// refusal until ECP can provide owner approval bound to exact process/window identity and expiry.
// Typed text is never included in the refusal audit. Do not replace this boundary with standalone arming.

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

export function guardedInputActions(service) {
  if (!service || typeof service.arm !== 'function' || typeof service.typeText !== 'function') throw new TypeError('guardedInputActions requires GuardedInputService');
  const base = (name, description, validate, execute) => ({
    name, description, inputHint: '{"appName":"notepad.exe","pid":123,"windowId":"verified-window","ttlMs":60000}',
    permission: 'write', origins: ['user'], plannable: false, domain: 'system', autonomyLevel: 'L2', maxAutonomy: 2,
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
    base('input.arm', 'Disabled: ECP lacks verified owner approval bound to an exact process/window and expiry; standalone arming is not authorization.', (input) => {
      const { appName, pid, windowId, ttlMs = DEFAULT_TTL_MS } = input;
      if (Object.keys(input).some((key) => !['appName', 'pid', 'windowId', 'ttlMs', 'windowTitle'].includes(key))) throw new Error('unexpected input.arm field');
      if (typeof appName !== 'string' || !Number.isInteger(pid) || typeof windowId !== 'string') throw new Error('appName, pid, and windowId are required');
      return { appName, pid, windowId, ttlMs, windowTitle: input.windowTitle ?? null };
    }, (input) => {
      const data = service.arm({ ...input, armedBy: 'ecp-owner-action' });
      return { summary: data.message, data, display: data.message };
    }),
    base('input.type', 'Disabled until verified ECP owner approval bound to the exact process/window and expiry is available.', (input) => {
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
  } = {}) {
    this.dataDir = dataDir;
    this.now = now;
    this.allowlist = new Set(allowlist.map(normalizeApp).filter(Boolean));
    this.probeSurface = probeSurface;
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

  arm({ appName } = {}) {
    // ECP currently exposes only local-process-origin authorization. It does not provide an
    // authenticated owner-approval receipt bound to this exact process/window and expiry. A
    // standalone arm action therefore cannot establish trusted authorization and must fail closed.
    const normalized = normalizeApp(appName);
    this.#audit('denial', { reason: 'ECP_OWNER_APPROVAL_UNAVAILABLE', appName: normalized || null });
    return {
      ok: false,
      code: 'ECP_OWNER_APPROVAL_UNAVAILABLE',
      message: 'Refused: ECP does not provide verified owner approval bound to this exact process/window and expiry; guarded typing is disabled.',
    };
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

  typeText({ appName } = {}) {
    const normalized = normalizeApp(appName);
    this.#audit('denial', { reason: 'ECP_OWNER_APPROVAL_UNAVAILABLE', appName: normalized || null });
    return {
      ok: false,
      completed: false,
      code: 'ECP_OWNER_APPROVAL_UNAVAILABLE',
      message: 'Refused: guarded typing is disabled because verified ECP owner approval bound to this exact process/window and expiry is unavailable.',
    };
  }
}
