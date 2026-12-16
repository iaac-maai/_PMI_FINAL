"use strict";
// Responsible-authority verifier tests (synthetic fixture only). Each refusal is exercised for its own reason code.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const R = require(path.join(__dirname, "..", "src", "responsible_authority.js"));
const F = require(path.join(__dirname, "..", "fixtures", "build_responsible_authority_fixture.js"));

const EV = Buffer.from(F.EVIDENCE_TEXT, "utf8");
const NOW = F.NOW;
const C = R.SCHEMA_CODES;

test("valid synthetic record is consumable; the verdict grants no approval", () => {
  const r = R.verifyAuthority(F.baseRecord(), EV, NOW);
  assert.equal(r.ok, true);
  assert.equal(r.consumable, true);
  assert.equal(r.reason_code, null);
  assert.equal(Object.prototype.hasOwnProperty.call(r, "final_approval"), false);
});

test("the production fixture file verifies with the same rules", () => {
  const fx = require(path.join(__dirname, "..", "fixtures", "responsible_authority_synthetic.json"));
  assert.equal(fx.not_production, true);
  assert.equal(R.verifyAuthority(fx.records[0], EV, fx.evaluation_time_utc).ok, true);
});

test("hash tamper without rehash: APPLICABILITY_HASH_MISMATCH", () => {
  const rec = F.variant({ display_name: "SYNTHETIC changed" }, { keepHash: true });
  assert.equal(R.verifyAuthority(rec, EV, NOW).reason_code, C.HASH);
});

test("evidence bytes do not match evidence_sha256: APPLICABILITY_EVIDENCE_HASH_MISMATCH", () => {
  assert.equal(R.verifyAuthority(F.baseRecord(), Buffer.from("other", "utf8"), NOW).reason_code, C.EVIDENCE_HASH);
  assert.equal(R.verifyAuthority(F.baseRecord(), null, NOW).reason_code, C.EVIDENCE_HASH);
});

test("revoked true with revoked_utc: APPLICABILITY_REVOKED at any evaluation time", () => {
  const rec = F.variant({ revoked: true, revoked_utc: "2026-12-13T12:00:00Z" });
  assert.equal(R.verifyAuthority(rec, EV, NOW).reason_code, C.REVOKED);
  assert.equal(R.verifyAuthority(rec, EV, "2026-12-13T06:00:00Z").reason_code, C.REVOKED);
});

test("revoked true without revoked_utc: APPLICABILITY_SCHEMA_INVALID (mapped inconsistency)", () => {
  assert.equal(R.verifyAuthority(F.variant({ revoked: true, revoked_utc: null }), EV, NOW).reason_code, C.SCHEMA);
});

test("revoked false with revoked_utc present: APPLICABILITY_SCHEMA_INVALID", () => {
  assert.equal(R.verifyAuthority(F.variant({ revoked: false, revoked_utc: "2026-12-13T12:00:00Z" }), EV, NOW).reason_code, C.SCHEMA);
});

test("issued in the future: APPLICABILITY_NOT_YET_ISSUED", () => {
  assert.equal(R.verifyAuthority(F.variant({ issued_utc: "2026-12-15T00:00:00Z" }), EV, NOW).reason_code, C.NOT_YET);
});

test("expired: APPLICABILITY_EXPIRED", () => {
  assert.equal(R.verifyAuthority(F.variant({ expires_utc: "2026-12-13T23:59:59Z" }), EV, NOW).reason_code, C.EXPIRED);
});

test("expires_utc missing or null: APPLICABILITY_SCHEMA_INVALID (required, non-null)", () => {
  assert.equal(R.verifyAuthority(F.variant({ expires_utc: null }), EV, NOW).reason_code, C.SCHEMA);
});

test("unknown scope and empty scope: APPLICABILITY_SCOPE_UNKNOWN", () => {
  assert.equal(R.verifyAuthority(F.variant({ permitted_scope: ["anything_goes"] }), EV, NOW).reason_code, C.SCOPE);
  assert.equal(R.verifyAuthority(F.variant({ permitted_scope: [] }), EV, NOW).reason_code, C.SCOPE);
});

test("synthetic record for real_project scope: APPLICABILITY_EVIDENCE_MODE_MISMATCH", () => {
  assert.equal(R.verifyAuthority(F.variant({ permitted_scope: ["real_project"] }), EV, NOW).reason_code, C.MODE);
});

