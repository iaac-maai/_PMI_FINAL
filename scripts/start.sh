#!/usr/bin/env bash
# Starts PMI on http://127.0.0.1:${PMI_BACKEND_PORT:-9303}/ . See docs/03_OPERABLE_PROTOTYPE/PUBLIC_EDITION.md
set -euo pipefail
source "$(dirname "$0")/env.sh"
mkdir -p "$RT/ifc" "$RT/programme" "$RT/profiles" "$RT/audit" "$RT/environmental"
[ -f "$RT/r05_result_not_provided.json" ] || echo '{}' > "$RT/r05_result_not_provided.json"
exec node "$APP/backend/server.js"
