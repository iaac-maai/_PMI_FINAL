"""Executable validation: JSON Schema + referential integrity. Reports every problem, never partially accepts."""
from __future__ import annotations

from jsonschema import Draft202012Validator

from .contracts import InputValidationError, load_schema
from .element_mapping import base_class  # noqa: F401  (re-export convenience)


def _dups(ids: list[str]) -> set[str]:
    seen, d = set(), set()
    for i in ids:
        (d if i in seen else seen).add(i)
    return d


def validate_input(doc: dict) -> None:
    errors = [f"{'/'.join(map(str, e.absolute_path)) or '<root>'}: {e.message}"
              for e in sorted(Draft202012Validator(load_schema("input")).iter_errors(doc), key=lambda e: list(map(str, e.absolute_path)))]
    if errors:
        raise InputValidationError(errors)
    g = lambda k: doc.get(k) or []
    els = {e["global_id"] for e in g("changed_elements")}
    acts = {a["activity_id"] for a in g("activity_register")}
    stk = {s["stakeholder_id"] for s in g("stakeholder_register")}
    evid = {e["evidence_id"] for e in g("evidence_references")}
    for label, ids in (("changed_elements.global_id", [e["global_id"] for e in g("changed_elements")]),
                       ("activity_register.activity_id", [a["activity_id"] for a in g("activity_register")]),
                       ("milestone_register.milestone_id", [m["milestone_id"] for m in g("milestone_register")]),
                       ("stakeholder_register.stakeholder_id", [s["stakeholder_id"] for s in g("stakeholder_register")]),
                       ("construction_requirements.requirement_id", [r["requirement_id"] for r in g("construction_requirements")]),
                       ("evidence_references.evidence_id", [e["evidence_id"] for e in g("evidence_references")])):
        for d in sorted(_dups(ids)):
            errors.append(f"duplicate identifier in {label}: {d}")
    for r in g("construction_requirements"):
        if r["global_id"] not in els:
            errors.append(f"requirement {r['requirement_id']} references unknown element {r['global_id']}")
        if r["requirement_status"] == "APPROVED" and r.get("approved_by") not in stk:
            errors.append(f"requirement {r['requirement_id']} is APPROVED without an approved_by stakeholder in the register")
        if r["requirement_status"] == "MANUALLY_CONFIRMED" and r.get("confirmed_by") not in stk:
            errors.append(f"requirement {r['requirement_id']} is MANUALLY_CONFIRMED without a confirmed_by stakeholder in the register")
    for p in g("construction_progress"):
        if p["activity_id"] not in acts:
            errors.append(f"progress references unknown activity {p['activity_id']}")
    for c in (doc.get("riba_configuration") or {}).get("activity_stage_map", []):
        if c["activity_id"] not in acts:
            errors.append(f"riba_configuration references unknown activity {c['activity_id']}")
    for m in g("milestone_register"):
        for a in m.get("dependent_activity_ids") or []:
            if a not in acts:
                errors.append(f"milestone {m['milestone_id']} references unknown activity {a}")
    for s in g("stakeholder_register"):
        for rid in s.get("assigned_requirement_ids") or []:
            if rid not in {r["requirement_id"] for r in g("construction_requirements")}:
                errors.append(f"stakeholder {s['stakeholder_id']} assigned unknown requirement {rid} (assign by type for rule-derived ids)")
    for e in g("changed_elements"):
        for ev in e.get("source_evidence") or []:
            if g("evidence_references") and ev not in evid:
                errors.append(f"element {e['global_id']} cites unknown evidence {ev}")
    if errors:
        raise InputValidationError(errors)


def validate_output(doc: dict) -> list[str]:
    return [f"{'/'.join(map(str, e.absolute_path)) or '<root>'}: {e.message}"
            for e in Draft202012Validator(load_schema("output")).iter_errors(doc)]
