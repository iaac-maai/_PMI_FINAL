"use strict";
// Corrections from the walkthrough of 14 December: review dates follow an earlier proposed start; a new baseline is announced. Synthetic only.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const win = { console, setTimeout, localStorage: { getItem: () => null, setItem() {} }, location: { hash: "", protocol: "http:" }, document: { addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] }, fetch: async () => { throw Error("no request allowed"); } };
win.window = win; const ctx = vm.createContext(win);
for (const f of ["validate", "adapters", "render"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", f + ".js"), "utf8"), ctx);
const A = win.PMIAdapters, R = win.PMIRender; let n = 0;
const check = (name, ok) => { if (!ok) throw Error("FAILED " + name); n++; };
const D = d => `2027-03-0${d}T08:00+00:00`, prog = s => ({ gantt: { status: "AVAILABLE", rows: Object.keys(s).map(id => ({ id, start: D(s[id]), finish: D(s[id]), predecessors: [] })) } });
const view = (sel, starts) => ({ scope: "CONCRETE_ONLY", information_basis: "BOUND_IN_RUN", result: { baseline: prog({ A: 1 }), revised: prog({ A: 5, B: 6 }), recovery: { alternatives: [{ strategy_id: "T-1" }] },
  selection: sel ? { selected_strategy: "T-1" } : null, proposed_updated_programme: sel ? Object.assign({ strategy_id: "T-1" }, prog(starts)) : null },
  finding_consequences: { totals: { requirements: 2 }, activities: [{ activity_id: "A", start: D(5), open_requirements: 1, following_activities: 1 }, { activity_id: "B", start: D(6), open_requirements: 1, following_activities: 0 }],
    requirements: [{ requirement_type: "X", count: 2, activities: ["A", "B"], elements: ["g"], first_linked_start: D(5) }],
    options: [{ strategy_id: "T-1", open_requirements_starting_earlier: 1, activities_moved: [{ activity_id: "B", earlier_minutes: 4320, start_before: D(6), start_after: D(3) }, { activity_id: "A", earlier_minutes: -60, start_before: D(5), start_after: D(7) }] }] } });
const part = (html, title) => html.slice(html.indexOf(title)).split("</details>")[0];
const dates = s => Array.from(s.matchAll(/activity starts · (\S+)/g)).map(m => m[1]);
let h = R.consequences(view(false)), act = "Activity starts and review dates (UTC)";
check("no selection: revised starts", dates(part(h, act)).join() === "2027-03-05,2027-03-06" && !part(h, act).includes("proposed start"));
h = R.consequences(view(true, { A: 5, B: 3 }));
check("earlier proposed start sets the date and the order", dates(part(h, act)).join() === "2027-03-03,2027-03-05");
check("both dates and status shown", part(h, act).includes("proposed start, not approved; revised start 2027-03-06"));
check("requirement follows", part(h, "What needs review").includes("First linked start (UTC) · 2027-03-03") && part(h, "What needs review").includes("revised start 2027-03-05"));
h = R.consequences(view(true, { A: 7, B: 9 }));
check("a later proposed start does not postpone the review", dates(part(h, act)).join() === "2027-03-05,2027-03-06" && !part(h, act).includes("proposed start"));
check("an option that starts later says later", /1 h later/.test(h) && !/-1 h/.test(h));
const p = { id: "P", source: "backend", files: [], requirements: [], decisions: [] }; A.activeProject = () => p;
const history = revs => { A.ifcHistoryLast = () => ({ project: R.projectIdentifier(), http: 200, body: { history: { revisions: revs } } }); };
const b1 = { revision_id: "REV-0001", role: "baseline", original_filename: "a.ifc" }, r2 = { revision_id: "REV-0002", role: "revised", original_filename: "b.ifc" }, b3 = { revision_id: "REV-0003", role: "baseline", original_filename: "<c>.ifc" };
history([]); check("first baseline needs no question", R.baselineWarning() === "" && !R.modeBanner().includes("baseline-note"));
history([b1, r2]); check("second baseline asks first and says that earlier work stays", R.baselineWarning().includes("a.ifc (REV-0001)") && R.baselineWarning().includes("open them again") && !R.modeBanner().includes("baseline-note"));
const pairOf = (baseline, revised) => { A.ifcLatestPairLast = () => ({ project: R.projectIdentifier(), body: { ok: true, baseline, revised } }); };
history([b1, r2, b3]); pairOf(b3, null); check("newest baseline named, escaped; earlier comparisons can be opened", R.modeBanner().includes("Newest baseline open: &lt;c&gt;.ifc (REV-0003)") && R.modeBanner().includes("can be opened from the Comparison list"));
pairOf(b1, r2); check("a reopened earlier baseline is named on every page", R.modeBanner().includes("Earlier baseline open: a.ifc (REV-0001)"));
A.ifcLatestPairLast = () => null;
// A comparison with findings and no programme: Construction must still open (it stopped with "pair is not defined").
history([b1, r2]); const cid = "CMP-" + "1".repeat(32), fp = "f".repeat(64);
A.compareLast = () => ({ project: R.projectIdentifier(), http: 201, pair: ["REV-0001", "REV-0002"], body: { project_id: R.projectIdentifier(), assessment_id: cid, execution: { status: "COMPLETED" }, current: { state: "CURRENT" }, result: { rows: [], counts: {} }, baseline: { file_sha256: "a" }, revised: { file_sha256: "b" } } });
A.iiStoredLast = () => ({ project: R.projectIdentifier(), assessment: cid, http: 200, body: { status: "ok", project_id: R.projectIdentifier(), assessment_id: cid, view: { status: "OK", revision: { baseline_sha256: "a", revised_sha256: "b", fingerprint: fp } }, assessment: { potential_requirements: [], riba_impacts: [{ riba_stage: 4, requirement_id: "Q1", requirement_type: "T" }] } } });
h = R.construction(null);
check("construction opens without a programme", h.includes("Manual engineering requirements") && h.includes("No saved result is available for this comparison."));
console.log(n + " passed, 0 failed");
