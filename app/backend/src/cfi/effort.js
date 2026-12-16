"use strict";
// Resource-effort engine. Reference effort per item unit x applicable quantity = total effort in hours. This is effort, never duration.
const units = require("./units");
function sumValues(o) { return Object.keys(o || {}).reduce(function (a, k) { return a + o[k]; }, 0); }
function selectReference(candidates, selection) {
  // candidates: reference records (already unit-checked). selection: {mode:"code", code} | "low" | "median" | "high" (by total labour effort).
  if (!candidates.length) return { ok: false, reason: "NO_REFERENCE" };
  if (candidates.length === 1) return { ok: true, reference: candidates[0], basis: "single candidate", ambiguity: false };
  const sel = selection || "median";
  if (sel && sel.code) { const f = candidates.find(function (c) { return c.code === sel.code; }); return f ? { ok: true, reference: f, basis: "declared selection " + sel.code, ambiguity: true } : { ok: false, reason: "SELECTED_CODE_NOT_A_CANDIDATE" }; }
  const sorted = candidates.slice().sort(function (a, b) { return sumValues(a.labour_h_per_unit) - sumValues(b.labour_h_per_unit) || String(a.code).localeCompare(String(b.code)); });
  const pick = sel === "low" ? sorted[0] : sel === "high" ? sorted[sorted.length - 1] : sorted[Math.floor((sorted.length - 1) / 2)];
  return { ok: true, reference: pick, basis: sel + " of " + candidates.length + " candidates by total labour effort (declared statistic, not a best estimate)", ambiguity: true, range: { low_h_per_unit: sumValues(sorted[0].labour_h_per_unit), high_h_per_unit: sumValues(sorted[sorted.length - 1].labour_h_per_unit) } };
}
function computeEffort(quantity, quantityUnit, reference) {
  if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, reason: "QUANTITY_OUT_OF_DOMAIN", detail: "quantity must be a finite number greater than zero" };
  const c = units.compatible(quantityUnit, reference.unit); if (!c.ok) return { ok: false, reason: c.reason, detail: c.detail || null };
  const labour = {}, mach = {};
  Object.keys(reference.labour_h_per_unit || {}).forEach(function (k) { labour[k] = reference.labour_h_per_unit[k] * quantity; });
  const machSrc = reference.machinery_h_per_unit || reference.equipment_h_per_unit || {};
  Object.keys(machSrc).forEach(function (k) { mach[k] = machSrc[k] * quantity; });
  const lt = sumValues(labour), mt = sumValues(mach);
  return { ok: true, quantity: quantity, unit: c.unit, labour_hours_by_trade: labour, labour_hours_total: lt, machinery_hours_by_item: mach, machinery_hours_total: mt,
    labour_h_per_unit_total: sumValues(reference.labour_h_per_unit), machinery_h_per_unit_total: sumValues(machSrc),
    materials_requirement_lines: (reference.materials || []).length, kind: "reference_effort", note: "effort in hours; not an elapsed duration; not observed productivity",
    reference: { source: reference.source, code: reference.code, reference_id: reference.reference_id || reference.code, value_kind: reference.value_kind || "reference", price_date: reference.price_date || null, source_sha256: reference.source_sha256 || null } };
}
module.exports = { computeEffort: computeEffort, selectReference: selectReference, sumValues: sumValues };
