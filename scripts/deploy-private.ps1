<#
.SYNOPSIS
  Builds the private NFC controls (editor) and publishes it to D:\services\nfc-web\ on server-pc.

.DESCRIPTION
  npm run deploy:private (from PowerShell, never Git Bash).

  1. Builds dist\private (NFC_TARGET=private: runner + editor).
  2. Checks it really is the private build (scripts/check-dist.mjs private).
  3. Mirrors dist\private into the target folder, replacing that folder's contents only.

  `tailscale serve` serves the folder at /nfc on port 8445 (tailnet only, never
  Funnel). That handler is set once by the main session, not by this script:
    tailscale serve --bg --https=8445 --set-path=/nfc D:\services\nfc-web
  This script never touches tailscale.

.PARAMETER Target
  Folder to publish into. Default D:\services\nfc-web.
#>
param(
  [string]$Target = "D:\services\nfc-web"
)

$ErrorActionPreference = "Stop"

if ($env:MSYSTEM) {
  throw "Run this from PowerShell, not Git Bash: MSYS rewrites path-like values and breaks the build."
}
if ((Split-Path -Leaf $Target) -ne "nfc-web") {
  throw "Refusing to publish into '$Target': the target folder must be named nfc-web."
}

$repo = Split-Path -Parent $PSScriptRoot
Push-Location $repo
try {
  Write-Host "Building the private NFC controls..."
  node scripts/build.mjs private
  if ($LASTEXITCODE -ne 0) { throw "build failed ($LASTEXITCODE)" }

  node scripts/check-dist.mjs private
  if ($LASTEXITCODE -ne 0) { throw "dist\private is not a private build" }

  $dist = Join-Path $repo "dist\private"
  if (-not (Test-Path (Join-Path $dist "embed\v1.js"))) { throw "dist\private\embed\v1.js is missing" }

  New-Item -ItemType Directory -Force -Path $Target | Out-Null
  Write-Host "Publishing dist\private to $Target (mirror: replaces that folder's contents only)..."
  robocopy $dist $Target /MIR /NJH /NJS /NP /NFL /NDL | Out-Null
  # robocopy: 0-7 are success codes (files copied / extras removed), 8+ are failures.
  if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }
  $global:LASTEXITCODE = 0

  $count = (Get-ChildItem -Recurse -File $Target | Measure-Object).Count
  Write-Host "Done: $count files in $Target (served at :8445/nfc/ once the serve handler exists)."
}
finally {
  Pop-Location
}
