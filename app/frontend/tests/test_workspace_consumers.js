// RC3 workspace consumers. Synthetic server replies, no transport.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const win = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { createElement: () => ({ querySelectorAll: () => [] }) }, TextDecoder, Uint8Array, console };
win.window = win;
const ctx = vm.createContext(win);
for (const name of ["adapters", "render"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8"), ctx);
}
const A = win.PMIAdapters, R = win.PMIRender, p = A.newDraft();
p.source = "backend";
const project = p.id, assessment = "CMP-" + "7".repeat(32), pair = ["REV-0001", "REV-0002"];
const reply = body => ({ project, assessment, http: 200, body });
const cmp = { project, pair, http: 201, body: { assessment_id: assessment, current: { state: "CURRENT" },
  execution: { status: "COMPLETED" }, result: { counts: { added: 17 } },
  baseline: { revision_id: pair[0] }, revised: { revision_id: pair[1] } } };
const history = reply({ history: { revisions: pair.map((revision_id, i) =>
  ({ revision_id, role: i ? "revised" : "baseline", seq: i + 1, original_filename: "test.ifc" })) } });
const row = { id: "RC3-ROW", start: "2027-01-11T08:00Z", finish: "2027-01-11T16:00Z",
  segments: [["2027-01-11T08:00Z", "2027-01-11T16:00Z"]], predecessors: [], resources: {} };
const side = { gantt: { status: "AVAILABLE", rows: [row] } };
const stages = reply({ status: "RESULT", project_id: project, assessment_id: assessment, scope: "DECLARED_STAGES",
  baseline_revision_id: pair[0], revised_revision_id: pair[1], activity_names: {}, work_packages: {},
  provenance: { source_class: "EXTERNAL_ORCHESTRATION_RUN", executed_by: "test" },
  result: { display_state: "CURRENT", label: "draft", baseline: side, revised: side,
    cost: { baseline_total_eur: 12345, revised_total_eur: 23456 }, recovery: { alternatives: [{ strategy_id: "OPTION-A", status: "COMPUTED", label: "Test" }] } } });
const fixtures = {
  compareLast: cmp, ifcHistoryLast: history, stagesLast: stages, schedulingLast: stages,
  activitiesLast: reply({ activities: [row] }),
  quantitiesLast: reply({ status: "AVAILABLE", totals: { baseline_m3: 81.125, revised_m3: 92.375 } }),
  iiStoredLast: reply({ assessment: { riba_impacts: [3, 4, 4, 5].map(riba_stage => ({ riba_stage })) } })
};
A.setScheduleBasis("stages");
let pass = 0;
function check(name, ok) { assert.ok(ok, name); pass++; }
function load(values) {
  for (const key of Object.keys(fixtures)) A[key] = () => values[key];
}
load(fixtures);
const screens = ["overview", "predictive", "pm", "model", "decision"];
const ready = screens.map(key => R[key]());
const [o, pr, pm, m, d] = ready;
check("current counts and volumes", o.includes("Added 17") && o.includes("81.125") && o.includes("92.375"));
check("risks and programme", o.includes("4 saved findings") && o.includes("Draft programme available"));
check("capabilities use selected basis", o.includes("1 recovery option") && o.includes("Baseline and revised costs"));
check("model navigation", o.includes('href="#model"'));
check("RIBA findings", /RIBA Stage 4.*?2 saved findings/.test(pr) && pr.includes("RIBA Stage 5"));
check("selected costs and quantities", pr.includes("12,345") && pr.includes("92.375") && !pr.includes("No baseline model uploaded"));
check("carbon unassessed", /Embodied carbon .*?NOT ASSESSED/.test(pr));
check("server identity", pm.includes("Server project") && !pm.includes("Stored in this browser only"));
check("charts first", pm.includes("RC3-ROW") && pm.indexOf("Baseline programme") < pm.indexOf("Active project"));
check("comparison badge", /Revision comparison \(stored revisions\)<\/h2><span[^>]*>COMPUTED/.test(m));
check("one model page, no duplicate viewer badge", (m.match(/<h1/g) || []).length === 1 && m.includes("<h1>Model Intelligence") && !m.includes("VISUALISATION ONLY"));
check("decision results", d.includes("Recovery") && d.includes("OPTION-A"));
for (const [i, html] of ready.entries()) check(screens[i] + " live only", !/PG-BASE|start-programme|programme-edit-form|Illustrative schedule/.test(html));
for (const [state, r] of [["PENDING", { project, assessment, pending: true }],
    ["REGISTER_REFUSED", { project, assessment, http: 409, body: { reason_code: "REGISTER_REFUSED" } }],
    ["NO_REPLY", null]]) {
  load(Object.fromEntries(Object.keys(fixtures).map(k => [k, k === "compareLast" ? cmp : r])));
  for (const key of screens) {
    if (key === "model") A.compareLast = () => r;
    const html = R[key]();
    A.compareLast = () => cmp;
    const expected = key === "model" && !r ? "No comparison has been requested" : state;
    check(key + " " + state, html.includes(expected) && !/RC3-ROW|92\.375|12,345|PG-BASE|No baseline model uploaded/.test(html));
  }
}
load(fixtures);
A.setScheduleBasis("concrete");
A.concreteLast = () => reply({ activities: [], comparable: true, totals: {
  baseline: { minutes: 120, cost_eur: 341 }, revised: { minutes: 180, cost_eur: 576 } } });
A.schedulingLast = () => reply({ status: "UNAVAILABLE", reason_code: "CONCRETE_DATES_NOT_COMPUTED" });
check("concrete time and cost", R.predictive().includes("EUR 576.00") && R.predictive().includes("3 h") && !R.predictive().includes("12,345"));
check("no dates substituted", R.pm().includes("CONCRETE_DATES_NOT_COMPUTED") && !R.pm().includes("RC3-ROW"));
check("explicit switch", R.decision().includes("Computed recovery options") && R.decision().includes('data-basis="stages"'));
A.iiStoredLast = () => ({ ...fixtures.iiStoredLast, assessment: "foreign" });
check("foreign findings withheld", !R.predictive().includes("2 saved findings"));
A.ifcHistoryLast = () => reply({ history: { revisions: [{ revision_id: "REV-0003" }] } });
check("obsolete comparison withheld", !R.overview().includes("Added 17") && !R.predictive().includes("92.375"));
check("stale comparison is not computed", !/Revision comparison \(stored revisions\)<\/h2><span[^>]*>COMPUTED/.test(R.model()));
load(fixtures);
A.quantitiesLast = () => reply({ totals: { baseline_m3: null, revised_m3: 92.375 } });
check("missing volume is not zero", !R.overview().includes("Baseline 0.000"));
A.schedulingLast = () => stages;
check("wrong basis never displayed", R.pm().includes("INELIGIBLE_PROGRAMME") && !R.pm().includes("RC3-ROW"));
// The comparison form starts on the pair that is loaded, or on the newest revision. The first one is an older model when there are three.
load(fixtures);
const three = ["REV-0001", "REV-0002", "REV-0003"].map((revision_id, i) =>
  ({ revision_id, role: i ? "revised" : "baseline", seq: i + 1, original_filename: "test.ifc" }));
const chosen = () => (R.model().match(/<select name="revised">.*?<\/select>/)[0].match(/value="([^"]+)" selected/) || [])[1];
A.ifcHistoryLast = () => reply({ history: { revisions: three } });
A.compareLast = () => ({ ...cmp, pair: ["REV-0001", "REV-0003"], body: { ...cmp.body, revised: { revision_id: "REV-0003" } } });
check("form keeps the loaded pair", chosen() === "REV-0003");
A.compareLast = () => null;
check("form starts on the newest revision", chosen() === "REV-0003");
load(fixtures);
A.schedulingLast = () => stages;
A.setIllustrative(true);
check("explicit illustrative opt-in", R.pm().includes("PG-BASE"));
console.log(pass + " passed, 0 failed");
