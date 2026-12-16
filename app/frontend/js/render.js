/* PMI standalone frontend - renderers (checkpoint 3, project-centric). Read-only over adapter output. */
(function (global) {
  "use strict";

  var A = global.PMIAdapters;

  // Exact status vocabulary from D01 S6, plus app-local values.
  var CLASS = {
    "NOT ASSESSED": "na", "INPUT REQUIRED": "input", "MAPPING UNRESOLVED": "mapping",
    "QUALIFICATION PENDING": "qual", "WITHHELD": "withheld", "HYPOTHETICAL": "hypo",
    "NOT APPROVED": "notapp", "NOT INTEGRATED": "notint", "UNAVAILABLE": "unavail",
    "AUTHORIZED": "auth", "USER-ENTERED": "user"
  };

  var MODE2_WARNING = "Hypothetical, controlled fixture. Not an approved programme. Not real-project applicability. Not an operational prediction.";

  // Demonstration filtering only; not access control. Overview summary is visible to every perspective.
  var ROLE_SECTIONS = {
    pm: ["all"],
    architect: ["summary", "model", "construction", "riba", "requirements", "programme"],
    engineer: ["summary", "model", "construction", "requirements"],
    contractor: ["summary", "construction", "requirements", "programme"],
    client: ["summary", "impacts", "strategies", "decision", "programme", "client-requirements"]
  };
  var ROLE_LABEL = {};
  A.ROLES.forEach(function (r) { ROLE_LABEL[r.id] = r.label; });

  var STEP_NAMES = ["Identity", "Baseline", "Objectives", "Stakeholders"];
  var RIBA_OPTIONS = ["Stage 0", "Stage 1", "Stage 2", "Stage 3", "Stage 4", "Stage 5", "Stage 6", "Stage 7"];

  var ICON_CUBE = '<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#2f44c6" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M24 7 L39 15 L39 33 L24 41 L9 33 L9 15 Z"/><path d="M9 15 L24 23 L39 15 M24 23 V41"/></svg>';
  var ICON_BASE = '<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#2f44c6" stroke-width="1.6" aria-hidden="true"><path d="M14 6 H30 L36 12 V42 H14 Z"/><path d="M19 26 L25 22 L31 26 V34 L25 38 L19 34 Z"/></svg>';
  var ICON_UP = '<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#2f44c6" stroke-width="1.6" aria-hidden="true"><path d="M14 6 H30 L36 12 V42 H14 Z"/><path d="M24 34 V20 M18 25 L24 19 L30 25"/></svg>';

  // Illustrative building preview (decorative axonometric, not a model of any project).
  var BUILDING_SVG = '<svg class="building" viewBox="0 0 440 270" role="img" aria-label="Illustrative axonometric of a three-level building with one highlighted column">' +
    '<g fill="none" stroke="#2f44c6" stroke-width="2.4" stroke-linejoin="round">' +
    '<polygon points="10,58 240,8 428,72 198,122" fill="#eef2ff"/>' +
    '<polygon points="10,58 198,122 198,248 10,185" fill="#dfe6fb"/>' +
    '<polygon points="198,122 428,72 428,197 198,248" fill="#cfd9f7"/>' +
    '<polyline points="10,121 198,185 428,134 240,71 10,121" stroke-width="2"/>' +
    '<line x1="10" y1="58" x2="10" y2="185"/><line x1="240" y1="8" x2="240" y2="135"/><line x1="428" y1="72" x2="428" y2="197"/>' +
    '<polyline points="10,185 198,248 428,197" stroke-width="2"/><polyline points="240,135 10,185" stroke-width="1.2" opacity=".5"/><polyline points="240,135 428,197" stroke-width="1.2" opacity=".5"/>' +
    '</g><line x1="198" y1="122" x2="198" y2="248" stroke="#d9472f" stroke-width="6"/></svg>';

  function visible(section) {
    var list = ROLE_SECTIONS[A.state.role] || ROLE_SECTIONS.pm;
    return list.indexOf("all") >= 0 || list.indexOf(section) >= 0;
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function badge(status) {
    if (status === "HYPOTHETICAL") return '<details class="estimate"><summary class="badge badge-hypo">Research estimate</summary>' +
      '<span>Based on hypothetical rates and crews. Not validated, not BEDEC, not approved.</span></details>';
    return '<span class="badge badge-' + (CLASS[status] || "na") + '">' + esc(status) + "</span>";
  }

  function empty(status, title, source) {
    return '<div class="empty">' + (status ? badge(status) + " " : "") + '<strong>' + esc(title) + '</strong>' +
      (source ? '<p>' + esc(source) + '</p>' : "") + '</div>';
  }

  function dims(r) {
    var d = r.dims || {};
    return '<details class="evidence"><summary>Evidence status (four dimensions)</summary><dl class="kv small">' +
      '<dt>Evidence maturity</dt><dd>' + esc(d.maturity || "not established") + '</dd>' +
      '<dt>Computational qualification</dt><dd>' + esc(d.qualification || "not established") + '</dd>' +
      '<dt>Operational availability</dt><dd>' + esc(d.availability || "not operational") + '</dd>' +
      '<dt>Display and release</dt><dd>' + esc(d.release || "not released") + '</dd></dl></details>';
  }

  function panel(section, title, status, body, note) {
    return '<section class="panel" data-section="' + section + '"><header class="panel-head"><h2>' + esc(title) + '</h2>' +
      (status ? badge(status) : "") + '</header>' + (note ? '<p class="note">' + esc(note) + '</p>' : "") + body + '</section>';
  }

  function head(eyebrow, title, lede) {
    return '<header class="page-head">' + (eyebrow ? '<p class="eyebrow">' + esc(eyebrow) + '</p>' : "") +
      '<h1>' + esc(title) + '<span class="dot">.</span></h1>' + (lede ? '<p class="lede">' + esc(lede) + '</p>' : "") + '</header>';
  }

  function pname(p) { return (p && p.identity && p.identity.name) ? p.identity.name : "Untitled draft"; }

  function noActive(title) {
    return head("", title) + panel("summary", "No active project", "INPUT REQUIRED",
      '<p>This workspace reads only from the active project. Select a project or create one.</p>' +
      '<div class="actions"><button type="button" class="btn" data-goto="projects">Your projects</button>' +
      '<button type="button" class="btn primary" data-action="new-project">New project</button></div>');
  }

  /* ---------- Project selector (topbar, persistent) ---------- */
  function pairName(row) {
    return (row.baseline_filename || row.baseline) + " to " + (row.revised_filename || row.revised);
  }
  function comparisonPicker() {
    var list = A.compareList(), c = currentComparison(), g = generationState();
    var rows = list && list.project === projectIdentifier() && list.body && list.body.assessments;
    if (!Array.isArray(rows) || !rows.length) return "";
    var locked = A.switching() || g && g.running;
    return '<label class="pair-picker">Comparison<select class="project-select" data-comparison-switch' +
      (locked ? " disabled" : "") + ">" + (c ? "" : '<option value="">Choose comparison</option>') +
      rows.map(row => '<option value="' + esc(row.assessment_id) + '"' +
        (c && row.assessment_id === c.body.assessment_id ? " selected" : "") + ">" + esc(pairName(row)) + "</option>").join("") +
      "</select></label>";
  }
  function projectSelector() {
    var active = A.activeProject();
    var opts = '<option value="">No active project</option>' + A.projects().map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (active && active.id === p.id ? " selected" : "") + '>' +
        esc(pname(p)) + (p.status === "draft" ? " (draft)" : "") + "</option>";
    }).join("");
    return '<span class="ps-label">Active project</span><select id="project-select" class="project-select" aria-label="Active project">' + opts + "</select>" + comparisonPicker();
  }

  /* ---------- Your projects ---------- */
  function projects() {
    var list = A.projects();
    var active = A.activeProject();
    var cards = list.length ? '<ul class="project-list">' + list.slice().reverse().map(function (p) {
      var on = active && active.id === p.id;
      var done = p.status === "complete";
      var sub = p.identity.location || (done ? "Onboarding complete" : "Onboarding step " + (p.lastStep || 1) + " of 4");
      return '<li><button type="button" class="project-card' + (on ? " is-active" : "") + '" data-select="' + esc(p.id) +
        '" data-search="' + esc((pname(p) + " " + (p.identity.location || "")).toLowerCase()) + '">' +
        '<span class="pc-icon">' + ICON_CUBE + "</span>" +
        '<span class="pc-body"><span class="pc-kind">' + (done ? "Project" : "Draft") + (on ? " - active" : "") + '</span>' +
        '<span class="pc-name">' + esc(pname(p)) + '</span><span class="pc-sub">' + esc(sub) + "</span></span>" +
        '<span class="pc-arrow" aria-hidden="true">&#8599;</span></button></li>';
    }).join("") + "</ul>" :
      '<div class="empty-state">' + badge("INPUT REQUIRED") + ' <strong>No projects yet.</strong>' +
      '<p>Create a project to start the four-step onboarding. Drafts are saved in this browser as you go.</p></div>';
    return '<section class="page" data-section="summary">' +
      head("01 / Project selection", "Your projects", "Continue an existing project or establish a new project baseline.") +
      '<div class="toolbar"><label class="search"><span class="sr-only">Search projects</span>' +
      '<input id="project-search" type="search" placeholder="Search projects..." autocomplete="off"></label>' +
      '<button type="button" class="btn primary" data-action="new-project">+ New project</button></div>' +
      comparisonPicker() + cards + (A.ifcLive() ? backendProjectsPanel() : "") +
      '<p class="fine">' + STORAGE + '</p>' +
      "</section>";
  }

  /* ---------- Onboarding (four steps, drafts persisted as you go) ---------- */
  function val(section, key) {
    var p = A.activeProject();
    return p && p[section] && p[section][key] != null ? p[section][key] : "";
  }
  function field(name, label, value, o) {
    o = o || {};
    var ph = o.placeholder || (o.type === "date" ? "" : "Enter " + label.toLowerCase());
    return '<label class="field"><span>' + esc(label) + (o.required ? ' <em class="req">*</em>' : "") + "</span>" +
      '<input name="' + name + '" type="' + (o.type || "text") + '" value="' + esc(value) + '"' +
      (o.required ? " required" : "") + (ph ? ' placeholder="' + esc(ph) + '"' : "") + "></label>";
  }
  function area(name, label, value, placeholder) {
    var ph = placeholder || "";
    return '<label class="field"><span>' + esc(label) + '</span><textarea name="' + name + '" placeholder="' + esc(ph) + '">' +
      esc(value) + "</textarea></label>";
  }

  function stepBody(step) {
    if (step === 1) {
      return field("name", "Project name", val("identity", "name"), { required: true, placeholder: "e.g. Residential block, Barcelona" }) +
        field("location", "Location", val("identity", "location"), { placeholder: "City, country" }) +
        field("typology", "Building typology", val("identity", "typology"), { placeholder: "For example: residential, mixed use" }) +
        '<label class="field"><span>Current RIBA stage</span><select name="ribaStage"><option value="">Choose a stage</option>' +
        RIBA_OPTIONS.map(function (s) {
          var cur = val("identity", "ribaStage");
          return '<option value="' + s + '"' + (cur === s ? " selected" : "") + ">RIBA " + s + "</option>";
        }).join("") + "</select></label>";
    }
    if (step === 2) {
      return field("startDate", "Planned start", val("baseline", "startDate"), { type: "date", required: true }) +
        field("completionDate", "Target completion", val("baseline", "completionDate"), { type: "date" }) +
        field("budget", "Approved budget", val("baseline", "budget"), {}) +
        field("currency", "Currency", val("baseline", "currency"), { placeholder: "e.g. EUR" }) +
        area("milestones", "Key project milestones", val("baseline", "milestones"), "Enter established milestones...");
    }
    if (step === 3) {
      var cur = val("objectives", "priority");
      var radios = A.PRIORITIES.map(function (x) {
        return '<label class="radio"><input type="radio" name="priority" value="' + x.id + '"' + (cur === x.id ? " checked" : "") +
          ' required><span>' + esc(x.label) + "</span></label>";
      }).join("");
      return '<fieldset class="radio-group"><legend>Primary project priority <em class="req">*</em></legend>' + radios + "</fieldset>" +
        area("environmentalTargets", "Environmental targets", val("objectives", "environmentalTargets"), "Carbon target, measurement boundary and other requirements...") +
        area("constraints", "Project constraints", val("objectives", "constraints"), "Budget limits, deadlines, technical constraints...");
    }
    if (step === 4) {
      return '<p class="note">Optional. Named stakeholders appear as perspectives on Overview.</p>' +
        field("projectManager", "Project Manager", val("stakeholders", "projectManager"), { placeholder: "Name or organization" }) +
        field("architect", "Architect", val("stakeholders", "architect"), { placeholder: "Name or organization" }) +
        field("engineer", "Engineer", val("stakeholders", "engineer"), { placeholder: "Name or organization" }) +
        field("contractor", "Contractor", val("stakeholders", "contractor"), { placeholder: "Name or organization" }) +
        field("client", "Client", val("stakeholders", "client"), { placeholder: "Name or organization" });
    }
    return "";
  }

  function reviewRow(label, value, required) {
    var shown = value ? esc(value) : (required ? badge("INPUT REQUIRED") : '<span class="muted">Not supplied</span>');
    return "<dt>" + esc(label) + "</dt><dd>" + shown + "</dd>";
  }

  function review() {
    var p = A.activeProject() || { identity: {}, baseline: {}, objectives: {}, stakeholders: {} };
    var pri = A.PRIORITIES.filter(function (x) { return x.id === p.objectives.priority; })[0];
    var s = p.stakeholders || {};
    return '<dl class="review">' +
      reviewRow("Project name", p.identity.name, true) + reviewRow("Location", p.identity.location) +
      reviewRow("Typology", p.identity.typology) + reviewRow("RIBA stage", p.identity.ribaStage ? "RIBA " + p.identity.ribaStage : "") +
      reviewRow("Planned start", p.baseline.startDate, true) + reviewRow("Target completion", p.baseline.completionDate) +
      reviewRow("Approved budget", p.baseline.budget ? p.baseline.budget + (p.baseline.currency ? " " + p.baseline.currency : "") : "") +
      reviewRow("Priority", pri ? pri.label : "", true) + reviewRow("Environmental targets", p.objectives.environmentalTargets) +
      reviewRow("Constraints", p.objectives.constraints) +
      reviewRow("Project Manager", s.projectManager) + reviewRow("Architect", s.architect) + reviewRow("Engineer", s.engineer) +
      reviewRow("Contractor", s.contractor) + reviewRow("Client", s.client) + "</dl>";
  }

  function onboard(step) {
    var p = A.activeProject();
    var done = A.stepsFor(p);
    var bars = STEP_NAMES.map(function (name, i) {
      var n = i + 1;
      var cls = n === step ? "current" : (done[i].done || n < step ? "done" : "");
      return '<li class="' + cls + '"><span class="bar"></span><span class="bar-label">' + n + ". " + name + "</span></li>";
    }).join("");
    var isReview = step === 5;
    var title = isReview ? "Review onboarding" : ["Project identity", "Project baseline", "Project objectives", "Project stakeholders"][step - 1];
    var form = isReview ? "" : '<form id="onboard-form" class="wizard-form" data-step="' + step + '">' + stepBody(step) + "</form>";
    var actions = '<div class="wizard-actions"><button type="button" class="btn ghost" data-action="back"' +
      (step === 1 ? " disabled" : "") + ">Back</button>" +
      '<span class="spacer"></span><button type="button" class="btn ghost" data-action="draft">Save draft</button>' +
      (isReview ? '<a class="btn dark" href="#overview">Open Overview &#8594;</a>' :
        '<button type="submit" form="onboard-form" class="btn dark">' + (step === 4 ? "Review onboarding" : "Continue") + " &#8594;</button>") +
      "</div>";
    return '<section class="wizard" aria-labelledby="wizard-title">' +
      '<header class="wizard-head"><p class="eyebrow">Project onboarding - step ' + Math.min(step, 4) + " of 4</p>" +
      '<ol class="steps">' + bars + "</ol></header>" +
      '<h1 id="wizard-title">' + esc(title) + '<span class="dot">.</span></h1>' +
      (isReview ? review() : form) + actions +
      '<p class="fine">Drafts are saved in this browser as you go. * Required field.</p>' +
      "</section>";
  }

  /* ---------- Overview ---------- */
  function tile(label, r, text) {
    var shown = (r.status === "USER-ENTERED" || r.status === "NOT APPROVED") ? esc(text) : '<span class="dash" aria-hidden="true">&mdash;</span>';
    return '<div class="tile"><span class="tile-label">' + esc(label) + '</span><span class="tile-value">' + shown + "</span>" +
      badge(r.status) + "<small>" + esc(r.source) + "</small></div>";
  }

  function roleButtons() {
    return '<ul class="role-list">' + A.ROLES.map(function (r) {
      var on = A.state.role === r.id;
      return '<li><button type="button" class="role-btn' + (on ? " is-on" : "") + '" data-role="' + r.id + '" aria-pressed="' + (on ? "true" : "false") + '">' +
        esc(r.label) + "</button></li>";
    }).join("") + "</ul>";
  }

  // A comparison is its own binding anchor. Apply the same currency and revision
  // checks as boundReply before using its counts or labelling it computed.
  function currentComparison() {
    var c = A.compareLast();
    return c && !c.pending && c.body && c.body.assessment_id && c.body.result &&
      boundReply({ project: c.project, assessment: c.body.assessment_id }) ? c : null;
  }

  function disclosure(title, body, open) {
    return '<details class="fold"' + (open ? " open" : "") + "><summary>" + esc(title) + "</summary>" + body + "</details>";
  }

  var STORAGE = "Setup details, drafts, local file records and browser history are kept in this browser. Uploaded IFC files, comparisons, programmes, selections and their logs are kept on the server on this PC.";
  function storageNote() {
    var p = A.activeProject();
    return (p ? (p.source === "backend" ? "Server project · " : "Local project · ") : "") + STORAGE;
  }

  function loadingEvidence() {
    return typeof A.evidenceState === "function" && A.evidenceState() === "LOADING";
  }

  var REASONS = {
    NO_REPLY: "No saved result is available for this comparison.",
    SERVER_NOT_REACHABLE: "The server could not be reached. Check the connection and reload.",
    EVIDENCE_UNAVAILABLE: "Saved results could not be loaded. Reload the current project to try again.",
    RESULT_UNAVAILABLE: "This result is missing from the saved comparison.",
    COMPARISON_NOT_CURRENT: "Open the comparison for the latest stored revisions.",
    INELIGIBLE_PROGRAMME: "The saved programme does not match the selected basis.",
    CONCRETE_ASSUMPTIONS_CHANGED: "The assumptions have changed. Update the programme in Model Intelligence.",
    CONCRETE_DATES_NOT_COMPUTED: "The dates are not computed yet. Create the programme in Model Intelligence.",
    SCHEDULING_INPUTS_MISMATCH: "The saved dates refer to different inputs. Check the selected revisions.",
    ASSESSMENT_STALE: "A newer revision is available. Load its comparison before continuing.",
    SELECTED_BY_INVALID: "Enter a name with at least two letters.",
    BODY_FIELDS_INVALID: "Choose a strategy and provide a name and a reason. Keep the reason under 1,001 characters.",
    SELECTION_RESULT_STALE: "The results have changed. Reload this comparison before choosing a strategy.",
    SELECTION_RUNTIME_NOT_ADMITTED: "No computed programme was delivered for this strategy.",
    STRATEGY_WITHHELD: "This strategy is not available for selection. The existing programme is unchanged.",
    STRATEGY_NOT_EVALUATED: "This strategy has no computed result.",
    STRATEGY_NOT_COMPUTED: "This strategy has no computed result.",
    SCHEDULING_RESULT_MISSING: "There is no computed programme for this basis.",
    SELECTION_OUTPUT_INVALID: "The delivered programme does not match the evaluated strategy.",
    SELECTION_OUTPUT_MISMATCH: "The delivered programme does not match the evaluated strategy.",
    SELECTION_REASON_INVALID: "Explain the choice in at least ten characters, including a letter.",
    ACTIVITY_REGISTER_MISSING: "No activity register is available for this comparison.",
    CONCRETE_REGISTER_MISSING: "No activities are available for the structural works yet.",
    HELD: "This operation is disabled in this build."
  };

  function reasonText(code, fallback) {
    if (code === "NO_REPLY" && loadingEvidence()) return '<span role="status">Loading saved results</span>';
    var message = Object.prototype.hasOwnProperty.call(REASONS, code) ? REASONS[code] : fallback;
    return esc(message || "No eligible result is available for these revisions.") +
      (code ? disclosure("Technical details", "<code>" + esc(code) + "</code>") : "");
  }

  function selectionMessage(code) {
    if (!code) return "<p>The server did not respond. Check the connection and reload the saved selection before retrying.</p>";
    return '<div class="selection-error">' +
      reasonText(code, "Check the selected strategy and the current comparison. The existing programme is unchanged.") + "</div>";
  }

  function resultState(r) {
    var b = r && r.body || {};
    if (!r && loadingEvidence()) return ["PENDING", "Loading saved results"];
    if (!r && typeof A.evidenceState === "function" && A.evidenceState() === "FAILED") return ["UNAVAILABLE", "EVIDENCE_UNAVAILABLE"];
    if (!r) return ["NOT ASSESSED", "NO_REPLY"];
    if (r.pending || b.status === "PENDING") return ["PENDING", "Awaiting the server reply"];
    var reason = r.local_refusal || b.reason_code || b.reason || b.error ||
      (r.held ? "HELD" : r.http === 0 ? "SERVER_NOT_REACHABLE" :
        r.http === 200 || r.http === 201 ? "RESULT_UNAVAILABLE" : "HTTP_" + r.http);
    return [b.status === "REFUSED" || r.local_refusal || r.http >= 400 ? "REFUSED" : "UNAVAILABLE", reason];
  }

  function resultText(state) {
    return badge(state[0]) + " " + stateDescription(state);
  }

  function stateDescription(state) {
    return /^(UNAVAILABLE|REFUSED|NOT ASSESSED)$/.test(state[0]) && /^[A-Z0-9_]+$/.test(state[1]) ?
      reasonText(state[1]) : esc(state[1]);
  }

  function workspaceEvidence() {
    var c = currentComparison(), raw = A.compareLast();
    var issue = resultState(raw && raw.project === projectIdentifier() ? raw : null);
    if (!c && raw && !raw.pending && raw.http === 201) issue = ["UNAVAILABLE", (raw.body && raw.body.reason_code) || "COMPARISON_NOT_CURRENT"];
    function read(reply) {
      var r = boundReply(reply), b = r && r.http === 200 && !r.pending && r.body;
      var ok = b && !["REFUSED", "UNAVAILABLE", "DISABLED", "PENDING", "FAILED"].includes(b.status);
      return { data: ok ? b : null, state: c || r ? resultState(r) : issue };
    }
    var q = read(A.quantitiesLast()), ii = read(A.iiStoredLast());
    var assessment = ii.data && (ii.data.assessment || ii.data);
    var risks = assessment && assessment.riba_impacts;
    if (Array.isArray(risks) && risks.some(function (item) { return !item || item.riba_stage == null; })) risks = null;
    var totals = q.data && q.data.totals;
    var concrete = A.scheduleBasis() === "concrete";
    var reg = read(concrete ? A.concreteLast() : A.activitiesLast());
    var schedule = read(A.schedulingLast());
    var v = schedule.data && schedulingView();
    if (v && (v.provenance && v.provenance.source_class === "SYNTHETIC_INTERFACE_FIXTURE" ||
        (concrete ? v.scope !== "CONCRETE_ONLY" : v.scope !== "DECLARED_STAGES"))) {
      v = null;
      schedule.state = ["UNAVAILABLE", "INELIGIBLE_PROGRAMME"];
    }
    var concreteData = concrete && reg.data && concreteView();
    var basis = concrete ? "Structural works" : "Whole building";
    var options = v && v.result.recovery && v.result.recovery.alternatives;
    var costs = concrete ? concreteData && concreteData.totals : v && v.result.cost;
    var priced = costs && (concrete ?
      costs.baseline && costs.revised && Number.isFinite(costs.baseline.cost_eur) && Number.isFinite(costs.revised.cost_eur) :
      Number.isFinite(costs.baseline_total_eur) && Number.isFinite(costs.revised_total_eur));
    var counts = c && c.body.result.counts;
    var labels = counts && CATEGORIES.filter(function (k) { return Number.isFinite(counts[k]); })
      .map(function (k) { return CATEGORY_LABEL[k] + " " + counts[k]; });
    return {
      comparison: c ? ["COMPUTED", labels && labels.length ? labels.join(" · ") : "Counts unavailable"] : issue,
      volumes: totals && Number.isFinite(totals.baseline_m3) && Number.isFinite(totals.revised_m3) ?
        [q.data.status === "PARTIAL" ? "PARTIAL" : "COMPUTED", "Baseline " + cubic(totals.baseline_m3) + " m³ · Revised " + cubic(totals.revised_m3) + " m³"] : q.state,
      risks: Array.isArray(risks) ? ["COMPUTED", risks.length + " saved findings"] : ii.state,
      findings: Array.isArray(risks) ? risks : null,
      quantities: totals || null,
      register: reg.data && Array.isArray(reg.data.activities) ? ["AVAILABLE", reg.data.activities.length + " activities"] : reg.state,
      programme: v && programmesOf(v).length ? ["COMPUTED", "Draft programme available"] : schedule.state,
      recovery: Array.isArray(options) && options.length ? ["AVAILABLE", options.length + (options.length === 1 ? " recovery option" : " recovery options")] : schedule.state,
      cost: priced ? ["AVAILABLE", "Baseline and revised costs from declared assumptions"] : concrete ? reg.state : schedule.state,
      basis: basis, schedule: v, concrete: concreteData
    };
  }

  // Display only. The stored quantities and stage findings remain unchanged.
  function percentage(numerator, denominator) {
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return "";
    var percent = numerator / denominator * 100;
    return Number.isFinite(percent) ? percent.toFixed(1) + "%" : "";
  }

  function volumeChange(t) {
    if (!t || !Number.isFinite(t.revised_m3) || t.revised_m3 < 0 || !Number.isFinite(t.baseline_m3)) return "";
    var rate = percentage(t.revised_m3 - t.baseline_m3, t.baseline_m3);
    return rate && t.revised_m3 > t.baseline_m3 ? "+" + rate : rate;
  }

  function executiveImpact(e) {
    var v = e.schedule, t = e.concrete && e.concrete.totals;
    if (v) return schedulingSource(v) + programmeSummary(v, true);
    if (t) return badge("HYPOTHETICAL") + concreteMeasures(e.concrete);
    return stateDescription(e.programme);
  }

  function overview() {
    var p = A.activeProject();
    if (!p) return projects();
    var s = A.summary();
    var d = p.baseline, o = p.objectives, sh = p.stakeholders;
    var tiles = '<div class="tiles">' +
      tile("Programme", s.programme, (s.programme.data ? s.programme.data.start + (s.programme.data.end ? " to " + s.programme.data.end : "") : "")) +
      tile("Cost", s.cost, s.cost.data ? s.cost.data.amount + " " + s.cost.data.currency : "") +
      tile("Carbon", s.carbon, s.carbon.data || "") +
      tile("Decisions", s.decisions, s.decisions.data != null ? String(s.decisions.data) : "") + "</div>";
    var record = '<dl class="kv">' +
      reviewRow("Location", p.identity.location) + reviewRow("Typology", p.identity.typology) +
      reviewRow("RIBA stage", p.identity.ribaStage ? "RIBA " + p.identity.ribaStage : "") +
      reviewRow("Priority", (A.PRIORITIES.filter(function (x) { return x.id === o.priority; })[0] || {}).label || "") +
      reviewRow("Constraints", o.constraints) + "</dl>";
    var names = A.ROLES.map(function (r) {
      return "<dt>" + esc(r.label) + "</dt><dd>" + (sh[{ pm: "projectManager" }[r.id] || r.id] ? esc(sh[{ pm: "projectManager" }[r.id] || r.id]) : '<span class="muted">Not supplied</span>') + "</dd>";
    }).join("");
    if (loadingEvidence() && !currentComparison()) {
      return head("01 / Overview", pname(p), "") + '<p class="loading" role="status">Loading saved results</p>';
    }
    var e = workspaceEvidence();
    var results = [["Model comparison", e.comparison], ["Structural volume", e.volumes],
      ["Possible information risks", e.risks], ["Programme · " + e.basis, e.programme]];
    var links = ["model", "construction", "predictive", "pm"];
    var cards = results.map(function (r, index) {
      var change = index === 1 && volumeChange(e.quantities);
      return '<article class="metric"><h3><a href="#' + links[index] + '">' + esc(r[0]) + ' ↗</a></h3>' +
        '<div class="measure">' + stateDescription(r[1]) + "</div>" + (change ? '<strong class="difference">' + esc(change) + "</strong> " : "") +
        badge(r[1][0]) + "</article>";
    }).join("");
    var rows = results.concat([["Activity register · " + e.basis, e.register],
      ["Recovery strategies · " + e.basis, e.recovery], ["Cost · " + e.basis, e.cost],
      ["Carbon", ["NOT ASSESSED", "No carbon assessment available"]]]).map(function (r) {
      return "<tr><td>" + esc(r[0]) + "</td><td>" + badge(r[1][0]) + "</td><td>" + stateDescription(r[1]) + "</td></tr>";
    }).join("");
    var recent = A.auditLog(p.id).slice(0, 6).map(function (e) {
      return "<tr><td>" + esc(e.at.replace("T", " ").slice(0, 16)) + "</td><td>" + esc(e.action) + "</td><td>" + esc(e.detail) + "</td></tr>";
    }).join("");
    return '<section class="page">' +
      head("01 / Overview", pname(p), "") +
      (p.source === "backend" ? '<p class="active-line">Server project · ' + esc(p.id) + "</p>" :
        '<p class="active-line">' + (p.status === "complete" ? "Onboarding complete" : "Draft, onboarding step " + (p.lastStep || 1) + " of 4") + "</p>") +
      '<section class="workspace-results" aria-label="Computed results">' + cards + "</section>" +
      basisSwitch() + '<div class="overview-focus">' +
      panel("summary", "Time and cost · " + e.basis, null, executiveImpact(e)) +
      panel("summary", "Needs attention", null, reviewActions(e) +
        '<p class="fine">Information findings are rule-based checks. They do not predict delay.</p>') + "</div>" +
      disclosure("Targets, project details and perspectives", '<div class="overview-grid">' +
      '<section class="panel" data-section="summary"><header class="panel-head"><h2>Targets you entered</h2></header>' + tiles + "</section>" +
      '<section class="panel preview" data-section="summary"><header class="panel-head"><h2>Building preview</h2></header>' + BUILDING_SVG +
      '<p class="note">Illustrative geometry for orientation only. It is not a model of this project.</p><a class="btn" href="#model">Open model view</a></section>' +
      '<section class="panel priorities" data-section="summary"><header class="panel-head"><h2>Your priorities</h2></header>' + roleButtons() +
      '<p class="note">One project. Five perspectives. Demonstration view, not access control.</p></section>' +
      "</div>" +

      panel("summary", "Project details", null, '<div class="two-col-kv"><div>' + record + '</div><div><dl class="kv">' + names + "</dl></div></div>")) +
      disclosure("Capability status and recent activity",
      panel("summary", "Capability status", null,
        '<table class="status"><thead><tr><th>Capability</th><th>Status</th><th>Source</th></tr></thead><tbody>' + rows + "</tbody></table>",
        "Each capability shows its real connection state. Nothing here is a prediction.") +
      (p.source === "backend" ? "" : panel("programme", "Programme states (kept distinct)", null, programmeStates())) +
      panel("summary", "Recent activity in this project", null,
        '<table class="status"><thead><tr><th>Time</th><th>Action</th><th>Detail</th></tr></thead><tbody>' +
        (recent || '<tr><td colspan="3">' + badge("INPUT REQUIRED") + " No activity yet.</td></tr>") + "</tbody></table>")) +
      "</section>";
  }

  function programmeStates() {
    return '<table class="status"><thead><tr><th>State</th><th>Status</th><th>Value</th></tr></thead><tbody>' +
      A.programmeStates().map(function (s) {
        return "<tr><td>" + esc(s.label) + "</td><td>" + badge(s.status) + "</td><td>" + esc(s.value || "-") + "</td></tr>";
      }).join("") + "</tbody></table>";
  }

  /* ---------- Native Gantt ---------- */
  function gantt(sched, selectedId) {
    var acts = sched.activities;
    var total = 0;
    acts.forEach(function (a) { total = Math.max(total, a.start + a.dur); });
    var rowH = 34, left = 170, width = 720, top = 28;
    var scale = (width - left - 16) / total;
    var h = top + acts.length * rowH + 16;
    var byId = {};
    acts.forEach(function (a, i) { byId[a.id] = { a: a, row: i }; });
    var svg = ['<svg class="gantt" viewBox="0 0 ' + width + " " + h + '" role="img" aria-label="Gantt chart: ' + esc(sched.label) + '">'];
    for (var d = 0; d <= total; d += 14) {
      var gx = left + d * scale;
      svg.push('<line x1="' + gx + '" y1="' + (top - 6) + '" x2="' + gx + '" y2="' + (h - 8) + '" class="grid"/>');
      svg.push('<text x="' + gx + '" y="14" class="axis">d' + d + "</text>");
    }
    acts.forEach(function (a, i) {
      a.deps.forEach(function (dep) {
        var pr = byId[dep];
        if (!pr) return;
        var x1 = left + (pr.a.start + pr.a.dur) * scale, y1 = top + pr.row * rowH + rowH / 2;
        var x2 = left + a.start * scale, y2 = top + i * rowH + rowH / 2;
        svg.push('<path d="M' + x1 + " " + y1 + " H" + (x1 + 8) + " V" + y2 + " H" + x2 + '" class="dep"/>');
      });
    });
    acts.forEach(function (a, i) {
      var y = top + i * rowH;
      svg.push('<text x="4" y="' + (y + 21) + '" class="label">' + esc(a.name || a.id) + "</text>");
      svg.push('<rect data-activity="' + esc(a.id) + '" x="' + (left + a.start * scale) + '" y="' + (y + 8) +
        '" width="' + (a.dur * scale) + '" height="18" rx="3" class="bar bar-' + esc(a.trade.toLowerCase()) +
        (a.id === selectedId ? " selected" : "") + '"><title>' + esc(a.name) + ": day " + a.start + " to day " +
        (a.start + a.dur) + "</title></rect>");
    });
    svg.push("</svg>");
    return svg.join("");
  }

  function activityDetail(sched, id) {
    var a = sched.activities.find(function (x) { return x.id === id; });
    if (!a) return '<p class="note">Select an activity bar to see its record.</p>';
    var preds = a.deps.length ? a.deps.join(", ") : "none";
    return '<dl class="kv"><dt>Activity</dt><dd>' + esc(a.name) + " (" + esc(a.id) + ")</dd>" +
      "<dt>Trade</dt><dd>" + esc(a.trade) + "</dd><dt>Duration</dt><dd>" + a.dur + " days</dd>" +
      "<dt>Start to finish</dt><dd>day " + a.start + " to day " + (a.start + a.dur) + "</dd>" +
      "<dt>Predecessors</dt><dd>" + esc(preds) + "</dd>" +
      "<dt>Source</dt><dd><code>" + esc(a.source_ref || "not recorded") + "</code></dd>" +
      "<dt>Programme state</dt><dd>" + badge("HYPOTHETICAL") + " illustrative, not an approved programme</dd></dl>";
  }

  /* ---------- Model Intelligence ---------- */
  function fileRow(f) {
    var hdr = f.headerOk ? "IFC header recognised" : "Header not recognised as IFC";
    return "<tr><td>" + esc(f.revisionId || (f.role === "baseline" ? "REV-0001" : "")) + "</td><td>" +
      (f.role === "baseline" ? "Baseline" : "Revision R" + f.seq) + "</td><td>" + esc(f.note || "-") + "</td><td>" +
      esc(f.name) + "</td><td><code>" + esc(f.sha256.slice(0, 16)) + "...</code></td><td>" + esc(hdr) + "</td></tr>";
  }

  // Stored revisions for the project in the history reply (server). Shown as stored, not as compared, until a comparison is loaded.
  // The browser-only local files do not supply this card.
  function storedRevisionsPanel() {
    var h = A.ifcHistoryLast();
    var revs = h && h.http === 200 && h.body && h.body.history && Array.isArray(h.body.history.revisions) ? h.body.history.revisions : [];
    if (!revs.length) return panel("model", "Stored revision pair (server)", "NOT ASSESSED",
      '<p class="note">No stored revisions are loaded. Load the project history, upload a baseline and a revised IFC, then compare below.</p>');
    var base = revs.filter(function (r) { return r.role === "baseline"; });
    var rev = revs.filter(function (r) { return r.role === "revised"; });
    var line = function (r) {
      return "<li>" + esc(r.revision_id || ("seq " + r.seq)) + " (" + esc(r.role) + "): " + esc(r.original_filename) +
        ", SHA-256 " + esc(r.file_sha256) + "</li>";
    };
    return panel("model", "Stored revision pair (server)", base.length && rev.length ? "STORED" : "INPUT REQUIRED",
      '<p>Stored revisions for project ' + esc(h.project) + ":</p><ul class=\"plain\">" + revs.map(line).join("") + "</ul>" +
      (base.length && rev.length ? '<p class="note">Stored, not yet compared. Select the pair in Revision comparison below.</p>' :
        '<p class="note">A baseline and at least one revised IFC are needed for a stored pair.</p>'),
      "Stored files are not a comparison and carry no qualification.");
  }

  function model() {
    var b = A.baselineFile(), revs = A.revisionFiles(), sel = A.selectedRevision();
    // One upload path: the Model store (below). The baseline and revised cards show the authoritative stored revisions for the project.
    var upload = storedUploadCards();
    var rows = (b ? fileRow(b) : "") + revs.map(fileRow).join("");
    var history = rows ?
      '<table class="status"><thead><tr><th>Revision</th><th>Type</th><th>Description</th><th>File</th><th>SHA-256</th><th>Check</th></tr></thead><tbody>' + rows + "</tbody></table>" :
      empty("INPUT REQUIRED", "No model versions recorded", "Upload a baseline IFC to start this project's model history.");
    var options = revs.map(function (r) {
      return '<option value="' + r.seq + '"' + (sel && sel.seq === r.seq ? " selected" : "") + ">R" + r.seq + " - " + esc(r.name) + "</option>";
    }).join("");
    var compare = revs.length ?
      '<form id="select-revision" class="form inline"><label>Compare against<select name="seq">' + options +
      '</select></label><button type="submit" class="btn">Select revision</button></form>' : "";
    var pairBody = b && sel ?
      '<dl class="kv"><dt>Baseline</dt><dd>' + esc(b.name) + "</dd><dt>Selected revision</dt><dd>R" + sel.seq + " - " + esc(sel.name) +
      "</dd><dt>Pair key</dt><dd><code>" + esc(A.pairKey()) + "</code></dd></dl>" + compare :
      empty("INPUT REQUIRED", "Model pair incomplete", "A pair needs a baseline and at least one revision.");
    // The stored revision pair is the comparison in use. The browser-only file panels are kept, labelled as not used for comparison,
    // so that "NOT INTEGRATED" or "INPUT REQUIRED" for local files cannot be read as the state of the stored comparison.
    var stored = currentComparison();
    var storedPanel = stored ?
      panel("model", "Stored revision pair (server)", "COMPUTED",
        '<dl class="kv"><dt>Project</dt><dd>' + esc(stored.project) + "</dd><dt>Baseline revision</dt><dd>" + esc(stored.body.baseline && stored.body.baseline.revision_id) +
        "</dd><dt>Revised revision</dt><dd>" + esc(stored.body.revised && stored.body.revised.revision_id) + "</dd><dt>Comparison</dt><dd>" + esc(stored.body.assessment_id) + "</dd></dl>" +
        '<p class="note">The comparison, the architectural view and the change records below use this stored pair.</p>',
        "Stored-pair comparison. Not qualified; not an engineering change classification.") :
      storedRevisionsPanel();
    // Model state comes only from the stored project revisions and the stored comparison. The browser-only local files sit in a
    // collapsed section below the stored workflow and never feed the model state (Claude 11 decision for copy 71).
    var localBlock = '<details class="local-files"><summary>Local files (this browser only; not used for comparison or as model state)</summary>' +
      panel("model", "Local file record (this browser only)", b ? null : "NOT USED", history,
        "Files are identified and hashed in this browser. They are not parsed, compared or stored on the server.") +
      panel("model", "Local model pair (this browser only)", "NOT USED", pairBody,
        "Not used for comparison. The stored pair above is the only model-state source.") +
      "</details>";
    return viewerPanel() + upload + comparisonPanel() +
      disclosure("Stored pair and model history", storedPanel + ifcBackendPanel() + backendProjectsPanel()) +
      '<p><a href="#predictive" data-open-graph>Explore the change, requirement and activity graph →</a></p>' +
      disclosure("Technical records and optional checks", iiPanel()) + localBlock;
  }

  // Programme for the stored architectural pair. Panel text only: no activity, duration, dependency, calendar or cost value is computed
  // or shown here, and no generator proposal is shown as an activity. The reasons are the verbatim strings from the backend side.
  function programmeStoredPanel() {
    var rows = [
      ["Activities", "no declared construction activities for the architectural revisions"],
      ["Durations", "no declared durations for the architectural revisions"],
      ["Dependencies", "no declared dependencies for the architectural revisions"],
      ["Calendars", "no declared calendar for the architectural revisions"],
      ["Costs", "no declared cost basis for the architectural revisions"],
      ["Engine result", "no engine result: scheduling not computed for this programme"]
    ];
    var body = '<p class="note"><strong>Panel-only.</strong> These fields are text for the panel. They are not computed results.</p>' +
      '<table class="status"><thead><tr><th>Item</th><th>Status</th><th>Reason (as reported)</th></tr></thead><tbody>' +
      rows.map(function (r) { return "<tr><td>" + esc(r[0]) + "</td><td>" + badge("UNAVAILABLE") + "</td><td>" + esc(r[1]) + "</td></tr>"; }).join("") +
      "</tbody></table>";
    return panel("programme", "Programme for the stored pair (panel only)", "UNAVAILABLE", body,
      "Programme values are not computed for the stored architectural pair. Nothing here is a schedule or a cost.");
  }

  // One project context for the Model store: the identifier typed in any of its fields (app.js keeps the fields equal) or, when
  // none has been typed for the active project, the active project's identifier when it is valid. Upload, history, selection and
  // comparison all read this same value.
  var projectCtx = null;
  var projectCtxFor = null;
  function projectIdentifier() {
    var p = A.activeProject();
    var activeId = p ? p.id : null;
    if (projectCtx !== null && projectCtxFor === activeId) return projectCtx;
    return p && A.validIfcProjectId(p.id) ? p.id : "";
  }
  function setProjectContext(v) {
    var p = A.activeProject();
    projectCtx = String(v == null ? "" : v);
    projectCtxFor = p ? p.id : null;
  }
  // Baseline and revised cards from the stored project revisions (history reply). Uploads are made only in the Model store below.
  // Latest stored revision of one role, from the loaded history of the active project (null when none is loaded).
  function storedLatest(role) {
    var h = A.ifcHistoryLast();
    // Revisions of another project are never shown for the active one.
    if (h && h.project !== projectIdentifier()) return null;
    var revs = h && h.http === 200 && h.body && h.body.history && Array.isArray(h.body.history.revisions) ? h.body.history.revisions : [];
    var current = currentComparison();
    var active = A.ifcLatestPairLast && A.ifcLatestPairLast();
    if (!current && active && active.project === projectIdentifier() && active.body && active.body.ok && active.body[role])
      return revs.find(r => r.revision_id === active.body[role].revision_id) || null;
    if (current && current.pair) return revs.find(r => r.revision_id === current.pair[role === "baseline" ? 0 : 1]) || null;
    return revs.filter(function (r) { return r.role === role; }).sort(function (x, y) { return (y.seq || 0) - (x.seq || 0); })[0] || null;
  }
  function storedUploadCards() {
    var latest = storedLatest;
    // Each card uploads directly into the model store for the active project (the project context supplies the identifier).
    // Only the file is chosen here. Geometry for a stored revision is shown when the revision route exists; until then it says so.
    var live = A.ifcLive();
    // Geometry line for a stored revision, from its own mesh reply (visualisation only). Nothing is drawn here; only counts are shown.
    var geomLine = function (r) {
      var pid = projectIdentifier();
      var m = r.revision_id ? A.revisionMeshLast(pid, r.revision_id) : null;
      var b = m && m.body;
      if (!m) return '<p class="note">Geometry for this stored revision: not loaded yet.</p>';
      if (m.pending) return '<p class="note">Geometry for this stored revision: checking.</p>';
      if (m.held) return '<p class="note">Geometry for this stored revision: not available in this build. No request was sent.</p>';
      if (m.local_refusal) return '<p class="warning" role="alert">Geometry for this stored revision: refused before sending (' + esc(m.local_refusal) + ").</p>";
      if (m.http === 200 && b && b.status === "ok" && b.project_id === pid && b.revision_id === r.revision_id && (b.role === "baseline" || b.role === "revised")) {
        return '<p role="status"><strong>Geometry for this stored revision: visualisation only.</strong> Elements: ' + esc(b.elements) +
          ". Geometry failures: " + esc(b.geometry_failures) +
          '. Not real-project eligible (real_project_eligible: ' + esc(String(b.real_project_eligible)) + ").</p>";
      }
      var code = b && b.reason_code ? b.reason_code : "NO_REASON_GIVEN";
      if (code === "INPUT_NOT_AUTHORIZED") return '<p class="warning" role="status">' + esc(INPUT_NOT_AUTHORIZED_TEXT) + "</p>";
      return '<p class="warning" role="alert">Geometry for this stored revision: not available (HTTP ' + esc(m.http) + "): " + esc(code) + ".</p>";
    };
    var card = function (title, r, empty1, role) {
      // RC15: one place to choose a file: "Import a model". The card only opens it with this role.
      var form = '<button type="button" class="btn' + (r ? "" : " primary") + '" data-intake-pick="' + role + '"' + (live ? "" : " disabled") + '>' + (r ? "Replace or add a " : "Add a ") + (role === "baseline" ? "baseline" : "revision") + " in “Import a model”</button>";
      var mesh = r && A.revisionMeshLast(projectIdentifier(), r.revision_id);
      var ready = mesh && !mesh.pending && mesh.http === 200 && mesh.body && mesh.body.status === "ok" &&
        mesh.body.revision_id === r.revision_id && mesh.body.project_id === projectIdentifier() && mesh.body.role === role;
      return '<section class="card upload revision-card ' + role + '"><header><h2>' + esc(title) + "</h2>" +
        (r ? '<span class="revision-ref">' + esc(r.revision_id) + "</span>" : "") + "</header>" +
        (r ? '<p class="file-name">' + esc(r.original_filename) + "</p>" +
          '<div id="rev-viewer-' + role + '" class="viewer-slot" aria-label="Stored ' + role + ' model (visualisation only)"></div>' +
          (ready ? '<button type="button" class="btn fit" data-rev-fit="' + role + '">Fit model</button>' :
            '<div class="viewer-state">' + geomLine(r) + "</div>") +
          disclosure("File and geometry details", "<p>SHA-256 <code>" + esc(r.file_sha256) + "</code></p>" + (ready ? geomLine(r) : "")) :
          '<p class="note">' + esc(loadingEvidence() ? "Loading saved results" : empty1) + "</p>") +
        '<p class="in-card-action">' + form + "</p></section>";
    };
    return '<div class="upload-grid">' +
      card("Baseline IFC", latest("baseline"), "No stored baseline. Choose an IFC file below to store it as the baseline.", "baseline") +
      card("Revised IFC", latest("revised"), "No stored revision. Choose an IFC file below to store it as a revision.", "revised") +
      "</div>";
  }

  // RC15: the browser-only record forms were removed; the intake card is the only upload path.

  // Stored-revision comparison (Claude 11 contract). Every value shown comes from the comparison reply.
  // Absent fields are shown as "not reported"; no mesh is drawn (the reply carries none); nothing is inferred.
  var CATEGORIES = ["added", "removed", "metadata_only", "modified", "unresolved", "unchanged"];
  var CATEGORY_LABEL = { added: "Added", removed: "Removed", metadata_only: "Metadata only", modified: "Modified",
    unresolved: "Unresolved", unchanged: "Unchanged" };
  var cmpFilter = "all";
  function revisionOptions(revs, selectedId) {
    return revs.map(function (rv) {
      return '<option value="' + esc(rv.revision_id) + '"' + (rv.revision_id === selectedId ? " selected" : "") + ">" +
        esc(rv.revision_id) + " - " + esc(rv.role) + " " + esc(rv.seq) + " - " + esc(rv.original_filename) + "</option>";
    }).join("");
  }
  // A stored file is not an authorized one: a person releases each IFC file for geometry outside this page.
  var INPUT_NOT_AUTHORIZED_TEXT = "This file is stored, but it is not authorized yet. Confirm it in the card “Project file authorization” on this page.";
  var INPUT_REASONS = { INPUT_NOT_AUTHORIZED: INPUT_NOT_AUTHORIZED_TEXT,
    PAIR_PROJECT_MISMATCH: "The two files belong to different IFC projects, so they cannot be compared.",
    PAIR_SCHEMA_UNSUPPORTED: "Both files must use the same schema, IFC2X3 or IFC4.",
    PAIR_SIZE_UNSUPPORTED: "A file is larger than 12 MiB, the limit of the comparison engine.",
    ENGINE_INPUT_REJECTED: "The comparison engine cannot read one of the files. It accepts up to 1,200 elements, each with a valid and unique GlobalId." };
  function comparisonRun() {
    var c = A.compareLast();
    if (!c && loadingEvidence()) return '<p role="status">Loading saved results</p>';
    if (!c) return '<p class="note">No comparison has been requested.</p>';
    if (c.held || c.local_refusal || c.http === 0) return reasonText(resultState(c)[1], "Check both selected revisions before comparing.");
    if (c.pending) return '<p class="note" role="status">Comparison running. The page will show the result when the reply arrives.</p>';
    if (c.http === 201 && !currentComparison()) return reasonText("COMPARISON_NOT_CURRENT");
    if (c.http === 201 && c.body && c.body.execution && c.body.execution.status === "COMPLETED") {
      return '<p role="status"><strong>Comparison completed</strong> for project ' + esc(c.project) + ": baseline " + esc(c.pair[0]) +
        " and revised " + esc(c.pair[1]) + ". Assessment " + esc(c.body.assessment_id) + ", computed " + esc(c.body.computed_utc || "time not reported") + ".</p>";
    }
    var reason = c.body && c.body.reason_code ? c.body.reason_code : (c.body && c.body.error ? c.body.error : "NO_REASON_GIVEN");
    var advice = c.http === 408 ? "The comparison timed out. Check saved comparisons before retrying."
      : c.http === 429 ? "Another analysis is in progress. Try again shortly."
      : c.http === 503 ? "The comparison service is unavailable. You can still open saved results."
      : INPUT_REASONS[reason] || "Check the selected pair and try again.";
    return '<div class="warning" role="alert">The comparison was not saved. ' + esc(advice) +
      disclosure("Technical details", "<code>HTTP " + esc(c.http) + " · " + esc(reason) + " · NOT_EXECUTED</code>") + "</div>";
  }
  function changeRows(result) {
    return Array.isArray(result.rows) ? result.rows : [];
  }
  function categoryCounts(result) {
    // The reply's counts map is authoritative when present; absent keys read as zero (the engine's sparse-map convention).
    var counts = result.counts && typeof result.counts === "object" ? result.counts : null;
    var rows = changeRows(result);
    var out = {};
    CATEGORIES.forEach(function (k) {
      out[k] = counts && typeof counts[k] === "number" ? counts[k] : rows.filter(function (r) { return r.category === k; }).length;
    });
    return { counts: out, fromCounts: !!counts };
  }
  function rowsWithChannel(res, key) {
    return changeRows(res).filter(function (r) { return r.changes && typeof r.changes === "object" && r.changes[key] != null; });
  }
  function channelList(rows, key) {
    if (!rows.length) return '<p class="note">No ' + esc(key) + " differences in this pair.</p>";
    return "<ul class=\"plain\">" + rows.map(function (r) {
      return "<li><code>" + esc(r.global_id) + "</code> (" + esc(r.ifc_class || "class not reported") + "): <code>" +
        esc(typeof r.changes[key] === "object" ? JSON.stringify(r.changes[key]) : String(r.changes[key])) + "</code></li>";
    }).join("") + "</ul>";
  }
  // Channel counts exactly as the reply gives them; only channels that changed in this pair appear.
  function channelCountsBlock(res) {
    var cc = res.channel_counts && typeof res.channel_counts === "object" ? res.channel_counts : null;
    if (!cc) return '<p class="note">No channel counts in the reply.</p>';
    return '<p class="note">Channel counts (as reported): ' + Object.keys(cc).map(function (k) { return esc(k) + " " + esc(cc[k]); }).join(", ") + ".</p>";
  }
  // Scope and eligibility flags shown verbatim from the reply.
  function scopeBlock(res) {
    var e = res.eligibility || {};
    return '<dl class="kv"><dt>result.scope</dt><dd>' + esc(res.scope == null ? "not reported" : res.scope) +
      "</dd><dt>result.analysis_scope</dt><dd>" + esc(res.analysis_scope == null ? "not reported" : res.analysis_scope) +
      "</dd><dt>eligibility.scope</dt><dd>" + esc(e.scope == null ? "not reported" : e.scope) +
      "</dd><dt>real_project_eligible</dt><dd>" + esc(e.real_project_eligible == null ? "not reported" : String(e.real_project_eligible)) + "</dd></dl>";
  }
  // Where the programme and findings on this page come from. The same record feeds every page.
  function resultSource(v) {
    var g = v.provenance && v.provenance.generation, live = v.provenance && v.provenance.source_class === "LOCAL_BRIDGE_RUN" && g && g.run_id;
    return '<p class="note" data-result-source>' + (live ? "Programme computed live in this application · Run " + esc(g.run_id) + " · Requested by " + esc(g.requested_by || "Unavailable") + " (typed name, not verified)" :
      "Imported programme · " + esc(v.provenance && v.provenance.executed_by || "Source unavailable")) + " · Findings: " + findingBasis(v) + " · NOT APPROVED</p>";
  }
  // Review dates of one element: the activities that build it, with the same rule as Construction and Project Management.
  function elementReview(v, id) {
    var f = v && v.finding_consequences, by = v && v.result.information && v.result.information.by_activity || {};
    if (!f) return "";
    var own = (f.activities || []).filter(a => by[a.activity_id] && (by[a.activity_id].global_ids || []).includes(id));
    return own.map(a => "<p><strong>" + esc(workName(v, a.activity_id)) + "</strong></p>" + reviewSuggestion(reviewStart(v, a.activity_id, a.start))).join("");
  }
  function comparisonResults() {
    var c = currentComparison();
    if (!c) return "";
    var res = c.body.result, sched = workspaceEvidence().schedule;
    if (sched && (sched.scope !== "CONCRETE_ONLY" || sched.assessment_id !== c.body.assessment_id)) sched = null;
    var cc = categoryCounts(res);
    // A class with no rows in this pair is shown as not present, never as a checked zero.
    var summary = '<table class="status"><thead><tr><th>Classification</th><th>Elements</th></tr></thead><tbody>' +
      CATEGORIES.map(function (k) {
        var n = cc.counts[k];
        return "<tr><td>" + esc(CATEGORY_LABEL[k]) + "</td><td>" + (n > 0 ? esc(n) : "not present in this pair") + "</td></tr>";
      }).join("") + "</tbody></table>" +
      channelCountsBlock(res) + scopeBlock(res) +
      '<p class="note">' + (cc.fromCounts ? "Counts from the reply." : "No counts map in the reply: counted from the rows.") + "</p>";
    var filterOpts = '<option value="all">All classifications</option>' + CATEGORIES.map(function (k) {
      return '<option value="' + k + '"' + (cmpFilter === k ? " selected" : "") + ">" + esc(CATEGORY_LABEL[k]) + "</option>";
    }).join("");
    var rows = changeRows(res).filter(function (r) { return cmpFilter === "all" || r.category === cmpFilter; });
    var table = rows.length ? '<div class="table-wrap element-list" tabindex="0" role="region" aria-label="Element records"><table class="status"><thead><tr><th>GlobalId</th><th>IFC class</th><th>Classification</th><th>Element details</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var ch = r.changes && typeof r.changes === "object" ? Object.keys(r.changes).join(", ") : "none reported";
        var dg = r.diagnostics && typeof r.diagnostics === "object" ? Object.keys(r.diagnostics).join(", ") : (r.diagnostics ? String(r.diagnostics) : "none reported");
        return "<tr data-global-id=\"" + esc(r.global_id) + "\"><td><code>" + esc(r.global_id) + "</code></td><td>" + esc(r.ifc_class || "not reported") + "</td><td>" +
          esc(CATEGORY_LABEL[r.category] || r.category || "not reported") + "</td><td>" +
          disclosure(r.revised_name || r.original_name || "Inspect element",
            '<dl class="kv"><dt>Baseline</dt><dd>' + esc(r.original_name || "Not recorded") + "</dd><dt>Revised</dt><dd>" +
            esc(r.revised_name || "Not recorded") + "</dd><dt>Changed fields</dt><dd>" + esc(ch) + "</dd><dt>Diagnostics</dt><dd>" +
            esc(dg) + "</dd><dt>Confidence</dt><dd>" + esc(r.confidence || "Not reported") + "</dd></dl>" + elementReview(sched, r.global_id)) + "</td></tr>";
      }).join("") + "</tbody></table></div>" : '<p class="note">No element rows match this classification.</p>';
    var unresolved = changeRows(res).filter(function (r) { return r.category === "unresolved"; });
    var unresBlock = unresolved.length ? "<ul class=\"plain\">" + unresolved.map(function (r) {
      return "<li><code>" + esc(r.global_id) + "</code> (" + esc(r.ifc_class || "class not reported") + "): not resolved in this comparison.</li>";
    }).join("") + "</ul>" : '<p class="note">No unresolved elements are reported.</p>';
    var limits = Array.isArray(res.limitations) ? res.limitations : [];
    var limitBlock = limits.length ? "<ul class=\"plain\">" + limits.map(function (x) { return "<li>" + esc(typeof x === "object" ? JSON.stringify(x) : x) + "</li>"; }).join("") + "</ul>" : '<p class="note">No limitations reported.</p>';
    var authored = rowsWithChannel(res, "authored_quantities");
    var geom = rowsWithChannel(res, "geometry");
    return '<h4>Architectural model view (this comparison)</h4>' +
      '<form id="cmp-view-form" class="form inline" novalidate><label>View<select name="mode">' +
      '<option value="baseline">Baseline</option><option value="revised">Revised</option><option value="side-by-side">Side by side (viewing offset only)</option></select></label>' +
      '<label>Unchanged elements<select name="unchanged"><option value="dim">Dimmed</option><option value="hide">Hidden</option><option value="show">Shown</option></select></label></form>' +
      '<div id="cmp-viewer" class="viewer-slot" aria-label="Architectural model view"></div>' +
      '<output id="cmp-picked" aria-live="polite">Select a coloured element to locate its record. Reset the classification filter to see every element.</output>' +
      '<p class="note">Colours match the saved comparison. Elements without geometry are listed as unresolved.</p>' +
      disclosure("Change counts and comparison scope", summary + (sched ? resultSource(sched) : "")) +
      '<p class="note">Changes in the mesh alone do not prove a physical change to the design.</p>' +
      '<h4>Element-level change records</h4>' +
      '<form id="cmp-filter-form" class="form inline" novalidate><label>Classification<select name="category">' + filterOpts + '</select></label></form>' +
      table + disclosure("Quantity differences, geometry and limitations",
      '<h4>Authored IFC quantity differences <code>authored_quantities</code></h4><p class="note">Engine channel authored_quantities. Authored in the model (IFC quantity sets and authored dimensions). Not computed.</p>' + channelList(authored, "authored_quantities") +
      '<h4>Computed geometry differences <code>geometry</code></h4><p class="note">Computed from the triangulated body. A changed signature may come from re-tessellation and does not by itself establish a physical engineering change.</p>' + channelList(geom, "geometry") +
      '<h4>Unresolved elements</h4>' + unresBlock +
      '<h4>Limitations and evidence</h4>' + limitBlock);
  }
  function comparisonSaved() {
    var l = A.compareList();
    if (!l) return '<p class="note">Saved comparisons have not been requested.</p>';
    if (l.held) return '<p class="warning" role="note">Saved comparison history is not available in this build.</p>';
    if (l.local_refusal) return '<p class="warning" role="alert">Refused: ' + esc(l.local_refusal) + ".</p>";
    // The server reply carries the list under "assessments" (GET .../comparisons). "comparisons" is read only as a fallback.
    var items = l.body && Array.isArray(l.body.assessments) ? l.body.assessments :
      (l.body && Array.isArray(l.body.comparisons) ? l.body.comparisons : null);
    if (l.http !== 200 || !items) return '<p class="warning" role="alert">Saved comparisons could not be loaded (HTTP ' + esc(l.http) + ").</p>";
    if (!items.length) return '<p class="note">No comparisons are saved for project ' + esc(l.project) + ".</p>";
    // The server row carries the revisions as "baseline" and "revised" (REV-...). The older names are read only as a fallback.
    var revB = function (x) { return x.baseline != null ? x.baseline : x.baseline_revision_id; };
    var revR = function (x) { return x.revised != null ? x.revised : x.revised_revision_id; };
    var c = currentComparison();
    var opts = items.map(function (x) {
      return '<option value="' + esc(x.assessment_id) + '"' + (c && c.body.assessment_id === x.assessment_id ? " selected" : "") + ">" +
        esc(pairName(x)) + (x.has_results ? " · Saved results" : "") + " · " + esc(x.computed_utc || x.assessment_id) + "</option>";
    }).join("");
    return '<p role="status">Saved comparisons for project ' + esc(l.project) + ":</p><ol class=\"plain\">" +
      items.map(function (x) {
        return "<li>" + esc(x.assessment_id) + ": " + esc(revB(x)) + " to " + esc(revR(x)) +
          " (" + esc(x.computed_utc || "time not reported") + ")</li>";
      }).join("") + "</ol>" +
      '<form id="cmp-load-form" class="form inline" novalidate><input type="hidden" name="project" value="' + esc(l.project) + '">' +
      '<label>Saved comparison<select name="assessment">' + opts + '</select></label>' +
      '<button type="submit" class="btn">Load saved comparison</button></form>';
  }
  // Server project list (GET v1/ifc/projects). Choosing a project binds the browser to the server's identity; nothing is invented.
  function backendProjectsBlock() {
    var l = A.ifcProjectsLast();
    var head = "<h4>Server projects</h4>";
    var btn = '<p><button type="button" class="btn" data-action="load-backend-projects"' + (A.ifcLive() ? "" : " disabled") + ">Load server projects</button></p>";
    if (!l) return head + btn + '<p class="note">Load the projects the server holds. Choosing one makes it the active project in every workspace.</p>';
    if (l.held) return head + '<p class="warning" role="note">Server projects are not available in this build.</p>';
    if (l.pending) return head + '<p class="note">Loading server projects.</p>';
    if (l.http !== 200 || !l.body || !Array.isArray(l.body.projects)) return head + btn + '<p class="warning" role="alert">Server project list refused (HTTP ' + esc(l.http) + "). Nothing is bound.</p>";
    if (!l.body.projects.length) return head + btn + '<p class="note">The server holds no projects.</p>';
    var current = projectIdentifier();
    return head + btn + '<ul class="plain">' + l.body.projects.map(function (p) {
      var id = p && p.project_id != null ? String(p.project_id) : "";
      var n = p && p.revision_count != null ? p.revision_count : "not reported";
      var isCur = id !== "" && id === current;
      return "<li>" + (p && p.name ? "<strong>" + esc(p.name) + "</strong> " : "") + esc(id) + " \u2014 " + esc(n) + " revision(s)" + (isCur ? " (active)" : "") +
        (isCur || !id ? "" : ' <button type="button" class="btn" data-backend-open="' + esc(id) + '">Make active</button>') + "</li>";
    }).join("") + "</ul>";
  }
  function backendProjectsPanel() {
    return panel("backend-projects", "Server projects", "NOT ASSESSED", backendProjectsBlock(),
      "Identities and revision counts are the server's. Making a project active clears every stored result; none is carried over.");
  }
  // Downstream states (GET .../comparisons/<id>/impact). Every section is shown with its own status; UNAVAILABLE is never inferred.
  var IMPACT_SECTIONS = [
    ["computed_architectural_changes", "Computed architectural changes"],
    ["proposed_construction_review_requirements", "Proposed construction review requirements"],
    ["declared_construction_information", "Declared construction information"],
    ["graph_derived_impacts", "Graph-derived impacts"],
    ["computed_scheduling_and_cost_results", "Computed scheduling and cost results"]
  ];
  // Information intelligence of the stored pair (GET .../information-intelligence): changed elements and the missing project inputs.
  // The package's own status and label are shown as returned; a missing input leaves its result unassessed.
  function iiStoredBlock() {
    // A build whose adapters do not carry this read must not break the Model workspace: the block says so instead.
    if (typeof A.iiStoredLast !== "function") return '<p class="warning" role="alert">Information intelligence is not in this build (adapter missing). Nothing is shown.</p>';
    var s = A.iiStoredLast();
    if (!s) return '<p class="note">Information intelligence for the stored pair is requested with the comparison.</p>';
    if (s.held) return '<p class="warning" role="note">Information intelligence is not available in this build.</p>';
    if (s.local_refusal) return '<p class="warning" role="alert">Refused before sending: ' + esc(s.local_refusal) + ".</p>";
    if (s.pending) return '<p class="note">Information intelligence: checking.</p>';
    if (s.http === 0) return '<p class="warning" role="alert">Network failure: information intelligence could not be reached.</p>';
    // Stale or foreign results are never shown: the reply must belong to the active project and to the loaded comparison.
    if (!currentComparison() || !boundReply(s)) {
      return '<p class="warning" role="alert">Information intelligence is unavailable for the current comparison: the result is missing or belongs to another project or comparison.</p>';
    }
    var b = s.body;
    if (s.http !== 200 || !b || typeof b !== "object") {
      var code = b && b.reason_code ? b.reason_code : "NO_REASON_GIVEN";
      return '<p class="warning" role="alert">Information intelligence refused (HTTP ' + esc(s.http) + "): " + esc(code) + ". No partial output is shown.</p>";
    }
    // The executed result is read from body.assessment (the orchestrator's assessment object). Top-level fields are read only when
    // the assessment object does not carry them. Nothing is derived from the view object.
    var src = b.assessment && typeof b.assessment === "object" ? b.assessment : b;
    var rows = Array.isArray(src.changed_elements) ? src.changed_elements : (Array.isArray(b.changed_elements) ? b.changed_elements : []);
    var missing = Array.isArray(src.missing_project_inputs) ? src.missing_project_inputs : (Array.isArray(b.missing_project_inputs) ? b.missing_project_inputs : []);
    var table = rows.length ?
      '<table><thead><tr><th scope="col">GlobalId</th><th scope="col">IFC class</th><th scope="col">Status</th><th scope="col">Change types</th></tr></thead><tbody>' +
      rows.map(function (x) {
        return "<tr><td>" + esc(x.global_id) + "</td><td>" + esc(x.ifc_type) + "</td><td>" + esc(x.status) + "</td><td>" +
          esc(Array.isArray(x.change_types) ? x.change_types.join(", ") : "not reported") + "</td></tr>";
      }).join("") + "</tbody></table>" :
      '<p class="note">No changed elements are reported for this pair.</p>';
    var miss = missing.length ? "<ul>" + missing.map(function (m) { return "<li>" + esc(m) + "</li>"; }).join("") + "</ul>" :
      '<p class="note">No missing project inputs are reported.</p>';
    // Executed-assessment fields. Each item is shown with every key it carries (no key is dropped or renamed).
    var kvText = function (item) {
      if (item === null || typeof item !== "object") return String(item);
      return Object.keys(item).map(function (k) {
        var v = item[k];
        return k + ": " + (v !== null && typeof v === "object" ? JSON.stringify(v) : String(v));
      }).join("; ");
    };
    var countOrNote = function (v) { return Array.isArray(v) ? v.length : (typeof v === "number" ? v : "not reported"); };
    var reqRows = Array.isArray(src.potential_requirements) ? src.potential_requirements : [];
    var ribaRows = Array.isArray(src.riba_impacts) ? src.riba_impacts : [];
    var mapRows = Array.isArray(src.unresolved_mappings) ? src.unresolved_mappings : [];
    // evidence_status is an object in the executed result: shown field by field; a plain string is shown as it is.
    var evidenceText = b.evidence_status && typeof b.evidence_status === "object" ? kvText(b.evidence_status) :
      (b.evidence_status == null ? "not reported" : String(b.evidence_status));
    // The assessment reports changed_elements as a count (number) or a list; the count is shown as returned.
    var changedCount = src.changed_elements_count != null ? src.changed_elements_count :
      (typeof src.changed_elements === "number" ? src.changed_elements :
        (b.changed_elements_count != null ? b.changed_elements_count : rows.length));
    var reqBlock = reqRows.length ?
      '<table><thead><tr><th scope="col">Requirement</th><th scope="col">Origin</th><th scope="col">Derived by rules</th></tr></thead><tbody>' +
      reqRows.map(function (x) {
        var rules = x && Array.isArray(x.derived_by_rules) ? x.derived_by_rules.join(", ") : (x && x.derived_by_rules != null ? String(x.derived_by_rules) : "not reported");
        return "<tr><td>" + esc(kvText(x)) + "</td><td>" + esc(x && x.requirement_origin != null ? x.requirement_origin : "not reported") + "</td><td>" + esc(rules) + "</td></tr>";
      }).join("") + "</tbody></table>" : '<p class="note">No potential requirements are reported.</p>';
    var stageOf = function (x) { return x && (x.stage != null ? x.stage : (x.riba_stage != null ? x.riba_stage : "stage not reported")); };
    var stageCounts = {};
    ribaRows.forEach(function (x) { var s = String(stageOf(x)); stageCounts[s] = (stageCounts[s] || 0) + 1; });
    var ribaSummary = Object.keys(stageCounts).length ?
      Object.keys(stageCounts).map(function (s) { return esc(s) + ": " + stageCounts[s]; }).join("; ") : "none reported";
    var ribaBlock = ribaRows.length ?
      '<table><thead><tr><th scope="col">RIBA stage</th><th scope="col">Impact</th></tr></thead><tbody>' +
      ribaRows.map(function (x) { return "<tr><td>" + esc(String(stageOf(x))) + "</td><td>" + esc(kvText(x)) + "</td></tr>"; }).join("") +
      "</tbody></table>" : '<p class="note">No RIBA impacts are reported.</p>';
    var reasonCounts = {};
    mapRows.forEach(function (x) { var r = String(x && (x.reason != null ? x.reason : (x.reason_code != null ? x.reason_code : "reason not reported"))); reasonCounts[r] = (reasonCounts[r] || 0) + 1; });
    var reasonText = Object.keys(reasonCounts).length ?
      Object.keys(reasonCounts).map(function (r) { return esc(r) + ": " + reasonCounts[r]; }).join("; ") : "none reported";
    return '<p role="status">Status: ' + esc(b.status == null ? "not reported" : b.status) + ". Schema: " +
      esc(b.schema == null ? "not reported" : b.schema) + ". Information intelligence: " +
      esc(b.information_intelligence == null ? "not reported" : b.information_intelligence) + ". Changed elements: " +
      esc(changedCount) + ".</p>" +
      '<p class="warning" role="status"><strong>Evidence status: ' + esc(evidenceText) + "</strong></p>" +
      table + "<h5>Missing project inputs</h5>" + miss +
      "<h5>Potential requirements (" + esc(countOrNote(src.potential_requirements)) + ")</h5>" + reqBlock +
      "<h5>RIBA impacts (" + esc(countOrNote(src.riba_impacts)) + ") by stage: " + ribaSummary + "</h5>" + ribaBlock +
      "<h5>Unresolved mappings (" + esc(countOrNote(src.unresolved_mappings)) + ")</h5>" +
      '<p class="note">Reasons: ' + reasonText + ". Requirement-to-activity links that could not be mapped to an activity.</p>" +
      "<h5>Affected activities: " + esc(countOrNote(src.affected_activities)) + "</h5>" +
      '<p class="note">Label: ' + esc(b.label == null ? "NOT ASSESSED" : b.label) + ". Nothing is invented: a missing input leaves its result unassessed.</p>";
  }
  function impactBlock() {
    var i = A.compareImpactLast();
    if (!i) return '<p class="note">Downstream states are requested with the comparison.</p>';
    // Stale or foreign downstream states are never shown: they must belong to the active project and to the loaded comparison.
    var curI = A.compareLast();
    if (!curI || curI.http !== 201 || !curI.body || i.project !== projectIdentifier() || i.assessment !== curI.body.assessment_id) {
      return '<p class="warning" role="alert">Downstream states are unavailable for the current comparison (missing, stale or from another project).</p>';
    }
    if (i.held) return '<p class="warning" role="note">Downstream states are not available in this build.</p>';
    if (i.local_refusal) return '<p class="warning" role="alert">Refused before sending: ' + esc(i.local_refusal) + ".</p>";
    if (i.http === 0) return '<p class="warning" role="alert">Network failure: downstream states could not be reached.</p>';
    if (i.http !== 200 || !i.body || !i.body.eligibility) {
      var code = i.body && i.body.reason_code ? i.body.reason_code : "NO_REASON_GIVEN";
      return '<p class="warning" role="alert">Downstream states refused (HTTP ' + esc(i.http) + "): " + esc(code) + ". No partial output is shown.</p>";
    }
    var b = i.body;
    // Every top-level field of the reply is shown: schema, assessment, project, the two revisions and the eligibility flags.
    var out = '<dl class="kv"><dt>schema</dt><dd>' + esc(b.schema == null ? "not reported" : b.schema) +
      "</dd><dt>assessment_id</dt><dd>" + esc(b.assessment_id == null ? "not reported" : b.assessment_id) +
      "</dd><dt>project_id</dt><dd>" + esc(b.project_id == null ? "not reported" : b.project_id) +
      "</dd><dt>baseline_revision_id</dt><dd>" + esc(b.baseline_revision_id == null ? "not reported" : b.baseline_revision_id) +
      "</dd><dt>revised_revision_id</dt><dd>" + esc(b.revised_revision_id == null ? "not reported" : b.revised_revision_id) +
      "</dd><dt>eligibility.scope</dt><dd>" + esc(b.eligibility.scope == null ? "not reported" : b.eligibility.scope) +
      "</dd><dt>eligibility.real_project_eligible</dt><dd>" + esc(b.eligibility.real_project_eligible == null ? "not reported" : String(b.eligibility.real_project_eligible)) + "</dd></dl>";
    // Keys a section carries beyond the ones rendered above are listed verbatim, so no field of the reply is dropped.
    var HANDLED = { status: 1, reason: 1, counts: 1, rows: 1, items: 1, label: 1 };
    out += IMPACT_SECTIONS.map(function (pair) {
      var s0 = b[pair[0]];
      var extraKeys = s0 && typeof s0 === "object" ? Object.keys(s0).filter(function (k) { return !HANDLED[k]; }) : [];
      var extraHtml = extraKeys.length ? '<ul class="plain">' + extraKeys.map(function (k) {
        return "<li>" + esc(k) + ": " + esc(typeof s0[k] === "object" ? JSON.stringify(s0[k]) : s0[k]) + "</li>";
      }).join("") + "</ul>" : "";
      return impactSectionHtml(pair, s0) + extraHtml;
    }).join("");
    return out;
  }
  function impactSectionHtml(pair, s) {
    {
      if (!s || typeof s !== "object") return "<h4>" + esc(pair[1]) + "</h4><p class=\"warning\" role=\"note\">Not reported by the server: UNAVAILABLE.</p>";
      var head = "<h4>" + esc(pair[1]) + "</h4><p><strong>Status: " + esc(s.status || "not reported") + "</strong></p>";
      if (s.status === "UNAVAILABLE") {
        // Every field the section carries is shown, including revisions and label, not only the reason.
        var extra = Object.keys(s).filter(function (k) { return k !== "status" && k !== "reason"; }).map(function (k) {
          return "<li>" + esc(k) + ": " + esc(typeof s[k] === "object" ? JSON.stringify(s[k]) : s[k]) + "</li>";
        }).join("");
        return head + '<p class="warning" role="note">UNAVAILABLE: ' + esc(s.reason || "no reason reported") + "</p>" +
          (extra ? '<ul class="plain">' + extra + "</ul>" : "");
      }
      if (pair[0] === "computed_architectural_changes" && Array.isArray(s.rows)) {
        var cnt = s.counts && typeof s.counts === "object" ? Object.keys(s.counts).map(function (k) { return esc(k) + " " + esc(s.counts[k]); }).join(", ") : "not reported";
        return head + "<p class=\"note\">Counts: " + cnt + ". Labels as the engine gives them.</p>" +
          (s.rows.length ? '<table class="status"><thead><tr><th>GlobalId</th><th>Native status</th><th>Label</th></tr></thead><tbody>' +
            s.rows.map(function (r) { return '<tr data-global-id="' + esc(r.global_id) + '"><td><code>' + esc(r.global_id) + "</code></td><td>" + esc(r.native_status) + "</td><td>" + esc(r.label || "") + "</td></tr>"; }).join("") +
            "</tbody></table>" : '<p class="note">No rows.</p>');
      }
      if (Array.isArray(s.items)) {
        return head + (s.label ? '<p class="note">' + esc(s.label) + "</p>" : "") + (s.items.length ? "<ul class=\"plain\">" + s.items.map(function (x) { return "<li>" + esc(typeof x === "object" ? JSON.stringify(x) : x) + "</li>"; }).join("") + "</ul>" : '<p class="note">No items.</p>');
      }
      return head + '<p class="note">' + esc(s.reason || "") + "</p>";
    }
  }
  // Mesh panel placeholder: draws nothing. A mesh route for the stored pair is a lead decision; no geometry is taken from any other source.
  function meshPlaceholder() {
    // Meshes come from the mesh route for the saved assessment and are drawn in the architectural model view above.
    return '';
  }
  function comparisonPanel() {
    var h = A.ifcHistoryLast();
    var revs = h && h.http === 200 && h.body && h.body.history && Array.isArray(h.body.history.revisions) ? h.body.history.revisions : [];
    var live = A.compareLive();
    var base = revs.filter(function (r) { return r.role === "baseline"; });
    var revised = revs.filter(function (r) { return r.role === "revised"; });
    // Start on the loaded pair, otherwise on the newest revision. The first one listed can be an older model.
    var cur = currentComparison(), newest = revised.slice().sort(function (a, b) { return b.seq - a.seq; })[0];
    var baseId = cur && cur.body.baseline && cur.body.baseline.revision_id;
    var revisedId = (cur && cur.body.revised && cur.body.revised.revision_id) || (newest && newest.revision_id);
    var form = '<form id="compare-form" class="form inline" novalidate>' +
      '<input name="project" type="hidden" value="' + esc(projectIdentifier()) + '">' +
      '<label>Baseline revision<select name="baseline">' + (base.length ? revisionOptions(base, baseId) : '<option value="">No baseline loaded</option>') + '</select></label>' +
      '<label>Revised revision<select name="revised">' + (revised.length ? revisionOptions(revised, revisedId) : '<option value="">No revision loaded</option>') + '</select></label>' +
      '<button type="submit" class="btn primary"' + (live && base.length && revised.length ? "" : " disabled") + '>Compare revisions</button></form>';
    var note = '<p class="note">Compare stored revisions or open an existing comparison. Reusing saved results does not run an engine.</p>';
    return panel("model", "Revision comparison (stored revisions)", live ? workspaceEvidence().comparison[0] : "UNAVAILABLE",
      form + disclosure("Saved comparisons", comparisonSaved()) +
      (cur ? disclosure("Comparison record", comparisonRun()) : comparisonRun()) +
      comparisonResults() + meshPlaceholder() +
      disclosure("Downstream status and information findings", (cur ? impactBlock() : "") + iiStoredBlock()) + note,
      "Computed changes describe IFC records. They are not an engineering qualification.");
  }

  // Backend store for baseline and revised IFC files (contract R01, Claude 11). Held: the route is not on 8811 and is not yet
  // verified. Nothing is sent. Storage establishes no qualification, and an upload is never shown as a geometry result.
  function ifcBackendPanel() {
    var last = A.ifcLast();
    var live = A.ifcLive();
    // RC15: the second upload form is gone. Files are added in "Import a model" (declaration first, then reading); this panel shows the last result.
    var form = '<h3>Stored IFC files</h3><p class="note">Add or replace a file in “Import a model” on this page.</p>';
    var result;
    if (!last) {
      result = '<p class="note">No upload has been submitted.</p>';
    } else if (last.local_refusal) {
      result = '<p class="warning" role="alert">Refused before sending: ' + esc(last.local_refusal) + ". Nothing was sent; nothing was stored by this attempt.</p>";
    } else if (last.held) {
      result = '<p class="warning" role="note">Upload is not yet available in this build, pending backend verification. No request was sent. Computation: NOT_EXECUTED.</p>';
    } else if (last.http === 201 && last.body && last.body.status === "stored") {
      var rv = last.body.revision || {};
      var comp = last.body.computation || {};
      result = '<p role="status"><strong>Stored</strong> as ' + esc(rv.role) + " revision " + esc(rv.seq) + " of project " + esc(last.project) + ".</p>" +
        '<ul class="plain"><li>File: ' + esc(rv.original_filename) + " (" + esc(rv.size_bytes) + " bytes)</li>" +
        "<li>SHA-256: " + esc(rv.file_sha256) + "</li>" +
        "<li>Engine revision: " + (rv.engine_revision_id ? esc(rv.engine_revision_id) : "not assigned") + "</li>" +
        "<li>Computation status: " + esc(comp.status || "not reported") + " (" + esc(comp.reason || "") + ")</li></ul>" +
        '<p class="note">Storage establishes no qualification. This is not a geometry or quantity result.</p>';
    } else if (last.http === 0) {
      result = '<p class="warning" role="alert">Network failure: the IFC store could not be reached. Nothing was stored. Computation: NOT_EXECUTED.</p>';
    } else {
      var reason = last.body && last.body.reason_code ? last.body.reason_code : "NO_REASON_GIVEN";
      result = '<p class="warning" role="alert">Refused (HTTP ' + esc(last.http) + "): " + esc(reason) +
        ". Nothing was stored. Computation: NOT_EXECUTED.</p>";
    }
    return panel("model", "Model store (backend baseline and revised IFC)", last && last.held ? "UNAVAILABLE" : (live ? "NOT ASSESSED" : "UNAVAILABLE"),
      form + '<div id="ifc-result">' + result + '</div>' + ifcHistoryBlock(),
      "Stores and records files only. Storage runs no geometry or quantity computation, and a stored upload establishes no qualification.");
  }

  // Programme-edit controls: shown as unavailable (and disabled) when the write path is off or the server reported it disabled.
  function editUnavailableNote() {
    return A.programmeEditAvailable() ? "" :
      '<p class="warning" role="status">Programme edits to the server are unavailable in this build. The control is disabled and no request is sent.</p>';
  }
  function editDisabledAttr() { return A.programmeEditAvailable() ? "" : " disabled"; }

  // Revision history for one project (GET v1/ifc/projects/<id>/revisions, contract R01). Each list is labelled with its project.
  function ifcHistoryBlock() {
    var h = A.ifcHistoryLast();
    var form = '<form id="ifc-history-form" class="form inline" novalidate>' +
      '<input name="project" type="hidden" value="' + esc(projectIdentifier()) + '">' +
      '<button type="submit" class="btn"' + (A.ifcLive() ? "" : " disabled") + '>Load revision history</button></form>';
    var body;
    if (!h) {
      body = '<p class="note">No history has been requested.</p>';
    } else if (h.held) {
      body = '<p class="warning" role="note">History is not loaded in this build. No request was sent.</p>';
    } else if (h.local_refusal) {
      body = '<p class="warning" role="alert">Refused: ' + esc(h.local_refusal) + ". Nothing was sent.</p>";
    } else if (h.http === 200 && h.body && h.body.status === "ok" && h.body.history) {
      var revs = Array.isArray(h.body.history.revisions) ? h.body.history.revisions : [];
      if (!revs.length) {
        body = '<p class="note">No revisions are stored for project ' + esc(h.project) + ".</p>";
      } else {
        body = '<p role="status">Revisions stored for project ' + esc(h.project) + " (" + revs.length + "):</p><ol class=\"plain\">" +
          revs.map(function (rv) {
            return "<li>" + esc(rv.role) + " revision " + esc(rv.seq) + ": " + esc(rv.original_filename) +
              "<br>SHA-256: " + esc(rv.file_sha256) + "<br>Parent: " + (rv.parent_file_sha256 ? esc(rv.parent_file_sha256) : "none") +
              "<br>Engine revision: " + (rv.engine_revision_id ? esc(rv.engine_revision_id) : "not assigned") +
              "<br>Computation status: NOT_EXECUTED</li>";
          }).join("") + "</ol>";
      }
    } else if (h.http === 0) {
      body = '<p class="warning" role="alert">Network failure: the IFC store could not be reached. No history is shown.</p>';
    } else {
      var reason = h.body && h.body.reason_code ? h.body.reason_code : "NO_REASON_GIVEN";
      body = '<p class="warning" role="alert">Refused (HTTP ' + esc(h.http) + "): " + esc(reason) + ". No history is shown.</p>";
    }
    return "<h4>Revision history</h4>" + form + body;
  }

  // Structured representation from POST v1/information-intelligence/graph. Shown only from a response the server returned.
  // No graph is drawn for a failure, and GraphML is never rendered.
  function graphPanel() {
    var g = A.graphResult();
    var b = g && g.body;
    var state, body, note = "Structured representation only. Not a trained GNN. Qualification pending. Not GraphML: the server serves JSON only.";
    if (!g) {
      state = "INPUT REQUIRED";
      body = "<p>No structured representation has been requested. It needs an assessment object from the information assessment route. No graph is inferred from geometry here.</p>";
    } else if (g.http === 200 && b && b.status === "ok" && b.graph) {
      var gr = b.graph;
      var count = function (v) { return Array.isArray(v) ? String(v.length) : (typeof v === "number" ? String(v) : "not reported"); };
      state = "QUALIFICATION PENDING";
      body = '<p class="warning" role="note"><strong>' + esc(b.label) + "</strong></p>" +
        '<ul class="plain"><li>Nodes: ' + esc(count(gr.nodes)) + "</li><li>Edges: " + esc(count(gr.edges)) + "</li>" +
        "<li>Unresolved relationships: " + esc(count(gr.unresolved_relationships)) + " (shown as unresolved, not as established links)</li>" +
        "<li>Qualification status: " + esc(gr.qualification_status || "not reported") + "</li></ul>";
    } else {
      state = "NOT ASSESSED";
      body = '<p class="warning" role="alert">' + esc(graphFailure(g.http, b)) + "</p>";
    }
    return panel("model", "Structured representation (graph)", state, body, note);
  }

  // Information intelligence (POST v1/information-intelligence/assess). Inputs are the two files the user chooses.
  // Results are PROPOSED RULES; nothing is shown as qualified or display-authorized. The assessment object is shown as returned.
  function iiPanel() {
    var r = A.iiResult();
    var syn = A.iiSynthetic();
    var label = "PROPOSED RULES " + String.fromCharCode(8212) + " NOT INDEPENDENTLY ENGINEERING-QUALIFIED";
    var note = label + ". Change information is generated from the stored IFC files. No JSON file is needed in the normal workflow. Synthetic data is never loaded into a real project.";
    // Normal path: change information comes from the stored pair. The automatic extraction route is not yet connected in this build.
    var autoBlock = '<h3>Change information for the stored pair</h3>' +
      '<p class="note">Generated automatically from the stored baseline and revised IFC files when a comparison is run. The result for the stored pair is shown in Revision comparison above. No file is requested.</p>';
    // Optional advanced import: the JSON pickers are not part of the normal IFC workflow.
    var userBlock = '<details class="advanced-import"><summary>Advanced import (optional, JSON files)</summary><h3>Your project files</h3>' +
      '<form id="ii-assess-form" class="form inline" novalidate>' +
      '<label>changes.json<input type="file" name="changes" accept=".json,application/json"></label>' +
      '<label>registers.json<input type="file" name="registers" accept=".json,application/json"></label>' +
      '<div id="ii-files" class="note" role="status" aria-live="polite">No files selected.</div>' +
      '<button type="submit" class="btn primary" disabled>Run information assessment</button></form>' +
      '<p id="ii-notice" class="warning" role="status">' + esc(A.iiNotice() || "") + "</p>";
    var synBlock = '<h3>Controlled synthetic example</h3>' +
      '<p class="warning">CONTROLLED SYNTHETIC EXAMPLE. NOT PROJECT DATA.</p>' +
      '<button type="button" class="btn" data-action="ii-load-synthetic">Load controlled synthetic example</button>' +
      '<div id="ii-synthetic-status" class="note" role="status" aria-live="polite">' + esc(syn ? syn.summary : "Not loaded.") + "</div>" +
      '<form id="ii-synthetic-form" class="form" novalidate><button type="submit" class="btn" disabled>Run controlled synthetic assessment</button></form></details>';
    // Deliberate hold: the live gate in adapters.js is closed. This is not a network or backend failure, and nothing was sent.
    var held = '<p class="warning" role="note">Assessment is currently unavailable pending integration verification. No request was sent.</p>';
    var state, body;
    if (!r || r.held) {
      state = r ? "UNAVAILABLE" : "INPUT REQUIRED";
      body = autoBlock + userBlock + synBlock + held;
    } else if (r.http === 200 && r.body && r.body.status === "ok") {
      state = "PROPOSED RULES";
      body = autoBlock + userBlock + synBlock + '<p class="warning" role="note"><strong>' + esc(r.body.label) + "</strong></p>" +
        "<details><summary>Assessment object (as returned)</summary><pre>" + esc(JSON.stringify(r.body.assessment, null, 2)) + "</pre></details>";
    } else {
      state = "NOT ASSESSED";
      body = autoBlock + userBlock + synBlock + '<p class="warning" role="alert">' + esc(iiFailure(r.http, r.body)) + "</p>";
    }
    return panel("model", "Information intelligence (proposed rules)", state, body, note);
  }

  function iiFailure(http, b) {
    var errs = b && Array.isArray(b.errors) && b.errors.length ? ": " + b.errors.join("; ") : "";
    var reason = b && b.reason ? " (" + b.reason + ")" : "";
    // Network failure: the request could not be made or answered. Nothing is shown.
    if (http === 0) return "Network failure: the assessment endpoint could not be reached. Nothing is shown.";
    if (http === 400 || http === 415 || http === 422) return "Invalid input (" + http + ")" + errs + ". Nothing is shown.";
    if (http === 503) return "Information assessment unavailable (503)" + reason + ". Label: NOT ASSESSED.";
    if (http === 504) return "Information assessment timed out (504). Label: NOT ASSESSED.";
    if (http === 500) return "Internal error (500)" + reason + ". Nothing is shown.";
    return "Unexpected response (HTTP " + http + "). Nothing is shown.";
  }

  function graphFailure(http, b) {
    var reason = b && b.reason ? " (" + b.reason + ")" : "";
    var errs = b && Array.isArray(b.errors) && b.errors.length ? ": " + b.errors.join("; ") : "";
    if (http === 0) return "Graph endpoint not reachable. No graph is shown.";
    if (http === 400) return "Invalid input (400)" + errs + ". No graph is shown.";
    if (http === 403) return "Host refused (403). No graph is shown.";
    if (http === 413) return "Request too large (413). No graph is shown.";
    if (http === 415) return "Wrong content type (415). No graph is shown.";
    if (http === 422) return "Invalid input (422)" + errs + ". No graph is shown.";
    if (http === 503) return "Computational service unavailable (503)" + reason + ". Label: NOT ASSESSED. No graph is shown.";
    if (http === 504) return "Graph timed out (504)" + reason + ". No graph is shown.";
    if (http === 500) return "Internal error (500). No graph is shown.";
    return "Unexpected response (HTTP " + http + "). No graph is shown.";
  }

  /* ---------- Computed programmes (stored scheduling result of the current comparison) ---------- */
  // The reply is used only if it names the active project and the comparison on screen, and that comparison is still current.
  function boundReply(reply) {
    var c = A.compareLast();
    if (!c || c.pending || c.http !== 201 || !c.body || !c.body.assessment_id || c.project !== projectIdentifier()) return null;
    if (c.body.current && c.body.current.state !== "CURRENT") return null;
    if (!reply || reply.project !== c.project || reply.assessment !== c.body.assessment_id) return null;
    var h = A.ifcHistoryLast();
    var revs = h && h.project === c.project && h.body && h.body.history && h.body.history.revisions;
    var latest = A.ifcLatestPairLast && A.ifcLatestPairLast();
    var pair = latest && latest.project === c.project && latest.body && latest.body.ok && latest.body;
    if (pair && pair.baseline && pair.revised) {
      if (!c.pair || pair.baseline.revision_id !== c.pair[0] || pair.revised.revision_id !== c.pair[1]) return null;
    } else if (Array.isArray(revs) && revs.length && !revs.some(r => r.revision_id === (c.pair || [])[1])) return null;
    return reply;
  }
  function schedulingView() {
    var r = boundReply(A.schedulingLast && A.schedulingLast());
    var b = r && !r.pending && r.http === 200 && r.body;
    return b && b.status === "RESULT" && b.assessment_id === r.assessment && b.project_id === r.project &&
      b.result && b.result.display_state === "CURRENT" ? b : null;
  }
  function known(v) { return v !== undefined && v !== null && v !== "NOT_AVAILABLE" && v !== "NOT_ASSESSED"; }
  function utc(v) { return known(v) && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString().slice(0, 16).replace("T", " ") : "not available"; }
  function signed(v, unit) { return Number.isFinite(v) ? (v > 0 ? "+" : "") + Number(v).toLocaleString("en-GB", { maximumFractionDigits: 2 }) + " " + unit : "not available"; }
  function hours(min) { return Number.isFinite(min) ? plus(min, duration) + " elapsed" : "Unavailable"; }
  function euro(v) { return Number.isFinite(v) ? "EUR " + Number(v).toLocaleString("en-GB") : "not available"; }
  // Short name of a concrete-only activity: storey, type and part.
  function concreteLabel(v, id, side) {
    var c = v.scope === "CONCRETE_ONLY" && concreteView(), a = c && c.activities.filter(function (x) { return x.activity_id === id; })[0];
    var parts = a && a.pour_parts && a.pour_parts[side === "baseline" ? "baseline" : "revised"];
    return a ? a.floor + " " + a.category + (parts ? ", part " + parts.join(", ") : /-P01$/.test(id) ? "" : " " + id.slice(-3)) : null;
  }
  function activityName(v, id) {
    var w = v.work_packages && v.work_packages[id];
    if (w) return (v.activity_names[w.of] || w.of) + ", part " + w.index + " of " + w.count;
    return (v.activity_names && v.activity_names[id]) || "";
  }
  // Elements and findings belong to a whole activity. For a work package they are read from its activity and never counted per package.
  function activityInfo(v, id) {
    var w = v.work_packages && v.work_packages[id], by = (v.result.information && v.result.information.by_activity) || {};
    return { whole: w ? w.of : null, data: by[w ? w.of : id] || { global_ids: [], riba_impacts: [] } };
  }
  // Findings of split activities, stated once under the chart.
  function splitRisks(v) {
    var wp = v.work_packages || {}, seen = {};
    return Object.keys(wp).filter(function (id) { var of = wp[id].of; return seen[of] ? false : (seen[of] = true); }).map(function (id) {
      var d = activityInfo(v, id).data, n = [3, 4, 5].map(function (s) { return [s, d.riba_impacts.filter(function (q) { return q.riba_stage === s; }).length]; }).filter(function (x) { return x[1]; });
      return n.length ? '<p class="note">' + esc(wp[id].of + " " + (v.activity_names[wp[id].of] || "") + ", all " + wp[id].count + " parts together: ") + n.map(function (x) {
        return '<span class="riba-chip stage-' + x[0] + '">Stage ' + x[0] + ": " + x[1] + "</span>"; }).join(" ") + " possible information risks, not assigned to a single part.</p>" : "";
    }).join("");
  }

  function programmesOf(v) {
    var list = [{ key: "baseline", title: "Baseline programme", p: v.result.baseline, rev: v.baseline_revision_id },
      { key: "revised", title: "Revised programme", p: v.result.revised, rev: v.revised_revision_id }];
    var proposal = v.result.proposed_updated_programme, selection = v.result.selection;
    if (known(proposal) && selection && selection.selected_strategy && proposal.strategy_id === selection.selected_strategy) list.push({ key: "proposed", title: "Proposed updated programme", p: v.result.proposed_updated_programme,
      rev: v.revised_revision_id + " with " + v.result.proposed_updated_programme.strategy_id });
    return list.filter(function (x) { return x.p && x.p.gantt && x.p.gantt.status === "AVAILABLE" && Array.isArray(x.p.gantt.rows) && x.p.gantt.rows.length; });
  }

  // Dated Gantt. Bars are the working segments returned by the scheduler; every programme of one result shares one time axis.
  function datedGantt(v, item, range, selectedId) {
    var rows = item.p.gantt.rows, left = 318, width = 1140, top = 28, rowH = 36, DAY = 86400000;
    var x = function (t) { return left + (Date.parse(t) - range[0]) / (range[1] - range[0]) * (width - left - 48); };
    var h = top + rows.length * rowH + 8, at = {};
    rows.forEach(function (r, i) { at[r.id] = { r: r, y: top + i * rowH + rowH / 2 }; });
    var info = (v.result.information && v.result.information.by_activity) || {};
    var changed = new Set((Array.isArray(v.result.activity_changes) ? v.result.activity_changes : []).map(c => c.activity_id));
    var base = v.result.baseline && v.result.baseline.gantt;
    var ids = base && base.status === "AVAILABLE" && Array.isArray(base.rows) && new Set(base.rows.map(r => r.id));
    var option = item.key === "proposed" && optionEvidence(v, item.p.strategy_id);
    var concrete = v.scope === "CONCRETE_ONLY" && concreteView();
    if (concrete) concrete.activities.forEach(a => { if (a.changed_elements > 0) changed.add(a.activity_id); });
    var out = ['<svg class="gantt gantt-dated" viewBox="0 0 ' + width + " " + h + '" role="group" aria-label="' + esc(item.title + ", " + item.rev) + '">'];
    var days = Math.round((range[1] - range[0]) / DAY), step = Math.max(1, Math.ceil(days / 8));
    for (var d = 0; d <= days; d += step) {
      var t = new Date(range[0] + d * DAY), gx = x(t.toISOString());
      out.push('<line x1="' + gx + '" y1="' + (top - 8) + '" x2="' + gx + '" y2="' + h + '" class="grid"/>');
      if (d < days) out.push('<text x="' + (gx + 3) + '" y="14" class="axis">' + esc(t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: days > 300 ? "2-digit" : undefined, timeZone: "UTC" })) + "</text>");
    }
    rows.forEach(function (r) {
      (Array.isArray(r.predecessors) ? r.predecessors : []).forEach(function (p) {
        if (!at[p]) return;
        var x1 = x(at[p].r.finish), x2 = x(r.start);
        out.push('<path d="M' + x1 + " " + at[p].y + " H" + Math.max(x1 + 4, x2 - 5) + " V" + at[r.id].y + " H" + x2 + '" class="dep"/>');
      });
    });
    rows.forEach(function (r) {
      var y = at[r.id].y, name = activityName(v, r.id), a = info[r.id];
      var display = concreteLabel(v, r.id, item.key) || name || r.id;
      var effect = option && (option.activities || []).find(a => a.activity_id === r.id);
      var mark = item.key === "revised" ? (ids && !ids.has(r.id) ? "Added" : changed.has(r.id) ? "Modified" : "") : recoveryEffect(effect && effect.effect);
      var critical = r.cpm_critical === true;
      var label = [display, display !== r.id && r.id, mark, critical && "Critical path"].filter(Boolean).join(" · ");
      var risks = item.key !== "baseline" && a && Array.isArray(a.riba_impacts) ? a.riba_impacts : [];
      out.push('<g role="button" tabindex="0" aria-label="' + esc(label) + '" aria-pressed="' + (r.id === selectedId) + '" data-activity="' + esc(r.id) + '" class="act' + (r.id === selectedId ? " selected" : "") + '"><title>' +
        esc(label + ": " + utc(r.start) + " to " + utc(r.finish) + " UTC") + "</title>");
      out.push('<rect x="0" y="' + (y - rowH / 2) + '" width="' + width + '" height="' + rowH + '" class="hit"/>');
      out.push('<text x="8" y="' + (y - 2) + '" class="label">' + esc(display.length > 32 ? display.slice(0, 31) + "…" : display) + "</text>");
      if (mark) out.push('<text x="8" y="' + (y + 13) + '" class="revision-mark">' + mark + "</text>");
      if (critical) out.push('<text x="120" y="' + (y + 13) + '" class="critical-mark">Critical path</text>');
      (r.segments || []).forEach(function (s) {
        out.push('<rect x="' + x(s[0]) + '" y="' + (y - 8) + '" width="' + Math.max(2, x(s[1]) - x(s[0])) + '" height="16" rx="2" class="bar bar-' + item.key +
          (mark ? " changed" : "") + '"/>');
      });
      // Keep findings in the label column so they never cover dates or dependency lines.
      var cx = left - 86;
      [3, 4, 5].forEach(function (stage) {
        if (!risks.some(function (q) { return q.riba_stage === stage; })) return;
        out.push('<rect x="' + cx + '" y="' + (y + 1) + '" width="24" height="16" rx="3" class="riba-mark stage-' + stage + '"/><text x="' + (cx + 12) + '" y="' + (y + 13) + '" class="riba-text">R' + stage + "</text>");
        cx += 27;
      });
      out.push("</g>");
    });
    out.push("</svg>");
    return out.join("");
  }

  function programmeCharts(v, keys, selectedId) {
    var all = programmesOf(v);
    if (!all.length) return empty("UNAVAILABLE", "No programme rows in this result", "");
    var DAY = 86400000, t = [];
    all.forEach(function (i) { i.p.gantt.rows.forEach(function (r) { t.push(Date.parse(r.start), Date.parse(r.finish)); }); });
    var range = [Math.floor(Math.min.apply(null, t) / DAY) * DAY, Math.ceil(Math.max.apply(null, t) / DAY) * DAY];
    if (!range.every(Number.isFinite) || range[0] >= range[1]) return empty("UNAVAILABLE", "No usable date range", "");
    var visible = all.filter(function (i) { return keys.indexOf(i.key) >= 0; });
    var register = visible.map(function (i) {
      return i.p.gantt.rows.map(function (r) {
        var label = concreteLabel(v, r.id, i.key) || activityName(v, r.id);
        var name = (label ? esc(label) + " · " : "") + esc(r.id);
        return "<tr><td>" + esc(i.title) + "</td><td>" +
          (keys.indexOf("baseline") >= 0 ? '<button type="button" class="link-btn" data-activity="' + esc(r.id) + '">' + name + "</button>" : name) +
          "</td><td>" + esc(utc(r.start)) + "</td><td>" + esc(utc(r.finish)) + "</td><td>" + esc((r.predecessors || []).join(", ") || "None") + "</td></tr>";
      }).join("");
    }).join("");
    return COMPUTED + '<div class="timeline" tabindex="0" role="region" aria-label="Programmes on one UTC timeline"><div class="timeline-inner">' +
      visible.map(function (i) {
        return '<h3 class="gantt-title phase ' + i.key + '">' + esc(i.title) + ' <small>' + esc(i.rev) + "</small></h3>" +
          datedGantt(v, i, range, selectedId);
      }).join("") + "</div></div>" +
      disclosure("Full activity names, dates and dependencies", '<div class="table-wrap activity-register"><table class="status"><thead><tr><th>Programme</th><th>Activity</th><th>Start (UTC)</th><th>Finish (UTC)</th><th>Predecessors</th></tr></thead><tbody>' +
        register + "</tbody></table></div>") + '<p class="fine gantt-key">Working time counts scheduled work. Elapsed time includes waits and non-working hours. Critical path shows CPM before resource limits. ' +
      '<span class="k k-changed"></span> Revision or recovery change. ' +
      '<span class="k k-riba"></span> R3, R4, R5: possible information risk at RIBA Stage 3, 4 or 5, with no calculated delay. Times are UTC.</p>';
  }

  var SOURCE_TEXT = { LOCAL_BRIDGE_RUN: "Computed by this application's scheduling bridge", EXTERNAL_ORCHESTRATION_RUN: "Computed outside this application and imported",
    SYNTHETIC_INTERFACE_FIXTURE: "SYNTHETIC INTERFACE FIXTURE" };
  function sourceSummary(v, p, title) {
    var live = p.source_class === "LOCAL_BRIDGE_RUN", info = live && p.generation || {};
    var fields = [
      ["Received (UTC)", utc(p.received_utc)],
      ["Executed by", p.executed_by],
      ["Requested by (unverified)", info.requested_by],
      ["Engine time", Number.isFinite(info.engine_seconds) ? info.engine_seconds + " s" : null],
      ["Engine files matched", info.engine_files_matched],
      ["Assumption set", info.assumption_set],
      ["Information findings", v && findingBasis(v)]
    ];
    function value(x) {
      return !known(x) || x === "" ? "Unavailable" : typeof x === "boolean" ? (x ? "Yes" : "No") :
        Array.isArray(x) ? x.join(", ") : typeof x === "object" ? Object.entries(x).map(([k, n]) => k + " " + n).join(", ") : x;
    }
    return '<div class="provenance"><strong>' + esc(title) + "</strong> · " + badge("HYPOTHETICAL") + " " + badge("NOT APPROVED") +
      disclosure("Programme source", '<dl class="kv">' + fields.map(([k, x]) => "<dt>" + k + "</dt><dd>" + esc(value(x)) + "</dd>").join("") +
        "</dl>" + (p.note ? "<p>" + esc(p.note) + "</p>" : "") +
        disclosure("Technical record · IDs and hashes", "<pre>" + esc(JSON.stringify({ project: v && v.project_id,
          assessment: v && v.assessment_id, response_sha256: v && v.response_sha256, provenance: p }, null, 2)) + "</pre>")) + "</div>";
  }
  function schedulingSource(v) {
    return v.scope === "CONCRETE_ONLY" ? "" : programmeSource(v); // For the structural works the source is shown in the records sections.
  }
  function programmeSource(v) {
    if (!v) return "";
    var p = v.provenance || {}, source = SOURCE_TEXT[p.source_class] || "Programme source not supplied";
    return sourceSummary(v, p, source);
  }

  function activityCost(costs, side, id) {
    var values = costs && costs[side];
    return values && Number.isFinite(values[id]) ? money(values[id]) : "Not declared";
  }

  function scheduledActivity(v, id) {
    var found = programmesOf(v).map(function (i) { return { i: i, r: i.p.gantt.rows.filter(function (r) { return r.id === id; })[0] }; }).filter(function (x) { return x.r; });
    if (!found.length) return '<p class="note">Select an activity to see its dates, elements and information requirements.</p>';
    var info = activityInfo(v, id), a = info.data;
    var selected = selectedOption(v), evidence = selected && optionEvidence(v, selected.strategy_id);
    var change = evidence && (evidence.activities || []).find(x => x.activity_id === id);
    var activity = v.finding_consequences && (v.finding_consequences.activities || []).find(x => x.activity_id === id);
    var costs = typeof A.activityCosts === "function" ? A.activityCosts() : null;
    var r = found[0].r, res = known(r.resources) ? Object.keys(r.resources).map(function (k) { return k + " × " + r.resources[k]; }).join(", ") : "";
    return "<h3>" + esc(workName(v, id)) + '</h3>' + (v.scope === "CONCRETE_ONLY" ? showInGraph("Activity:" + id) : "") + disclosure("Activity ID", esc(id)) + '<dl class="kv">' + found.map(function (x) {
      return "<dt>" + esc(x.i.title) + "</dt><dd>" + esc(utc(x.r.start) + " to " + utc(x.r.finish) + " UTC") +
        (x.i.key === "proposed" ? "" : " · Declared cost: " + esc(activityCost(costs, x.i.key, id))) + "</dd>";
    }).join("") + (change && recoveryEffect(change.effect) ? "<dt>" + recoveryEffect(change.effect) + "</dt><dd>" +
      duration(change.minutes_before) + " → " + duration(change.minutes_after) + "</dd>" : "") +
      (activity ? "<dt>Open requirements</dt><dd>" + esc(activity.open_requirements ?? "Unavailable") + reviewSuggestion(reviewStart(v, id, activity.start)) + "</dd>" : "") +
      "<dt>Predecessors</dt><dd>" + esc((r.predecessors || []).join(", ") || "none") + "</dd><dt>Resources</dt><dd>" + esc(res || "none") +
      "</dd><dt>Elements linked" + (info.whole ? " to the whole activity " + esc(info.whole) : "") + "</dt><dd>" + (a.global_ids.length ? "<details><summary>" + a.global_ids.length + " element(s)</summary>" + a.global_ids.map(function (g) { return "<code>" + esc(g) + "</code>"; }).join(" ") + "</details>" : "none") + "</dd></dl>" +
      (a.riba_impacts.length ? '<details><summary>' + a.riba_impacts.length + ' possible information risks (RIBA Stages 3, 4 and 5)</summary><ul class="plain">' + a.riba_impacts.map(function (q) {
        return "<li>RIBA Stage " + esc(q.riba_stage) + ": " + esc(String(q.requirement_type).replace(/_/g, " ").toLowerCase()) + (q.discipline ? " (" + esc(q.discipline) + ")" : "") + ", element <code>" + esc(q.global_id) + "</code></li>";
      }).join("") + "</ul></details>" : activity ? "" : '<p class="note">No information requirement is linked to this activity.</p>');
  }

  function implications(v) {
    var s = v.result.schedule_impact || {}, c = v.result.cost || {}, q = s.cpsat || {};
    var row = function (n, b, r, d) { return "<tr><td>" + esc(n) + "</td><td>" + esc(b) + "</td><td>" + esc(r) + "</td><td>" + esc(d) + "</td></tr>"; };
    return '<div class="table-wrap"><table class="status"><thead><tr><th>Measure</th><th>Baseline</th><th>Revised</th><th>Difference</th></tr></thead><tbody>' +
      row("Completion (UTC)", utc(q.baseline_completion), utc(q.revised_completion), hours(q.delta_minutes)) +
      row("Programme total of declared activity costs", euro(c.baseline_total_eur), euro(c.revised_total_eur), signed(c.difference_eur, "EUR")) +
      "</tbody></table></div>" + '<p class="fine">' + esc("Cost scope: " + (known(c.scope) ? c.scope : "not available") + ".") + "</p>" + declaredBasis(v);
  }
  // A zero difference can come from what the register leaves out. Its own statements are shown with the figures.
  function declaredBasis(v) {
    if (v.scope === "CONCRETE_ONLY") return '<div class="warning"><p>Dates follow from concrete volumes and declared assumptions, not BEDEC. An unchanged completion can hide longer activities: compare the working time.</p></div>';
    var d = v.declared_basis || {}; // the general statement is shown even without the register's own notes
    return '<p class="fine">Costs follow the declared register. An unchanged total can reflect the scope of the register.</p>' +
      disclosure("Cost and duration assumptions", '<div class="warning"><p>These figures come from declared assumptions, not from the measured volumes or BEDEC. A difference of 0 does not mean the revision has no effect.</p><ul class="plain">' +
      [["Modified elements", d.modified_elements], ["Added and removed elements", d.productivity], ["Costs", d.costs]].filter(function (x) { return x[1]; }).map(function (x) {
        return "<li><strong>" + esc(x[0]) + ":</strong> " + esc(x[1]) + "</li>"; }).join("") + "</ul></div>");
  }

  function quantitiesPanel() {
    var r = boundReply(A.quantitiesLast && A.quantitiesLast());
    var q = r && !r.pending && r.http === 200 ? r.body : null;
    if (!q || !q.totals || q.status === "REFUSED" || q.status === "UNAVAILABLE") {
      var state = resultState(r);
      return panel("construction", "Quantities", state[0], stateDescription(state),
        "No eligible volume take-off is available for this comparison.");
    }
    function row(name, o) {
      return "<tr><th>" + esc(name) + "</th><td>" + (Number.isFinite(o.baseline_count) && Number.isFinite(o.revised_count) ? esc(o.baseline_count + " / " + o.revised_count) : "Unavailable") + "</td><td>" + esc(cubic(o.baseline_m3)) + "</td><td>" + esc(cubic(o.revised_m3)) +
        "</td><td>" + (Number.isFinite(o.delta_m3) ? esc(plus(o.delta_m3, cubic)) : "Unavailable") + "</td><td>" +
        esc(volumeChange(o) || "Unavailable") + "</td></tr>";
    }
    return panel("construction", "Measured quantities with exact volumes", q.status === "AVAILABLE" ? null : "PARTIAL",
      '<div class="table-wrap"><table class="status"><thead><tr><th>Element type</th><th>Elements (baseline / revised)</th><th>Baseline m³</th><th>Revised m³</th><th>Change m³</th><th>Change (%)</th></tr></thead><tbody>' +
      row("All measured elements", q.totals) +
      (q.by_class || []).map(function (c) { return row(c.ifc_class.replace("Ifc", ""), c); }).join("") + "</tbody></table></div>" +
      (q.unresolved && q.unresolved.length ? '<p class="warning">' + q.unresolved.length + " elements have no usable material or volume and are excluded.</p>" : ""),
      "All measured concrete, including elements outside the programme. Reinforcement and formwork are excluded. This is not an approved take-off.");
  }

  // Two result sets with different meaning. They are never mixed on one screen.
  function concreteView() {
    if (!A.concreteLast || A.scheduleBasis() !== "concrete") return null;
    var r = boundReply(A.concreteLast());
    return r && !r.pending && r.http === 200 && r.body && !["REFUSED", "UNAVAILABLE", "FAILED"].includes(r.body.status) &&
      Array.isArray(r.body.activities) ? r.body : null;
  }
  function stagesExist() {
    var r = A.stagesLast && boundReply(A.stagesLast());
    return !!(r && !r.pending && r.http === 200 && r.body && r.body.status === "RESULT" &&
      r.body.project_id === r.project && r.body.assessment_id === r.assessment &&
      r.body.result && r.body.result.display_state === "CURRENT" && r.body.scope === "DECLARED_STAGES");
  }
  // Why the concrete-only set cannot be shown. null = it can, or nothing was ever imported and there is no other set it could be confused with.
  var CONCRETE_REASON = {
    CONCRETE_REGISTER_MISSING: "No structural activities are available for this comparison.",
    CONCRETE_REGISTER_INCOMPLETE: "Part of the structural activity data is missing.",
    CONCRETE_REGISTER_STALE: "The structural activity data no longer agrees with the IFC quantities or its own rates.",
    ASSESSMENT_STALE: "A newer model revision has been uploaded."
  };
  function concreteProblem() {
    if (!A.concreteLast || A.scheduleBasis() !== "concrete") return null;
    var r = boundReply(A.concreteLast());
    if (!r || (r.http === 200 && r.body && Array.isArray(r.body.activities))) return null;
    if (r.pending) return { loading: true, text: "Loading the structural works." };
    var code = (r.body && r.body.reason_code) || (r.http === 0 ? "SERVER_NOT_REACHABLE" : "HTTP_" + r.http);
    if (code === "CONCRETE_REGISTER_MISSING" && !stagesExist()) return null;
    return { code: code, text: CONCRETE_REASON[code] || "The structural activity data could not be read." };
  }
  function concreteUnavailable(p) {
    if (p.loading) return panel("construction", "Time and cost", "PENDING", '<p class="note">' + esc(p.text) + "</p>");
    return panel("construction", "Time and cost", "UNAVAILABLE", '<div class="warning" role="alert"><p>The results of the structural works are unavailable.</p>' + reasonText(p.code, p.text) + "</div>" +
      "<p>" + (stagesExist() ? "No other figures are shown in their place. The whole-building results use a different basis: open them with the button above." : "No other figures are shown in their place.") + "</p>");
  }
  function generationState() {
    return A.generationLast && boundReply(A.generationLast());
  }
  var generationReasons = {
    ENGINE_ENABLED: "Live scheduling must be enabled.",
    ENVIRONMENT: "The scheduling environment is not ready.",
    AUTHORIZATION: "Permission to run scheduling is missing.",
    OWNER_PERMISSION_NOT_ON_FILE: "Programmes for further model pairs need written permission from both engine contributors. One statement is not on file yet.",
    IFC_OWNER_PERMISSION_MISSING: "The owner of these IFC files has not allowed programmes for them. Authorize both files in Model Intelligence.",
    ENGINE_IDENTITY_MISMATCH: "The scheduling files do not match the verified version.",
    FINDINGS_IDENTITY_MISMATCH: "The information rules do not match the verified version.",
    BUILDER_IDENTITY_MISMATCH: "The programme builder does not match the verified version.",
    DECLARED_INPUTS_INVALID: "The declared inputs need checking.",
    SCHEDULING_DISABLED: "Live scheduling is switched off.",
    COMPARISON_NOT_AUTHORIZED: "Programmes for this comparison are not authorized.",
    ENGINE_IDENTITY: "The scheduling files do not match the verified version.",
    FINDINGS_IDENTITY: "The information rules do not match the verified version.",
    BUILDER_IDENTITY: "The programme builder does not match the verified version.",
    DECLARED_INPUTS: "The declared inputs need checking.",
    REQUESTED_BY_INVALID: "Enter a valid requester name.",
    ASSESSMENT_STALE: "Open the comparison for the latest model revisions.",
    SCHEDULE_NOT_PROVEN: "The schedule could not be verified.",
    STATUS_UNAVAILABLE: "Run status is unavailable. Check the connection and reload."
  };
  function estimationMethods() {
    var g = generationState(), a = g && g.body && g.body.assumptions;
    return panel("impacts", "How the estimates work", null,
      '<dl class="kv"><dt>Deterministic estimation</dt><dd>Volume (m³) × hours per m³ ÷ crew size gives working hours. Rates and crews are hypothetical, not BEDEC.</dd>' +
      "<dt>Computational scheduling</dt><dd>CPM identifies the critical path. CP-SAT schedules activities under the declared constraints. Compare finish dates and elapsed time below.</dd>" +
      "<dt>Information rules</dt><dd>Checks flag missing information for review without changing the schedule.</dd>" +
      '<dt>Recovery evaluation</dt><dd><a href="#decision">Compare options</a> against the revised programme.</dd>' +
      "<dt>Machine learning</dt><dd>No machine learning model is used.</dd></dl>" +
      (a ? disclosure("Declared inputs for generation", "<code>" + esc(JSON.stringify(a)) + "</code>") : ""));
  }
  function basisSwitch() {
    if (!currentComparison() && !concreteView() && !stagesExist() && !concreteProblem()) return "";
    var on = A.scheduleBasis(), b = function (k, t) { return '<button type="button" class="btn' + (on === k ? " primary" : "") + '" aria-pressed="' + (on === k) + '" data-action="schedule-basis" data-basis="' + k + '">' + t + "</button>"; };
    return '<section class="basis-bar"><div><strong>Analysis basis</strong><p>' + (on === "concrete" ?
      "Structural elements of the IFC files, with declared production rates and costs." :
      "Declared activities across the whole building, with imported programme dates and costs.") +
      '</p></div><div class="basis-switch" role="group" aria-label="Programme basis">' +
      b("concrete", "Structural works") + b("stages", "Whole building") + "</div></section>";
  }
  function duration(min) {
    if (!Number.isFinite(min)) return "Unavailable";
    var n = Math.abs(min);
    return (min < 0 ? "−" : "") + (n >= 60 ? Math.floor(n / 60) + " h" + (n % 60 ? " " : "") : "") +
      (n % 60 || !n ? (n % 60) + " min" : "");
  }
  function money(v) { return !Number.isFinite(v) ? "–" : "EUR " + Number(v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function cubic(v) { return !Number.isFinite(v) ? "–" : Number(v).toLocaleString("en-GB", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); }
  function plus(n, f) { return (n > 0 ? "+" : n < 0 ? "−" : "") + f(Math.abs(n)); }
  function coverage(c) {
    var r = boundReply(A.quantitiesLast()), q = r && r.http === 200 && !r.pending && r.body;
    if (!q || !q.totals || q.status === "UNAVAILABLE" || q.status === "REFUSED") return "";
    function line(title, base, revised) {
      return "<tr><th>" + title + "</th><td>" + esc(cubic(base)) + "</td><td>" + esc(cubic(revised)) + "</td></tr>";
    }
    var missing = c.not_scheduled || {};
    return '<div class="table-wrap"><table class="status"><thead><tr><th>Volume covered</th><th>Baseline m³</th><th>Revised m³</th></tr></thead><tbody>' +
      line("Total measured in IFC", q.totals.baseline_m3, q.totals.revised_m3) +
      line("Mapped to programme activities", c.totals.baseline.concrete_m3, c.totals.revised.concrete_m3) +
      line("Outside the programme", (missing.baseline || {}).concrete_m3, (missing.revised || {}).concrete_m3) +
      '</tbody></table></div><p class="fine">Only mapped work contributes to working time and cost. Unassigned elements are excluded.</p>';
  }

  function productivity(x) {
    var g = x.governing || {};
    var text = Number.isFinite(g.hours_per_m3) && Number.isFinite(g.count) && g.count > 0 && g.name ?
      "The limiting resource is " + String(g.name).replace(/_/g, " ").toLowerCase() +
      ". Multiply the volume by " + g.hours_per_m3 + " hours per m³, divide by the declared resource count (" + g.count +
      "), then round up to the next 15 minutes." : "No complete resource rate is declared.";
    if (Number.isFinite(x.unit_cost_eur)) text += " Cost uses " + money(x.unit_cost_eur) + " per m³.";
    if (x.pour_parts && x.pour_parts.revised) text += " Revised pour part " + x.pour_parts.revised.join(", ") + ". Findings apply to every linked part.";
    return disclosure("Rates and crew", "<p>" + esc(text) + "</p>" + (x.rate_code ? "<code>" + esc(x.rate_code) + "</code>" : ""));
  }

  function ribaChips(rows) {
    return (Array.isArray(rows) ? rows : []).filter(s => Number.isFinite(s.findings) && s.findings > 0).map(s =>
      '<span class="riba-chip stage-' + esc(s.stage) + '">Stage ' + esc(s.stage) + ": " + esc(s.findings) + "</span>").join(" ");
  }
  function concretePanels(c) {
    if (!c.totals || !c.totals.baseline || !c.totals.revised) return panel("construction", "Time and cost", "UNAVAILABLE", "Activity totals are missing.");
    var t = c.totals, row = function (n, f, k) {
      var a = t.baseline[k], b = t.revised[k], comparable = c.comparable && Number.isFinite(a) && Number.isFinite(b);
      return "<tr><th>" + esc(n) + "</th><td>" + esc(f(a)) + "</td><td>" + esc(f(b)) + "</td><td>" +
        (comparable ? esc(plus(Math.round((b - a) * 1e6) / 1e6, f)) : "Not comparable") + "</td></tr>";
    };
    var cell = function (x, k, f) { return esc(x && Number.isFinite(x[k]) ? f(x[k]) : "–"); };
    var alert = c.comparable ? "" : '<div class="warning" role="alert"><p>The two totals cannot be compared.</p>' + (c.uneven_elements || []).map(function (u) {
      return "<p>" + esc(u.ifc_class.replace("Ifc", "") + " ") + "<code>" + esc(u.global_id) + "</code>" + esc(" (" + cubic(u.concrete_m3) + " m³) is missing from the " + u.missing_from + " programme.") + "</p>"; }).join("") + "</div>";
    return panel("construction", "Working time and cost", null, alert + '<div class="table-wrap"><table class="status"><thead><tr><th>Measure</th><th>Baseline ' + esc(c.baseline_revision_id) + "</th><th>Revised " + esc(c.revised_revision_id) + "</th><th>Difference</th></tr></thead><tbody>" +
      row("Working time, all activities", duration, "minutes") + row("Cost, needed time only", money, "cost_eur") + "</tbody></table></div>" +
      coverage(c) + disclosure("How productivity affects duration", "<p>The slowest declared resource sets the activity duration. More crews can work in parallel. The rate and resource count for each activity appear under Rates and crew.</p>" +
        "<p>Rates are hypothetical assumptions, not BEDEC prices or a construction estimate. They exclude reinforcement, formwork, curing and finishes.</p>"),
      "Working time adds up every activity. It is not the programme length, because activities start and stop with the working day.") +
      disclosure("Activities, rates and crews", panel("construction", "Activities", null, '<div class="table-wrap register-scroll"><table class="status"><thead><tr><th>Activity</th><th>Elements (changed)</th><th>Volume, baseline → revised m³</th><th>Duration</th><th>Cost</th><th>How it is calculated</th><th>Possible information risks by RIBA stage</th></tr></thead><tbody>' +
      c.activities.map(function (x) {
        var risks = ribaChips(x.riba);
        var moved = x.baseline && x.revised ? x.baseline.concrete_m3 !== x.revised.concrete_m3 : true;
        return '<tr class="' + (moved ? "changed-row" : "") + '"><td>' + esc(x.floor + " " + x.category) + "<br><small>" + esc(x.activity_id) + "</small></td><td>" + esc(x.elements ?? "Unavailable") + " (" + esc(x.changed_elements ?? "Unavailable") + ")</td><td>" + cell(x.baseline, "concrete_m3", cubic) + " → " + cell(x.revised, "concrete_m3", cubic) +
          "</td><td>" + cell(x.baseline, "minutes", duration) + " → " + cell(x.revised, "minutes", duration) + "</td><td>" + cell(x.baseline, "cost_eur", money) + " → " + cell(x.revised, "cost_eur", money) +
          "</td><td>" + productivity(x) + "</td><td>" + (risks || "–") + "</td></tr>";
      }).join("") + "</tbody></table></div>" + (c.findings_linked === null ? '<p class="fine">Information risks are not available.</p>' :
        '<p class="fine">' + esc(c.findings_linked + " of " + c.findings_total + " findings are linked through the element they name. They carry no calculated delay.") + "</p>"), "Shaded rows change with the revision."));
  }

  function registerPanel() {
    var r = boundReply(A.activitiesLast && A.activitiesLast());
    var b = r && !r.pending && r.http === 200 && r.body && !["REFUSED", "UNAVAILABLE", "FAILED"].includes(r.body.status) ? r.body : null;
    var bad = r && !r.pending && r.http !== 200 && r.body && r.body.reason_code;
    if (bad && bad !== "ACTIVITY_REGISTER_MISSING") return panel("construction", "Construction activity register", "UNAVAILABLE",
      reasonText(bad, "The saved activity register cannot be used with these revisions."));
    if (!b || !Array.isArray(b.activities)) return panel("construction", "Construction activity register", "INPUT REQUIRED", empty("", "No activity register for this comparison", "Import the register for this project and revision pair."));
    var m3 = function (v) { return v === null ? "–" : Number(v).toLocaleString("en-GB", { minimumFractionDigits: 3, maximumFractionDigits: 3 }); };
    var h = function (v) { return Number.isFinite(v) ? duration(v) : "Not declared"; };
    var costs = schedulingView() && typeof A.activityCosts === "function" ? A.activityCosts() : null;
    return panel("construction", "Construction activity register", "HYPOTHETICAL",
      '<div class="table-wrap"><table class="status"><thead><tr><th>Activity</th><th>Elements (changed)</th><th>Volume, baseline → revised m³</th><th>Declared duration, baseline → revised</th><th>Declared cost, baseline → revised</th><th>Possible information risks by RIBA stage</th></tr></thead><tbody>' +
      b.activities.map(function (a) {
        var risks = ribaChips(a.riba);
        return "<tr><td>" + esc(a.activity_id) + " " + esc(a.name || "") + (a.work_packages && a.work_packages.length ? '<br><small>Split into ' + esc(a.work_packages.map(function (w) { return w.id + " (" + duration(w.declared_minutes) + ")"; }).join(", ")) + ". No record assigns elements to single parts, so elements and risks are shown for the whole activity.</small>" : "") + "</td><td>" + (Number.isFinite(a.elements) ? esc(a.elements) + " (" + esc(a.changed_elements ?? "Unavailable") + ")" : "Unavailable") + "</td><td>" +
          (a.elements ? m3(a.baseline_concrete_m3) + " → " + m3(a.revised_concrete_m3) : "–") + "</td><td>" + h(a.declared_baseline_minutes) + " → " + h(a.declared_revised_minutes) + "</td><td>" +
          esc(activityCost(costs, "baseline", a.activity_id)) + " → " + esc(activityCost(costs, "revised", a.activity_id)) + "</td><td>" + (risks || "–") + "</td></tr>";
      }).join("") + "</tbody></table></div>" + '<p class="fine">' + esc(b.riba_findings_linked + " of " + b.riba_findings + " findings are linked to an activity. They carry no calculated delay. – means no value is recorded.") + "</p>",
      "Activities, durations and element links are declared assumptions, not a construction estimate or BEDEC data.");
  }

  function unmappedRisks(v) {
    var n = ((v.result.information || {}).unmapped_riba_impacts || []).length;
    return n ? '<p class="note">' + n + " further information risk(s) have no confirmed activity and are not drawn on the programme.</p>" : "";
  }

  function noEffect(alts, id) {
    var a = alts.filter(function (x) { return x.strategy_id === id; })[0], t = a && (a.schedule_impact_vs_revised || {}).cpsat, c = a && a.cost_impact_vs_revised;
    return t && c && t.delta_minutes === 0 && c.difference_eur === 0 ? '<p class="warning">This strategy changes neither the completion nor the declared cost of the revised programme.</p>' : "";
  }

  function strategyName(id, label) {
    var name = typeof A.strategyLabel === "function" && A.strategyLabel(id) || label;
    return name && name !== id ? esc(name.replace(/^HYPOTHETICAL[^:]*:\s*(declared hypothetical:\s*)?/i, "").replace(/->/g, "→")) + ' <small class="strategy-id">' + esc(id) + "</small>" : esc(id);
  }

  function selectedOption(v) {
    var result = v.result, sel = result.selection;
    return sel && sel.selected_strategy && ((result.recovery || {}).alternatives || []).find(function (a) {
      return a.strategy_id === sel.selected_strategy;
    });
  }

  function selectionRecord(v) {
    var s = v && v.result.selection, option = v && selectedOption(v);
    if (!s || !s.selected_strategy) return "";
    return '<section class="chosen"><header><strong>' + strategyName(s.selected_strategy, option && option.label) + "</strong> " +
      badge("NOT APPROVED") + '</header><dl class="kv"><dt>Selected by</dt><dd>' + esc(s.selected_by || "Not recorded") +
      ' <small>(name as entered, not verified)</small></dd><dt>Justification</dt><dd>' + esc(s.basis || "Not recorded") +
      "</dd></dl></section>";
  }

  function timeTrade(min) {
    if (!Number.isFinite(min)) return "Time not reported";
    if (!min) return "Same completion";
    return duration(Math.abs(min)) + " " + (min < 0 ? "earlier" : "later");
  }

  // The engine result carries no recovery cost. The cost computed from the booked time is filled in when it has loaded.
  function costText(v, id, difference) {
    if (known(difference) || v.scope !== "CONCRETE_ONLY" || !global.PMIOperations) return esc(costTrade(difference));
    return '<span data-ops-cost="' + esc(id) + '">' + esc(global.PMIOperations.costEffect(id)) + "</span>";
  }
  function costTrade(value) {
    if (!Number.isFinite(value)) return "Cost effect unavailable";
    return value === 0 ? "Same cost" : euro(Math.abs(value)) + (value > 0 ? " more" : " less");
  }

  // The proposed totals belong to the selected, delivered option. Never infer them from the last Gantt row.
  function programmeSummary(v, includeBaseline) {
    var q = (v.result.schedule_impact || {}).cpsat || {}, costs = v.result.cost || {};
    var a = selectedOption(v), prop = v.result.proposed_updated_programme;
    var eligible = a && a.status === "COMPUTED" && known(prop) && prop.strategy_id === a.strategy_id;
    var trade = recoveryTrade(v, eligible ? a : null), t = trade.time, c = trade.cost;
    function row(label, key, date, cost, delta, strategy) {
      return '<tr><th scope="row" class="phase ' + key + '">' + label + "</th><td>" + esc(utc(date)) +
        "</td><td>" + esc(euro(cost)) + "</td><td>" + (strategy && !known(c.difference_eur) ? esc(timeTrade(t.delta_minutes)) + " · " + costText(v, strategy, null) : esc(delta)) + "</td></tr>";
    }
    return '<div class="table-wrap totals"><table class="status"><thead><tr><th>Programme</th><th>Completion (UTC)</th>' +
      '<th>Declared cost</th><th>Change from previous programme</th></tr></thead><tbody>' +
      (includeBaseline ? row("Baseline", "baseline", q.baseline_completion, costs.baseline_total_eur, "Reference") : "") +
      row("Revised", "revised", q.revised_completion, costs.revised_total_eur, includeBaseline ?
        timeTrade(q.delta_minutes) + " · " + costTrade(costs.difference_eur) : "Reference") +
      (eligible ? row("Proposed", "proposed", t.revised_completion, c.revised_total_eur,
        timeTrade(t.delta_minutes) + " · " + costTrade(c.difference_eur), a.strategy_id) :
        '<tr><th class="phase proposed">Proposed</th><td colspan="3">' + (a ? "No matching proposal delivered" : "No strategy selected") + "</td></tr>") +
      "</tbody></table></div>";
  }

  // Recovery alternatives in the order returned. No ranking and no recommended option.
  function optionEvidence(v, id) {
    var options = v.recovery_explanation && v.recovery_explanation.options;
    return Array.isArray(options) && options.find(o => o.strategy_id === id);
  }
  function workName(v, id, side) {
    return concreteLabel(v, id, side) || activityName(v, id) || id || "Activity unavailable";
  }
  function recoveryEffect(effect) {
    return effect === "CREW_CHANGED" ? "Crew changed" : effect === "MOVED" ? "Moved only" : "";
  }
  function recoveryTrade(v, option) {
    var evidence = option && optionEvidence(v, option.strategy_id);
    var impact = option && (option.schedule_impact_vs_revised || {}).cpsat || {};
    return {
      time: {
        revised_completion: known(impact.revised_completion) ? impact.revised_completion : evidence && evidence.completion_after,
        delta_minutes: Number.isFinite(impact.delta_minutes) ? impact.delta_minutes :
          evidence && Number.isFinite(evidence.completion_earlier_minutes) ? -evidence.completion_earlier_minutes : null
      },
      cost: v.scope !== "CONCRETE_ONLY" && option && option.cost_impact_vs_revised || {}
    };
  }
  function recoveryDetail(v, id) {
    if (v.scope !== "CONCRETE_ONLY") return "";
    var o = optionEvidence(v, id);
    if (!o) return '<p class="note">Recovery explanation unavailable.</p>';
    var changes = (o.crew_changes || []).map(c => esc(c.category + " · " + String(c.trade || c.kind).replace(/_/g, " ").toLowerCase()) +
      ": " + esc(c.before ?? "unavailable") + " → " + esc(c.after ?? "unavailable"));
    var register = concreteView();
    var rows = (o.activities || []).filter(a => recoveryEffect(a.effect)).map(a => {
      var record = register && register.activities.find(x => x.activity_id === a.activity_id);
      var crews = (o.crew_changes || []).filter(c => record ? record.category === c.category : o.crew_changes.length === 1);
      var crew = a.effect === "CREW_CHANGED" ? crews.map(c => esc(c.before ?? "Unavailable") + " → " + esc(c.after ?? "Unavailable")).join(", ") || "Unavailable" : "Unchanged";
      return "<tr><th>" + esc(workName(v, a.activity_id)) + "</th><td>" + recoveryEffect(a.effect) + "</td><td>" + crew + "</td><td>" +
        duration(a.minutes_before) + "</td><td>" + duration(a.minutes_after) + "</td></tr>";
    }).join("");
    var waits = (o.day_breaks_removed || []).map(w => {
      if (![w.minutes_left, w.minutes_needed, w.minutes_left_after, w.minutes_needed_after].every(Number.isFinite)) return "";
      return "<p>Before, " + w.minutes_left + " min remained in the day. " + esc(workName(v, w.activity_id)) + " needed " +
        w.minutes_needed + " min and waited until the next working day. With this option it needs " + w.minutes_needed_after +
        " min and fits in the " + w.minutes_left_after + " min available.</p>";
    }).join("");
    var added = (o.day_breaks_added || []).map(w => "<p>New wait until the next working day · " + esc(workName(v, w.activity_id)) + "</p>").join("");
    var peers = (o.same_completion_as || []).filter(other => v.result.recovery.alternatives.some(a => a.strategy_id === other));
    var shared = peers.length && peers.every(other => ((optionEvidence(v, other) || {}).day_breaks_removed || []).some(w =>
      (o.day_breaks_removed || []).some(x => x.activity_id === w.activity_id && x.after === w.after)));
    var checks = Object.entries(o.checks || {}).map(([k, value]) => "<dt>" + esc(k.replace(/_/g, " ")) + "</dt><dd>" +
      esc(value === true ? "Yes" : value === false ? "No" : String(value ?? "Unavailable").replace(/_/g, " ")) + "</dd>").join("");
    return '<p><strong>Crew</strong> · ' + (changes.join("<br>") || "Unavailable") + '</p><dl class="kv"><dt>Working time saved</dt><dd>' +
      duration(o.working_minutes_saved) + "</dd><dt>Completion saved</dt><dd>" + duration(o.completion_earlier_minutes) + "</dd></dl>" +
      (peers.length ? "<p>Finishes at the same time as " + peers.map(k => strategyName(k)).join(", ") +
        (shared ? ". Both remove the same wait until the next working day." : ".") + "</p>" : "") +
      disclosure("Activity changes and schedule checks", waits + added +
        (rows ? '<div class="table-wrap"><table class="status"><thead><tr><th>Activity</th><th>Effect</th><th>Crew</th><th>Before</th><th>After</th></tr></thead><tbody>' +
          rows + "</tbody></table></div>" : "") + '<dl class="kv">' + (checks || "<dt>Checks</dt><dd>Unavailable</dd>") + "</dl>");
  }
  function openEngineering(v) {
    if (v.scope !== "CONCRETE_ONLY") return "";
    var g = generationState(), assumptions = g && g.body && g.body.assumptions;
    var points = assumptions && assumptions.not_assessed;
    return '<p class="note">The programme result contains no recovery cost. A cost effect shown here is computed from booked time with hypothetical rates. Crew changes are hypothetical.</p>' +
      (Array.isArray(points) && points.length ? disclosure("Open engineering points · not assessed",
        "<ul>" + points.map(x => "<li>" + esc(x) + "</li>").join("") + "</ul>") : "");
  }
  function recoveryPanels(v, selectedId) {
    var alts = (v.result.recovery && v.result.recovery.alternatives) || [], sel = v.result.selection || {};
    var canSelect = false;
    var cards = alts.map(function (a) {
      var trade = recoveryTrade(v, a), t = trade.time, c = trade.cost;
      var can = a.status === "COMPUTED" && (!v.selectable || v.selectable.indexOf(a.strategy_id) >= 0);
      if (can) canSelect = true;
      var selected = sel.selected_strategy === a.strategy_id;
      var check = a.feasibility === "FEASIBLE_VALIDATED" ? "Meets the declared constraints" :
        known(a.feasibility) ? String(a.feasibility).replace(/_/g, " ").toLowerCase() : "No feasibility statement";
      return '<article class="option"><label class="choice"><input type="radio" name="strategy_id" value="' + esc(a.strategy_id) +
        '"' + (can ? " required" : " disabled") + (selected && can ? " checked" : "") + "><strong>" + strategyName(a.strategy_id, a.label) +
        '</strong></label><div class="trade"><strong>' + esc(timeTrade(t.delta_minutes)) + "</strong><strong>" +
        costText(v, a.strategy_id, c.difference_eur) + '</strong></div><dl class="kv"><dt>Finish (UTC)</dt><dd>' + esc(utc(t.revised_completion)) +
        "</dd><dt>Declared cost</dt><dd>" + esc(euro(c.revised_total_eur)) + "</dd><dt>Schedule check</dt><dd>" + esc(check) +
        "</dd></dl>" + recoveryDetail(v, a.strategy_id) + (v.scope === "CONCRETE_ONLY" ? showInGraph("RecoveryAlternative:" + a.strategy_id) : "") + (can ? "" : '<p class="note">No selectable programme was delivered.</p>') +
        disclosure("Result details", "<p>" + esc(a.label) + "</p><code>" + esc(a.status) + " · " + esc(a.feasibility) + "</code>") + "</article>";
    }).join("");
    var body = alts.length ? '<form id="recovery-select-form" class="form"><fieldset><legend>Compare with the revised programme</legend>' +
      '<div class="options">' + cards + '</div></fieldset><div class="sign-off">' +
      '<label>Selected by<input name="selected_by" required maxlength="200" aria-describedby="selector-help">' +
      '<small id="selector-help">At least two letters. The name is recorded as entered, not verified.</small></label>' +
      '<label>Reason for this choice<textarea name="basis" required maxlength="1000" rows="2" aria-describedby="basis-help"></textarea>' +
      '<small id="basis-help">Explain the trade-off in at least 10 characters, including words.</small></label>' +
      '<button type="submit" class="btn primary"' + (canSelect ? "" : " disabled") + '>Select strategy</button></div></form>' +
      declaredBasis(v) : empty("UNAVAILABLE", "No recovery alternatives in this result", "");
    var prop = programmesOf(v).find(function (i) { return i.key === "proposed"; });
    return panel("decision", "Recovery alternatives", null, schedulingSource(v) + openEngineering(v) + body,
      "A schedule check covers declared constraints only. Engineering approval is separate. Options are shown without ranking.") +
      panel("programme", "Proposed updated programme", "NOT APPROVED", selectionRecord(v) +
        (prop ? (v.scope === "CONCRETE_ONLY" ? "" : noEffect(alts, sel.selected_strategy)) + programmeSummary(v, true) + programmeCharts(v, ["baseline", "revised", "proposed"], selectedId) + '<div class="activity-detail">' + scheduledActivity(v, selectedId) + "</div>" :
          empty("", sel.selected_strategy ? "No proposed programme was delivered" : "No strategy selected",
            "A selection leaves the baseline and revised programmes unchanged.")));
  }

  function ganttPhaseRisks() {
    var ii = A.iiStoredLast();
    var cmp = A.compareLast();
    var assessment = ii && ii.body && ii.body.assessment;
    if (!cmp || cmp.http !== 201 || !cmp.body || cmp.project !== projectIdentifier() ||
        (cmp.body.current && cmp.body.current.state !== "CURRENT") ||
        !ii || ii.http !== 200 || ii.project !== cmp.project ||
        ii.assessment !== cmp.body.assessment_id || !assessment || !Array.isArray(assessment.riba_impacts)) return "";
    if (!boundReply(ii)) return "";
    var pair = cmp.pair || [];
    var stages = { 3: "Spatial Coordination", 4: "Technical Design", 5: "Manufacturing and Construction" };
    var impacts = assessment.riba_impacts.filter(function (impact) {
      return impact && Object.hasOwn(stages, impact.riba_stage);
    });
    if (!impacts.length) return "";
    var requirements = Array.isArray(assessment.potential_requirements) ? assessment.potential_requirements : [];
    return '<div class="gantt-wrap"><p class="note">Potential information risks for ' +
      esc(pair.join(" → ")) + '. These annotations carry no calculated delay.</p>' +
      '<ul class="riba-list">' + Object.keys(stages).map(function (stage) {
        var rows = impacts.filter(function (impact) { return String(impact.riba_stage) === stage; });
        if (!rows.length) return "";
        return '<li class="riba risk-red"><details><summary>RIBA Stage ' + esc(stage) + ' — ' + esc(stages[stage]) +
          ' · ' + rows.length + ' potential information impacts</summary><ul>' + rows.map(function (impact) {
            var requirement = requirements.find(function (item) { return item && item.requirement_id === impact.requirement_id; });
            return '<li>' + esc(impact.requirement_id || "") + ' · ' +
              esc((requirement && requirement.description) || impact.requirement_type || "") +
              (requirement && requirement.global_id ? ' · IFC element ' + esc(requirement.global_id) : '') +
              (impact.activity_id ? ' · II activity reference ' + esc(impact.activity_id) : ' · Activity mapping unresolved') +
              (impact.rationale ? '<br>' + esc(impact.rationale) : '') + '</li>';
          }).join("") + '</ul></details></li>';
      }).join("") + '</ul></div>';
  }

  function manualRequirements() {
    var reqRows = A.requirementItems().map(function (q) {
      return '<tr class="' + (q.stale ? "stale" : "") + '"><td>' + esc(q.id) + "</td><td>" + esc(q.element) + "</td><td>" +
        esc(q.description) + "</td><td>" + esc(q.discipline) + "</td><td>" + badge(q.status) +
        (q.stale ? "<br><small>Withheld: recorded against a previous model pair</small>" : "") + "</td></tr>";
    }).join("");
    var reqBody = '<table class="status"><thead><tr><th>ID</th><th>Affected element (GlobalId)</th><th>Requirement</th><th>Discipline</th><th>Status</th></tr></thead><tbody>' +
      (reqRows || '<tr><td colspan="5">No construction requirements recorded for this project.</td></tr>') + "</tbody></table>" +
      '<form id="requirement-form" class="form"><label>Affected element (IFC GlobalId)<input name="element" required></label>' +
      '<label>Requirement<textarea name="description" required></textarea></label>' +
      '<label>Engineering discipline<input name="discipline"></label>' +
      '<label>Responsible stakeholder<input name="responsible"></label>' +
      '<label>Reason it matters<textarea name="reason"></textarea></label>' +
      '<button type="submit" class="btn">Record requirement</button></form>' +
      '<p class="note">Requirements are not automatically generated. Each is stamped with the current model pair and is withheld if the pair changes.</p>';
    return panel("requirements", "Manual engineering requirements", null,
      '<p>These are entries from the project team. Automated findings are shown separately in <a href="#predictive">Predictive Intelligence</a>.</p>' +
      disclosure("Review or record a requirement", reqBody));
  }
  // Technical records of the new page layouts (pages.js).
  function constructionRecords() {
    var c = workspaceEvidence().concrete;
    return (c ? concretePanels(c) : "") + quantitiesPanel() + estimationMethods() + manualRequirements() + (A.state.role === "client" ? clientRequirements() : "");
  }
  function construction(selectedId) {
    var s = A.schedule(), seq = A.seqSchedule(global.PMISeqEnvelope || null, global.PMIDisplayAudience || null);
    // S5: illustrative rows are never shown as computed results. The caption is visible text, not colour alone.
    var illustrativeCaption = s.status === "HYPOTHETICAL" ? '<p class="warning" role="note">HYPOTHETICAL, NOT APPROVED. Illustrative schedule: these bars are not a computed programme result (not CPM or CP-SAT output).</p>' : "";
    var body = s.status === "INPUT REQUIRED" ? empty(s.status, "No schedule to display", s.source) :
      illustrativeCaption + '<div class="gantt-wrap">' + gantt(s.data, selectedId) + '</div><div class="activity-detail">' +
      activityDetail(s.data, selectedId) + "</div>";
    var seqBody = seq.status === "HYPOTHETICAL" ?
      '<p class="warning" role="note">' + esc(MODE2_WARNING) + "</p>" + dims(seq) :
      empty(seq.status, "No computed hypothetical scheduling result", seq.source);
    var ev = workspaceEvidence(), v = ev.schedule, conc = ev.concrete;
    // The local fallback has no saved comparison result. Never use it to replace a refused server programme.
    if (!currentComparison() && !A.compareLast()?.body?.result) {
      v = schedulingView();
      conc = concreteView();
    }
    var reply = boundReply(A.schedulingLast && A.schedulingLast());
    var why = !v && reply && reply.body && (reply.body.reason_code || reply.body.reason);
    var programme = v ? panel("construction", "Programme (native Gantt)", "NOT APPROVED",
      schedulingSource(v) + programmeSummary(v, true) + programmeCharts(v, ["baseline", "revised", "proposed"], selectedId) +
      '<div class="activity-detail">' + scheduledActivity(v, selectedId) + "</div>" + splitRisks(v) + unmappedRisks(v) +
      disclosure("Planning assumptions", declaredBasis(v))) :
      panel("construction", "Programme (native Gantt)", s.status,
      body + (why ? reasonText(why) : "") + ganttPhaseRisks(), s.status === "HYPOTHETICAL" ? s.data.label : "Shown only from an admitted schedule.");
    if (!v && !conc && (currentComparison() || A.activeProject().source === "backend")) {
      programme = panel("construction", "Programme (native Gantt)", ev.programme[0], stateDescription(ev.programme));
    }
    var waiting = reply && reply.http === 200 && why === "CONCRETE_DATES_NOT_COMPUTED";
    if (conc && !v) programme = panel("construction", "Programme (native Gantt)", waiting ? "INPUT REQUIRED" : "UNAVAILABLE", waiting ?
      empty("", "Programme dates are not computed yet", "The activities below have durations and costs. Create the programme in Model Intelligence to obtain scheduled dates.") :
      stateDescription(ev.programme));
    if (conc && !v && reply && reply.pending) programme = panel("construction", "Programme (native Gantt)", "PENDING", "Loading saved results");
    var off = concreteProblem();
    var activities = conc ? concretePanels(conc) : A.scheduleBasis() === "stages" ? disclosure("Activity register and declared costs", registerPanel()) : "";
    return basisSwitch() + (off ? concreteUnavailable(off) : programme + activities) + quantitiesPanel() +
      manualRequirements() +
      disclosure("Schedule qualification and technical evidence", panel("construction", "Scheduling result (contract R02)", seq.status, seqBody,
        "Display requires a qualification record and evidence-owner clearance for this result.")) +
      (A.state.role === "client" ? clientRequirements() : "");
  }

  // Client view: simplified requirements from the same project records. No separate client data model.
  function clientRequirements() {
    var items = A.requirementItems();
    var cards = items.length ? items.map(function (q) {
      var decision = q.stale ? "Confirm whether this requirement still applies to the current model pair." :
        "Confirm the requirement or raise a concern.";
      return '<li class="req-card"><h3>' + esc(q.description || q.id) + "</h3>" +
        '<p><span class="muted">Why it matters:</span> ' + esc(q.reason || "Not recorded") + "</p>" +
        '<p><span class="muted">Responsible:</span> ' + esc(q.responsible || q.discipline || "Not recorded") + "</p>" +
        '<p><span class="muted">Status:</span> ' + badge(q.status) + "</p>" +
        '<p><span class="muted">Time, cost or environmental consequence:</span> ' + badge("NOT ASSESSED") + "</p>" +
        '<p><span class="muted">Decision or response required:</span> ' + esc(decision) + "</p></li>";
    }).join("") : '<li>' + badge("INPUT REQUIRED") + " No requirements recorded for this project yet.</li>";
    return panel("client-requirements", "Requirements", null, '<ul class="req-cards">' + cards + "</ul>",
      "Summarised from the same project records as the other perspectives. Consequences are shown only where assessed.");
  }

  /* ---------- Predictive Intelligence ---------- */
  // One branch at a time. Trace membership and edge evidence come directly from the saved graph.
  function R_network() { return global.PMIRender && global.PMIRender.graphNetwork; }
  // From another page to the same record in the graph.
  function showInGraph(id) { return currentComparison() ? '<button type="button" class="link-btn" data-graph-show="' + esc(id) + '">Show in graph</button>' : ""; }
  function changeGraph(focus, branch, key, result) {
    var reply = boundReply(A.comparisonGraph && A.comparisonGraph());
    var graph = reply && reply.body, basis = graph && graph.basis;
    var v = result === undefined ? workspaceEvidence().schedule : result;
    var limits = '<p class="note">Delay, cost and probability are not assessed. Embodied carbon: NOT ASSESSED</p>';
    function unavailable(message) {
      return limits + '<p role="status">' + esc(message) + "</p>";
    }
    if (A.scheduleBasis() !== "concrete") return unavailable("Open the structural works to inspect the connections of that programme.");
    if (reply && reply.pending) return unavailable("Loading connections…");
    if (reply && reply.http === 409) return unavailable(graph && graph.reason_code === "GRAPH_SOURCE_CHANGED" ?
      "The programme changed. Reload the comparison to see its current connections." : "Open the active comparison to see its connections.");
    if (graph && graph.reason_code === "CONCRETE_DATES_NOT_COMPUTED") return unavailable("Create the programme in Model Intelligence to see activity connections.");
    if (!reply || reply.http !== 200 || !graph || graph.status !== "ok" || !graph.label || !graph.graph_key ||
        !Array.isArray(graph.traces) || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) return unavailable("Connections are unavailable for this comparison.");
    // A new model without a programme: changes, requirements and RIBA stages only.
    var findingsOnly = !!basis && basis.scope === "FINDINGS_ONLY";
    if (findingsOnly && (v || basis.assessment_id !== reply.assessment || basis.project_id !== reply.project)) return unavailable("The programme changed. Reload the comparison to see its current connections.");
    if (!findingsOnly && (!v || !basis || !v.response_sha256 || basis.project_id !== v.project_id || basis.assessment_id !== v.assessment_id ||
        basis.response_sha256 !== v.response_sha256 || basis.scope !== v.scope ||
        (basis.selected_strategy || null) !== ((v.result.selection || {}).selected_strategy || null)))
      return unavailable("No matching graph for the programme shown. Reload the active comparison.");
    var nodes = new Map(graph.nodes.map(n => [n.node_id, n]));
    function name(id) {
      var n = nodes.get(id);
      if (!n) return id || "Unavailable";
      var label = n.label || n.source_record_id || id;
      return n.source_record_id && n.source_record_id !== label ? label + " · " + n.source_record_id : label;
    }
    function members(trace, field) { return trace && Array.isArray(trace[field]) ? trace[field] : []; }
    var groups = [
      ["Changed element", graph.traces.map(t => t.element).filter(Boolean)],
      ["Activity", graph.nodes.filter(n => n.node_type === "Activity").map(n => n.node_id)],
      ["Recovery option", graph.nodes.filter(n => n.node_type === "RecoveryAlternative").map(n => n.node_id)]
    ];
    var heading = '<p class="graph-label">' + esc(graph.label) + "</p>" + limits +
      (findingsOnly ? '<p class="note">No programme exists for this comparison, so activities and recovery options are not linked yet.</p>' : "") +
      (R_network() ? R_network()(graph) : "") + "<h3>Trace one record</h3>";
    if (key !== graph.graph_key || !groups.some(g => g[1].includes(focus))) {
      focus = groups.flatMap(g => g[1])[0];
      branch = null;
    }
    if (!focus) return heading + "<p>No link recorded</p>";
    function option(id, selected) {
      return '<option value="' + esc(id) + '"' + (id === selected ? " selected" : "") + ">" + esc(name(id)) + "</option>";
    }
    var matches = graph.traces.filter(t => t.element === focus || members(t, "activities").includes(focus) || members(t, "alternatives").includes(focus));
    var trace = matches.find(t => t.element === branch) || matches[0];
    var picker = '<div class="graph-tools"><label>Trace from<select id="graph-focus" data-key="' + esc(graph.graph_key) + '">' +
      groups.map(([title, ids]) => ids.length ? '<optgroup label="' + title + '">' + ids.map(id => option(id, focus)).join("") + "</optgroup>" : "").join("") +
      "</select></label>" + (matches.length > 1 ? '<label>Linked element<select id="graph-branch">' +
        matches.map(t => option(t.element, trace.element)).join("") + "</select></label>" : "") + "</div>";
    var activities = members(trace, "activities").slice(), options = members(trace, "alternatives").slice();
    var requirements = members(trace, "requirements"), stages = members(trace, "stages");
    if (!trace) {
      if (groups[1][1].includes(focus)) activities.push(focus);
      if (groups[2][1].includes(focus)) options.push(focus);
      graph.edges.forEach(e => {
        if (e.edge_type !== "CHANGES_ACTIVITY" && e.edge_type !== "MOVES_START") return;
        if (e.source === focus && !activities.includes(e.target)) activities.push(e.target);
        if (e.target === focus && !options.includes(e.source)) options.push(e.source);
      });
    }
    var ids = new Set([trace && trace.change, trace && trace.element, ...requirements, ...stages, ...activities, ...options].filter(Boolean));
    var edges = graph.edges.filter(e => (ids.has(e.source) && ids.has(e.target)) ||
      (e.edge_type === "PRECEDES" && (e.source === focus || e.target === focus)));
    var verbs = { POTENTIALLY_REQUIRES: "may require", RELATES_TO_STAGE: "relates to RIBA stage",
      AFFECTS_ACTIVITY: "affects", BUILT_IN: "built in", PRECEDES: "precedes",
      CHANGES_ACTIVITY: "changes work on", MOVES_START: "moves the start of" };
    function evidence(e) {
      var a = e.attributes || {}, p = e.provenance, detail = "";
      if (e.edge_type === "MOVES_START") {
        detail = " · " + utc(a.start_before) + " → " + utc(a.start_after) + " UTC";
        if (Number.isFinite(a.earlier_elapsed_minutes)) detail += " · " + duration(Math.abs(a.earlier_elapsed_minutes)) +
          (a.earlier_elapsed_minutes < 0 ? " later" : a.earlier_elapsed_minutes > 0 ? " earlier" : " difference") + " (elapsed calendar time)";
      }
      if (e.edge_type === "CHANGES_ACTIVITY" && (known(a.duration_minutes_before) || known(a.duration_minutes_after)))
        detail = " · Working duration " + duration(a.duration_minutes_before) + " → " + duration(a.duration_minutes_after);
      var source = p && (p.source || (typeof p === "string" ? p : JSON.stringify(p)));
      return "<li>" + esc(name(e.source)) + " " + esc(verbs[e.edge_type] || e.edge_type) + " " + esc(name(e.target)) +
        esc(detail) + '<br><small>Source · ' + esc(e.layer || "Unavailable") + " · " + esc(source || "No further provenance recorded") + "</small></li>";
    }
    // The selected option's own start, so the graph agrees with the other pages.
    function proposedStart(id) {
      var move = graph.edges.find(e => e.edge_type === "MOVES_START" && e.target === id && ((nodes.get(e.source) || {}).attributes || {}).selected === true);
      return move ? " · Proposed start (UTC) " + utc((move.attributes || {}).start_after) : "";
    }
    function node(id) {
      var n = nodes.get(id), a = n && n.attributes || {};
      var text = name(id);
      if (activities.includes(id)) text += " · Revised start (UTC) " + utc(a.start) + proposedStart(id) + (a.critical === true ? " · Critical path" : " · Float " + duration(a.float_minutes));
      if (options.includes(id) && a.selected === true) text += " · Selected";
      return '<li' + (id === focus ? ' class="graph-selected"' : "") + ">" + esc(text) + "</li>";
    }
    var types = new Map();
    requirements.forEach(id => {
      var n = nodes.get(id), a = n && n.attributes || {};
      var type = a.requirement_type || (n && n.label) || "Type unavailable";
      if (!types.has(type)) types.set(type, []);
      types.get(type).push(id);
    });
    function step(title, items) {
      return "<li><strong>" + title + "</strong><ul>" + (items.join("") || "<li>No link recorded</li>") + "</ul></li>";
    }
    return heading + picker + '<div aria-live="polite"><ol class="graph-steps">' +
      step("Change", trace && trace.change ? ["<li>" + esc(trace.classification || name(trace.change)) + "</li>"] : []) +
      step("Element", trace && trace.element ? [node(trace.element)] : []) +
      step("Requirements by type", Array.from(types, ([type, group]) => "<li>" + esc(type) +
        (group.length > 1 || name(group[0]) !== type ? " · " + esc(group.map(name).join(", ")) : "") + "</li>")) +
      step("RIBA stage", stages.map(node)) + step("Activities", activities.map(node)) + step("Recovery options", options.map(node)) +
      '</ol><h3>Connections and sources</h3><ul class="graph-links" tabindex="0">' +
      (edges.map(evidence).join("") || "<li>No link recorded</li>") + "</ul></div>";
  }

  function predictive() {
    var p = A.activeProject(), history = A.ifcHistoryLast();
    var e = workspaceEvidence(), v = e.schedule;
    var stageName = { 3: "Spatial Coordination", 4: "Technical Design", 5: "Manufacturing and Construction" };
    var rows = [3, 4, 5].map(function (stage) {
      var n = e.findings && e.findings.filter(function (x) { return x && String(x.riba_stage) === String(stage); }).length;
      var share = e.findings && percentage(n, e.findings.length);
      return '<li><span>RIBA Stage ' + stage + '</span><strong>' + stageName[stage] + "</strong>" +
        (e.findings ? '<div class="stage-count">' + n + " saved findings</div>" +
          (share ? '<meter min="0" max="' + e.findings.length + '" value="' + n + '" aria-label="Share of saved findings"></meter>' +
            '<span>' + share + " of saved findings</span>" : "") : resultText(e.risks)) + "</li>";
    }).join("");
    var h = history && history.project === projectIdentifier() ? history : null;
    var revs = h && !h.pending && h.http === 200 && h.body && h.body.history && h.body.history.revisions;
    var note = "";
    if (Array.isArray(revs)) {
      if (!revs.some(function (r) { return r.role === "baseline"; })) note = badge("INPUT REQUIRED") + " No baseline model uploaded.";
    } else note = "Revision history " + resultText(resultState(h));

    var impact = v ? implications(v) : resultText(e.programme);
    if (A.scheduleBasis() === "concrete") {
      impact = (e.concrete && e.concrete.totals ? concreteMeasures(e.concrete) : resultText(e.register)) +
        (v ? implications(v) : '<div class="date-note">Programme dates · ' + resultText(e.programme) + "</div>");
    }
    var change = volumeChange(e.quantities), delta = e.quantities && e.quantities.delta_m3;
    var measures = '<div>Structural volume · ' + resultText(e.volumes) + "</div>" +
      (Number.isFinite(delta) ? '<strong class="difference">' + esc(plus(delta, cubic)) + " m³</strong> " : "") +
      (change ? '<strong class="difference">' + esc(change) + " vs baseline</strong>" : "") +
      (note ? '<div class="note">' + note + "</div>" : "") +
      '<p>Embodied carbon ' + badge("NOT ASSESSED") + '</p><p class="fine">Material-level breakdown: NOT ASSESSED</p>';
    if (p.source !== "backend" && !history && !A.compareLast()) measures = costCarbonPanel();
    return basisSwitch() + estimationMethods() + consequences(v) + panel("riba", "Possible information risks (rules, not predictions)", e.risks[0],
      '<ul class="stage-list">' + rows + "</ul>" +
      '<p class="note">Shares show the distribution of saved findings. They do not measure probability or severity. A finding does not add time or cost.</p>' +
      '<a href="#model">Inspect model evidence →</a> · <a href="#raci">Responsibilities (RACI) →</a>' + (v && v.finding_consequences ? "" : findingRegister(e)),
      (e.findings ? e.findings.length + " saved findings. " : "") + "Rule-based checks flag possible information gaps. No machine-learning predictions are available.") +
      panel("riba", "Change, requirement and activity graph", null,
        '<div id="change-graph" tabindex="-1">' + changeGraph(null, null, null, v) + "</div>") +
      '<div class="impact-grid">' + panel("impacts", "Time and cost · " + e.basis, v || e.concrete ? "HYPOTHETICAL" : e.programme[0],
        (v ? schedulingSource(v) : "") + impact) +
      panel("impacts", "Quantities and embodied carbon", null, measures +
        '<p class="note">Volume alone cannot establish emissions. A carbon assessment needs verified emission factors and a lifecycle boundary. No such assessment is included in these results.</p>') + "</div>";
  }

  function concreteMeasures(c) {
    var t = c.totals;
    function line(title, key, format) {
      return "<tr><th>" + title + "</th>" + ["baseline", "revised"].map(function (side) {
        var value = t[side] && t[side][key];
        return "<td>" + (Number.isFinite(value) ? esc(format(value)) : "Unavailable") + "</td>";
      }).join("") + "</tr>";
    }
    return '<div class="table-wrap"><table class="status"><thead><tr><th>Measure</th><th>Baseline</th><th>Revised</th></tr></thead><tbody>' +
      line("Working time", "minutes", duration) + line("Cost, needed time only", "cost_eur", money) + "</tbody></table></div>" +
      (c.comparable === false ? '<p class="warning">The two totals cannot be compared.</p>' : "") +
      '<p class="fine">Declared rates apply to the mapped elements only. Working time is the sum of activity durations, not elapsed programme time.</p>';
  }

  // Browser-only fallback for local projects without a stored comparison or server history.
  function costCarbonPanel() {
    var p = A.activeProject();
    var hasBase = !!(p && p.files.some(function (f) { return f.role === "baseline"; }));
    var revs = A.revisionFiles();
    var baseQty = hasBase
      ? [badge("NOT ASSESSED"), "Baseline model identity recorded; no quantity take-off has been run."]
      : [badge("INPUT REQUIRED"), "No baseline model uploaded."];
    var revQty = revs.length
      ? [badge("NOT ASSESSED"), revs.length + " revision(s) recorded; no quantity comparison has been run."]
      : [badge("INPUT REQUIRED"), "No revised model uploaded."];
    var rows = [
      ["Quantities", baseQty[0], baseQty[1], revQty[0], revQty[1]],
      ["Cost (EUR)", badge("NOT ASSESSED"), "No cost calculation connected.", badge("NOT ASSESSED"), "No cost calculation connected."],
      ["Embodied carbon", badge("NOT ASSESSED"), "No carbon calculation connected.", badge("NOT ASSESSED"), "No carbon calculation connected."],
      ["Cost delta and carbon delta", badge("NOT ASSESSED"), "Requires both baseline and revised results.", badge("NOT ASSESSED"), "Requires both baseline and revised results."]
    ];
    var body = rows.map(function (r) {
      return "<tr><td>" + esc(r[0]) + "</td><td>" + r[1] + "</td><td>" + esc(r[2]) + "</td><td>" + r[3] + "</td><td>" + esc(r[4]) + "</td></tr>";
    }).join("");
    return '<h3>Baseline and revised quantities, cost and embodied carbon</h3><div class="table-wrap"><table><thead><tr><th>Measure</th><th>Baseline</th><th>Baseline note</th><th>Revised</th><th>Revised note</th></tr></thead><tbody>' +
      body + "</tbody></table></div>" +
      '<p class="fine">Material-level breakdown: NOT ASSESSED (no take-off). Calculation provenance: none, because no calculation has run.</p>';
  }

  /* ---------- Decision Intelligence ---------- */
  function decision(selectedId) {
    var off = concreteProblem();
    if (off) return basisSwitch() + concreteUnavailable(off);
    var e = workspaceEvidence(), v = e.schedule;
    if (v) return basisSwitch() + recoveryPanels(v, selectedId) + consequences(v);
    if (A.activeProject().source === "backend" || A.compareLast()) {
      var hint = e.concrete && stagesExist() ?
        '<p class="note">Computed recovery options exist for the whole-building basis. Select Whole building above to view them.</p>' : "";
      return basisSwitch() + panel("decision", "Recovery alternatives", e.programme[0],
        stateDescription(e.programme) + hint);
    }
    var s = A.strategies();
    var cards = s.data.map(function (x) {
      return '<div class="metric"><h3>' + esc(x.name) + '</h3><p class="note">Primary objective: ' + esc(x.primary) + "</p>" +
        '<p class="metric-line">Time: ' + badge(x.time) + '</p><p class="metric-line">Cost: ' + badge(x.cost) +
        '</p><p class="metric-line">Carbon: ' + badge(x.carbon) + "</p></div>";
    }).join("");
    var d = A.decisions();
    var decList = d.data && d.data.length ? '<ul class="plain">' + d.data.map(function (x) {
      return "<li>" + esc(x.selectedStrategyId) + " - " + esc(x.rationale) + " " + badge("NOT APPROVED") +
        '<br><small>engineering_approval NOT_GRANTED; approval_status PENDING</small></li>';
    }).join("") + "</ul>" : empty(d.status, "No strategy preference recorded", d.source);
    var form = '<form id="decision-form" class="form"><label>Strategy<select name="selectedStrategyId">' +
      s.data.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.name) + "</option>"; }).join("") +
      '</select></label><label>Rationale<textarea name="rationale" required></textarea></label>' +
      '<label>Reviewer<input name="reviewer"></label><button type="submit" class="btn">Record preference</button></form>';
    return panel("decision", "Recovery strategy comparison", s.status, '<div class="grid3">' + cards + "</div>",
      "Conceptual strategy candidates. Feasibility and comparative performance have not been established. Each strategy must disclose all three objectives.") +
      panel("decision", "Stakeholder decision", d.status, decList + form,
        "A preferred strategy is not an authorized programme revision.") +
      panel("programme", "Proposed programme and additional requirements", "NOT APPROVED", proposalSection(),
        "The approved programme changes only after applicable authorization. Current approved programme unchanged.");
  }

  function proposalSection() {
    var items = A.proposalItems();
    var rows = items.length ? items.map(function (p) {
      return '<tr class="' + (p.stale ? "stale" : "") + '"><td>' + esc(p.id) + "</td><td>" + esc(p.name) + "</td><td>" + esc(p.additionalRequirements || "-") +
        "</td><td>" + badge(p.status) + (p.stale ? "<br><small>Withheld: recorded against a previous model pair</small>" : "") + "</td></tr>";
    }).join("") : '<tr><td colspan="4">' + badge("INPUT REQUIRED") + " No proposed programme revision recorded.</td></tr>";
    return '<table class="status"><thead><tr><th>ID</th><th>Proposal</th><th>Additional requirements</th><th>Status</th></tr></thead><tbody>' +
      rows + "</tbody></table>" +
      '<form id="proposal-form" class="form"><label>Proposal name<input name="name" required></label>' +
      '<label>Additional engineering requirements<textarea name="additionalRequirements"></textarea></label>' +
      '<button type="submit" class="btn">Record proposal</button></form>' +
      '<dl class="kv small"><dt>Forecast cost</dt><dd>' + badge("NOT ASSESSED") + "</dd><dt>Forecast carbon</dt><dd>" + badge("NOT ASSESSED") +
      "</dd><dt>Revised dates</dt><dd>" + badge("NOT ASSESSED") + "</dd></dl>";
  }

  /* ---------- Programme editor (Workspace 06, R05 section 13) ---------- */
  // Backend baseline PG-BASE (read-only snapshot, no start times). Shown instead of the local editor once loaded.
  function backendLoadCard() {
    return panel("pm", "Backend baseline PG-BASE", "HYPOTHETICAL",
      '<p>The registered demonstration baseline PG-BASE is HYPOTHETICAL, NOT APPROVED. Loading it shows its activities and dependencies. It does not change the illustrative copy below, and it carries no start times, which are NOT ASSESSED.</p>' +
      '<div class="actions"><button type="button" class="btn" data-action="load-backend-baseline">Load PG-BASE from the backend</button></div>',
      "Read-only. Loading is refused if the backend does not return an available, verified baseline. Nothing is substituted.");
  }

  // Controlled test records are identified by the server's provenance origin, never by a hard-coded revision ID.
  function isControlledTest(r) {
    return !!(r.provenance && r.provenance.origin === "CONTROLLED_TEST_RECORD");
  }

  // Summarises one edit for display. Duration edits name the activity and the duration; a missing field is shown as "unreported", never blank.
  function editText(e) {
    if (e.op === "set_duration") {
      var act = e.activity_id || e.activity || e.id || e.activity_ref || "unreported activity";
      var dur = e.duration_minutes != null ? e.duration_minutes : (e.duration != null ? e.duration : "unreported");
      return "set_duration " + act + " to " + dur + " min";
    }
    if (e.op === "set_dependency") {
      return "set_dependency " + (e.action || "") + " " + (e.predecessor_id || "") + " to " + (e.successor_id || "") +
        " (" + (e.relation || "FS") + ", " + (e.lag_minutes == null ? 0 : e.lag_minutes) + " min)";
    }
    return (e.op || "unreported operation") + " " + (e.action || "") + " (fields not recognised)";
  }

  // Separate records: the fixed baseline, saved draft revisions from the server, and this browser's history.
  // A browser entry whose draft digest is already a server record is not repeated.
  function recordsSections(bb) {
    var sv = A.serverRevisions();
    var ok = sv && sv.http >= 200 && sv.http < 300 && sv.body && sv.body.status === "available" && Array.isArray(sv.body.revisions);
    // Server lists are used only when they are arrays. A non-array reply shows the empty state, never a script error.
    var serverList = ok && sv.body && Array.isArray(sv.body.revisions) ? sv.body.revisions : [];
    var serverDigests = {};
    serverList.forEach(function (r) { serverDigests[r.programme_sha256] = true; });
    var serverBody;
    if (!sv) serverBody = '<tr><td colspan="6">Saved drafts not retrieved yet. Use Refresh saved drafts.</td></tr>';
    else if (!ok && (!sv.http || !sv.body)) serverBody = '<tr><td colspan="6">Saved-draft retrieval not reachable. Nothing is substituted.</td></tr>';
    else if (!ok) serverBody = '<tr><td colspan="6">Server reports the baseline unavailable (' + esc(sv.body && sv.body.status) + '). No saved drafts are listed.</td></tr>';
    else if (!serverList.length) serverBody = '<tr><td colspan="6">No saved draft programme revisions on the server for this baseline and project.</td></tr>';
    else serverBody = serverList.map(function (r) {
      var staleIds = Array.isArray(r.stale_result_ids) ? r.stale_result_ids : null;
      var stale = r.stale_result_ids == null ? "no results index" : (staleIds && staleIds.length ? staleIds.join(", ") : "none listed");
      // S6 (unconditional): every draft or proposed revision carries this label, whatever the backend state. No values are shown.
      var comp = "Computed draft: not qualified, not approved. Values withheld (mode 4).";
      return "<tr><td>" + esc(r.revision_id) + "</td><td>" + esc((Array.isArray(r.edits) ? r.edits : []).map(editText).join("; ")) + "</td><td>" + esc(r.programme_sha256) +
        "</td><td>" + esc(r.status) + (r.refusal_code ? " " + esc(r.refusal_code) : "") + "</td><td>" + comp + "</td><td>" + esc(stale) +
        '<br><span class="pill">SAVED DRAFT, NOT PROMOTED</span> <span class="pill">NOT APPROVED</span>' +
        (isControlledTest(r) ? ' <span class="pill">CONTROLLED TEST RECORD, NOT A STAKEHOLDER PROPOSAL</span>' : "") + "</td></tr>";
    }).join("");
    var localRows = (Array.isArray(bb.edits) ? bb.edits : []).filter(function (x) { return !(x.programme_sha256 && serverDigests[x.programme_sha256]); })
      .map(function (x) {
        return "<tr><td>" + esc(editText(x.edit)) + "</td><td>" + esc(x.status || "no status") + "</td><td>" + esc(x.refusal_code || "") +
          "</td><td>" + esc(x.detail || "") + "</td><td>" + esc(x.programme_sha256 || "none reported") + "</td></tr>";
      }).join("");
    return '<h3>Original baseline (fixed)</h3><div class="table-wrap"><table><thead><tr><th>Programme</th><th>Base digest</th><th>Status</th></tr></thead><tbody>' +
      "<tr><td>" + esc(bb.programme_id) + "</td><td>" + esc(bb.base_programme_sha256) + "</td><td>Fixed. No edit changes it.</td></tr></tbody></table></div>" +
      '<h3>Saved draft programme revisions (server)</h3><div class="table-wrap"><table><thead><tr><th>Revision</th><th>Edit</th><th>Draft digest</th><th>Status</th><th>Computation</th><th>Stale results</th></tr></thead><tbody>' +
      serverBody + "</tbody></table></div>" +
      '<p class="fine">Consequences: NOT ASSESSED for every draft (computation unavailable). Approved programme status: NOT APPROVED.</p>' +
      '<h3>Browser interaction history (this browser only, not a substitute for server records)</h3>' +
      (localRows ? '<div class="table-wrap"><table><thead><tr><th>Edit</th><th>Status</th><th>Refusal code</th><th>Detail</th><th>Draft digest</th></tr></thead><tbody>' + localRows + "</tbody></table></div>"
        : '<p class="fine">No browser-only entries. Entries already on the server are not repeated here.</p>') +
      '<div class="actions"><button type="button" class="btn" data-action="refresh-revisions">Refresh saved drafts</button></div>';
  }

  // Shows a value from the baseline record exactly as received. Nothing is derived. Absent values are stated as absent.
  function reportedBlock(title, v) {
    var inner;
    if (v == null) inner = "<p class=\"fine\">Not reported by the backend.</p>";
    else if (typeof v !== "object") inner = "<p>" + esc(String(v)) + "</p>";
    else if (Array.isArray(v)) inner = v.length ? "<ul>" + v.map(function (x) { return "<li>" + esc(typeof x === "object" ? JSON.stringify(x) : String(x)) + "</li>"; }).join("") + "</ul>"
      : "<p class=\"fine\">None reported.</p>";
    else inner = "<ul>" + Object.keys(v).map(function (k) {
      var x = v[k];
      var shown = x == null ? "not reported" : (Array.isArray(x) && x.length === 0 ? "none reported" : (typeof x === "object" ? JSON.stringify(x) : String(x)));
      return "<li><strong>" + esc(k) + ":</strong> " + esc(shown) + "</li>";
    }).join("") + "</ul>";
    return "<h3>" + esc(title) + "</h3>" + inner;
  }

  function backendBaselinePanel(bb) {
    var acts = bb.activities, edges = bb.edges;
    var actRows = acts.map(function (a) {
      return "<tr><td>" + esc(a.id) + "</td><td>" + esc(a.kind) + "</td><td>" + duration(a.duration_minutes) + "</td><td>" +
        esc(JSON.stringify(a.resources || {})) + "</td><td>" + esc(a.source_ref || "") + "</td><td>" + badge("NOT ASSESSED") + "</td></tr>";
    }).join("");
    var edgeRows = edges.map(function (e) {
      return "<tr><td>" + esc(e.predecessor_id) + " to " + esc(e.successor_id) + "</td><td>" + esc(e.relation) + "</td><td>" +
        duration(e.lag_minutes) + " (" + esc(e.lag_basis) + (e.lag_calendar_id ? ", " + esc(e.lag_calendar_id) : "") + ")</td><td>" + esc(e.source_ref || "") + "</td></tr>";
    }).join("");
    var opts = acts.map(function (a) { return '<option value="' + esc(a.id) + '">' + esc(a.id) + "</option>"; }).join("");
    var body = '<p class="warning" role="alert"><strong>' + esc(bb.label) + "</strong>. Dependency removal requires a verified construction profile and is not available for this programme.</p>" +
      '<p class="fine">Programme ' + esc(bb.programme_id) + ", base digest " + esc(bb.base_programme_sha256) +
      ". Start and finish times: NOT ASSESSED (the baseline carries no schedule). Duration edits are not available for this baseline.</p>" +
      reportedBlock("Evidence (as reported by the backend)", bb.evidence) +
      reportedBlock("Assumptions (as reported by the backend)", bb.assumptions) +
      reportedBlock("Calendar (as reported by the backend)", bb.calendar) +
      reportedBlock("Holds and deadlines (as reported by the backend)", { holds: bb.holds, deadlines: bb.deadlines }) +
      '<h3>Activities</h3><div class="table-wrap"><table><thead><tr><th>ID</th><th>Kind</th><th>Duration</th><th>Resources</th><th>Source</th><th>Times</th></tr></thead><tbody>' + actRows + "</tbody></table></div>" +
      '<h3>Dependencies</h3><div class="table-wrap"><table><thead><tr><th>Edge</th><th>Relation</th><th>Lag</th><th>Source</th></tr></thead><tbody>' + edgeRows + "</tbody></table></div>" +
      '<h3>Add or remove a dependency</h3>' +
      '<form id="backend-dependency-form" class="form-grid" novalidate>' +
      '<label>Action<select name="action"><option value="add">Add (FS, zero lag)</option><option value="remove">Remove</option></select></label>' +
      '<label>Predecessor<select name="pred">' + opts + "</select></label>" +
      '<label>Successor<select name="succ">' + opts + "</select></label>" +
      '<div class="actions">' + editUnavailableNote() + '<button type="submit" class="btn primary"' + editDisabledAttr() + '>Send to backend</button></div></form>' +
      recordsSections(bb);
    return panel("pm", "Programme baseline PG-BASE (backend, read-only)", "HYPOTHETICAL", body,
      "Backend answers are recorded here as draft programme revisions, unassessed. The baseline itself is never changed.");
  }

  function programmeEditor(selectedId) {
    var bb = A.backendBaseline();
    if (bb) return backendBaselinePanel(bb);
    return backendLoadCard() + programmeEditorLocal(selectedId);
  }

  function programmeEditorLocal(selectedId) {
    var prog = A.programme();
    if (!prog) {
      return panel("pm", "Programme (native Gantt)", "INPUT REQUIRED",
        '<p>No project programme yet. A programme can be started from the illustrative demonstration schedule, then edited here. The copy is labelled HYPOTHETICAL and is not an approved programme.</p>' +
        '<div class="actions"><button type="button" class="btn primary" data-action="start-programme">Start programme from demonstration schedule</button></div>',
        "Edits keep dependencies. An edit that breaks a predecessor or successor is refused.");
    }
    var acts = prog.current.activities;
    var sel = acts.filter(function (a) { return a.id === selectedId; })[0] || acts[0];
    var opts = acts.map(function (a) {
      return '<option value="' + esc(a.id) + '"' + (a.id === sel.id ? " selected" : "") + ">" + esc(a.id + " - " + a.name) + "</option>";
    }).join("");
    var hypoBanner = '<p class="warning" role="alert"><strong>HYPOTHETICAL \u2014 NOT APPROVED.</strong> This programme is a draft built from a hypothetical demonstration baseline. It is not an approved construction programme, and no qualification is claimed. Dependency removal requires a verified construction profile and is not available for this programme.</p>';
    var stale = hypoBanner + (prog.resultsStale ?
      '<p class="warning" role="alert">' + esc(prog.staleReason) + " Recomputation is unavailable: this is a local draft. SEQ results are not current and display as mode 4 (UNAVAILABLE).</p>" : "");
    // novalidate: the editor's own checks give the reason for an invalid value, not the browser tooltip.
    var form = '<form id="programme-edit-form" class="form inline" novalidate><label>Activity<select name="activity">' + opts + "</select></label>" +
      '<label>Start (derived; set_proposed_start pending)<input name="start" type="text" inputmode="numeric" value="' + sel.start + '" readonly></label>' +
      '<label>Duration (working days)<input name="dur" type="text" inputmode="numeric" value="' + sel.dur + '"></label>' +
      '<button type="submit" class="btn primary">Apply edit</button></form>' +
      '<p class="fine">Dependencies are checked on every edit. Resource constraints and calendars are not yet modelled: the day index is a plain working-day count.</p>' +
      '<table class="status ops"><thead><tr><th>Operation (R05 15.1)</th><th>Status</th><th>Reason</th></tr></thead><tbody>' +
      '<tr><td>set_duration</td>' + (prog.revisions.length ?
        '<td>' + badge("NOT ASSESSED") + '</td><td>' + esc(prog.revisions.length) + " edit(s) applied locally as unassessed draft(s), latest " +
        esc(prog.revisions[prog.revisions.length - 1].rev) + ". Backend suite reported green by Claude 11 (36/36, implementer report, not verified here). Accepted edits are drafts and stay unassessed. Recomputation unavailable. Computed draft: not qualified, not approved. Values withheld (mode 4).</td>" :
        '<td>' + badge("INPUT REQUIRED") + '</td><td>No edit applied. Refused edits change nothing and are listed in the audit history.</td>') + "</tr>" +
      '<tr><td>set_proposed_start</td><td>' + badge("QUALIFICATION PENDING") + '</td><td>Unverified. Pending the programme-edit endpoint (R05 15.9). No result is shown until the backend returns an accepted or refused result.</td></tr>' +
      '<tr><td>set_dependency (FS, zero lag)</td><td>' + badge("NOT ASSESSED") + '</td><td>Add is ungated on the backend (not yet covered by a green test run); the result is treated as unassessed until accepted. Removal is refused: EDIT_PROFILE_UNRESOLVED for SET-OUT or PLACE-COMPACT identifiers (unverified); EDIT_UNSUPPORTED for other removals (connectivity check not built); EDIT_CHAIN_BROKEN only when the backend reports a serial-path break. Nothing is accepted by removal today.</td></tr>' +
      '<tr><td>set_milestone</td><td>' + badge("UNAVAILABLE") + '</td><td>EDIT_UNSUPPORTED. The scheduling engine refuses milestones (R01 seq_schedule.py line 265, which allows only productive and elapsed_hold kinds).</td></tr>' +
      '</tbody></table>';
    var rows = '<tr><td>PR-0000</td><td>Baseline (copied, unchanged)</td><td>-</td><td>' + prog.baseline.activities.length + " activities</td></tr>" +
      prog.revisions.map(function (r) {
        var what = r.op === "set_dependency" ?
          "set_dependency " + esc(r.action) + " " + esc(r.predecessor_id) + " to " + esc(r.successor_id) + " (FS, 0 lag)" :
          "set_duration " + esc(r.activity) + ": " + esc(r.before.dur) + " to " + esc(r.after.dur) + " working days, " +
          '<span class="pill">manual_override</span> W_MANUAL_OVERRIDE';
        return "<tr><td>" + esc(r.rev) + "</td><td>" + esc(r.at.replace("T", " ").slice(0, 16)) + "</td><td>" + what +
          "</td><td><code>" +
          esc(r.programme_sha256 ? r.programme_sha256.slice(0, 16) + "..." : "hash pending") + "</code></td></tr>";
      }).join("");
    var history = '<table class="status"><thead><tr><th>Programme</th><th>Recorded</th><th>Change (manual_override)</th><th>SHA-256</th></tr></thead><tbody>' + rows + "</tbody></table>";
    var depOpts = function (sel2) {
      return acts.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === sel2 ? " selected" : "") + ">" + esc(a.id) + "</option>"; }).join("");
    };
    var depForm = '<form id="programme-dependency-form" class="form inline" novalidate>' +
      '<label>Action<select name="action"><option value="add">Add edge</option><option value="remove">Remove edge</option></select></label>' +
      '<label>Predecessor<select name="pred">' + depOpts(acts[0].id) + "</select></label>" +
      '<label>Successor<select name="succ">' + depOpts(sel.id) + "</select></label>" +
      '<label>Relation and lag<input value="FS, 0 minutes" readonly></label>' +
      editUnavailableNote() + '<button type="submit" class="btn"' + editDisabledAttr() + '>Apply dependency edit</button></form>' +
      '<p class="fine">Zero lag and finish-to-start only. The edge is checked for duplicates and cycles before it is applied. Removal is available only where the backend accepts it.</p>' +
      '<p class="fine">Candidate protected edge (R05 15.11): SET-OUT to PLACE-COMPACT (FS, zero lag). Identifiers are not yet verified against the TC-PAD profile records, so it is not presented as protected. Its removal is refused as EDIT_PROFILE_UNRESOLVED until the identifiers are verified.' +
      (acts.some(function (a) { return a.id === "SET-OUT"; }) ? "" : " It is not present in this programme.") + '</p>';
    // Units: R05 15.10 stores integer minutes. The demonstration durations are working days and are not converted here,
    // because the calendar factor is not stated in any record. Values are shown in working days.
    // Each row carries its own unit. The illustrative editor values are working days as entered; they are not minutes.
    var durFields = '<p class="fine">Each value is labelled with its own unit. The editor values are working days as entered and are not converted to the minutes the contract stores (calendar factor not stated).</p>' +
      '<table class="status"><thead><tr><th>Duration field (' + esc(sel.id) + ')</th><th>Value</th><th>Unit</th></tr></thead><tbody>' +
      "<tr><td>duration_quantity_derived_min</td><td>" + (sel.duration_quantity_derived_min == null ? "not derived" : esc(sel.duration_quantity_derived_min)) + "</td><td>working days as recorded (field name says min; not verified)</td></tr>" +
      "<tr><td>duration_manual_override_min</td><td>" + (sel.duration_manual_override_min == null ? "none" : esc(sel.duration_manual_override_min)) + "</td><td>working days as entered (field name says min; not verified)</td></tr>" +
      "<tr><td>duration_source</td><td>" + esc(sel.duration_source) + (sel.duration_source === "manual_override" ? ' <span class="pill">manual_override</span>' : "") + "</td><td>label</td></tr>" +
      "<tr><td>duration_effective_min (engine input)</td><td>" + (sel.duration_effective_min != null ? "<strong>" + esc(sel.duration_effective_min) + "</strong>" : "<strong>UNAVAILABLE</strong>") + "</td><td>" + (sel.duration_effective_min != null ? "minutes" : "no minutes value; no engine input is sent") + "</td></tr>" +
      "</tbody></table>";
    var override = prog.revisions.length ?
      '<p class="warning" role="note">W_MANUAL_OVERRIDE: ' + prog.revisions.length + " manual duration or start override(s) applied. Each is labelled manual_override and is not a computed schedule.</p>" : "";
    return panel("pm", "Programme (native Gantt, editable)", "HYPOTHETICAL",
      stale + override + '<div class="gantt-wrap">' + gantt({ label: prog.label, activities: acts }, sel.id) + "</div>" +
      '<div class="activity-detail">' + activityDetail({ activities: acts }, sel.id) + "</div>" + durFields + form + depForm + history + downstream(prog),
      prog.source);
  }

  // Downstream items that depend on the programme (programme_edit_contract_R01 invalidation). Stale output is never shown as current.
  function downstream(prog) {
    var last = prog.revisions.length;
    var prior = last >= 2 ? prog.revisions[last - 2].programme_sha256 || "not recorded" : "baseline (hash not recorded)";
    // Recomputation is unavailable for local drafts. No stale list is shown unless the backend provides stale_result_ids.
    var backendStale = prog.backendStaleResultIds || null;
    var st = function () { return "NOT ASSESSED"; };
    var note = (backendStale && backendStale.length) ? "<strong>stale</strong> per backend stale_result_ids: " + esc(backendStale.join(", ")) :
      "draft; recomputation unavailable (prior programme hash " + esc(prior) + ")";
    var rows = [
      ["SEQ CPM result", st(), note],
      ["SEQ CP-SAT result", st(), note],
      ["Time and cost (CORR01)", st(), "NOT ASSESSED until recomputed"],
      ["Environmental assessment", st(), "NOT ASSESSED until recomputed"],
      ["RIBA projection", st(), "NOT ASSESSED until recomputed"],
      ["Recovery strategy comparison", st(), "depends on baseline or selected strategy, not on programme edits alone"],
      ["Proposed programme revision", st(), "none recorded"],
      ["Stakeholder decision", st(), "none recorded"]
    ].map(function (r) {
      return "<tr><td>" + esc(r[0]) + "</td><td>" + r[1] + "</td><td>" + r[2] + "</td></tr>";
    }).join("");
    return '<table class="status"><thead><tr><th>Downstream item</th><th>State</th><th>Detail</th></tr></thead><tbody>' + rows + "</tbody></table>";
  }

  /* ---------- Project Management ---------- */
  function findingBasis(v) {
    return v.information_basis === "BOUND_IN_RUN" ? "computed in this run" : "saved assessment";
  }
  // A selected option can start an activity earlier. The review date is then the proposed start. A later proposed start does not
  // postpone it, because the proposal is not approved.
  function reviewStart(v, id, start) {
    var p = programmesOf(v).find(i => i.key === "proposed"), r = p && p.p.gantt.rows.find(x => x.id === id);
    return r && Date.parse(r.start) < Date.parse(start) ? { date: r.start, revised: start } : { date: start };
  }
  function proposedNote(d) { return d.revised ? " · proposed start, not approved; revised start " + esc(utc(d.revised)) + " UTC" : ""; }
  function reviewSuggestion(d) {
    return '<p class="fine">Planning suggestion · Settle and record the review before this activity starts · ' +
      esc(utc(d.date)) + (Number.isFinite(Date.parse(d.date)) ? " UTC" : "") + proposedNote(d) + "</p>";
  }
  function consequences(v) {
    var f = v && v.finding_consequences;
    if (!v || v.scope !== "CONCRETE_ONLY") return "";
    var limits = '<p class="note">Delay, cost and probability are not assessed because the rules do not state them.</p>';
    if (!f) return panel("riba", "Information requirements", "UNAVAILABLE", limits);
    function number(x) { return Number.isFinite(x) ? esc(x) : "Unavailable"; }
    function list(xs) { return Array.isArray(xs) && xs.length ? esc(xs.join(", ")) : "Unavailable"; }
    function section(title, rows) {
      return disclosure(title, '<ul class="plain register-scroll">' + (rows.join("") || "<li>Unavailable</li>") + "</ul>");
    }
    var dated = (f.activities || []).map(a => ({ a: a, d: reviewStart(v, a.activity_id, a.start) })).sort((x, y) => Date.parse(x.d.date) - Date.parse(y.d.date));
    // Earliest date among the linked activities, in the order above.
    function firstStart(q) {
      var first = dated.find(x => (q.activities || []).includes(x.a.activity_id));
      return first && first.d.revised && Date.parse(first.d.date) < Date.parse(q.first_linked_start) ? { date: first.d.date, revised: q.first_linked_start } : { date: q.first_linked_start };
    }
    var requirements = (f.requirements || []).map(q =>
      "<li><strong>" + esc(q.description || q.requirement_type || "Unavailable") + "</strong> · " + number(q.count) +
      " · RIBA stage " + list(q.riba_stages) + "<br>Discipline · " + list(q.disciplines) + " · Review · " + list(q.approval_status) +
      (q.responsible_assigned === false ? "<br>No responsible person assigned" : "") +
      (q.unlinked > 0 ? "<br><strong>Unlinked requirements · " + number(q.unlinked) + "</strong>" : "") +
      "<br>Linked activities · " + list((q.activities || []).map(id => workName(v, id))) +
      "<br>First linked start (UTC) · " + esc(utc(firstStart(q).date)) + proposedNote(firstStart(q)) +
      disclosure("Affected elements and requirement type", list(q.elements) + "<br>" + esc(q.requirement_type)) + "</li>");
    var activities = dated.map(({ a, d }) =>
      "<li><strong>" + esc(workName(v, a.activity_id)) + "</strong> · Open requirements · " + number(a.open_requirements) +
      (a.critical === true ? " · Critical path" : " · Float · " + duration(a.float_minutes)) +
      " · Following activities · " + number(a.following_activities) + reviewSuggestion(d) + "</li>");
    var options = (f.options || []).filter(o => ((v.result.recovery || {}).alternatives || []).some(a => a.strategy_id === o.strategy_id)).map(o =>
      "<li><strong>" + strategyName(o.strategy_id) + "</strong><br>Open requirements on changed crews · " + number(o.open_requirements_on_changed_crews) +
      "<br>Open requirements on earlier starts · " + number(o.open_requirements_starting_earlier) +
      (o.open_requirements_starting_earlier > 0 ? "<p>Less time remains to settle these requirements.</p>" : "") +
      (o.activities_moved || []).map(a => "<div>" + esc(workName(v, a.activity_id)) + " · " + duration(Math.abs(a.earlier_minutes)) +
        (a.earlier_minutes < 0 ? " later" : " earlier") + " · Open requirements · " + number(a.open_requirements) + reviewSuggestion(a.earlier_minutes > 0 ? { date: a.start_after, revised: a.start_before } : { date: a.start_before }) + "</div>").join("") + "</li>");
    return panel("riba", "Information requirements · " + findingBasis(v), null,
      "<strong>" + number(f.totals && f.totals.requirements) + " requirements</strong> · Each part of a split pour carries its findings. The total counts requirements once." +
      '<p><a href="#raci">Review responsibilities (RACI) →</a></p>' + limits + section("What needs review", requirements) + section("Activity starts and review dates (UTC)", activities) +
      section("Recovery options and earlier starts", options));
  }
  var raciLevels = { requirement_type: "Requirements", activity: "Activities", stage: "RIBA stages" };
  var raciRoles = { R: "Responsible", A: "Accountable", C: "Consulted", I: "Informed" };
  var raciNotice = "Draft responsibilities entered in this application. Names are recorded as typed. They are not appointments, contracts or approvals.";
  function reviewText(value) {
    return value ? String(value).replace(/_/g, " ").toLowerCase().replace(/^./, c => c.toUpperCase()) : "Unavailable";
  }
  function raciHistory(entries) {
    return entries.length ? '<ol class="plain">' + entries.map(e => {
      var text = e.kind === "ASSIGNMENT" ? e.role + " · " + (e.old_letter || "Unassigned") + " → " + (e.new_letter || "Unassigned") :
        reviewText(e.old_status) + " → " + reviewText(e.new_status);
      return "<li>" + esc(utc(e.recorded_utc)) + " UTC · " + esc(e.entered_by) + " · " + esc(text) +
        (e.basis ? "<br>" + esc(e.basis) : "") + "</li>";
    }).join("") + "</ol>" : "<p>No changes recorded.</p>";
  }
  function raciDetail(b, row, names) {
    var history = b.history.filter(e => e.level === row.level && e.item_key === row.item_key);
    var noDates = b.programme_status === "NOT_COMPUTED";
    function date(value) { return noDates ? "No programme yet" : value ? esc(utc(value)) : "Unavailable"; }
    var dates = row.review_dates || {};
    var activities = row.activities.map(a => '<div class="raci-dates"><span>' + esc(a.activity_id) + "</span><span>" +
      date(a.revised_start) + "</span><span>" + date(a.proposed_start) + "</span></div>").join("");
    var review = row.level === "requirement_type" ? '<form id="raci-review" class="form"><label>Review status<select id="raci-status" name="review_status">' +
      b.review_statuses.map(s => '<option value="' + esc(s) + '"' + (s === row.review_status ? " selected" : "") + ">" + esc(reviewText(s)) + "</option>").join("") +
      '</select></label><label>Reason for review change<input id="raci-basis" name="basis" minlength="10" required placeholder="At least 10 characters"></label>' +
      '<button class="btn" id="raci-submit" type="submit">Save review</button></form>' : "";
    return '<div class="raci-detail"><h3>' + esc(row.label) + '</h3><dl class="kv"><dt>Open requirements</dt><dd>' +
      esc(row.open_requirements ?? "Unavailable") + "</dd><dt>RIBA stages</dt><dd>" + esc(row.riba_stages.join(", ") || "No link recorded") +
      "</dd><dt>Approval</dt><dd>" + esc((row.approval_status || []).join(", ") || "Unavailable") + "</dd><dt>Review status</dt><dd>" +
      (row.level === "requirement_type" ? esc(reviewText(row.review_status)) : "Recorded per requirement type") +
      "</dd><dt>Review before (UTC)</dt><dd>" + (row.level === "stage" ? "Not applicable" : date(dates.review_before)) + "</dd></dl>" +
      '<div class="raci-dates"><strong>Activity</strong><strong>Revised start (UTC)</strong><strong>Proposed start (UTC)</strong></div>' +
      (activities || '<div class="raci-dates"><span>No linked activities</span><span>' + date(dates.revised) + "</span><span>" + date(dates.proposed) + "</span></div>") +
      (row.elements.length ? disclosure("Elements (" + row.elements.length + ")", "<ul>" + row.elements.map(id =>
        "<li>" + (names.get(id) ? esc(names.get(id)) + " · " : "") + "<code>" + esc(id) + "</code></li>").join("") + "</ul>") : "<p>No elements linked.</p>") +
      (row.disciplines_named_by_rule?.length ? '<p class="fine">Disciplines named by the rule, for information only · ' +
        esc(row.disciplines_named_by_rule.join(", ")) + "</p>" : "") + review +
      disclosure("Change history (" + history.length + ")", raciHistory(history)) + "</div>";
  }
  function raciContent(ui) {
    var state = A.raciState(), b = state && state.body, comparison = currentComparison();
    var notice = '<p class="note">' + esc(b?.notice || raciNotice) + ' Completed closes the review task only. It does not grant approval.</p>';
    var message = '<p id="raci-message" role="status">' + esc(state?.message) + "</p>";
    if (!comparison || !b) return notice + message + '<p role="status">' + esc(!comparison ? "Open the active comparison to see responsibilities." :
      state?.error || "Loading responsibilities…") + "</p>";
    var level = ui.level, names = new Map(changeRows(comparison.body.result).map(r => [r.global_id, r.revised_name || r.original_name]));
    var tabs = b.levels.map(k => '<button class="btn' + (k === level ? " primary" : "") + '" type="button" aria-pressed="' +
      (k === level) + '" data-raci-level="' + esc(k) + '">' + esc(raciLevels[k]) + "</button>").join("");
    var rows = b.rows.map((row, i) => {
      if (row.level !== level) return "";
      var expanded = ui.open === row.item_key;
      var cells = b.roles.map((role, j) => {
        var letter = row.cells[role] || "", next = A.raciNext(letter);
        var label = row.label + " · " + role + " · " + (raciRoles[letter] || "Unassigned") + ". Next · " + (raciRoles[next] || "Unassigned");
        return '<td><button type="button" class="raci-cell" data-letter="' + esc(letter) + '" id="raci-cell-' + i + "-" + j +
          '" data-raci-row="' + i + '" data-raci-role="' + j + '" aria-label="' + esc(label) + '" title="' + esc(label) + '">' +
          esc(letter || "–") + "</button></td>";
      }).join("");
      return '<tr><th scope="row"><button type="button" id="raci-item-' + i + '" class="link-btn" data-raci-row="' + i +
        '" aria-expanded="' + expanded + '">' + (expanded ? "− " : "+ ") + esc(row.label) + "</button></th>" + cells +
        '<td><strong>' + esc(reviewText(row.assignment_status)) + "</strong>" +
        (row.assignment_status === "INCOMPLETE" ? "<br>" + esc(row.problems.join(" · ")) : "") + "</td></tr>" +
        (expanded ? '<tr><td colspan="' + (b.roles.length + 2) + '">' + raciDetail(b, row, names) + "</td></tr>" : "");
    }).join("");
    var removed = b.saved_for_items_no_longer_present || [];
    return notice + '<div class="raci-toolbar"><div class="actions" role="group" aria-label="Responsibility level">' + tabs +
      '</div><label>Entered by <input id="raci-name" autocomplete="off" required minlength="2" placeholder="Your name before saving" value="' +
      esc(ui.name) + '"></label></div><p class="fine">Select an item for details. Each cell cycles through Unassigned (–), R Responsible, A Accountable, C Consulted, I Informed. Complete needs at least one R and exactly one A.</p>' +
      (level === "stage" ? "<p>Stage assignments apply across this project’s comparisons.</p>" : "") +
      (b.programme_status === "NOT_COMPUTED" ? "<p>No programme yet</p>" : "") + message +
      '<div class="raci-scroll" tabindex="0" role="region" aria-label="Responsibility matrix"><table class="status raci-table"><thead><tr><th scope="col">' + esc(raciLevels[level]) +
      '</th>' + b.roles.map(role => '<th scope="col">' + esc(role) + "</th>").join("") + '<th scope="col">Validation</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="' + (b.roles.length + 2) + '">No items at this level.</td></tr>') + "</tbody></table></div>" +
      (removed.length ? disclosure("Saved assignments for items no longer present", "<ul>" + removed.map(x =>
        "<li>" + esc(x.item_key) + " · " + esc(Object.entries(x.cells).map(([k,v]) => k + " " + v).join(", ")) + "</li>").join("") + "</ul>") : "");
  }
  function findingRegister(e) {
    if (!e.findings || !e.findings.length) return "";
    var reply = boundReply(A.iiStoredLast()), src = reply.body.assessment || reply.body;
    var requirements = new Map((src.potential_requirements || []).map(q => [q.requirement_id, q]));
    var info = e.schedule && e.schedule.result.information, links = new Map();
    Object.entries(info && info.by_activity || {}).forEach(([id, a]) => {
      (a.global_ids || []).forEach(g => {
        if (!links.has(g)) links.set(g, []);
        links.get(g).push(workName(e.schedule, id));
      });
    });
    var rows = e.findings.map(f => {
      var q = f.requirement_id && requirements.get(f.requirement_id) || {};
      var element = f.global_id || q.global_id, activity = f.activity_id || q.activity_id;
      var discipline = f.responsible_discipline || q.responsible_discipline || f.discipline || q.discipline;
      var missing = f.missing_information || q.missing_information || f.rationale || q.description;
      var requirement = q.description || q.requirement_type || f.requirement_type || f.requirement_id;
      var activities = (links.get(element) || []).join(", ") || activity;
      return "<tr><td>" + esc(f.riba_stage) + "</td><td>" + esc(missing || "Unavailable") + "<br><strong>" +
        esc(String(requirement || "Unavailable").replace(/_/g, " ")) + "</strong></td><td>" + esc(element || "Unavailable") +
        "<br>" + esc(activities || "Activity link unavailable") + "</td><td>" +
        esc(f.next_action || q.next_action || "Review the requirement against the model.") +
        (discipline ? "<br>Discipline · " + esc(discipline) : "") + "</td><td>" +
        esc(f.review_status || q.review_status || "Review status unavailable") + "</td></tr>";
    }).join("");
    return disclosure("Review saved findings", '<div class="table-wrap register-scroll" tabindex="0"><table class="status"><thead><tr><th>RIBA stage</th><th>Information gap / requirement</th><th>Element / activity</th><th>Next action</th><th>Review status</th></tr></thead><tbody>' + rows + "</tbody></table></div>");
  }
  // The sentence beside every Gantt (approved wording).
  var COMPUTED = '<p class="note computed-note">Dates and delays are computed from the models and declared inputs. They are not site measurements.</p>';
  function generationReason(code, gate) { return generationReasons[code] || generationReasons[gate] || code + "."; }
  function generationHistory() {
    var g = generationState(), b = g && g.body;
    if (!b) return "<p>Generation history unavailable.</p>";
    return disclosure("Programme run history", (b.history_complete === false ? "<p>History is incomplete.</p>" : "") +
      "<ul>" + ((b.history || []).map(r => "<li>" + esc(utc(r.started_utc)) + " UTC · " + esc(r.state) + " · " +
        esc(r.requested_by || "Unavailable") + " (unverified) · " + esc(r.run_id) +
        (r.reason_code ? " · " + esc(generationReasons[r.reason_code] || r.reason_code) : "") + "</li>").join("") || "<li>No runs recorded.</li>") + "</ul>");
  }
  function exportRecord(kind) {
    var v = workspaceEvidence().schedule;
    if (!v) return null;
    var data = { project_id: v.project_id, assessment_id: v.assessment_id, scope: v.scope,
      baseline_revision_id: v.baseline_revision_id, revised_revision_id: v.revised_revision_id,
      approval_status: "NOT APPROVED", classification: "HYPOTHETICAL", provenance: v.provenance || null,
      response_sha256: v.response_sha256 || null };
    // Readable timing alongside unchanged numeric data.
    var impact = (v.result.schedule_impact || {}).cpsat || {};
    data.readable = { completion_change: timeTrade(impact.delta_minutes), findings: findingBasis(v) };
    if (kind === "programme" && v.scope === "CONCRETE_ONLY") {
      var concrete = concreteView();
      data.readable.working_times = concrete && concrete.activities.map(a => ({ activity_id: a.activity_id,
        baseline: duration(a.baseline && a.baseline.minutes), revised: duration(a.revised && a.revised.minutes) }));
    }
    if (kind === "programme") {
      data.programmes = Object.fromEntries(programmesOf(v).map(i => [i.key, i.p]));
      data.cost = v.result.cost;
      data.schedule_impact = v.result.schedule_impact;
      data.activity_names = v.activity_names;
    } else {
      var option = selectedOption(v);
      data.selection = v.result.selection;
      data.option = option || null;
      data.explanation = option && optionEvidence(v, option.strategy_id) || null;
      if (data.explanation) {
        data.readable.working_time_saved = duration(data.explanation.working_minutes_saved);
        data.readable.completion_saved = duration(data.explanation.completion_earlier_minutes);
      }
      data.selection_history = v.selection_history;
      data.selection_history_complete = v.selection_history_complete;
    }
    return data;
  }
  function projectActions(v) {
    var items = A.requirementItems().filter(q => !q.stale && !["CLOSED", "RESOLVED"].includes(q.status));
    var option = v && selectedOption(v);
    var detail = option ? recoveryDetail(v, option.strategy_id) + openEngineering(v) : "";
    var facts = global.PMIOperations ? '<div data-ops-view="facts">' + global.PMIOperations.views.facts() + "</div>" : "";
    return detail + (facts || '<div class="project-facts">' + ["Target", "Budget", "Actual progress"].map(k =>
      "<div><strong>" + k + "</strong><br>Not supplied</div>").join("") + "</div>") +
      disclosure("Open manual requirements (" + items.length + ")", items.length ? "<ul>" + items.map(q =>
        "<li>" + esc(q.description || q.id) + " · " + esc(q.status || "Status unavailable") + "</li>").join("") + "</ul>" : "<p>None recorded.</p>") +
      (v ? '<div class="actions">' + badge("NOT APPROVED") + '<button type="button" class="btn" data-action="export-programme">Export programme (JSON)</button>' +
        '<button type="button" class="btn" data-action="export-decision">Export decision record (JSON)</button></div>' : "");
  }
  function recordedEvents(p, browser) {
    var eventNames = {
      "project.opened": "Project opened", "project.bound_backend": "Server project linked",
      "project.created": "Project created", "project.completed": "Onboarding completed"
    };
    var events = (browser ? A.auditLog(p.id) : []).map(function (x) {
      var label = Object.prototype.hasOwnProperty.call(eventNames, x.action) ? eventNames[x.action] :
        String(x.action || "Project event").replace(/[._]/g, " ");
      return { at: x.at, event: esc(label), item: esc(x.entity), note: esc(x.detail) +
        disclosure("Event code", "<code>" + esc(x.action) + "</code>") };
    });
    var history = !browser && currentComparison() && typeof A.selectionHistory === "function" ? A.selectionHistory() : [];
    (history || []).forEach(function (x) {
      var scope = x.scope === "WHOLE_BUILDING" ? "Whole building" : x.scope === "CONCRETE_ONLY" ? "Structural works" : "Basis not recorded";
      events.push({ at: x.recorded_utc,
        event: x.origin === "AUDIT_LOG" ? "Strategy selected" : "Saved selection before audit logging",
        item: strategyName(x.strategy_id) + "<br>" + esc(scope),
        note: esc(x.selected_by || "Name not recorded") + " (name as entered, not verified) · " + esc(x.basis || "No justification recorded") +
          disclosure("Record source", "<code>" + esc(x.origin) + (x.response_sha256 ? " · SHA-256 " + esc(x.response_sha256) : "") + "</code>") });
    });
    return events.sort(function (a, b) { return (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0); }).map(function (x) {
      return "<tr><td>" + (Number.isFinite(Date.parse(x.at)) ? esc(utc(x.at)) : "Time not recorded") + "</td><td>" +
        x.event + "</td><td>" + x.item + "</td><td>" + x.note + "</td></tr>";
    }).join("");
  }

  function reviewActions(e) {
    var v = e.schedule, selected = v && v.result.selection && v.result.selection.selected_strategy;
    var steps = [];
    if (!currentComparison()) steps.push(["model", "Open stored revisions and check the comparison"]);
    if (e.findings && e.findings.length) steps.push(["predictive", "Review " + e.findings.length + " rule-based findings"]);
    if (e.concrete && !v && stagesExist()) steps.push(["decision", "Switch to Whole building to compare recovery options"]);
    if (v && e.recovery[0] === "AVAILABLE") steps.push(["decision", selected ? "Review the selected strategy and proposal" : "Compare recovery options before choosing a strategy"]);
    if (!steps.length) steps.push(["construction", "Check programme availability and activity assumptions"]);
    return '<div class="next-links">' + steps.map(function (step) {
      return '<a href="#' + step[0] + '">' + esc(step[1]) + " →</a>";
    }).join("") + "</div>";
  }

  function pm(selectedId) {
    var p = A.activeProject();
    var steps = A.stepsFor(p).map(function (s) {
      return '<li><span class="pill' + (s.done ? " ok" : "") + '">' + (s.done ? "Complete" : "Incomplete") + "</span> " + esc(s.n + ". " + s.label) + "</li>";
    }).join("");
    var server = p.source === "backend", e = workspaceEvidence(), v = e.schedule;
    var status = panel("pm", "Project status", null,
      (v && v.result.selection && v.result.selection.selected_strategy ? selectionRecord(v) :
        '<p class="note">No strategy is selected for this basis.</p>') +
      projectActions(v) + '<h3>Needs attention</h3>' + reviewActions(e));
    var programme = panel("pm", "Programme · " + e.basis + " (read-only)", e.programme[0],
      v ? schedulingSource(v) + '<div class="pm-comparison">' + programmeSummary(v, true) + "</div>" + programmeCharts(v, ["baseline", "revised", "proposed"], selectedId) +
        '<div class="activity-detail">' + scheduledActivity(v, selectedId) + "</div>" : stateDescription(e.programme),
      "Draft for review. A strategy selection does not approve or replace the baseline.");
    var identity = server ? panel("pm", "Active project: " + pname(p), null,
      "<p>Server project <code>" + esc(p.id) + "</code>. The server holds the project identity and model revisions.</p>" +
      '<button type="button" class="btn" data-goto="projects">Your projects</button>') :
      panel("pm", "Active project: " + pname(p), p.status === "complete" ? "USER-ENTERED" : null,
      '<ol class="plain-steps">' + steps + "</ol>" +
      '<div class="actions"><button type="button" class="btn" data-action="edit-project">Edit onboarding</button>' +
      '<button type="button" class="btn" data-goto="projects">Your projects</button></div>',
      STORAGE);
    var local = !server && !A.compareLast() && !A.ifcHistoryLast();
    var editor = A.state.illustrative ? programmeEditor(selectedId) : "";
    if (local && !A.state.illustrative) {
      // Preserve explicitly opened local drafts and the offline onboarding path.
      editor = A.backendBaseline() ? backendBaselinePanel(A.backendBaseline()) : programmeEditorLocal(selectedId);
    }
    return basisSwitch() + status + consequences(v) + programme + identity + editor + auditPanel();
  }
  function auditPanel() {
    var p = A.activeProject(), v = workspaceEvidence().schedule;
    function eventTable(browser) {
      var rows = recordedEvents(p, browser);
      return '<div class="table-wrap audit" tabindex="0"><table class="status"><thead><tr><th>Time (UTC)</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="4">No events recorded.</td></tr>') + "</tbody></table></div>";
    }
    return panel("pm", "Audit history (this project)", null, programmeSource(v) +
      disclosure("Server decisions · both bases", (v && v.selection_history_complete === false ? "<p>History is incomplete for this basis.</p>" : "") + eventTable(false)) +
      generationHistory() + disclosure("This browser’s project events", eventTable(true)));
  }
  function pmRecords() {
    var p = A.activeProject(), items = A.requirementItems().filter(q => !q.stale && !["CLOSED", "RESOLVED"].includes(q.status));
    return panel("pm", "Project record", null, "<p>" + esc(pname(p)) + ", server project <code>" + esc(p.id) + '</code>.</p><button type="button" class="btn" data-goto="projects">Your projects</button>' +
      disclosure("Open manual requirements (" + items.length + ")", items.length ? "<ul>" + items.map(q => "<li>" + esc(q.description || q.id) + "</li>").join("") + "</ul>" : "<p>None recorded.</p>")) + auditPanel();
  }

  function roleNotice() {
    return A.state.role === "pm" ? "" : '<p class="note role-note">Shown for: <strong>' + esc(ROLE_LABEL[A.state.role]) + "</strong>. Choose Project Manager to see every section.</p>";
  }

  // Filters panels and pages by perspective. Sections marked data-section are kept only when visible.
  function filterRole(html) {
    if ((ROLE_SECTIONS[A.state.role] || []).indexOf("all") >= 0) return html;
    var tmp = document.createElement("div");
    tmp.innerHTML = html;
    var panels = tmp.querySelectorAll("section.panel");
    var kept = 0;
    Array.prototype.forEach.call(panels, function (el) {
      if (visible(el.getAttribute("data-section"))) kept++; else el.remove();
    });
    var out = tmp.innerHTML;
    // Empty state: when this perspective filters out every panel on the page, say so instead of leaving only the banner.
    if (panels.length && !kept) out += '<p class="note role-note">This perspective has no sections on this page. Choose another perspective to see its content.</p>';
    return out;
  }

  function guarded(title, fn) {
    return function () {
      if (!A.activeProject()) return roleNotice() + noActive(title);
      if (title !== "Model Intelligence" && loadingEvidence() && !currentComparison()) {
        return roleNotice() + head("", title, "") + '<p class="loading" role="status">Loading saved results</p>';
      }
      return roleNotice() + (title === "Model Intelligence" ? "" : head("", title, "")) + filterRole((global.PMIOperations ? global.PMIOperations.page(title) : "") + fn());
    };
  }

  // About: a lightweight informational page, not a workspace. Items not cleared for release stay pending.
  function about() {
    var pending = '<span class="badge">PENDING CLEARANCE</span>';
    return '<section class="panel about"><h1>About this prototype.</h1>' +
      '<p class="fine">Sectional study and frontend prototype in the R04 direction. Information only; it presents no computed result.</p>' +
      '<h2>Research objective</h2>' +
      '<p>Explore a project-centric way to hold a building project\'s records, its fixed original baseline, its later model revisions, and the status of every assessment, so that no missing value is shown as zero or as an accepted result.</p>' +
      '<h2>Institutional context</h2>' +
      '<p>IAAC Research Studio context ' + pending + '. Wording to be supplied by the team.</p>' +
      '<h2>Team credits</h2>' +
      '<p>Credits ' + pending + '. Names are shown only with the consent recorded for each person.</p>' +
      '<h2>Prototype limitations</h2>' +
      '<ul>' +
      '<li>' + STORAGE + ' There is no sign-in and no multi-user work.</li>' +
      '<li>Switching the perspective is a demonstration. It is not access control.</li>' +
      '<li>IFC files are identified by their bytes and header only. They are not parsed.</li>' +
      '<li>Programme edits go to the backend only when a programme baseline is loaded. Refused or unavailable responses change nothing.</li>' +
      '<li>Illustrative schedule data is HYPOTHETICAL. Results not yet computed show as NOT ASSESSED, UNAVAILABLE or NOT INTEGRATED, never as zero.</li>' +
      '<li>Mode 2 remains disabled. No approval has been granted; all approvals are NOT APPROVED.</li>' +
      '</ul>' +
      '<h2>Backend limitations (recorded by the backend team, 12 December 2026)</h2>' +
      '<p class="fine">Not an approval and not a qualification. Applies to the local backend on this demonstration server.</p>' +
      '<ol>' +
      '<li>No engine call. No programme draft reaches the qualified engine, so every draft is unassessed (DRAFT_UNASSESSED). Consequences show NOT ASSESSED.</li>' +
      '<li>Open-head check not implemented (F4). The backend accepts any stored baseline, and no open-head pointer exists, so an edit can be applied to a baseline that is not the current head. Recorded as a limitation only.</li>' +
      '<li>Non-atomic assessment write (F5). Assessment records are rewritten as whole files, so a crash during a write could lose the latest record. Recorded as a limitation only.</li>' +
      '<li>Precedence and resource capacity not asserted. Timing and demand edits record precedence and capacity as not computed. The resource-violation code is not implemented.</li>' +
      '<li>Working windows not checked. Calendar checks cover horizon and tick boundaries only.</li>' +
      '<li>Dependency removal refused. Every removal returns EDIT_PROFILE_UNRESOLVED, because no admitted profile exists.</li>' +
      '<li>Milestones refused. set_milestone returns EDIT_UNSUPPORTED, because the engine does not support zero-duration items.</li>' +
      '<li>Assessment records not served. Per-revision assessment records are stored, but no endpoint returns them.</li>' +
      '<li>Some refusal codes are not yet in the R05 section 15.7 list (EDIT_INVALID_REQUEST, EDIT_PROPOSAL_CONFLICT). An amendment is pending.</li>' +
      '<li>The geometry route is not a programme check. It does not assess programme drafts and is not independently accepted.</li>' +
      '<li>Declared session identity is not authentication. The session header is recorded in the audit log as declared, not authenticated.</li>' +
      '</ol>' +
      '<p class="fine">Backend suite 59/59 (implementer report). Independent review: F1 to F3 closed; F4 and F5 accepted as recorded limitations. No live computation has been verified.</p>' +
      '<h2>Repository</h2>' +
      '<p>Repository link ' + pending + '. It is shown only when the team has cleared it for release.</p>' +
      '</section>';
  }

  // Visualization-only model view (lead decision). Drawn by js/viewer.js into #model-viewer, research mode only.
  // The viewer itself stays closed until its display conditions are on record.
  // Live projects: the architectural view of the stored pair is drawn in Revision comparison (mesh route for the saved comparison).
  // A revision with no comparison has no geometry route yet, so it says so instead of showing a blank panel.
  function viewerPanel() {
    var c = currentComparison(), counts = c && c.body.result.counts;
    var chips = counts ? CATEGORIES.filter(function (k) { return Number.isFinite(counts[k]); }).map(function (k) {
      return '<span class="change-chip ' + k + '">' + esc(CATEGORY_LABEL[k]) + ' <b>' + esc(counts[k]) + '</b></span>';
    }).join("") : "";
    return '<header class="model-intro"><div><h1>Model Intelligence<span class="dot">.</span></h1>' +
      '<p class="note">Import and authorize the models here. PMI then compares them. In the 3D views, drag to orbit, Shift-drag to pan and scroll to zoom.</p></div></header>' +
      (chips ? '<div class="change-key" aria-label="Element change summary">' + chips + "</div>" : "") +
      (A.mode() === "research" ? '<div id="model-viewer" class="viewer-slot"></div>' : "");
  }

  // Mode banner: states which application mode is shown and offers the switch. Research mode loads no data in this build.
  // Newest stored baseline and the one before it. A comparison is current only with the newest baseline.
  function storedBaselines() {
    var h = A.ifcHistoryLast(), revs = h && h.project === projectIdentifier() && h.body && h.body.history && h.body.history.revisions;
    return Array.isArray(revs) ? revs.filter(r => r.role === "baseline") : [];
  }
  // Which baseline is open, when the project holds more than one. Earlier comparisons stay available in the Comparison list.
  function newBaselineNotice() {
    var b = storedBaselines(), last = b[b.length - 1], latest = A.ifcLatestPairLast && A.ifcLatestPairLast();
    if (b.length < 2) return "";
    var pair = latest && latest.project === projectIdentifier() && latest.body && latest.body.ok ? latest.body : null, open = pair && pair.baseline || last;
    var name = function (r) { return esc(r.original_filename) + " (" + esc(r.revision_id) + ")"; };
    if (open.revision_id !== last.revision_id) return '<p class="note baseline-note" role="status">Earlier baseline open: ' + name(open) + ". The newest baseline is " + name(last) + ". Programmes and decisions below belong to the open comparison.</p>";
    return '<p class="note baseline-note" role="status">Newest baseline open: ' + name(last) + ". " + (pair && pair.revised ? "" : "It has no comparison yet. ") + "Earlier comparisons, with their programmes and decisions, can be opened from the Comparison list.</p>";
  }
  function baselineWarning() {
    var b = storedBaselines(), last = b[b.length - 1];
    return last ? "This project already has a baseline: " + last.original_filename + " (" + last.revision_id + ").\n\nThe new baseline becomes the open one. Earlier comparisons keep their programmes and decisions, and you can open them again from the Comparison list.\n\nStore the new baseline?" : "";
  }
  function modeBanner() { return (A.mode() === "live" ? "" : '<p class="warning" role="status">Research mode is open. It shows no project result. Switch back under “About these results” at the end of the page.</p>') + newBaselineNotice(); }
  function modeSwitch() {
    var m = A.mode();
    var live = m === "live";
    var text = live ?
      "Live project: the integrated backend and eligible live operations only. Gated operations show as unavailable." :
      "Controlled research demonstration: historical results with their recorded provenance and limitations. Not live computations. No demonstration dataset has been designated yet, so no artifacts are loaded.";
    return '<details class="mode-band"><summary>' + (live ? "Live project" : "Controlled research demonstration") + ' · Mode and limitations</summary><section class="mode-band" aria-label="Application mode"><p class="' + (live ? "note" : "warning") + '" role="status"><strong>' +
      (live ? "LIVE PROJECT" : "CONTROLLED RESEARCH DEMONSTRATION") + ".</strong> " + esc(text) + "</p>" +
      '<div class="actions">' +
      '<button type="button" class="btn' + (live ? " primary" : "") + '" data-action="set-mode" data-mode="live" aria-pressed="' + (live ? "true" : "false") + '">Live project</button>' +
      '<button type="button" class="btn' + (live ? "" : " primary") + '" data-action="set-mode" data-mode="research" aria-pressed="' + (live ? "false" : "true") + '">Controlled research demonstration</button>' +
      "</div></section></details>";
  }

  // Explore (spatial view). Presentation only: the same comparison, the same viewer markup ids (cmp-view-form, cmp-viewer, cmp-picked) as the Model page,
  // and only fields that exist in the stored comparison record. Nothing is computed here.
  function exploreHeader() {
    var p = A.activeProject && A.activeProject(), c = currentComparison(), l = A.compareList(), pair = null;
    if (c && l && l.body && Array.isArray(l.body.assessments)) pair = l.body.assessments.filter(function (x) { return x.assessment_id === c.body.assessment_id; })[0] || null;
    return { name: p ? ((p.identity && p.identity.name) || p.name || p.id || "Project") : "Project", comparison: c,
      baseline: pair ? (pair.baseline_filename || pair.baseline) : null, revised: pair ? (pair.revised_filename || pair.revised) : null };
  }
  function explore() {
    var h = exploreHeader(), c = h.comparison;
    if (!c) {
      return '<section class="explore-empty"><h1>' + esc(h.name) + '<span class="dot">.</span></h1><p class="lead">No stored comparison is open for this project, so there is no model to show here.</p>' +
        '<p><a class="btn primary" href="#model">Import and compare models</a> </p></section>';
    }
    var res = c.body.result, cc = categoryCounts(res), b = c.body.baseline || {}, r = c.body.revised || {};
    var legend = ["added", "modified", "removed", "unresolved", "unchanged"].map(function (k) {
      return '<span class="legend-item ' + k + '"><i></i>' + esc(CATEGORY_LABEL[k]) + " <b>" + (Number.isFinite(cc.counts[k]) ? esc(cc.counts[k]) : "n/a") + "</b></span>";
    }).join("");
    return '<section class="explore" aria-label="Spatial workspace">' +
      '<div class="explore-head"><div><p class="eyebrow">Explore</p><h1>' + esc(h.name) + '<span class="dot">.</span></h1>' +
      '<p class="pairline">' + esc(h.baseline || b.revision_id || "Baseline") + ' <span aria-hidden="true">→</span> ' + esc(h.revised || r.revision_id || "Revision") + "</p></div>" +
      '<div class="legend" role="group" aria-label="Change legend">' + legend + "</div></div>" +
      '<div class="stage">' +
      '<form id="cmp-view-form" class="stage-controls form inline" novalidate><label>View<select name="mode"><option value="baseline">Baseline</option><option value="revised">Revised</option><option value="side-by-side">Compare (side by side, viewing offset only)</option></select></label>' +
      '<label>Unchanged elements<select name="unchanged"><option value="dim">Dimmed</option><option value="hide">Hidden</option><option value="show">Shown</option></select></label></form>' +
      '<div id="cmp-viewer" class="viewer-slot stage-canvas" data-stage="1" aria-label="Architectural model view"></div>' +
      '<aside class="float-panel" id="explore-context" aria-live="polite"><h2>Selected element</h2><p class="note">Select a coloured element in the model to see its record.</p></aside>' +
      '<output id="cmp-picked" class="stage-hint" aria-live="polite">Drag to orbit, Shift-drag to pan, scroll to zoom. Select a coloured element to see its record.</output></div>' +
      '<p class="note stage-note">Colours follow the saved comparison. Elements without geometry are listed as unresolved. Changes in the mesh alone do not prove a physical change to the design.</p>' +
      '<div class="explore-links"><a href="#model">Model records, import and element list</a><a href="#construction">Construction information</a></div></section>';
  }
  function exploreContext(gid) {
    var c = currentComparison();
    if (!c) return "";
    var row = changeRows(c.body.result).filter(function (x) { return x.global_id === gid; })[0];
    if (!row) return '<h2>Selected element</h2><p class="note">This element has no record in the stored comparison.</p>';
    var q = row.changes && Array.isArray(row.changes.authored_quantities) ? row.changes.authored_quantities : [];
    var fields = row.changes && typeof row.changes === "object" ? Object.keys(row.changes) : [];
    var sec = function (t, body, open) { return '<details class="prop"' + (open ? " open" : "") + "><summary>" + t + "</summary>" + body + "</details>"; };
    var val = function (v) { return v === null || v === undefined ? "not recorded" : esc(v); };
    return "<h2>" + esc(row.revised_name || row.original_name || "Element") + "</h2>" +
      '<p><span class="state-chip ' + esc(row.category || "unknown") + '">' + esc(CATEGORY_LABEL[row.category] || row.category || "Not reported") + "</span></p>" +
      sec("Identity", '<dl class="kv"><dt>GlobalId</dt><dd><code>' + esc(row.global_id) + "</code></dd><dt>IFC class</dt><dd>" + esc(row.ifc_class || "Not reported") + "</dd><dt>Change status</dt><dd>" + esc(CATEGORY_LABEL[row.category] || row.category || "Not reported") + "</dd><dt>Confidence</dt><dd>" + esc(row.confidence || "Not reported") + "</dd></dl>", true) +
      sec("Authored quantity changes", q.length ? '<ul class="plain">' + q.map(function (x) { return "<li>" + esc(String(x.field).replace(/^authored_quantities\./, "")) + ": " + val(x.original) + " → " + val(x.revised) + "</li>"; }).join("") + "</ul>" : '<p class="note">No authored quantity change is recorded for this element.</p>', q.length > 0) +
      sec("Names", '<dl class="kv"><dt>Baseline</dt><dd>' + esc(row.original_name || "Not recorded") + "</dd><dt>Revised</dt><dd>" + esc(row.revised_name || "Not recorded") + "</dd></dl>") +
      sec("Changed fields", "<p>" + esc(fields.length ? fields.join(", ") : "none reported") + "</p>") +
      sec("Not in this record", '<p class="note">Storey, material and related activities are not part of the stored comparison record, so none is shown.</p>');
  }
  global.PMIRender = {
    raciContent: raciContent,
    raci: function (ui) { return guarded("Responsibilities (RACI)", function () {
      return '<section class="panel" id="raci-content" data-section="summary">' + raciContent(ui) + "</section>";
    })(); },
    baselineWarning: baselineWarning, elementReview: elementReview, resultSource: resultSource, badge: badge, panel: panel, disclosure: disclosure, duration: duration, money: money, showInGraph: showInGraph,
    consequences: consequences,
    legacyGraphPanel: graphPanel,
    changeGraph: changeGraph,
    storageNote: storageNote,
    activityDetails: function (id) { var v = workspaceEvidence().schedule; return v ? scheduledActivity(v, id) : ""; },
    exportRecord: exportRecord,
    roleNotice: roleNotice, records: { construction: constructionRecords, decision: function () { var v = workspaceEvidence().schedule; return programmeSource(v) + consequences(v); }, pm: pmRecords, stages: stagesExist },
    computedNote: COMPUTED, generationReason: generationReason, selectionMessage: selectionMessage, filterRole: filterRole,
    modeBanner: modeBanner, modeSwitch: modeSwitch,
    about: about,
    projectSelector: projectSelector,
    projects: function () { return roleNotice() + filterRole(projects()); },
    setComparisonFilter: function (v) { cmpFilter = CATEGORIES.indexOf(v) >= 0 ? v : "all"; },
    setProjectContext: setProjectContext,
    projectIdentifier: projectIdentifier,
    storedLatest: storedLatest,
    onboard: onboard,
    overview: function () { return roleNotice() + filterRole(overview() + (global.PMIOperations ? global.PMIOperations.page("Overview") : "")); },
    model: guarded("Model Intelligence", model),
    explore: function () { return !A.activeProject() ? roleNotice() + noActive("Spatial View") : roleNotice() + filterRole(explore()); }, exploreContext: exploreContext,
    construction: function (sel) { return guarded("Construction Intelligence", function () { return construction(sel); })(); },
    predictive: guarded("Predictive Intelligence", predictive),
    decision: function (sel) { return guarded("Decision Intelligence", function () { return decision(sel); })(); },
    pm: function (sel) { return guarded("Project Management", function () { return pm(sel); })(); },
    noActive: noActive,
    esc: esc
  };
})(window);
