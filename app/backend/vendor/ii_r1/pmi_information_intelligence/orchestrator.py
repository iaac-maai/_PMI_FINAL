"""Automatic orchestration: the product's own comparison output + existing project records -> Information Intelligence.

No manual changes.json / registers.json upload is needed. `data/changes.json` is the comparison engine's own output
(scripts/detect_changes.py, run by the product when an architect imports a revised IFC). Project records are read from the
existing repository records only (data/baseline_schedule.csv, which carries the activities, predecessors and the IFC types each
activity counts). Absent registers (progress, milestones, stakeholders, RIBA activity-stage map) are passed as absent - never
fabricated - and the assessment reports them as unresolved.

Lifecycle: every assessment carries a `fingerprint` over ALL material inputs: project identity, baseline and revised IFC hashes,
the comparison output hash, the content of the project records used (activity record, explicit element-activity map), and the
implementation identity (module source, rule set, orchestrator). `load_current()` returns a stored assessment only if the
fingerprint recomputed from the files on disk equals the stored one; otherwise STALE or MISSING. Modification times are NOT used.
The comparison output is verified to belong to the loaded IFC pair (recorded IFC hashes; for older outputs without hashes a
GlobalId cross-check against both IFC files) before an assessment is built.

Activity semantics: an element is assigned to an activity ONLY by an explicit record (data/element_activity_map.json). A
type-level relationship (data/baseline_schedule.csv quantity_types) is reported separately as a POTENTIAL type-based
association; it never enters the assessment as an assignment, an affected activity or a dependency.

Backend entry point (no Streamlit import): `assess_active_revision(root)` -> dict, see `api_view`.
"""
from __future__ import annotations

import csv
import hashlib
import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from . import ifc_evidence
from .contracts import INPUT_SCHEMA_VERSION, MODULE_VERSION, InputValidationError
from .rules import default_rules
from .element_mapping import base_class, evidence_reference_from_changes, from_changes_json
from .engine import assess
from .validation import validate_output

ENVELOPE_SCHEMA = "pmi.information_intelligence.envelope/1.1.0"
EXPLICIT_MAP = Path("data") / "element_activity_map.json"
STORE = Path("data") / "information_intelligence"

OK, FAILED, STALE, MISSING = "OK", "FAILED", "STALE", "MISSING"
BASIS_POTENTIAL = "TYPE_LEVEL_POTENTIAL_ASSOCIATION"
BASIS_EXPLICIT = "EXPLICIT_ELEMENT_ACTIVITY_RECORD"


def _sha(path: Path) -> str | None:
    if not path.is_file():
        return None
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


@dataclass(frozen=True)
class RevisionContext:
    """Explicit project and revision context. The backend supplies this; no global application state is read.
    Required: project_label, baseline_ifc, revised_ifc, changes_path (the comparison engine's output), store_dir.
    Optional: activity_record (CSV: id,activity,predecessors,quantity_types), explicit_map (JSON element->activity records with
    provenance), baseline_name / revised_name (display names), project_id (default derived from project_label)."""
    project_label: str
    baseline_ifc: Path
    revised_ifc: Path
    changes_path: Path
    store_dir: Path
    activity_record: Path | None = None
    explicit_map: Path | None = None
    baseline_name: str | None = None
    revised_name: str | None = None
    project_id: str | None = None


def context_from_root(root: Path) -> RevisionContext:
    """Adapter for the repository layout used by the Streamlit app / run_pipeline.py (backward compatible)."""
    root = Path(root)
    sf = root / "data" / "models_in_use.json"
    state = json.loads(sf.read_text(encoding="utf-8")) if sf.is_file() else {"label": "test case"}
    return RevisionContext(project_label=str(state.get("label") or "unlabelled"), baseline_ifc=root / "models" / "original.ifc",
                           revised_ifc=root / "models" / "revised.ifc", changes_path=root / "data" / "changes.json",
                           store_dir=root / STORE, activity_record=root / "data" / "baseline_schedule.csv",
                           explicit_map=root / EXPLICIT_MAP, baseline_name=state.get("v1"), revised_name=state.get("v2"))


def _ctx(x) -> RevisionContext:
    return x if isinstance(x, RevisionContext) else context_from_root(Path(x))


def engine_identity() -> dict:
    """Identity of the implementation that produces an assessment: module source, schemas, default rule set, orchestrator."""
    pkg = Path(__file__).resolve().parent
    h = hashlib.sha256()
    for f in sorted([*pkg.glob("*.py"), *pkg.glob("schemas/*.json")]):
        if f.name == "streamlit_panel.py":  # presentation only
            continue
        h.update(f.name.encode() + b"\0" + f.read_bytes())
    rules = default_rules()
    return {"module_version": MODULE_VERSION, "rule_set": f"{rules['rule_set_id']}@{rules['rule_set_version']}",
            "implementation_sha256": h.hexdigest()}


