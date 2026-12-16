"use strict";
// Stored scheduling results for one saved comparison. No solver, CPM or CP-SAT runs here.
//   <store>/<project>/scheduling/<CMP-id>/response.json          raw orchestration response (R01.1.1), kept verbatim
//                                         provenance.json        { schema, source_class, executed_by, received_utc, response_sha256 }
//                                         selection_outputs/<strategy_id>.json   optional recorded select_strategy outputs
//                                         selection.json         the explicit selection made in this application
//                                         selection_audit.jsonl  one line per selection, both scopes, only ever appended to
//                                         activity_record.csv, explicit_map.json  optional II project records (ii_integration.js)
// A response is offered only if it names this project, this revision pair and the Information Intelligence assessment that is
// current for this comparison (its fingerprint covers both IFC hashes, the comparison and the activity records).
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { isDeepStrictEqual } = require("node:util");
const map = require("./scheduling_response_map.js");

const SCHEMA = "pmi-scheduling-provenance/1";
const FIXTURE = "SYNTHETIC_INTERFACE_FIXTURE";
const SOURCES = ["LOCAL_BRIDGE_RUN", "EXTERNAL_ORCHESTRATION_RUN", FIXTURE];
const WITHHELD = new Map([["MS-REC-C", "clearance not established"]]);
const isWithheld = function (id) { return WITHHELD.has(id); };
const STRATEGY_RE = /^[A-Za-z0-9_-]{1,64}$/;
const sha = function (b) { return crypto.createHash("sha256").update(b).digest("hex"); };
const no = function (status, reason_code) { return { ok: false, status: status, reason_code: reason_code }; };
// scope "" = declared whole-building stages. scope "concrete" = concrete-only activities calculated from the IFC volumes. The two sets are
// kept apart: own folder, own inputs, own selection.
const SCOPES = ["", "concrete"];
const resultDir = function (storeDir, projectId, assessmentId, scope) {
  if (!SCOPES.includes(scope || "")) throw new Error("unknown scheduling scope");
  return path.join(storeDir, projectId, "scheduling", assessmentId, scope || "");
};
const inputsPath = function (storeDir, projectId, assessmentId, scope) {
  const own = path.join(resultDir(storeDir, projectId, assessmentId, scope), "scheduling_inputs.json");
  return scope || fs.existsSync(own) ? own : path.join(storeDir, projectId, "scheduling_inputs.json");
};

function writeAtomic(target, text) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target + ".tmp", text);
  fs.renameSync(target + ".tmp", target);
}
function readJson(p) { return JSON.parse(fs.readFileSync(p, "utf8")); }

function rowsValid(rows) {
  if (!Array.isArray(rows) || !rows.length) return false;
  const ids = new Set();
  const span = function (a, b) { const s = Date.parse(a), f = Date.parse(b); return Number.isFinite(s) && Number.isFinite(f) && f >= s; };
  for (const r of rows) {
    if (!r || typeof r.id !== "string" || !r.id || ids.has(r.id) || !span(r.start, r.finish)) return false;
    ids.add(r.id);
    if (!Array.isArray(r.segments) || !r.segments.every(function (g) { return Array.isArray(g) && g.length === 2 && span(g[0], g[1]); })) return false;
  }
  return rows.every(function (r) { return Array.isArray(r.predecessors) && r.predecessors.every(function (p) { return ids.has(p); }); });
}

// Same canonical form as the orchestration's own input fingerprint: compact JSON, sorted keys, SHA-256.
function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canonical(v[k]); }).join(",") + "}";
  return JSON.stringify(v);
}
// The imported programme inputs of this exact revision pair, or null.
function storedInputs(storeDir, projectId, record, scope) {
  try {
    const i = readJson(inputsPath(storeDir, projectId, record.assessment_id, scope));
    return i.baseline.revision_id === record.baseline.revision_id && i.revised.revision_id === record.revised.revision_id ? i : null;
  } catch (e) { return null; }
}
function iiBoundInRun(resp, iiView) {
  const ii = resp.information_intelligence || {}, fp = ii.identities && ii.identities.ii_revision_fingerprint;
  return !!(ii.context_binding && ii.context_binding.status === "BOUND" && fp && iiView && iiView.revision && fp === iiView.revision.fingerprint);
}

