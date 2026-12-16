"use strict";
// Stored scheduling results: binding, staleness, selection. SYNTHETIC INTERFACE FIXTURE only; no solver and no worker runs.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const store = require("../src/scheduling_result_store.js");
const map = require("../src/scheduling_response_map.js");
const { changesFromRecord } = require("../src/ii_integration.js");
const rebind = require("./fixtures/scheduling_interface/rebind.js");

const B = "a".repeat(64), R = "b".repeat(64), FP = "f".repeat(64);
const record = { project_id: "P-T", assessment_id: "CMP-" + "1".repeat(32), baseline: { revision_id: "REV-0001", file_sha256: B }, revised: { revision_id: "REV-0002", file_sha256: R } };
const view = { status: "OK", revision: { fingerprint: FP, baseline_sha256: B, revised_sha256: R } };
const ids = { project_id: "P-T", assessment_id: record.assessment_id, baseline: "REV-0001", revised: "REV-0002", ii_fingerprint: FP };
const prov = { source_class: store.FIXTURE, executed_by: "test", received_utc: "2026-12-13T00:00:00Z" };
const disabled = async function () { return { kind: "DISABLED" }; };

async function withStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-res-"));
  const saved = process.env.PMI_ALLOW_INTERFACE_FIXTURES;
  process.env.PMI_ALLOW_INTERFACE_FIXTURES = "1";
  try {
    const fx = rebind(ids);
    assert.equal(store.saveResponse(dir, "P-T", record, fx.response, view, prov).ok, true);
    await fn(dir, fx);
  } finally {
    if (saved === undefined) delete process.env.PMI_ALLOW_INTERFACE_FIXTURES; else process.env.PMI_ALLOW_INTERFACE_FIXTURES = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a response is refused for another project, comparison, revision or II assessment", () => {
  const cases = { project_id: "P-X", assessment_id: "CMP-" + "2".repeat(32), baseline: "REV-0009", revised: "REV-0003", ii_fingerprint: "0".repeat(64) };
  const codes = Object.keys(cases).map((k) => store.bindingProblem(rebind(Object.assign({}, ids, { [k]: cases[k] })).response, "P-T", record, view));
  assert.deepEqual(codes, ["SCHEDULING_PROJECT_MISMATCH", "SCHEDULING_COMPARISON_MISMATCH", "SCHEDULING_REVISION_MISMATCH", "SCHEDULING_REVISION_MISMATCH", "SCHEDULING_II_STALE"]);
  assert.equal(store.bindingProblem(rebind(ids).response, "P-T", record, null), "SCHEDULING_II_STALE");
  assert.equal(store.bindingProblem(rebind(ids).response, "P-T", record, view), null);
});

test("an interface fixture is not served unless the fixture mode is on", () => withStore(async (dir) => {
  delete process.env.PMI_ALLOW_INTERFACE_FIXTURES;
  assert.equal(store.loadResponse(dir, "P-T", record, view).reason_code, "INTERFACE_FIXTURE_NOT_ALLOWED");
}));

test("an edited response file is refused", () => withStore(async (dir) => {
  const p = path.join(store.resultDir(dir, "P-T", record.assessment_id), "response.json");
  fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace("COMPUTED_DRAFT", "COMPUTED_DRAFT "));
  assert.equal(store.loadResponse(dir, "P-T", record, view).reason_code, "SCHEDULING_PROVENANCE_INVALID");
}));

test("explicit selection gives a separate proposed programme; baseline and revised are unchanged", () => withStore(async (dir, fx) => {
  const l = store.loadResponse(dir, "P-T", record, view);
  const before = store.view(l, record, { state: "CURRENT" });
  assert.equal(before.result.proposed_updated_programme, "NOT_AVAILABLE");
  assert.equal(before.result.selection.selected_strategy, null);
  const body = { strategy_id: "MS-REC-A", selected_by: "Nn", basis: "Shorter programme", response_sha256: l.response_sha256 };
  assert.equal((await store.select(l, body, disabled, "t")).reason_code, "SELECTION_RUNTIME_NOT_ADMITTED");
  const out = path.join(l.dir, "selection_outputs"); fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, "MS-REC-A.json"), JSON.stringify(fx.selection));
  assert.equal((await store.select(l, body, disabled, "t")).ok, true);
  const after = store.view(store.loadResponse(dir, "P-T", record, view), record, { state: "CURRENT" });
  assert.deepEqual(after.result.baseline, before.result.baseline);
  assert.deepEqual(after.result.revised, before.result.revised);
  assert.equal(after.result.proposed_updated_programme.overwrites_existing_programme, false);
  assert.notDeepEqual(after.result.proposed_updated_programme.gantt, after.result.revised.gantt);
  // A new result drops the earlier selection.
  store.saveResponse(dir, "P-T", record, fx.response, view, prov);
  assert.equal(store.view(store.loadResponse(dir, "P-T", record, view), record, { state: "CURRENT" }).result.proposed_updated_programme, "NOT_AVAILABLE");
}));

