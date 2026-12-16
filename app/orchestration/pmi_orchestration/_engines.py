"""Lazy, verified access to the unmodified engine source.

The engine directory is taken from the `engines_dir` argument, else PMI_ENGINES_DIR, else an `engines/` folder beside the
package. It must exist and every pmi_core file listed in ENGINE_IDENTITIES.sha256 must match byte-for-byte. Nothing is imported
before that check passes, and there is no silent fallback.
"""
import hashlib
import os
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
IDENTITY_FILE = os.path.join(_HERE, "ENGINE_IDENTITIES.sha256")
_loaded, _state = {}, {"dir": None}


class EngineUnavailable(Exception):
    def __init__(self, code, message, **details):
        super().__init__(message)
        self.code, self.details = code, details


def engines_dir(override=None):
    return os.path.abspath(override or os.environ.get("PMI_ENGINES_DIR") or os.path.join(os.path.dirname(_HERE), "engines"))


def verify_identity(d):
    problems = []
    for line in open(IDENTITY_FILE, encoding="utf-8"):
        want, rel = line.strip().split("  ", 1)
        path = os.path.join(d, *rel.split("/"))
        if not os.path.isfile(path):
            problems.append({"file": rel, "problem": "MISSING"})
        elif hashlib.sha256(open(path, "rb").read()).hexdigest() != want:
            problems.append({"file": rel, "problem": "HASH_MISMATCH"})
    return problems


def load(override=None):
    d = engines_dir(override)
    if not os.path.isdir(d):
        raise EngineUnavailable("ENGINE_DIRECTORY_MISSING", f"Engine directory not found: {d}", engines_dir=d,
                                hint="set PMI_ENGINES_DIR to the R01 engines/ directory")
    if d in _loaded:
        return _loaded[d]
    problems = verify_identity(d)
    if problems:
        raise EngineUnavailable("ENGINE_IDENTITY_MISMATCH", f"{len(problems)} engine file(s) differ from the recorded R01 identities.",
                                engines_dir=d, files=problems[:10])
    if _state["dir"] not in (None, d):
        raise EngineUnavailable("ENGINE_DIRECTORY_CONFLICT", "Engines already loaded from a different directory in this process.",
                                loaded=_state["dir"], requested=d)
    sys.path.insert(0, d)
    from pmi_core.scheduling.cpm import calculate
    from pmi_core.scheduling.calendar import SchedulingError
    from pmi_core.optimization import ControlledRegistry, solve
    from pmi_core.estimation.engine import estimate_operation
    from pmi_core.schedule_result import schedule_result
    _state["dir"] = d
    _loaded[d] = {"calculate": calculate, "SchedulingError": SchedulingError, "ControlledRegistry": ControlledRegistry,
                  "solve": solve, "estimate_operation": estimate_operation, "schedule_result": schedule_result}
    return _loaded[d]
