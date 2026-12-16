// Workspace 01 adapter and renderer checks (Node, no network, no browser).
// Loads adapters.js and render.js into a vm sandbox with an in-memory localStorage.
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const APP = path.join(__dirname, "..", "js");

function sandbox(initialStore) {
  const mem = {};
  if (initialStore) mem["pmi.standalone.store.v2"] = JSON.stringify(initialStore);
  const win = {
    localStorage: {
      getItem: (k) => (k in mem ? mem[k] : null),
      setItem: (k, v) => { mem[k] = String(v); }
    },
    crypto: {}, TextDecoder, Uint8Array, Date, Math, JSON, console,
    // Minimal DOM stub: filterRole() needs document.createElement only. It passes HTML
    // through unfiltered, so per-role section hiding is NOT tested here (browser suite).
    document: { createElement: function () { var o = { _h: "" }; o.innerHTML = ""; o.querySelectorAll = function () { return []; }; return Object.defineProperty(o, "innerHTML", { get: function () { return this._h; }, set: function (v) { this._h = String(v); } }); } }
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(APP, "adapters.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(APP, "render.js"), "utf8"), ctx);
  return { ctx, mem, A: ctx.PMIAdapters, R: ctx.PMIRender };
}

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + (detail ? "  [" + detail + "]" : "")); }
}

function complete(A, name, loc) {
  const p = A.newDraft();
  A.saveStep(1, { name, location: loc, typology: "", ribaStage: "Stage 3" });
  A.saveStep(2, { startDate: "2027-01-04", completionDate: "2027-12-17", budget: "5200000", currency: "EUR", milestones: "" });
  A.saveStep(3, { priority: "environment", environmentalTargets: "Target", constraints: "" });
  A.saveStep(4, { projectManager: "PM", architect: "", engineer: "", contractor: "", client: "" });
  return p;
}

const sha = (c) => c.repeat(64);

// ---- 1. Fresh store: no active project, nothing shared, explicit states ----
{
  const { A } = sandbox(null);
  check("fresh store has no projects", A.projects().length === 0);
  check("fresh store has no active project", A.activeProject() === null);
  check("no project: summary is null", A.summary() === null);
  check("no project: pair is INPUT REQUIRED", A.pair().status === "INPUT REQUIRED");
  check("no project: audit is empty for undefined id", A.auditLog().length === 0);
}

// ---- 2. Onboarding: draft until required fields are entered ----
{
  const { A } = sandbox(null);
  const p = A.newDraft();
  check("newDraft becomes active", A.activeProject() && A.activeProject().id === p.id);
  A.saveStep(1, { name: "Alpha", location: "Lisbon" });
  check("step 1 saved keeps status draft", A.activeProject().status === "draft");
  check("stepsFor shows step 1 done", A.stepsFor(A.activeProject())[0].done === true);
  check("stepsFor shows step 2 not done", A.stepsFor(A.activeProject())[1].done === false);
  A.saveStep(2, { startDate: "2027-01-04", completionDate: "", budget: "", currency: "EUR", milestones: "" });
  A.saveStep(3, { priority: "cost", environmentalTargets: "", constraints: "" });
  check("required fields complete the project", A.activeProject().status === "complete");
  A.saveStep(3, { priority: "" });
  check("removing a required field returns to draft", A.activeProject().status === "draft");
}

// ---- 3. Cross-project isolation of model files, requirements, proposals, decisions ----
{
  const { A } = sandbox(null);
  const alpha = complete(A, "Alpha", "Lisbon");
  A.setBaseline({ name: "base.ifc", size: 10, sha256: sha("a"), headerOk: true });
  A.addRevisionFile({ name: "r1.ifc", size: 11, sha256: sha("b"), headerOk: true }, "First revision");
  A.addRequirement({ element: "GUID-1", description: "Req", discipline: "Structure" });
  A.addProposal({ name: "Proposal 1", additionalRequirements: "" });
  A.saveDecision({ decisionId: "DEC-1", selectedStrategyId: "cost", rationale: "x" });
  check("alpha has baseline", !!A.baselineFile());
  check("alpha has one revision", A.revisionFiles().length === 1);
  check("alpha revision id REV-0002", A.revisionFiles()[0].revisionId === "REV-0002");
  check("alpha pair is NOT INTEGRATED", A.pair().status === "NOT INTEGRATED");
  check("alpha decision is NOT APPROVED", A.decisions().status === "NOT APPROVED");

  const beta = complete(A, "Beta", "Madrid");
  check("beta is now active", A.activeProject().id === beta.id);
  check("beta has no baseline", A.baselineFile() === null);
  check("beta has no revisions", A.revisionFiles().length === 0);
  check("beta has no requirements", A.requirementItems().length === 0);
  check("beta has no proposals", A.proposalItems().length === 0);
  check("beta has no decisions", A.decisions().status === "INPUT REQUIRED");
  check("beta pair is INPUT REQUIRED", A.pair().status === "INPUT REQUIRED");
  check("beta summary has no decision count", A.summary().decisions.data === 0);

  A.setActive(alpha.id);
  check("switching back restores alpha baseline", A.baselineFile().name === "base.ifc");
  check("switching back restores alpha requirements", A.requirementItems().length === 1);
  check("alpha audit excludes beta events",
    A.auditLog(alpha.id).every((e) => e.projectId === alpha.id));
}

