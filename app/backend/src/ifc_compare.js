"use strict";
/*
 * Project-scoped architectural comparison of two stored IFC revisions (Claude 11, restoration of the December 3
 * comparison workflow). Runs the recovered compare_ifc.py engine in an isolated temporary directory.
 *
 * Scope and limits, preserved from the historical engine:
 *  - scope "hypothetical_fixture_only", real_project_eligible false. Not engineering qualification.
 *  - IFC2X3 architectural comparison only. Native classifications, property and authored-quantity differences,
 *    unresolved elements and limitations are returned as the engine produced them.
 *  - Upload order is not evidence of derivation.
 *
 * The client supplies revision identifiers only: never paths, eligibility overrides or outputs. Results are persisted
 * only after the engine output has been validated against the stored revisions.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");

const ifcStore = require("./ifc_store.js");

const ENGINE_DIR = path.join(__dirname, "..", "..", "engine");
const ENGINE_SCRIPT = path.join(ENGINE_DIR, "compare_ifc.py");
const ENGINE_SHA256 = "0af6331ec28868d6f06900add9997a1dd1085e563aa4b3596da646f34a57170f";
const ENGINE_ID = "compare_ifc.py - PMI December 3 checkpoint (IFC2X3 architectural comparison), recovered 2026-12-13";
// IFC4 route (authorised integration, Claude 11): the recovered native IFC4 worker from commit c5beac2, pinned by hash.
// It imports compare_ifc.py from the recovered repository root, so it runs from its recovery copy, not from the app folder.
// Server configuration: PMI_IFC4_ENGINE_DIR holds native_compare.py inside the recorded mirror layout (the worker resolves its
// own root three folders up). Unset keeps the original relative location.
const IFC4_ENGINE_DIR = process.env.PMI_IFC4_ENGINE_DIR ||
  path.join(__dirname, "..", "..", "..", "53_DEC03_RECOVERY_20261213", "outputs", "pmi_integrated_development_20261202", "ifc");
const IFC4_ENGINE_SCRIPT = path.join(IFC4_ENGINE_DIR, "native_compare.py");
// Project modules the worker imports, with the identities recorded for RV-01. A changed or missing module refuses the run.
const IFC4_ENGINE_DEPS = [
  ["outputs/dec03_ifc_upload_demo/compare_ifc.py", "0af6331ec28868d6f06900add9997a1dd1085e563aa4b3596da646f34a57170f"],
  ["pmi_core/validation/bim.py", "34b4aec171e6f6dcc6d30cb4ee3bdc7f42450bfc81a49fb60682d4c5373eca9d"],
  ["pmi_core/schemas/bim.py", "593c9c088d0750a1059dee992718e66c4dce50e075288195801c13335f326f94"],
];
const IFC4_ENGINE_SHA256 = "233ab0b2e3d17f1a883f7e3d09577adbdedf3b2297d50079b1cabc410f92a3dd";
const IFC4_ENGINE_ID = "native_compare.py - recovered December 3 native IFC4 worker (commit c5beac2), IFC4 architectural comparison only";
const ASSESSMENT_SCHEMA = "pmi-ifc-comparison/1";
const PROJECT_RE = /^[A-Za-z0-9_-]{1,64}$/;
const REVISION_ID_RE = /^REV-[0-9]{4,}$/;
const ASSESSMENT_ID_RE = /^CMP-[0-9a-f]{32}$/;
// Reconciled with the historical /analyze route (dec03 server.py): 12 MiB per file, 75 s subprocess timeout,
// one analysis at a time (its ANALYSIS Lock), temporary directory removed after each run.
const TIMEOUT_MS = 75000;
const MAX_ENGINE_FILE_BYTES = 12 * 1024 * 1024;
const MAX_STDOUT_BYTES = 16 * 1024 * 1024;
let analysisChain = Promise.resolve();
function exclusive(task) {
  const run = analysisChain.then(task, task);
  analysisChain = run.catch(function () { /* keep the chain alive */ });
  return run;
}
const CATEGORIES = ["modified", "unchanged", "unresolved", "added", "removed", "metadata_only"];
const SCOPE = "hypothetical_fixture_only";
const GATE_PREFIX = "Architectural comparison available";

