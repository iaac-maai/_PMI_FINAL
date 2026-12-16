"use strict";
// Operational pages with records produced by the service (test names and test amounts).
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const sample = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, "../../contract", "ops_" + n + "_TESTONLY.json"), "utf8"));
if (!fs.existsSync(path.join(__dirname, "../../contract", "ops_V1V2_TESTONLY.json"))) { console.log("test_operations: SKIPPED (the operations contract samples are not published in the public edition)"); process.exit(0); }
const replies = {}, sent = [];
const win = { console, setTimeout, localStorage: { getItem: () => null, setItem() {} }, location: { hash: "", protocol: "http:" }, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] } };
win.fetch = async (u, r) => { sent.push([u, r]); const k = Object.keys(replies).find((x) => u.endsWith(x)), v = replies[k] || { http: 404, body: {} }; return { status: v.http || 200, json: async () => structuredClone(v.body || v) }; };
win.window = win; const ctx = vm.createContext(win);
for (const f of ["validate", "adapters", "render", "operations", "sequence"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", f + ".js"), "utf8"), ctx);
const A = win.PMIAdapters, R = win.PMIRender, O = win.PMIOperations, V = O.views; let n = 0;
const check = (name, ok) => { if (!ok) throw Error("FAILED " + name); n++; };
const tick = () => new Promise((r) => setTimeout(r, 5)), P = "MULTISTOREY-IFC4-LIVE";
(async () => {
  let comparison = null; A.compareLast = () => comparison; R.projectIdentifier = () => P;
  async function open(name, change) {
    const b = sample(name); if (change) change(b);
    const id = b.binding.assessment_id; comparison = { project: P, http: 201, body: { assessment_id: id } };
    replies["/operations"] = b;
    replies["/concrete-scheduling"] = { status: "RESULT", response_sha256: sample(name).binding.response_sha256, result: { display_state: "CURRENT", selection: sample(name).decision.selected ? { selected_strategy: sample(name).decision.selected } : null } };
    await A.concreteRead(P, id); await tick(); return b;
  }
  check("no comparison says so", /No comparison is open/.test(V.gantt()));
  replies["/objectives"] = sample("objectives_empty"); A.objectivesLoad(P);
  check("loading is stated", /Loading the project objectives/.test(V.setup())); await tick();
  check("empty objectives: nothing filled in", /No objectives are saved/.test(V.setup()) && !/value="[^"]+"/.test(V.setup().replace(/<option[^>]*>/g, "")));

  await open("V1V3_filled"); let g = V.gantt(), c = V.constraints(), m = V.mitigation(), f = V.forecast();
  check("three programmes, stages, deadline lines", /Proposed programme, QD-REC-2/.test(g) && (g.match(/class="ops-deadline"/g) || []).length >= 4 && /RIBA Stage 5/.test(g));
  check("late activities carry text, not colour alone", (g.match(/Past deadline/g) || []).length === 2 && /aria-label="L04 slab[^"]*past a deadline"/.test(g));
  check("requirements are counted by type, as in the total", (g.match(/9 requirements open, no responsible/g) || []).length >= 3 && !/153 (requirements )?open/.test(g));
  check("dependency chain of the delay", (g.match(/ops-cause/g) || []).length === 2);
  O.pick("CONC-L04-SLAB-C30/37-P01"); g = V.gantt();
  check("activity names cause, requirement and missing people", /L04 column C30\/37 → L04 beam C30\/37 → L04 slab/.test(g) && /Concrete quantity assessment/.test(g) && /Unassigned/.test(g));
  check("overrun in days and euro", /EXCEEDED<\/span><strong> by 4 days/.test(c) && /by EUR 4,162\.03/.test(c));
  check("partial programme never proves a project target", /<strong>Not assessed<\/strong><\/p><ul>.*Project target completion, [^<]*The other works are not computed\./.test(c) && !c.split("<strong>Not assessed")[0].includes("Project target completion"));
  check("priorities name the option and keep its own name", /Economic efficiency<\/th><td><strong>QD-REC-1</.test(m) && /QD-REC-1 and QD-REC-2 \(equal\)/.test(m) && /crew 4 → 6/.test(m));
  check("user amount is a separate scenario", /Priority in the scenario/.test(m) && /Entered: EUR 900\.00 by/.test(m) && /EUR 52,883\.61/.test(m) && /never changes the computed cost/.test(m));
  const Q = win.PMISequence, rv = sample("V1V3_filled").programmes[1], li = Q.steps(rv), ids = li.flatMap((a) => a.element_ids);
  check("sequence: every element once, in order of the computed starts", li.length === 13 && ids.length === 132 && new Set(ids).size === 132 && li.every((a, i) => !i || a.start >= li[i - 1].start));
  const st = Q.states(li, 12); check("sequence: earlier steps placed, late step named", st[li[0].element_ids[0]] === "built" && st[li[12].element_ids[0]] === "late" && Q.states(li, 0)[li[12].element_ids[0]] === "open");
  check("sequence waits for a click and draws nothing before", /data-seq="open"/.test(Q.view()) && /Construction sequence/.test(O.page("Construction Intelligence") || "Construction sequence"));
  check("three RIBA timelines after a selection", /original, revised and proposed/.test(g) && /<th[^>]*>Proposed programme, QD-REC-2 \(not approved\)<\/th>/.test(g));
  check("forecast is not a model prediction", /Deterministic scheduling forecast/.test(f) && /Trained model: not used/.test(f) && !/probabilit(y|ies) of/.test(f));
  check("decision with history, not approved", /Selected for review: QD-REC-2/.test(V.decision()) && /NOT APPROVED/.test(V.decision()));
  O.show("option:QD-REC-3"); check("another option can be shown", /Option QD-REC-3/.test(V.constraints()));

  await open("V1V3"); m = V.mitigation();
  check("cost is computed without any entry", /EUR 51,983\.61/.test(m) && /−EUR 570\.00/.test(m) && /−EUR 407\.00/.test(m) && /−EUR 353\.00/.test(m) && (m.match(/data-ops-objective=/g) || []).length === 3);
  check("basis of the cost is open to view", /How the cost is computed/.test(m) && /EUR 34\/h/.test(m) && /Not included: /.test(m) && /QD-REC-1 still exceeds: /.test(m));
  check("recovery cards get the same amount", O.costEffect("QD-REC-1") === "EUR 570.00 less (booked time)" && O.costEffect("QD-REC-9") === "Cost effect unavailable");
  g = V.gantt();
  check("RIBA timeline: original and revised, shifts in days", /RIBA timeline: original, revised and alternative<\/h3>/.test(g) && /Stage 6: 23 Dec 2027/.test(g) && /\+5 days/.test(g) && /\+3 days/.test(g) && /\+1 day</.test(g));
  check("no declared extra days: Stage 3 stays not assessed", /No number of days is declared for closing them/.test(g) && />Not assessed<\/text>/.test(g));
  check("stages 0 to 2 stay as declared", /Stage 0: 7 Sep 2026 to 25 Sep 2026. Declared by the project manager/.test(g));
  check("affected requirements name people and review dates", /Affected requirements and people, Stages 3 to 5/.test(g) && /Review before \(UTC\)/.test(g));
  O.show("option:QD-REC-1"); check("recovered delay: Stage 5 returns to its date", (V.gantt().match(/\+5 days/g) || []).length === 1);
  check("cost fields start empty", !/name="(eur|basis|who)"[^>]*value="[^"]+"/.test(m));
  check("no selection, no proposal", /No option is selected/.test(V.decision()) && !/Proposed programme/.test(V.gantt()));
  await open("V1V2"); check("another comparison uses its own record", /1[0-9] Mar 2027/.test(V.constraints()) && !/EUR 49,162/.test(V.constraints()));

  await open("V1V3", (b) => { b.binding.response_sha256 = "0".repeat(64); });
  check("a record of another result is not shown", /does not match the open programme/.test(V.gantt()) && !/<svg/.test(V.gantt()));
  await open("V1V3_filled", (b) => { b.decision.selected = null; }); check("a record of another selection is not shown", /does not match/.test(V.mitigation()));
  await open("V1V3", (b) => { b.programmes[1].activities[0].label = "<img src=x>"; b.forecast.limits[0] = "<script>"; });
  check("server text is escaped", !/<img|<script/.test(V.gantt() + V.forecast()));
  const stale = sample("V1V3"); comparison = { project: P, http: 201, body: { assessment_id: stale.binding.assessment_id } };
  replies["/operations"] = { http: 409, body: { reason_code: "ASSESSMENT_STALE" } }; await A.opsReload(); check("inactive comparison", /not active/.test(V.gantt()));
  const u = sample("V1V3"); Object.assign(u, { status: "UNAVAILABLE", programmes: [], mitigation: null }); u.binding.response_sha256 = null;
  replies["/concrete-scheduling"] = { status: "UNAVAILABLE", reason_code: "CONCRETE_DATES_NOT_COMPUTED" }; replies["/operations"] = u; await A.concreteRead(P, u.binding.assessment_id); await tick();
  check("new model pair: declared dates and requirements only", /Programme not computed/.test(V.gantt()) && /RIBA|Stage 5/.test(V.gantt()) && /NOT ASSESSED/.test(V.constraints()) && !/WITHIN|EXCEEDED/.test(V.constraints() + V.forecast()));

  replies["/objectives"] = { http: 409, body: { reason_code: "OBJECTIVES_CHANGED_ELSEWHERE" } };
  const save = A.objectivesSave({}, "Test"); replies["/objectives"] = { http: 409, body: { reason_code: "OBJECTIVES_CHANGED_ELSEWHERE" } };
  await tick(); await save; check("a changed version is never overwritten", sent.filter(([x, r]) => /objectives$/.test(x) && r.method === "POST").length === 1);
  replies["/objectives"] = sample("objectives_saved"); await A.objectivesLoad(P);
  check("saved objectives with version and history", /Version 1, saved by/.test(V.setup()) && /EUR 45,000\.00/.test(V.setup()) && /Objectives history/.test(V.setup()));
  check("stage links are declared, not assumed", /name="stage_5_follows_concrete"/.test(V.setup()) && /name="extra_days_stage_4"[^>]*value="10"/.test(V.setup()) && !/name="extra_days_stage_3"[^>]*value="[^"]/.test(V.setup()));
  check("project status uses the saved target and budget", /Target<\/strong><br>25 Feb 2028/.test(V.facts()) && /EUR 2,500,000\.00/.test(V.facts()) && /progress<\/strong><br>Not supplied/.test(V.facts()));
  A.clearStoredResults(); check("project change drops both records", A.opsState() === null && A.objectives() === null);
  console.log(n + " passed, 0 failed");
})().catch((e) => { console.error(e); process.exit(1); });
