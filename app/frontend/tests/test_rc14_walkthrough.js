"use strict";
// RC14 walkthrough corrections. W02: no browser pop-up, a replaced baseline and a file that looks already stored are said in the card, nothing is read for it.
// W03: known and schedulable volume are reported apart; a run that cannot schedule anything names the condition instead of "Try again". Synthetic data only.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
let n = 0; const check = (name, ok) => { if (!ok) throw Error("FAILED " + name); n++; };
const load = (win, f) => vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), win);
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const on = {}, reads = [];
const win = { console, setInterval() {}, setTimeout() {}, confirm: () => { throw Error("native pop-up used"); }, sessionStorage: { v: {}, getItem(k) { return this.v[k] || null; }, setItem(k, x) { this.v[k] = x; } },
  document: { addEventListener(k, f) { (on[k] = on[k] || []).push(f); }, getElementById: () => null, querySelector: () => null, activeElement: null } };
win.window = win;
let cmp = null, gen = null, revs = [];
win.PMIAdapters = { ifcLive: () => true, validIfcProjectId: x => /^\w+$/.test(x), compareLast: () => cmp, opsState: () => null, generationLast: () => gen, concreteLast: () => null, ifcHistoryLast: () => null, evidenceState: () => "IDLE",
  revisionMeshLast: () => null, scheduleBasis: () => "concrete", activeProject: () => ({ id: "P" }) };
win.PMIRender = { esc, projectIdentifier: () => "P", baselineWarning: () => "There is a baseline", storedLatest: role => revs.find(r => r.role === role) || null, money: v => "EUR " + v, duration: m => m + " min", model: () => "", showPage() {} };
vm.createContext(win); load(win, "insight.js"); load(win, "intake.js");
const I = win.PMIRender.intake;
const file = (name, size) => ({ name, size, arrayBuffer: async () => { reads.push(name); return new ArrayBuffer(0); }, slice() { reads.push(name); }, text: async () => { reads.push(name); return ""; } });
const fire = (k, target) => (on[k] || []).forEach(f => f({ target, preventDefault() {} }));
const ALL = ["geometry", "comparison", "quantities", "schedules", "cost_time"];
const rev = (role, i, name, size) => ({ role, seq: i, revision_id: "REV-000" + i, original_filename: name, size_bytes: size, ifc_schema: "IFC4", file_sha256: "s" + i });

/* ---------- W02 ---------- */
revs = [rev("baseline", 1, "small_frame_baseline.ifc", 6259)];
check("a new baseline is asked in the card, not by a pop-up", I.take(file("other.ifc", 100), "baseline") === true && reads.length === 0);
let card = I.card("P");
check("the card says what is replaced and that earlier comparisons are kept", card.includes("This replaces the baseline") && card.includes("small_frame_baseline.ifc") && card.includes("Earlier comparisons keep their programmes") && card.includes("Authorize and replace the baseline"));
I.cancel();
I.checks["P|REV-0001"] = { at: Date.now(), body: { status: "CHECKED", file_sha256: "s1", authorization: { status: "AUTHORIZED", by: "Test Person", scopes: ALL, history: [] }, result: { totals: { elements: 1 }, issues: [], classes: [], storeys: 1 } } };
check("the same name and size as a stored file is noticed without reading", I.take(file("small_frame_baseline.ifc", 6259), "revised") === true && reads.length === 0);
card = I.card("P");
check("it says the stored file is authorized and offers to keep it", card.includes("This file looks already stored") && card.includes("authorized by Test Person") && card.includes('data-intake-cancel="same"'));
fire("click", { closest: (sel) => sel === "[data-intake-cancel]" ? { getAttribute: () => "same" } : null });
check("keeping the stored file reads and sends nothing", I.pending() === null && reads.length === 0);
fire("input", { id: "auth-name", value: "Test Person" });
check("the typed name is kept for the next file", win.sessionStorage.getItem("pmi-typed-name") === "Test Person");

/* ---------- W03: quantities ---------- */
revs = [rev("baseline", 1, "b.ifc", 10), rev("revised", 2, "r.ifc", 10)];
const result = { totals: { elements: 6, concrete: 6, ready: 3, concrete_m3: 4.27755, schedulable_m3: 4.27755, known: 3, known_m3: 4.27755, not_ready: 3 }, storeys: 1, classes: [],
  issues: [{ code: "NO_VOLUME", count: 3, kinds: ["IfcBeam", "IfcColumn"], examples: [{ global_id: "x", name: "C2", materials: ["Concrete C30/37"], grade: "C30/37", volume_m3: null }] }] };
