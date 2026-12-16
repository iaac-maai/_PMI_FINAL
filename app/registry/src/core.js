/*
 * Out-of-band computational registry (implementation: Claude 11, per the lead's decision of 12 December 2026).
 * Interface and record types: SEQ_TO_GANTT_OUTPUT_CONTRACT_R05.md section 12 (Claude 4).
 * Binding semantics: REGISTRY_BINDING_SEMANTICS_REQUIREMENTS_CLAUDE5.md (Claude 5).
 * Review conditions: REGISTRY_IMPLEMENTATION_REVIEW_CLAUDE5.md (R-1, R-2, R-3).
 *
 * Authority limits:
 *   - No function here creates, edits or approves a record. Records come only from the registry file,
 *     written by the evidence owner or qualification process. The envelope is never a source of records.
 *   - Qualification and clearance are never granted here.
 *   - Synthetic records are refused by default. Only loadRegistry(path, {test: true}) accepts them,
 *     and a registry loaded that way is marked test: true and can never pass as production.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

// ACCIDENT GUARD ONLY, NOT A SECURITY BOUNDARY. A copy of a PATHTEST fixture placed at the canonical production
// path is refused. A copy anywhere else still loads. The real protection is that the production file is empty
// and that no test writes to it.
const CANONICAL_PRODUCTION = path.resolve(__dirname, "..", "registry_production.json");

function samePath(a, b) {
  const x = path.resolve(a), y = path.resolve(b);
  return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y;
}

function idsWithPrefix(data, re) {
  const out = [];
  ["accepted_revisions", "qualifications", "clearances"].forEach(function (list) {
    (data[list] || []).forEach(function (r) {
      ID_FIELDS.forEach(function (f) {
        if (typeof r[f] === "string" && re.test(r[f])) out.push(r[f]);
      });
    });
  });
  return out;
}
const crypto = require("node:crypto");

const CODES = Object.freeze({
  NOT_FOUND: "NOT_FOUND",
  RESULT_MISMATCH: "RESULT_MISMATCH",
  REVISION_NOT_ACCEPTED: "REVISION_NOT_ACCEPTED",
  REVISION_REVOKED: "REVISION_REVOKED",
  QUALIFICATION_MISMATCH: "QUALIFICATION_MISMATCH",
  CLEARANCE_MISMATCH: "CLEARANCE_MISMATCH",
  MODE_MISMATCH: "MODE_MISMATCH",
  AUDIENCE_MISMATCH: "AUDIENCE_MISMATCH",
  SCOPE_MISMATCH: "SCOPE_MISMATCH",
  EXPIRED: "EXPIRED",
  REVOKED: "REVOKED",
  UNVERIFIED: "UNVERIFIED",
});

const RECORD_TYPES = Object.freeze({
  ACCEPTED: "accepted_revision",
  QUALIFICATION: "qualification",
  CLEARANCE: "clearance",
});

const MODE2 = "qualified_hypothetical";
// Accepted-revision identifier is `id` (R05 section 12.1). Used everywhere in this module.
const ID_FIELDS = ["id", "qualification_id", "clearance_id"];

/* ---------- canonical hash (R05 section 6.2 and 12.3a) ---------- */

class NonCanonicalError extends Error {}

function codePointCompare(a, b) {
  const A = Array.from(a), B = Array.from(b);
  const n = Math.min(A.length, B.length);
  for (let i = 0; i < n; i++) {
    const x = A[i].codePointAt(0), y = B[i].codePointAt(0);
    if (x !== y) return x - y;
  }
  return A.length - B.length;
}

function canonicalize(v) {
  if (v === null || typeof v === "boolean" || typeof v === "string") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new NonCanonicalError("NaN or Infinity");
    if (!Number.isInteger(v)) throw new NonCanonicalError("float");
    return v;
  }
  if (Array.isArray(v)) return v.map(canonicalize);
  if (typeof v === "object") {
    const out = {};
    Object.keys(v).sort(codePointCompare).forEach(function (k) { out[k] = canonicalize(v[k]); });
    return out;
  }
  throw new NonCanonicalError("unsupported type");
}

/* Lowercase hex SHA-256 of the canonical JSON, or null if the object cannot be canonicalised. */
function canonicalSha256(obj) {
  try {
    return crypto.createHash("sha256").update(JSON.stringify(canonicalize(obj)), "utf8").digest("hex");
  } catch (e) {
    if (e instanceof NonCanonicalError) return null;
    throw e;
  }
}

/* ---------- loading and synthetic refusal ---------- */

/* Every record across all three lists whose synthetic flag or any identifier marks it as test data. */
function syntheticRecordIds(data) {
  const out = [];
  ["accepted_revisions", "qualifications", "clearances"].forEach(function (list) {
    (data[list] || []).forEach(function (r) {
      // S-2 decision: the SYNTH- prefix is matched case-insensitively, so "synth-" and "Synth-" are refused too.
      const marked = r.synthetic === true || ID_FIELDS.some(function (f) {
        return typeof r[f] === "string" && /^synth-/i.test(r[f]);
      });
      if (marked) out.push(r[ID_FIELDS.find(function (f) { return r[f]; })] || "(unnamed)");
    });
  });
  return out;
}

