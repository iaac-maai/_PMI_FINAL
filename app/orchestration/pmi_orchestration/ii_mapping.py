"""Information Intelligence R1 `api_view` -> scheduling-side association qualification.

Reads the ACTUAL R1 structure (orchestrator.api_view): activity_associations.{explicit,potential_type_based,unresolved},
top-level unresolved[], result.{assessment_identity,potential_requirements,riba_impacts,affected_activities}, revision.fingerprint.
It never alters a programme, duration, resource or dependency. An explicit association is element-to-activity correspondence ONLY.
"""
EXPLICIT = "EXPLICIT_ELEMENT_ACTIVITY_RECORD"
POTENTIAL = "TYPE_LEVEL_POTENTIAL_ASSOCIATION"
LABEL = "PROPOSED RULES - NOT INDEPENDENTLY ENGINEERING-QUALIFIED"
NOT_SCHEDULE = ("NONE_APPLIED: R1 correspondences, requirements and RIBA impacts do not alter durations, resources, "
                "dependencies, calendars or costs")


def _get(d, *path):
    for k in path:
        if not isinstance(d, dict) or k not in d:
            return None
        d = d[k]
    return d


BINDING_FIELDS = ("project_id", "baseline_revision_id", "revised_revision_id", "baseline_file_sha256", "revised_file_sha256")


def check_context(view, binding, context):
    """Does the R1 project/revision context match the scheduling request? The binding is CALLER-ASSERTED (the backend's
    stored-revision record); this is a consistency check, not production admission."""
    if not isinstance(binding, dict):
        return {"status": "UNBOUND", "missing": list(BINDING_FIELDS), "problems": [],
                "basis": "no information_intelligence_binding supplied"}
    missing = [f for f in BINDING_FIELDS if not binding.get(f)]
    rev = view.get("revision") or {}
    want = {"project_id": context.get("project_id"), "baseline_revision_id": context.get("baseline_revision_id"),
            "revised_revision_id": context.get("revised_revision_id"), "baseline_file_sha256": rev.get("baseline_sha256"),
            "revised_file_sha256": rev.get("revised_sha256")}
    problems = [f"{f}: binding {binding[f]!r} != {'scheduling request' if f.endswith(('_id',)) else 'R1 revision'} {want[f]!r}"
                for f in BINDING_FIELDS if binding.get(f) and binding[f] != want[f]]
    if binding.get("revision_fingerprint") and binding["revision_fingerprint"] != rev.get("fingerprint"):
        problems.append("revision_fingerprint: binding differs from R1 revision.fingerprint")
    status = "INCOMPATIBLE" if problems else ("UNBOUND" if missing else "BOUND")
    return {"status": status, "missing": missing, "problems": problems,
            "basis": "caller-asserted binding; file hashes cannot be verified against stored revisions here"}


