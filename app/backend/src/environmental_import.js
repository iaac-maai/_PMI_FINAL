"use strict";
// Bounded trusted ingest of previously computed E02 responses (R02, Claude 11). Authorised by the lead (Decision 2).
// - NOT an HTTP route. Run only from the command line (tools/import_environmental.js) by an operator.
// - Nothing is recomputed: the engine is never called. Responses are stored byte-for-byte as delivered (canonical JSON).
// - Refuses unless ALL of these are present and verified:
//     1. Nandini's authorised manifest: each file with its SHA-256, a role (ALTERNATIVE_A or ALTERNATIVE_B), and a
//        designated_alternative. Only the designated alternative is imported. The other is never combined or selected silently.
//     2. A verified correspondence record: research identities mapped to application identities, with both IFC SHA-256 values,
//        the verifier and the date. Labels alone are not enough (lead Decision 1): the application hashes must equal the
//        stored revision hashes.
//     3. The response passes the E02 output contract (environmental_bridge.checkOutputContract) and its identities match the
//        research identities in the correspondence record.
// - The stored record keeps the original research identities and adds a separate application binding. Its envelope is marked
//   IMPORTED so it cannot be mistaken for a result computed by the application. display_state stays NOT_AUTHORIZED.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const env = require("./environmental_bridge.js");

const HEX64 = /^[0-9a-f]{64}$/;
const ROLES = ["ALTERNATIVE_A", "ALTERNATIVE_B"];

