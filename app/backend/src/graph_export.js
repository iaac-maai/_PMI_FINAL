/*
 * Graph export integration (Claude 11). Runs the vendored exporter (pmi_graph_intelligence, Ahmed's package) through
 * src/graph_bridge.py in a child process. The exporter is not modified. Its output is a STRUCTURED REPRESENTATION
 * ONLY. It is not a trained GNN, and its qualification remains PENDING. No graph is invented: a client-supplied
 * assessment is the only input, and nodes or edges without source records are not created by the exporter.
 */
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");

// Test seam: tests replace spawnImpl with a stub child. Production always uses the real spawn.
let spawnImpl = spawn;
function setSpawnForTest(fn) { spawnImpl = fn || spawn; }

const BACKEND = path.join(__dirname, "..");
const BRIDGE = path.join(__dirname, "graph_bridge.py");
const DEFAULT_PACKAGE_ROOT = path.join(BACKEND, "vendor", "PMI_Claude11_Integration_Package");
const DEFAULT_PYTHON = path.join(BACKEND, "runtime", "ii-venv", "Scripts", "python.exe");
const TIMEOUT_MS = 30000;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024; // RC15: 8 MiB was exceeded by the MALAGA comparison (OUTPUT_TOO_LARGE, HTTP 500)
const GRAPH_LABEL = "STRUCTURED REPRESENTATION ONLY — NOT A TRAINED GNN; QUALIFICATION PENDING";

function unavailable(reason, detail) {
  return { httpStatus: 503, body: { status: "unavailable", reason: reason, detail: detail || null, label: "NOT ASSESSED", note: "No graph is produced. Nothing is substituted." } };
}

function runGraphExport(assessment, opts) {
  const o = opts || {};
  const python = o.python || process.env.PMI_GRAPH_PYTHON || DEFAULT_PYTHON;
  const packageRoot = o.packageRoot || process.env.PMI_GRAPH_PACKAGE_ROOT || DEFAULT_PACKAGE_ROOT;
  if (!fs.existsSync(packageRoot)) return Promise.resolve(unavailable("PACKAGE_ROOT_MISSING"));
  if (!fs.existsSync(python)) return Promise.resolve(unavailable("INTERPRETER_MISSING"));

  return new Promise(function (resolve) {
    let child;
    try {
      child = spawnImpl(python, [BRIDGE], {
        env: Object.assign({}, process.env, {
          PMI_GRAPH_PACKAGE_ROOT: packageRoot,
          PYTHONDONTWRITEBYTECODE: "1",
          PYTHONUTF8: "1",
          PYTHONIOENCODING: "utf-8",
        }),
        windowsHide: true,
      });
    } catch (e) {
      return resolve(unavailable("SPAWN_FAILED", e.message));
    }
    // Raw bytes are accumulated and decoded once on close: a UTF-8 character split across stdout chunks stays intact,
    // and the byte cap counts bytes, not UTF-16 code units (Codex 3 finding, Claude 11 fix).
    const outChunks = [];
    let outBytes = 0;
    const errChunks = [];
    let errBytes = 0;
    let out = "";
    let err = "";
    let overflow = false;
    let settled = false;
    const finish = function (v) { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(function () {
      child.kill();
      finish({ httpStatus: 504, body: { status: "unavailable", reason: "GRAPH_TIMEOUT", label: "NOT ASSESSED" } });
    }, TIMEOUT_MS);
    child.stdout.on("data", function (c) {
      outBytes += c.length;
      if (outBytes > MAX_OUTPUT_BYTES) { overflow = true; child.kill(); return; }
      outChunks.push(c);
    });
    child.stderr.on("data", function (c) {
      if (errBytes < 4096) { errChunks.push(c.subarray(0, 4096 - errBytes)); errBytes += Math.min(c.length, 4096 - errBytes); }
    });
    child.on("error", function (e) { finish(unavailable("SPAWN_FAILED", e.message)); });
    child.on("close", function (code) {
      if (overflow) return finish({ httpStatus: 500, body: { status: "internal_error", reason: "OUTPUT_TOO_LARGE" } });
      // Strict decode: malformed UTF-8 is refused, never replaced with U+FFFD.
      try { out = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(outChunks)); }
      catch (e) { return finish({ httpStatus: 500, body: { status: "internal_error", reason: "MALFORMED_OUTPUT" } }); }
      err = Buffer.concat(errChunks).toString("utf8");
      let parsed;
      try { parsed = JSON.parse(out); } catch (e) { parsed = null; }
      if (!parsed || typeof parsed.status !== "string") {
        return finish({ httpStatus: 500, body: { status: "internal_error", reason: "BRIDGE_FAILED", exit_code: code, detail: err.slice(0, 500) } });
      }
      if (parsed.status === "ok") {
        // A success response must carry the required result object; otherwise it is refused, never returned.
        if (!parsed.graph || typeof parsed.graph !== "object" || Array.isArray(parsed.graph)) {
          return finish({ httpStatus: 500, body: { status: "internal_error", reason: "MALFORMED_WORKER_RESPONSE" } });
        }
        return finish({ httpStatus: 200, body: { status: "ok", graph: parsed.graph, label: GRAPH_LABEL } });
      }
      if (parsed.status === "invalid_input") return finish({ httpStatus: 422, body: { status: "invalid_input", errors: parsed.errors || [] } });
      if (parsed.status === "unavailable") return finish({ httpStatus: 503, body: parsed });
      return finish({ httpStatus: 500, body: { status: "internal_error", errors: parsed.errors || [] } });
    });
    child.stdin.on("error", function () { /* reported through close */ });
    child.stdin.end(JSON.stringify({ assessment: assessment }));
  });
}

module.exports = { runGraphExport, DEFAULT_PACKAGE_ROOT, GRAPH_LABEL, BRIDGE, setSpawnForTest };
