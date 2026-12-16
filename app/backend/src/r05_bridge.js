"use strict";
/*
 * R05 bridge PREPARATION (Claude 11). Fail-closed; execution disabled by default; not wired into server.js.
 * - Computational eligibility: src/r05_eligibility.js (A4: exact accepted fixture pair only).
 * - Execution: requires an explicit config.execution === "enabled" AND an eligible pair. In this build the engine
 *   invocation is NOT implemented, so an enabled, eligible request is still withheld and no engine is called.
 * - Display: A1 accepted statuses and correspondence.accepted === true, AND A3 display binding accepted (false by default).
 * No output of this module is a qualification, a display clearance, or a computed result.
 */
const path = require("node:path");
const E = require(path.join(__dirname, "r05_eligibility.js"));

// A1 (Claude 3): exact engine ACCEPTED_STATUSES. The engine constant is NOT yet confirmed by Claude 12; treat as pending.
const ACCEPTED_STATUSES_PENDING_ENGINE_CONFIRMATION = Object.freeze(["IDENTICAL_FILES", "AUTOMATIC", "CONFIRMED", "MAPPED"]);

// Decides whether a run may proceed. Never invokes an engine itself.
function decide(input) {
  const withheld = function (reason) { return { execute: false, status: "WITHHELD", reason_code: reason, computation: "NOT_EXECUTED" }; };
  const gate = E.evaluatePair(input.baselineRev, input.revisedRev, input.projectId);
  if (!gate.eligible) return withheld(gate.reason_code);
  if (!input.config || input.config.execution !== "enabled") return withheld("EXECUTION_DISABLED");
  // Enabled and eligible, but the engine invocation is not implemented in this build.
  return withheld("ENGINE_BRIDGE_NOT_IMPLEMENTED");
}

// Result display (A1 + A3). Returns the result view only when every condition holds; otherwise null.
function displayableResult(result, bindingAccepted) {
  if (bindingAccepted !== true) return null; // A3: no display until the display binding is accepted
  if (!result || !result.correspondence || result.correspondence.accepted !== true) return null;
  if (!ACCEPTED_STATUSES_PENDING_ENGINE_CONFIRMATION.includes(result.correspondence.status)) return null;
  return { status: result.correspondence.status, result_sha256: result.result_sha256 || null };
}

module.exports = { decide, displayableResult, ACCEPTED_STATUSES_PENDING_ENGINE_CONFIRMATION };
