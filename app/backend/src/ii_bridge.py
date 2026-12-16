"""Information Intelligence bridge (Claude 11).

Reads one JSON request from stdin: {"changes": <changes.json object>, "registers": <registers object>}.
Assembles the input exactly as the package CLI does (`--changes` plus `--registers`), runs the package's own
`assess` and `validate_output`, and writes one JSON result to stdout.

The package is imported from PMI_II_PACKAGE_ROOT and is not modified. No registers are invented here: whatever the
client does not supply is absent, and the package reports the resulting unresolved states itself.
"""
import json
import os
import sys


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def main():
    root = os.environ.get("PMI_II_PACKAGE_ROOT")
    if not root or not os.path.isdir(root):
        emit({"status": "unavailable", "reason": "PACKAGE_ROOT_MISSING"})
        return 0
    sys.path.insert(0, root)
    try:
        from pmi_information_intelligence.contracts import InputValidationError
        from pmi_information_intelligence.element_mapping import from_changes_json, evidence_reference_from_changes
        from pmi_information_intelligence.engine import assess
        from pmi_information_intelligence.validation import validate_output
    except Exception as e:  # import failure is reported, never hidden
        emit({"status": "unavailable", "reason": "PACKAGE_IMPORT_FAILED", "detail": str(e)})
        return 0

    try:
        req = json.load(sys.stdin)
        changes = req["changes"]
        registers = req["registers"]
        if not isinstance(changes, dict) or not isinstance(registers, dict):
            raise ValueError("changes and registers must be JSON objects")
        doc = {"schema_version": "pmi.information_intelligence.input/1.0.0", **registers}
        doc["changed_elements"] = from_changes_json(changes)
        doc["evidence_references"] = list(doc.get("evidence_references", [])) + [
            evidence_reference_from_changes(changes, "client-submitted changes.json")
        ]
    except (ValueError, KeyError, TypeError, AttributeError) as e:
        emit({"status": "invalid_input", "errors": ["request could not be assembled: " + str(e)]})
        return 0

    try:
        result = assess(doc, None)
    except InputValidationError as e:
        emit({"status": "invalid_input", "errors": list(e.errors)})
        return 0
    except Exception as e:
        emit({"status": "invalid_input", "errors": ["assessment refused input: " + str(e)]})
        return 0

    problems = validate_output(result)
    if problems:
        emit({"status": "internal_error", "errors": list(problems)})
        return 0
    emit({"status": "ok", "assessment": result})
    return 0


if __name__ == "__main__":
    sys.exit(main())
