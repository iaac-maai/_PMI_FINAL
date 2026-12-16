"use strict";
// RC7 synthetic contract only. All requests and timers are intercepted.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), assert = require("node:assert/strict");
const sample = name => JSON.parse(fs.readFileSync(path.join(__dirname, "../../contract", name + ".json"), "utf8"));
const ready = sample("generation_ready"), project = ready.project_id, assessment = ready.assessment_id;
const calls = [], timers = [];
let state = "ready", post = 202, count = 0;
function check(name, value) { assert.ok(value, name); count++; }
const win = { console, TextDecoder, Uint8Array, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { createElement: () => ({ querySelectorAll: () => [] }), addEventListener() {}, getElementById: () => null, querySelector: () => null },
  setInterval() {},
  setTimeout(fn, ms) { timers.push({ fn, ms }); },
  async fetch(url, req) {
    calls.push({ url, req });
    const sending = req.method === "POST";
    return { status: sending ? post : 200, json: async () => sending ? { reason_code: post === 409 ? "GENERATION_ALREADY_RUNNING" : null } :
      url.endsWith("/generation") ? sample("generation_" + state) : {} };
  } };
win.window = win;
const ctx = vm.createContext(win);
for (const name of ["adapters", "render", "insight", "intake"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8"), ctx);
const A = win.PMIAdapters, R = win.PMIRender, p = A.newDraft();
p.id = project;
A.activeProject = () => p;
A.compareLast = () => ({ project, http: 201, pair: ["REV-0001", "REV-0002"], body: { assessment_id: assessment, result: { counts: {} } } });
const reply = body => ({ project, assessment, http: 200, body });
const redraw = () => {};
// The programme step of the import panel replaces the former generation panel.
R.storedLatest = role => ({ revision_id: role === "baseline" ? "REV-0001" : "REV-0002", role });
const step = () => { const s = R.intake.pairSteps(project)[2]; return s.label + " " + s.state + " " + s.text + s.html; };
async function load(s) {
  state = s;
  await A.generationRead(project, assessment, redraw);
  return step();
}
(async () => {
  const blocked = await load("blocked");
  check("blocked", blocked.includes("programme fail Not created: ENGINE_IDENTITY_MISMATCH") && !blocked.includes("<form"));
  await A.generationStart("Test Person", redraw);
  check("a blocked programme cannot be started", !calls.some(c => c.req.method === "POST"));
  const start = await load("ready");
  check("ready", start.includes('id="prepare-programme"') && start.includes("Create the programme</button>") && start.includes("Your name"));
  state = "running";
  await A.generationStart(" Test Person ", redraw);
  const request = calls.find(c => c.req.method === "POST");
  check("payload", request.url.endsWith("/concrete-programme/generation") && request.req.body === JSON.stringify({ requested_by: "Test Person" }));
  const running = step();
  check("six steps", /programme now \d of 6 steps done/.test(running) && !running.includes("<form") && timers[0].ms === 1000);
  await A.generationStart("Test Person", redraw);
  check("single submission", calls.filter(c => c.req.method === "POST").length === 1);
  state = "completed";
  await timers.shift().fn();
  await new Promise(resolve => setImmediate(resolve));
  check("completed", A.generationLast().body.run.state === "COMPLETED" && !A.generationLast().running && !step().includes("programme now"));
  check("both reads", ["concrete-programme","concrete-scheduling"].every(k => calls.some(c => c.url.endsWith("/" + k))));
  post = 409;
  state = "running";
  await A.generationStart("Test Person", redraw);
  check("existing run", A.generationLast().joined === true && step().includes("programme now"));
  state = "failed";
  await timers.shift().fn();
  await new Promise(resolve => setImmediate(resolve));
  check("failed", step().includes("programme fail Not created: the schedule was not proven") && step().includes("Try again"));
  check("methods", ["Deterministic estimation", "CPM", "CP-SAT", "No machine learning model"].every(x => R.predictive().includes(x)));
  const explanation = sample("recovery_explanation"), option = explanation.options[0], activities = option.activities;
  const side = list => ({ gantt: { status: "AVAILABLE", rows: list.map(a => ({ id: a.activity_id, start: a.start_before,
    finish: a.finish_before, segments: [[a.start_before, a.finish_before]], cpm_critical: true, predecessors: [] })) } });
  const result = { display_state: "CURRENT", baseline: side(activities.slice(0, 1)), revised: side(activities),
    selection: { selected_strategy: option.strategy_id }, proposed_updated_programme: { ...side(activities), strategy_id: option.strategy_id },
    recovery: { alternatives: explanation.options.map(o => ({ strategy_id: o.strategy_id, status: "COMPUTED", label: o.strategy_id })) },
    activity_changes: [{ activity_id: activities[0].activity_id }], schedule_impact: {}, cost: {} };
  const meta = sample("generation_completed").run;
  const data = { project_id: project, assessment_id: assessment, scope: "CONCRETE_ONLY", status: "RESULT", result,
    provenance: { source_class: "LOCAL_BRIDGE_RUN", generation: { run_id: meta.run_id, engine_seconds: meta.summary.engine_seconds, requested_by: "<name>" } },
    response_sha256: meta.response_sha256, recovery_explanation: explanation,
    activity_names: { [activities[1].activity_id]: "Beams" }, work_packages: {} };
  await load("completed");
  // A matching register is required before concrete decisions may be displayed.
  A.concreteLast = () => reply({ activities: [] });
  A.schedulingLast = () => reply(data);
  A.iiStoredLast = () => reply({ assessment: { potential_requirements: [{ requirement_id: "T", description: "Provide <detail>", global_id: "IFC1" }],
    riba_impacts: [{ riba_stage: 4, requirement_id: "T", review_status: "Open", discipline: "Structural", next_action: "Request detail" }] } });
  const html = R.decision(), pm = R.pm(activities[0].activity_id);
  check("recovery", ["Crew changed","Moved only","2 → 3","Working time saved","Completion saved","1 h 15 min","4 h","The programme result contains no recovery cost","curing and strength release"].every(x => html.includes(x)));
  check("same finish", html.includes("Both remove the same wait") && html.includes("180 min remained") && html.includes("needed 240 min") && html.includes("165 min"));
  check("added and critical", /class="revision-mark">Added<\/text><text [^>]+class="critical-mark">Critical path/.test(pm));
  check("same selected result on all three pages", [html, pm, R.construction()].every(page =>
    page.includes("4 h earlier") && page.includes("2027-03-02 10:00") && page.includes("Cost effect unavailable")));
  check("crew and duration by activity", html.includes("<td>Crew changed</td><td>2 → 3</td><td>4 h</td><td>2 h 45 min</td>"));
  check("shared selection", (pm.match(/aria-pressed="true" data-activity=/g) || []).length === 3 && pm.includes(">Modified</text>"));
  check("unsupplied", (pm.match(/Not supplied/g) || []).length >= 3 && pm.includes("Actual progress"));
  check("run provenance", pm.includes(meta.run_id) && pm.includes("18.5 s") && pm.includes("&lt;name&gt;") && !pm.includes("<name>"));
  check("findings", ["Provide &lt;detail&gt;", "Structural", "Request detail", "IFC1", "Open"].every(x => R.predictive().includes(x)));
  check("exports", ["programme", "decision"].every(k => { const d = R.exportRecord(k); return d.approval_status === "NOT APPROVED" && d.response_sha256 === meta.response_sha256 && d.provenance === data.provenance; }));
  data.provenance = { source_class: "EXTERNAL_ORCHESTRATION_RUN", generation: null };
  option.crew_changes = null;
  check("imported crew unknown", R.records.decision().includes("Computed outside this application and imported") && !R.records.decision().includes("scheduling bridge") && R.decision().includes("<strong>Crew</strong> · Unavailable"));
  data.finding_consequences = sample("finding_consequences");
  data.finding_consequences.requirements[0].unlinked = 1;
  data.information_basis = "BOUND_IN_RUN";
  for (const screen of ["predictive", "decision", "pm"]) {
    const page = R[screen]();
    check(screen + " consequences", ["3 requirements", "computed in this run", "Unlinked requirements · 1",
      "Delay, cost and probability are not assessed", "No responsible person assigned", "Less time remains",
      "Planning suggestion", "19 h earlier", "Following activities"].every(x => page.includes(x)));
  }
  data.information_basis = "LINKED_AFTER_COMPUTATION";
  check("saved assessment", R.decision().includes("saved assessment") && !R.decision().includes("computed in this run"));
  check("setup fields", [1,2,3,4,5].every(n => !/not entered/i.test(R.onboard(n))) && R.onboard(1).includes("Residential block, Barcelona"));
  check("storage wording", R.projects().includes("server on this PC") && R.storageNote().includes("local file records"));
  check("estimate explanation", pm.includes("Research estimate") && pm.includes("Not validated, not BEDEC, not approved."));
  check("source summary", pm.includes("Engine files matched") && pm.includes("Assumption set") && pm.includes("Technical record · IDs and hashes"));
  result.schedule_impact.cpsat = { delta_minutes: 495 };
  check("duration", R.predictive().includes("8 h 15 min elapsed") && !R.predictive().includes("8.25 h"));
  const file = R.exportRecord("programme");
  check("presentation preserves data", file.readable.completion_change === "8 h 15 min later" && file.schedule_impact.cpsat.delta_minutes === 495 && file.classification === "HYPOTHETICAL");
  await switchTests();
  console.log(count + " passed, 0 failed");
})().catch(err => { console.error(err); process.exitCode = 1; });

async function switchTests() {
  const list = sample("comparisons_list"), pair = sample("activate_reply_and_latest_pair");
  const [first, second] = list.assessments;
  let refusal = null;
  const sandbox = { ...win, fetch: async (url, req) => {
    const row = list.assessments.find(x => url.includes(x.assessment_id));
    let body;
    if (url.endsWith("/activate")) {
      check("empty activation POST", req.method === "POST" && req.body === "{}");
      if (refusal) return { status: 409, json: async () => ({ reason_code: refusal }) };
      body = { ...pair, revised: { ...pair.revised, revision_id: row.revised, original_filename: row.revised_filename } };
    } else if (url.endsWith("/comparisons")) body = list;
    else if (row && url.endsWith(row.assessment_id)) body = { project_id: project, assessment_id: row.assessment_id, current: { state: "CURRENT" },
      baseline: pair.baseline, revised: { revision_id: row.revised }, result: { counts: {} } };
    else body = { assessment_id: row.assessment_id };
    return { status: 200, json: async () => body };
  }};
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  for (const name of ["adapters", "render"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8"), context);
  const api = sandbox.PMIAdapters, ui = sandbox.PMIRender;
  api.activeProject = () => p;
  api.ifcHistoryLast = () => reply({ history: { revisions: [pair.baseline, pair.revised, { revision_id: second.revised }] } });
  await api.compareSavedList(project);
  check("filenames", [ui.projectSelector(), ui.projects()].every(s => list.assessments.every(x => s.includes(x.baseline_filename + " to " + x.revised_filename))));
  await api.activateComparison(project, first.assessment_id);
  await api.compareLoadSaved(project, first.assessment_id);
  await api.concreteRead(project, first.assessment_id);
  await api.schedulingRead(project, first.assessment_id);
  await api.ifcInformationIntelligence(project, first.assessment_id);
  api.setScheduleBasis("stages");
  check("active older revision", ui.projectSelector().includes(first.assessment_id + '" selected'));
  refusal = "GENERATION_ALREADY_RUNNING";
  check("refusal preserves active evidence", (await api.activateComparison(project, second.assessment_id)).error === refusal && api.schedulingLast().assessment === first.assessment_id);
  refusal = null;
  await api.activateComparison(project, second.assessment_id);
  check("no mixed results", !api.compareLast() && !api.iiStoredLast() && !api.schedulingLast() && !api.stagesLast() && !api.concreteLast());
  await api.compareLoadSaved(project, second.assessment_id);
  check("separate basis", api.scheduleBasis() === "concrete");
  await api.activateComparison(project, first.assessment_id);
  await api.compareLoadSaved(project, first.assessment_id);
  check("basis restored", api.scheduleBasis() === "stages");
}