// ---- 4. Uploads do not create projects or authorise revisions ----
{
  const { A } = sandbox(null);
  complete(A, "Alpha", "Lisbon");
  const before = A.projects().length;
  A.addRevisionFile({ name: "r.ifc", size: 1, sha256: sha("c"), headerOk: true }, "d");
  check("revision upload does not create a project", A.projects().length === before);
  check("revision upload does not change programme status",
    A.programmeStates()[4].status === "NOT APPROVED");
}

// ---- 5. Overview tiles: entered values or explicit states, never zero ----
{
  const { A } = sandbox(null);
  const p = A.newDraft();
  A.saveStep(1, { name: "Gamma" });
  const s = A.summary();
  check("empty programme tile is INPUT REQUIRED", s.programme.status === "INPUT REQUIRED");
  check("empty cost tile is INPUT REQUIRED (not zero)", s.cost.status === "INPUT REQUIRED" && s.cost.data === null);
  check("empty carbon tile is INPUT REQUIRED", s.carbon.status === "INPUT REQUIRED");
  A.saveStep(2, { startDate: "2027-01-04", completionDate: "", budget: "300", currency: "EUR", milestones: "" });
  const s2 = A.summary();
  check("entered budget shows USER-ENTERED", s2.cost.status === "USER-ENTERED" && s2.cost.data.amount === "300");
  check("impact stays NOT ASSESSED", A.impact("cost").status === "NOT ASSESSED");
  check("uncertainty is UNAVAILABLE", A.impact("uncertainty").status === "UNAVAILABLE");
  check("RIBA stays NOT ASSESSED", A.ribaRisk().status === "NOT ASSESSED");
  check("draft id is not reused", p.id.length > 0);
}

// ---- 6. Migration from checkpoint 2 single-project store ----
{
  const old = {
    project: { name: "Old Project", baselineStart: "2027-02-01", budget: "1000", currency: "EUR", carbonObjective: "Target" },
    files: [{ role: "baseline", seq: 0, name: "b.ifc", size: 1, sha256: sha("d"), headerOk: true }],
    selectedRevisionSeq: null, requirements: [], proposals: [], decisions: [], audit: []
  };
  const { A } = sandbox(old);
  check("v2 migrates into one project", A.projects().length === 1);
  check("migrated project is active", A.activeProject() && A.activeProject().identity.name === "Old Project");
  check("migrated baseline file kept on the project", A.baselineFile() && A.baselineFile().name === "b.ifc");
  check("migrated carbon objective moved to objectives", A.activeProject().objectives.environmentalTargets === "Target");
}

// ---- 7. SEQ gate: no registry, mode 2 never emitted ----
{
  const { A } = sandbox(null);
  const env = { mode: "qualified_hypothetical", result: { result_id: "x", promotion_state: "DIAGNOSTIC_ONLY" } };
  check("no backend display decision: seq result is NOT ASSESSED (fail closed)", A.seqSchedule(env, "aud").status === "NOT ASSESSED");
  A._displayDecisions = {}; A._displayGen = 1;
  const key = A.displayKeyOf(env, "aud");
  A._displayDecisions[key] = { authorized: true, bound: true, expired: false, generation: 0 };
  check("stale backend decision (older generation) is UNAVAILABLE", A.seqSchedule(env, "aud").status === "UNAVAILABLE");
  A._displayDecisions[key] = { authorized: false, bound: true, expired: false, generation: 1, decision: "refused" };
  check("refused backend decision is UNAVAILABLE", A.seqSchedule(env, "aud").status === "UNAVAILABLE");
  A._displayDecisions[key] = { authorized: true, bound: false, expired: false, generation: 1 };
  check("unbound backend decision is UNAVAILABLE", A.seqSchedule(env, "aud").status === "UNAVAILABLE");
  A._displayDecisions[key] = { authorized: true, bound: true, expired: true, generation: 1 };
  check("expired backend decision is UNAVAILABLE", A.seqSchedule(env, "aud").status === "UNAVAILABLE");
  // DISPLAY-03 programme-digest binding acceptance cases (developer checks only; Claude 5 reproduces independently)
  const env2 = { mode: "qualified_hypothetical", programme_sha256: "abc", result: { result_id: "r9" } };
  const ok = { result_id: "r9", programme_sha256: "abc", audience: "aud", evaluated_at_utc: "2026-12-12T10:00:00Z" };
  check("matching programme digest is bound", A.decisionIsBound(ok, env2, "aud") === true);
  check("missing programme digest in reply is not bound", A.decisionIsBound({ ...ok, programme_sha256: null }, env2, "aud") === false);
  check("mismatched programme digest is not bound", A.decisionIsBound({ ...ok, programme_sha256: "xyz" }, env2, "aud") === false);
  check("null digest on both sides is not bound", A.decisionIsBound({ ...ok, programme_sha256: null }, { ...env2, programme_sha256: null }, "aud") === false);
  check("missing evaluated_at_utc is not bound", A.decisionIsBound({ ...ok, evaluated_at_utc: null }, env2, "aud") === false);
  check("audience mismatch is not bound", A.decisionIsBound(ok, env2, "other") === false);
  check("result_id mismatch is not bound", A.decisionIsBound({ ...ok, result_id: "r8" }, env2, "aud") === false);
  // Request body carries the envelope digest as a top-level programme_sha256 (what the backend gate reads)
  const b1 = A.displayCheckBody(env2, "aud");
  check("display-check body carries the envelope digest at top level", b1.programme_sha256 === "abc" && b1.envelope === env2 && b1.audience === "aud");
  check("display-check body digest is null when envelope has none", A.displayCheckBody({ result: { result_id: "r9" } }, "aud").programme_sha256 === null);
  check("model_linked is UNAVAILABLE", A.seqSchedule({ mode: "model_linked" }, "aud").status === "UNAVAILABLE");
}

