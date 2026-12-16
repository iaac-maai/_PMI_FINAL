/*
 * Public facade of the out-of-band registry. Display code loads only this file.
 * It deliberately does NOT export verifyRecords (the internal binding logic in core.js),
 * so display code cannot reach binding logic on synthetic data (S-1b).
 */
"use strict";

const core = require("./core.js");

module.exports = {
  CODES: core.CODES,
  RECORD_TYPES: core.RECORD_TYPES,
  MODE2: core.MODE2,
  canonicalSha256: core.canonicalSha256,
  loadRegistry: core.loadRegistry,
  syntheticRecordIds: core.syntheticRecordIds,
  verify: core.verify,
  isVerifyOutput: core.isVerifyOutput,
};