def classify(view, declared_activity_ids, *, binding=None, context=None):
    if not isinstance(view, dict) or "status" not in view or "activity_associations" not in view:
        return {"status": "REFUSED", "reason": "not an Information Intelligence api_view (R1 orchestrator.api_view structure expected)"}
    if view["status"] != "OK" or not view.get("result"):
        return {"status": "UNAVAILABLE", "ii_status": view["status"], "errors": view.get("errors", []),
                "reason": "R1 assessment is not OK (FAILED, STALE or MISSING); no correspondence is used", "schedule_effect": NOT_SCHEDULE}
    fp = _get(view, "revision", "fingerprint")
    ctx = check_context(view, binding, context or {})
    if ctx["status"] == "INCOMPATIBLE":
        return {"status": "INCOMPATIBLE_CONTEXT", "context_binding": ctx, "schedule_effect": NOT_SCHEDULE, "execution_authorization": "NONE",
                "reason": "R1 project/revision context does not match the scheduling request; no correspondence is used",
                "identities": {"ii_revision_fingerprint": fp}}
    known = set(declared_activity_ids)
    assoc = view["activity_associations"] or {}
    res = view["result"]
    confirmed, potential, unresolved, rejected = [], [], [], []
    explicit_pairs = set()
    for r in assoc.get("explicit") or []:
        g, a = r.get("global_id"), r.get("activity_id")
        if r.get("basis") != EXPLICIT or not g or not a:
            rejected.append({"record": r, "reason": "explicit record lacks the EXPLICIT_ELEMENT_ACTIVITY_RECORD basis or ids"})
            continue
        if a not in known:
            unresolved.append({"state": "UNRESOLVED", "source": "activity_associations.explicit", "global_id": g, "activity_id": a,
                               "reason": "explicit activity is not declared in the scheduling programme"})
            continue
        explicit_pairs.add((g, a))
        confirmed.append({"global_id": g, "activity_id": a, "state": "CONFIRMED_CORRESPONDENCE", "basis": r["basis"],
                          "establishes": "element-to-activity correspondence only (no duration, resource, dependency, approval or authorization)"})
    superseded = []
    for r in assoc.get("potential_type_based") or []:
        g, a = r.get("global_id"), r.get("activity_id")
        if r.get("basis") != POTENTIAL:
            rejected.append({"record": r, "reason": "unrecognised potential-association basis"})
        elif (g, a) in explicit_pairs:
            superseded.append({"global_id": g, "activity_id": a, "note": "also present as an explicit record; counted once, as confirmed"})
        else:
            potential.append({"global_id": g, "activity_id": a, "ifc_type": r.get("ifc_type"), "state": "POTENTIAL",
                              "basis": r["basis"], "status": r.get("status"),
                              "declared_in_programme": a in known})
    element_unresolved = [dict(u, source="activity_associations.unresolved") for u in assoc.get("unresolved") or []]
    requirement_unresolved = [dict(u, source="unresolved") for u in view.get("unresolved") or []]
    for row in (res.get("affected_activities") or []):
        if row.get("activity_id") not in known:
            unresolved.append({"state": "UNRESOLVED", "source": "result.affected_activities", "activity_id": row.get("activity_id"),
                               "reason": "affected activity is not declared in the scheduling programme"})
    reqs = [{k: q.get(k) for k in ("requirement_id", "global_id", "requirement_type", "discipline", "requirement_status",
                                   "approval_status", "requirement_origin")} for q in res.get("potential_requirements") or []]
    by = {}
    for q in reqs:
        by.setdefault(q["discipline"], 0)
        by[q["discipline"]] += 1
    riba = [{"impact_id": i.get("impact_id"), "riba_stage": i.get("riba_stage"), "requirement_id": i.get("requirement_id"),
             "activity_id": i.get("activity_id"), "duration_impact": "NOT ASSESSED", "numerical_delay_minutes": None}
            for i in res.get("riba_impacts") or []]
    notes = []
    if not (res.get("affected_activities") or []):
        notes.append("No supported element-to-activity correspondence exists in result.affected_activities. Schedule impact of the "
                     "R1 findings is UNRESOLVED: this neither establishes that no activity is affected nor that an activity register is absent.")
    return {"status": "CLASSIFIED", "label": LABEL, "context_binding": ctx, "schedule_context_usable": ctx["status"] == "BOUND", "confirmed": confirmed, "potential": potential,
            "potential_superseded_by_explicit": superseded, "unresolved": unresolved, "unresolved_element_mappings": element_unresolved,
            "unresolved_requirement_mappings": requirement_unresolved, "rejected_records": rejected,
            "requirements": {"count": len(reqs), "by_discipline": by, "items": reqs,
                             "note": "requirement_status is not construction approval; approval_status is preserved separately; "
                                     "requirements do not become scheduling activities without an authorized construction activity declaration"},
            "riba_impacts": riba, "riba_note": "rule-based, qualitative; duration impact NOT ASSESSED; not converted to delays",
            "schedule_impact_of_findings": "UNRESOLVED" if not confirmed else "NOT_ASSESSED_FOR_CONFIRMED_ACTIVITIES",
            "schedule_effect": NOT_SCHEDULE, "execution_authorization": "NONE", "notes": notes,
            "identities": {"ii_revision_fingerprint": fp, "ii_assessment_id": _get(res, "assessment_identity", "assessment_id"),
                           "ii_project_id": _get(view, "project", "project_id"), "ii_revision_id": _get(view, "revision", "revision_id"),
                           "role": "R1 input/revision identity; NOT a scheduling input fingerprint and NOT a canonical programme digest"}}