// Returns null when the response belongs to this comparison, else a refusal code.
// Two accepted bases: the run itself was bound to the current Information Intelligence assessment; or its input fingerprints equal
// the programmes imported here, in which case the findings are linked by activity id afterwards (they never change a programme).
function bindingProblem(resp, projectId, record, iiView, inputs) {
  if (!resp || typeof resp !== "object" || resp.status !== "COMPUTED_DRAFT") return "SCHEDULING_RESPONSE_NOT_COMPUTED";
  if (resp.approval_status !== "NOT_APPROVED") return "SCHEDULING_APPROVAL_STATE_INVALID";
  if (resp.project_id !== projectId) return "SCHEDULING_PROJECT_MISMATCH";
  if (!["", "MS-ASSESS-", "MS-ACTUAL-", "CONC-ASSESS-", "CONC-ACTUAL-", "MS-QDF-"].some(function (p) { return resp.assessment_id === p + record.assessment_id; })) return "SCHEDULING_COMPARISON_MISMATCH";
  if (resp.baseline_revision_id !== record.baseline.revision_id || resp.revised_revision_id !== record.revised.revision_id) return "SCHEDULING_REVISION_MISMATCH";
  const ii = resp.information_intelligence || {};
  const bound = ii.context_binding && ii.context_binding.status;
  const fp = ii.identities && ii.identities.ii_revision_fingerprint;
  const current = iiView && iiView.status === "OK" && iiView.revision && iiView.revision.fingerprint;
  const sameInputs = inputs && resp.input_fingerprints && resp.input_fingerprints.baseline === sha(canonical(inputs.baseline)) &&
    resp.input_fingerprints.revised === sha(canonical(inputs.revised));
  if (inputs && !sameInputs) return "SCHEDULING_INPUTS_MISMATCH";
  if (ii.status === "INCOMPATIBLE_CONTEXT" || bound === "INCOMPATIBLE") return "SCHEDULING_II_INCOMPATIBLE";
  if (!current) return "SCHEDULING_II_STALE";
  if (!sameInputs) {
    if (bound !== "BOUND" || !fp) return "SCHEDULING_II_NOT_BOUND";
    if (fp !== current) return "SCHEDULING_II_STALE";
  }
  if (iiView.revision.baseline_sha256 !== record.baseline.file_sha256 || iiView.revision.revised_sha256 !== record.revised.file_sha256) return "SCHEDULING_II_STALE";
  const po = resp.programme_output || {};
  if (!po.baseline || !po.revised_draft || !rowsValid(po.baseline.gantt_rows) || !rowsValid(po.revised_draft.gantt_rows)) return "SCHEDULING_PROGRAMME_INVALID";
  return null;
}

