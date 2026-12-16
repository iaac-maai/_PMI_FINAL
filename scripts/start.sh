#!/usr/bin/env bash
# Starts PMI on http://127.0.0.1:${PMI_BACKEND_PORT:-9303}/ . Public edition: see docs/03_OPERABLE_PROTOTYPE/PUBLIC_EDITION.md
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP="$ROOT/app"; RT="$ROOT/runtime_data"
mkdir -p "$RT/ifc" "$RT/programme" "$RT/profiles" "$RT/audit" "$RT/environmental"
[ -f "$RT/r05_result_not_provided.json" ] || echo '{}' > "$RT/r05_result_not_provided.json"
if [ -x "$ROOT/.venv/bin/python" ]; then PY="$ROOT/.venv/bin/python"; else PY="$ROOT/.venv/Scripts/python.exe"; fi
export PMI_RUNTIME_ENVIRONMENT=isolated-test PMI_TEST_ENVIRONMENT_ID=PMI-PUBLIC-EDITION
export PMI_BACKEND_PORT="${PMI_BACKEND_PORT:-9303}"
export PMI_FRONTEND_ROOT="$APP/frontend" PMI_IFC_STORE_DIR="$RT/ifc" PMI_PROGRAMME_STORE_DIR="$RT/programme"
export PMI_PROFILE_STORE_DIR="$RT/profiles" PMI_AUDIT_DIR="$RT/audit" PMI_ENV_STORE_DIR="$RT/environmental"
export PMI_REGISTRY_PATH="$APP/registry/registry_production.json" PMI_R05_RESULT_PATH="$RT/r05_result_not_provided.json"
export PMI_COMPARE_PYTHON="$PY" PMI_GRAPH_PYTHON="$PY" PMI_ENV_PYTHON="$RT/NOT_CONFIGURED/python"
export PMI_REFERENCE_ALLOW_SYNTHETIC_REGISTRY=1 PMI_SCHEDULING_ENABLED=0
exec node "$APP/backend/server.js"
