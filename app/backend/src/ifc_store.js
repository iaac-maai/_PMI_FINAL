"use strict";
/*
 * IFC ingestion store (Claude 11). Preservation only.
 *
 * - Validates the uploaded bytes at the STEP/IFC header level and refuses clearly invalid input with a closed reason code.
 * - Preserves the original bytes exactly, addressed by their SHA-256.
 * - Records baseline and revised revisions in an append-only history per project.
 * - Does NOT run any geometry, quantity or engineering computation. The R05 engine is not called here.
 *   A valid upload establishes no geometry, quantity or engineering qualification.
 *
 * Store layout: <storeDir>/<project_id>/revisions.json and <storeDir>/<project_id>/objects/<sha256>.ifc
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const HISTORY_SCHEMA = "pmi-ifc-revisions/1";
const PROJECT_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ROLES = ["baseline", "revised"];
const MAX_IFC_BYTES = 50 * 1024 * 1024;

const REFUSAL = {
  IFC_EMPTY: "IFC_EMPTY",
  IFC_TOO_LARGE: "IFC_TOO_LARGE",
  IFC_HEADER_INVALID: "IFC_HEADER_INVALID",
  IFC_SCHEMA_NOT_FOUND: "IFC_SCHEMA_NOT_FOUND",
  IFC_TRUNCATED: "IFC_TRUNCATED",
  IFC_PROJECT_NOT_FOUND: "IFC_PROJECT_NOT_FOUND",
  PROJECT_ID_INVALID: "PROJECT_ID_INVALID",
  ROLE_INVALID: "ROLE_INVALID",
  FILENAME_INVALID: "FILENAME_INVALID",
  BASELINE_REQUIRED: "BASELINE_REQUIRED",
  SCHEMA_MISMATCH: "SCHEMA_MISMATCH",
  PROJECT_MISMATCH: "PROJECT_MISMATCH",
};

function sha256Hex(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

// Header-level validation. Returns { ok, reason_code, ifc_schema, ifc_project_global_id }.
// The engine performs full validation later; this layer only refuses input that is plainly not an IFC STEP file.
function validateIfcBytes(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) return { ok: false, reason_code: REFUSAL.IFC_EMPTY };
  if (bytes.length > MAX_IFC_BYTES) return { ok: false, reason_code: REFUSAL.IFC_TOO_LARGE };
  const text = bytes.toString("latin1"); // byte-preserving scan; STEP keywords are ASCII
  const head = text.replace(/^﻿/, "").trimStart();
  if (!head.startsWith("ISO-10303-21;")) return { ok: false, reason_code: REFUSAL.IFC_HEADER_INVALID };
  const schemaMatch = text.match(/FILE_SCHEMA\s*\(\s*\(\s*'(IFC[^']*)'/);
  if (!schemaMatch) return { ok: false, reason_code: REFUSAL.IFC_SCHEMA_NOT_FOUND };
  if (!/ENDSEC\s*;/.test(text) || !/END-ISO-10303-21\s*;/.test(text)) return { ok: false, reason_code: REFUSAL.IFC_TRUNCATED };
  const projectMatch = text.match(/=\s*IFCPROJECT\s*\(\s*'([^']+)'/);
  if (!projectMatch) return { ok: false, reason_code: REFUSAL.IFC_PROJECT_NOT_FOUND };
  return { ok: true, reason_code: null, ifc_schema: schemaMatch[1], ifc_project_global_id: projectMatch[1] };
}

function sanitizeFilename(name) {
  if (typeof name !== "string") return null;
  const base = path.basename(name.replace(/\\/g, "/"));
  if (!base || base.length > 255 || /[\u0000-\u001f]/.test(base)) return null;
  return base;
}

function projectDir(storeDir, projectId) {
  return path.join(storeDir, projectId);
}

function readHistory(storeDir, projectId) {
  const p = path.join(projectDir(storeDir, projectId), "revisions.json");
  if (!fs.existsSync(p)) return { schema: HISTORY_SCHEMA, project_id: projectId, revisions: [] };
  const h = JSON.parse(fs.readFileSync(p, "utf8"));
  if (!h || h.schema !== HISTORY_SCHEMA || !Array.isArray(h.revisions)) throw new Error("ifc history is malformed");
  return h;
}

// Audit trail of upload attempts that did not create a revision (duplicates, refused restorations). Append-only.
function appendAttempt(storeDir, projectId, entry) {
  const dir = projectDir(storeDir, projectId);
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, "upload_attempts.jsonl"), JSON.stringify(entry) + "\n");
}

// Windows refuses a rename while another process holds the target open for reading (EPERM/EBUSY).
// Retry briefly; the caller turns a final failure into a refusal rather than an uncaught exception.
function writeFileAtomic(target, data) {
  const tmp = target + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(tmp, data);
  const sab = new SharedArrayBuffer(4);
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(tmp, target); return; }
    catch (e) {
      if ((e.code !== "EPERM" && e.code !== "EBUSY") || attempt >= 50) { try { fs.unlinkSync(tmp); } catch (x) { /* tmp cleanup best effort */ } throw e; }
      Atomics.wait(new Int32Array(sab), 0, 0, 10);
    }
  }
}

