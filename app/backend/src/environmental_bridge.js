/*
 * Environmental Intelligence bridge, R02 (Claude 11). Connects PMI's assessment interface to the E01 engine (Nandini),
 * which is reused as-is. This file does not calculate carbon. It:
 *   - binds the request to one explicitly configured, versioned factor dataset (principle 4);
 *   - checks identities and the evaluation class against the dataset class (principles 1, 4, 8);
 *   - runs the engine through src/env_bridge.py in a child process (principle 8);
 *   - refuses any engine output that presents a delta without a comparable status (principle 5);
 *   - persists each assessed result write-once, keyed by the engine's assessment_id (principle 1).
 * Nothing is substituted when the engine or the dataset is unavailable. Synthetic datasets are labelled and are never
 * presented as sourced evidence. Scientific applicability, factor provenance, redistribution, computational
 * qualification and display authorization stay separate and are reported as separate fields.
 */
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
// Test seam: tests replace spawnImpl with a stub child. Production always uses the real spawn.
let spawnImpl = spawn;
function setSpawnForTest(fn) { spawnImpl = fn || spawn; }

const BACKEND = path.join(__dirname, "..");
const BRIDGE = path.join(__dirname, "env_bridge.py");
const DEFAULT_PYTHON = path.join(BACKEND, "runtime", "ii-venv", "Scripts", "python.exe");
const DEFAULT_PACKAGE_ROOT = path.join(BACKEND, "..", "NANDINI_ENVIRONMENTAL_INTELLIGENCE_HANDOVE", "01_ORIGINAL_E01_DELIVERY");
const DEFAULT_STORE_DIR = path.join(BACKEND, "data", "store", "environmental");
const TIMEOUT_MS = 60000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const BRIDGE_SCHEMA_VERSION = "R02";

const EVALUATION_CLASSES = {
  CONTROLLED_SYNTHETIC_VALIDATION: {
    dataset_class: "SYNTHETIC_TEST_ONLY",
    case_classification: "SYNTHETIC_ARITHMETIC_TEST",
    label: "CONTROLLED SYNTHETIC VALIDATION — NOT SOURCED EVIDENCE, NOT REAL-PROJECT EVIDENCE",
  },
  PROJECT_DATA_UNQUALIFIED: {
    dataset_class: "SOURCE_BACKED",
    case_classification: "PROJECT_DATA_UNQUALIFIED",
    label: "PROJECT DATA — COMPUTATIONALLY UNQUALIFIED; NOT QUALIFIED FOR REAL-PROJECT USE",
  },
};
const COMPLETE = "COMPLETE_FOR_DECLARED_SCOPE";
const HEX64 = /^[0-9a-f]{64}$/;
const SUPPORTED_ENGINE_SCHEMA_VERSION = "1.0.0";
const APPLICABILITY_STATES = ["ESTABLISHED", "KNOWN_INCOMPATIBLE", "MISSING_INFORMATION", "CONFLICTING", "NOT_REQUIRED"];
const APPLICABILITY_PASSING = ["ESTABLISHED", "NOT_REQUIRED"];

function refuse(httpStatus, body) {
  return { httpStatus: httpStatus, body: Object.assign({ label: "NOT ASSESSED", display_state: "NOT_AUTHORIZED" }, body) };
}

// Canonical JSON: sorted keys, no whitespace. Used for request identity and write-once comparison.
function canonical(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canonical(v[k]); }).join(",") + "}";
}

function sha256Hex(text) { return crypto.createHash("sha256").update(text, "utf8").digest("hex"); }

