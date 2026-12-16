/*
 * Information Intelligence integration (Claude 11). Runs the delivered package (Ahmed's FINAL e18f36e) through
 * src/ii_bridge.py in a child process. The package is read in place and not modified. Its module internals are not
 * changed. Nothing is invented here: registers the client does not supply stay absent, and the package reports the
 * resulting unresolved states.
 *
 * Operational ML inference is not used. No model is admitted (DURATION_V1_ADMISSION_REGISTER.md).
 * Outputs are proposed rules, not independently engineering-qualified.
 */
"use strict";

const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");

// Test seam: tests replace spawnImpl with a stub child. Production always uses the real spawn.
let spawnImpl = spawn;
function setSpawnForTest(fn) { spawnImpl = fn || spawn; }

const BACKEND = path.join(__dirname, "..");
const BRIDGE = path.join(__dirname, "ii_bridge.py");
const DEFAULT_PACKAGE_ROOT = path.join(BACKEND, "..", "AHMED_INFORMATION_INTELLIGENCE_HANDOVER", "PMI_Information_Intelligence_FINAL_e18f36e");
const DEFAULT_PYTHON = path.join(BACKEND, "runtime", "ii-venv", "Scripts", "python.exe");
const TIMEOUT_MS = 60000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;

function unavailable(reason, detail) {
  return { httpStatus: 503, body: { status: "unavailable", reason: reason, detail: detail || null, label: "NOT ASSESSED", note: "No assessment is produced. Nothing is substituted." } };
}

function runAssessment(payload, opts) {
  const o = opts || {};
  const python = o.python || process.env.PMI_II_PYTHON || DEFAULT_PYTHON;
  const packageRoot = o.packageRoot || process.env.PMI_II_PACKAGE_ROOT || DEFAULT_PACKAGE_ROOT;
  if (!fs.existsSync(packageRoot)) return Promise.resolve(unavailable("PACKAGE_ROOT_MISSING"));
  if (!fs.existsSync(python)) return Promise.resolve(unavailable("INTERPRETER_MISSING"));

  return new Promise(function (resolve) {
    let child;
    try {
      child = spawnImpl(python, [BRIDGE], {
        env: Object.assign({}, process.env, {
          PMI_II_PACKAGE_ROOT: packageRoot,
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
      finish({ httpStatus: 504, body: { status: "unavailable", reason: "ASSESSMENT_TIMEOUT", label: "NOT ASSESSED" } });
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
        // A success response must carry the required assessment object; otherwise it is refused, never returned.
        if (!parsed.assessment || typeof parsed.assessment !== "object" || Array.isArray(parsed.assessment)) {
          return finish({ httpStatus: 500, body: { status: "internal_error", reason: "MALFORMED_WORKER_RESPONSE" } });
        }
        return finish({ httpStatus: 200, body: { status: "ok", assessment: parsed.assessment, label: "PROPOSED RULES — NOT INDEPENDENTLY ENGINEERING-QUALIFIED" } });
      }
      if (parsed.status === "invalid_input") return finish({ httpStatus: 422, body: { status: "invalid_input", errors: parsed.errors || [] } });
      if (parsed.status === "unavailable") return finish({ httpStatus: 503, body: parsed });
      return finish({ httpStatus: 500, body: { status: "internal_error", errors: parsed.errors || [] } });
    });
    child.stdin.on("error", function () { /* reported through close */ });
    child.stdin.end(JSON.stringify(payload));
  });
}

module.exports = { runAssessment, DEFAULT_PACKAGE_ROOT, DEFAULT_PYTHON, BRIDGE, setSpawnForTest };