// Stores one uploaded IFC. Returns { ok:true, revision, history_length } or { ok:false, status, reason_code }.
// status is the HTTP status the route should use: 422 for refusals of content, 400 for malformed parameters.
function storeRevision(storeDir, input, nowUtc) {
  const projectId = input && input.project_id;
  if (typeof projectId !== "string" || !PROJECT_RE.test(projectId)) return { ok: false, status: 400, reason_code: REFUSAL.PROJECT_ID_INVALID };
  const role = input.role;
  if (!ROLES.includes(role)) return { ok: false, status: 400, reason_code: REFUSAL.ROLE_INVALID };
  const filename = sanitizeFilename(input.filename);
  if (!filename) return { ok: false, status: 400, reason_code: REFUSAL.FILENAME_INVALID };
  const bytes = input.bytes;

  const v = validateIfcBytes(bytes);
  if (!v.ok) return { ok: false, status: 422, reason_code: v.reason_code };

  const history = readHistory(storeDir, projectId);
  const baselines = history.revisions.filter(function (r) { return r.role === "baseline"; });
  let parent = null;
  if (role === "revised") {
    if (baselines.length === 0) return { ok: false, status: 422, reason_code: REFUSAL.BASELINE_REQUIRED };
    parent = latestPair(storeDir, projectId).baseline; // the baseline that is open now, which may be an earlier one
    if (parent.ifc_schema !== v.ifc_schema) return { ok: false, status: 422, reason_code: REFUSAL.SCHEMA_MISMATCH };
    if (parent.ifc_project_global_id !== v.ifc_project_global_id) return { ok: false, status: 422, reason_code: REFUSAL.PROJECT_MISMATCH };
  }

  const sha = sha256Hex(bytes);
  const auditBase = { project_id: projectId, role: role, attempted_file_sha256: sha, attempt_utc: nowUtc || null, uploader: input.uploader || null };
  // D1: identical content to the current (latest) revision of this project is not a new revision.
  // The attempt is recorded in the project audit file; nothing is written to revisions.json or objects/.
  const latest = history.revisions.length ? history.revisions[history.revisions.length - 1] : null;
  if (latest && latest.file_sha256 === sha) {
    try { appendAttempt(storeDir, projectId, Object.assign({ outcome: "DUPLICATE_CONTENT", matched_revision_id: latest.revision_id }, auditBase)); }
    catch (e) { return { ok: false, status: 503, reason_code: "AUDIT_STORE_UNAVAILABLE" }; }
    return { ok: true, duplicate: true, revision: latest, history_length: history.revisions.length };
  }
  // D1: content equal to an older revision but not the current one is a restoration. It must be an explicit operation.
  if (history.revisions.some(function (r) { return r.file_sha256 === sha; })) {
    try { appendAttempt(storeDir, projectId, Object.assign({ outcome: "RESTORATION_REFUSED" }, auditBase)); }
    catch (e) { return { ok: false, status: 503, reason_code: "AUDIT_STORE_UNAVAILABLE" }; }
    return { ok: false, status: 409, reason_code: "RESTORATION_REQUIRES_EXPLICIT_OPERATION" };
  }
  // Serialise the read-modify-write of revisions.json across processes. An existing lock refuses rather than waits.
  const lockPath = path.join(projectDir(storeDir, projectId), "revisions.lock");
  fs.mkdirSync(projectDir(storeDir, projectId), { recursive: true });
  let lockFd = null;
  try { lockFd = fs.openSync(lockPath, "wx"); }
  catch (e) { return { ok: false, status: 409, reason_code: "STORE_BUSY" }; }
  try {
    return commitRevision(storeDir, projectId, input, history, { sha: sha, bytes: bytes, filename: filename, role: role, parent: parent, v: v, nowUtc: nowUtc });
  } catch (e) {
    return { ok: false, status: 503, reason_code: "STORE_WRITE_FAILED" };
  } finally {
    fs.closeSync(lockFd);
    try { fs.unlinkSync(lockPath); } catch (e) { /* lock removal failure is reported by the next upload as STORE_BUSY */ }
  }
}

