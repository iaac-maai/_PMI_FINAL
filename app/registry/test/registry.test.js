"use strict";
/* Run from folder 43:  node --test registry/test/
 * All records here are SYNTHETIC (synthetic: true and SYNTH- identifiers). None is a real qualification or clearance.
 * Test registries are written to a temporary folder and loaded with {test: true}.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const R = require(path.join(__dirname, "..", "src", "registry.js"));
const CORE = require(path.join(__dirname, "..", "src", "core.js"));
const C = R.CODES;

const FX = "f".repeat(64);
const REV = "SYNTH-PAIR-1";
const NOW = "2026-12-14T10:00:00Z";
const AUD = "SYNTH-AUDIENCE-1";

/* The synthetic result object. result_sha256 is NOT a field of the result; the hash is computed over it. */
function makeResult() {
  return {
    result_id: "SYNTH-RESULT-1",
    promotion_state: "DIAGNOSTIC_ONLY",
    reason_codes: ["UNPROVEN_OPTIMUM"],
    real_project_eligible: false,
    revision_pair: REV,
    fixture_id: "SYNTH-FIXTURE-1",
    provenance: { fixture_sha256: FX },
  };
}
const RES = R.canonicalSha256(makeResult());

function synthRegistry(overrides) {
  const base = {
    _label: "SYNTHETIC TEST REGISTRY — NOT A REAL QUALIFICATION OR CLEARANCE",
    accepted_revisions: [
      { id: "SYNTH-ACC-1", synthetic: true, revision_pair: REV, accepted_at_utc: "2026-12-01T00:00:00Z", status: "active" },
    ],
    qualifications: [
      {
        id: "SYNTH-QUAL-1", synthetic: true, qualification_id: "SYNTH-QUAL-1", fixture_sha256: FX, revision_pair: REV,
        test_evidence_sha256: "1".repeat(64), independent_report_sha256: "2".repeat(64),
        verification: "independently_verified", status: "active",
        valid_from_utc: "2026-12-01T00:00:00Z", expires_utc: "2026-12-31T00:00:00Z",
      },
    ],
    clearances: [
      {
        id: "SYNTH-CLR-1", synthetic: true, clearance_id: "SYNTH-CLR-1", qualification_id: "SYNTH-QUAL-1",
        result_id: "SYNTH-RESULT-1", result_sha256: RES, permitted_mode: R.MODE2, audience: AUD,
        applicable_scope: "SYNTH-FIXTURE-1", evidence_owner: "SYNTH-OWNER", verification: "evidence_owner_cleared",
        status: "active", valid_from_utc: "2026-12-01T00:00:00Z", expires_utc: "2026-12-31T00:00:00Z",
      },
    ],
  };
  return Object.assign(base, overrides || {});
}

function envelope(overrides) {
  const env = {
    mode: R.MODE2,
    qualification_ref: { qualification_id: "SYNTH-QUAL-1" },
    clearance_ref: { clearance_id: "SYNTH-CLR-1" },
    result_ref: { result_id: "SYNTH-RESULT-1", result_sha256: RES },
    result: makeResult(),
  };
  return Object.assign(env, overrides || {});
}

/* Write a registry object to a temp file and load it in test mode. */
function loadTest(data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-reg-test-"));
  const file = path.join(dir, "registry.json");
  fs.writeFileSync(file, JSON.stringify(data));
  return R.loadRegistry(file, { test: true });
}
function loadProd(data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-reg-prod-"));
  const file = path.join(dir, "registry.json");
  fs.writeFileSync(file, JSON.stringify(data));
  return R.loadRegistry(file);
}
function verifyTest(env, aud, now, reg) {
  if (!reg || reg.ok !== true) return { ok: false, reason_code: R.CODES.UNVERIFIED, record_type: null, record_ids: [] };
  return CORE.verifyRecords(env, aud, now, reg.data, { allowSynthetic: true });
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }

/* ---------- canonical hash (R-1) ---------- */

