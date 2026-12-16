/*
 * The four D01 §7 status dimensions, named as in SEQ R05 §14:
 *   evidence_maturity            SEQ promotion_state; the registry does not assess maturity.
 *   computational_qualification  registry qualification record (independently verified).
 *   operational_availability     registry accepted_revision status and expiry, backend UTC.
 *   display_and_release_permission  clearance by the evidence owner, granted only by verify() ok.
 * The four are independent. None implies another.
 *
 * Execution (did a run complete?) is not a D01 dimension. It is reported separately as
 * implementer_execution and never placed inside status_dimensions.
 *
 * An implementer-reported entry is never qualified and never displayable.
 */
"use strict";

const { isVerifyOutput } = require("./registry.js");

function implementerReported(entry) {
  return {
    entry_id: entry.entry_id,
    implementer_execution: "implementer-reported success (not reproduced)",
    status_dimensions: {
      evidence_maturity: "implementer-reported (not reproduced); not evidence",
      computational_qualification: "NOT independently qualified",
      operational_availability: "NOT available (no accepted revision)",
      display_and_release_permission: "NOT authorized",
    },
  };
}

function registryVerified(verifyResult) {
  // D-1: only an object issued by verify() can report authorization. A hand-made {ok: true} cannot.
  if (!isVerifyOutput(verifyResult)) {
    return {
      implementer_execution: "unknown to the registry",
      status_dimensions: {
        evidence_maturity: "not assessed by the registry (SEQ promotion_state governs)",
        computational_qualification: "NOT established by the registry",
        operational_availability: "NOT established by the registry",
        display_and_release_permission: "NOT authorized (not verify() output)",
      },
      record_ids: [],
    };
  }
  if (verifyResult.ok === true) {
    return {
      implementer_execution: "see qualification record",
      status_dimensions: {
        evidence_maturity: "not assessed by the registry (SEQ promotion_state governs)",
        computational_qualification: "independently verified (registry record)",
        operational_availability: "active at this moment (verify ok, backend UTC)",
        display_and_release_permission: "authorized at this moment only (verify ok)",
      },
      record_ids: verifyResult.record_ids,
    };
  }
  const reason = verifyResult.reason_code;
  return {
    implementer_execution: "unknown to the registry",
    status_dimensions: {
      evidence_maturity: "not assessed by the registry (SEQ promotion_state governs)",
      computational_qualification: "NOT established by the registry (" + reason + ")",
      operational_availability: "NOT established by the registry (" + reason + ")",
      display_and_release_permission: "NOT authorized (" + reason + ")",
    },
    record_ids: [],
  };
}

module.exports = { implementerReported, registryVerified };
