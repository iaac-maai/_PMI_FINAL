"""Responsibility and approval authority are taken ONLY from explicit register assignments, never from a job title.
Role visibility is descriptive; access control is not implemented here."""
from __future__ import annotations


def assign(requirements: list[dict], stakeholders: list[dict], rels) -> tuple[dict[str, list[str]], list[dict], list[dict], list[dict]]:
    """Return (responsible_by_requirement, responsibilities, outstanding_approvals, unresolved)."""
    responsible: dict[str, list[str]] = {}
    authority: dict[str, list[str]] = {}
    unresolved, resp_out, outstanding = [], [], []
    for req in requirements:
        rid, rtype = req["requirement_id"], req["requirement_type"]
        for s in sorted(stakeholders, key=lambda x: x["stakeholder_id"]):
            if rtype in (s.get("responsible_for_requirement_types") or []) or rid in (s.get("assigned_requirement_ids") or []):
                responsible.setdefault(rid, []).append(s["stakeholder_id"])
                rels.add("REQUIREMENT_STAKEHOLDER", rid, s["stakeholder_id"], "EXPLICIT_RESPONSIBILITY_ASSIGNMENT")
            if rtype in (s.get("approval_authority_requirement_types") or []):
                authority.setdefault(rid, []).append(s["stakeholder_id"])
        if rid not in responsible:
            unresolved.append({"kind": "REQUIREMENT_STAKEHOLDER", "requirement_id": rid, "state": "MAPPING UNRESOLVED",
                               "reason": "No stakeholder is explicitly assigned to this requirement."})
        resp_out.append({"requirement_id": rid, "responsible_stakeholders": responsible.get(rid, []),
                         "approval_authorities": authority.get(rid, []),
                         "role_visibility_only": True, "access_control_enforced": False})
        if req["approval_status"] != "APPROVED":
            outstanding.append({"requirement_id": rid, "approval_status": "NOT APPROVED",
                                "approval_authorities": authority.get(rid, []),
                                "unresolved_condition": None if authority.get(rid) else
                                "Approval authority not explicitly assigned (not inferred from job title)."})
    return responsible, resp_out, outstanding, unresolved
