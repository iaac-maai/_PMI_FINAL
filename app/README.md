# app/ — PMI integrated application (public edition)

Final frontend and backend of **PMI — Project Management Intelligence**, delivered by Nandini Sunil Rathod from the frozen release candidate **RC15 Global RC3** (16 December 2026). This is the *public edition*: it contains every component cleared by the consolidated approvals of 16 December 2026. Components whose trained artifacts or licensed data are not published keep their code and report "not available"; see [docs/03_OPERABLE_PROTOTYPE/PUBLIC_EDITION.md](../docs/03_OPERABLE_PROTOTYPE/PUBLIC_EDITION.md).

| Folder | Content |
|---|---|
| `backend/` | Node.js server (no npm dependencies), IFC comparison, quantities, Construction Reference Intelligence (CFI) engine, stores, authorization gates, tests |
| `frontend/` | Static no-build interface (landing, Projects, Spatial View, Model Intelligence, Construction/Predictive/Decision Intelligence, Project Management, RACI), three.js r170 (MIT), tests |
| `engine/` | Python IFC comparison and downstream helpers |
| `registry/`, `integration/` | Output-object registry and result adapter, with tests |
| `contract/` | Synthetic `TESTONLY` JSON contract samples used by the frontend tests |

Install and launch: [docs/03_OPERABLE_PROTOTYPE/INSTALLATION.md](../docs/03_OPERABLE_PROTOTYPE/INSTALLATION.md). Status: [release/INTEGRATION_STATUS.md](../release/INTEGRATION_STATUS.md). No reuse licence is granted ([RIGHTS.md](../RIGHTS.md)).
| `orchestration/` | Scheduling orchestration: CPM, CP-SAT, recovery strategies, pinned engine identities |
| `generation_inputs/` | Hypothetical assumptions, rates, generation authorization and standing admission records, approval transcriptions |
| `ifc4_workers/` | IFC4 mesh and engine workers |
| `inference/` | SYN-03 interface code (fitted models not published); see its README |
| `predictive_v2/`, `predictive_v3/` | Overrun training script; synthetic demonstration model and dataset |
| `observatory_delivery/` | Observatory source (research data not published) |
| `viz_r05/`, `contract/` | Visualisation fixtures; operations contract samples |