function sha256File(p) { return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"); }
function refusal(code, detail) { return { ok: false, refusal: code, detail: detail || null }; }

// Pure checks. Returns { ok:true, plan } or { ok:false, refusal, detail }.
// opts: { manifest, correspondence, artifactsDir, storeRevisions: [{revision_id, role, file_sha256}] }
function planImport(opts) {
  const m = opts && opts.manifest;
  const c = opts && opts.correspondence;
  if (!m || typeof m !== "object") return refusal("MANIFEST_MISSING", "Nandini's authorised manifest is required");
  if (!c || typeof c !== "object") return refusal("CORRESPONDENCE_MISSING", "verified correspondence record is required");
  if (!Array.isArray(m.files) || m.files.length !== 8) return refusal("MANIFEST_INCOMPLETE", "manifest must list exactly eight files");
  if (ROLES.indexOf(m.designated_alternative) === -1) return refusal("ALTERNATIVE_NOT_DESIGNATED", "designated_alternative must be ALTERNATIVE_A or ALTERNATIVE_B");
  if (!c.verified_by || !c.verified_on) return refusal("CORRESPONDENCE_NOT_VERIFIED", "correspondence has no verifier and date");

  // Correspondence: research identity -> application identity, with IFC hashes.
  const rev = c.revisions || {};
  const storeRevs = Array.isArray(opts.storeRevisions) ? opts.storeRevisions : [];
  for (const side of ["baseline", "revised"]) {
    const r = rev[side];
    if (!r || !r.research_revision_id || !r.application_revision_id || !HEX64.test(r.application_file_sha256 || "") || !HEX64.test(r.research_file_sha256 || "")) {
      return refusal("CORRESPONDENCE_INCOMPLETE", side + " needs research_revision_id, application_revision_id and both file hashes");
    }
    const stored = storeRevs.find(function (s) { return s.revision_id === r.application_revision_id; });
    if (!stored) return refusal("APPLICATION_REVISION_NOT_STORED", r.application_revision_id);
    if (stored.file_sha256 !== r.application_file_sha256) return refusal("APPLICATION_HASH_MISMATCH", side + " store hash differs from correspondence");
    if (stored.role !== side) return refusal("ROLE_MISMATCH", side);
  }
  if (!c.application_project_id || !c.research_project_id) return refusal("CORRESPONDENCE_INCOMPLETE", "project identities missing");

  // Manifest files: exact hash match for every entry; the designated alternative's entries are the ones imported.
  const verified = [];
  for (const f of m.files) {
    if (!f || typeof f.path !== "string" || !HEX64.test(f.sha256 || "") || ROLES.indexOf(f.role) === -1) return refusal("MANIFEST_ENTRY_INVALID", JSON.stringify(f));
    const abs = path.join(opts.artifactsDir, f.path);
    if (!fs.existsSync(abs)) return refusal("ARTIFACT_MISSING", f.path);
    const actual = sha256File(abs);
    if (actual !== f.sha256) return refusal("ARTIFACT_HASH_MISMATCH", f.path);
    verified.push({ path: f.path, role: f.role, sha256: actual });
  }
  const responses = verified.filter(function (v) { return v.role === m.designated_alternative && /e02_response\.json$/.test(v.path); });
  if (responses.length !== 1) return refusal("DESIGNATED_RESPONSE_NOT_UNIQUE", m.designated_alternative);

  const body = JSON.parse(fs.readFileSync(path.join(opts.artifactsDir, responses[0].path), "utf8"));
  const response = body.response && typeof body.response === "object" ? body.response : body;

  // Identity: the response must carry the research identities named in the correspondence.
  if (response.project_id !== c.research_project_id) return refusal("RESEARCH_PROJECT_MISMATCH", String(response.project_id));
  if (response.baseline_revision_id !== rev.baseline.research_revision_id || response.revised_revision_id !== rev.revised.research_revision_id) {
    return refusal("RESEARCH_REVISION_MISMATCH", "response revisions differ from correspondence");
  }
  const problems = env.checkOutputContract(response, { applicabilityRequired: true });
  if (problems.length) return refusal("CONTRACT_REFUSED", problems.join("; "));
  if (typeof response.assessment_id !== "string" || !/^[A-Za-z0-9_-]+$/.test(response.assessment_id)) return refusal("ASSESSMENT_ID_INVALID", "");

  return {
    ok: true,
    plan: {
      designated_alternative: m.designated_alternative,
      assessment_id: response.assessment_id,
      response_file: responses[0].path,
      response_sha256: responses[0].sha256,
      research: { project_id: c.research_project_id, baseline_revision_id: rev.baseline.research_revision_id, revised_revision_id: rev.revised.research_revision_id },
      application: { project_id: c.application_project_id, baseline_revision_id: rev.baseline.application_revision_id, revised_revision_id: rev.revised.application_revision_id, baseline_file_sha256: rev.baseline.application_file_sha256, revised_file_sha256: rev.revised.application_file_sha256 },
      correspondence: { verified_by: c.verified_by, verified_on: c.verified_on },
      response: response,
    },
  };
}

// Writes the record write-once. Returns the same shape as planImport.
function runImport(opts) {
  const res = planImport(opts);
  if (!res.ok) return res;
  const p = res.plan;
  const record = {
    envelope: {
      bridge_schema_version: env.BRIDGE_SCHEMA_VERSION,
      provenance: "IMPORTED_PREVIOUSLY_COMPUTED",
      label: "IMPORTED, PREVIOUSLY COMPUTED E02 RESPONSE. CONTROLLED SYNTHETIC VALIDATION. NOT COMPUTED BY THIS APPLICATION",
      designated_alternative: p.designated_alternative,
      source_file: p.response_file,
      source_file_sha256: p.response_sha256,
      correspondence: p.correspondence,
      display_state: "NOT_AUTHORIZED",
      qualification_status: "NOT_QUALIFIED",
    },
    research_identity: p.research,
    application_binding: p.application,
    response: p.response, // unchanged as delivered
  };
  const saved = env.persist(opts.storeDir, p.assessment_id, record);
  if (saved.error) return refusal("STORE_CONFLICT", saved.error);
  return { ok: true, stored: saved.stored, assessment_id: p.assessment_id, file: saved.file };
}

module.exports = { planImport, runImport, sha256File };
