"""Recovery orchestration: apply ONLY explicitly declared strategy modifications, then run the existing engines.

No strategy is generated, scored, weighted or ranked here. Selection is explicit and caller-supplied.
"""
from copy import deepcopy

from . import cost, impact, output, programme
from .contracts import ALLOWED_INPUT_STATES, DRAFT_LABEL, OUTSTANDING_GATES

OPS = {"set_activity_duration": ("activity_id", "duration_minutes"),
       "set_resource_capacity": ("resource_id", "capacity"),
       "set_activity_resources": ("activity_id", "resources"),
       "add_edge": ("edge",), "remove_edge": ("edge_id",)}
RESOURCE_OPS = {"set_resource_capacity", "set_activity_resources"}
REQUIRED_INTERFACE = ["strategy definitions with declared modifications (supported ops: " + ", ".join(OPS) + ")",
                      "per-modification input_state and evidence_ref", "declared additional cost with provenance "
                      "for any resource addition", "decision criteria and authority for selection",
                      "environmental adapter and evidence"]


def not_supplied():
    return {"status": "NOT_EVALUATED", "reason": "no strategies supplied; none are generated or assumed",
            "alternatives": [], "selected_strategy": None, "selection": {"status": "UNRESOLVED_SELECTION",
            "reason": "no evaluated alternatives"}, "unresolved_interface": REQUIRED_INTERFACE,
            "proposed_updated_programme": None}


def _unresolved(s):
    out = []
    if not isinstance(s.get("strategy_id"), str) or not s["strategy_id"]:
        out.append({"path": "strategy_id", "reason": "missing"})
    mods = s.get("modifications")
    if not isinstance(mods, list) or not mods:
        out.append({"path": "modifications", "reason": "no declared modifications"})
        mods = []
    for i, m in enumerate(mods):
        op = m.get("op")
        if op not in OPS:
            out.append({"path": f"modifications[{i}].op", "reason": f"unsupported operation {op!r}"})
            continue
        for f in OPS[op]:
            if m.get(f) is None:
                out.append({"path": f"modifications[{i}].{f}", "reason": "missing"})
        if m.get("input_state") not in ALLOWED_INPUT_STATES:
            out.append({"path": f"modifications[{i}].input_state", "reason": f"unresolved: {m.get('input_state')!r}"})
        if not m.get("evidence_ref"):
            out.append({"path": f"modifications[{i}].evidence_ref", "reason": "missing"})
    return out


def apply_modifications(base, strategy):
    p = deepcopy(base)
    p["revision_id"] = f"{base['revision_id']}+{strategy['strategy_id']}"
    acts = {a["id"]: a for a in p["activities"]}
    for m in strategy["modifications"]:
        op = m["op"]
        if op == "set_activity_duration":
            acts[m["activity_id"]]["duration_minutes"] = m["duration_minutes"]
        elif op == "set_activity_resources":
            acts[m["activity_id"]]["resources"] = dict(m["resources"])
        elif op == "set_resource_capacity":
            p["resources"][m["resource_id"]]["capacity"] = m["capacity"]
        elif op == "add_edge":
            p["edges"].append(dict(m["edge"]))
        elif op == "remove_edge":
            p["edges"] = [e for e in p["edges"] if e["edge_id"] != m["edge_id"]]
    return p


def _targets_ok(base, strategy):
    ids = {a["id"] for a in base["activities"]}
    bad = []
    for i, m in enumerate(strategy["modifications"]):
        if m.get("activity_id") is not None and m["activity_id"] not in ids:
            bad.append({"path": f"modifications[{i}].activity_id", "reason": "unknown activity"})
        if m.get("resource_id") is not None and m["resource_id"] not in base["resources"]:
            bad.append({"path": f"modifications[{i}].resource_id", "reason": "unknown resource"})
        if m.get("op") == "remove_edge" and m.get("edge_id") not in {e["edge_id"] for e in base["edges"]}:
            bad.append({"path": f"modifications[{i}].edge_id", "reason": "unknown edge"})
    return bad