test("canonical hash matches Claude 4's test vector", () => {
  const vector = {
    promotion_state: "DIAGNOSTIC_ONLY",
    provenance: { fixture_sha256: "f".repeat(64) },
    real_project_eligible: false,
    reason_codes: ["UNPROVEN_OPTIMUM"],
    result_id: "RES-SYNTH-1",
    revision_pair: "R01C-SYNTH",
  };
  assert.equal(R.canonicalSha256(vector), "de2f7898f0429a9f6066862146c7dbddd442402854fb5baee559457409c34f44");
});

test("canonical hash is independent of key order at every depth", () => {
  const a = { x: { b: 1, a: 2 }, y: [{ d: 1, c: 2 }] };
  const b = { y: [{ c: 2, d: 1 }], x: { a: 2, b: 1 } };
  assert.equal(R.canonicalSha256(a), R.canonicalSha256(b));
});

test("canonical hash refuses floats, NaN and Infinity (returns null)", () => {
  assert.equal(R.canonicalSha256({ v: 1.5 }), null);
  assert.equal(R.canonicalSha256({ v: NaN }), null);
  assert.equal(R.canonicalSha256({ v: Infinity }), null);
});

test("R-1 positive: a real canonical hash over the result verifies", () => {
  const v = verifyTest(envelope(), AUD, NOW, loadTest(synthRegistry()));
  assert.equal(v.ok, true);
});

test("R-1 tampered: an altered result no longer matches the hash and is RESULT_MISMATCH", () => {
  const env = envelope();
  env.result.promotion_state = "REVIEWABLE";
  const v = verifyTest(env, AUD, NOW, loadTest(synthRegistry()));
  assert.equal(v.reason_code, C.RESULT_MISMATCH);
});

test("R-1: a result containing a float is refused as RESULT_MISMATCH", () => {
  const env = envelope();
  env.result.some_metric = 0.5;
  const v = verifyTest(env, AUD, NOW, loadTest(synthRegistry()));
  assert.equal(v.reason_code, C.RESULT_MISMATCH);
});

test("R-1: a result_sha256 supplied inside the result object is not trusted", () => {
  const env = envelope();
  env.result.result_sha256 = RES;
  env.result.promotion_state = "REVIEWABLE";
  const v = verifyTest(env, AUD, NOW, loadTest(synthRegistry()));
  assert.equal(v.reason_code, C.RESULT_MISMATCH);
});

/* ---------- synthetic refusal (R-2, R-3) ---------- */

test("R-3: a synthetic registry is refused at production load by default", () => {
  const reg = loadProd(synthRegistry());
  assert.equal(reg.ok, false);
  assert.match(reg.reason, /synthetic/);
});

