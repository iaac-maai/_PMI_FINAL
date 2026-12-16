"use strict";
// Interface tests only: gives the TESTONLY response the identities of a test comparison. Values and dates are not changed.
const fs = require("node:fs");
const path = require("node:path");
const read = function (n) { return JSON.parse(fs.readFileSync(path.join(__dirname, n), "utf8")); };
module.exports = function rebind(id) {
  const response = read("testonly_response.json"), selection = read("testonly_select_MS-REC-A.json");
  const from = { project_id: id.project_id, baseline_revision_id: id.baseline, revised_revision_id: id.revised };
  response.project_id = id.project_id;
  response.assessment_id = id.assessment_id;
  response.baseline_revision_id = id.baseline;
  response.revised_revision_id = id.revised;
  response.information_intelligence.identities.ii_revision_fingerprint = id.ii_fingerprint;
  response.recovery.alternatives.forEach(function (a) { a.derived_from = Object.assign({}, from); });
  selection.proposed_updated_programme.derived_from = Object.assign({}, from);
  return { response: response, selection: selection };
};
