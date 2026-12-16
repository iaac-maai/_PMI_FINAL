"""NEW orchestration regression tests (developer verification only; not independent qualification).
Expected values below are derived by hand from the declared synthetic calendar (Mon-Fri 08-12, 13-17 UTC)."""
import json, os, sys
from copy import deepcopy
from datetime import datetime
import pytest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synthetic as S
from pmi_orchestration import assess, is_stale, programme, runner, cost, ii_mapping, recovery

T = lambda s: datetime.fromisoformat(s)


def cpm_in(p):
    return programme.to_engine_inputs(p)


def test_cpm_baseline_hand_reference():
    r = runner.run_cpm(cpm_in(S.baseline())[0])
    assert r["status"] == "CALCULATED" and r["engine_executed"]
    acts = {a["id"]: a for a in r["result"]["activities"]}
    # A 08-10; B cannot fit remaining 2h morning -> 13-16; C needs 4h -> 13-17; D next day 08-10
    assert acts["A"]["earliest_start"].startswith("2027-01-04T08:00") and acts["A"]["earliest_finish"].startswith("2027-01-04T10:00")
    assert acts["B"]["earliest_start"].startswith("2027-01-04T13:00") and acts["B"]["earliest_finish"].startswith("2027-01-04T16:00")
    assert acts["C"]["earliest_finish"].startswith("2027-01-04T17:00")
    assert acts["D"]["earliest_start"].startswith("2027-01-05T08:00") and acts["D"]["earliest_finish"].startswith("2027-01-05T10:00")
    assert r["result"]["makespan_elapsed_minutes"] == 26 * 60
    # C (4h) fills the whole afternoon regardless of A, so A has 120 min float: critical = C, D
    assert r["result"]["critical_activity_ids"] == ["C", "D"]
    assert acts["A"]["total_float_minutes"] == 120 and acts["B"]["total_float_minutes"] == 60 and acts["C"]["total_float_minutes"] == 0
    assert r["result"]["resource_constraints_enforced"] is False


def test_cpm_cycle_and_missing_endpoint_refused():
    p = S.baseline(); p["edges"].append(S.edge("EX", "D", "A"))
    r = runner.run_cpm(cpm_in(p)[0])
    assert r["status"] == "REFUSED" and r["code"] == "CYCLE"
    k = cpm_in(S.baseline())[0]; k["dependencies"].append({"predecessor_id": "A", "successor_id": "ZZ", "relation": "FS", "lag_minutes": 0, "lag_basis": "elapsed"})
    assert runner.run_cpm(k)["code"] == "MISSING_ENDPOINT"


def test_cpm_unsupported_relation_and_deadline():
    k = cpm_in(S.baseline())[0]; k["dependencies"][0]["relation"] = "SS"
    assert runner.run_cpm(k)["code"] == "UNSUPPORTED_RELATION"
    k = cpm_in(S.baseline())[0]; k["deadlines"] = {"D": "2027-01-04T12:00:00Z"}
    assert runner.run_cpm(k)["code"] == "INFEASIBLE_DEADLINE"


def test_cpsat_baseline_optimal_and_constraints():
    s = cpm_in(S.baseline())[1]
    r = runner.run_cpsat(s, S.registry())
    assert r["status"] == "SOLVED" and r["proof"] == "PROVEN_OPTIMAL" and r["result"]["validated"] is True
    assert r["result"]["objective_minutes"] == 31 * 60       # hand-derived: Tue 15:00 completion
    a = {x["id"]: x for x in r["result"]["activities"]}
    iv = sorted((T(x["start"]), T(x["finish"])) for x in a.values())
    assert all(iv[i][1] <= iv[i + 1][0] for i in range(len(iv) - 1))      # capacity 1: no overlap
    for k, (x, y) in {"A": ("B", "D"), "B": ("D", None), "C": ("D", None)}.items():
        assert T(a[k]["finish"]) <= T(a[x]["start"])                      # precedence
    assert T(a["A"]["finish"]) <= T(a["C"]["start"])
    for x in a.values():                                                  # calendar: 08-12 / 13-17, weekdays
        for s0, f0 in x["segments"]:
            d0, d1 = T(s0), T(f0)
            assert d0.date() == d1.date() and d0.weekday() < 5
            assert (8 <= d0.hour and d1.hour * 60 + d1.minute <= 12 * 60) or (13 <= d0.hour and d1.hour * 60 + d1.minute <= 17 * 60)
    assert all((T(x["finish"]) - T(x["start"])).total_seconds() / 60 == {"A": 120, "B": 180, "C": 240, "D": 120}[x["id"]] for x in a.values())


