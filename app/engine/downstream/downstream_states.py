"""Workstream B downstream states (Claude 12), GET contract agreed with Claude 3 and Claude 11.

GET /v1/ifc/projects/:id/comparisons/:assessment_id/impact
Stored inputs only: the saved CMP record and the two revisions it names. No body, no uploads,
no client paths, no S4 reference. Refusal returns no partial output.

Sections are kept separate and every value keeps its native status:
  computed_architectural_changes   native classifications from the stored CMP record
  proposed_construction_review_requirements   review prompts only (never impacts)
  declared_construction_information   declarations bound to the revisions, else UNAVAILABLE
  graph_derived_impacts   only from a graph bound to the revisions, else UNAVAILABLE
  computed_scheduling_and_cost   UNAVAILABLE unless a timed engine and declarations exist
"""

import datetime
import re

PROJECT_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
ASSESSMENT_ID_RE = re.compile(r"^CMP-[0-9a-f]{32}$")
CATEGORIES = ("modified", "unchanged", "unresolved", "added", "removed", "metadata_only")
UNAVAILABLE = "UNAVAILABLE"
REVIEW_PROMPT_LABEL = "REVIEW PROMPT, NOT A COMPUTED IMPACT"
COMPUTED_LABEL = "COMPUTED ARCHITECTURAL CHANGE (native classification from stored comparison)"


class Refusal(Exception):
    def __init__(self, status, reason_code):
        super().__init__(reason_code)
        self.status = status
        self.reason_code = reason_code


def validate_request(method, body, project_id, assessment_id):
    """Refuse anything outside the agreed GET contract. Returns the validated ids."""
    if method != "GET":
        raise Refusal(405, "METHOD_NOT_ALLOWED")
    if body not in (None, b"", ""):
        raise Refusal(400, "BODY_NOT_ACCEPTED")
    if not isinstance(project_id, str) or not PROJECT_ID_RE.match(project_id):
        raise Refusal(400, "PROJECT_ID_INVALID")
    if not isinstance(assessment_id, str) or not ASSESSMENT_ID_RE.match(assessment_id):
        raise Refusal(400, "ASSESSMENT_ID_INVALID")
    return project_id, assessment_id


EXPECTED_SCOPE = "hypothetical_fixture_only"


def _check_record(cmp_record, project_id, assessment_id, baseline, revised):
    if not isinstance(cmp_record, dict):
        raise Refusal(404, "ASSESSMENT_NOT_FOUND")
    if cmp_record.get("assessment_id") != assessment_id or cmp_record.get("project_id") != project_id:
        raise Refusal(409, "ASSESSMENT_MISMATCH")
    if cmp_record.get("execution", {}).get("status") != "COMPLETED":
        raise Refusal(409, "ASSESSMENT_NOT_COMPLETED")
    elig = cmp_record.get("eligibility")
    if not isinstance(elig, dict) or elig.get("scope") != EXPECTED_SCOPE or elig.get("real_project_eligible") is not False:
        raise Refusal(409, "ELIGIBILITY_NOT_EXPECTED")
    for side, rev in (("baseline", baseline), ("revised", revised)):
        stored = cmp_record.get(side, {})
        if not rev or stored.get("revision_id") != rev.get("revision_id") or stored.get("file_sha256") != rev.get("file_sha256"):
            raise Refusal(409, "REVISION_MISMATCH")


DECLARATION_KEYS = {"declaration_id", "revision_id", "file_sha256", "kind", "value", "status", "provenance"}
ALLOWED_KINDS = {"activity_identifier", "phase_association", "dependency_declaration",
                 "input_requirement", "requirement_mapping"}
ALLOWED_STATUS = {"PROPOSED", "DECLARED"}  # APPROVED is never accepted by this module
FORBIDDEN_VALUE_KEYS = {"duration", "durations", "productivity", "productivities", "cost", "costs",
                        "calendar", "calendars", "resource", "resources"}
PROVENANCE_KEYS = ("source", "author", "date")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")


def _walk_keys(value):
    if isinstance(value, dict):
        for k, v in value.items():
            yield str(k).lower()
            yield from _walk_keys(v)
    elif isinstance(value, list):
        for v in value:
            yield from _walk_keys(v)


