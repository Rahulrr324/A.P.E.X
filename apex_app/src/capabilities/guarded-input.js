// PRIORITY 2 / T-50 STEP 3 — local-owner-confirmed, one-target guarded typing.
//
// The L2 `input.arm` controller action is the approval act. Its in-memory approval object binds one
// allowlisted target PID/window and expiry; `input.type` must present that exact object. This is local
// owner confirmation only: the local UI token is NOT owner MFA. No key capture/readback exists here.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { redactSecrets } from '../security/secrets.js';

export const GUARDED_INPUT_SCHEMA = 'apex.guarded-input/1';
export const INPUT_APPROVAL_SCHEMA = 'apex.input-approval/1';
export const CAPABILITY_ID = 'type-into-app';
export const DEFAULT_ALLOWLIST = Object.freeze(['notepad.exe']);
export const MIN_TTL_MS = 1_000;
export const MAX_TTL_MS = 300_000;
export const DEFAULT_TTL_MS = 60_000;
const MAX_TEXT_CHARS = 500;
const SAFE_CONTROLS = new Set(['ControlType.Edit', 'ControlType.Document']);

function normalizeApp(name) {
  if (typeof name !== 'string') return '';
  const trimmed = name.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.endsWith('.exe') ? trimmed : `${trimmed}.exe`;
}

function failSurface(reason, { secure = false } = {}) {
  return { trusted: false, passwordDetectionTrusted: false, isSecureDesktop: secure,
    isUacPrompt: false, isPasswordField: false, focusedApp: null, focusedPid: null,
    windowId: null, windowTitle: null, focusedControlType: null, reason };
}

