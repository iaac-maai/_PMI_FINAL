"use strict";
// Operational record: declared objectives against programmes. Invented values only. What cannot be assessed must say so, never zero or "within".
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ops = require(path.join(__dirname, "..", "src", "operations.js")), store = require(path.join(__dirname, "..", "src", "ifc_store.js"));
const { createBackend } = require(path.join(__dirname, "..", "server.js"));
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-ops-")); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const stages = () => Array.from({ length: 8 }, (_, i) => ({ stage: String(i), start: "", finish: "" }));
const obj = (o) => Object.assign({ project_start: "2027-01-01", target_completion: "", concrete_finish_target: "", budget_total_eur: null, budget_concrete_eur: null, stages: stages(), stakeholders: [], stage_5_follows_concrete: null, extra_days_stage_3: null, extra_days_stage_4: null }, o);
const row = (id, s, f, p) => ({ id, start: s, finish: f, segments: [{ start: s, finish: f }], predecessors: p || [], cpm_critical: true });
const A = row("A", "2027-01-04T08:00+00:00", "2027-01-04T16:00+00:00"), B = row("B", "2027-01-05T08:00+00:00", "2027-01-05T16:00+00:00", ["A"]), C = row("C", "2027-01-06T08:00+00:00", "2027-01-06T16:00+00:00", ["B"]);
const eur = (v) => ({ status: "COMPUTED", eur: v, basis: "", reason: "" }), none = { status: "NOT_ASSESSED", eur: null, basis: null, reason: "x" };
const prog = (rows, o, cost) => ops.programme("k", "l", rows, [A, B], o, cost || none, null, {}, new Map());
const st = (p, id) => p.checks.find((c) => c.id === id);

