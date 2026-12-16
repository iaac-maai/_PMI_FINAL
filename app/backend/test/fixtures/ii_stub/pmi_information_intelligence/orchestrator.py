"""TEST STAND-IN for the interface the backend bridge calls. It writes an envelope with the documented identity fields and one made-up
finding per changed element, so that import, storage, sealing and linking can be tested without Information Intelligence R1."""
import csv, hashlib, json
from dataclasses import dataclass
from pathlib import Path

KEYS = ("assessment_identity", "changed_elements", "potential_requirements", "riba_impacts", "affected_activities", "relationships",
        "outstanding_approvals", "limitations", "evidence_status", "diagnostics")


@dataclass
class RevisionContext:
    project_label: str
    baseline_ifc: Path
    revised_ifc: Path
    changes_path: Path
    store_dir: Path
    activity_record: Path = None
    explicit_map: Path = None
    baseline_name: str = None
    revised_name: str = None
    project_id: str = None


def _sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest() if p else None


def _implementation():
    pkg, h = Path(__file__).resolve().parent, hashlib.sha256()
    for f in sorted([*pkg.glob("*.py"), *pkg.glob("schemas/*.json")]):
        h.update(f.name.encode() + b"\0" + f.read_bytes())
    return h.hexdigest()


def _identity(c):
    i = {"project_label": c.project_label, "project_id": c.project_id, "baseline_file": c.baseline_name, "revised_file": c.revised_name,
         "baseline_sha256": _sha(c.baseline_ifc), "revised_sha256": _sha(c.revised_ifc), "changes_sha256": _sha(c.changes_path),
         "activity_record_sha256": _sha(c.activity_record), "explicit_activity_map_sha256": _sha(c.explicit_map),
         "revision_id": "STUB", "engine": {"module_version": "stub", "rule_set": "stub", "implementation_sha256": _implementation()}}
    i["fingerprint"] = hashlib.sha256(json.dumps(i, sort_keys=True).encode()).hexdigest()
    return i


def load_current(c):
    p, now = c.store_dir / "current.json", _identity(c)
    if p.is_file():
        env = json.loads(p.read_text(encoding="utf-8"))
        if env["identity"]["fingerprint"] == now["fingerprint"]:
            return env
    return {"status": "STALE", "identity": now}


def assess_active_revision(c):
    env = load_current(c)
    if env["status"] != "OK":
        links = json.loads(c.explicit_map.read_text(encoding="utf-8")) if c.explicit_map else []
        act = {m["global_id"]: m["activity_id"] for m in links}
        gids = [x["global_id"] for x in json.loads(c.changes_path.read_text(encoding="utf-8"))["changes"]]
        a = dict.fromkeys(KEYS)
        a["potential_requirements"] = [{"requirement_id": "R-" + g, "global_id": g, "requirement_type": "STUB", "discipline": "stub"} for g in gids]
        a["riba_impacts"] = [{"impact_id": "I-" + g, "riba_stage": 4, "requirement_id": "R-" + g, "activity_id": act.get(g)} for g in gids]
        a["unresolved_mappings"] = []
        env = {"status": "OK", "identity": _identity(c), "errors": [], "assessment": a, "comparison_binding": None, "ifc_extraction": None,
               "activity_associations": {"explicit": [{"global_id": m["global_id"], "activity_id": m["activity_id"]} for m in links], "potential_type_based": [], "unresolved": [], "notes": []}}
        c.store_dir.mkdir(parents=True, exist_ok=True)
        (c.store_dir / "current.json").write_text(json.dumps(env, sort_keys=True), encoding="utf-8")
    return api_view(env)


def api_view(env):
    a, i = env["assessment"], env["identity"]
    return {"status": env["status"], "stale": False, "errors": [], "project": {"project_id": i["project_id"], "label": i["project_label"]},
            "revision": {k: i[k] for k in ("revision_id", "baseline_sha256", "revised_sha256", "fingerprint")},
            "source_evidence": {"comparison_binding": None, "comparison_sha256": i["changes_sha256"], "ifc_extraction": None, "evidence_references": None},
            "result": {k: a[k] for k in KEYS}, "activity_associations": env["activity_associations"], "unresolved": a["unresolved_mappings"]}
