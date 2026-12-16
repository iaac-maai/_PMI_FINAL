"""Versions, vocabularies, schema loading and shared helpers (no logic about construction)."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

MODULE_VERSION = "1.0.0"
INPUT_SCHEMA_VERSION = "pmi.information_intelligence.input/1.0.0"
OUTPUT_SCHEMA_VERSION = "pmi.information_intelligence.output/1.0.0"
SCHEMA_DIR = Path(__file__).resolve().parent / "schemas"

# Change classifications (spec A4). Mapping from the existing data/changes.json status is in element_mapping.py
CHANGE_CLASSES = ("DIRECT_MODIFICATION", "INDIRECT_GEOMETRIC_EFFECT", "ADDED", "REMOVED", "ROLE_CHANGE",
                  "UNCHANGED_WITHIN_SCOPE", "UNRESOLVED_CORRESPONDENCE")
PROGRESS_STATES = ("NOT_STARTED", "IN_PROGRESS", "COMPLETED", "UNKNOWN")
REQUIREMENT_STATUSES = ("RULE_DERIVED_POTENTIAL", "MANUALLY_CONFIRMED", "APPROVED")
REQUIREMENT_TYPES = ("TECHNICAL_DESIGN_REVIEW", "REINFORCEMENT_DETAILING", "FORMWORK_ASSESSMENT",
                     "CONCRETE_QUANTITY_ASSESSMENT", "PROCUREMENT_REVIEW", "TEMPORARY_WORKS_ASSESSMENT",
                     "INSPECTION", "CONSTRUCTION_SEQUENCING_REVIEW", "ENGINEERING_APPROVAL")
RIBA_STAGES = {0: "Strategic Definition", 1: "Preparation and Briefing", 2: "Concept Design",
               3: "Spatial Coordination", 4: "Technical Design", 5: "Manufacturing and Construction",
               6: "Handover", 7: "Use"}
PRIORITY_RIBA_STAGES = (3, 4, 5)

# Supported IFC classes: those the existing repository maps to structural activities
# (scripts/schedule_engine.py: A1 IfcFooting; A2 IfcSlab/IfcBeam/IfcColumn). StandardCase/ElementedCase fold to base.
SUPPORTED_IFC_CLASSES = ("IfcColumn", "IfcBeam", "IfcSlab", "IfcFooting")

# Interface states (docs 01 s4 / 02 s6)
S_NOT_ASSESSED, S_INPUT_REQUIRED, S_MAPPING_UNRESOLVED = "NOT ASSESSED", "INPUT REQUIRED", "MAPPING UNRESOLVED"
S_QUAL_PENDING, S_WITHHELD, S_NOT_APPROVED = "QUALIFICATION PENDING", "WITHHELD", "NOT APPROVED"
S_UNSUPPORTED = "UNSUPPORTED"


class InputValidationError(ValueError):
    """Raised for input that violates the schema or referential integrity. `.errors` lists every problem."""

    def __init__(self, errors: list[str]):
        self.errors = list(errors)
        super().__init__("Invalid information-intelligence input: " + " | ".join(self.errors[:5])
                         + (f" (+{len(self.errors) - 5} more)" if len(self.errors) > 5 else ""))


def load_schema(kind: str) -> dict:
    return json.loads((SCHEMA_DIR / f"{kind}.schema.json").read_text(encoding="utf-8"))


def stable_id(prefix: str, *parts: str) -> str:
    """Deterministic identifier from its defining parts (stable across runs and machines)."""
    digest = hashlib.sha256("\x1f".join(parts).encode("utf-8")).hexdigest()[:12].upper()
    return f"{prefix}-{digest}"