const REFUSAL = {
  PROJECT_ID_INVALID: "PROJECT_ID_INVALID",
  BODY_FIELDS_INVALID: "BODY_FIELDS_INVALID",
  REVISION_ID_INVALID: "REVISION_ID_INVALID",
  REVISION_NOT_FOUND: "REVISION_NOT_FOUND",
  REVISION_ROLE_MISMATCH: "REVISION_ROLE_MISMATCH",
  PAIR_PROJECT_MISMATCH: "PAIR_PROJECT_MISMATCH",
  PAIR_SCHEMA_UNSUPPORTED: "PAIR_SCHEMA_UNSUPPORTED",
  PAIR_SIZE_UNSUPPORTED: "PAIR_SIZE_UNSUPPORTED",
  OBJECT_MISSING: "OBJECT_MISSING",
  OBJECT_HASH_MISMATCH: "OBJECT_HASH_MISMATCH",
  COMPUTATIONAL_DEPENDENCY_MISSING: "COMPUTATIONAL_DEPENDENCY_MISSING",
  ENGINE_INTEGRITY_MISMATCH: "ENGINE_INTEGRITY_MISMATCH",
  ENGINE_INPUT_REJECTED: "ENGINE_INPUT_REJECTED",
  ENGINE_EXECUTION_FAILED: "ENGINE_EXECUTION_FAILED",
  ENGINE_OUTPUT_INVALID: "ENGINE_OUTPUT_INVALID",
  ASSESSMENT_NOT_FOUND: "ASSESSMENT_NOT_FOUND",
  WORKER_TIMEOUT: "WORKER_TIMEOUT",
  MESH_INVALID: "MESH_INVALID",
  MESH_NOT_STORED: "MESH_NOT_STORED",
  SIDE_INVALID: "SIDE_INVALID",
};
const MESH_SCHEMA = "pmi-ifc-mesh/1";
const MESH_STORE_SCHEMA = "pmi-ifc-mesh-store/1";

// Canonical identity of a comparison result: ordered pair (revision_id and file_sha256) plus the engine script hash.
function resultIdentitySha256(parts) {
  return crypto.createHash("sha256").update(JSON.stringify({
    baseline: parts.baseline, engine_sha256: parts.engine_sha256, engine_version: parts.engine_version, revised: parts.revised,
  }), "utf8").digest("hex");
}

function sha256Hex(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function fail(status, reason_code, extra) {
  return Object.assign({ ok: false, status: status, reason_code: reason_code }, extra || {});
}

function readRevision(storeDir, projectId, revisionId, role) {
  if (typeof revisionId !== "string" || !REVISION_ID_RE.test(revisionId)) return fail(400, REFUSAL.REVISION_ID_INVALID);
  const h = ifcStore.listRevisions(storeDir, projectId);
  if (!h.ok) return fail(h.status, h.reason_code);
  const rec = h.history.revisions.find(function (r) { return r.revision_id === revisionId; });
  if (!rec) return fail(404, REFUSAL.REVISION_NOT_FOUND);
  if (rec.role !== role) return fail(422, REFUSAL.REVISION_ROLE_MISMATCH);
  return { ok: true, rec: rec };
}

function loadObject(storeDir, projectId, rec) {
  const p = path.join(storeDir, projectId, "objects", rec.file_sha256 + ".ifc");
  if (!fs.existsSync(p)) return fail(500, REFUSAL.OBJECT_MISSING);
  const bytes = fs.readFileSync(p);
  if (sha256Hex(bytes) !== rec.file_sha256) return fail(500, REFUSAL.OBJECT_HASH_MISMATCH);
  return { ok: true, bytes: bytes };
}

function resolvePython() {
  const py = process.env.PMI_COMPARE_PYTHON || "";
  if (!py || !path.isAbsolute(py) || !fs.existsSync(py)) return null;
  return py;
}

function engineIntact(script, sha) {
  if (!fs.existsSync(script)) return false;
  const bytes = fs.readFileSync(script);
  return sha256Hex(bytes) === sha;
}

function ifc4DepsIntact() {
  const root = path.join(IFC4_ENGINE_DIR, "..", "..", "..");
  return IFC4_ENGINE_DEPS.every(function (d) { return engineIntact(path.join(root, d[0]), d[1]); });
}

function runEngine(python, dir, baseName, revName, script) {
  return new Promise(function (resolve) {
    // -I matches the historical /analyze invocation (isolated mode: no user site or environment overrides).
    const args = ["-I", "-B", script, path.join(dir, "baseline.ifc"), path.join(dir, "revised.ifc"),
      "--names", baseName, revName];
    execFile(python, args, { cwd: dir, timeout: TIMEOUT_MS, maxBuffer: MAX_STDOUT_BYTES, encoding: "buffer",
      env: { PATH: process.env.PATH || "", SYSTEMROOT: process.env.SYSTEMROOT || "", PYTHONNOUSERSITE: "1",
        PYTHONDONTWRITEBYTECODE: "1", TEMP: dir, TMP: dir } },
    function (err, stdout) {
      // Exit 2 is the engine's own input refusal (it still prints a JSON error object). Any other non-zero exit,
      // timeout or spawn failure is an execution failure. Nothing is persisted on either path.
      if (err && err.code === 2) return resolve(fail(422, REFUSAL.ENGINE_INPUT_REJECTED));
      // Historical /analyze mapped a worker timeout to HTTP 408; kept as WORKER_TIMEOUT.
      if (err && err.killed) return resolve(fail(408, REFUSAL.WORKER_TIMEOUT));
      if (err) return resolve(fail(500, REFUSAL.ENGINE_EXECUTION_FAILED));
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(stdout);
      } catch (e) {
        return resolve(fail(502, REFUSAL.ENGINE_OUTPUT_INVALID));
      }
      let out;
      try { out = JSON.parse(text.replace(/^﻿/, "")); } catch (e) { return resolve(fail(502, REFUSAL.ENGINE_OUTPUT_INVALID)); }
      resolve({ ok: true, output: out });
    });
  });
}

