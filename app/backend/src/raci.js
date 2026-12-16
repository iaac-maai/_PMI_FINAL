"use strict";
// RACI matrix of the current comparison. Roles, letters, levels, completeness rule and append-only history follow the recovered C02-R2 application
// (project_memory.py c93fd9a2…1072). No assignment is proposed or filled in: R1 states no responsible party, and the C02-R2 template was never approved.
// Nothing here changes findings, approvals, programmes, costs or recovery options.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const ROLES = ["Client", "Architect", "Structural engineer", "MEP engineer", "Quantity surveyor", "Contractor", "Project manager", "BIM coordinator", "Facilities manager"];
const LETTERS = ["R", "A", "C", "I"];
const LEVELS = ["requirement_type", "activity", "stage"];
const STATUSES = ["proposed", "assigned", "in_review", "completed", "dismissed"];
const RIBA = ["Strategic Definition", "Preparation and Briefing", "Concept Design", "Spatial Coordination", "Technical Design", "Manufacturing and Construction", "Handover", "Use"];
const NOTICE = "Draft responsibilities entered in this application. Names are recorded as typed. They are not appointments, contracts or approvals.";
const no = function (status, code) { return { ok: false, status: status, reason_code: code }; };
const sha = function (t) { return crypto.createHash("sha256").update(t).digest("hex"); };
const uniq = function (l) { return Array.from(new Set(l)); };
const earliest = function (l) { return l.filter(Boolean).sort(function (a, b) { return Date.parse(a) - Date.parse(b); })[0] || null; };
const file = function (storeDir, projectId) { return path.join(storeDir, projectId, "raci", "assignments.jsonl"); };

// The log is the record; the matrix is always rebuilt from it. A changed or missing line breaks the chain and nothing is shown or accepted.
function readLog(storeDir, projectId) {
  const p = file(storeDir, projectId);
  if (!fs.existsSync(p)) return [];
  let prev = "";
  return fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map(function (line) {
    const e = JSON.parse(line), h = e.entry_sha256, body = Object.assign({}, e);
    delete body.entry_sha256;
    if (e.prev_sha256 !== prev || sha(JSON.stringify(body)) !== h) throw new Error("RACI_HISTORY_INVALID");
    prev = h;
    return e;
  });
}

// Stage responsibilities belong to the project; requirement and activity responsibilities belong to one comparison.
const keyOf = function (e) { return [e.level === "stage" ? "" : e.assessment_id, e.level, e.item_key].join("|"); };
function state(log) {
  const m = new Map();
  log.forEach(function (e) {
    const k = keyOf(e), s = m.get(k) || { level: e.level, item_key: e.item_key, assessment_id: e.level === "stage" ? null : e.assessment_id, cells: {}, review_status: "proposed" };
    if (e.kind === "ASSIGNMENT") { if (e.new_letter) s.cells[e.role] = e.new_letter; else delete s.cells[e.role]; } else s.review_status = e.new_status;
    s.updated_utc = e.recorded_utc;
    m.set(k, s);
  });
  return m;
}
function check(cells) {
  const n = function (l) { return Object.values(cells).filter(function (v) { return v === l; }).length; }, problems = [];
  if (!Object.keys(cells).length) return { assignment_status: "UNASSIGNED", problems: ["not assigned"] };
  if (!n("R")) problems.push("no Responsible role");
  if (n("A") !== 1) problems.push(n("A") ? n("A") + " Accountable roles (exactly one is required)" : "no Accountable role");
  return { assignment_status: problems.length ? "INCOMPLETE" : "COMPLETE", problems: problems };
}

// A comparison without a programme has findings but no activities, dates or options.
function findingsOnly(iiView) {
  const found = iiView.result.potential_requirements || [], impacts = iiView.result.riba_impacts || [];
  return { finding_consequences: { activities: [], requirements: uniq(found.map(function (q) { return q.requirement_type; })).sort().map(function (type) {
    const own = found.filter(function (q) { return q.requirement_type === type; }), ids = new Set(own.map(function (q) { return q.requirement_id; }));
    return { requirement_type: type, description: own[0].description, disciplines: uniq(own.map(function (q) { return q.discipline; }).filter(Boolean)), count: own.length, activities: [], unlinked: own.length,
      riba_stages: uniq(impacts.filter(function (i) { return ids.has(i.requirement_id); }).map(function (i) { return i.riba_stage; })).sort(), approval_status: uniq(own.map(function (q) { return q.approval_status; })) };
  }) }, result: {} };
}

