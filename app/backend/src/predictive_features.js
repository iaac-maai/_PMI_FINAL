"use strict";
// Predictive V2, feature engineering: turns the stored concrete programme of a comparison (IFC-derived activity register and deterministic CPM
// programme) into the activity-level features a predictive model would receive. Read-only. Nothing is fabricated: a feature that the IFC does not
// provide is reported as unavailable, never filled. The validation record of the one trained candidate is read from a pinned file.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const VALIDATION_SHA256 = "0bdf31db01d2ef025261370e5769e3400440084302ae46c65f8b4dd32c2b7f1d";
const DIR = function () { return process.env.PMI_PREDICTIVE_V2_DIR || path.join(__dirname, "..", "..", "..", "..", "predictive_v2"); };

// kind: observed (read from the IFC or the stored register), derived (computed from observed values), declared (a hypothetical assumption), unavailable.
const FEATURE_SPEC = [
  { id: "ifc_entity", label: "IFC element class", unit: "category", kind: "observed", source: "IFC entity of each element", method: "stored comparison and activity register", missing: "element excluded and listed", valid: "IfcBeam, IfcColumn, IfcSlab, IfcWall, IfcFooting, IfcStairFlight" },
  { id: "global_ids", label: "Elements per activity", unit: "count", kind: "observed", source: "GlobalIds linked to the activity", method: "activity register", missing: "activity not generated", valid: "integer, 1 or more" },
  { id: "storey", label: "Storey", unit: "label", kind: "observed", source: "IFC storey of the elements", method: "activity register floor", missing: "label unavailable", valid: "text" },
  { id: "material", label: "Concrete grade", unit: "label", kind: "observed", source: "IFC material", method: "activity register", missing: "element excluded and listed (for example the five C40/50 columns without a rate)", valid: "text" },
  { id: "concrete_volume_m3", label: "Concrete volume", unit: "m3", kind: "observed", source: "authored NetVolume, or geometry where the file has none", method: "quantity resolver", missing: "element excluded and listed", valid: "greater than 0" },
  { id: "planned_working_days", label: "Planned duration", unit: "working days", kind: "derived", source: "deterministic CPM from declared rates and a declared crew", method: "duration minutes divided by the working minutes per day", missing: "activity not scheduled", valid: "greater than 0", note: "A calculation, not an observation and not a prediction." },
  { id: "predecessor_count", label: "Predecessors", unit: "count", kind: "derived", source: "edges of the stored programme", method: "count of incoming edges", missing: "0", valid: "integer, 0 or more" },
  { id: "crew", label: "Crew and equipment", unit: "declared", kind: "declared", source: "declared hypothetical crew", method: "stored in the register", missing: "not available", valid: "declared only", note: "Not an observed allocation." },
  { id: "element_dimensions", label: "Element span, depth, section", unit: "m", kind: "unavailable", source: "not extracted by the importer", method: "none", missing: "unavailable", valid: "none" },
  { id: "actual_progress", label: "Recorded progress or actual durations", unit: "-", kind: "unavailable", source: "no site observations exist for this project", method: "none", missing: "unavailable", valid: "none" },
];
const read = function (f) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
function extract(storeDir, projectId, assessmentId) {
  const d = path.join(storeDir, projectId, "scheduling", assessmentId, "concrete");
  const reg = read(path.join(d, "revised_concrete_activity_register.json")), prog = read(path.join(d, "revised_programme.json"));
  if (!Array.isArray(reg) || !prog || !Array.isArray(prog.activities)) return { available: false, reason_code: "PROGRAMME_NOT_GENERATED" };
  const dur = {}, preds = {};
  prog.activities.forEach(function (a) { dur[a.id] = a.duration_minutes; preds[a.id] = 0; });
  (prog.edges || []).forEach(function (e) { if (e.successor_id in preds) preds[e.successor_id]++; });
  const acts = reg.filter(function (r) { return Number.isFinite(dur[r.activity_id]) && r.working_hours_per_day > 0; }).map(function (r) {
    return { activity_id: r.activity_id, activity_name: "Pour " + String(r.element_category).replace("_", " ") + ", " + r.floor + ", " + r.material + " (part " + String(r.activity_id).split("-").pop().replace(/^P/, "") + ")", storey: r.floor, element_category: r.element_category, material: r.material, elements: (r.global_ids || []).length, concrete_volume_m3: r.concrete_volume_m3,
      planned_working_days: Math.round(dur[r.activity_id] / 60 / r.working_hours_per_day * 100) / 100, predecessor_count: preds[r.activity_id] };
  });
  const rng = function (k) { const v = acts.map(function (a) { return a[k]; }).filter(Number.isFinite).sort(function (a, b) { return a - b; }); return v.length ? { min: v[0], median: v[Math.floor(v.length / 2)], max: v[v.length - 1] } : null; };
  const by = {}; acts.forEach(function (a) { by[a.element_category] = (by[a.element_category] || 0) + 1; });
  return { available: true, activities: acts.length, by_category: by, rows: acts, ranges: { planned_working_days: rng("planned_working_days"), concrete_volume_m3: rng("concrete_volume_m3"), predecessor_count: rng("predecessor_count"), elements: rng("elements") }, sample: acts.slice(0, 5) };
}
function validation() {
  try {
    const b = fs.readFileSync(path.join(DIR(), "overrun_validation.json"));
    if (crypto.createHash("sha256").update(b).digest("hex") !== VALIDATION_SHA256) return { available: false, reason_code: "VALIDATION_RECORD_IDENTITY_MISMATCH" };
    return { available: true, record: JSON.parse(b.toString("utf8")) };
  } catch (e) { return { available: false, reason_code: "VALIDATION_RECORD_MISSING" }; }
}
// The five capabilities, judged from the data that exists. Nothing is trained on synthetic or hypothetical values.
function capabilities(v) {
  const r = v.available ? v.record : null, b = r && r.validation.best_all_features;
  return [
    { id: "activity_duration", label: "Activity duration prediction", status: "NOT_TRAINABLE", why: "No observed activity durations are linked to quantities, element dimensions or resources.", needs: "Recorded activity durations with the element quantities and crews that produced them (for example the Cambridge activity records joined to IFC or bills of quantities)." },
    { id: "productivity", label: "Construction productivity prediction", status: "NOT_TRAINABLE", why: "PMI's productivities are catalogue or declared hypothetical values; no observed output per crew exists.", needs: "Measured output per labour or equipment hour for identified activities." },
    { id: "cost", label: "Cost prediction", status: "NOT_TRAINABLE", why: "The cost shown is a deterministic calculation from declared rates. The rates are published unit prices, not recorded project costs.", needs: "Actual cost records per activity or work package." },
    { id: "schedule_risk", label: "Schedule risk prediction (activity runs longer than planned)", status: r ? "TRAINED_NO_SKILL" : "NOT_EVALUATED",
      why: r ? "Trained and validated on " + r.historical_reference.activities + " recorded activities of " + r.historical_reference.projects + " building projects with project-level splits. It does not beat the base rate (AUC " + b.auc_mean.toFixed(2) + ", Brier skill " + b.brier_skill.toFixed(3) + "), so no per-activity risk is shown." : "The validation record is not available.",
      needs: "Features that carry signal: dependency structure with float, resource constraints, progress observations, and activity-level records linked to quantities." },
    { id: "progress", label: "Construction progress prediction", status: "NOT_TRAINABLE", why: "Only planned schedules exist for this project; no progress observations.", needs: "Periodic progress records for the project and for comparable projects." },
  ];
}
module.exports = { extract, validation, capabilities, FEATURE_SPEC, VALIDATION_SHA256 };