def test_cpsat_infeasible_and_invalid():
    p = S.baseline(); p["deadlines"] = [{"activity_id": "D", "latest_finish": "2027-01-04T12:00:00Z"}]
    r = runner.run_cpsat(cpm_in(p)[1], S.registry())
    assert r["status"] == "INFEASIBLE" and r["engine_executed"]
    p = S.baseline(); p["activities"][0]["resources"] = {"CREW": 2}
    r = runner.run_cpsat(cpm_in(p)[1], S.registry())
    assert r["status"] == "INFEASIBLE" and r["result"]["diagnostic"]["code"] == "IMPOSSIBLE_CREW"
    p = S.baseline(); p["activities"][0]["input_state"] = "engineer_approved"
    s = cpm_in(p)[1]
    assert runner.run_cpsat(s, S.registry())["result"]["diagnostic"]["code"] == "UNVERIFIED_APPROVAL"


def test_cpsat_rejects_untrusted_registry():
    with pytest.raises(TypeError):
        runner.run_cpsat(cpm_in(S.baseline())[1], {"pending_approvals": []})


def test_unresolved_inputs_not_defaulted():
    p = S.baseline(); p["activities"][1]["duration_minutes"] = None
    u = programme.unresolved_inputs(p)
    assert any(x["path"] == "activities.B.duration_minutes" for x in u)
    r = assess({"project_id": "SYNTH-P1", "baseline": p, "revised": S.revised()}, **S.KW)
    assert r["baseline"]["status"] == "INPUTS_UNRESOLVED" and r["baseline"]["cpm"]["status"] == "NOT_EXECUTED"
    assert r["status"] == "PARTIAL_OR_UNRESOLVED" and r["schedule_impact"]["status"] == "UNAVAILABLE"
    assert r["cost_impact"]["status"] == "UNAVAILABLE"


def test_full_assessment_and_impact():
    req = {"project_id": "SYNTH-P1", "assessment_id": "SYNTH-ASSESS-1", "baseline": S.baseline(), "revised": S.revised()}
    r = assess(req, **S.KW)
    assert r["status"] == "COMPUTED_DRAFT" and r["approval_status"] == "NOT_APPROVED"
    assert r["label"] == "Computed draft: not qualified, not approved"
    assert set(r["outstanding_gates"]) == {"G3", "G4", "G5"}
    imp = r["schedule_impact"]
    assert imp["cpm"]["baseline_makespan_minutes"] == 1560 and imp["cpm"]["delta_minutes"] == 0
    assert imp["cpsat"]["baseline_makespan_minutes"] == 1860 and imp["cpsat"]["revised_makespan_minutes"] == 1680
    assert imp["cpsat"]["delta_minutes"] == -180
    ch = {c["activity_id"]: c for c in imp["activity_changes"]}
    assert ch["E"]["change"] == "ADDED" and ch["B"]["change"] == "MODIFIED"
    assert imp["attribution"].startswith("NOT_ASSESSED")
    ci = r["cost_impact"]
    assert ci["status"] == "COMPUTED_DIRECT_DECLARED_ONLY" and ci["baseline_total_eur"] == 7500 and ci["revised_total_eur"] == 7800
    assert ci["difference_eur"] == 300
    out = r["programme_output"]["revised_draft"]
    assert out["programme_id"] is None and out["approval_status"] == "NOT_APPROVED" and len(out["gantt_rows"]) == 5
    assert out["unified_schedule"]["contract_version"] == "pmi-schedule/1"
    assert r["recovery"]["status"] == "NOT_EVALUATED" and r["recovery"]["alternatives"] == []
    assert r["recovery"]["proposed_updated_programme"] is None
    assert not is_stale(r, req)
    req["revised"]["activities"][0]["duration_minutes"] = 125
    assert is_stale(r, req)
    json.dumps(r, default=str)       # machine-readable