// Selection log. It lies beside the comparison's result, not in the "concrete" folder, because an import replaces that folder.
const auditPath = function (storeDir, projectId, assessmentId) { return path.join(resultDir(storeDir, projectId, assessmentId), "selection_audit.jsonl"); };
const auditEntry = function (s, scope, origin) {
  return { recorded_utc: s.selected_utc, scope: scope ? "CONCRETE_ONLY" : "WHOLE_BUILDING", strategy_id: s.strategy_id, selected_by: s.selected_by,
    basis: s.basis, response_sha256: s.response_sha256, origin: origin };
};
const auditKey = function (e) { return [e.scope, e.recorded_utc, e.strategy_id, e.response_sha256].join("|"); };
// { entries (newest first), complete }. A line that cannot be read makes the history incomplete; it is never guessed.
function selectionHistory(storeDir, projectId, assessmentId, scope) {
  const p = auditPath(storeDir, projectId, assessmentId), out = { entries: [], complete: true };
  if (fs.existsSync(p)) fs.readFileSync(p, "utf8").split("\n").filter(Boolean).forEach(function (line) {
    try { out.entries.push(JSON.parse(line)); } catch (e) { out.complete = false; }
  });
  out.entries = out.entries.filter(function (e) { return e.scope === (scope ? "CONCRETE_ONLY" : "WHOLE_BUILDING"); });
  // A selection saved before the log existed has no event. It is returned as what it is: a saved selection.
  try {
    const s = readJson(path.join(resultDir(storeDir, projectId, assessmentId, scope), "selection.json")), e = auditEntry(s, scope, "SAVED_SELECTION");
    if (!out.entries.some(function (x) { return auditKey(x) === auditKey(e); })) out.entries.push(e);
  } catch (e) { if (e.code !== "ENOENT") out.complete = false; }
  out.entries.sort(function (a, b) { return String(a.recorded_utc) < String(b.recorded_utc) ? 1 : -1; });
  return out;
}
// Before a saved selection is replaced or removed, one without a log line is written to the log.
function keepSavedSelection(storeDir, projectId, assessmentId, scope) {
  selectionHistory(storeDir, projectId, assessmentId, scope).entries.filter(function (e) { return e.origin === "SAVED_SELECTION"; }).forEach(function (e) {
    const p = auditPath(storeDir, projectId, assessmentId);
    if (!fs.existsSync(p) || !fs.readFileSync(p, "utf8").includes(JSON.stringify(e))) fs.appendFileSync(p, JSON.stringify(e) + "\n");
  });
}

function saveResponse(storeDir, projectId, record, resp, iiView, prov, scope) {
  const inputs = storedInputs(storeDir, projectId, record, scope);
  if (scope && !inputs) return no(422, "SCHEDULING_INPUTS_MISSING"); // a concrete-only result is accepted only for its own imported programmes
  const problem = bindingProblem(resp, projectId, record, iiView, inputs);
  if (problem) return no(422, problem);
  if (!prov || !SOURCES.includes(prov.source_class) || !prov.executed_by) return no(422, "SCHEDULING_PROVENANCE_INVALID");
  const dir = resultDir(storeDir, projectId, record.assessment_id, scope);
  const text = JSON.stringify(resp);
  // A new response invalidates the earlier selection: it named another result.
  keepSavedSelection(storeDir, projectId, record.assessment_id, scope);
  fs.rmSync(path.join(dir, "selection.json"), { force: true });
  writeAtomic(path.join(dir, "response.json"), text);
  writeAtomic(path.join(dir, "provenance.json"), JSON.stringify(Object.assign({}, prov, { schema: SCHEMA, response_sha256: sha(text) })));
  return { ok: true, response_sha256: sha(text) };
}

// A result computed here keeps the findings it was computed with in its own folder. Decided by its provenance, so a missing folder is refused later.
function isGenerated(dir) { try { return !!readJson(path.join(dir, "provenance.json")).generation.findings_fingerprint; } catch (e) { return false; } }
function hasResponse(storeDir, projectId, assessmentId, scope) {
  return fs.existsSync(path.join(resultDir(storeDir, projectId, assessmentId, scope), "response.json"));
}

function loadResponse(storeDir, projectId, record, iiView, scope) {
  const dir = resultDir(storeDir, projectId, record.assessment_id, scope);
  let bytes, resp, prov;
  try { bytes = fs.readFileSync(path.join(dir, "response.json")); resp = JSON.parse(bytes.toString("utf8")); prov = readJson(path.join(dir, "provenance.json")); }
  catch (e) { return no(409, "SCHEDULING_RESULT_UNREADABLE"); }
  if (prov.schema !== SCHEMA || !SOURCES.includes(prov.source_class) || prov.response_sha256 !== sha(bytes)) return no(409, "SCHEDULING_PROVENANCE_INVALID");
  if (prov.source_class === FIXTURE && process.env.PMI_ALLOW_INTERFACE_FIXTURES !== "1") return no(403, "INTERFACE_FIXTURE_NOT_ALLOWED");
  const inputs = storedInputs(storeDir, projectId, record, scope);
  if (scope && !inputs) return no(409, "SCHEDULING_INPUTS_MISSING");
  const problem = bindingProblem(resp, projectId, record, iiView, inputs);
  if (problem) return no(409, problem);
  return { ok: true, storeDir: storeDir, projectId: projectId, assessmentId: record.assessment_id, scope: scope || "", inputs: inputs, iiView: iiView, response: resp, provenance: prov, response_sha256: prov.response_sha256, dir: dir };
}