// ---- 8. Renderers: key screens contain the reference structure ----
{
  const { A, R, ctx } = sandbox(null);
  const projectsHtml = R.projects();
  check("Your projects heading", projectsHtml.indexOf("Your projects<span class=\"dot\">.") >= 0);
  check("Your projects shows New project action", projectsHtml.indexOf("+ New project") >= 0);
  check("onboarding step 1 renders identity form", R.onboard(1).indexOf("Project identity") >= 0 && R.onboard(1).indexOf('name="name"') >= 0);
  check("onboarding step 2 renders baseline fields", R.onboard(2).indexOf('name="startDate"') >= 0);
  check("onboarding step 3 renders four priorities", (R.onboard(3).match(/name="priority"/g) || []).length === 4);
  check("onboarding step 4 renders five stakeholders",
    ["projectManager", "architect", "engineer", "contractor", "client"].every((k) => R.onboard(4).indexOf('name="' + k + '"') >= 0));
  check("review step renders without a form", R.onboard(5).indexOf("onboard-form") < 0);
  check("projectSelector lists no-active option", R.projectSelector().indexOf("No active project") >= 0);
  const noActiveHtml = R.noActive("Model Intelligence");
  check("noActive notice names INPUT REQUIRED", noActiveHtml.indexOf("INPUT REQUIRED") >= 0);
  check("five perspectives in ROLES", A.ROLES.length === 5 && A.ROLES.map((r) => r.label).join("|") === "Project Manager|Architect|Engineer|Contractor|Client");
}

// ---- 9. Programme editor (R05 section 13) ----
{
  const { A, R, ctx } = sandbox(null);
  complete(A, "Delta", "Porto");
  check("no programme: pm shows start action", R.pm("A1").indexOf("start-programme") >= 0);
  A.startProgramme();
  const prog = A.programme();
  check("programme started from demonstration schedule", prog && prog.current.activities.length === 6);
  check("programme schedule is HYPOTHETICAL", A.schedule().status === "HYPOTHETICAL");
  const base0 = JSON.stringify(prog.baseline.activities);

  // Refused: starts before predecessor A1 finishes (day 14).
  let r = A.applyEdit("A2", "10", "21");
  check("start change refused as set_proposed_start (pending)", r.ok === false && r.code === "EDIT_UNSUPPORTED" && r.reason.indexOf("set_proposed_start") >= 0, r.reason);
  r = A.applyEdit("A2", "14", "-5");
  check("non-positive duration refused as EDIT_INVALID_DURATION", r.ok === false && r.code === "EDIT_INVALID_DURATION", r.reason);
  r = A.applyEdit("A2", "14", "1.5");
  check("fractional duration refused as EDIT_INVALID_DURATION", r.ok === false && r.code === "EDIT_INVALID_DURATION", r.reason);
  check("refused edits do not change programme", A.programme().revisions.length === 0 && !A.programme().resultsStale);
  // Refused: A1 would finish after successor A2 starts (day 14).
  r = A.applyEdit("A1", "0", "20");
  check("successor break refused", r.ok === false && r.reason.indexOf("successor A2") >= 0, r.reason);
  // Refused: non-integer and zero duration.
  check("fractional start refused", A.applyEdit("A4", "56.5", "28").ok === false);
  check("zero duration refused", A.applyEdit("A4", "56", "0").ok === false);
  check("unknown activity refused", A.applyEdit("ZZ", "0", "1").ok === false);

  // Accepted: A6 (interior fit-out) pushed later; no successors.
  r = A.applyEdit("A6", "84", "30");
  check("valid duration edit applied", r.ok === true && r.revId === "PR-0001", JSON.stringify(r));
  check("edit recorded as a revision", A.programme().revisions.length === 1);
  check("duration override written to override field only", A.programme().current.activities.find((a) => a.id === "A6").duration_manual_override_min === 30 && A.programme().current.activities.find((a) => a.id === "A6").duration_quantity_derived_min === null);
  check("baseline unchanged after edit", JSON.stringify(A.programme().baseline.activities) === base0);
  check("applied edit marks results stale", A.programme().resultsStale === true);
  check("stale reason names the revision", A.programme().staleReason.indexOf("PR-0001") >= 0);
  check("stale results fall back to mode 4", A.seqSchedule({ mode: "qualified_hypothetical", result: {} }, "aud").status === "UNAVAILABLE");
  check("revision snapshot preserved", A.programme().revisions[0].activities.find((a) => a.id === "A6").dur === 30);

  // Result bound to a different programme identity is refused.
  A.setProgrammeHash("PR-0001", "f".repeat(64));
  check("hash recorded on revision", A.programme().revisions[0].programme_sha256 === "f".repeat(64));

  // Canonical JSON is available for the identity hash.
  const v = require(path.join(APP, "validate.js"));
  check("canonicalJSON accepts activity list", typeof v.canonicalJSON === "function" && v.canonicalJSON(A.programme().current.activities).length > 10);

  // Project isolation: a second project has no programme.
  const other = complete(A, "Epsilon", "Faro");
  check("second project has no programme", A.programme() === null);
  check("second project schedule is INPUT REQUIRED", A.schedule().status === "INPUT REQUIRED");
  A.setActive(A.projects()[0].id);
  check("programme survives switching back", A.programme().revisions.length === 1);
  check("pm renders editor with stale banner", R.pm("A6").indexOf("Recomputation is unavailable") >= 0);
  check("pm editor exposes form", R.pm("A6").indexOf('id="programme-edit-form"') >= 0);
}