def test_dependency_preservation_in_output():
    r = assess({"project_id": "SYNTH-P1", "baseline": S.baseline(), "revised": S.revised()}, **S.KW)
    rows = {x["id"]: x for x in r["programme_output"]["revised_draft"]["gantt_rows"]}
    assert rows["D"]["predecessors"] == ["B", "C", "E"] and rows["E"]["predecessors"] == ["A"]
    assert rows["C"]["cpm_critical"] is True and rows["A"]["cpm_critical"] is False


def test_project_and_revision_isolation_and_pin():
    b, rv = S.baseline(), S.revised()
    assert assess({"project_id": "SYNTH-P1", "baseline": b, "revised": dict(rv, project_id="OTHER")}, **S.KW)["status"] == "REFUSED"
    assert "REVISION_IDENTITIES_NOT_DISTINCT" in assess({"project_id": "SYNTH-P1", "baseline": b, "revised": dict(rv, revision_id="REV-0001")}, **S.KW)["errors"]
    assert "ROLE_ORDER" in assess({"project_id": "SYNTH-P1", "baseline": rv, "revised": b}, **S.KW)["errors"]
    r = assess({"project_id": "SYNTH-P1", "baseline": b, "revised": rv, "input_fingerprint_pin": {"baseline": "0" * 64}}, **S.KW)
    assert r["status"] == "REFUSED" and "BASELINE_INPUT_FINGERPRINT_PIN_MISMATCH" in r["errors"]
    ok = assess({"project_id": "SYNTH-P1", "baseline": b, "revised": rv, "input_fingerprint_pin": {"baseline": programme.digest(b)}}, **S.KW)
    assert ok["status"] == "COMPUTED_DRAFT"


def test_cost_unavailable_not_zero():
    p = S.baseline(); p["activities"][2].pop("reference_cost_eur")
    c = cost.direct_declared_cost(p)
    assert c["status"] == "PARTIAL_UNAVAILABLE_COMPONENTS" and c["direct_cost_total_eur"] is None
    assert c["activities_without_declared_cost"] == ["C"] and c["resource_cost"]["status"] == "UNAVAILABLE"
    q = S.baseline()
    for a in q["activities"]:
        a.pop("reference_cost_eur")
    assert cost.direct_declared_cost(q)["status"] == "UNAVAILABLE" and cost.direct_declared_cost(q)["direct_cost_total_eur"] is None
    assert cost.cost_impact(c, cost.direct_declared_cost(S.revised()))["difference_eur"] is None
    assert cost.operation_estimate(S.baseline()["activities"][0])["status"] == "UNAVAILABLE"


def test_ii_mapping_distinctions_and_no_schedule_effect():
    """CORRECTED for R01.1.1 (original preserved in evidence/predecessor): schema-level, in the REAL R1 api_view shape."""
    m = ii_mapping.classify(S.ii_view_mock(), ["A", "B", "C", "D", "E"], binding=S.ii_binding(), context=S.CONTEXT)
    assert [(x["global_id"], x["activity_id"]) for x in m["confirmed"]] == [("G-BEAM", "B")]
    assert [(x["global_id"], x["activity_id"]) for x in m["potential"]] == [("G-COL", "C")]
    assert m["schedule_effect"].startswith("NONE_APPLIED") and m["execution_authorization"] == "NONE"
    base = {"project_id": "SYNTH-P1", "baseline": S.baseline(), "revised": S.revised()}
    plain = assess(base, **S.KW)
    withii = assess(base | {"information_intelligence": S.ii_view_mock(), "information_intelligence_binding": S.ii_binding()}, **S.KW)
    assert plain["schedule_impact"] == withii["schedule_impact"]       # II cannot alter computation


