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
Run by the release owner on a staged copy: install from `requirements.lock.txt` into a fresh `.venv`: passed; launch and page walkthrough (landing, Projects, Spatial, Model, Construction, Predictive, Decision, Project Management, RACI, About) on a fresh store: all pages rendered with no console error or failed request; `scripts/test.sh`: backend 331 tests, 325 pass, 0 fail, 6 skipped; frontend 24 of 24. Not done: run on macOS/Linux, full IFC walkthrough (no IFC model is published), independent verification of this staged copy (handover to Codex pending), 29-engine hash check (engines not published). These counts are for this scope only.
