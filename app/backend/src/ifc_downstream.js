"use strict";
/*
 * Workstream B route module (Claude 11 integration of Claude 12 v4, reviewed by Claude 3).
 * GET /v1/ifc/projects/:id/comparisons/:assessment_id/impact
 *
 * Stored inputs only: the saved CMP record and the two revisions it names, read from the store by project id and
 * assessment id. No client paths, uploads, bodies or declarations. Refusals carry no partial output.
 * Construction, scheduling and cost remain UNAVAILABLE unless an eligible graph or declaration is bound (none is).
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const ifcStore = require("./ifc_store.js");
const ifcCompare = require("./ifc_compare.js");

const DOWNSTREAM_DIR = path.join(__dirname, "..", "..", "engine", "downstream");
const MODULE_PATH = path.join(DOWNSTREAM_DIR, "downstream_states.py");
const RUNNER_PATH = path.join(DOWNSTREAM_DIR, "run_downstream.py");
// Pinned full identities (Claude 3 hardening request): Claude 12 v4 module and the Claude 11 runner.
const MODULE_SHA256 = "61c4cd6b863e1670ecf944e6d40dfa50f2cda756b80c18c84b3b1d6be83d3e71";
const RUNNER_SHA256 = "b2194df2e6393bb92aab7e8940a94c82f3eb29042733993cee6241873c49df8c";
// Interpreter: set PMI_COMPARE_PYTHON to the Python of the installed environment (see scripts/).
const TIMEOUT_MS = 30000;
const MAX_STDOUT_BYTES = 8 * 1024 * 1024;
const DOWNSTREAM_SCHEMA = "pmi-ifc-downstream/1";

function fail(status, reason_code) {
  return { ok: false, status: status, reason_code: reason_code };
}

function sha256File(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

// Both the module and the runner must match their full pinned digests before anything runs.
function moduleIntact() {
  return sha256File(MODULE_PATH) === MODULE_SHA256 && sha256File(RUNNER_PATH) === RUNNER_SHA256;
}

function runPython(python, payload) {
  return new Promise(function (resolve) {
    let child;
    try {
      child = spawn(python, ["-I", "-B", RUNNER_PATH], {
        cwd: DOWNSTREAM_DIR, windowsHide: true,
        env: { PATH: process.env.PATH || "", SYSTEMROOT: process.env.SYSTEMROOT || "", PYTHONNOUSERSITE: "1", PYTHONDONTWRITEBYTECODE: "1" },
      });
    } catch (e) {
      return resolve(fail(500, "DOWNSTREAM_EXECUTION_FAILED"));
    }
    const chunks = [];
    let size = 0;
    let done = false;
    const timer = setTimeout(function () {
      if (done) return;
      done = true;
      child.kill();
      resolve(fail(408, "WORKER_TIMEOUT"));
    }, TIMEOUT_MS);
    child.stdout.on("data", function (c) {
      size += c.length;
      if (size > MAX_STDOUT_BYTES) { if (!done) { done = true; clearTimeout(timer); child.kill(); resolve(fail(502, "STORED_RESULT_INCONSISTENT")); } return; }
      chunks.push(c);
    });
    child.on("error", function () {
      if (done) return;
      done = true; clearTimeout(timer);
      resolve(fail(500, "DOWNSTREAM_EXECUTION_FAILED"));
    });
    child.on("close", function (code) {
      if (done) return;
      done = true; clearTimeout(timer);
      if (code !== 0) return resolve(fail(500, "DOWNSTREAM_EXECUTION_FAILED"));
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
        resolve({ ok: true, output: JSON.parse(text) });
      } catch (e) {
        resolve(fail(502, "DOWNSTREAM_OUTPUT_INVALID"));
      }
    });
    child.stdin.on("error", function () { /* reported through close */ });
    child.stdin.end(JSON.stringify(payload));
  });
}

// Public: returns { ok:true, record } or { ok:false, status, reason_code }. Never partial output.
async function readDownstream(storeDir, projectId, assessmentId) {
  const a = ifcCompare.readAssessment(storeDir, projectId, assessmentId);
  if (!a.ok) return a;
  const cmp = a.record;
  const h = ifcStore.listRevisions(storeDir, projectId);
  if (!h.ok) return fail(h.status, h.reason_code);
  const byId = function (id) { return h.history.revisions.find(function (r) { return r.revision_id === id; }) || null; };
  const b = byId(cmp.baseline && cmp.baseline.revision_id);
  const r = byId(cmp.revised && cmp.revised.revision_id);
  if (!b || !r) return fail(404, "REVISION_NOT_FOUND");
  const payload = {
    cmp_record: cmp,
    project_id: projectId,
    assessment_id: assessmentId,
    baseline: { revision_id: b.revision_id, file_sha256: b.file_sha256 },
    revised: { revision_id: r.revision_id, file_sha256: r.file_sha256 },
  };
  if (!moduleIntact()) return fail(503, "DOWNSTREAM_INTEGRITY_MISMATCH");
  const python = process.env.PMI_COMPARE_PYTHON || "";
  if (!python || !path.isAbsolute(python) || !fs.existsSync(python)) return fail(503, "COMPUTATIONAL_DEPENDENCY_MISSING");
  const run = await runPython(python, payload);
  if (!run.ok) return run;
  const out = run.output;
  if (!out || typeof out !== "object") return fail(502, "DOWNSTREAM_OUTPUT_INVALID");
  if (!out.ok) return fail(out.status || 500, out.reason_code || "DOWNSTREAM_EXECUTION_FAILED");
  const res = out.result;
  if (!res || res.assessment_id !== assessmentId || res.project_id !== projectId) return fail(502, "DOWNSTREAM_OUTPUT_INVALID");
  return { ok: true, record: Object.assign({ schema: DOWNSTREAM_SCHEMA }, res) };
}

module.exports = { readDownstream, MODULE_SHA256, DOWNSTREAM_SCHEMA };
