"use strict";
// Operator command (not an HTTP route). Takes a delivered folder into the records of one saved comparison:
//   node src/import_scheduling_delivery.js <project_id> <CMP-id> <folder> "<executed by>"
// Reads only: activity_record.csv, explicit_map.json, the programme inputs (scheduling_inputs.json, or baseline_programme.json with
// revised_programme.json and optional recovery_strategies.json), response.json (or actual_response.json), selection_outputs/*.json.
// Programme inputs are checked and stored for the scheduling route. Nothing is computed here.
// The registers are stored first and Information Intelligence is refreshed, then the response must bind to that refreshed assessment.
const fs = require("node:fs");
const path = require("node:path");
const store = require("./scheduling_result_store.js");
const ifcCompare = require("./ifc_compare.js");
const ifcStore = require("./ifc_store.js");
const ii = require("./ii_integration.js");

function registerProblems(dir, record) {
  const recPath = path.join(dir, "activity_record.csv"), mapPath = path.join(dir, "explicit_map.json");
  if (!fs.existsSync(recPath)) return ["activity_record.csv is missing"];
  const names = store.activityNames(dir), known = new Set(Object.keys(names));
  if (!known.size) return ["activity_record.csv needs one row per activity with the columns id, activity, predecessors, quantity_types"];
  if (!fs.existsSync(mapPath)) return [];
  const rows = JSON.parse(fs.readFileSync(mapPath, "utf8"));
  const gids = new Set(record.result.rows.map(function (r) { return r.global_id; }));
  const out = [];
  (Array.isArray(rows) ? rows : []).forEach(function (m, i) {
    if (!m || !m.provenance) out.push("mapping " + i + " has no provenance");
    else if (!gids.has(m.global_id)) out.push("GlobalId not in this comparison: " + m.global_id);
    else if (!known.has(m.activity_id)) out.push("unknown activity: " + m.activity_id);
  });
  return Array.isArray(rows) ? out : ["explicit_map.json is not a list"];
}

