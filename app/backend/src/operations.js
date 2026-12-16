"use strict";
// The operational record of one comparison: declared objectives against the stored programmes, with causes, requirements, people and mitigation.
// Everything is read from existing records (R01.1.1 programmes, R1 findings, RACI). No date, cost or duration is computed by a model or filled in here.
// Stage list and date rules follow the recovered C02-R2 project programme (project_memory.py normalise_programme). What cannot be assessed says so.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const raci = require(path.join(__dirname, "raci.js"));
const { timeline } = require(path.join(__dirname, "riba_timeline.js"));
const RIBA = ["Strategic Definition", "Preparation and Briefing", "Concept Design", "Spatial Coordination", "Technical Design", "Manufacturing and Construction", "Handover", "Use"];
const NOTICE = "Objectives declared by the project manager. They are not computed results, contracts or approvals. Names are recorded as typed.";
const FORECAST = { method: "deterministic", label: "Deterministic scheduling forecast", engines: ["CPM (critical path)", "CP-SAT (OR-Tools), FS dependencies, calendar and crews"],
  limits: ["Concrete works only. Formwork, reinforcement, curing and all other works are not included.", "Crews, productivity and rates are hypothetical and NOT APPROVED.", "It is not a prediction by a trained model and states no probability."],
  trained_model: { used: false, reasons: ["No agreed definition links the model inputs to IFC data.", "The building is probably outside the range of the trained model.", "The model runs only with its owner's mechanism, which is not connected."] } };
const no = function (status, code, extra) { return Object.assign({ ok: false, status: status, reason_code: code }, extra); };
const sha = function (t) { return crypto.createHash("sha256").update(t).digest("hex"); };
const uniq = function (l) { return Array.from(new Set(l)); };
const ms = Date.parse, MIN = 60000, DAY = 86400000;
const iso = function (t) { return new Date(t).toISOString(); };

// Append-only, hash-chained log. A changed or missing line refuses the record.
function readLog(file) {
  if (!fs.existsSync(file)) return [];
  let prev = "";
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(function (line) {
    const e = JSON.parse(line), body = Object.assign({}, e);
    delete body.entry_sha256;
    if (e.prev_sha256 !== prev || sha(JSON.stringify(body)) !== e.entry_sha256) throw new Error("HISTORY_INVALID");
    prev = e.entry_sha256;
    return e;
  });
}
function append(file, log, e) {
  e.prev_sha256 = log.length ? log[log.length - 1].entry_sha256 : "";
  e.entry_sha256 = sha(JSON.stringify(e));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(e) + "\n");
}
const objectivesFile = function (dir, id) { return path.join(dir, id, "operations", "objectives.jsonl"); };
const costFile = function (dir, id) { return path.join(dir, id, "operations", "recovery_costs.jsonl"); };
const person = function (v) { return typeof v === "string" && v.length <= 120 && /\p{L}{2}/u.test(v); };
const keys = function (o, list) { return !!o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).length === list.length && list.every(function (k) { return Object.hasOwn(o, k); }); };

