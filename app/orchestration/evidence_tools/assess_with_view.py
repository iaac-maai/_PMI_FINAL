"""Pass a saved native R1 api_view into assess() of the package at PKG_ROOT (predecessor or successor).
usage: python -I -B assess_with_view.py PKG_ROOT VIEW.json"""
import json, sys
root, vf = sys.argv[1:3]
sys.path[:0] = [root, root + "/tests"]
import synthetic as S
from pmi_orchestration import assess
view = json.load(open(vf))
rev = view["revision"]
bind = {"project_id": "SYNTH-P1", "baseline_revision_id": "REV-0001", "revised_revision_id": "REV-0002",
        "baseline_file_sha256": rev["baseline_sha256"], "revised_file_sha256": rev["revised_sha256"]}
r = assess({"project_id": "SYNTH-P1", "baseline": S.baseline(), "revised": S.revised(), "information_intelligence": view,
            "information_intelligence_binding": bind}, **S.KW)
ii = r["information_intelligence"]
print("assess status:", r["status"], "| statuses.scheduling:", r["statuses"]["scheduling"])
print("information_intelligence.status:", ii["status"])
if ii["status"] == "REFUSED":
    print("reason:", ii.get("reason"))
else:
    f = lambda rows: [(c["global_id"][:6], c["activity_id"]) for c in rows]
    print("context:", ii["context_binding"]["status"], "| confirmed:", f(ii["confirmed"]), "| potential:", f(ii["potential"]),
          "| superseded dup:", f(ii["potential_superseded_by_explicit"]))
    print("unresolved elements:", [(u["global_id"][:6], u["ifc_type"], u["state"]) for u in ii["unresolved_element_mappings"]], "| unresolved requirement-level:", len(ii["unresolved_requirement_mappings"]))
    print("requirements:", ii["requirements"]["count"], {(q["requirement_status"], q["approval_status"]) for q in ii["requirements"]["items"]})
    print("riba:", len(ii["riba_impacts"]), "| numeric delays:", [x["numerical_delay_minutes"] for x in ii["riba_impacts"] if x["numerical_delay_minutes"] is not None], "| duration_impact:", {x["duration_impact"] for x in ii["riba_impacts"]})
    print("identities:", {k: (v[:12] + "..." if isinstance(v, str) and len(v) > 24 else v) for k, v in ii["identities"].items() if k != "role"})
    print("schedule_effect:", ii["schedule_effect"][:60], "| execution_authorization:", ii["execution_authorization"])
