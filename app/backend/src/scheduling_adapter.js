"use strict";
// Scheduling adapter (R01.1.1 integration, Claude 11). DISABLED BY DEFAULT.
// - No solver, CPM or CP-SAT is executed by this module. Nothing here calls pmi_orchestration.
// - The Information Intelligence binding is built from the stored comparison record (never from the request).
// - Scheduling, cost, carbon and recovery shapes are not agreed (INTERFACE_CONTRACT §5), so they report UNAVAILABLE.
// - A result is offered only when the comparison is CURRENT (contract §3, D4).

const ENABLED = process.env.PMI_SCHEDULING_ENABLED === "1";

// Binding for the R01.1.1 input (BINDING_FIELDS in ii_mapping.py). Taken from the stored comparison record.
function bindingFromRecord(projectId, record) {
  if (!record || !record.baseline || !record.revised) return null;
  return {
    project_id: projectId,
    baseline_revision_id: record.baseline.revision_id,
    revised_revision_id: record.revised.revision_id,
    baseline_file_sha256: record.baseline.file_sha256,
    revised_file_sha256: record.revised.file_sha256,
  };
}

// Status for a saved comparison. currency is the output of ifcStore.comparisonCurrency.
function schedulingStatus(projectId, record, currency) {
  const base = { schedule_effect: "NONE_APPLIED", execution_authorization: "NONE" };
  if (!ENABLED) {
    return Object.assign(base, { status: "DISABLED", reason: "scheduling integration is off by default (PMI_SCHEDULING_ENABLED is not 1)" });
  }
  if (!currency || currency.state !== "CURRENT") {
    return Object.assign(base, { status: "STALE_REFUSED", reason: "comparison is not CURRENT; no scheduling result is offered", current: currency || null });
  }
  return Object.assign(base, {
    status: "UNAVAILABLE",
    reason: "scheduling request and response contracts are not agreed (INTERFACE_CONTRACT section 5); no computation is run",
    binding: bindingFromRecord(projectId, record),
    binding_status: "CALLER_ASSERTED_FROM_STORED_RECORD",
  });
}

module.exports = { ENABLED, bindingFromRecord, schedulingStatus };