function objectives(dir, projectId) {
  let log;
  try { log = readLog(objectivesFile(dir, projectId)); } catch (e) { return no(409, "OBJECTIVES_HISTORY_INVALID"); }
  const last = log[log.length - 1] || null;
  return { ok: true, body: { schema: "pmi-objectives/1", status: "OK", project_id: projectId, version: log.length, current: last ? last.objectives : null, entered_by: last ? last.entered_by : null, recorded_utc: last ? last.recorded_utc : null,
    roles: raci.ROLES, notice: NOTICE, history: log.map(function (e, i) { return { version: i + 1, entered_by: e.entered_by, recorded_utc: e.recorded_utc, objectives: e.objectives }; }).reverse() } };
}
function checkObjectives(o) {
  const bad = function (f) { return { field: f }; }, date = function (v) { return v === "" || (typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(ms(v)) && iso(ms(v)).slice(0, 10) === v); };
  if (!keys(o, ["project_start", "target_completion", "concrete_finish_target", "budget_total_eur", "budget_concrete_eur", "stages", "stakeholders", "stage_5_follows_concrete", "extra_days_stage_3", "extra_days_stage_4"])) return bad("objectives");
  if (![true, false, null].includes(o.stage_5_follows_concrete)) return bad("stage_5_follows_concrete");
  for (const f of ["extra_days_stage_3", "extra_days_stage_4"]) if (o[f] !== null && !(Number.isInteger(o[f]) && o[f] >= 0 && o[f] <= 730)) return bad(f);
  for (const f of ["project_start", "target_completion", "concrete_finish_target"]) if (!date(o[f])) return bad(f);
  if (o.project_start) for (const f of ["target_completion", "concrete_finish_target"]) if (o[f] && o[f] < o.project_start) return bad(f);
  for (const f of ["budget_total_eur", "budget_concrete_eur"]) if (o[f] !== null && !(typeof o[f] === "number" && Number.isFinite(o[f]) && o[f] > 0 && o[f] <= 1e12)) return bad(f);
  if (o.budget_total_eur !== null && o.budget_concrete_eur !== null && o.budget_concrete_eur > o.budget_total_eur) return bad("budget_concrete_eur");
  if (!Array.isArray(o.stages) || o.stages.length !== 8) return bad("stages");
  for (let i = 0; i < 8; i++) { const s = o.stages[i]; if (!keys(s, ["stage", "start", "finish"]) || s.stage !== String(i) || !date(s.start) || !date(s.finish) || (s.start && s.finish && s.finish < s.start)) return bad("stages." + i); }
  if (!Array.isArray(o.stakeholders) || o.stakeholders.length > 40) return bad("stakeholders");
  for (let i = 0; i < o.stakeholders.length; i++) { const s = o.stakeholders[i]; if (!keys(s, ["name", "role"]) || !person(s.name) || !raci.ROLES.includes(s.role)) return bad("stakeholders." + i); }
  return null;
}
function saveObjectives(dir, projectId, body, now) {
  if (!keys(body, ["entered_by", "expected_version", "objectives"])) return no(400, "BODY_FIELDS_INVALID");
  if (!person(body.entered_by)) return no(400, "ENTERED_BY_INVALID");
  const wrong = checkObjectives(body.objectives);
  if (wrong) return no(400, "OBJECTIVES_INVALID", wrong);
  if (!now) return no(503, "CLOCK_UNAVAILABLE");
  const cur = objectives(dir, projectId);
  if (!cur.ok) return cur;
  if (body.expected_version !== cur.body.version) return no(409, "OBJECTIVES_CHANGED_ELSEWHERE");
  if (cur.body.current && JSON.stringify(cur.body.current) === JSON.stringify(body.objectives)) return no(409, "OBJECTIVES_NO_CHANGE");
  append(objectivesFile(dir, projectId), readLog(objectivesFile(dir, projectId)), { recorded_utc: now, entered_by: body.entered_by.trim(), objectives: body.objectives });
  return objectives(dir, projectId);
}

// A deadline is met until the end of that day (UTC).
function dateCheck(id, label, day, at, partial) {
  const c = { id: id, label: label, status: "NOT_ASSESSED", declared: day || null, computed: at || null, over_minutes: null, over_days: null, reason: "" };
  if (!day) { c.reason = "No date is declared."; return c; }
  if (!at) { c.reason = "No computed date."; return c; }
  const over = ms(at) - (ms(day) + DAY);
  if (over > 0) { c.status = "EXCEEDED"; c.over_minutes = Math.ceil(over / MIN); c.over_days = Math.round((ms(at.slice(0, 10)) - ms(day)) / DAY);
    c.reason = partial ? "The concrete works alone finish after this date." : "The concrete works finish after this date."; return c; }
  if (partial) { c.reason = "The concrete works finish by this date. The other works are not computed."; return c; }
  c.status = "WITHIN"; c.reason = "The concrete works finish by this date.";
  return c;
}
function costCheck(id, label, budget, cost, partial) {
  const c = { id: id, label: label, status: "NOT_ASSESSED", declared: budget, computed: cost.eur, over_eur: null, reason: "" };
  if (budget === null || budget === undefined) { c.reason = "No budget is declared."; return c; }
  if (cost.eur === null) { c.reason = cost.reason; return c; }
  const over = Math.round((cost.eur - budget) * 100) / 100;
  if (over > 0) { c.status = "EXCEEDED"; c.over_eur = over; c.reason = partial ? "The concrete cost alone is above this budget." : "The concrete cost is above this budget."; return c; }
  if (partial) { c.reason = "The concrete cost is below this budget. The cost of the other works is not computed."; return c; }
  c.status = "WITHIN"; c.reason = "The concrete cost is within this budget.";
  return c;
}

