"""Provisional neutral programme input -> existing engine inputs. Nothing is defaulted or invented."""
import hashlib
import json
from copy import deepcopy

from .contracts import ACTIVITY_KINDS, ALLOWED_INPUT_STATES


def digest(value):
    raw = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()
    return hashlib.sha256(raw).hexdigest()


def _num(v):
    return type(v) in (int, float) and not isinstance(v, bool)


def unresolved_inputs(p):
    """Return explicit unresolved-input records. Missing values are never defaulted."""
    out = []

    def miss(path, reason):
        out.append({"path": path, "reason": reason})

    for key in ("project_id", "revision_id", "role"):
        if not isinstance(p.get(key), str) or not p.get(key):
            miss(key, "missing identity")
    basis = p.get("basis") or {}
    for key in ("timezone", "origin", "horizon", "tick_minutes"):
        if basis.get(key) in (None, ""):
            miss(f"basis.{key}", "missing scheduling basis")
    cal = p.get("calendar")
    if not isinstance(cal, dict) or not cal.get("working_windows"):
        miss("calendar", "missing declared working calendar")
    elif cal.get("input_state") not in ALLOWED_INPUT_STATES:
        miss("calendar.input_state", f"unresolved input state: {cal.get('input_state')!r}")
    res = p.get("resources")
    if not isinstance(res, dict):
        miss("resources", "resources not declared (use {} for none)")
        res = {}
    for rid, row in res.items():
        if type(row.get("capacity")) is not int:
            miss(f"resources.{rid}.capacity", "missing or non-integer capacity")
        for f in ("kind", "unit"):
            if not row.get(f):
                miss(f"resources.{rid}.{f}", "missing")
        if row.get("input_state") not in ALLOWED_INPUT_STATES:
            miss(f"resources.{rid}.input_state", f"unresolved input state: {row.get('input_state')!r}")
    acts = p.get("activities")
    ids = set()
    if not isinstance(acts, list) or not acts:
        miss("activities", "no activities declared")
        acts = []
    for a in acts:
        k = a.get("id")
        ids.add(k)
        if a.get("kind") not in ACTIVITY_KINDS:
            miss(f"activities.{k}.kind", f"unsupported or missing kind: {a.get('kind')!r}")
        if not _num(a.get("duration_minutes")):
            miss(f"activities.{k}.duration_minutes", "duration not declared")
        if not isinstance(a.get("resources"), dict):
            miss(f"activities.{k}.resources", "resource demand not declared (use {} for none)")
        elif any(r not in res for r in a["resources"]):
            miss(f"activities.{k}.resources", "demands an undeclared resource")
        if a.get("input_state") not in ALLOWED_INPUT_STATES:
            miss(f"activities.{k}.input_state", f"unresolved input state: {a.get('input_state')!r}")
        if not a.get("source_ref"):
            miss(f"activities.{k}.source_ref", "missing provenance reference")
    for e in p.get("edges") or []:
        for end in ("predecessor_id", "successor_id"):
            if e.get(end) not in ids:
                miss(f"edges.{e.get('edge_id')}.{end}", "unknown endpoint")
    if p.get("edges") is None:
        miss("edges", "dependencies not declared (use [] for none)")
    return out


def _calendar(p):
    c = p["calendar"]
    out = {k: deepcopy(c[k]) for k in ("timezone", "working_windows", "date_overrides") if k in c}
    out["date_exceptions"] = list(c.get("date_exceptions", []))
    out["input_state"] = c["input_state"]
    return out


def to_engine_inputs(p):
    """Build (cpm_kwargs, solver_problem). Caller must have verified unresolved_inputs(p) == []."""
    b, cal = p["basis"], _calendar(p)
    tasks, solver_tasks = [], []
    for a in p["activities"]:
        base = {"id": a["id"], "kind": a["kind"], "duration_minutes": a["duration_minutes"],
                "resources": dict(a["resources"])}
        if a.get("reference_cost_eur") is not None:
            base["reference_cost_eur"] = a["reference_cost_eur"]
        tasks.append(deepcopy(base))
        solver_tasks.append(base | {"evidence_ref": a["source_ref"], "input_state": a["input_state"]})
    edges = p["edges"]
    cpm_edges = [{k: e[k] for k in ("predecessor_id", "successor_id", "relation", "lag_minutes", "lag_basis")}
                 | {"edge_id": e.get("edge_id"), "source_ref": e.get("source_ref")} for e in edges]
    solver_edges = [{"predecessor": e["predecessor_id"], "successor": e["successor_id"],
                     "relation": e["relation"], "lag_minutes": e["lag_minutes"], "lag_basis": e["lag_basis"],
                     "rule_id": e.get("source_ref")} | ({"lag_calendar": "project"} if e["lag_basis"] == "working" else {})
                    for e in edges]
    deadlines = {d["activity_id"]: d["latest_finish"] for d in p.get("deadlines", [])}
    resources = {rid: {"resource_id": rid, "display_name": row.get("display_name") or rid,
                       "capacity": row["capacity"], "calendar": "project", "kind": row["kind"],
                       "unit": row["unit"], "evidence_ref": row.get("evidence_ref"),
                       "input_state": row["input_state"]} for rid, row in p["resources"].items()}
    cpm = {"tasks": tasks, "dependencies": cpm_edges, "calendar": cal, "start": b["origin"],
           "horizon": b["horizon"], "tick": b["tick_minutes"],
           "capacities": {rid: row["capacity"] for rid, row in p["resources"].items()},
           "deadlines": deadlines}
    solver = {"scope": "hypothetical_fixture_only", "timezone": b["timezone"], "project_start": b["origin"],
              "horizon_end": b["horizon"], "tick_minutes": b["tick_minutes"], "project_calendar": cal,
              "resources": resources, "activities": solver_tasks, "dependencies": solver_edges,
              "deadlines": [{"activity": k, "latest_finish": v} for k, v in deadlines.items()]}
    return cpm, solver