def identity(ctx) -> dict:
    """Active project and revision pair plus every other material input."""
    ctx = _ctx(ctx)
    label = ctx.project_label
    ident = {"project_label": label, "baseline_file": ctx.baseline_name or ctx.baseline_ifc.name,
             "revised_file": ctx.revised_name or ctx.revised_ifc.name,
             "baseline_sha256": _sha(ctx.baseline_ifc), "revised_sha256": _sha(ctx.revised_ifc), "changes_sha256": _sha(ctx.changes_path),
             "activity_record_sha256": _sha(ctx.activity_record) if ctx.activity_record else None,
             "explicit_activity_map_sha256": _sha(ctx.explicit_map) if ctx.explicit_map else None}
    ident["project_id"] = ctx.project_id or "PMI-LOCAL-" + re.sub(r"[^A-Z0-9]+", "-", label.upper()).strip("-")
    b, r = ident["baseline_sha256"], ident["revised_sha256"]
    ident["revision_id"] = f"REV-{b[:8]}-{r[:8]}".upper() if b and r else None
    ident["engine"] = engine_identity()
    ident["fingerprint"] = hashlib.sha256(json.dumps(ident, sort_keys=True).encode()).hexdigest()
    return ident


# ---------------------------------------------------------------- comparison provenance
def verify_comparison_binding(changes_doc: dict, ident: dict, ctx) -> tuple[str, list[str]]:
    """Does this comparison output belong to the loaded baseline/revised pair? Returns (basis, problems)."""
    ob, rb = changes_doc.get("original_sha256"), changes_doc.get("revised_sha256")
    if ob or rb:
        probs = []
        if ob != ident["baseline_sha256"]:
            probs.append("comparison was produced from a different baseline IFC than the one loaded")
        if rb != ident["revised_sha256"]:
            probs.append("comparison was produced from a different revised IFC than the one loaded")
        return "RECORDED_IFC_HASHES", probs
    # legacy output without hashes: cross-check element identities against both IFC files
    try:
        import ifcopenshell
        ids = []
        ctx = _ctx(ctx)
        for pth in (ctx.baseline_ifc, ctx.revised_ifc):
            m = ifcopenshell.open(str(pth))
            ids.append({e.GlobalId for e in m.by_type("IfcBuildingElement") if e.GlobalId})
    except Exception as exc:  # noqa: BLE001
        return "GLOBALID_CROSSCHECK", [f"cannot verify the comparison against the IFC pair: {type(exc).__name__}: {exc}"]
    a, b = ids
    rows = changes_doc.get("all_elements", [])
    probs = []
    if {r["global_id"] for r in rows} != (a | b):
        probs.append("the comparison's element set differs from the union of the loaded baseline and revised IFC elements")
    for r in rows:
        want = {"ADDED": (False, True), "DELETED": (True, False), "MODIFIED": (True, True), "UNCHANGED": (True, True)}.get(r.get("status"))
        if want is None or (r["global_id"] in a, r["global_id"] in b) != want:
            probs.append(f"element {r['global_id']} has status {r.get('status')} inconsistent with the loaded IFC pair")
            break
    return "GLOBALID_CROSSCHECK", probs


# ---------------------------------------------------------------- activities
def _activity_records(ctx) -> tuple[list[dict], list[str]]:
    path = _ctx(ctx).activity_record
    if path is None or not Path(path).is_file():
        return [], ["No project activity record supplied: activity register absent."]
    acts = []
    for row in csv.DictReader(path.open(encoding="utf-8")):
        types = sorted({t.strip() for t in (row.get("quantity_types") or "").split(";") if t.strip()})
        preds = [p.strip() for p in (row.get("predecessors") or "").replace(";", ",").split(",") if p.strip()]
        acts.append({"activity_id": row["id"], "description": row["activity"], "predecessors": preds, "types": types})
    for a in acts:
        a["successors"] = [b["activity_id"] for b in acts if a["activity_id"] in b["predecessors"]]
    return acts, []


def explicit_map(ctx) -> tuple[dict[str, list[str]], list[str]]:
    """Explicit element->activity records: [{"global_id","activity_id","provenance"}]. Records without provenance are rejected."""
    p = _ctx(ctx).explicit_map
    if p is None or not Path(p).is_file():
        return {}, []
    out: dict[str, list[str]] = {}
    bad = []
    for rec in json.loads(p.read_text(encoding="utf-8")):
        if rec.get("global_id") and rec.get("activity_id") and rec.get("provenance"):
            out.setdefault(rec["activity_id"], []).append(rec["global_id"])
        else:
            bad.append(f"rejected incomplete explicit mapping record: {rec}")
    return out, bad