// ---- 10. Original baseline is fixed (Requirement 8; Claude 7 defect 1) ----
{
  const { A, R } = sandbox(null);
  complete(A, "Zeta", "Oslo");
  const first = A.setBaseline({ name: "A.ifc", size: 1, sha256: sha("a"), headerOk: true });
  check("first baseline recorded", first.ok === true);
  const again = A.setBaseline({ name: "C.ifc", size: 1, sha256: sha("c"), headerOk: true });
  check("replacement baseline refused", again.ok === false && again.reason.indexOf("fixed") >= 0);
  check("original baseline still A.ifc", A.baselineFile().name === "A.ifc" && A.baselineFile().sha256 === sha("a"));
  check("baseline file list has one baseline", A.files().filter((f) => f.role === "baseline").length === 1);
  check("model page hides baseline upload once recorded", R.model().indexOf('id="baseline-form"') < 0);
  // RC15: the browser-only local forms (and their "cannot be replaced" note) were removed.
}

// ---- 11. set_duration status follows the real programme state (Claude 7 issue 3) ----
{
  const { A, R } = sandbox(null);
  complete(A, "Eta", "Bergen");
  A.startProgramme();
  check("no applied edit: set_duration says no edit applied", R.pm("A1").indexOf("No edit applied") >= 0);
  A.applyEdit("A1", "0", "20");
  check("refused edit leaves set_duration as no edit applied", R.pm("A1").indexOf("No edit applied") >= 0);
  A.applyEdit("A6", "84", "30");
  check("applied edit lists the draft count", R.pm("A6").indexOf("1 edit(s) applied locally") >= 0);
  check("editor form has no native min constraint", R.pm("A6").indexOf('min="') < 0 && R.pm("A6").indexOf("novalidate") >= 0);
}

