"""Cost integration. Only declared costs are summed. Missing components stay unavailable, never zero."""
from . import _engines


def direct_declared_cost(p):
    """Sum declared per-activity reference_cost_eur. No rate is derived or invented."""
    declared, missing = {}, []
    for a in p["activities"]:
        if a["kind"] != "productive":
            continue
        v = a.get("reference_cost_eur")
        if type(v) in (int, float) and not isinstance(v, bool) and v >= 0:
            declared[a["id"]] = v
        else:
            missing.append(a["id"])
    if not declared:
        status = "UNAVAILABLE"
    else:
        status = "COMPLETE_DECLARED_DIRECT_ONLY" if not missing else "PARTIAL_UNAVAILABLE_COMPONENTS"
    return {"status": status, "direct_cost_eur_by_activity": declared,
            "direct_cost_total_eur": sum(declared.values()) if status == "COMPLETE_DECLARED_DIRECT_ONLY" else None,
            "declared_subtotal_eur_partial": sum(declared.values()) if status == "PARTIAL_UNAVAILABLE_COMPONENTS" else None,
            "activities_without_declared_cost": missing,
            "resource_cost": {"status": "UNAVAILABLE", "reason": "no authorized reference/rate table supplied"},
            "carbon": {"status": "UNAVAILABLE", "reason": "no eligible environmental adapter or evidence"},
            "basis": "declared per-activity cost; not an estimate; not a market rate"}


def operation_estimate(activity):
    """Delegate to the existing estimate_operation only when the activity declares its full basis."""
    est = activity.get("estimation")
    need = ("quantity", "unit", "reference", "crew", "machines")
    if not isinstance(est, dict) or any(est.get(k) is None for k in need):
        return {"status": "UNAVAILABLE", "reason": "quantity/unit/reference/crew/machines not all declared"}
    try:
        r = _engines.load()["estimate_operation"](est["quantity"], est["unit"], est["reference"], est["crew"], est["machines"],
                               est.get("process_minimum", 0))
    except (ValueError, KeyError, TypeError) as e:
        return {"status": "REFUSED", "reason": str(e)}
    return {"status": "COMPUTED_BY_estimate_operation", "result": r}


def cost_impact(base, rev):
    if base["status"] == rev["status"] == "COMPLETE_DECLARED_DIRECT_ONLY":
        d = rev["direct_cost_total_eur"] - base["direct_cost_total_eur"]
        return {"status": "COMPUTED_DIRECT_DECLARED_ONLY", "difference_eur": d,
                "baseline_total_eur": base["direct_cost_total_eur"], "revised_total_eur": rev["direct_cost_total_eur"],
                "scope": "declared direct cost only; resource and carbon components unavailable"}
    return {"status": "UNAVAILABLE", "difference_eur": None,
            "reason": f"baseline cost {base['status']}; revised cost {rev['status']}"}
