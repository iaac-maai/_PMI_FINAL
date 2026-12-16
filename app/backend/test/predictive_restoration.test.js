"use strict";
// Predictive Intelligence: project mode gives no prediction; research mode is closed until delivery and cannot reach the project. Invented files only.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const src = (f) => path.join(__dirname, "..", "src", f);
const workspace = require(src("predictive_workspace.js")), research = require(src("research_inference.js"));
const compare = require(src("ifc_compare.js")), store = require(src("ifc_store.js"));
const { createBackend } = require(path.join(__dirname, "..", "server.js"));
const CMP = "CMP-" + "2".repeat(32);
const beam = (v) => ({ material: { Name: "C30/37", constituent_materials: [{ name: "C30/37", category: "Concrete" }] }, authored_quantities: { Q: { NetVolume: v } }, geometry: { mesh_volume_m3: v } });
const record = { project_id: "P-T", assessment_id: CMP, computed_utc: "t", baseline: { revision_id: "REV-0001", file_sha256: "a" }, revised: { revision_id: "REV-0002", file_sha256: "b" },
  result: { rows: [{ global_id: "g1", ifc_class: "IfcBeam", original_values: beam(1), revised_values: beam(2) }, { global_id: "g2", ifc_class: "IfcColumn", original_values: null, revised_values: beam(3) }] } };
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-pred-")); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const serve = async (t, o) => { const s = createBackend(o); await new Promise((r) => s.listen(0, "127.0.0.1", r)); t.after(() => s.close());
  return async (p, i) => { const r = await fetch(`http://127.0.0.1:${s.address().port}${p}`, i); const b = await r.text(); return { status: r.status, type: r.headers.get("content-type"), text: b, json: /json/.test(r.headers.get("content-type")) ? JSON.parse(b) : null }; }; };
function deliver(dir, files) {
  for (const [n, b] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), b); }
  fs.writeFileSync(path.join(dir, "delivery.json"), JSON.stringify({ schema: "pmi-observatory-delivery/1", build: "TEST", source: "test", clearance: "test", files: Object.entries(files).map(([n, b]) => ({ name: n, bytes: Buffer.byteLength(b), sha256: crypto.createHash("sha256").update(b).digest("hex") })) }));
}