// Writes the object and the new revision. Called only while revisions.lock is held.
function commitRevision(storeDir, projectId, input, history, c) {
  const sha = c.sha, bytes = c.bytes, filename = c.filename, role = c.role, parent = c.parent, v = c.v, nowUtc = c.nowUtc;
  // Re-read under the lock: another process may have stored a revision since this request began.
  const fresh = readHistory(storeDir, projectId);
  if (fresh.revisions.length !== history.revisions.length) return { ok: false, status: 409, reason_code: "STORE_CHANGED_RETRY" };
  const objDir = path.join(projectDir(storeDir, projectId), "objects");
  fs.mkdirSync(objDir, { recursive: true });
  const objPath = path.join(objDir, sha + ".ifc");
  if (!fs.existsSync(objPath)) writeFileAtomic(objPath, bytes); // identical bytes are stored once

  const seq = history.revisions.length + 1;
  const revision = {
    seq: seq,
    revision_id: "REV-" + String(seq).padStart(4, "0"),
    role: role,
    file_sha256: sha,
    size_bytes: bytes.length,
    original_filename: filename,
    ifc_schema: v.ifc_schema,
    ifc_project_global_id: v.ifc_project_global_id,
    uploaded_utc: nowUtc,
    parent_file_sha256: parent ? parent.file_sha256 : null,
    engine_revision_id: null, // not assigned: the R05 engine has not been run on this upload
  };
  history.revisions.push(revision);
  writeFileAtomic(path.join(projectDir(storeDir, projectId), "revisions.json"), JSON.stringify(history, null, 2));
  // A new revision becomes the active one, also when it belongs to a reopened earlier baseline.
  const own = role === "revised" ? history.revisions.find(function (r) { return r.role === "baseline" && r.file_sha256 === parent.file_sha256; }) : null;
  if (own) writeChoice(storeDir, projectId, own.revision_id, revision.revision_id, nowUtc);
  else fs.rmSync(activePath(storeDir, projectId), { force: true });
  return { ok: true, revision: revision, history_length: history.revisions.length };
}

function listRevisions(storeDir, projectId) {
  if (typeof projectId !== "string" || !PROJECT_RE.test(projectId)) return { ok: false, status: 400, reason_code: REFUSAL.PROJECT_ID_INVALID };
  return { ok: true, history: readHistory(storeDir, projectId) };
}

// Reserve a server-owned project identity before any model or engine is needed.
function createProject(storeDir, name) {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 160) {
    return { ok: false, status: 400, reason_code: "PROJECT_NAME_INVALID" };
  }
  const projectId = "P-" + crypto.randomUUID();
  const project = { project_id: projectId, name: name.trim(), revision_count: 0 };
  try {
    fs.mkdirSync(storeDir, { recursive: true });
    const dir = projectDir(storeDir, projectId);
    fs.mkdirSync(dir);
    writeFileAtomic(path.join(dir, "project.json"), JSON.stringify(project));
  } catch (e) {
    return { ok: false, status: 503, reason_code: "PROJECT_STORE_UNAVAILABLE" };
  }
  return { ok: true, project };
}