// ---- 12. Dependency edits (C1) and duration fields (C2) ----
{
  const { A, R } = sandbox(null);
  complete(A, "Theta", "Riga");
  A.startProgramme();
  let r = A.applyDependency("add", "A4", "A6");
  check("duplicate edge refused as EDIT_DUPLICATE_EDGE", r.ok === false && r.code === "EDIT_DUPLICATE_EDGE", r.reason);
  r = A.applyDependency("add", "A6", "A2");
  check("cycle refused as EDIT_CYCLE", r.ok === false && r.code === "EDIT_CYCLE", r.reason);
  r = A.applyDependency("add", "A4", "A5");
  check("precedence break refused as EDIT_UNSUPPORTED", r.ok === false && r.code === "EDIT_UNSUPPORTED", r.reason);
  r = A.applyDependency("add", "A1", "A5");
  check("valid edge added as draft", r.ok === true && r.revId === "PR-0001", JSON.stringify(r));
  check("added edge present on successor", A.programme().current.activities.find((a) => a.id === "A5").deps.indexOf("A1") >= 0);
  check("dependency edit marks programme stale", A.programme().resultsStale === true);
  r = A.applyDependency("remove", "A5", "A6");
  check("dependency removal (not the candidate edge) refused as EDIT_UNSUPPORTED", r.ok === false && r.code === "EDIT_UNSUPPORTED", r.reason);
  r = A.applyDependency("remove", "SET-OUT", "PLACE-COMPACT");
  check("candidate-ID removal on a programme without SET-OUT/PLACE-COMPACT refused as EDIT_UNKNOWN_ACTIVITY (EDIT_PROFILE_UNRESOLVED branch needs those IDs present; not exercised here)", r.ok === false && r.code === "EDIT_UNKNOWN_ACTIVITY", r.reason);
  check("refused removal leaves the edge in place", A.programme().current.activities.find((a) => a.id === "A6").deps.indexOf("A5") >= 0);
  check("baseline activities unchanged by dependency edits",
    A.programme().baseline.activities.find((a) => a.id === "A6").deps.indexOf("A5") >= 0);
  check("revisions keep op label", A.programme().revisions.every((x) => x.op === "set_dependency"));

  A.applyEdit("A6", "84", "30");
  const a6 = A.programme().current.activities.find((a) => a.id === "A6");
  check("duration_source is manual_override", a6.duration_source === "manual_override");
  check("manual override records 30 working days", a6.dur === 30 && a6.duration_manual_override_min === 30);
  check("working days leave engine minutes unavailable", a6.duration_effective_min === null && a6.duration_unit === "UNAVAILABLE");
  check("derived field stays null", a6.duration_quantity_derived_min === null);
  check("programme pm shows four duration fields", R.pm("A6").indexOf("duration_quantity_derived_min") >= 0 && R.pm("A6").indexOf("duration_effective_min") >= 0);
  check("pm shows W_MANUAL_OVERRIDE", R.pm("A6").indexOf("W_MANUAL_OVERRIDE") >= 0);
  check("pm shows dependency form", R.pm("A6").indexOf('id="programme-dependency-form"') >= 0);
  check("pm shows no stale list without backend", R.pm("A6").indexOf("<strong>stale</strong>") < 0);
  check("milestone row refused as EDIT_UNSUPPORTED", R.pm("A6").indexOf("EDIT_UNSUPPORTED. The scheduling engine refuses milestones") >= 0);
}

// ---- 13. Client requirements and backend request shape ----
{
  const { A, R } = sandbox(null);
  complete(A, "Iota", "Seville");
  A.addRequirement({ element: "GUID-9", description: "Keep floor slab level", discipline: "Structure", reason: "Protects the lift pit", responsible: "Engineer" });
  A.setRole("client");
  const cl = R.construction("A1");
  check("client sees simplified requirements panel", cl.indexOf("Why it matters") >= 0 && cl.indexOf("Protects the lift pit") >= 0);
  check("client panel shows responsible stakeholder", cl.indexOf("Engineer") >= 0);
  check("client panel shows consequences as NOT ASSESSED", cl.indexOf("Time, cost or environmental consequence") >= 0);
  const clPanel = cl.slice(cl.indexOf('data-section="client-requirements"'));
  check("client panel has no GlobalId technical table header", clPanel.indexOf("Affected element (GlobalId)") < 0);
  A.setRole("pm");
  check("pm does not get the client panel", R.construction("A1").indexOf("Why it matters") < 0);
  A.startProgramme();
  const req = A.buildEditRequest([{ op: "set_dependency", action: "add", predecessor_id: "A4", successor_id: "A5", relation: "FS", lag_minutes: 0 }]);
  check("request carries base hash, edits and save_as draft", "base_programme_sha256" in req && req.edits.length === 1 && req.save_as === "draft");
  check("base hash null until a backend identity exists", req.base_programme_sha256 === null);
  A.recordBackendEdit({ status: "draft", programme_sha256: "b".repeat(64), stale_result_ids: [] });
  check("base hash sent only once the backend returns one", A.buildEditRequest([]).base_programme_sha256 === "b".repeat(64));
}

// ---- 14. About panel is informational and states pending items ----
{
  const { R } = sandbox(null);
  const ab = R.about();
  check("about panel names the research objective", ab.indexOf("Research objective") >= 0);
  check("about panel keeps credits and repository pending", ab.indexOf("PENDING CLEARANCE") >= 0 && ab.indexOf("only when the team has cleared it") >= 0);
  check("about panel states prototype limitations", ab.indexOf("Prototype limitations") >= 0 && ab.indexOf("not access control") >= 0);
}

// ---- 15. Programme editor shows the HYPOTHETICAL label and the removal limitation ----
{
  const { A, R } = sandbox(null);
  complete(A, "Kappa", "Porto");
  A.startProgramme();
  const pm = R.pm("A1");
  check("editor shows HYPOTHETICAL NOT APPROVED prominently", pm.indexOf("HYPOTHETICAL") >= 0 && pm.indexOf("NOT APPROVED") >= 0);
  check("editor states removal needs a verified construction profile", pm.indexOf("Dependency removal requires a verified construction profile and is not available for this programme.") >= 0);
  check("editor claims no qualification", pm.indexOf("no qualification is claimed") >= 0);
}