// Validates the native output against the stored revisions. Returns null when valid, else a refusal.
function validateOutput(out, base, rev) {
  if (!out || typeof out !== "object") return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  if (out.error) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  if (out.scope !== SCOPE || out.real_project_eligible !== false) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  if (typeof out.gate !== "string" || !out.gate.startsWith(GATE_PREFIX)) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  if (!out.original || out.original.sha256 !== base.file_sha256) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  if (!out.revised || out.revised.sha256 !== rev.file_sha256) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  if (!Array.isArray(out.rows) || !out.counts || typeof out.counts !== "object") return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  const keys = Object.keys(out.counts);
  if (!keys.every(function (k) { return CATEGORIES.includes(k); })) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  const total = keys.reduce(function (s, k) { return s + out.counts[k]; }, 0);
  if (total !== out.rows.length) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  if (!keys.every(function (k) { return Number.isInteger(out.counts[k]) && out.counts[k] >= 0; })) {
    return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  }
  const seen = new Set();
  const tally = {};
  for (const r of out.rows) {
    if (!r || typeof r.global_id !== "string" || seen.has(r.global_id)) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
    seen.add(r.global_id);
    if (!CATEGORIES.includes(r.category)) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
    tally[r.category] = (tally[r.category] || 0) + 1;
  }
  // Per-category agreement: each stored count must equal the number of rows in that category (and vice versa).
  for (const k of CATEGORIES) {
    if ((out.counts[k] || 0) !== (tally[k] || 0)) return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  }
  // Per-channel agreement: channel_counts[c] must equal the number of rows whose changes object has key c.
  if (!out.channel_counts || typeof out.channel_counts !== "object" || Array.isArray(out.channel_counts)) {
    return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  }
  const channelTally = {};
  for (const r of out.rows) {
    if (r.changes && typeof r.changes === "object") {
      for (const c of Object.keys(r.changes)) channelTally[c] = (channelTally[c] || 0) + 1;
    }
  }
  const channelKeys = new Set(Object.keys(out.channel_counts).concat(Object.keys(channelTally)));
  for (const c of channelKeys) {
    const stored = out.channel_counts[c];
    if (!Number.isInteger(stored) || stored < 0 || stored !== (channelTally[c] || 0)) {
      return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
    }
  }
  if (typeof out.identical_bytes !== "boolean" || out.identical_bytes !== (base.file_sha256 === rev.file_sha256)) {
    return fail(502, REFUSAL.ENGINE_OUTPUT_INVALID);
  }
  return null;
}