// Include new projects as well as legacy projects created by their first upload.
function listProjects(storeDir) {
  if (!fs.existsSync(storeDir)) return { ok: true, projects: [] };
  const out = [];
  for (const name of fs.readdirSync(storeDir).sort()) {
    if (!PROJECT_RE.test(name)) continue;
    const dir = path.join(storeDir, name);
    if (!fs.statSync(dir).isDirectory()) continue;
    const metadata = path.join(dir, "project.json");
    if (!fs.existsSync(metadata) && !fs.existsSync(path.join(dir, "revisions.json"))) continue;
    try {
      const history = readHistory(storeDir, name);
      const project = { project_id: name, revision_count: history.revisions.length };
      if (fs.existsSync(metadata)) {
        const saved = JSON.parse(fs.readFileSync(metadata, "utf8"));
        if (saved.project_id === name && typeof saved.name === "string") project.name = saved.name;
      }
      out.push(project);
    } catch (e) { continue; }
  }
  return { ok: true, projects: out };
}

// A project may hold several baselines, each with its revisions. Without a choice the active pair is the newest baseline and its newest revision.
// active_pair.json names another stored pair that a person reopened. A new baseline removes the choice; a new revision belongs to the active baseline.
const activePath = function (storeDir, projectId) { return path.join(projectDir(storeDir, projectId), "active_pair.json"); };
const revisionsOf = function (h, baseline) {
  return h.revisions.filter(function (r) { return r.role === "revised" && r.seq > baseline.seq && (!r.parent_file_sha256 || r.parent_file_sha256 === baseline.file_sha256); });
};
function chosenPair(storeDir, projectId, h) {
  try {
    const a = JSON.parse(fs.readFileSync(activePath(storeDir, projectId), "utf8"));
    if (a.schema !== "pmi-active-pair/1") return null;
    const baseline = h.revisions.find(function (r) { return r.role === "baseline" && r.revision_id === a.baseline_revision_id; });
    const revised = baseline && revisionsOf(h, baseline).find(function (r) { return r.revision_id === a.revised_revision_id; });
    return revised ? { baseline: baseline, revised: revised } : null;
  } catch (e) { return null; }
}
const writeChoice = function (storeDir, projectId, baselineId, revisedId, nowUtc) {
  writeFileAtomic(activePath(storeDir, projectId), JSON.stringify({ schema: "pmi-active-pair/1", baseline_revision_id: baselineId, revised_revision_id: revisedId, activated_utc: nowUtc || null }));
};
// record: a saved comparison. Only the choice is written; revisions, comparisons, programmes and decisions stay as they are.
// Both files must be the stored ones the comparison was made from. Its results still pass every identity check when they are read.
function activatePair(storeDir, projectId, record, nowUtc) {
  const now = latestPair(storeDir, projectId);
  if (!now.ok) return now;
  const h = readHistory(storeDir, projectId);
  const b = h.revisions.find(function (x) { return x.revision_id === record.baseline.revision_id; }), r = h.revisions.find(function (x) { return x.revision_id === record.revised.revision_id; });
  if (!b || b.role !== "baseline" || b.file_sha256 !== record.baseline.file_sha256 || !r || r.file_sha256 !== record.revised.file_sha256 ||
      !revisionsOf(h, b).includes(r)) return { ok: false, status: 409, reason_code: "COMPARISON_NOT_ACTIVATABLE" };
  writeChoice(storeDir, projectId, b.revision_id, r.revision_id, nowUtc);
  return latestPair(storeDir, projectId);
}

// The active baseline and revision (read-only; no computation). newest_baseline_revision_id differs from the baseline when an earlier one is open.
function latestPair(storeDir, projectId) {
  if (typeof projectId !== "string" || !PROJECT_RE.test(projectId)) return { ok: false, status: 400, reason_code: REFUSAL.PROJECT_ID_INVALID };
  const h = readHistory(storeDir, projectId);
  const baselines = h.revisions.filter(function (r) { return r.role === "baseline"; });
  if (baselines.length === 0) return { ok: true, project_id: projectId, baseline: null, revised: null, reason_code: REFUSAL.BASELINE_REQUIRED };
  const newest = baselines[baselines.length - 1], chosen = chosenPair(storeDir, projectId, h);
  const baseline = chosen ? chosen.baseline : newest, after = revisionsOf(h, baseline);
  const revised = chosen ? chosen.revised : after.length ? after[after.length - 1] : null;
  return { ok: true, project_id: projectId, baseline: baseline, revised: revised, newest_baseline_revision_id: newest.revision_id, reason_code: revised ? null : "REVISED_REQUIRED" };
}

