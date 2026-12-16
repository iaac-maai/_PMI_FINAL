# Public edition: what is and is not included

The public edition runs from this repository without any restricted material. Pages that depend on a withheld component show their normal "not available" or "input required" state; nothing is substituted or invented.

## Included and working
Landing, Projects (create/select, import, per-file authorization), Spatial View (3D baseline vs revision from an imported IFC pair), Model Intelligence screens, quantity comparison, Construction Reference Intelligence **code** (resource and duration scenarios from supplied reference data), Decision/Project Management/RACI pages, authorization and hold gates, audit logging.

## Not available in the public edition
| Capability | Why | Effect |
|---|---|---|
| Scheduling and recovery computation (programme, Gantt, recovery strategies, decision comparison) | Orchestration package and the 29 pinned R01.1.1 engines are not published (onward-transfer permission not established) | `PMI_SCHEDULING_ENABLED=0`; Construction and Decision pages show no computed programme |
| Information Intelligence R1 (findings linked to activities) | R1 source not published | Findings are not produced |
| Trained research models: SYN-03, Duration V1, GraphSAGE; synthetic Activity Duration Estimation model | Protected parameters; contributor and licence permissions pending | Predictive Intelligence shows its disclosures and refuses inference (503); no numbers |
| Intelligence Observatory explorer | Only six visuals are authorized; see `docs/images/observatory/` | Not embedded |
| BCCA / BEDEC reference data | Internal research use only / unverified | Reference cost and effort panels report "not available"; supply your own licensed data via `PMI_CFI_BCCA_MAPPING` |
| Native IFC4 mesh worker | External engine mirror not published | Mesh extraction relying on it is unavailable; behaviour not verified in this build |
| Demonstration IFC project (Multistorey) | Publication clearance not recorded (see `examples/multistorey/`) | Bring your own IFC files |
| Team portraits (About page) | Photographs are not published | The About page shows each person's initials; no image is referenced |
| Operations contract samples (Multistorey V1-V2, V1-V3) | They embed outputs of unpublished scheduling engines; permission pending | `test_operations.js` and the operations part of `test_rc13_pages.js` report SKIPPED |
| MALAGA project | HOLD | Never included |

## Tests that are not published
Components waiting for contributor permission (engines, scheduling package, Information Intelligence R1 source, Multistorey-derived samples) are held out of this build and are expected to be added only when the rights holders confirm. Protected fitted parameters, restricted third-party data and uncleared artifacts stay excluded.

Tests that need the excluded components (scheduling delivery import, Information Intelligence, predictive restoration/inference/v2/synthetic demo, visualization-binding fixtures, original-engine numerical parity) are not part of this build. They exist in the internal release record only.
