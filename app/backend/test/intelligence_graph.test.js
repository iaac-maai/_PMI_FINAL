"use strict";
// Rule-based graph over stored findings, programme and recovery options. Synthetic data; no engine runs.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const src = (f) => require(path.join(__dirname, "..", "src", f));
const graph = src("intelligence_graph.js"), compare = src("ifc_compare.js"), store = src("ifc_store.js"), ii = src("ii_integration.js"), results = src("scheduling_result_store.js"), gen = src("concrete_generation.js"), exporter = src("graph_export.js"), saved = src("ii_persisted.js");
const { createBackend } = require(path.join(__dirname, "..", "server.js"));
const CMP = "CMP-" + "1".repeat(32), D = (d) => `2027-03-0${d}T08:00+00:00`;
const row = (id, p, d) => ({ id: id, predecessors: p, start: D(d), finish: `2027-03-0${d}T12:00+00:00` });
const alt = (id, b) => ({ strategy_id: id, label: id, status: "COMPUTED", modifications_applied: [{ op: "set_activity_duration", activity_id: "A", duration_minutes: 60 }], programme_output: { gantt_rows: [row("A", [], 1), row("B", ["A"], b)] } });
const record = { project_id: "P-T", assessment_id: CMP, baseline: { revision_id: "REV-0001", file_sha256: "a" }, revised: { revision_id: "REV-0002", file_sha256: "b" } };
const loaded = (sha) => ({ ok: true, dir: "", assessmentId: CMP, response_sha256: sha || "r1", provenance: { source_class: "LOCAL_BRIDGE_RUN", generation: { run_id: "GEN-1" } },
  iiView: { revision: { fingerprint: "f1" }, result: { potential_requirements: [{ requirement_id: "R1", global_id: "g1" }, { requirement_id: "R2", global_id: "gone" }] } },
  inputs: { revised: { activities: [{ id: "A", duration_minutes: 120 }, { id: "B", duration_minutes: 90 }] } },
  response: { revised: { cpm: { result: { activities: [{ id: "A", critical: true, total_float_minutes: 0 }, { id: "B", critical: false, total_float_minutes: 30 }] } } },
    programme_output: { revised_draft: { gantt_rows: [row("A", [], 1), row("B", ["A"], 3)] } }, recovery: { alternatives: [alt("T-1", 2), alt("HIDDEN", 2)] } } });
const n = (t, id) => ({ node_id: t + ":" + id, node_type: t, source_record_id: id, label: id, attributes: {} }), e = (t, s, d) => ({ edge_id: t + s + d, edge_type: t, source: s, target: d, attributes: {} });
const base = (act) => ({ graph_identity: { graph_id: "GRAPH-1" }, unresolved_relationships: [], nodes: [n("ChangedElement", "g1"), n("ChangedElement", "gone"), n("IFCElement", "g1"), n("IFCElement", "gone"), n("ConstructionRequirement", "R1"), n("ConstructionRequirement", "R2"), n("RIBAStage", "4"), n("Activity", act)],
  edges: [e("POTENTIALLY_REQUIRES", "ChangedElement:g1", "ConstructionRequirement:R1"), e("POTENTIALLY_REQUIRES", "ChangedElement:gone", "ConstructionRequirement:R2"), e("RELATES_TO_STAGE", "ConstructionRequirement:R1", "RIBAStage:4"), e("AFFECTS_ACTIVITY", "ConstructionRequirement:R1", "Activity:" + act)] });
const links = [{ global_id: "g1", activity_id: "A" }, { global_id: "g1", activity_id: "B" }, { global_id: "same", activity_id: "B" }];
const make = (o) => graph.compose(base((o && o.act) || "A"), loaded(), record, links, { A: "Columns" }, (id) => id === "HIDDEN", "T-1");

test("a change can be followed to its element, requirements, every activity part and the recovery options", () => {
  const g = make().body, of = (t) => g.edges.filter((x) => x.edge_type === t);
  assert.deepEqual(g.traces.find((t) => t.element === "IFCElement:g1"), { change: "ChangedElement:g1", element: "IFCElement:g1", classification: "g1", requirements: ["ConstructionRequirement:R1"], stages: ["RIBAStage:4"],
    activities: g.traces.find((t) => t.element === "IFCElement:g1").activities, alternatives: ["RecoveryAlternative:T-1"] });
  assert.deepEqual(of("BUILT_IN").map((x) => x.target).sort(), ["Activity:A", "Activity:B"]);
  assert.deepEqual(of("AFFECTS_ACTIVITY").map((x) => x.target).sort(), ["Activity:A", "Activity:B"]); // no duplicate of the exporter's own edge
  assert.deepEqual(of("PRECEDES").map((x) => [x.source, x.target]), [["Activity:A", "Activity:B"]]);
  assert.deepEqual(of("CHANGES_ACTIVITY").map((x) => [x.attributes.duration_minutes_before, x.attributes.duration_minutes_after]), [[120, 60]]);
  assert.deepEqual(of("MOVES_START").map((x) => [x.target, x.attributes.earlier_elapsed_minutes]), [["Activity:B", 1440]]);
  const a = g.nodes.find((x) => x.node_id === "Activity:A");
  assert.deepEqual([a.label, a.attributes.critical, a.attributes.float_minutes, a.attributes.start], ["Columns", true, 0, D(1)]);
  assert.ok(g.edges.every((x) => g.nodes.some((y) => y.node_id === x.source) && g.nodes.some((y) => y.node_id === x.target)));
  assert.equal(new Set(g.edges.map((x) => x.edge_id)).size, g.edges.length);
});

