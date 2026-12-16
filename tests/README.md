# tests/

The automated tests live beside the code they test, to keep the application self-contained:
- `app/backend/test/` (Node test runner), `app/frontend/tests/` (Node scripts), `app/registry/test/`.

Run everything with `scripts/test.sh` (see [installation](../docs/03_OPERABLE_PROTOTYPE/INSTALLATION.md)). Result in this build: backend 387 tests, 370 pass, 0 fail, 17 skipped; frontend 24 of 24 scripts. Counts belong to this scope only and must not be added to the historical counts in [release/VALIDATION_SUMMARY.md](../release/VALIDATION_SUMMARY.md).