const work = function (r) { return r.segments.reduce(function (n, s) { const a = s.start || s[0], b = s.finish || s.end || s[1]; return n + (ms(b) - ms(a)) / MIN; }, 0); };
const DEADLINES = ["concrete_finish_target", "stage_5_finish", "target_completion"];

function programme(key, label, rows, base, obj, cost, revisedEnd, names, people, booked) {
  const start = iso(Math.min.apply(null, rows.map(function (r) { return ms(r.start); }))), end = iso(Math.max.apply(null, rows.map(function (r) { return ms(r.finish); })));
  const s5 = obj ? obj.stages[5] : { start: "", finish: "" }, o = obj || { concrete_finish_target: "", target_completion: "", budget_total_eur: null, budget_concrete_eur: null };
  const days = { concrete_finish_target: o.concrete_finish_target, stage_5_finish: s5.finish, target_completion: o.target_completion };
  const early = { id: "stage_5_start", label: "Stage 5 start", status: "NOT_ASSESSED", declared: s5.start || null, computed: start, over_minutes: null, reason: s5.start ? "" : "No date is declared." };
  if (s5.start) { const d = ms(s5.start) - ms(start); early.status = d > 0 ? "EXCEEDED" : "WITHIN"; early.over_minutes = d > 0 ? Math.ceil(d / MIN) : null; early.reason = d > 0 ? "The concrete works start before the declared start of Stage 5." : "The concrete works start within the declared Stage 5."; }
  const checks = [dateCheck("concrete_finish_target", "Concrete structure deadline", o.concrete_finish_target, end, false), early, dateCheck("stage_5_finish", "Stage 5 deadline", s5.finish, end, true),
    dateCheck("target_completion", "Project target completion", o.target_completion, end, true), costCheck("budget_concrete", "Concrete works budget, needed time", o.budget_concrete_eur, cost, false), costCheck("budget_concrete_booked", "Concrete works budget, booked time", o.budget_concrete_eur, booked || { eur: null, reason: "The booked time is not priced." }, false), costCheck("budget_total", "Total project budget", o.budget_total_eur, cost, true)];
  const byId = new Map(rows.map(function (r) { return [r.id, r]; })), was = new Map(base.map(function (r) { return [r.id, r]; }));
  const change = function (r) { const b = was.get(r.id); return !b ? "ADDED" : work(b) !== work(r) ? "MODIFIED" : null; };
  // The chain of latest predecessors that fixes the start of an activity. Only its changed members can have brought the delay.
  const chain = function (r) { const out = [], seen = new Set(); let now = [r]; while (now.length) { const next = []; now.forEach(function (x) { if (seen.has(x.id)) return; seen.add(x.id); out.push(x); const p = x.predecessors.map(function (i) { return byId.get(i); }).filter(Boolean), last = Math.max.apply(null, p.map(function (q) { return ms(q.finish); })); p.filter(function (q) { return ms(q.finish) === last; }).forEach(function (q) { next.push(q); }); }); now = next; } return out; };
  const activities = rows.map(function (r) {
    const exceeds = DEADLINES.filter(function (d) { return days[d] && ms(r.finish) > ms(days[d]) + DAY; }), b = was.get(r.id), who = people.get(r.id) || { requirements: [], responsible: [], accountable: [], open: 0, review_before: null };
    return { activity_id: r.id, label: names[r.id] || r.id, start: r.start, finish: r.finish, segments: r.segments, critical: r.cpm_critical === true, change: change(r), shift_minutes: b ? Math.round((ms(r.finish) - ms(b.finish)) / MIN) : null, predecessors: r.predecessors,
      exceeds: exceeds, exceeds_by_minutes: exceeds.length ? Math.max.apply(null, exceeds.map(function (d) { return Math.ceil((ms(r.finish) - ms(days[d]) - DAY) / MIN); })) : 0,
      cause: exceeds.length ? chain(r).filter(change).sort(function (x, y) { return ms(x.start) - ms(y.start); }).map(function (x) { return x.id; }) : [],
      open_requirements: who.open, review_before: who.review_before, responsible: who.responsible, accountable: who.accountable, requirements: who.requirements };
  });
  return { key: key, label: label, selected: false, start: start, completion: end, elapsed_minutes: Math.round((ms(end) - ms(start)) / MIN), recovered_minutes: revisedEnd === null ? null : Math.round((revisedEnd - ms(end)) / MIN), cost: cost, booked_cost: booked || null, checks: checks, activities: activities };
}

