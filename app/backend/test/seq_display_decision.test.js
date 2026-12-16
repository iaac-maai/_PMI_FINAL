"use strict";
// Route /v1/seq-display-decision (contract pmi-seq-display-decision/1, Claude 4). Claude 11 implementation.
// Covers request-shape refusals (non-200, {error} only), registry refusals (200 with decision REFUSED and the §3 objects),
// and the fail-closed applicability and release gate. The AUTHORIZED path needs a registry that emits applicability,
// release and validity; the production registry does not, so AUTHORIZED is not reachable and is not tested here.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createBackend } = require(path.join(__dirname, "..", "server.js"));

async function withServer(fn) {
  const server = createBackend({});
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  const port = server.address().port;
  try { await fn("http://127.0.0.1:" + port + "/v1/seq-display-decision"); } finally {
    await new Promise(function (r) { server.close(r); });
  }
}
const FIVE = { mode: "unavailable", qualification_ref: null, clearance_ref: null, result_ref: null, result: null };
const SECTION3 = ["qualification", "applicability", "release", "validity"];
const BINDINGS = ["envelope_sha256", "result_id", "revision_pair", "programme_sha256", "audience"];

function post(url, body) {
  return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
function assertNon200Error(status, json, code) {
  assert.equal(status >= 400 && status < 500 || status === 503, true, "status " + status);
  assert.deepEqual(Object.keys(json), ["error"]);
  assert.equal(json.error, code);
}
function assertRefused(json) {
  assert.deepEqual(Object.keys(json).sort(), ["decision", "envelope"]);
  assert.equal(json.decision.decision, "REFUSED");
  assert.equal(json.decision.contract, "pmi-seq-display-decision/1");
  BINDINGS.forEach(function (k) { assert.equal(json.decision[k], null, k); });
  SECTION3.forEach(function (k) { assert.ok(Object.prototype.hasOwnProperty.call(json.decision, k), "§3 object " + k); });
  assert.equal(json.decision.expired, false);
  assert.match(json.decision.evaluated_at_utc, /^\d{4}-\d{2}-\d{2}T/);
}

test("missing envelope: non-200 {error} ENVELOPE_INVALID", async () => {
  await withServer(async function (url) {
    const r = await post(url, { audience: "x", programme_sha256: null });
    assertNon200Error(r.status, await r.json(), "ENVELOPE_INVALID");
  });
});

test("envelope with an extra key: non-200 {error} ENVELOPE_INVALID", async () => {
  await withServer(async function (url) {
    const r = await post(url, { envelope: Object.assign({ extra: 1 }, FIVE), audience: "x", programme_sha256: null });
    assertNon200Error(r.status, await r.json(), "ENVELOPE_INVALID");
  });
});

test("envelope holding a non-integer number: non-200 {error} NON_CANONICAL_NUMBER (raw-text check runs before parsing)", async () => {
  await withServer(async function (url) {
    const r = await post(url, { envelope: Object.assign({}, FIVE, { result: { x: 1.5 } }), audience: "x", programme_sha256: null });
    assertNon200Error(r.status, await r.json(), "NON_CANONICAL_NUMBER");
  });
});

test("non-JSON content type: non-200 {error} only", async () => {
  await withServer(async function (url) {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
    assertNon200Error(r.status, await r.json(), "CONTENT_TYPE_NOT_ALLOWED");
  });
});

test("GET: non-200 {error} only", async () => {
  await withServer(async function (url) {
    const r = await fetch(url, { method: "GET" });
    assertNon200Error(r.status, await r.json(), "METHOD_NOT_ALLOWED");
  });
});

test("unknown programme digest: 200 REFUSED with PROGRAMME_DIGEST_MISMATCH and §3 objects present", async () => {
  await withServer(async function (url) {
    const env = Object.assign({}, FIVE, { result: { result_id: "R" } });
    const r = await post(url, { envelope: env, audience: "x", programme_sha256: "0".repeat(64) });
    assert.equal(r.status, 200);
    const j = await r.json();
    assertRefused(j);
    assert.equal(j.decision.reason_code, "PROGRAMME_DIGEST_MISMATCH");
  });
});

test("five-key envelope with no resolvable records: 200 REFUSED, never AUTHORIZED", async () => {
  await withServer(async function (url) {
    const r = await post(url, { envelope: FIVE, audience: "x", programme_sha256: null });
    assert.equal(r.status, 200);
    const j = await r.json();
    assertRefused(j);
    assert.notEqual(j.decision.decision, "AUTHORIZED");
  });
});

// Applicability and release branch (Claude 5 open item 1). The production registry emits no §3 objects, so these tests
// replace registry.verify with a TEST DOUBLE that reports ok with chosen objects. The double is not a registry fixture
// and no test here reaches AUTHORIZED. The real registry module is restored after each test.
const fs = require("node:fs");
const os = require("node:os");
const programmeEdit = require(path.join(__dirname, "..", "src", "programme_edit.js"));
const registryModule = require(path.join(__dirname, "..", "..", "registry", "src", "registry.js"));

async function withBranchCase(verifyDouble, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "seq-branch-"));
  const programme = { programme_id: "BRANCH-TEST", activities: [] };
  const digest = programmeEdit.programmeDigest(programme);
  fs.mkdirSync(path.join(dir, "programmes"), { recursive: true });
  fs.writeFileSync(path.join(dir, "programmes", digest + ".json"), JSON.stringify({ programme: programme }), "utf8");
  const original = registryModule.verify;
  registryModule.verify = verifyDouble;
  const server = createBackend({ programmeStoreDir: dir });
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  const url = "http://127.0.0.1:" + server.address().port + "/v1/seq-display-decision";
  const envelope = {
    mode: "qualified_hypothetical",
    qualification_ref: { qualification_id: "Q1" },
    clearance_ref: { clearance_id: "C1" },
    result_ref: { result_id: "R1" },
    result: { result_id: "R1", revision_pair: "REV-A|REV-B", programme_sha256: digest },
  };
  try {
    await fn(url, { envelope: envelope, audience: "test-audience", programme_sha256: digest });
  } finally {
    registryModule.verify = original;
    await new Promise(function (r) { server.close(r); });
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function verifiedWithoutSection3() {
  return { ok: true, reason_code: null, record_type: "clearance", record_ids: ["Q1", "C1"] };
}

test("branch: registry verifies but emits no applicability/release/validity: 200 REFUSED UNVERIFIED (fail closed)", async () => {
  await withBranchCase(verifiedWithoutSection3, async function (url, body) {
    const r = await post(url, body);
    assert.equal(r.status, 200);
    const j = await r.json();
    assertRefused(j);
    assert.equal(j.decision.reason_code, "UNVERIFIED");
    assert.equal(j.decision.applicability.reason, "APPLICABILITY_AND_RELEASE_NOT_IMPLEMENTED_IN_REGISTRY");
  });
});

test("branch: applicability WITHHELD: 200 REFUSED with the applicability reason, never AUTHORIZED", async () => {
  const withheld = function () {
    return Object.assign(verifiedWithoutSection3(), {
      applicability: { determination: "WITHHELD", reason: "APPLICABILITY_WITHHELD", record_id: "A1" },
      release: { record_id: "C1", status: "PERMITTED" },
      validity: { expires_utc: null, record_id: null },
    });
  };
  await withBranchCase(withheld, async function (url, body) {
    const r = await post(url, body);
    const j = await r.json();
    assertRefused(j);
    assert.equal(j.decision.reason_code, "APPLICABILITY_WITHHELD");
    assert.notEqual(j.decision.decision, "AUTHORIZED");
  });
});

test("branch: applicability ESTABLISHED but release NOT_PERMITTED: 200 REFUSED CLEARANCE_MISMATCH", async () => {
  const notPermitted = function () {
    return Object.assign(verifiedWithoutSection3(), {
      applicability: { determination: "ESTABLISHED", reason: null, record_id: "A1" },
      release: { record_id: "C1", status: "NOT_PERMITTED" },
      validity: { expires_utc: null, record_id: null },
    });
  };
  await withBranchCase(notPermitted, async function (url, body) {
    const r = await post(url, body);
    const j = await r.json();
    assertRefused(j);
    assert.equal(j.decision.reason_code, "CLEARANCE_MISMATCH");
    assert.notEqual(j.decision.decision, "AUTHORIZED");
  });
});
