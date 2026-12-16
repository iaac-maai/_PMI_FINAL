"""Orchestration: validated input -> deterministic assessment document. Pure function, no I/O, no randomness,
no clock: the same input and rule set always give byte-identical output."""
from __future__ import annotations

import copy
import json

from . import activity_mapping, construction_requirements, element_mapping, milestones, progress, riba, stakeholders
from .contracts import MODULE_VERSION, OUTPUT_SCHEMA_VERSION, stable_id
from .rules import default_rules
from .validation import validate_input

LIMITATIONS = [
    "Rule-derived requirements are POTENTIAL requirements; none is an approved engineering consequence.",
    "Supported scope is limited to IfcColumn, IfcBeam, IfcSlab and IfcFooting (reinforced-concrete). No universal IFC coverage.",
    "No structural connectivity, load transfer or adequacy is inferred from geometric contact.",
    "No durations, productivity rates, resource capacities, delays, costs or carbon values are inferred. Time, cost and carbon impact are NOT ASSESSED.",
    "Missing information is preserved as INPUT REQUIRED / MAPPING UNRESOLVED / NOT ASSESSED and is never treated as zero impact.",
    "RIBA stage association is qualitative and distinct from contractual construction sequencing.",
    "Stakeholder 'role visibility' is descriptive; access control is not implemented or enforced by this module.",
    "Approval authority is taken only from explicit register assignment, never from job title.",
    "A preferred strategy or rule output is not an authorized programme revision.",
    "Existing machine-learning models (Duration V1, SYN-03, Cambridge EXP01) are not used by this module.",
]

EVIDENCE_STATUS = {
    "evidence_maturity": "Rule-based, developer-authored proposal (documented rules; no historical-data basis)",
    "computational_qualification": "Developer-tested only; independent qualification pending (QUALIFICATION PENDING)",
    "operational_availability": "Controlled-fixture functionality only; integration with the PMI application not established",
    "display_release_permission": "Proposed; subject to existing display and release restrictions (not expanded by this module)",
}


def assess(doc: dict, rules: dict | None = None) -> dict:
    """Assess a validated input document. Raises InputValidationError on invalid input."""
    validate_input(doc)
    doc = copy.deepcopy(doc)
    rules = rules or default_rules()
    rev = doc["model_revision"]
    g = lambda k: doc.get(k) or []
    rels = activity_mapping.RelationshipSet()

    elements = [element_mapping.interpret(e) for e in sorted(g("changed_elements"), key=lambda e: e["global_id"])]
    reqs, unresolved = construction_requirements.derive(elements, rules, rev["revision_id"])
    reqs = construction_requirements.merge_manual(reqs, g("construction_requirements"), {e["global_id"] for e in elements})
    for r in reqs:
        rels.add("ELEMENT_REQUIREMENT", r["global_id"], r["requirement_id"],
                 "RULE_DERIVED" if r["derived_by_rules"] else "MANUALLY_SUPPLIED")

    activities = sorted(g("activity_register"), key=lambda a: a["activity_id"])
    unresolved += activity_mapping.map_requirements_to_activities(reqs, activities, rels)
    req_act: dict[str, list[str]] = {}
    act_req: dict[str, list[str]] = {}
    for rel in rels.of("REQUIREMENT_ACTIVITY"):
        req_act.setdefault(rel["source_id"], []).append(rel["target_id"])
        act_req.setdefault(rel["target_id"], []).append(rel["source_id"])

    responsible, resp, outstanding, un_s = stakeholders.assign(reqs, g("stakeholder_register"), rels)
    unresolved += un_s
    impacts, un_r = riba.assess(reqs, req_act, (doc.get("riba_configuration") or {}).get("activity_stage_map", []),
                                rules["riba_rules"], responsible, rels)
    unresolved += un_r
    ms = milestones.affected(g("milestone_register"), act_req, rels)
    prog = progress.implications(list(act_req), progress.latest_progress(g("construction_progress")), act_req)

    amap = {a["activity_id"]: a for a in activities}
    affected = [{"activity_id": a, "description": amap[a].get("description"), "requirement_ids": sorted(rids),
                 "element_ids": sorted({r["global_id"] for r in reqs if r["requirement_id"] in rids}),
                 "predecessors": amap[a].get("predecessors", []), "successors": amap[a].get("successors", []),
                 "duration_impact": "NOT ASSESSED"} for a, rids in sorted(act_req.items())]
    for e in elements:
        e["requirement_ids"] = sorted(r["requirement_id"] for r in reqs if r["global_id"] == e["global_id"])

    unresolved = sorted({json.dumps(u, sort_keys=True) for u in unresolved})
    out = {
        "schema_version": OUTPUT_SCHEMA_VERSION,
        "assessment_identity": {
            "assessment_id": stable_id("ASM", doc["project_context"]["project_id"], rev["revision_id"], rules["rule_set_id"],
                                       rules["rule_set_version"], *[r["requirement_id"] + r["requirement_status"] for r in reqs]),
            "module_version": MODULE_VERSION, "rule_set_id": rules["rule_set_id"],
            "rule_set_version": rules["rule_set_version"], "method": "deterministic rule-based information processing (no ML)"},
        "source_revision": {"project_id": doc["project_context"]["project_id"], **rev},
        "changed_elements": elements, "potential_requirements": reqs, "affected_activities": affected,
        "progress_implications": prog, "riba_impacts": impacts, "affected_milestones": ms,
        "stakeholder_responsibilities": resp, "outstanding_approvals": outstanding,
        "unresolved_mappings": [json.loads(u) for u in unresolved],
        "evidence_status": dict(EVIDENCE_STATUS), "limitations": list(LIMITATIONS),
        "relationships": rels.all(),
        "diagnostics": {"duplicate_relationships_suppressed": rels.duplicates_suppressed,
                        "time_impact": "NOT ASSESSED", "cost_impact": "NOT ASSESSED", "carbon_impact": "NOT ASSESSED"},
    }
    return out
