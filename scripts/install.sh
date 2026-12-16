#!/usr/bin/env bash
# Creates .venv (IFC, quantities, Information Intelligence) and .venv-sched (CP-SAT scheduling) from exact lockfiles. Node needs no packages.
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PYTHON:-python3.12}"
vp() { if [ -x "$1/bin/python" ]; then echo "$1/bin/python"; else echo "$1/Scripts/python.exe"; fi; }
"$PY" -m venv .venv;       "$(vp .venv)" -m pip install -r requirements.lock.txt
"$PY" -m venv .venv-sched; "$(vp .venv-sched)" -m pip install -r requirements-scheduling.lock.txt
echo "Installed. Start with: scripts/start.sh"
