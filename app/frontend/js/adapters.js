/* PMI standalone frontend - data adapters (project-centric, checkpoint 3).
 *
 * Governing rules: Stakeholder Journey R1 + D01; Nandini Workspace 01 UX direction (12 Dec 2026).
 *  - Missing information is never zero. Use explicit states.
 *  - Every result carries four independent dimensions. Only these adapters decide them.
 *  - All project data lives inside its project record. Nothing is shared across projects.
 *  - No network calls. Saved in this browser (localStorage) only.
 */
(function (global) {
  "use strict";

  var STORE_KEY = "pmi.standalone.store.v3";
  var OLD_KEY = "pmi.standalone.store.v2";
  var NOT_ESTABLISHED = { maturity: "not established", qualification: "not established", availability: "not operational", release: "not released" };
  var USER_DIMS = { maturity: "user-entered", qualification: "not applicable", availability: "this browser only", release: "not released" };

  var PRIORITIES = [
    { id: "cost", label: "Cost feasibility" },
    { id: "time", label: "Time efficiency" },
    { id: "environment", label: "Environmental performance" },
    { id: "balanced", label: "Balanced objectives" }
  ];

  var ROLES = [
    { id: "pm", label: "Project Manager" },
    { id: "architect", label: "Architect" },
    { id: "engineer", label: "Engineer" },
    { id: "contractor", label: "Contractor" },
    { id: "client", label: "Client" }
  ];

  // Illustrative schedule: shown only when the demonstration toggle is on, always labelled HYPOTHETICAL.
  var ILLUSTRATIVE_SCHEDULE = {
    label: "ILLUSTRATIVE - not a project programme",
    activities: [
      { id: "A1", name: "Foundations", start: 0, dur: 14, deps: [], trade: "Structure" },
      { id: "A2", name: "Ground-floor frame", start: 14, dur: 21, deps: ["A1"], trade: "Structure" },
      { id: "A3", name: "Upper-floor frame", start: 35, dur: 21, deps: ["A2"], trade: "Structure" },
      { id: "A4", name: "Envelope", start: 56, dur: 28, deps: ["A3"], trade: "Envelope" },
      { id: "A5", name: "MEP rough-in", start: 56, dur: 24, deps: ["A3"], trade: "MEP" },
      { id: "A6", name: "Interior fit-out", start: 84, dur: 30, deps: ["A4", "A5"], trade: "Interiors" }
    ]
  };

  // D01 Screen 06: conceptual candidates only.
  var STRATEGIES = [
    { id: "cost", name: "Option A \u2014 Cost feasibility", primary: "Minimize additional expenditure" },
    { id: "time", name: "Option B \u2014 Time efficiency", primary: "Minimize programme disruption" },
    { id: "carbon", name: "Option C \u2014 Carbon reduction", primary: "Minimize additional environmental impact" }
  ];

  // D01 Screen 04: RIBA stages and assessment categories.
  var RIBA = [
    { stage: "RIBA Stage 3 - Spatial Coordination", category: "Design coordination and affected spatial requirements" },
    { stage: "RIBA Stage 4 - Technical Design", category: "Engineering information, detailing and technical approvals" },
    { stage: "RIBA Stage 5 - Manufacturing and Construction", category: "Procurement, construction activities, resources and milestones" }
  ];

  // Four onboarding steps (Nandini direction). "required" decides whether a step is complete.
  var STEPS = [
    { n: 1, key: "identity", label: "Project identity", required: [["identity", "name"]] },
    { n: 2, key: "baseline", label: "Project baseline", required: [["baseline", "startDate"]] },
    { n: 3, key: "objectives", label: "Project objectives", required: [["objectives", "priority"]] },
    { n: 4, key: "stakeholders", label: "Project stakeholders", required: [] }
  ];

  function blank() { return { projects: [], activeProjectId: null, audit: [] }; }

  function pad4(n) { return ("000" + n).slice(-4); }

  // Any applied programme edit makes the project's SEQ results stale (R05 15.5 / 13.1).
  // Display decisions are bound to an exact key and to a generation. Any programme, audience or project change bumps the generation,
  // so an older backend answer can never be shown for the current view (COORDINATION-02, Option A).
  function bumpDisplayGeneration() { A._displayGen = (A._displayGen || 0) + 1; }
  /* Programme-digest binding (PMI-LEAD-20261212-DISPLAY-03): mandatory. The backend decision must carry the exact programme digest
   * of the envelope. A missing or null digest on either side, a mismatch, a missing result_id, audience or evaluated_at_utc all fail closed. */
  function decisionIsBound(j, envelope, audience) {
    var r0 = (envelope && envelope.result) || {};
    var digest = envelope && envelope.programme_sha256;
    if (typeof digest !== "string" || !digest) return false;
    if (!j || typeof j.programme_sha256 !== "string" || j.programme_sha256 !== digest) return false;
    if (!j.result_id || j.result_id !== r0.result_id) return false;
    if (!audience || j.audience !== audience) return false;
    if (!j.evaluated_at_utc) return false;
    return true;
  }
  /* Request body for POST v1/display-check (DISPLAY-03). The backend gate reads a top-level programme_sha256 and verifies it
   * against the stored content itself; the browser only passes the digest the envelope carries. Null when the envelope has none. */
  function displayCheckBody(envelope, audience) {
    var digest = envelope && typeof envelope.programme_sha256 === "string" && envelope.programme_sha256 ? envelope.programme_sha256 : null;
    return { envelope: envelope, audience: audience, programme_sha256: digest };
  }
  /* ---- SEQ display decision consumer (SEQ_DISPLAY_DECISION_CONTRACT_R01 section 5). PREPARED, NOT WIRED: nothing calls it, so display stays mode 4.
   * It recomputes the hash of the five envelope keys and compares the bindings. The browser never grants permission: any failure is mode 4. */
  var DECISION_CONTRACT = "pmi-seq-display-decision/1";
  var iiState = null; // last information-intelligence reply, in memory only
  var iiNotice = null; // last form message when nothing was sent
  var iiSyn = null; // controlled synthetic pair, loaded only after identity check (labelled synthetic)
  // Live assessment submission is held until the applicable route and display conditions are satisfied (lead directive).
  var LIVE_ASSESSMENT_SUBMIT = false;
  // IFC storage (contract R01, Claude 11): held until Claude 5 verifies the route and the browser checks are recorded.
  var IFC_LIVE = true;
  // Programme-edit server write path (POST v1/programme-edit). Disabled by lead decision for the candidate build (2026-12-13).
  var PROGRAMME_EDIT_LIVE = false;
  var programmeEditDisabled = false; // set when the server answers 403 PROGRAMME_EDIT_DISABLED
  var ifcLast = null; // last upload reply, in memory only, labelled with its project identifier
  var ifcHist = null; // last history reply, in memory only, labelled with its project identifier
  var ifcPairLast = null; // last latest-pair reply (baseline and the revision after it), in memory only, labelled with its project
  var revMesh = {}; // per-revision mesh replies (visualisation only), keyed by project and revision, in memory only
  var ifcHistSeq = 0; // request counter: only the latest history request may store its reply
  var ifcProjList = null; // last backend project list reply (GET v1/ifc/projects), in memory only
  var ifcProjSeq = 0;
  var histSig = {}; // per project: the revision list last seen, so a change of revisions can be detected
  var IFC_PROJECT_RE = /^[A-Za-z0-9_-]{1,64}$/;
  function validIfcProjectId(id) { return typeof id === "string" && IFC_PROJECT_RE.test(id); }
  // Stored-revision comparison. Enabled only in the isolated development successor 56 (lead decision D03, 2026-12-13).
  // Not enabled in 42, 49, 50, 54 or the running 8817 checkpoint.
  var COMPARE_LIVE = true;
  var REV_ID_RE = /^REV-[0-9]{4,}$/;
  var CMP_ID_RE = /^CMP-[0-9a-f]{32}$/;
  var cmpLast = null; // last comparison reply, in memory only, labelled with project and pair
  var cmpList = null; // last saved-comparison list reply
  var activation = null;
  var cmpSeq = 0;
  var cmpImpact = null; // last downstream-states reply for the current comparison, in memory only
  // Bind the matrix to the concrete programme, independently of the visible schedule tab.
  var raci = null, watchRaci = false;
  function raciBound(b) {
    var c = A.compareLast(), r = concSched;
    if (!c || !c.body || !b || b.status !== "OK" || !b.response_sha256 ||
        b.project_id !== c.project || b.assessment_id !== c.body.assessment_id ||
        !r || r.http !== 200 || r.project !== c.project || r.assessment !== b.assessment_id || !r.body) return false;
    var s = r.body;
    if (b.programme_status === "NOT_COMPUTED") {
      var ii = iiStored, view = ii && ii.body && ii.body.view;
      return s.reason_code === "CONCRETE_DATES_NOT_COMPUTED" && ii && ii.http === 200 &&
        ii.project === c.project && ii.assessment === b.assessment_id && view && view.revision &&
        b.response_sha256 === view.revision.fingerprint && b.findings_fingerprint === b.response_sha256;
    }
    return b.programme_status === "COMPUTED" && s.status === "RESULT" && s.scope === "CONCRETE_ONLY" &&
      s.result && s.result.display_state === "CURRENT" && s.project_id === b.project_id && s.assessment_id === b.assessment_id &&
      s.response_sha256 === b.response_sha256 && (s.result.selection?.selected_strategy || null) === (b.selected_strategy || null);
  }
  function raciError(reply) {
    var code = reply.body && reply.body.reason_code;
    if (reply.http === 200 && reply.body && reply.body.status === "UNAVAILABLE") return "No findings yet for this comparison.";
    if (reply.http === 409 && code === "ASSESSMENT_STALE") return "This comparison is not active.";
    if (reply.http === 409 && code === "RACI_HISTORY_INVALID") return "The saved history was changed outside the app.";
    if (reply.http === 422 && code === "RACI_ASSIGNMENT_INCOMPLETE") return "Needs a Responsible and exactly one Accountable role first.";
    return "Not available.";
  }
  async function raciLoad(project, assessment, message) {
    watchRaci = true;
    var slot = raci = { project, assessment, pending: true };
    if (A.raciChanged) A.raciChanged();
    var reply = await readForComparison(project, assessment, "raci");
    if (raci !== slot) return;
    if (reply.http === 409 && ["RACI_RESULT_STALE", "RACI_CHANGED_ELSEWHERE"].includes(reply.body?.reason_code)) {
      message = "The matrix changed. Nothing was saved. Reloaded the current version.";
      reply = await readForComparison(project, assessment, "raci");
      if (raci !== slot) return;
    }
    raci = { project, assessment, body: reply.http === 200 && reply.body?.status === "OK" ? reply.body : null,
      message: message || "", error: reply.http === 200 && reply.body?.status === "OK" ? "" : raciError(reply) };
    if (A.raciChanged) A.raciChanged();
  }
  function raciState() {
    var c = A.compareLast();
    if (!raci || !c || !c.body || c.project !== raci.project || c.body.assessment_id !== raci.assessment) return null;
    if (raci.body && !raciBound(raci.body)) return { error: "The matrix does not match the current findings or programme. Reload the comparison.", message: raci.message };
    return raci;
  }
  var raciLetters = ["", "R", "A", "C", "I"];
  function nextLetter(letter) { return raciLetters[(raciLetters.indexOf(letter) + 1) % raciLetters.length]; }
  async function raciSave(row, role, name, status, basis) {
    var slot = raciState(), b = slot && slot.body;
    if (!b || slot.saving || !b.rows.includes(row) || !name.trim()) return;
    var body = { level: row.level, item_key: row.item_key, entered_by: name.trim(), response_sha256: b.response_sha256 };
    if (role) {
      if (!b.roles.includes(role)) return;
      var old = row.cells[role] || "";
      Object.assign(body, { kind: "ASSIGNMENT", role, expected_letter: old, letter: nextLetter(old) });
    } else {
      if (row.level !== "requirement_type" || !b.review_statuses.includes(status) || basis.trim().length < 10) return;
      Object.assign(body, { kind: "REVIEW_STATUS", review_status: status, expected_status: row.review_status, basis: basis.trim() });
    }
    slot.saving = true;
    var reply = await readForComparison(slot.project, slot.assessment, "raci", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    if (raci !== slot) return;
    slot.saving = false;
    if (reply.http === 409 && ["RACI_CHANGED_ELSEWHERE", "RACI_RESULT_STALE"].includes(reply.body?.reason_code))
      return raciLoad(slot.project, slot.assessment, "The matrix changed. Nothing was saved. Reloaded the current version.");
    if (reply.http === 200 && reply.body?.status === "OK") {
      slot.body = reply.body;
      slot.message = role ? role + " · " + (body.letter || "Unassigned") + " saved." : "Review status saved. Approval is unchanged.";
      opsLoad(slot.project, slot.assessment);
    } else if (reply.http === 422 && reply.body?.reason_code === "RACI_ASSIGNMENT_INCOMPLETE") {
      slot.message = raciError(reply);
    } else {
      slot.body = null;
      slot.error = raciError(reply);
      slot.message = "";
    }
    if (A.raciChanged) A.raciChanged();
  }
  // Operational record (declared objectives against the programmes) and the declared objectives. In memory only; a late reply never replaces a newer one.
  var ops = null, objectives = null;
  // The service names the works after its first material. The pages speak of structural works. Figures, identifiers and texts typed by people stay as received.
  var WORDING = [[/\bConcrete structure deadline/g, "Structure deadline"], [/\bConcrete works/g, "Structural works"], [/\bconcrete works/g, "structural works"], [/\b(T|t)he concrete cost/g, "$1he cost of the structural works"], [/\bcomputed concrete cost/g, "computed cost of the structural works"]];
  function opsWording(v) {
    if (v && typeof v === "object") Object.keys(v).forEach(function (k) {
      if (typeof v[k] !== "string") opsWording(v[k]);
      else if (k === "label" || k === "reason" || k === "method") WORDING.forEach(function (w) { v[k] = v[k].replace(w[0], w[1]); });
    });
    return v;
  }
  function opsNotify(what) { if (A.opsChanged) A.opsChanged(what); }
  function opsBound(b) {
    var c = A.compareLast(), s = concSched;
    if (!c || !c.body || !b || b.project_id !== c.project || !s || s.pending || s.project !== c.project || s.assessment !== c.body.assessment_id) return false;
    var live = s.http === 200 && s.body && s.body.status === "RESULT", n = b.binding;
    if (!n || n.assessment_id !== c.body.assessment_id) return false;
    if (b.status !== "OK") return !live;
    return !!live && n.response_sha256 === s.body.response_sha256 && ((s.body.result.selection || {}).selected_strategy || null) === ((b.decision || {}).selected || null);
  }
  async function opsLoad(project, assessment, message) {
    var slot = ops = { project: project, assessment: assessment, pending: true, message: message || "" };
    opsNotify("operations");
    var reply = await readForComparison(project, assessment, "operations");
    opsWording(reply && reply.body);
    if (ops !== slot) return;
    slot.pending = false;
    if (reply.http === 200 && reply.body && ["OK", "UNAVAILABLE"].includes(reply.body.status)) slot.body = reply.body;
    else slot.error = reply.http === 409 && reply.body && reply.body.reason_code === "ASSESSMENT_STALE" ? "This comparison is not active." : "The operational record could not be read." + (reply.body && reply.body.reason_code ? " Reason: " + reply.body.reason_code + "." : "");
    opsNotify("operations");
  }
  function opsReload(message) { var c = A.compareLast(); if (c && c.body && c.body.assessment_id) return opsLoad(c.project, c.body.assessment_id, message); ops = null; opsNotify("operations"); }
  function opsState() {
    var c = A.compareLast();
    if (!ops || !c || !c.body || ops.project !== c.project || ops.assessment !== c.body.assessment_id) return null;
    if (ops.body && !opsBound(ops.body)) return { error: "The operational record does not match the open programme. Reload the page.", message: ops.message };
    return ops;
  }
  function objectivesRequest(project, request) {
    return fetch("v1/ifc/projects/" + encodeURIComponent(project) + "/objectives", Object.assign({ method: "GET", credentials: "same-origin", cache: "no-store" }, request))
      .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b }; }, function () { return { http: r.status, body: null }; }); })
      .catch(function () { return { http: 0, body: null }; });
  }
  async function objectivesLoad(project, message) {
    if (!validIfcProjectId(project)) return;
    var slot = objectives = { project: project, pending: true, message: message || "" };
    opsNotify("objectives");
    var reply = await objectivesRequest(project);
    if (objectives !== slot) return;
    slot.pending = false;
    if (reply.http === 200 && reply.body && reply.body.status === "OK" && reply.body.project_id === project) slot.body = reply.body;
    else slot.error = reply.body && reply.body.reason_code === "OBJECTIVES_HISTORY_INVALID" ? "The saved objectives were changed outside the app." : reply.http === 404 ? "Objectives can be saved after the project is created on the server." : "The objectives could not be read.";
    opsNotify("objectives");
  }
  async function objectivesSave(values, name) {
    var slot = objectives;
    if (!slot || !slot.body || slot.saving) return { ok: false };
    slot.saving = true;
    var reply = await objectivesRequest(slot.project, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entered_by: name.trim(), expected_version: slot.body.version, objectives: values }) });
    if (objectives !== slot) return { ok: false, superseded: true };
    slot.saving = false;
    var code = reply.body && reply.body.reason_code;
    if (reply.http === 200 && reply.body && reply.body.status === "OK") {
      slot.body = reply.body;
      slot.message = "Saved as version " + reply.body.version + ".";
      opsNotify("objectives");
      opsReload();
      return { ok: true };
    }
    if (code === "OBJECTIVES_CHANGED_ELSEWHERE") { await objectivesLoad(slot.project, "The objectives were changed elsewhere. Nothing was saved. The current version is shown."); opsReload(); return { ok: false, reloaded: true }; }
    return { ok: false, code: code || "SERVER_UNAVAILABLE", field: reply.body && reply.body.field };
  }
  async function recoveryCostSave(strategy, eur, basis, name) {
    var slot = opsState();
    if (!slot || !slot.body || slot.body.status !== "OK" || slot.saving) return { ok: false };
    slot.saving = true;
    var reply = await readForComparison(slot.project, slot.assessment, "recovery-costs", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ strategy_id: strategy, extra_cost_eur: eur, basis: basis.trim(), entered_by: name.trim(), response_sha256: slot.body.binding.response_sha256 }) });
    if (ops !== slot) return { ok: false, superseded: true };
    slot.saving = false;
    if (reply.http === 200 && reply.body && reply.body.status === "OK") { slot.body = reply.body; slot.message = "Cost for " + strategy + " saved. Approval is unchanged."; opsNotify("operations"); return { ok: true }; }
    if (reply.http === 409) { await opsReload("Nothing was saved. The current record was loaded again. Reason: " + (reply.body && reply.body.reason_code || "CONFLICT") + "."); return { ok: false, reloaded: true }; }
    return { ok: false, code: reply.body && reply.body.reason_code || "SERVER_UNAVAILABLE" };
  }
  var comparisonGraph = null;
  // A new request owns the slot immediately, even when only the selection changed.
  async function loadGraph(project, assessment) {
    var slot = comparisonGraph = { project: project, assessment: assessment, pending: true };
    if (A.graphChanged) A.graphChanged();
    var res = await readForComparison(project, assessment, "graph");
    if (comparisonGraph !== slot) return;
    if (res.http === 409 && res.body && res.body.reason_code === "GRAPH_SOURCE_CHANGED") {
      res = await readForComparison(project, assessment, "graph");
      if (comparisonGraph !== slot) return;
    }
    comparisonGraph = res;
    if (A.graphChanged) A.graphChanged();
  }
  var generation = null;
  // A new comparison invalidates all pending reads, timers and submissions.
  function generationCurrent(g) {
    var c = A.compareLast();
    return generation === g && c && c.project === g.project && c.body && c.body.assessment_id === g.assessment;
  }
  async function generationStatus(g, notify, following) {
    if (!generationCurrent(g)) return;
    var reply = await readForComparison(g.project, g.assessment, "concrete-programme/generation");
    if (!generationCurrent(g)) return;
    var b = reply.body, ok = reply.http === 200 && b && b.project_id === g.project && b.assessment_id === g.assessment;
    var run = ok && b.run;
    g.error = ok ? null : (b && b.reason_code || "STATUS_UNAVAILABLE");
    if (ok) g.body = b;
    var terminal = run && ["COMPLETED", "FAILED"].includes(run.state);
    g.running = !!(ok && (b.busy || run && !terminal) || following && !terminal);
    if (g.running) {
      if (following) notify(false);
      global.setTimeout(function () { generationStatus(g, notify, true); }, ok ? 1000 : 4000);
    } else if (following && terminal) {
      if (run.state === "COMPLETED") {
        g.running = true;
        await Promise.all([A.concreteRead(g.project, g.assessment), A.ifcInformationIntelligence(g.project, g.assessment), opsReload()]); // RC15: the operational record is read again, otherwise the overview keeps "not generated yet" until the page is reloaded
        g.running = false;
      }
      if (generationCurrent(g)) notify(true);
    }
  }
  var concStored = null, concSched = null; // concrete-only activities and their stored scheduling result, in memory only
  var evidence = {}; // loading state of the stored results: { project, state }
  var storedGen = 0; // changes whenever the stored results are cleared, so that they are read again
  var schedBasis = "concrete"; // which result set the programme views show: "concrete" or "stages"
  var schedStored = null; // last stored-scheduling reply for the current comparison, in memory only
  var actStored = null; // last activity-register reply for the current comparison, in memory only
  var qtyStored = null; // last concrete-quantity reply for the current comparison, in memory only
  // One GET for a saved comparison. The reply carries the project and comparison it was asked for.
  function readForComparison(projectId, assessmentId, leaf, request) {
    var tag = { http: -1, project: projectId, assessment: assessmentId, body: null };
    if (!COMPARE_LIVE) return Promise.resolve(Object.assign(tag, { held: true }));
    if (!validIfcProjectId(projectId) || !CMP_ID_RE.test(assessmentId)) return Promise.resolve(Object.assign(tag, { local_refusal: "REQUEST_INVALID" }));
    return fetch("v1/ifc/projects/" + encodeURIComponent(projectId) + "/comparisons/" + encodeURIComponent(assessmentId) + "/" + leaf,
      request || { method: "GET", credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.json().then(function (b) { return Object.assign({}, tag, { http: r.status, body: b }); }, function () { return Object.assign({}, tag, { http: r.status }); }); })
      .catch(function () { return Object.assign({}, tag, { http: 0 }); });
  }
  var iiStored = null; // last information-intelligence reply for the current comparison, in memory only
  // Standard base64 of a byte array, built in chunks so large files do not exhaust the call stack.
  function bytesToBase64(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(s);
  }
  function ifcRequestBody(projectId, role, filename, bytes) {
    return JSON.stringify({ project_id: projectId, role: role, filename: filename, content_base64: bytesToBase64(bytes) });
  }
  // SHA-256 hex of raw bytes (Web Crypto).
  function sha256HexBytes(buf) {
    return global.crypto.subtle.digest("SHA-256", buf).then(function (d) {
      return Array.from(new Uint8Array(d)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    });
  }
  // Live authorized display stays off until Claude 5 accepts the AUTHORIZED path and the live bindings (SCHEDULING-CLOSURE-07 L3).
  var LIVE_AUTHORIZED_DISPLAY = false;
  // SHA-256 hex of a UTF-8 string, via Web Crypto (available on localhost).
  function sha256Hex(s) {
    var bytes = new TextEncoder().encode(s);
    return global.crypto.subtle.digest("SHA-256", bytes).then(function (buf) {
      return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    });
  }
  var ENVELOPE_KEYS = ["clearance_ref", "mode", "qualification_ref", "result", "result_ref"];
  // Code-point order (matches the backend), not the default UTF-16 sort.
  function codePointCompare(a, b) {
    var x = Array.from(a), y = Array.from(b), n = Math.min(x.length, y.length);
    for (var i = 0; i < n; i++) {
      var p = x[i].codePointAt(0), q = y[i].codePointAt(0);
      if (p !== q) return p < q ? -1 : 1;
    }
    return x.length === y.length ? 0 : (x.length < y.length ? -1 : 1);
  }
  // Canonical JSON: keys in code-point order, separators , and :, no NaN, Infinity, non-integer or unsafe-integer numbers (matches the backend's UNSAFE_INTEGER refusal).
  function canonicalJson(v) {
    if (v === null) return "null";
    if (typeof v === "string") return JSON.stringify(v);
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "number") {
      if (!Number.isSafeInteger(v)) throw new Error("non-canonical number");
      return String(v);
    }
    if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
    if (typeof v === "object") {
      return "{" + Object.keys(v).sort(codePointCompare).map(function (k) { return JSON.stringify(k) + ":" + canonicalJson(v[k]); }).join(",") + "}";
    }
    throw new Error("non-canonical value");
  }
  /* reply: the route's { envelope, decision }. held: what the frontend holds { result_id, revision_pair, programme_sha256, audience, generation }.
   * hasher: async function(string) -> lowercase SHA-256 hex of its UTF-8 bytes. Returns { display: true|false, reason }. */
  function consumeDisplayReply(reply, held, hasher, currentGeneration) {
    var fail = function (why) { return Promise.resolve({ display: false, reason: why }); };
    if (!reply || typeof reply !== "object" || Array.isArray(reply)) return fail("malformed reply");
    if (Object.keys(reply).sort().join(",") !== "decision,envelope") return fail("reply must have exactly the two keys envelope and decision");
    if (!reply.envelope || typeof reply.envelope !== "object" || !reply.decision || typeof reply.decision !== "object") return fail("malformed reply");
    var env = reply.envelope, d = reply.decision;
    var keys = Object.keys(env).sort();
    if (keys.join(",") !== ENVELOPE_KEYS.join(",")) return fail("envelope does not have exactly the five R05 6.1 keys");
    if (d.contract !== DECISION_CONTRACT) return fail("unexpected decision contract version");
    if (d.decision !== "AUTHORIZED") return fail("decision is not AUTHORIZED");
    if (d.expired === true) return fail("authorization expired");
    if (!held || held.generation !== currentGeneration) return fail("stale display (programme, audience or project changed)");
    if (typeof d.programme_sha256 !== "string" || !d.programme_sha256) return fail("programme digest missing");
    if (d.result_id !== held.result_id) return fail("result_id mismatch");
    if (d.revision_pair !== held.revision_pair) return fail("revision_pair mismatch");
    if (d.programme_sha256 !== held.programme_sha256) return fail("programme_sha256 mismatch");
    if (d.audience !== held.audience) return fail("audience mismatch");
    var canon;
    try { canon = canonicalJson(Object.keys(env).reduce(function (o, k) { o[k] = env[k]; return o; }, {})); }
    catch (e) { return fail("envelope is not canonical"); }
    // A synchronous hasher error must become a refusal, not a thrown exception.
    return Promise.resolve().then(function () { return hasher(canon); }).then(function (hex) {
      if (hex !== d.envelope_sha256) return { display: false, reason: "envelope_sha256 mismatch" };
      return { display: true, reason: "bound" };
    }, function () { return { display: false, reason: "hash unavailable" }; });
  }
  function displayKeyOf(envelope, audience) {
    var rid = envelope && envelope.result ? envelope.result.result_id : "";
    return String(rid || "") + "|" + String((envelope && envelope.programme_sha256) || "") + "|" + String(audience || "");
  }

  function markStale(prog, rev) {
    bumpDisplayGeneration();
    prog.current_sha256 = null;
    prog.resultsStale = true;
    prog.staleReason = "Programme edited (" + rev + "). SEQ results computed under the earlier programme are stale.";
  }

  function reaches(acts, from, target) {
    var seen = {}, stack = [from];
    while (stack.length) {
      var n = stack.pop();
      if (n === target) return true;
      if (seen[n]) continue;
      seen[n] = true;
      acts.forEach(function (x) { if (x.deps.indexOf(n) >= 0) stack.push(x.id); });
    }
    return false;
  }

  function cloneActivities(list) {
    return list.map(function (a) {
      // Duration fields (R05 15.10, C2): derived, manual override, source and effective are kept apart.
      // dur is the working-day editor value and is not an engine input. duration_effective_min, in minutes, is the only engine duration input.
      return { id: a.id, name: a.name, start: a.start, dur: a.dur, deps: a.deps.slice(), trade: a.trade,
        source_ref: a.source_ref || ("ILLUSTRATIVE-DEMO-SCHEDULE:" + a.id),
        duration_quantity_derived_min: a.duration_quantity_derived_min != null ? a.duration_quantity_derived_min : null,
        duration_manual_override_min: a.duration_manual_override_min != null ? a.duration_manual_override_min : null,
        duration_source: a.duration_source || "declared",
        // The engine input is minutes. The illustrative dur is in working days, so it is never copied into this field.
        // Without a minutes value the input stays null and the unit is UNAVAILABLE (line duration_unit below).
        duration_effective_min: a.duration_effective_min != null ? a.duration_effective_min : null,
        duration_unit: a.duration_effective_min != null ? "minutes" : "UNAVAILABLE" };
    });
  }

  function emptyProject(id) {
    return {
      id: id, status: "draft", lastStep: 0,
      identity: { name: "", location: "", typology: "", ribaStage: "" },
      baseline: { startDate: "", completionDate: "", budget: "", currency: "", milestones: "" },
      objectives: { priority: "", environmentalTargets: "", constraints: "" },
      stakeholders: { projectManager: "", architect: "", engineer: "", contractor: "", client: "" },
      files: [], selectedRevisionSeq: null, requirements: [], proposals: [], decisions: [],
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
  }

  function filled(v) { return String(v == null ? "" : v).trim().length > 0; }

  function stepComplete(p, step) {
    return step.required.every(function (pair) { return filled(p[pair[0]] && p[pair[0]][pair[1]]); });
  }

  function completeness(p) {
    return STEPS.every(function (s) { return stepComplete(p, s); });
  }

  // Checkpoint 2 kept single-project data globally. Move it into one project record.
  function migrateV2(old) {
    var s = blank();
    s.audit = old.audit || [];
    if (old.project || (old.files && old.files.length)) {
      var p = emptyProject("P1");
      var src = old.project || {};
      p.identity.name = src.name || "Migrated project";
      p.baseline.startDate = src.baselineStart || "";
      p.baseline.completionDate = src.completionDate || "";
      p.baseline.budget = src.budget || "";
      p.baseline.currency = src.currency || "EUR";
      p.baseline.milestones = src.milestones || "";
      p.objectives.environmentalTargets = src.carbonObjective || "";
      p.files = (old.files || []).map(function (f) {
        return Object.assign({}, f, { revisionId: f.role === "baseline" ? "REV-0001" : "REV-" + pad4((f.seq || 0) + 1) });
      });
      p.selectedRevisionSeq = old.selectedRevisionSeq || null;
      p.requirements = old.requirements || [];
      p.proposals = old.proposals || [];
      p.decisions = old.decisions || [];
      p.status = completeness(p) ? "complete" : "draft";
      s.projects = [p];
      s.activeProjectId = "P1";
    }
    return s;
  }

  function load() {
    var s = null;
    try {
      var raw = global.localStorage && global.localStorage.getItem(STORE_KEY);
      if (raw) s = JSON.parse(raw);
      if (!s) {
        var oldRaw = global.localStorage && global.localStorage.getItem(OLD_KEY);
        if (oldRaw) s = migrateV2(JSON.parse(oldRaw));
      }
    } catch (e) { s = null; }
    return Object.assign(blank(), s || {});
  }

  var store = load();
  var state = { illustrative: false, role: "pm" };
  // Application mode (lead directive, final demonstration): "live" = current integrated backend and eligible live operations only;
  // "research" = controlled research demonstration (historical, labelled). No research dataset is designated yet, so none is loaded.
  var appMode = "live";

  // The chosen basis is saved per project and comparison. Null while no comparison of the active project is loaded.
  function basisKey() {
    var c = A.compareLast(), id = c && c.body && c.body.assessment_id;
    return id && c.project ? c.project + "|" + id : null;
  }

  function persist() {
    try { global.localStorage && global.localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* memory only */ }
  }

  function audit(action, entity, detail) {
    store.audit.push({ at: new Date().toISOString(), action: action, entity: entity, detail: detail || "",
      projectId: store.activeProjectId || null });
    if (store.audit.length > 500) store.audit.shift();
    persist();
  }

  function result(status, data, source, dims) {
    return { status: status, data: data === undefined ? null : data, source: source, dims: dims || NOT_ESTABLISHED };
  }

  function noProject() {
    return result("INPUT REQUIRED", null, "No active project. Select or create a project first.");
  }

  function revisionFilesOf(p) { return p.files.filter(function (x) { return x.role === "revision"; }); }

  var A = {
    state: state,
    store: store,
    ROLES: ROLES,
    PRIORITIES: PRIORITIES,
    STEPS: STEPS,

    setIllustrative: function (on) { state.illustrative = !!on; },
    setRole: function (r) { state.role = r; bumpDisplayGeneration(); },

    /* Time source for registry validity checks (R05 12.8, D2). Fail closed: the browser clock is NOT trusted.
     * With no trusted source (window.PMITimeSource), this returns null and the time-dependent check is NOT ASSESSED.
     * Claude 11 advice (register row 2): do not substitute the browser clock. */
    nowUTC: function () {
      var src = global.PMITimeSource;
      if (typeof src !== "function") return null;
      var t = src();
      if (typeof t === "string" && !isNaN(Date.parse(t))) return new Date(Date.parse(t)).toISOString();
      return null;
    },

    /* ---------- Projects ---------- */
    projects: function () { return store.projects; },
    activeProject: function () {
      for (var i = 0; i < store.projects.length; i++) if (store.projects[i].id === store.activeProjectId) return store.projects[i];
      return null;
    },
    newDraft: function () {
      var id = "P" + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
      var p = emptyProject(id);
      store.projects.push(p);
      store.activeProjectId = id;
      audit("project.draft_created", id, "");
      return p;
    },
    setActive: function (id) {
      if (!A.projects().some(function (p) { return p.id === id; })) return;
      store.activeProjectId = id; bumpDisplayGeneration();
      A.clearStoredResults();
      audit("project.opened", id, "");
      persist();
    },
    clearActive: function () { store.activeProjectId = null; bumpDisplayGeneration(); A.clearStoredResults(); persist(); },
    stepsFor: function (p) {
      return STEPS.map(function (s) {
        return { n: s.n, key: s.key, label: s.label, done: !!p && stepComplete(p, s) };
      });
    },
    /* Saves one onboarding step into the active project. Incomplete projects stay drafts. */
    saveStep: function (n, data) {
      var p = A.activeProject();
      if (!p) return noProject();
      if (n === 1) p.identity = Object.assign({}, p.identity, data);
      if (n === 2) p.baseline = Object.assign({}, p.baseline, data);
      if (n === 3) p.objectives = Object.assign({}, p.objectives, data);
      if (n === 4) p.stakeholders = Object.assign({}, p.stakeholders, data);
      p.lastStep = Math.max(p.lastStep || 0, n);
      p.updatedAt = new Date().toISOString();
      p.status = completeness(p) ? "complete" : "draft";
      audit("project.step_saved", "step " + n, p.status);
      persist();
      return A.project();
    },
    project: function () {
      var p = A.activeProject();
      if (!p) return noProject();
      return result("USER-ENTERED", p, "Entered in this browser. Status: " + p.status.toUpperCase(), USER_DIMS);
    },

    /* Overview tiles. Each value is the project's own record or an explicit state. */
    summary: function () {
      var p = A.activeProject();
      if (!p) return null;
      var b = p.baseline, o = p.objectives;
      return {
        programme: b.startDate ? result("USER-ENTERED", { start: b.startDate, end: b.completionDate || "" },
          b.completionDate ? "Planned start and target completion as entered" : "Planned start entered; completion not entered", USER_DIMS) :
          result("INPUT REQUIRED", null, "Planned start not entered"),
        cost: b.budget ? result("USER-ENTERED", { amount: b.budget, currency: b.currency || "EUR" }, "Approved budget as entered", USER_DIMS) :
          result("INPUT REQUIRED", null, "Approved budget not entered"),
        carbon: o.environmentalTargets ? result("USER-ENTERED", o.environmentalTargets, "Environmental targets as entered", USER_DIMS) :
          result("INPUT REQUIRED", null, "Environmental targets not entered"),
        decisions: p.decisions.length ? result("NOT APPROVED", p.decisions.length, "Preferred strategies recorded; none is an authorized revision") :
          result("INPUT REQUIRED", 0, "No strategy preference recorded")
      };
    },

    /* ---------- Model identity (per project) ---------- */
    files: function () { var p = A.activeProject(); return p ? p.files : []; },
    /* The original baseline is fixed once recorded (Requirement 8). It is never replaced or overwritten. */
    setBaseline: function (f) {
      var p = A.activeProject(); if (!p) return { ok: false, reason: "No active project." };
      if (p.files.some(function (x) { return x.role === "baseline"; })) {
        audit("model.baseline_refused", f.name, "original baseline is fixed");
        return { ok: false, reason: "The original baseline is fixed for this project and cannot be replaced. Upload a revision instead." };
      }
      p.files.unshift(Object.assign({ role: "baseline", seq: 0, revisionId: "REV-0001", note: "Original baseline",
        addedAt: new Date().toISOString() }, f));
      audit("model.baseline_set", f.name, f.sha256);
      persist();
      return { ok: true, reason: "" };
    },
    /* Records a model version only. It does not create a project or authorise a programme revision. */
    addRevisionFile: function (f, note) {
      var p = A.activeProject(); if (!p) return null;
      var seq = revisionFilesOf(p).length + 1;
      var rec = Object.assign({ role: "revision", seq: seq, revisionId: "REV-" + pad4(seq + 1), note: note || "",
        addedAt: new Date().toISOString() }, f);
      p.files.push(rec);
      p.selectedRevisionSeq = seq;
      audit("model.revision_added", rec.revisionId, f.name + " " + f.sha256);
      persist();
      return rec;
    },
    selectRevision: function (seq) {
      var p = A.activeProject(); if (!p) return;
      p.selectedRevisionSeq = seq;
      audit("model.revision_selected", "R" + seq, "");
      persist();
    },
    baselineFile: function () { var p = A.activeProject(); return p ? (p.files.find(function (x) { return x.role === "baseline"; }) || null) : null; },
    revisionFiles: function () { var p = A.activeProject(); return p ? revisionFilesOf(p) : []; },
    selectedRevision: function () {
      var p = A.activeProject(); if (!p) return null;
      var revs = revisionFilesOf(p);
      return revs.find(function (x) { return x.seq === p.selectedRevisionSeq; }) || revs.slice(-1)[0] || null;
    },
    pairKey: function () {
      var b = A.baselineFile(), r = A.selectedRevision();
      if (!b || !r) return null;
      return b.sha256.slice(0, 16) + "|" + r.sha256.slice(0, 16);
    },
    pair: function () {
      var b = A.baselineFile(), r = A.selectedRevision();
      if (!A.activeProject()) return noProject();
      if (!b || !r) return result("INPUT REQUIRED", null, "Baseline and at least one revision are required to form a model pair");
      return result("NOT INTEGRATED", { baseline: b, revision: r, key: A.pairKey() },
        "Model pair identity recorded; comparison engine not connected");
    },
    comparisonEngine: function () {
      if (!A.activeProject()) return noProject();
      var key = A.pairKey();
      if (!key) return result("INPUT REQUIRED", null, "No model pair");
      return result("NOT INTEGRATED", { key: key }, "Computational comparison adapter not connected (Claude 11 integration pending)");
    },
    changedElements: function () { return result("INPUT REQUIRED", null, "Requires a qualified model comparison"); },
    requirements: function () { return result("MAPPING UNRESOLVED", null, "Revision to construction requirement mapping is not established"); },
    activityLinks: function () { return result("MAPPING UNRESOLVED", null, "Requirement to affected activity linkage is not established"); },

    /* ---------- Requirements and proposals (per project, stamped with the pair) ---------- */
    requirementItems: function () {
      var p = A.activeProject(); if (!p) return [];
      var key = A.pairKey();
      return p.requirements.map(function (q) {
        var stale = !key || q.pairKey !== key;
        return Object.assign({}, q, { stale: stale, status: stale ? "WITHHELD" : "MAPPING UNRESOLVED" });
      });
    },
    addRequirement: function (q) {
      var p = A.activeProject(); if (!p) return;
      p.requirements.push(Object.assign({ id: "REQ-" + (p.requirements.length + 1), pairKey: A.pairKey() }, q));
      audit("requirement.added", "REQ", q.description);
      persist();
    },
    proposalItems: function () {
      var p = A.activeProject(); if (!p) return [];
      var key = A.pairKey();
      return p.proposals.map(function (x) {
        var stale = !key || x.pairKey !== key;
        return Object.assign({}, x, { stale: stale, status: stale ? "WITHHELD" : "NOT APPROVED" });
      });
    },
    addProposal: function (x) {
      var p = A.activeProject(); if (!p) return;
      p.proposals.push(Object.assign({ id: "PROP-" + (p.proposals.length + 1), pairKey: A.pairKey() }, x));
      audit("proposal.recorded", "PROP", x.name);
      persist();
    },

    /* ---------- Programme ---------- */
    programmeStates: function () {
      var p = A.activeProject() || { baseline: {} };
      var start = p.baseline.startDate;
      return [
        { label: "Original project baseline", status: start ? "USER-ENTERED" : "INPUT REQUIRED",
          value: start ? start + (p.baseline.completionDate ? " to " + p.baseline.completionDate : "") : "" },
        { label: "Current approved programme", status: "INPUT REQUIRED", value: "" },
        { label: "Proposed recovery strategy", status: "NOT ASSESSED", value: "" },
        { label: "Proposed programme revision", status: "NOT ASSESSED", value: "" },
        { label: "Authorized programme revision", status: "NOT APPROVED", value: "Not approved. Current approved programme unchanged." }
      ];
    },
    schedule: function () {
      var prog = A.programme();
      if (prog) return result("HYPOTHETICAL", { label: prog.label, activities: prog.current.activities }, prog.source,
        { maturity: "illustrative", qualification: "none", availability: "this project only", release: "not released" });
      if (state.illustrative) return result("HYPOTHETICAL", ILLUSTRATIVE_SCHEDULE, "Demonstration data (not a project result)",
        { maturity: "illustrative", qualification: "none", availability: "demonstration only", release: "demonstration only" });
      return result("INPUT REQUIRED", null, "No admitted schedule connected");
    },

    /* ---------- Programme editing (Workspace 06; R05 section 13) ----------
     * The project programme is a separate record. The baseline and every earlier revision are kept.
     * An edit is refused, not applied, if it breaks a predecessor or successor dependency.
     * Any applied edit marks the project's SEQ results stale (R05 13.1). */
    programme: function () {
      var p = A.activeProject();
      return p && p.programme ? p.programme : null;
    },
    startProgramme: function () {
      var p = A.activeProject(); if (!p) return noProject();
      if (!p.programme) {
        p.programme = {
          label: "Project programme (copied from demonstration schedule)",
          source: "Copied from the illustrative demonstration schedule. Not an approved programme or a project result.",
          baseline: { activities: cloneActivities(ILLUSTRATIVE_SCHEDULE.activities) },
          current: { activities: cloneActivities(ILLUSTRATIVE_SCHEDULE.activities) },
          revisions: [], current_sha256: null, resultsStale: false, staleReason: ""
        };
        audit("programme.started", "PR-0000", "copied from demonstration schedule");
        persist();
      }
      return A.schedule();
    },
    validateEdit: function (id, start, dur) {
      var prog = A.programme();
      // Codes follow R05 section 15.7 (EDIT_*), per R05 15.10 precedence.
      // Precedence (predecessor or successor) has no dedicated EDIT_* code in 15.7; it is refused as
      // EDIT_UNSUPPORTED with the reason stated. Pending confirmation from Claude 4.
      if (!prog) return { ok: false, code: "EDIT_UNSUPPORTED", reason: "No project programme. Start the programme first." };
      var acts = prog.current.activities;
      var a = acts.filter(function (x) { return x.id === id; })[0];
      if (!a) return { ok: false, code: "EDIT_UNKNOWN_ACTIVITY", reason: "Unknown activity" };
      var s = Number(start), d = Number(dur);
      if (dur === "" || !Number.isInteger(d)) return { ok: false, code: "EDIT_INVALID_DURATION", reason: "Duration must be a whole number of working days" };
      if (d < 1) return { ok: false, code: "EDIT_INVALID_DURATION", reason: "Duration must be at least 1 working day" };
      if (start === "" || !Number.isInteger(s)) return { ok: false, code: "EDIT_CALENDAR_VIOLATION", reason: "Start must be a whole working day" };
      if (s < 0) return { ok: false, code: "EDIT_CALENDAR_VIOLATION", reason: "Start cannot be before day 0 (calendar horizon)" };
      for (var i = 0; i < a.deps.length; i++) {
        var pa = acts.filter(function (x) { return x.id === a.deps[i]; })[0];
        if (pa && s < pa.start + pa.dur) return { ok: false, code: "EDIT_UNSUPPORTED", reason: "Precedence: starts before predecessor " + pa.id + " finishes (day " + (pa.start + pa.dur) + ")" };
      }
      var succ = acts.filter(function (x) { return x.deps.indexOf(id) >= 0; });
      for (var j = 0; j < succ.length; j++) {
        if (succ[j].start < s + d) return { ok: false, code: "EDIT_UNSUPPORTED", reason: "Precedence: would finish after successor " + succ[j].id + " starts (day " + succ[j].start + "). Move the successor first." };
      }
      return { ok: true, reason: "" };
    },
    /* set_duration (R05 15.1, C2). Writes only duration_manual_override_min and duration_source;
     * the derived field is never changed. The start is not changed here: set_proposed_start is pending. */
    applyEdit: function (id, start, dur) {
      var prog = A.programme();
      if (!prog) return { ok: false, code: "EDIT_UNSUPPORTED", reason: "set_duration refused: no project programme. Start the programme first." };
      var a = prog.current.activities.filter(function (x) { return x.id === id; })[0];
      if (a && start !== "" && Number(start) !== a.start) {
        var sm = "set_proposed_start " + id + " refused: EDIT_UNSUPPORTED. Pending the programme-edit endpoint (R05 15.9). The start is not changed locally.";
        audit("programme.edit_refused", id, sm);
        return { ok: false, code: "EDIT_UNSUPPORTED", reason: sm };
      }
      var check = A.validateEdit(id, a ? String(a.start) : start, dur);
      if (!check.ok) {
        var msg = "set_duration " + id + " refused: " + check.code + ". " + check.reason;
        audit("programme.edit_refused", id, msg);
        return { ok: false, code: check.code, reason: msg };
      }
      var before = { dur: a.dur, duration_source: a.duration_source, duration_manual_override_min: a.duration_manual_override_min };
      a.dur = Number(dur);
      a.duration_manual_override_min = a.dur;
      a.duration_source = "manual_override";
      // The entered value is in working days (the editor's unit), not the minutes the engine receives. It is not copied into the minutes field.
      a.duration_effective_min = null;
      var rev = "PR-" + pad4(prog.revisions.length + 1);
      prog.revisions.push({ rev: rev, at: new Date().toISOString(), op: "set_duration", activity: id, before: before,
        after: { dur: a.dur, duration_source: a.duration_source, duration_manual_override_min: a.duration_manual_override_min },
        warning: "W_MANUAL_OVERRIDE", activities: cloneActivities(prog.current.activities), programme_sha256: null });
      markStale(prog, rev);
      audit("programme.edit_applied", rev, "set_duration " + id + " manual_override " + before.dur + "->" + a.dur);
      return { ok: true, reason: "", revId: rev };
    },

    /* set_dependency (R05 15.1, C1): add or remove one FS edge, zero lag only (serial profile). */
    validateDependency: function (action, predId, succId) {
      var prog = A.programme();
      if (!prog) return { ok: false, code: "EDIT_UNSUPPORTED", reason: "No project programme." };
      var acts = prog.current.activities;
      var p = acts.filter(function (x) { return x.id === predId; })[0];
      var s = acts.filter(function (x) { return x.id === succId; })[0];
      if (!p || !s) return { ok: false, code: "EDIT_UNKNOWN_ACTIVITY", reason: "Unknown predecessor or successor" };
      if (predId === succId) return { ok: false, code: "EDIT_CYCLE", reason: "An activity cannot depend on itself" };
      var present = s.deps.indexOf(predId) >= 0;
      if (action === "add") {
        if (present) return { ok: false, code: "EDIT_DUPLICATE_EDGE", reason: "The edge " + predId + " to " + succId + " already exists" };
        if (reaches(acts, succId, predId)) return { ok: false, code: "EDIT_CYCLE", reason: "Adding this edge would close a cycle" };
        if (s.start < p.start + p.dur) return { ok: false, code: "EDIT_UNSUPPORTED", reason: "Precedence: successor " + succId + " starts before predecessor " + predId + " finishes. Start is not editable here (set_proposed_start pending)." };
        return { ok: true, reason: "" };
      }
      if (action === "remove") {
        // R05 15.11: the protected TC-PAD edge SET-OUT -> PLACE-COMPACT (FS, zero lag) is never removed.
        // Activity identifiers still to be confirmed against the TC-PAD profile records (R05 15.11 item 2).
        // Backend codes (Claude 11, R05 15.11): SET-OUT or PLACE-COMPACT identifiers are unverified, so the profile is unresolved.
        if ((predId === "SET-OUT" || predId === "PLACE-COMPACT" || succId === "SET-OUT" || succId === "PLACE-COMPACT"))
          return { ok: false, code: "EDIT_PROFILE_UNRESOLVED", reason: "Removal of " + predId + " to " + succId + " needs a resolved TC-PAD profile. The SET-OUT and PLACE-COMPACT identifiers are not yet verified, so removal is refused." };
        // Connectivity and reachability check is not built: every other removal is unsupported. Nothing is accepted by removal today.
        return { ok: false, code: "EDIT_UNSUPPORTED", reason: "Removal of " + predId + " to " + succId + " is not supported: the connectivity and reachability check is not built. Nothing is accepted by removal yet." };
      }
      return { ok: false, code: "EDIT_UNSUPPORTED", reason: "Unknown dependency action" };
    },
    applyDependency: function (action, predId, succId) {
      var prog = A.programme();
      var check = A.validateDependency(action, predId, succId);
      var label = "set_dependency " + action + " " + predId + " to " + succId;
      if (!check.ok) {
        var msg = label + " refused: " + check.code + ". " + check.reason;
        audit("programme.edit_refused", succId, msg);
        return { ok: false, code: check.code, reason: msg };
      }
      var s = prog.current.activities.filter(function (x) { return x.id === succId; })[0];
      if (action === "add") s.deps.push(predId);
      else s.deps = s.deps.filter(function (x) { return x !== predId; });
      var rev = "PR-" + pad4(prog.revisions.length + 1);
      prog.revisions.push({ rev: rev, at: new Date().toISOString(), op: "set_dependency", action: action,
        predecessor_id: predId, successor_id: succId, relation: "FS", lag_minutes: 0,
        activities: cloneActivities(prog.current.activities), programme_sha256: null });
      markStale(prog, rev);
      audit("programme.edit_applied", rev, label);
      return { ok: true, reason: "", revId: rev };
    },
    /* Called by the shell after it computes the SHA-256 of the canonical activities. */
    setProgrammeHash: function (rev, hex) {
      var prog = A.programme(); if (!prog) return;
      var r = prog.revisions.filter(function (x) { return x.rev === rev; })[0];
      if (r) r.programme_sha256 = hex;
      if (prog.revisions.length && prog.revisions[prog.revisions.length - 1].rev === rev) prog.current_sha256 = hex;
      persist();
    },

    /* SEQ-to-Gantt contract R02. Mode 2 needs a verified registry result, the audience, the host time,
     * identity and hash checks. Any failure is mode 4 (UNAVAILABLE). */
    seqSchedule: function (envelope, audience) {
      var noGate = "No DIAGNOSTIC_ONLY result with both display gates";
      var prog = A.programme();
      if (prog && prog.resultsStale) return result("UNAVAILABLE", null, "Mode 4: results are stale after a programme edit; recompute under the current programme identity");
      if (!envelope) return result("QUALIFICATION PENDING", null, noGate);
      if (prog && envelope.programme_sha256 && envelope.programme_sha256 !== prog.current_sha256)
        return result("UNAVAILABLE", null, "Mode 4: result is bound to a different programme identity");
      if (envelope.mode === "model_linked") return result("UNAVAILABLE", null, "Mode 3 (model-linked) is closed under R05; not emitted for any project");
      if (envelope.mode !== "qualified_hypothetical") return result("UNAVAILABLE", null, "Mode 4: display mode not permitted (" + envelope.mode + ")");
      var r = envelope.result || {};
      if (r.promotion_state === "REFUSED" || r.promotion_state === "REVIEWABLE") return result("UNAVAILABLE", null, "Result not displayable under contract R02 (" + r.promotion_state + ")");
      if (!audience) return result("UNAVAILABLE", null, "Mode 4: no display audience supplied");
      // COORDINATION-02 Option A: the backend display decision is authoritative. The browser does not rebuild authorization.
      var d = A._displayDecisions ? A._displayDecisions[A.displayKeyOf(envelope, audience)] : null;
      if (!d) return result("NOT ASSESSED", null, "NOT ASSESSED: no backend display decision for this exact result, programme and audience. Fail closed.");
      if (d.generation !== (A._displayGen || 0)) return result("UNAVAILABLE", null, "Mode 4: the backend decision is stale (programme, audience or project changed). Ask again.");
      if (d.error || d.authorized !== true) return result("UNAVAILABLE", null, "Mode 4: backend display decision refused" + (d.decision ? " (" + d.decision + ")" : "") + (d.error ? ": " + d.error : ""));
      if (!d.bound) return result("UNAVAILABLE", null, "Mode 4: the backend decision is not bound to this result, programme and audience. Fail closed.");
      if (d.expired) return result("UNAVAILABLE", null, "Mode 4: the backend decision has expired. Fail closed.");
      var gatesOk = !!envelope.result_ref && envelope.result_ref.result_id === r.result_id && envelope.hash_verified === true;
      if (!gatesOk) return result("UNAVAILABLE", null, "Mode 4: result identity or hash not verified");
      if (r.real_project_eligible !== false) return result("WITHHELD", null, "real_project_eligible is not false");
      return result("HYPOTHETICAL", r, "SEQ result " + r.result_id + " (diagnostic, both gates present)",
        { maturity: "diagnostic", qualification: "gate 1 present", availability: "fixture only", release: "gate 2 present" });
    },

    ribaRisk: function () {
      return result("NOT ASSESSED", RIBA.map(function (x) { return { stage: x.stage, category: x.category, risk: "NOT ASSESSED" }; }),
        "No applicable evidence for RIBA stage risk");
    },
    impact: function (metric) {
      if (metric === "uncertainty") return result("UNAVAILABLE", null, "No applicable prediction uncertainty");
      return result("NOT ASSESSED", null, "No applicable " + metric + " assessment completed");
    },
    strategies: function () {
      var list = STRATEGIES.map(function (s) {
        return { id: s.id, name: s.name, primary: s.primary, time: "NOT ASSESSED", cost: "NOT ASSESSED", carbon: "NOT ASSESSED" };
      });
      return result("NOT ASSESSED", list, "Conceptual strategy candidates; feasibility not established");
    },

    /* ---------- Backend display-check (same-origin, relative paths) ----------
     * POST v1/display-check with { envelope, audience }. The clock is backend-controlled, so the browser
     * sends no clock. The reply is recorded for display only. Any error, timeout or unexpected reply
     * leaves the result not displayable (fail closed). Nothing in this build calls it without an envelope. */
    backendHealth: function () {
      return fetch("v1/health", { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          state.backend = j ? { registry_loaded: !!j.registry_loaded, clock_valid: !!j.clock_valid } : { error: "no valid health reply" };
          return state.backend;
        })
        .catch(function () { state.backend = { error: "backend not reachable" }; return state.backend; });
    },
    displayKeyOf: displayKeyOf,
    decisionIsBound: decisionIsBound,
    displayCheckBody: displayCheckBody,
    canonicalJson: canonicalJson,
    consumeDisplayReply: consumeDisplayReply,
    liveAuthorizedDisplay: function () { return LIVE_AUTHORIZED_DISPLAY; },
    /* POST v1/information-intelligence/assess (stateless). Only the two files the user chose are sent; the app supplies no inputs.
     * Result is labelled PROPOSED RULES, not independently engineering-qualified. Nothing is stored. */
    postInformationAssessment: function (changes, registers) {
      if (!LIVE_ASSESSMENT_SUBMIT) { iiState = { http: -1, held: true, body: null }; return Promise.resolve(iiState); }
      return fetch("v1/information-intelligence/assess", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changes: changes, registers: registers }) })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b }; }, function () { return { http: r.status, body: null }; }); })
        .catch(function () { return { http: 0, body: null }; })
        .then(function (res) { iiState = res; return res; });
    },
    iiResult: function () { return iiState; },
    liveAssessmentSubmit: function () { return LIVE_ASSESSMENT_SUBMIT; },
    setIiSynthetic: function (o) { iiSyn = o || null; },
    iiSynthetic: function () { return iiSyn; },
    sha256Hex: sha256Hex,
    // Last form message for the information panel when nothing was sent (kept with the panel so the two places agree).
    setIiNotice: function (m) { iiNotice = m || null; },
    iiNotice: function () { return iiNotice; },
    ifcLive: function () { return IFC_LIVE; },
    validIfcProjectId: validIfcProjectId,
    ifcRequestBody: ifcRequestBody,
    sha256HexBytes: sha256HexBytes,
    ifcLast: function () { return ifcLast; },
    /* A refusal decided in this browser (nothing sent). It replaces the last upload state, so an earlier "Stored" notice cannot stay on screen. */
    ifcRefuseLocal: function (projectId, message) { ifcLast = { local_refusal: message, http: -1, project: projectId, body: null }; return ifcLast; },
    /* POST v1/ifc/revisions. Held while IFC_LIVE is false: no request is made and the held state is recorded. */
    ifcUpload: function (projectId, role, filename, bytes) {
      if (!IFC_LIVE) { ifcLast = { held: true, http: -1, project: projectId, body: null }; return Promise.resolve(ifcLast); }
      var body = ifcRequestBody(projectId, role, filename, bytes);
      return fetch("/v1/ifc/revisions", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: body })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId }; }, function () { return { http: r.status, body: null, project: projectId }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId }; })
        .then(function (res) { ifcLast = res; return res; });
    },
    /* GET v1/ifc/projects/<id>/revisions. Held while IFC_LIVE is false (no request). Each reply is labelled with its project; a reply
     * that is no longer the latest request (project switched or re-requested) is discarded, so one project never shows another's history. */
    ifcHistoryLast: function () { return ifcHist; },
    ifcProjectsLast: function () { return ifcProjList; },
    ifcCreateProject: function (name) {
      return fetch("/v1/ifc/projects", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name })
      }).then(function (res) {
        return res.json().then(function (body) {
          var created = body && body.project;
          if (res.status !== 201 || !created || !validIfcProjectId(created.project_id)) {
            return { ok: false, reason: (body && body.reason_code) || ("HTTP " + res.status) };
          }
          var project = emptyProject(created.project_id);
          project.source = "backend";
          project.identity.name = created.name;
          store.projects.push(project);
          A.setActive(project.id);
          return { ok: true };
        });
      }).catch(function () { return { ok: false, reason: "PROJECT_SERVICE_UNAVAILABLE" }; });
    },
    /* GET v1/ifc/projects: the backend's own project list (identities and revision counts). Held while IFC_LIVE is false. */
    ifcProjects: function () {
      var seq = ++ifcProjSeq;
      if (!IFC_LIVE) { ifcProjList = { held: true, http: -1, body: null }; return Promise.resolve(ifcProjList); }
      ifcProjList = { pending: true, http: -1, body: null };
      return fetch("v1/ifc/projects", { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b }; }, function () { return { http: r.status, body: null }; }); })
        .catch(function () { return { http: 0, body: null }; })
        .then(function (res) { if (seq === ifcProjSeq) ifcProjList = res; return res; });
    },
    /* Stored results of every project and comparison are dropped together (project switch, binding, revision change). */
    storedGeneration: function () { return storedGen; },
    clearStoredResults: function () { storedGen++; cmpSeq++; activation = null; raci = null; ops = null; objectives = null; comparisonGraph = null; generation = null; evidence = {}; schedBasis = "concrete"; cmpLast = null; cmpImpact = null; cmpList = null; iiStored = null; schedStored = null; qtyStored = null; actStored = null; concStored = null; concSched = null; ifcPairLast = null; },
    /* Binds the browser to a project the backend lists. Identity and revision come from the server list; no result is carried over. */
    bindBackendProject: function (projectId) {
      var list = ifcProjList && ifcProjList.http === 200 && ifcProjList.body && Array.isArray(ifcProjList.body.projects) ? ifcProjList.body.projects : [];
      var listed = list.find(function (p) { return p && p.project_id === projectId; });
      if (!listed || !validIfcProjectId(projectId)) return { ok: false, reason: "PROJECT_NOT_LISTED_BY_BACKEND" };
      if (!A.projects().some(function (p) { return p.id === projectId; })) {
        var bp = emptyProject(projectId);
        bp.source = "backend";
        bp.status = "backend"; // not "draft": the draft label means local onboarding, which a server project does not have
        bp.identity.name = listed.name || ("Backend project " + projectId);
        store.projects.push(bp);
      }
      A.setActive(projectId);
      audit("project.bound_backend", projectId, "");
      return { ok: true };
    },
    /* GET v1/ifc/projects/<id>/latest-pair (backend 93, Claude 11). Read only. Held while IFC_LIVE is false (no request). Success is
     * {ok:true, project_id, baseline, revised, reason_code}; the route has no "status" key, so the reason_code is read instead. */
    ifcLatestPairLast: function () { return ifcPairLast; },
    /* GET v1/ifc/projects/<id>/revisions/<REV-id>/mesh (backend 93). Visualisation only; real_project_eligible false. Its own shape: no side,
     * no assessment_id. A reply is accepted only when project_id and revision_id match the request and role is baseline or revised.
     * Held while IFC_LIVE is false (no request). Stored per revision; the reply is never drawn here, only counted. */
    revisionMeshLast: function (projectId, revisionId) { return revMesh[projectId + "|" + revisionId] || null; },
    ifcRevisionMesh: function (projectId, revisionId) {
      var key = projectId + "|" + revisionId;
      if (!IFC_LIVE) { revMesh[key] = { held: true, http: -1, project: projectId, revision: revisionId, body: null }; return Promise.resolve(revMesh[key]); }
      if (!validIfcProjectId(projectId) || !REV_ID_RE.test(revisionId)) { revMesh[key] = { local_refusal: "REQUEST_INVALID", http: -1, project: projectId, revision: revisionId, body: null }; return Promise.resolve(revMesh[key]); }
      revMesh[key] = { pending: true, http: -1, project: projectId, revision: revisionId, body: null }; // marks the request as sent; no duplicate request
      return fetch("v1/ifc/projects/" + encodeURIComponent(projectId) + "/revisions/" + encodeURIComponent(revisionId) + "/mesh", { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId, revision: revisionId }; }, function () { return { http: r.status, body: null, project: projectId, revision: revisionId }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId, revision: revisionId }; })
        .then(function (res) { revMesh[key] = res; return res; });
    },
    ifcLatestPair: function (projectId) {
      var version = storedGen;
      if (!IFC_LIVE) { ifcPairLast = { held: true, http: -1, project: projectId, body: null }; return Promise.resolve(ifcPairLast); }
      if (!validIfcProjectId(projectId)) { ifcPairLast = { local_refusal: "PROJECT_ID_INVALID", http: -1, project: projectId, body: null }; return Promise.resolve(ifcPairLast); }
      return fetch("v1/ifc/projects/" + encodeURIComponent(projectId) + "/latest-pair", { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId }; }, function () { return { http: r.status, body: null, project: projectId }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId }; })
        .then(function (res) { if (version === storedGen) ifcPairLast = res; return res; });
    },
    ifcHistory: function (projectId) {
      var seq = ++ifcHistSeq;
      if (!IFC_LIVE) { ifcHist = { held: true, http: -1, project: projectId, body: null }; return Promise.resolve(ifcHist); }
      if (!validIfcProjectId(projectId)) { ifcHist = { local_refusal: "PROJECT_ID_INVALID", http: -1, project: projectId, body: null }; return Promise.resolve(ifcHist); }
      return fetch("v1/ifc/projects/" + encodeURIComponent(projectId) + "/revisions", { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId }; }, function () { return { http: r.status, body: null, project: projectId }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId }; })
        .then(function (res) {
          if (seq !== ifcHistSeq) return res;
          ifcHist = res;
          // A changed revision list for a project drops every stored result: no assessment is shown against revisions it was not made on.
          if (res.http === 200 && res.body && res.body.history && Array.isArray(res.body.history.revisions)) {
            var sig = res.body.history.revisions.map(function (r) { return r.revision_id + ":" + r.role; }).join("|");
            if (histSig[projectId] !== undefined && histSig[projectId] !== sig) A.clearStoredResults();
            histSig[projectId] = sig;
          }
          return res;
        });
    },
    /* Stored-revision comparison (Claude 11 contract). Sends no request while COMPARE_LIVE is false (enabled here by lead decision D03).
     * The client sends exactly two identifiers. Paths, hashes and overrides are never sent; the server reads stored bytes.
     * A reply is kept only for the project and pair requested, and only the latest request may store its reply. */
    compareLast: function () { return cmpLast; },
    compareImpactLast: function () { return cmpImpact; },
    setCompareImpact: function (r) { cmpImpact = r || null; },
    compareLive: function () { return COMPARE_LIVE; },
    compareList: function () { return cmpList; },
    switching: function () { return !!activation; },
    activateComparison: async function (project, assessment) {
      var rows = cmpList && cmpList.project === project && cmpList.body && cmpList.body.assessments;
      var row = Array.isArray(rows) && rows.find(x => x.assessment_id === assessment);
      if (activation || generation && generation.running) return { error: "GENERATION_ALREADY_RUNNING" };
      if (!row) return { error: "COMPARISON_NOT_ACTIVATABLE" };
      var token = activation = {};
      var res = await readForComparison(project, assessment, "activate", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}"
      });
      if (activation !== token) return { superseded: true };
      activation = null;
      var b = res.body;
      if (res.http !== 200 || !b || !b.ok) return { error: b && b.reason_code || "COMPARISON_NOT_ACTIVATABLE" };
      var list = cmpList;
      A.clearStoredResults();
      cmpList = list;
      if (b.project_id !== project || !b.baseline || !b.revised ||
          b.baseline.revision_id !== row.baseline || b.revised.revision_id !== row.revised) return { error: "COMPARISON_NOT_ACTIVATABLE" };
      ifcPairLast = res;
      return { ok: true };
    },
    compareRevisions: function (projectId, baselineId, revisedId) {
      var seq = ++cmpSeq;
      if (!COMPARE_LIVE) { cmpLast = { held: true, http: -1, project: projectId, pair: [baselineId, revisedId], body: null }; return Promise.resolve(cmpLast); }
      if (!validIfcProjectId(projectId)) { cmpLast = { local_refusal: "PROJECT_ID_INVALID", http: -1, project: projectId, body: null }; return Promise.resolve(cmpLast); }
      if (!REV_ID_RE.test(baselineId) || !REV_ID_RE.test(revisedId)) { cmpLast = { local_refusal: "REVISION_ID_INVALID", http: -1, project: projectId, body: null }; return Promise.resolve(cmpLast); }
      if (baselineId === revisedId) { cmpLast = { local_refusal: "SAME_REVISION_SELECTED", http: -1, project: projectId, body: null }; return Promise.resolve(cmpLast); }
      var body = JSON.stringify({ baseline_revision_id: baselineId, revised_revision_id: revisedId });
      return fetch("v1/ifc/projects/" + encodeURIComponent(projectId) + "/compare", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: body })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId, pair: [baselineId, revisedId] }; }, function () { return { http: r.status, body: null, project: projectId, pair: [baselineId, revisedId] }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId, pair: [baselineId, revisedId] }; })
        .then(function (res) {
          // 200 = this pair was compared before; the saved comparison is opened with everything attached to it.
          if (res.http === 200 && res.body && CMP_ID_RE.test(res.body.assessment_id || "")) { res.http = 201; res.reused = true; }
          if (seq === cmpSeq) cmpLast = res;
          return res;
        });
    },
    /* Mesh for one side of a saved comparison (GET .../mesh). Sends no request while COMPARE_LIVE is false. The client sends only
     * the saved assessment identifier and the side; the server reads the stored pair. Replies are labelled and discarded if stale. */
    compareMesh: function (projectId, assessmentId, side) {
      if (!COMPARE_LIVE) return Promise.resolve({ held: true, http: -1, project: projectId, assessment: assessmentId, side: side, body: null });
      if (!validIfcProjectId(projectId) || !CMP_ID_RE.test(assessmentId) || (side !== "baseline" && side !== "revised")) {
        return Promise.resolve({ local_refusal: "REQUEST_INVALID", http: -1, project: projectId, assessment: assessmentId, side: side, body: null });
      }
      var url = "v1/ifc/projects/" + encodeURIComponent(projectId) + "/comparisons/" + encodeURIComponent(assessmentId) + "/mesh?side=" + side;
      return fetch(url, { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId, assessment: assessmentId, side: side }; }, function () { return { http: r.status, body: null, project: projectId, assessment: assessmentId, side: side }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId, assessment: assessmentId, side: side }; });
    },
    /* Downstream states for a saved comparison (GET .../comparisons/<id>/impact). Stored inputs only; no client paths or bodies.
     * Sections with status UNAVAILABLE are shown as unavailable with their reason; nothing is inferred. */
    compareImpact: function (projectId, assessmentId) {
      if (!COMPARE_LIVE) return Promise.resolve({ held: true, http: -1, project: projectId, assessment: assessmentId, body: null });
      if (!validIfcProjectId(projectId) || !CMP_ID_RE.test(assessmentId)) return Promise.resolve({ local_refusal: "REQUEST_INVALID", http: -1, project: projectId, assessment: assessmentId, body: null });
      var url = "v1/ifc/projects/" + encodeURIComponent(projectId) + "/comparisons/" + encodeURIComponent(assessmentId) + "/impact";
      return fetch(url, { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId, assessment: assessmentId }; }, function () { return { http: r.status, body: null, project: projectId, assessment: assessmentId }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId, assessment: assessmentId }; });
    },
    iiStoredLast: function () { return iiStored; },
    /* Stored scheduling result (GET .../scheduling) and concrete volumes (GET .../concrete-quantities) of the current comparison.
     * Read only: opening them executes nothing. The latest request wins. */
    generationLast: function () { return generation; },
    generationRead: function (project, assessment, notify) {
      generation = { project: project, assessment: assessment, body: null };
      return generationStatus(generation, notify, false);
    },
    generationStart: async function (name, notify) {
      var g = generation;
      if (activation || !g || !generationCurrent(g) || g.running || !g.body || !g.body.ready) return;
      g.running = true;
      g.error = null;
      g.starting = true;
      notify(false);
      var r = await readForComparison(g.project, g.assessment, "concrete-programme/generation", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requested_by: name.trim() })
      });
      if (!generationCurrent(g)) return;
      g.starting = false;
      var code = r.body && r.body.reason_code;
      if (r.http === 202 || code === "GENERATION_ALREADY_RUNNING") {
        g.joined = code === "GENERATION_ALREADY_RUNNING";
        return generationStatus(g, notify, true);
      }
      g.running = false;
      g.error = code || "STATUS_UNAVAILABLE";
      notify(false);
    },
    opsState: opsState, opsReload: opsReload, objectives: function () { return objectives; }, objectivesLoad: objectivesLoad, objectivesSave: objectivesSave, recoveryCostSave: recoveryCostSave,
    raciLoad: raciLoad,
    raciSave: raciSave,
    raciState: raciState,
    raciNext: nextLetter,
    comparisonGraph: function () { return comparisonGraph; },
    concreteLast: function () { return concStored; },
    concreteRead: function (projectId, assessmentId) {
      raci = null;
      if (A.raciChanged) A.raciChanged();
      ops = null;
      opsNotify("operations");
      comparisonGraph = null;
      if (A.graphChanged) A.graphChanged();
      var a = concStored = { pending: true, http: -1, project: projectId, assessment: assessmentId, body: null };
      var s = concSched = { pending: true, http: -1, project: projectId, assessment: assessmentId, body: null };
      return Promise.all([readForComparison(projectId, assessmentId, "concrete-programme").then(function (r) { if (concStored === a) concStored = r; }),
        readForComparison(projectId, assessmentId, "concrete-scheduling").then(function (r) { if (concSched === s) {
          concSched = r;
          if (watchRaci) raciLoad(projectId, assessmentId);
          loadGraph(projectId, assessmentId);
          opsLoad(projectId, assessmentId);
        } })]);
    },
    /* The result set the user is looking at. It changes only when the user changes it: an unavailable set is reported, never replaced. */
    scheduleBasis: function () {
      var k = basisKey(), saved = k && store.scheduleBasis && store.scheduleBasis[k];
      return saved === "stages" || saved === "concrete" ? saved : schedBasis;
    },
    stagesLast: function () { return schedStored; },
    setScheduleBasis: function (v) {
      var k = basisKey(), basis = v === "stages" ? "stages" : "concrete";
      if (!k) { schedBasis = basis; return; }
      (store.scheduleBasis = store.scheduleBasis || {})[k] = basis;
      persist();
    },
    /* Loading state of the stored results of the active project: IDLE, LOADING, READY (loading ended; there may be nothing saved), FAILED. */
    evidenceState: function () { var p = A.activeProject(); return p && evidence.project === p.id ? evidence.state : "IDLE"; },
    setEvidenceState: function (projectId, s) { evidence = { project: projectId, state: s }; },
    /* Selections recorded on the server for the loaded comparison, both bases, newest first. Nothing is added here. */
    selectionHistory: function () {
      return [schedStored, concSched].reduce(function (all, r) {
        return all.concat(r && r.http === 200 && r.body && Array.isArray(r.body.selection_history) ? r.body.selection_history : []);
      }, []).sort(function (a, b) { return String(a.recorded_utc) < String(b.recorded_utc) ? 1 : -1; });
    },
    /* Declared cost per activity of the selected basis, or null. */
    activityCosts: function () { var r = A.schedulingLast(); return (r && r.http === 200 && r.body && r.body.activity_costs) || null; },
    /* The strategy's declared description, or null. */
    strategyLabel: function (id) {
      var hit = null;
      [A.schedulingLast(), schedStored, concSched].forEach(function (r) {
        var rec = r && r.http === 200 && r.body && r.body.result && r.body.result.recovery;
        ((rec && rec.alternatives) || []).forEach(function (a) { if (!hit && a.strategy_id === id && a.label) hit = a.label; });
      });
      return hit;
    },
    schedulingLast: function () { return A.scheduleBasis() === "concrete" ? concSched : schedStored; },
    schedulingRead: function (projectId, assessmentId) {
      var mine = schedStored = { pending: true, http: -1, project: projectId, assessment: assessmentId, body: null };
      return readForComparison(projectId, assessmentId, "scheduling").then(function (r) { if (schedStored === mine) schedStored = r; return r; });
    },
    activitiesLast: function () { return actStored; },
    activitiesRead: function (projectId, assessmentId) {
      var mine = actStored = { pending: true, http: -1, project: projectId, assessment: assessmentId, body: null };
      return readForComparison(projectId, assessmentId, "activity-register").then(function (r) { if (actStored === mine) actStored = r; return r; });
    },
    // RC15: the reply the server gives when there is no programme (404 ACTIVITY_REGISTER_MISSING), recorded without a request.
    activitiesNone: function (projectId, assessmentId) {
      actStored = { http: 404, project: projectId, assessment: assessmentId, body: { status: "unavailable", reason_code: "ACTIVITY_REGISTER_MISSING" } };
      return Promise.resolve(actStored);
    },
    quantitiesLast: function () { return qtyStored; },
    quantitiesRead: function (projectId, assessmentId) {
      var mine = qtyStored = { pending: true, http: -1, project: projectId, assessment: assessmentId, body: null };
      return readForComparison(projectId, assessmentId, "concrete-quantities").then(function (r) { if (qtyStored === mine) qtyStored = r; return r; });
    },
    /* Explicit recovery selection. Sends the strategy, name, basis and the hash of the result on screen. A refusal leaves that result in place. */
    schedulingSelect: function (strategyId, selectedBy, basis) {
      var concrete = A.scheduleBasis() === "concrete", at = concrete ? concSched : schedStored;
      if (!COMPARE_LIVE || !at || at.http !== 200 || !at.body || at.body.status !== "RESULT") return Promise.resolve({ http: -1, body: { reason_code: "SCHEDULING_RESULT_MISSING" } });
      return fetch("v1/ifc/projects/" + encodeURIComponent(at.project) + "/comparisons/" + encodeURIComponent(at.assessment) + (concrete ? "/concrete-scheduling/selection" : "/scheduling/selection"),
        { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ strategy_id: strategyId, selected_by: selectedBy, basis: basis, response_sha256: at.body.response_sha256 }) })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b }; }, function () { return { http: r.status, body: null }; }); })
        .catch(function () { return { http: 0, body: null }; })
        .then(function (res) {
          if (res.http === 200 && res.body && res.body.status === "RESULT") {
            if ((concrete ? concSched : schedStored) !== at) return res;
            if (concrete) concSched = Object.assign({}, at, { body: res.body });
            else schedStored = Object.assign({}, at, { body: res.body });
            if (watchRaci) raciLoad(at.project, at.assessment);
            loadGraph(at.project, at.assessment);
            if (concrete) opsLoad(at.project, at.assessment);
          }
          return res;
        });
    },
    /* GET .../comparisons/<CMP-id>/information-intelligence. Read only: no inputs are submitted and nothing is invented here.
     * Held while COMPARE_LIVE is false. The latest request wins; an older reply is not shown. */
    ifcInformationIntelligence: function (projectId, assessmentId) {
      if (!COMPARE_LIVE) { iiStored = { held: true, http: -1, project: projectId, assessment: assessmentId, body: null }; return Promise.resolve(iiStored); }
      if (!validIfcProjectId(projectId) || !CMP_ID_RE.test(assessmentId)) { iiStored = { local_refusal: "REQUEST_INVALID", http: -1, project: projectId, assessment: assessmentId, body: null }; return Promise.resolve(iiStored); }
      var mine = { pending: true, http: -1, project: projectId, assessment: assessmentId, body: null };
      iiStored = mine;
      var url = "v1/ifc/projects/" + encodeURIComponent(projectId) + "/comparisons/" + encodeURIComponent(assessmentId) + "/information-intelligence";
      return fetch(url, { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId, assessment: assessmentId }; }, function () { return { http: r.status, body: null, project: projectId, assessment: assessmentId }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId, assessment: assessmentId }; })
        .then(function (res) { if (iiStored === mine) iiStored = res; return res; });
    },
    /* Retrieve one saved comparison record after a refresh (GET .../comparisons/<id>). The reply becomes the current comparison
     * only if it names the same project and assessment that were requested. */
    compareLoadSaved: function (projectId, assessmentId) {
      if (!COMPARE_LIVE) return Promise.resolve({ held: true, http: -1, project: projectId, body: null });
      if (!validIfcProjectId(projectId) || !CMP_ID_RE.test(assessmentId)) return Promise.resolve({ local_refusal: "REQUEST_INVALID", http: -1, project: projectId, body: null });
      var url = "v1/ifc/projects/" + encodeURIComponent(projectId) + "/comparisons/" + encodeURIComponent(assessmentId);
      var seq = ++cmpSeq;
      return fetch(url, { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId, pair: null }; }, function () { return { http: r.status, body: null, project: projectId, pair: null }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId, pair: null }; })
        .then(function (res) {
          var ok = res.http === 200 && res.body && res.body.assessment_id === assessmentId && res.body.project_id === projectId;
          if (seq !== cmpSeq) return res; // a newer comparison request has replaced this one
          if (ok) { res.http = 201; res.pair = [res.body.baseline && res.body.baseline.revision_id, res.body.revised && res.body.revised.revision_id]; cmpLast = res; }
          return res;
        });
    },
    compareSavedList: function (projectId) {
      var version = storedGen;
      if (!COMPARE_LIVE) { cmpList = { held: true, project: projectId, body: null }; return Promise.resolve(cmpList); }
      if (!validIfcProjectId(projectId)) { cmpList = { local_refusal: "PROJECT_ID_INVALID", project: projectId, body: null }; return Promise.resolve(cmpList); }
      return fetch("v1/ifc/projects/" + encodeURIComponent(projectId) + "/comparisons", { method: "GET", credentials: "same-origin", cache: "no-store" })
        .then(function (r) { return r.json().then(function (b) { return { http: r.status, body: b, project: projectId }; }, function () { return { http: r.status, body: null, project: projectId }; }); })
        .catch(function () { return { http: 0, body: null, project: projectId }; })
        .then(function (res) { if (version === storedGen) cmpList = res; return res; });
    },
    /* POST v1/display-check. The answer is stored under the exact result, programme and audience, with the generation it was asked in.
     * It is usable only if the server echoes the same result_id, programme_sha256 and audience (bound), and is not expired. */
    /* SEQ display decision (SEQ_DISPLAY_DECISION_CONTRACT_R01 section 2 and 5). POST v1/seq-display-decision.
     * The route's {envelope, decision} reply is checked by consumeDisplayReply. Live authorized display is held behind
     * LIVE_AUTHORIZED_DISPLAY, which stays false until Claude 5 accepts the AUTHORIZED path and the live bindings. While false,
     * every reply is recorded as refused and the result stays Mode 4 with its reason shown. */
    requestDisplayDecision: function (envelope, audience) {
      var key = displayKeyOf(envelope, audience);
      var gen = A._displayGen || 0;
      if (!A._displayDecisions) A._displayDecisions = {};
      if (!A._displayReqSeq) A._displayReqSeq = {};
      var seq = (A._displayReqSeq[key] || 0) + 1;
      A._displayReqSeq[key] = seq;
      function current() { return A._displayReqSeq[key] === seq && gen === (A._displayGen || 0); }
      function store(rec) {
        rec.generation = gen;
        if (current()) { A._displayDecisions[key] = rec; state.displayCheck = rec; }
        return rec;
      }
      // The programme digest is taken from the result object (R05 6.1 keeps the envelope at five keys).
      var result = (envelope && envelope.result) || {};
      var digest = typeof result.programme_sha256 === "string" && result.programme_sha256 ? result.programme_sha256 : null;
      var held = { result_id: result.result_id || null, revision_pair: result.revision_pair || null,
        programme_sha256: digest, audience: audience || null, generation: gen };
      var body = JSON.stringify({ envelope: envelope, audience: audience, programme_sha256: digest });
      return fetch("v1/seq-display-decision", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: body })
        .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }, function () { return { status: r.status, body: null }; }); })
        .then(function (resp) {
          if (resp.status !== 200 || !resp.body || !resp.body.decision) {
            return store({ authorized: false, bound: false, expired: false, error: "display route refused: " + ((resp.body && resp.body.error) || resp.status) });
          }
          return consumeDisplayReply(resp.body, held, sha256Hex, A._displayGen || 0).then(function (out) {
            var dec = resp.body.decision;
            var live = LIVE_AUTHORIZED_DISPLAY === true;
            // DISPLAY GATE: any display code must test only "authorized", never "bound". bound can be true while authorized is
            // false (the live flag is off). Do not render result values from bound. (Claude 5 condition, accepted.)
            return store({
              authorized: out.display && live,
              bound: out.display,
              expired: dec.expired === true,
              decision: dec.decision,
              reason_code: dec.reason_code || "",
              record_type: dec.record_type || null,
              record_ids: Array.isArray(dec.record_ids) ? dec.record_ids : [],
              evaluated_at_utc: dec.evaluated_at_utc || null,
              note: live ? out.reason : "live authorized display not accepted (fail closed): " + out.reason
            });
          });
        }, function () {
          return store({ authorized: false, bound: false, expired: false, error: "display route not reachable: refused" });
        });
    },

    displayCheck: function (envelope, audience) {
      var key = displayKeyOf(envelope, audience);
      var gen = A._displayGen || 0;
      if (!A._displayDecisions) A._displayDecisions = {};
      if (!A._displayReqSeq) A._displayReqSeq = {};
      // Race fix (Claude 7 C/3 R03): each request takes a sequence number for its key. A reply is written only if it is still the
      // newest request for that key and the generation has not changed. An obsolete reply never overwrites the cache or the summary.
      var seq = (A._displayReqSeq[key] || 0) + 1;
      A._displayReqSeq[key] = seq;
      var body = JSON.stringify(displayCheckBody(envelope, audience));
      function current() { return A._displayReqSeq[key] === seq && gen === (A._displayGen || 0); }
      function store(rec) {
        rec.generation = gen;
        if (current()) { A._displayDecisions[key] = rec; state.displayCheck = rec; }
        return rec;
      }
      return fetch("v1/display-check", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: body })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (!j || typeof j.decision !== "string") return store({ authorized: false, error: "unexpected reply: refused" });
          // Only "display_authorized" permits display. Anything else is refused and mode 4 applies.
          return store({
            authorized: j.decision === "display_authorized",
            decision: j.decision,
            reason_code: j.reason_code || "",
            record_type: j.record_type || null,
            record_ids: Array.isArray(j.record_ids) ? j.record_ids : [],
            evaluated_at_utc: j.evaluated_at_utc || null,
            note: j.note || "",
            bound: decisionIsBound(j, envelope, audience),
            expired: j.expired === true
          });
        })
        .catch(function () {
          return store({ authorized: false, error: "display-check not reachable: refused", bound: false, expired: false });
        });
    },

    /* ---------- Decisions (per project; never an authorized revision) ---------- */
    decisions: function () {
      var p = A.activeProject();
      if (!p) return noProject();
      return p.decisions.length ? result("NOT APPROVED", p.decisions, "Preferred strategies recorded; a preference is not an authorized programme revision") :
        result("INPUT REQUIRED", [], "No strategy preference recorded");
    },
    saveDecision: function (d) {
      var p = A.activeProject(); if (!p) return;
      p.decisions.push(d);
      audit("decision.preference_recorded", d.decisionId, d.selectedStrategyId);
      persist();
    },

    /* ---------- Backend programme baseline (GET v1/programme-baseline/PG-BASE, read-only) ----------
     * Loaded once per project and never replaced. Only status "available" with the HYPOTHETICAL, NOT APPROVED
     * designation is accepted. The baseline carries no start times (the engine returns none), so times are NOT ASSESSED. */
    setBackendBaseline: function (rec) {
      var p = A.activeProject(); if (!p) return { ok: false, reason: "No active project." };
      if (p.backendBaseline) return { ok: false, reason: "The backend baseline is already loaded for this project and cannot be replaced." };
      if (!rec || rec.status !== "available") {
        return { ok: false, reason: "Baseline unavailable" + (rec && rec.reason ? " (" + rec.reason + ")" : "") + ". Nothing is substituted." };
      }
      // The backend reports real_project_eligible under evidence (top-level accepted too). It must be exactly false.
      var rpe = rec.real_project_eligible !== undefined ? rec.real_project_eligible : (rec.evidence ? rec.evidence.real_project_eligible : undefined);
      if (typeof rec.label !== "string" || rec.label.indexOf("HYPOTHETICAL") !== 0 || rec.label.indexOf("NOT APPROVED") < 0 || rpe !== false) {
        return { ok: false, reason: "The baseline designation is not HYPOTHETICAL, NOT APPROVED with real_project_eligible false. Not loaded." };
      }
      if (!rec.base_programme_sha256 || !rec.programme_id || !Array.isArray(rec.activities) || !Array.isArray(rec.edges)) {
        return { ok: false, reason: "The baseline record is incomplete. Not loaded." };
      }
      p.backendBaseline = {
        programme_id: rec.programme_id, base_programme_sha256: rec.base_programme_sha256, label: rec.label,
        project_id: rec.project_id || null,
        basis: rec.basis || null, evidence: rec.evidence || null, approvals: rec.approvals || null, identity: rec.identity || null,
        assumptions: rec.assumptions || null, calendar: rec.calendar || null, holds: rec.holds || null, deadlines: rec.deadlines || null,
        activities: JSON.parse(JSON.stringify(rec.activities)), edges: JSON.parse(JSON.stringify(rec.edges)),
        loadedAt: new Date().toISOString(), edits: []
      };
      audit("programme.backend_baseline_loaded", rec.programme_id, rec.base_programme_sha256);
      persist();
      return { ok: true, reason: "" };
    },
    backendBaseline: function () {
      var p = A.activeProject();
      return p && p.backendBaseline ? p.backendBaseline : null;
    },
    /* Server-side saved drafts (GET v1/programme-revisions). Read-only and held in memory for this page only:
     * they are never copied into the browser store and never stand in for a server record. */
    /* Structured graph response (POST v1/information-intelligence/graph), held in memory only. */
    setGraphResult: function (res) { A._graph = res; },
    graphResult: function () { return A._graph || null; },
    setServerRevisions: function (res) { A._serverRevs = res; },
    serverRevisions: function () { return A._serverRevs || null; },
    /* Records every backend answer for the baseline. The baseline itself is never changed. */
    recordBackendBaselineEdit: function (edit, resp) {
      var bb = A.backendBaseline(); if (!bb) return;
      bb.edits.push({ edit: edit, status: resp.status || null, refusal_code: resp.refusal_code || null,
        detail: resp.detail || resp.reason || null, programme_sha256: resp.programme_sha256 || null,
        revision_id: resp.revision_id || resp.draft_revision_id || null,
        stale_result_ids: Array.isArray(resp.stale_result_ids) ? resp.stale_result_ids.slice() : null,
        auto_promotion: resp.auto_promotion === undefined ? null : resp.auto_promotion,
        response: JSON.parse(JSON.stringify(resp)),
        at: new Date().toISOString() });
      audit("programme.backend_edit", edit.op + " " + edit.action, resp.status || resp.refusal_code || "no status");
      persist();
    },

    /* ---------- Backend programme edit (POST v1/programme-edit, R05 15.9) ----------
     * Only accepted or draft responses change the displayed programme. Anything else leaves it unchanged.
     * Duration edits are not sent: the contract requires integer minutes and no working-day factor is stated. */
    buildEditRequest: function (edits) {
      var prog = A.programme();
      var bb = A.backendBaseline();
      // Only a digest the backend returned is sent. The frontend never computes the base hash locally (Claude 11).
      var base = bb ? bb.base_programme_sha256 : (prog ? (prog.backend_sha256 || null) : null);
      return { base_programme_sha256: base, edits: edits, save_as: "draft" };
    },
    /* Lead decision (candidate recovery): the programme-edit write path is disabled in this build. While
     * PROGRAMME_EDIT_LIVE is false no request is made and the reply is recorded as held. */
    postProgrammeEdit: function (edits) {
      if (!PROGRAMME_EDIT_LIVE) return Promise.resolve({ http: -1, held: true, body: null });
      // Guard (Claude 3 residual item 2): working-day editor fields ending in _min, or the editor duration, are never sent.
      // The engine duration input is duration_effective_min only. Refused before any request.
      var REFUSED_ENGINE_FIELDS = ["dur", "duration_manual_override_min", "duration_quantity_derived_min", "duration_working_days"];
      var refused = (edits || []).some(function (e) {
        return e && Object.keys(e).some(function (k) { return REFUSED_ENGINE_FIELDS.indexOf(k) >= 0; });
      });
      if (refused) return Promise.resolve({ local_refusal: "ENGINE_FIELD_REFUSED", http: -1, body: null });
      var body = JSON.stringify(A.buildEditRequest(edits));
      return fetch("v1/programme-edit", { method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: body })
        .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) {
          // The server route is disabled by default in some candidates: 403 PROGRAMME_EDIT_DISABLED. Controls then show unavailable.
          if (r.status === 403 && j && j.reason_code === "PROGRAMME_EDIT_DISABLED") programmeEditDisabled = true;
          return { http: r.status, body: j };
        }); })
        .catch(function () { return { http: 0, body: null }; });
    },
    /* True only when the write path is enabled in this build and the server has not reported it disabled. */
    programmeEditAvailable: function () { return PROGRAMME_EDIT_LIVE && !programmeEditDisabled; },
    mode: function () { return appMode; },
    setMode: function (m) { if (m === "live" || m === "research") appMode = m; return appMode; },
    /* Records a backend answer on the programme (accepted or draft only). */
    recordBackendEdit: function (resp) {
      var prog = A.programme(); if (!prog) return;
      if (resp.programme_sha256) { prog.backend_sha256 = resp.programme_sha256; prog.current_sha256 = resp.programme_sha256; }
      prog.backendStaleResultIds = Array.isArray(resp.stale_result_ids) ? resp.stale_result_ids : [];
      prog.backendStatus = resp.status;
      persist();
    },

    /* Audit history for one project (newest first). */
    auditLog: function (projectId) {
      var list = store.audit.slice().reverse();
      if (projectId === undefined) return list;
      return list.filter(function (e) { return e.projectId === projectId; });
    }
  };

  global.PMIAdapters = A;
})(window);
