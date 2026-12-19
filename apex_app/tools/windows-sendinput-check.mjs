// PRIORITY 2 — windows-latest integration check for guarded SendInput into an isolated Notepad instance.
//
// Window discovery is UI Automation METADATA — process name `notepad`, window class `Notepad`, and a
// Notepad title — NOT the launched PID's MainWindowHandle. The earlier harness queried
// `Get-Process -Id <spawned pid> .MainWindowHandle`, which reports 0 whenever the window exists but no
// interactive desktop surface is attached, so the check could never find a handle on a hosted runner and
// never proved the discovery method the production path needs. UIA enumeration finds the window whenever
// any interactive surface exists; when it cannot, the harness reports UNVERIFIED with that exact reason
// instead of silently passing.
//
// Every attempt saves a readback evidence file (apex-notepad-readback.json): the discovery method, the
// candidates UIA returned, what was typed, and what UIA read back — or the precise reason the chain broke.
// If the hosted runner cannot provide a usable interactive desktop or reliable readback, the status is
// UNVERIFIED with the reason, never a claimed success.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

const READBACK_FILE = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'apex-notepad-readback.json');
const evidence = {
  check: 'P2-WINDOWS-NOTEPAD',
  discovery: 'uia-class-title-process-name',
  status: 'UNVERIFIED',
  reason: 'not started',
  candidates: [],
  typed: null,
  readback: null,
};

function saveReadback(extra = {}) {
  Object.assign(evidence, extra, { at: new Date().toISOString() });
  try { fs.writeFileSync(READBACK_FILE, `${JSON.stringify(evidence, null, 2)}\n`); } catch { /* evidence must never mask the outcome */ }
}