test("selection refuses stale, unknown, incomplete and altered input", () => withStore(async (dir, fx) => {
  const l = store.loadResponse(dir, "P-T", record, view);
  const ok = { strategy_id: "MS-REC-A", selected_by: "Nn", basis: "Shorter programme", response_sha256: l.response_sha256 };
  const run = (over, inv) => store.select(l, Object.assign({}, ok, over), inv || disabled, "t").then((r) => r.reason_code);
  assert.equal(await run({ response_sha256: "0" }), "SELECTION_RESULT_STALE");
  assert.equal(await run({ strategy_id: "REC-Z" }), "STRATEGY_NOT_EVALUATED");
  assert.equal(await run({ basis: " " }), "BODY_FIELDS_INVALID");
  for (const v of ["N", "12", " -- "]) assert.equal(await run({ selected_by: v }), "SELECTED_BY_INVALID");
  for (const v of ["b", "too short", "1234567890 12"]) assert.equal(await run({ basis: v }), "SELECTION_REASON_INVALID");
  assert.equal(await run({}, async () => ({ kind: "PROCESS_FAILURE", reason_code: "BRIDGE_TIMEOUT" })), "BRIDGE_TIMEOUT");
  const bad = JSON.parse(JSON.stringify(fx.selection)); bad.proposed_updated_programme.gantt_rows[0].finish = "2027-03-20T14:00+00:00";
  assert.equal(await run({}, async () => ({ kind: "RESULT", value: bad })), "SELECTION_OUTPUT_MISMATCH");
  const over = JSON.parse(JSON.stringify(fx.selection)); over.proposed_updated_programme.overwrites_existing_programme = true;
  assert.equal(await run({}, async () => ({ kind: "RESULT", value: over })), "SELECTION_OUTPUT_INVALID");
}));

test("every selection is logged once; a refused one is not, and an earlier one is labelled as saved", () => withStore(async (dir, fx) => {
  const load = () => store.loadResponse(dir, "P-T", record, view), l = load();
  const history = () => store.view(load(), record, { state: "CURRENT" }).selection_history;
  const run = (over, utc) => store.select(load(), Object.assign({ strategy_id: "MS-REC-A", selected_by: "Nn", basis: "Shorter programme", response_sha256: l.response_sha256 }, over), async () => ({ kind: "RESULT", value: fx.selection }), utc);
  assert.deepEqual(history(), []);
  // Saved before the log existed: selection.json only.
  assert.equal((await run({}, "2026-12-13T10:00:00Z")).ok, true);
  const log = path.join(store.resultDir(dir, "P-T", record.assessment_id), "selection_audit.jsonl");
  fs.rmSync(log);
  assert.deepEqual(history().map((e) => e.origin), ["SAVED_SELECTION"]);
  assert.equal((await run({ selected_by: "x" }, "2026-12-14T09:00:00Z")).ok, false);
  assert.equal(history().length, 1);
  assert.equal((await run({ selected_by: "Second person" }, "2026-12-14T10:00:00Z")).ok, true);
  const two = history();
  assert.deepEqual(two.map((e) => [e.origin, e.selected_by, e.recorded_utc]), [["AUDIT_LOG", "Second person", "2026-12-14T10:00:00Z"], ["SAVED_SELECTION", "Nn", "2026-12-13T10:00:00Z"]]);
  // A new result clears the selection, not the history.
  store.saveResponse(dir, "P-T", record, fx.response, view, prov);
  assert.deepEqual(history(), two);
  assert.equal(store.selectionHistory(dir, "P-T", record.assessment_id, "concrete").entries.length, 0);
  fs.appendFileSync(log, "{broken\n");
  assert.equal(store.view(load(), record, { state: "CURRENT" }).selection_history_complete, false);
}));

