"""assess(): baseline + revised computation, impact, cost, recovery status, draft programme output."""
from .contracts import CONTRACT_ID, CONTRACT_STATUS, DRAFT_LABEL, OUTSTANDING_GATES
from . import _engines, cost, ii_mapping, impact, output, programme, recovery, runner
from .recovery import select_strategy  # noqa: F401


def _side(p, registry, time_limit):
    unresolved = programme.unresolved_inputs(p)
    d = programme.digest(p)
    if unresolved:
        return {"status": "INPUTS_UNRESOLVED", "unresolved_inputs": unresolved, "input_sha256": d,
                "cpm": {"status": "NOT_EXECUTED"}, "cpsat": {"status": "NOT_EXECUTED"}}
    cpm_in, solver_in = programme.to_engine_inputs(p)
    s = {"status": "COMPUTED", "unresolved_inputs": [], "input_sha256": d,
         "cpm": runner.run_cpm(cpm_in), "cpsat": runner.run_cpsat(solver_in, registry, time_limit),
         "cost": cost.direct_declared_cost(p)}
    if s["cpm"]["status"] != "CALCULATED" or s["cpsat"]["status"] != "SOLVED":
        s["status"] = "ENGINE_NOT_SUCCESSFUL"
    return s


def _identity_refusals(req):
    why = []
    b, r = req.get("baseline") or {}, req.get("revised") or {}
    if not req.get("project_id"):
        why.append("MISSING_PROJECT_ID")
    for name, p in (("baseline", b), ("revised", r)):
        if p.get("project_id") != req.get("project_id"):
            why.append(f"{name.upper()}_PROJECT_ID_MISMATCH")
    if (b.get("role"), r.get("role")) != ("baseline", "revised"):
        why.append("ROLE_ORDER")
    if not b.get("revision_id") or b.get("revision_id") == r.get("revision_id"):
        why.append("REVISION_IDENTITIES_NOT_DISTINCT")
    if "programme_pin" in req:
        why.append("PROGRAMME_PIN_AMBIGUOUS: use input_fingerprint_pin (this module's fingerprint) or "
                   "canonical_programme_pin (Claude 12 canonical digest)")
    pin = req.get("input_fingerprint_pin") or {}
    for name, p in (("baseline", b), ("revised", r)):
        if pin.get(name) and pin[name] != programme.digest(p):
            why.append(f"{name.upper()}_INPUT_FINGERPRINT_PIN_MISMATCH")
    return why


def _refuse(resp, code, reasons, **extra):
    return resp | {"status": "REFUSED", "errors": reasons, "refusal": {"code": code, "reasons": reasons} | extra,
                   "statuses": {"scheduling": "EXECUTION_REFUSED", "cost": "NOT_EXECUTED", "recovery": "NOT_EXECUTED",
                                "qualification": "PENDING", "approval": "NOT_APPROVED"}}


def _all_hypothetical(req):
    for p in (req.get("baseline") or {}, req.get("revised") or {}):
        states = [(p.get("calendar") or {}).get("input_state")]
        states += [r.get("input_state") for r in (p.get("resources") or {}).values()]
        states += [a.get("input_state") for a in p.get("activities") or []]
        if any(x != "hypothetical_fixture" for x in states):
            return False
    return True


