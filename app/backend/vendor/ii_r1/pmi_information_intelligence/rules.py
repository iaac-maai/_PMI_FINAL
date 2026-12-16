"""Configurable rule set: changed element -> *potential* construction requirement.

Every rule has a stable id and documented provenance. A rule match produces a RULE_DERIVED_POTENTIAL requirement:
it is never an approved engineering consequence. Rules are AUTHORED PROPOSALS (spec A5), not validated engineering
practice; a project may replace them via `load_rules(path)` / CLI --rules.
"""
from __future__ import annotations

import json
from pathlib import Path

from .contracts import REQUIREMENT_TYPES, SUPPORTED_IFC_CLASSES

PROVENANCE = {
    "originating_method": "rule-based",
    "source": "Authored for PMI Information Intelligence R1; structure follows Stakeholder Journey R1 s1-2 and "
              "Capability Mapping R1 s5; requirement vocabulary per development-sprint spec A5",
    "assumption": "Proposed potential requirement only. Not engineering-validated; not an approved consequence. "
                  "Geometric contact is not treated as a structural or construction dependency.",
}
_SHORT = {"IfcColumn": "COL", "IfcBeam": "BEM", "IfcSlab": "SLB", "IfcFooting": "FTG"}

# (code, change_classification, required_channels (None = any / not channel-dependent), requirement_type, applies_to)
_TABLE = [
    ("DM-GEO-DESIGN",   "DIRECT_MODIFICATION", ("geometry",), "TECHNICAL_DESIGN_REVIEW", None),
    ("DM-GEO-DETAIL",   "DIRECT_MODIFICATION", ("geometry",), "REINFORCEMENT_DETAILING", None),
    ("DM-GEO-FORM",     "DIRECT_MODIFICATION", ("geometry",), "FORMWORK_ASSESSMENT", None),
    ("DM-GEO-QTY",      "DIRECT_MODIFICATION", ("geometry",), "CONCRETE_QUANTITY_ASSESSMENT", None),
    ("DM-GEO-TEMP",     "DIRECT_MODIFICATION", ("geometry",), "TEMPORARY_WORKS_ASSESSMENT", ("IfcColumn", "IfcBeam", "IfcSlab")),
    ("DM-GEO-INSP",     "DIRECT_MODIFICATION", ("geometry",), "INSPECTION", None),
    ("DM-GEO-APPR",     "DIRECT_MODIFICATION", ("geometry",), "ENGINEERING_APPROVAL", None),
    ("DM-PROP-DESIGN",  "DIRECT_MODIFICATION", ("property",), "TECHNICAL_DESIGN_REVIEW", None),
    ("DM-PROP-QTY",     "DIRECT_MODIFICATION", ("property",), "CONCRETE_QUANTITY_ASSESSMENT", None),
    ("DM-MAT-DESIGN",   "DIRECT_MODIFICATION", ("material", "type"), "TECHNICAL_DESIGN_REVIEW", None),
    ("DM-MAT-PROC",     "DIRECT_MODIFICATION", ("material", "type"), "PROCUREMENT_REVIEW", None),
    ("DM-MAT-APPR",     "DIRECT_MODIFICATION", ("material", "type"), "ENGINEERING_APPROVAL", None),
    ("IND-DESIGN",      "INDIRECT_GEOMETRIC_EFFECT", None, "TECHNICAL_DESIGN_REVIEW", None),
    ("ROLE-DESIGN",     "ROLE_CHANGE", None, "TECHNICAL_DESIGN_REVIEW", None),
    ("ROLE-APPR",       "ROLE_CHANGE", None, "ENGINEERING_APPROVAL", None),
    ("ADD-DESIGN",      "ADDED", None, "TECHNICAL_DESIGN_REVIEW", None),
    ("ADD-DETAIL",      "ADDED", None, "REINFORCEMENT_DETAILING", None),
    ("ADD-FORM",        "ADDED", None, "FORMWORK_ASSESSMENT", None),
    ("ADD-QTY",         "ADDED", None, "CONCRETE_QUANTITY_ASSESSMENT", None),
    ("ADD-PROC",        "ADDED", None, "PROCUREMENT_REVIEW", None),
    ("ADD-TEMP",        "ADDED", None, "TEMPORARY_WORKS_ASSESSMENT", ("IfcColumn", "IfcBeam", "IfcSlab")),
    ("ADD-INSP",        "ADDED", None, "INSPECTION", None),
    ("ADD-SEQ",         "ADDED", None, "CONSTRUCTION_SEQUENCING_REVIEW", None),
    ("ADD-APPR",        "ADDED", None, "ENGINEERING_APPROVAL", None),
    ("REM-DESIGN",      "REMOVED", None, "TECHNICAL_DESIGN_REVIEW", None),
    ("REM-QTY",         "REMOVED", None, "CONCRETE_QUANTITY_ASSESSMENT", None),
    ("REM-SEQ",         "REMOVED", None, "CONSTRUCTION_SEQUENCING_REVIEW", None),
    ("REM-APPR",        "REMOVED", None, "ENGINEERING_APPROVAL", None),
]

