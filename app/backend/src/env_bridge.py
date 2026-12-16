"""Environmental Intelligence bridge (Claude 11, R02).

Reads one JSON request from stdin:
  {"request": <E01 input object>, "dataset": <factor dataset object>}
and calls the E01 engine's own entry point, environmental_intelligence.assess(request, dataset=dataset), from the package
root in PMI_ENV_PACKAGE_ROOT. The engine is not modified and no calculation is done here. Exactly one JSON result is
written to stdout:
  {"status": "ok", "response": <E01 output>}
  {"status": "invalid_input", "errors": [...]}
  {"status": "unavailable", "reason": "..."}
  {"status": "engine_error", "detail": "..."}

The dataset is supplied by the server from configuration, never by the client.
"""
import json
import os
import sys


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False))
    sys.stdout.flush()


def main():
    root = os.environ.get("PMI_ENV_PACKAGE_ROOT")
    if not root or not os.path.isdir(root):
        emit({"status": "unavailable", "reason": "PACKAGE_ROOT_MISSING"})
        return 0
    if not os.path.isfile(os.path.join(root, "environmental_intelligence", "__init__.py")):
        emit({"status": "unavailable", "reason": "PACKAGE_INCOMPLETE",
              "detail": "environmental_intelligence/__init__.py is not in the package root"})
        return 0
    sys.path.insert(0, root)
    try:
        from environmental_intelligence import assess
    except Exception as e:  # import failure is reported, never hidden
        emit({"status": "unavailable", "reason": "PACKAGE_IMPORT_FAILED", "detail": str(e)})
        return 0

    try:
        payload = json.load(sys.stdin)
        request = payload["request"]
        dataset = payload["dataset"]
        if not isinstance(request, dict) or not isinstance(dataset, dict):
            raise ValueError("request and dataset must be JSON objects")
    except (ValueError, KeyError, TypeError) as e:
        emit({"status": "invalid_input", "errors": ["bridge request could not be read: " + str(e)]})
        return 0

    try:
        response = assess(request, dataset=dataset)
    except FileNotFoundError as e:
        emit({"status": "dataset_error", "detail": "FileNotFoundError: %s" % e})
        return 0
    except Exception as e:
        # DatasetError is a ValueError subclass in E01 1.0.0 (INTEGRATION_GUIDE §5). Match it by name before the generic case.
        if type(e).__name__ == "DatasetError":
            emit({"status": "dataset_error", "detail": "DatasetError: %s" % e})
            return 0
        if isinstance(e, ValueError):
            emit({"status": "invalid_input", "errors": [str(e)]})
            return 0
        emit({"status": "engine_error", "detail": "%s: %s" % (type(e).__name__, e)})
        return 0

    if not isinstance(response, dict):
        emit({"status": "engine_error", "detail": "engine returned a non-object"})
        return 0
    emit({"status": "ok", "response": response})
    return 0


if __name__ == "__main__":
    sys.exit(main())