def assess(request, *, registry=None, registry_origin=None, time_limit=10.0, engines_dir=None):
    """Provisional entry point (R01.1). `registry` is trusted application configuration, never request data.

    registry_origin: "production" (caller attests an authorized registry) or "synthetic_test" (developer registry; only
    accepted when every input state is hypothetical_fixture). Anything else, or no registry, is refused.
    """
    resp = {"contract": CONTRACT_ID, "contract_status": CONTRACT_STATUS, "label": DRAFT_LABEL,
            "project_id": request.get("project_id"), "assessment_id": request.get("assessment_id"),
            "outstanding_gates": OUTSTANDING_GATES, "approval_status": "NOT_APPROVED",
            "input_provenance": request.get("input_provenance"), "errors": []}
    try:
        _engines.load(engines_dir)
    except _engines.EngineUnavailable as e:
        return _refuse(resp, e.code, [str(e)], **e.details)
    if request.get("controlled_case_id"):
        return _refuse(resp, "CONTROLLED_CASE_EXECUTION_NOT_AUTHORIZED",
                       ["Controlled-case execution (e.g. DEMO-01) belongs to Claude 4 and requires mandatory execution "
                        "requirements and G3-G5 that this orchestration cannot establish."])
    if registry is None:
        return _refuse(resp, "MISSING_PRODUCTION_REGISTRY", ["No registry supplied. The authorized production registry "
                       "must be injected by the application; none is substituted."])
    if registry_origin == "synthetic_test":
        if not _all_hypothetical(request):
            return _refuse(resp, "SYNTHETIC_REGISTRY_NOT_PERMITTED", ["The synthetic test registry is accepted only when "
                           "every input state is hypothetical_fixture."])
    elif registry_origin != "production":
        return _refuse(resp, "REGISTRY_ORIGIN_UNDECLARED", ["registry_origin must be 'production' or 'synthetic_test'."])
    resp["registry_origin"] = registry_origin + (" (caller-attested; not verifiable here)" if registry_origin == "production" else "")
    refusals = _identity_refusals(request)
    if refusals:
        return _refuse(resp, "IDENTITY_OR_PIN_REFUSED", refusals)
    bp, rp = request["baseline"], request["revised"]
    resp["baseline_revision_id"], resp["revised_revision_id"] = bp["revision_id"], rp["revision_id"]
    resp["input_fingerprints"] = {"baseline": programme.digest(bp), "revised": programme.digest(rp)}
    can = {n: (request.get("canonical_programme_pin") or {}).get(n) for n in ("baseline", "revised")}
    resp["identity"] = {
        "input_fingerprint": {"basis": "orchestration-local canonical JSON SHA-256 of the supplied programme input",
                              "baseline": resp["input_fingerprints"]["baseline"], "revised": resp["input_fingerprints"]["revised"]},
        "canonical_programme_identity": {"status": "SUPPLIED_NOT_VERIFIED_HERE" if any(can.values()) else "NOT_ESTABLISHED",
                                         "supplied": can,
                                         "note": "Claude 12 canonical digest cannot be recomputed here; it never authorizes execution or selection."},
        "execution_authorization": "SYNTHETIC_DEVELOPMENT_ONLY", "qualification": "PENDING", "approval": "NOT_APPROVED"}
    base, rev = _side(bp, registry, time_limit), _side(rp, registry, time_limit)
    resp["baseline"], resp["revised"] = base, rev
    ii = request.get("information_intelligence")
    resp["information_intelligence"] = (ii_mapping.classify(
        ii, [a["id"] for a in rp["activities"]], binding=request.get("information_intelligence_binding"),
        context={"project_id": request["project_id"], "baseline_revision_id": bp["revision_id"], "revised_revision_id": rp["revision_id"]})
        if ii is not None else {"status": "NOT_SUPPLIED"})
    if resp["information_intelligence"].get("identities"):
        resp["identity"]["information_intelligence"] = resp["information_intelligence"]["identities"]
    both = base["status"] == rev["status"] == "COMPUTED"
    resp["schedule_impact"] = impact.schedule_impact(bp, rp, base, rev) if both else \
        {"status": "UNAVAILABLE", "reasons": [f"baseline {base['status']}", f"revised {rev['status']}"]}
    resp["cost_impact"] = cost.cost_impact(base["cost"], rev["cost"]) if both else \
        {"status": "UNAVAILABLE", "difference_eur": None, "reason": "programme side not computed"}
    strategies = request.get("recovery_strategies")
    if not strategies:
        resp["recovery"] = recovery.not_supplied()
    elif both:
        resp["recovery"] = recovery.evaluate(strategies, bp, rp, base, rev, lambda q: _side(q, registry, time_limit))
    else:
        resp["recovery"] = recovery.not_supplied() | {"reason": "baseline/revised programmes not both computed"}
    resp["programme_output"] = {"baseline": output.programme_output(bp, base, base["input_sha256"], resp["identity"]["canonical_programme_identity"] if can["baseline"] else None) if base["status"] == "COMPUTED" else None,
                                "revised_draft": output.programme_output(rp, rev, rev["input_sha256"], resp["identity"]["canonical_programme_identity"] if can["revised"] else None) if rev["status"] == "COMPUTED" else None}
    resp["programme_validation"] = {
        side: ({"engine_validated": bool(s["cpsat"].get("result", {}).get("validated")),
                "scope": "engine internal timestamp validation; not independent verification"}
               if s["status"] == "COMPUTED" else {"engine_validated": False})
        for side, s in (("baseline", base), ("revised", rev))}
    resp["status"] = "COMPUTED_DRAFT" if both else "PARTIAL_OR_UNRESOLVED"
    resp["statuses"] = {"scheduling": _sched_state(base, rev), "cost": resp["cost_impact"]["status"],
                        "recovery": resp["recovery"]["status"], "selection": resp["recovery"]["selection"]["status"],
                        "programme_validation": "ENGINE_VALIDATED_ONLY" if both else "NOT_VALIDATED",
                        "qualification": "PENDING", "approval": "NOT_APPROVED"}
    return resp


def _sched_state(base, rev):
    """Distinguishes eligible / partial / unavailable / invalid / infeasible / refused. Cost never affects this."""
    states = []
    for s in (base, rev):
        if s["status"] == "COMPUTED":
            states.append("COMPUTED")
        elif s["status"] == "INPUTS_UNRESOLVED":
            states.append("UNAVAILABLE_INPUTS")
        elif s["cpsat"].get("status") == "INFEASIBLE" or s["cpm"].get("code") in ("INFEASIBLE_DEADLINE", "HORIZON_EXHAUSTED", "NO_FIT"):
            states.append("INFEASIBLE")
        elif s["cpm"].get("status") == "REFUSED" or s["cpsat"].get("status") not in ("SOLVED",):
            states.append("INVALID_OR_REFUSED")
    if states == ["COMPUTED", "COMPUTED"]:
        return "COMPUTED"
    return "PARTIAL" if "COMPUTED" in states else states[0]


def is_stale(response, request):
    """True if the request inputs no longer match the digests the response was computed from."""
    now = {"baseline": programme.digest(request["baseline"]), "revised": programme.digest(request["revised"])}
    return response.get("input_fingerprints") != now or response.get("project_id") != request.get("project_id")
