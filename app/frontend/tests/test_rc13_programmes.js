"use strict";
// Programme versions: the list, the confirmation before a saved selection is cleared, and the two approved sentences. Invented test names only; no run is started on a server.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
let n = 0; const check = (name, ok) => { if (!ok) throw Error("FAILED " + name); n++; };
const nodes = {}, win = { console, setTimeout, setInterval() {}, localStorage: { getItem: () => null, setItem() {} }, location: { hash: "", protocol: "http:" }, fetch: () => { throw Error("no request expected"); },
  document: { addEventListener() {}, getElementById: id => nodes[id] || null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {} }) } };
win.window = win; const ctx = vm.createContext(win);
for (const f of ["validate", "adapters", "render", "operations", "sequence", "intake", "insight", "pages", "programmes"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", f + ".js"), "utf8"), ctx);
const A = win.PMIAdapters, R = win.PMIRender, V = R.programmeVersions, text = h => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const file = v => ({ original_filename: "PMI_Multistorey_" + v + ".ifc", file_sha256: "a".repeat(64) }), ID = "CMP-" + "1".repeat(32), RUN = "GEN-" + "a".repeat(16), OLD = "GEN-" + "b".repeat(16);
A.compareLast = () => ({ project: "P", body: { assessment_id: ID, baseline: file("V1"), revised: file("V3") } });
const body = { ready: true, busy: false, gates: [], run: null, history: [], engine_files: { matched: 29, expected: 29 }, assumptions: { assumption_set: "SET", crews: { beam: { labour: { CONCRETE_PLACER: 4 }, equipment: { CONCRETE_PUMP: 1 } } }, recovery: [{ strategy_id: "PMI-REC-1", label: "declared hypothetical: beam concrete placer crew 4 -> 6" }] },
  programmes: [{ number: 3, run_id: RUN, imported: false, generated_utc: "2026-12-15T08:00:00Z", completion: "2027-03-16T15:45+00:00", in_use: true, status: "LATEST" }, { number: 2, run_id: OLD, imported: false, generated_utc: "2026-12-15T07:00:00Z", completion: null, in_use: false, status: "PREVIOUS" },
    { number: 1, run_id: null, imported: true, generated_utc: "2026-12-14T09:16:03Z", completion: "2027-03-16T15:45+00:00", in_use: false, status: "IMPORTED" }] };
const g = { project: "P", assessment: ID, body }; A.generationLast = () => g;
let chosen = null, started = []; A.opsState = () => ({ body: { decision: chosen } }); A.generationStart = who => { started.push(who); };
let h = V.panel(), rows = h.split("<tr").slice(2).map(text);
check("three programmes, newest first", rows.length === 3 && /V1 to V3, programme 3/.test(rows[0]) && rows[0].includes(RUN) && /Latest/.test(rows[0]) && /Previous/.test(rows[1]) && /Imported/.test(rows[2]));
check("only the programme in use is highlighted", (h.match(/class="pv-now"/g) || []).length === 1 && h.indexOf("pv-now") < h.indexOf(RUN));
check("imported: no run id, time of import", /None, imported/.test(rows[2]) && /14 Dec 2026, 09:16 time of import/.test(rows[2]));
check("a missing date is not replaced", /Not readable/.test(rows[1]));
check("earlier programmes are a list only", !/href|data-run/.test(h.slice(h.indexOf("<tbody"), h.indexOf("</tbody"))));
check("names", V.short("a_V12.ifc") === "V12" && V.short("small_frame.ifc") === "small_frame" && V.short("Nave1.ifc") === "Nave1");
chosen = { selected: "PMI-REC-1", selected_by: "Test Person" }; V.state().open = true; h = text(V.panel());
check("inputs of the run are shown", /PMI_Multistorey_V1\.ifc/.test(h) && /Beams: 4 placers, 1 pump/.test(h) && /Beam placer crew 4 → 6/.test(h) && /hypothetical and not approved/.test(h) && /29 of 29/.test(h));
check("the selection that is cleared is named", /PMI-REC-1 is selected for review by Test Person/.test(h) && /I understand that the selection of PMI-REC-1 is cleared/.test(h));
V.start(); check("no name, no run", started.length === 0 && /Enter your name/.test(V.state().note));
V.state().who = "Test Person"; V.start(); check("no confirmation, no run", started.length === 0 && /Confirm that the selection of PMI-REC-1/.test(V.state().note));
V.state().sure = true; V.start(); check("with name and confirmation it starts once", started.join() === "Test Person" && V.state().open === false);
g.error = "ENGINE_IDENTITY_MISMATCH"; check("a refusal is stated", /The update did not start\. The scheduling files do not match/.test(text(V.panel()))); g.error = null;
body.run = { state: "FAILED", reason_code: "SCHEDULE_NOT_PROVEN", steps: [] }; check("a failed run changes nothing", /not updated\. The schedule could not be verified\. The current programme and its selection stay as they were/.test(text(V.panel()))); body.run = null;
body.ready = false; body.gates = [{ id: "AUTHORIZATION", ok: false, reason_code: "IFC_OWNER_PERMISSION_MISSING" }]; h = V.panel(); check("without permission there is no button", !/pv-open/.test(h) && /An update is not possible now/.test(h)); body.ready = true;
chosen = null; V.state().open = true; check("without a selection there is no warning", !/pv-sure/.test(V.panel()));
g.assessment = "CMP-other"; check("the list of another comparison is never shown", !V.panel().includes(RUN));
check("sentence beside the Gantt, exact words", text(R.computedNote).trim() === "Dates and delays are computed from the models and declared inputs. They are not site measurements.");
check("sentence on the authorization card, exact words", fs.readFileSync(path.join(__dirname, "../js/intake.js"), "utf8").includes(">Names are typed declarations and are not independently verified.</p>"));
console.log(n + " passed, 0 failed");
