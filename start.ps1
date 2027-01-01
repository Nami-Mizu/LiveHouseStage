#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = $PSScriptRoot
Set-Location -LiteralPath $root
try {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
  # Keep the default console encoding when this host does not allow changing it.
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '[LiveHouseStage] Node.js 26 or newer is required. Install it from https://nodejs.org/' -ForegroundColor Red
  exit 1
}

$launcherArgs = @($args)
if ($launcherArgs.Count -eq 0) {
  $launcherArgs = @('web')
}
& node (Join-Path $root 'scripts\start.mjs') @launcherArgs
$code = $LASTEXITCODE
if ($code -ne 0 -and $Host.Name -eq 'ConsoleHost') {
  Write-Host ''
  Write-Host "[LiveHouseStage] The launcher exited with code $code." -ForegroundColor Red
  Read-Host 'Press Enter to close' | Out-Null
}
exit $code
