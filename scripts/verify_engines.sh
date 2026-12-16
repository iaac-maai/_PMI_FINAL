#!/usr/bin/env bash
# Verifies the 29 pinned engine files in pmi_core/ against app/orchestration/pmi_orchestration/ENGINE_IDENTITIES.sha256.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/pmi_core"
tr -d '\r' < "$ROOT/app/orchestration/pmi_orchestration/ENGINE_IDENTITIES.sha256" | sha256sum -c --quiet && echo "29 engine files OK"
