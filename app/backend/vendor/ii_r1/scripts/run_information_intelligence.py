"""Pipeline step: Information Intelligence for the active revision pair (no manual JSON upload). Runs after detect_changes."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pmi_information_intelligence import orchestrator  # noqa: E402

env = orchestrator.run(ROOT)
a = env.get("assessment") or {}
print(f"Information Intelligence: {env['status']}  project={env['identity']['project_id']}  revision={env['identity']['revision_id']}")
if env["status"] == "OK":
    print(f"  assessment={a['assessment_identity']['assessment_id']}  changed_elements={len(a['changed_elements'])}  "
          f"requirements={len(a['potential_requirements'])}  riba_impacts={len(a['riba_impacts'])}  unresolved={len(a['unresolved_mappings'])}")
else:
    print("  errors:", *env["errors"], sep="\n    ")
    sys.exit(1)