// D2/D3/D4: current applicability of a saved comparison, by content identity (file_sha256) against the active pair.
// The stored record is never changed. CURRENT = its baseline and revised content match the active pair.
function comparisonCurrency(storeDir, projectId, record, engineShas) {
  const pair = latestPair(storeDir, projectId);
  // Contract "Current state values": STALE means a bound key no longer matches the active revision.
  // With no active pair, the bound keys cannot match, so the result is STALE with a reason, not a separate state.
  if (!pair.ok || !pair.baseline || !pair.revised) {
    return {
      state: "STALE",
      reason: "REVISION_SUPERSEDED",
      active_baseline_revision_id: pair.baseline ? pair.baseline.revision_id : null,
      active_revised_revision_id: null,
    };
  }
  // UNAVAILABLE: the result cannot be recomputed from the active inputs (contract §3). An active input object is missing.
  const pdir = projectDir(storeDir, projectId);
  const missing = [pair.baseline, pair.revised].filter(function (r) {
    return !fs.existsSync(path.join(pdir, "objects", r.file_sha256 + ".ifc"));
  });
  if (missing.length) {
    return { state: "UNAVAILABLE", reason: "ACTIVE_INPUT_OBJECT_MISSING", active_baseline_revision_id: pair.baseline.revision_id, active_revised_revision_id: pair.revised.revision_id };
  }
  const same = record.baseline.file_sha256 === pair.baseline.file_sha256 && record.revised.file_sha256 === pair.revised.file_sha256;
  // Engine identity: the record's engine must be the active engine constant for the pair's layer (IFC2X3 or IFC4).
  const rev = readHistory(storeDir, projectId).revisions.find(function (r) { return r.revision_id === record.revised.revision_id; });
  const layer = rev ? rev.ifc_schema : null;
  const activeEngine = engineShas && layer ? engineShas[layer] || null : null;
  const engineSha = record.engine ? record.engine.script_sha256 : null;
  const engineMatches = !!activeEngine && engineSha === activeEngine;
  // Identity over the ordered pair, the engine script hash and the engine version (the record's own engine identity).
  const identity = crypto.createHash("sha256").update(JSON.stringify({
    baseline: [record.baseline.revision_id, record.baseline.file_sha256],
    engine_sha256: engineSha,
    engine_version: record.engine ? record.engine.identity : null,
    revised: [record.revised.revision_id, record.revised.file_sha256],
  }), "utf8").digest("hex");
  return {
    state: same && engineMatches ? "CURRENT" : "STALE",
    reason: !same ? "REVISION_SUPERSEDED" : (engineMatches ? null : "ENGINE_CHANGED"),
    layer: layer,
    engine_sha256_recorded: engineSha,
    engine_sha256_active: activeEngine,
    result_identity_sha256: identity,
    active_baseline_revision_id: pair.baseline.revision_id,
    active_revised_revision_id: pair.revised.revision_id,
    active_revised_file_sha256: pair.revised.file_sha256,
  };
}

// Geometry workers may be limited to named inputs. PMI_GEOMETRY_ALLOWLIST is server configuration: a JSON file
// { "allowed": [{ "sha256", "name", "authority" }] }. Unset = no list. Set but unreadable = nothing is allowed.
// A person's answer in the browser (file_authorization.js) comes first: it can also withdraw an entry of that list.
function geometryInputAllowed(sha, storeDir, projectId, scope) { return require("./file_authorization.js").allowed(storeDir, projectId, sha, scope || "geometry"); }

