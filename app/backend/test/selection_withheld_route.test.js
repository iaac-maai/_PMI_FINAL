"use strict";
// HTTP order of the selection routes: a withheld strategy is refused right after the JSON body is parsed.
// No engine, no project data: every function that reads a result, runs a selection or writes is replaced and counted.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const src = (f) => require(path.join(__dirname, "..", "src", f));
const compare = src("ifc_compare.js"), currency = src("ifc_store.js"), ii = src("ii_integration.js"), bridge = src("scheduling_ii_invoke.js"), results = src("scheduling_result_store.js");
const { createBackend } = require(path.join(__dirname, "..", "server.js"));

const HASH = "a".repeat(64), CMP = "CMP-" + "1".repeat(32);
const routes = ["scheduling", "concrete-scheduling"];
const full = (id, hash) => ({ strategy_id: id, selected_by: "Test", basis: "Synthetic test", response_sha256: hash });

async function withServer(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-held-")), calls = [], undo = [];
  const stub = (o, name, reply) => { const old = o[name]; undo.push(() => { o[name] = old; }); o[name] = function () { calls.push(name); return reply; }; };
  const real = results.select;
  stub(compare, "readAssessment", { ok: true, record: { assessment_id: CMP } });
  stub(currency, "comparisonCurrency", { state: "CURRENT" });
  stub(ii, "readInformationIntelligence", Promise.resolve({ httpStatus: 200, body: { view: {} } }));
  stub(results, "hasResponse", true);
  stub(results, "loadResponse", { ok: true, response_sha256: HASH });
  stub(results, "select", Promise.resolve({ ok: true }));
  stub(results, "view", { status: "RESULT" });
  stub(bridge, "invokeBridge", Promise.resolve({ kind: "DISABLED" }));
  const server = createBackend({ ifcStoreDir: dir });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const send = async (route, body, cmp) => {
    calls.length = 0;
    const r = await fetch(`http://127.0.0.1:${server.address().port}/v1/ifc/projects/P-T/comparisons/${cmp || CMP}/${route}/selection`,
      { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: r.status, body: await r.json(), calls: calls.slice() };
  };
  try { await fn(send, real, dir); } finally { await new Promise((r) => server.close(r)); undo.forEach((f) => f()); fs.rmSync(dir, { recursive: true, force: true }); }
}

test("a withheld strategy gets the same 403 whatever else the request holds, before any result access", () => withServer(async (send, real, dir) => {
  const bodies = {
    "ID only": { strategy_id: "MS-REC-C" },
    "current hash": full("MS-REC-C", HASH),
    "old hash": full("MS-REC-C", "0".repeat(64)),
    "no hash": { strategy_id: "MS-REC-C", selected_by: "Test", basis: "Synthetic test" },
    "invalid other fields": { strategy_id: "MS-REC-C", selected_by: 1, basis: null, response_sha256: [], extra: {} },
  };
  for (const route of routes) for (const [name, body] of Object.entries(bodies)) {
    const r = await send(route, body);
    assert.deepEqual([r.status, r.body], [403, { status: "refused", reason_code: "STRATEGY_WITHHELD" }], route + ", " + name);
    assert.deepEqual(r.calls, [], route + ", " + name);
  }
  // A comparison that does not exist is not looked up either.
  assert.equal((await send("scheduling", { strategy_id: "MS-REC-C" }, "CMP-" + "9".repeat(32))).status, 403);
  assert.deepEqual(fs.readdirSync(dir), []);
  // The check inside the result store stays in place.
  const unreadable = new Proxy({}, { get: () => assert.fail("result accessed") });
  assert.deepEqual(await real(unreadable, full("MS-REC-C", HASH), assert.fail, "t"), { ok: false, status: 403, reason_code: "STRATEGY_WITHHELD" });
}));

test("other requests still go through every existing check", () => withServer(async (send) => {
  for (const route of routes) {
    const r = await send(route, full("QD-REC-1", HASH));
    assert.equal(r.status, 200);
    assert.deepEqual(r.calls.filter((c) => ["readAssessment", "hasResponse", "loadResponse", "select", "view"].includes(c)),
      ["readAssessment", "hasResponse", "loadResponse", "select", "loadResponse", "view"]);
  }
  // Anything that is not the withheld ID is left to the existing validation.
  for (const body of ["{broken", "null", "[\"MS-REC-C\"]", { strategy_id: ["MS-REC-C"] }, {}]) assert.ok((await send("scheduling", body)).calls.includes("select"));
  results.hasResponse = () => false;
  assert.deepEqual([(await send("scheduling", full("QD-REC-1", HASH))).body.reason_code], ["SCHEDULING_RESULT_MISSING"]);
  compare.readAssessment = () => ({ ok: false, status: 404, reason_code: "ASSESSMENT_NOT_FOUND" });
  assert.deepEqual([(await send("scheduling", full("QD-REC-1", HASH))).status], [404]);
}));
