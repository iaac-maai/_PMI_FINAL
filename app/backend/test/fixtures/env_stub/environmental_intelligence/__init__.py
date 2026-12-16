"""TEST DOUBLE ONLY — NOT THE E01 ENGINE. CONTROLLED SYNTHETIC FIXTURE.

Returns canned responses keyed by project_id so the bridge's process, identity, contract and persistence paths can be
tested. It performs no environmental calculation.
"""
import json
import os

_CANNED = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "canned.json")


class _DatasetError(ValueError):
    """Stands in for the engine's DatasetError (a ValueError subclass in E01 1.0.0)."""


_DatasetError.__name__ = "DatasetError"


def assess(request, dataset=None):
    if not isinstance(dataset, dict):
        raise TypeError("stub expects the dataset as an object")
    key = request.get("project_id")
    if key == "STUB-DATASET-ERROR":
        raise _DatasetError("stub dataset refusal (test)")
    if key == "STUB-RAISE":
        raise RuntimeError("stub engine fault (test)")
    with open(_CANNED, "r", encoding="utf-8") as f:
        canned = json.load(f)
    if key not in canned:
        raise ValueError("stub: no canned response for project_id " + str(key))
    return canned[key]
