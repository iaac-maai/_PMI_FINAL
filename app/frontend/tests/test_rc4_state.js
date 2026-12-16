// RC4 state: saved basis, loading state, selection history, declared costs and strategy names. Synthetic replies, no transport.
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("assert");
const disk = {}; // survives a "reload", like localStorage
function open() {
  const replies = {};
  const win = { localStorage: { getItem: k => (k in disk ? disk[k] : null), setItem: (k, v) => { disk[k] = v; }, removeItem: k => { delete disk[k]; } },
    document: { createElement: () => ({ querySelectorAll: () => [] }) }, TextDecoder, Uint8Array, console,
    fetch: u => Promise.resolve({ status: 200, json: () => Promise.resolve(replies[Object.keys(replies).find(k => u.endsWith(k))]) }) };
  win.window = win;
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/adapters.js"), "utf8"), vm.createContext(win));
  return { A: win.PMIAdapters, replies };
}
let pass = 0;
const check = (name, ok) => { assert.ok(ok, name); pass++; };
const C1 = "CMP-" + "1".repeat(32), C2 = "CMP-" + "2".repeat(32), P = "P-ONE", Q = "P-TWO";
const event = (scope, utc, id) => ({ scope, recorded_utc: utc, strategy_id: id, selected_by: "Nn", basis: "Shorter programme", origin: "AUDIT_LOG" });
(async () => {
  let s = open();
  async function activate(pid) {
    s.replies["v1/ifc/projects"] = { projects: [{ project_id: P, name: "One" }, { project_id: Q, name: "Two" }] };
    await s.A.ifcProjects();
    check("bound " + pid, s.A.bindBackendProject(pid).ok);
  }
  const compare = (pid, cmp) => { s.A.compareLast = () => ({ http: 201, project: pid, body: { assessment_id: cmp } }); };
  const none = s.A.compareLast;
  await activate(P);
  check("concrete first", s.A.scheduleBasis() === "concrete");
  compare(P, C1); s.A.setScheduleBasis("stages");
  check("basis chosen", s.A.scheduleBasis() === "stages");
  compare(P, C2); check("not for another comparison", s.A.scheduleBasis() === "concrete");
  compare(Q, C1); check("not for another project", s.A.scheduleBasis() === "concrete");
  s = open(); compare(P, C1);
  check("basis kept after a reload", s.A.scheduleBasis() === "stages");
  s.A.setScheduleBasis("concrete"); s = open(); compare(P, C1);
  check("switching back is kept too", s.A.scheduleBasis() === "concrete");

  await activate(P);
  const gen = s.A.storedGeneration();
  s.A.setEvidenceState(P, "READY");
  check("state of the active project", s.A.evidenceState() === "READY");
  await activate(P);
  check("activation asks for the results again", s.A.storedGeneration() > gen && s.A.evidenceState() === "IDLE");

  check("nothing loaded", s.A.selectionHistory().length === 0 && s.A.activityCosts() === null && s.A.strategyLabel("X") === null);
  const body = (h, label, costs) => ({ status: "RESULT", selection_history: h, activity_costs: costs, result: { recovery: { alternatives: [{ strategy_id: "X", label }] } } });
  s.replies["/scheduling"] = body([event("WHOLE_BUILDING", "2026-12-14T09:00:00Z", "X")], "Add a crew", { baseline: { A: 5 }, revised: { A: 6 } });
  await s.A.schedulingRead(P, C1);
  check("concrete basis does not borrow whole-building costs", s.A.activityCosts() === null);
  check("strategy name", s.A.strategyLabel("X") === "Add a crew" && s.A.strategyLabel("Y") === null);
  s.replies["/concrete-programme"] = {}; s.replies["/concrete-scheduling"] = body([event("CONCRETE_ONLY", "2026-12-14T10:00:00Z", "X")], "Other", null);
  await s.A.concreteRead(P, C1);
  check("history of both bases, newest first", s.A.selectionHistory().map(e => e.scope).join() === "CONCRETE_ONLY,WHOLE_BUILDING");
  compare(P, C1); s.A.setScheduleBasis("stages");
  check("declared costs of the selected basis", s.A.activityCosts().revised.A === 6);
  console.log(pass + " passed, 0 failed");
})().catch(e => { console.error(e); process.exit(1); });