// Produces the persisted assessment record (native result preserved; meshes are not stored with the assessment).
function buildRecord(projectId, base, rev, out, assessmentId, nowUtc) {
  const result = Object.assign({}, out);
  delete result.meshes;
  return {
    schema: ASSESSMENT_SCHEMA,
    assessment_id: assessmentId,
    project_id: projectId,
    computed_utc: nowUtc,
    baseline: { revision_id: base.revision_id, role: "baseline", file_sha256: base.file_sha256, original_filename: base.original_filename, seq: base.seq },
    revised: { revision_id: rev.revision_id, role: "revised", file_sha256: rev.file_sha256, original_filename: rev.original_filename, seq: rev.seq },
    engine: base.ifc_schema === "IFC4"
      ? { identity: IFC4_ENGINE_ID, script_sha256: IFC4_ENGINE_SHA256 }
      : { identity: ENGINE_ID, script_sha256: ENGINE_SHA256 },
    // Identity over the ordered pair and the engine that produced this record (stored on records written from this version).
    // Records written before this field existed do not carry it; their identity is computed at read time by the currency check.
    result_identity_sha256: resultIdentitySha256({ baseline: [base.revision_id, base.file_sha256], revised: [rev.revision_id, rev.file_sha256],
      engine_sha256: base.ifc_schema === "IFC4" ? IFC4_ENGINE_SHA256 : ENGINE_SHA256,
      engine_version: base.ifc_schema === "IFC4" ? IFC4_ENGINE_ID : ENGINE_ID }),
    execution: { status: "COMPLETED" },
    eligibility: { scope: SCOPE, real_project_eligible: false, gate: out.gate,
      applicability: base.ifc_schema === "IFC4" ? "IFC4 architectural comparison only" : "IFC2X3 architectural comparison only" },
    limitations: out.limitations,
    evidence_sources: out.evidence_sources,
    result: result,
    notice: "Upload order is not evidence of derivation. Not engineering qualification or authorization for unrestricted real-project comparison.",
  };
}

function assessmentDir(storeDir, projectId) {
  return path.join(storeDir, projectId, "comparisons");
}