// Reads the server-side configuration. The client can never choose the dataset or the package.
function loadConfig(opts) {
  const o = opts || {};
  return {
    python: o.python || process.env.PMI_ENV_PYTHON || DEFAULT_PYTHON,
    packageRoot: o.packageRoot || process.env.PMI_ENV_PACKAGE_ROOT || DEFAULT_PACKAGE_ROOT,
    datasetPath: o.datasetPath || process.env.PMI_ENV_DATASET_PATH || null,
    datasetClass: o.datasetClass || process.env.PMI_ENV_DATASET_CLASS || null,
    storeDir: o.storeDir || process.env.PMI_ENV_STORE_DIR || DEFAULT_STORE_DIR,
    // Fail closed by default: a COMPLETE result must carry applicability for every contribution. Only an explicit "false" relaxes it.
    applicabilityRequired: o.applicabilityRequired !== undefined ? o.applicabilityRequired : process.env.PMI_ENV_APPLICABILITY_REQUIRED !== "false",
  };
}

// Loads and identifies the configured dataset. Returns {error} or {dataset, identity}.
function loadDataset(cfg) {
  if (!cfg.datasetPath) return { error: refuse(503, { status: "unavailable", reason: "DATASET_NOT_CONFIGURED", note: "No factor dataset is configured. Nothing is substituted." }) };
  if (cfg.datasetClass !== "SOURCE_BACKED" && cfg.datasetClass !== "SYNTHETIC_TEST_ONLY") {
    return { error: refuse(503, { status: "unavailable", reason: "DATASET_CLASS_NOT_DECLARED", note: "The dataset class must be declared as SOURCE_BACKED or SYNTHETIC_TEST_ONLY." }) };
  }
  let raw;
  try { raw = fs.readFileSync(cfg.datasetPath, "utf8"); } catch (e) {
    return { error: refuse(503, { status: "unavailable", reason: "DATASET_UNREADABLE" }) };
  }
  let dataset;
  try { dataset = JSON.parse(raw); } catch (e) {
    return { error: refuse(503, { status: "unavailable", reason: "DATASET_MALFORMED" }) };
  }
  if (!dataset || typeof dataset !== "object" || typeof dataset.dataset_id !== "string" || typeof dataset.dataset_version !== "string") {
    return { error: refuse(503, { status: "unavailable", reason: "DATASET_IDENTITY_MISSING", note: "The dataset must carry dataset_id and dataset_version." }) };
  }
  if (cfg.datasetClass === "SYNTHETIC_TEST_ONLY" && dataset.dataset_class !== "SYNTHETIC_TEST_ONLY") {
    return { error: refuse(503, { status: "unavailable", reason: "DATASET_CLASS_MISMATCH", note: "The configured file does not declare itself synthetic." }) };
  }
  if (cfg.datasetClass === "SOURCE_BACKED" && dataset.dataset_class === "SYNTHETIC_TEST_ONLY") {
    return { error: refuse(503, { status: "unavailable", reason: "DATASET_CLASS_MISMATCH", note: "A synthetic dataset cannot be configured as sourced." }) };
  }
  return {
    dataset: dataset,
    identity: {
      dataset_id: dataset.dataset_id,
      dataset_version: dataset.dataset_version,
      dataset_class: cfg.datasetClass,
      sha256: sha256Hex(raw),
    },
  };
}

