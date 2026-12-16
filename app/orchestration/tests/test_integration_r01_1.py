"""R01.1 integration regression tests: engine configuration, identity/pin/registry gates, stale context, refusals.
SYNTHETIC inputs only. Developer verification, not independent qualification."""
import json, os, shutil, subprocess, sys
from copy import deepcopy
import pytest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synthetic as S
from pmi_orchestration import assess, is_stale, programme, impact
from pmi_orchestration import _engines
from pmi_orchestration.recovery import select_strategy
import test_orchestration as T

PKG_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENG = _engines.engines_dir()


def req(**kw):
    return {"project_id": "SYNTH-P1", "baseline": S.baseline(), "revised": S.revised()} | kw


def sub(code_env, snippet):
    env = {k: v for k, v in os.environ.items() if k != "PMI_ENGINES_DIR"} | code_env
    prog = f"import sys,json;sys.path[:0]=[{PKG_ROOT!r},{os.path.join(PKG_ROOT,'tests')!r}]\n" + snippet
    p = subprocess.run([sys.executable, "-I", "-B", "-c", prog], capture_output=True, text=True, env=env, timeout=120)
    return p


def test_external_engine_dir_via_env_in_fresh_process(tmp_path):
    copy = tmp_path / "recipient_engines"
    shutil.copytree(ENG, copy, ignore=shutil.ignore_patterns("__pycache__"))
    p = sub({"PMI_ENGINES_DIR": str(copy)},
            "import synthetic as S;from pmi_orchestration import assess\n"
            "r=assess({'project_id':'SYNTH-P1','baseline':S.baseline(),'revised':S.revised()},**S.KW)\n"
            "print(json.dumps([r['status'],r['statuses']['scheduling']]))")
    assert p.returncode == 0, p.stderr
    assert json.loads(p.stdout.strip().splitlines()[-1]) == ["COMPUTED_DRAFT", "COMPUTED"]


def test_missing_engine_directory_refused_not_crashed(tmp_path):
    r = assess(req(), engines_dir=str(tmp_path / "nope"), **S.KW)
    assert r["status"] == "REFUSED" and r["refusal"]["code"] == "ENGINE_DIRECTORY_MISSING"
    p = sub({"PMI_ENGINES_DIR": str(tmp_path / "nope")},
            "from pmi_orchestration import assess\n"
            "r=assess({'project_id':'x','baseline':{},'revised':{}},registry=None,registry_origin=None)\nprint(json.dumps(r['refusal']['code']))")
    assert p.returncode == 0 and json.loads(p.stdout.strip()) == "ENGINE_DIRECTORY_MISSING"
    p = sub({}, "from pmi_orchestration import assess\nprint(assess({},registry=None)['refusal']['code'])")   # no env, no sibling engines/
    assert p.stdout.strip() == "ENGINE_DIRECTORY_MISSING"


def test_engine_identity_mismatch_refused(tmp_path):
    copy = tmp_path / "eng"
    shutil.copytree(ENG, copy, ignore=shutil.ignore_patterns("__pycache__"))
    target = copy / "pmi_core" / "scheduling" / "cpm.py"
    target.write_bytes(target.read_bytes() + b"\n# tampered\n")
    r = assess(req(), engines_dir=str(copy), **S.KW)
    assert r["status"] == "REFUSED" and r["refusal"]["code"] == "ENGINE_IDENTITY_MISMATCH"
    assert r["refusal"]["files"] == [{"file": "pmi_core/scheduling/cpm.py", "problem": "HASH_MISMATCH"}]
    (copy / "pmi_core" / "scheduling" / "calendar.py").unlink()
    files = assess(req(), engines_dir=str(copy), **S.KW)["refusal"]["files"]
    assert {"file": "pmi_core/scheduling/calendar.py", "problem": "MISSING"} in files
    json.dumps(r)


def test_programme_pin_semantics_and_canonical_digest_cannot_authorize():
    b = S.baseline()
    r = assess(req(programme_pin={"baseline": programme.digest(b)}), **S.KW)
    assert r["status"] == "REFUSED" and r["refusal"]["code"] == "IDENTITY_OR_PIN_REFUSED"
    assert r["refusal"]["reasons"][0].startswith("PROGRAMME_PIN_AMBIGUOUS")
    r = assess(req(input_fingerprint_pin={"revised": "f" * 64}), **S.KW)
    assert "REVISED_INPUT_FINGERPRINT_PIN_MISMATCH" in r["errors"] and "statuses" in r
    ok = assess(req(canonical_programme_pin={"baseline": "a" * 64, "revised": "b" * 64}), **S.KW)
    ci = ok["identity"]["canonical_programme_identity"]
    assert ci["status"] == "SUPPLIED_NOT_VERIFIED_HERE" and ok["identity"]["execution_authorization"] == "SYNTHETIC_DEVELOPMENT_ONLY"
    assert ok["identity"]["input_fingerprint"]["baseline"] != "a" * 64        # distinct mechanisms
    assert ok["programme_output"]["baseline"]["canonical_programme_identity"]["status"] == "SUPPLIED_NOT_VERIFIED_HERE"
    assert ok["identity"]["qualification"] == "PENDING" and ok["identity"]["approval"] == "NOT_APPROVED"
    plain = assess(req(), **S.KW)
    assert plain["programme_output"]["baseline"]["canonical_programme_identity"] == {"sha256": None, "status": "NOT_ESTABLISHED"}
    blocked = assess(req(controlled_case_id="PMI-CONTROLLED-INTEGRATED-DEMO-01", canonical_programme_pin={"baseline": "a" * 64}), **S.KW)
    assert blocked["status"] == "REFUSED" and blocked["refusal"]["code"] == "CONTROLLED_CASE_EXECUTION_NOT_AUTHORIZED"
    assert "baseline" not in blocked


