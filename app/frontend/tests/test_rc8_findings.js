"use strict";
// Codex 2, RC8: Model Intelligence shows the review date of each element and where the programme comes from. Service samples with test names.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const win = { console, setTimeout, localStorage: { getItem: () => null, setItem() {} }, location: { hash: "", protocol: "http:" }, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] } };
win.window = win; const ctx = vm.createContext(win);
for (const f of ["validate", "adapters", "render"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", f + ".js"), "utf8"), ctx);
const R = win.PMIRender; let n = 0; const check = (name, ok) => { if (!ok) throw Error("FAILED " + name); n++; };
const T = d => `2027-03-${d}T08:00+00:00`, gantt = d => ({ gantt: { status: "AVAILABLE", rows: [{ id: "A", start: T(d), finish: T(d), predecessors: [] }] } });
const view = (proposed, live) => ({ scope: "CONCRETE_ONLY", information_basis: live ? "BOUND_IN_RUN" : "LINKED_AFTER_COMPUTATION", activity_names: { A: "Slab" },
  provenance: live ? { source_class: "LOCAL_BRIDGE_RUN", generation: { run_id: "GEN-1", requested_by: "<b>Ann" } } : { source_class: "EXTERNAL_ORCHESTRATION_RUN", executed_by: "Test" },
  result: { baseline: gantt("02"), revised: gantt("16"), selection: proposed ? { selected_strategy: "T" } : null, proposed_updated_programme: proposed ? Object.assign({ strategy_id: "T" }, gantt(proposed)) : null, information: { by_activity: { A: { global_ids: ["g1"] } } } },
  finding_consequences: { activities: [{ activity_id: "A", start: T("16") }] } });
check("revised start without an option", R.elementReview(view(null), "g1").includes("2027-03-16 08:00 UTC") && !R.elementReview(view(null), "g1").includes("proposed start"));
check("earlier proposed start, revised start kept", /2027-03-11 08:00 UTC · proposed start, not approved; revised start 2027-03-16 08:00/.test(R.elementReview(view("11"), "g1")));
check("a later proposed start moves nothing", R.elementReview(view("20"), "g1").includes("2027-03-16 08:00 UTC") && !R.elementReview(view("20"), "g1").includes("2027-03-20"));
check("an element without a requirement shows no date", R.elementReview(view("11"), "other") === "");
check("live run named, escaped", /computed live.*GEN-1.*&lt;b&gt;Ann.*computed in this run.*NOT APPROVED/.test(R.resultSource(view(null, true))));
check("imported result never called live", /Imported programme · Test/.test(R.resultSource(view(null))) && !/live/.test(R.resultSource(view(null))));
console.log(n + " passed, 0 failed");