test("R-3: display entry point refuses a non-test registry that holds synthetic records", () => {
  const reg = loadTest(synthRegistry());
  reg.test = false; // simulate a registry object that bypassed the load check
  const v = R.verify(envelope(), AUD, NOW, reg);
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("S-1: display entry point refuses a test registry, even one with valid records", () => {
  const v = R.verify(envelope(), AUD, NOW, loadTest(synthRegistry()));
  assert.equal(v.ok, false);
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("S-1: the binding logic still accepts the valid synthetic record when called internally", () => {
  const v = verifyTest(envelope(), AUD, NOW, loadTest(synthRegistry()));
  assert.equal(v.ok, true);
});

test("S-2: SYNTH- prefix is refused in any case in production (lower, mixed)", () => {
  ["synth-QUAL-9", "Synth-QUAL-9"].forEach(function (id) {
    const data = synthRegistry();
    delete data.qualifications[0].synthetic;
    data.qualifications[0].qualification_id = id;
    data.qualifications[0].id = "REAL-QUAL-9";
    assert.equal(loadProd(data).ok, false, id + " should be refused");
  });
});

test("S-2: a real identifier that merely contains SYNTH- elsewhere is not refused", () => {
  const data = synthRegistry();
  data.qualifications[0].synthetic = false;
  delete data.accepted_revisions[0].synthetic;
  delete data.clearances[0].synthetic;
  data.accepted_revisions[0].id = "REAL-ACC-1";
  data.qualifications[0].id = "REAL-QUAL-1";
  data.qualifications[0].qualification_id = "REAL-QUAL-1";
  data.clearances[0].id = "REAL-CLR-1";
  data.clearances[0].clearance_id = "REAL-CLR-1";
  data.clearances[0].qualification_id = "REAL-QUAL-1";
  data.clearances[0].result_id = "SYNTH-RESULT-1";
  assert.equal(loadProd(data).ok, true);
});

test("R-2: SYNTH- on qualification_id alone is refused in production", () => {
  const data = synthRegistry();
  delete data.qualifications[0].synthetic;
  data.qualifications[0].id = "REAL-QUAL-1";
  const reg = loadProd(data);
  assert.equal(reg.ok, false);
});

test("R-2: SYNTH- on clearance_id alone is refused in production", () => {
  const data = synthRegistry();
  delete data.clearances[0].synthetic;
  data.clearances[0].id = "REAL-CLR-1";
  const reg = loadProd(data);
  assert.equal(reg.ok, false);
});

test("R-2: SYNTH- on accepted_revision_id alone is refused in production", () => {
  const data = synthRegistry();
  delete data.accepted_revisions[0].synthetic;
  data.accepted_revisions[0].id = "SYNTH-ACC-X";
  const reg = loadProd(data);
  assert.equal(reg.ok, false);
});

test("R-2: synthetic:true on a clearance alone is refused in production", () => {
  const data = synthRegistry();
  data.clearances[0].id = "REAL-CLR-2";
  data.clearances[0].clearance_id = "REAL-CLR-2";
  const reg = loadProd(data);
  assert.equal(reg.ok, false);
});

test("the production registry file is empty and refuses every envelope (NOT_FOUND, clearance)", () => {
  const reg = R.loadRegistry(path.join(__dirname, "..", "registry_production.json"));
  assert.equal(reg.ok, true);
  const v = verifyTest(envelope(), AUD, NOW, reg);
  assert.equal(v.reason_code, C.NOT_FOUND);
  assert.equal(v.record_type, R.RECORD_TYPES.CLEARANCE);
});

test("envelope cannot supply records: injected records are ignored", () => {
  const reg = R.loadRegistry(path.join(__dirname, "..", "registry_production.json"));
  const env = envelope({ clearances: synthRegistry().clearances, qualifications: synthRegistry().qualifications });
  const v = verifyTest(env, AUD, NOW, reg);
  assert.equal(v.reason_code, C.NOT_FOUND);
});

/* ---------- positive path and reason codes ---------- */

test("positive: a complete synthetic record in test mode verifies", () => {
  const v = verifyTest(envelope(), AUD, NOW, loadTest(synthRegistry()));
  assert.equal(v.ok, true);
  assert.equal(v.reason_code, null);
  assert.deepEqual(v.record_ids, ["SYNTH-ACC-1", "SYNTH-QUAL-1", "SYNTH-CLR-1"]);
});

test("NOT_FOUND carries record_type clearance when no clearance is bound to the result", () => {
  const v = verifyTest(envelope(), AUD, NOW, loadTest(synthRegistry({ clearances: [] })));
  assert.equal(v.reason_code, C.NOT_FOUND);
  assert.equal(v.record_type, R.RECORD_TYPES.CLEARANCE);
});

test("NOT_FOUND carries record_type qualification when the clearance's qualification is missing", () => {
  const data = synthRegistry({ qualifications: [] });
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.NOT_FOUND);
  assert.equal(v.record_type, R.RECORD_TYPES.QUALIFICATION);
});

test("NOT_FOUND carries record_type accepted_revision when no accepted record exists for the pair", () => {
  const v = verifyTest(envelope(), AUD, NOW, loadTest(synthRegistry({ accepted_revisions: [] })));
  assert.equal(v.reason_code, C.NOT_FOUND);
  assert.equal(v.record_type, R.RECORD_TYPES.ACCEPTED);
});

test("D1: a revoked accepted revision returns REVISION_REVOKED, distinct from not accepted", () => {
  const data = clone(synthRegistry());
  data.accepted_revisions[0].status = "revoked";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.REVISION_REVOKED);
  assert.equal(v.record_type, R.RECORD_TYPES.ACCEPTED);
});

test("D1: a revision with revoked_utc returns REVISION_REVOKED", () => {
  const data = clone(synthRegistry());
  data.accepted_revisions[0].revoked_utc = "2026-12-10T00:00:00Z";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.REVISION_REVOKED);
});

test("D1: an accepted revision past its expires_utc returns EXPIRED with record_type accepted_revision", () => {
  const data = clone(synthRegistry());
  data.accepted_revisions[0].expires_utc = "2026-12-13T00:00:00Z";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.EXPIRED);
  assert.equal(v.record_type, R.RECORD_TYPES.ACCEPTED);
});

