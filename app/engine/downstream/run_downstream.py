"""Stdin/stdout runner for downstream_states.build_downstream (Claude 11 integration of Claude 12 v4).

Run under the qualified runtime with -I -B. Reads one UTF-8 JSON payload from stdin:
  { "cmp_record": {...}, "project_id": "...", "assessment_id": "...", "baseline": {...}, "revised": {...} }
Writes one JSON object to stdout: {"ok": true, "result": {...}} or {"ok": false, "status": N, "reason_code": "..."}.
Declarations, graph bindings and timed-engine inputs are never passed here; the module refuses them.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import downstream_states  # noqa: E402


def main():
    try:
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        sys.stdout.write(json.dumps({"ok": False, "status": 400, "reason_code": "PAYLOAD_INVALID"}))
        return 0
    try:
        result = downstream_states.build_downstream(
            payload["cmp_record"], payload["project_id"], payload["assessment_id"],
            payload["baseline"], payload["revised"])
    except downstream_states.Refusal as refusal:
        sys.stdout.write(json.dumps({"ok": False, "status": refusal.status, "reason_code": refusal.reason_code}))
        return 0
    except (KeyError, TypeError, AttributeError):
        sys.stdout.write(json.dumps({"ok": False, "status": 502, "reason_code": "STORED_RESULT_INCOMPLETE"}))
        return 0
    sys.stdout.write(json.dumps({"ok": True, "result": result}, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