def test_registry_gates():
    assert assess(req(), registry=None, registry_origin="production")["refusal"]["code"] == "MISSING_PRODUCTION_REGISTRY"
    assert assess(req(), registry=None, registry_origin="synthetic_test")["refusal"]["code"] == "MISSING_PRODUCTION_REGISTRY"
    assert assess(req(), registry=S.registry())["refusal"]["code"] == "REGISTRY_ORIGIN_UNDECLARED"
    r = req()
    for a in r["baseline"]["activities"] + r["revised"]["activities"]:
        a["input_state"] = "user_provided_project"
    r["baseline"]["resources"]["CREW"]["input_state"] = r["revised"]["resources"]["CREW"]["input_state"] = "hypothetical_fixture"
    assert assess(r, **S.KW)["refusal"]["code"] == "SYNTHETIC_REGISTRY_NOT_PERMITTED"
    prod = assess(req(), registry=S.registry(), registry_origin="production")
    assert prod["status"] == "COMPUTED_DRAFT" and "caller-attested" in prod["registry_origin"]
    with pytest.raises(TypeError):                       # a request-supplied dict is never a registry
        from pmi_orchestration import runner
        runner.run_cpsat(programme.to_engine_inputs(S.baseline())[1], {"pending_approvals": []})


def test_stale_revision_and_selection_context():
    q = req(recovery_strategies=deepcopy(T.STRATS[:1]))
    r = assess(q, **S.KW)
    ok = {"strategy_id": "S-CREW2", "selected_by": "t", "basis": "t"}
    assert select_strategy(r, ok | {"expected_revisions": {"baseline": "REV-0001", "revised": "REV-0002"}})["status"] == "SELECTED"
    assert select_strategy(r, ok | {"expected_revisions": {"baseline": "REV-0001", "revised": "REV-0003"}})["status"] == "STALE_OR_INCOMPATIBLE"
    assert select_strategy(r, ok | {"expected_project_id": "OTHER"})["status"] == "STALE_OR_INCOMPATIBLE"
    assert select_strategy(r, ok | {"expected_strategy_fingerprint": "0" * 64})["status"] == "STALE_OR_INCOMPATIBLE"
    fp = r["recovery"]["alternatives"][0]["input_fingerprint_sha256"]
    assert select_strategy(r, ok | {"expected_strategy_fingerprint": fp})["status"] == "SELECTED"
    q["revised"]["activities"][0]["duration_minutes"] = 125      # revised programme edited after assessment
    assert is_stale(r, q)
    refused = assess(req(), registry=None, registry_origin=None, engines_dir=ENG)
    assert select_strategy(refused, ok)["status"] == "REFUSED"
    assert select_strategy({"status": "COMPUTED_DRAFT"}, ok)["status"] == "REFUSED"


def test_incompatible_basis_blocks_impact_but_not_each_side():
    q = req(); q["revised"]["basis"]["origin"] = "2027-01-05T08:00:00Z"
    r = assess(q, **S.KW)
    assert r["baseline"]["status"] == r["revised"]["status"] == "COMPUTED"
    assert r["schedule_impact"]["status"] == "UNAVAILABLE" and "BASIS_MISMATCH:origin" in r["schedule_impact"]["reasons"]
    q = req(); q["revised"]["project_id"] = "X"
    assert assess(q, **S.KW)["refusal"]["code"] == "IDENTITY_OR_PIN_REFUSED"


def test_machine_readable_refusals_have_uniform_shape():
    cases = [assess(req(), registry=None, registry_origin=None), assess(req(), **S.KW | {"registry": None}),
             assess(req(programme_pin={}), **S.KW), assess(req(controlled_case_id="X"), **S.KW),
             assess(req(), engines_dir="Z:/nope", **S.KW)]
    for r in cases:
        assert r["status"] == "REFUSED" and r["refusal"]["code"] and r["errors"] and r["approval_status"] == "NOT_APPROVED"
        assert r["statuses"]["scheduling"] == "EXECUTION_REFUSED" and r["label"] == "Computed draft: not qualified, not approved"
        json.dumps(r)