// ---- 16. Backend baseline PG-BASE: verified load, immutability, requests, panel ----
{
  const { A, R } = sandbox(null);
  complete(A, "Lambda", "Faro");
  const EMD = String.fromCharCode(0x2014);
  const good = {
    status: "available", programme_id: "PG-BASE", base_programme_sha256: "019c285b3927668e5ea6e47db00c874e1906c18b44a516ada8aa81a78867c61d",
    label: "HYPOTHETICAL " + EMD + " NOT APPROVED", real_project_eligible: false,
    activities: [{ id: "A", kind: "productive", duration_minutes: 40, resources: { "CREW-01": 1 }, source_ref: "SRC-A" },
                 { id: "H", kind: "elapsed_hold", duration_minutes: 20, resources: {}, source_ref: "SRC-H" }],
    edges: [{ edge_id: "E1", predecessor_id: "A", successor_id: "H", relation: "FS", lag_minutes: 0, lag_basis: "elapsed", lag_calendar_id: null, source_ref: "SRC-E1" }],
    basis: { origin: "2026-12-14T08:00:00+00:00" }
  };
  check("unavailable record is not loaded", A.setBackendBaseline({ status: "unavailable", reason: "BASELINE_ABSENT" }).ok === false && A.backendBaseline() === null);
  check("wrong designation is not loaded", A.setBackendBaseline(Object.assign({}, good, { label: "APPROVED" })).ok === false && A.backendBaseline() === null);
  check("available record with HYPOTHETICAL designation loads", A.setBackendBaseline(good).ok === true && A.backendBaseline().programme_id === "PG-BASE");
  check("second load refused (baseline fixed)", A.setBackendBaseline(good).ok === false);
  // Nested evidence form (as the live backend reports it) is accepted when it is exactly false.
  {
    const { A: A2 } = sandbox(null);
    complete(A2, "Mu", "Evora");
    const nested = Object.assign({}, good, { evidence: { real_project_eligible: false, qualification_reference: "UNAVAILABLE" } });
    delete nested.real_project_eligible;
    check("nested evidence real_project_eligible false loads", A2.setBackendBaseline(nested).ok === true);
    const nestedTrue = Object.assign({}, good, { evidence: { real_project_eligible: true } });
    delete nestedTrue.real_project_eligible;
    complete(A2, "Nu", "Evora");
    check("nested real_project_eligible true is refused", A2.setBackendBaseline(nestedTrue).ok === false);
  }
  check("edit request carries the backend base digest", A.buildEditRequest([]).base_programme_sha256 === good.base_programme_sha256);
  A.recordBackendBaselineEdit({ op: "set_dependency", action: "remove", predecessor_id: "A", successor_id: "H" },
    { status: "refused", refusal_code: "EDIT_PROFILE_UNRESOLVED", detail: "no profile" });
  check("refused edit is recorded but baseline activities unchanged", A.backendBaseline().edits.length === 1 && A.backendBaseline().activities.length === 2);
  const pm = R.pm("A");
  check("editor shows backend panel with PG-BASE and NOT ASSESSED times", pm.indexOf("PG-BASE") >= 0 && pm.indexOf("NOT ASSESSED") >= 0 && pm.indexOf('id="backend-dependency-form"') >= 0);
  check("editor shows the recorded refusal code", pm.indexOf("EDIT_PROFILE_UNRESOLVED") >= 0);
  check("editor shows the removal limitation sentence", pm.indexOf("Dependency removal requires a verified construction profile") >= 0);
}

// ---- 17. Recorded revisions: server drafts and browser history, de-duplicated by digest ----
{
  const { A, R } = sandbox(null);
  complete(A, "Nu2", "Evora");
  const EMD2 = String.fromCharCode(0x2014);
  A.setBackendBaseline({ status: "available", programme_id: "PG-BASE", base_programme_sha256: "019c285b3927668e5ea6e47db00c874e1906c18b44a516ada8aa81a78867c61d",
    label: "HYPOTHETICAL " + EMD2 + " NOT APPROVED", real_project_eligible: false, project_id: "P-SEQ-TC-01",
    activities: [{ id: "A", kind: "productive", duration_minutes: 40, resources: {}, source_ref: "SRC-A" }],
    edges: [] });
  const dShared = "d".repeat(64), dLocal = "e".repeat(64);
  A.recordBackendBaselineEdit({ op: "set_dependency", action: "add", predecessor_id: "B", successor_id: "H", relation: "FS", lag_minutes: 0 },
    { status: "draft", programme_sha256: dShared, refusal_code: "DRAFT_UNASSESSED" });
  A.recordBackendBaselineEdit({ op: "set_dependency", action: "remove", predecessor_id: "A", successor_id: "H", relation: "FS", lag_minutes: 0 },
    { status: "refused", refusal_code: "EDIT_PROFILE_UNRESOLVED", programme_sha256: dLocal });
  A.setServerRevisions({ http: 200, body: { status: "available", revisions: [ {
    revision_id: "SRV1", programme_sha256: dShared, edits: [{ op: "set_dependency", action: "add", predecessor_id: "B", successor_id: "H", relation: "FS", lag_minutes: 0 }],
    status: "draft", refusal_code: "DRAFT_UNASSESSED", computation: { state: "unavailable", reason: "ENGINE_RECOMPUTATION_NOT_AUTHORIZED" }, stale_result_ids: null, auto_promotion: false } ] } });
  const out = R.pm("A");
  check("server draft shown once (no duplicate of the shared digest)", out.split(dShared).length - 1 === 1, String(out.split(dShared).length - 1));
  check("browser-only entry is still shown", out.split(dLocal).length - 1 === 1);
  check("server draft labelled saved, not promoted, not approved", out.indexOf("SAVED DRAFT, NOT PROMOTED") >= 0 && out.indexOf("NOT APPROVED") >= 0);
  check("stale results shown as no results index when null", out.indexOf("no results index") >= 0);
  check("baseline section is separate and fixed", out.indexOf("Original baseline (fixed)") >= 0);
  A.setServerRevisions({ http: 200, body: { status: "unavailable", revisions: [] } });
  check("unavailable server state says so and lists nothing", R.pm("A").indexOf("Server reports the baseline unavailable") >= 0);
  A.setServerRevisions({ http: 0, body: null });
  check("unreachable retrieval is stated, not substituted", R.pm("A").indexOf("Saved-draft retrieval not reachable") >= 0);
}

