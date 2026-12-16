"use strict";
// Successor to the package-root cases of environmental_bridge.test.js (lead decision 3, 13 Dec 2026).
// The original test expected PACKAGE_INCOMPLETE for a path that does not exist; the bridge correctly reports
// PACKAGE_ROOT_MISSING for a missing root. This file separates the two cases with synthetic temporary fixtures.
// The original test file and its 28/29 evidence are preserved unchanged.
//
// DEPENDENCY (declared per Claude 5 review, 13 Dec 2026): case 1 needs no interpreter. Case 2 spawns the real Python
// worker (src/env_bridge.py) through runtime/ii-venv/Scripts/python.exe. If that interpreter is absent, the bridge
// returns INTERPRETER_MISSING rather than PACKAGE_INCOMPLETE, so case 2 is SKIPPED (not passed) in that case.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

const bridge = require(path.join(__dirname, "..", "src", "environmental_bridge.js"));

const SYNTH_DATASET = path.join(__dirname, "fixtures", "env_dataset_synthetic.json");
const PYTHON = process.env.PMI_ENV_PYTHON || path.join(__dirname, "..", "runtime", "ii-venv", "Scripts", "python.exe");
const HAVE_INTERPRETER = fs.existsSync(PYTHON);

function tmpDir(prefix) { return fs.mkdtempSync(path.join(os.tmpdir(), prefix)); }

function opts(packageRoot) {
  return {
    packageRoot: packageRoot,
    datasetPath: SYNTH_DATASET,
    datasetClass: "SYNTHETIC_TEST_ONLY",
    storeDir: tmpDir("env-succ-store-"),
  };
}

function body() {
  return {
    evaluation_class: "CONTROLLED_SYNTHETIC_VALIDATION",
    request: {
      schema_version: "1.0.0",
      project_id: "STUB-COMPLETE",
      baseline_revision_id: "REV-A",
      revised_revision_id: "REV-B",
      case_classification: "SYNTHETIC_ARITHMETIC_TEST",
      factor_dataset_id: "SYNTH-VALIDATION-R02",
      factor_dataset_version: "0.0.1",
    },
  };
}

test("missing package root is refused as PACKAGE_ROOT_MISSING, nothing substituted", async () => {
  const missing = path.join(tmpDir("env-succ-parent-"), "does-not-exist");
  const out = await bridge.runEnvironmentalAssessment(body(), opts(missing));
  assert.equal(out.httpStatus, 503);
  assert.equal(out.body.reason, "PACKAGE_ROOT_MISSING");
  assert.equal(out.body.display_state, "NOT_AUTHORIZED");
});

test("existing package root without the engine is refused as PACKAGE_INCOMPLETE, nothing substituted", { skip: HAVE_INTERPRETER ? false : "runtime/ii-venv interpreter absent: case needs the Python worker" }, async () => {
  const emptyPackage = tmpDir("env-succ-package-");
  const out = await bridge.runEnvironmentalAssessment(body(), opts(emptyPackage));
  assert.equal(out.httpStatus, 503);
  assert.equal(out.body.reason, "PACKAGE_INCOMPLETE");
  assert.equal(out.body.display_state, "NOT_AUTHORIZED");
});
