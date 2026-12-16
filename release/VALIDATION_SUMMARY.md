# Validation summary

As of the supplied 14 December 2026 team update, RC6 is reported independently accepted within eligible scope; both Multistorey walkthroughs complete. 

| Evidence | Status |
|---|---|
| Information Intelligence standalone | Historical report: 37 repository tests passed; standalone 35 passed, 2 skipped |
| Graph R2 | Historical report: 38 passed; structured representation only |
| Six recovery alternatives | Reported independently computationally verified |
| RC6 integrated interface | Reported accepted within eligible scope |
| RC7 live execution | Pending |

These counts belong to different scopes and must not be added into one release pass count. Historical reports do not establish final UI status propagation.

## RC7 gate
Verify 29 engine hashes before/after, actual IFC quantity-to-builder execution, calendar/resource constraints, independent reference comparison, all six recovery options, programme separation, missing-input behaviour and clean execution. Record exact candidate identity, commands, results, skips and independent verdict. No tests were run in preparing this document.


## This repository build
Repository hygiene checks (secret scan, personal-path scan, file-size check, link and image check) are in `FINAL_SUBMISSION_AUDIT.md`. The application checks for this build are in the next section.

## Public edition checks (16 December 2026)
Run by the release owner on a single clean clone of the final commit: manifest check, 29-engine check, install of both environments, launch, page and Multistorey workflow walkthrough, `scripts/test.sh` (exit 0): backend 387 tests, 370 pass, 0 fail, 17 skipped (the protected-artifact tests); frontend 24 of 24 scripts. See the final report for the commit hash. Not done: macOS/Linux run, independent verification of this build.