test("project mode shows real IFC facts, fills in no model input and refuses the models with reasons", () => {
  const b = workspace.compose(record, { baseline: ["L01"], revised: ["L01", "L02", "L03"] }, "/x");
  const f = (id) => b.ifc_features.find((x) => x.id === id);
  assert.deepEqual([f("elements").baseline, f("elements").revised, f("concrete_volume").baseline, f("concrete_volume").revised, f("levels_with_concrete").revised], [1, 2, 1, 5, 3]);
  assert.equal(b.prediction, null);
  const m = b.models[0];
  assert.deepEqual([m.status, m.value, m.inputs.length], ["REFUSED", null, 9]);
  assert.ok(m.inputs.every((i) => i.value === null && i.status === "INPUT_NOT_AVAILABLE"));
  assert.deepEqual(m.reasons.map((r) => r.code), ["MODEL_INPUTS_NOT_DEFINED_FOR_IFC", "LIKELY_OUTSIDE_MODEL_RANGE", "TARGET_UNIT_UNVERIFIED"]);
  assert.deepEqual([b.binding.comparison_id, b.binding.baseline.file_sha256, b.binding.revised.file_sha256], [CMP, "a", "b"]);
});
test("unknown levels stay unknown and raise no range claim", () => {
  const b = workspace.compose(record, null, "/x");
  assert.equal(b.ifc_features.find((x) => x.id === "levels_with_concrete").revised, null);
  assert.ok(!b.models[0].reasons.some((r) => r.code === "LIKELY_OUTSIDE_MODEL_RANGE"));
});
test("the project route follows the active comparison and refuses a stale one", async (t) => {
  const cur = { state: "CURRENT" };
  t.mock.method(compare, "readAssessment", () => ({ ok: true, record: record })); t.mock.method(store, "comparisonCurrency", () => cur);
  const get = await serve(t, { ifcStoreDir: tmp(t) }), url = `/v1/ifc/projects/P-T/comparisons/${CMP}/predictive`;
  const a = await get(url); assert.deepEqual([a.status, a.json.binding.comparison_id], [200, CMP]);
  assert.equal((await get(url, { method: "POST" })).status, 405);
  cur.state = "STALE"; const b = await get(url); assert.deepEqual([b.status, b.json.reason_code], [409, "ASSESSMENT_STALE"]);
});
test("research mode is closed before delivery and gives no number", async (t) => {
  const get = await serve(t, { ifcStoreDir: tmp(t) });
  const s = (await get("/v1/research/predictive/status")).json;
  assert.deepEqual([s.project_bound, s.used_by_project, s.observatory.status, s.observatory.reason_code], [false, false, "UNAVAILABLE", "OBSERVATORY_NOT_DELIVERED"]);
  assert.equal((await get("/pmi-observatory/index.html")).status, 503);
  for (const a of ["evaluate", "inspect"]) { const r = await get(`/v1/research/predictive/models/historical-duration-v1/${a}`, { method: "POST", body: "{}" }); assert.deepEqual([r.status, r.json.reason_code, r.json.value], [503, "OWNER_EXECUTION_NOT_CONFIGURED", null]); }
  assert.equal((await get("/v1/research/predictive/models/other/evaluate", { method: "POST" })).status, 404);
});
test("delivered files are served unchanged; an altered, unlisted or outside file is refused", async (t) => {
  const dir = tmp(t); deliver(dir, { "index.html": "<p>a</p>\n", "js/app.js": "{}" }); fs.writeFileSync(path.join(dir, "weights.json"), "{}");
  const get = await serve(t, { ifcStoreDir: tmp(t), observatoryDir: dir });
  assert.equal((await get("/v1/research/predictive/status")).json.observatory.status, "READY");
  const m = await get("/pmi-observatory/index.html"); assert.deepEqual([m.status, m.text], [200, "<p>a</p>\n"]); assert.match(m.type, /html/); assert.match((await get("/pmi-observatory/js/app.js")).type, /javascript/);
  for (const n of ["weights.json", "delivery.json", "..%2fweights.json", "js", "js/../weights.json"]) assert.equal((await get("/pmi-observatory/" + n)).status, 404);
  fs.writeFileSync(path.join(dir, "js", "app.js"), "[]");
  assert.deepEqual([(await get("/pmi-observatory/js/app.js")).json.reason_code, (await get("/v1/research/predictive/status")).json.observatory.status], ["FILE_IDENTITY_MISMATCH", "UNAVAILABLE"]);
});
test("research mode is isolated: it loads no project module and no project module loads it", () => {
  const dir = path.join(__dirname, "..", "src"), uses = (f) => Array.from(fs.readFileSync(path.join(dir, f), "utf8").matchAll(/require\(([^)]*)\)/g)).map((m) => m[1]);
  assert.deepEqual(uses("research_inference.js").sort(), ['"./research_duration.js"', '"./research_syn03.js"', '"node:crypto"', '"node:fs"', '"node:path"']);
  assert.ok(uses("research_syn03.js").concat(uses("research_duration.js")).every((u) => /^("node:(crypto|fs|path)"|path\.resolve\(dir, "(inference|component)\.js")$/.test(u)), "the SYN-03 adapter loads only Node built-ins and the hash-verified package, resolved by path");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js") && !/^research_(inference|syn03|duration)\.js$/.test(x))) assert.ok(!uses(f).some((u) => /research_(inference|syn03|duration)/.test(u)), f);
});
test("the three protected data files are never served, also when present, and cannot be listed as delivered", async (t) => {
  const dir = tmp(t), data = ["model", "ood_policy", "examples"].map((n) => `data/${n}.js`); deliver(dir, { "index.html": "x" });
  fs.mkdirSync(path.join(dir, "data")); for (const n of data) fs.writeFileSync(path.join(dir, n), "INVENTED");
  const get = await serve(t, { ifcStoreDir: tmp(t), observatoryDir: dir }), s = (await get("/v1/research/predictive/status")).json.observatory;
  assert.deepEqual([s.status, s.withheld.map((w) => w.name)], ["READY", data]);
  for (const n of data.concat("DATA/Model.js")) { const r = await get("/pmi-observatory/" + n); assert.equal(r.status === 503 ? r.json.reason_code : null, "PROTECTED_DATA_NOT_AVAILABLE", n); }
  // The research file is served only when listed, and only with the bytes its owner released.
  fs.writeFileSync(path.join(dir, "data", "research.js"), "INVENTED");
  assert.equal((await get("/pmi-observatory/data/research.js")).json.reason_code, "FILE_NOT_IN_DELIVERY");
  deliver(dir, { "index.html": "x", "data/research.js": "INVENTED" });
  assert.equal((await get("/v1/research/predictive/status")).json.observatory.reason_code, "DELIVERY_RECORD_INVALID");
  assert.equal((await get("/pmi-observatory/data/research.js")).status, 503);
  deliver(dir, { "index.html": "x", "data/model.js": "INVENTED" });
  assert.equal((await get("/v1/research/predictive/status")).json.observatory.reason_code, "DELIVERY_RECORD_INVALID");
  deliver(dir, { "index.html": "x" }); fs.writeFileSync(path.join(dir, "delivery.json"), fs.readFileSync(path.join(dir, "delivery.json"), "utf8").replace('"index.html"', '"js/../index.html"'));
  assert.equal((await get("/v1/research/predictive/status")).json.observatory.reason_code, "DELIVERY_RECORD_INVALID");
});
// The released research file itself is needed: the server accepts no other bytes under that name.
const REAL = path.join(__dirname, "..", "..", "observatory_delivery");
test("Cambridge starts from a page without the protected scripts; the delivered page and files stay unchanged", { skip: !fs.existsSync(path.join(REAL, "data", "research.js")) && "released research file not installed" }, async (t) => {
  const dir = tmp(t); fs.cpSync(REAL, dir, { recursive: true });
  const get = await serve(t, { ifcStoreDir: tmp(t), observatoryDir: dir }), names = ["data/model.js", "data/ood_policy.js", "data/examples.js", "js/app.js"], tag = (n) => `<script src="${n}"></script>`;
  const o = (await get("/v1/research/predictive/status")).json.observatory;
  assert.deepEqual([o.status, o.entry, o.start, o.not_loaded], ["READY", "/pmi-observatory/research-only.html", "RESEARCH_ONLY", names]);
  const original = fs.readFileSync(path.join(REAL, "index.html"), "utf8"), page = await get(o.entry);
  assert.deepEqual([page.status, page.text], [200, names.reduce((h, n) => h.replace(tag(n), ""), original)]); assert.match(page.type, /html/);
  for (const n of names) assert.ok(original.includes(tag(n)) && !page.text.includes(n), n);
  for (const n of ["data/research.js", "js/mlp.js", "js/charts.js", "js/network3d.js"]) assert.ok(page.text.includes(tag(n)), n);
  assert.equal((await get("/pmi-observatory/index.html")).text, original);
  assert.equal(crypto.createHash("sha256").update((await get("/pmi-observatory/data/research.js")).text).digest("hex"), "b4c40705426fefe5b76b035cd44ab454ce08aa76576835c1068802d86908298e");
  fs.appendFileSync(path.join(dir, "index.html"), " ");
  assert.deepEqual([(await get("/v1/research/predictive/status")).json.observatory.entry, (await get(o.entry)).status], [null, 404]);
});
test("without the research file, or with an unexpected page, the delivered page is the entry", async (t) => {
  const dir = tmp(t), four = ["data/model.js", "data/ood_policy.js", "data/examples.js", "js/app.js"].map((n) => `<script src="${n}"></script>`).join("");
  deliver(dir, { "index.html": four });
  const get = await serve(t, { ifcStoreDir: tmp(t), observatoryDir: dir }), o = (await get("/v1/research/predictive/status")).json.observatory;
  assert.deepEqual([o.entry, o.start, o.not_loaded], ["/pmi-observatory/index.html", "DELIVERED_PAGE", []]);
  assert.equal((await get("/pmi-observatory/research-only.html")).status, 404);
});
// RC15: project-aware applicability. Each model is assessed per input; nothing is substituted; nothing reaches the deterministic pipeline.
test("active project: SYN-03 and Duration V1 are assessed input by input, neither is eligible, nothing is predicted", () => {
  const b = workspace.compose(record, { baseline: ["L01"], revised: ["L01", "L02", "L03"] }, "/x");
  const s = b.models.find((m) => m.model_id === "syn-03"), d = b.models.find((m) => m.model_id === "historical-duration-v1");
  assert.deepEqual([s.eligible, s.value, d.eligible, d.value, b.prediction], [false, null, false, null, null]);
  const st = Object.fromEntries(s.inputs.map((i) => [i.name, i.status]));
  assert.equal(st.design_indicator, "NO_IFC_COUNTERPART"); assert.equal(st.span_m, "NOT_EXTRACTED"); assert.equal(st["graph (64 nodes, 112 edges)"], "INCOMPATIBLE");
  assert.ok(s.reasons.some((r) => r.code === "SYN03_GRAPH_CONTRACT") && s.reasons.some((r) => r.code === "SYNTHETIC_EXAMPLES_ONLY"));
  assert.ok(d.inputs.every((i) => i.value === null && typeof i.source === "string" && i.source.length > 0));
  assert.ok(Object.entries(b.decision_support).filter(([k]) => k.startsWith("feeds_")).every(([, v]) => v === false));
});
test("active project: Duration V1 is withheld for the files released from HOLD (MALAGA)", { skip: !require("node:fs").existsSync(require("node:path").join(__dirname, "..", "..", "inference", "duration_v1")) && "protected Duration V1 artifacts are not published" }, () => {
  const old = process.env.PMI_GENERATION_INPUTS_DIR; process.env.PMI_GENERATION_INPUTS_DIR = path.join(__dirname, "..", "..", "generation_inputs");
  try {
    const rec = JSON.parse(JSON.stringify(record)); rec.baseline.file_sha256 = "467a56faf9e406437e7ab34432e6c4cfadfd5872041f12cd2cb6ce956eda53cd";
    const held = workspace.compose(rec, null, "/x").models.find((m) => m.model_id === "historical-duration-v1");
    assert.equal(held.reasons[0].code, "WITHHELD_FOR_PROJECT");
    assert.ok(!workspace.compose(record, null, "/x").models.find((m) => m.model_id === "historical-duration-v1").reasons.some((r) => r.code === "WITHHELD_FOR_PROJECT"));
  } finally { if (old === undefined) delete process.env.PMI_GENERATION_INPUTS_DIR; else process.env.PMI_GENERATION_INPUTS_DIR = old; }
});
test("decision isolation: no scheduling, cost, finding or recovery module loads the predictive composer or any research model", () => {
  const dir = path.join(__dirname, "..", "src"), re = /require\([^)]*(predictive_workspace|research_syn03|research_duration|research_inference)/;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js") && !/^(predictive_workspace|research_inference|research_syn03|research_duration)\.js$/.test(x))) assert.ok(!re.test(fs.readFileSync(path.join(dir, f), "utf8")), f);
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.ok(!/require\([^)]*research_(syn03|duration)/.test(server));
});