def validate_declarations(declarations, revisions):
    """Check every declaration against the revisions it claims to bind. Fail closed: one bad item refuses all.

    revisions maps revision_id -> {"file_sha256": ...} for the two stored revisions of the assessment.
    Returns normalised declarations. Raises Refusal(422, DECLARATION_REFUSED) with no partial output.
    """
    if not isinstance(declarations, list) or not declarations:
        raise Refusal(422, "DECLARATION_REFUSED")
    seen = set()
    out = []
    for item in declarations:
        if not isinstance(item, dict) or set(item) != DECLARATION_KEYS:
            raise Refusal(422, "DECLARATION_REFUSED")
        did = item["declaration_id"]
        if not isinstance(did, str) or not ID_RE.match(did) or did in seen:
            raise Refusal(422, "DECLARATION_REFUSED")
        seen.add(did)
        rid = item["revision_id"]
        if not isinstance(rid, str) or rid not in revisions or revisions[rid].get("file_sha256") != item["file_sha256"]:
            raise Refusal(422, "DECLARATION_REFUSED")
        if item["kind"] not in ALLOWED_KINDS or item["status"] not in ALLOWED_STATUS:
            raise Refusal(422, "DECLARATION_REFUSED")
        if not item["value"] or any(k in FORBIDDEN_VALUE_KEYS for k in _walk_keys(item["value"])):
            raise Refusal(422, "DECLARATION_REFUSED")
        prov = item["provenance"]
        if not isinstance(prov, dict) or any(not isinstance(prov.get(k), str) or not prov.get(k).strip()
                                             for k in PROVENANCE_KEYS):
            raise Refusal(422, "DECLARATION_REFUSED")
        if not isinstance(prov["date"], str) or not DATE_RE.match(prov["date"]):
            raise Refusal(422, "DECLARATION_REFUSED")
        try:
            datetime.date.fromisoformat(prov["date"])
        except ValueError:
            raise Refusal(422, "DECLARATION_REFUSED")
        out.append({k: item[k] for k in sorted(DECLARATION_KEYS)})
    return out


def _computed_changes(result):
    rows = result.get("rows")
    counts = result.get("counts")
    if not isinstance(rows, list) or not isinstance(counts, dict):
        raise Refusal(502, "STORED_RESULT_INCOMPLETE")
    if any(k not in CATEGORIES for k in counts):
        raise Refusal(502, "STORED_RESULT_INCONSISTENT")
    if any(type(v) is not int for v in counts.values()) or sum(counts.values()) != len(rows):
        raise Refusal(502, "STORED_RESULT_INCONSISTENT")
    seen = set()
    out_rows = []
    for r in rows:
        gid = r.get("global_id") if isinstance(r, dict) else None
        if not isinstance(gid, str) or gid in seen or r.get("category") not in CATEGORIES:
            raise Refusal(502, "STORED_RESULT_INCONSISTENT")
        seen.add(gid)
        out_rows.append({"global_id": gid, "native_status": r["category"], "label": COMPUTED_LABEL})
    return {"status": "COMPUTED", "counts": dict(counts), "rows": out_rows}


def build_downstream(cmp_record, project_id, assessment_id, baseline, revised,
                     declarations=None, graph_binding=None, timed_engine=None):
    """Return the five separate sections. Refuses (raises Refusal) rather than returning partial output."""
    _check_record(cmp_record, project_id, assessment_id, baseline, revised)
    # Graph bindings and timed-engine inputs have no validator yet: refuse any supplied value.
    if graph_binding or timed_engine:
        raise Refusal(422, "UNVALIDATED_BINDING_NOT_ACCEPTED")
    checked = None
    if declarations is not None:
        checked = validate_declarations(declarations, {
            baseline["revision_id"]: {"file_sha256": baseline["file_sha256"]},
            revised["revision_id"]: {"file_sha256": revised["file_sha256"]},
        })
    changes = _computed_changes(cmp_record.get("result", {}))
    elig = cmp_record["eligibility"]

    if checked:
        declared = {"status": "DECLARED", "items": checked}
    else:
        declared = {"status": UNAVAILABLE, "reason": "no eligible declaration bound to these revisions"}

    # Deliberately disabled: graph bindings are refused above, so no graph-derived output is produced.
    # A graph validator and a timed engine must be added (with review) before this can return COMPUTED.
    graph = {"status": UNAVAILABLE, "reason": "no eligible graph bound",
             "revisions": [baseline.get("revision_id"), revised.get("revision_id")]}

    # Deliberately disabled: timed-engine inputs are refused above, so no schedule or cost is computed.
    schedule_cost = {"status": UNAVAILABLE,
                     "reason": "no timed engine or no declared durations, calendars or costs"}

    return {
        "assessment_id": assessment_id,
        "project_id": project_id,
        "eligibility": {"scope": elig["scope"], "real_project_eligible": elig["real_project_eligible"]},
        "baseline_revision_id": baseline.get("revision_id"),
        "revised_revision_id": revised.get("revision_id"),
        "computed_architectural_changes": changes,
        "proposed_construction_review_requirements": {
            "status": UNAVAILABLE,
            "reason": "keyword review prompt generation not bound in this build",
            "label": REVIEW_PROMPT_LABEL,
            "items": [],
        },
        "declared_construction_information": declared,
        "graph_derived_impacts": graph,
        "computed_scheduling_and_cost_results": schedule_cost,
    }
