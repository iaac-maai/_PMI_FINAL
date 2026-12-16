"""Explicit many-to-many relationships with stable ids and duplicate prevention. Nothing is inferred from
geometric contact; an activity is linked only through element links that the activity register supplies."""
from __future__ import annotations

from .contracts import stable_id


class RelationshipSet:
    def __init__(self):
        self._rel: dict[str, dict] = {}
        self.duplicates_suppressed = 0

    def add(self, kind: str, source: str, target: str, basis: str, **extra) -> str:
        rid = stable_id("REL", kind, source, target)
        if rid in self._rel:
            self.duplicates_suppressed += 1
        else:
            self._rel[rid] = {"relationship_id": rid, "kind": kind, "source_id": source, "target_id": target,
                              "basis": basis, **extra}
        return rid

    def of(self, kind: str) -> list[dict]:
        return [r for _, r in sorted(self._rel.items()) if r["kind"] == kind]

    def all(self) -> list[dict]:
        return [r for _, r in sorted(self._rel.items())]


def map_requirements_to_activities(requirements: list[dict], activities: list[dict], rels: RelationshipSet) -> list[dict]:
    unresolved = []
    for req in requirements:
        hits = [a for a in activities if req["global_id"] in (a.get("linked_element_ids") or [])
                and (not a.get("applicable_requirement_types") or req["requirement_type"] in a["applicable_requirement_types"])]
        if not hits:
            unresolved.append({"kind": "REQUIREMENT_ACTIVITY", "requirement_id": req["requirement_id"],
                               "global_id": req["global_id"], "state": "MAPPING UNRESOLVED",
                               "reason": "No activity in the register is linked to this element for this requirement type."})
        for a in hits:
            rels.add("REQUIREMENT_ACTIVITY", req["requirement_id"], a["activity_id"], "ELEMENT_LINK_SUPPLIED_BY_ACTIVITY_REGISTER")
    return unresolved
