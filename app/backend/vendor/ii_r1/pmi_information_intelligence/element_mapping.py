"""Changed-element interpretation. Consumes existing permitted comparison output; never recomputes geometry."""
from __future__ import annotations

from .contracts import SUPPORTED_IFC_CLASSES, S_UNSUPPORTED

_CHANNELS = ("attribute", "property", "material", "type", "geometry")
_STATUS_TO_CLASS = {"MODIFIED": "DIRECT_MODIFICATION", "ADDED": "ADDED", "DELETED": "REMOVED",
                    "UNCHANGED": "UNCHANGED_WITHIN_SCOPE"}


def base_class(ifc_type: str) -> str:
    """IfcColumnStandardCase -> IfcColumn (same folding as scripts/schedule_engine.base_type)."""
    for suffix in ("StandardCase", "ElementedCase"):
        if ifc_type.endswith(suffix):
            return ifc_type[: -len(suffix)]
    return ifc_type


def from_changes_json(changes_doc: dict, evidence_id: str = "EV-CHANGES-JSON") -> list[dict]:
    """Adapter: existing `data/changes.json` (scripts/detect_changes.py) -> `changed_elements` input list.

    Preserves provenance: original status, change channels, summary text and the comparison method/timestamp are carried
    in `source_record`; element-level identities are `<model file>:<GlobalId>`; evidence points at `evidence_id`
    (create the matching entry with `evidence_reference_from_changes`). Existing output has no indirect-effect or
    role-change categories, so none are produced. An unrecognised status becomes UNRESOLVED_CORRESPONDENCE (never guessed).
    """
    orig, rev = changes_doc.get("original_model", ""), changes_doc.get("revised_model", "")
    out = []
    for c in changes_doc.get("changes", []):
        status = c.get("status")
        cls = _STATUS_TO_CLASS.get(status, "UNRESOLVED_CORRESPONDENCE")
        gid = c["global_id"]
        note = ["Classification mapped from comparison status; no indirect-effect analysis supplied."]
        if status not in _STATUS_TO_CLASS:
            note.append(f"Unrecognised comparison status {status!r}: correspondence unresolved.")
        out.append({
            "global_id": gid, "ifc_type": c["ifc_type"], "change_classification": cls,
            "change_channels": [ch for ch in c.get("change_types", []) if ch in _CHANNELS],
            "baseline_identity": f"{orig}:{gid}" if status != "ADDED" else "",
            "revision_identity": f"{rev}:{gid}" if status != "DELETED" else None,
            "source_evidence": [evidence_id], "assumptions": note, "qualification_status": "QUALIFICATION PENDING",
            "source_record": {"comparison_status": status, "comparison_change_types": list(c.get("change_types", [])),
                              "summary": c.get("summary"), "element_name": c.get("element"),
                              "old_name": c.get("old_name"), "new_name": c.get("new_name"),
                              "geometry_changed": c.get("geometry_changed"), "details": c.get("details"),
                              "method": changes_doc.get("method"), "generated": changes_doc.get("generated")},
        })
    return out


def evidence_reference_from_changes(changes_doc: dict, source_path: str, evidence_id: str = "EV-CHANGES-JSON") -> dict:
    return {"evidence_id": evidence_id, "source": source_path,
            "description": f"Comparison output {changes_doc.get('original_model')} -> {changes_doc.get('revised_model')}; "
                           f"generated {changes_doc.get('generated')}; method: {changes_doc.get('method')}"}


def interpret(element: dict) -> dict:
    """Preserve identity/evidence fields and add the support state. Unsupported classes are explicit, not dropped."""
    cls = base_class(element["ifc_type"])
    supported = cls in SUPPORTED_IFC_CLASSES
    rec = {k: element.get(k) for k in ("global_id", "ifc_type", "change_classification", "change_channels",
                                       "baseline_identity", "revision_identity", "source_evidence", "assumptions",
                                       "qualification_status")}
    rec["source_evidence"] = list(element.get("source_evidence") or [])
    rec["assumptions"] = list(element.get("assumptions") or [])
    rec["qualification_status"] = element.get("qualification_status") or "QUALIFICATION PENDING"
    if element.get("source_record") is not None:
        rec["source_record"] = element["source_record"]  # converter provenance, passed through unchanged
    rec["ifc_class_normalised"] = cls
    rec["support_state"] = "SUPPORTED" if supported else S_UNSUPPORTED
    if not supported:
        rec["support_note"] = f"{cls} is outside the supported scope {list(SUPPORTED_IFC_CLASSES)}; no requirement derived."
    return rec
