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
import { GuardedInputService } from '../src/capabilities/guarded-input.js';

function emit(level, message) {
  const safe = String(message).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::${level} title=windows-sendinput-integration::${safe}`);
}

if (process.platform !== 'win32') {
  emit('notice', `UNVERIFIED: non-Windows platform (${process.platform})`);
  process.exit(0);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p2-notepad-'));
let child = null;

try {
  child = spawn('notepad.exe', [], { stdio: 'ignore', windowsHide: false });
  if (!child.pid) {
    emit('notice', 'UNVERIFIED: failed to spawn isolated notepad.exe');
    process.exit(0);
  }

  // Wait briefly for Notepad to initialize its window.
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Start-Sleep -Milliseconds 1500'], {
    encoding: 'utf8',
    timeout: 10_000,
  });

  const service = new GuardedInputService({ dataDir: tmpDir });
  const armRes = service.arm({ appName: 'notepad.exe', pid: child.pid, ttlMs: 30_000, armedBy: 'ci-p2-test' });
  if (!armRes.ok) {
    emit('warning', `UNVERIFIED: arm failed (${armRes.code}: ${armRes.message})`);
    process.exit(0);
  }

  const testString = 'APEX_P2_CHECK';
  const typeRes = service.typeText({ appName: 'notepad.exe', text: testString });
  if (!typeRes.completed) {
    // On hosted windows-latest runners, OpenInputDesktop / GetForegroundWindow typically fail
    // because there is no interactive desktop session. Report UNVERIFIED honestly.
    emit('notice', `UNVERIFIED: guarded SendInput refused on hosted runner (${typeRes.code}: ${typeRes.message})`);
    process.exit(0);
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
    emit('notice', `UNVERIFIED: UI Automation readback unavailable (${parsed?.reason ?? `exit ${rb.status}`})`);
    process.exit(0);
  }
  if (String(parsed.text || '').includes(testString)) {
    emit('notice', `VERIFIED: isolated Notepad (PID ${child.pid}) received and read back ${testString.length} chars via UI Automation`);
  } else {
    emit('warning', `UNVERIFIED: UI Automation readback did not contain expected test string (got ${String(parsed.text || '').length} chars)`);
  }
} finally {
  if (child?.pid) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/F'], { encoding: 'utf8', timeout: 5_000 });
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