// Programme inputs of exactly this project and revision pair, hypothetical throughout (the only scope the bridge admits).
function readProgrammes(dir, projectId, record) {
  const has = function (n) { return fs.existsSync(path.join(dir, n)); };
  const rd = function (n) { return JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")); };
  let src = null;
  if (has("scheduling_inputs.json")) src = rd("scheduling_inputs.json");
  else if (has("baseline_programme.json") && has("revised_programme.json")) src = { baseline: rd("baseline_programme.json"), revised: rd("revised_programme.json"), recovery_strategies: has("recovery_strategies.json") ? rd("recovery_strategies.json") : undefined };
  if (!src) return { inputs: null, problems: [] };
  const problems = [], known = new Set(Object.keys(store.activityNames(dir)));
  [["baseline", record.baseline], ["revised", record.revised]].forEach(function (x) {
    const p = src[x[0]], n = x[0] + " programme: ";
    if (!p || typeof p !== "object" || !Array.isArray(p.activities) || !p.activities.length) return problems.push(n + "no activities");
    if (p.role !== x[0]) problems.push(n + "role is " + p.role);
    if (p.project_id !== projectId) problems.push(n + "project_id is " + p.project_id + ", expected " + projectId);
    if (p.revision_id !== x[1].revision_id) problems.push(n + "revision_id is " + p.revision_id + ", expected " + x[1].revision_id);
    p.activities.forEach(function (a) { if (!known.has(a.id) && !known.has(a.work_package_of)) problems.push(n + "activity not in activity_record.csv: " + a.id); });
    const states = [p.calendar].concat(Object.values(p.resources || {}), p.activities).map(function (v) { return v && v.input_state; });
    if (states.some(function (v) { return v !== "hypothetical_fixture"; })) problems.push(n + "an input is not marked hypothetical_fixture");
  });
  if (src.controlled_case_id) problems.push("controlled_case_id is not admitted");
  const inputs = { input_provenance: src.input_provenance || { kind: "delivered hypothetical programme inputs" }, baseline: src.baseline, revised: src.revised };
  if (src.recovery_strategies) inputs.recovery_strategies = src.recovery_strategies;
  return { inputs: inputs, problems: problems };
}

async function importDelivery(storeDir, packageRoot, projectId, assessmentId, folder, executedBy, nowUtc, sourceClass) {
  const a = ifcCompare.readAssessment(storeDir, projectId, assessmentId);
  if (!a.ok) return { ok: false, reason_code: a.reason_code };
  if (ifcStore.comparisonCurrency(storeDir, projectId, a.record, ifcCompare.ENGINE_SHAS).state !== "CURRENT") return { ok: false, reason_code: "COMPARISON_NOT_CURRENT" };
  let problems, prog = { inputs: null, problems: [] };
  try {
    problems = registerProblems(folder, a.record);
    if (!problems.length) { prog = readProgrammes(folder, projectId, a.record); problems = prog.problems; }
  } catch (e) { problems = ["a delivered file could not be read: " + e.message]; }
  if (problems.length) return { ok: false, reason_code: "REGISTER_REFUSED", problems: problems.slice(0, 20), problem_count: problems.length };
  const dir = store.resultDir(storeDir, projectId, assessmentId);
  fs.mkdirSync(dir, { recursive: true });
  ["activity_record.csv", "explicit_map.json", "assumptions_and_mapping_summary.json"].forEach(function (n) {
    fs.rmSync(path.join(dir, n), { force: true });
    if (fs.existsSync(path.join(folder, n))) fs.copyFileSync(path.join(folder, n), path.join(dir, n));
  });
  // Inputs of an earlier delivery never stay beside new registers.
  const inputsPath = path.join(storeDir, projectId, "scheduling_inputs.json");
  fs.rmSync(inputsPath, { force: true });
  if (prog.inputs) fs.writeFileSync(inputsPath, JSON.stringify(prog.inputs));
  const r = await ii.readInformationIntelligence(storeDir, projectId, assessmentId, { packageRoot: packageRoot });
  if (r.httpStatus !== 200 || r.body.view_status !== "OK") return { ok: false, reason_code: "II_REFRESH_FAILED", detail: r.body };
  const done = { ok: true, ii_fingerprint: r.body.view.revision.fingerprint, explicit: r.body.view.activity_associations.explicit.length, unresolved: r.body.view.activity_associations.unresolved.length,
    programme_inputs: prog.inputs ? "STORED" : "NOT_SUPPLIED", response: "NOT_SUPPLIED" };
  const file = ["response.json", "actual_response.json"].map(function (n) { return path.join(folder, n); }).find(fs.existsSync);
  if (!file) return done;
  const resp = JSON.parse(fs.readFileSync(file, "utf8"));
  const s = store.saveResponse(storeDir, projectId, a.record, resp, r.body.view, { source_class: sourceClass || "EXTERNAL_ORCHESTRATION_RUN", executed_by: executedBy, received_utc: nowUtc });
  if (!s.ok) return Object.assign(done, { ok: false, reason_code: s.reason_code });
  done.response = s.response_sha256;
  done.selection_outputs = importSelections(folder, dir, resp);
  return done;
}

// Concrete-only delivery: builder output, and response.json with selection_outputs when the programmes have been computed.
// Uses the saved Information Intelligence assessment as it is. Nothing is recomputed. provenance_note.txt (optional) is kept with the result.
async function importConcrete(storeDir, packageRoot, projectId, assessmentId, folder, executedBy, nowUtc) {
  const a = ifcCompare.readAssessment(storeDir, projectId, assessmentId);
  if (!a.ok) return { ok: false, reason_code: a.reason_code };
  if (ifcStore.comparisonCurrency(storeDir, projectId, a.record, ifcCompare.ENGINE_SHAS).state !== "CURRENT") return { ok: false, reason_code: "COMPARISON_NOT_CURRENT" };
  const i = require("./concrete_programme.js").importInputs(storeDir, projectId, a.record, folder);
  if (!i.ok) return i;
  const done = { ok: true, scope: "CONCRETE_ONLY", response: "NOT_SUPPLIED", selection_outputs: [] };
  if (!fs.existsSync(path.join(folder, "response.json"))) return done;
  const r = await ii.readInformationIntelligence(storeDir, projectId, assessmentId, { packageRoot: packageRoot, persistedOnly: true });
  if (r.httpStatus !== 200) return Object.assign(done, { ok: false, reason_code: r.body.reason_code });
  const resp = JSON.parse(fs.readFileSync(path.join(folder, "response.json"), "utf8"));
  const notePath = path.join(folder, "provenance_note.txt"), note = fs.existsSync(notePath) ? fs.readFileSync(notePath, "utf8").trim() : null;
  const s = store.saveResponse(storeDir, projectId, a.record, resp, r.body.view, { source_class: "EXTERNAL_ORCHESTRATION_RUN", executed_by: executedBy, received_utc: nowUtc, note: note }, "concrete");
  if (!s.ok) return Object.assign(done, { ok: false, reason_code: s.reason_code });
  done.response = s.response_sha256;
  done.selection_outputs = importSelections(folder, i.dir, resp);
  return done;
}

function importSelections(folder, dir, resp) {
  const out = path.join(dir, "selection_outputs"), src = path.join(folder, "selection_outputs"), list = [];
  fs.rmSync(out, { recursive: true, force: true });
  (fs.existsSync(src) ? fs.readdirSync(src) : []).filter(function (n) { return /^[A-Za-z0-9_-]{1,64}\.json$/.test(n); }).forEach(function (n) {
    const id = n.slice(0, -5), o = JSON.parse(fs.readFileSync(path.join(src, n), "utf8"));
    const p = store.selectionProblem(o, resp, id);
    if (!p) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, n), JSON.stringify(o)); }
    list.push(id + ": " + (p || "stored"));
  });
  return list;
}

if (require.main === module) {
  const a = process.argv.slice(2), concrete = a[0] === "--concrete";
  if (concrete) a.shift();
  if (a.length !== 4) { console.error('usage: import_scheduling_delivery.js [--concrete] <project_id> <CMP-id> <folder> "<executed by>"'); process.exit(2); }
  (concrete ? importConcrete : importDelivery)(process.env.PMI_IFC_STORE_DIR || ifcStore.DEFAULT_IFC_STORE, path.join(__dirname, "..", "vendor", "ii_r1"), a[0], a[1], path.resolve(a[2]), a[3], new Date().toISOString())
    .then(function (r) { console.log(JSON.stringify(r, null, 1)); process.exit(r.ok ? 0 : 1); });
}
module.exports = { importDelivery, importConcrete, registerProblems };
