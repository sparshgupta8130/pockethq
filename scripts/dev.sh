#!/usr/bin/env bash
# Boot PocketHQ locally. Defaults to the OFFLINE engine so it runs with zero API keys.
#   ./scripts/dev.sh                 # offline demo
#   HQ_ENGINE=auto ./scripts/dev.sh  # use real providers if installed/authed
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d .venv ]; then
  echo "→ creating .venv (needs uv: https://docs.astral.sh/uv/)"
  uv venv .venv
  VIRTUAL_ENV=.venv uv pip install fastapi 'uvicorn[standard]'
fi

export HQ_ENGINE="${HQ_ENGINE:-offline}"
export HQ_WEB_TOKEN="${HQ_WEB_TOKEN:-dev-token}"
echo "→ token: $HQ_WEB_TOKEN   ·   open http://127.0.0.1:${HQ_WEB_PORT:-8000}/"
exec .venv/bin/python -m backend.server
