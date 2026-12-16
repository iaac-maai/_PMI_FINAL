# Orchestrator integration contract (as implemented)
Module: `pmi_information_intelligence.orchestrator` (no Streamlit import). Developer-verified only; not independently verified; not integrated-verified.

## Entry points
| Call | Returns |
|---|---|
| `run(x)` | Computes and persists an envelope. `x` = `RevisionContext` (preferred) or a repository root (`context_from_root` layout). Never raises. |
| `load_current(x)` | Stored envelope **only if** its fingerprint equals the one recomputed now; else `{"status": "STALE"/"MISSING", "errors", "identity", "changed_inputs"}` (no assessment). |
| `ensure_current(x)` | `load_current`, recomputing when STALE/MISSING. |
| `assess_active_revision(x, recompute=False)` | `api_view(...)` - the stable backend view below. |

## Inputs (`RevisionContext`)
Required: `project_label`, `baseline_ifc`, `revised_ifc` (paths), `changes_path` (comparison engine output, `scripts/detect_changes.py` format), `store_dir`.
Optional: `activity_record` (CSV columns `id,activity,predecessors,quantity_types`), `explicit_map` (JSON list of `{global_id, activity_id, provenance}`; records without provenance are rejected), `baseline_name`, `revised_name`, `project_id`.
The comparison output must carry `original_sha256`/`revised_sha256` (added to `detect_changes.compare`) or, for older outputs, pass a GlobalId cross-check against both IFC files. A comparison belonging to another pair makes the status FAILED; timestamps are not used.
Assessment engine input/output schemas (unchanged): `schemas/input.schema.json`, `schemas/output.schema.json`. The orchestrator builds that input internally.

## Output (`api_view`)
`status` (OK | FAILED | STALE | MISSING), `stale`, `errors[]`, `project{project_id,label}`, `revision{revision_id,baseline_sha256,revised_sha256,fingerprint}`, `source_evidence{comparison_binding{basis,verified,problems}, comparison_sha256, ifc_extraction}`, `result{assessment_identity, changed_elements, potential_requirements, riba_impacts, affected_activities, relationships, outstanding_approvals, limitations, evidence_status, diagnostics}`, `activity_associations{explicit, potential_type_based, unresolved, notes}`, `unresolved[]`.
- RIBA: `riba_impacts[]` (stage 3/4/5 flagged `priority_stage`), potential only; `activity_id` is set only from an explicit record. Time/cost/carbon `NOT ASSESSED`. Requirements `RULE_DERIVED_POTENTIAL`, `NOT APPROVED`.
- `potential_type_based` entries: `basis=TYPE_LEVEL_POTENTIAL_ASSOCIATION`, `status=POTENTIAL - NOT AN ELEMENT-SPECIFIC ASSIGNMENT`. They never enter the assessment as assignments, affected activities or dependencies.
- IFC evidence per changed element and revision (read-only): materials, quantities, properties, spatial containment, explicit `IfcRelConnectsElements`; absent = `NOT PRESENT IN IFC`; unreadable = `EXTRACTION UNAVAILABLE`. Nothing inferred. Supported element scope of the rules: IfcColumn, IfcBeam, IfcSlab, IfcFooting.

## Fingerprint (stale protection)
SHA-256 over: project id, baseline/revised IFC hashes, comparison hash, activity record hash, explicit map hash, engine identity (module source + schemas + default rule set + orchestrator). Any change invalidates the stored assessment.

## Persistence, dependencies, execution
Writes `<store_dir>/current.json` (one envelope; the caller chooses `store_dir`; per-project directories recommended). Python >=3.10; `jsonschema`, `ifcopenshell` (>=0.8; evidence extraction and comparison). No network, no environment variables, no fixed repository root when a `RevisionContext` is used.
```
from pmi_information_intelligence import orchestrator as o
ctx = o.RevisionContext(project_label=..., baseline_ifc=..., revised_ifc=..., changes_path=..., store_dir=..., activity_record=...)
view = o.assess_active_revision(ctx)        # or o.run(ctx) for the full envelope
```
Absent project records (progress, milestones, stakeholders, RIBA activity-stage map) are not fabricated; they surface as unresolved. Downstream (Decision Intelligence, scheduling, cost, carbon, Graph Intelligence): no contract implemented here.
