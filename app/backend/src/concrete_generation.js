"use strict";
// Live generation of the concrete-only programmes of one saved comparison:
//   IFC files -> quantities and storeys -> builder (activities, durations, costs) -> Information Intelligence R1 on these activities
//   -> scheduling engine (CPM, CP-SAT, recovery; findings bound to the run) -> stored result.
// R1 findings never change a duration, cost or date: R1 does not assess them.
// Nothing is taken from an imported result. Any failed check ends the run and leaves the stored programme as it was.
// An earlier result is moved to concrete_archive/<run id>, never deleted.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const store = require("./scheduling_result_store.js");
const adapter = require("./scheduling_adapter.js");
const bridge = require("./scheduling_ii_invoke.js");
const ifcCompare = require("./ifc_compare.js");
const ifcStore = require("./ifc_store.js");
const fileAuthorization = require("./file_authorization.js");
const concreteProgramme = require("./concrete_programme.js");
const persisted = require("./ii_persisted.js");
const { concreteQuantities, side, sides } = require("./concrete_quantities.js");
const resolution = require("./quantity_resolution.js");

// Identities the run depends on. A file that differs stops generation.
const PINS = {
  builder: "2a0178106ab9c7e351d9eee7474ae3466cf574bac96cf88b130c9fd752b1f402",
  rates: "9d87343f81ab0ea4f16d483c64dba35b1964242e930a3bdf3fb70c0dac7ddd6d",
  engine_list: "f06785e7c81def9716ad3848a7eccf364d77757c9de8494101c8c114c56e7263",
  findings: "8bed5052c5fa98d0a5f04baeb17d39cc9beaac78ed6defe8899f4f3f46f94287", // R1 code, rules and schemas, as R1 itself hashes them
};
const ENGINE_FILES = 29;
const CONTRIBUTORS = ["Chloe Hraibeh", "Ahmed Belahcen", "Nandini Sunil Rathod"];
const CATEGORY = { IfcFooting: "footing", IfcColumn: "column", IfcWall: "wall", IfcWallStandardCase: "wall", IfcBeam: "beam", IfcSlab: "slab", IfcStairFlight: "stair_flight" };
const STEPS = ["IFC_QUANTITIES", "ACTIVITIES", "FINDINGS", "SCHEDULE", "CHECK", "SAVE"];
const R1 = path.join(__dirname, "..", "vendor", "ii_r1");
const INPUT_TEXT = { kind: "HYPOTHETICAL concrete-only programmes computed in this application from authored IFC NetVolume quantities; declared hypothetical productivity, rates, crews and sequence",
  not: "BEDEC/BCCA-derived, a qualified estimate or an approved take-off; reinforcement, formwork and carbon excluded" };
const sha = function (b) { return crypto.createHash("sha256").update(b).digest("hex"); };
const fileSha = function (p) { try { return sha(fs.readFileSync(p)); } catch (e) { return null; } };
const json = function (p) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; } };
const fail = function (code, detail) { const e = new Error(code); e.code = code; e.detail = detail || null; return e; };

// Server configuration only. No path or identity comes from a request.
function config() {
  const dir = process.env.PMI_GENERATION_INPUTS_DIR || null, at = function (n) { return dir ? path.join(dir, n) : ""; };
  return { builder: at("build_concrete_only.py"), rates: at("rates.json"), assumptions: at("assumptions.json"), authorization: at("authorization.json"), standing: at("standing_admission.json"),
    engines: process.env.PMI_ENGINES_DIR || "", engine_list: path.join(process.env.PMI_ORCHESTRATION_DIR || "", "pmi_orchestration", "ENGINE_IDENTITIES.sha256"),
    python: process.env.PMI_COMPARE_PYTHON || "" };
}

function engineIdentity(c) {
  if (!c.engines || fileSha(c.engine_list) !== PINS.engine_list) return { expected: ENGINE_FILES, matched: 0, list_ok: false };
  const rows = fs.readFileSync(c.engine_list, "utf8").split(/\r?\n/).map(function (l) { return /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(l.trim()); }).filter(Boolean);
  return { expected: ENGINE_FILES, matched: rows.filter(function (m) { return fileSha(path.join(c.engines, m[2])) === m[1]; }).length, list_ok: rows.length === ENGINE_FILES };
}