// A select_strategy output is accepted only if it is exactly the evaluated alternative of the stored response.
function selectionProblem(out, resp, strategyId) {
  if (!out || out.status !== "SELECTED" || out.selected_strategy !== strategyId) return "SELECTION_OUTPUT_INVALID";
  const p = out.proposed_updated_programme;
  const alt = ((resp.recovery || {}).alternatives || []).find(function (a) { return a.strategy_id === strategyId; });
  if (!p || !alt || alt.status !== "COMPUTED" || !alt.programme_output) return "SELECTION_OUTPUT_INVALID";
  if (p.overwrites_existing_programme !== false || p.approval_status !== "NOT_APPROVED" || p.strategy_id !== strategyId) return "SELECTION_OUTPUT_INVALID";
  if (p.input_fingerprint_sha256 !== alt.input_fingerprint_sha256 || !isDeepStrictEqual(p.derived_from, alt.derived_from) ||
      !isDeepStrictEqual(p.gantt_rows, alt.programme_output.gantt_rows) || !rowsValid(p.gantt_rows)) return "SELECTION_OUTPUT_MISMATCH";
  return null;
}

function loadSelection(loaded) {
  const p = path.join(loaded.dir, "selection.json");
  if (!fs.existsSync(p)) return null;
  try {
    const s = readJson(p);
    if (WITHHELD.has(s.strategy_id)) return null;
    if (s.response_sha256 !== loaded.response_sha256 || selectionProblem(s.output, loaded.response, s.strategy_id)) return null;
    return s;
  } catch (e) { return null; }
}

// Explicit selection. Client supplies strategy, name, basis and the result hash it was looking at; every binding is server-derived.
async function select(loaded, body, invoke, nowUtc) {
  const keys = ["strategy_id", "selected_by", "basis", "response_sha256"];
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 4 ||
      !keys.every(function (k) { return typeof body[k] === "string" && body[k].trim() && body[k].length <= 1000; })) return no(400, "BODY_FIELDS_INVALID");
  if (!STRATEGY_RE.test(body.strategy_id)) return no(400, "STRATEGY_ID_INVALID");
  if (WITHHELD.has(body.strategy_id)) return no(403, "STRATEGY_WITHHELD");
  // The name is recorded as typed; nothing here proves who typed it. These checks only refuse an empty or meaningless entry.
  const meaningful = function (v, min) { return v.trim().length >= min && /\p{L}{2}/u.test(v); };
  if (!meaningful(body.selected_by, 2)) return no(400, "SELECTED_BY_INVALID");
  if (!meaningful(body.basis, 10)) return no(400, "SELECTION_REASON_INVALID");
  if (body.response_sha256 !== loaded.response_sha256) return no(409, "SELECTION_RESULT_STALE");
  const resp = loaded.response;
  const alt = ((resp.recovery || {}).alternatives || []).find(function (a) { return a.strategy_id === body.strategy_id; });
  if (!alt) return no(404, "STRATEGY_NOT_EVALUATED");
  if (alt.status !== "COMPUTED") return no(422, "STRATEGY_NOT_COMPUTED");
  const r = await invoke("select", { response: resp, selection: {
    strategy_id: body.strategy_id, selected_by: body.selected_by.trim(), basis: body.basis.trim(),
    expected_input_fingerprints: resp.input_fingerprints, expected_project_id: resp.project_id,
    expected_revisions: { baseline: resp.baseline_revision_id, revised: resp.revised_revision_id },
    expected_strategy_fingerprint: alt.input_fingerprint_sha256,
  } });
  let output, source;
  if (r.kind === "RESULT") { output = r.value; source = "LOCAL_BRIDGE_RUN"; }
  else if (r.kind === "DISABLED" || r.kind === "CONFIG_MISSING") {
    // The selection runtime is not enabled here. Only an output already recorded with this result may be used.
    const p = path.join(loaded.dir, "selection_outputs", body.strategy_id + ".json");
    if (!fs.existsSync(p)) return no(503, "SELECTION_RUNTIME_NOT_ADMITTED");
    try { output = readJson(p); } catch (e) { return no(409, "SELECTION_OUTPUT_INVALID"); }
    source = loaded.provenance.source_class;
  } else return no(503, r.reason_code || "SELECTION_FAILED");
  const problem = selectionProblem(output, resp, body.strategy_id);
  if (problem) return no(422, problem);
  const rec = { strategy_id: body.strategy_id, selected_by: body.selected_by.trim(), basis: body.basis.trim(), selected_utc: nowUtc,
    response_sha256: loaded.response_sha256, output_source: source, output: output };
  const log = auditPath(loaded.storeDir, loaded.projectId, loaded.assessmentId);
  keepSavedSelection(loaded.storeDir, loaded.projectId, loaded.assessmentId, loaded.scope);
  const before = fs.existsSync(log) ? fs.statSync(log).size : 0;
  fs.appendFileSync(log, JSON.stringify(auditEntry(rec, loaded.scope, "AUDIT_LOG")) + "\n");
  // The log never names a selection that was not saved.
  try { writeAtomic(path.join(loaded.dir, "selection.json"), JSON.stringify(rec)); } catch (e) { fs.truncateSync(log, before); throw e; }
  return { ok: true, selection: rec };
}

