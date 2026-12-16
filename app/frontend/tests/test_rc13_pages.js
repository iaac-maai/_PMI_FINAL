"use strict";
// RC13 refinement: red only for work that moves the finish or misses a deadline, an honest recommendation, the page layouts, the team page and the logo. Service samples with test names only.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), crypto = require("node:crypto");
let n = 0; const check = (name, ok) => { if (!ok) throw Error("FAILED " + name); n++; };
const at = (...p) => path.join(__dirname, "..", ...p), sha = f => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const sample = name => JSON.parse(fs.readFileSync(path.join(__dirname, "../../contract", "ops_" + name + "_TESTONLY.json"), "utf8"));
const replies = {};
const win = { console, setTimeout, setInterval() {}, localStorage: { getItem: () => null, setItem() {} }, location: { hash: "", protocol: "http:" }, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ querySelectorAll: () => [] }) }, fetch: async u => { const k = Object.keys(replies).find(x => u.endsWith(x)); return { status: k ? 200 : 404, json: async () => k ? structuredClone(replies[k]) : {} }; } };
win.window = win; const ctx = vm.createContext(win);
for (const f of ["validate", "adapters", "render", "operations", "sequence", "intake", "insight", "pages", "about"]) vm.runInContext(fs.readFileSync(at("js", f + ".js"), "utf8"), ctx);
const A = win.PMIAdapters, R = win.PMIRender, I = R.insight;

/* ---------- impact rule ---------- */
const T = (d, h) => `2027-03-${String(d).padStart(2, "0")}T${h}:00:00Z`;
const act = (id, d, o) => Object.assign({ activity_id: id, label: "Concrete placement slab L0" + d + " C30/37 (concrete-only package)", element_ids: ["G" + id], start: T(d, "08"), finish: T(d, "16"), segments: [{ start: T(d, "08"), finish: T(d, "16") }], shift_minutes: 0, exceeds: [], requirements: [], responsible: [], critical: false, change: "UNCHANGED" }, o);
const prog = (key, acts, end) => ({ key, start: T(1, "08"), completion: end, activities: acts, checks: [{ id: "D1", label: "Structure deadline", status: "WITHIN" }], cost: { status: "COMPUTED", eur: 1 }, booked_cost: { status: "COMPUTED", eur: 1 } });
const longer = [{ start: T(1, "08"), finish: T(1, "18") }];
const judge = (o, end) => I.analyse({ declared: { stages: [] }, mitigation: null, programmes: [prog("baseline", [act("A", 1), act("B", 2)], T(2, "16")), prog("revised", [act("A", 1, o), act("B", 2)], end || T(2, "16"))] }, [{ global_id: "GA", category: "modified" }]).activities[0];
let a = judge({ segments: longer, finish: T(1, "18") });
check("longer work that does not move the finish is not red, but the change is stated", a.state === "clear" && a.affected && a.why[0].kind === "change" && a.why[0].text.includes("longer than in the baseline"));
a = judge({ segments: longer, finish: T(1, "18"), requirements: [{ open: true }] });
check("with open information it is amber", a.state === "information");
a = judge({ segments: longer, finish: T(1, "18"), critical: true }, T(3, "16"));
check("longer work on the critical path of a later programme is red", a.state === "impact" && a.why[0].kind === "schedule");
check("a later finish is red", judge({ shift_minutes: 60 }).state === "impact");
check("a missed deadline is red", judge({ exceeds: ["D1"] }).why.some(w => w.kind === "deadline" && w.text.includes("Structure deadline")) && judge({ exceeds: ["D1"] }).state === "impact");
check("a changed element alone is no impact", judge({}).state === "clear" && judge({}).changed.length === 1);

/* ---------- recommendation ---------- */
const goal = (objective, programme_keys, status) => ({ objective, programme_keys, status: status || "ASSESSED" }), m = { options: [{ key: "o1", id: "PMI-REC-1" }, { key: "o2", id: "PMI-REC-2" }, { key: "o3", id: "PMI-REC-3" }] };
const rec = list => I.recommend({ mitigation: { objectives: list } }, m);
let r = rec([goal("economic", ["o1"]), goal("time", ["o3"]), goal("balanced", ["o2"])]);
check("the balanced comparison decides, the other results stay visible", r.option.id === "PMI-REC-2" && r.basis === "balanced" && r.goals.o1[0] === "economic" && r.goals.o3[0] === "time");
r = rec([goal("time", ["o3", "o1"]), goal("balanced", [], "NOT_ASSESSED")]);
check("without a balanced result the fastest counts, ties are kept", r.basis === "time" && r.tied.length === 2);
check("nothing assessed, nothing recommended", rec([goal("time", ["o1"], "NOT_ASSESSED")]).option === null && I.recommend({ mitigation: null }, { options: [] }).option === null);

