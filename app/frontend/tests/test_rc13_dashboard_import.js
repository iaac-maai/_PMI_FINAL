"use strict";
// RC13: the decision page only subtracts and names stored figures; the import page never shows a received file as an imported one. Synthetic data only.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
let n = 0; const check = (name, ok) => { if (!ok) throw Error("FAILED " + name); n++; };
const load = (win, f) => vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", f), "utf8"), win);
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const win = { console, setInterval() {}, setTimeout() {}, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null } };
win.window = win;
let fresh = null, cmp = null, ops = null, gen = null, mesh = {}, conc = null, revs = [];
win.PMIAdapters = { ifcLive: () => true, validIfcProjectId: x => /^\w+$/.test(x), compareLast: () => cmp, opsState: () => ops, generationLast: () => gen, concreteLast: () => conc, ifcHistoryLast: () => fresh, evidenceState: () => "IDLE",
  revisionMeshLast: (p, r) => mesh[r] || null, scheduleBasis: () => "concrete", activeProject: () => ({ id: "P" }) };
win.PMIRender = { esc, projectIdentifier: () => "P", baselineWarning: () => "", storedLatest: role => revs.find(r => r.role === role) || null, money: v => "EUR " + v, duration: m => m + " min", model: () => 'TOP<div class="upload-grid">CARDS</div>' };
vm.createContext(win); load(win, "insight.js"); load(win, "intake.js");
const R = win.PMIRender, I = R.intake, K = R.insight;

/* ---------- decision page ---------- */
const seg = (a, b) => [{ start: "2027-03-0" + a + "T08:00:00Z", finish: "2027-03-0" + b + "T16:00:00Z" }];
const act = (id, label, a, b, o) => Object.assign({ activity_id: id, label, element_ids: ["G" + id, "H" + id], start: "2027-03-0" + a + "T08:00:00Z", finish: "2027-03-0" + b + "T16:00:00Z", segments: seg(a, b), shift_minutes: 0, exceeds: [], requirements: [], responsible: [], critical: false, change: "UNCHANGED" }, o);
const prog = (key, acts, eur, end) => ({ key, start: "2027-03-01T08:00:00Z", completion: end, activities: acts, checks: [], cost: { status: "COMPUTED", eur: eur - 100 }, booked_cost: { status: "COMPUTED", eur } });
const L = "Concrete placement column L01 C30/37 (concrete-only package)", S = "Concrete placement slab L01 C30/37 (concrete-only package)";
const body = { declared: { stages: [] }, mitigation: null, programmes: [
  prog("baseline", [act("C1", L, 1, 1), act("S1", S, 2, 2), act("X1", L, 3, 3)], 1000, "2027-03-03T16:00:00Z"),
  prog("revised", [act("C1", L, 1, 1, { requirements: [{ open: true }] }), act("S1", S, 2, 2), act("X1", L, 4, 4, { shift_minutes: 1440 }), act("N1", S, 5, 5, { change: "ADDED" })], 1500.5, "2027-03-05T16:00:00Z")] };
const m = K.analyse(body, [{ global_id: "GC1", category: "modified" }, { global_id: "GS1", category: "unchanged" }]), by = id => m.activities.find(a => a.id === id);
check("delay and cost are differences of stored figures, one basis", m.delay_minutes === 2880 && m.cost.difference === 500.5 && m.cost.after === 1500.5);
check("open information alone is not a schedule impact", by("C1").state === "information" && by("C1").why.every(w => w.kind === "information"));
check("unchanged work stays clear", by("S1").state === "clear" && !by("S1").affected);
check("later and new work is a schedule impact", by("X1").state === "impact" && by("N1").state === "impact" && by("N1").added);
check("no cost difference without both booked costs", (() => { const b = JSON.parse(JSON.stringify(body)); b.programmes[1].booked_cost = { status: "NOT_ASSESSED" }; return K.analyse(b, []).cost === null; })());
check("no options are invented", m.options.length === 0);