// Checks the envelope and the request identity fields. Returns {error} or {request, evaluation}.
function checkEnvelope(body, identity) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: refuse(422, { status: "invalid_input", errors: ["body must be a JSON object"] }) };
  const evaluation = EVALUATION_CLASSES[body.evaluation_class];
  if (!evaluation) {
    return { error: refuse(422, { status: "invalid_input", errors: ["evaluation_class must be CONTROLLED_SYNTHETIC_VALIDATION or PROJECT_DATA_UNQUALIFIED"] }) };
  }
  if (evaluation.dataset_class !== identity.dataset_class) {
    return { error: refuse(422, { status: "invalid_input", errors: ["evaluation_class " + body.evaluation_class + " requires a " + evaluation.dataset_class + " dataset; configured dataset is " + identity.dataset_class] }) };
  }
  const req = body.request;
  if (!req || typeof req !== "object" || Array.isArray(req)) return { error: refuse(422, { status: "invalid_input", errors: ["request must be an E01 input object"] }) };
  const errors = [];
  // Schema versioning: the bridge accepts only the E01 input schema version it was written against.
  if (req.schema_version !== SUPPORTED_ENGINE_SCHEMA_VERSION) errors.push("schema_version must be " + SUPPORTED_ENGINE_SCHEMA_VERSION + " (got " + JSON.stringify(req.schema_version) + ")");
  ["project_id", "baseline_revision_id", "revised_revision_id"].forEach(function (k) {
    if (typeof req[k] !== "string" || req[k].length === 0) errors.push(k + " is required");
  });
  if (typeof req.baseline_revision_id === "string" && req.baseline_revision_id === req.revised_revision_id) {
    errors.push("baseline_revision_id and revised_revision_id must differ");
  }
  if (req.factor_dataset_id !== identity.dataset_id || req.factor_dataset_version !== identity.dataset_version) {
    errors.push("request factor_dataset_id/version (" + req.factor_dataset_id + "/" + req.factor_dataset_version + ") must match the configured dataset (" + identity.dataset_id + "/" + identity.dataset_version + ")");
  }
  // The engine refuses to mix synthetic factors with any other case type (INTEGRATION_GUIDE §3). Checked here too.
  if (req.case_classification !== evaluation.case_classification) {
    errors.push("case_classification must be " + evaluation.case_classification + " for " + body.evaluation_class);
  }
  if (errors.length) return { error: refuse(422, { status: "invalid_input", errors: errors }) };
  return { request: req, evaluation: evaluation };
}

// Principle 5: a delta is only valid with a COMPARABLE status and a complete scope. Refuses contradictory output.
function checkOutputContract(response, cfg) {
  const problems = [];
  const comparison = response.comparison && typeof response.comparison === "object" ? response.comparison : {};
  const hasDelta = comparison.delta_kgco2e !== undefined && comparison.delta_kgco2e !== null;
  if (hasDelta && (response.assessment_status !== COMPLETE || comparison.status !== "COMPARABLE")) {
    problems.push("delta present while assessment_status is " + response.assessment_status + " and comparison is " + comparison.status);
  }
  if (typeof response.assessment_id !== "string" || response.assessment_id.length === 0) problems.push("assessment_id missing");
  // D1 (ENV-INTEGRATION-04 §3, ENV-INTEGRATION-05 §3). PROPOSED field name applicability_status, pending Nandini's
  // confirmation (ENVIRONMENTAL_INTERFACE_HANDOVER_R02.md §8). A reported state outside the five states is an invalid
  // engine response at any status. A COMPLETE result must not carry an unresolved state, and where applicability is
  // required (default) every contribution must carry one.
  const contributions = Array.isArray(response.material_contributions) ? response.material_contributions : [];
  contributions.forEach(function (c, i) {
    if (!c || typeof c !== "object" || !Object.prototype.hasOwnProperty.call(c, "applicability_status")) return;
    if (APPLICABILITY_STATES.indexOf(c.applicability_status) === -1) {
      problems.push("material_contributions[" + i + "] applicability_status " + JSON.stringify(c.applicability_status) + " is not one of the five states");
    }
  });
  if (response.assessment_status === COMPLETE) {
    if (Array.isArray(response.missing_information) && response.missing_information.length > 0) {
      problems.push("assessment_status is COMPLETE but missing_information is not empty");
    }
    if (cfg && cfg.applicabilityRequired) {
      if (contributions.length === 0) problems.push("assessment_status is COMPLETE but material_contributions is absent; applicability cannot be established");
      contributions.forEach(function (c, i) {
        if (!c || typeof c !== "object" || !Object.prototype.hasOwnProperty.call(c, "applicability_status")) {
          problems.push("material_contributions[" + i + "] has no applicability_status; applicability is required");
        }
      });
    }
    contributions.forEach(function (c, i) {
      if (c && typeof c === "object" && Object.prototype.hasOwnProperty.call(c, "applicability_status") && APPLICABILITY_PASSING.indexOf(c.applicability_status) === -1) {
        problems.push("material_contributions[" + i + "] applicability_status " + c.applicability_status + " is not compatible with COMPLETE");
      }
    });
  }
  return problems;
}

