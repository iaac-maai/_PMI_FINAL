"""CONCRETE-ONLY programme builder for the EXISTING R01.1.1 orchestration (no engine/schema change). One project per run.
Needs ACTUAL intake (nothing invented): see intake_schema in README. Computes durations/costs ONLY from supplied rate records + volumes + DECLARED hypothetical crews.
  duration (per package) = max over trades t of  V*labour_h_per_unit[t]/n[t]  and equipment e of  V*equip_h_per_unit[e]/m[e]   (worker-hours/unit -> divided by DECLARED count)
  direct cost            = V * unit_cost (composite catalogue cost, passed through the declared-cost interface; NOT an orchestration estimate)
Elements lacking a volume, an applicable rate record, an eligible crew, or exceeding one working window are listed as UNAVAILABLE and are NOT scheduled or costed.
Engine facts honoured: activity must fit ONE uninterrupted window; durations are multiples of the tick (rounded UP, rounding recorded); no cost on inspection.
usage: build_concrete_only.py --intake intake.json --out DIR [--ii-view ii_view.json]
"""
import argparse, csv, json, math, sys
from pathlib import Path
HYP = "hypothetical_fixture"   # all inputs must be hypothetical_fixture for the SYNTHETIC registry gate; true provenance is in the companion register
TICK, WINDOW = 15, 480
SPLIT = False   # --allow-declared-pour-subdivision
ORDER = ["footing", "column", "wall", "beam", "slab", "stair_flight"]   # HYPOTHETICAL construction order within a floor