// Per-revision visualisation mesh: finds the stored revision, runs the single-revision runner on its stored object
// (read-only) and returns its mesh. Visualisation only; not an engineering or comparison result.
function revisionMesh(storeDir, projectId, revisionId, cfg) {
  return new Promise(function (resolve) {
    if (typeof projectId !== "string" || !PROJECT_RE.test(projectId)) return resolve({ ok: false, status: 400, reason_code: REFUSAL.PROJECT_ID_INVALID });
    if (typeof revisionId !== "string" || !/^REV-\d{4}$/.test(revisionId)) return resolve({ ok: false, status: 400, reason_code: "REVISION_ID_INVALID" });
    let h;
    try { h = readHistory(storeDir, projectId); } catch (e) { return resolve({ ok: false, status: 500, reason_code: "IFC_HISTORY_UNREADABLE" }); }
    const rev = h.revisions.find(function (r) { return r.revision_id === revisionId; });
    if (!rev) return resolve({ ok: false, status: 404, reason_code: "REVISION_NOT_FOUND" });
    // Explicit refusal until an IFC4-capable single-revision geometry worker is verified (lead decision, Option B).
    // The IFC2X3-only runner must not be called on IFC4 objects; it previously failed opaquely as MESH_RUNNER_FAILED.
    // IFC4 is served only when a hash-pinned IFC4 single-revision runner is configured (P0 correction, Claude 11 integration).
    // Without it, IFC4 stays refused with SCHEMA_UNSUPPORTED. IFC2X3 always uses the existing runner.
    const isIfc4 = rev.ifc_schema === "IFC4";
    if (rev.ifc_schema !== "IFC2X3" && !(isIfc4 && cfg && cfg.ifc4Runner && cfg.ifc4EngineDir)) return resolve({ ok: false, status: 422, reason_code: "SCHEMA_UNSUPPORTED" });
    const runnerPath = isIfc4 ? cfg.ifc4Runner : cfg.runner;
    if (isIfc4 && cfg.ifc4RunnerSha256) {
      let actualRunner = null;
      try { actualRunner = sha256Hex(fs.readFileSync(runnerPath)); } catch (e) { return resolve({ ok: false, status: 500, reason_code: "RUNNER_UNREADABLE" }); }
      if (actualRunner !== cfg.ifc4RunnerSha256) return resolve({ ok: false, status: 500, reason_code: "RUNNER_IDENTITY_MISMATCH" });
    }
    if (!geometryInputAllowed(rev.file_sha256, storeDir, projectId)) return resolve({ ok: false, status: 403, reason_code: "INPUT_NOT_AUTHORIZED" });
    const obj = path.join(projectDir(storeDir, projectId), "objects", rev.file_sha256 + ".ifc");
    if (!fs.existsSync(obj)) return resolve({ ok: false, status: 500, reason_code: "OBJECT_MISSING" });
    const { execFile } = require("node:child_process");
    // IFC4 runner contract (Claude 3, run_native_single_mesh.py; --engine-dir holds both pinned engines): exit 2 = input refused (422 INPUT_REFUSED);
    // exit 3 = pin mismatch or internal failure (500). Never partial output. IFC2X3 keeps its original argument list.
    const args = isIfc4
      ? ["-I", "-B", runnerPath, obj, "--engine-dir", cfg.ifc4EngineDir]
      : ["-I", "-B", runnerPath, obj, "--engine-dir", cfg.engineDir];
    execFile(cfg.python, args,
      { timeout: 120000, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, function (err, stdout) {
        if (err) {
          if (isIfc4 && err.code === 2) return resolve({ ok: false, status: 422, reason_code: "INPUT_REFUSED" });
          return resolve({ ok: false, status: 500, reason_code: "MESH_RUNNER_FAILED" });
        }
        let mesh;
        try { mesh = JSON.parse(stdout); } catch (e) { return resolve({ ok: false, status: 500, reason_code: "MESH_OUTPUT_INVALID" }); }
        if (mesh.sha256 !== rev.file_sha256) return resolve({ ok: false, status: 500, reason_code: "MESH_HASH_MISMATCH" });
        resolve({ ok: true, record: {
          status: "ok", scope: "visualisation_only", real_project_eligible: false,
          project_id: projectId, revision_id: rev.revision_id, role: rev.role, file_sha256: rev.file_sha256,
          elements: mesh.elements, geometry_failures: mesh.geometry_failures, triangles: mesh.triangles,
          meshes: mesh.meshes,
        } });
      });
  });
}

module.exports = { createProject, storeRevision, listRevisions, listProjects, latestPair, activatePair, comparisonCurrency, geometryInputAllowed, revisionMesh, validateIfcBytes, sha256Hex, REFUSAL, MAX_IFC_BYTES, HISTORY_SCHEMA, DEFAULT_IFC_STORE: path.join(__dirname, "..", "data", "ifc") };