/* ---------- checks before sending ---------- */
const head = s => "ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('" + s + "'));";
check("IFC4 and IFC2X3 may be sent", I.refuse("a.ifc", 10, head("IFC4")) === null && I.refuse("A.IFC", 10, head("IFC2X3")) === null);
for (const [f, w] of [["a.rvt", "Revit"], ["a.3dm", "Rhino"], ["a.ifczip", "zipped"], ["a.dwg", "not supported"], ["noname", "not supported"]]) check(f + " is refused with steps", I.refuse(f, 10, "")[0].includes(w) && I.refuse(f, 10, "")[1].length > 0);
check("empty, too large and other schema are refused", I.refuse("a.ifc", 0, "") && I.refuse("a.ifc", 13 * 1048576, head("IFC4")) && I.refuse("a.ifc", 10, head("IFC4X3_ADD2"))[0].includes("IFC4X3_ADD2"));

/* ---------- stages ---------- */
const states = l => l.map(s => s.label + ":" + s.state).join("|"), rev = (role, i) => ({ role, seq: i, revision_id: "REV-000" + i, original_filename: "<b>" + i + ".ifc", size_bytes: 2048, ifc_schema: "IFC4", file_sha256: "s" + i });
const ALL = ["geometry", "comparison", "quantities", "schedules", "cost_time"];
const auth = (scopes, o) => Object.assign({ status: "AUTHORIZED", by: "Test <b>Person", recorded_utc: "2026-12-14T10:00:00Z", scopes, history: [{ event: "AUTHORIZED", by: "Test <b>Person", recorded_utc: "2026-12-14T10:00:00Z", scopes }] }, o);
const put = (i, o) => { I.checks["P|REV-000" + i] = { at: 0, body: Object.assign({ file_sha256: "s" + i, authorization: auth(ALL) }, o) }; };
const result = (ready, concrete, issues) => ({ totals: { elements: 10, concrete, ready, not_ready: concrete - ready, concrete_m3: 5 }, storeys: 1, classes: [{ ifc_class: "IfcWallStandardCase", elements: 10, ready, concrete_m3: 5 }], issues });
check("no file, no steps", I.fileSteps("P", "baseline").length === 0 && I.pairSteps("P").length === 0);
revs = [rev("baseline", 1), rev("revised", 2)];
check("a received file is only received", states(I.fileSteps("P", "baseline")) === "File received:done|Conversion to IFC:done|IFC check:now|Import:todo|Quantities:todo");
const none = { status: "WAITING", by: null, scopes: [], history: [] };
put(1, { status: "WAITING_FOR_AUTHORIZATION", authorization: none });
check("authorization is asked from a person, nothing read before", states(I.fileSteps("P", "baseline")).includes("Authorization:wait|IFC check:todo|Import:todo|Quantities:todo"));
let card = I.card("P");
check("one card, five purposes, the confirmation is not ticked", card.includes("Project file authorization") && (card.match(/name="scope"/g) || []).length === 5 && /id="auth-sure"(?![^>]*checked)/.test(card) && card.includes("I confirm that I am authorized to provide this file") && card.includes("Authorize and continue") && !/type="password"|PIN/.test(card));
check("the file is named by its escaped name and its SHA-256", card.includes("&lt;b>1.ifc") && !card.includes("<b>1.ifc") && card.includes("<code>s1</code>"));
put(1, { status: "WAITING_FOR_AUTHORIZATION", authorization: auth([], { status: "REVOKED", by: "Chloe Hraibeh", history: [{ event: "AUTHORIZED", by: "A B", recorded_utc: "2026-12-14T10:00:00Z", scopes: ALL }, { event: "REVOKED", by: "Chloe Hraibeh", recorded_utc: "2026-12-14T11:00:00Z", reason: "Wrong file" }] }) });
const gone = I.fileSteps("P", "baseline").find(s => s.label === "Authorization");
check("a revoked file waits again, both events stay in the record", gone.state === "wait" && gone.text.includes("Revoked by Chloe Hraibeh") && gone.html.includes("Authorized by A B") && gone.html.includes("Wrong file") && I.card("P").includes("Revoked by Chloe Hraibeh"));
put(1, { status: "WAITING_FOR_AUTHORIZATION", authorization: { status: "RECORD_UNREADABLE", scopes: [], history: [] } });
check("an unreadable record opens nothing and offers no card", states(I.fileSteps("P", "baseline")).includes("Authorization:fail|IFC check:todo") && !I.card("P"));
put(1, { status: "CHECKED", authorization: auth(["geometry", "comparison"]), result: { totals: { elements: 1, concrete: 1, ready: 1, not_ready: 0, concrete_m3: 5 }, storeys: 1, classes: [], issues: [] } });
check("quantities without their purpose are not shown", I.fileSteps("P", "baseline").some(s => s.label === "Quantities" && s.state === "wait" && !/5/.test(s.text)));
put(1, { status: "NOT_SUPPORTED", reason_code: "SCHEMA_UNSUPPORTED" });
check("unsupported file stops with advice", /IFC check:fail\|Import:todo/.test(states(I.fileSteps("P", "baseline"))));
put(1, { status: "CHECKED", result: result(4, 4, []) }); put(2, { status: "CHECKED", result: result(3, 5, [{ code: "NO_VOLUME", count: 2, kinds: ["IfcWall"], examples: [{ name: "<i>W", materials: [] }] }]) });
mesh = { "REV-0001": { http: 200, body: { status: "ok", elements: 10, geometry_failures: 0 } }, "REV-0002": { http: 200, body: { status: "ok", elements: 9, geometry_failures: 1 } } };
check("complete file", /Import:done\|Quantities:done$/.test(states(I.fileSteps("P", "baseline"))));
const r2 = I.fileSteps("P", "revised");
check("missing volumes and failed geometry are named, never counted as zero", /Import:warn\|Quantities:warn$/.test(states(r2)) && r2[r2.length - 1].html.includes("not counted as zero") && r2[r2.length - 1].html.includes("<td>wall</td>") && !r2[r2.length - 1].html.includes("<i>W"));
check("comparison comes before any programme step", states(I.pairSteps("P")) === "Compare the models:now|Map elements to activities:todo|Create the programme:todo|Show in the Gantt:todo");
cmp = { project: "P", http: 201, pair: ["REV-0001", "REV-0002"], body: { assessment_id: "CMP-1", result: { counts: { added: 1, unchanged: 9 } } } };
gen = { project: "P", assessment: "CMP-1", body: { ready: false, gates: [{ id: "AUTHORIZATION", ok: false, reason_code: "IFC_OWNER_PERMISSION_MISSING" }] } };
check("compared is not scheduled; programme permission is the owner's", states(I.pairSteps("P")).includes("Compare the models:done") && states(I.pairSteps("P")).includes("Create the programme:wait") && !I.pairSteps("P")[2].html.includes("<form"));
gen.body = { ready: true, gates: [] }; check("ready after an authorization: the run starts under that name, no second question", I.pairSteps("P")[2].state === "now" && !I.pairSteps("P")[2].html);
const seen = I.checks["P|REV-0002"].body.authorization; seen.status = "LISTED"; seen.by = null;
check("an earlier owner record names nobody: a person starts the run", I.pairSteps("P")[2].html.includes('id="prepare-programme"') && I.pairSteps("P")[2].html.includes('id="intake-who"')); seen.status = "AUTHORIZED"; seen.by = "Test Person";
gen.body.run = { state: "FAILED", reason_code: "SCHEDULE_NOT_PROVEN" }; check("a failed run is a problem and can be repeated", I.pairSteps("P")[2].state === "fail" && I.pairSteps("P")[2].html.includes("<form") && I.pairSteps("P")[3].state === "todo");
conc = { http: 200, assessment: "CMP-1", body: { activities: [1, 2], not_scheduled: { revised: { elements: 2 } } } };
ops = { project: "P", assessment: "CMP-1", body: { status: "OK", programmes: [{ key: "revised", completion: "2027-03-05T16:00:00Z" }] } };
check("only a stored programme reaches the Gantt; unmapped elements are said", states(I.pairSteps("P")) === "Compare the models:done|Map elements to activities:warn|Create the programme:done|Show in the Gantt:done" && I.pairSteps("P")[1].text.includes("2 structural elements of the revision are left out"));
cmp = Object.assign({}, cmp, { pair: ["REV-0001", "REV-0009"] }); check("a comparison of other files is not used", I.pairSteps("P")[0].state === "now");
const page = R.model(); check("panel comes before the cards, file names escaped", page.indexOf('id="intake"') > 0 && page.indexOf('id="intake"') < page.indexOf("CARDS") && page.includes("&lt;b>1.ifc") && !page.includes("<b>1.ifc"));
check("no Speckle connection is claimed", page.includes("Speckle") && fs.readFileSync(path.join(__dirname, "../js/intake.js"), "utf8").includes("This application has no Speckle connection"));
console.log(n + " passed, 0 failed");