// Economic, time, balanced. Balanced uses the equal weights of the DEC-D04 "balanced" profile on time and cost; DEC-D04 itself is not installed and its third criterion, GWP, is not assessed.
function mitigation(options, scenario) {
  const missing = options.filter(function (o) { return o.cost.eur === null; }).map(function (o) { return o.strategy_id; }), key = function (o) { return o.programme_key; };
  const best = function (score) { const v = options.map(score), m = Math.min.apply(null, v); return options.filter(function (o, i) { return v[i] - m < 1e-9; }).map(key); };
  const gap = { status: "NOT_ASSESSED", programme_keys: [], missing: missing, reason: options.length ? "No comparable cost for: " + missing.join(", ") + "." : "No feasible option." };
  const gain = options.some(function (o) { return o.recovered_minutes > 0; });
  const time = { objective: "time", label: "Time efficiency", method: "Earliest computed completion among the feasible options.", missing: [] };
  Object.assign(time, !options.length ? { status: "NOT_ASSESSED", programme_keys: [], reason: "No feasible option." } : gain ? { status: "ASSESSED", programme_keys: best(function (o) { return ms(o.completion); }), reason: "Completion dates come from the computed programmes." } : { status: "ASSESSED", programme_keys: [], reason: "No option finishes earlier than the revised programme." });
  const economic = { objective: "economic", label: "Economic efficiency", method: scenario ? "Lowest scenario cost: computed cost plus the amount entered by the user." : "Lowest computed concrete cost: material, booked crew time and booked pump time, on one basis for every option." };
  const balanced = { objective: "balanced", label: "Balanced cost and time", method: "Equal weight to completion and cost, each scaled between the best and the worst option. GWP is not assessed and not included." };
  if (!options.length || missing.length) { Object.assign(economic, gap); Object.assign(balanced, gap); } else {
    const scale = function (f) { const v = options.map(f), a = Math.min.apply(null, v), b = Math.max.apply(null, v); return function (o) { return b === a ? 0 : (f(o) - a) / (b - a); }; };
    const why = scenario ? "Contains amounts entered by the user. Not a computed cost." : "Uses the declared hypothetical rates. Costs outside the list below are not included.";
    const t = scale(function (o) { return ms(o.completion); }), c = scale(function (o) { return Math.round(o.cost.eur * 100); });
    Object.assign(economic, { status: "ASSESSED", programme_keys: best(function (o) { return Math.round(o.cost.eur * 100); }), missing: [], reason: why });
    Object.assign(balanced, { status: "ASSESSED", programme_keys: best(function (o) { return t(o) + c(o); }), missing: ["GWP"], reason: why });
  }
  // A named option can still break a declared limit. It is named together with that limit, never left out silently.
  const all = [economic, time, balanced];
  all.forEach(function (m) { m.limits_exceeded = m.programme_keys.map(function (k) { const o = options.find(function (x) { return x.programme_key === k; }); return { programme_key: k, checks: (o.checks || []).filter(function (c) { return c.status === "EXCEEDED"; }).map(function (c) { return c.label; }) }; }).filter(function (x) { return x.checks.length; }); });
  return { objectives: all, decision_contract: { id: "DEC-D04", status: "NOT_INSTALLED", reason: "Its qualification is still open. No DEC-D04 result is shown." } };
}

function costs(dir, projectId, assessmentId) {
  const log = readLog(costFile(dir, projectId)).filter(function (e) { return e.assessment_id === assessmentId; }), m = new Map();
  log.forEach(function (e) { m.set(e.strategy_id + "|" + e.strategy_fingerprint, e); });
  return { last: m, history: log.slice().reverse() };
}

