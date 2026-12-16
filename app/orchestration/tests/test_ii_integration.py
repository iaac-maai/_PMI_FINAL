"""R01.1.1: Information Intelligence R1 api_view integration.
SCHEMA-LEVEL tests use a mock in the real api_view shape. ENGINE-TO-ADAPTER tests run the REAL R1 (PMI_II_R1_DIR, identity-verified)
on a SYNTHETIC IFC pair and are skipped (and reported as skipped) when R1 / ifcopenshell is unavailable."""
import json, os, sys
import pytest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synthetic as S
import r1_support
from pmi_orchestration import assess, ii_mapping

KNOWN = ["A", "B", "C", "D", "E"]
CX = S.CONTEXT
R1 = os.environ.get("PMI_II_R1_DIR")


def req(**kw):
    return {"project_id": "SYNTH-P1", "baseline": S.baseline(), "revised": S.revised()} | kw


def cls(view, binding="auto", **kw):
    return ii_mapping.classify(view, KNOWN, binding=S.ii_binding(view) if binding == "auto" else binding, context=CX, **kw)


# ------------------------------------------------------------- schema-level (mock in real api_view shape)
def test_schema_level_nested_fields_and_categories():
    m = cls(S.ii_view_mock())
    assert m["status"] == "CLASSIFIED" and m["context_binding"]["status"] == "BOUND" and m["schedule_context_usable"] is True
    assert [(c["global_id"], c["activity_id"], c["state"]) for c in m["confirmed"]] == [("G-BEAM", "B", "CONFIRMED_CORRESPONDENCE")]
    assert [p["global_id"] for p in m["potential"]] == ["G-COL"] and m["potential"][0]["state"] == "POTENTIAL"
    assert [x["global_id"] for x in m["potential_superseded_by_explicit"]] == ["G-BEAM"]
    assert [u["global_id"] for u in m["unresolved_element_mappings"]] == ["G-WALL"]
    assert [u["requirement_id"] for u in m["unresolved_requirement_mappings"]] == ["REQ-2"]
    ids = m["identities"]
    assert (ids["ii_revision_fingerprint"], ids["ii_assessment_id"], ids["ii_project_id"]) == ("c" * 64, "ASM-MOCK", "PMI-LOCAL-MOCK")
    assert "association_state" not in open(ii_mapping.__file__, encoding="utf-8").read()
    assert "mapping_state" not in open(ii_mapping.__file__, encoding="utf-8").read()


def test_requirement_and_riba_semantics_preserved_not_converted():
    m = cls(S.ii_view_mock())
    st = {q["requirement_id"]: (q["requirement_status"], q["approval_status"]) for q in m["requirements"]["items"]}
    assert st == {"REQ-1": ("RULE_DERIVED_POTENTIAL", "NOT APPROVED"), "REQ-2": ("APPROVED", "APPROVED")}
    assert m["requirements"]["by_discipline"] == {"construction": 1, "design": 1}
    assert "do not become scheduling activities" in m["requirements"]["note"]
    assert all(r["duration_impact"] == "NOT ASSESSED" and r["numerical_delay_minutes"] is None for r in m["riba_impacts"])


def test_empty_affected_activities_is_unresolved_not_zero_impact():
    v = S.ii_view_mock(); v["result"]["affected_activities"] = []; v["activity_associations"]["explicit"] = []
    m = cls(v)
    assert m["confirmed"] == [] and m["schedule_impact_of_findings"] == "UNRESOLVED"
    assert "neither establishes that no activity is affected" in m["notes"][0]


def test_unknown_activity_and_bad_records_not_confirmed():
    v = S.ii_view_mock(); v["activity_associations"]["explicit"] += [
        {"global_id": "G-X", "activity_id": "ZZZ", "basis": "EXPLICIT_ELEMENT_ACTIVITY_RECORD"},
        {"global_id": "G-Y", "activity_id": "B", "basis": "SOMETHING_ELSE"}, {"activity_id": "B", "basis": "EXPLICIT_ELEMENT_ACTIVITY_RECORD"}]
    m = cls(v)
    assert [c["global_id"] for c in m["confirmed"]] == ["G-BEAM"]
    assert any(u.get("global_id") == "G-X" for u in m["unresolved"]) and len(m["rejected_records"]) == 2


def test_status_and_wrong_shape():
    v = S.ii_view_mock(); v["status"] = "STALE"
    assert cls(v)["status"] == "UNAVAILABLE"
    assert ii_mapping.classify({"affected_activities": [], "unresolved_mappings": []}, KNOWN)["status"] == "REFUSED"


