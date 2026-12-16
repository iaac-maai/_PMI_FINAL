"""SYNTHETIC developer-test inputs. Not a construction project; not the controlled case."""
from copy import deepcopy
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from pmi_orchestration import _engines

CAL = {"timezone": "UTC", "input_state": "hypothetical_fixture", "date_exceptions": [],
       "working_windows": [{"weekday": d, "start": s, "end": e} for d in range(1, 6)
                           for s, e in (("08:00", "12:00"), ("13:00", "17:00"))]}
BASIS = {"timezone": "UTC", "origin": "2027-01-04T08:00:00Z", "horizon": "2027-02-26T17:00:00Z", "tick_minutes": 5}


def registry():
    """Test-only registry: 88 synthetic PENDING rows (engine contract). Production must inject its own."""
    return _engines.load()["ControlledRegistry"](tuple({"approval_id": f"SYNTH-TEST-{i:02d}", "status": "PENDING"} for i in range(88)))


def act(i, minutes, crew=True, cost=None):
    a = {"id": i, "kind": "productive", "duration_minutes": minutes, "source_ref": f"SYNTH:{i}",
         "input_state": "hypothetical_fixture", "resources": {"CREW": 1} if crew else {}}
    if cost is not None:
        a["reference_cost_eur"] = cost
    return a


def edge(n, a, b):
    return {"edge_id": n, "predecessor_id": a, "successor_id": b, "relation": "FS", "lag_minutes": 0,
            "lag_basis": "elapsed", "source_ref": f"SYNTH:{n}"}


def baseline(crew=True):
    return {"project_id": "SYNTH-P1", "revision_id": "REV-0001", "role": "baseline", "basis": deepcopy(BASIS),
            "calendar": deepcopy(CAL),
            "resources": {"CREW": {"capacity": 1, "kind": "labour_trade", "unit": "worker",
                                   "input_state": "hypothetical_fixture"}},
            "activities": [act("A", 120, crew, 1000), act("B", 180, crew, 2000), act("C", 240, crew, 3000),
                           act("D", 120, crew, 1500)],
            "edges": [edge("E1", "A", "B"), edge("E2", "A", "C"), edge("E3", "B", "D"), edge("E4", "C", "D")],
            "deadlines": []}


def revised():
    p = baseline()
    p["revision_id"], p["role"] = "REV-0002", "revised"
    for a in p["activities"]:
        if a["id"] == "B":
            a["duration_minutes"], a["reference_cost_eur"] = 120, 1500
    p["activities"].append(act("E", 120, True, 800))
    p["edges"] += [edge("E5", "A", "E"), edge("E6", "E", "D")]
    return p


def ii_view_mock():
    """SCHEMA-LEVEL MOCK in the real R1 orchestrator.api_view shape. Engine-to-adapter tests use the real R1 instead."""
    return {"status": "OK", "stale": False, "errors": [], "project": {"project_id": "PMI-LOCAL-MOCK", "label": "MOCK"},
            "revision": {"revision_id": "REV-MOCK", "baseline_sha256": "a" * 64, "revised_sha256": "b" * 64, "fingerprint": "c" * 64},
            "result": {"assessment_identity": {"assessment_id": "ASM-MOCK"}, "changed_elements": [{"global_id": "G-BEAM"}, {"global_id": "G-COL"}],
                       "potential_requirements": [{"requirement_id": "REQ-1", "global_id": "G-BEAM", "requirement_type": "FORMWORK_ASSESSMENT", "discipline": "construction",
                                                   "requirement_status": "RULE_DERIVED_POTENTIAL", "approval_status": "NOT APPROVED", "requirement_origin": "RULE_DERIVED"},
                                                  {"requirement_id": "REQ-2", "global_id": "G-COL", "requirement_type": "TECHNICAL_DESIGN_REVIEW", "discipline": "design",
                                                   "requirement_status": "APPROVED", "approval_status": "APPROVED", "requirement_origin": "MANUAL"}],
                       "riba_impacts": [{"impact_id": "RIBA-1", "riba_stage": 4, "requirement_id": "REQ-1", "activity_id": "B"}],
                       "affected_activities": [{"activity_id": "B", "requirement_ids": ["REQ-1"], "element_ids": ["G-BEAM"], "duration_impact": "NOT ASSESSED"}]},
            "activity_associations": {
                "explicit": [{"global_id": "G-BEAM", "activity_id": "B", "basis": "EXPLICIT_ELEMENT_ACTIVITY_RECORD"}],
                "potential_type_based": [{"global_id": "G-BEAM", "activity_id": "B", "ifc_type": "IfcBeam", "basis": "TYPE_LEVEL_POTENTIAL_ASSOCIATION", "status": "POTENTIAL - NOT AN ELEMENT-SPECIFIC ASSIGNMENT"},
                                         {"global_id": "G-COL", "activity_id": "C", "ifc_type": "IfcColumn", "basis": "TYPE_LEVEL_POTENTIAL_ASSOCIATION", "status": "POTENTIAL - NOT AN ELEMENT-SPECIFIC ASSIGNMENT"}],
                "unresolved": [{"global_id": "G-WALL", "ifc_type": "IfcWall", "state": "MAPPING UNRESOLVED", "reason": "x"}], "notes": []},
            "unresolved": [{"global_id": "G-COL", "kind": "REQUIREMENT_ACTIVITY", "requirement_id": "REQ-2", "state": "MAPPING UNRESOLVED", "reason": "x"}]}


CONTEXT = {"project_id": "SYNTH-P1", "baseline_revision_id": "REV-0001", "revised_revision_id": "REV-0002"}


def ii_binding(view=None):
    """Backend-asserted binding for the scheduling request context (project + revision ids + stored IFC hashes)."""
    rev = (view or ii_view_mock())["revision"]
    return {"project_id": "SYNTH-P1", "baseline_revision_id": "REV-0001", "revised_revision_id": "REV-0002",
            "baseline_file_sha256": rev["baseline_sha256"], "revised_file_sha256": rev["revised_sha256"]}


KW = {"registry": registry(), "registry_origin": "synthetic_test"}