for (const i of [1, 2]) I.checks["P|REV-000" + i] = { at: Date.now(), body: { status: "CHECKED", file_sha256: "s" + i, authorization: { status: "AUTHORIZED", by: "Test Person", recorded_utc: "2026-12-15T10:00:00Z", scopes: ALL, history: [] }, result } };
const q = I.fileSteps("P", "baseline").find(s => s.label === "Quantities");
check("known volume and schedulable volume are said apart", q.state === "warn" && /Volume read from the file: 4\.28 m³ on 3 of 6 concrete elements/.test(q.text) && /Can be scheduled: 3 of 6 elements, 4\.28 m³/.test(q.text) && /not counted as zero/.test(q.text));
check("missing volume: what to do, and that nothing is estimated", q.html.includes("no authored volume") && q.html.includes("Export base quantities") && q.html.includes("not estimated"));

/* ---------- W03: the blocking condition instead of "Try again" ---------- */
cmp = { project: "P", http: 201, pair: ["REV-0001", "REV-0002"], body: { assessment_id: "CMP-1", result: { counts: { added: 1, modified: 1, removed: 1, unchanged: 4 } } } };
gen = { project: "P", assessment: "CMP-1", body: { ready: false, gates: [{ id: "SCHEDULABLE_ELEMENTS", ok: false, reason_code: "NO_SCHEDULABLE_ELEMENTS", detail: { baseline: { ready: 0, no_volume: 3, no_grade: 0, no_rate: 3, kind_not_supported: 0 }, revised: { ready: 2, no_volume: 1, no_grade: 0, no_rate: 0, kind_not_supported: 0 } } }] } };
let p = I.pairSteps("P")[2];
check("no schedulable element: the model and the reasons are named, no Try again", p.state === "fail" && /The baseline has no element that can be scheduled: 3 without a volume, 3 with a class that has no declared rate\./.test(p.text) && !/revision has no element/.test(p.text) && !p.html.includes("Try again") && /add it as a new file/.test(p.text));
gen = { project: "P", assessment: "CMP-1", body: { ready: true, gates: [], run: { state: "FAILED", reason_code: "STEP_FAILED", steps: [{ id: "IFC_QUANTITIES", state: "DONE" }, { id: "ACTIVITIES", state: "FAILED" }] } } };
p = I.pairSteps("P")[2];
check("a stopped step is named with the elements that cannot be scheduled", p.state === "fail" && p.text.includes("“Map elements to activities” stopped") && p.text.includes("3 elements cannot be scheduled") && !p.html.includes("Try again") && p.html.includes("Run again"));

/* ---------- W03: volume tiles never show an unknown as zero ---------- */
const ins = fs.readFileSync(path.join(__dirname, "../js/insight.js"), "utf8"), pages = fs.readFileSync(path.join(__dirname, "../js/pages.js"), "utf8");
check("the change tile is called a change and names the known volumes", ins.includes('"Change in structural volume"') && !/tile\([^)]*"Structural volume"/.test(ins) && ins.includes("Known volume "));
check("the construction tile says known volume and what is not included", pages.includes('"Known structural volume"') && pages.includes("Not counted: no volume") && pages.includes("(not used)"));
check("changed elements without volume: time, cost and volume change say Incomplete, not No change", ins.includes('if (k.changed) {') && ins.includes('"Finish of the structural works", "Incomplete"') && ins.includes('"Change in structural volume", "Incomplete"') && /u\.category === "added" \|\| u\.category === "modified" \|\| u\.category === "removed"/.test(ins));
check("the decision page and the steps say the strategies cover counted elements only", pages.includes("The strategies below act only on the elements with a known volume.") && pages.includes('"Incomplete: "') && pages.includes("so the risk of the revision is not known"));
/* ---------- W05: where each volume comes from ---------- */
const intakeSrc = fs.readFileSync(path.join(__dirname, "../js/intake.js"), "utf8");
check("the model check says how much volume is authored and how much is measured from the geometry", intakeSrc.includes("m³ authored in the file, ") && intakeSrc.includes("m³ measured from the geometry of ") && intakeSrc.includes("NO_VOLUME_RESOLVED") && intakeSrc.includes("Nothing is estimated."));
check("the quantity table lists measured elements with their method, and unresolved ones with the reason", pages.includes("<h3>Measured from the geometry</h3>") && pages.includes("(measured)") && pages.includes("u.reason_text") && pages.includes("one extruded solid"));
check("the volume tile names the measured elements", ins.includes("measured from the geometry for ") && !ins.includes("(authored NetVolume)."));
check("the cost tile names its basis: booked cost, with the direct cost beside it", ins.includes("Booked cost: material plus crew and pump time as scheduled.") && ins.includes("Direct cost at the declared price per m³: "));
console.log("test_rc14_walkthrough: " + n + " checks passed");