// Rows from the saved findings and the two stored programmes. view: client view of the result; iiView: saved findings.
function rowsOf(view, iiView) {
  const fc = view.finding_consequences, gantt = function (p) { return new Map(p && p.gantt ? p.gantt.rows.map(function (r) { return [r.id, r]; }) : []); };
  const rev = gantt(view.result.revised), prop = gantt(view.result.proposed_updated_programme);
  const activity = function (id) { const r = rev.get(id), p = prop.get(id); return { activity_id: id, revised_start: r ? r.start : null, proposed_start: p ? p.start : null }; };
  // A later proposed start does not postpone a review: the option is not approved.
  const dates = function (acts) {
    const r = earliest(acts.map(function (a) { return a.revised_start; })), p = earliest(acts.map(function (a) { return a.proposed_start; }));
    return { revised: r, proposed: p, review_before: earliest([r, p]) };
  };
  const found = iiView.result.potential_requirements || [], impacts = iiView.result.riba_impacts || [];
  const stagesOf = function (ids) { return uniq(impacts.filter(function (i) { return ids.has(i.requirement_id); }).map(function (i) { return String(i.riba_stage); })).sort(); };
  const requirement = fc.requirements.map(function (q) {
    const own = found.filter(function (x) { return x.requirement_type === q.requirement_type; }), acts = q.activities.map(activity);
    return { level: "requirement_type", item_key: q.requirement_type, label: q.description, disciplines_named_by_rule: q.disciplines, open_requirements: q.count, riba_stages: q.riba_stages.map(String), elements: uniq(own.map(function (x) { return x.global_id; })).sort(),
      activities: acts, review_dates: dates(acts), without_activity: q.unlinked, requirement_status: uniq(own.map(function (x) { return x.requirement_status; })), approval_status: q.approval_status };
  });
  const activities = fc.activities.map(function (a) {
    const types = a.types.map(function (t) { return t.requirement_type; }), own = requirement.filter(function (r) { return types.includes(r.item_key); }), one = [activity(a.activity_id)];
    const linked = new Set((iiView.activity_associations.explicit || []).filter(function (m) { return m.activity_id === a.activity_id; }).map(function (m) { return m.global_id; }));
    const mine = found.filter(function (x) { return linked.has(x.global_id); });
    return { level: "activity", item_key: a.activity_id, label: a.activity_id, disciplines_named_by_rule: a.disciplines, open_requirements: a.open_requirements, requirement_types: types,
      riba_stages: stagesOf(new Set(mine.map(function (x) { return x.requirement_id; }))), elements: uniq(mine.map(function (x) { return x.global_id; })).sort(), activities: one, review_dates: dates(one), critical: a.critical,
      approval_status: uniq(own.flatMap(function (r) { return r.approval_status; })) };
  });
  const stage = RIBA.map(function (name, i) {
    const ids = new Set(impacts.filter(function (x) { return String(x.riba_stage) === String(i); }).map(function (x) { return x.requirement_id; })), mine = found.filter(function (x) { return ids.has(x.requirement_id); });
    return { level: "stage", item_key: String(i), label: "Stage " + i + ": " + name, open_requirements: mine.length, requirement_types: uniq(mine.map(function (x) { return x.requirement_type; })).sort(),
      riba_stages: [String(i)], elements: uniq(mine.map(function (x) { return x.global_id; })).sort(), activities: [], review_dates: null };
  });
  return requirement.concat(activities, stage);
}

function matrix(storeDir, record, loaded, view) {
  if (!view.finding_consequences || !loaded.iiView || !loaded.iiView.result) return no(409, "RACI_FINDINGS_NOT_AVAILABLE");
  let log;
  try { log = readLog(storeDir, record.project_id); } catch (e) { return no(409, "RACI_HISTORY_INVALID"); }
  const st = state(log), id = record.assessment_id, seen = new Set();
  const rows = rowsOf(view, loaded.iiView).map(function (r) {
    const k = keyOf(Object.assign({ assessment_id: id }, r)), s = st.get(k) || { cells: {}, review_status: "proposed" };
    seen.add(k);
    return Object.assign(r, { cells: s.cells, updated_utc: s.updated_utc || null }, check(s.cells), r.level === "requirement_type" ? { review_status: s.review_status } : {});
  });
  const mine = log.filter(function (e) { return e.level === "stage" || e.assessment_id === id; });
  return { ok: true, body: { schema: "pmi-raci/1", status: "OK", project_id: record.project_id, assessment_id: id, response_sha256: loaded.response_sha256, findings_fingerprint: loaded.iiView.revision.fingerprint, programme_status: loaded.programme === false ? "NOT_COMPUTED" : "COMPUTED",
    selected_strategy: view.result.selection ? view.result.selection.selected_strategy || null : null, roles: ROLES, letters: LETTERS, levels: LEVELS, review_statuses: STATUSES,
    rows: rows, saved_for_items_no_longer_present: Array.from(st.entries()).filter(function (e) { return !seen.has(e[0]) && e[1].assessment_id === id && Object.keys(e[1].cells).length; }).map(function (e) { return e[1]; }),
    history: mine.slice().reverse(), notice: NOTICE } };
}