/* ---------- pages ---------- */
const P = "MULTISTOREY-IFC4-LIVE", text = h => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
// Text a person sees without opening a closed section.
function open(html) { let h = html, was; do { was = h; h = h.replace(/<details(?![^>]* open)[^>]*>(?:(?!<details)[^])*?<\/details>/g, ""); } while (h !== was); return text(h); }
R.projectIdentifier = () => P; A.activeProject = () => ({ id: P, source: "backend", identity: { name: "Test" }, files: [], requirements: [], decisions: [] });
A.mode = () => "live"; A.evidenceState = () => "IDLE"; A.compareLast = () => null;
for (const k of ["overview", "construction", "decision", "pm"]) check(k + " without a comparison names the next step and shows no figure", R[k]().includes('href="#model"') && !/EUR|PMI-REC/.test(R[k]()));
(async () => {
const HAVE_OPS = fs.existsSync(path.join(__dirname, "../../contract", "ops_V1V2_TESTONLY.json")); // not published in the public edition
if (!HAVE_OPS) console.log("SKIPPED operations-sample page checks (samples not published)");
for (const name of HAVE_OPS ? ["V1V2", "V1V3", "V1V2_filled", "V1V3_filled"] : []) {
  const b = JSON.parse(JSON.stringify(sample(name)).replace(/QD-REC-/g, "PMI-REC-")), id = b.binding.assessment_id; // the service sends the public names
  A.compareLast = () => ({ project: P, http: 201, pair: ["REV-0001", "REV-0002"], body: { assessment_id: id, current: { state: "CURRENT" }, result: { rows: [], counts: { added: 1, modified: 2, unchanged: 3 } } } });
  replies["/operations"] = b; replies["/concrete-scheduling"] = { status: "RESULT", response_sha256: b.binding.response_sha256, result: { display_state: "CURRENT", selection: b.decision.selected ? { selected_strategy: b.decision.selected } : null } };
  await A.concreteRead(P, id); await new Promise(r => setTimeout(r, 5));
  const pages = Object.fromEntries(["overview", "construction", "decision", "pm"].map(k => [k, R[k]()])), seen = Object.fromEntries(Object.keys(pages).map(k => [k, open(pages[k])])), d = pages.decision;
  const got = I.recommend(b, I.analyse(b, []));
  check(name + " one page title each", Object.values(pages).every(h => (h.match(/<h1/g) || []).length === 1));
  check(name + " the recommended strategy stands above the comparison, the programme and the totals", d.indexOf('id="dc-best"') > 0 && d.indexOf('id="dc-best"') < d.indexOf('id="dc-compare"') && d.indexOf('id="dc-compare"') < d.indexOf("Time and cost</h2>") && d.includes(got.option.id + ":"));
  check(name + " one card for each computed strategy", (d.match(/data-strategy-card=/g) || []).length === b.mitigation.options.length);
  check(name + " ties are named", got.tied.length < 2 || got.tied.slice(1).every(o => seen.decision.includes(o.id)) && seen.decision.includes("equally good"));
  check(name + " four figures at the top", (d.slice(0, d.indexOf('id="dc-best"')).match(/pi-tile /g) || []).length === 4);
  check(name + " the basis is in the records of every page", Object.values(pages).every(h => /data-pg-records/.test(h) && h.includes("hypothetical, not BEDEC prices")));
  check(name + " the limits stay next to the recommendation", seen.decision.includes("Remaining constraints") && seen.decision.includes("mobilization cost is not included"));
  for (const k of Object.keys(seen)) check(name + " " + k + " free of old names and repeated labels", !/QD-REC|Concrete|Generate programme|Demo only|Illustrative|Research estimate|HYPOTHETICAL|NOT APPROVED|NOT ASSESSED|AUTHORIZE_IFC/.test(seen[k]));
}

/* ---------- About PMI and logo ---------- */
const about = R.about();
// Public edition: team portraits are not published; each card shows the person's initials.
check("three people, no portrait files referenced, one card each", (about.match(/class="tm-card"/g) || []).length === 3 && !/assets\/team|Portrait of/.test(about));
check("each name has its initials", [["Nandini Rathod", "NR"], ["Chloe Hraibeh", "CH"], ["Ahmed Belahcen", "AB"]].every(([p, i]) => about.includes(p) && about.includes('aria-label="' + p + '">' + i + "</div>")));
check("limits are stated", about.includes("not BEDEC prices") && about.includes("not used for the open project") && about.includes("Names are typed, not verified"));
const index = fs.readFileSync(at("index.html"), "utf8");
check("every local file of the page exists", Array.from(index.matchAll(/(?:src|href)="((?:js|css|assets|vendor)\/[^"?]+)/g)).every(x => fs.existsSync(at(x[1]))));
check("one logo file everywhere", (index.match(/assets\/pmi-logo\.svg/g) || []).length >= 2 && fs.readFileSync(at("js/observatory_host.js"), "utf8").includes("pmi-logo.svg"));
const all = fs.readdirSync(at("js")).filter(f => f.endsWith(".js")).map(f => fs.readFileSync(at("js", f), "utf8")).join("\n") + index;
check("no second way to create a programme and no old names in the interface code", !/id="generate-programme"|Concrete programme generation|AUTHORIZE_IFC/.test(all) && !/QD-REC-\d/.test(all));
console.log(n + " passed, 0 failed");
})().catch(e => { console.error(e); process.exitCode = 1; });
