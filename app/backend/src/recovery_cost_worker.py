"""Concrete cost of programmes on one boundary, with the unmodified pinned estimate_operation (R01 pmi_core.estimation.engine).
stdin: {"components": csv path, "programmes": {key: [{id, category, volume_m3, duration_minutes, crew}]}}. stdout: one JSON object.
Needed time: volume x hours per m3. Booked time: the scheduled duration x declared crew, so waiting inside a pour is counted. Nothing is written."""
import csv, json, math, sys
sys.path.insert(0, sys.argv[1])
from pmi_orchestration import _engines

TICK = 15

def references(path):
    out = {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            lab, eq = json.loads(r["labour_h_per_m3"]), json.loads(r["equipment_h_per_m3"])
            lr, er = json.loads(r["labour_rate_eur_per_h"]), json.loads(r["equipment_rate_eur_per_h"])
            parts = {"labor": sum(h * lr[k] for k, h in lab.items()), "equipment": sum(h * er[k] for k, h in eq.items()), "material": float(r["material_rate_eur_per_m3"])}
            total = float(r["composite_direct_cost_eur_per_m3"])
            if abs(sum(parts.values()) - total) > 1e-6 or r["unit"] != "m3": raise ValueError("COMPONENTS_DO_NOT_RECONCILE")
            out[r["element_category"]] = ({"unit": "m3", "labor_per_unit": lab, "labor_rate_eur_per_hour": lr, "equipment_per_unit": eq, "materials": [],
                                           "component_eur_per_unit": parts, "published_eur_per_unit": total}, er)
    return out

def programme(rows, refs, estimate):
    direct = material = labour = equipment = 0.0
    needed, booked = {}, {}
    for a in rows:
        ref, machine_rate = refs[a["category"]]
        crew, machines, v = a["crew"]["labour"], a["crew"]["equipment"], a["volume_m3"]
        free = estimate(v, "m3", ref, crew, machines)
        if math.ceil(free["productive_hours"] * 60 / TICK - 1e-9) * TICK != a["duration_minutes"]: raise ValueError("DURATION_NOT_REPRODUCED " + a["id"])
        r = estimate(v, "m3", ref, crew, machines, process_minimum=a["duration_minutes"] / 60)
        direct += round(r["reference_cost_eur"], 2); material += r["cost_components_eur"]["material"]
        for k, h in r["reserved_worker_hours"].items(): booked[k] = booked.get(k, 0) + h; labour += h * ref["labor_rate_eur_per_hour"][k]
        for k, h in r["reserved_machine_hours"].items(): booked[k] = booked.get(k, 0) + h; equipment += h * machine_rate[k]
        for k, h in {**r["worker_hours_by_trade"], **r["machine_hours_by_class"]}.items(): needed[k] = needed.get(k, 0) + h
    return {"direct_eur": round(direct, 2), "booked_eur": round(material + labour + equipment, 2), "material_eur": round(material, 2), "labour_eur": round(labour, 2), "equipment_eur": round(equipment, 2),
            "needed_hours": {k: round(h, 2) for k, h in needed.items()}, "booked_hours": {k: round(h, 2) for k, h in booked.items()}}

try:
    q = json.load(sys.stdin); refs = references(q["components"]); estimate = _engines.load()["estimate_operation"]
    rates = {}
    for ref, machine in refs.values(): rates.update(ref["labor_rate_eur_per_hour"]); rates.update(machine)
    print(json.dumps({"ok": True, "programmes": {k: programme(v, refs, estimate) for k, v in q["programmes"].items()}, "rates_eur_per_hour": rates,
                      "material_eur_per_m3": sorted({r["component_eur_per_unit"]["material"] for r, _ in refs.values()})}))
except _engines.EngineUnavailable as e: print(json.dumps({"ok": False, "reason_code": e.code}))
except Exception as e: print(json.dumps({"ok": False, "reason_code": str(e)[:80] or type(e).__name__}))
