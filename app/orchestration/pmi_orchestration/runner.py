"""Thin execution wrappers. Engine failures become structured refusals; nothing is retried or relaxed."""
from . import _engines


def run_cpm(cpm_kwargs):
    eng = _engines.load()
    try:
        r = eng["calculate"](**cpm_kwargs)
    except eng["SchedulingError"] as e:
        return {"engine": "pmi_core.scheduling.cpm.calculate", "engine_executed": True, "status": "REFUSED",
                "code": e.code, "message": str(e), "details": e.details}
    except (ValueError, KeyError, TypeError, RuntimeError) as e:
        return {"engine": "pmi_core.scheduling.cpm.calculate", "engine_executed": True, "status": "MODEL_INVALID",
                "code": "MODEL_INVALID", "message": str(e), "details": {}}
    return {"engine": "pmi_core.scheduling.cpm.calculate", "engine_executed": True, "status": "CALCULATED",
            "engine_status": r["status"], "qualification": "deterministic precedence/calendar bound; "
            "resource constraints NOT enforced (resource_constraints_enforced=false)", "result": r}


def run_cpsat(problem, registry, time_limit=10.0):
    eng = _engines.load()
    if not isinstance(registry, eng["ControlledRegistry"]):
        raise TypeError("registry must be a trusted ControlledRegistry injected by the application")
    r = eng["solve"](problem, registry=registry, time_limit=time_limit)
    out = {"engine": "pmi_core.optimization.engine.solve", "engine_executed": True,
           "engine_status": r.get("status"), "solver_status": r.get("solver_status"), "result": r}
    ss, validated = r.get("solver_status"), r.get("validated") is True
    if r.get("status") == "OPTIMAL" and validated:
        out |= {"status": "SOLVED", "proof": "PROVEN_OPTIMAL"}
    elif r.get("status") == "FEASIBLE" and validated:
        out |= {"status": "SOLVED", "proof": "FEASIBLE_NOT_PROVEN_OPTIMAL"}
    elif r.get("status") in ("CONDITIONAL", "BLOCKED"):
        out |= {"status": r["status"], "proof": "NOT_A_COMPLETE_SCHEDULE"}
    elif r.get("status") == "INFEASIBLE":
        out |= {"status": "INFEASIBLE", "proof": None}
    else:
        out |= {"status": "NOT_SOLVED", "proof": None}
    out["qualification"] = "controlled hypothetical scope only; real_project_eligible=false"
    return out