/** Inspect only the active window/focused UIA element. Never reads keystrokes or element text. */
export function defaultWindowsSurfaceProbe({ platform = process.platform } = {}) {
  if (platform !== 'win32') return failSurface(`surface probe unavailable on ${platform}`);
  const script = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ApexGuardedProbe {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool CloseDesktop(IntPtr desktop);
}
"@
$desktop = [ApexGuardedProbe]::OpenInputDesktop(0, $false, 0x0001)
if ($desktop -eq [IntPtr]::Zero) {
  @{ trusted=$true; passwordDetectionTrusted=$false; isSecureDesktop=$true; isUacPrompt=$false; isPasswordField=$false; focusedApp=$null; focusedPid=$null; windowId=$null; windowTitle=$null; focusedControlType=$null; reason='secure or unavailable input desktop' } | ConvertTo-Json -Compress
  exit 0
}
[void][ApexGuardedProbe]::CloseDesktop($desktop)
$hwnd = [ApexGuardedProbe]::GetForegroundWindow()
if ($hwnd -eq [IntPtr]::Zero) { @{ trusted=$false; passwordDetectionTrusted=$false; isSecureDesktop=$false; isUacPrompt=$false; isPasswordField=$false; focusedApp=$null; focusedPid=$null; windowId=$null; windowTitle=$null; focusedControlType=$null; reason='no foreground window' } | ConvertTo-Json -Compress; exit 0 }
[uint32]$pid = 0
[void][ApexGuardedProbe]::GetWindowThreadProcessId($hwnd, [ref]$pid)
$proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
$appName = if ($proc) { "$($proc.ProcessName).exe".ToLowerInvariant() } else { $null }
$uac = ($appName -eq 'consent.exe')
$title = $null
$control = $null
$isPwd = $false
$pwdTrusted = $false
$focusedPid = $null
try {
  $window = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
  if ($window -ne $null) { $title = $window.Current.Name }
  $el = [System.Windows.Automation.AutomationElement]::FocusedElement
  if ($el -ne $null) {
    $current = $el.Current
    $focusedPid = [int]$current.ProcessId
    $control = $current.ControlType.ProgrammaticName
    if ($focusedPid -eq [int]$pid) { $isPwd = [bool]$current.IsPassword; $pwdTrusted = $true }
  }
} catch { $pwdTrusted = $false }
@{ trusted=($proc -ne $null); passwordDetectionTrusted=$pwdTrusted; isSecureDesktop=$false; isUacPrompt=$uac; isPasswordField=$isPwd; focusedApp=$appName; focusedPid=[int]$pid; focusedElementPid=$focusedPid; windowId=$hwnd.ToInt64().ToString(); windowTitle=$title; focusedControlType=$control; reason=$(if ($pwdTrusted) { 'ok' } else { 'focused UI Automation element unavailable or belongs to another process' }) } | ConvertTo-Json -Compress
`;
  const res = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8', timeout: 8_000, windowsHide: true,
  });
  if (res.status !== 0 || !res.stdout) return failSurface(`surface probe failed (exit ${res.status ?? 'unknown'})`);
  try { return JSON.parse(res.stdout.trim()); } catch { return failSurface('surface probe returned unparseable output'); }
}

/** Use UI Automation + Win32 to restore/show/focus the exact approved Notepad window. */
export function defaultWindowsFocusTarget({ appName, pid, windowId, platform = process.platform } = {}) {
  if (platform !== 'win32') return { ok: false, reason: `focus helper unavailable on ${platform}` };
  const app = normalizeApp(appName);
  if (app !== 'notepad.exe' || !Number.isInteger(pid) || typeof windowId !== 'string' || !/^\d+$/.test(windowId)) {
    return { ok: false, reason: 'target is not an exact allowlisted Notepad window' };
  }
  const script = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ApexGuardedFocus {
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int command);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
$hwnd = [IntPtr]::new([long]$env:APEX_TARGET_HWND)
[uint32]$actualPid = 0
[void][ApexGuardedFocus]::GetWindowThreadProcessId($hwnd, [ref]$actualPid)
$proc = Get-Process -Id $actualPid -ErrorAction SilentlyContinue
if ($actualPid -ne [uint32]$env:APEX_TARGET_PID -or $null -eq $proc -or "$($proc.ProcessName).exe".ToLowerInvariant() -ne 'notepad.exe') {
  @{ ok=$false; reason='window identity no longer matches the approval' } | ConvertTo-Json -Compress; exit 0
}
[void][ApexGuardedFocus]::ShowWindow($hwnd, 9)
$element = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
if ($null -eq $element) { @{ ok=$false; reason='UI Automation could not find the approved window' } | ConvertTo-Json -Compress; exit 0 }
$element.SetFocus()
[void][ApexGuardedFocus]::SetForegroundWindow($hwnd)
Start-Sleep -Milliseconds 40
$foreground = [ApexGuardedFocus]::GetForegroundWindow()
[uint32]$foregroundPid = 0
[void][ApexGuardedFocus]::GetWindowThreadProcessId($foreground, [ref]$foregroundPid)
@{ ok=($foreground.ToInt64() -eq $hwnd.ToInt64() -and $foregroundPid -eq [uint32]$env:APEX_TARGET_PID); windowId=$foreground.ToInt64().ToString(); pid=[int]$foregroundPid; visible=$true; reason=$(if ($foregroundPid -eq [uint32]$env:APEX_TARGET_PID) { 'approved Notepad shown and focused' } else { 'Windows did not grant foreground focus' }) } | ConvertTo-Json -Compress
`;
  const res = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8', timeout: 8_000, windowsHide: true,
    env: { ...process.env, APEX_TARGET_HWND: windowId, APEX_TARGET_PID: String(pid) },
  });
  if (res.status !== 0 || !res.stdout) return { ok: false, reason: `focus helper failed (exit ${res.status ?? 'unknown'})` };
  try { return JSON.parse(res.stdout.trim()); } catch { return { ok: false, reason: 'focus helper returned unparseable output' }; }
}