def test_recovery_not_fabricated():
    r = recovery.not_supplied()
    assert r["status"] == "NOT_EVALUATED" and r["selected_strategy"] is None and r["alternatives"] == []


# ---- recovery / selection / status separation (declared SYNTHETIC strategies only) ----
def mod(op, **kw):
    return {"op": op, "input_state": "hypothetical_fixture", "evidence_ref": "SYNTH:STRATEGY"} | kw


STRATS = [
    {"strategy_id": "S-CREW2", "label": "synthetic: second crew", "modifications": [mod("set_resource_capacity", resource_id="CREW", capacity=2)]},
    {"strategy_id": "S-CREW2-COSTED", "modifications": [mod("set_resource_capacity", resource_id="CREW", capacity=2)],
     "declared_additional_cost": {"eur": 500, "input_state": "hypothetical_fixture", "evidence_ref": "SYNTH:COST"}},
    {"strategy_id": "S-ZERO", "modifications": [mod("set_resource_capacity", resource_id="CREW", capacity=0)]},
    {"strategy_id": "S-NOEVID", "modifications": [{"op": "set_activity_duration", "activity_id": "C", "duration_minutes": 180, "input_state": "hypothetical_fixture"}]},
    {"strategy_id": "S-BADREF", "modifications": [mod("set_activity_duration", activity_id="ZZ", duration_minutes=60)]},
    {"strategy_id": "S-FLY", "modifications": [mod("fly_to_moon")]},
]


def rec_req():
    return {"project_id": "SYNTH-P1", "baseline": S.baseline(), "revised": S.revised(), "recovery_strategies": deepcopy(STRATS)}


def test_recovery_executes_existing_engine_and_preserves_inputs():
    req = rec_req()
    before = (programme.digest(req["baseline"]), programme.digest(req["revised"]))
    r = assess(req, **S.KW)
    assert (programme.digest(req["baseline"]), programme.digest(req["revised"])) == before   # originals untouched
    assert r["input_fingerprints"] == {"baseline": before[0], "revised": before[1]}
    alts = {a["strategy_id"]: a for a in r["recovery"]["alternatives"]}
    c2 = alts["S-CREW2"]
    assert c2["status"] == "COMPUTED" and c2["proof"] == "PROVEN_OPTIMAL" and c2["feasibility"] == "FEASIBLE_VALIDATED"
    assert c2["schedule"]["cpsat"]["result"]["objective_minutes"] == 26 * 60            # hand-derived: Tue 10:00
    assert c2["schedule_impact_vs_revised"]["cpsat"]["delta_minutes"] == 1560 - 1680
    assert c2["schedule_impact_vs_baseline"]["cpsat"]["delta_minutes"] == 1560 - 1860
    assert c2["score"] is None and c2["ranking"] is None and c2["environmental"]["status"] == "UNAVAILABLE"
    # resource change without declared cost -> cost unavailable, schedule result still valid
    assert c2["cost"]["status"] == "PARTIAL_UNAVAILABLE_COMPONENTS" and c2["cost_impact_vs_revised"]["difference_eur"] is None
    cc = alts["S-CREW2-COSTED"]
    assert cc["cost_impact_vs_revised"]["difference_eur"] == 500 and cc["cost_impact_vs_baseline"]["difference_eur"] == 800
    assert alts["S-ZERO"]["status"] == "INFEASIBLE" and alts["S-ZERO"]["classification"] == "not_feasible_or_unresolved"
    for k, path in (("S-NOEVID", "modifications[0].evidence_ref"), ("S-BADREF", "modifications[0].activity_id"), ("S-FLY", "modifications[0].op")):
        assert alts[k]["status"] == "UNRESOLVED_INPUTS" and any(u["path"] == path for u in alts[k]["unresolved_inputs"])
    assert r["recovery"]["selected_strategy"] is None and r["recovery"]["selection"]["status"] == "UNRESOLVED_SELECTION"
    assert r["recovery"]["proposed_updated_programme"] is None       # no automatic selection
    assert r["statuses"]["scheduling"] == "COMPUTED" and r["statuses"]["qualification"] == "PENDING"
    json.dumps(r, default=str)