// Activity names come only from the delivered activity record of this comparison (columns id, activity).
function activityNames(dir) {
  const p = path.join(dir, "activity_record.csv");
  if (!fs.existsSync(p)) return {};
  const rows = fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean).map(function (line) {
    const out = []; let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
    }
    return out.concat(cur);
  });
  const head = rows.shift() || [], i = head.indexOf("id"), n = head.indexOf("activity");
  if (new Set(rows.map(function (r) { return r[i]; })).size !== rows.length) return {}; // repeated ids: not an activity list
  return i < 0 || n < 0 ? {} : Object.fromEntries(rows.map(function (r) { return [r[i], r[n]]; }));
}

// Concrete-only activities have their own element links. Saved findings are joined to them by the GlobalId each requirement names.
function concreteInformation(iiView, explicit) {
  // An element cast in parts has several activities. Its findings are placed once, on the first part.
  const act = new Map();
  explicit.slice().sort(function (a, b) { return a.activity_id < b.activity_id ? -1 : 1; }).forEach(function (m) { if (!act.has(m.global_id)) act.set(m.global_id, m.activity_id); });
  // Findings computed for these activities already name their own activity, one entry per part.
  const known = new Set(explicit.map(function (m) { return m.activity_id; }));
  const req = new Map((iiView.result.potential_requirements || []).map(function (q) { return [q.requirement_id, q.global_id]; }));
  return map.mapInformation({ status: "CLASSIFIED", context_binding: { status: "LINKED_AFTER_COMPUTATION" }, label: null, confirmed: explicit,
    requirements: { items: iiView.result.potential_requirements || [] },
    riba_impacts: (iiView.result.riba_impacts || []).map(function (r) { return Object.assign({}, r, { activity_id: known.has(r.activity_id) ? r.activity_id : act.get(req.get(r.requirement_id)) || null }); }) });
}

// Declared cost of each activity, from the imported programmes. Null = the programme declares
// no cost for that activity. Offered only if the declared parts add up to the totals of the computed result.
function activityCosts(inputs, cost) {
  if (!inputs || !cost) return null;
  const out = {};
  for (const s of ["baseline", "revised"]) {
    const acts = inputs[s].activities;
    const eur = function (a) { return Number.isFinite(a.reference_cost_eur) ? a.reference_cost_eur : null; };
    if (!(Math.abs(acts.reduce(function (t, a) { return t + eur(a); }, 0) - cost[s + "_total_eur"]) < 0.01)) return null;
    out[s] = Object.fromEntries(acts.map(function (a) { return [a.id, eur(a)]; }));
  }
  return out;
}

