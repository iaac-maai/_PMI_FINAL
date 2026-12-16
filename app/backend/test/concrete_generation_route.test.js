"use strict";
// HTTP behaviour of the generation route and of the scope limits. The engine is replaced and counted; no computation runs here.
process.env.PMI_SCHEDULING_ENABLED = "1"; // read once when the modules load; this file runs in its own process
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const src = (f) => require(path.join(__dirname, "..", "src", f));
const compare = src("ifc_compare.js"), currency = src("ifc_store.js"), ii = src("ii_integration.js"), bridge = src("scheduling_ii_invoke.js"), results = src("scheduling_result_store.js"), gen = src("concrete_generation.js");
const { createBackend } = require(path.join(__dirname, "..", "server.js"));
const CMP = "CMP-" + "1".repeat(32), HASH = "a".repeat(64);

async function withServer(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-genr-")), calls = [], undo = [], state = { currency: "CURRENT" };
  const stub = (o, name, f) => { const old = o[name]; undo.push(() => { o[name] = old; }); o[name] = function (...a) { calls.push(name); return f(...a); }; };
  stub(compare, "readAssessment", () => ({ ok: true, record: { assessment_id: CMP } }));
  stub(currency, "comparisonCurrency", () => ({ state: state.currency }));
  stub(ii, "readInformationIntelligence", async () => ({ httpStatus: 200, body: { view: {} } }));
  stub(bridge, "invokeBridge", async () => assert.fail("engine called"));
  const server = createBackend({ ifcStoreDir: dir });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const call = async (route, opts) => {
    calls.length = 0;
    const r = await fetch(`http://127.0.0.1:${server.address().port}/v1/ifc/projects/P-T/comparisons/${CMP}/${route}`, opts);
    return { status: r.status, body: await r.json() };
  };
  const post = (route, body, type) => call(route, { method: "POST", headers: { "content-type": type || "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  try { await fn({ call, post, calls, dir, stub, state }); } finally { await new Promise((r) => server.close(r)); undo.reverse().forEach((f) => f()); fs.rmSync(dir, { recursive: true, force: true }); }
}
const G = "concrete-programme/generation";

test("generation: bad requests and unmet conditions are refused before anything runs or is written", () => withServer(async ({ call, post, calls, dir, state }) => {
  assert.equal((await call(G, { method: "DELETE" })).status, 405);
  assert.equal((await post(G, "{}", "text/plain")).status, 415);
  assert.equal((await post(G, { requested_by: "x".repeat(5000) })).status, 413);
  for (const b of ["{broken", "null", "[]", {}, { requested_by: "1" }, { requested_by: ["Test"] }, { requested_by: "Test", engines_dir: "x" }]) {
    const r = await post(G, b);
    assert.deepEqual([r.status, r.body.reason_code, calls.length], [400, "REQUESTED_BY_INVALID", 0], JSON.stringify(b));
  }
  const r = await post(G, { requested_by: "Test" });
  assert.equal(r.status, 403);
  assert.equal(r.body.gates.some((g) => !g.ok), true);
  const s = (await call(G)).body;
  assert.deepEqual([s.ready, s.busy, s.run, s.history, s.stored_result], [false, false, null, [], null]);
  state.currency = "STALE";
  assert.deepEqual([(await post(G, { requested_by: "Test" })).body.reason_code, (await call(G)).status], ["ASSESSMENT_STALE", 409]);
  assert.deepEqual(fs.readdirSync(dir), []);
}));

test("whole-building computation is refused although the engine is on", () => withServer(async ({ call, calls }) => {
  const r = await call("scheduling", { headers: { "x-pmi-scheduling-assess": "1" } });
  assert.deepEqual([r.status, r.body.reason_code], [403, "SCOPE_NOT_AUTHORIZED"]);
  assert.equal(calls.includes("invokeBridge"), false);
}));

test("a selection reaches the engine only for concrete-only results that meet every condition", () => withServer(async ({ post, stub }) => {
  let ready = true;
  const kinds = [];
  stub(gen, "gates", () => ({ ready: ready, gates: [] }));
  stub(bridge, "invokeBridge", async () => ({ kind: "RESULT" }));
  stub(results, "hasResponse", () => true);
  stub(results, "loadResponse", () => ({ ok: true, response_sha256: HASH, provenance: {} }));
  stub(results, "select", async (l, b, invoke) => { kinds.push((await invoke("select", {})).kind); return { ok: true }; });
  stub(results, "view", () => ({ status: "RESULT" }));
  const body = { strategy_id: "QD-REC-1", selected_by: "Test", basis: "Synthetic test", response_sha256: HASH };
  await post("concrete-scheduling/selection", body);
  await post("scheduling/selection", body);
  ready = false;
  await post("concrete-scheduling/selection", body);
  assert.deepEqual(kinds, ["RESULT", "DISABLED", "DISABLED"]);
  assert.equal((await post("concrete-scheduling/selection", { strategy_id: "MS-REC-C" })).status, 403);
}));
