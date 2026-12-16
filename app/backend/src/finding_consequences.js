"use strict";
// Places the saved Information Intelligence findings in the computed programmes: which activity each open requirement belongs to, when that
// activity starts, whether it is critical, and what each recovery option changes for it. Dates and float are read from the stored result.
// R1 states no delay, cost or probability, so none is given here. Nothing in this file changes a programme.
const at = function (t) { return Date.parse(t); };
const NOT_ASSESSED = { delay: "NOT_ASSESSED", cost: "NOT_ASSESSED", probability: "NOT_ASSESSED", reason: "R1 identifies requirements; its rules state no duration, cost or likelihood" };
const cpmOf = function (side) { return new Map(side.cpm.result.activities.map(function (a) { return [a.id, a]; })); };
const earliest = function (list) { return list.filter(Boolean).sort(function (a, b) { return at(a) - at(b); })[0] || null; };
const uniq = function (l) { return Array.from(new Set(l)); };

// iiView: saved findings. links: explicit element-to-activity records. resp: stored response. withheld(id): options never shown.
function consequences(iiView, links, resp, withheld) {
  if (!iiView || iiView.status !== "OK" || !iiView.result) return null;
  const rows = new Map(resp.programme_output.revised_draft.gantt_rows.map(function (r) { return [r.id, r]; })), cpm = cpmOf(resp.revised);
  const byElement = new Map();
  links.forEach(function (m) { if (rows.has(m.activity_id)) byElement.set(m.global_id, uniq((byElement.get(m.global_id) || []).concat(m.activity_id))); });
  const stages = new Map();
  (iiView.result.riba_impacts || []).forEach(function (r) { stages.set(r.requirement_id, uniq((stages.get(r.requirement_id) || []).concat(r.riba_stage)).sort()); });
  const people = new Map((iiView.result.outstanding_approvals || []).map(function (o) { return [o.requirement_id, (o.approval_authorities || []).length]; }));
  const reqs = (iiView.result.potential_requirements || []).map(function (q) {
    return { id: q.requirement_id, type: q.requirement_type, text: q.description, discipline: q.discipline || null, approval: q.approval_status, global_id: q.global_id, stages: stages.get(q.requirement_id) || [],
      authority: people.get(q.requirement_id) > 0, activities: byElement.get(q.global_id) || [] };
  });
  const group = function (list, key) { const m = new Map(); list.forEach(function (x) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return m; };
  const types = function (list) { return Array.from(group(list, function (q) { return q.type; })).map(function (e) { return { requirement_type: e[0], count: e[1].length }; }).sort(function (a, b) { return a.requirement_type < b.requirement_type ? -1 : 1; }); };

  const activities = Array.from(rows.values()).map(function (r) {
    const own = reqs.filter(function (q) { return q.activities.includes(r.id); }), c = cpm.get(r.id);
    return { activity_id: r.id, start: r.start, finish: r.finish, critical: c ? c.critical : null, float_minutes: c ? c.total_float_minutes : null, open_requirements: own.length,
      elements: uniq(own.map(function (q) { return q.global_id; })).length, types: types(own), disciplines: uniq(own.map(function (q) { return q.discipline; }).filter(Boolean)).sort(),
      following_activities: following(r.id, rows) };
  }).filter(function (a) { return a.open_requirements > 0; }).sort(function (a, b) { return at(a.start) - at(b.start); });

  const requirements = Array.from(group(reqs, function (q) { return q.type; }).values()).map(function (l) {
    const acts = uniq(l.flatMap(function (q) { return q.activities; }));
    return { requirement_type: l[0].type, description: l[0].text, disciplines: uniq(l.map(function (q) { return q.discipline; }).filter(Boolean)), riba_stages: uniq(l.flatMap(function (q) { return q.stages; })).sort(),
      count: l.length, elements: uniq(l.map(function (q) { return q.global_id; })), activities: acts, unlinked: l.filter(function (q) { return !q.activities.length; }).length,
      first_linked_start: earliest(acts.map(function (a) { return rows.get(a).start; })), approval_status: uniq(l.map(function (q) { return q.approval; })),
      responsible_assigned: l.every(function (q) { return q.authority; }), on_critical_activities: acts.filter(function (a) { return cpm.get(a) && cpm.get(a).critical; }).length };
  }).sort(function (a, b) { return at(a.first_linked_start || "9999-01-01") - at(b.first_linked_start || "9999-01-01") || (a.requirement_type < b.requirement_type ? -1 : 1); });

  // Recovery options: an earlier start leaves less time to settle what is still open for that activity.
  const options = ((resp.recovery || {}).alternatives || []).filter(function (a) { return a.status === "COMPUTED" && a.programme_output && !withheld(a.strategy_id); }).map(function (a) {
    const alt = new Map(a.programme_output.gantt_rows.map(function (r) { return [r.id, r]; })), crit = cpmOf(a.schedule), changed = new Set((a.modifications_applied || []).map(function (m) { return m.activity_id; }));
    const moved = activities.map(function (x) { const n = alt.get(x.activity_id); return n ? { activity_id: x.activity_id, open_requirements: x.open_requirements, start_before: x.start, start_after: n.start, earlier_minutes: Math.round((at(x.start) - at(n.start)) / 60000) } : null; })
      .filter(function (x) { return x && x.earlier_minutes !== 0; });
    const count = function (test) { return reqs.filter(function (q) { return q.activities.some(test); }).length; };
    return { strategy_id: a.strategy_id, open_requirements_on_changed_crews: count(function (i) { return changed.has(i); }), open_requirements_on_critical: count(function (i) { return crit.get(i) && crit.get(i).critical; }),
      open_requirements_starting_earlier: count(function (i) { return moved.some(function (m) { return m.activity_id === i && m.earlier_minutes > 0; }); }), activities_moved: moved,
      first_linked_start: earliest(activities.map(function (x) { return (alt.get(x.activity_id) || {}).start; })) };
  });
  return { basis: "FINDINGS_PLACED_IN_STORED_PROGRAMMES", method: "R1 rule-based findings; dates, float and critical path from the stored CPM and CP-SAT result", findings_fingerprint: iiView.revision.fingerprint,
    magnitude: NOT_ASSESSED, schedule_effect: "NONE_APPLIED", totals: { requirements: reqs.length, linked: reqs.filter(function (q) { return q.activities.length; }).length, on_critical: reqs.filter(function (q) { return q.activities.some(function (i) { return cpm.get(i) && cpm.get(i).critical; }); }).length },
    requirements: requirements, activities: activities, options: options };
}

// Number of activities that come after this one through the dependencies of the revised programme.
function following(id, rows) {
  const next = new Map(), seen = new Set();
  rows.forEach(function (r) { r.predecessors.forEach(function (p) { next.set(p, (next.get(p) || []).concat(r.id)); }); });
  const walk = [id];
  while (walk.length) (next.get(walk.pop()) || []).forEach(function (n) { if (!seen.has(n)) { seen.add(n); walk.push(n); } });
  return seen.size;
}

module.exports = { consequences };