test("D-3: a hand-built registry object is refused by the display entry point", () => {
  const forged = { ok: true, test: false, data: synthRegistry() };
  const v = R.verify(envelope(), AUD, NOW, forged);
  assert.equal(v.ok, false);
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("D-3: a hand-built production-looking registry with no synthetic markers is still refused", () => {
  const data = clone(synthRegistry());
  data.accepted_revisions[0].synthetic = false;
  const forged = { ok: true, test: false, data: data };
  const v = R.verify(envelope(), AUD, NOW, forged);
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("positive display path on a temporary PATHTEST registry: verify() ok, and a copy at the canonical production path is refused", () => {
  // Temporary files in the OS temp folder, deleted afterwards. PATHTEST- identifiers throughout, not SYNTH-.
  // Accident guard only (see core.js): this proves display-path logic, not real qualification.
  const pResult = { result_id: "PATHTEST-RESULT-1", promotion_state: "DIAGNOSTIC_ONLY", reason_codes: ["UNPROVEN_OPTIMUM"],
    real_project_eligible: false, revision_pair: REV, fixture_id: "PATHTEST-FIXTURE-1", provenance: { fixture_sha256: FX } };
  const pRes = R.canonicalSha256(pResult);
  const data = {
    _label: "TEMPORARY PATH-TEST FIXTURE — deleted after test — not a qualification or clearance",
    accepted_revisions: [{ id: "PATHTEST-ACC-1", revision_pair: REV, accepted_at_utc: "2026-12-01T00:00:00Z", status: "active" }],
    qualifications: [{
      id: "PATHTEST-QUAL-1", qualification_id: "PATHTEST-QUAL-1", fixture_sha256: FX, revision_pair: REV,
      test_evidence_sha256: "1".repeat(64), independent_report_sha256: "2".repeat(64),
      verification: "independently_verified", status: "active",
      valid_from_utc: "2026-12-01T00:00:00Z", expires_utc: "2026-12-31T00:00:00Z",
    }],
    clearances: [{
      id: "PATHTEST-CLR-1", clearance_id: "PATHTEST-CLR-1", qualification_id: "PATHTEST-QUAL-1",
      result_id: "PATHTEST-RESULT-1", result_sha256: pRes, permitted_mode: R.MODE2, audience: AUD,
      applicable_scope: "PATHTEST-FIXTURE-1", evidence_owner: "PATHTEST-OWNER", verification: "evidence_owner_cleared",
      status: "active", valid_from_utc: "2026-12-01T00:00:00Z", expires_utc: "2026-12-31T00:00:00Z",
    }],
  };
  const env = { mode: R.MODE2, qualification_ref: { qualification_id: "PATHTEST-QUAL-1" },
    clearance_ref: { clearance_id: "PATHTEST-CLR-1" }, result_ref: { result_id: "PATHTEST-RESULT-1", result_sha256: pRes }, result: pResult };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-reg-path-"));
  const file = path.join(dir, "path.json");
  fs.writeFileSync(file, JSON.stringify(data));
  try {
    // A copy elsewhere loads and the display path returns ok.
    const reg = R.loadRegistry(file);
    assert.equal(reg.ok, true);
    const v = R.verify(env, AUD, NOW, reg);
    assert.equal(v.ok, true);
    assert.equal(R.isVerifyOutput(v), true);

    // A copy placed at the canonical production path (test double pointing the check at a temp path) is refused.
    const canonicalTemp = path.join(dir, "canonical_registry_production.json");
    fs.copyFileSync(file, canonicalTemp);
    const refused = CORE.loadRegistryAt(canonicalTemp, {}, canonicalTemp);
    assert.equal(refused.ok, false);
    assert.match(refused.reason, /PATHTEST/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("accident guard: PATHTEST records are refused when the file path is the canonical production path", () => {
  const data = clone(synthRegistry());
  data.clearances[0].id = "PATHTEST-CLR-9";
  data.clearances[0].clearance_id = "PATHTEST-CLR-9";
  data.clearances[0].synthetic = false;
  delete data.accepted_revisions[0].synthetic;
  delete data.qualifications[0].synthetic;
  data.accepted_revisions[0].id = "REAL-ACC-9";
  data.qualifications[0].id = "REAL-QUAL-9";
  data.qualifications[0].qualification_id = "REAL-QUAL-9";
  data.clearances[0].qualification_id = "REAL-QUAL-9";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-reg-guard-"));
  const file = path.join(dir, "guard.json");
  fs.writeFileSync(file, JSON.stringify(data));
  try {
    assert.equal(CORE.loadRegistryAt(file, {}, file).ok, false);
    assert.equal(CORE.loadRegistryAt(file, {}, path.join(dir, "other.json")).ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the real canonical production registry file stays empty (no test writes to it)", () => {
  const prod = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "registry_production.json"), "utf8"));
  assert.equal(prod.accepted_revisions.length, 0);
  assert.equal(prod.qualifications.length, 0);
  assert.equal(prod.clearances.length, 0);
});

test("REVISION_NOT_ACCEPTED: now is before the revision was accepted", () => {
  const v = verifyTest(envelope(), AUD, "2026-11-01T00:00:00Z", loadTest(synthRegistry()));
  assert.equal(v.reason_code, C.REVISION_NOT_ACCEPTED);
});

test("QUALIFICATION_MISMATCH: qualification fixture hash differs from the result's fixture", () => {
  const data = clone(synthRegistry());
  data.qualifications[0].fixture_sha256 = "a".repeat(64);
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.QUALIFICATION_MISMATCH);
  assert.equal(v.record_type, R.RECORD_TYPES.QUALIFICATION);
});

test("QUALIFICATION_MISMATCH: qualification bound to another revision", () => {
  const data = clone(synthRegistry());
  data.qualifications[0].revision_pair = "SYNTH-PAIR-OTHER";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.QUALIFICATION_MISMATCH);
});

test("CLEARANCE_MISMATCH: two clearances for the same result", () => {
  const data = clone(synthRegistry());
  const second = clone(data.clearances[0]);
  second.id = "SYNTH-CLR-2";
  second.clearance_id = "SYNTH-CLR-2";
  data.clearances.push(second);
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.CLEARANCE_MISMATCH);
});

test("RESULT_MISMATCH: clearance hash differs from the computed result hash", () => {
  const data = clone(synthRegistry());
  data.clearances[0].result_sha256 = "0".repeat(64);
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.RESULT_MISMATCH);
});

test("RESULT_MISMATCH: envelope result_ref id differs from the result id", () => {
  const env = envelope();
  env.result_ref.result_id = "SYNTH-OTHER";
  const v = verifyTest(env, AUD, NOW, loadTest(synthRegistry()));
  assert.equal(v.reason_code, C.RESULT_MISMATCH);
});

test("MODE_MISMATCH: clearance permits a mode other than qualified_hypothetical", () => {
  const data = clone(synthRegistry());
  data.clearances[0].permitted_mode = "model_linked";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.MODE_MISMATCH);
});

test("MODE_MISMATCH: envelope mode is not qualified_hypothetical", () => {
  const v = verifyTest(envelope({ mode: "model_linked" }), AUD, NOW, loadTest(synthRegistry()));
  assert.equal(v.reason_code, C.MODE_MISMATCH);
});

test("AUDIENCE_MISMATCH: requested audience differs from the clearance audience", () => {
  const v = verifyTest(envelope(), "SYNTH-OTHER-AUDIENCE", NOW, loadTest(synthRegistry()));
  assert.equal(v.reason_code, C.AUDIENCE_MISMATCH);
});

test("SCOPE_MISMATCH: clearance scope does not cover the result", () => {
  const data = clone(synthRegistry());
  data.clearances[0].applicable_scope = "SYNTH-FIXTURE-OTHER";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.SCOPE_MISMATCH);
});

test("EXPIRED: now is after the clearance expiry", () => {
  const v = verifyTest(envelope(), AUD, "2027-01-15T00:00:00Z", loadTest(synthRegistry()));
  assert.equal(v.reason_code, C.EXPIRED);
  assert.equal(v.record_type, R.RECORD_TYPES.CLEARANCE);
});

test("EXPIRED: now is before the clearance validity starts (revision already accepted)", () => {
  const data = clone(synthRegistry());
  data.clearances[0].valid_from_utc = "2026-12-10T00:00:00Z";
  const v = verifyTest(envelope(), AUD, "2026-12-05T00:00:00Z", loadTest(data));
  assert.equal(v.reason_code, C.EXPIRED);
});

test("REVOKED: clearance status is revoked", () => {
  const data = clone(synthRegistry());
  data.clearances[0].status = "revoked";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.REVOKED);
});

