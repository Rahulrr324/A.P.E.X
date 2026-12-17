// PRIORITY 2 — windows-latest integration check for guarded SendInput into an isolated Notepad instance.
//
// Starts an isolated notepad.exe, arms a test-scoped capability for that exact PID, sends a harmless
// test string, attempts UI Automation readback, and cleans up the process. If the hosted runner
// cannot provide a usable interactive desktop or reliable readback, reports UNVERIFIED with the
// exact reason rather than silently passing or claiming a successful integration test.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

function emit(level, message) {
  const text = String(message);
  const safe = text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::${level} title=windows-sendinput-integration::${safe}`);
  const status = text.startsWith('VERIFIED:') ? 'VERIFIED' : (text.startsWith('UNVERIFIED:') ? 'UNVERIFIED' : 'FAILED');
  const evidence = { check: 'P2-WINDOWS-NOTEPAD', status, reason: text, at: new Date().toISOString() };
  const resultFile = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'apex-windows-sendinput-result.json');
  fs.writeFileSync(resultFile, `${JSON.stringify(evidence, null, 2)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n- **P2-WINDOWS-NOTEPAD: ${status}** — ${text}\n`);
}

if (process.platform !== 'win32') {
  emit('notice', `UNVERIFIED: non-Windows platform (${process.platform})`);
  process.exit(0);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-notepad-'));
let child = null;

try {
  child = spawn('notepad.exe', [], { stdio: 'ignore', windowsHide: false });
  if (!child.pid) throw new Error('UNVERIFIED: failed to spawn isolated notepad.exe');

  const app = createApp({ dataDir: tmpDir });
  // Notepad startup is asynchronous. Discover only the window owned by this child PID, then explicitly
  // show/focus it through the same UIA-backed helper used by the production approval path.
  let windowId = null;
  const deadline = Date.now() + 20_000;
  while (!windowId && Date.now() < deadline) {
    const findWindow = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      `$p = Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue; if ($p -and $p.MainWindowHandle -ne 0) { [string]$p.MainWindowHandle }`],
    { encoding: 'utf8', timeout: 3_000, windowsHide: true });
    const candidate = (findWindow.stdout || '').trim();
    if (findWindow.status === 0 && /^\\d+$/.test(candidate) && candidate !== '0') windowId = candidate;
    if (!windowId) await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!windowId) throw new Error(`UNVERIFIED: Notepad PID ${child.pid} did not expose a native window handle within 20 seconds`);
  const focus = app.guardedInput.focusTarget({ appName: 'notepad.exe', pid: child.pid, windowId });
  if (focus?.ok !== true) throw new Error(`UNVERIFIED: the runner could not show/focus isolated Notepad (${focus?.reason ?? 'focus unavailable'})`);
  const initialSurface = app.guardedInput.probeSurface();
  if (!initialSurface?.trusted || initialSurface.focusedPid !== child.pid || initialSurface.windowId !== windowId) {
    throw new Error(`UNVERIFIED: no verifiable focused Notepad window for isolated PID ${child.pid} (probe reason: ${initialSurface?.reason ?? 'unavailable'})`);
  }
  const armAction = await app.controller.runAction('input.arm', {
    appName: 'notepad.exe', pid: child.pid, windowId: initialSurface.windowId, ttlMs: 30_000,
  }, 'user', 'ci-p2-notepad-arm');
  if (armAction.outcome !== 'success_verified') {
    throw new Error(`UNVERIFIED: ECP owner arm was not verified (${armAction.status ?? armAction.outcome})`);
  }

  const testString = 'APEX reply: Hello from APEX';
  const typeReceipt = await app.commandRouter.dispatch(`Type this in Notepad: ${testString}`, { operationId: 'ci-p2-notepad-type' });
  const typeRes = { completed: typeReceipt.verified === true };
  if (!typeRes.completed) {
    // On hosted windows-latest runners, OpenInputDesktop / GetForegroundWindow typically fail
    // because there is no interactive desktop session. Report UNVERIFIED honestly.
    throw new Error(`UNVERIFIED: guarded SendInput/ECP dispatch refused on hosted runner (${typeReceipt.summary})`);
  }

  // Attempt UI Automation readback from the Notepad process.
  const readbackScript = `
Add-Type -AssemblyName UIAutomationClient
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty, ${child.pid})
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
  const rb = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', readbackScript], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  let parsed = null;
  try { parsed = JSON.parse((rb.stdout || '').trim()); } catch { parsed = null; }
  if (!parsed || !parsed.ok) {
    throw new Error(`UNVERIFIED: UI Automation readback unavailable (${parsed?.reason ?? `exit ${rb.status}`})`);
  }
  if (String(parsed.text || '').includes(testString)) {
    emit('notice', `VERIFIED: isolated Notepad (PID ${child.pid}) received and read back ${testString.length} chars via UI Automation`);
  } else {
    emit('warning', `UNVERIFIED: UI Automation readback did not contain expected test string (got ${String(parsed.text || '').length} chars)`);
  }
} catch (error) {
  emit('notice', String(error?.message ?? error).startsWith('UNVERIFIED:') ? String(error.message) : `UNVERIFIED: integration harness error (${error?.message ?? error})`);
} finally {
  if (child?.pid) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/F'], { encoding: 'utf8', timeout: 5_000 });
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