// matrix: the RACI record of the same result. Without a programme only the declared objectives and the requirements are returned.
const COST_REASON = { COST_ENGINE_NOT_CONFIGURED: "The cost engine is not available in this environment.", COST_RATES_IDENTITY_MISMATCH: "The declared rates do not match the verified file.", CREW_CHANGE_NOT_MATCHED: "The crew change of an option is not recorded in the declared inputs.", COST_DOES_NOT_RECONCILE: "The computed cost does not equal the cost in the programme." };
function compose(dir, rec, loaded, view, matrix, costing) {
  const ob = objectives(dir, rec.project_id);
  if (!ob.ok) return ob;
  let extra;
  try { extra = costs(dir, rec.project_id, rec.assessment_id); } catch (e) { return no(409, "RECOVERY_COST_HISTORY_INVALID"); }
  const obj = ob.body.current, dated = loaded.programme !== false, rows = matrix.rows, req = rows.filter(function (r) { return r.level === "requirement_type"; });
  const named = function (cells, letter) { return Object.keys(cells).filter(function (r) { return cells[r] === letter; }).map(function (r) { return { role: r, names: obj ? obj.stakeholders.filter(function (s) { return s.role === r; }).map(function (s) { return s.name; }) : [] }; }); };
  const byType = new Map(req.map(function (r) { return [r.item_key, r]; }));
  const people = new Map(rows.filter(function (r) { return r.level === "activity"; }).map(function (a) {
    return [a.item_key, { open: a.open_requirements, review_before: a.review_dates.review_before, responsible: named(a.cells, "R"), accountable: named(a.cells, "A"),
      requirements: a.requirement_types.map(function (t) { const q = byType.get(t); return { requirement_type: t, label: q.label, open: q.review_status !== "completed" && q.review_status !== "dismissed", review_status: q.review_status, review_before: a.review_dates.review_before, responsible: named(q.cells, "R"), accountable: named(q.cells, "A") }; }) }];
  }));
  const open = req.filter(function (r) { return r.review_status !== "completed" && r.review_status !== "dismissed"; });
  const stages = RIBA.map(function (name, i) {
    const s = obj ? obj.stages[i] : { start: "", finish: "" }, mine = open.filter(function (r) { return r.riba_stages.includes(String(i)); });
    const first = mine.map(function (r) { return r.review_dates.review_before; }).filter(Boolean).sort(function (a, b) { return ms(a) - ms(b); })[0] || null;
    const late = s.finish && first && i < 5 ? ms(s.finish) + DAY > ms(first) : null;
    return { stage: String(i), name: name, start: s.start || null, finish: s.finish || null, declared_days: s.start && s.finish ? (ms(s.finish) - ms(s.start)) / DAY + 1 : null, computed_duration: "NOT_ASSESSED",
      reason: i === 5 ? "Only the concrete works are computed. They are one part of Stage 5." : "No computed programme covers this stage.", open_requirement_types: mine.length, first_review_before: first, assessed: i >= 3 && i <= 5,
      requirements: i < 3 || i > 5 ? [] : mine.map(function (r) { return { requirement_type: r.item_key, label: r.label, review_before: r.review_dates.review_before || null, activities: r.activities, responsible: named(r.cells, "R"), accountable: named(r.cells, "A") }; }),
      information_check: { status: late === null ? "NOT_ASSESSED" : late ? "EXCEEDED" : "WITHIN", reason: i >= 5 ? "Checked by activity, not by stage." : !s.finish ? "No stage deadline is declared." : !first ? "No open requirement with a date." : late ? "This stage ends after the first activity that needs its information starts." : "This stage ends before the first activity that needs its information starts." } };
  });
  const dates = open.map(function (r) { return r.review_dates.review_before; }).filter(Boolean).sort(function (a, b) { return ms(a) - ms(b); });
  const out = { schema: "pmi-operations/1", status: dated ? "OK" : "UNAVAILABLE", reason_code: dated ? null : "CONCRETE_DATES_NOT_COMPUTED", project_id: rec.project_id,
    binding: { assessment_id: rec.assessment_id, response_sha256: loaded.response_sha256, findings_fingerprint: matrix.findings_fingerprint, objectives_version: ob.body.version, baseline_revision_id: rec.baseline.revision_id, revised_revision_id: rec.revised.revision_id },
    forecast: FORECAST, declared: Object.assign({ version: ob.body.version, entered_by: ob.body.entered_by, recorded_utc: ob.body.recorded_utc }, obj || { project_start: "", target_completion: "", concrete_finish_target: "", budget_total_eur: null, budget_concrete_eur: null, stakeholders: [], stage_5_follows_concrete: null, extra_days_stage_3: null, extra_days_stage_4: null }, { stages: stages }),
    requirements: { open: open.length, without_responsible: open.filter(function (r) { return !Object.values(r.cells).includes("R"); }).length, next_review: dates[0] || null }, programmes: [], mitigation: null, decision: null };
  if (!dated) return { ok: true, body: out };
  const R = view.result, base = R.baseline.gantt.rows, rev = R.revised.gantt.rows, names = view.activity_names || {}, known = "Declared hypothetical rates, concrete works only. NOT APPROVED.";
  const eur = function (v) { return typeof v === "number" ? { status: "COMPUTED", eur: v, basis: known, reason: "" } : { status: "NOT_ASSESSED", eur: null, basis: null, reason: "No comparable cost is available." }; };
  const part = function (k) { return costing && costing.status === "COMPUTED" && costing.programmes[k] || null; }, gap = costing && costing.reason_code ? COST_REASON[costing.reason_code] || "The cost step stopped: " + costing.reason_code + "." : "No comparable cost is available.";
  const booked = function (k) { const x = part(k); return x ? { status: "COMPUTED", eur: x.booked_eur, basis: "Material, booked crew time and booked pump time. Declared hypothetical rates. NOT APPROVED.", reason: "" } : { status: "NOT_ASSESSED", eur: null, basis: null, reason: gap }; };
  const revCost = eur(R.cost.revised_total_eur), revisedEnd = Math.max.apply(null, rev.map(function (r) { return ms(r.finish); }));
  out.programmes.push(programme("baseline", "Baseline programme", base, base, obj, eur(R.cost.baseline_total_eur), null, names, new Map(), booked("baseline")), programme("revised", "Revised programme", rev, base, obj, revCost, null, names, people, booked("revised")));
  const chosen = R.selection && R.selection.selected_strategy || null, options = [];
  R.recovery.alternatives.forEach(function (a) {
    if (a.status !== "COMPUTED" || a.feasibility !== "FEASIBLE_VALIDATED" || !a.programme.gantt || a.programme.gantt.status !== "AVAILABLE") return;
    const d = extra.last.get(a.strategy_id + "|" + a.input_fingerprint_sha256) || null;
    const key = "option:" + a.strategy_id, x = part(key), cost = booked(key), cents = function (v) { return Math.round(v * 100) / 100; };
    const scenario = d && x ? { status: "USER_SCENARIO", eur: cents(x.booked_eur + d.extra_cost_eur), basis: "Computed cost plus EUR " + d.extra_cost_eur + " entered by " + d.entered_by + ". " + d.basis, reason: "" } : { status: "NOT_ASSESSED", eur: null, basis: null, reason: x ? "No amount is entered." : gap };
    const p = programme(key, a.label, a.programme.gantt.rows, base, obj, x ? eur(x.direct_eur) : { status: "NOT_ASSESSED", eur: null, basis: null, reason: gap }, revisedEnd, names, people, cost);
    p.selected = a.strategy_id === chosen;
    out.programmes.push(p);
    options.push({ strategy_id: a.strategy_id, programme_key: p.key, label: a.label, completion: p.completion, elapsed_minutes: p.elapsed_minutes, recovered_minutes: p.recovered_minutes, cost: cost, cost_difference_eur: x ? cents(x.booked_eur - part("revised").booked_eur) : null, scenario_cost: scenario, checks: p.checks, selected: p.selected,
      declared_extra_cost: d ? { eur: d.extra_cost_eur, basis: d.basis, entered_by: d.entered_by, recorded_utc: d.recorded_utc } : null });
  });
  // IFC elements of every activity, from the stored activity registers. An unknown activity keeps an empty list.
  const parts = function (side) { try { return new Map(JSON.parse(fs.readFileSync(path.join(loaded.dir, side + "_concrete_activity_register.json"), "utf8")).map(function (a) { return [a.activity_id, a.global_ids || []]; })); } catch (e) { return new Map(); } };
  const first = parts("baseline"), second = parts("revised");
  out.programmes.forEach(function (p) { p.activities.forEach(function (a) { a.element_ids = (p.key === "baseline" ? first : second).get(a.activity_id) || []; }); });
  // RIBA timelines: the original is the declaration itself; every other programme moves Stages 3 to 7 by its own assessed delay.
  if (obj) {
    const count = {}, none = {}, start = out.programmes[0].completion;
    stages.forEach(function (s) { count[s.stage] = s.open_requirement_types; });
    out.programmes.forEach(function (p) {
      const original = p.key === "baseline"; p.riba = timeline(obj, original ? none : count, start, p.completion);
      const five = p.riba.stages[5], end = p.riba.project_finish, set = function (id, status, at, n, reason) { const c = p.checks.find(function (x) { return x.id === id; }); c.status = status; c.computed = at; c.over_days = n; c.over_minutes = null; c.reason = reason; };
      if (original) return;
      if (five.status === "ASSESSED" && five.original.finish) set("stage_5_finish", five.over_days ? "EXCEEDED" : "WITHIN", five.finish, five.over_days, five.reason);
      if (end.date && end.status !== "NOT_ASSESSED") set("target_completion", end.status, end.date, end.over_days, end.reason);
    });
    options.forEach(function (o) { const p = out.programmes.find(function (x) { return x.key === o.programme_key; }); o.riba = { stage_5_finish: p.riba.stages[5].finish, stage_5_status: p.riba.stages[5].status, stage_5_shift_days: p.riba.stages[5].finish_shift_days, project_finish: p.riba.project_finish }; });
  }
  if (chosen) { const p = out.programmes.find(function (x) { return x.key === "option:" + chosen; }); if (p) out.programmes.push(Object.assign({}, p, { key: "proposed", label: "Proposed programme, " + chosen + " (not approved)" })); }
  const scenarios = options.map(function (o) { return Object.assign({}, o, { cost: o.scenario_cost }); });
  out.mitigation = Object.assign(mitigation(options), { costing: costing || null, scenario_objectives: options.some(function (o) { return o.declared_extra_cost; }) ? mitigation(scenarios, true).objectives.filter(function (m) { return m.objective !== "time"; }) : [], options: options, cost_history: extra.history });
  out.decision = { selected: chosen, selected_by: R.selection.selected_by || null, recorded_utc: R.selection.recorded_utc || R.selection.selected_utc || null, basis: R.selection.basis || null, approval_status: "NOT_APPROVED", history: view.selection_history || [] };
  return { ok: true, body: out };
}