test("it is labelled as rules, withheld options never appear, and missing links are reported, not guessed", () => {
  const g = make().body;
  assert.deepEqual([g.kind, g.trained_model, g.magnitude, g.schedule_effect], ["RULE_BASED", false, "NOT_ASSESSED", "NONE_APPLIED"]);
  assert.ok(!JSON.stringify(g).includes("HIDDEN"));
  assert.deepEqual(g.traces.find((t) => t.element === "IFCElement:gone").activities, []);
  assert.equal(g.counts.changed_elements_without_activity, 1);
});

test("activities of another programme are left out; findings linked differently are refused", () => {
  const g = make({ act: "MS-030" }).body;
  assert.ok(!g.nodes.some((x) => x.node_id === "Activity:MS-030"));
  assert.equal(g.counts.nodes_of_another_programme_left_out, 1);
  assert.equal(graph.compose(base("A"), loaded(), record, [{ global_id: "g1", activity_id: "B" }], {}, () => false, null).reason_code, "GRAPH_LINKS_INCONSISTENT");
});

test("route: follows currency, run and selection; a change while it is computed is refused; nothing is written", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-graph-")), undo = [], s = { currency: "CURRENT", sha: "r1", selected: null, python: 200, has: true, sealed: true, during: null };
  const stub = (o, k, f) => { const old = o[k]; undo.push(() => { o[k] = old; }); o[k] = f; };
  stub(compare, "readAssessment", () => ({ ok: true, record: record }));
  stub(store, "comparisonCurrency", () => ({ state: s.currency }));
  stub(ii, "readInformationIntelligence", async () => ({ httpStatus: 200, body: { view: {} } }));
  stub(results, "hasResponse", () => s.has);
  stub(results, "loadResponse", () => loaded(s.sha));
  stub(results, "elementLinks", () => links);
  stub(results, "selectedStrategy", () => s.selected);
  stub(gen, "resultProblem", () => null);
  stub(exporter, "runGraphExport", async () => { if (s.during) s.during(); return s.python === 200 ? { httpStatus: 200, body: { graph: base("A") } } : { httpStatus: 503, body: { reason: "INTERPRETER_MISSING" } }; });
  const realSaved = saved.savedAssessment;
  stub(saved, "savedAssessment", (d, f) => (f === "f1" && s.sealed ? {} : null));
  const server = createBackend({ ifcStoreDir: dir });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const get = async (o) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/v1/ifc/projects/P-T/comparisons/${CMP}/graph`, o); return [r.status, await r.json()]; };
  try {
    const first = await get(); assert.equal(first[0], 200);
    assert.equal((await get())[1].graph_key, first[1].graph_key);
    s.sha = "r2"; const second = (await get())[1]; assert.equal(second.basis.response_sha256, "r2"); assert.notEqual(second.graph_key, first[1].graph_key);
    s.selected = "T-1"; assert.notEqual((await get())[1].graph_key, second.graph_key);
    s.during = () => { s.sha = "r3"; }; assert.deepEqual([(await get())].map((x) => [x[0], x[1].reason_code]), [[409, "GRAPH_SOURCE_CHANGED"]]); s.during = null;
    s.python = 503; assert.deepEqual([(await get())].map((x) => [x[0], x[1].reason_code]), [[503, "INTERPRETER_MISSING"]]); s.python = 200;
    s.sealed = false; assert.deepEqual([(await get())].map((x) => [x[0], x[1].reason_code]), [[409, "GRAPH_FINDINGS_NOT_VERIFIED"]]); s.sealed = true;
    s.has = false; assert.equal((await get())[1].reason_code, "CONCRETE_DATES_NOT_COMPUTED"); s.has = true;
    s.currency = "STALE"; assert.equal((await get())[0], 409);
    assert.equal((await get({ method: "POST" }))[0], 405);
    assert.deepEqual(fs.readdirSync(dir), []);
    // The complete assessment is handed out only while sealed and only for the fingerprint that was verified.
    const keep = path.join(dir, "ii"), file = path.join(keep, "current.json"); fs.mkdirSync(keep);
    fs.writeFileSync(file, JSON.stringify({ status: "OK", identity: { fingerprint: "f1" }, assessment: { a: 1 } })); saved.writeSeal(keep, "f1", "t", D(1));
    assert.deepEqual([realSaved(keep, "f1"), realSaved(keep, "f2")], [{ a: 1 }, null]);
    fs.appendFileSync(file, " "); assert.equal(realSaved(keep, "f1"), null);
  } finally { await new Promise((r) => server.close(r)); undo.reverse().forEach((f) => f()); fs.rmSync(dir, { recursive: true, force: true }); }
});