// Public: POST /v1/ifc/projects/:id/compare. Body: { baseline_revision_id, revised_revision_id }.
async function compareRevisions(storeDir, projectId, body, nowUtc) {
  if (typeof projectId !== "string" || !PROJECT_RE.test(projectId)) return fail(400, REFUSAL.PROJECT_ID_INVALID);
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, REFUSAL.BODY_FIELDS_INVALID);
  const allowed = ["baseline_revision_id", "revised_revision_id"];
  if (Object.keys(body).some(function (k) { return !allowed.includes(k); }) || Object.keys(body).length !== 2) {
    return fail(400, REFUSAL.BODY_FIELDS_INVALID);
  }
  const b = readRevision(storeDir, projectId, body.baseline_revision_id, "baseline");
  if (!b.ok) return b;
  const r = readRevision(storeDir, projectId, body.revised_revision_id, "revised");
  if (!r.ok) return r;
  if (b.rec.ifc_project_global_id !== r.rec.ifc_project_global_id) return fail(422, REFUSAL.PAIR_PROJECT_MISMATCH);
  // Both revisions must share one supported schema. IFC2X3 uses the pinned compare_ifc.py engine; IFC4 uses the pinned
  // native worker. Any other schema, or a mixed pair, is refused.
  const pairSchema = b.rec.ifc_schema;
  if (!(pairSchema === "IFC2X3" || pairSchema === "IFC4") || r.rec.ifc_schema !== pairSchema) {
    return fail(422, REFUSAL.PAIR_SCHEMA_UNSUPPORTED);
  }
  const isIfc4 = pairSchema === "IFC4";
  const engineScript = isIfc4 ? IFC4_ENGINE_SCRIPT : ENGINE_SCRIPT;
  const engineSha = isIfc4 ? IFC4_ENGINE_SHA256 : ENGINE_SHA256;

  if (b.rec.size_bytes > MAX_ENGINE_FILE_BYTES || r.rec.size_bytes > MAX_ENGINE_FILE_BYTES) {
    return fail(422, REFUSAL.PAIR_SIZE_UNSUPPORTED);
  }

  if (![b, r].every(function (x) { return ifcStore.geometryInputAllowed(x.rec.file_sha256, storeDir, projectId, "comparison"); })) {
    return fail(403, "INPUT_NOT_AUTHORIZED");
  }

  const bo = loadObject(storeDir, projectId, b.rec);
  if (!bo.ok) return bo;
  const ro = loadObject(storeDir, projectId, r.rec);
  if (!ro.ok) return ro;

  // The same ordered pair compared by the same engine is the same comparison. The saved one is opened, so that everything bound to its
  // identity (findings, programmes, selections) stays attached. Comparing again used to create an empty twin.
  const same = savedFor(storeDir, projectId, { baseline: [b.rec.revision_id, b.rec.file_sha256], revised: [r.rec.revision_id, r.rec.file_sha256], engine_sha256: engineSha });
  if (same) return { ok: true, status: 200, record: same, reused: true };

  const python = resolvePython();
  if (!python) return fail(503, REFUSAL.COMPUTATIONAL_DEPENDENCY_MISSING);
  if (!engineIntact(engineScript, engineSha) || (isIfc4 && !ifc4DepsIntact())) return fail(503, REFUSAL.ENGINE_INTEGRITY_MISMATCH);

  const base = Object.assign({}, b.rec, { revision_id: body.baseline_revision_id });
  const rev = Object.assign({}, r.rec, { revision_id: body.revised_revision_id });
  const run = await exclusive(async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-cmp-"));
    try {
      fs.writeFileSync(path.join(dir, "baseline.ifc"), bo.bytes);
      fs.writeFileSync(path.join(dir, "revised.ifc"), ro.bytes);
      return await runEngine(python, dir, String(b.rec.original_filename), String(r.rec.original_filename), engineScript);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  if (!run.ok) return run;
  const invalid = validateOutput(run.output, base, rev);
  if (invalid) return invalid;

  const meshes = validateMeshes(run.output, run.output.rows);
  if (!meshes.ok) return meshes;

  const assessmentId = "CMP-" + crypto.randomBytes(16).toString("hex");
  const record = buildRecord(projectId, base, rev, run.output, assessmentId, nowUtc);
  const dirOut = assessmentDir(storeDir, projectId);
  fs.mkdirSync(dirOut, { recursive: true });
  // Mesh sidecar is written first; the assessment record is the commit marker (written last).
  writeAtomic(path.join(dirOut, assessmentId + ".mesh.json"),
    { schema: MESH_STORE_SCHEMA, assessment_id: assessmentId, original: meshes.sides.original, revised: meshes.sides.revised });
  writeAtomic(path.join(dirOut, assessmentId + ".json"), record);
  return { ok: true, status: 201, record: record };
}

function hasResults(storeDir, projectId, id) { return fs.existsSync(path.join(storeDir, projectId, "scheduling", id)); }
// Saved comparison of exactly this pair and engine, with its mesh: the one that carries results, else the earliest.
function savedFor(storeDir, projectId, key) {
  const l = listAssessments(storeDir, projectId);
  if (!l.ok) return null;
  const hits = l.assessments.map(function (a) { return readAssessment(storeDir, projectId, a.assessment_id).record; }).filter(function (c) {
    return c.execution && c.execution.status === "COMPLETED" && c.engine && c.engine.script_sha256 === key.engine_sha256 &&
      c.baseline.revision_id === key.baseline[0] && c.baseline.file_sha256 === key.baseline[1] && c.revised.revision_id === key.revised[0] && c.revised.file_sha256 === key.revised[1] &&
      fs.existsSync(path.join(assessmentDir(storeDir, projectId), c.assessment_id + ".mesh.json"));
  });
  const rank = function (c) { return (hasResults(storeDir, projectId, c.assessment_id) ? "0" : "1") + c.computed_utc; };
  return hits.sort(function (x, y) { return rank(x) < rank(y) ? -1 : 1; })[0] || null;
}

function listAssessments(storeDir, projectId) {
  if (typeof projectId !== "string" || !PROJECT_RE.test(projectId)) return fail(400, REFUSAL.PROJECT_ID_INVALID);
  const dirOut = assessmentDir(storeDir, projectId);
  if (!fs.existsSync(dirOut)) return { ok: true, assessments: [] };
  // Only assessment records (CMP-<32 hex>.json). Mesh sidecars (.mesh.json) and temporary files are not assessments.
  const rows = [];
  for (const f of fs.readdirSync(dirOut)) {
    if (!/^CMP-[0-9a-f]{32}\.json$/.test(f)) continue;
    let rec;
    try { rec = JSON.parse(fs.readFileSync(path.join(dirOut, f), "utf8")); } catch (e) { continue; }
    if (!rec || rec.schema !== ASSESSMENT_SCHEMA || !rec.baseline || !rec.revised || !rec.result) continue;
    rows.push({ assessment_id: rec.assessment_id, computed_utc: rec.computed_utc, baseline: rec.baseline.revision_id,
      revised: rec.revised.revision_id, baseline_filename: rec.baseline.original_filename, revised_filename: rec.revised.original_filename, counts: rec.result.counts,
      has_results: hasResults(storeDir, projectId, rec.assessment_id) });
  }
  return { ok: true, assessments: rows };
}

function readAssessment(storeDir, projectId, assessmentId) {
  if (typeof projectId !== "string" || !PROJECT_RE.test(projectId)) return fail(400, REFUSAL.PROJECT_ID_INVALID);
  if (typeof assessmentId !== "string" || !ASSESSMENT_ID_RE.test(assessmentId)) return fail(404, REFUSAL.ASSESSMENT_NOT_FOUND);
  const p = path.join(assessmentDir(storeDir, projectId), assessmentId + ".json");
  if (!fs.existsSync(p)) return fail(404, REFUSAL.ASSESSMENT_NOT_FOUND);
  return { ok: true, record: JSON.parse(fs.readFileSync(p, "utf8")) };
}

function writeAtomic(target, obj) {
  const tmp = target + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, target);
}

