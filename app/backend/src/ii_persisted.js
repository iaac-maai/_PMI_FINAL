"use strict";
// The assessment's own fingerprint covers its inputs, not its findings. seal.json therefore records the SHA-256 of the whole saved file at
// the moment it was computed (or confirmed by an operator). Findings without a matching seal are never returned.
// Reads a saved Information Intelligence assessment without starting Python or any R1 code. It is returned only if every input recorded
// in it is still the same on disk: project, both IFC files, the comparison, the activity records and the R1 files themselves.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const sha = function (b) { return crypto.createHash("sha256").update(b).digest("hex"); };
const fileSha = function (p) { return p && fs.existsSync(p) ? sha(fs.readFileSync(p)) : null; };

// Same text as Python json.dumps(value, sort_keys=True), which R1 hashes for its fingerprint.
function pyJson(v) {
  if (v === null) return "null";
  if (typeof v === "string") return JSON.stringify(v).replace(/[\u007f-\uffff]/g, function (c) { return "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"); });
  if (typeof v === "object") return "{" + Object.keys(v).sort().map(function (k) { return pyJson(k) + ": " + pyJson(v[k]); }).join(", ") + "}";
  return String(v);
}
function implementationSha(packageRoot) {
  const dir = path.join(packageRoot, "pmi_information_intelligence"), h = crypto.createHash("sha256");
  const list = fs.readdirSync(dir).filter(function (n) { return n.endsWith(".py"); }).map(function (n) { return [n]; })
    .concat(fs.readdirSync(path.join(dir, "schemas")).filter(function (n) { return n.endsWith(".json"); }).map(function (n) { return ["schemas", n]; }));
  list.sort(function (a, b) { const x = a.join("\u0000").toLowerCase(), y = b.join("\u0000").toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; });
  list.forEach(function (p) {
    const name = p[p.length - 1];
    if (name === "streamlit_panel.py") return;
    h.update(Buffer.from(name + "\u0000", "utf8")); h.update(fs.readFileSync(path.join(dir, ...p)));
  });
  return h.digest("hex");
}

const SEAL = "seal.json", SEAL_SCHEMA = "pmi-ii-seal/1";
function writeSeal(dir, fingerprint, basis, nowUtc) {
  const body = { schema: SEAL_SCHEMA, current_json_sha256: fileSha(path.join(dir, "current.json")), fingerprint: fingerprint, basis: basis, sealed_utc: nowUtc };
  fs.writeFileSync(path.join(dir, SEAL + ".tmp"), JSON.stringify(body, null, 1));
  fs.renameSync(path.join(dir, SEAL + ".tmp"), path.join(dir, SEAL));
}
function removeSeal(dir) { fs.rmSync(path.join(dir, SEAL), { force: true }); }
// OK | UNSEALED | ALTERED, for the bytes that are about to be read.
function sealState(dir, bytes) {
  let s;
  try { s = JSON.parse(fs.readFileSync(path.join(dir, SEAL), "utf8")); } catch (e) { return "UNSEALED"; }
  if (!s || s.schema !== SEAL_SCHEMA || !/^[0-9a-f]{64}$/.test(s.current_json_sha256 || "")) return "UNSEALED";
  return s.current_json_sha256 === sha(bytes) ? "OK" : "ALTERED";
}

// request: the fields the backend would hand to the orchestrator bridge. Returns { state: OK | MISSING | STALE | UNSEALED | ALTERED, view }.
// unsealed: true only right after R1 has written the file, before it is sealed.
function readPersisted(request, packageRoot, unsealed) {
  const file = path.join(request.store_dir, "current.json");
  if (!fs.existsSync(file)) return { state: "MISSING" };
  let env;
  const bytes = fs.readFileSync(file), seal = unsealed ? "OK" : sealState(request.store_dir, bytes);
  if (seal !== "OK") return { state: seal };
  try { env = JSON.parse(bytes.toString("utf8")); } catch (e) { return { state: "ALTERED" }; }
  const id = env.identity || {}, rest = Object.assign({}, id);
  delete rest.fingerprint;
  const now = { project_label: request.project_label, project_id: request.project_id, baseline_file: request.baseline_name, revised_file: request.revised_name,
    baseline_sha256: fileSha(request.baseline_ifc), revised_sha256: fileSha(request.revised_ifc), changes_sha256: fileSha(request.changes_path),
    activity_record_sha256: fileSha(request.activity_record), explicit_activity_map_sha256: fileSha(request.explicit_map) };
  const same = Object.keys(now).every(function (k) { return id[k] === now[k]; }) && id.engine && id.engine.implementation_sha256 === implementationSha(packageRoot);
  if (env.status !== "OK" || !env.assessment || !same || id.fingerprint !== sha(Buffer.from(pyJson(rest), "utf8"))) return { state: "STALE" };
  const a = env.assessment, result = {};
  ["assessment_identity", "changed_elements", "potential_requirements", "riba_impacts", "affected_activities", "relationships", "outstanding_approvals", "limitations", "evidence_status", "diagnostics"]
    .forEach(function (k) { result[k] = a[k] === undefined ? null : a[k]; });
  return { state: "OK", view: { status: "OK", stale: false, errors: env.errors || [], project: { project_id: id.project_id, label: id.project_label },
    revision: { revision_id: id.revision_id, baseline_sha256: id.baseline_sha256, revised_sha256: id.revised_sha256, fingerprint: id.fingerprint },
    source_evidence: { comparison_binding: env.comparison_binding, comparison_sha256: id.changes_sha256, ifc_extraction: env.ifc_extraction, evidence_references: null },
    result: result, activity_associations: env.activity_associations, unresolved: a.unresolved_mappings || [] } };
}
// The complete saved assessment (the client view above is a subset). Returned only if the file is still sealed and is the one the caller verified.
function savedAssessment(dir, fingerprint) {
  try {
    const bytes = fs.readFileSync(path.join(dir, "current.json"));
    if (sealState(dir, bytes) !== "OK") return null;
    const env = JSON.parse(bytes.toString("utf8"));
    return env.status === "OK" && env.assessment && env.identity && env.identity.fingerprint === fingerprint ? env.assessment : null;
  } catch (e) { return null; }
}
module.exports = { savedAssessment, writeSeal, removeSeal, readPersisted, pyJson, implementationSha };