test("real_project record with real_project scope is refused: APPLICABILITY_EVIDENCE_MODE_MISMATCH (no real-project authorization state in this build)", () => {
  const rec = F.variant({ record_class: "real_project", authority_id: "AUTH-REAL-0001", display_name: "Reviewer", permitted_scope: ["real_project"] });
  assert.equal(R.verifyAuthority(rec, EV, NOW).reason_code, C.MODE);
});

test("control: otherwise-valid hypothetical and controlled records stay consumable", () => {
  assert.equal(R.verifyAuthority(F.variant({ permitted_scope: ["hypothetical_fixture_only"] }), EV, NOW).ok, true);
  assert.equal(R.verifyAuthority(F.variant({ permitted_scope: ["controlled_demonstration"] }), EV, NOW).ok, true);
});

test("synthetic record without SYNTH- identity or SYNTHETIC label: APPLICABILITY_SCHEMA_INVALID", () => {
  assert.equal(R.verifyAuthority(F.variant({ authority_id: "AUTH-0001" }), EV, NOW).reason_code, C.SCHEMA);
  assert.equal(R.verifyAuthority(F.variant({ display_name: "reviewer" }), EV, NOW).reason_code, C.SCHEMA);
});

test("final_approval asserted in any form: APPLICABILITY_SCHEMA_INVALID", () => {
  assert.equal(R.verifyAuthority(F.variant({ final_approval: "APPROVED" }), EV, NOW).reason_code, C.SCHEMA);
  assert.equal(R.verifyAuthority(F.variant({ final_approval: true }), EV, NOW).reason_code, C.SCHEMA);
});

test("custody null: APPLICABILITY_NOT_FOUND; custody outside domain: APPLICABILITY_SCHEMA_INVALID", () => {
  assert.equal(R.verifyAuthority(F.variant({ custody_state: null }), EV, NOW).reason_code, C.NOT_FOUND);
  assert.equal(R.verifyAuthority(F.variant({ custody_state: "PENDING" }), EV, NOW).reason_code, C.SCHEMA);
});

test("technical verification not VERIFIED, or verifier equals issuer: APPLICABILITY_SCHEMA_INVALID", () => {
  assert.equal(R.verifyAuthority(F.variant({ technical_verification: null }), EV, NOW).reason_code, C.SCHEMA);
  assert.equal(R.verifyAuthority(F.variant({ verifier_id: "SYNTH-ISSUER-0001" }), EV, NOW).reason_code, C.SCHEMA);
});

test("applicability WITHHELD or null: APPLICABILITY_WITHHELD; unknown value: APPLICABILITY_SCHEMA_INVALID", () => {
  assert.equal(R.verifyAuthority(F.variant({ applicability_determination: "WITHHELD" }), EV, NOW).reason_code, C.WITHHELD);
  assert.equal(R.verifyAuthority(F.variant({ applicability_determination: null }), EV, NOW).reason_code, C.WITHHELD);
  assert.equal(R.verifyAuthority(F.variant({ applicability_determination: "MAYBE" }), EV, NOW).reason_code, C.SCHEMA);
});

test("custody-only record is never consumable", () => {
  const rec = F.variant({ technical_verification: null, applicability_determination: null });
  const r = R.verifyAuthority(rec, EV, NOW);
  assert.equal(r.ok, false);
});

test("extra field and non-object input refuse", () => {
  assert.equal(R.verifyAuthority(F.variant({ grant: "yes" }), EV, NOW).reason_code, C.SCHEMA);
  assert.equal(R.verifyAuthority(null, EV, NOW).reason_code, C.NOT_FOUND);
  assert.equal(R.verifyAuthority([], EV, NOW).reason_code, C.NOT_FOUND);
});

test("every refusal code used is in the closed applicability vocabulary", () => {
  const closed = new Set(["APPLICABILITY_NOT_FOUND", "APPLICABILITY_SCHEMA_INVALID", "APPLICABILITY_HASH_MISMATCH",
    "APPLICABILITY_EVIDENCE_HASH_MISMATCH", "APPLICABILITY_REVOKED", "APPLICABILITY_NOT_YET_ISSUED", "APPLICABILITY_EXPIRED",
    "APPLICABILITY_SCOPE_UNKNOWN", "APPLICABILITY_EVIDENCE_MODE_MISMATCH", "APPLICABILITY_WITHHELD"]);
  Object.values(C).forEach(function (code) { assert.ok(closed.has(code), code); });
});

test("canonical serialisation refuses non-integer numbers (as the applicability rule)", () => {
  assert.throws(function () { R.canonical({ a: 1.5 }); }, /NON_CANONICAL_NUMBER/);
});
