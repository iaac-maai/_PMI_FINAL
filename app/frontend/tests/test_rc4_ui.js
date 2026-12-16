// RC4 renderer contracts. Synthetic, immutable in-memory replies only.
"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const win = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { createElement: () => ({ querySelectorAll: () => [] }) }, TextDecoder, Uint8Array, console };
win.window = win;
const ctx = vm.createContext(win);
for (const name of ["adapters", "render"]) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8"), ctx);
}
const A = win.PMIAdapters, R = win.PMIRender, p = A.newDraft(), project = p.id;
let pass = 0;
function check(name, value) { assert.ok(value, name); pass++; }
check("local storage", R.storageNote().includes("Local project"));
p.source = "backend";
check("server storage", R.storageNote().includes("Server project") && !R.storageNote().includes("browser only"));
A.evidenceState = () => "LOADING";
const loading = R.overview();
check("activation", loading.includes("Loading saved results") && !loading.includes("NO_REPLY"));
A.evidenceState = () => "READY";
const assessment = "CMP-" + "7".repeat(32), pair = ["REV-0001", "REV-0002"];
const reply = body => ({ project, assessment, http: 200, body });
A.compareLast = () => ({ project, pair, http: 201, body: { assessment_id: assessment,
  result: { counts: { modified: 8 } }, baseline: { revision_id: pair[0] }, revised: { revision_id: pair[1] } } });
A.ifcHistoryLast = () => reply({ history: { revisions: pair.map((revision_id, i) =>
  ({ revision_id, role: i ? "revised" : "baseline", seq: i + 1, original_filename: "test.ifc" })) } });
const quantities = (baseline_m3, revised_m3) => { A.quantitiesLast = () => reply({ status: "AVAILABLE", totals: { baseline_m3, revised_m3 } }); };
const findings = stages => { A.iiStoredLast = () => reply({ assessment: { riba_impacts: stages.map(riba_stage => ({ riba_stage })) } }); };
findings([3, 4, 4]);
quantities(202.902, 213.482);
const pr = R.predictive();
check("quantity percentage", pr.includes("+5.2%") && pr.includes("213.482"));
check("stage shares", pr.includes("33.3% of saved findings") && pr.includes("66.7% of saved findings"));
check("stage labels", ["Spatial Coordination", "Technical Design", "Manufacturing and Construction"].every(x => pr.includes(x)));
check("limits", pr.includes("probability") && pr.includes("emission factors") && pr.includes("No machine-learning predictions"));
findings([]);
for (const input of [[0, 1], [1, null], [NaN, 1], [3, Infinity], [2, -1]]) {
  quantities(...input);
  check("invalid denominator or input " + input, !/\d+\.\d%/.test(R.predictive()));
}
quantities(120, 90);
check("negative change", R.predictive().includes("-25.0%"));
const start = "2027-03-01T08:00:00Z", finish = "2027-03-10T16:00:00Z", proposed = "2027-03-09T16:00:00Z";
const side = end => ({ gantt: { status: "AVAILABLE", rows: [{ id: "W1", start, finish: end, segments: [[start, end]], predecessors: [] }] } });
const option = { strategy_id: "S1", label: "Two crews", status: "COMPUTED", feasibility: "FEASIBLE",
  schedule_impact_vs_revised: { cpsat: { revised_completion: proposed, delta_minutes: -1440 } },
  cost_impact_vs_revised: { revised_total_eur: 133000, difference_eur: 3000 } };
const data = { status: "RESULT", project_id: project, assessment_id: assessment, scope: "DECLARED_STAGES",
  baseline_revision_id: pair[0], revised_revision_id: pair[1], activity_names: { W1: "Walls" }, work_packages: {},
  provenance: { source_class: "EXTERNAL_ORCHESTRATION_RUN" },
  result: { display_state: "CURRENT", baseline: side(finish), revised: side(finish),
    schedule_impact: { cpsat: { baseline_completion: finish, revised_completion: finish, delta_minutes: 0 } },
    cost: { baseline_total_eur: 130000, revised_total_eur: 130000, difference_eur: 0 }, recovery: { alternatives: [option] },
    selection: { selected_strategy: "S1", selected_by: "A & B", basis: "Save <one> day" },
    proposed_updated_programme: { ...side(proposed), strategy_id: "S1" } } };
