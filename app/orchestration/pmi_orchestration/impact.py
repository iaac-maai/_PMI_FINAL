"""Schedule impact between two valid, compatible programme results."""


def _compat(b, r):
    why = []
    if b["project_id"] != r["project_id"]:
        why.append("PROJECT_MISMATCH")
    if b["revision_id"] == r["revision_id"]:
        why.append("SAME_REVISION")
    if (b["role"], r["role"]) != ("baseline", "revised"):
        why.append("ROLE_ORDER")
    for k in ("timezone", "origin", "tick_minutes"):
        if b["basis"][k] != r["basis"][k]:
            why.append(f"BASIS_MISMATCH:{k}")
    return why


def schedule_impact(bp, rp, bres, rres):
    """bp/rp are programme inputs; bres/rres the per-side engine results from workflow."""
    why = _compat(bp, rp)
    for side, res in (("baseline", bres), ("revised", rres)):
        if res["cpm"]["status"] != "CALCULATED":
            why.append(f"{side.upper()}_CPM_NOT_CALCULATED")
        if res["cpsat"]["status"] != "SOLVED":
            why.append(f"{side.upper()}_CPSAT_NOT_SOLVED")
    if why:
        return {"status": "UNAVAILABLE", "reasons": why}
    bc, rc = bres["cpm"]["result"], rres["cpm"]["result"]
    bo, ro = bres["cpsat"]["result"], rres["cpsat"]["result"]
    ba = {a["id"]: a for a in bp["activities"]}
    ra = {a["id"]: a for a in rp["activities"]}
    bs = {a["id"]: a for a in bo["activities"]}
    rs = {a["id"]: a for a in ro["activities"]}
    changes = []
    for k in sorted(ba.keys() | ra.keys()):
        if k not in ra:
            changes.append({"activity_id": k, "change": "REMOVED"})
        elif k not in ba:
            changes.append({"activity_id": k, "change": "ADDED"})
        else:
            c = []
            if ba[k]["duration_minutes"] != ra[k]["duration_minutes"]:
                c.append({"duration_minutes": [ba[k]["duration_minutes"], ra[k]["duration_minutes"]]})
            if ba[k]["resources"] != ra[k]["resources"]:
                c.append({"resources": [ba[k]["resources"], ra[k]["resources"]]})
            if (bs[k]["start"], bs[k]["finish"]) != (rs[k]["start"], rs[k]["finish"]):
                c.append({"cpsat_timing": [[bs[k]["start"], bs[k]["finish"]], [rs[k]["start"], rs[k]["finish"]]]})
            if c:
                changes.append({"activity_id": k, "change": "MODIFIED", "details": c})
    bcr, rcr = set(bc["critical_activity_ids"]), set(rc["critical_activity_ids"])
    return {"status": "COMPUTED", "compared": {"baseline_revision": bp["revision_id"], "revised_revision": rp["revision_id"]},
            "cpm": {"baseline_makespan_minutes": bc["makespan_elapsed_minutes"],
                    "revised_makespan_minutes": rc["makespan_elapsed_minutes"],
                    "delta_minutes": rc["makespan_elapsed_minutes"] - bc["makespan_elapsed_minutes"],
                    "baseline_completion": bc["project_completion"], "revised_completion": rc["project_completion"],
                    "critical_added": sorted(rcr - bcr), "critical_removed": sorted(bcr - rcr)},
            "cpsat": {"baseline_makespan_minutes": bo["objective_minutes"], "revised_makespan_minutes": ro["objective_minutes"],
                      "delta_minutes": ro["objective_minutes"] - bo["objective_minutes"],
                      "baseline_completion": bo["completion_local"], "revised_completion": ro["completion_local"],
                      "baseline_proof": bres["cpsat"]["proof"], "revised_proof": rres["cpsat"]["proof"]},
            "activity_changes": changes,
            "attribution": "NOT_ASSESSED: timing differences are reported, not attributed to individual causes"}
