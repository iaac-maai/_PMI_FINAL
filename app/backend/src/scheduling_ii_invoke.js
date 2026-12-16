"use strict";
// Node side of the scheduling bridge (R01.1.1, Claude 11). DISABLED unless PMI_SCHEDULING_ENABLED=1 and the
// orchestration package directory and Python interpreter are configured. Spawns scheduling_ii_bridge.py with
// -I -B, one JSON request on stdin, one JSON line on stdout. Errors are returned as machine-readable codes and never throw.
// Computational refusals (status REFUSED, exit 0) are kept separate from worker failures (PROCESS_FAILURE).
const path = require("node:path");
const { spawn } = require("node:child_process");
const scheduling = require("./scheduling_adapter.js");

const BRIDGE = path.join(__dirname, "scheduling_ii_bridge.py");
const TIMEOUT_MS = 60000;
const MAX_OUT = 8 * 1024 * 1024;
const ACTIONS = ["classify", "assess", "select", "stale"];

function pythonPath() { return process.env.PMI_SCHEDULING_PYTHON || process.env.PMI_COMPARE_PYTHON || null; }

// Runs one action. Resolves to { kind: "RESULT" | "PROCESS_FAILURE" | "DISABLED" | "CONFIG_MISSING", ... }.
function invokeBridge(action, request, opts) {
  return new Promise(function (resolve) {
    if (!scheduling.ENABLED) return resolve({ kind: "DISABLED", reason_code: "SCHEDULING_DISABLED" });
    if (ACTIONS.indexOf(action) < 0) return resolve({ kind: "PROCESS_FAILURE", reason_code: "UNKNOWN_ACTION" });
    if (!request || typeof request !== "object" || Array.isArray(request)) return resolve({ kind: "PROCESS_FAILURE", reason_code: "REQUEST_NOT_OBJECT" });
    const py = pythonPath();
    const orch = process.env.PMI_ORCHESTRATION_DIR || null;
    if (!py) return resolve({ kind: "CONFIG_MISSING", reason_code: "PYTHON_NOT_CONFIGURED" });
    if (!orch) return resolve({ kind: "CONFIG_MISSING", reason_code: "ORCHESTRATION_DIR_NOT_CONFIGURED" });
    let body;
    try { body = JSON.stringify(request); } catch (e) { return resolve({ kind: "PROCESS_FAILURE", reason_code: "REQUEST_NOT_SERIALISABLE" }); }
    const env = { PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1", PMI_ORCH_PACKAGE_DIR: orch, SYSTEMROOT: process.env.SYSTEMROOT || "" };
    if (process.env.PMI_ENGINES_DIR) env.PMI_ENGINES_DIR = process.env.PMI_ENGINES_DIR;
    if (process.env.PMI_REFERENCE_ALLOW_SYNTHETIC_REGISTRY === "1") env.PMI_REFERENCE_ALLOW_SYNTHETIC_REGISTRY = "1";
    if (process.env.PMI_SOLVER_TIME_LIMIT) env.PMI_SOLVER_TIME_LIMIT = process.env.PMI_SOLVER_TIME_LIMIT;
    let child;
    try { child = spawn(py, ["-I", "-B", BRIDGE, action], { windowsHide: true, env: env }); }
    catch (e) { return resolve({ kind: "PROCESS_FAILURE", reason_code: "SPAWN_FAILED" }); }
    const out = [];
    let size = 0, done = false;
    const finish = function (v) { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(function () { try { child.kill(); } catch (e) { /* ignore */ } finish({ kind: "PROCESS_FAILURE", reason_code: "BRIDGE_TIMEOUT" }); }, (opts && opts.timeoutMs) || TIMEOUT_MS);
    child.stdout.on("data", function (d) {
      size += d.length;
      if (size > MAX_OUT) { try { child.kill(); } catch (e) { /* ignore */ } return finish({ kind: "PROCESS_FAILURE", reason_code: "BRIDGE_OUTPUT_TOO_LARGE" }); }
      out.push(d);
    });
    child.stderr.on("data", function () { /* logs only; not returned to clients */ });
    child.on("error", function () { finish({ kind: "PROCESS_FAILURE", reason_code: "SPAWN_FAILED" }); });
    child.on("close", function (code) {
      if (done) return;
      let parsed = null;
      try { parsed = JSON.parse(Buffer.concat(out).toString("utf8")); } catch (e) { parsed = null; }
      if (code === 0 && parsed && !parsed.worker_error) return finish({ kind: "RESULT", value: parsed });
      if (parsed && parsed.worker_error) return finish({ kind: "PROCESS_FAILURE", reason_code: parsed.worker_error.code, exit_code: code });
      return finish({ kind: "PROCESS_FAILURE", reason_code: "BRIDGE_OUTPUT_NOT_JSON", exit_code: code });
    });
    child.stdin.on("error", function () { /* reported through close */ });
    child.stdin.end(body);
  });
}

// Classify only (kept for the Information Intelligence mapping).
function invokeIiBridge(request) { return invokeBridge("classify", request); }

module.exports = { invokeBridge, invokeIiBridge, BRIDGE, ACTIONS };
