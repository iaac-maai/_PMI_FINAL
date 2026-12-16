"use strict";
/*
 * R05 computational eligibility gate (Claude 11; lead decision 2, A4 = exact fixture pairs only).
 * Pure decision: it grants no execution and no display. Preserved, registered uploads that fail this gate stay withheld.
 * Eligible only when: the baseline and revised files are the exact independently accepted fixture identities, the revised
 * file declares the baseline as its parent, and the project and pairing are the authorized synthetic invented project.
 * Matching individual hashes alone does not authorize an arbitrary pair.
 */
const ACCEPTED_PAIR = Object.freeze({
  pair_id: "R05-FIXTURE-PAIR",
  baseline_sha256: "07e2ee3771b0525e2ce325fa41b63ad476240c4b49f7acbcf3eab9841aac9dca",
  revised_sha256: "1afb5a4f5d9145fc94c9b9cd1b090ba6c20a2f4eac1b95749e17111c13a05ff7",
  ifc_project_global_id: "0STO4akPrJMfr9CvOv6O2I",
  scope: "controlled_synthetic_invented_project",
});

// baselineRev and revisedRev are stored revision records (ifc_store). Returns { eligible, reason_code, pair_id }.
function evaluatePair(baselineRev, revisedRev, projectId) {
  const withheld = function (reason) { return { eligible: false, reason_code: reason, pair_id: null, computation: "WITHHELD" }; };
  if (!baselineRev || !revisedRev) return withheld("PAIR_INCOMPLETE");
  if (baselineRev.role !== "baseline" || revisedRev.role !== "revised") return withheld("PAIR_ROLE_MISMATCH");
  if (baselineRev.file_sha256 !== ACCEPTED_PAIR.baseline_sha256) return withheld("BASELINE_NOT_ACCEPTED_FIXTURE");
  if (revisedRev.file_sha256 !== ACCEPTED_PAIR.revised_sha256) return withheld("REVISED_NOT_ACCEPTED_FIXTURE");
  if (revisedRev.parent_file_sha256 !== ACCEPTED_PAIR.baseline_sha256) return withheld("PAIR_NOT_AUTHORIZED_PARENT");
  if (baselineRev.ifc_project_global_id !== ACCEPTED_PAIR.ifc_project_global_id || revisedRev.ifc_project_global_id !== ACCEPTED_PAIR.ifc_project_global_id) return withheld("PROJECT_NOT_AUTHORIZED");
  if (projectId !== "FIX-PRJ-1" && projectId !== "R05-INVENTED") return withheld("PROJECT_NOT_AUTHORIZED");
  return { eligible: true, reason_code: null, pair_id: ACCEPTED_PAIR.pair_id, scope: ACCEPTED_PAIR.scope, computation: "WITHHELD" };
}

module.exports = { evaluatePair, ACCEPTED_PAIR };