test("activity costs are offered only when they add up to the computed totals", () => {
  const side = { activities: [{ id: "A", reference_cost_eur: 60 }, { id: "B", reference_cost_eur: 40 }, { id: "INSPECT" }] }, inputs = { baseline: side, revised: side };
  assert.deepEqual(store.activityCosts(inputs, { baseline_total_eur: 100, revised_total_eur: 100 }).revised, { A: 60, B: 40, INSPECT: null });
  assert.equal(store.activityCosts(inputs, { baseline_total_eur: 100, revised_total_eur: 101 }), null);
  assert.equal(store.activityCosts(null, { baseline_total_eur: 100, revised_total_eur: 100 }), null);
});

test("a selection that cannot be saved leaves no log line", () => withStore(async (dir, fx) => {
  const l = store.loadResponse(dir, "P-T", record, view);
  fs.mkdirSync(path.join(l.dir, "selection.json.tmp"));
  await assert.rejects(store.select(l, { strategy_id: "MS-REC-A", selected_by: "Nn", basis: "Shorter programme", response_sha256: l.response_sha256 }, async () => ({ kind: "RESULT", value: fx.selection }), "t"));
  assert.equal(fs.statSync(path.join(l.dir, "selection_audit.jsonl")).size, 0);
}));

test("RIBA impacts go to an activity only through a confirmed element link, and carry no delay", () => {
  const ii = rebind(ids).response.information_intelligence;
  const m = map.mapInformation(ii);
  const placed = Object.values(m.by_activity).reduce((n, a) => n + a.riba_impacts.length, 0);
  assert.equal(placed + m.unmapped_riba_impacts.length, ii.riba_impacts.length);
  assert.ok(m.by_activity["MS-020"].riba_impacts.length > 0);
  assert.ok(m.by_activity["MS-020"].riba_impacts.every((r) => r.duration_impact === "NOT_ASSESSED"));
  const none = map.mapInformation(Object.assign({}, ii, { confirmed: [] }));
  assert.equal(none.unmapped_riba_impacts.length, ii.riba_impacts.length);
});

test("added and removed elements reach the Information Intelligence input", () => {
  const rec = Object.assign({ computed_utc: "t", engine: {}, result: { rows: ["added", "removed", "modified", "unresolved", "unchanged", "metadata_only"].map((c) => ({ global_id: c, ifc_class: "IfcBeam", category: c, changes: {} })) } }, record);
  assert.deepEqual(changesFromRecord(rec).changes.map((c) => c.status), ["ADDED", "DELETED", "MODIFIED", "UNRESOLVED"]);
});