def test_explicit_selection_produces_draft_programme():
    req = rec_req(); r = assess(req, **S.KW)
    assert recovery.select_strategy(r, {"strategy_id": "S-CREW2"})["status"] == "UNRESOLVED_SELECTION"
    assert recovery.select_strategy(r, {"strategy_id": "S-ZERO", "selected_by": "t", "basis": "t"})["status"] == "REFUSED"
    assert recovery.select_strategy(r, {"strategy_id": "S-NONE", "selected_by": "t", "basis": "t"})["status"] == "REFUSED"
    assert recovery.select_strategy(r, {"strategy_id": "S-CREW2", "selected_by": "t", "basis": "t", "expected_input_fingerprints": {"baseline": "x", "revised": "y"}})["status"] == "STALE_OR_INCOMPATIBLE"
    sel = recovery.select_strategy(r, {"strategy_id": "S-CREW2", "selected_by": "developer test", "basis": "synthetic test selection"})
    assert sel["status"] == "SELECTED"
    p = sel["proposed_updated_programme"]
    assert p["label"] == "Computed draft: not qualified, not approved" and p["approval_status"] == "NOT_APPROVED"
    assert p["programme_id"] is None and p["strategy_id"] == "S-CREW2" and p["overwrites_existing_programme"] is False
    assert p["derived_from"]["revised_revision_id"] == "REV-0002" and p["qualification_status"] == "PENDING"
    assert len(p["gantt_rows"]) == 5 and p["scheduling_proof"] == "PROVEN_OPTIMAL"
    assert r["recovery"]["proposed_updated_programme"] is None       # response itself not mutated


def test_missing_cost_does_not_invalidate_schedule_and_status_separation():
    b, rv = S.baseline(), S.revised()
    for a in b["activities"] + rv["activities"]:
        a.pop("reference_cost_eur", None)
    r = assess({"project_id": "SYNTH-P1", "baseline": b, "revised": rv}, **S.KW)
    assert r["statuses"]["scheduling"] == "COMPUTED" and r["statuses"]["cost"] == "UNAVAILABLE"
    assert r["cost_impact"]["difference_eur"] is None and r["schedule_impact"]["status"] == "COMPUTED"


def test_infeasible_and_invalid_inputs_distinguished():
    b = S.baseline(); b["deadlines"] = [{"activity_id": "D", "latest_finish": "2027-01-04T12:00:00Z"}]
    r = assess({"project_id": "SYNTH-P1", "baseline": b, "revised": S.revised()}, **S.KW)
    assert r["statuses"]["scheduling"] == "PARTIAL" and r["baseline"]["status"] == "ENGINE_NOT_SUCCESSFUL"
    assert r["schedule_impact"]["status"] == "UNAVAILABLE" and r["recovery"]["status"] == "NOT_EVALUATED"
    b = S.baseline(); b["edges"].append(S.edge("EX", "D", "A"))
    r = assess({"project_id": "SYNTH-P1", "baseline": b, "revised": S.revised()}, **S.KW)
    assert r["baseline"]["cpm"]["code"] == "CYCLE" and r["statuses"]["scheduling"] == "PARTIAL"