// Standing admission of further IFC comparisons (Chloe Hraibeh, 14 December 2026, section 6). It opens only when the statements of Chloe and Ahmed
// are on file with their SHA-256, and the owner of both IFC files allows programmes. Server configuration only; nothing comes from a request.
// Quantities, grades, storeys, crews, rates and identities are checked in the run itself, which refuses what it cannot support.
const OWNERS = ["Chloe Hraibeh", "Ahmed Belahcen"], HOLD = /m[aá]laga|angelo/i;
function standing(c, record, storeDir, projectId) {
  const s = json(c.standing), no = function (code) { return { ok: false, reason_code: code }; };
  if (!s || s.schema !== "pmi-standing-admission/1" || s.scope !== "CONCRETE_ONLY" || !Array.isArray(s.grants) || !record || !record.baseline || !record.revised) return no("COMPARISON_NOT_AUTHORIZED");
  const held = OWNERS.every(function (n) { return s.grants.some(function (g) { return g && g.contributor === n && g.covers === "ADDITIONAL_IFC_COMPARISONS" && /^[\w.-]+$/.test(g.message || "") && /^[0-9a-f]{64}$/.test(g.message_sha256 || "") &&
    fileSha(path.join(path.dirname(c.standing), "standing", g.message)) === g.message_sha256; }); });
  if (!held) return no("OWNER_PERMISSION_NOT_ON_FILE");
  // One run computes the schedule and its cost together, so both must be allowed for both files.
  const open = [record.baseline, record.revised].every(function (f) { return (!HOLD.test(f.original_filename || "") || fileAuthorization.released(f.file_sha256)) && ["schedules", "cost_time"].every(function (k) { return fileAuthorization.allowed(storeDir, projectId, f.file_sha256, k); }); });
  return open ? { ok: true, reason_code: null } : no("IFC_OWNER_PERMISSION_MISSING");
}

// Every condition for running the engine, checked again on each request.
function gates(projectId, assessmentId, record, storeDir) {
  const c = config(), out = [], add = function (id, ok, reason) { out.push({ id: id, ok: !!ok, reason_code: ok ? null : reason }); };
  const auth = json(c.authorization), as = json(c.assumptions), eng = engineIdentity(c);
  const who = auth && Array.isArray(auth.grants) ? auth.grants.map(function (g) { return g.contributor; }) : [];
  add("ENGINE_ENABLED", adapter.ENABLED, "SCHEDULING_DISABLED");
  add("ENVIRONMENT", process.env.PMI_RUNTIME_ENVIRONMENT === "isolated-test" && process.env.PMI_REFERENCE_ALLOW_SYNTHETIC_REGISTRY === "1", "ENVIRONMENT_NOT_ADMITTED");
  const named = auth && auth.schema === "pmi-generation-authorization/1" && auth.scope === "CONCRETE_ONLY" && CONTRIBUTORS.every(function (n) { return who.includes(n); }) &&
    auth.project_id === projectId && Array.isArray(auth.comparisons) && auth.comparisons.includes(assessmentId);
  const withdrawn = record && record.baseline && record.revised && [record.baseline, record.revised].some(function (f) { return fileAuthorization.revoked(storeDir, projectId, f.file_sha256); });
  const more = withdrawn ? { ok: false, reason_code: "IFC_OWNER_PERMISSION_MISSING" } : named ? { ok: true } : standing(c, record, storeDir, projectId);
  add("AUTHORIZATION", more.ok, more.reason_code);
  add("ENGINE_IDENTITY", eng.list_ok && eng.matched === eng.expected, "ENGINE_IDENTITY_MISMATCH");
  add("BUILDER_IDENTITY", fileSha(c.builder) === PINS.builder, "BUILDER_IDENTITY_MISMATCH");
  let r1 = null;
  try { r1 = persisted.implementationSha(R1); } catch (e) { r1 = null; }
  add("FINDINGS_IDENTITY", r1 === PINS.findings && fs.existsSync(process.env.PMI_II_PYTHON || ""), r1 === PINS.findings ? "II_RUNTIME_NOT_CONFIGURED" : "FINDINGS_IDENTITY_MISMATCH");
  add("DECLARED_INPUTS", fileSha(c.rates) === PINS.rates && as && as.schema === "pmi-concrete-assumptions/1" && as.classification === "HYPOTHETICAL" && Array.isArray(as.recovery_declarations) &&
    !as.recovery_declarations.some(function (r) { return store.isWithheld(r.strategy_id); }), "DECLARED_INPUTS_INVALID");
  // RC14 (W03): each model needs at least one element with an authored volume, one strength class and a declared rate for its kind.
  // Otherwise the run is not started: the builder would refuse every element. The run itself repeats all checks (storeys included).
  const sched = schedulable(record, json(c.rates), storeDir), noneIn = sched ? ["baseline", "revised"].filter(function (k) { return !sched[k].ready; }) : [];
  add("SCHEDULABLE_ELEMENTS", sched && !noneIn.length, "NO_SCHEDULABLE_ELEMENTS");
  if (sched) out[out.length - 1].detail = sched;
  return { ready: out.every(function (g) { return g.ok; }), gates: out, engine_files: eng, config: c, assumptions: as };
}
// Per model: elements with a volume, a class and a rate (ready), and how many lack a volume, a class or a rate. Counted, never estimated.
function schedulable(record, rates, storeDir) {
  // RC14 (W05): volumes as resolved for each file (authored, else measured from the geometry); authored only when no resolution exists.
  const resolved = resolution.forRecord(record, storeDir);
  if (!record || !record.result || !Array.isArray(record.result.rows) || !rates || !Array.isArray(rates.records)) return null;
  const out = { baseline: { ready: 0, ready_m3: 0, no_volume: 0, no_grade: 0, no_rate: 0, kind_not_supported: 0, discrepancy: 0 }, revised: { ready: 0, ready_m3: 0, no_volume: 0, no_grade: 0, no_rate: 0, kind_not_supported: 0, discrepancy: 0 } };
  record.result.rows.forEach(function (row) {
    const both = sides(row, resolved);
    [["baseline", both.b], ["revised", both.r]].forEach(function (x) {
      const v = x[1], o = out[x[0]];
      if (!v.present || !v.concrete) return;
      const cat = CATEGORY[row.ifc_class];
      if (!cat) o.kind_not_supported++;
      else if (v.net_volume_m3 === null) o.no_volume++;
      else if (v.geometry_check === "DIFFERS") o.discrepancy++;
      else if (!v.grade) o.no_grade++;
      else if (!rates.records.some(function (r) { return r.category === cat && r.grade === v.grade; })) o.no_rate++;
      else { o.ready++; o.ready_m3 = Math.round((o.ready_m3 + v.net_volume_m3) * 1e9) / 1e9; }
    });
  });
  return out;
}

