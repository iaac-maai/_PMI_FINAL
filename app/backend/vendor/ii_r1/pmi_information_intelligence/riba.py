"""RIBA impact: requirement-type rules (stage) combined with activity->stage configuration. Qualitative only:
no risk percentages, no delay forecasts. RIBA classification is separate from contractual construction sequencing."""
from __future__ import annotations

from .contracts import PRIORITY_RIBA_STAGES, RIBA_STAGES, stable_id


def assess(requirements: list[dict], req_activity: dict[str, list[str]], activity_riba: list[dict],
           riba_rules: list[dict], responsible: dict[str, list[str]], rels) -> tuple[list[dict], list[dict]]:
    stage_rules = {r["requirement_type"]: r for r in riba_rules}
    act_stages: dict[str, dict] = {}
    for c in activity_riba:
        for s in c["stages"]:
            act_stages.setdefault(c["activity_id"], {})[s] = c
    impacts: dict[str, dict] = {}
    unresolved: list[dict] = []

    def put(stage, req, act, origin, rule_id=None, cfg=None):
        iid = stable_id("RIBA", str(stage), req["requirement_id"], act or "-")
        rec = impacts.setdefault(iid, {
            "impact_id": iid, "riba_stage": stage, "riba_stage_name": RIBA_STAGES[stage],
            "priority_stage": stage in PRIORITY_RIBA_STAGES, "requirement_id": req["requirement_id"],
            "requirement_type": req["requirement_type"], "activity_id": act, "origins": [], "rule_ids": [],
            "evidence": sorted(set(req["source_evidence"] + ((cfg or {}).get("evidence") or []))),
            "affected_deliverable": (cfg or {}).get("deliverable"),
            "applicable_approval": (cfg or {}).get("applicable_approval"),
            "rationale": "", "outstanding_approval": req["approval_status"] != "APPROVED",
            "responsible_stakeholders": sorted(responsible.get(req["requirement_id"], [])),
            "unresolved_conditions": []})
        if origin not in rec["origins"]:
            rec["origins"].append(origin)
        if rule_id and rule_id not in rec["rule_ids"]:
            rec["rule_ids"].append(rule_id)
        if cfg and cfg.get("deliverable") and not rec["affected_deliverable"]:
            rec["affected_deliverable"] = cfg["deliverable"]
        rels.add("ACTIVITY_RIBA", act or req["requirement_id"], str(stage), origin) if act else None

    for req in requirements:
        acts = sorted(req_activity.get(req["requirement_id"], []))
        rule = stage_rules.get(req["requirement_type"])
        if rule:
            for st in rule["stages"]:
                for a in acts or [None]:
                    put(st, req, a, "REQUIREMENT_TYPE_RULE", rule["rule_id"])
        for a in acts:
            for st, cfg in act_stages.get(a, {}).items():
                put(st, req, a, "ACTIVITY_CONFIGURATION", cfg=cfg)
            if a not in act_stages and not rule:
                unresolved.append({"kind": "ACTIVITY_RIBA", "activity_id": a, "requirement_id": req["requirement_id"],
                                   "state": "MAPPING UNRESOLVED", "reason": "No RIBA stage configured for this activity."})
        if not rule and not any(a in act_stages for a in acts):
            unresolved.append({"kind": "REQUIREMENT_RIBA", "requirement_id": req["requirement_id"],
                               "state": "MAPPING UNRESOLVED", "reason": "No RIBA rule or activity configuration applies."})
    for rec in impacts.values():
        cond = []
        if rec["activity_id"] is None:
            cond.append("MAPPING UNRESOLVED: no affected activity established")
        if not rec["responsible_stakeholders"]:
            cond.append("MAPPING UNRESOLVED: no responsible stakeholder assigned")
        if rec["outstanding_approval"]:
            cond.append("NOT APPROVED: applicable engineering approval outstanding")
        rec["unresolved_conditions"] = cond
        rec["rationale"] = (f"Requirement type {rec['requirement_type']} is associated with RIBA Stage {rec['riba_stage']} "
                            f"({rec['riba_stage_name']}) via {', '.join(rec['origins'])}. Qualitative association only; "
                            "no delay, cost or risk magnitude is asserted.")
    return sorted(impacts.values(), key=lambda r: (r["riba_stage"], r["requirement_id"], r["activity_id"] or "")), unresolved