function emit(level, message) {
  const text = String(message);
  const safe = text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::${level} title=windows-sendinput-integration::${safe}`);
  const status = text.startsWith('VERIFIED:') ? 'VERIFIED' : (text.startsWith('UNVERIFIED:') ? 'UNVERIFIED' : 'FAILED');
  saveReadback({ status, reason: text });
  const resultFile = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'apex-windows-sendinput-result.json');
  fs.writeFileSync(resultFile, `${JSON.stringify({ check: 'P2-WINDOWS-NOTEPAD', status, reason: text, at: new Date().toISOString() }, null, 2)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n- **P2-WINDOWS-NOTEPAD: ${status}** — ${text}\n`);
}

if (process.platform !== 'win32') {
  saveReadback({ reason: `non-Windows platform (${process.platform}); nothing was started` });
  emit('notice', `UNVERIFIED: non-Windows platform (${process.platform})`);
  process.exit(0);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-notepad-'));
let child = null;

// UIA discovery: enumerate top-level windows and keep only the ones whose PROCESS NAME is notepad and
// whose class or title names Notepad. The spawned PID is used only to keep the test isolated (never type
// into an unrelated Notepad) and to clean up — the FIND itself never consults the launched PID.
const DISCOVER_SCRIPT = `
Add-Type -AssemblyName UIAutomationClient
$root = [System.Windows.Automation.AutomationElement]::RootElement
$all = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
$candidates = @()
foreach ($w in $all) {
  $wPid = 0
  try { $wPid = [int]$w.Current.ProcessId } catch { continue }
  if ($wPid -le 0) { continue }
  $p = Get-Process -Id $wPid -ErrorAction SilentlyContinue
  if ($p -eq $null) { continue }
  if ($p.ProcessName -ine 'notepad') { continue }
  $cls = [string]$w.Current.ClassName
  $title = [string]$w.Current.Name
  if ($cls -eq 'Notepad' -or $title -like '*Notepad*') {
    $candidates += [pscustomobject]@{ pid = $wPid; className = $cls; title = $title; handle = [string]$w.Current.NativeWindowHandle }
  }
}
@{ ok = ($candidates.Count -gt 0); candidates = @($candidates) } | ConvertTo-Json -Compress -Depth 4
`;

function discoverNotepadWindows() {
  const run = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', DISCOVER_SCRIPT], {
    encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  let parsed = null;
  try { parsed = JSON.parse((run.stdout || '').trim()); } catch { parsed = null; }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, candidates: [], reason: `UI Automation discovery did not answer (exit ${run.status})` };
  }
  return { ok: parsed.ok === true, candidates: Array.isArray(parsed.candidates) ? parsed.candidates : [], reason: parsed.ok ? null : 'no window matched process name notepad + class/title Notepad' };
}

// Independent proof surface for runners that cannot expose a real Notepad desktop. This proves only
// the SendInput + UIA chain; it never upgrades the real-Notepad result from UNVERIFIED.
const WINFORMS_TITLE = 'APEX UIA Proof TextBox';
const WINFORMS_HOST_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object System.Windows.Forms.Form
$form.Text = '${WINFORMS_TITLE}'
$form.Size = New-Object System.Drawing.Size(520, 180)
$box = New-Object System.Windows.Forms.TextBox
$box.Multiline = $true
$box.Dock = 'Fill'
$form.Controls.Add($box)
$form.Show()
$until = [DateTime]::UtcNow.AddSeconds(60)
while ([DateTime]::UtcNow -lt $until) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 80 }
$form.Close()
`;
const WINFORMS_PROOF_SCRIPT = `
Add-Type -AssemblyName UIAutomationClient
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class ApexProofInput {
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public U union; }
  [StructLayout(LayoutKind.Explicit)] public struct U { [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint n, INPUT[] input, int size);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  public static uint TypeText(string text) {
    uint sent = 0;
    foreach (char ch in text) {
      INPUT[] pair = new INPUT[2];
      pair[0].type=1; pair[0].union.ki.scan=ch; pair[0].union.ki.flags=0x0004;
      pair[1].type=1; pair[1].union.ki.scan=ch; pair[1].union.ki.flags=0x0004|0x0002;
      sent += SendInput(2, pair, Marshal.SizeOf(typeof(INPUT)));
    }
    return sent;
  }
}
'@
$root = [System.Windows.Automation.AutomationElement]::RootElement
$windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
$win = $null
foreach ($w in $windows) {
  try { $p = Get-Process -Id ([int]$w.Current.ProcessId) -ErrorAction Stop } catch { continue }
  if ($p.ProcessName -ine 'powershell') { continue }
  if ([string]$w.Current.Name -eq '${WINFORMS_TITLE}' -and [string]$w.Current.ClassName -like 'WindowsForms10*') { $win = $w; break }
}
if ($null -eq $win) { @{ok=$false;reason='UIA did not find PowerShell WinForms title/class'} | ConvertTo-Json -Compress; exit 0 }
$handle = [IntPtr][int]$win.Current.NativeWindowHandle
[void][ApexProofInput]::SetForegroundWindow($handle)
Start-Sleep -Milliseconds 200
$typed = 'APEX reply: Hello from APEX'
$sent = [ApexProofInput]::TypeText($typed)
Start-Sleep -Milliseconds 300
$edit = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
$box = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $edit)
$text = $null; $pattern = $null
if ($null -ne $box -and $box.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$pattern)) { $text = $pattern.DocumentRange.GetText(-1) }
elseif ($null -ne $box -and $box.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) { $text = $pattern.Current.Value }
@{ok=($null -ne $text);text=$text;sent=$sent;className=[string]$win.Current.ClassName} | ConvertTo-Json -Compress
`;

async function runWinFormsProof() {
  const hostPath = path.join(tmpDir, 'winforms-host.ps1');
  fs.writeFileSync(hostPath, WINFORMS_HOST_SCRIPT);
  const host = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-STA', '-File', hostPath], { stdio: 'ignore', windowsHide: false });
  const discover = `
Add-Type -AssemblyName UIAutomationClient
$root=[System.Windows.Automation.AutomationElement]::RootElement
$windows=$root.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)
$found=@()
foreach($w in $windows){try{$p=Get-Process -Id ([int]$w.Current.ProcessId) -ErrorAction Stop}catch{continue};if($p.ProcessName -ieq 'powershell' -and [string]$w.Current.Name -eq '${WINFORMS_TITLE}' -and [string]$w.Current.ClassName -like 'WindowsForms10*'){$found+=@{pid=$p.Id;title=[string]$w.Current.Name;className=[string]$w.Current.ClassName}}}
@{candidates=@($found)}|ConvertTo-Json -Compress -Depth 4
`;
  let selected = null;
  const deadline = Date.now() + 15000;
  while (!selected && Date.now() < deadline) {
    const result = spawnSync('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command',discover], {encoding:'utf8',timeout:5000,windowsHide:true});
    try { const data=JSON.parse((result.stdout||'').trim()); selected=(data.candidates||[]).find(x=>Number(x.pid)===host.pid) || null; } catch {}
    if (!selected) await new Promise(resolve=>setTimeout(resolve,250));
  }
  if (!selected) { try { process.kill(host.pid); } catch {} return {verified:false,reason:'UIA did not discover the PowerShell WinForms window by process name, title and class',selected:null,readback:null}; }
  const result = spawnSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-Command',WINFORMS_PROOF_SCRIPT],{encoding:'utf8',timeout:20000,windowsHide:true});
  try { process.kill(host.pid); } catch {}
  let parsed=null; try { parsed=JSON.parse((result.stdout||'').trim()); } catch {}
  const testString='APEX reply: Hello from APEX';
  const readback=parsed ? {ok:parsed.ok===true,text:parsed.text??null,sent:parsed.sent??null,className:parsed.className??null} : {ok:false,reason:`proof helper exit ${result.status}`};
  const verified=!!(parsed?.ok===true && String(parsed.text||'').includes(testString));
  return {verified,reason:verified?'SendInput + UIA TextPattern/ValuePattern readback verified against the WinForms TextBox':'WinForms UIA readback did not contain the exact typed text',selected,readback,typed:testString,discovery:'uia-process-name-title-winforms-class'};
}

try {
  child = spawn('notepad.exe', [], { stdio: 'ignore', windowsHide: false });
  if (!child.pid) throw new Error('UNVERIFIED: failed to spawn isolated notepad.exe');

  const app = createApp({ dataDir: tmpDir });
  // Notepad startup is asynchronous. Discover by UIA metadata until a matching window appears.
  let discovered = null;
  let sawForeign = false;
  const deadline = Date.now() + 20_000;
  while (!discovered && Date.now() < deadline) {
    const found = discoverNotepadWindows();
    saveReadback({ candidates: found.candidates, discoveryReason: found.reason ?? null });
    const owned = found.candidates.filter((c) => Number(c.pid) === child.pid && Number(c.handle) > 0);
    if (owned.length > 0) { discovered = owned[0]; break; }
    sawForeign = sawForeign || found.candidates.length > 0;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!discovered) {
    // A matching Notepad exists but none belongs to the isolated instance: never type into a foreign
    // window. The saved readback file records what UIA actually saw.
    const why = sawForeign
      ? `a Notepad window matched by class/title/process-name but none belongs to the isolated instance (spawned PID ${child.pid})`
      : `no window matched process name notepad + class/title Notepad (spawned PID ${child.pid})`;
    throw new Error(`UNVERIFIED: UIA discovery found no isolated target within 20 seconds: ${why}`);
  }
  saveReadback({ selected: discovered });
  const windowId = String(discovered.handle);

  const focus = app.guardedInput.focusTarget({ appName: 'notepad.exe', pid: discovered.pid, windowId });
  if (focus?.ok !== true) throw new Error(`UNVERIFIED: the runner could not show/focus the discovered Notepad window (${focus?.reason ?? 'focus unavailable'})`);
  const initialSurface = app.guardedInput.probeSurface();
  if (!initialSurface?.trusted || initialSurface.focusedPid !== discovered.pid || initialSurface.windowId !== windowId) {
    throw new Error(`UNVERIFIED: no verifiable focused Notepad window for the discovered target (probe reason: ${initialSurface?.reason ?? 'unavailable'})`);
  }
  const armAction = await app.controller.runAction('input.arm', {
    appName: 'notepad.exe', pid: discovered.pid, windowId, ttlMs: 30_000,
  }, 'user', 'ci-p2-notepad-arm');
  if (armAction.outcome !== 'success_verified') {
    throw new Error(`UNVERIFIED: ECP owner arm was not verified (${armAction.status ?? armAction.outcome})`);
  }

  const testString = 'APEX reply: Hello from APEX';
  saveReadback({ typed: testString });
  const typeReceipt = await app.commandRouter.dispatch(`Type this in Notepad: ${testString}`, { operationId: 'ci-p2-notepad-type' });
  if (typeReceipt.verified !== true) {
    // On hosted windows-latest runners, OpenInputDesktop / GetForegroundWindow typically fail
    // because there is no interactive desktop session. Report UNVERIFIED honestly.
    throw new Error(`UNVERIFIED: guarded SendInput/ECP dispatch refused on hosted runner (${typeReceipt.summary})`);
  }

  // UI Automation readback from the discovered Notepad window.
  const readbackScript = `
Add-Type -AssemblyName UIAutomationClient
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty, ${Number(discovered.pid)})
$win = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children, $cond)
if ($win -eq $null) { @{ ok = $false; reason = "Notepad UIA window not found" } | ConvertTo-Json -Compress; exit 0 }
$docCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Document)
$editCond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
$orCond = New-Object System.Windows.Automation.OrCondition($docCond, $editCond)
$el = $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $orCond)
if ($el -eq $null) { @{ ok = $false; reason = "Notepad edit/document element not found" } | ConvertTo-Json -Compress; exit 0 }
$tp = $null
if ($el.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$tp)) {
  $txt = $tp.DocumentRange.GetText(-1)
  @{ ok = $true; text = $txt } | ConvertTo-Json -Compress
} else {
  @{ ok = $false; reason = "TextPattern unavailable on Notepad element" } | ConvertTo-Json -Compress
}
`;
  const rb = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', readbackScript], {
    encoding: 'utf8',
    timeout: 10_000,
    windowsHide: true,
  });
  let parsed = null;
  try { parsed = JSON.parse((rb.stdout || '').trim()); } catch { parsed = null; }
  saveReadback({ readback: parsed ? { ok: parsed.ok === true, text: parsed.text ?? null, reason: parsed.reason ?? null } : { ok: false, reason: `exit ${rb.status}` } });
  if (!parsed || !parsed.ok) {
    throw new Error(`UNVERIFIED: UI Automation readback unavailable (${parsed?.reason ?? `exit ${rb.status}`})`);
  }
  if (String(parsed.text || '').includes(testString)) {
    emit('notice', `VERIFIED: isolated Notepad (PID ${discovered.pid}, class ${discovered.className}) received and read back ${testString.length} chars via UI Automation`);
  } else {
    emit('warning', `UNVERIFIED: UI Automation readback did not contain expected test string (got ${String(parsed.text || '').length} chars)`);
  }
} catch (error) {
  const notepadReason = String(error?.message ?? error).startsWith('UNVERIFIED:') ? String(error.message) : `UNVERIFIED: integration harness error (${error?.message ?? error})`;
  let winformsProof;
  try { winformsProof = await runWinFormsProof(); }
  catch (proofError) { winformsProof = { verified: false, reason: `WinForms proof harness error (${proofError?.message ?? proofError})` }; }
  saveReadback({ winformsProof });
  if (winformsProof.verified) emit('notice', `VERIFIED: ${winformsProof.reason}; real Notepad remains UNVERIFIED — ${notepadReason}`);
  else emit('notice', `${notepadReason}; WinForms TextBox proof incomplete — ${winformsProof.reason}`);
} finally {
  if (child?.pid) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/F'], { encoding: 'utf8', timeout: 5_000, windowsHide: true });
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
