"use strict";
// Predictive Intelligence modes: project facts are never model values; research mode names its reason; a reply for another comparison is not shown. Synthetic only.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
(async function () {
  let n = 0; const check = (name, ok) => { if (!ok) throw Error("FAILED " + name); n++; };
  const els = {}, on = {}, el = id => (els[id] = els[id] || { id, innerHTML: "", outerHTML: "" });
  const bind = { project_id: "P", comparison_id: "CMP-1" };
  const replies = { predictive: { binding: bind, ifc_features: [{ label: "<b>Elements</b>", baseline: 1, revised: 2, unit: "count", source: "s" }, { label: "Levels", baseline: null, revised: null, unit: "count", source: "s" }],
    models: [{ model_id: "historical-duration-v1", reasons: [{ code: "MODEL_INPUTS_NOT_DEFINED_FOR_IFC" }], inputs: [{ name: "TowerNum", accepted_range: { min: 1, max: 5 }, value: null }] }] },
  status: { observatory: { status: "UNAVAILABLE", reason_code: "OBSERVATORY_NOT_DELIVERED", files: [] }, models: [{ model_id: "syn-03", reason_code: "OWNER_EXECUTION_NOT_CONFIGURED" }] } };
  const asked = [];
  const win = { console, fetch: async u => { asked.push(u); return { ok: true, json: async () => JSON.parse(JSON.stringify(replies[u.split("/").pop()])) }; },
    document: { addEventListener(t, f) { on[t] = f; }, getElementById: el, querySelector: () => null, body: { contains: () => true } } };
  win.window = win;
  let cmp = { project: "P", http: 201, body: { assessment_id: "CMP-1" } };
  win.PMIAdapters = { compareLast: () => cmp, schedulingLast: () => null };
  win.PMIRender = { esc: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"), predictive: () => "<i>EXISTING PAGE</i>", projectIdentifier: () => "P" };
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/predictive_modes.js"), "utf8"), vm.createContext(win));
  const R = win.PMIRender, settle = () => new Promise(r => setTimeout(r, 20));
  check("project mode first, existing page kept", R.predictive().includes("EXISTING PAGE") && /id="predictive-research" hidden/.test(R.predictive()));
  R.predictiveModes.refresh(); await settle(); let f = els["predictive-facts"].innerHTML;
  check("facts shown and escaped", f.includes("&lt;b>Elements") && !f.includes("<b>Elements") && f.includes("<td>1</td><td>2</td>"));
  check("a missing fact is named, not zero", f.includes("<td>Levels</td><td>Not available</td><td>Not available</td>"));
  check("model input has a range and no value", f.includes("<td>TowerNum</td><td>1 to 5</td><td>Not available</td>") && f.includes("not applicable to this project"));
  cmp = { project: "P", http: 201, body: { assessment_id: "CMP-2" } }; R.predictiveModes.refresh(); await settle();
  check("a reply for another comparison is not shown", els["predictive-facts"].innerHTML.includes("not available for this comparison"));
  asked.length = 0; R.predictiveModes.choose("research"); await settle();
  check("research asks only its own service", asked.join() === "/v1/research/predictive/status");
  check("research names its reasons", els["research-state"].innerHTML.includes("not installed here") && els["research-state"].innerHTML.includes("GraphSAGE research model SYN-03"));
  check("project part hidden, separation stated", /id="predictive-project" hidden/.test(R.predictive()) && R.predictive().includes("not about the open project"));
  console.log(n + " passed, 0 failed");
})().catch(function (e) { console.error(e); process.exit(1); });
