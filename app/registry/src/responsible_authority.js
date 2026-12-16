"use strict";
// Responsible-authority record verifier (contract pmi-seq-responsible-authority/1, SEQ_RESPONSIBLE_AUTHORITY_RECORD_CONTRACT_R01,
// field set and verification rules accepted by Claude 5 at a701b080…2568; owner Claude 4; implementation Claude 11).
//
// What this does: checks a record and reports whether it is usable for consumption by a decision. It never grants authority.
// Consumption requires custody REGISTERED, technical verification VERIFIED and applicability ESTABLISHED. final_approval is
// never asserted in this build. Synthetic records carry SYNTH- labels and cannot satisfy a real_project scope.
const crypto = require("node:crypto");

const SCHEMA_CODES = {
  NOT_FOUND: "APPLICABILITY_NOT_FOUND",
  SCHEMA: "APPLICABILITY_SCHEMA_INVALID",
  HASH: "APPLICABILITY_HASH_MISMATCH",
  EVIDENCE_HASH: "APPLICABILITY_EVIDENCE_HASH_MISMATCH",
  REVOKED: "APPLICABILITY_REVOKED",
  NOT_YET: "APPLICABILITY_NOT_YET_ISSUED",
  EXPIRED: "APPLICABILITY_EXPIRED",
  SCOPE: "APPLICABILITY_SCOPE_UNKNOWN",
  MODE: "APPLICABILITY_EVIDENCE_MODE_MISMATCH",
  WITHHELD: "APPLICABILITY_WITHHELD",
};
const SCOPES = ["hypothetical_fixture_only", "controlled_demonstration", "real_project"];
const SYNTH_MARKER = "SYNTHETIC";
const RECORD_FIELDS = [
  "authority_id", "display_name", "role", "permitted_scope", "record_class", "issued_by", "issued_utc",
  "verifier_id", "evidence_sha256", "evidence_ref", "expires_utc", "revoked", "revoked_utc",
  "custody_state", "technical_verification", "applicability_determination", "record_sha256",
];

// Canonical JSON (same rule as the applicability contract): sorted keys, "," and ":", UTF-8, integers only.
function canonical(v) {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new Error("NON_CANONICAL_NUMBER");
    if (!Number.isSafeInteger(v)) throw new Error("UNSAFE_INTEGER");
    return String(v);
  }
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (typeof v === "object") {
    return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canonical(v[k]); }).join(",") + "}";
  }
  throw new Error("NON_CANONICAL_VALUE");
}

function sha256Hex(text) { return crypto.createHash("sha256").update(text, "utf8").digest("hex"); }
function isHex64(s) { return typeof s === "string" && /^[0-9a-f]{64}$/.test(s); }
function isRfc3339Utc(s) { return typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(s) && !Number.isNaN(Date.parse(s)); }

// The record without its own hash, serialised canonically.
function recordSha256(record) {
  const copy = Object.assign({}, record);
  delete copy.record_sha256;
  return sha256Hex(canonical(copy));
}

