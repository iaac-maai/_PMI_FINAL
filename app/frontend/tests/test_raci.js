"use strict";
// Disposable contract copies only. No live assignments, service or scheduling calls.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const sample = file => JSON.parse(fs.readFileSync(path.join(__dirname, "../../contract", file + ".json"), "utf8"));
const empty = sample("raci_empty_TESTONLY"), filled = sample("raci_filled_TESTONLY");
const project = empty.project_id, first = empty.assessment_id, second = "CMP-" + "7".repeat(32);
let active = first, matrix = structuredClone(empty), requests = 0, checks = 0, scheduled = true, generation = "running";
const posts = [], queue = [], timers = [];
const check = (name, value) => { assert.ok(value, name); checks++; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const env = { console, TextDecoder, Uint8Array, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { createElement: () => ({ querySelectorAll: () => [] }) }, setTimeout(fn) { timers.push(fn); },
  async fetch(url, req) {
    let status = 200, body;
    if (url.endsWith("/raci")) {
      assert.ok(url.endsWith("/projects/" + project + "/comparisons/" + active + "/raci"));
      requests++;
      if (req.method === "POST") {
        assert.equal(req.headers["Content-Type"], "application/json");
        posts.push(JSON.parse(req.body));
      } else assert.equal(req.method, "GET");
      [status, body] = await (queue.shift() || [200, structuredClone(matrix)]);
    } else if (url.endsWith("/information-intelligence")) body = { view: { revision: { fingerprint: empty.findings_fingerprint } } };
    else if (url.endsWith("/generation")) body = { ...sample("generation_" + generation), project_id: project, assessment_id: active };
    else if (url.endsWith("/concrete-scheduling") || url.endsWith("/selection")) body = scheduled ?
      { status: "RESULT", scope: "CONCRETE_ONLY", assessment_id: active, project_id: project, response_sha256: empty.response_sha256,
        result: { display_state: "CURRENT", selection: { selected_strategy: matrix.selected_strategy } } } :
      { status: "UNAVAILABLE", reason_code: "CONCRETE_DATES_NOT_COMPUTED" };
    else if (url.endsWith("/graph") || url.endsWith("/concrete-programme")) body = {};
    else throw Error(url);
    return { status, json: async () => body };
  } };
env.window = env;
const context = vm.createContext(env);
for (const name of ["adapters", "render"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8"), context);
const A = env.PMIAdapters, R = env.PMIRender, p = A.newDraft();
p.id = project;
A.activeProject = () => p;
A.compareLast = () => ({ http: 201, project, body: { assessment_id: active,
  result: { rows: [{ global_id: empty.rows[0].elements[0], revised_name: "Test <beam>" }] } } });
const page = (level = "requirement_type", open = empty.rows[0].item_key) => R.raci({ level, open, name: "Test <person>" });
const read = () => A.raciLoad(project, active);
const row = () => A.raciState().body.rows[0];
async function programme() { await A.concreteRead(project, active); await tick(); }
(async () => {
  await programme();
  await read();
  const initial = page();
  check("notice", initial.includes(empty.notice) && initial.includes("Completed closes the review task only"));
  check("nothing assigned from rules", initial.includes("Unassigned") && !/data-letter="[RACI]"/.test(initial));
  check("role columns", matrix.roles.every(role => initial.includes(">" + role + "</th>")) && initial.includes("Validation"));
  check("element and name escaped", initial.includes("Test &lt;beam&gt;") && !initial.includes("<person>"));
  check("all stages", empty.rows.filter(r => r.level === "stage").every(r => page("stage").includes(r.label)));
  check("activity level", page("activity").includes("CONC-L04") && !page("activity").includes('id="raci-review"'));
  await A.raciSave(row(), "Architect", " ");
  check("no unnamed changes", posts.length === 0);
  let old = "";
  for (const letter of ["R","A","C","I",""]) {
    const next = structuredClone(empty);
    if (letter) next.rows[0].cells.Architect = letter;
    queue.push([200,next]);
    await A.raciSave(row(), "Architect", "Test person");
    assert.deepEqual(posts.at(-1), { kind: "ASSIGNMENT", level: "requirement_type", item_key: empty.rows[0].item_key,
      role: "Architect", expected_letter: old, letter, entered_by: "Test person", response_sha256: empty.response_sha256 });
    check("cycle " + (letter || "clear"), (row().cells.Architect || "") === letter);
    old = letter;
  }
  queue.push([422, { reason_code: "RACI_ASSIGNMENT_INCOMPLETE" }]);
  await A.raciSave(row(), null, "Test person", "assigned", "Checked in a test run");
  assert.deepEqual(posts.at(-1), { kind: "REVIEW_STATUS", level: "requirement_type", item_key: empty.rows[0].item_key,
    expected_status: "proposed", review_status: "assigned", entered_by: "Test person", basis: "Checked in a test run", response_sha256: empty.response_sha256 });
  check("422", page().includes("exactly one Accountable role first") && row().review_status === "proposed");
  for (const code of ["RACI_CHANGED_ELSEWHERE","RACI_RESULT_STALE"]) {
    const count = requests;
    queue.push([409,{ reason_code: code }]);
    await A.raciSave(row(), "Architect", "Test person");
    check(code, requests === count + 2 && page().includes("Nothing was saved") && !row().cells.Architect);
  }
  matrix = structuredClone(filled);
  let before = requests;
  await A.schedulingSelect(matrix.selected_strategy, "Test person", "Synthetic test");
  await tick();
  check("selection reload", requests === before + 1 && row().review_status === "assigned");
  const content = page();
  check("date columns", ["Revised start (UTC)", "Proposed start (UTC)", "2027-03-15 08:00", "2027-03-10 12:00", "Review before"].every(s => content.includes(s)));
  check("history", content.includes("Test person") && content.includes("Checked in a test run") && content.includes("Proposed → Assigned"));
  const done = structuredClone(matrix);
  done.rows[0].review_status = "completed";
  queue.push([200,done]);
  await A.raciSave(row(), null, "Test person", "completed", "Checked in a test run");
  check("completion does not approve", row().review_status === "completed" && page().includes("NOT APPROVED"));
  const unsafe = structuredClone(matrix);
  unsafe.history[0].basis = unsafe.rows[0].label = unsafe.notice = "<script>unsafe</script>";
  unsafe.saved_for_items_no_longer_present = [{ item_key: "Removed", cells: { Client: "I" } }];
  queue.push([200, unsafe]); await read();
  check("escape service text", !page().includes("<script>") && page().includes("&lt;script&gt;unsafe"));
  check("removed items", page().includes("Removed · Client I"));
  const hidden = () => !page().includes("raci-table");
  for (const [http, code, message] of [[409,"ASSESSMENT_STALE","not active"],[409,"RACI_HISTORY_INVALID","changed outside"],
    [503,"RACI_UNAVAILABLE","Not available"],[500,"OTHER","Not available"],[200,"RACI_FINDINGS_NOT_AVAILABLE","No findings yet"]]) {
    queue.push([http, { status: "UNAVAILABLE", reason_code: code }]); await read();
    check(code, hidden() && page().includes(message));
  }
  for (const k of ["assessment_id","project_id","response_sha256","selected_strategy"]) {
    queue.push([200, { ...matrix, [k]: "other" }]); await read(); check("refuse " + k, hidden());
  }
  let resolve;
  queue.push(new Promise(r => { resolve = r; }));
  const late = read();
  A.clearStoredResults();
  active = second;
  check("clear on switch", hidden());
  matrix = { ...empty, assessment_id: active };
  await programme();
  resolve([200,filled]); await late;
  check("late reply ignored", A.raciState().body.assessment_id === second && !row().cells.Architect);
  before = requests;
  await A.generationRead(project, active, () => {});
  generation = "completed"; timers.shift()(); await tick();
  check("generation reload", requests === before + 1 && !hidden());
  scheduled = false;
  matrix = { ...matrix, programme_status: "NOT_COMPUTED", response_sha256: empty.findings_fingerprint,
    rows: matrix.rows.filter(r => r.level !== "activity").map(r => ({ ...r, activities: [], review_dates: null })) };
  await A.ifcInformationIntelligence(project, active); await programme();
  check("no programme", page().includes("No programme yet") && !hidden() && page("stage").includes("Stage 7"));
  matrix.response_sha256 = "stale";
  await read(); check("findings fingerprint mismatch", hidden());
  console.log(checks + " passed, 0 failed");
})().catch(err => { console.error(err); process.exitCode = 1; });
