"use strict";
// Unit handling. No conversion beyond exact, documented equivalences; damaged or unknown unit text is UNRESOLVED, never guessed.
const EXACT = { "m3": "m3", "m^3": "m3", "m³": "m3", "m2": "m2", "m^2": "m2", "m²": "m2", "kg": "kg", "h": "h", "m": "m", "u": "u", "cu": "u", "t": "t" };
function normalise(raw) {
  const s = String(raw === undefined || raw === null ? "" : raw).trim().toLowerCase();
  if (s === "") return { unit: null, status: "MISSING", raw: raw };
  if (Object.prototype.hasOwnProperty.call(EXACT, s)) return { unit: EXACT[s], status: "OK", raw: raw };
  return { unit: null, status: "UNRESOLVED", raw: raw };   // includes text with replacement characters such as "m�"
}
function compatible(quantityUnit, referenceUnit) {
  const a = normalise(quantityUnit), b = normalise(referenceUnit);
  if (!a.unit || !b.unit) return { ok: false, reason: "UNIT_" + (!a.unit ? "QUANTITY_" + a.status : "REFERENCE_" + b.status) };
  if (a.unit !== b.unit) return { ok: false, reason: "UNIT_MISMATCH", detail: a.unit + " vs " + b.unit };
  return { ok: true, unit: a.unit };
}
module.exports = { normalise: normalise, compatible: compatible };