// Returns {ok:true, authority_id, consumable:true} or {ok:false, reason_code}. Never grants display or approval.
// evidenceBytes: the evidence document the record names (its sha256 is checked). now: RFC 3339 UTC server time.
function verifyAuthority(record, evidenceBytes, now) {
  const refuse = function (code) { return { ok: false, reason_code: code, authority_id: record && record.authority_id || null }; };
  if (!record || typeof record !== "object" || Array.isArray(record)) return refuse(SCHEMA_CODES.NOT_FOUND);

  // Closed field set: any extra field refuses.
  const extra = Object.keys(record).filter(function (k) { return !RECORD_FIELDS.includes(k) && k !== "final_approval"; });
  if (extra.length) return refuse(SCHEMA_CODES.SCHEMA);
  // final_approval is never asserted in this build: absent or null only.
  if (Object.prototype.hasOwnProperty.call(record, "final_approval") && record.final_approval !== null) return refuse(SCHEMA_CODES.SCHEMA);

  // Identity and labels.
  if (typeof record.authority_id !== "string" || !record.authority_id) return refuse(SCHEMA_CODES.SCHEMA);
  if (typeof record.display_name !== "string" || !record.display_name) return refuse(SCHEMA_CODES.SCHEMA);
  if (typeof record.role !== "string" || !record.role) return refuse(SCHEMA_CODES.SCHEMA);
  if (record.record_class !== "synthetic" && record.record_class !== "real_project") return refuse(SCHEMA_CODES.SCHEMA);
  if (record.record_class === "synthetic") {
    if (!record.authority_id.startsWith("SYNTH-")) return refuse(SCHEMA_CODES.SCHEMA);
    if (!record.display_name.includes(SYNTH_MARKER)) return refuse(SCHEMA_CODES.SCHEMA);
  }

  // Canonical hash of the record (exception on non-canonical values is a schema failure, not a crash).
  let computed;
  try { computed = recordSha256(record); } catch (e) { return refuse(SCHEMA_CODES.SCHEMA); }
  if (!isHex64(record.record_sha256)) return refuse(SCHEMA_CODES.SCHEMA);
  if (computed !== record.record_sha256) return refuse(SCHEMA_CODES.HASH);

  // Provenance and evidence.
  if (typeof record.issued_by !== "string" || !record.issued_by) return refuse(SCHEMA_CODES.SCHEMA);
  if (typeof record.evidence_ref !== "string" || !record.evidence_ref) return refuse(SCHEMA_CODES.SCHEMA);
  if (!isHex64(record.evidence_sha256)) return refuse(SCHEMA_CODES.SCHEMA);
  if (!evidenceBytes || sha256Hex(evidenceBytes) !== record.evidence_sha256) return refuse(SCHEMA_CODES.EVIDENCE_HASH);

  // Validity, revocation, scope.
  if (!isRfc3339Utc(record.issued_utc) || !isRfc3339Utc(record.expires_utc)) return refuse(SCHEMA_CODES.SCHEMA);
  if (typeof record.revoked !== "boolean") return refuse(SCHEMA_CODES.SCHEMA);
  const revUtcPresent = record.revoked_utc !== null && record.revoked_utc !== undefined;
  if (record.revoked === true && !isRfc3339Utc(record.revoked_utc)) return refuse(SCHEMA_CODES.SCHEMA);
  if (record.revoked === false && revUtcPresent) return refuse(SCHEMA_CODES.SCHEMA);
  if (record.revoked === true) return refuse(SCHEMA_CODES.REVOKED);

  const nowMs = Date.parse(now);
  if (Number.isNaN(nowMs)) return refuse(SCHEMA_CODES.SCHEMA);
  if (Date.parse(record.issued_utc) > nowMs) return refuse(SCHEMA_CODES.NOT_YET);
  if (Date.parse(record.expires_utc) <= nowMs) return refuse(SCHEMA_CODES.EXPIRED);

  if (!Array.isArray(record.permitted_scope) || record.permitted_scope.length === 0) return refuse(SCHEMA_CODES.SCOPE);
  if (!record.permitted_scope.every(function (s) { return SCOPES.includes(s); })) return refuse(SCHEMA_CODES.SCOPE);
  if (record.record_class === "synthetic" && record.permitted_scope.includes("real_project")) return refuse(SCHEMA_CODES.MODE);
  // Real-project scope has no authorization state in this build (contract §6, §9). A real_project record cannot grant it.
  if (record.permitted_scope.includes("real_project")) return refuse(SCHEMA_CODES.MODE);

  // The four states (§4). Custody first.
  if (record.custody_state === null || record.custody_state === undefined) return refuse(SCHEMA_CODES.NOT_FOUND);
  if (record.custody_state !== "REGISTERED") return refuse(SCHEMA_CODES.SCHEMA);
  // Technical verification: VERIFIED is required for consumption; the verifier must be named and must differ from the issuer.
  if (record.technical_verification !== "VERIFIED") return refuse(SCHEMA_CODES.SCHEMA);
  if (typeof record.verifier_id !== "string" || !record.verifier_id || record.verifier_id === record.issued_by) return refuse(SCHEMA_CODES.SCHEMA);
  // Applicability: ESTABLISHED is the only consumable value; WITHHELD or null is a withheld determination.
  if (record.applicability_determination === null || record.applicability_determination === undefined || record.applicability_determination === "WITHHELD") {
    return refuse(SCHEMA_CODES.WITHHELD);
  }
  if (record.applicability_determination !== "ESTABLISHED") return refuse(SCHEMA_CODES.SCHEMA);

  // The validated permitted_scope is returned unchanged. The applicability consumer applies the scope match (rule 11).
  return { ok: true, reason_code: null, authority_id: record.authority_id, consumable: true, permitted_scope: record.permitted_scope.slice() };
}

module.exports = { verifyAuthority, recordSha256, canonical, sha256Hex, SCHEMA_CODES, SCOPES, RECORD_FIELDS };