test("a run without our II binding is accepted only for exactly the imported programmes, and findings are linked afterwards", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sched-in-"));
  const saved = process.env.PMI_ALLOW_INTERFACE_FIXTURES;
  process.env.PMI_ALLOW_INTERFACE_FIXTURES = "1";
  try {
    const { response } = rebind(ids);
    const hash = (v) => require("node:crypto").createHash("sha256").update(store.canonical(v)).digest("hex");
    const act = (id, of) => Object.assign({ id, duration_minutes: 60 }, of ? { work_package_of: of, work_package_index: 1, work_packages: 2 } : {});
    const inputs = { baseline: { revision_id: "REV-0001", activities: [act("MS-030")] }, revised: { revision_id: "REV-0002", activities: [act("MS-020", "MS-X")] } };
    fs.mkdirSync(path.join(dir, "P-T"));
    fs.writeFileSync(path.join(dir, "P-T", "scheduling_inputs.json"), JSON.stringify(inputs));
    response.information_intelligence = { status: "NOT_SUPPLIED" };
    const iv = Object.assign({ activity_associations: { explicit: [{ global_id: "G", activity_id: "MS-030" }] },
      result: { potential_requirements: [{ requirement_id: "Q", global_id: "G" }], riba_impacts: [{ riba_stage: 4, requirement_id: "Q", activity_id: "MS-030" }] } }, view);
    assert.equal(store.saveResponse(dir, "P-T", record, response, iv, prov).reason_code, "SCHEDULING_INPUTS_MISMATCH");
    response.input_fingerprints = { baseline: hash(inputs.baseline), revised: hash(inputs.revised) };
    assert.equal(store.saveResponse(dir, "P-T", record, response, iv, prov).ok, true);
    const v = store.view(store.loadResponse(dir, "P-T", record, iv), record, { state: "CURRENT" });
    assert.equal(v.information_basis, "LINKED_AFTER_COMPUTATION");
    assert.equal(v.result.information.by_activity["MS-030"].riba_impacts.length, 1);
    assert.deepEqual(v.work_packages, { "MS-020": { of: "MS-X", index: 1, count: 2 } });
    response.information_intelligence = { status: "INCOMPATIBLE_CONTEXT" };
    assert.equal(store.saveResponse(dir, "P-T", record, response, iv, prov).reason_code, "SCHEDULING_II_INCOMPATIBLE");
  } finally {
    if (saved === undefined) delete process.env.PMI_ALLOW_INTERFACE_FIXTURES; else process.env.PMI_ALLOW_INTERFACE_FIXTURES = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// MS-REC-C: clearance not established. It is never served and never selectable; the stored originals stay as they are.
const HELD = "MS-REC-C";
const snapshot = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).map(String).filter((n) => fs.statSync(path.join(dir, n)).isFile()).sort()
  .map((n) => [n, fs.readFileSync(path.join(dir, n)).toString("base64")]));
const heldOutput = (fx) => {
  const a = fx.response.recovery.alternatives.find((x) => x.strategy_id === HELD);
  return Object.assign({}, fx.selection, { selected_strategy: HELD, proposed_updated_programme: Object.assign({}, fx.selection.proposed_updated_programme,
    { strategy_id: HELD, input_fingerprint_sha256: a.input_fingerprint_sha256, derived_from: a.derived_from, gantt_rows: a.programme_output.gantt_rows }) });
};

test("a withheld strategy is served nowhere and everything else is unchanged", () => withStore(async (dir, fx) => {
  const load = () => store.loadResponse(dir, "P-T", record, view), see = () => store.view(load(), record, { state: "CURRENT" });
  const base = store.resultDir(dir, "P-T", record.assessment_id), l = load();
  const mapped = map.applyStaleness(map.mapSchedulingResponse(l.response), { state: "CURRENT" });
  assert.ok(mapped.recovery.alternatives.some((a) => a.strategy_id === HELD), "the fixture must contain the withheld strategy");
  const clean = see();
  assert.ok(!JSON.stringify(clean).includes(HELD));
  assert.deepEqual(clean.result.recovery, Object.assign({}, mapped.recovery, { alternatives: mapped.recovery.alternatives.filter((a) => a.strategy_id !== HELD) }));
  for (const k of Object.keys(mapped)) if (!["recovery", "selection", "information"].includes(k)) assert.deepEqual(clean.result[k], mapped[k], k);
  assert.equal(clean.response_sha256, l.response_sha256);
  // An output file, a saved selection and a log line of the withheld strategy, all valid in themselves.
  const output = heldOutput(fx);
  assert.equal(store.selectionProblem(output, l.response, HELD), null);
  fs.mkdirSync(path.join(base, "selection_outputs"), { recursive: true });
  fs.writeFileSync(path.join(base, "selection_outputs", HELD + ".json"), JSON.stringify(output));
  fs.writeFileSync(path.join(base, "selection_outputs", "MS-REC-A.json"), JSON.stringify(fx.selection));
  fs.writeFileSync(path.join(base, "selection.json"), JSON.stringify({ strategy_id: HELD, selected_by: "Nn", basis: "Saved earlier", selected_utc: "2026-12-13T10:00:00Z", response_sha256: l.response_sha256, output_source: "x", output }));
  fs.writeFileSync(path.join(base, "selection_audit.jsonl"), JSON.stringify({ recorded_utc: "2026-12-12T10:00:00Z", scope: "WHOLE_BUILDING", strategy_id: HELD, selected_by: "Nn", basis: "Logged earlier", response_sha256: l.response_sha256, origin: "AUDIT_LOG" }) + "\n");
  const before = snapshot(dir), saved = process.env.PMI_SCHEDULING_ENABLED;
  try {
    for (const on of ["0", "1"]) {
      process.env.PMI_SCHEDULING_ENABLED = on;
      const v = see();
      assert.ok(!JSON.stringify(v).includes(HELD), "engine switch " + on);
      assert.deepEqual(v.selectable, on === "1" ? null : ["MS-REC-A"]);
      assert.equal(v.result.selection.selected_strategy, null);
      assert.deepEqual(v.result.proposed_updated_programme, clean.result.proposed_updated_programme);
      assert.deepEqual([v.selection_history, v.selection_history_complete], [[], false]);
    }
  } finally { if (saved === undefined) delete process.env.PMI_SCHEDULING_ENABLED; else process.env.PMI_SCHEDULING_ENABLED = saved; }
  assert.deepEqual(snapshot(dir), before);
  // A permitted selection still works, and the replaced record stays in the log on disk.
  const ok = await store.select(load(), { strategy_id: "MS-REC-A", selected_by: "Nn", basis: "Shorter programme", response_sha256: l.response_sha256 }, disabled, "2026-12-14T10:00:00Z");
  assert.equal(ok.ok, true);
  assert.equal(see().result.selection.selected_strategy, "MS-REC-A");
  assert.ok(!JSON.stringify(see()).includes(HELD));
  const log = fs.readFileSync(path.join(base, "selection_audit.jsonl"), "utf8");
  assert.ok(log.includes("Saved earlier") && log.includes("Logged earlier"));
  assert.equal(snapshot(dir)[path.relative(dir, path.join(base, "response.json"))], before[path.relative(dir, path.join(base, "response.json"))]);
}));