# ------------------------------------------------------------- context binding (project/revision correspondence)
def test_context_binding_missing_incompatible_and_bound():
    v = S.ii_view_mock()
    m = cls(v, binding=None)                                              # no binding supplied
    assert m["status"] == "CLASSIFIED" and m["context_binding"]["status"] == "UNBOUND" and m["schedule_context_usable"] is False
    assert set(m["context_binding"]["missing"]) == set(ii_mapping.BINDING_FIELDS)
    part = S.ii_binding(v); part.pop("revised_file_sha256")
    assert cls(v, binding=part)["context_binding"]["missing"] == ["revised_file_sha256"] and cls(v, binding=part)["schedule_context_usable"] is False
    for field, value in (("project_id", "OTHER"), ("baseline_revision_id", "REV-9"), ("revised_revision_id", "REV-9"),
                         ("baseline_file_sha256", "0" * 64), ("revised_file_sha256", "0" * 64)):
        r = cls(v, binding=S.ii_binding(v) | {field: value})
        assert r["status"] == "INCOMPATIBLE_CONTEXT" and "confirmed" not in r and r["context_binding"]["problems"], field
    assert cls(v, binding=S.ii_binding(v) | {"revision_fingerprint": "0" * 64})["status"] == "INCOMPATIBLE_CONTEXT"
    ok = cls(v, binding=S.ii_binding(v) | {"revision_fingerprint": "c" * 64})
    assert ok["context_binding"]["status"] == "BOUND" and "caller-asserted" in ok["context_binding"]["basis"]
    # a fingerprint alone is not a binding
    assert cls(v, binding={"revision_fingerprint": "c" * 64})["context_binding"]["status"] == "UNBOUND"


def test_workflow_reports_context_and_keeps_identities_separate():
    v = S.ii_view_mock()
    plain = assess(req(), **S.KW)
    r = assess(req(information_intelligence=v, information_intelligence_binding=S.ii_binding(v)), **S.KW)
    assert r["information_intelligence"]["context_binding"]["status"] == "BOUND"
    un = assess(req(information_intelligence=v), **S.KW)
    assert un["information_intelligence"]["context_binding"]["status"] == "UNBOUND" and un["information_intelligence"]["schedule_context_usable"] is False
    bad = assess(req(information_intelligence=v, information_intelligence_binding=S.ii_binding(v) | {"project_id": "OTHER"}), **S.KW)
    assert bad["information_intelligence"]["status"] == "INCOMPATIBLE_CONTEXT" and bad["status"] == "COMPUTED_DRAFT"
    for x in (r, un, bad):
        for k in ("schedule_impact", "cost_impact", "input_fingerprints", "statuses"):
            assert x[k] == plain[k]                                      # II never changes scheduling results
    assert r["identity"]["information_intelligence"]["ii_revision_fingerprint"] == "c" * 64
    assert r["identity"]["input_fingerprint"]["baseline"] != "c" * 64
    assert r["identity"]["canonical_programme_identity"]["status"] == "NOT_ESTABLISHED"        # no canonical digest claimed
    assert r["identity"]["execution_authorization"] == "SYNTHETIC_DEVELOPMENT_ONLY" and r["information_intelligence"]["execution_authorization"] == "NONE"
    assert assess(req(information_intelligence=v, input_fingerprint_pin={"baseline": "c" * 64}), **S.KW)["status"] == "REFUSED"
    cc = assess(req(information_intelligence=v, information_intelligence_binding=S.ii_binding(v), controlled_case_id="PMI-CONTROLLED-INTEGRATED-DEMO-01"), **S.KW)
    assert cc["refusal"]["code"] == "CONTROLLED_CASE_EXECUTION_NOT_AUTHORIZED"


def test_r1_support_identity_gate(tmp_path):
    assert len(r1_support.verify(str(tmp_path))) == 19
    with pytest.raises(RuntimeError):
        r1_support.load(str(tmp_path))


# ------------------------------------------------------------- ENGINE-TO-ADAPTER (real R1)
needs_r1 = pytest.mark.skipif(not R1 or not os.path.isdir(R1), reason="PMI_II_R1_DIR not set: real R1 not available")