def activity_semantics(ctx, changes: list[dict]) -> dict:
    """Separate explicit assignments, potential type-level associations and unresolved elements."""
    acts, notes = _activity_records(ctx)
    explicit, bad = explicit_map(ctx)
    known = {a["activity_id"] for a in acts}
    notes += bad + [f"explicit record names unknown activity {k}" for k in explicit if k not in known]
    explicit = {k: sorted(set(v)) for k, v in explicit.items() if k in known}
    expl_gids = {g for v in explicit.values() for g in v}
    potential = []
    for c in changes:
        cls = base_class(c["ifc_type"])
        for a in acts:
            if cls in a["types"] or c["ifc_type"] in a["types"]:
                potential.append({"global_id": c["global_id"], "ifc_type": c["ifc_type"], "activity_id": a["activity_id"],
                                  "basis": BASIS_POTENTIAL, "status": "POTENTIAL - NOT AN ELEMENT-SPECIFIC ASSIGNMENT",
                                  "source": "data/baseline_schedule.csv quantity_types (activity counts this IFC type)"})
    pot_gids = {x["global_id"] for x in potential}
    unresolved = [{"global_id": c["global_id"], "ifc_type": c["ifc_type"], "state": "MAPPING UNRESOLVED",
                   "reason": "No explicit activity record and no type-level association in the project activity record."}
                  for c in changes if c["global_id"] not in expl_gids and c["global_id"] not in pot_gids]
    return {"activities": acts, "explicit": [{"global_id": g, "activity_id": a, "basis": BASIS_EXPLICIT}
                                              for a, gs in sorted(explicit.items()) for g in gs],
            "explicit_by_activity": explicit, "potential_type_based": potential, "unresolved": unresolved, "notes": notes}


def build_input(ctx, changes_doc: dict, ident: dict, sem: dict | None = None, evidence: dict | None = None) -> dict:
    changed = from_changes_json(changes_doc)
    sem = sem or activity_semantics(ctx, changes_doc.get("changes", []))
    for e in changed:
        ev = (evidence or {}).get(e["global_id"])
        if ev is not None:
            e["source_record"]["ifc_evidence"] = ev
    activities = [{"activity_id": a["activity_id"], "description": a["description"],
                   "linked_element_ids": sem["explicit_by_activity"].get(a["activity_id"], []),  # EXPLICIT records only
                   **({"predecessors": a["predecessors"]} if a["predecessors"] else {}),
                   **({"successors": a["successors"]} if a["successors"] else {})} for a in sem["activities"]]
    absent = ["construction_progress", "milestone_register", "stakeholder_register", "riba_configuration activity-stage map",
              "manually confirmed construction_requirements"]
    return {
        "schema_version": INPUT_SCHEMA_VERSION,
        "project_context": {"project_id": ident["project_id"], "name": f"Active product project: {ident['project_label']}"},
        "model_revision": {
            "revision_id": ident["revision_id"], "baseline_reference": ident["baseline_file"], "source_model": ident["revised_file"],
            "provenance": ("Constructed internally from the product's comparison output (data/changes.json; baseline "
                           f"sha256 {ident['baseline_sha256']}, revised sha256 {ident['revised_sha256']}) and the existing "
                           "project activity record. Activities are linked to elements ONLY by explicit records; type-level "
                           "associations are potential and are not passed as assignments. Absent project records (not "
                           "fabricated): " + "; ".join(absent) + ". " + " ".join(sem["notes"]))},
        "changed_elements": changed,
        "activity_register": activities,
        "evidence_references": [evidence_reference_from_changes(changes_doc, "data/changes.json")],
    }


# ---------------------------------------------------------------- lifecycle
def _store_path(ctx) -> Path:
    return _ctx(ctx).store_dir / "current.json"


