"""Scheduling bridge for the application backend (R01.1.1). Claude 11, implemented from Ahmed's verified interface delivery
(CLAUDE11_EXECUTABLE_INTERFACE, manifest 19/19). Invoked as:

    python -I -B scheduling_ii_bridge.py <action>      with one JSON request on stdin, one JSON line on stdout

Actions: classify (Information Intelligence mapping only), assess, select, stale.
Exit codes: 0 = a response document was produced (including computational REFUSED); 2 = input or usage error (JSON
worker_error); 3 = unexpected exception inside the orchestration (JSON worker_error, traceback on stderr).

Server-controlled configuration (environment of the Node process, never a client request):
  PMI_ORCH_PACKAGE_DIR                 directory containing pmi_orchestration/ (R01.1.1 package extraction)
  PMI_REFERENCE_ALLOW_SYNTHETIC_REGISTRY=1  DEMO ONLY. Enables the 88-row SYNTHETIC test registry. Without it there is
                                       NO registry and assess() refuses. The synthetic registry is never production admission.
  PMI_SOLVER_TIME_LIMIT                seconds allowed for each solver call (default 10).
Client keys that name paths, modules, registries or engine directories are refused (INVALID_REQUEST_KEYS).
"""
import json
import os
import sys

MAX_BYTES = 8_000_000
ALLOWED_ASSESS_KEYS = {"project_id", "assessment_id", "input_provenance", "baseline", "revised", "information_intelligence",
                       "information_intelligence_binding", "recovery_strategies", "input_fingerprint_pin", "canonical_programme_pin",
                       "controlled_case_id"}
FORBIDDEN_CLIENT_KEYS = {"engines_dir", "registry", "registry_origin", "registry_file", "python", "module", "path", "time_limit"}
ACTIONS = ("classify", "assess", "select", "stale")
LABEL = "Computed draft: not qualified, not approved"


def emit(obj, code=0):
    sys.stdout.write(json.dumps(obj, separators=(",", ":"), default=str) + "\n")
    sys.stdout.flush()
    sys.exit(code)


def refusal(code, reasons):
    return {"status": "REFUSED", "refusal": {"code": code, "reasons": reasons, "origin": "bridge"}, "errors": reasons,
            "label": LABEL, "approval_status": "NOT_APPROVED", "statuses": {"scheduling": "EXECUTION_REFUSED"}}


def worker_error(code, message):
    return {"worker_error": {"code": code, "message": message}}


def build_registry():
    """Production registry is NOT provided by this application yet. The synthetic test registry is available only in the
    explicit DEMO-only mode. Returns (registry, origin)."""
    if os.environ.get("PMI_REFERENCE_ALLOW_SYNTHETIC_REGISTRY") == "1":
        from pmi_orchestration import _engines
        rows = tuple({"approval_id": f"SYNTH-TEST-{i:02d}", "status": "PENDING"} for i in range(88))
        return _engines.load()["ControlledRegistry"](rows), "synthetic_test"
    return None, None


def unwrap_ii(req):
    """Accept only the native R1 api_view. A bridge envelope {"status":"ok","view":...} is unwrapped only if well formed."""
    ii = req.get("information_intelligence")
    if isinstance(ii, dict) and "view" in ii and "activity_associations" not in ii:
        if set(ii) - {"status", "view"} or ii.get("status") != "ok" or not isinstance(ii["view"], dict) or "activity_associations" not in ii["view"]:
            return refusal("II_ENVELOPE_INVALID", ['bridge envelope must be {"status":"ok","view":<native api_view>}'])
        req["information_intelligence"] = ii["view"]
    return None


def main(argv):
    action = argv[0] if argv else None
    if action not in ACTIONS:
        emit(worker_error("UNKNOWN_ACTION", "action must be one of classify, assess, select, stale"), 2)
    raw = sys.stdin.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        emit(worker_error("REQUEST_TOO_LARGE", "request exceeds the size limit"), 2)
    try:
        req = json.loads(raw)
    except ValueError as e:
        emit(worker_error("INVALID_JSON", str(e)), 2)
    if not isinstance(req, dict):
        emit(worker_error("REQUEST_NOT_OBJECT", "top-level JSON must be an object"), 2)

    pkg = os.environ.get("PMI_ORCH_PACKAGE_DIR")
    if not pkg or not os.path.isdir(os.path.join(pkg, "pmi_orchestration")):
        emit(worker_error("ORCHESTRATION_PACKAGE_MISSING", "PMI_ORCH_PACKAGE_DIR does not contain pmi_orchestration/"), 2)
    sys.path.insert(0, pkg)

    try:
        if action == "classify":
            from pmi_orchestration import ii_mapping
            view = req.get("view")
            declared = req.get("declared_activity_ids") or []
            if not isinstance(declared, list):
                emit(worker_error("DECLARED_ACTIVITIES_INVALID", "declared_activity_ids must be a list"), 2)
            result = ii_mapping.classify(view, declared, binding=req.get("binding"), context=req.get("context") or {})
            emit({"ok": True, "result": result})

        if action == "select":
            from pmi_orchestration.recovery import select_strategy      # not exported at the package root in R01.1.1
            if not isinstance(req.get("response"), dict) or not isinstance(req.get("selection"), dict):
                emit(refusal("INVALID_REQUEST", ["select needs response and selection objects"]), 0)
            emit(select_strategy(req["response"], req["selection"]))

        if action == "stale":
            from pmi_orchestration import is_stale
            if not isinstance(req.get("response"), dict) or not isinstance(req.get("request"), dict):
                emit(refusal("INVALID_REQUEST", ["stale needs response and request objects"]), 0)
            emit({"stale": bool(is_stale(req["response"], req["request"]))})

        # assess
        bad = sorted((set(req) & FORBIDDEN_CLIENT_KEYS) | (set(req) - ALLOWED_ASSESS_KEYS))
        if bad:
            emit(refusal("INVALID_REQUEST_KEYS", [f"client may not supply: {bad}"]), 0)
        for key in ("baseline", "revised", "information_intelligence", "information_intelligence_binding", "recovery_strategies"):
            if key in req and req[key] is not None and not isinstance(req[key], (dict, list)):
                emit(refusal("INVALID_REQUEST_TYPE", [f"{key} must be an object or list"]), 0)
        env_refusal = unwrap_ii(req)
        if env_refusal:
            emit(env_refusal, 0)
        from pmi_orchestration import assess
        try:
            registry, origin = build_registry()
        except Exception as e:
            registry, origin = None, None
            sys.stderr.write(f"registry unavailable: {type(e).__name__}\n")
        emit(assess(req, registry=registry, registry_origin=origin, time_limit=float(os.environ.get("PMI_SOLVER_TIME_LIMIT") or 10.0)))
    except SystemExit:
        raise
    except Exception as e:
        # Computational refusals come back as documents above. Anything reaching here is a worker failure.
        sys.stderr.write(f"worker exception: {type(e).__name__}: {e}\n")
        emit(worker_error("WORKER_EXCEPTION", type(e).__name__), 3)


if __name__ == "__main__":
    main(sys.argv[1:])