// Validates the engine's native per-element meshes against the saved rows. Keys must be GlobalIds from the rows,
// vertices finite [x,y,z] triples, faces zero-based integer triples inside the vertex list. Nothing is invented.
function validateMeshes(out, rows) {
  const gids = new Set((rows || []).map(function (r) { return r.global_id; }));
  const sides = {};
  for (const side of ["original", "revised"]) {
    const m = out.meshes && out.meshes[side];
    if (!m || typeof m !== "object" || Array.isArray(m)) return fail(502, REFUSAL.MESH_INVALID);
    const clean = {};
    for (const gid of Object.keys(m)) {
      if (!gids.has(gid)) return fail(502, REFUSAL.MESH_INVALID);
      const e = m[gid];
      if (!e || !Array.isArray(e.vertices) || !Array.isArray(e.faces)) return fail(502, REFUSAL.MESH_INVALID);
      for (const v of e.vertices) {
        if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) return fail(502, REFUSAL.MESH_INVALID);
      }
      for (const f of e.faces) {
        if (!Array.isArray(f) || f.length !== 3 || !f.every(function (i) { return Number.isInteger(i) && i >= 0 && i < e.vertices.length; })) {
          return fail(502, REFUSAL.MESH_INVALID);
        }
      }
      clean[gid] = { vertices: e.vertices, faces: e.faces };
    }
    sides[side] = clean;
  }
  return { ok: true, sides: sides };
}

const MESH_SIDES = { baseline: "original", revised: "revised" };

// Public: GET .../comparisons/:assessment_id/mesh?side=baseline|revised. Reads the stored pair named by the saved
// assessment. The client sends no paths or hashes. Elements without a mesh are listed as unresolved, not invented.
function readMesh(storeDir, projectId, assessmentId, side) {
  if (!Object.prototype.hasOwnProperty.call(MESH_SIDES, side)) return fail(400, REFUSAL.SIDE_INVALID);
  const a = readAssessment(storeDir, projectId, assessmentId);
  if (!a.ok) return a;
  const rec = a.record;
  const sp = path.join(assessmentDir(storeDir, projectId), assessmentId + ".mesh.json");
  if (!fs.existsSync(sp)) return fail(404, REFUSAL.MESH_NOT_STORED);
  const stored = JSON.parse(fs.readFileSync(sp, "utf8"));
  if (stored.schema !== MESH_STORE_SCHEMA || stored.assessment_id !== assessmentId) return fail(500, REFUSAL.MESH_INVALID);
  const key = MESH_SIDES[side];
  const meta = side === "baseline" ? rec.baseline : rec.revised;
  const meshes = stored[key];
  const unresolved = rec.result.rows.map(function (r) { return r.global_id; })
    .filter(function (g) { return !Object.prototype.hasOwnProperty.call(meshes, g); });
  return {
    ok: true,
    record: {
      schema: MESH_SCHEMA,
      assessment_id: assessmentId,
      project_id: projectId,
      side: side,
      revision_id: meta.revision_id,
      file_sha256: meta.file_sha256,
      units: "m",
      coordinate_frame: "engine world coordinates: shape matrix applied to the IfcOpenShell triangulation (compare_ifc.py body_data); metres",
      meshes: meshes,
      unresolved_global_ids: unresolved,
      limitations: rec.limitations,
      scope: rec.eligibility.scope,
      real_project_eligible: rec.eligibility.real_project_eligible,
      analysis_scope: rec.result.analysis_scope,
    },
  };
}

const ENGINE_SHAS = Object.freeze({ IFC2X3: ENGINE_SHA256, IFC4: IFC4_ENGINE_SHA256 });
module.exports = { resultIdentitySha256, compareRevisions, listAssessments, readAssessment, readMesh, REFUSAL, ENGINE_SHA256, IFC4_ENGINE_SHA256, ENGINE_SHAS, ENGINE_ID, validateOutput, validateMeshes };
