#!/usr/bin/env bash
# Runs the backend and frontend test suites. Exits non-zero if anything fails.
set -uo pipefail
source "$(dirname "$0")/env.sh"
export PMI_ENV_PYTHON="$PY"   # tests drive the environmental stub package
status=0
# scheduling_response_map checks the DISABLED-by-default behaviour, so it runs with the flag unset; everything else runs with scheduling enabled.
(cd "$APP/backend" && node --test --test-concurrency=1 $(ls test/*.test.js | grep -v scheduling_response_map)) || { echo "BACKEND TESTS FAILED"; status=1; }
(cd "$APP/backend" && env -u PMI_SCHEDULING_ENABLED node --test test/scheduling_response_map.test.js) || { echo "BACKEND TESTS FAILED (scheduling_response_map)"; status=1; }
fails=0
for t in "$APP"/frontend/tests/test_*.js; do node "$t" >/dev/null 2>&1 || { echo "FRONTEND FAIL $t"; fails=$((fails+1)); }; done
echo "frontend failures: $fails"
[ "$fails" -eq 0 ] || status=1
exit $status
