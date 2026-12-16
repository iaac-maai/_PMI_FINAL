"use strict";
// Predictive Intelligence, mode A: the active project. Shows what the stored comparison and its programme contain, what a research model would
// need, and why no model result is given. It calculates no prediction and loads no model. Read-only.
// RC15: each trained model is assessed against the project feature by feature (contract, source in the IFC, status, range) and the verdict is
// derived from those rows: a model is eligible only when every input has a defined IFC source and lies in its range. No value is invented and
// nothing here is read by the schedule, cost, findings or recovery.
const fileAuthorization = require("./file_authorization.js"), features2 = require("./predictive_features.js");
const synthetic = require("./synthetic_demo.js");
const { concreteQuantities } = require("./concrete_quantities.js");

// Input names of Historical Duration V1 in their fixed order, with the limits of display rule R2-OOD-1 that are already in the approved gate.
// No fitted value is held here. `ifc` names the nearest observed fact; it is shown beside the input and is never used as its value.
const DURATION_V1 = [
  { name: "AreaSite", quantity: "area" }, { name: "BuiltArea", quantity: "area", min: 3450, max: 127535 }, { name: "TowerNum", quantity: "count", min: 1, max: 5 },
  { name: "TowerHgt", quantity: "length" }, { name: "TowerFlr", quantity: "count", min: 11, max: 33, ifc: "levels_with_concrete" }, { name: "BasementNum", quantity: "count" },
  { name: "AreaBase", quantity: "area" }, { name: "UnitNum", quantity: "count", min: 11, max: 555 }, { name: "AreaUnit", quantity: "area" },
];

// floors: { baseline: [names] | null, revised: [names] | null }, from the sealed activity registers of the same comparison.
function observed(record, floors) {
  const q = concreteQuantities(record), classes = {};
  const count = { baseline: 0, revised: 0 };
  record.result.rows.forEach(function (r) {
    const c = classes[r.ifc_class] || (classes[r.ifc_class] = { ifc_class: r.ifc_class, baseline: 0, revised: 0 });
    if (r.original_values) { c.baseline++; count.baseline++; }
    if (r.revised_values) { c.revised++; count.revised++; }
  });
  const n = function (s) { return floors && Array.isArray(floors[s]) && floors[s].length ? floors[s].length : null; };
  return [
    { id: "elements", label: "Elements compared", unit: "count", baseline: count.baseline, revised: count.revised, source: "stored IFC comparison" },
    { id: "concrete_volume", label: "Concrete volume", unit: "m3", baseline: q.totals.baseline_m3, revised: q.totals.revised_m3, status: q.status, source: "authored IFC NetVolume" },
    { id: "levels_with_concrete", label: "Levels with concrete activities, foundations included", unit: "count", baseline: n("baseline"), revised: n("revised"), source: "activity registers of this comparison" },
  ].concat(Object.values(classes).sort(function (a, b) { return a.ifc_class < b.ifc_class ? -1 : 1; }).map(function (c) {
    return { id: "class:" + c.ifc_class, label: c.ifc_class, unit: "count", baseline: c.baseline, revised: c.revised, source: "stored IFC comparison" };
  }));
}

function durationV1(features) {
  const inputs = DURATION_V1.map(function (d) {
    const seen = d.ifc ? features.find(function (f) { return f.id === d.ifc; }) : null;
    const v = seen && Number.isFinite(seen.revised) ? seen.revised : null;
    const range = d.min === undefined ? null : { min: d.min, max: d.max };
    return { name: d.name, quantity: d.quantity, unit: d.quantity === "count" ? "count" : "UNVERIFIED", accepted_range: range, value: null, status: "INPUT_NOT_AVAILABLE",
      source: seen ? "Nearest IFC fact: " + seen.label.toLowerCase() + (v === null ? "" : " = " + v) + ". Not the model input: the definition is not agreed." : "No IFC property is defined for this input" + (d.quantity === "count" ? "." : "; its unit is also unverified."),
      related_ifc_fact: seen ? { id: seen.id, revised: v, outside_range: v === null || !range ? null : v < range.min || v > range.max } : null };
  });
  const outside = inputs.filter(function (i) { return i.related_ifc_fact && i.related_ifc_fact.outside_range; }).map(function (i) { return i.name; });
  return { model_id: "historical-duration-v1", status: "REFUSED", eligible: false, value: null, inputs: inputs, research_inference: researchState("./research_duration.js"),
    interpretation: "Whole-project research regression (ProjDura, unit unverified). Not an activity duration and not a forecast.",
    reasons: [{ code: "MODEL_INPUTS_NOT_DEFINED_FOR_IFC", detail: "No agreed definition links the nine model inputs to IFC data." }]
      .concat(outside.map(function (name) { return { code: "LIKELY_OUTSIDE_MODEL_RANGE", input: name, detail: "The nearest IFC fact is outside the range the model accepts." }; }))
      .concat([{ code: "TARGET_UNIT_UNVERIFIED", detail: "The unit of the model result is not verified." }]) };
}