@pytest.fixture(scope="module")
def real(tmp_path_factory):
    pytest.importorskip("ifcopenshell")
    import synthetic_ifc as X
    w = tmp_path_factory.mktemp("r1")
    c = X.make_case(w / "case")
    view = r1_support.assess_revision(R1, project_label="SYNTHETIC", store_dir=w / "store", **c)
    noexp = r1_support.assess_revision(R1, project_label="SYNTHETIC", store_dir=w / "store2", **(c | {"explicit_map": None}))
    return {"view": view, "noexp": noexp, "X": X}


@needs_r1
def test_real_r1_executed_and_bytes_preserved(real):
    v = real["view"]
    assert v["status"] == "OK" and v["errors"] == [] and v["revision"]["fingerprint"]
    assert v["result"]["assessment_identity"]["assessment_id"].startswith("ASM-")
    assert r1_support.verify(R1) == []                                   # R1 bytes unchanged after execution
    assert not any("ii_orchestrator_bridge" in m for m in sys.modules)   # Claude 11 bridge not admitted


@needs_r1
def test_real_r1_output_classified_by_adapter(real):
    X, v = real["X"], real["view"]
    m = cls(v)
    assert m["status"] == "CLASSIFIED" and m["context_binding"]["status"] == "BOUND"
    assert [(c["global_id"], c["activity_id"]) for c in m["confirmed"]] == [(X.GIDS["BEM-1"], "B")]
    assert [(p["global_id"], p["activity_id"]) for p in m["potential"]] == [(X.GIDS["COL-2"], "C")]
    assert [x["global_id"] for x in m["potential_superseded_by_explicit"]] == [X.GIDS["BEM-1"]]
    assert [u["global_id"] for u in m["unresolved_element_mappings"]] == [X.GIDS["WAL-1"]]
    assert any(u["global_id"] == X.GIDS["COL-2"] and u["state"] == "MAPPING UNRESOLVED" for u in m["unresolved_requirement_mappings"])
    assert any(u.get("state") == "UNSUPPORTED" for u in m["unresolved_requirement_mappings"])
    assert m["requirements"]["count"] == 16 and all(q["approval_status"] == "NOT APPROVED" and q["requirement_status"] == "RULE_DERIVED_POTENTIAL" for q in m["requirements"]["items"])
    assert len(m["riba_impacts"]) == 24 and all(r["numerical_delay_minutes"] is None for r in m["riba_impacts"])
    assert m["identities"]["ii_revision_fingerprint"] == v["revision"]["fingerprint"]
    assert m["identities"]["ii_assessment_id"] == v["result"]["assessment_identity"]["assessment_id"]


@needs_r1
def test_real_r1_into_scheduling_workflow_changes_nothing(real):
    v = real["view"]
    plain = assess(req(), **S.KW)
    r = assess(req(information_intelligence=v, information_intelligence_binding=S.ii_binding(v)), **S.KW)
    assert r["status"] == "COMPUTED_DRAFT" and r["information_intelligence"]["status"] == "CLASSIFIED"
    for k in ("schedule_impact", "cost_impact", "input_fingerprints", "statuses"):
        assert r[k] == plain[k]
    assert r["identity"]["input_fingerprint"]["baseline"] != v["revision"]["fingerprint"]

    def strip(x):      # solver wall-clock fields legitimately differ between any two runs
        if isinstance(x, dict):
            return {k: strip(y) for k, y in x.items() if not k.endswith("runtime_seconds")}
        return [strip(y) for y in x] if isinstance(x, list) else x
    assert strip(r["programme_output"]) == strip(plain["programme_output"])
    wrong = assess(req(information_intelligence=v, information_intelligence_binding=S.ii_binding(v) | {"baseline_file_sha256": "0" * 64}), **S.KW)
    assert wrong["information_intelligence"]["status"] == "INCOMPATIBLE_CONTEXT"
    assert assess(req(information_intelligence=v), **S.KW)["information_intelligence"]["context_binding"]["status"] == "UNBOUND"


@needs_r1
def test_real_r1_without_explicit_records_is_unresolved_not_zero(real):
    X, v = real["X"], real["noexp"]
    assert v["status"] == "OK" and v["result"]["affected_activities"] == []
    m = cls(v)
    assert m["confirmed"] == [] and m["schedule_impact_of_findings"] == "UNRESOLVED" and m["notes"]
    assert {p["global_id"] for p in m["potential"]} == {X.GIDS["BEM-1"], X.GIDS["COL-2"]}
    assert assess(req(information_intelligence=v, information_intelligence_binding=S.ii_binding(v)), **S.KW)["schedule_impact"] == assess(req(), **S.KW)["schedule_impact"]