def evaluate(strategies, baseline_p, revised_p, baseline_side, revised_side, compute):
    """compute(programme) -> side result from the existing engines. Supplied programmes are never mutated."""
    alts = []
    for s in strategies or []:
        sid = s.get("strategy_id")
        un = _unresolved(s) or _targets_ok(revised_p, s)
        if un:
            alts.append({"strategy_id": sid, "status": "UNRESOLVED_INPUTS", "classification": "unresolved",
                         "unresolved_inputs": un, "environmental": {"status": "UNAVAILABLE"}})
            continue
        sp = apply_modifications(revised_p, s)
        side = compute(sp)
        alt = {"strategy_id": sid, "label": s.get("label"), "classification": "computed_alternative",
               "modifications_applied": deepcopy(s["modifications"]), "input_fingerprint_sha256": side["input_sha256"],
               "derived_from": {"project_id": revised_p["project_id"], "baseline_revision_id": baseline_p["revision_id"],
                                "revised_revision_id": revised_p["revision_id"]},
               "environmental": {"status": "UNAVAILABLE", "reason": "no eligible environmental adapter or evidence"},
               "score": None, "ranking": None}
        if side["status"] != "COMPUTED":
            alt |= {"status": "INFEASIBLE" if side["cpsat"].get("status") == "INFEASIBLE" else side["status"],
                    "classification": "not_feasible_or_unresolved", "unresolved_inputs": side.get("unresolved_inputs", []),
                    "engine_status": {"cpm": side["cpm"].get("status"), "cpm_code": side["cpm"].get("code"),
                                      "cpsat": side["cpsat"].get("status"),
                                      "cpsat_diagnostic": (side["cpsat"].get("result") or {}).get("diagnostic")}}
            alts.append(alt)
            continue
        c = cost.direct_declared_cost(sp)
        extra = s.get("declared_additional_cost")
        if (isinstance(extra, dict) and extra.get("input_state") in ALLOWED_INPUT_STATES and extra.get("evidence_ref")
                and type(extra.get("eur")) in (int, float)):
            if c["direct_cost_total_eur"] is not None:
                c = c | {"direct_cost_total_eur": c["direct_cost_total_eur"] + extra["eur"], "additional_cost_eur": extra["eur"]}
        elif any(m["op"] in RESOURCE_OPS for m in s["modifications"]):
            c = c | {"status": "PARTIAL_UNAVAILABLE_COMPONENTS", "direct_cost_total_eur": None,
                     "unavailable_components": ["resource change cost: no declared additional cost with provenance"]}
        # strategy programme is compared as the 'revised' side of a reference programme
        vs_rev = impact.schedule_impact({**revised_p, "role": "baseline"}, sp, revised_side, side)
        vs_base = impact.schedule_impact(baseline_p, sp, baseline_side, side)
        rc = cost.cost_impact(revised_side["cost"], c)
        bc = cost.cost_impact(baseline_side["cost"], c)
        alt |= {"status": "COMPUTED", "feasibility": "FEASIBLE_VALIDATED", "proof": side["cpsat"]["proof"],
                "schedule": {"cpm": side["cpm"], "cpsat": side["cpsat"]}, "cost": c,
                "schedule_impact_vs_revised": vs_rev, "schedule_impact_vs_baseline": vs_base,
                "cost_impact_vs_revised": rc, "cost_impact_vs_baseline": bc,
                "programme_output": output.programme_output(sp, side, side["input_sha256"]) | {"strategy_id": sid}}
        alts.append(alt)
    return {"status": "EVALUATED" if alts else "NOT_EVALUATED", "alternatives": alts, "selected_strategy": None,
            "selection": {"status": "UNRESOLVED_SELECTION", "reason": "selection is explicit and caller-supplied; "
                          "no weights or criteria are assumed"}, "proposed_updated_programme": None,
            "unresolved_interface": REQUIRED_INTERFACE[2:]}


def select_strategy(response, selection):
    """Record an explicit selection and expose its proposed programme. Never selects automatically."""
    rec = response.get("recovery") or {}
    need = [k for k in ("strategy_id", "selected_by", "basis") if not (selection or {}).get(k)]
    if need:
        return {"status": "UNRESOLVED_SELECTION", "missing": need}
    if response.get("status") in (None, "REFUSED") or "input_fingerprints" not in response:
        return {"status": "REFUSED", "reason": "response is refused or not an assessment"}
    exp = selection.get("expected_input_fingerprints")
    if exp is not None and exp != response.get("input_fingerprints"):
        return {"status": "STALE_OR_INCOMPATIBLE", "reason": "selection refers to different input fingerprints"}
    rev = selection.get("expected_revisions")
    if rev is not None and rev != {"baseline": response.get("baseline_revision_id"), "revised": response.get("revised_revision_id")}:
        return {"status": "STALE_OR_INCOMPATIBLE", "reason": "selection refers to different revision context"}
    if selection.get("expected_project_id") not in (None, response.get("project_id")):
        return {"status": "STALE_OR_INCOMPATIBLE", "reason": "selection refers to a different project"}
    alt = next((a for a in rec.get("alternatives", []) if a["strategy_id"] == selection["strategy_id"]), None)
    fp = selection.get("expected_strategy_fingerprint")
    if alt is not None and fp is not None and fp != alt.get("input_fingerprint_sha256"):
        return {"status": "STALE_OR_INCOMPATIBLE", "reason": "strategy programme fingerprint differs"}
    if alt is None:
        return {"status": "REFUSED", "reason": "strategy not among evaluated alternatives"}
    if alt["status"] != "COMPUTED":
        return {"status": "REFUSED", "reason": f"strategy is {alt['status']}; only validated computed alternatives can be selected"}
    prop = deepcopy(alt["programme_output"]) | {
        "label": DRAFT_LABEL, "approval_status": "NOT_APPROVED", "programme_id": None,
        "strategy_id": alt["strategy_id"], "derived_from": alt["derived_from"], "outstanding_gates": OUTSTANDING_GATES,
        "qualification_status": "PENDING", "overwrites_existing_programme": False,
        "selection_record": {k: selection[k] for k in ("strategy_id", "selected_by", "basis")}}
    return {"status": "SELECTED", "selected_strategy": alt["strategy_id"], "proposed_updated_programme": prop}