const SEND_INPUT_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class ApexUnicodeSendInput {
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public UIntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION U; }
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint count, INPUT[] inputs, int size);
  public static uint TypeText(string text) {
    uint delivered = 0;
    foreach (char c in text) {
      var pair = new INPUT[2];
      pair[0].type = 1; pair[0].U.ki.wVk = 0; pair[0].U.ki.wScan = c; pair[0].U.ki.dwFlags = 0x0004;
      pair[1].type = 1; pair[1].U.ki.wVk = 0; pair[1].U.ki.wScan = c; pair[1].U.ki.dwFlags = 0x0004 | 0x0002;
      uint sent = SendInput(2, pair, Marshal.SizeOf(typeof(INPUT)));
      delivered += sent;
      if (sent != 2) break;
    }
    return delivered;
  }
}
"@
try { $request = [Console]::In.ReadLine() | ConvertFrom-Json } catch { @{ ok=$false; reason='input payload could not be decoded' } | ConvertTo-Json -Compress; exit 0 }
$hwnd = [IntPtr]::new([long]$request.windowId)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ApexSendInputGuard {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll", SetLastError=true)] public static extern bool CloseDesktop(IntPtr desktop);
}
"@
$desktop = [ApexSendInputGuard]::OpenInputDesktop(0, $false, 0x0001)
if ($desktop -eq [IntPtr]::Zero) { @{ ok=$false; reason='secure or unavailable input desktop' } | ConvertTo-Json -Compress; exit 0 }
[void][ApexSendInputGuard]::CloseDesktop($desktop)
$foreground = [ApexSendInputGuard]::GetForegroundWindow()
[uint32]$pid = 0
[void][ApexSendInputGuard]::GetWindowThreadProcessId($foreground, [ref]$pid)
$proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
$el = [System.Windows.Automation.AutomationElement]::FocusedElement
if ($null -eq $el) { @{ ok=$false; reason='focused UI Automation element unavailable' } | ConvertTo-Json -Compress; exit 0 }
$current = $el.Current
$control = $current.ControlType.ProgrammaticName
if ($foreground.ToInt64() -ne $hwnd.ToInt64() -or $pid -ne [uint32]$request.pid -or $null -eq $proc -or "$($proc.ProcessName).exe".ToLowerInvariant() -ne 'notepad.exe') { @{ ok=$false; reason='foreground target changed after approval' } | ConvertTo-Json -Compress; exit 0 }
if ($proc.ProcessName -ieq 'consent') { @{ ok=$false; reason='UAC secure prompt is never typed into' } | ConvertTo-Json -Compress; exit 0 }
if ([bool]$current.IsPassword) { @{ ok=$false; reason='password fields are never typed into' } | ConvertTo-Json -Compress; exit 0 }
if ([int]$current.ProcessId -ne [int]$request.pid -or $control -notin @('ControlType.Edit', 'ControlType.Document')) { @{ ok=$false; reason='focused control is not the approved Notepad document' } | ConvertTo-Json -Compress; exit 0 }
$sent = [ApexUnicodeSendInput]::TypeText([string]$request.text)
$expected = ([string]$request.text).Length * 2
@{ ok=($sent -eq $expected); sent=$sent; expected=$expected; reason=$(if ($sent -eq $expected) { 'SendInput delivered the approved text block' } else { 'SendInput delivered only a partial block' }) } | ConvertTo-Json -Compress
`;

function runSendInput(text, approval, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve({ ok: false, reason: 'typing cancelled before SendInput' }); return; }
    let child;
    try {
      child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', SEND_INPUT_SCRIPT], {
        stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
      });
    } catch { resolve({ ok: false, reason: 'PowerShell SendInput helper could not start' }); return; }
    let stdout = '';
    let settled = false;
    const finish = (result) => { if (!settled) { settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); resolve(result); } };
    const abort = () => { try { child.kill(); } catch { /* process may already have exited */ } finish({ ok: false, reason: 'typing cancelled by kill switch' }); };
    const timer = setTimeout(() => { try { child.kill(); } catch { /* process may already have exited */ } finish({ ok: false, reason: 'PowerShell SendInput helper timed out' }); }, 8_000);
    signal?.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout = (stdout + chunk).slice(-8_192); });
    child.on('error', () => finish({ ok: false, reason: 'PowerShell SendInput helper failed to launch' }));
    child.on('close', (code) => {
      if (settled) return;
      try {
        const result = JSON.parse(stdout.trim());
        finish(result && typeof result.ok === 'boolean' ? result : { ok: false, reason: 'SendInput returned an invalid result' });
      } catch { finish({ ok: false, reason: `PowerShell SendInput helper exited ${code ?? 'unknown'} without a result` }); }
    });
    child.stdin.end(JSON.stringify({ text, pid: approval.pid, windowId: approval.windowId }));
  });
}

function safeTarget(appName, pid, windowId) {
  return typeof appName === 'string' && normalizeApp(appName) === 'notepad.exe'
    && Number.isInteger(pid) && pid > 0 && typeof windowId === 'string' && /^\d+$/.test(windowId);
}

function safeSurface(surface, approval) {
  return surface?.trusted === true && surface.passwordDetectionTrusted === true
    && surface.isSecureDesktop !== true && surface.isUacPrompt !== true && surface.isPasswordField !== true
    && surface.focusedApp === 'notepad.exe' && surface.focusedPid === approval.pid
    && surface.windowId === approval.windowId && surface.focusedElementPid === approval.pid
    && SAFE_CONTROLS.has(surface.focusedControlType);
}

export function guardedInputActions(service) {
  if (!service || typeof service.arm !== 'function' || typeof service.typeText !== 'function') throw new TypeError('guardedInputActions requires GuardedInputService');
  const base = (name, description, validate, execute) => ({
    name, description, inputHint: '{"appName":"notepad.exe","pid":123,"windowId":"123","ttlMs":60000}',
    permission: 'write', origins: ['user'], plannable: false, domain: 'system', autonomyLevel: 'L2', maxAutonomy: 2,
    reversibility: 'reversible', blastRadius: 'local_state',
    validate(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error(`${name} expects an object`);
      return validate(input);
    },
    async execute(ctx, input) { return execute(input, ctx); },
    async verify(_ctx, _input, result) {
      const data = result?.data;
      return data?.ok === true && data?.completed !== false
        ? { ok: true, detail: data.detail ?? 'the guarded input adapter confirmed the operation' }
        : { ok: false, detail: data?.message ?? 'the guarded input adapter did not confirm completion' };
    },
  });
  return [
    base('input.arm', 'Owner-confirm a bounded Notepad typing window. This L2 local confirmation is not owner MFA; the approval binds exact PID/window and expiry.', (input) => {
      if (Object.keys(input).some((key) => !['appName', 'pid', 'windowId', 'ttlMs', 'windowTitle'].includes(key))) throw new Error('unexpected input.arm field');
      const { appName, pid, windowId, ttlMs = DEFAULT_TTL_MS, windowTitle = null } = input;
      if (!safeTarget(appName, pid, windowId)) throw new Error('an exact allowlisted Notepad appName, pid, and numeric windowId are required');
      if (!Number.isInteger(ttlMs) || ttlMs < MIN_TTL_MS || ttlMs > MAX_TTL_MS) throw new Error(`ttlMs must be ${MIN_TTL_MS}-${MAX_TTL_MS}`);
      if (windowTitle !== null && (typeof windowTitle !== 'string' || windowTitle.length > 256)) throw new Error('windowTitle is invalid');
      return { appName: 'notepad.exe', pid, windowId, ttlMs, windowTitle };
    }, (input) => {
      const data = service.arm(input);
      return { summary: data.message, data, display: data.message };
    }),
    base('input.type', 'Type secret-redacted APEX command text into the exact Notepad document named by the active owner approval. Never captures keystrokes.', (input) => {
      if (Object.keys(input).some((key) => !['appName', 'text', 'approval', 'authoredBy'].includes(key))) throw new Error('unexpected input.type field');
      if (normalizeApp(input.appName) !== 'notepad.exe' || typeof input.text !== 'string' || input.text.length === 0 || input.text.length > MAX_TEXT_CHARS) throw new Error('Notepad and 1-500 text characters are required');
      if (input.authoredBy !== 'apex-command-router') throw new Error('input.type accepts only text dispatched by APEX');
      if (!input.approval || typeof input.approval !== 'object' || Array.isArray(input.approval)) throw new Error('the active owner approval object is required');
      return { appName: 'notepad.exe', text: input.text, approval: input.approval, authoredBy: input.authoredBy };
    }, async (input, ctx) => {
      const data = await service.typeText({ ...input, signal: ctx?.signal });
      return { summary: data.message, data, display: data.message };
    }),
    base('input.kill', 'Immediately invalidate the guarded-input approval and abort an in-flight SendInput helper.', (input) => {
      if (Object.keys(input).some((key) => key !== 'reason')) throw new Error('unexpected input.kill field');
      return { reason: typeof input.reason === 'string' ? input.reason.slice(0, 120) : 'owner_kill_switch' };
    }, ({ reason }) => {
      const data = service.kill({ reason });
      return { summary: 'Guarded input kill switch active', data: { ...data, completed: true }, display: 'Guarded input capability invalidated.' };
    }),
  ];
}

export class GuardedInputService {
  constructor({ dataDir = null, now = () => Date.now(), allowlist = DEFAULT_ALLOWLIST,
    probeSurface = defaultWindowsSurfaceProbe, focusTarget = defaultWindowsFocusTarget, sendInput = runSendInput } = {}) {
    this.dataDir = dataDir;
    this.now = now;
    this.allowlist = new Set(allowlist.map(normalizeApp).filter(Boolean));
    this.probeSurface = probeSurface;
    this.focusTarget = focusTarget;
    this._sendInput = sendInput;
    this.activeArm = null;
    this.killed = false;
    this.activeTyping = null;
    this.auditLog = [];
  }

  #audit(event, detail = {}) {
    const entry = { schema: GUARDED_INPUT_SCHEMA, capabilityId: CAPABILITY_ID, event,
      at: new Date(this.now()).toISOString(), ...detail };
    this.auditLog.push(entry);
    if (this.dataDir) {
      const file = join(this.dataDir, 'guarded-input-audit.jsonl');
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, `${JSON.stringify(entry)}\n`);
    }
    return entry;
  }

  #expireIfDue() {
    if (!this.activeArm || this.now() < this.activeArm.expiresAt) return;
    const expired = this.activeArm;
    this.activeArm = null;
    this.#audit('approval_expired', { approvalId: expired.approval.approvalId, appName: expired.appName, pid: expired.pid, windowId: expired.windowId });
  }

  status() {
    this.#expireIfDue();
    return { schema: GUARDED_INPUT_SCHEMA, capabilityId: CAPABILITY_ID, killed: this.killed,
      armed: this.activeArm !== null, activeArm: this.activeArm ? structuredClone(this.activeArm) : null,
      allowlist: [...this.allowlist], typing: this.activeTyping !== null };
  }

  arm({ appName, pid, windowId, ttlMs = DEFAULT_TTL_MS, windowTitle = null } = {}) {
    const normalized = normalizeApp(appName);
    if (this.killed) return { ok: false, code: 'INPUT_KILLED', message: 'Refused: guarded input was stopped; restart the local APEX process before creating a new approval.' };
    if (!this.allowlist.has(normalized) || !safeTarget(normalized, pid, windowId)) {
      this.#audit('arm_refused', { appName: normalized || null, reason: 'target_not_allowlisted_or_not_exact' });
      return { ok: false, code: 'TARGET_NOT_ALLOWLISTED', message: 'Refused: only an exact, allowlisted Notepad window can be armed.' };
    }
    if (!Number.isInteger(ttlMs) || ttlMs < MIN_TTL_MS || ttlMs > MAX_TTL_MS) {
      this.#audit('arm_refused', { appName: normalized, pid, windowId, reason: 'invalid_ttl' });
      return { ok: false, code: 'INVALID_TTL', message: 'Refused: the approval window is outside the permitted 1-300 seconds.' };
    }
    const focus = this.focusTarget({ appName: normalized, pid, windowId });
    if (focus?.ok !== true || String(focus.windowId) !== windowId || focus.pid !== pid || focus.visible !== true) {
      this.#audit('arm_refused', { appName: normalized, pid, windowId, reason: focus?.reason ?? 'target_focus_unavailable' });
      return { ok: false, code: 'TARGET_FOCUS_UNAVAILABLE', message: `Refused: Notepad could not be shown and focused (${focus?.reason ?? 'target unavailable'}).` };
    }
    const probe = this.probeSurface();
    const candidate = { appName: normalized, pid, windowId };
    if (!safeSurface(probe, candidate)) {
      const reason = probe?.isSecureDesktop ? 'secure desktop' : probe?.isUacPrompt ? 'UAC prompt' : probe?.isPasswordField ? 'password field' : probe?.reason ?? 'surface did not match exact Notepad document';
      this.#audit('arm_refused', { appName: normalized, pid, windowId, reason });
      return { ok: false, code: 'UNSAFE_SURFACE', message: `Refused: Notepad surface could not be safely verified (${reason}).` };
    }
    const approvedAt = this.now();
    const expiresAt = approvedAt + ttlMs;
    const approval = Object.freeze({ schema: INPUT_APPROVAL_SCHEMA, approvalId: randomUUID(), approvedBy: 'local-owner',
      capability: 'input.type', appName: normalized, pid, windowId, windowTitle: windowTitle ?? probe.windowTitle ?? null,
      approvedAt: new Date(approvedAt).toISOString(), expiresAt: new Date(expiresAt).toISOString(),
      identityAssurance: 'local-process-origin-only', ownerMfa: false });
    this.activeArm = { appName: normalized, pid, windowId, windowTitle: approval.windowTitle, approvedAt, expiresAt, approval };
    this.killed = false;
    this.#audit('approval_created', { approvalId: approval.approvalId, appName: normalized, pid, windowId,
      approvedAt: approval.approvedAt, expiresAt: approval.expiresAt, identityAssurance: approval.identityAssurance, ownerMfa: false });
    return { ok: true, completed: true, activeArm: structuredClone(this.activeArm), approval,
      message: `Owner-confirmed local typing window active for Notepad PID ${pid} until ${approval.expiresAt}. This is not MFA.` };
  }

  async typeText({ appName, text, approval, authoredBy, signal } = {}) {
    this.#expireIfDue();
    const active = this.activeArm;
    const normalized = normalizeApp(appName);
    if (this.killed || !active || !this.allowlist.has(normalized) || normalized !== active.appName) {
      this.#audit('type_refused', { appName: normalized || null, reason: this.killed ? 'input_killed' : 'no_matching_active_approval' });
      return { ok: false, completed: false, code: this.killed ? 'INPUT_KILLED' : 'APPROVAL_REQUIRED', message: 'Refused: a live owner approval for this exact Notepad target is required.' };
    }
    if (!approval || approval.schema !== INPUT_APPROVAL_SCHEMA || approval.approvalId !== active.approval.approvalId
      || approval.appName !== active.appName || approval.pid !== active.pid || approval.windowId !== active.windowId
      || approval.expiresAt !== active.approval.expiresAt || Date.parse(approval.expiresAt) <= this.now()) {
      this.#audit('type_refused', { approvalId: typeof approval?.approvalId === 'string' ? approval.approvalId : null,
        appName: normalized, pid: active.pid, windowId: active.windowId, reason: 'approval_object_mismatch_or_expired' });
      return { ok: false, completed: false, code: 'APPROVAL_MISMATCH', message: 'Refused: the approval object does not match this exact target and expiry.' };
    }
    if (authoredBy !== 'apex-command-router' || typeof text !== 'string' || text.length === 0 || text.length > MAX_TEXT_CHARS) {
      this.#audit('type_refused', { approvalId: active.approval.approvalId, appName: normalized, pid: active.pid, windowId: active.windowId, reason: 'invalid_or_non_apex_text' });
      return { ok: false, completed: false, code: 'INVALID_TEXT', message: 'Refused: only bounded text dispatched by the APEX command router can be typed.' };
    }
    const safeText = redactSecrets(text);
    const textSha256 = createHash('sha256').update(safeText).digest('hex');
    const safeMeta = { approvalId: active.approval.approvalId, appName: normalized, pid: active.pid,
      windowId: active.windowId, expiresAt: active.approval.expiresAt, textSha256, textLength: safeText.length };
    const focus = this.focusTarget({ appName: active.appName, pid: active.pid, windowId: active.windowId });
    if (focus?.ok !== true || String(focus.windowId) !== active.windowId || focus.pid !== active.pid || focus.visible !== true) {
      this.#audit('type_refused', { ...safeMeta, reason: focus?.reason ?? 'target_focus_unavailable' });
      return { ok: false, completed: false, code: 'TARGET_FOCUS_UNAVAILABLE', message: `Refused: Notepad was not shown and focused (${focus?.reason ?? 'target unavailable'}).` };
    }
    const probe = this.probeSurface();
    if (!safeSurface(probe, active)) {
      const reason = probe?.isSecureDesktop ? 'secure desktop' : probe?.isUacPrompt ? 'UAC prompt' : probe?.isPasswordField ? 'password field' : probe?.reason ?? 'surface changed';
      this.#audit('type_refused', { ...safeMeta, reason });
      return { ok: false, completed: false, code: 'UNSAFE_SURFACE', message: `Refused: Notepad surface is not safe to type into (${reason}).` };
    }
    if (signal?.aborted || this.killed) {
      this.#audit('type_cancelled', { ...safeMeta, reason: 'kill_switch_before_send' });
      return { ok: false, completed: false, code: 'INPUT_KILLED', message: 'Typing was cancelled by the kill switch.' };
    }
    const aborter = new AbortController();
    let approvalExpired = false;
    const cancel = () => aborter.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    const expiryTimer = setTimeout(() => { approvalExpired = true; aborter.abort(); }, Math.max(0, active.expiresAt - this.now()));
    this.activeTyping = { abort: cancel, approvalId: active.approval.approvalId };
    this.#audit('typing_attempt', safeMeta);
    try {
      const result = await this._sendInput(safeText, active.approval, aborter.signal);
      if (this.killed || signal?.aborted || aborter.signal.aborted || this.now() >= active.expiresAt) {
        const expired = approvalExpired || this.now() >= active.expiresAt;
        this.#audit('typing_aborted', { ...safeMeta, reason: this.killed || signal?.aborted ? 'kill_switch' : 'approval_expired' });
        return expired && !this.killed && !signal?.aborted
          ? { ok: false, completed: false, code: 'APPROVAL_EXPIRED', message: 'Typing stopped because the owner approval expired.' }
          : { ok: false, completed: false, code: 'INPUT_KILLED', message: 'Typing was stopped by the kill switch.' };
      }
      if (result?.ok !== true || result.sent !== safeText.length * 2) {
        this.#audit('typing_failed', { ...safeMeta, reason: result?.reason ?? 'SendInput did not confirm the entire block', sent: result?.sent ?? null });
        return { ok: false, completed: false, code: 'SENDINPUT_FAILED', message: `Typing failed or was partial (${result?.reason ?? 'SendInput did not confirm the entire block'}).` };
      }
      this.#audit('typed', { ...safeMeta, completed: true });
      return { ok: true, completed: true, textLength: safeText.length, textSha256, approvalId: active.approval.approvalId,
        message: `Typed ${safeText.length} secret-redacted character(s) into the approved Notepad window.` };
    } catch (error) {
      this.#audit('typing_failed', { ...safeMeta, reason: String(error?.message ?? error).slice(0, 120) });
      return { ok: false, completed: false, code: 'SENDINPUT_FAILED', message: 'The SendInput helper failed; no completion is claimed.' };
    } finally {
      clearTimeout(expiryTimer);
      signal?.removeEventListener('abort', cancel);
      this.activeTyping = null;
    }
  }

  kill({ reason = 'owner_kill_switch', triggeredBy = 'owner' } = {}) {
    const previous = this.activeArm;
    this.killed = true;
    this.activeArm = null;
    if (this.activeTyping) this.activeTyping.abort();
    this.#audit('kill_switch', { reason: redactSecrets(reason), triggeredBy,
      invalidatedApprovalId: previous?.approval?.approvalId ?? null,
      invalidatedApp: previous?.appName ?? null, invalidatedPid: previous?.pid ?? null, invalidatedWindowId: previous?.windowId ?? null });
    return { ok: true, killed: true };
  }
}
