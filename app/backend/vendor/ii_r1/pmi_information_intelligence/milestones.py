"""Activity -> milestone associations. No dates are forecast; time impact stays NOT ASSESSED."""
from __future__ import annotations


def affected(milestones: list[dict], activity_reqs: dict[str, list[str]], rels) -> list[dict]:
    out = []
    for m in sorted(milestones, key=lambda x: x["milestone_id"]):
        acts = sorted(set(m.get("dependent_activity_ids") or []))
        hit = [a for a in acts if a in activity_reqs]
        for a in acts:
            rels.add("ACTIVITY_MILESTONE", a, m["milestone_id"], "MILESTONE_REGISTER")
        if hit:
            out.append({"milestone_id": m["milestone_id"], "name": m.get("name"), "affected_via_activities": hit,
                        "requirement_ids": sorted({r for a in hit for r in activity_reqs[a]}),
                        "baseline_date": m.get("baseline_date"), "time_impact": "NOT ASSESSED",
                        "forecast_completion": "NOT ASSESSED"})
    return out
