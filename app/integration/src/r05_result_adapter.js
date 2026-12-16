/*
 * R05 result adapter (Claude 11).
 *
 * Admitted schema identity (R06 successor, reviewed by Claude 3, 12 December 2026):
 *   schemas/result_bundle.schema.json (original location not published)
 *   7911 bytes, SHA-256 a9a5b6229c2287acc4a99a7cbd11a6b8b563310c5c6d88b799a30923fd0a3c82
 *   Predecessor R05 schema 3a0df7dd…128f stays frozen and is not the admitted identity.
 *   Review record: 41_PREDICTIVE_DECISION_FEASIBILITY_20261211\PMI_P1_R06_SCHEMA_COUPLING_INDEPENDENT_REVIEW_CLAUDE3_20261212.md
 *
 * The status/accepted coupling defect of R05 is addressed in R06 per Claude 3's independent review.
 * This adapter does not establish that coupling. It reports the schema's status on every output.
 *
 * Binding: this adapter does not bind to an exact result identity. That binding is the display-check's job.
 * Scope: a structural read of the result for display. It does NOT run a full JSON Schema validator, and it does
 * NOT establish qualification. Runtime evidence stays implementer-reported until independent qualification.
 *
 * Rules:
 *   - A missing value is shown as NOT ASSESSED, never zero.
 *   - Quantities are shown only when the result carries them and correspondence is accepted.
 *   - Construction measurements are never shown with a value (the schema requires null).
 */
"use strict";

const SCHEMA_ID = "pmi-p1-result/1";
const SCHEMA_SHA256 = "a9a5b6229c2287acc4a99a7cbd11a6b8b563310c5c6d88b799a30923fd0a3c82";
const SCHEMA_DEFECT = "R05 status/accepted coupling defect addressed in R06 (a9a5b622…3c82) per Claude 3's independent review. Not established by this adapter.";

const REQUIRED_TOP = [
  "schema", "project", "requested_by", "visibility", "inputs", "lineage",
  "correspondence", "elements", "quantities", "construction_measurements", "limits",
];
const CORRESPONDENCE_STATUS = [
  "IDENTICAL_FILES", "AUTOMATIC", "CONFIRMED", "MAPPED",
  "CONFIRMATION_REQUIRED", "MAPPING_REQUIRED", "REFUSED",
];
const CHANGE_STATUS = ["added", "removed", "modified", "unchanged", "undetermined"];

function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }

function adaptR05Result(result) {
  const problems = [];
  if (isObj(result) && isObj(result.correspondence) && result.correspondence.accepted !== true) {
    // Fail closed: an unaccepted correspondence shows no element or quantity data, even when elements are present.
    return { state: "NOT ASSESSED", reasons: ["correspondence not accepted"], schema_defect: SCHEMA_DEFECT, view: null };
  }
  if (!isObj(result)) {
    return { state: "NOT ASSESSED", reasons: ["result is not an object"], schema_defect: SCHEMA_DEFECT, view: null };
  }
  REQUIRED_TOP.forEach(function (k) {
    if (!(k in result)) problems.push("missing " + k);
  });
  if (result.schema !== SCHEMA_ID) problems.push("schema constant is not " + SCHEMA_ID);
  if (!isObj(result.visibility) || result.visibility.enforced !== false) {
    problems.push("visibility.enforced must be false (no access control is claimed)");
  }
  if (problems.length) {
    return { state: "NOT ASSESSED", reasons: problems, schema_defect: SCHEMA_DEFECT, view: null };
  }

  const corr = isObj(result.correspondence) ? result.correspondence : {};
  const corrStatus = CORRESPONDENCE_STATUS.includes(corr.status) ? corr.status : "UNKNOWN";
  const accepted = corr.accepted === true;

  // Elements: shown only as far as the result states them. Anything not stated stays "undetermined".
  const elements = (Array.isArray(result.elements) ? result.elements : []).filter(isObj).map(function (e) {
    const cs = CHANGE_STATUS.includes(e.change_status) ? e.change_status : "undetermined";
    return {
      change_status: cs,
      matched: e.matched === true,
      changes: Array.isArray(e.changes) ? e.changes : [],
      not_compared: Array.isArray(e.not_compared) ? e.not_compared : [],
      unresolved_count: Array.isArray(e.unresolved) ? e.unresolved.length : 0,
    };
  });

  // Quantities: only when present and correspondence accepted. Otherwise NOT ASSESSED, never zero.
  let quantities;
  if (accepted && isObj(result.quantities) && isObj(result.quantities.totals)) {
    quantities = { state: "STATED_BY_RESULT", totals: result.quantities.totals };
  } else {
    quantities = { state: "NOT ASSESSED", reason: accepted ? "no quantities in result" : "correspondence not accepted" };
  }

  // Construction measurements: the schema requires value null. Show the state, never a number.
  const measurements = (Array.isArray(result.construction_measurements) ? result.construction_measurements : []).filter(isObj).map(function (m) {
    return { name: m.name, state: "NOT ASSESSED", reason: m.reason || null };
  });

  return {
    state: "OK",
    reasons: [],
    schema_defect: SCHEMA_DEFECT,
    view: {
      schema_sha256: SCHEMA_SHA256,
      correspondence: { status: corrStatus, accepted: accepted },
      elements: elements,
      quantities: quantities,
      construction_measurements: measurements,
      limits: Array.isArray(result.limits) ? result.limits : [],
      // Claude 3 final verdict, 2026-12-12: PASS for the controlled synthetic invented-project scope only. Not real-project
      // eligibility. C6 bounded (bundled DLL unused by the qualified path). Not universal IFC support. Not display clearance.
      qualification: "P1 R05: independent PASS, controlled synthetic invented-project scope only; not real-project eligibility",
      binding: "This adapter does not bind to the exact result identity. Result binding is the display-check's job.",
    },
  };
}

module.exports = { adaptR05Result, SCHEMA_ID, SCHEMA_SHA256, SCHEMA_DEFECT };