// ---- 18. Controlled test label follows provenance.origin, not a revision ID ----
{
  const { A, R } = sandbox(null);
  complete(A, "Xi", "Evora");
  const EMD3 = String.fromCharCode(0x2014);
  A.setBackendBaseline({ status: "available", programme_id: "PG-BASE", base_programme_sha256: "019c285b3927668e5ea6e47db00c874e1906c18b44a516ada8aa81a78867c61d",
    label: "HYPOTHETICAL " + EMD3 + " NOT APPROVED", real_project_eligible: false, project_id: "P-SEQ-TC-01",
    activities: [{ id: "A", kind: "productive", duration_minutes: 40, resources: {}, source_ref: "SRC-A" }], edges: [] });
  const row = (id, origin) => ({ revision_id: id, programme_sha256: id.repeat(4), edits: [], status: "draft", refusal_code: "DRAFT_UNASSESSED",
    computation: { state: "unavailable", reason: "X" }, stale_result_ids: null, provenance: origin ? { origin: origin } : null });
  A.setServerRevisions({ http: 200, body: { status: "available", revisions: [row("abcd", "CONTROLLED_TEST_RECORD"), row("efab", null)] } });
  const out = R.pm("A");
  check("controlled test label shown for provenance CONTROLLED_TEST_RECORD", out.split("CONTROLLED TEST RECORD").length - 1 === 1);
  check("no controlled test label for ordinary draft", out.indexOf("abcdabcd") >= 0 && out.indexOf("efabefab") >= 0);
}

// ---- 19. Saved duration edits name the activity and the duration (field names as the server returns them) ----
{
  const { A, R } = sandbox(null);
  complete(A, "Pi", "Evora");
  const EMD4 = String.fromCharCode(0x2014);
  A.setBackendBaseline({ status: "available", programme_id: "PG-BASE", base_programme_sha256: "019c285b3927668e5ea6e47db00c874e1906c18b44a516ada8aa81a78867c61d",
    label: "HYPOTHETICAL " + EMD4 + " NOT APPROVED", real_project_eligible: false, project_id: "P-SEQ-TC-01",
    activities: [{ id: "B", kind: "productive", duration_minutes: 40, resources: {}, source_ref: "SRC-B" }], edges: [] });
  A.setServerRevisions({ http: 200, body: { status: "available", revisions: [
    { revision_id: "f3974b03b840bc4d", programme_sha256: "f".repeat(64), edits: [{ op: "set_duration", activity_id: "B", duration_minutes: 45 }],
      status: "draft", refusal_code: "DRAFT_UNASSESSED", computation: { state: "unavailable", reason: "X" }, stale_result_ids: null, provenance: null } ] } });
  const out = R.pm("A");
  check("duration edit shows activity and minutes", out.indexOf("set_duration B to 45 min") >= 0);
  check("duration edit no longer shows an empty dependency form", out.indexOf("set_duration to (FS") < 0);
}

// ---- 20. Baseline evidence and assumptions are shown as received; absent values are stated ----
{
  const { A, R } = sandbox(null);
  complete(A, "Omicron", "Evora");
  const EMD5 = String.fromCharCode(0x2014);
  A.setBackendBaseline({ status: "available", programme_id: "PG-BASE", base_programme_sha256: "019c285b3927668e5ea6e47db00c874e1906c18b44a516ada8aa81a78867c61d",
    label: "HYPOTHETICAL " + EMD5 + " NOT APPROVED", real_project_eligible: false, project_id: "P-SEQ-TC-01",
    evidence: { qualification_reference: "UNAVAILABLE" }, assumptions: ["Hypothetical fixture only"], holds: [],
    activities: [{ id: "A", kind: "productive", duration_minutes: 40, resources: {}, source_ref: "SRC-A" }], edges: [] });
  const out = R.pm("A");
  check("evidence shown as received", out.indexOf("qualification_reference") >= 0 && out.indexOf("UNAVAILABLE") >= 0);
  check("assumptions shown as received", out.indexOf("Hypothetical fixture only") >= 0);
  check("empty holds stated as none reported", out.indexOf("holds:</strong> none reported") >= 0);
  check("absent calendar stated as not reported", out.indexOf("Not reported by the backend.") >= 0);
}

