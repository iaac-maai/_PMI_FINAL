"""Scheduling/cost invariance: assess() with and without the real R1 api_view. usage: invariance.py PKG_ROOT VIEW.json OUT.json"""
import json, sys, platform
root, vf, out = sys.argv[1:4]
sys.path[:0] = [root, root + "/tests"]
import synthetic as S
from pmi_orchestration import assess
def strip(x):      # solver wall-clock fields legitimately differ between any two runs
    if isinstance(x, dict):
        return {k: strip(v) for k, v in x.items() if not k.endswith("runtime_seconds")}
    return [strip(v) for v in x] if isinstance(x, list) else x


view = json.load(open(vf)); rev = view["revision"]
bind = {"project_id": "SYNTH-P1", "baseline_revision_id": "REV-0001", "revised_revision_id": "REV-0002",
        "baseline_file_sha256": rev["baseline_sha256"], "revised_file_sha256": rev["revised_sha256"]}
base = {"project_id": "SYNTH-P1", "baseline": S.baseline(), "revised": S.revised()}
plain = assess(base, **S.KW); with_ii = assess(base | {"information_intelligence": view, "information_intelligence_binding": bind}, **S.KW)
inv = {k: plain[k] == with_ii[k] for k in ("schedule_impact", "cost_impact", "input_fingerprints", "statuses")}
inv["baseline_programme_output_excluding_solver_wallclock"] = strip(plain["programme_output"]["baseline"]) == strip(with_ii["programme_output"]["baseline"])
inv["revised_programme_output_excluding_solver_wallclock"] = strip(plain["programme_output"]["revised_draft"]) == strip(with_ii["programme_output"]["revised_draft"])
print("invariant (assess without II == with real R1 api_view):", inv)
print("CPM delta:", plain["schedule_impact"]["cpm"]["delta_minutes"], "| CP-SAT:", plain["schedule_impact"]["cpsat"]["baseline_makespan_minutes"], "->", plain["schedule_impact"]["cpsat"]["revised_makespan_minutes"],
      "| cost diff:", plain["cost_impact"]["difference_eur"])
print("identity separation:", {"ii_revision_fingerprint": with_ii["identity"]["information_intelligence"]["ii_revision_fingerprint"][:12] + "...",
      "scheduling_input_fingerprint": with_ii["identity"]["input_fingerprint"]["baseline"][:12] + "...", "canonical_programme_identity": with_ii["identity"]["canonical_programme_identity"]["status"]})
json.dump({"invariance": inv, "python": platform.python_version(), "platform": platform.platform()}, open(out, "w"), indent=1)
assert all(inv.values())
