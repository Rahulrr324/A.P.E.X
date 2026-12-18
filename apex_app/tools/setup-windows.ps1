# T-52: APEX model setup for Windows (owner-run helper).
#
# What this script does: checks that Ollama is already installed and running on loopback, runs
# `apex doctor model` (which lists installed models, benches the providers, writes the user-profile
# pool config, and prints the exact ollama pull lines), and prints the suggested settings for the
# owner's hardware (i5-12450H, RTX 2050 4GB, 24GB RAM, Windows 11).
#
# What it NEVER does: download a model, start a service, start Ollama, or write anything to the
# repository. Every command they would need to run is printed for the owner to run.
#
# Usage (from the apex_app directory, in PowerShell):
#   powershell -ExecutionPolicy Bypass -File tools\setup-windows.ps1           # dry run
#   powershell -ExecutionPolicy Bypass -File tools\setup-windows.ps1 -Write    # write the pool config

param(
    [switch]$Write,
    [switch]$SkipBench
)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$apexApp = Split-Path -Parent $here
$apexCli = Join-Path $apexApp 'bin\apex.js'

Write-Host 'APEX model setup (Windows)'
Write-Host 'This script downloads nothing and starts nothing.'
Write-Host ''

# 1) Node present (APEX itself is zero-dependency Node).
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    Write-Host 'Node.js was not found on PATH. Install Node.js 22 or later, then run this script again.'
    exit 1
}
Write-Host ("Node: " + (node --version))

# 2) Ollama: detect an ALREADY-RUNNING loopback endpoint. If it is not running, say so and print
#    the exact commands the owner can use - we never start it ourselves.
$ollamaUrl = 'http://127.0.0.1:11434/v1/models'
$ollamaRunning = $false
$models = @()
try {
    $response = Invoke-RestMethod -Uri $ollamaUrl -TimeoutSec 3 -Method Get
    $ollamaRunning = $true
    if ($response.data) { $models = @($response.data | ForEach-Object { $_.id }) }
} catch {
    $ollamaRunning = $false
}

if ($ollamaRunning) {
    Write-Host 'Ollama: RUNNING on http://127.0.0.1:11434'
    Write-Host ("Installed models (" + $models.Count + "): " + ($models -join ', '))
} else {
    Write-Host 'Ollama: NOT RUNNING on http://127.0.0.1:11434 (that is fine - nothing was started).'
    Write-Host 'If you want a local model, install Ollama from https://ollama.com and start it, then run this script again.'
}

Write-Host ''
Write-Host 'Suggested settings for an RTX 2050 (4GB VRAM):'
Write-Host '  - context 4096: set OLLAMA_CONTEXT_LENGTH=4096 before starting Ollama'
Write-Host '  - keep_alive on: the model stays loaded between requests'
Write-Host '  - general model: llama3.2:3b (a 3-4B Q4 model fits 4GB VRAM)'
Write-Host '  - classification model: qwen2.5:1.5b (a 1-2B model is enough for classification)'
Write-Host ''

# 3) The doctor: list, bench, write the user-profile config (only with -Write), print pull lines.
$doctorArgs = @('doctor', 'model')
if ($Write) { $doctorArgs += '--write' }
if ($SkipBench) { Write-Host '(the doctor benches providers as part of its run; the numbers are labelled by source)' }
Write-Host 'Running: node bin\apex.js doctor model' + $(if ($Write) { ' --write' } else { '' })
& node $apexCli @doctorArgs
if ($LASTEXITCODE -ne 0) {
    Write-Host 'The doctor reported a problem; see its output above.'
    exit $LASTEXITCODE
}

Write-Host ''
Write-Host 'Next steps you run yourself (this script never does):'
Write-Host '  ollama pull llama3.2:3b      # general model, 3-4B Q4'
Write-Host '  ollama pull qwen2.5:1.5b     # classification model, 1-2B'
Write-Host '  ollama run llama3.2:3b       # start a chat to warm the model (optional)'
Write-Host ''
Write-Host 'Then enable the tiers when you want them, one owner action each:'
Write-Host '  local thinking on    (or the LOCAL indicator in the HUD)'
Write-Host '  cloud thinking on    (or the CLOUD THINKING indicator in the HUD)'
