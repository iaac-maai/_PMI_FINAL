#!/usr/bin/env bash
# Runs the backend and frontend test suites. Exits non-zero if anything fails.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
if [ -x "$ROOT/.venv/bin/python" ]; then PY="$ROOT/.venv/bin/python"; else PY="$ROOT/.venv/Scripts/python.exe"; fi
export PMI_COMPARE_PYTHON="$PY" PMI_ENV_PYTHON="$PY" PMI_GRAPH_PYTHON="$PY" PMI_II_PYTHON=
status=0
(cd "$ROOT/app/backend" && node --test --test-concurrency=1 "test/*.test.js") || { echo "BACKEND TESTS FAILED"; status=1; }
fails=0
for t in "$ROOT"/app/frontend/tests/test_*.js; do node "$t" >/dev/null 2>&1 || { echo "FRONTEND FAIL $t"; fails=$((fails+1)); }; done
echo "frontend failures: $fails"
[ "$fails" -eq 0 ] || status=1
exit $status
