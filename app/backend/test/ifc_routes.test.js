"use strict";
// Route tests for IFC upload and history (Claude 11). Temporary store; no engine is run.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { createBackend } = require(path.join(__dirname, "..", "server.js"));

function ifcText(schema, guid, extra) {
  return ["ISO-10303-21;", "HEADER;", "FILE_SCHEMA(('" + (schema || "IFC4") + "'));", "ENDSEC;", "DATA;",
    "#1=IFCPROJECT('" + (guid || "0STO4akPrJMfr9CvOv6O2I") + "',$,$,$,$,$,$,$,$);", extra || "", "ENDSEC;", "END-ISO-10303-21;", ""].join("\n");
}
const BASE = Buffer.from(ifcText("IFC4", "0STO4akPrJMfr9CvOv6O2I", "#2=IFCWALL('W1',$,$,$,$,$,$,$,$);"), "latin1");

async function withServer(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-ifc-route-"));
  const server = createBackend({ ifcStoreDir: dir });
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  const port = server.address().port;
  const base = "http://127.0.0.1:" + port;
  const hdr = { Host: "127.0.0.1:" + port };
  try { await fn(base, hdr, dir); } finally { await new Promise(function (r) { server.close(r); }); }
}
// RC14 (F01): every upload carries the confirmed declaration for the SHA-256 of its bytes.
const ALL = ["geometry", "comparison", "quantities", "schedules", "cost_time"];
function declared(bytes) { return { authorized_by: "Test Person", scopes: ALL, confirmed: true, file_sha256: crypto.createHash("sha256").update(bytes).digest("hex") }; }
function post(base, hdr, body, ctype) {
  return fetch(base + "/v1/ifc/revisions", { method: "POST", headers: Object.assign({ "content-type": ctype || "application/json" }, hdr), body: typeof body === "string" ? body : JSON.stringify(body) });
}

test("POST stores a valid baseline (201), preserves bytes, and GET returns the history", async function () {
  await withServer(async function (base, hdr, dir) {
    const r = await post(base, hdr, { project_id: "RP1", role: "baseline", filename: "base.ifc", content_base64: BASE.toString("base64"), authorization: declared(BASE) });
    assert.equal(r.status, 201);
    const j = await r.json();
    assert.equal(j.status, "stored");
    assert.equal(j.revision.file_sha256, crypto.createHash("sha256").update(BASE).digest("hex"));
    assert.equal(j.computation.status, "NOT_EXECUTED");
    const stored = fs.readFileSync(path.join(dir, "RP1", "objects", j.revision.file_sha256 + ".ifc"));
    assert.ok(stored.equals(BASE));
    const h = await fetch(base + "/v1/ifc/projects/RP1/revisions", { headers: hdr });
    assert.equal(h.status, 200);
    const hj = await h.json();
    assert.equal(hj.history.revisions.length, 1);
  });
});

test("POST refusals: wrong content type 415; bad JSON 400; bad base64 400; invalid IFC 422; missing baseline 422", async function () {
  await withServer(async function (base, hdr) {
    assert.equal((await post(base, hdr, "x", "text/plain")).status, 415);
    assert.equal((await post(base, hdr, "{not json")).status, 400);
    assert.equal((await post(base, hdr, { project_id: "RP2", role: "baseline", filename: "a.ifc", content_base64: "%%%", authorization: declared(BASE) })).status, 400);
    const bad = await post(base, hdr, { project_id: "RP2", role: "baseline", filename: "a.ifc", content_base64: Buffer.from("plain text").toString("base64"), authorization: declared(Buffer.from("plain text")) });
    assert.equal(bad.status, 422);
    assert.equal((await bad.json()).reason_code, "IFC_HEADER_INVALID");
    const rev = await post(base, hdr, { project_id: "RP2", role: "revised", filename: "r.ifc", content_base64: BASE.toString("base64"), authorization: declared(BASE) });
    assert.equal(rev.status, 422);
    assert.equal((await rev.json()).reason_code, "BASELINE_REQUIRED");
  });
});

test("GET history for an invalid project id is refused (400); unknown project gives an empty history", async function () {
  await withServer(async function (base, hdr) {
    const bad = await fetch(base + "/v1/ifc/projects/" + encodeURIComponent("bad id") + "/revisions", { headers: hdr });
    assert.equal(bad.status, 400);
    const empty = await fetch(base + "/v1/ifc/projects/NOPE/revisions", { headers: hdr });
    assert.equal(empty.status, 200);
    assert.equal((await empty.json()).history.revisions.length, 0);
  });
});

test("method not allowed on the upload route: GET is 405", async function () {
  await withServer(async function (base, hdr) {
    const g = await fetch(base + "/v1/ifc/revisions", { headers: hdr });
    assert.equal(g.status, 405);
  });
});

test("malformed UTF-8 request bodies are refused, never silently replaced (IFC upload and II assess)", async function () {
  await withServer(async function (base, hdr) {
    // Invalid UTF-8 byte 0xff inside a JSON string (filename) and inside the project id.
    const badName = Buffer.from('{"project_id":"RP9","role":"baseline","filename":"a\xff.ifc","content_base64":"' + BASE.toString("base64") + '"}', "latin1");
    const r1 = await fetch(base + "/v1/ifc/revisions", { method: "POST", headers: Object.assign({ "content-type": "application/json" }, hdr), body: badName });
    assert.equal(r1.status, 400);
    assert.equal((await r1.json()).reason_code, "BODY_INVALID_UTF8");
    const badII = Buffer.from('{"changes":{"x":"\xff"},"registers":{}}', "latin1");
    const r2 = await fetch(base + "/v1/information-intelligence/assess", { method: "POST", headers: Object.assign({ "content-type": "application/json" }, hdr), body: badII });
    assert.equal(r2.status, 400);
    assert.equal((await r2.json()).status, "invalid_input");
  });
});