def run(root_or_context) -> dict:
    """Execute the whole chain for the revision pair and persist the envelope. Accepts a RevisionContext (preferred for a
    backend) or a repository root (Streamlit/pipeline layout). Never raises: returns a status envelope."""
    ctx = _ctx(root_or_context)
    root = ctx
    ident = identity(ctx)
    env = {"envelope_schema": ENVELOPE_SCHEMA, "identity": ident, "generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "status": FAILED, "errors": [], "assessment": None, "input_sha256": None, "comparison_binding": None,
           "activity_associations": None, "ifc_extraction": None}
    try:
        if not ident["baseline_sha256"]:
            raise ValueError(f"Missing baseline IFC ({ctx.baseline_ifc.name}).")
        if not ident["revised_sha256"]:
            raise ValueError(f"Missing revised IFC ({ctx.revised_ifc.name}).")
        ch = ctx.changes_path
        if not ch.is_file():
            raise ValueError("The comparison has not produced its output for this revision pair.")
        changes_doc = json.loads(ch.read_text(encoding="utf-8"))
        basis, probs = verify_comparison_binding(changes_doc, ident, ctx)
        env["comparison_binding"] = {"basis": basis, "verified": not probs, "problems": probs}
        if probs:
            raise ValueError("Comparison output does not belong to the loaded IFC pair: " + "; ".join(probs))
        changes = changes_doc.get("changes", [])
        gids = [c["global_id"] for c in changes]
        evidence = {"baseline": ifc_evidence.extract(ctx.baseline_ifc, gids),
                    "revised": ifc_evidence.extract(ctx.revised_ifc, gids)}
        env["ifc_extraction"] = {"scope": "materials, quantities, properties, spatial containment, explicit IfcRelConnectsElements",
                                 "inferred_relationships": "none", "by_element": {g: {"baseline": evidence["baseline"][g], "revised": evidence["revised"][g]} for g in gids}}
        sem = activity_semantics(ctx, changes)
        env["activity_associations"] = {k: sem[k] for k in ("explicit", "potential_type_based", "unresolved", "notes")}
        doc = build_input(ctx, changes_doc, ident, sem, {g: env["ifc_extraction"]["by_element"][g] for g in gids})
        env["input_sha256"] = hashlib.sha256(json.dumps(doc, sort_keys=True).encode()).hexdigest()
        result = assess(doc)  # validates the constructed input internally
        problems = validate_output(result)
        if problems:
            raise ValueError("Assessment output failed its own schema: " + "; ".join(problems[:3]))
        env.update(status=OK, assessment=result)
    except InputValidationError as exc:
        env["errors"] = list(exc.errors)
    except Exception as exc:  # noqa: BLE001 - report, never substitute
        env["errors"] = [f"{type(exc).__name__}: {exc}"]
    p = _store_path(ctx)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(env, indent=1, sort_keys=True, ensure_ascii=False, default=str), encoding="utf-8")
    return env


def load_current(root_or_context) -> dict:
    """The stored assessment only if its fingerprint (all material inputs) equals the one recomputed from disk now."""
    ctx = _ctx(root_or_context)
    p = _store_path(ctx)
    now = identity(ctx)
    if not p.is_file():
        return {"status": MISSING, "identity": now, "errors": ["No assessment has been computed for the loaded revision pair."]}
    env = json.loads(p.read_text(encoding="utf-8"))
    was = env.get("identity", {})
    if was.get("fingerprint") != now["fingerprint"]:
        changed = sorted(k for k in now if k != "fingerprint" and was.get(k) != now[k])
        return {"status": STALE, "identity": now, "stored_identity": was, "changed_inputs": changed,
                "errors": ["The stored assessment was computed from different inputs (" + ", ".join(changed) + ") and is not shown."]}
    return env


def ensure_current(root_or_context) -> dict:
    env = load_current(root_or_context)
    return env if env["status"] in (OK, FAILED) else run(root_or_context)


# ---------------------------------------------------------------- reusable backend interface (no Streamlit)
def api_view(env: dict) -> dict:
    """Stable, presentation-independent view of an envelope for any backend or UI."""
    a = env.get("assessment") or {}
    ident = env.get("identity", {})
    return {
        "status": env["status"],                                   # OK | FAILED | STALE | MISSING
        "stale": env["status"] == STALE, "errors": env.get("errors", []),
        "project": {"project_id": ident.get("project_id"), "label": ident.get("project_label")},
        "revision": {"revision_id": ident.get("revision_id"), "baseline_sha256": ident.get("baseline_sha256"),
                     "revised_sha256": ident.get("revised_sha256"), "fingerprint": ident.get("fingerprint")},
        "source_evidence": {"comparison_binding": env.get("comparison_binding"), "comparison_sha256": ident.get("changes_sha256"),
                            "ifc_extraction": env.get("ifc_extraction"), "evidence_references": None},
        "result": {k: a.get(k) for k in ("assessment_identity", "changed_elements", "potential_requirements", "riba_impacts",
                                         "affected_activities", "relationships", "outstanding_approvals", "limitations",
                                         "evidence_status", "diagnostics")} if a else None,
        "activity_associations": env.get("activity_associations"),
        "unresolved": a.get("unresolved_mappings", []) if a else [],
    }


def assess_active_revision(root_or_context, recompute: bool = False) -> dict:
    """Entry point for an application backend: returns `api_view` for the active revision pair (computing it if needed)."""
    return api_view(run(root_or_context) if recompute else ensure_current(root_or_context))