test("selecting a withheld strategy is refused before anything is read, run or written", () => withStore(async (dir, fx) => {
  const l = store.loadResponse(dir, "P-T", record, view), base = store.resultDir(dir, "P-T", record.assessment_id);
  fs.mkdirSync(path.join(base, "selection_outputs"), { recursive: true });
  fs.writeFileSync(path.join(base, "selection_outputs", HELD + ".json"), JSON.stringify(heldOutput(fx)));
  const before = snapshot(dir);
  let called = 0;
  const invoke = async () => { called++; return { kind: "RESULT", value: heldOutput(fx) }; };
  for (const hash of [l.response_sha256, "0".repeat(64)]) {
    const r = await store.select(l, { strategy_id: HELD, selected_by: "Nn", basis: "Shorter programme", response_sha256: hash }, invoke, "2026-12-14T10:00:00Z");
    assert.deepEqual([r.ok, r.status, r.reason_code], [false, 403, "STRATEGY_WITHHELD"]);
  }
  assert.equal(called, 0);
  assert.deepEqual(snapshot(dir), before);
}));

test("mixed history keeps eligible entries and refusal precedes result access in both modes", () => withStore(async (dir) => {
  const l = store.loadResponse(dir, "P-T", record, view);
  const event = { strategy_id: "MS-REC-A", scope: "WHOLE_BUILDING", recorded_utc: "t", origin: "AUDIT_LOG" };
  const saved = process.env.PMI_SCHEDULING_ENABLED;
  fs.writeFileSync(path.join(l.dir, "selection_audit.jsonl"), [event, { ...event, strategy_id: HELD }].map(e => JSON.stringify(e)).join("\n"));
  try {
    for (const on of ["0", "1"]) {
      process.env.PMI_SCHEDULING_ENABLED = on;
      const v = store.view(l, record, { state: "CURRENT" });
      assert.deepEqual(v.selection_history, [event]);
      assert.equal(v.selection_history_complete, false);
      const body = { strategy_id: HELD, selected_by: "Test", basis: "Synthetic test", response_sha256: "stale" };
      const unreadable = new Proxy({}, { get: () => assert.fail("result accessed") });
      assert.deepEqual(await store.select(unreadable, body, assert.fail, "t"), { ok: false, status: 403, reason_code: "STRATEGY_WITHHELD" });
    }
  } finally { if (saved === undefined) delete process.env.PMI_SCHEDULING_ENABLED; else process.env.PMI_SCHEDULING_ENABLED = saved; }
}));
