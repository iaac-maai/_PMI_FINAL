#!/usr/bin/env bash
# Creates .venv with the exact locked Python dependencies. Node needs no packages (no npm dependencies).
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-python3.12}"
"$PY" -m venv .venv
if [ -x .venv/bin/python ]; then VP=.venv/bin/python; else VP=.venv/Scripts/python.exe; fi
"$VP" -m pip install -r requirements.lock.txt
echo "Installed. Start with: scripts/start.sh"
