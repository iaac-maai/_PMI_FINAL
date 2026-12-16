"use strict";
/*
 * Comparison-to-Information-Intelligence adapter (Claude 11, R1 orchestrator integration).
 *
 * Builds an explicit RevisionContext from a STORED comparison and the stored IFC objects, and runs the R1 orchestrator
 * (pmi_information_intelligence.orchestrator.assess_active_revision) through src/ii_orchestrator_bridge.py. No client
 * JSON, no uploads, no run(root). The comparison's changes document is written internally with the baseline and revised
 * IFC hashes so the orchestrator can verify the binding. The orchestrator persists its own fingerprinted result.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");
const { spawn } = require("node:child_process");

const ifcCompare = require("./ifc_compare.js");
const persisted = require("./ii_persisted.js");

const BACKEND = path.join(__dirname, "..");
const BRIDGE = path.join(__dirname, "ii_orchestrator_bridge.py");
const TIMEOUT_MS = 120000;
const ASSESSMENT_RE = /^CMP-[0-9a-f]{32}$/;
const CHANNEL_MAP = { attributes: "attribute", properties: "property", material: "material", geometry: "geometry" };
// Stored category -> native R1 status (element_mapping.py _STATUS_TO_CLASS). Added and removed elements were omitted before
// 2026-12-13 (local takeover correction); R1 already supports them. metadata_only and unchanged carry no R1 change.
const STATUS_MAP = { modified: "MODIFIED", unresolved: "UNRESOLVED", added: "ADDED", removed: "DELETED" };
const SUMMARY = {
  modified: "Modified in the stored comparison.",
  unresolved: "Correspondence unresolved in the stored comparison.",
  added: "Added in the stored comparison (revised model only).",
  removed: "Removed in the stored comparison (baseline model only).",
};

// Stored comparison -> the comparison engine's changes document (detect_changes.py format plus the IFC hashes).
function changesFromRecord(record) {
  const rows = (record.result && record.result.rows) || [];
  const changes = [];
  for (const row of rows) {
    const status = STATUS_MAP[row.category];
    if (!status) continue;
    const channels = Object.keys(row.changes || {}).map(function (k) { return CHANNEL_MAP[k]; }).filter(Boolean);
    changes.push({
      global_id: row.global_id,
      ifc_type: row.ifc_class,
      status: status,
      change_types: channels,
      summary: SUMMARY[row.category],
      element: row.original_name || row.revised_name || null,
      old_name: row.original_name || null,
      new_name: row.revised_name || null,
      geometry_changed: Object.prototype.hasOwnProperty.call(row.changes || {}, "geometry"),
    });
  }
  return {
    original_model: record.baseline.original_filename,
    revised_model: record.revised.original_filename,
    original_sha256: record.baseline.file_sha256,
    revised_sha256: record.revised.file_sha256,
    generated: record.computed_utc,
    method: "stored architectural comparison " + record.assessment_id + " (" + record.engine.id + ")",
    changes: changes,
  };
}

// Explicit Information Intelligence runtime only. It never falls back to the comparison interpreter or to another environment.
function pythonPath() {
  const py = process.env.PMI_II_PYTHON || "";
  return py && path.isAbsolute(py) && fs.existsSync(py) ? py : null;
}

// Optional project records for this exact comparison, delivered beside its scheduling records. Absent = passed as absent.
function activityInputs(dir) {
  const pick = function (name) { const p = path.join(dir, name); return fs.existsSync(p) ? p : null; };
  return { activity_record: pick("activity_record.csv"), explicit_map: pick("explicit_map.json") };
}

function runBridge(request, packageRoot) {
  return new Promise(function (resolve) {
    let child;
    try {
      child = spawn(pythonPath(), ["-I", "-B", BRIDGE], {
        env: Object.assign({}, process.env, { PMI_II_PACKAGE_ROOT: packageRoot, PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" }),
        windowsHide: true,
      });
    } catch (e) { return resolve({ status: "unavailable", reason: "SPAWN_FAILED", detail: e.message }); }
    const out = [];
    const err = [];
    let settled = false;
    const finish = function (v) { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(function () { child.kill(); finish({ status: "unavailable", reason: "ASSESSMENT_TIMEOUT" }); }, TIMEOUT_MS);
    child.stdout.on("data", function (c) { out.push(c); });
    child.stderr.on("data", function (c) { if (err.length < 50) err.push(c); });
    child.on("error", function (e) { finish({ status: "unavailable", reason: "SPAWN_FAILED", detail: e.message }); });
    child.on("close", function () {
      let parsed = null;
      try { parsed = JSON.parse(Buffer.concat(out).toString("utf8")); } catch (e) { parsed = null; }
      if (!parsed || typeof parsed.status !== "string") {
        return finish({ status: "internal_error", reason: "BRIDGE_FAILED", detail: Buffer.concat(err).toString("utf8").slice(0, 500) });
      }
      finish(parsed);
    });
    child.stdin.on("error", function () { /* reported through close */ });
    child.stdin.end(JSON.stringify(request));
  });
}

