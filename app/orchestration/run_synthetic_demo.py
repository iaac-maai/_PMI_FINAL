"""Run the orchestration on SYNTHETIC inputs and write machine-readable outputs: python -I -B run_synthetic_demo.py OUTDIR"""
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(here, "tests"), here]
import synthetic as S
from pmi_orchestration import assess
from pmi_orchestration.recovery import select_strategy
import test_orchestration as T

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
dump = lambda n, v: open(os.path.join(out, n), "w", encoding="utf-8").write(json.dumps(v, indent=1, default=str))
req = T.rec_req() | {"assessment_id": "SYNTH-ASSESS-1", 
                     "input_provenance": {"kind": "SYNTHETIC developer inputs", "not": "a construction project"}}
r = assess(req, **S.KW)
dump("assessment_full.json", r)
dump("baseline_programme_output.json", r["programme_output"]["baseline"])
dump("revised_programme_output.json", r["programme_output"]["revised_draft"])
dump("schedule_impact.json", r["schedule_impact"]); dump("cost_impact.json", r["cost_impact"])
dump("recovery.json", r["recovery"]); dump("statuses.json", r["statuses"])
sel = select_strategy(r, {"strategy_id": "S-CREW2", "selected_by": "developer test", "basis": "synthetic selection for test"})
dump("selected_strategy_proposed_programme.json", sel)
cp = r["schedule_impact"]
print("CPM  baseline/revised minutes:", cp["cpm"]["baseline_makespan_minutes"], cp["cpm"]["revised_makespan_minutes"])
print("CPSAT baseline/revised minutes:", cp["cpsat"]["baseline_makespan_minutes"], cp["cpsat"]["revised_makespan_minutes"],
      cp["cpsat"]["baseline_proof"], cp["cpsat"]["revised_proof"])
print("statuses:", r["statuses"]); print("selection:", sel["status"])