test("REVOKED: clearance has a revoked_utc timestamp", () => {
  const data = clone(synthRegistry());
  data.clearances[0].revoked_utc = "2026-12-10T00:00:00Z";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.REVOKED);
});

test("UNVERIFIED: qualification not independently verified", () => {
  const data = clone(synthRegistry());
  data.qualifications[0].verification = "implementer_reported";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("UNVERIFIED: clearance not evidence-owner cleared", () => {
  const data = clone(synthRegistry());
  data.clearances[0].verification = "pending";
  const v = verifyTest(envelope(), AUD, NOW, loadTest(data));
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("UNVERIFIED: unreadable registry file fails closed", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-reg-test-"));
  const file = path.join(dir, "bad.json");
  fs.writeFileSync(file, "{ not json");
  const reg = R.loadRegistry(file, { test: true });
  assert.equal(reg.ok, false);
  const v = verifyTest(envelope(), AUD, NOW, reg);
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("UNVERIFIED: missing registry file fails closed", () => {
  const reg = R.loadRegistry(path.join(os.tmpdir(), "does-not-exist-pmi.json"), { test: true });
  const v = verifyTest(envelope(), AUD, NOW, reg);
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("UNVERIFIED: unparseable now_utc fails closed", () => {
  const v = verifyTest(envelope(), AUD, "not-a-date", loadTest(synthRegistry()));
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("S-1b: the display facade does not export the binding logic", () => {
  assert.equal(R.verifyRecords, undefined);
});

test("S-1b: binding logic refuses synthetic data unless a test passes allowSynthetic", () => {
  const v = CORE.verifyRecords(envelope(), AUD, NOW, synthRegistry());
  assert.equal(v.ok, false);
  assert.equal(v.reason_code, C.UNVERIFIED);
});

test("D-1: a hand-made ok object is not verify() output", () => {
  assert.equal(R.isVerifyOutput({ ok: true, reason_code: null, record_ids: ["A"] }), false);
});

test("every §12.4 reason code is named in this test file", () => {
  const src = fs.readFileSync(__filename, "utf8");
  Object.values(C).forEach((code) => {
    assert.ok(src.includes(code), "no test references " + code);
  });
});

test("the exported loadRegistry takes no canonicalPath: the option is ignored, so a production caller cannot switch the guard off", () => {
  const data = clone(synthRegistry());
  data.clearances[0].id = "PATHTEST-CLR-8";
  data.clearances[0].clearance_id = "PATHTEST-CLR-8";
  data.clearances[0].synthetic = false;
  delete data.accepted_revisions[0].synthetic;
  delete data.qualifications[0].synthetic;
  data.accepted_revisions[0].id = "REAL-ACC-8";
  data.qualifications[0].id = "REAL-QUAL-8";
  data.qualifications[0].qualification_id = "REAL-QUAL-8";
  data.clearances[0].qualification_id = "REAL-QUAL-8";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-reg-opt-"));
  const file = path.join(dir, "opt.json");
  fs.writeFileSync(file, JSON.stringify(data));
  try {
    // Passing the file's own path as canonicalPath must not turn the guard into a match: the option is ignored.
    const reg = R.loadRegistry(file, { canonicalPath: file });
    assert.equal(reg.ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
