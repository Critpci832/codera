# CODERA - reproducible Windows build
# Produces:  release\CODERA-Setup-<version>.exe   (NSIS installer)
#            release\win-unpacked\CODERA.exe       (unpacked app, for quick testing)
#
# Requirements: Windows 10/11 x64, Node.js 20+ (https://nodejs.org), internet access for the first `npm ci`.
# Usage (PowerShell, from the project folder):
#     powershell -ExecutionPolicy Bypass -File scripts\build-win.ps1
#     powershell -ExecutionPolicy Bypass -File scripts\build-win.ps1 -SkipTests

param([switch]$SkipTests)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

Step "Checking Node.js"
$nodeVersion = (node --version) 2>$null
if (-not $nodeVersion) { throw "Node.js is not installed. Install Node.js 20 LTS or newer from https://nodejs.org and re-run." }
Write-Host "Node $nodeVersion"

Step "Installing dependencies (npm ci)"
npm ci
if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }

Step "Generating icons and installer artwork"
node scripts/make-icons.mjs
node scripts/make-installer-art.mjs

Step "Type-checking"
npx tsc -p tsconfig.json
if ($LASTEXITCODE -ne 0) { throw "Type errors found" }

if (-not $SkipTests) {
  Step "Running engine tests"
  npx vitest run
  if ($LASTEXITCODE -ne 0) { throw "Tests failed" }

  Step "Validating course content (runs every solution; needs Python 3 on PATH for the Python course)"
  $py = Get-Command python -ErrorAction SilentlyContinue
  if ($py) { npx tsx scripts/validate-content.ts; if ($LASTEXITCODE -ne 0) { throw "Content validation failed" } }
  else { Write-Warning "Python not found on PATH - skipping content validation. (Not needed to build.)" }
}

Step "Building the app and the installer"
npm run build
node scripts/build-win.mjs
if ($LASTEXITCODE -ne 0) { throw "electron-builder failed" }

Step "Done"
Get-ChildItem release\*.exe | ForEach-Object { Write-Host ("{0}  ({1:N1} MB)" -f $_.FullName, ($_.Length / 1MB)) }