# Requirement type -> RIBA stages (Downstream Contract D01 screen 04: Stage 3 coordination, 4 engineering
# information / detailing / approvals, 5 procurement / construction). RIBA classification is distinct from
# contractual construction sequencing.
_RIBA = {
    "TECHNICAL_DESIGN_REVIEW": (3, 4), "REINFORCEMENT_DETAILING": (4,), "ENGINEERING_APPROVAL": (4,),
    "FORMWORK_ASSESSMENT": (4, 5), "CONCRETE_QUANTITY_ASSESSMENT": (4, 5), "TEMPORARY_WORKS_ASSESSMENT": (4, 5),
    "PROCUREMENT_REVIEW": (5,), "INSPECTION": (5,), "CONSTRUCTION_SEQUENCING_REVIEW": (5,),
}
_DISCIPLINE = {
    "TECHNICAL_DESIGN_REVIEW": "design", "REINFORCEMENT_DETAILING": "structural", "ENGINEERING_APPROVAL": "structural",
    "FORMWORK_ASSESSMENT": "construction", "CONCRETE_QUANTITY_ASSESSMENT": "cost/quantity",
    "TEMPORARY_WORKS_ASSESSMENT": "construction", "PROCUREMENT_REVIEW": "procurement", "INSPECTION": "quality",
    "CONSTRUCTION_SEQUENCING_REVIEW": "construction",
}
_DESCRIPTION = {t: t.replace("_", " ").capitalize() + " potentially required" for t in REQUIREMENT_TYPES}


def default_rules() -> dict:
    rules = []
    for code, cls, channels, rtype, applies in _TABLE:
        for ifc in applies or SUPPORTED_IFC_CLASSES:
            rules.append({
                "rule_id": f"IIR-{_SHORT[ifc]}-{code}", "ifc_class": ifc, "change_classification": cls,
                "required_channels_any_of": list(channels) if channels else None,
                "requirement_type": rtype, "discipline": _DISCIPLINE[rtype],
                "description": _DESCRIPTION[rtype], "provenance": dict(PROVENANCE),
            })
    riba = [{"rule_id": f"IIR-RIBA-{t}", "requirement_type": t, "stages": list(s), "provenance": dict(PROVENANCE)}
            for t, s in sorted(_RIBA.items())]
    return {"rule_set_id": "PMI-IIR-DEFAULT", "rule_set_version": "1.0.0", "requirement_rules": rules,
            "riba_rules": riba}


def load_rules(path: str | Path) -> dict:
    rules = json.loads(Path(path).read_text(encoding="utf-8"))
    ids = [r["rule_id"] for r in rules.get("requirement_rules", [])] + [r["rule_id"] for r in rules.get("riba_rules", [])]
    if len(ids) != len(set(ids)):
        raise ValueError("rule ids must be unique")
    for r in rules.get("requirement_rules", []):
        if not r.get("provenance"):
            raise ValueError(f"rule {r.get('rule_id')} lacks provenance")
    return rules