const researchState = function (mod, id) {
  try { const st = require(mod).status(); return st && st.inference === "RESEARCH_ONLY_AVAILABLE" ? "RESEARCH_ONLY_AVAILABLE" : "UNAVAILABLE"; } catch (e) { return "UNAVAILABLE"; }
};
const REPRESENTED = { IfcBeam: "beam", IfcColumn: "column", IfcSlab: "slab", IfcWall: "wall" };
// SYN-03 contract: seven ordered inputs per node, a fixed 64-node graph with 112 edges, target element volume in m3, synthetic masked-geometry origin.
function syn03(features) {
  const get = function (id) { return features.find(function (f) { return f.id === id; }); };
  const total = (get("elements") || {}).revised || 0;
  const cls = features.filter(function (f) { return f.id.indexOf("class:") === 0; });
  const covered = cls.filter(function (f) { return REPRESENTED[f.id.slice(6)]; }).reduce(function (a, f) { return a + (f.revised || 0); }, 0);
  const vol = get("concrete_volume");
  const rows = [
    { name: "span_m", status: "NOT_EXTRACTED", source: "Per-element span is not extracted from the IFC; only the volume is read." },
    { name: "depth_m", status: "NOT_EXTRACTED", source: "Per-element depth is not extracted from the IFC." },
    { name: "design_indicator", status: "NO_IFC_COUNTERPART", source: "A variable of the synthetic generator. No IFC property corresponds to it, so it cannot be filled." },
    { name: "class (beam, column, slab, wall)", status: covered === total && total > 0 ? "AVAILABLE" : "PARTIAL", source: "IfcBeam, IfcColumn, IfcSlab and IfcWall map to it: " + covered + " of " + total + " revised elements. Other classes have no category." },
    { name: "graph (64 nodes, 112 edges)", status: "INCOMPATIBLE", source: "The trained GraphSAGE accepts one fixed 64-node graph. This project has " + total + " elements and a different relationship structure." },
    { name: "target: element volume (m3)", status: "ALREADY_AUTHORED", source: "The IFC already carries the authored volume" + (vol && Number.isFinite(vol.revised) ? " (" + Math.round(vol.revised * 100) / 100 + " m3 in the revision)" : "") + ". A synthetic-trained estimate could not improve or validate it." },
  ];
  const reasons = [{ code: "SYN03_FEATURE_GAP", detail: "Two of the seven inputs per element (span, depth) are not extracted and one (design indicator) has no IFC counterpart." },
    { code: "SYN03_GRAPH_CONTRACT", detail: "The trained graph model accepts one fixed 64-node graph, not a project graph." },
    { code: "SYNTHETIC_EXAMPLES_ONLY", detail: "The model is trained on synthetic masked geometry; it was never validated on real construction elements." }];
  return { model_id: "syn-03", status: "REFUSED", value: null, eligible: false, inputs: rows, reasons: reasons, research_inference: researchState("./research_syn03.js"),
    interpretation: "Would estimate an element volume in m3. Research only, never used by the project." };
}
function applicability(durationModel, record) {
  const held = [record.baseline && record.baseline.file_sha256, record.revised && record.revised.file_sha256].some(function (h) { return h && fileAuthorization.released(h); });
  if (held) durationModel.reasons.unshift({ code: "WITHHELD_FOR_PROJECT", detail: "Historical Duration V1 is withheld for the MALAGA files." });
  return durationModel;
}
// Predictive V2: what the IFC-derived activity features are, which capabilities the existing data supports, and the validated result for the one trained candidate.
function v2(ex) {
  const val = features2.validation(), ref = val.available ? val.record.historical_reference : null;
  const domain = ex && ex.available && ref ? { project_planned_working_days: ex.ranges.planned_working_days, recorded_planned_days_p10_median_p90: [ref.planned_days_quantiles["10"], ref.planned_days_quantiles["50"], ref.planned_days_quantiles["90"]],
    outside: ex.ranges.planned_working_days.max < ref.planned_days_quantiles["10"] } : null;
  return { schema: "pmi-predictive-v2/1", feature_spec: features2.FEATURE_SPEC, extracted: ex ? Object.assign({}, ex, { rows: undefined }) : { available: false, reason_code: "PROGRAMME_NOT_GENERATED" }, capabilities: features2.capabilities(val),
    historical_reference: ref ? { kind: "HISTORICAL_REFERENCE", note: "Descriptive statistics of recorded activities in other projects. Not a prediction for this project.", source: val.record.training.source, values: ref } : null,
    candidate_validation: val.available ? { status: val.record.status, decision: val.record.decision, scheme: val.record.validation.scheme, best: val.record.validation.best_all_features, auc_ci: val.record.validation.auc_cluster_bootstrap_95ci, limitations: val.record.limitations } : null,
    domain_check: domain, predictions: [], prediction_note: "No project-specific model prediction is shown: no trained candidate beats its baseline on unseen projects." };
}
function compose(record, floors, base, extracted) {
  const features = observed(record, floors);
  return {
    schema: "pmi-predictive-workspace/1", mode: "ACTIVE_PROJECT", kind: "RULE_BASED", prediction: null,
    binding: { project_id: record.project_id, comparison_id: record.assessment_id, computed_utc: record.computed_utc || null,
      baseline: { revision_id: record.baseline.revision_id, file_sha256: record.baseline.file_sha256 }, revised: { revision_id: record.revised.revision_id, file_sha256: record.revised.file_sha256 } },
    sources: { findings: base + "/information-intelligence", graph: base + "/graph" },
    ifc_features: features,
    models: [applicability(durationV1(features), record), syn03(features)],
    v2: v2(extracted),
    synthetic_demo: synthetic.build(extracted && extracted.available ? extracted.rows : null),
    decision_support: { feeds_schedule: false, feeds_activity_durations: false, feeds_cost: false, feeds_critical_path: false, feeds_findings: false, feeds_recovery: false,
      note: "Schedule, cost, critical path, findings and recovery come from deterministic calculation and rules. No trained-model output reaches them." },
    use: "Display only. Not used by the programme, costs, findings or recovery ranking.",
  };
}
function scenario(extracted, opts) { return synthetic.build(extracted && extracted.available ? extracted.rows : null, opts); }
module.exports = { compose, scenario, DURATION_V1 };