// ---- 21. About shows the recorded backend limitations, including F4 ----
{
  const { R } = sandbox(null);
  const ab = R.about();
  check("about lists backend limitations", ab.indexOf("Backend limitations") >= 0);
  check("about includes F4 open-head limitation", ab.indexOf("Open-head check not implemented (F4)") >= 0);
  check("about states no engine call", ab.indexOf("No engine call") >= 0);
  check("about states removal refused", ab.indexOf("Dependency removal refused") >= 0);
}

// ---- 22. Cost and carbon panel shows states with reasons and no computed values ----
{
  const { A, R } = sandbox(null);
  complete(A, "Rho", "Evora");
  const pr = R.predictive();
  check("cost and carbon panel present", pr.indexOf("Baseline and revised quantities, cost and embodied carbon") >= 0);
  check("no model uploaded: baseline shows INPUT REQUIRED with reason", pr.indexOf("No baseline model uploaded.") >= 0);
  check("cost row states NOT ASSESSED, not zero", pr.indexOf("No cost calculation connected.") >= 0 && pr.indexOf("EUR 0") < 0);
  check("material breakdown stated as NOT ASSESSED", pr.indexOf("Material-level breakdown: NOT ASSESSED") >= 0);
}

// ---- 23. Structured graph panel: label and unresolved count from the response; failures show no graph ----
{
  const { A, R } = sandbox(null);
  complete(A, "Sigma", "Evora");
  const none = R.legacyGraphPanel();
  check("graph panel: no request yet shows INPUT REQUIRED", none.indexOf("Structured representation (graph)") >= 0 && none.indexOf("No structured representation has been requested") >= 0);
  const LABEL = "STRUCTURED REPRESENTATION ONLY " + String.fromCharCode(0x2014) + " NOT A TRAINED GNN; QUALIFICATION PENDING";
  A.setGraphResult({ http: 200, body: { status: "ok", label: LABEL, graph: { nodes: [1,2,3], edges: [1], unresolved_relationships: Array(14).fill(0), qualification_status: "PENDING" } } });
  const ok = R.legacyGraphPanel();
  check("graph success shows the response label", ok.indexOf("NOT A TRAINED GNN; QUALIFICATION PENDING") >= 0);
  check("graph success shows 14 unresolved relationships", ok.indexOf("Unresolved relationships: 14") >= 0);
  check("graph success is not GraphML", ok.indexOf("Not GraphML") >= 0 && ok.indexOf("graphml") < 0);
  const fails = [
    [422, { status: "invalid_input", errors: ["missing field: changes"] }, "Invalid input (422): missing field: changes"],
    [503, { status: "unavailable", reason: "PACKAGE_ROOT_MISSING", label: "NOT ASSESSED" }, "Computational service unavailable (503) (PACKAGE_ROOT_MISSING)"],
    [504, { status: "unavailable", reason: "GRAPH_TIMEOUT" }, "Graph timed out (504) (GRAPH_TIMEOUT)"],
    [500, { status: "internal_error" }, "Internal error (500)"],
    [0, null, "Graph endpoint not reachable"]
  ];
  fails.forEach(function (f) {
    A.setGraphResult({ http: f[0], body: f[1] });
    const out = R.legacyGraphPanel();
    check("graph failure " + f[0] + " shows its message", out.indexOf(f[2]) >= 0, f[2]);
    check("graph failure " + f[0] + " draws no graph", out.indexOf("Nodes: ") < 0 && out.indexOf("Unresolved relationships:") < 0);
  });
}

// ---- 24. Display gate fails closed without a trusted time source (register row 2) ----
{
  const { A, ctx } = sandbox(null);
  check("nowUTC returns null with no trusted time source (browser clock not used)", A.nowUTC() === null);
  ctx.PMITimeSource = function () { return "2026-12-14T08:00:00+00:00"; };
  check("nowUTC uses a supplied trusted source", A.nowUTC() === "2026-12-14T08:00:00.000Z");
  ctx.PMITimeSource = function () { return "not a time"; };
  check("unparseable trusted source fails closed", A.nowUTC() === null);
  delete ctx.PMITimeSource;
  complete(A, "Tau", "Evora");
  A.startProgramme();
  const env = { mode: "qualified_hypothetical", programme_sha256: null, result_ref: { result_id: "r1" }, hash_verified: true,
    result: { result_id: "r1", promotion_state: "OK", real_project_eligible: false } };
  ctx.PMISeqRegistry = { verify: function () { return { ok: true }; } };
  const sq = A.seqSchedule(env, { audience: "pm" });
  check("display gate with no trusted time is NOT ASSESSED, not displayed", sq.mode !== undefined ? sq.state === "NOT ASSESSED" || sq.status === "NOT ASSESSED" : JSON.stringify(sq).indexOf("NOT ASSESSED") >= 0, JSON.stringify(sq).slice(0, 200));
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