test("a missing target, date or cost is not assessed, never within", () => {
  for (const c of prog([A, B, C], null).checks) assert.equal(c.status, "NOT_ASSESSED", c.id);
  assert.equal(st(prog([A], obj({ budget_concrete_eur: 10 })), "budget_concrete").status, "NOT_ASSESSED");
});
test("a deadline holds until the end of its day; a later finish names the overrun", () => {
  assert.equal(st(prog([A, B, C], obj({ concrete_finish_target: "2027-01-06" })), "concrete_finish_target").status, "WITHIN");
  const c = st(prog([A, B, C], obj({ concrete_finish_target: "2027-01-05" })), "concrete_finish_target");
  assert.deepEqual([c.status, c.over_minutes, c.over_days], ["EXCEEDED", 960, 1]);
});
test("concrete works alone can break a project target or total budget but never prove it is kept", () => {
  const p = prog([A, B, C], obj({ target_completion: "2027-12-01", budget_total_eur: 1000 }), eur(500));
  assert.deepEqual([st(p, "target_completion").status, st(p, "budget_total").status], ["NOT_ASSESSED", "NOT_ASSESSED"]);
  const q = prog([A, B, C], obj({ target_completion: "2027-01-05", budget_total_eur: 400, budget_concrete_eur: 499.5 }), eur(500));
  assert.deepEqual([st(q, "target_completion").status, st(q, "budget_total").over_eur, st(q, "budget_concrete").over_eur], ["EXCEEDED", 100, 0.5]);
});
test("a late activity names the added or changed activities on its dependency chain, first cause first", () => {
  const late = row("B", "2027-01-05T08:00+00:00", "2027-01-05T18:00+00:00", ["A"]), p = prog([A, late, C], obj({ concrete_finish_target: "2027-01-05" })), a = (i) => p.activities.find((x) => x.activity_id === i);
  assert.deepEqual([a("A").change, a("B").change, a("C").change, a("B").shift_minutes], [null, "MODIFIED", "ADDED", 120]);
  assert.deepEqual([a("A").exceeds, a("C").exceeds, a("C").cause], [[], ["concrete_finish_target"], ["B", "C"]]);
});
test("time needs only programmes; economic and balanced need every declared cost and invent none", () => {
  const o = (id, day, cost, rec) => ({ strategy_id: id, programme_key: "option:" + id, completion: `2027-01-0${day}T08:00:00.000Z`, recovered_minutes: rec, cost: cost === null ? none : eur(cost) });
  const g = (l) => Object.fromEntries(ops.mitigation(l).objectives.map((m) => [m.objective, m]));
  let m = g([o("X", 3, 100, 60), o("Y", 5, null, 0)]);
  assert.deepEqual([m.time.programme_keys, m.economic.status, m.balanced.status, m.economic.missing], [["option:X"], "NOT_ASSESSED", "NOT_ASSESSED", ["Y"]]);
  m = g([o("X", 1, 300, 90), o("Y", 2, 120, 60), o("Z", 5, 100, 10)]);
  assert.deepEqual([m.time.programme_keys, m.economic.programme_keys, m.balanced.programme_keys], [["option:X"], ["option:Z"], ["option:Y"]]);
  assert.deepEqual(g([o("X", 3, 1, 0), o("Y", 3, 2, 0)]).time.programme_keys, []);
  assert.equal(ops.mitigation([]).objectives.every((x) => x.status === "NOT_ASSESSED"), true);
});
test("RIBA: only declared days and links move a stage; Stages 0 to 2 stay, 6 and 7 follow once, and gaps absorb", () => {
  const { timeline } = require(path.join(__dirname, "..", "src", "riba_timeline.js"));
  const d = [["2026-01-01", "2026-01-31"], ["2026-02-01", "2026-02-28"], ["2026-03-01", "2026-03-31"], ["2026-04-01", "2026-04-30"], ["2026-05-01", "2026-05-31"], ["2026-06-01", "2026-12-20"], ["2026-12-21", "2026-12-31"], ["2027-01-05", "2027-12-31"]];
  const O = (x) => obj(Object.assign({ target_completion: "2026-12-31", stages: d.map((s, i) => ({ stage: String(i), start: s[0], finish: s[1] })) }, x)), T = (x, open, to) => timeline(O(x), open || {}, "2026-07-01T10:00:00.000Z", to || "2026-07-06T10:00:00.000Z"), shift = (t) => t.stages.map((s) => s.finish_shift_days);
  let t = T({}, { 3: 2, 4: 1 });
  assert.deepEqual([shift(t), t.stages.slice(3, 7).map((s) => s.status), t.project_finish.status], [[0, 0, 0, 0, 0, 0, 0, 0], Array(4).fill("NOT_ASSESSED"), "NOT_ASSESSED"]);
  t = T({ stage_5_follows_concrete: true }); assert.deepEqual(shift(t), [0, 0, 0, 0, 0, 5, 5, 1]);
  assert.deepEqual([t.stages[6].start, t.stages[6].finish, t.stages[7].start, t.stages[6].status, t.project_finish.over_days, t.stages[5].original.finish], ["2026-12-26", "2027-01-05", "2027-01-06", "SHIFTED", 5, "2026-12-20"]);
  t = T({ stage_5_follows_concrete: true, extra_days_stage_3: 3, extra_days_stage_4: 4 }, { 3: 1, 4: 1 }); assert.deepEqual(shift(t), [0, 0, 0, 3, 7, 12, 12, 8]);
  assert.deepEqual(t.stages[5].causes.map((c) => [c.kind, c.days]), [["PREVIOUS_STAGE", 7], ["CONCRETE_WORKS", 5]]);
  assert.deepEqual(shift(T({ stage_5_follows_concrete: true, extra_days_stage_3: 3, extra_days_stage_4: 4 }, {}, "2026-06-30T10:00:00.000Z")), Array(8).fill(0)); // earlier finish, nothing open
  assert.deepEqual(shift(T({ stage_5_follows_concrete: false })), Array(8).fill(0));
  t = T({}, {}, "2026-12-22T10:00:00.000Z"); assert.deepEqual([t.stages[5].finish_shift_days, t.stages[5].causes[0].kind], [2, "CONCRETE_PAST_DEADLINE"]);
  const over = O({ stage_5_follows_concrete: true }); over.stages[5].start = "2026-05-20"; over.extra_days_stage_4 = 6; t = timeline(over, { 4: 1 }, "2026-07-01", "2026-07-01"); assert.deepEqual([t.stages[4].finish_shift_days, t.stages[5].start_shift_days], [6, 0]);
});
test("cost inputs: an option uses its crew on every activity of the category and only with the stored label", () => {
  const { inputs } = require(path.join(__dirname, "..", "src", "recovery_cost.js")), dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-cost-"));
  const r = (id, c, m) => ({ activity_id: id, element_category: c, concrete_volume_m3: 1, duration_minutes: m, declared_crew_HYPOTHETICAL: { labour: { P: 4 }, equipment: { X: 1 } } });
  try {
    for (const s of ["baseline", "revised"]) fs.writeFileSync(path.join(dir, s + "_concrete_activity_register.json"), JSON.stringify([r("a", "beam", 60), r("b", "beam", 30), r("c", "slab", 45)]));
    const alt = { strategy_id: "T-1", status: "COMPUTED", label: "HYPOTHETICAL crew change, durations recalculated: more", modifications_applied: [{ op: "set_activity_duration", activity_id: "a", duration_minutes: 45 }] }, as = { recovery_declarations: [{ strategy_id: "T-1", label: "more", crew_changes: [{ category: "beam", kind: "labour", trade: "P", new_count: 6 }] }] };
    const o = inputs({ dir, response: { recovery: { alternatives: [alt] } } }, as)["option:T-1"];
    assert.deepEqual(o.map((x) => [x.duration_minutes, x.crew.labour.P]), [[45, 6], [30, 6], [45, 4]]);
    assert.throws(() => inputs({ dir, response: { recovery: { alternatives: [{ ...alt, label: "other" }] } } }, as), /CREW_CHANGE_NOT_MATCHED/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test("objectives are versions in an append-only log; stale, invalid and altered records are refused", async (t) => {
  const dir = tmp(t), id = store.createProject(dir, "Test project").project.project_id, server = createBackend({ ifcStoreDir: dir });
  await new Promise((r) => server.listen(0, "127.0.0.1", r)); t.after(() => server.close());
  const u = (p) => `http://127.0.0.1:${server.address().port}/v1/ifc/projects/${p}/objectives`;
  const call = async (b, p) => { const r = await fetch(u(p || id), b && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); return Object.assign(await r.json(), { http: r.status }); };
  const put = (v, o, who) => call({ entered_by: who || "Test person", expected_version: v, objectives: o });
  assert.deepEqual([(await call()).current, (await call(null, "P-unknown")).http], [null, 404]);
  assert.equal((await put(0, obj({ budget_total_eur: 5 }))).version, 1);
  assert.equal((await put(0, obj({ budget_total_eur: 6 }))).reason_code, "OBJECTIVES_CHANGED_ELSEWHERE");
  assert.equal((await put(1, obj({ budget_total_eur: 6 }))).history.length, 2);
  for (const [bad, f] of [[{ target_completion: "2027-02-30" }, "target_completion"], [{ target_completion: "2026-01-01" }, "target_completion"], [{ budget_total_eur: 0 }, "budget_total_eur"], [{ budget_total_eur: 5, budget_concrete_eur: 6 }, "budget_concrete_eur"], [{ stakeholders: [{ name: "Ann", role: "Wizard" }] }, "stakeholders.0"], [{ extra: 1 }, "objectives"]]) assert.equal((await put(2, obj(bad))).field, f);
  assert.equal((await put(2, obj({}), "1")).reason_code, "ENTERED_BY_INVALID");
  const f = path.join(dir, id, "operations", "objectives.jsonl"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace('"budget_total_eur":5', '"budget_total_eur":9'));
  assert.equal((await call()).reason_code, "OBJECTIVES_HISTORY_INVALID");
});
