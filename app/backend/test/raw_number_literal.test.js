"use strict";
// Raw-text ingest check for integer-valued float literals (PMI-LEAD-20261213-SEQ-INTEGRATION-06 §4).
// JSON.parse loses the literal form, so 41.0 and 41 digest the same. The check refuses the literal before parsing.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const programmeEdit = require(path.join(__dirname, "..", "src", "programme_edit.js"));
const { createBackend } = require(path.join(__dirname, "..", "server.js"));

// The programme-edit route is off by default in this build (PMI_PROGRAMME_EDIT_ENABLED). Tests of its validation switch it on for
// their own duration; the default stays covered by the "off by default" test in programme_edit.test.js.
function withProgrammeEdit(fn) {
  return async function () {
    const saved = process.env.PMI_PROGRAMME_EDIT_ENABLED;
    process.env.PMI_PROGRAMME_EDIT_ENABLED = "1";
    try { await fn(); } finally { if (saved === undefined) delete process.env.PMI_PROGRAMME_EDIT_ENABLED; else process.env.PMI_PROGRAMME_EDIT_ENABLED = saved; }
  };
}

test("raw check refuses a fractional literal that is integer-valued (41.0)", () => {
  assert.equal(programmeEdit.rawNumberLiteralCheck('{"duration":41.0}'), "NON_CANONICAL_NUMBER");
});

test("raw check refuses exponent forms, whatever their value", () => {
  assert.equal(programmeEdit.rawNumberLiteralCheck('{"d":1e3}'), "NON_CANONICAL_NUMBER");
  assert.equal(programmeEdit.rawNumberLiteralCheck('{"d":4.1E1}'), "NON_CANONICAL_NUMBER");
});

test("raw check accepts plain integers, negatives and zero", () => {
  assert.equal(programmeEdit.rawNumberLiteralCheck('{"d":41,"e":-7,"f":0,"g":[1,2]}'), null);
});

test("raw check ignores number-like text inside strings and key names", () => {
  assert.equal(programmeEdit.rawNumberLiteralCheck('{"note":"41.0 and 1e3","k":"a\\"41.5"}'), null);
});

test("raw check ignores literals true, false and null", () => {
  assert.equal(programmeEdit.rawNumberLiteralCheck('{"a":true,"b":false,"c":null}'), null);
});

test("seq route: a raw 41.0 literal in the request is refused non-200 with an error-only body", async () => {
  const server = createBackend({});
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  const url = "http://127.0.0.1:" + server.address().port + "/v1/seq-display-decision";
  try {
    const raw = '{"envelope":{"mode":"unavailable","qualification_ref":null,"clearance_ref":null,"result_ref":null,"result":{"duration":41.0}},"audience":"x","programme_sha256":null}';
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: raw });
    assert.notEqual(r.status, 200);
    assert.deepEqual(await r.json(), { error: "NON_CANONICAL_NUMBER" });
  } finally {
    await new Promise(function (r) { server.close(r); });
  }
});

test("display-check and programme-edit report NON_CANONICAL_NUMBER, not invalid JSON", withProgrammeEdit(async () => {
  const server = createBackend({});
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    const raw = '{"envelope":{"result":{"duration":41.0}},"audience":"x","programme_sha256":null}';
    const dc = await fetch(base + "/v1/display-check", { method: "POST", headers: { "content-type": "application/json" }, body: raw });
    const dcj = await dc.json();
    assert.equal(dcj.reason_code, "NON_CANONICAL_NUMBER");
    assert.equal(dcj.error, "non-canonical number literal");
    const pe = await fetch(base + "/v1/programme-edit", { method: "POST", headers: { "content-type": "application/json" }, body: '{"x":41.0}' });
    const pej = await pe.json();
    assert.equal(pej.refusal_code, "EDIT_INVALID_REQUEST");
    assert.match(pej.error, /^NON_CANONICAL_NUMBER/);
  } finally {
    await new Promise(function (r) { server.close(r); });
  }
}));
