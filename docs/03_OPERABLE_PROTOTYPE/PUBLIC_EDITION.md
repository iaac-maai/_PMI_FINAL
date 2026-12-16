# Public edition: what is and is not included

The repository publishes the PMI application (frozen release candidate RC15 Global RC3) with every component that the consolidated approvals of Nandini Sunil Rathod, Chloe Hraibeh and Ahmed Belahcen (16 December 2026, see [release/PUBLICATION_APPROVALS_20261216.md](../../release/PUBLICATION_APPROVALS_20261216.md)) allow. Where a trained artifact or a licensed dataset cannot be published, the implementation code, interface and reproduction instructions are kept and the component reports "not available" until the artifact is supplied. Nothing is substituted or invented.

## Included and working
| Area | Where |
|---|---|
| Frontend (landing, Projects, Spatial View, Model Intelligence, Construction, Predictive, Decision, Project Management, RACI, About) | `app/frontend/` |
| Backend, IFC store and per-file authorization, comparison, quantities, mesh, graph, audit | `app/backend/`, `app/engine/`, `app/ifc4_workers/` |
| 29 pinned computational engines (byte-identical, hash-checked) | `pmi_core/` |
| Scheduling orchestration: CPM and CP-SAT, recovery strategy generation and evaluation, cost, programme | `app/orchestration/`, `app/generation_inputs/` |
| Information Intelligence R1 | `app/backend/vendor/ii_r1/` |
| Construction Reference Intelligence (resource and duration scenarios; reference-cost bases) | `app/backend/src/cfi/` |
| Environmental Intelligence integration (bridge, contract, schema, stub-driven tests) | `app/backend/src/environmental_*` |
| Decision Intelligence, programme editing, RACI, project management | `app/backend/src/`, `app/registry/` |
| Predictive Intelligence: synthetic Activity Duration Estimation (generated data, model and training script) | `app/predictive_v3/` |
| Predictive Intelligence: research-inference adapters and SYN-03 interface code | `app/backend/src/research_*.js`, `app/inference/syn03/` |
| Intelligence Observatory source (page, scripts, styles) and the six authorised visuals | `app/observatory_delivery/`, `docs/images/observatory/` |
| Synthetic Multistorey IFC models V1-V3 and operations contract samples | `examples/multistorey/ifc/`, `app/contract/` |
| Tests | `app/backend/test/`, `app/frontend/tests/`, `app/registry/test/` |

## Present as code or interface, artifact not published
| Component | Not published | Effect | How to reproduce |
|---|---|---|---|
| SYN-03 (MLP + GraphSAGE) | fitted models, fixtures, evidence | `/v1/research/predictive/models/syn-03/*` refuses with 503 | place a hash-matching package in `PMI_SYN03_DIR`; see `app/inference/README.md` |
| Duration V1 | trained weights, preprocessing, baselines, fixtures | refuses with 503 | place the owner's package in `PMI_DURATION_V1_DIR`; see `app/inference/README.md` |
| Predictive V2 overrun candidate | validation record and the DSLIB data | training script only | `app/predictive_v2/train_overrun.py` with your licensed copy in `PMI_DSLIB_DIR` |
| Observatory explorer data | research results file (`data/research.js`, includes Cambridge numerical results) | explorer page is not embedded | see `app/observatory_delivery/README.md` |
| BCCA / BEDEC / ITeC reference data | licensed catalogue data | reference cost and effort panels show "not available" | point `PMI_CFI_BCCA_MAPPING` / `PMI_CFI_BEDEC_LIBRARY` at your licensed data |
| Environmental Intelligence engine package (E01) | engine package not in this repository | assessment route refuses until `PMI_ENV_PACKAGE_ROOT` is set | bridge and contract tests run against the included stub |
| R05 controlled result | restricted result file | R05 comparison route unavailable | `PMI_R05_RESULT_PATH` |

## Never published
Credentials, private configuration, internal authorization and incident records, MALAGA project files, Cambridge research artifacts and results, team portraits (the About page shows initials), development backups and previous releases.

## Tests that skip in the public edition
Tests that compare against the protected artifacts above skip with the stated reason (SYN-03, Duration V1, Predictive V2 validation, the Observatory research file, the restricted R05 result, the earlier Information Intelligence package). Skips are counted in the results.
