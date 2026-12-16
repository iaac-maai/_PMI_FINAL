"use strict";
// RC14: resolved element volumes for one stored IFC file: the authored NetVolume where it is valid, otherwise the volume of a supported
// extrusion checked against the geometry kernel (ifc_quantity_resolver.py). Nothing is estimated; unresolved elements say why.
// The resolver runs only for a file authorized for "quantities", once per file and resolver version. The result is kept beside the file in the
// project store (quantities/<file sha256>.<resolver sha256, 12>.json) so that every page reads the same numbers.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const fileAuthorization = require("./file_authorization.js");
const RESOLVER = path.join(__dirname, "ifc_quantity_resolver.py");
const SCHEMA = "pmi-quantity-resolution/1";
let resolverSha = null, defaultStore = null;
const memo = new Map(), pending = new Map();

function version() {
  if (!resolverSha) resolverSha = crypto.createHash("sha256").update(fs.readFileSync(RESOLVER)).digest("hex");
  return resolverSha;
}
function useStore(storeDir) { defaultStore = storeDir; }
function where(storeDir, projectId, sha) { return path.join(storeDir, projectId, "quantities", sha + "." + version().slice(0, 12) + ".json"); }
const okSha = function (s) { return typeof s === "string" && /^[0-9a-f]{64}$/.test(s); };

// The stored result, or null when it has not been made or the file is not (or no longer) authorized for quantities.
function get(storeDir, projectId, sha) {
  if (!storeDir || !okSha(sha) || !fileAuthorization.allowed(storeDir, projectId, sha, "quantities")) return null;
  const key = storeDir + "|" + projectId + "|" + sha + "|" + version();
  if (memo.has(key)) return memo.get(key);
  let out = null;
  try { out = JSON.parse(fs.readFileSync(where(storeDir, projectId, sha), "utf8")); } catch (e) { return null; }
  if (!out || out.schema !== SCHEMA || out.sha256 !== sha || out.resolver_sha256 !== version()) return null;
  memo.set(key, out);
  return out;
}

// Makes the result if it is missing. Resolves to the result, or null (not authorized, not readable).
function ensure(storeDir, projectId, sha) {
  if (!storeDir || !okSha(sha)) return Promise.resolve(null);
  if (!fileAuthorization.allowed(storeDir, projectId, sha, "quantities")) return Promise.resolve(null);
  const have = get(storeDir, projectId, sha);
  if (have) return Promise.resolve(have);
  const key = storeDir + "|" + projectId + "|" + sha;
  if (pending.has(key)) return pending.get(key);
  const file = path.join(storeDir, projectId, "objects", sha + ".ifc");
  const p = new Promise(function (resolve) {
    if (!fs.existsSync(file)) return resolve(null);
    execFile(process.env.PMI_COMPARE_PYTHON || "python", ["-I", "-B", RESOLVER, file],
      { timeout: 300000, maxBuffer: 128 * 1024 * 1024, windowsHide: true, env: { PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", SYSTEMROOT: process.env.SYSTEMROOT || "" } },
      function (err, stdout) {
        let out = null;
        if (!err) { try { out = JSON.parse(stdout); } catch (e) { out = null; } }
        if (!out || out.schema !== SCHEMA || out.sha256 !== sha) return resolve(null);
        out.resolver_sha256 = version();
        const target = where(storeDir, projectId, sha), tmp = target + "." + process.pid + ".tmp";
        try { fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(tmp, JSON.stringify(out)); fs.renameSync(tmp, target); } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch (x) { /* ignore */ } }
        memo.set(storeDir + "|" + projectId + "|" + sha + "|" + version(), out);
        resolve(out);
      });
  }).finally(function () { pending.delete(key); });
  pending.set(key, p);
  return p;
}
function ensurePair(storeDir, projectId, record) {
  return Promise.all([ensure(storeDir, projectId, record.baseline && record.baseline.file_sha256), ensure(storeDir, projectId, record.revised && record.revised.file_sha256)]);
}
// Both sides of a saved comparison, from the default store. A side is null when no result exists: the reader then counts authored volumes only.
function forRecord(record, storeDir) {
  const dir = storeDir || defaultStore;
  return { baseline: record && record.baseline ? get(dir, record.project_id, record.baseline.file_sha256) : null,
    revised: record && record.revised ? get(dir, record.project_id, record.revised.file_sha256) : null };
}
module.exports = { useStore, get, ensure, ensurePair, forRecord, version, RESOLVER, SCHEMA };
