"use strict";
// Concrete-only activities of one saved comparison, imported from the output of build_concrete_only.py. Every volume is checked against the
// stored comparison and every duration and cost is recalculated from the recorded assumptions, so each figure can be traced to the IFC files.
const fs = require("node:fs");
const path = require("node:path");
const store = require("./scheduling_result_store.js");
const { concreteQuantities } = require("./concrete_quantities.js");
const FILES = ["activity_record.csv", "explicit_map.json", "baseline_programme.json", "revised_programme.json", "recovery_strategies.json", "baseline_concrete_activity_register.json",
  "revised_concrete_activity_register.json", "baseline_unavailable_elements.json", "revised_unavailable_elements.json"];
const read = function (dir, n) { return JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")); };
const near = function (a, b, t) { return Math.abs(a - b) <= t; };

function problems(dir, projectId, record) {
  const missing = FILES.filter(function (n) { return !fs.existsSync(path.join(dir, n)); });
  if (missing.length) return missing.map(function (n) { return n + " is missing"; });
  const out = [], q = new Map(concreteQuantities(record).elements.map(function (e) { return [e.global_id, e]; }));
  const link = function (g, a) { return g + "|" + a; };
  const linked = new Set(read(dir, "explicit_map.json").map(function (m) { return link(m.global_id, m.activity_id); })), used = new Set();
  ["baseline", "revised"].forEach(function (s) {
    const p = read(dir, s + "_programme.json"), reg = read(dir, s + "_concrete_activity_register.json"), n = s + ": ";
    // An element may be cast in equal declared parts ("1/2", "2/2"). It then appears once per part, and the parts add up to its volume.
    const seen = new Map();
    reg.forEach(function (r) { r.global_ids.forEach(function (g) { seen.set(g, (seen.get(g) || 0) + 1); }); });
    const parts = reg.reduce(function (k, r) { return k + (r.pour_sections || []).length; }, 0), split = Array.from(seen.values()).filter(function (k) { return k > 1; }).reduce(function (a, k) { return a + k; }, 0);
    if (parts !== split) out.push(n + "an element is counted more than once without a declared split");
    if (p.project_id !== projectId || p.revision_id !== record[s].revision_id || p.role !== s) out.push(n + "programme belongs to another project or revision");
    if (p.activities.length !== reg.length) out.push(n + "register and programme differ in length");
    reg.forEach(function (r) {
      const a = p.activities.find(function (x) { return x.id === r.activity_id; }), vol = r.global_ids.reduce(function (v, g) {
        const e = q.get(g);
        if (!linked.has(link(g, r.activity_id))) out.push(n + "element not linked to its activity: " + g);
        used.add(link(g, r.activity_id));
        return v + (e && Number.isFinite(e[s + "_m3"]) ? e[s + "_m3"] / seen.get(g) : NaN);
      }, 0);
      if (!near(vol, r.concrete_volume_m3, 1e-5)) out.push(n + r.activity_id + " volume differs from the IFC quantities");
      const times = [["labour", r.productivity.labour_h_per_unit], ["equipment", r.productivity.equipment_h_per_unit]].flatMap(function (k) {
        return Object.entries(k[1] || {}).map(function (c) { return r.concrete_volume_m3 * c[1] / ((r.declared_crew_HYPOTHETICAL[k[0]] || {})[c[0]] || NaN) * 60; }); });
      const raw = Math.max.apply(null, times), minutes = Math.ceil(raw / r.tick_minutes - 1e-9) * r.tick_minutes;
      if (!a || a.duration_minutes !== r.duration_minutes || r.duration_minutes !== minutes) out.push(n + r.activity_id + " duration does not follow from volume, hours and gang");
      if (!a || a.reference_cost_eur !== r.direct_cost_eur || !near(r.concrete_volume_m3 * r.rate_record.unit_cost, r.direct_cost_eur, 0.0051)) out.push(n + r.activity_id + " cost does not follow from volume and rate");
      if (a && a.input_state !== "hypothetical_fixture") out.push(n + r.activity_id + " is not marked hypothetical");
    });
    const left = read(dir, s + "_unavailable_elements.json").map(function (u) { return u.global_id; });
    q.forEach(function (e, g) { if (e[s + "_m3"] !== null && !seen.has(g) && !left.includes(g)) out.push(n + "concrete element neither scheduled nor listed as unavailable: " + g); });
  });
  linked.forEach(function (l) { if (!used.has(l)) out.push("link to an activity that does not contain the element: " + l); });
  return out;
}

// The trade or machine that takes longest sets the duration.
function governing(r) {
  return [["labour", r.productivity.labour_h_per_unit], ["equipment", r.productivity.equipment_h_per_unit]].flatMap(function (k) {
    return Object.entries(k[1] || {}).map(function (c) { return { name: c[0], hours_per_m3: c[1], count: r.declared_crew_HYPOTHETICAL[k[0]][c[0]] }; });
  }).sort(function (a, b) { return b.hours_per_m3 / b.count - a.hours_per_m3 / a.count; })[0];
}

function importInputs(storeDir, projectId, record, folder) {
  let p;
  try { p = problems(folder, projectId, record); } catch (e) { p = ["a delivered file could not be read: " + e.message]; }
  if (p.length) return { ok: false, reason_code: "CONCRETE_INPUTS_REFUSED", problems: p.slice(0, 20), problem_count: p.length };
  const dir = store.resultDir(storeDir, projectId, record.assessment_id, "concrete");
  store.keepSavedSelection(storeDir, projectId, record.assessment_id, "concrete");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  FILES.forEach(function (n) { fs.copyFileSync(path.join(folder, n), path.join(dir, n)); });
  fs.writeFileSync(store.inputsPath(storeDir, projectId, record.assessment_id, "concrete"), JSON.stringify({ input_provenance: { kind: "hypothetical concrete-only inputs calculated from authored IFC volumes" },
    baseline: read(dir, "baseline_programme.json"), revised: read(dir, "revised_programme.json"), recovery_strategies: read(dir, "recovery_strategies.json") }));
  return { ok: true, dir: dir };
}

// Client view. The stored files are checked again on every read.
function view(storeDir, projectId, record, iiView) {
  const dir = store.resultDir(storeDir, projectId, record.assessment_id, "concrete");
  if (!fs.existsSync(dir)) return { ok: false, status: 404, reason_code: "CONCRETE_REGISTER_MISSING" };
  if (FILES.some(function (n) { return !fs.existsSync(path.join(dir, n)); })) return { ok: false, status: 409, reason_code: "CONCRETE_REGISTER_INCOMPLETE" };
  if (problems(dir, projectId, record).length) return { ok: false, status: 409, reason_code: "CONCRETE_REGISTER_STALE" };
  const b = read(dir, "baseline_concrete_activity_register.json"), r = read(dir, "revised_concrete_activity_register.json"), names = store.activityNames(dir);
  const info = iiView && iiView.status === "OK" ? store.concreteInformation(iiView, read(dir, "explicit_map.json")) : null;
  const q = new Map(concreteQuantities(record).elements.map(function (e) { return [e.global_id, e]; }));
  const side = function (x) { return x ? { concrete_m3: x.concrete_volume_m3, minutes: x.duration_minutes, cost_eur: x.direct_cost_eur } : null; };
  const ids = Array.from(new Set(b.concat(r).map(function (x) { return x.activity_id; })));
  const order = function (id) { const i = r.findIndex(function (x) { return x.activity_id === id; }); return i < 0 ? 1e6 : i; };
  const activities = ids.sort(function (x, y) { return order(x) - order(y); }).map(function (id) {
    const bb = b.find(function (x) { return x.activity_id === id; }), rr = r.find(function (x) { return x.activity_id === id; }), any = rr || bb, f = info && info.by_activity[id];
    return { activity_id: id, name: names[id] || null, floor: any.floor, category: any.element_category, elements: any.global_ids.length,
      changed_elements: any.global_ids.filter(function (g) { return !["unchanged", "metadata_only"].includes((q.get(g) || {}).category); }).length,
      baseline: side(bb), revised: side(rr), governing: governing(any), pour_parts: { baseline: bb && bb.pour_sections || null, revised: rr && rr.pour_sections || null }, unit_cost_eur: any.rate_record.unit_cost, rate_code: any.rate_record.code,
      riba: [3, 4, 5].map(function (s) { return { stage: s, findings: f ? f.riba_impacts.filter(function (i) { return i.riba_stage === s; }).length : 0 }; }) };
  });
  const total = function (l) { const s = function (k) { return l.reduce(function (n, x) { return n + x[k]; }, 0); }; return { concrete_m3: Math.round(s("concrete_volume_m3") * 1e6) / 1e6, minutes: s("duration_minutes"), cost_eur: Math.round(s("direct_cost_eur") * 100) / 100 }; };
  // Elements scheduled on one side only although both models contain them: the two totals then describe different work.
  const ids2 = function (l) { return new Set(l.flatMap(function (x) { return x.global_ids; })); }, inB = ids2(b), inR = ids2(r);
  const uneven = Array.from(q.values()).filter(function (e) { return e.baseline_m3 !== null && e.revised_m3 !== null && inB.has(e.global_id) !== inR.has(e.global_id); })
    .map(function (e) { return { global_id: e.global_id, ifc_class: e.ifc_class, missing_from: inB.has(e.global_id) ? "revised" : "baseline", concrete_m3: e[(inB.has(e.global_id) ? "revised" : "baseline") + "_m3"] }; });
  const out = function (s) { const l = read(dir, s + "_unavailable_elements.json"); return { elements: l.length, concrete_m3: Math.round(l.reduce(function (n, u) { const e = q.get(u.global_id); return n + (e && e[s + "_m3"] || 0); }, 0) * 1e6) / 1e6 }; };
  return { ok: true, body: { schema: "pmi-concrete-programme/1", scope: "CONCRETE_ONLY", classification: "HYPOTHETICAL", project_id: projectId, assessment_id: record.assessment_id,
    baseline_revision_id: record.baseline.revision_id, revised_revision_id: record.revised.revision_id, activities: activities, totals: { baseline: total(b), revised: total(r) },
    comparable: uneven.length === 0, uneven_elements: uneven,
    not_scheduled: { baseline: out("baseline"), revised: out("revised") }, findings_linked: info ? activities.reduce(function (n, a) { return n + a.riba.reduce(function (m, s) { return m + s.findings; }, 0); }, 0) : null,
    findings_total: iiView && iiView.result ? (iiView.result.riba_impacts || []).length : null, dates_available: store.hasResponse(storeDir, projectId, record.assessment_id, "concrete") } };
}
module.exports = { importInputs, problems, view };
