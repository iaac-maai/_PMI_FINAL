"use strict";
// Construction Resource & Duration Intelligence: API service. Wraps the tested CFI engine (./cfi, original engine plus one documented option, crew_overrides).
// Independent research/scenario capability. Read-only: it reads the stored activity register and programme, and the local reference files in memory. It never writes,
// never feeds CPM, CP-SAT, schedules, recovery, Decision Intelligence or actual costs, and never calls any model.
const cfi = require("./cfi");
const RULES_STATUS = "PROPOSED - not verified construction classification";
const cache = {};
function refsFor(prices) {
  if (!cache.bcca) cache.bcca = cfi.bcca.load();
  const k = prices ? "bedec_p" : "bedec";
  if (!cache[k]) cache[k] = cfi.bedec.load({ isolated: prices ? ["cost_read"] : [] });
  return { bcca: cache.bcca, bedec: cache[k] };
}
const ISO = /^\d{4}-\d{2}-\d{2}$/;
function bad(field, code) { return { ok: false, field: field, reason_code: code }; }
function num(q, k, lo, hi, int) { if (q[k] === undefined || q[k] === "") return { v: undefined }; const v = Number(q[k]); if (!Number.isFinite(v) || v <= lo || v > hi || (int && !Number.isInteger(v))) return { err: bad(k, "INVALID_" + k.toUpperCase()) }; return { v: v }; }
function jsonObj(q, k) { if (!q[k]) return { v: undefined }; let o; try { o = JSON.parse(q[k]); } catch (e) { return { err: bad(k, "INVALID_" + k.toUpperCase()) }; } if (!o || typeof o !== "object" || Array.isArray(o)) return { err: bad(k, "INVALID_" + k.toUpperCase()) }; const keys = Object.keys(o); if (keys.length > 60 || keys.some(function (x) { return !(Number(o[x]) > 0) || !Number.isFinite(Number(o[x])); })) return { err: bad(k, "INVALID_" + k.toUpperCase()) }; keys.forEach(function (x) { o[x] = Number(o[x]); }); return { v: o }; }
function parse(q) {
  const o = { source: "bcca", fallback: "", footing: "", selection: "median", round: "ceil" };
  const oneOf = function (k, list) { if (q[k] === undefined || q[k] === "") return null; if (list.indexOf(q[k]) < 0) return bad(k, "INVALID_" + k.toUpperCase()); o[k] = q[k]; return null; };
  let e;
  if ((e = oneOf("source", ["bcca", "bedec", "declared"])) || (e = oneOf("fallback", ["declared"])) || (e = oneOf("footing", ["pad", "strip"])) || (e = oneOf("selection", ["low", "median", "high"])) || (e = oneOf("round", ["ceil", "none"])) || (e = oneOf("mode", ["pooled", "per_trade_max", "per_trade_sum"]))) return e;
  const crew = num(q, "crew", 0, 500, false), hours = num(q, "hours", 0, 24, false), eff = num(q, "efficiency", 0, 1.5, false), crews = num(q, "crews", 0, 50, true), lr = { v: undefined }, er = { v: undefined };
  for (const r of [crew, hours, eff, crews]) if (r.err) return r.err;
  ["labour_rate", "equipment_rate"].forEach(function (k) { if (q[k] !== undefined && q[k] !== "") { const v = Number(q[k]); if (!Number.isFinite(v) || v < 0 || v > 100000) e = bad(k, "INVALID_" + k.toUpperCase()); else (k === "labour_rate" ? lr : er).v = v; } });
  if (e) return e;
  const labour = jsonObj(q, "labour"), eq = jsonObj(q, "equipment"); if (labour.err) return labour.err; if (eq.err) return eq.err;
  if (q.start) { const d = new Date(q.start + "T00:00:00Z"); if (!ISO.test(q.start) || isNaN(d) || d.toISOString().slice(0, 10) !== q.start) return bad("start", "INVALID_START"); o.start = q.start; }
  if (q.holidays) { const h = q.holidays.split(","); if (h.length > 200 || h.some(function (x) { const d = new Date(x + "T00:00:00Z"); return !ISO.test(x) || isNaN(d) || d.toISOString().slice(0, 10) !== x; })) return bad("holidays", "INVALID_HOLIDAYS"); o.holidays = h; }
  if (q.workdays) { if (!/^[0-6]{1,7}$/.test(q.workdays) || new Set(q.workdays.split("")).size !== q.workdays.length) return bad("workdays", "INVALID_WORKDAYS"); o.workdays = q.workdays.split("").map(Number); }
  o.bedec_prices = q.bedec_prices === "1"; o.use_reference_rates = q.use_reference_rates === "1";
  const ov = {}; if (crew.v !== undefined) ov.labour_total = crew.v; if (hours.v !== undefined) ov.hours_per_worker_day = hours.v; if (eff.v !== undefined) ov.efficiency = eff.v; if (q.mode) ov.labour_mode = q.mode; if (labour.v) ov.labour = labour.v; if (eq.v) ov.equipment_units = eq.v;
  o.overrides = ov; o.crews = crews.v || 1; o.equipment_units = eq.v || null; o.labour_rate = lr.v; o.equipment_rate = er.v;
  return { ok: true, o: o };
}
const FOOT = ["FND-CONC-PAD", "FND-CONC-STRIP"];
function filterRefs(full, o) {
  // BCCA: primary rows only (alternatives are listed, never averaged in); footing variant only as the user chose. BEDEC unchanged (explicit low/median/high statistic).
  const b = full.bcca.references.filter(function (r) { return r.role === "primary" && (FOOT.indexOf(r.activity_key) < 0 || (o.footing === "pad" && r.activity_key === FOOT[0]) || (o.footing === "strip" && r.activity_key === FOOT[1])); });
  const d = full.bedec.references.filter(function (r) { return r.element_family !== "foundation_pad_strip" || false; });   // pad/strip not distinguishable inside the BEDEC family: never selected silently
  return { bcca: Object.assign({}, full.bcca, { references: b }), bedec: Object.assign({}, full.bedec, { references: d }) };
}
function engineOpts(o, source, schedule) {
  const eo = { reference_source: source, selection: o.selection, fallback: o.fallback || null, parallel_crews: o.crews, round: o.round === "none" ? "none" : undefined, schedule: schedule,
    calendar: { start: o.start || null, holidays: o.holidays || [], workdays: o.workdays || [1, 2, 3, 4, 5] }, equipment_pools: o.equipment_units || {}, policy: { isolated: o.bedec_prices ? ["cost_read"] : [] } };
  if (Object.keys(o.overrides).length) eo.crew_overrides = o.overrides;
  const cost = {}; if (o.labour_rate !== undefined) cost.labour_rates_eur_h = "ALL"; if (o.use_reference_rates) cost.use_reference_rates = true; eo.cost = cost; eo._labour_rate = o.labour_rate; eo._equipment_rate = o.equipment_rate;
  return eo;
}
function withRates(eo, acts, result) { return eo; }
function runEngine(input, eo) {
  // Declared flat rates are expanded per activity (trade names differ between references); handled by wrapping the cost option after the effort is known.
  const res = cfi.analyse(input, Object.assign({}, eo, { cost: Object.assign({}, eo.cost, { labour_rates_eur_h: undefined }) }));
  if (eo._labour_rate !== undefined || eo._equipment_rate !== undefined) res.activities.forEach(function (r, i) {
    if (!(r.effort && r.effort.ok)) return;
    const lab = {}, eq = {}; Object.keys(r.effort.labour_hours_by_trade).forEach(function (t) { if (eo._labour_rate !== undefined) lab[t] = eo._labour_rate; }); Object.keys(r.effort.machinery_hours_by_item).forEach(function (m) { if (eo._equipment_rate !== undefined) eq[m] = eo._equipment_rate; });
    const ref = r.effort.reference, regRate = input.activities[i].rate_record ? input.activities[i].rate_record.unit_cost : null;
    const old = r.cost_scenario;
    r.cost_scenario = cfi.cost.costScenario(r.effort, { source: ref.source, permission_source: ref.source, unit: "m3", unit_price_eur: null, labour_rates_eur_h: {} }, { labour_rates_eur_h: eo._labour_rate !== undefined ? lab : null, equipment_rates_eur_h: eo._equipment_rate !== undefined ? eq : null, hypothetical_unit_cost_eur: regRate, policy: eo.policy });
    r.cost_scenario.bases = (old ? old.bases.filter(function (b) { return b.basis !== "resource_based" && b.basis !== "register_hypothetical_rate"; }) : []).concat(r.cost_scenario.bases.filter(function (b) { return b.basis === "resource_based" || b.basis === "register_hypothetical_rate"; }));
    r.cost_scenario.note = "resource-based basis uses the declared flat rates; reference unit price is reported separately by the cost comparison";
  });
  return res;
}
function dateOfWorkingDay(start, n, cal) { return start && n >= 1 ? cfi.scenario.finishDate(start, n, cal) : null; }
function costOf(row, basis) { const b = row.cost_scenario && row.cost_scenario.bases.find(function (x) { return x.basis === basis; }); return b || null; }
function analyseRequest(project, q, env) {
  const P = parse(q || {}); if (!P.ok) return { status: 400, body: { status: "refused", reason_code: P.reason_code, field: P.field } };
  const o = P.o;
  if (o.bedec_prices && env.bedecPricesAllowed !== true) return { status: 403, body: { status: "refused", reason_code: "BEDEC_PRICES_NOT_ENABLED_ON_THIS_SERVER", note: "BEDEC prices are off unless the operator enables them for an eligible operation." } };
  if (!process.env.PMI_CFI_BCCA_MAPPING) return { status: 503, body: { status: "unavailable", reason_code: "CFI_REFERENCE_DATA_NOT_CONFIGURED" } };
  const full = refsFor(o.bedec_prices), eff = filterRefs(full, o);
  const acts = project.activities, ids = acts.map(function (a) { return a.activity_id; });
  const struct = cfi.store.structure(project.programme, ids), input = { activities: acts, structure: struct, refs: eff };
  const main = runEngine(input, engineOpts(o, o.source, true));
  const cal = { workdays: o.workdays || [1, 2, 3, 4, 5], holidays: o.holidays || [] };
  // cost comparison on three separate bases (never summed): BCCA reference price, BEDEC reference cost, register hypothetical rate
  const byCost = {};
  [["bcca", "bcca"], ["bedec", "bedec"]].forEach(function (p) { byCost[p[0]] = p[0] === o.source ? main : runEngine(input, engineOpts(o, p[1], false)); });
  const vm = cfi.viewModel.build(main);
  const mapFull = acts.map(function (a) { return cfi.mapping.mapActivity(Object.assign({}, a), full); });
  const equipItems = {}, trades = {};
  const ambTypes = {}; let amb = 0, ambFoot = 0, mapped = 0, unmatched = 0;
  const rows = main.activities.map(function (r, i) {
    const a = acts[i], m = mapFull[i], row = vm.rows[i];
    const isMapped = m.mapping_class === "inferred" || m.mapping_class === "direct";
    if (isMapped) mapped++; else unmatched++;
    let ambiguity = null;
    const footing = m.rule_id === "R-FOOT";
    if (footing) { ambiguity = { type: "FOOTING_PAD_OR_STRIP", selection_required: o.source !== "declared" && (o.source === "bedec" || !o.footing), detail: o.source === "bedec" ? "BEDEC footing items are one pad/strip family: variants are not distinguishable here and are never selected silently" : (o.footing ? "variant chosen by the user: " + o.footing : "pad vs strip cannot be told from the IFC class; choose a variant in the Scenario Explorer") }; }
    else if (m.candidates.filter(function (c) { return c.source === "BEDEC2026_05"; }).length > 1 && o.source === "bedec") ambiguity = { type: "BEDEC_VARIANTS", selection_required: false, detail: "several BEDEC variants (strength/exposure/pump) match; the '" + o.selection + "' statistic is applied as selected by the user" };
    else if (o.source === "bcca" && full.bcca.references.filter(function (x) { return m.candidates.some(function (c) { return c.reference_id === x.reference_id; }) && x.role !== "primary"; }).length) ambiguity = { type: "ALTERNATIVE_REFERENCES_EXIST", selection_required: false, detail: "primary reference used; alternative reference rows exist and are not averaged in" };
    if (ambiguity) { ambTypes[ambiguity.type] = (ambTypes[ambiguity.type] || 0) + 1; if (ambiguity.type !== "ALTERNATIVE_REFERENCES_EXIST") amb++; } if (footing) ambFoot++;
    const blocked = footing && o.source !== "declared" && (o.source === "bedec" || !o.footing) && !(row.reference && row.reference.fallback);
    if (blocked && row.resources) { row.resources = { status: "UNAVAILABLE", reason_code: "AMBIGUOUS_NOT_SELECTED" }; row.reference = { status: "UNAVAILABLE", reason_code: o.source === "bedec" ? "FOOTING_VARIANT_NOT_DISTINGUISHABLE_IN_BEDEC_FAMILY" : "AMBIGUOUS_FOOTING_VARIANT_NOT_SELECTED" }; }
    if (r.effort && r.effort.ok) { Object.keys(r.effort.labour_hours_by_trade).forEach(function (t) { trades[t] = (trades[t] || 0) + r.effort.labour_hours_by_trade[t]; }); Object.keys(r.effort.machinery_hours_by_item).forEach(function (t) { equipItems[t] = (equipItems[t] || 0) + r.effort.machinery_hours_by_item[t]; }); }
    const cc = function (src) { const rr = byCost[src].activities[i], b = rr && costOf(rr, "reference_unit_price"); if (b && (b.status === "OK")) return { status: "OK", amount_eur: b.amount_eur, unit_price_eur: b.unit_price_eur, price_date: b.price_date, label: b.label, source: b.source }; if (src === "bedec" && !o.bedec_prices) return { status: "PRICES_OFF", note: "BEDEC prices are off" }; return { status: b ? b.status : "UNAVAILABLE", reason_code: b && b.reason_code || (rr && rr.effort && rr.effort.reason) || "NO_REFERENCE_PRICE" }; };
    const reg = costOf(r, "register_hypothetical_rate"), res = costOf(r, "resource_based");
    row.cost_comparison = { bcca_reference_price: cc("bcca"), bedec_reference_cost: cc("bedec"), register_hypothetical: reg ? { status: reg.status, amount_eur: reg.amount_eur, label: reg.label } : { status: "UNAVAILABLE" }, resource_based_declared_rates: res ? { status: res.status, amount_eur: res.amount_eur === undefined ? null : res.amount_eur, reason_code: res.reason_code || null } : { status: "UNAVAILABLE" } };
    if (blocked) { row.cost_comparison.bcca_reference_price = { status: "UNAVAILABLE", reason_code: "AMBIGUOUS_NOT_SELECTED" }; row.cost_comparison.bedec_reference_cost = row.cost_comparison.bedec_reference_cost.status === "PRICES_OFF" ? row.cost_comparison.bedec_reference_cost : { status: "UNAVAILABLE", reason_code: "AMBIGUOUS_NOT_SELECTED" }; }
    const S = main.schedule_scenario && main.schedule_scenario.activities[r.activity_id];
    row.sequence = S && S.status === "OK" ? { start_wd: S.start_wd, finish_wd: S.finish_wd, start_date: o.start ? dateOfWorkingDay(o.start, Math.ceil(S.start_wd) + 1, cal) : null, finish_date: o.start ? dateOfWorkingDay(o.start, Math.ceil(S.finish_wd), cal) : null } : { status: S ? S.status : "UNSCHEDULED", reason_code: S ? S.reason_code : null };
    return Object.assign(row, { floor: a.floor || null, element_category: a.element_category || null, ifc_class: a.ifc_class || null, material_grade: a.material || null, element_count: (a.global_ids || []).length,
      mapping_detail: { class: m.mapping_class, rule_id: m.rule_id, rule_status: RULES_STATUS, candidates: m.candidates.map(function (c) { return { source: c.source, code: c.code, role: c.role || null, match_basis: c.match_basis }; }), notes: m.notes, ambiguity: ambiguity },
      fallback_used: !!(r.reference_selection && r.reference_selection.fallback) });
  });
  // totals per cost basis (a basis is only summed with itself)
  const tot = function (f) { let s = 0, n = 0; rows.forEach(function (r) { const b = f(r); if (b && b.status === "OK" && Number.isFinite(b.amount_eur)) { s += b.amount_eur; n++; } }); return { total_eur: n ? s : null, activities_covered: n, activities: rows.length }; };
  const costTotals = { bcca_reference_price: tot(function (r) { return r.cost_comparison.bcca_reference_price; }), bedec_reference_cost: tot(function (r) { return r.cost_comparison.bedec_reference_cost; }), register_hypothetical: tot(function (r) { return r.cost_comparison.register_hypothetical; }), resource_based_declared_rates: tot(function (r) { return r.cost_comparison.resource_based_declared_rates; }) };
  const sched = main.schedule_scenario, wd = sched && sched.project_working_days;
  const sum = function (f) { return rows.reduce(function (a, r) { const v = f(r); return Number.isFinite(v) ? a + v : a; }, 0); };
  const computed = rows.filter(function (r) { return r.resources && r.resources.labour_hours !== undefined; });
  return { status: 200, body: {
    schema: "pmi-cfi-api-1", kind: "construction_resource_duration_scenario", title: "Construction Resource & Duration Intelligence",
    disclosures: ["Resource effort is not elapsed activity duration.", "Calculated duration is a resource-based scenario, not an observed duration.", "The scenario scheduler is not CPM or CP-SAT and does not feed them, any project schedule, recovery or Decision Intelligence.", "Reference costs are not actual project expenditure.", "Inferred mappings are not direct source relationships and are not verified construction classifications.", "No real-world predictive accuracy has been established. These outputs are not validated AI predictions."].concat(vm.disclosures.slice(3)),
    request: { source: o.source, fallback: o.fallback || null, footing_variant: o.footing || null, selection: o.selection, round: o.round, crews: o.crews, calendar: { start: o.start || null, holidays: o.holidays || [], workdays: cal.workdays }, overrides: o.overrides, bedec_prices_requested: o.bedec_prices, flat_rates: { labour_eur_h: o.labour_rate === undefined ? null : o.labour_rate, equipment_eur_h: o.equipment_rate === undefined ? null : o.equipment_rate }, use_reference_rates: o.use_reference_rates },
    defaults: { hours_per_worker_day: cfi.scenario.DEFAULTS.hours_per_worker_day, efficiency: cfi.scenario.DEFAULTS.efficiency, labour_mode: cfi.scenario.DEFAULTS.labour_mode, crew: "the register's declared HYPOTHETICAL crew per activity unless overridden" },
    activity_intelligence: { total_activities: rows.length, mapped_by_rule: mapped, unmatched: unmatched, unmatched_activity_ids: rows.filter(function (r) { return r.mapping_detail.class === "unmatched"; }).map(function (r) { return r.activity_id; }), direct_mappings: rows.filter(function (r) { return r.mapping_detail.class === "direct"; }).length, ambiguous_mappings: amb, ambiguity_by_type: ambTypes, footing_activities_pad_or_strip: ambFoot, effort_available: computed.length, fallback_to_declared: rows.filter(function (r) { return r.fallback_used; }).length,
      classifications: rows.reduce(function (m, r) { const k = (r.element_category || "unknown") + " -> " + (r.mapping_detail.rule_id || "no rule"); m[k] = (m[k] || 0) + 1; return m; }, {}), mapping_rules: cfi.mapping.RULES.map(function (r) { return { id: r.id, element_categories: r.categories, ifc_classes: r.ifc, activity_type: r.activity_type, bcca_activity_keys: r.bcca, bedec_family: r.bedec_family, basis: r.basis, status: RULES_STATUS }; }), unavailable_activity_types: cfi.mapping.UNAVAILABLE_ACTIVITY_TYPES, mapping_provenance: "documented rule table (cfi/mapping.js); GlobalIds taken unchanged from the existing activity register; no GlobalId relationship is created" },
    resource_intelligence: { labour_hours_total: sum(function (r) { return r.resources.labour_hours; }), machinery_hours_total: sum(function (r) { return r.resources.machinery_hours; }), activities_with_effort: computed.length, labour_hours_by_trade: trades, machinery_hours_by_item: equipItems, material_requirement_lines_total: sum(function (r) { return r.resources.material_lines; }), materials_note: "material requirement lines are counted for BEDEC only; quantities are not summed across units", declared_crew_note: "default crew is the register's declared HYPOTHETICAL crew (not observed)" },
    scenario: { schedule: sched ? { project_working_days: wd, project_finish_date: wd && o.start ? dateOfWorkingDay(o.start, Math.ceil(wd), cal) : null, parallel_crews: sched.parallel_crews, rounding: sched.rounding, unscheduled: sched.unscheduled.length, unscheduled_ids: sched.unscheduled.slice(0, 200), note: sched.note, equipment_pools: sched.equipment_pools } : null,
      label: "Reference-based resource scenario. Not an observed duration and not a validated prediction. Not CPM / CP-SAT.", trained_model_prediction: null },
    cost_intelligence: { totals_by_basis: costTotals, note: "Four separate bases. They are never summed, averaged or merged. Reference costs are not actual project expenditure.", bcca_label: cfi.bcca.COST_LABEL, bcca_attribution: cfi.bcca.ATTRIBUTION, bedec_prices: o.bedec_prices ? "ENABLED (isolated; local only)" : "OFF", bedec_prices_server_enabled: env.bedecPricesAllowed === true },
    equipment_items: Object.keys(equipItems).sort(), trades: Object.keys(trades).sort(),
    safeguards: { permissions: main.safeguards.permissions, catalogue_text_exposed: false, training_with_reference_data: "NOT_AUTHORISED", external_ai: "NOT_AUTHORISED", database_ingestion: "NOT_AUTHORISED", retention: "none (in memory only)", frozen_models_modified: false, cpm_cp_sat_modified: false, feeds_project_schedule: false },
    compatibility: { duration_v1: "compatibility NOT assessed (feature contract not reviewed)", evidence: cfi.compat.EVIDENCE },
    reference_provenance: { bcca: { file_sha256: full.bcca.meta && full.bcca.meta.file_sha256 || null, rows: full.bcca.references.length }, bedec: { item_sha256: full.bedec.meta && full.bedec.meta.item_sha256 || null, line_sha256: full.bedec.meta && full.bedec.meta.line_sha256 || null, items: full.bedec.references.length } },
    activities: rows } };
}
function handle(ifcStoreDir, projectId, assessmentId, query, env) {
  const p = cfi.store.loadProject(ifcStoreDir, projectId, assessmentId);
  if (!p.available) return { status: 404, body: { status: "unavailable", reason_code: "ACTIVITY_REGISTER_NOT_GENERATED" } };
  try { return analyseRequest(p, query, env || {}); } catch (e) { return { status: 500, body: { status: "error", reason_code: "CFI_INTERNAL_ERROR", detail: String(e && e.message || e).slice(0, 160) } }; }
}
module.exports = { handle: handle, parse: parse, analyseRequest: analyseRequest, RULES_STATUS: RULES_STATUS };