A.setScheduleBasis("stages");
A.stagesLast = A.schedulingLast = () => reply(data);
A.activitiesLast = () => reply({ activities: [{ activity_id: "W1", riba: [], elements: 0 }] });
A.activityCosts = () => ({ baseline: { W1: 1200 }, revised: { W1: null } });
const event = { recorded_utc: start, strategy_id: "S1", selected_by: "A & B", basis: "Reviewed options", scope: "WHOLE_BUILDING" };
A.selectionHistory = () => [{ ...event, origin: "AUDIT_LOG", response_sha256: "abc" }, { ...event, origin: "SAVED_SELECTION", recorded_utc: null }];
const snapshot = JSON.stringify(data), pm = R.pm("W1"), dec = R.decision(), construction = R.construction("W1");
for (const [module, html] of [["pm",pm],["decision",dec]]) {
  check(module + " identity", html.includes("Two crews") && html.includes("S1") && html.includes("A &amp; B") && html.includes("Save &lt;one&gt; day"));
  check(module + " status", html.includes("NOT APPROVED") && html.includes("Research estimate") && html.includes("Based on hypothetical rates and crews") && html.includes("imported"));
  check(module + " delta", html.includes("24 h earlier") && html.includes("EUR 3,000 more"));
  check(module + " totals above charts", html.indexOf("EUR 133,000") >= 0 && html.indexOf("EUR 133,000") < html.indexOf("gantt-dated"));
}
check("three aligned programmes", (pm.match(/class="gantt gantt-dated"/g) || []).length === 3 && (pm.match(/class="timeline"/g) || []).length === 1);
check("audit origins", pm.includes("Strategy selected") && pm.includes("Saved selection before audit logging") && pm.includes("Time not recorded"));
check("activity cost", construction.includes("EUR 1,200.00") && construction.includes("Not declared"));
check("manual requirements", construction.includes("Manual engineering requirements") && construction.includes("Automated findings"));
check("selection fields", ["strategy_id", "basis", "selected_by"].every(x => dec.includes('name="' + x + '"')));
const withheldMessage = R.selectionMessage("STRATEGY_WITHHELD").split("<details")[0];
check("withheld selection explains unchanged programme", withheldMessage.includes("This strategy is not available for selection. The existing programme is unchanged.") && !withheldMessage.includes("STRATEGY_WITHHELD"));
check("escaped codes", R.selectionMessage("<bad>").includes("&lt;bad&gt;") && !R.selectionMessage("<bad>").includes("<bad>"));
for (const code of ["SELECTED_BY_INVALID", "SELECTION_REASON_INVALID", "SELECTION_OUTPUT_MISMATCH", "SELECTION_RESULT_STALE"]) {
  check(code, R.selectionMessage(code).indexOf("<details") > 0 && R.selectionMessage(code).includes("<code>" + code + "</code>"));
}
check("read only", JSON.stringify(data) === snapshot);
A.selectionHistory = () => [];
check("no fabricated audit", !R.pm().includes("Strategy selected"));
A.setScheduleBasis("concrete");
A.schedulingLast = () => reply({ status: "UNAVAILABLE", reason_code: "CONCRETE_DATES_NOT_COMPUTED" });
const work = { concrete_m3: 80, minutes: 120, cost_eur: 7200 };
const activity = { activity_id: "L1", category: "slab", floor: "First", baseline: work, revised: work,
  governing: { name: "Concrete crew", hours_per_m3: 0.05, count: 2 }, unit_cost_eur: 90, riba: [], elements: 1, changed_elements: 0 };
A.concreteLast = () => reply({ totals: { baseline: work, revised: work }, comparable: true, activities: [activity],
  not_scheduled: { baseline: { concrete_m3: 40 }, revised: { concrete_m3: 10 } } });
const concrete = R.construction();
check("reported coverage", concrete.includes("Outside the programme") && concrete.includes("40.000") && concrete.includes("10.000") && concrete.includes("80.000"));
check("rate and crew", concrete.includes("0.05 hours per m³") && concrete.includes("resource count (2)") && concrete.includes("EUR 90.00 per m³"));
check("manual requirements retained", concrete.includes('id="requirement-form"') && concrete.includes('name="element"'));
check("no substitution", !concrete.includes("gantt-dated") && !concrete.includes("133,000"));
check("unavailable dates explained", R.pm().includes("The dates are not computed yet") && /<details[^>]*>[^]*CONCRETE_DATES_NOT_COMPUTED/.test(R.pm()));
A.quantitiesLast = () => ({ ...reply({ totals: { baseline_m3: 880, revised_m3: 990 } }), pending: true });
check("pending quantities withheld", !R.construction().includes("880.000") && !R.predictive().includes("990.000"));
A.setScheduleBasis("stages");
A.schedulingLast = () => reply({ ...data, result: { ...data.result, proposed_updated_programme: { ...side(proposed), strategy_id: "foreign" } } });
check("mismatched proposal withheld", !R.pm().includes("EUR 133,000") && !R.pm().includes("with foreign"));
console.log(pass + " passed, 0 failed");
