"""Information Intelligence orchestrator bridge (Claude 11, R1 integration).

Reads one JSON request from stdin with the explicit RevisionContext fields only:
  project_label, baseline_ifc, revised_ifc, changes_path, store_dir, and optionally activity_record,
  explicit_map, baseline_name, revised_name, project_id.
Calls orchestrator.assess_active_revision(RevisionContext(...)) from PMI_II_PACKAGE_ROOT and writes one JSON view to
stdout. The package is not modified. No run(root) and no environment-dependent repository path is used.
"""
import json
import os
import sys


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False, default=str))
    sys.stdout.flush()


def main():
    root = os.environ.get("PMI_II_PACKAGE_ROOT")
    if not root or not os.path.isdir(root):
        emit({"status": "unavailable", "reason": "PACKAGE_ROOT_MISSING"})
        return 0
    sys.path.insert(0, root)
    try:
        from pathlib import Path
        from pmi_information_intelligence import orchestrator as o
    except Exception as e:
        emit({"status": "unavailable", "reason": "PACKAGE_IMPORT_FAILED", "detail": str(e)})
        return 0
    try:
        req = json.load(sys.stdin)
        P = Path
        ctx = o.RevisionContext(
            project_label=str(req["project_label"]),
            baseline_ifc=P(req["baseline_ifc"]),
            revised_ifc=P(req["revised_ifc"]),
            changes_path=P(req["changes_path"]),
            store_dir=P(req["store_dir"]),
            activity_record=P(req["activity_record"]) if req.get("activity_record") else None,
            explicit_map=P(req["explicit_map"]) if req.get("explicit_map") else None,
            baseline_name=req.get("baseline_name"),
            revised_name=req.get("revised_name"),
            project_id=req.get("project_id"),
        )
    except (KeyError, TypeError, ValueError) as e:
        emit({"status": "invalid_input", "errors": ["request could not be assembled: " + str(e)]})
        return 0
    try:
        if req.get("persisted_only") is True:
            view = o.api_view(o.load_current(ctx))
        else:
            view = o.assess_active_revision(ctx)
    except Exception as e:  # reported, never hidden
        emit({"status": "internal_error", "errors": ["orchestrator raised: " + str(e)]})
        return 0
    emit({"status": "ok", "view": view})
    return 0


if __name__ == "__main__":
    sys.exit(main())