function saveCost(dir, rec, loaded, view, body, now) {
  if (!keys(body, ["strategy_id", "extra_cost_eur", "basis", "entered_by", "response_sha256"])) return no(400, "BODY_FIELDS_INVALID");
  if (!person(body.entered_by)) return no(400, "ENTERED_BY_INVALID");
  if (typeof body.extra_cost_eur !== "number" || !Number.isFinite(body.extra_cost_eur) || Math.abs(body.extra_cost_eur) > 1e9) return no(400, "EXTRA_COST_INVALID");
  if (typeof body.basis !== "string" || body.basis.trim().length < 10 || body.basis.length > 500) return no(400, "BASIS_INVALID");
  if (loaded.programme === false) return no(409, "CONCRETE_DATES_NOT_COMPUTED");
  if (body.response_sha256 !== loaded.response_sha256) return no(409, "RESULT_STALE");
  const a = view.result.recovery.alternatives.find(function (x) { return x.strategy_id === body.strategy_id; });
  if (!a) return no(404, "STRATEGY_NOT_FOUND");
  if (!now) return no(503, "CLOCK_UNAVAILABLE");
  const f = costFile(dir, rec.project_id);
  let log;
  try { log = readLog(f); } catch (e) { return no(409, "RECOVERY_COST_HISTORY_INVALID"); }
  append(f, log, { recorded_utc: now, entered_by: body.entered_by.trim(), assessment_id: rec.assessment_id, strategy_id: a.strategy_id, strategy_fingerprint: a.input_fingerprint_sha256, response_sha256: loaded.response_sha256, extra_cost_eur: Math.round(body.extra_cost_eur * 100) / 100, basis: body.basis.trim() });
  return { ok: true };
}
module.exports = { objectives, saveObjectives, compose, saveCost, mitigation, programme, dateCheck, costCheck };
