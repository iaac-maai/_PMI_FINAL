"use strict";
// Assessment flow for one saved comparison (R01.1.1, Claude 11). DISABLED unless PMI_SCHEDULING_ENABLED=1.
// - Programme inputs come only from the project's own store folder (<store>/<project>/scheduling_inputs.json), never from the request.
// - Absent inputs: UNAVAILABLE (PROGRAMME_INPUTS_NOT_ESTABLISHED). The GlobalId-to-activity mapping is not established, so none are created here.
// - Bridge RESULT is mapped with scheduling_response_map (no ranking, NOT_AVAILABLE for missing values, stale display state kept).
const fs = require("node:fs");
const path = require("node:path");
const scheduling = require("./scheduling_adapter.js");
const invoke = require("./scheduling_ii_invoke.js");
const map = require("./scheduling_response_map.js");

function loadInputs(storeDir, projectId) {
  const p = path.join(storeDir, projectId, "scheduling_inputs.json");
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return { __unreadable: true }; }
}

// Resolves to { httpStatus, body }. Never throws.
async function runAssessment(storeDir, projectId, record, currency, readCurrentIi, checkCurrency, onResult) {
  const base = { schedule_effect: "NONE_APPLIED", execution_authorization: "NONE" };
  if (!scheduling.ENABLED) {
    return Promise.resolve({ httpStatus: 200, body: Object.assign(base, { status: "DISABLED", reason: "scheduling integration is off by default" }) });
  }
  if (!currency || currency.state !== "CURRENT") {
    return Promise.resolve({ httpStatus: 409, body: Object.assign(base, { status: "STALE_REFUSED", reason: "comparison is not CURRENT; no scheduling result is offered", current: currency || null }) });
  }
  const binding = scheduling.bindingFromRecord(projectId, record);
  const inputs = loadInputs(storeDir, projectId);
  if (!inputs || inputs.__unreadable) {
    return Promise.resolve({ httpStatus: 200, body: Object.assign(base, {
      status: "UNAVAILABLE", reason_code: "PROGRAMME_INPUTS_NOT_ESTABLISHED",
      reason: "no established programme inputs for this project; GlobalId-to-activity mapping is not established",
      binding: binding, binding_status: "CALLER_ASSERTED_FROM_STORED_RECORD",
    }) });
  }
  // Programme inputs belong to one revision pair. Inputs prepared for another pair are refused, never reused.
  const side = function (p) { return p && typeof p === "object" ? p.revision_id : null; };
  if (side(inputs.baseline) !== record.baseline.revision_id || side(inputs.revised) !== record.revised.revision_id) {
    return { httpStatus: 409, body: Object.assign(base, { status: "REFUSED", reason_code: "PROGRAMME_INPUTS_REVISION_MISMATCH" }) };
  }
  // R01.1.1 cannot authenticate a production registry. Preserve the existing
  // explicitly hypothetical execution path while the production contract is held.
  if (process.env.PMI_RUNTIME_ENVIRONMENT !== "isolated-test" ||
      process.env.PMI_REFERENCE_ALLOW_SYNTHETIC_REGISTRY !== "1" || inputs.controlled_case_id) {
    return { httpStatus: 200, body: Object.assign(base, {
      status: "UNAVAILABLE", reason_code: "SCHEDULING_EXECUTION_NOT_ADMITTED",
    }) };
  }
  const request = Object.assign({}, inputs, {
    project_id: projectId,
    assessment_id: record.assessment_id,
  });
  // Only the stored application pair can supply II evidence.
  delete request.binding;
  delete request.information_intelligence;
  delete request.information_intelligence_binding;
  const reply = readCurrentIi ? await readCurrentIi() : null;
  const ii = reply && reply.body;
  const view = ii && ii.view;
  const revision = view && view.revision;
  let iiReason = null;
  if (!reply || reply.httpStatus !== 200 || !view || view.status !== "OK") {
    const reported = view && view.status;
    iiReason = reported === "STALE" ? "II_ASSESSMENT_STALE"
      : reported === "MISSING" ? "II_ASSESSMENT_MISSING"
      : (ii && (ii.reason_code || ii.reason)) || "II_ASSESSMENT_UNAVAILABLE";
  } else if (!binding || ii.project_id !== projectId || ii.assessment_id !== record.assessment_id ||
      !view.project || view.project.project_id !== projectId || !view.result ||
      !view.activity_associations || !revision || !/^[0-9a-f]{64}$/.test(revision.fingerprint || "") ||
      revision.baseline_sha256 !== binding.baseline_file_sha256 ||
      revision.revised_sha256 !== binding.revised_file_sha256) {
    iiReason = "II_PAIR_INCOMPATIBLE";
  }
  if (iiReason) {
    const conflict = ["II_ASSESSMENT_STALE", "II_PAIR_INCOMPATIBLE", "II_COMPARISON_INCOMPATIBLE", "II_COMPARISON_UNREADABLE"].includes(iiReason);
    return { httpStatus: conflict ? 409 : 200, body: Object.assign(base, {
      status: conflict ? "REFUSED" : "UNAVAILABLE", reason_code: iiReason,
    }) };
  }
  request.information_intelligence = view;
  request.information_intelligence_binding = binding;
  const current = checkCurrency ? checkCurrency() : currency;
  if (!current || current.state !== "CURRENT") {
    return { httpStatus: 409, body: Object.assign(base, { status: "STALE_REFUSED", current }) };
  }
  return invoke.invokeBridge("assess", request).then(function (r) {
    const latest = checkCurrency ? checkCurrency() : current;
    if (!latest || latest.state !== "CURRENT") {
      return { httpStatus: 409, body: Object.assign(base, { status: "STALE_REFUSED", current: latest }) };
    }
    if (r.kind !== "RESULT") {
      return { httpStatus: 200, body: Object.assign(base, { status: "UNAVAILABLE", reason_code: r.reason_code || r.kind, binding: binding, binding_status: "CALLER_ASSERTED_FROM_STORED_RECORD" }) };
    }
    if (r.value && r.value.status === "REFUSED") {
      return { httpStatus: 200, body: Object.assign(base, {
        status: "REFUSED", reason_code: r.value.refusal && r.value.refusal.code,
      }) };
    }
    if (onResult) {
      const kept = onResult(r.value, view);
      if (!kept.ok) return { httpStatus: 502, body: Object.assign(base, { status: "REFUSED", reason_code: kept.reason_code }) };
    }
    const mapped = map.applyStaleness(map.mapSchedulingResponse(r.value), latest);
    return { httpStatus: 200, body: Object.assign(base, { status: "RESULT", binding: binding, binding_status: "CALLER_ASSERTED_FROM_STORED_RECORD", result: mapped }) };
  });
}

module.exports = { runAssessment, loadInputs };