function persist(storeDir, assessmentId, record) {
  if (!/^[A-Za-z0-9_-]+$/.test(assessmentId)) return { error: "ASSESSMENT_ID_UNSAFE" };
  fs.mkdirSync(storeDir, { recursive: true });
  const file = path.join(storeDir, assessmentId + ".json");
  const text = canonical(record);
  if (fs.existsSync(file)) {
    const existing = fs.readFileSync(file, "utf8");
    if (existing === text) return { stored: "unchanged", file: file };
    return { error: "ASSESSMENT_ID_CONFLICT" };
  }
  fs.writeFileSync(file, text, { encoding: "utf8", flag: "wx" });
  return { stored: "new", file: file };
}

function runEngine(cfg, request, dataset) {
  if (!fs.existsSync(cfg.packageRoot)) return Promise.resolve({ status: "unavailable", reason: "PACKAGE_ROOT_MISSING" });
  if (!fs.existsSync(cfg.python)) return Promise.resolve({ status: "unavailable", reason: "INTERPRETER_MISSING" });
  return new Promise(function (resolve) {
    let child;
    try {
      child = spawnImpl(cfg.python, [BRIDGE], {
        env: Object.assign({}, process.env, {
          PMI_ENV_PACKAGE_ROOT: cfg.packageRoot,
          PYTHONDONTWRITEBYTECODE: "1",
          PYTHONUTF8: "1",
          PYTHONIOENCODING: "utf-8",
        }),
        windowsHide: true,
      });
    } catch (e) {
      return resolve({ status: "unavailable", reason: "SPAWN_FAILED", detail: e.message });
    }
    // Raw bytes are accumulated and decoded once on close: a UTF-8 character split across stdout chunks stays intact,
    // and the byte cap counts bytes, not UTF-16 code units (Codex 3 / Claude 5 finding).
    const outChunks = [];
    let outBytes = 0;
    const errChunks = [];
    let errBytes = 0;
    let overflow = false;
    let settled = false;
    const finish = function (v) { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(function () {
      child.kill();
      finish({ status: "unavailable", reason: "ENGINE_TIMEOUT" });
    }, TIMEOUT_MS);
    child.stdout.on("data", function (c) {
      outBytes += c.length;
      if (outBytes > MAX_OUTPUT_BYTES) { overflow = true; child.kill(); return; }
      outChunks.push(c);
    });
    child.stderr.on("data", function (c) {
      if (errBytes < 4096) { errChunks.push(c.subarray(0, 4096 - errBytes)); errBytes += Math.min(c.length, 4096 - errBytes); }
    });
    child.on("error", function (e) { finish({ status: "unavailable", reason: "SPAWN_FAILED", detail: e.message }); });
    child.on("close", function (code) {
      if (overflow) return finish({ status: "engine_error", detail: "OUTPUT_TOO_LARGE" });
      let out;
      try { out = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(outChunks)); }
      catch (e) { return finish({ status: "engine_error", detail: "MALFORMED_OUTPUT" }); }
      const err = Buffer.concat(errChunks).toString("utf8");
      let parsed = null;
      try { parsed = JSON.parse(out); } catch (e) { parsed = null; }
      if (!parsed || typeof parsed.status !== "string") {
        return finish({ status: "engine_error", detail: "BRIDGE_FAILED exit " + code + ": " + err.slice(0, 500) });
      }
      finish(parsed);
    });
    child.stdin.on("error", function () { /* reported through close */ });
    child.stdin.end(JSON.stringify({ request: request, dataset: dataset }));
  });
}

