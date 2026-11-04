# Build the frontend, seed the database once, and serve everything on port 8000.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location "$Root\frontend"
if (-not (Test-Path node_modules)) { npm install }
npm run build
Set-Location "$Root\backend"
if (-not (Test-Path .venv)) { python -m venv .venv }
& .\.venv\Scripts\Activate.ps1
pip install -q -r requirements.txt
if (-not (Test-Path haos.db)) { python -m haos.seed }
if (-not $env:HAOS_SECRET) { $env:HAOS_SECRET = "haos-local-demo" }
Write-Host "HAOS is running at http://localhost:8000"
uvicorn haos.api.main:app --port 8000