// GET .../comparisons/:id/information-intelligence. Reads the stored comparison and IFC objects only.
async function readInformationIntelligence(storeDir, projectId, assessmentId, opts) {
  if (typeof assessmentId !== "string" || !ASSESSMENT_RE.test(assessmentId)) {
    return { httpStatus: 404, body: { status: "refused", reason_code: "ASSESSMENT_NOT_FOUND" } };
  }
  const stored = ifcCompare.readAssessment(storeDir, projectId, assessmentId);
  if (!stored.ok) return { httpStatus: stored.status, body: { status: "refused", reason_code: stored.reason_code } };
  const record = stored.record;

  const projectDir = path.join(storeDir, projectId);
  const objBase = path.join(projectDir, "objects");
  const baselineIfc = path.join(objBase, record.baseline.file_sha256 + ".ifc");
  const revisedIfc = path.join(objBase, record.revised.file_sha256 + ".ifc");
  if (!fs.existsSync(baselineIfc) || !fs.existsSync(revisedIfc)) {
    return { httpStatus: 500, body: { status: "refused", reason_code: "OBJECT_MISSING" } };
  }

  // Internal inputs written by the backend (not uploads): the comparison's changes document and the store for results.
  // opts.recordDir: folder with activity_record.csv and explicit_map.json of a concrete-only result; its findings are kept in it.
  const recordDir = (opts && opts.recordDir) || null;
  const workDir = recordDir ? path.join(recordDir, "information_intelligence") : path.join(projectDir, "information_intelligence", assessmentId);
  const persistedOnly = opts && opts.persistedOnly === true;
  const changes = changesFromRecord(record);
  const changesPath = path.join(workDir, "changes.json");
  if (persistedOnly) {
    if (!fs.existsSync(path.join(workDir, "current.json"))) {
      return { httpStatus: 404, body: { status: "unavailable", reason_code: "II_ASSESSMENT_MISSING" } };
    }
    try {
      const saved = JSON.parse(fs.readFileSync(changesPath, "utf8"));
      if (JSON.stringify(saved) !== JSON.stringify(changes)) {
        return { httpStatus: 409, body: { status: "refused", reason_code: "II_COMPARISON_INCOMPATIBLE" } };
      }
    } catch (e) {
      return { httpStatus: 409, body: { status: "refused", reason_code: "II_COMPARISON_UNREADABLE" } };
    }
  }
  const request = Object.assign({
    project_label: projectId,
    project_id: projectId,
    baseline_ifc: baselineIfc,
    revised_ifc: revisedIfc,
    changes_path: changesPath,
    store_dir: workDir,
    baseline_name: record.baseline.original_filename,
    revised_name: record.revised.original_filename,
    persisted_only: persistedOnly,
  }, activityInputs(recordDir || path.join(projectDir, "scheduling", assessmentId)));
  const packageRoot = (opts && opts.packageRoot) || null;
  if (!packageRoot) return { httpStatus: 503, body: { status: "unavailable", reason: "PACKAGE_ROOT_MISSING", assessment_id: assessmentId } };
  // A saved assessment whose inputs are unchanged is returned as it is. R1 runs only when there is none, or an input changed.
  let saved = { state: "MISSING" };
  if (!persistedOnly) {
    fs.mkdirSync(workDir, { recursive: true });
    const text = JSON.stringify(changes, null, 2);
    if (!fs.existsSync(changesPath) || fs.readFileSync(changesPath, "utf8") !== text) fs.writeFileSync(changesPath, text, "utf8");
  }
  try { saved = persisted.readPersisted(request, packageRoot); } catch (e) { saved = { state: "STALE" }; }
  if (saved.state === "OK") return reply(projectId, assessmentId, saved.view);
  // Altered or unsealed findings are refused on every path. R1 is not run over them: it would find its inputs unchanged and hand them back.
  if (saved.state === "ALTERED" || saved.state === "UNSEALED") {
    return { httpStatus: 409, body: { status: "refused", reason_code: "II_ASSESSMENT_" + saved.state, assessment_id: assessmentId, project_id: projectId } };
  }
  if (persistedOnly) return { httpStatus: 409, body: { status: "unavailable", reason_code: "II_ASSESSMENT_" + saved.state } };
  if (!pythonPath()) {
    return { httpStatus: 503, body: { status: "unavailable", reason: "II_RUNTIME_NOT_CONFIGURED", reason_code: "II_RUNTIME_NOT_CONFIGURED", assessment_id: assessmentId, project_id: projectId } };
  }

  persisted.removeSeal(workDir); // a run that stops half-way leaves nothing sealed
  const out = await runBridge(request, packageRoot);
  if (out.status !== "ok") {
    const http = out.status === "unavailable" ? 503 : out.status === "invalid_input" ? 422 : 500;
    return { httpStatus: http, body: Object.assign({ assessment_id: assessmentId, project_id: projectId }, out) };
  }
  const view = out.view || {};
  if (view.status === "OK") {
    let written = { state: "STALE" };
    try { written = persisted.readPersisted(request, packageRoot, true); } catch (e) { /* handled below */ }
    if (written.state !== "OK" || !isDeepStrictEqual(written.view, view)) {
      return { httpStatus: 502, body: { status: "refused", reason_code: "II_ASSESSMENT_NOT_CONFIRMED", assessment_id: assessmentId, project_id: projectId } };
    }
    persisted.writeSeal(workDir, view.revision.fingerprint, "computed by R1 in this application", new Date().toISOString());
  }
  return reply(projectId, assessmentId, view);
}

function reply(projectId, assessmentId, view) {
  const result = view.result || {};
  // The frontend reads the assessment fields at the top level of `assessment`. Keys are the orchestrator's own names;
  // unresolved_mappings is the orchestrator's unresolved activity list, not an invented field.
  const assessment = Object.assign({}, result, { unresolved_mappings: view.unresolved || [] });
  return {
    httpStatus: 200,
    body: {
      status: "ok",
      project_id: projectId,
      assessment_id: assessmentId,
      source: "pmi_information_intelligence.orchestrator.assess_active_revision (R1)",
      view_status: view.status,
      label: "PROPOSED RULES — NOT INDEPENDENTLY ENGINEERING-QUALIFIED",
      evidence_status: result.evidence_status || null,
      assessment: assessment,
      view: view,
    },
  };
}

module.exports = { readInformationIntelligence, changesFromRecord };
