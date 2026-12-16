"use strict";
// The readiness check says what the programme needs and never corrects or estimates. Synthetic data only; no engine is run.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
const { summarize, classify, readiness } = require("../src/ifc_readiness.js");
const store = require("../src/ifc_store.js");
const RATES = ["column", "slab", "wall"].map((category) => ({ category, grade: "C30/37" })), CON = { name: "C30/37", category: "concrete" };
const el = (o) => Object.assign({ global_id: "G", ifc_class: "IfcColumn", name: "C", storey: "L01", materials: [CON], net_volumes: [1.5] }, o);

test("every element gets one outcome", () => {
  for (const [o, want] of [[{}, "READY"], [{ net_volumes: [] }, "NO_VOLUME"], [{ net_volumes: [1, 2] }, "CONFLICTING_VOLUME"], [{ net_volumes: [0] }, "INVALID_VOLUME"], [{ net_volumes: [-1] }, "INVALID_VOLUME"], [{ storey: null }, "NO_STOREY"],
    [{ materials: [] }, "NO_MATERIAL"], [{ materials: [{ name: "Glass", category: "glass" }] }, "NOT_CONCRETE"], [{ materials: [{ name: "C25/30", category: null }] }, "NO_RATE"], [{ ifc_class: "IfcWindow", materials: [] }, "NOT_CONCRETE"], [{ ifc_class: "IfcRailing" }, "KIND_NOT_SUPPORTED"]])
    assert.equal(classify(el(o), RATES), want, JSON.stringify(o));
});
test("left-out elements are counted and named, their concrete is not guessed", () => {
  const s = summarize({ storeys: [{ name: "L01", elevation: 0 }], duplicate_global_ids: ["D"], elements: [el({}), el({ global_id: "H", net_volumes: [] }), el({ global_id: "I", materials: [{ name: "Glass", category: "glass" }] })] }, RATES);
  assert.deepEqual(s.totals, { elements: 3, concrete: 2, ready: 1, concrete_m3: 1.5, not_ready: 1, known: 1, known_m3: 1.5, authored: 1, authored_m3: 1.5, geometry: 0, geometry_m3: 0, schedulable_m3: 1.5 }); // RC14: known and schedulable volume reported apart; W05: by source
  assert.deepEqual(s.issues.map((i) => [i.code, i.count]), [["NO_VOLUME", 1], ["DUPLICATE_GLOBAL_ID", 1]]);
  assert.equal(summarize({ storeys: [{ name: "L01", elevation: 0 }, { name: "L02", elevation: 0 }], duplicate_global_ids: [], elements: [] }, RATES).issues[0].code, "STOREYS_UNUSABLE");
});
test("a stored file is not opened before its owner released it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-ready-")), list = path.join(dir, "list.json"), old = [process.env.PMI_GEOMETRY_ALLOWLIST, process.env.PMI_COMPARE_PYTHON, process.env.PMI_GENERATION_INPUTS_DIR];
  const text = Buffer.from("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('0STO4akPrJMfr9CvOv6O2I',$,$,$,$,$,$,$,$);\nENDSEC;\nEND-ISO-10303-21;\n"), sha = crypto.createHash("sha256").update(text).digest("hex");
  fs.writeFileSync(list, '{"allowed":[]}'); fs.writeFileSync(path.join(dir, "rates.json"), JSON.stringify({ records: RATES }));
  process.env.PMI_GEOMETRY_ALLOWLIST = list; process.env.PMI_GENERATION_INPUTS_DIR = dir; process.env.PMI_COMPARE_PYTHON = path.join(dir, "no-such-python.exe");
  try {
    const up = await store.storeRevision(dir, { project_id: "P1", role: "baseline", filename: "a.ifc", bytes: text });
    assert.ok(up.ok, JSON.stringify(up));
    const id = store.listRevisions(dir, "P1").history.revisions[0].revision_id, first = await readiness(dir, "P1", id);
    assert.equal(first.body.status, "WAITING_FOR_AUTHORIZATION"); assert.equal(first.body.result, undefined); assert.deepEqual(first.body.authorization.scopes, []);
    fs.writeFileSync(list, JSON.stringify({ allowed: [{ name: "a.ifc", sha256: sha, programmes: false, authority: "test" }] }));
    const second = await readiness(dir, "P1", id);
    assert.equal(second.body.status, "UNREADABLE"); assert.equal(second.body.reason_code, "IFC_NOT_READABLE"); // released, but the reader cannot run: said, not hidden
    assert.equal((await readiness(dir, "P1", "REV-0099")).reason_code, "REVISION_NOT_FOUND");
  } finally { ["PMI_GEOMETRY_ALLOWLIST", "PMI_COMPARE_PYTHON", "PMI_GENERATION_INPUTS_DIR"].forEach((k, i) => { if (old[i] === undefined) delete process.env[k]; else process.env[k] = old[i]; }); fs.rmSync(dir, { recursive: true, force: true }); }
});
