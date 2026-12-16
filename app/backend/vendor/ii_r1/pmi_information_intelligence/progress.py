"""Manually supplied progress. Completed work is NOT assumed to need rework: it is flagged for further assessment."""
from __future__ import annotations

_IMPLICATION = {
    "NOT_STARTED": ("REQUIREMENTS_TO_BE_INCORPORATED_BEFORE_START", False),
    "IN_PROGRESS": ("FURTHER_ASSESSMENT_REQUIRED_FOR_WORK_IN_PROGRESS", True),
    "COMPLETED": ("FURTHER_ASSESSMENT_REQUIRED_FOR_COMPLETED_WORK", True),
    "UNKNOWN": ("PROGRESS_INPUT_REQUIRED", None),
}


def latest_progress(records: list[dict]) -> dict[str, dict]:
    """Latest record per activity by (status_date, input order); deterministic."""
    best: dict[str, tuple] = {}
    for i, r in enumerate(records):
        key = (r.get("status_date") or "", i)
        if r["activity_id"] not in best or key >= best[r["activity_id"]][0]:
            best[r["activity_id"]] = (key, r)
    return {a: v[1] for a, v in best.items()}


def implications(activity_ids: list[str], progress: dict[str, dict], requirements_by_activity: dict[str, list[str]]) -> list[dict]:
    out = []
    for aid in sorted(activity_ids):
        rec = progress.get(aid)
        missing, state = [], (rec or {}).get("status", "UNKNOWN")
        if rec is None:
            missing.append("progress_record")
        else:
            if not rec.get("status_date"):
                missing.append("status_date")
            if state == "IN_PROGRESS":
                missing += [f for f in ("actual_start", "remaining_work") if not rec.get(f)]
            if state == "COMPLETED" and not rec.get("actual_completion"):
                missing.append("actual_completion")
        if rec is not None and state == "UNKNOWN":
            missing.append("progress_state")
        code, further = _IMPLICATION[state]
        out.append({"activity_id": aid, "progress_status": state if rec else "UNKNOWN",
                    "progress_record_present": rec is not None, "implication": code if rec else "PROGRESS_INPUT_REQUIRED",
                    "further_assessment_required": further if rec else None, "rework_asserted": False,
                    "requirement_ids": sorted(requirements_by_activity.get(aid, [])),
                    "status_date": (rec or {}).get("status_date"), "remaining_work": (rec or {}).get("remaining_work"),
                    "actual_start": (rec or {}).get("actual_start"), "actual_completion": (rec or {}).get("actual_completion"),
                    "progress_provenance": (rec or {}).get("provenance"),
                    "missing_information": missing,
                    "state": "INPUT REQUIRED" if missing else "ASSESSED_QUALITATIVELY"})
    return out