// { kind: "ASSIGNMENT", level, item_key, role, letter, expected_letter, entered_by, response_sha256 }  letter "" clears the cell.
// { kind: "REVIEW_STATUS", level: "requirement_type", item_key, review_status, expected_status, entered_by, basis, response_sha256 }
function record(storeDir, rec, loaded, view, body, nowUtc) {
  const FIELDS = { ASSIGNMENT: ["kind", "level", "item_key", "role", "letter", "expected_letter", "entered_by", "response_sha256"],
    REVIEW_STATUS: ["kind", "level", "item_key", "review_status", "expected_status", "entered_by", "basis", "response_sha256"] };
  if (!body || typeof body !== "object" || Array.isArray(body) || !Object.hasOwn(FIELDS, String(body.kind))) return no(400, "BODY_FIELDS_INVALID");
  const f = FIELDS[body.kind];
  if (Object.keys(body).length !== f.length || !f.every(function (k) { return typeof body[k] === "string" && body[k].length <= 500; })) return no(400, "BODY_FIELDS_INVALID");
  if (body.entered_by.trim().length < 2 || !/\p{L}{2}/u.test(body.entered_by)) return no(400, "ENTERED_BY_INVALID");
  if (body.response_sha256 !== loaded.response_sha256) return no(409, "RACI_RESULT_STALE");
  if (!nowUtc) return no(503, "CLOCK_UNAVAILABLE");
  const m = matrix(storeDir, rec, loaded, view);
  if (!m.ok) return m;
  const row = m.body.rows.find(function (r) { return r.level === body.level && r.item_key === body.item_key; });
  if (!row) return no(404, "RACI_ITEM_NOT_FOUND");
  const e = { kind: body.kind, recorded_utc: nowUtc, entered_by: body.entered_by.trim(), level: row.level, item_key: row.item_key, assessment_id: rec.assessment_id,
    response_sha256: loaded.response_sha256, revised_file_sha256: rec.revised.file_sha256 };
  if (body.kind === "ASSIGNMENT") {
    if (!ROLES.includes(body.role)) return no(400, "RACI_ROLE_INVALID");
    if (body.letter !== "" && !LETTERS.includes(body.letter)) return no(400, "RACI_LETTER_INVALID");
    const old = row.cells[body.role] || "";
    if (old !== body.expected_letter) return no(409, "RACI_CHANGED_ELSEWHERE");
    if (old === body.letter) return no(409, "RACI_NO_CHANGE");
    Object.assign(e, { role: body.role, old_letter: old || null, new_letter: body.letter || null });
  } else {
    if (row.level !== "requirement_type") return no(400, "RACI_STATUS_LEVEL_INVALID");
    if (!STATUSES.includes(body.review_status)) return no(400, "RACI_STATUS_INVALID");
    if (row.review_status !== body.expected_status) return no(409, "RACI_CHANGED_ELSEWHERE");
    if (row.review_status === body.review_status) return no(409, "RACI_NO_CHANGE");
    if (body.basis.trim().length < 10) return no(400, "RACI_REASON_INVALID");
    if (["assigned", "in_review", "completed"].includes(body.review_status) && row.assignment_status !== "COMPLETE") return no(422, "RACI_ASSIGNMENT_INCOMPLETE");
    Object.assign(e, { old_status: row.review_status, new_status: body.review_status, basis: body.basis.trim() });
  }
  const log = readLog(storeDir, rec.project_id), p = file(storeDir, rec.project_id);
  e.prev_sha256 = log.length ? log[log.length - 1].entry_sha256 : "";
  e.entry_sha256 = sha(JSON.stringify(e));
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.appendFileSync(p, JSON.stringify(e) + "\n");
  return matrix(storeDir, rec, loaded, view);
}
module.exports = { findingsOnly, matrix, record, readLog, check, ROLES, LEVELS, STATUSES };
