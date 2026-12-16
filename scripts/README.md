# scripts/

Installation, launch and test scripts for the application (see [installation guide](../docs/03_OPERABLE_PROTOTYPE/INSTALLATION.md)).

| Script | Purpose |
|---|---|
| `install.cmd` / `install.sh` | create `.venv` from `requirements.lock.txt` |
| `start.cmd` / `start.sh` | launch on http://127.0.0.1:9303/ with local runtime data |
| `test.sh` | backend and frontend test suites (non-zero exit on any failure) |
| `verify_manifest.sh` | checks `release/SHA256SUMS.txt` against the checkout |

No secrets and no personal paths. The `.sh` scripts have not been run on macOS/Linux.