// A concrete recovery option changes crews and durations. If it declares no cost, the engine's difference of 0 only repeats the revised
// total: the cost effect is unknown, so it is reported as unavailable and never as "no extra cost".
function withoutUndeclaredCosts(recovery, strategies) {
  const declared = new Set((strategies || []).filter(function (s) {
    return (s.modifications || []).some(function (m) { return Object.keys(m).some(function (k) { return /cost/i.test(k); }); });
  }).map(function (s) { return s.strategy_id; }));
  const none = { status: "UNAVAILABLE", reason_code: "RECOVERY_COST_NOT_DECLARED", scope: "crew cost not declared", baseline_total_eur: map.NOT_AVAILABLE,
    revised_total_eur: map.NOT_AVAILABLE, difference_eur: map.NOT_AVAILABLE, carbon_status: map.NOT_ASSESSED };
  return Object.assign({}, recovery, { alternatives: recovery.alternatives.map(function (a) {
    return declared.has(a.strategy_id) ? a : Object.assign({}, a, { cost_impact_vs_baseline: none, cost_impact_vs_revised: none });
  }) });
}

function explainRecovery(loaded) {
  let intake = null;
  try { intake = readJson(path.join(loaded.dir, "generation_intake.json")); } catch (e) { intake = null; } // imported result: crews are not recorded
  try { return require("./recovery_explanation.js").explain(loaded.response, loaded.inputs, intake, isWithheld); } catch (e) { return null; }
}

function findingConsequences(loaded) {
  try { return require("./finding_consequences.js").consequences(loaded.iiView, readJson(path.join(loaded.dir, "explicit_map.json")), loaded.response, isWithheld); } catch (e) { return null; }
}

// Element-to-activity records of a loaded result, and the option selected in it (null = none, never a withheld one).
function elementLinks(loaded) { return readJson(path.join(loaded.dir, "explicit_map.json")); }
// Levels named in the activity registers of a verified concrete result. null when a register is absent.
function concreteFloors(loaded) {
  const of = function (s) {
    try { return Array.from(new Set(readJson(path.join(loaded.dir, s + "_concrete_activity_register.json")).map(function (a) { return a.floor; }).filter(Boolean))).sort(); } catch (e) { return null; }
  };
  return { baseline: of("baseline"), revised: of("revised") };
}
function selectedStrategy(loaded) { const s = loadSelection(loaded); return s && !isWithheld(s.strategy_id) ? s.strategy_id : null; }