/*
 * Load the registry file. Default is production: synthetic records make the load fail.
 * Only options.test === true accepts them, and the result is marked test: true.
 * Any read or parse failure returns ok: false, which verify() turns into UNVERIFIED.
 */
// Registry objects produced by loadRegistry(). verify() accepts only these (D-3).
const loaded = new WeakSet();

function loadRegistryAt(filePath, options, canonicalPath) {
  const testMode = !!(options && options.test === true);
  try {
    const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    for (const k of ["accepted_revisions", "qualifications", "clearances"]) {
      if (!Array.isArray(data[k])) return { ok: false, reason: "registry missing array " + k };
    }
    if (!testMode) {
      const canonical = canonicalPath || CANONICAL_PRODUCTION;
      if (samePath(filePath, canonical) && idsWithPrefix(data, /^pathtest-/i).length) {
        return { ok: false, reason: "PATHTEST records refused at the canonical production path (accident guard)" };
      }
    }
    if (!testMode && syntheticRecordIds(data).length) {
      return { ok: false, reason: "synthetic records present; refused in production mode" };
    }
    const reg = { ok: true, data: data, test: testMode };
    loaded.add(reg);
    return reg;
  } catch (e) {
    return { ok: false, reason: "registry unreadable: " + (e.code || e.message) };
  }
}

function time(v) {
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : t;
}

/* ---------- verify ---------- */

/*
 * verify(envelope, audience, now_utc, registry)
 *   envelope: { mode, qualification_ref, clearance_ref, result_ref, result }. Read for asserted identity only.
 *   audience: requesting audience (from the display host).
 *   now_utc:  ISO string from the display host.
 *   registry: result of loadRegistry().
 * Returns { ok, reason_code, record_type, record_ids }.
 */
function refuseWith(code, recordType) {
  return { ok: false, reason_code: code, record_type: recordType || null, record_ids: [] };
}

/* Verify output objects are recorded here. Only these are accepted as verification results. */
const issued = new WeakSet();

/* DISPLAY ENTRY POINT (exported through registry.js). Only production registries reach the binding logic. */
function verify(envelope, audience, now_utc, registry) {
  const out = verifyInner(envelope, audience, now_utc, registry);
  issued.add(out);
  return out;
}

function isVerifyOutput(v) {
  return !!v && typeof v === "object" && issued.has(v);
}

function verifyInner(envelope, audience, now_utc, registry) {
  try {
    // D-3: only a registry object produced by loadRegistry() is accepted. Hand-built objects are refused.
    if (!loaded.has(registry)) return refuseWith(CODES.UNVERIFIED);
    if (registry.ok !== true) return refuseWith(CODES.UNVERIFIED);
    // S-1: a test registry is never accepted on the display path.
    if (registry.test === true) return refuseWith(CODES.UNVERIFIED);
    // Re-checked here as well as at load: a production registry must hold no synthetic record.
    if (syntheticRecordIds(registry.data).length) return refuseWith(CODES.UNVERIFIED);
    return verifyRecords(envelope, audience, now_utc, registry.data, {});
  } catch (e) {
    return refuseWith(CODES.UNVERIFIED);
  }
}

/*
 * Binding logic over already-gated records. Internal: not a display entry point.
 * Tests call it directly for logic checks on synthetic data. Display code must call verify().
 */
