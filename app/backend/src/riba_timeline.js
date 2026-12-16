"use strict";
// Original, revised and proposed RIBA timelines. The project manager declares all eight stages. Only Stages 3, 4 and 5 are assessed.
// Stages 0 to 2 keep their dates. Stages 6 and 7 keep their length and move when the stage before them moves. Information findings alone never
// give a number of days: Stages 3 and 4 move only by the days the project manager declared for closing open requirements.
const DAY = 86400000, ms = Date.parse;
const iso = function (t) { return new Date(t).toISOString().slice(0, 10); };
const days = function (a, b) { return Math.round((ms(String(b).slice(0, 10)) - ms(String(a).slice(0, 10))) / DAY); };
const add = function (d, n) { return d ? iso(ms(d) + n * DAY) : null; };

// obj: declared objectives. open: number of open requirement types per stage ("3", "4", "5"). from, to: concrete completion of the baseline and of this programme.
function timeline(obj, open, from, to) {
  const out = [];
  let moved = 0, sure = true;
  obj.stages.forEach(function (s, i) {
    const before = out[i - 1], r = { stage: String(i), original: { start: s.start || null, finish: s.finish || null }, start: s.start || null, finish: s.finish || null, start_shift_days: 0, finish_shift_days: 0, status: "DECLARED", over_days: null, causes: [], reason: "" };
    // Link to the stage before: a later finish moves this start only by what the declared gap does not absorb. An overlap is no dependency before Stage 6.
    let shift = 0;
    if (before && moved > 0 && s.start && before.original.finish) {
      const gap = days(before.original.finish, s.start) - 1;
      shift = gap >= 0 ? Math.max(0, moved - gap) : i >= 6 ? moved : 0;
      if (shift) r.causes.push({ kind: "PREVIOUS_STAGE", stage: String(i - 1), days: shift });
      else r.reason = gap >= 0 ? "The gap after Stage " + (i - 1) + " absorbs the delay." : "It overlaps Stage " + (i - 1) + ", so no dependency is declared.";
    }
    if (i < 3) r.reason = "Declared by the project manager. Not assessed.";
    let own = 0;
    if (i === 3 || i === 4) {
      const n = open[String(i)] || 0, d = obj["extra_days_stage_" + i];
      if (!n) { r.status = "ASSESSED"; r.reason = r.reason || "No open information requirement."; }
      else if (d === null) { r.status = "NOT_ASSESSED"; r.reason = n + (n === 1 ? " open requirement type." : " open requirement types.") + " No number of days is declared for closing them, so no delay is calculated."; }
      else { own = d; r.status = "ASSESSED"; r.reason = n + (n === 1 ? " open requirement type." : " open requirement types.") + " " + d + " extra days are declared for closing them."; if (d) r.causes.push({ kind: "OPEN_REQUIREMENTS", days: d }); }
    }
    if (i === 5) {
      const later = Math.max(0, days(from, to)), link = obj.stage_5_follows_concrete;
      if (link === true) { own = later; r.status = "ASSESSED"; r.reason = later ? "The concrete works finish " + later + " days later than in the baseline, and the rest of Stage 5 follows them." : "The concrete works finish no later than in the baseline."; }
      else if (link === false) { r.status = "ASSESSED"; r.reason = "The rest of Stage 5 is declared independent of the concrete works."; }
      else { r.status = "NOT_ASSESSED"; r.reason = "It is not declared whether the rest of Stage 5 follows the concrete works."; }
      if (own) r.causes.push({ kind: "CONCRETE_WORKS", days: own });
      const past = s.finish ? days(s.finish, to) : 0;
      if (past > shift + own) { r.causes = [{ kind: "CONCRETE_PAST_DEADLINE", days: past }]; own = past - shift; r.status = "ASSESSED"; r.reason = "The concrete works alone finish after this stage's deadline."; }
      if (shift) r.reason += " The stage starts " + shift + " days later. Generate the concrete programme again for the new start; its dates are not moved here.";
    }
    r.start_shift_days = shift; r.finish_shift_days = shift + own;
    r.start = add(s.start, shift); r.finish = add(s.finish, shift + own);
    if (s.finish && r.finish_shift_days > 0) r.over_days = r.finish_shift_days;
    if (i >= 6) { r.status = r.finish_shift_days ? "SHIFTED" : sure ? "DECLARED" : "NOT_ASSESSED"; r.reason = r.finish_shift_days ? "Keeps its declared length and moves with Stage " + (i - 1) + "." : sure ? r.reason || "Declared dates, not moved." : "An earlier stage is not assessed, so the declared dates are kept."; }
    if (i >= 3 && i <= 5 && r.status === "NOT_ASSESSED" && s.finish) sure = false;
    moved = r.finish_shift_days;
    out.push(r);
  });
  // The project ends with the handover, or with Stage 5 when no handover is declared.
  const last = [6, 5].map(function (i) { return out[i]; }).find(function (r) { return r.finish; }) || null, target = obj.target_completion || null;
  const finish = { stage: last ? last.stage : null, date: last ? last.finish : null, shift_days: last ? last.finish_shift_days : null, status: "NOT_ASSESSED", over_days: null, reason: "" };
  if (!last) finish.reason = "No deadline is declared for Stage 5 or 6."; else if (!target) finish.reason = "No target completion is declared.";
  else { const n = days(target, last.finish); if (n > 0) { finish.status = "EXCEEDED"; finish.over_days = n; finish.reason = "Stage " + last.stage + " ends after the target completion."; } else if (sure) { finish.status = "WITHIN"; finish.reason = "Stage " + last.stage + " ends by the target completion, with the declared stage lengths and links."; } else finish.reason = "An earlier stage is not assessed."; }
  return { stages: out, assessed_stages: ["3", "4", "5"], project_finish: finish };
}
module.exports = { timeline };
