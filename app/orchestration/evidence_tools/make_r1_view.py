"""Run the REAL R1 (identity-verified) on a SYNTHETIC IFC4 pair; save its native api_view.
usage: python -I -B make_r1_view.py R1_DIR WORKDIR OUT.json"""
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(os.path.dirname(here), "tests")]
import synthetic_ifc as X, r1_support
r1, w, out = sys.argv[1:4]
c = X.make_case(w + "/case")
v = r1_support.assess_revision(r1, project_label="SYNTHETIC", store_dir=w + "/store", **c)
json.dump(v, open(out, "w"), indent=1)
print("R1 status:", v["status"], "| explicit:", len(v["activity_associations"]["explicit"]), "| potential:", len(v["activity_associations"]["potential_type_based"]),
      "| unresolved elements:", len(v["activity_associations"]["unresolved"]), "| requirements:", len(v["result"]["potential_requirements"]), "| riba:", len(v["result"]["riba_impacts"]))
print("R1 files verified byte-identical after run:", r1_support.verify(r1) == [])
