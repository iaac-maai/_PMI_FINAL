"""Rule application (rule-derived potential requirements) and merging of manually supplied requirements."""
from __future__ import annotations

from .contracts import stable_id

_NO_RULE_CLASSES = ("UNCHANGED_WITHIN_SCOPE", "UNRESOLVED_CORRESPONDENCE")


def derive(elements: list[dict], rules: dict, revision_id: str) -> tuple[list[dict], list[dict]]:
    """Return (requirements, unresolved). Deterministic: sorted by requirement_id."""
    reqs: dict[str, dict] = {}
    unresolved: list[dict] = []
    for el in elements:
        if el["support_state"] != "SUPPORTED":
            unresolved.append({"kind": "ELEMENT_UNSUPPORTED", "global_id": el["global_id"], "state": "UNSUPPORTED",
                               "reason": el["support_note"]})
            continue
        if el["change_classification"] == "UNRESOLVED_CORRESPONDENCE":
            unresolved.append({"kind": "ELEMENT_CORRESPONDENCE", "global_id": el["global_id"],
                               "state": "MAPPING UNRESOLVED", "reason": "Baseline/revision correspondence unresolved."})
            continue
        if el["change_classification"] in _NO_RULE_CLASSES:
            continue
        channels = set(el.get("change_channels") or [])
        matched = 0
        for rule in rules["requirement_rules"]:
            if rule["ifc_class"] != el["ifc_class_normalised"] or rule["change_classification"] != el["change_classification"]:
                continue
            need = rule.get("required_channels_any_of")
            if need and not (channels & set(need)):
                continue
            matched += 1
            rid = stable_id("REQ", revision_id, el["global_id"], rule["requirement_type"])
            r = reqs.setdefault(rid, {
                "requirement_id": rid, "global_id": el["global_id"], "requirement_type": rule["requirement_type"],
                "discipline": rule["discipline"], "description": rule["description"],
                "requirement_status": "RULE_DERIVED_POTENTIAL", "requirement_origin": "RULE_DERIVED", "approval_status": "NOT APPROVED",
                "derived_by_rules": [], "provenance": [], "source_evidence": list(el["source_evidence"]),
                "assumptions": list(el["assumptions"]), "manual_confirmation": None})
            if rule["rule_id"] not in r["derived_by_rules"]:  # duplicate-rule-match prevention
                r["derived_by_rules"].append(rule["rule_id"])
                r["provenance"].append(rule["provenance"])
        if matched == 0:
            need_channels = el["change_classification"] == "DIRECT_MODIFICATION" and not channels
            unresolved.append({
                "kind": "NO_RULE_MATCH", "global_id": el["global_id"],
                "state": "INPUT REQUIRED" if need_channels else "NOT ASSESSED",
                "reason": ("Change channels not supplied; direct modification cannot be interpreted." if need_channels
                           else "No configured rule matches this change (e.g. attribute-only). Not treated as zero impact.")})
    return [reqs[k] for k in sorted(reqs)], unresolved


def merge_manual(requirements: list[dict], manual: list[dict], known_elements: set[str]) -> list[dict]:
    """Manually confirmed / approved requirements. Same (element, type) as a rule-derived one -> merged, keeping
    rule provenance; the manual status then governs. Otherwise appended as a separate requirement."""
    by_key = {(r["global_id"], r["requirement_type"]): r for r in requirements}
    for m in sorted(manual, key=lambda x: x["requirement_id"]):
        key = (m["global_id"], m["requirement_type"])
        target = by_key.get(key)
        if target is None:
            target = {"requirement_id": m["requirement_id"], "global_id": m["global_id"],
                      "requirement_type": m["requirement_type"], "discipline": m.get("discipline", ""),
                      "description": m.get("description", ""), "requirement_origin": "MANUAL", "derived_by_rules": [], "provenance": [],
                      "source_evidence": list(m.get("source_evidence") or []), "assumptions": [],
                      "manual_confirmation": None}
            requirements.append(target)
            by_key[key] = target
        else:
            target["manual_requirement_id"] = m["requirement_id"]
            target["requirement_origin"] = "RULE_DERIVED_AND_MANUAL"
        target["requirement_status"] = m["requirement_status"]
        target["approval_status"] = "APPROVED" if m["requirement_status"] == "APPROVED" else "NOT APPROVED"
        target["manual_confirmation"] = {"confirmed_by": m.get("confirmed_by"), "approved_by": m.get("approved_by"),
                                         "reference": m.get("reference")}
    return sorted(requirements, key=lambda r: r["requirement_id"])