function verifyRecords(envelope, audience, now_utc, data, opts) {
  const refuse = function (code, recordType) { return refuseWith(code, recordType); };

  try {
    if (!data || !Array.isArray(data.clearances)) return refuse(CODES.UNVERIFIED);
    // S-1b: synthetic data is refused here unless a test passes allowSynthetic explicitly.
    if (!(opts && opts.allowSynthetic === true) && syntheticRecordIds(data).length) return refuse(CODES.UNVERIFIED);

    const now = time(now_utc);
    if (now === null) return refuse(CODES.UNVERIFIED);
    if (!envelope || envelope.mode !== MODE2) return refuse(CODES.MODE_MISMATCH);

    const result = envelope.result;
    const ref = envelope.result_ref;
    if (!result || !ref || !result.result_id || !result.revision_pair || !result.fixture_id) {
      return refuse(CODES.NOT_FOUND, RECORD_TYPES.CLEARANCE);
    }
    if (ref.result_id !== result.result_id) return refuse(CODES.RESULT_MISMATCH);

    // R-1: recompute the canonical hash of the result object. Never compare strings alone.
    const computed = canonicalSha256(result);
    if (computed === null || ref.result_sha256 !== computed) return refuse(CODES.RESULT_MISMATCH);

    const fixtureSha = result.provenance && result.provenance.fixture_sha256;
    if (!fixtureSha) return refuse(CODES.QUALIFICATION_MISMATCH);

    // Clearance bound to this result identity.
    const clearances = data.clearances.filter(function (c) { return c.result_id === result.result_id; });
    if (clearances.length === 0) return refuse(CODES.NOT_FOUND, RECORD_TYPES.CLEARANCE);
    if (clearances.length > 1) return refuse(CODES.CLEARANCE_MISMATCH, RECORD_TYPES.CLEARANCE);
    const c = clearances[0];
    if (c.result_sha256 !== computed) return refuse(CODES.RESULT_MISMATCH, RECORD_TYPES.CLEARANCE);

    // Qualification bound by the clearance's qualification_id.
    const qual = data.qualifications.find(function (q) { return q.qualification_id === c.qualification_id; });
    if (!qual) return refuse(CODES.NOT_FOUND, RECORD_TYPES.QUALIFICATION);
    if (qual.fixture_sha256 !== fixtureSha || qual.revision_pair !== result.revision_pair) {
      return refuse(CODES.QUALIFICATION_MISMATCH, RECORD_TYPES.QUALIFICATION);
    }

    // Accepted revision for the result's pair. Absent = NOT_FOUND; present but not in force = REVISION_NOT_ACCEPTED.
    const acc = data.accepted_revisions.find(function (a) { return a.revision_pair === result.revision_pair; });
    if (!acc) return refuse(CODES.NOT_FOUND, RECORD_TYPES.ACCEPTED);
    // D1: a revoked revision is its own refusal, distinct from missing, unaccepted, expired or mismatched.
    if (acc.status === "revoked" || acc.revoked_utc) return refuse(CODES.REVISION_REVOKED, RECORD_TYPES.ACCEPTED);
    const accAt = time(acc.accepted_at_utc);
    if (acc.status !== "active" || accAt === null || accAt > now) {
      return refuse(CODES.REVISION_NOT_ACCEPTED, RECORD_TYPES.ACCEPTED);
    }
    if (acc.expires_utc) {
      const accTo = time(acc.expires_utc);
      if (accTo === null) return refuse(CODES.UNVERIFIED, RECORD_TYPES.ACCEPTED);
      if (now > accTo) return refuse(CODES.EXPIRED, RECORD_TYPES.ACCEPTED);
    }

    // Clearance-side bindings.
    if (c.permitted_mode !== MODE2) return refuse(CODES.MODE_MISMATCH, RECORD_TYPES.CLEARANCE);
    if (c.audience !== audience) return refuse(CODES.AUDIENCE_MISMATCH, RECORD_TYPES.CLEARANCE);
    if (c.applicable_scope !== result.fixture_id && c.applicable_scope !== result.revision_pair) {
      return refuse(CODES.SCOPE_MISMATCH, RECORD_TYPES.CLEARANCE);
    }

    // Revocation.
    if (c.status === "revoked" || c.revoked_utc || qual.status === "revoked") {
      return refuse(CODES.REVOKED, c.status === "revoked" || c.revoked_utc ? RECORD_TYPES.CLEARANCE : RECORD_TYPES.QUALIFICATION);
    }

    // Expiry against now_utc.
    const cFrom = time(c.valid_from_utc), cTo = time(c.expires_utc);
    const qFrom = time(qual.valid_from_utc), qTo = time(qual.expires_utc);
    if (cFrom === null || cTo === null || qFrom === null || qTo === null) return refuse(CODES.UNVERIFIED);
    if (now < cFrom || now > cTo) return refuse(CODES.EXPIRED, RECORD_TYPES.CLEARANCE);
    if (now < qFrom || now > qTo) return refuse(CODES.EXPIRED, RECORD_TYPES.QUALIFICATION);

    // Independent verification. Missing evidence is UNVERIFIED.
    if (qual.verification !== "independently_verified") return refuse(CODES.UNVERIFIED, RECORD_TYPES.QUALIFICATION);
    if (c.verification !== "evidence_owner_cleared") return refuse(CODES.UNVERIFIED, RECORD_TYPES.CLEARANCE);
    if (!qual.test_evidence_sha256 || !qual.independent_report_sha256) return refuse(CODES.UNVERIFIED, RECORD_TYPES.QUALIFICATION);

    return { ok: true, reason_code: null, record_type: null, record_ids: [acc.id, qual.qualification_id, c.clearance_id] };
  } catch (e) {
    return refuse(CODES.UNVERIFIED);
  }
}

module.exports = {
  CODES,
  RECORD_TYPES,
  MODE2,
  canonicalSha256,
  loadRegistry: function (filePath, options) { return loadRegistryAt(filePath, options, CANONICAL_PRODUCTION); },
  syntheticRecordIds,
  verify,
  isVerifyOutput,
  // INTERNAL. Not exported by registry.js. Tests load this file directly.
  verifyRecords,
  loadRegistryAt,
};
