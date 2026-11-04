#!/usr/bin/env bash
# Build the frontend, seed the database once, and serve everything on port 8000.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/frontend"
[ -d node_modules ] || npm install
npm run build
cd "$ROOT/backend"
if [ ! -d .venv ]; then python3 -m venv .venv; fi
source .venv/bin/activate
pip install -q -r requirements.txt
[ -f haos.db ] || python -m haos.seed
export HAOS_SECRET="${HAOS_SECRET:-haos-local-demo}"
echo "HAOS is running at http://localhost:8000"
uvicorn haos.api.main:app --port 8000
