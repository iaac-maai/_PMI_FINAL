"use strict";
// Explains each recovery option from the stored programmes: who is added, which durations change, what moves as a consequence, and where a
// working day ends. Every figure is read or subtracted from the stored result. No ranking.
const day = function (t) { return new Date(t).toISOString().slice(0, 10); };
const at = function (t) { return Date.parse(t); };
const clock = function (s) { const p = s.split(":"); return +p[0] * 60 + +p[1]; };

// Minutes left in the working window in which an activity finished. The calendar is in UTC (declared in the programme).
function leftInWindow(finish, windows) {
  const d = new Date(finish), weekday = d.getUTCDay() || 7, m = d.getUTCHours() * 60 + d.getUTCMinutes();
  const w = windows.find(function (x) { return x.weekday === weekday && m >= clock(x.start) && m <= clock(x.end); });
  return w ? clock(w.end) - m : null;
}
// Activities that start on a later day than their predecessor finished, with the time that was left and the time they need.
function dayBreaks(rows, minutes, windows) {
  const by = new Map(rows.map(function (r) { return [r.id, r]; })), out = new Map();
  rows.forEach(function (r) {
    const p = r.predecessors.map(function (i) { return by.get(i); }).sort(function (a, b) { return at(b.finish) - at(a.finish); })[0];
    if (!p || day(p.finish) === day(r.start)) return;
    const left = leftInWindow(p.finish, windows);
    if (left !== null) out.set(r.id, { activity_id: r.id, after: p.id, minutes_left: left, minutes_needed: minutes[r.id], reason: left < minutes[r.id] ? "DOES_NOT_FIT_IN_DAY" : "OTHER" });
  });
  return out;
}
const workingDays = function (rows) { return new Set(rows.flatMap(function (r) { return r.segments.map(function (s) { return day(s[0]); }); })).size; };
const last = function (rows) { return rows.map(function (r) { return r.finish; }).sort(function (a, b) { return at(b) - at(a); })[0]; };
const total = function (m) { return Object.values(m).reduce(function (a, v) { return a + v; }, 0); };

// resp: raw stored response. inputs: its programme inputs. intake: declared crews and recovery changes, or null for an imported result.
// withheld(id): strategies that are never shown.
function explain(resp, inputs, intake, withheld) {
  const rows = resp.programme_output.revised_draft.gantt_rows, windows = inputs.revised.calendar.working_windows;
  const before = Object.fromEntries(inputs.revised.activities.map(function (a) { return [a.id, a.duration_minutes]; }));
  const was = new Map(rows.map(function (r) { return [r.id, r]; })), breaks0 = dayBreaks(rows, before, windows), end0 = last(rows);
  const shown = ((resp.recovery || {}).alternatives || []).filter(function (a) { return a.status === "COMPUTED" && a.programme_output && !withheld(a.strategy_id); });
  const options = shown.map(function (a) {
    const after = Object.assign({}, before), direct = new Set();
    (a.modifications_applied || []).forEach(function (m) { if (m.op === "set_activity_duration") { after[m.activity_id] = m.duration_minutes; direct.add(m.activity_id); } });
    const alt = a.programme_output.gantt_rows, breaks1 = dayBreaks(alt, after, windows), end1 = last(alt), res = a.schedule.cpsat.result, checks = res.capacity_checks || [];
    const declared = intake && (intake.recovery_declarations || []).find(function (d) { return d.strategy_id === a.strategy_id; });
    return { strategy_id: a.strategy_id,
      crew_changes: declared ? declared.crew_changes.map(function (c) {
        return { category: c.category, kind: c.kind, trade: c.trade, before: intake.crew_declarations_HYPOTHETICAL[c.category][c.kind][c.trade], after: c.new_count };
      }) : null,
      working_minutes_before: total(before), working_minutes_after: total(after), working_minutes_saved: total(before) - total(after),
      completion_before: end0, completion_after: end1, completion_earlier_minutes: Math.round((at(end0) - at(end1)) / 60000),
      working_days_before: workingDays(rows), working_days_after: workingDays(alt),
      activities: alt.map(function (r) {
        const o = was.get(r.id), moved = !o || at(o.start) !== at(r.start) || at(o.finish) !== at(r.finish);
        return { activity_id: r.id, effect: direct.has(r.id) ? "CREW_CHANGED" : moved ? "MOVED" : "UNCHANGED", minutes_before: before[r.id], minutes_after: after[r.id],
          start_before: o ? o.start : null, start_after: r.start, finish_before: o ? o.finish : null, finish_after: r.finish };
      }),
      // Waits for the next day that disappear, with the fit after the change.
      day_breaks_removed: Array.from(breaks0.values()).filter(function (x) { return !breaks1.has(x.activity_id); }).map(function (x) {
        const p = alt.find(function (r) { return r.id === x.after; });
        return Object.assign({}, x, { minutes_left_after: leftInWindow(p.finish, windows), minutes_needed_after: after[x.activity_id] });
      }),
      day_breaks_added: Array.from(breaks1.values()).filter(function (x) { return !breaks0.has(x.activity_id); }),
      checks: { programme_validated: res.validated === true, proven_shortest: a.proof === "PROVEN_OPTIMAL", resource_conflicts: (res.resource_conflicts || []).length,
        capacity: checks.length ? (checks.every(function (c) { return c.status === "PASS"; }) ? "PASS" : "FAIL") : "NOT_CHECKED", deadline: (inputs.revised.deadlines || []).length ? "DECLARED" : "NOT_DECLARED" } };
  });
  options.forEach(function (x) { x.same_completion_as = options.filter(function (y) { return y !== x && at(y.completion_after) === at(x.completion_after); }).map(function (y) { return y.strategy_id; }); });
  return { basis: "READ_FROM_STORED_PROGRAMMES", window_minutes: windows.length ? clock(windows[0].end) - clock(windows[0].start) : null, options: options };
}

module.exports = { explain, dayBreaks };
