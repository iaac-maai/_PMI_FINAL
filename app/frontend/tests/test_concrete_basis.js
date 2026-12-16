// The concrete-only basis never turns into another result set by itself (independent recheck, criterion 12).
// Node only: adapters.js and render.js in a sandbox, with the server replies set by the test.
"use strict";
const fs = require("fs"), vm = require("vm"), path = require("path");
const APP = path.join(__dirname, "..", "js");
let pass = 0, fail = 0;
function check(name, ok, detail) { if (ok) { pass++; console.log("PASS " + name); } else { fail++; console.log("FAIL " + name + (detail ? "  [" + detail + "]" : "")); } }

const CMP = "CMP-" + "5".repeat(32);
function screen(concrete, opts) {
  const o = opts || {}, mem = {};
  const win = { localStorage: { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } }, crypto: {}, TextDecoder, Uint8Array, Date, Math, JSON, console,
    document: { createElement: () => ({ innerHTML: "", querySelectorAll: () => [] }) } };
  win.window = win;
  const ctx = vm.createContext(win);
  ["adapters.js", "render.js"].forEach((f) => vm.runInContext(fs.readFileSync(path.join(APP, f), "utf8"), ctx));
  const A = ctx.PMIAdapters, pid = A.newDraft().id, reply = (http, body) => ({ http, project: pid, assessment: CMP, body });
  const side = (f) => ({ status: "x", gantt: { status: "AVAILABLE", rows: [{ id: "MS-030", start: "2027-03-01T08:00Z", finish: f, segments: [["2027-03-01T08:00Z", f]], predecessors: [], resources: {}, cpm_critical: true }] } });
  const stages = { status: "RESULT", scope: "DECLARED_STAGES", project_id: pid, assessment_id: CMP, baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002", activity_names: {}, work_packages: {},
    provenance: { source_class: "EXTERNAL_ORCHESTRATION_RUN", executed_by: "t", registry_origin: "synthetic_test" },
    result: { display_state: "CURRENT", label: "draft", baseline: side("2027-03-01T15:00Z"), revised: side("2027-03-01T15:00Z"), schedule_impact: {}, cost: { baseline_total_eur: 130000, revised_total_eur: 130000, difference_eur: 0 }, recovery: { alternatives: [] }, proposed_updated_programme: "NOT_AVAILABLE" } };
  A.compareLast = () => ({ http: 201, project: pid, pair: ["REV-0001", "REV-0002"], body: { assessment_id: CMP, current: { state: "CURRENT" } } });
  A.ifcHistoryLast = () => null;
  A.stagesLast = () => (o.stages === false ? reply(200, { status: "DISABLED" }) : reply(200, stages));
  A.concreteLast = () => (concrete ? reply(concrete[0], concrete[1]) : null);
  const last = A.schedulingLast;
  A.schedulingLast = () => (A.scheduleBasis() === "concrete" ? reply(o.dates ? o.dates[0] : 200, o.dates ? o.dates[1] : { status: "UNAVAILABLE", reason_code: "CONCRETE_DATES_NOT_COMPUTED" }) : A.stagesLast());
  void last;
  return { A, construction: () => ctx.PMIRender.construction(null), decision: () => ctx.PMIRender.decision() };
}
const refused = { CONCRETE_REGISTER_MISSING: 404, CONCRETE_REGISTER_INCOMPLETE: 409, CONCRETE_REGISTER_STALE: 409, CONCRETE_PROGRAMME_UNAVAILABLE: 503 };
Object.keys(refused).forEach((code) => {
  const s = screen([refused[code], { status: "unavailable", reason_code: code }]);
  ["construction", "decision"].forEach((w) => {
    const html = s[w]();
    check(code + ": " + w + " states that the results of the structural works are unavailable, with the reason", html.includes("The results of the structural works are unavailable") && html.includes("No other figures are shown in their place") && html.includes(code));
    check(code + ": " + w + " shows no whole-building cost or programme in their place", !html.includes("130,000") && !html.includes("gantt-dated"));
    check(code + ": " + w + " keeps the basis switch visible", html.includes('data-basis="stages"') && html.includes('data-basis="concrete"'));
  });
  s.A.setScheduleBasis("stages");
  check(code + ": whole-building results appear only after the user chooses them", s.construction().includes("130,000"));
});
{
  const html = screen([0, null]).construction();
  check("no reply from the server is reported, not replaced", html.includes("SERVER_NOT_REACHABLE") && !html.includes("130,000"));
}
{
  const html = screen([404, { reason_code: "CONCRETE_REGISTER_MISSING" }], { stages: false }).construction();
  check("a comparison with no programme data at all shows the ordinary empty programme, without a warning", !html.includes("results of the structural works are unavailable") && html.includes("Programme (native Gantt)"));
}
{
  const act = { activity_id: "A-P01", name: "n", floor: "L02", category: "slab", elements: 1, changed_elements: 1, baseline: { concrete_m3: 1, minutes: 60, cost_eur: 10 }, revised: { concrete_m3: 2, minutes: 120, cost_eur: 20 },
    governing: { name: "T", hours_per_m3: 1, count: 1 }, pour_parts: { baseline: null, revised: null }, unit_cost_eur: 10, rate_code: "HYP-SLAB-01", riba: [] };
  const body = { activities: [act], totals: { baseline: act.baseline, revised: act.revised }, comparable: true, uneven_elements: [], not_scheduled: { baseline: { elements: 0, concrete_m3: 0 }, revised: { elements: 0, concrete_m3: 0 } }, findings_linked: 0, findings_total: 0, baseline_revision_id: "REV-0001", revised_revision_id: "REV-0002" };
  const open = screen([200, body]).construction(), bad = screen([200, body], { dates: [409, { status: "REFUSED", reason_code: "SCHEDULING_INPUTS_MISMATCH" }] }).construction();
  check("available concrete activities are shown; dates still to come are described as such", open.includes("Working time and cost") && open.includes("A-P01") && open.includes("not computed yet") && !open.includes("130,000"));
  check("refused concrete dates are reported as refused, not as missing", bad.includes("SCHEDULING_INPUTS_MISMATCH") && !bad.includes("not computed yet") && !bad.includes("130,000"));
}
console.log(pass + " passed, " + fail + " failed");
process.exitCode = fail ? 1 : 0;