// Runs one assessment. body = {evaluation_class, request}. Returns {httpStatus, body}.
async function runEnvironmentalAssessment(body, opts) {
  const cfg = loadConfig(opts);
  const ds = loadDataset(cfg);
  if (ds.error) return ds.error;
  const env = checkEnvelope(body, ds.identity);
  if (env.error) return env.error;

  const engine = await runEngine(cfg, env.request, ds.dataset);
  if (engine.status === "unavailable") {
    return refuse(503, { status: "unavailable", reason: engine.reason, detail: engine.detail || null, note: "No assessment is produced. Nothing is substituted." });
  }
  // A dataset the engine cannot use is a server configuration fault, not a request fault (INTEGRATION_GUIDE §5).
  if (engine.status === "dataset_error") return refuse(503, { status: "unavailable", reason: "DATASET_UNUSABLE", detail: engine.detail || null, note: "The configured dataset was refused by the engine. Nothing is substituted." });
  if (engine.status === "invalid_input") return refuse(422, { status: "invalid_input", errors: engine.errors || [] });
  if (engine.status !== "ok") return refuse(500, { status: "engine_error", detail: engine.detail || null });

  const response = engine.response;
  // The engine reports rejected inputs inside a 200-style result (for example NEGATIVE_QUANTITY). Such a result is a
  // request fault: refuse it with 422 and store nothing.
  if (response.assessment_status === "INVALID_INPUT" || (Array.isArray(response.invalid_inputs) && response.invalid_inputs.length)) {
    return refuse(422, { status: "invalid_input", errors: (response.invalid_inputs || []).map(function (i) { return i.code + ": " + i.message + " (" + (i.record_id || "no record") + ")"; }), invalid_inputs: response.invalid_inputs || [], note: "Nothing stored." });
  }
  const problems = checkOutputContract(response, cfg);
  if (problems.length) return refuse(500, { status: "contract_violation", errors: problems, note: "Engine output refused; nothing is shown." });

  const envelope = {
    bridge_schema_version: BRIDGE_SCHEMA_VERSION,
    label: EVALUATION_CLASSES[body.evaluation_class].label,
    evaluation_class: body.evaluation_class,
    request_identity_sha256: sha256Hex(canonical(env.request)),
    dataset_identity: ds.identity,
    engine_identity: { module_version: response.module_version || null, assessment_id: response.assessment_id },
    display_state: "NOT_AUTHORIZED",
    qualification_status: "NOT_QUALIFIED",
    note: "Computational output only. Scientific applicability, factor provenance, redistribution, computational qualification and display authorization are separate and not established by this response.",
  };
  const record = { envelope: envelope, response: response };
  const saved = persist(cfg.storeDir, response.assessment_id, record);
  if (saved.error) return refuse(409, { status: "conflict", reason: saved.error, assessment_id: response.assessment_id });
  return { httpStatus: 200, body: { status: "ok", stored: saved.stored, record: record } };
}

// Read-only retrieval of a stored, write-once assessment.
function readEnvironmentalAssessment(assessmentId, opts) {
  const cfg = loadConfig(opts);
  if (!/^[A-Za-z0-9_-]+$/.test(assessmentId)) return { httpStatus: 400, body: { status: "invalid_input", errors: ["assessment id is malformed"] } };
  const file = path.join(cfg.storeDir, assessmentId + ".json");
  if (!fs.existsSync(file)) return { httpStatus: 404, body: { status: "not_found" } };
  return { httpStatus: 200, body: { status: "ok", record: JSON.parse(fs.readFileSync(file, "utf8")) } };
}

module.exports = {
  runEnvironmentalAssessment,
  runEngine,
  checkOutputContract,
  persist,
  setSpawnForTest,
  MAX_OUTPUT_BYTES,
  readEnvironmentalAssessment,
  loadConfig,
  canonical,
  EVALUATION_CLASSES,
  BRIDGE_SCHEMA_VERSION,
  DEFAULT_PACKAGE_ROOT,
  DEFAULT_STORE_DIR,
};