// Client view of a loaded result: mapped fields plus provenance. The raw response is not returned.
function view(loaded, record, currency) {
  const mapped = map.applyStaleness(map.mapSchedulingResponse(loaded.response), currency);
  // The mapper omits ranking data. Filter its new array without changing the sealed response.
  mapped.recovery.alternatives = mapped.recovery.alternatives.filter(a => !WITHHELD.has(a.strategy_id));
  const inRun = iiBoundInRun(loaded.response, loaded.iiView);
  if (loaded.scope) {
    mapped.recovery = withoutUndeclaredCosts(mapped.recovery, loaded.inputs.recovery_strategies);
    mapped.information = concreteInformation(loaded.iiView, readJson(path.join(loaded.dir, "explicit_map.json")));
  } else if (!inRun) {
    // Findings of the current assessment, joined to the programme by activity id. The computed programme is not touched.
    const iv = loaded.iiView;
    mapped.information = map.mapInformation({ status: "CLASSIFIED", context_binding: { status: "LINKED_AFTER_COMPUTATION" }, label: null,
      confirmed: iv.activity_associations.explicit, requirements: { items: iv.result.potential_requirements || [] }, riba_impacts: iv.result.riba_impacts });
  }
  // One binding for the whole reply. How a finding is placed on an activity is a separate statement.
  const basis = inRun ? "BOUND_IN_RUN" : "LINKED_AFTER_COMPUTATION";
  if (mapped.information && typeof mapped.information === "object") Object.assign(mapped.information, { binding: basis, placement: loaded.scope ? "BY_ELEMENT_GLOBAL_ID" : "BY_ACTIVITY_ID" });
  const packages = {};
  ((loaded.inputs && loaded.inputs.revised.activities) || []).forEach(function (a) {
    if (a.work_package_of) packages[a.id] = { of: a.work_package_of, index: a.work_package_index, count: a.work_packages };
  });
  // What the imported register itself says about its durations and costs, shown beside the figures.
  let declared = null;
  try {
    const d = readJson(path.join(loaded.dir, "assumptions_and_mapping_summary.json"));
    declared = { modified_elements: (d.productivity || {}).modified_elements || null, productivity: (d.productivity || {}).basis || null, costs: d.costs || null };
  } catch (e) { declared = null; }
  // Without an enabled selection runtime, only strategies with a recorded select_strategy output can be selected.
  const recorded = path.join(loaded.dir, "selection_outputs");
  // live: the server has checked that this scope may run the engine now.
  const live = loaded.live === undefined ? process.env.PMI_SCHEDULING_ENABLED === "1" : loaded.live;
  const selectable = live ? null :
    fs.existsSync(recorded) ? fs.readdirSync(recorded).filter(function (n) { return n.endsWith(".json"); }).map(function (n) { return n.slice(0, -5); }) : [];
  const sel = loadSelection(loaded);
  if (sel) {
    mapped.selection = { status: "SELECTED", selected_strategy: sel.strategy_id, selected_by: sel.selected_by, basis: sel.basis,
      selected_utc: sel.selected_utc, output_source: sel.output_source, approval_status: "NOT_APPROVED" };
    mapped.proposed_updated_programme = map.mapSelection(sel.output);
  } else mapped.selection = Object.assign({}, mapped.selection, { selected_strategy: null }); // nothing selected: no name to show
  const history = selectionHistory(loaded.storeDir, loaded.projectId, loaded.assessmentId, loaded.scope);
  const visibleHistory = history.entries.filter(e => !WITHHELD.has(e.strategy_id));
  return {
    status: "RESULT", schedule_effect: "NONE_APPLIED", execution_authorization: "NONE",
    project_id: record.project_id, assessment_id: record.assessment_id,
    baseline_revision_id: record.baseline.revision_id, revised_revision_id: record.revised.revision_id,
    response_sha256: loaded.response_sha256,
    provenance: { source_class: loaded.provenance.source_class, executed_by: loaded.provenance.executed_by, received_utc: loaded.provenance.received_utc, note: loaded.provenance.note || null, generation: loaded.provenance.generation || null,
      registry_origin: loaded.response.registry_origin || map.NOT_AVAILABLE, input_provenance: loaded.response.input_provenance || map.NOT_AVAILABLE },
    scope: loaded.scope ? "CONCRETE_ONLY" : "DECLARED_STAGES",
    information_basis: basis,
    work_packages: packages,
    recovery_explanation: loaded.scope ? explainRecovery(loaded) : null,
    finding_consequences: loaded.scope ? findingConsequences(loaded) : null,
    declared_basis: declared,
    selectable: selectable && selectable.filter(id => !WITHHELD.has(id)),
    selection_history: visibleHistory,
    selection_history_complete: history.complete && visibleHistory.length === history.entries.length,
    activity_costs: activityCosts(loaded.inputs, mapped.cost),
    activity_names: activityNames(loaded.dir),
    result: mapped,
  };
}

module.exports = { elementLinks, concreteFloors, selectedStrategy, isGenerated, activityCosts, isWithheld, keepSavedSelection, selectionHistory, FIXTURE, canonical, resultDir, inputsPath, concreteInformation, bindingProblem, saveResponse, hasResponse, loadResponse, select, selectionProblem, view, activityNames };
