/* PMI standalone frontend - shell (checkpoint 3): routing, one active project, onboarding, forms, IFC identity. */
(function (global, doc) {
  "use strict";

  var A = global.PMIAdapters;
  var R = global.PMIRender;

  var WORKSPACES = {
    overview: R.overview,
    model: R.model,
    spatial: R.explore,
    construction: function () { return R.construction(selectedActivity); },
    predictive: R.predictive,
    decision: function () { return R.decision(selectedActivity); },
    raci: raciPage,
    pm: function () { return R.pm(selectedActivity); }
  };
  var TITLES = {
    overview: "Overview", spatial: "Spatial View", model: "Model Intelligence", construction: "Construction Intelligence",
    predictive: "Predictive Intelligence", decision: "Decision Intelligence", pm: "Project Management", raci: "Responsibilities (RACI)",
    projects: "Your projects", onboard: "New project", about: "About PMI"
  };
  // Fields each onboarding step stores (the form posts the same names).
  var STEP_FIELDS = {
    1: ["name", "location", "typology", "ribaStage"],
    2: ["startDate", "completionDate", "budget", "currency", "milestones"],
    3: ["priority", "environmentalTargets", "constraints"],
    4: ["projectManager", "architect", "engineer", "contractor", "client"]
  };

  var current = "spatial";
  var selectedActivity = "A1";
  var onboardStep = 1;
  var flash = "";
  var shownFlash = ""; // the message on screen, kept when the saved results arrive a moment later
  var flashHtml = ""; // finished HTML from render.js only, never user or server text

  // A refused selection. R.selectionMessage(code) returns finished HTML: a readable explanation, with the code in <details>.
  // Without it the code itself is shown, so a refusal is never hidden.
  function selectionRefusal(code) {
    var html = typeof R.selectionMessage === "function" ? R.selectionMessage(code) : "";
    return html || "<p>" + (code ? "Reason: " + R.esc(code) : "The server did not answer.") + "</p>";
  }

  function setTitle(key) {
    doc.title = "PMI. \u2014 " + TITLES[key];
  }

  function renderBanner() {
    var on = A.state.illustrative;
    // The illustrative schedule belongs to projects that exist only in this browser.
    var own = A.activeProject(), box = doc.getElementById("source-banner"), modes = doc.getElementById("mode-switch");
    if (modes && R.modeSwitch) modes.innerHTML = R.modeSwitch();
    box.hidden = !!own && own.source === "backend" && !on;
    box.innerHTML =
      '<label class="demo-toggle"><input type="checkbox" id="illustrative-toggle"' + (on ? " checked" : "") + "> " +
      "Show illustrative demonstration data</label>" +
      '<span class="banner-note">' + (on ? "Illustrative schedule data is shown only as HYPOTHETICAL, on Construction Intelligence (Gantt). It is not a project result." :
        "Showing only the active project's records.") + "</span>";
    var sel = doc.getElementById("role");
    if (sel && sel.value !== A.state.role) sel.value = A.state.role;
  }

  function renderSelector() {
    var slot = doc.getElementById("project-slot");
    if (slot) slot.innerHTML = R.projectSelector();
  }

  function showLanding(explore) {
    doc.getElementById("landing-screen").hidden = false;
    doc.getElementById("app-screen").hidden = true;
    doc.title = "PMI. \u2014 Building connections.";

    if (global.PMIIntro) global.PMIIntro.measure();
    if (explore) {
      doc.getElementById("explore").scrollIntoView();
    } else {
      global.scrollTo(0, 0);
    }
  }

  // Keep view preferences only, never cached programme or model results.
  var viewKey = null, comparisonViews = new Map(), changeFilter = "all", spatialSeen = {};
  function restoreComparisonView() {
    var c = A.compareLast();
    var key = c && c.body && c.body.assessment_id ? c.project + "|" + c.body.assessment_id : null;
    if (viewKey === key) return;
    if (viewKey) comparisonViews.set(viewKey, { selectedActivity, cmpMode, cmpUnchanged, changeFilter });
    var saved = comparisonViews.get(key);
    selectedActivity = saved ? saved.selectedActivity : null;
    cmpMode = saved ? saved.cmpMode : "baseline";
    cmpUnchanged = saved ? saved.cmpUnchanged : "dim";
    changeFilter = saved ? saved.changeFilter : "all";
    R.setComparisonFilter(changeFilter);
    viewKey = key;
  }
  function show(key) {
    var isPage = key === "projects" || key === "onboard" || key === "about";
    if (!isPage && !WORKSPACES[key]) key = "spatial";
    current = key;
    doc.getElementById("landing-screen").hidden = true;
    doc.getElementById("app-screen").hidden = false;
    setTitle(key);
    if (global.PMIIntro) global.PMIIntro.measure();
    doc.querySelectorAll('nav.tabs [role="tab"]').forEach(function (b) {
      var sel = b.getAttribute("data-tab") === key;
      b.setAttribute("aria-selected", sel ? "true" : "false");
      b.classList.toggle("active", sel);
    });
    if (!isPage || key === "projects" && A.activeProject() && A.activeProject().source === "backend") ensureComparisonContext(); // every workspace reads the same comparison; its state is set before the page is drawn
    restoreComparisonView();
    if (key === "spatial" && viewKey && !spatialSeen[viewKey]) { spatialSeen[viewKey] = true; cmpMode = "revised"; } // Spatial View opens on the revised model once per comparison; the choice is then kept
    var body;
    if (key === "projects") body = R.projects();
    else if (key === "onboard") body = R.onboard(onboardStep);
    else if (key === "about") body = R.about();
    else body = WORKSPACES[key]();
    if (!isPage) body = R.modeBanner() + body;
    var notice = flash ? '<p class="flash" role="status">' + R.esc(flash) + "</p>" : "";
    if (flashHtml) notice += '<div class="flash" role="status">' + flashHtml + "</div>";
    shownFlash = flash;
    flash = flashHtml = "";
    doc.getElementById("workspace").innerHTML = notice + body;
    renderSelector();
    renderBanner();
    mountViewer(key);
    if (inModelView(key)) { ensureStoredHistory(); ensureSavedList(); ensureRevisionMeshes(); mountComparison(); }
    else disposeComparison();
    mountRevisionViews();
    var note = doc.getElementById("storage-note");
    if (note && typeof R.storageNote === "function") note.innerHTML = R.storageNote(); // where this project's data is kept
    if (global.PMISpatial) global.PMISpatial.sync(key);
    if (location.hash !== "#" + key) history.replaceState(null, "", "#" + key);
  }

  // Visualization-only model view (js/viewer.js). Mounted only on the Model workspace; the viewer itself fails closed.
  function mountViewer(key) {
    if (key !== "model" || !global.PMIViewer) return;
    var slot = doc.getElementById("model-viewer");
    if (slot) global.PMIViewer.mount(slot);
  }
  doc.addEventListener("pmi-viewer-ready", function () { mountViewer(current); });

  // Stored-pair architectural view (js/cmp_viewer.js). Mounts only for a completed comparison reply. Every mesh is validated
  // against the saved assessment (project, side, revision, units, indices) before drawing; a failure draws nothing.
  var cmpView = null;
  var cmpModule = null;
  var cmpPrepared = null;
  var cmpMode = "baseline";
  var cmpUnchanged = "dim";
  var cmpWarnings = null;
  function escText(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch];
    });
  }
  function disposeComparison() {
    if (cmpView) { cmpView.dispose(); cmpView = null; }
    cmpPrepared = null;
  }
  // The stored revisions for the active project load when the Model workspace opens, so the stored cards and the comparison
  // selectors show the authoritative revisions without a second upload or a manual reload.
  // Offset that places the revised model beyond the baseline model's largest x, plus a margin. Computed from the validated meshes only.
  function sideOffsetFor(prepared) {
    var bLo = Infinity, bHi = -Infinity, rLo = Infinity;
    (prepared.baseline || []).forEach(function (it) {
      (it.mesh.vertices || []).forEach(function (v) { if (v[0] < bLo) bLo = v[0]; if (v[0] > bHi) bHi = v[0]; });
    });
    (prepared.revised || []).forEach(function (it) {
      (it.mesh.vertices || []).forEach(function (v) { if (v[0] < rLo) rLo = v[0]; });
    });
    if (!isFinite(bLo) || !isFinite(rLo)) return 1;
    var span = bHi - bLo;
    return Math.max(0, bHi - rLo) + 0.1 * span + 1;
  }
  // Per-revision geometry, drawn with the existing viewer on each stored card (visualisation only; no change colouring).
  // The reply's own shape is checked here: status ok, project_id and revision_id as requested, role as requested, faces and vertices valid.
  var revViews = { baseline: null, revised: null };
  function revisionScene(body, pid, rid, role) {
    if (!body || body.status !== "ok" || body.project_id !== pid || body.revision_id !== rid || body.role !== role) return null;
    if (!body.meshes || typeof body.meshes !== "object") return null;
    var items = [];
    var ok = Object.keys(body.meshes).every(function (gid) {
      var m = body.meshes[gid];
      if (!m || !Array.isArray(m.vertices) || !Array.isArray(m.faces)) return false;
      var vOk = m.vertices.every(function (v) { return Array.isArray(v) && v.length === 3 && v.every(function (x) { return typeof x === "number" && isFinite(x); }); });
      var fOk = m.faces.every(function (f) { return Array.isArray(f) && f.length === 3 && f.every(function (i) { return Number.isInteger(i) && i >= 0 && i < m.vertices.length; }); });
      if (!vOk || !fOk) return false;
      items.push({ globalId: gid, side: role, category: "revision_geometry", color: "#8a9bb0", mesh: { vertices: m.vertices, faces: m.faces } });
      return true;
    });
    return ok ? items : null;
  }
  // Fit model on a stored revision card: frames the drawn geometry again (visualisation only; no geometry change).
  doc.addEventListener("click", function (e) {
    var t = e.target;
    var fitRole = t && t.getAttribute ? t.getAttribute("data-rev-fit") : null;
    if (fitRole && revViews[fitRole] && revViews[fitRole].view) revViews[fitRole].view.fit();
  });
  function disposeRevView(role) {
    if (revViews[role]) { try { revViews[role].view.dispose(); } catch (e) { /* the view is gone */ } revViews[role] = null; }
  }
  // Draws the latest stored revision of each role into its card slot, from its mesh reply. Views are replaced when a card is re-rendered.
  function mountRevisionViews() {
    var pid = R.projectIdentifier();
    ["baseline", "revised"].forEach(function (role) {
      var host = doc.getElementById("rev-viewer-" + role);
      var rec = revViews[role];
      if (!host || current !== "model") { disposeRevView(role); return; }
      var rv = R.storedLatest ? R.storedLatest(role) : null;
      var mr = rv ? A.revisionMeshLast(pid, rv.revision_id) : null;
      // A pending, failed or refused reply must not leave the previous geometry on screen; the card states its own state.
      if (!mr || mr.http !== 200) { disposeRevView(role); if (host) host.textContent = ""; return; }
      if (rec && rec.host === host && rec.key === rv.revision_id) return; // already drawn in this card
      disposeRevView(role);
      var loader = cmpModule ? Promise.resolve(cmpModule) : import("./cmp_viewer.js").then(function (m) { cmpModule = m; return m; });
      loader.then(function (M) {
        if (doc.getElementById("rev-viewer-" + role) !== host) return; // the card was re-rendered meanwhile
        var items = revisionScene(mr.body, pid, rv.revision_id, role);
        if (!items) { host.innerHTML = '<p class="warning" role="alert">The stored ' + escText(role) + " geometry was refused by the viewer check. Nothing is drawn.</p>"; return; }
        host.textContent = "";
        var view = M.createView(host, {});
        view.setScene({ baseline: role === "baseline" ? items : [], revised: role === "revised" ? items : [] }, role);
        revViews[role] = { view: view, host: host, key: rv.revision_id };
      }).catch(function () { host.innerHTML = '<p class="warning" role="alert">The viewer could not load. Nothing is drawn.</p>'; });
    });
  }
  // The per-revision mesh reply is requested once for each stored revision of the active project (visualisation only; counted on the cards).
  function ensureRevisionMeshes() {
    var pid = R.projectIdentifier();
    if (!A.ifcLive() || !A.validIfcProjectId(pid)) return;
    var h = A.ifcHistoryLast();
    if (!h || h.project !== pid || !h.body || !h.body.history || !Array.isArray(h.body.history.revisions)) return;
    h.body.history.revisions.forEach(function (r) {
      if (!r || !r.revision_id) return;
      if (A.revisionMeshLast(pid, r.revision_id)) return; // already requested; a failed reply is kept, not retried in a loop
      A.ifcRevisionMesh(pid, r.revision_id).then(function () { if (inModelView(current)) show(current); });
    });
  }
  // The saved-comparison list is requested for the same project context as the rest of the Model store (after reload too).
  function ensureSavedList() {
    if (!A.compareLive()) return;
    var pid = R.projectIdentifier();
    if (!pid) return;
    var l = A.compareList();
    if (l && l.project === pid) return; // already requested for this project; a failed reply is kept, not retried in a loop
    A.compareSavedList(pid).then(function () { if (inModelView(current)) show(current); });
  }
  function ensureStoredHistory() {
    if (!A.ifcLive()) return;
    var pid = R.projectIdentifier(); // the single Model store project context
    if (!pid) return;
    var h = A.ifcHistoryLast();
    if (h && h.project === pid) return; // already requested for this project; a failed reply is kept, not retried in a loop
    A.ifcHistory(pid).then(function () { if (inModelView(current)) show(current); });
  }
  // Used by the guided import (intake.js): the same steps as after an upload from a model card.
  R.showPage = function (key) { if (current === key) show(key); }; // draws a page again only while it is open
  A.compareStoredPair = function (pid) { return autoCompareStored(pid).then(function () { if (R.projectIdentifier() === pid) show(current); }); };
  // After a revised IFC is stored, the comparison of the latest stored baseline and that revision starts automatically (no manual selection).
  // The pair comes from GET latest-pair (backend 93): the baseline and the revision uploaded after it. The route has no "status" key,
  // so the reply is read by "ok" and by its revision objects. REVISED_REQUIRED or BASELINE_REQUIRED means no comparison is started.
  function autoCompareStored(pid) {
    return A.ifcLatestPair(pid).then(function (res) {
      var b = res && res.body;
      if (!b || res.http !== 200 || b.ok !== true) return null;
      if (!b.baseline || !b.revised || !b.baseline.revision_id || !b.revised.revision_id) return null;
      return A.compareRevisions(pid, b.baseline.revision_id, b.revised.revision_id).then(function () { return loadImpactFor(); });
    });
  }
  // Keeps every Model store project field equal as the user types, so upload, history and comparison read one identifier.
  var MODEL_PROJECT_FORMS = ["compare-form", "ifc-history-form"];
  doc.addEventListener("input", function (e) {
    var t = e.target;
    if (!t || t.name !== "project" || !t.form || MODEL_PROJECT_FORMS.indexOf(t.form.id) < 0) return;
    R.setProjectContext(t.value);
    var fields = doc.querySelectorAll('input[name="project"]');
    for (var i = 0; i < fields.length; i++) {
      if (fields[i] !== t && fields[i].form && MODEL_PROJECT_FORMS.indexOf(fields[i].form.id) >= 0) fields[i].value = t.value;
    }
  });
  // Downstream states for the current comparison only. A missing or refused reply is kept as such, never filled in.
  async function switchComparison(project, assessment) {
    if (!assessment || project !== R.projectIdentifier() || A.switching()) return;
    var request = A.activateComparison(project, assessment);
    doc.querySelectorAll("[data-comparison-switch]").forEach(s => { s.disabled = true; });
    var activated = await request;
    if (activated.superseded || project !== R.projectIdentifier()) return;
    if (!activated.ok) {
      flash = activated.error === "GENERATION_ALREADY_RUNNING" ? "Wait for generation to finish before switching." : activated.error === "COMPARISON_NOT_ACTIVATABLE" ? "This comparison no longer matches the stored IFC files, so it was not opened. Nothing was deleted." : "This comparison cannot be activated. Reload the server list.";
      return show(current);
    }
    var version = contextTried[project] = A.storedGeneration();
    disposeComparison();
    flash = shownFlash = flashHtml = "";
    A.setEvidenceState(project, "LOADING");
    show(current);
    var loaded = await A.compareLoadSaved(project, assessment);
    if (version !== A.storedGeneration() || project !== R.projectIdentifier()) return;
    if (loaded.http === 201) await loadImpactFor();
    if (version !== A.storedGeneration() || project !== R.projectIdentifier()) return;
    A.setEvidenceState(project, loaded.http === 201 ? "READY" : "FAILED");
    if (loaded.http !== 201) flash = "The active comparison could not be loaded. Reload to try again.";
    show(current);
  }
  // Never navigate or replace another workspace for a background graph reply.
  A.graphChanged = function () {
    if (current !== "predictive") return;
    var slot = doc.getElementById("change-graph");
    if (slot) slot.innerHTML = R.changeGraph();
  };
  var raciUi = {};
  function raciPage() {
    var c = A.compareLast();
    if (raciUi.comparison !== c) raciUi = { comparison: c, level: "requirement_type", open: null, name: "" };
    if (c && c.http === 201 && c.body?.assessment_id && !A.raciState() && A.evidenceState() !== "LOADING")
      A.raciLoad(c.project, c.body.assessment_id);
    return R.raci(raciUi);
  }
  function refreshRaci() {
    var slot = doc.getElementById("raci-content");
    if (current !== "raci" || !slot || raciUi.comparison !== A.compareLast()) return;
    var scroller = slot.querySelector(".raci-scroll");
    var focus = doc.activeElement, key = focus && slot.contains(focus) && focus.id;
    if (scroller) raciUi.position = { top: scroller.scrollTop, left: scroller.scrollLeft, key };
    var position = raciUi.position;
    slot.innerHTML = R.raciContent(raciUi);
    var next = slot.querySelector(".raci-scroll");
    if (next && position) {
      next.scrollTop = position.top;
      next.scrollLeft = position.left;
      if (position.key) doc.getElementById(position.key)?.focus({ preventScroll: true });
      raciUi.position = null;
    }
  }
  A.raciChanged = refreshRaci;
  function saveRaci(row, role, status, basis) {
    var name = doc.getElementById("raci-name"), message = doc.getElementById("raci-message");
    if (!name || !row || A.raciState()?.saving) return;
    if (!/\p{L}{2}/u.test(name.value.trim())) {
      message.textContent = "Enter your name before saving. Use at least two consecutive letters.";
      name.focus();
      return;
    }
    if (!role && (basis.length < 10 || row.review_status === status)) {
      message.textContent = "Choose a different review status and enter a reason of at least 10 characters.";
      return;
    }
    message.textContent = "Saving…";
    raciUi.name = name.value.trim();
    return A.raciSave(row, role, raciUi.name, status, basis);
  }
  doc.addEventListener("input", function (event) {
    if (event.target.id === "raci-name") raciUi.name = event.target.value;
  });
  doc.addEventListener("click", function (event) {
    var button = event.target.closest("[data-raci-level], [data-raci-row]");
    if (current !== "raci" || !button) return;
    var state = A.raciState(), b = state && state.body;
    if (!b || state.saving) return;
    if (button.dataset.raciLevel) {
      raciUi.level = button.dataset.raciLevel;
      raciUi.open = null;
      refreshRaci();
      doc.querySelector('#raci-content [aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    }
    var row = b.rows[button.dataset.raciRow];
    if (button.hasAttribute("data-raci-role")) return saveRaci(row, b.roles[button.dataset.raciRole]);
    raciUi.open = raciUi.open === row.item_key ? null : row.item_key;
    refreshRaci();
    var region = doc.querySelector(".raci-scroll");
    if (region && raciUi.open) region.scrollLeft = 0;
  });
  function generationChanged(finished) {
    if (finished && current === "raci") refreshRaci();
    renderSelector();
    if (finished && A.scheduleBasis() === "concrete" && ["overview", "construction", "predictive", "decision", "pm"].includes(current)) {
      show(current);
    } else {
      if (R.intake) R.intake.tick(); // the import page shows the steps of a run
      if (R.programmeVersions) R.programmeVersions.draw(); // so does the list of programmes
    }
  }
  R.generationChanged = generationChanged;
  function loadImpactFor() {
    var c = A.compareLast();
    if (!c || c.http !== 201 || !c.body || !c.body.assessment_id) { A.setCompareImpact(null); return Promise.resolve(); }
    // The information-intelligence read follows the downstream states for the same comparison (read only; nothing is submitted).
    return A.compareImpact(c.project, c.body.assessment_id).then(function (r) { if (A.compareLast() === c) A.setCompareImpact(r); })
      .then(function () {
        if (A.compareLast() !== c || typeof A.ifcInformationIntelligence !== "function") return null; // adapter missing in this build: nothing requested
        return A.ifcInformationIntelligence(c.project, c.body.assessment_id);
      })
      .then(function () {
        if (A.compareLast() !== c || typeof A.schedulingRead !== "function") return null;
        return Promise.all([A.quantitiesRead(c.project, c.body.assessment_id), A.schedulingRead(c.project, c.body.assessment_id),
          A.concreteRead(c.project, c.body.assessment_id), A.generationRead(c.project, c.body.assessment_id, generationChanged)]).then(function () {
          if (A.compareLast() !== c) return null;
          // RC15: with no programme at all (none generated, none imported) the register cannot exist. The same answer is recorded without a request that would end in a 404.
          var g = A.generationLast && A.generationLast(), none = g && g.body && Array.isArray(g.body.programmes) && g.body.programmes.length === 0 && typeof A.activitiesNone === "function";
          return none ? A.activitiesNone(c.project, c.body.assessment_id) : A.activitiesRead(c.project, c.body.assessment_id);
        });
      });
  }
  // Every workspace reads the same stored comparison. After a refresh the saved comparison of the latest stored pair is opened once;
  // nothing is recomputed, and no comparison is started here.
  // Clearing the results (a project is made active, or its revisions change) starts a new attempt.
  var contextTried = {};
  function ensureComparisonContext() {
    var pid = R.projectIdentifier();
    if (!pid || !A.ifcLive() || !A.compareLive() || contextTried[pid] === A.storedGeneration()) return;
    var c = A.compareLast();
    if (c && c.project === pid) return;
    // Model Intelligence requests the history and the saved list itself. Wait for both replies there: a second request for the same
    // data would replace the first one, and the two would keep redrawing the page.
    var h = A.ifcHistoryLast(), sl = A.compareList();
    var ready = h && h.project === pid && h.body && sl && sl.project === pid;
    if (inModelView(current) && !ready) {
      var replied = function (r) { return r && r.project === pid && !r.pending; };
      A.setEvidenceState(pid, (replied(h) && !h.body) || (replied(sl) && !sl.body) ? "FAILED" : "LOADING");
      return;
    }
    contextTried[pid] = A.storedGeneration();
    A.setEvidenceState(pid, "LOADING");
    var failed = false;
    (ready ? Promise.resolve() : A.ifcHistory(pid).then(function () { return A.compareSavedList(pid); })).then(function () { return A.ifcLatestPair(pid); }).then(function (pair) {
      var b = pair && pair.body, last = A.compareList(), l = last && last.project === pid && last.body && last.body.assessments;
      if (!b || b.ok !== true || !b.baseline || !b.revised || !Array.isArray(l)) { failed = !b || pair.http !== 200 || !Array.isArray(l); return null; }
      var hit = l.filter(function (x) { return x.baseline === b.baseline.revision_id && x.revised === b.revised.revision_id; })
        .sort(function (x, y) { return (y.has_results === true) - (x.has_results === true) || (x.computed_utc < y.computed_utc ? 1 : -1); })[0]; // the one that carries results first
      if (!hit || R.projectIdentifier() !== pid || A.compareLast()) return null;
      return A.compareLoadSaved(pid, hit.assessment_id).then(function () { failed = !A.compareLast() || A.compareLast().http !== 201; return loadImpactFor(); });
    }).catch(function () { failed = true; }).then(function () {
      if (R.projectIdentifier() !== pid) return;
      A.setEvidenceState(pid, failed ? "FAILED" : "READY");
      flash = flash || shownFlash;
      show(current);
    });
  }
  // Selecting a model element highlights its row in the change table; GlobalIds match exactly (case-sensitive).
  function inModelView(k) { return k === "model" || k === "spatial"; } // Explore draws the same comparison view as the Model page
  function selectRowByGlobalId(gid) {
    var ctx = doc.getElementById("explore-context"); if (ctx && R.exploreContext) ctx.innerHTML = R.exploreContext(gid);
    var rows = doc.querySelectorAll("[data-global-id]");
    Array.prototype.forEach.call(rows, function (el) { el.classList.remove("cmp-selected"); });
    Array.prototype.forEach.call(rows, function (el) {
      if (el.getAttribute("data-global-id") === gid) { el.classList.add("cmp-selected"); el.scrollIntoView({ block: "nearest" }); }
    });
  }
  function mountComparison() {
    var host = doc.getElementById("cmp-viewer");
    var c = A.compareLast();
    if (!host || !c || c.held || c.local_refusal || c.http !== 201 || !c.body || !c.body.result) { disposeComparison(); return; }
    var controls = doc.getElementById("cmp-view-form");
    if (controls) {
      controls.elements.mode.value = cmpMode;
      controls.elements.unchanged.value = cmpUnchanged;
    }
    var assessment = c.body.assessment_id, project = c.project, rows = c.body.result.rows;
    if (cmpView && cmpView.assessment === assessment && cmpView.host === host) return; // already drawn for this comparison
    disposeComparison();
    host.textContent = "Loading the architectural models for this comparison.";
    var loader = cmpModule ? Promise.resolve(cmpModule) : import("./cmp_viewer.js").then(function (m) { cmpModule = m; return m; });
    var sideRid = { baseline: c.body.baseline && c.body.baseline.revision_id, revised: c.body.revised && c.body.revised.revision_id };
    Promise.all([loader, A.compareMesh(project, assessment, "baseline"), A.compareMesh(project, assessment, "revised")]).then(function (all) {
      var M = all[0];
      var replies = { baseline: all[1], revised: all[2] };
      if (!inModelView(current) || doc.getElementById("cmp-viewer") !== host) return; // the user has moved on
      var meshes = {}, failed = null;
      Object.keys(replies).forEach(function (side) {
        var rep = replies[side];
        if (rep.held) { failed = side + " mesh: not available in this build."; return; }
        if (rep.local_refusal) { failed = side + " mesh: request refused before sending (" + rep.local_refusal + ")."; return; }
        if (rep.http !== 200 || !rep.body) {
          var code = rep.body && rep.body.reason_code ? rep.body.reason_code : (rep.body && rep.body.error ? rep.body.error : "NO_REASON_GIVEN");
          failed = side + " mesh not loaded (HTTP " + rep.http + "): " + code + ".";
          return;
        }
        var v = M.validateMeshPayload(rep.body, { assessment_id: assessment, project_id: project, side: side, revision_id: sideRid[side] });
        if (!v.ok) { failed = side + " mesh refused: " + v.reason + "."; return; }
        meshes[side] = rep.body;
      });
      if (failed) {
        host.innerHTML = '<p class="warning" role="alert">' + escText(failed) + " Nothing is drawn.</p>";
        return;
      }
      cmpPrepared = M.prepareScene(rows, meshes);
      host.textContent = "";
      // Side-by-side: the revised model is moved clear of the baseline along x, for viewing only. No geometry is changed.
      var view = M.createView(host, { sideOffset: sideOffsetFor(cmpPrepared), onSelect: function (p) { selectRowByGlobalId(p.globalId); } });
      view.assessment = assessment;
      view.host = host;
      view.setUnchanged(cmpUnchanged);
      view.setScene(cmpPrepared, cmpMode);
      cmpView = view;
    }).catch(function () {
      host.innerHTML = '<p class="warning" role="alert">The architectural view could not be loaded. Nothing is drawn.</p>';
    });
  }
  // View controls: mode and unchanged-element display only. Nothing is sent or stored.
  doc.addEventListener("change", function (e) {
    var t = e.target;
    if (!t || !t.form || t.form.id !== "cmp-view-form") return;
    if (t.name === "mode") cmpMode = t.value;
    if (t.name === "unchanged") cmpUnchanged = t.value;
    if (cmpView && cmpPrepared) {
      cmpView.setUnchanged(cmpUnchanged);
      cmpView.setScene(cmpPrepared, cmpMode);
    }
  });

  // Navigate to a workspace key. Changing the hash re-enters the router; the same key re-renders.
  function go(key) {
    if (location.hash.slice(1) === key) return show(key);
    location.hash = key;
  }

  function formData(form) {
    var f = new FormData(form), o = {};
    f.forEach(function (v, k) { if (k !== "file") o[k] = String(v || "").trim(); });
    return o;
  }

  // Loads PG-BASE from the read-only backend route. Only a verified "available" record is stored.
  function loadBackendBaseline() {
    return fetch("v1/programme-baseline/PG-BASE", { method: "GET", credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .catch(function () { return null; })
      .then(function (rec) {
        if (!rec) {
          flash = "Baseline endpoint not reachable or returned no data. Nothing is loaded or substituted.";
        } else {
          var res = A.setBackendBaseline(rec);
          flash = res.ok ? "Backend baseline PG-BASE loaded: HYPOTHETICAL, NOT APPROVED. Start and finish times are NOT ASSESSED." : res.reason;
          if (res.ok) return fetchServerRevisions().then(function () { show("pm"); });
        }
        show("pm");
      });
  }

  // Read-only: saved programme drafts for the loaded baseline (GET v1/programme-revisions). Nothing is written.
  function fetchServerRevisions() {
    var bbNow = A.backendBaseline();
    if (!bbNow) return Promise.resolve();
    var q = "v1/programme-revisions?baseline=" + encodeURIComponent(bbNow.programme_id) +
      (bbNow.project_id ? "&project_id=" + encodeURIComponent(bbNow.project_id) : "");
    return fetch(q, { method: "GET", credentials: "same-origin", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { http: r.status, body: j }; }); })
      .catch(function () { return { http: 0, body: null }; })
      .then(function (res) { A.setServerRevisions(res); });
  }

  // The first saved step creates the active server project before any IFC upload.
  var pendingProjectCreation = null;
  function saveOnboardStep(form) {
    var step = parseInt(form.getAttribute("data-step"), 10);
    var o = formData(form), data = {};
    STEP_FIELDS[step].forEach(function (k) { if (o[k] !== undefined) data[k] = o[k]; });
    // Do not create an empty project just by navigating Back on a blank first step.
    var typed = Object.keys(data).some(function (k) { return k !== "currency" && data[k]; });
    if (A.activeProject()) {
      A.saveStep(step, data);
      return Promise.resolve(step);
    }
    if (step !== 1 || !typed || !data.name || !data.name.trim()) return Promise.resolve(null);
    if (pendingProjectCreation) return pendingProjectCreation;
    pendingProjectCreation = A.ifcCreateProject(data.name.trim()).then(function (created) {
      if (!created.ok) {
        var notice = doc.getElementById("project-create-notice");
        if (!notice) {
          notice = doc.createElement("p");
          notice.id = "project-create-notice";
          notice.setAttribute("role", "alert");
          form.prepend(notice);
        }
        notice.textContent = "Project could not be created (" + created.reason + ").";
        return null;
      }
      A.saveStep(step, data);
      return step;
    }).finally(function () { pendingProjectCreation = null; });
    return pendingProjectCreation;
  }

  doc.addEventListener("click", function (e) {
    var t = e.target;
    if (!t.closest) return;
    var tab = t.closest('nav.tabs [role="tab"]');
    if (tab) { go(tab.getAttribute("data-tab")); return; }

    if (t.closest("[data-open-graph]")) {
      e.preventDefault();
      show("predictive");
      openEvidence();
      var graph = doc.getElementById("change-graph");
      if (graph) { graph.focus(); graph.scrollIntoView({ block: "start" }); }
      return;
    }
    var goTo = t.closest("[data-goto]");
    if (goTo) { go(goTo.getAttribute("data-goto")); return; }

    var role = t.closest("[data-role]");
    if (role) { A.setRole(role.getAttribute("data-role")); show(current); return; }

    var pick = t.closest("[data-select]");
    if (pick) { A.setActive(pick.getAttribute("data-select")); return go("spatial"); }

    // Server project list and binding. Identities come from GET v1/ifc/projects only; binding clears every stored result first.
    var openBackend = t.closest("[data-backend-open]");
    if (openBackend) {
      var bound = A.bindBackendProject(openBackend.getAttribute("data-backend-open"));
      flash = bound.ok ? "Active project set to the server project. Every workspace now shows it." :
        "The server does not list that project. Nothing was bound.";
      if (bound.ok) ensureComparisonContext(); // the saved results load now, whichever page is open
      if (bound.ok && current === "projects") return go("spatial"); // choosing a project on Your projects opens its Spatial View
      return show(current);
    }

    var action = t.closest("[data-action]");
    if (action) {
      var what = action.getAttribute("data-action");
      if (what === "load-backend-projects") { return A.ifcProjects().then(function () { show(current); }); }
      if (what === "ii-load-synthetic") { loadSyntheticIi(); return; }
      if (what === "export-programme" || what === "export-decision") {
        var kind = what.slice(7), record = R.exportRecord(kind);
        if (!record) { flash = "No current programme available for export."; return show(current); }
        var link = doc.createElement("a");
        link.href = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: "application/json" }));
        link.download = "PMI-" + kind + "-draft.json"; // the approval status is inside the record
        link.click();
        global.setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
        return;
      }
      if (what === "schedule-basis") { A.setScheduleBasis(action.getAttribute("data-basis")); selectedActivity = null; return show(current); }
      if (what === "set-mode") { A.setMode(action.getAttribute("data-mode")); return show(current); }
      if (what === "new-project") { A.clearActive(); onboardStep = 1; return go("onboard"); }
      if (what === "edit-project") { onboardStep = 1; return go("onboard"); }
      if (what === "start-programme") { A.startProgramme(); return show("pm"); }
      if (what === "load-backend-baseline") { return loadBackendBaseline(); }
      if (what === "refresh-revisions") { return fetchServerRevisions().then(function () { show("pm"); }); }
      if (what === "back" || what === "draft") {
        var form = doc.getElementById("onboard-form");
        if (!form) return;
        return saveOnboardStep(form).then(function (saved) {
          if (saved === null) return;
          if (what === "draft") flash = "Project created or updated. Setup details saved in this browser.";
          else onboardStep = Math.max(1, onboardStep - 1);
          show("onboard");
        });
      }
    }

    var bar = t.closest("[data-activity]");
    if (bar) {
      selectedActivity = bar.getAttribute("data-activity");
      // Keep scroll position, focus and unsent form data when comparing dated rows.
      var panel = bar.closest(".panel");
      if (panel && panel.querySelector(".gantt-dated") && panel.querySelector(".activity-detail")) {
        panel.querySelectorAll(".gantt-dated [data-activity]").forEach(function (row) {
          var active = row.getAttribute("data-activity") === selectedActivity;
          row.classList.toggle("selected", active);
          row.setAttribute("aria-pressed", String(active));
        });
        var detail = panel.querySelector(".activity-detail");
        detail.setAttribute("aria-live", "polite");
        detail.innerHTML = R.activityDetails(selectedActivity);
        return;
      }
      // Redraw in place: a bar can be chosen on any workspace that shows the programme.
      var y = global.scrollY;
      show(current === "pm" || current === "decision" ? current : "construction");
      global.scrollTo(0, y);
      return;
    }
  });

  doc.addEventListener("input", function (e) {
    if (e.target && e.target.id === "project-search") {
      var q = e.target.value.trim().toLowerCase();
      doc.querySelectorAll(".project-card").forEach(function (card) {
        var hit = !q || (card.getAttribute("data-search") || "").indexOf(q) >= 0;
        card.parentNode.hidden = !hit;
      });
    }
  });

  // Graph: choosing a node, and moving between the graph and the page that owns the record.
  function openEvidence() { var d = doc.getElementById("pi-evidence"); if (d) d.open = true; }
  function drawGraph(id, focus) {
    var slot = doc.getElementById("change-graph"), g = A.comparisonGraph(), key = g && g.body && g.body.graph_key;
    if (!slot || !key) return;
    R.graphChoose(id, key);
    slot.innerHTML = R.changeGraph(focus || (/^(Activity|RecoveryAlternative):/.test(id || "") ? id : null), null, key);
  }
  function showInGraph(id) {
    if (R.predictiveModes) R.predictiveModes.reset();
    go("predictive");
    global.setTimeout(function () { openEvidence(); drawGraph(id); var s = doc.getElementById("change-graph"); if (s) { s.scrollIntoView({ block: "start" }); s.focus({ preventScroll: true }); } }, 60);
  }
  function openFromGraph(kind, value) {
    if (kind === "activity") { selectedActivity = value; go("construction"); }
    if (kind === "option") go("decision");
    if (kind === "change") { R.setComparisonFilter(value.toLowerCase()); go("model"); }
    if (kind === "requirement") go(R.raci ? "raci" : "pm");
    global.setTimeout(function () {
      if (kind === "requirement") { if (current === "raci") { raciUi.level = "requirement_type"; raciUi.open = value; refreshRaci(); } return; }
      if (kind === "activity" && doc.getElementById("pi-detail")) { R.insight.pick(value, true); return R.insight.jump("pi-detail"); }
      var card = kind === "option" && Array.from(doc.querySelectorAll("[data-strategy-card]")).find(function (c) { return c.dataset.strategyCard === value; });
      if (card) { card.tabIndex = -1; card.scrollIntoView({ block: "center" }); return card.focus({ preventScroll: true }); }
      var n = kind === "activity" ? doc.querySelector(".activity-detail") : kind === "option" ? Array.from(doc.querySelectorAll('#recovery-select-form input[name="strategy_id"]')).find(function (i) { return i.value === value; }) : null;
      if (!n) return;
      if (kind === "option" && !n.disabled) n.click();
      (n.closest("article") || n).scrollIntoView({ block: "center" });
    }, 80);
  }
  function graphAction(t) {
    var n = t.closest && t.closest("[data-net], [data-net-element], [data-graph-open], [data-graph-show]");
    if (!n) return false;
    if (n.hasAttribute("data-graph-show")) showInGraph(n.getAttribute("data-graph-show"));
    else if (n.hasAttribute("data-graph-open")) openFromGraph(n.getAttribute("data-graph-open"), n.getAttribute("data-value"));
    else if (n.hasAttribute("data-net-element")) { drawGraph(R.graphChosen().id, n.getAttribute("data-net-element")); var f = doc.getElementById("graph-focus"); if (f) f.focus(); }
    else {
      var id = n.getAttribute("data-net");
      if (id && id === R.graphChosen().id) id = "";
      drawGraph(id);
      var again = Array.from(doc.querySelectorAll("#change-graph g[data-net]")).find(function (x) { return x.getAttribute("data-net") === id; });
      if (again) again.focus({ preventScroll: true });
    }
    return true;
  }
  doc.addEventListener("click", function (e) { if (e.target) graphAction(e.target); });
  doc.addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && e.target && e.target.matches && e.target.matches("g[data-net]") && graphAction(e.target)) e.preventDefault(); });

  doc.addEventListener("change", function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === "illustrative-toggle") { A.setIllustrative(t.checked); show(current); }
    if (t.id === "role") { A.setRole(t.value); show(current); }
    if (current === "predictive" && t.matches("#graph-focus, #graph-branch")) {
      var slot = t.closest("#change-graph");
      var focus = slot.querySelector("#graph-focus").value;
      var branch = t.id === "graph-branch" ? t.value : null;
      slot.innerHTML = R.changeGraph(focus, branch, slot.querySelector("#graph-focus").dataset.key);
      var next = doc.getElementById(t.id);
      if (next) next.focus({ preventScroll: true });
      return;
    }
    if (t.hasAttribute("data-comparison-switch")) return switchComparison(R.projectIdentifier(), t.value);
    if (t.id === "project-select") {
      if (t.value) A.setActive(t.value); else A.clearActive();
      if (current === "projects" || current === "onboard") return go(t.value ? "spatial" : "projects");
      show(current);
    }
  });

  // Information intelligence inputs. Identity and validation are shown in place, so the page is not re-rendered and the files stay selected.
  var II_EXPECTED = { changes: "251424e50be523efc0885eee6d97d22804b63d2cbb428dfd333fe9b5ac3fab01", registers: "c866c2b18410d133aa3d4cc04b2561289f8ccd8f4e200ee051c9c684f360ef77" };
  function describeIiFile(label, file) {
    if (!file) return Promise.resolve(label + ": not selected");
    return file.text().then(function (text) {
      return A.sha256Hex(text).then(function (hex) {
        var status;
        try { var v = JSON.parse(text); status = v && typeof v === "object" && !Array.isArray(v) ? "valid JSON object" : "valid JSON, but not an object"; }
        catch (err) { status = "NOT valid JSON"; }
        return label + ": " + file.name + ", " + file.size + " bytes, sha256 " + hex + ", " + status;
      });
    }, function () { return label + ": " + file.name + ", could not be read"; });
  }
  function setIiFileLines(lines) {
    var box = doc.getElementById("ii-files");
    if (!box) return;
    box.textContent = "";
    lines.forEach(function (t) { var p = doc.createElement("p"); p.textContent = t; box.appendChild(p); });
  }
  doc.addEventListener("change", function (e) {
    var t = e.target;
    if (!t || !t.form || t.form.id !== "ii-assess-form" || !t.files) return;
    var fc = t.form.elements.changes && t.form.elements.changes.files[0];
    var fr = t.form.elements.registers && t.form.elements.registers.files[0];
    Promise.all([describeIiFile("changes.json", fc), describeIiFile("registers.json", fr)]).then(setIiFileLines);
  });

  // Controlled synthetic pair: loaded only when both files match their expected identities. Labelled synthetic; the status is updated in place.
  function loadSyntheticIi() {
    var base = "fixtures/ii_synthetic/";
    var box = doc.getElementById("ii-synthetic-status");
    var setStatus = function (m) { if (box) box.textContent = m; };
    Promise.all([fetch(base + "synthetic_changes.json").then(function (r) { return r.text(); }),
                 fetch(base + "synthetic_project_registers.json").then(function (r) { return r.text(); })])
      .then(function (texts) {
        return Promise.all([A.sha256Hex(texts[0]), A.sha256Hex(texts[1])]).then(function (hs) {
          if (hs[0] !== II_EXPECTED.changes || hs[1] !== II_EXPECTED.registers) {
            A.setIiSynthetic(null);
            setStatus("Identity check failed. The synthetic example was not loaded.");
            return;
          }
          A.setIiSynthetic({ changes: JSON.parse(texts[0]), registers: JSON.parse(texts[1]),
            summary: "Loaded (controlled synthetic): synthetic_changes.json sha256 " + hs[0] + "; synthetic_project_registers.json sha256 " + hs[1] + ". Submission unavailable in this build." });
          setStatus(A.iiSynthetic().summary);
        });
      })
      .catch(function () { A.setIiSynthetic(null); setStatus("Not loaded: the synthetic files could not be read."); });
  }

  // IFC upload (contract R01). Identity and validation are shown in place. A refused input is never sent: project identifier, file type and file presence.
  // RC14 (F01): name and size only. The content is not read or hashed before the authorization is confirmed.
  // Classification filter for the comparison records: a view change only, nothing is sent or stored.
  doc.addEventListener("change", function (e) {
    var t = e.target;
    if (!t || !t.form || t.form.id !== "cmp-filter-form") return;
    changeFilter = t.value;
    R.setComparisonFilter(changeFilter);
    show("model");
  });
  doc.addEventListener("keydown", function (e) {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches(".gantt-dated [data-activity]")) {
      e.preventDefault();
      e.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    }
  });
  doc.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form || !form.id) return;
    e.preventDefault();
    var o = formData(form);

    if (form.id === "onboard-form") {
      return saveOnboardStep(form).then(function (saved) {
        if (saved === null) return;
        onboardStep = saved + 1;
        show("onboard");
      });
    }
    // No-send messages update the panel's own notice in place. The page is not re-rendered, so the chosen files stay in place.
    function iiNoSend(msg) {
      A.setIiNotice(msg);
      var el = doc.getElementById("ii-notice");
      if (el) el.textContent = msg;
      else { flash = msg; show("model"); }
    }
    if (form.id === "ifc-history-form") {
      // The history request is for the project typed here only; a later request replaces it (see adapters.ifcHistory).
      var hpid = form.elements.project ? form.elements.project.value : "";
      A.ifcHistory(hpid).then(function () { show("model"); });
      return;
    }
    if (form.id === "ii-assess-form") {
      // Only the two chosen files are read. Nothing is sent unless both are present, parse as JSON and fit the 4 MB limit.
      var fcI = form.elements.changes && form.elements.changes.files[0];
      var frI = form.elements.registers && form.elements.registers.files[0];
      if (!fcI || !frI) { iiNoSend("Choose both changes.json and registers.json. Nothing was sent."); return; }
      if (fcI.size + frI.size > 4 * 1024 * 1024) { iiNoSend("The two files exceed the 4 MB limit. Nothing was sent."); return; }
      Promise.all([fcI.text(), frI.text()]).then(function (texts) {
        var parsed = null;
        try { parsed = { changes: JSON.parse(texts[0]), registers: JSON.parse(texts[1]) }; } catch (err) { parsed = null; }
        if (!parsed) { iiNoSend("One of the files is not valid JSON. Nothing was sent."); return; }
        return A.postInformationAssessment(parsed.changes, parsed.registers).then(function () { show("model"); });
      });
      return;
    }
    if (form.id === "compare-form") {
      // Two identifiers only. The reply (or a held/refused state) is shown in the comparison panel; nothing is stored locally.
      var cpid = form.elements.project ? form.elements.project.value : "";
      var cbase = form.elements.baseline ? form.elements.baseline.value : "";
      var crev = form.elements.revised ? form.elements.revised.value : "";
      A.compareRevisions(cpid, cbase, crev).then(function () { return loadImpactFor(); }).then(function () { show("model"); });
      return;
    }
    if (form.id === "cmp-load-form") {
      // Retrieve one saved comparison (after a refresh, or from the list). The reply must name the requested record.
      var lpid = form.elements.project ? form.elements.project.value : "";
      var lid = form.elements.assessment ? form.elements.assessment.value : "";
      switchComparison(lpid, lid);
      return;
    }
    if (form.id === "raci-review") {
      var matrix = A.raciState()?.body;
      var item = matrix?.rows.find(r => r.level === "requirement_type" && r.item_key === raciUi.open);
      return saveRaci(item, null, o.review_status, o.basis);
    }
    if (form.id === "recovery-select-form") {
      var submit = form.querySelector('button[type="submit"]');
      if (submit.disabled) return;
      submit.disabled = true;
      submit.textContent = "Checking selection…";
      var selectedComparison = A.compareLast(), selectedBasis = A.scheduleBasis();
      return A.schedulingSelect(o.strategy_id || "", o.selected_by || "", o.basis || "").then(function (r) {
        if (current !== "decision" || A.compareLast() !== selectedComparison || A.scheduleBasis() !== selectedBasis) return;
        if (r.http === 200 && r.body && r.body.status === "RESULT") {
          flash = "Strategy " + o.strategy_id + " selected. Its proposed programme is shown separately. The baseline and revised programmes are unchanged.";
        } else {
          flashHtml = "<p>Selection not recorded. Nothing was changed.</p>" + selectionRefusal((r.body && r.body.reason_code) || null);
        }
        show("decision");
      });
    }
    if (form.id === "select-revision") {
      A.selectRevision(parseInt(o.seq, 10));
      return show("model");
    }
    if (form.id === "programme-edit-form") {
      // Duration edits are not sent: the contract needs integer minutes and no working-day factor is stated.
      // Nothing is shown as applied for a duration edit.
      selectedActivity = o.activity;
      flash = "Duration edit not sent. The contract requires integer minutes and no working-day factor is stated (R05 15.10). The programme is unchanged.";
      return show("pm");
    }
    if (form.id === "backend-dependency-form") {
      var bbForm = A.backendBaseline();
      if (!bbForm) { flash = "No backend baseline is loaded. Nothing was sent."; return show("pm"); }
      var bbEdit = { op: "set_dependency", action: o.action, predecessor_id: o.pred, successor_id: o.succ, relation: "FS", lag_minutes: 0 };
      A.postProgrammeEdit([bbEdit]).then(function (res) {
        var b = res.body;
        var is2xx = res.http >= 200 && res.http < 300;
        if (res.held) {
          flash = "Programme edits to the server are disabled in this build. No request was sent. The programme is unchanged.";
        } else if (res.http === 403 && res.body && res.body.reason_code === "PROGRAMME_EDIT_DISABLED") {
          flash = "Programme edit unavailable: the server route is disabled (403 PROGRAMME_EDIT_DISABLED). No change made.";
        } else if (res.http === 0) {
          flash = "Endpoint not connected: the request did not reach the server. No result was produced. No change made.";
        } else if (res.http === 404) {
          flash = "Endpoint not available: POST /v1/programme-edit returned 404 (not connected). No result was produced. No change made.";
        } else if (!is2xx || !b || !b.status) {
          flash = "Unexpected response from the programme-edit endpoint (HTTP " + res.http + "). No result was produced. No change made.";
        } else {
          A.recordBackendBaselineEdit(bbEdit, b);
          if (b.status === "draft") {
            // A draft is stored on the server (DRAFT_UNASSESSED is its state, not a refusal). The baseline is unchanged.
            flash = "Backend status: draft (" + (b.refusal_code || "DRAFT_UNASSESSED") + "). Stored as a draft programme revision, not promoted. Results NOT ASSESSED: computation unavailable. The baseline is unchanged.";
          } else if (b.status === "accepted") {
            flash = "Backend status: accepted. Recorded as a programme revision. The baseline is unchanged.";
          } else {
            flash = "Backend refused: " + (b.refusal_code || "no refusal code returned") + (b.failed_edit_index != null ? " at edit " + b.failed_edit_index : "") +
              (b.detail ? ". " + b.detail : "") + ". No change made." +
              (bbEdit.action === "remove" ? " Dependency removal requires a verified construction profile and is not available for this programme." : "");
          }
        }
        show("pm");
      });
      return;
    }
    if (form.id === "programme-dependency-form") {
      selectedActivity = o.succ;
      var local = A.validateDependency(o.action, o.pred, o.succ);
      if (!local.ok) { flash = local.code + ": " + local.reason + " No change made."; return show("pm"); }
      var edit = { op: "set_dependency", action: "add", predecessor_id: o.pred, successor_id: o.succ, relation: "FS", lag_minutes: 0 };
      // No baseline loaded (no backend programme digest yet): do not send an edit; say so plainly.
      var baselineProg = A.programme();
      if (!baselineProg || !baselineProg.backend_sha256) {
        flash = "No programme baseline is currently loaded. Load a programme before editing. No change made.";
        return show("pm");
      }
      A.postProgrammeEdit([edit]).then(function (res) {
        var b = res.body;
        var is2xx = res.http >= 200 && res.http < 300;
        // A missing route or unreachable server is not a backend decision: report it as its own state.
        if (res.held) {
          flash = "Programme edits to the server are disabled in this build. No request was sent. No change made.";
        } else if (res.http === 403 && res.body && res.body.reason_code === "PROGRAMME_EDIT_DISABLED") {
          flash = "Programme edit unavailable: the server route is disabled (403 PROGRAMME_EDIT_DISABLED). No change made.";
        } else if (res.http === 0) {
          flash = "Endpoint not connected: the request did not reach the server. No result was produced. No change made.";
        } else if (res.http === 404) {
          flash = "Endpoint not available: POST /v1/programme-edit returned 404 (not connected). No result was produced. No change made.";
        } else if (!is2xx || !b || !b.status) {
          flash = "Unexpected response from the programme-edit endpoint (HTTP " + res.http + "). No result was produced. No change made.";
        } else if ((b.status === "accepted" || b.status === "draft") && is2xx) {
          A.recordBackendEdit(b);
          A.applyDependency("add", o.pred, o.succ);
          flash = "Backend status: " + b.status + ". Dependency " + o.pred + " to " + o.succ + " added to the programme draft. Unassessed until recomputation is authorised.";
        } else if (b.status === "refused") {
          flash = "Backend refused: " + (b.refusal_code || "no refusal code returned") + (b.failed_edit_index != null ? " at edit " + b.failed_edit_index : "") + ". No change made.";
        } else {
          flash = "Unexpected backend status '" + b.status + "'. No result was produced. No change made.";
        }
        show("pm");
      });
      return;
    }
    if (form.id === "requirement-form") {
      A.addRequirement(o);
      return show("construction");
    }
    if (form.id === "decision-form") {
      var n = A.activeProject() ? A.activeProject().decisions.length + 1 : 1;
      A.saveDecision(Object.assign({ decisionId: "DEC-" + n, recordedAt: new Date().toISOString() }, o));
      return show("decision");
    }
    if (form.id === "proposal-form") {
      A.addProposal(o);
      return show("decision");
    }
  });

  // Router. Empty or #landing opens the R04 landing; #explore opens the six-workspace index.
  // Enter and Skip both open Overview (lead decision). Without an active project, Overview shows Your projects.
  function route() {
    var h = (location.hash || "").slice(1);
    if (h === "projects" || h === "onboard" || h === "about" || WORKSPACES[h]) return show(h);
    if (h === "explore") return showLanding(true);
    return showLanding(false);
  }
  global.addEventListener("hashchange", route);
  route();
})(window, document);
