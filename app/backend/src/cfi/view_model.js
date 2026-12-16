"use strict";
// UI-ready view model for the existing Predictive Intelligence page (not wired in; the frontend is untouched in this stage).
// It carries the visible disclosures, the adjustable assumptions and the provenance/eligibility indicators. No confidence score is produced:
// there is no observed validation behind reference scenarios, so none is claimed.
const compat = require("./compat");
const DISCLOSURES = [
  "Reference-based resource scenario. Not an observed duration and not a validated prediction.",
  "Labour and equipment effort come from catalogue reference data; they are effort in hours, not elapsed time.",
  "Crew size, hours per day, efficiency and calendar are declared assumptions and can be changed.",
  "BCCA-based figures: 'BCCA reference-based academic cost estimate; not a contractor quotation or actual project cost'. Attribution: Informacion obtenida del Portal de la Junta de Andalucia.",
  "BEDEC/ITeC material is used for local research processing only; catalogue text is not shown.",
];
const ADJUSTABLE = [
  { id: "labour_total", label: "Crew size (workers)", unit: "workers", default: null, min: 1, step: 1, kind: "declared", note: "no default; the register's declared hypothetical crew is used when present" },
  { id: "hours_per_worker_day", label: "Working hours per day", unit: "h", default: 8, min: 1, max: 24, step: 0.5, kind: "declared" },
  { id: "efficiency", label: "Efficiency factor", unit: "ratio", default: 1, min: 0.1, max: 1.5, step: 0.05, kind: "declared" },
  { id: "labour_mode", label: "Trade combination", unit: "mode", default: "pooled", options: ["pooled", "per_trade_max", "per_trade_sum"], kind: "declared" },
  { id: "parallel_crews", label: "Concurrent crews on site", unit: "crews", default: 1, min: 1, step: 1, kind: "declared" },
  { id: "equipment_units", label: "Equipment units available", unit: "units", default: null, kind: "declared", note: "separate from labour; not evaluated until declared" },
  { id: "calendar", label: "Working calendar", unit: "weekdays / holidays / start date", default: { workdays: [1, 2, 3, 4, 5], holidays: [], start: null }, kind: "declared" },
  { id: "reference_source", label: "Reference source", unit: "choice", default: "bcca", options: ["bcca", "bedec", "declared"], kind: "choice" },
  { id: "fallback", label: "Use declared values where no reference exists", unit: "boolean", default: false, kind: "choice" },
];
function build(result) {
  const rows = result.activities.map(function (r) {
    const f = function (id) { const x = r.features.find(function (y) { return y.id === id; }); return x ? x.value : null; };
    const dur = r.duration_scenario, cost = r.cost_scenario, sel = r.reference_selection;
    return { activity_id: r.activity_id,
      classification: { activity_type: r.mapping.activity_type, mapping_class: r.mapping.mapping_class, rule_id: r.mapping.rule_id, rule_status: r.mapping.rule_status, notes: r.mapping.notes },
      reference: sel.status === "UNAVAILABLE" ? { status: "UNAVAILABLE", reason_code: sel.reason_code } : { source: sel.source, code: sel.code, basis: sel.basis, ambiguity: sel.ambiguity, fallback: sel.fallback, range: sel.range },
      quantity: { concrete_volume_m3: f("concrete_volume_m3"), formwork_area_m2: null, reinforcement_mass_kg: null, unavailable_note: "formwork area and reinforcement mass are not extracted from the IFC" },
      resources: r.effort && r.effort.ok ? { labour_hours: r.effort.labour_hours_total, machinery_hours: r.effort.machinery_hours_total, labour_by_trade: r.effort.labour_hours_by_trade, machinery_by_item: r.effort.machinery_hours_by_item, categories: f("resource_categories"), material_lines: f("material_line_count") } : { status: "UNAVAILABLE", reason_code: r.effort && r.effort.reason },
      duration: dur ? { status: dur.status, working_days: dur.working_days, rounded_up: dur.working_days_rounded_up, binding_constraint: dur.binding_constraint, equipment_evaluated: dur.equipment_constraint_evaluated, calendar_finish: dur.calendar_finish, reason_code: dur.reason_code || null, kind: dur.kind } : null,
      cost: cost ? cost.bases.map(function (b) { return { basis: b.basis, status: b.status, amount_eur: b.amount_eur === undefined ? null : b.amount_eur, label: b.label || null, price_date: b.price_date || null }; }) : null,
      provenance: { effort_reference: r.effort && r.effort.reference || null, features: r.features.length },
      eligibility: { indicator: "REFERENCE_SCENARIO_ONLY", prediction: false, observed: false, confidence: "not applicable: no observed validation exists", permission_status: (r.features.find(function (x) { return x.permission_status !== "NOT_APPLICABLE"; }) || {}).permission_status || "NOT_APPLICABLE" } };
  });
  return { schema: "pmi-cfi-view-1", disclosures: DISCLOSURES, adjustable_assumptions: ADJUSTABLE, rows: rows, schedule: result.schedule_scenario, summary: result.summary, compatibility: { evidence_statement: compat.EVIDENCE }, trained_model_prediction: null };
}
module.exports = { build: build, DISCLOSURES: DISCLOSURES, ADJUSTABLE: ADJUSTABLE };
