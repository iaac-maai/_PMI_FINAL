"use strict";
// Construction Feature Intelligence pipeline:
// IFC elements -> quantities -> classification -> activity mapping -> reference mapping -> resource features -> duration scenario -> cost scenario.
// Read-only and isolated. Produces resource-based SCENARIOS, never trained-model predictions. Does not touch CPM, CP-SAT, decision logic, models or the frontend.
const policy = require("./policy"), mapping = require("./mapping"), effort = require("./effort"), scenario = require("./scenario"), cost = require("./cost"), features = require("./features"), compat = require("./compat"), store = require("./store");
function declaredReference(a) {
  const p = a.productivity; if (!p || !p.labour_h_per_unit) return null;
  return { source: "REGISTER_DECLARED", permission_source: "REGISTER_DECLARED", code: (a.rate_record && a.rate_record.code) || null, reference_id: (a.rate_record && a.rate_record.code) || a.activity_id, unit: /m3/.test(p.coefficient_unit || "") ? "m3" : null, labour_h_per_unit: p.labour_h_per_unit, machinery_h_per_unit: p.equipment_h_per_unit || {}, value_kind: "declared", unit_price_eur: null, materials: [] };
}
function candidateRecords(map, refs) {
  const all = [].concat(refs.bcca && refs.bcca.references || [], refs.bedec && refs.bedec.references || [], refs.fixture && refs.fixture.references || []);
  return map.candidates.map(function (c) { return all.find(function (r) { return r.source === c.source && (r.reference_id || r.code) === c.reference_id; }); }).filter(Boolean);
}
function analyse(input, opts) {
  const o = opts || {}, refs = input.refs || {}, acts = input.activities || [], struct = input.structure || { available: false };
  const sourceKey = o.reference_source || "bcca";   // "bcca" | "bedec" | "fixture" | "declared"
  const rows = [], sched = [];
  acts.forEach(function (a) {
    const map = mapping.mapActivity(a, refs);
    let cands = [], sel = null, eff = null, usedSource = null;
    if (sourceKey === "declared") { const d = declaredReference(a); if (d) { cands = [d]; usedSource = "REGISTER_DECLARED"; } }
    else { const want = { bcca: "BCCA2023", bedec: "BEDEC2026_05", fixture: "FIXTURE" }[sourceKey]; cands = candidateRecords(map, refs).filter(function (r) { return r.source === want; }); usedSource = want; }
    const gate = usedSource ? policy.decide(usedSource, "in_memory_features", o.policy) : { allowed: false, status: "NO_SOURCE" };
    if (!gate.allowed) { cands = []; map.notes.push("OPERATION_NOT_PERMITTED: " + gate.status); }
    sel = effort.selectReference(cands.filter(function (r) { return r.unit_status !== "UNRESOLVED"; }), o.selection);
    if (!sel.ok && cands.length && cands.every(function (r) { return r.unit_status === "UNRESOLVED"; })) sel = { ok: false, reason: "REFERENCE_UNIT_UNRESOLVED" };
    if (!sel.ok && o.fallback === "declared" && sourceKey !== "declared") { const d = declaredReference(a); if (d) { sel = { ok: true, reference: d, basis: "FALLBACK to the register's declared hypothetical values; the selected reference source had no usable record (" + sel.reason + ")", ambiguity: false, fallback: true }; usedSource = "REGISTER_DECLARED"; } }
    if (sel.ok) eff = effort.computeEffort(a.concrete_volume_m3, "m3", sel.reference);
    else eff = { ok: false, reason: sel.reason };
    const idx = struct.available ? { predecessor_count: (struct.predecessors[a.activity_id] || []).length, sequence_level: struct.level[a.activity_id] } : {};
    const feat = features.extract(a, map, sel, eff, Object.assign({ policy: o.policy }, idx));
    let dur = null, cst = null;
    if (eff.ok) {
      const regCrew = a.declared_crew_HYPOTHETICAL;
      let crew = o.crew || (regCrew && regCrew.labour ? { labour: regCrew.labour, labour_total: Object.keys(regCrew.labour).reduce(function (s, k) { return s + regCrew.labour[k]; }, 0), equipment_units: usedSource === "REGISTER_DECLARED" ? regCrew.equipment : null, source: "register declared crew (HYPOTHETICAL), not observed" } : null);
      // Integration option (not in the original engine): caller-declared overrides applied on top of the register's declared crew, per activity. Parity is checked against the original engine in the integration tests.
      if (o.crew_overrides && !o.crew) { const ov = o.crew_overrides, b = crew || {}; crew = Object.assign({}, b, ov, { equipment_units: Object.assign({}, b.equipment_units || {}, ov.equipment_units || {}), source: "caller-declared overrides on " + (b.source || "no register crew") }); if (ov.labour_total === undefined && ov.labour_mode && ov.labour_mode !== "pooled" && !ov.labour) crew.labour = b.labour || null; }
      dur = compat.envelope("resource_scenario", scenario.durationScenario(eff, crew, o.calendar));
      cst = cost.costScenario(eff, sel.reference, Object.assign({ policy: o.policy, hypothetical_unit_cost_eur: a.rate_record ? a.rate_record.unit_cost : null }, o.cost || {}));
    }
    const row = { activity_id: a.activity_id, mapping: map, reference_selection: sel.ok ? { source: sel.reference.source, code: sel.reference.code, basis: sel.basis, ambiguity: sel.ambiguity, fallback: !!sel.fallback, range: sel.range || null } : { status: "UNAVAILABLE", reason_code: sel.reason },
      effort: eff, features: feat, duration_scenario: dur, cost_scenario: cst };
    rows.push(row);
    sched.push({ id: a.activity_id, working_days: dur && dur.status === "OK" ? dur.working_days : null, predecessors: struct.available ? struct.predecessors[a.activity_id] : [], equipment: dur && dur.status === "OK" && dur.equipment ? Object.keys(dur.equipment.by_item || {}) : [] });
  });
  const roll = o.schedule === false ? null : scenario.schedule(sched, { round: o.round, parallel_crews: o.parallel_crews || 1, equipment_pools: o.equipment_pools || {} });
  const count = function (f) { return rows.filter(f).length; };
  return { kind: "construction_feature_intelligence_result", reference_source: sourceKey, activities: rows, schedule_scenario: roll,
    summary: { activities: rows.length, mapping_direct: count(function (r) { return r.mapping.mapping_class === "direct"; }), mapping_inferred: count(function (r) { return r.mapping.mapping_class === "inferred"; }), mapping_unmatched: count(function (r) { return r.mapping.mapping_class === "unmatched"; }),
      fallback_to_declared: count(function (r) { return r.reference_selection && r.reference_selection.fallback; }), effort_computed: count(function (r) { return r.effort && r.effort.ok; }), effort_unavailable: count(function (r) { return !(r.effort && r.effort.ok); }),
      unavailable_quantity_features: ["formwork_area_m2", "reinforcement_mass_kg"], reasons: rows.filter(function (r) { return !(r.effort && r.effort.ok); }).reduce(function (m, r) { const k = (r.effort && r.effort.reason) || "UNKNOWN"; m[k] = (m[k] || 0) + 1; return m; }, {}) },
    safeguards: { permissions: policy.TABLE, notes: policy.NOTES, training_with_reference_data: "NOT_AUTHORISED", external_ai: "NOT_AUTHORISED", frozen_models_modified: false, cpm_cp_sat_modified: false, catalogue_text_exposed: false },
    compatibility: compat.compatibilityReport() };
}
module.exports = { analyse: analyse, policy: policy, mapping: mapping, effort: effort, scenario: scenario, cost: cost, features: features, compat: compat, store: store, bcca: require("./adapters/bcca"), bedec: require("./adapters/bedec"), units: require("./units"), viewModel: require("./view_model") };