def load(p): return json.loads(Path(p).read_text(encoding="utf-8"))
def dump(p, o): Path(p).write_text(json.dumps(o, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
def up(m): return int(math.ceil(m / TICK - 1e-9) * TICK)

def need(it, keys):
    miss = [k for k in keys if not it.get(k)]
    if miss: sys.exit("INTAKE INCOMPLETE - nothing invented. Missing: " + ", ".join(miss))

def pick_rate(rates, cat, grade):
    c = [r for r in rates["records"] if r["category"] == cat and r["grade"] == grade]
    return c[0] if len(c) == 1 else None

def minutes_for(vol, rate, crew):
    """returns (minutes_raw, governing, problems)"""
    best, gov, prob = 0.0, None, []
    for kind, coefs, counts in (("labour", rate["labour_h_per_unit"], crew.get("labour", {})), ("equipment", rate["equipment_h_per_unit"], crew.get("equipment", {}))):
        for t, c in coefs.items():
            n = counts.get(t)
            if not isinstance(n, int) or n <= 0: prob.append(f"{kind} {t}: no declared count"); continue
            h = vol * c / n * 60
            if h > best: best, gov = h, f"{kind}:{t} ({c} h/unit / {n})"
    return best, gov, prob

def build_model(model, it, rates, crews, floor_order, tag):
    """model = list of concrete element records of ONE revision. returns programme-parts dict"""
    unavailable, per_group, seen, subdivisions = [], {}, set(), []
    for e in model:
        gid = e.get("global_id"); why = None
        if not gid: why = "no global_id"
        elif gid in seen: why = "duplicate GlobalId in this model (counted once)"
        elif e.get("floor") not in floor_order: why = "floor not in declared floor order"
        elif e.get("category") not in ORDER: why = f"category {e.get('category')!r} not a supported concrete category"
        elif not isinstance(e.get("volume_m3"), (int, float)) or e["volume_m3"] <= 0: why = "concrete volume m3 unavailable (not zero)"
        elif not e.get("quantity_source") or not e.get("extraction_method"): why = "quantity provenance missing"
        elif not e.get("material_grade"): why = "concrete material/grade not identified"
        if why: unavailable.append({"global_id": gid, "reason": why}); (seen.add(gid) if gid else None); continue
        seen.add(gid)
        rate = pick_rate(rates, e["category"], e["material_grade"])
        if not rate: unavailable.append({"global_id": gid, "reason": f"no applicable rate record for {e['category']}/{e['material_grade']}"}); continue
        if e.get("project_applicability_ok") is False: unavailable.append({"global_id": gid, "reason": "rate applicability not established"}); continue
        crew = crews.get(e["category"])
        if not crew: unavailable.append({"global_id": gid, "reason": "no declared crew for category"}); continue
        raw1, _, prob1 = minutes_for(e["volume_m3"], rate, crew)
        if not prob1 and up(raw1) > WINDOW and SPLIT:
            k = 2
            while up(minutes_for(e["volume_m3"] / k, rate, crew)[0]) > WINDOW: k += 1
            subdivisions.append({"global_id": gid, "sections": k, "volume_m3_total": e["volume_m3"], "section_volume_m3": e["volume_m3"] / k, "unsplit_minutes": up(raw1),
                                 "basis": "DECLARED HYPOTHETICAL pour subdivision (opt-in): equal sequential sections; construction joints, restart allowances and engineering acceptance NOT assessed"})
            for j in range(k): per_group.setdefault((e["floor"], e["category"], e["material_grade"]), []).append((dict(e, volume_m3=e["volume_m3"] / k, section=f"{j+1}/{k}"), rate, crew))
            continue
        per_group.setdefault((e["floor"], e["category"], e["material_grade"]), []).append((e, rate, crew))
    pkgs = []
    for (floor, cat, grade), items in sorted(per_group.items(), key=lambda kv: (floor_order.index(kv[0][0]), ORDER.index(kv[0][1]), kv[0][2])):
        cur, cur_raw = [], 0.0
        def flush():
            nonlocal cur, cur_raw
            if cur: pkgs.append((floor, cat, grade, cur)); cur, cur_raw = [], 0.0
        for e, rate, crew in sorted(items, key=lambda x: x[0]["global_id"]):
            # raw minutes are per-package totals (max over trades is not additive): evaluate package as a whole
            trial = cur + [(e, rate, crew)]
            vol = sum(x[0]["volume_m3"] for x in trial); raw, gov, prob = minutes_for(vol, rate, crew)
            if prob: unavailable.append({"global_id": e["global_id"], "reason": "; ".join(prob)}); continue
            if up(raw) > WINDOW:
                if not cur:
                    unavailable.append({"global_id": e["global_id"], "reason": f"single element needs {up(raw)} min > one {WINDOW}-min window (R01.1.1 has no split_allowed)"}); continue
                flush(); vol = e["volume_m3"]; raw, gov, prob = minutes_for(vol, rate, crew)
                if up(raw) > WINDOW: unavailable.append({"global_id": e["global_id"], "reason": f"single element needs {up(raw)} min > one window"}); continue
                trial = [(e, rate, crew)]
            cur = trial
        flush()
    acts, register, edges, emap, n, prev_last, resources, counters = [], [], [], [], 0, None, {}, {}
    # sequence: floors ascending; per floor column -> beam -> slab (HYPOTHETICAL sequencing; curing/formwork/reinforcement NOT assessed)
    order = sorted(pkgs, key=lambda p: (floor_order.index(p[0]), ORDER.index(p[1]), p[2]))
    last_of_group = {}
    for (floor, cat, grade, items) in order:
        key = (floor, cat, grade); counters[key] = counters.get(key, 0) + 1
        aid = f"CONC-{floor}-{cat.upper()}-{grade}-P{counters[key]:02d}".replace(" ", "")
        rate, crew = items[0][1], items[0][2]
        vol = round(sum(x[0]["volume_m3"] for x in items), 6); raw, gov, _ = minutes_for(vol, rate, crew); dur = up(raw)
        cost = round(vol * rate["unit_cost"], 2) if rate.get("unit_cost") is not None else None; res = f"GANG-{cat.upper()}"
        resources[res] = {"capacity": 1, "kind": "labour_trade", "unit": "gang", "input_state": HYP, "evidence_ref": "HYP:DECLARED-GANG:" + json.dumps(crew, sort_keys=True)}
        acts.append({"id": aid, "kind": "productive", "duration_minutes": dur, "resources": {res: 1}, "source_ref": f"{rate['code']}:{tag}", "input_state": HYP, **({"reference_cost_eur": cost} if cost is not None else {})})   # no unit cost supplied -> cost UNAVAILABLE (never 0)
        if prev_last: n += 1; edges.append({"edge_id": f"E{n:03d}", "predecessor_id": prev_last, "successor_id": aid, "relation": "FS", "lag_minutes": 0, "lag_basis": "elapsed", "source_ref": "HYP:CONCRETE-ONLY-SEQUENCE(floor ascending; column->beam->slab; curing/formwork/reinforcement NOT assessed)"})
        prev_last = aid
        gids = [x[0]["global_id"] for x in items]; sections = [x[0].get("section") for x in items if x[0].get("section")]
        for x in items: emap.append({"global_id": x[0]["global_id"], "activity_id": aid, "provenance": f"HYPOTHETICAL PROTOTYPE ASSIGNMENT from concrete quantity register ({x[0]['quantity_source']}; {x[0]['extraction_method']}) - element contributes volume to this package"})
        register.append({"activity_id": aid, "global_ids": gids, "floor": floor, "element_category": cat, "material": grade,
            "concrete_volume_m3": vol, "pour_sections": sections or None, "quantity_provenance": sorted({(x[0]["quantity_source"], x[0]["extraction_method"]) for x in items}),
            "rate_record": {"code": rate["code"], "catalogue": "see rate extract", "unit": rate["unit"], "unit_cost": rate.get("unit_cost"), "currency": rate.get("currency"), "cost_basis": rate.get("cost_basis"), "scope_note": rate["scope_note"]},
            "productivity": {"labour_h_per_unit": rate["labour_h_per_unit"], "equipment_h_per_unit": rate["equipment_h_per_unit"], "coefficient_unit": "worker-hours or equipment-hours per m3 (per trade)", "source_note": "catalogue estimate, not observed productivity"},
            "declared_crew_HYPOTHETICAL": crew, "working_hours_per_day": WINDOW / 60, "governing_trade": gov,
            "duration_method": "max over trades of volume*h_per_m3/declared_count (worker-h/m3 divided by declared count of that trade; equipment likewise); rounded UP to tick",
            "duration_raw_minutes": round(raw, 3), "duration_minutes": dur, "duration_unit": "minutes", "rounding_minutes_added": round(dur - raw, 3), "tick_minutes": TICK,
            "direct_cost_eur": cost, "direct_cost_status": "CALCULATED_EXTERNALLY" if cost is not None else "UNAVAILABLE (no authorized unit cost supplied)", "cost_method": "volume * composite catalogue unit cost; calculated OUTSIDE the orchestration and passed through the declared-cost interface (reference_cost_eur); not an orchestration estimate; no component added or removed",
            "predecessors": [prev_edge["predecessor_id"] for prev_edge in edges if prev_edge["successor_id"] == aid],
            "resource_demands": {res: 1}, "riba_stage": "NOT_ASSIGNED (not assigned arbitrarily; see Information Intelligence riba_impacts)", "information_risk_refs": "see persisted Information Intelligence result by GlobalId",
            "hypothetical_assumptions": ["crew composition/counts", "single 8h working window", "pour package size = one window", "floor/category sequence"],
            "excluded_operations": ["reinforcement", "formwork", "finishes", "curing/strength release", "inspection"],
            "availability_status": "COMPUTED_FROM_PENDING_CATALOGUE_RECORD"})
    return {"acts": acts, "edges": edges, "resources": resources, "register": register, "map": emap, "unavailable": unavailable, "subdivisions": subdivisions}

def programme(it, role, rev, parts):
    wins = [{"weekday": d, "start": "08:00", "end": "16:00"} for d in range(1, 6)]
    return {"project_id": it["project_id"], "revision_id": rev, "role": role,
            "basis": {"timezone": "UTC", "origin": it.get("origin", "2027-03-01T08:00:00Z"), "horizon": it.get("horizon", "2028-12-31T17:00:00Z"), "tick_minutes": TICK},
            "calendar": {"timezone": "UTC", "input_state": HYP, "date_exceptions": [], "working_windows": wins},
            "resources": parts["resources"], "activities": parts["acts"], "edges": parts["edges"], "deadlines": []}

def check(p):
    ids = {a["id"] for a in p["activities"]}; prob = []
    if not ids: return ["no schedulable concrete activity"]
    for e in p["edges"]:
        for k in ("predecessor_id", "successor_id"):
            if e[k] not in ids: prob.append(f"missing endpoint {e[k]}")
    for a in p["activities"]:
        if a["duration_minutes"] % TICK or a["duration_minutes"] <= 0 or a["duration_minutes"] > WINDOW: prob.append(f"{a['id']} duration {a['duration_minutes']} not tick-aligned/in window")
        for r, q in a["resources"].items():
            if r not in p["resources"] or q > p["resources"][r]["capacity"]: prob.append(f"{a['id']} resource {r}")
    return prob   # chain-ordered edges only go forward (acyclic by construction)

def recovery(it, rates, crews, floor_order, base_model_parts, rev_parts, rev_model):
    """Crew-size alternatives: durations are RECALCULATED with the formula; only packages whose duration really changes get set_activity_duration. Cost unchanged (composite unit cost); crew cost UNAVAILABLE."""
    strategies, notes = [], []
    for alt in it.get("recovery_declarations", []):
        mods = []
        crews2 = json.loads(json.dumps(crews))
        for ch in alt["crew_changes"]:
            crews2[ch["category"]][ch["kind"]][ch["trade"]] = ch["new_count"]
        by_id = {r["activity_id"]: r for r in rev_parts["register"]}
        for aid, r in by_id.items():
            cat = r["element_category"]
            if not any(c["category"] == cat for c in alt["crew_changes"]): continue
            rate = next(x for x in rates["records"] if x["code"] == r["rate_record"]["code"])
            raw, _, prob = minutes_for(r["concrete_volume_m3"], rate, crews2[cat]); new = up(raw)
            if not prob and new != r["duration_minutes"]:
                mods.append({"op": "set_activity_duration", "activity_id": aid, "duration_minutes": new, "input_state": HYP, "evidence_ref": f"HYP:{alt['strategy_id']}:RECALC"})
        if mods: strategies.append({"strategy_id": alt["strategy_id"], "label": "HYPOTHETICAL crew change, durations recalculated: " + alt["label"], "modifications": mods})
        else: notes.append({"strategy_id": alt["strategy_id"], "result": "NO_DURATION_EFFECT: governing trade unchanged; not emitted"})
    return strategies, notes

def main():
    global SPLIT
    ap = argparse.ArgumentParser(); ap.add_argument("--intake", required=True); ap.add_argument("--out", required=True); ap.add_argument("--rates", required=True); ap.add_argument("--ii-view"); ap.add_argument("--allow-declared-pour-subdivision", action="store_true")
    a = ap.parse_args(); SPLIT = a.allow_declared_pour_subdivision; it = load(a.intake); rates = load(a.rates); out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    need(it, ["project_id", "baseline_revision_id", "revised_revision_id", "baseline_file_sha256", "revised_file_sha256", "comparison_id", "floor_order", "baseline_concrete_elements", "revised_concrete_elements", "crew_declarations_HYPOTHETICAL"])
    for k in ("baseline_file_sha256", "revised_file_sha256"):
        if len(it[k]) != 64: sys.exit(k + " not a SHA-256")
    if it.get("test_only_placeholder_identities"): print("WARNING: TEST ONLY placeholder identities", file=sys.stderr)
    parts = {}
    for role in ("baseline", "revised"):
        parts[role] = build_model(it[f"{role}_concrete_elements"], it, rates, it["crew_declarations_HYPOTHETICAL"], it["floor_order"], role)
        p = programme(it, role, it[f"{role}_revision_id"], parts[role]); pr = check(p)
        if pr: sys.exit(f"{role} programme not executable: {pr}\nunavailable: {parts[role]['unavailable'][:10]}")
        dump(out / f"{role}_programme.json", p); dump(out / f"{role}_concrete_activity_register.json", parts[role]["register"]); dump(out / f"{role}_unavailable_elements.json", parts[role]["unavailable"]); dump(out / f"{role}_pour_subdivisions.json", parts[role]["subdivisions"])
    ids = {}
    for role in ("revised", "baseline"):
        for m in parts[role]["map"]: ids.setdefault((m["global_id"], m["activity_id"]), m)
    dump(out / "explicit_map.json", list(ids.values()))
    allacts = {}
    for role in ("baseline", "revised"):
        for r in parts[role]["register"]: allacts.setdefault(r["activity_id"], r)
    with (out / "activity_record.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f); w.writerow(["id", "activity", "predecessors", "quantity_types"])
        pre = {}
        for role in ("baseline", "revised"):
            for e in parts[role]["edges"]: pre.setdefault(e["successor_id"], set()).add(e["predecessor_id"])
        for i, r in sorted(allacts.items()): w.writerow([i, f"Concrete placement {r['element_category']} {r['floor']} {r['material']} (concrete-only package)", ",".join(sorted(pre.get(i, []))), ""])
    strategies, notes = recovery(it, rates, it["crew_declarations_HYPOTHETICAL"], it["floor_order"], parts["baseline"], parts["revised"], it["revised_concrete_elements"])
    dump(out / "recovery_strategies.json", strategies); dump(out / "recovery_notes.json", notes)
    if a.ii_view:
        req = {"project_id": it["project_id"], "assessment_id": f"CONC-ASSESS-{it['comparison_id']}", "input_provenance": {"kind": "HYPOTHETICAL-labelled concrete-only inputs; durations/costs calculated from PENDING catalogue records (see companion register)", "not": "a qualified estimate"},
               "baseline": load(out / "baseline_programme.json"), "revised": load(out / "revised_programme.json"), "information_intelligence": load(a.ii_view),
               "information_intelligence_binding": {"project_id": it["project_id"], "baseline_revision_id": it["baseline_revision_id"], "revised_revision_id": it["revised_revision_id"], "baseline_file_sha256": it["baseline_file_sha256"], "revised_file_sha256": it["revised_file_sha256"]},
               "recovery_strategies": strategies}
        dump(out / "executable_request.json", req)
    print(json.dumps({"baseline_acts": len(parts["baseline"]["acts"]), "revised_acts": len(parts["revised"]["acts"]), "unavailable_b": len(parts["baseline"]["unavailable"]), "unavailable_r": len(parts["revised"]["unavailable"]), "strategies": [s["strategy_id"] for s in strategies], "notes": notes}))
if __name__ == "__main__": main()
