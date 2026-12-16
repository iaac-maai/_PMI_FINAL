#!/usr/bin/env bash
# Verifies release/SHA256SUMS.txt against the files of this checkout.
set -euo pipefail
cd "$(dirname "$0")/.."
sha256sum -c release/SHA256SUMS.txt --quiet && echo "manifest OK"
