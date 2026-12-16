"use strict";
// Synthetic contract and intercepted requests only. No live service or scheduling.
const fs = require("node:fs"), vm = require("node:vm"), path = require("node:path"), assert = require("node:assert/strict");
const sample = name => JSON.parse(fs.readFileSync(path.join(__dirname, "../../contract", name + ".json"), "utf8"));
const fixture = sample("graph_sample_TESTONLY"), { project_id: project, assessment_id: assessment, response_sha256 } = fixture.basis;
const second = "CMP-" + "2".repeat(32);
const schedule = id => ({ status: "RESULT", scope: "CONCRETE_ONLY", project_id: project, assessment_id: id,
  response_sha256, result: { display_state: "CURRENT", selection: { selected_strategy: fixture.basis.selected_strategy } } });
const fresh = (id = assessment) => {
  const g = structuredClone(fixture);
  g.basis.assessment_id = id;
  return g;
};
let passes = 0, requests = 0, active = assessment, generation = "ready";
const queue = [], timers = [];
const check = (label, condition) => { assert.ok(condition, label); passes++; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const env = { console, TextDecoder, Uint8Array, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { createElement: () => ({ querySelectorAll: () => [] }) },
  setTimeout(fn) { timers.push(fn); },
  async fetch(url, req) {
    const id = url.includes(second) ? second : assessment;
    let status = 200, body;
    if (url.endsWith("/graph")) {
      assert.equal(req.method, "GET");
      assert.ok(url.endsWith("/projects/" + project + "/comparisons/" + id + "/graph"));
      requests++;
      [status, body] = await (queue.shift() || [200, fresh(id)]);
    } else if (url.endsWith("/generation")) {
      if (req.method === "POST") { status = 202; body = {}; }
      else body = { ...sample("generation_" + generation), project_id: project, assessment_id: id };
    } else if (url.endsWith("/concrete-scheduling") || url.endsWith("/selection")) body = schedule(id);
    else if (url.endsWith("/concrete-programme")) body = { activities: [] };
    else if (url.endsWith("/information-intelligence")) body = {};
    else throw Error(url);
    return { status, json: async () => body };
  } };
env.window = env;
const context = vm.createContext(env);
for (const name of ["adapters", "render"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8"), context);
const A = env.PMIAdapters, R = env.PMIRender, p = A.newDraft();
p.id = project;
A.activeProject = () => p;
A.compareLast = () => ({ http: 201, project, pair: ["REV-0001", "REV-0002"], body: { project_id: project, assessment_id: active, result: { counts: {} } } });
async function load(...responses) {
  queue.push(...responses);
  await A.concreteRead(project, active);
  await tick();
  return R.changeGraph();
}
const hidden = page => !page.includes("graph-focus") && !page.includes("TESTONLY columns");
(async () => {
  const page = await load(), predictive = R.predictive(), model = R.model();
  check("model link replaces legacy panel", model.includes("data-open-graph") && !model.includes("Structured representation (graph)"));
  check("under findings", predictive.indexOf("Change, requirement and activity graph") > predictive.indexOf("Possible information risks") && predictive.includes("graph-focus"));
  check("label and limits", [fixture.label,"Delay, cost and probability are not assessed","Embodied carbon: NOT ASSESSED"].every(x => page.includes(x)));
  check("trace path", ["g1","R1","RIBA stage","TESTONLY columns","Critical path","Float 30 min","T-1"].every(x => page.includes(x)));
  check("source details", page.includes("explicit element-to-activity record") && page.includes("FINDINGS") && page.includes("modifications_applied"));
  check("working vs elapsed", page.includes("Working duration 2 h → 1 h") && page.includes("24 h earlier (elapsed calendar time)"));
  check("activity and dependencies", R.changeGraph("Activity:A", null, fixture.graph_key).includes("precedes"));
  check("option", R.changeGraph("RecoveryAlternative:T-1", null, fixture.graph_key).includes('value="RecoveryAlternative:T-1" selected'));
  const gone = R.changeGraph("IFCElement:gone", null, fixture.graph_key);
  check("unlinked branch", gone.includes("No link recorded") && gone.includes("R2") && !gone.includes("modifications_applied"));
  check("old focus reset on changed key", R.changeGraph("IFCElement:gone", null, "stale").includes("modifications_applied"));
  const multi = fresh();
  multi.traces[1].activities.push("Activity:A");
  await load([200, multi]);
  const branch = R.changeGraph("Activity:A", "IFCElement:gone", multi.graph_key);
  check("one of multiple traces", branch.includes('id="graph-branch"') && branch.includes("R2") && !branch.includes("modifications_applied"));
  const unsafe = fresh();
  unsafe.nodes[0].label = unsafe.label = unsafe.edges[1].provenance.source = "<script>unsafe</script>";
  const escaped = await load([200, unsafe]);
  check("escape node, label and provenance", !escaped.includes("<script>") && escaped.includes("&lt;script&gt;unsafe"));
  for (const [k,v] of [["assessment_id",second],["project_id","P-OTHER"],["response_sha256","other"],["selected_strategy","other"]]) {
    const wrong = fresh();
    wrong.basis[k] = v;
    check("reject " + k, hidden(await load([200, wrong])));
  }
  for (const [http, body] of [[409,{}],[503,{}],[200,{ status:"UNAVAILABLE", reason_code:"CONCRETE_DATES_NOT_COMPUTED" }]]) {
    const out = await load([http,body]);
    check("not shown " + http, hidden(out) && out.includes("Delay, cost and probability are not assessed"));
  }
  const changed = [409,{ reason_code: "GRAPH_SOURCE_CHANGED" }];
  let before = requests;
  check("retry once", !hidden(await load(changed,[200,fresh()])) && requests === before + 2);
  before = requests;
  check("retry bounded", hidden(await load(changed,changed)) && requests === before + 2);
  let deliver;
  const late = new Promise(resolve => { deliver = resolve; });
  check("cleared during read", hidden(await load(late)));
  A.clearStoredResults();
  active = second;
  const next = fresh(second);
  next.label = "Next comparison";
  check("switched", (await load([200,next])).includes(next.label));
  deliver([200,fresh()]);
  await tick();
  check("late reply ignored", R.changeGraph().includes(next.label));
  A.setScheduleBasis("stages");
  check("wrong scope", hidden(R.changeGraph()));
  A.setScheduleBasis("concrete");
  before = requests;
  generation = "running";
  await A.generationRead(project, active, () => {});
  generation = "completed";
  timers.shift()();
  await tick();
  check("completed generation refresh", requests === before + 1 && !hidden(R.changeGraph()));
  before = requests;
  await A.schedulingSelect("T-1","Test","Synthetic selection");
  await tick();
  check("selection refresh", requests === before + 1 && !hidden(R.changeGraph()));
  console.log(passes + " passed, 0 failed");
})().catch(err => { console.error(err); process.exitCode = 1; });
