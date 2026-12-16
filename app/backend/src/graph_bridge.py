"""Graph export bridge (Claude 11).

Reads one JSON request from stdin: {"assessment": <Information Intelligence assessment object>}.
Runs the vendored exporter's own build_graph and validate_graph (pmi_graph_intelligence) from PMI_GRAPH_PACKAGE_ROOT
and writes one JSON result to stdout. The exporter is not modified.

The output is a STRUCTURED REPRESENTATION ONLY. It is not a trained GNN. Its qualification stays PENDING.
"""
import json
import os
import sys


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def main():
    root = os.environ.get("PMI_GRAPH_PACKAGE_ROOT")
    if not root or not os.path.isdir(root):
        emit({"status": "unavailable", "reason": "PACKAGE_ROOT_MISSING"})
        return 0
    sys.path.insert(0, root)
    try:
        from pmi_graph_intelligence.builder import GraphInputError, build_graph
        from pmi_graph_intelligence.export import to_json
        from pmi_graph_intelligence.validation import validate_graph
    except Exception as e:  # import failure is reported, never hidden
        emit({"status": "unavailable", "reason": "PACKAGE_IMPORT_FAILED", "detail": str(e)})
        return 0

    try:
        req = json.load(sys.stdin)
        assessment = req["assessment"]
        if not isinstance(assessment, dict):
            raise ValueError("assessment must be a JSON object")
    except (ValueError, KeyError, TypeError) as e:
        emit({"status": "invalid_input", "errors": ["request could not be read: " + str(e)]})
        return 0

    try:
        graph = build_graph(assessment)
    except GraphInputError as e:
        emit({"status": "invalid_input", "errors": [str(e)]})
        return 0
    except Exception as e:
        emit({"status": "invalid_input", "errors": ["graph construction refused input: " + str(e)]})
        return 0

    problems = validate_graph(graph)
    if problems:
        emit({"status": "internal_error", "errors": list(problems)})
        return 0
    emit({"status": "ok", "graph": json.loads(to_json(graph))})
    return 0


if __name__ == "__main__":
    sys.exit(main())
