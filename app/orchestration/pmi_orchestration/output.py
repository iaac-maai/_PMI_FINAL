"""Machine-readable programme output: reuses pmi_core.schedule_result and adds Gantt-compatible rows."""
from . import _engines
from .contracts import DRAFT_LABEL, OUTSTANDING_GATES


def programme_output(p, side, prog_digest, canonical=None):
    cpm, cps = side["cpm"]["result"], side["cpsat"]["result"]
    unified = _engines.load()["schedule_result"](optimized=cps, baseline=cpm, project_id=p["project_id"],
                              provenance={"input_fingerprint_sha256": prog_digest, "revision_id": p["revision_id"]})
    crit = set(cpm["critical_activity_ids"])
    preds = {}
    for e in p["edges"]:
        preds.setdefault(e["successor_id"], []).append(e["predecessor_id"])
    byid = {a["id"]: a for a in p["activities"]}
    rows = [{"id": a["id"], "kind": a["kind"], "start": a["start"], "finish": a["finish"], "segments": a["segments"],
             "predecessors": sorted(preds.get(a["id"], [])), "resources": byid[a["id"]]["resources"],
             "cpm_critical": a["id"] in crit, "input_state": byid[a["id"]]["input_state"]}
            for a in cps["activities"]]
    return {"label": DRAFT_LABEL, "canonical_programme_identity": canonical or {"sha256": None, "status": "NOT_ESTABLISHED"}, "approval_status": "NOT_APPROVED", "programme_id": None,
            "revision_id": p["revision_id"], "input_fingerprint_sha256": prog_digest,
            "outstanding_gates": OUTSTANDING_GATES, "scheduling_proof": side["cpsat"]["proof"],
            "gantt_rows": rows, "unified_schedule": unified}
