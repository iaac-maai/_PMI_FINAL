# Sourced by start.sh and test.sh: the application environment for a local checkout (no secrets, no personal paths).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP="$ROOT/app"; RT="$ROOT/runtime_data"
vp() { if [ -x "$1/bin/python" ]; then echo "$1/bin/python"; else echo "$1/Scripts/python.exe"; fi; }
PY="$(vp "$ROOT/.venv")"; PYS="$(vp "$ROOT/.venv-sched")"
export PMI_RUNTIME_ENVIRONMENT=isolated-test PMI_TEST_ENVIRONMENT_ID=PMI-PUBLIC-EDITION
export PMI_BACKEND_PORT="${PMI_BACKEND_PORT:-9303}"
export PMI_FRONTEND_ROOT="$APP/frontend" PMI_IFC_STORE_DIR="$RT/ifc" PMI_PROGRAMME_STORE_DIR="$RT/programme"
export PMI_PROFILE_STORE_DIR="$RT/profiles" PMI_AUDIT_DIR="$RT/audit" PMI_ENV_STORE_DIR="$RT/environmental"
export PMI_REGISTRY_PATH="$APP/registry/registry_production.json" PMI_R05_RESULT_PATH="$RT/r05_result_not_provided.json"
export PMI_COMPARE_PYTHON="$PY" PMI_GRAPH_PYTHON="$PY" PMI_II_PYTHON="$PY" PMI_ENV_PYTHON="$RT/NOT_CONFIGURED/python"
export PMI_REFERENCE_ALLOW_SYNTHETIC_REGISTRY=1 PMI_SOLVER_TIME_LIMIT=180
export PMI_SCHEDULING_ENABLED=1 PMI_SCHEDULING_PYTHON="$PYS" PMI_ORCHESTRATION_DIR="$APP/orchestration" PMI_ENGINES_DIR="$ROOT/pmi_core"
export PMI_GENERATION_INPUTS_DIR="$APP/generation_inputs"
export PMI_IFC4_ENGINE_DIR="$APP/ifc4_workers/engine_mirror/outputs/pmi_integrated_development_20261202/ifc"
export PMI_IFC4_MESH_RUNNER="$APP/ifc4_workers/run_native_single_mesh.py"
export PMI_IFC4_MESH_RUNNER_SHA256=c3782e1eafb4381dc5d2dcfef0cc3ff80cdad447717ee1aa6b58fc1995ed2109
export PMI_SYNTHETIC_DEMO_DIR="$APP/predictive_v3"
# Not configured in the public edition (artifacts not published): PMI_SYN03_DIR, PMI_DURATION_V1_DIR, PMI_OBSERVATORY_DIR, PMI_PREDICTIVE_V2_DIR,
# PMI_CFI_BCCA_MAPPING, PMI_CFI_BEDEC_LIBRARY. Unconfigured components refuse with 503 / "not available".
