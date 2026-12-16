"use strict";
// Read-only lookup of a stored environmental assessment by application project and revision pair (lead decision, Claude 11).
// - No engine run, no write, no import. Reads only the existing environmental store.
// - Outcomes: FOUND (200), NOT_STORED (404), AMBIGUOUS (409, never silently chosen), STALE (409, bound hashes differ from
//   the current store revisions), UNVERIFIED_BINDING (409, a record with no application file-hash binding cannot be shown as current).
// - Records from another project or another revision pair never match.
const fs = require("node:fs");
const path = require("node:path");

const ID_RE = /^[A-Za-z0-9_-]+$/;

function readRecords(storeDir) {
  if (!fs.existsSync(storeDir)) return [];
  return fs.readdirSync(storeDir).filter(function (f) { return /\.json$/.test(f); }).map(function (f) {
    try { return { file: f, record: JSON.parse(fs.readFileSync(path.join(storeDir, f), "utf8")) }; } catch (e) { return null; }
  }).filter(Boolean);
}

// Latest store revision with the given role (highest seq). Null when no such revision or seq is missing.
function latestSeq(revisions, role) {
  let best = null;
  for (const r of revisions) {
    if (r.role !== role || typeof r.seq !== "number") continue;
    if (!best || r.seq > best.seq) best = r;
  }
  return best;
}

// Returns { httpStatus, body }.
function lookupAssessment(opts) {
  const projectId = opts.projectId, base = opts.baselineRevisionId, rev = opts.revisedRevisionId;
  if (![projectId, base, rev].every(function (v) { return typeof v === "string" && ID_RE.test(v); })) {
    return { httpStatus: 400, body: { status: "refused", lookup: "INVALID_IDENTIFIER" } };
  }
  const current = Array.isArray(opts.storeRevisions) ? opts.storeRevisions : [];
  const curBase = current.find(function (r) { return r.revision_id === base && r.role === "baseline"; });
  const curRev = current.find(function (r) { return r.revision_id === rev && r.role === "revised"; });
  if (!curBase || !curRev) return { httpStatus: 404, body: { status: "unavailable", lookup: "REVISION_NOT_IN_STORE" } };

  const matches = [];
  for (const { record } of readRecords(opts.storeDir)) {
    const env = record.envelope || {};
    const resp = record.response || {};
    const ab = record.application_binding;
    let projectOk, baseOk, revOk, bindingOk = false;
    if (ab) { // imported assessment: explicit application binding with file hashes
      projectOk = ab.project_id === projectId;
      baseOk = ab.baseline_revision_id === base;
      revOk = ab.revised_revision_id === rev;
      bindingOk = ab.baseline_file_sha256 === curBase.file_sha256 && ab.revised_file_sha256 === curRev.file_sha256;
    } else { // computed by the application: identities come from the response; no file-hash binding stored
      projectOk = resp.project_id === projectId;
      baseOk = resp.baseline_revision_id === base;
      revOk = resp.revised_revision_id === rev;
    }
    if (!(projectOk && baseOk && revOk)) continue;
    matches.push({ assessment_id: resp.assessment_id, record: record, bindingOk: bindingOk, imported: !!ab, env: env });
  }
  if (matches.length === 0) return { httpStatus: 404, body: { status: "unavailable", lookup: "NOT_STORED", message: "No environmental assessment stored for this pair" } };
  const ids = Array.from(new Set(matches.map(function (m) { return m.assessment_id; })));
  if (ids.length > 1) return { httpStatus: 409, body: { status: "refused", lookup: "AMBIGUOUS", assessment_ids: ids, message: "More than one stored assessment matches; none is selected" } };
  const m = matches[0];
  if (m.imported && !m.bindingOk) return { httpStatus: 409, body: { status: "refused", lookup: "STALE", assessment_id: m.assessment_id, message: "Stored assessment is bound to different revision file hashes" } };
  if (!m.imported) return { httpStatus: 409, body: { status: "refused", lookup: "UNVERIFIED_BINDING", assessment_id: m.assessment_id, message: "Stored assessment has no file-hash binding; not shown as current" } };
  // Retrieval (lookup) and currency are separate. FOUND only says a stored assessment was located.
  // CURRENT is assigned only when the binding is verified AND the pair is the latest baseline and latest revised
  // revision in the store. Otherwise currency is not established. HISTORICAL is not implemented.
  const latestBase = latestSeq(current, "baseline");
  const latestRev = latestSeq(current, "revised");
  const pairIsLatest = !!latestBase && !!latestRev && latestBase.revision_id === base && latestRev.revision_id === rev;
  let currency;
  if (m.imported && m.bindingOk && pairIsLatest) currency = "CURRENT";
  else if (m.imported && m.bindingOk) currency = "NOT_ESTABLISHED_PAIR_NOT_LATEST";
  else currency = "NOT_ESTABLISHED";
  return {
    httpStatus: 200,
    body: {
      status: "ok", lookup: "FOUND", retrieval_status: "FOUND", assessment_id: m.assessment_id,
      assessment_currency: currency,
      provenance: m.env.provenance || "COMPUTED_BY_APPLICATION",
      record: m.record, // envelope, research_identity, application_binding, response: as stored
    },
  };
}

module.exports = { lookupAssessment };
