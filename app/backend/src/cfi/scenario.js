"use strict";
// Crew-sensitive duration scenarios from reference effort. A resource-based scenario is NOT an observed duration and NOT a trained-model prediction.
// Every assumption is returned with the result and is adjustable by the caller. Nothing is assumed silently: a missing crew gives UNAVAILABLE, not a default crew.
const DEFAULTS = { hours_per_worker_day: 8, efficiency: 1, labour_mode: "pooled" };   // declared defaults, returned as assumptions
function assumptionsOf(crew) {
  const a = crew || {};
  return { hours_per_worker_day: Number.isFinite(a.hours_per_worker_day) ? a.hours_per_worker_day : DEFAULTS.hours_per_worker_day, efficiency: Number.isFinite(a.efficiency) ? a.efficiency : DEFAULTS.efficiency,
    labour_mode: a.labour_mode || DEFAULTS.labour_mode, labour_total: Number.isFinite(a.labour_total) ? a.labour_total : null, labour: a.labour || null, equipment_units: a.equipment_units || null,
    equipment_hours_per_day: Number.isFinite(a.equipment_hours_per_day) ? a.equipment_hours_per_day : (Number.isFinite(a.hours_per_worker_day) ? a.hours_per_worker_day : DEFAULTS.hours_per_worker_day), source: a.source || "caller-declared" };
}
function labourDays(effort, A) {
  const f = A.hours_per_worker_day * A.efficiency;
  if (!(f > 0)) return { ok: false, reason: "INVALID_HOURS_OR_EFFICIENCY" };
  const hrs = effort.labour_hours_by_trade, total = effort.labour_hours_total;
  if (total === 0) return { ok: true, days: 0, detail: "no labour effort in the reference" };
  if (A.labour_mode === "pooled") {
    const n = A.labour_total !== null ? A.labour_total : (A.labour ? Object.keys(A.labour).reduce(function (s, k) { return s + A.labour[k]; }, 0) : null);
    if (!(n > 0)) return { ok: false, reason: "CREW_NOT_DECLARED" };
    return { ok: true, days: total / (n * f), detail: "total labour-hours / (crew x hours per day x efficiency)" };
  }
  if (!A.labour) return { ok: false, reason: "CREW_NOT_DECLARED" };
  const per = {}; let missing = [];
  Object.keys(hrs).forEach(function (t) { const n = A.labour[t]; if (!(n > 0)) missing.push(t); else per[t] = hrs[t] / (n * f); });
  if (missing.length) return { ok: false, reason: "CREW_NOT_DECLARED_FOR_TRADES", detail: missing };
  const vals = Object.keys(per).map(function (k) { return per[k]; });
  return { ok: true, days: A.labour_mode === "per_trade_sum" ? vals.reduce(function (a, b) { return a + b; }, 0) : Math.max.apply(null, vals), by_trade: per, detail: A.labour_mode === "per_trade_sum" ? "trades work one after another" : "trades work concurrently; longest trade governs" };
}
function equipmentDays(effort, A) {
  const names = Object.keys(effort.machinery_hours_by_item || {});
  if (!names.length) return { evaluated: false, days: 0, reason: "NO_EQUIPMENT_EFFORT_IN_REFERENCE" };
  const per = {}, undeclared = [];
  names.forEach(function (n) { const u = A.equipment_units && A.equipment_units[n]; if (!(u > 0)) undeclared.push(n); else per[n] = effort.machinery_hours_by_item[n] / (u * A.equipment_hours_per_day * A.efficiency); });
  const vals = Object.keys(per).map(function (k) { return per[k]; });
  return { evaluated: vals.length > 0, days: vals.length ? Math.max.apply(null, vals) : 0, by_item: per, undeclared_items: undeclared, reason: undeclared.length ? "EQUIPMENT_UNITS_NOT_DECLARED_FOR_SOME_ITEMS" : null };
}
const iso = function (d) { return d.toISOString().slice(0, 10); };
function isWorking(d, cal) { return (cal.workdays || [1, 2, 3, 4, 5]).indexOf(d.getUTCDay()) >= 0 && (cal.holidays || []).indexOf(iso(d)) < 0; }
function finishDate(startISO, workingDays, cal) {
  // start of day 1 = first working day on/after startISO; finish = that day's end after ceil(workingDays) working days.
  const n = Math.ceil(workingDays); if (!startISO || !(n >= 1)) return null;
  const d = new Date(startISO + "T00:00:00Z"); if (isNaN(d)) return null;
  let count = 0, guard = 0;
  while (guard++ < 5000) { if (isWorking(d, cal)) { count++; if (count === n) return iso(d); } d.setUTCDate(d.getUTCDate() + 1); }
  return null;
}
function durationScenario(effort, crew, calendar) {
  const A = assumptionsOf(crew), cal = calendar || {};
  const out = { kind: "resource_scenario", observed_duration: false, trained_model_prediction: null, label: "Reference-based resource scenario. Not an observed duration and not a validated prediction.", assumptions: A, calendar: { workdays: cal.workdays || [1, 2, 3, 4, 5], holidays: cal.holidays || [], start: cal.start || null }, reference: effort.reference };
  const L = labourDays(effort, A), E = equipmentDays(effort, A);
  out.labour = L; out.equipment = E;
  if (!L.ok) { out.status = "UNAVAILABLE"; out.reason_code = L.reason; out.working_days = null; return out; }
  const wd = Math.max(L.days, E.evaluated ? E.days : 0);
  out.status = "OK"; out.working_days = wd; out.working_days_rounded_up = wd === 0 ? 0 : Math.ceil(wd);
  out.binding_constraint = E.evaluated && E.days > L.days ? "equipment" : "labour";
  out.equipment_constraint_evaluated = E.evaluated;
  out.calendar_finish = finishDate(cal.start, wd, out.calendar);
  return out;
}
function topoOrder(acts) {
  const idx = {}; acts.forEach(function (a) { idx[a.id] = a; });
  const seen = {}, st = {}, order = [];
  function visit(id) { if (st[id] === 2) return; if (st[id] === 1) throw new Error("CYCLE_IN_PREDECESSORS: " + id); st[id] = 1; (idx[id].predecessors || []).forEach(function (p) { if (idx[p]) visit(p); }); st[id] = 2; order.push(id); }
  acts.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; }).forEach(function (a) { visit(a.id); });
  return order;
}
// Resource-constrained list schedule on a working-day grid. Does not alter or replace the project's CPM / CP-SAT programme.
function schedule(acts, opts) {
  const o = opts || {}, slots = []; for (let i = 0; i < Math.max(1, o.parallel_crews || 1); i++) slots.push(0);
  const pools = {}; Object.keys(o.equipment_pools || {}).forEach(function (k) { pools[k] = []; for (let i = 0; i < o.equipment_pools[k]; i++) pools[k].push(0); });
  const idx = {}; acts.forEach(function (a) { idx[a.id] = a; }); const res = {};
  topoOrder(acts).forEach(function (id) {
    const a = idx[id]; if (!Number.isFinite(a.working_days)) { res[id] = { status: "UNSCHEDULED", reason_code: "NO_DURATION_SCENARIO" }; return; }
    const d = o.round === "none" ? a.working_days : Math.ceil(a.working_days);
    let ready = 0, blocked = false;
    (a.predecessors || []).forEach(function (p) { if (!idx[p]) return; if (!res[p] || res[p].status !== "OK") blocked = true; else ready = Math.max(ready, res[p].finish_wd); });
    if (blocked) { res[id] = { status: "UNSCHEDULED", reason_code: "PREDECESSOR_UNSCHEDULED" }; return; }
    let si = 0; slots.forEach(function (t, i) { if (t < slots[si]) si = i; });
    let start = Math.max(ready, slots[si]); const used = [];
    (a.equipment || []).forEach(function (n) { if (pools[n]) { let pi = 0; pools[n].forEach(function (t, i) { if (t < pools[n][pi]) pi = i; }); start = Math.max(start, pools[n][pi]); used.push([n, pi]); } });
    const fin = start + d; slots[si] = fin; used.forEach(function (u) { pools[u[0]][u[1]] = fin; });
    res[id] = { status: "OK", start_wd: start, finish_wd: fin, duration_wd: d, crew_slot: si };
  });
  const fins = Object.keys(res).filter(function (k) { return res[k].status === "OK"; }).map(function (k) { return res[k].finish_wd; });
  return { kind: "resource_scenario_schedule", activities: res, project_working_days: fins.length ? Math.max.apply(null, fins) : null, parallel_crews: slots.length, rounding: o.round === "none" ? "none (fractional working days)" : "each activity rounded up to whole working days", equipment_pools: o.equipment_pools || {}, unscheduled: Object.keys(res).filter(function (k) { return res[k].status !== "OK"; }),
    note: "Independent scenario roll-up. Not the project CPM/CP-SAT programme. Predecessors preserved; crews and declared equipment limit concurrency." };
}
module.exports = { durationScenario: durationScenario, schedule: schedule, finishDate: finishDate, assumptionsOf: assumptionsOf, DEFAULTS: DEFAULTS, topoOrder: topoOrder };