function run(python, args) {
  return new Promise(function (resolve, reject) {
    const out = [];
    let child, size = 0;
    try { child = spawn(python, ["-I", "-B"].concat(args), { windowsHide: true, env: { PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", SYSTEMROOT: process.env.SYSTEMROOT || "" } }); }
    catch (e) { return reject(fail("PYTHON_NOT_STARTED")); }
    const timer = setTimeout(function () { child.kill(); reject(fail("STEP_TIMEOUT")); }, 60000);
    child.stdout.on("data", function (d) { size += d.length; if (size <= 16 * 1024 * 1024) out.push(d); });
    child.stderr.on("data", function () { /* not returned to clients */ });
    child.on("error", function () { clearTimeout(timer); reject(fail("PYTHON_NOT_STARTED")); });
    child.on("close", function (code) { clearTimeout(timer); if (code === 0) resolve(Buffer.concat(out).toString("utf8")); else reject(fail("STEP_FAILED")); });
  });
}

// Builder input. Volumes come from the stored comparison and must equal the NetVolume in the IFC file itself; storeys come from the IFC file.
// An element without a storey, a supported class or one concrete grade stays in the list: the builder reports it as unavailable.
function buildIntake(projectId, record, assumptions, ifc, resolved) {
  if (resolved === undefined) resolved = { baseline: null, revised: null };
  const q = concreteQuantities(record, resolved), rows = new Map(record.result.rows.map(function (r) { return [r.global_id, r]; }));
  const level = new Map(), lists = {};
  for (const s of ["baseline", "revised"]) {
    if (ifc[s].sha256 !== record[s].file_sha256) throw fail("IFC_FILE_CHANGED");
    ifc[s].storeys.forEach(function (x) {
      if (!x.name || !Number.isFinite(x.elevation) || (level.has(x.name) && level.get(x.name) !== x.elevation)) throw fail("IFC_STOREYS_UNUSABLE");
      level.set(x.name, x.elevation);
    });
    lists[s] = q.elements.filter(function (e) { return e[s + "_m3"] !== null; }).map(function (e) {
      const f = ifc[s].elements[e.global_id];
      // RC14 (W05): with a quantity resolution of this file, the volume must be the resolved one, from the same source; an authored one must also
      // equal the NetVolume read again from the file (scaled by its volume unit). Without a resolution: the authored NetVolume as before.
      const res = resolved[s], hit = res && res.elements ? res.elements[e.global_id] : null, src = e[s + "_source"] || "AUTHORED";
      if (!f) throw fail("IFC_QUANTITY_MISMATCH", e.global_id);
      if (hit && hit.geometry_check === "DIFFERS") throw fail("VOLUME_DISCREPANCY", e.global_id); // RC15: an unresolved disagreement never enters the schedule
      if (res) {
        if (!hit || hit.source !== src || Math.abs((src === "AUTHORED" ? hit.volume_m3 : Math.round(hit.volume_m3 * 1e9) / 1e9) - e[s + "_m3"]) > 1e-9) throw fail("IFC_QUANTITY_MISMATCH", e.global_id);
        if (src === "AUTHORED" && (f.net_volume_m3 === null || Math.abs(f.net_volume_m3 * res.units.volume_to_m3 - e[s + "_m3"]) > 1e-9)) throw fail("IFC_QUANTITY_MISMATCH", e.global_id);
      } else if (f.net_volume_m3 === null || Math.abs(f.net_volume_m3 - e[s + "_m3"]) > 1e-9) throw fail("IFC_QUANTITY_MISMATCH", e.global_id);
      // RC14 (W03): the strength class read from the material name ("Concrete C30/37" gives "C30/37"); null when it is not exactly one class.
      const grade = side(rows.get(e.global_id)[s === "baseline" ? "original_values" : "revised_values"]).grade;
      return { global_id: e.global_id, floor: f.storey, category: CATEGORY[f.ifc_class] || f.ifc_class, material_grade: grade, volume_m3: e[s + "_m3"],
        quantity_source: record[s].original_filename + " sha256 " + record[s].file_sha256,
        extraction_method: src === "AUTHORED" ? "authored IFC NetVolume" : "measured from IFC geometry: " + e[s + "_method"] + " (checked against the geometry kernel)" };
    }).sort(function (a, b) { return a.global_id < b.global_id ? -1 : 1; });
  }
  if (new Set(level.values()).size !== level.size) throw fail("IFC_STOREYS_UNUSABLE"); // two storeys at one height: no order
  return { project_id: projectId, baseline_revision_id: record.baseline.revision_id, revised_revision_id: record.revised.revision_id,
    baseline_file_sha256: record.baseline.file_sha256, revised_file_sha256: record.revised.file_sha256, comparison_id: record.assessment_id,
    floor_order: Array.from(level.keys()).sort(function (a, b) { return level.get(a) - level.get(b); }),
    baseline_concrete_elements: lists.baseline, revised_concrete_elements: lists.revised, assumption_set: assumptions.assumption_set,
    crew_declarations_HYPOTHETICAL: assumptions.crew_declarations_HYPOTHETICAL, recovery_declarations: assumptions.recovery_declarations };
}

const runs = new Map(); // latest run per comparison in this process
let active = null; // one run at a time
const key = function (s, p, a) { return [s, p, a].join("|"); };
const logPath = function (storeDir, p, a) { return path.join(store.resultDir(storeDir, p, a), "generation_audit.jsonl"); };
function history(storeDir, p, a) {
  const out = { entries: [], complete: true }, f = logPath(storeDir, p, a);
  if (fs.existsSync(f)) fs.readFileSync(f, "utf8").split("\n").filter(Boolean).forEach(function (l) { try { out.entries.unshift(JSON.parse(l)); } catch (e) { out.complete = false; } });
  return out;
}

// deps: { readIi(recordDir, persistedOnly) -> { httpStatus, body }, now() -> ISO string or null }
function start(storeDir, projectId, record, requestedBy, deps) {
  const g = gates(projectId, record.assessment_id, record, storeDir);
  if (!g.ready) return { ok: false, status: 403, reason_code: g.gates.find(function (x) { return !x.ok; }).reason_code, gates: g.gates };
  if (active) return { ok: false, status: 409, reason_code: "GENERATION_ALREADY_RUNNING" };
  const r = { run_id: "GEN-" + crypto.randomBytes(8).toString("hex"), state: "RUNNING", requested_by: requestedBy, started_utc: deps.now(), finished_utc: null, reason_code: null,
    steps: STEPS.map(function (s) { return { id: s, state: "PENDING" }; }), summary: null, response_sha256: null, replaced: null };
  // Work folder of a run that was cut off, for example by closing the server. It was never part of a result.
  const base = store.resultDir(storeDir, projectId, record.assessment_id);
  if (fs.existsSync(base)) fs.readdirSync(base).filter(function (n) { return /^\.generation-GEN-[0-9a-f]{16}$/.test(n); }).forEach(function (n) { fs.rmSync(path.join(base, n), { recursive: true, force: true }); });
  active = r;
  runs.set(key(storeDir, projectId, record.assessment_id), r);
  // RC15: the pinned engine solves within its own time limit, so on a loaded machine a run can end without a proven optimum or a computed reply.
  // Nothing is changed or accepted unproven: the same inputs are simply run again, at most twice more. The attempts are written to the run record.
  const RETRY = ["SCHEDULE_NOT_PROVEN", "SCHEDULING_RESPONSE_NOT_COMPUTED"];
  r.attempts = 1; r.attempt_failures = [];
  const attempt = function () {
    return execute(storeDir, projectId, record, r, g, deps).catch(function (e) {
      if (r.attempts < 3 && e && RETRY.indexOf(e.code) >= 0) {
        r.attempt_failures.push({ attempt: r.attempts, reason_code: e.code, engine_status: e.detail || null });
        r.attempts++; r.steps.forEach(function (s) { s.state = "PENDING"; });
        return attempt();
      }
      throw e;
    });
  };
  const done = attempt().then(function () { r.state = "COMPLETED"; }, function (e) {
    r.state = "FAILED";
    r.reason_code = e.code && e.code === e.message ? e.code : "GENERATION_FAILED";
    r.steps.forEach(function (s) { if (s.state === "RUNNING") s.state = "FAILED"; });
  }).then(function () {
    r.finished_utc = deps.now();
    active = null;
    try {
      const f = logPath(storeDir, projectId, record.assessment_id);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.appendFileSync(f, JSON.stringify(r) + "\n");
    } catch (e) { r.log_error = "GENERATION_LOG_NOT_WRITTEN"; }
    return r;
  });
  return { ok: true, run: r, done: done };
}

async function execute(storeDir, projectId, record, r, g, deps) {
  const step = function (id) { r.steps.forEach(function (s) { if (s.state === "RUNNING") s.state = "DONE"; if (s.id === id) s.state = "RUNNING"; }); };
  const current = function () { if (ifcStore.comparisonCurrency(storeDir, projectId, record, ifcCompare.ENGINE_SHAS).state !== "CURRENT") throw fail("COMPARISON_NOT_CURRENT"); };
  const c = g.config, cmp = record.assessment_id, base = store.resultDir(storeDir, projectId, cmp), work = path.join(base, ".generation-" + r.run_id);
  const ids = { assumptions_sha256: fileSha(c.assumptions), authorization_sha256: fileSha(c.authorization) };
  try {
    step("IFC_QUANTITIES");
    current();
    await resolution.ensurePair(storeDir, projectId, record);
    const resolved = resolution.forRecord(record, storeDir);
    const ifc = {};
    for (const s of ["baseline", "revised"]) {
      const out = await run(c.python, [path.join(__dirname, "ifc_storeys.py"), path.join(storeDir, projectId, "objects", record[s].file_sha256 + ".ifc")]);
      ifc[s] = JSON.parse(out);
    }
    const intake = buildIntake(projectId, record, g.assumptions, ifc, resolved);
    fs.mkdirSync(work, { recursive: true });
    const intakePath = path.join(work, "generation_intake.json");
    fs.writeFileSync(intakePath, JSON.stringify(intake, null, 1));

    step("ACTIVITIES");
    await run(c.python, [c.builder, "--intake", intakePath, "--rates", c.rates, "--out", work].concat(g.assumptions.allow_declared_pour_subdivision ? ["--allow-declared-pour-subdivision"] : []));
    if (concreteProgramme.problems(work, projectId, record).length) throw fail("ACTIVITIES_REFUSED");
    const rd = function (n) { return json(path.join(work, n)); };
    const inputs = { input_provenance: INPUT_TEXT, baseline: rd("baseline_programme.json"), revised: rd("revised_programme.json"), recovery_strategies: rd("recovery_strategies.json") };
    fs.writeFileSync(path.join(work, "scheduling_inputs.json"), JSON.stringify(inputs));

    // R1 starts from an empty folder, so it always computes. It links each finding to the activity that contains the element.
    step("FINDINGS");
    const found = await deps.readIi(work, false);
    if (found.httpStatus !== 200 || !found.body.view || found.body.view.status !== "OK") throw fail((found.body && found.body.reason_code) || "FINDINGS_NOT_COMPUTED");

    step("SCHEDULE");
    const t0 = Date.now();
    const b = await bridge.invokeBridge("assess", Object.assign({ project_id: projectId, assessment_id: "CONC-ASSESS-" + cmp,
      information_intelligence: found.body.view, information_intelligence_binding: adapter.bindingFromRecord(projectId, record) }, inputs), { timeoutMs: 400000 });
    if (b.kind !== "RESULT") throw fail(b.reason_code || "ENGINE_FAILED");
    if (b.value.status === "REFUSED") throw fail((b.value.refusal && b.value.refusal.code) || "ENGINE_REFUSED");
    const seconds = Math.round((Date.now() - t0) / 100) / 10;

    step("CHECK");
    const again = gates(projectId, cmp, record, storeDir);
    if (!again.ready || fileSha(c.assumptions) !== ids.assumptions_sha256 || fileSha(c.authorization) !== ids.authorization_sha256) throw fail("GENERATION_CONDITIONS_CHANGED");
    const ii = await deps.readIi(work, true);
    if (ii.httpStatus !== 200) throw fail((ii.body && ii.body.reason_code) || "II_ASSESSMENT_MISSING");
    const problem = store.bindingProblem(b.value, projectId, record, ii.body.view, inputs);
    if (problem) throw fail(problem, b.value && b.value.status || null);
    const bound = b.value.information_intelligence || {};
    if (!bound.context_binding || bound.context_binding.status !== "BOUND" || bound.identities.ii_revision_fingerprint !== ii.body.view.revision.fingerprint) throw fail("FINDINGS_NOT_BOUND");
    // A run is kept only with a proven optimum and the engine's own validation, for both programmes and every recovery option.
    const alts = (b.value.recovery || {}).alternatives || [];
    const proven = function (x) { return x && x.cpsat && x.cpsat.proof === "PROVEN_OPTIMAL" && x.cpsat.result.validated === true; };
    if (![b.value.baseline, b.value.revised].concat(alts.map(function (a) { return a.status === "COMPUTED" ? a.schedule : null; })).every(proven) ||
        alts.length !== inputs.recovery_strategies.length) throw fail("SCHEDULE_NOT_PROVEN");

    step("SAVE");
    current();
    const generation = Object.assign({ run_id: r.run_id, requested_by: r.requested_by, engine_seconds: seconds, builder_sha256: PINS.builder, rates_sha256: PINS.rates,
      engine_list_sha256: PINS.engine_list, findings_code_sha256: PINS.findings, findings_fingerprint: ii.body.view.revision.fingerprint, engine_files_matched: again.engine_files.matched, intake_sha256: fileSha(intakePath), baseline_ifc_sha256: record.baseline.file_sha256,
      revised_ifc_sha256: record.revised.file_sha256, assumption_set: g.assumptions.assumption_set, unresolved_elements: concreteQuantities(record, resolution.forRecord(record, storeDir)).unresolved.length }, ids);
    // From here to the end nothing waits, so no request can see a half-written result.
    const dir = store.resultDir(storeDir, projectId, cmp, "concrete"), old = path.join(base, "concrete_archive", r.run_id), had = fs.existsSync(dir);
    store.keepSavedSelection(storeDir, projectId, cmp, "concrete");
    if (had) { fs.mkdirSync(path.dirname(old), { recursive: true }); fs.renameSync(dir, old); }
    let saved;
    try {
      fs.renameSync(work, dir);
      saved = store.saveResponse(storeDir, projectId, record, b.value, ii.body.view,
        { source_class: "LOCAL_BRIDGE_RUN", executed_by: "PMI application, live run (R01.1.1)", received_utc: deps.now(), generation: generation }, "concrete");
      if (!saved.ok) throw fail(saved.reason_code);
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      if (had) fs.renameSync(old, dir);
      throw e;
    }
    const end = function (x) { return x.cpsat.result.completion_local; };
    r.response_sha256 = saved.response_sha256;
    r.replaced = had ? "concrete_archive/" + r.run_id : null;
    r.summary = { baseline: { activities: inputs.baseline.activities.length, completion: end(b.value.baseline) }, revised: { activities: inputs.revised.activities.length, completion: end(b.value.revised) },
      findings: { requirements: ii.body.view.result.potential_requirements.length, riba_impacts: ii.body.view.result.riba_impacts.length },
      recovery_options: alts.map(function (a) { return a.strategy_id; }), engine_seconds: seconds };
    r.steps.forEach(function (s) { s.state = "DONE"; });
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

// Every programme of the comparison, newest first: the one in use and the ones a later run moved to concrete_archive. Read only; the files stay as they are.
// The time of an imported programme is the time of its import. A completion date is given only when the stored result still has its recorded SHA-256.
const ends = new Map(); // recorded SHA-256 -> completion, so that a status request reads each result once
function programmes(storeDir, p, a) {
  const base = store.resultDir(storeDir, p, a), old = path.join(base, "concrete_archive");
  const one = function (dir, inUse) {
    const v = json(path.join(dir, "provenance.json"));
    if (!v) return null;
    if (!ends.has(v.response_sha256)) {
      try { const b = fs.readFileSync(path.join(dir, "response.json")); if (sha(b) === v.response_sha256) ends.set(v.response_sha256, JSON.parse(b).revised.cpsat.result.completion_local); } catch (e) { /* shown without a completion date */ }
    }
    return { run_id: v.generation ? v.generation.run_id : null, imported: !v.generation, generated_utc: v.received_utc || null, completion: ends.get(v.response_sha256) || null, in_use: inUse };
  };
  let names = [];
  try { names = fs.readdirSync(old).filter(function (n) { return /^GEN-[0-9a-f]{16}$/.test(n); }); } catch (e) { names = []; }
  const list = names.map(function (n) { return one(path.join(old, n), false); }).concat([one(path.join(base, "concrete"), true)]).filter(Boolean);
  list.sort(function (x, y) { return x.in_use - y.in_use || String(x.generated_utc).localeCompare(String(y.generated_utc)); });
  list.forEach(function (x, i) { x.number = i + 1; x.status = x.imported ? "IMPORTED" : x.in_use ? "LATEST" : "PREVIOUS"; });
  return list.reverse();
}

// Client view: the conditions, the latest run, the log, the stored programmes and the declared assumptions.
function status(storeDir, projectId, record) {
  const cmp = record.assessment_id, g = gates(projectId, cmp, record, storeDir), h = history(storeDir, projectId, cmp), as = g.assumptions;
  const prov = json(path.join(store.resultDir(storeDir, projectId, cmp, "concrete"), "provenance.json"));
  return { schema: "pmi-concrete-generation/1", project_id: projectId, assessment_id: cmp, ready: g.ready, busy: !!active, gates: g.gates,
    engine_files: { expected: g.engine_files.expected, matched: g.engine_files.matched },
    run: runs.get(key(storeDir, projectId, cmp)) || h.entries[0] || null, history: h.entries, history_complete: h.complete, programmes: programmes(storeDir, projectId, cmp),
    stored_result: prov ? { source_class: prov.source_class, received_utc: prov.received_utc, run_id: prov.generation ? prov.generation.run_id : null } : null,
    assumptions: as ? { classification: as.classification, assumption_set: as.assumption_set, crews: as.crew_declarations_HYPOTHETICAL, recovery: as.recovery_declarations, not_assessed: as.not_assessed } : null };
}

// A live result is offered only with the assumptions it was computed from.
function resultProblem(provenance) {
  const g = provenance && provenance.generation, now = g ? fileSha(config().assumptions) : null;
  return now && now !== g.assumptions_sha256 ? "CONCRETE_ASSUMPTIONS_CHANGED" : null;
}

const running = function () { return !!active; };
module.exports = { running, CATEGORY, PINS, buildIntake, gates, history, programmes, resultProblem, start, status };
