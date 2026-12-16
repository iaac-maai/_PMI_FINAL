/* Guided model import on Model Intelligence. The application reads IFC only: Revit, Rhino and Speckle models come in as an IFC export, and this page says how.
 * Receiving a file is never shown as success. Each step is read from the server: stored file, authorization, readiness check, geometry, comparison, programme run and programme.
 * A file is opened only after a person confirmed it in the card "Project file authorization". Nothing here corrects a model or fills in a missing quantity.
 * RC14 (F01): a chosen file is held by name and size only. Its bytes are read, hashed and sent only after the confirmation; a cancelled card reads nothing. */
(function (global) {
  "use strict";
  var A = global.PMIAdapters, R = global.PMIRender, doc = global.document, esc = R.esc, model = R.model;
  var MB = 1048576, LIMIT = 12 * MB;
  // The five operations of one authorization, in the order in which they build on each other (backend: file_authorization.js).
  var SCOPES = [["geometry", "Internal IAAC project analysis"], ["comparison", "Model comparison"], ["quantities", "Quantity extraction"], ["schedules", "Construction scheduling"], ["cost_time", "Cost and time evaluation"]];
  var ui = blank(null), checks = {}, tried = {}, started = {}, drawn = "", cardDrawn = "", asked = 0;
  function remembered() { try { return global.sessionStorage.getItem("pmi-typed-name") || ""; } catch (e) { return ""; } }
  function blank(pid) { return { project: pid, role: "", source: "ifc", phase: "", percent: 0, file: "", error: "", help: [], note: "", fresh: false, name: remembered(), scopes: SCOPES.map(function (s) { return s[0]; }), sure: false, busy: false, refused: "", undo: {}, pending: null }; }

  /* ---------- authorization ---------- */
  var TEAM = ["Nandini Rathod", "Chloe Hraibeh", "Ahmed Belahcen"], STATEMENT = "I confirm that I am authorized to provide this file for the selected internal PMI project operations.";
  var REFUSED = {
    CONFIRMATION_REQUIRED: "Tick the confirmation first.", FULL_NAME_REQUIRED: "Enter a first name and a last name.", SCOPES_INVALID: "Choose at least one purpose.", SCOPES_INCOMPLETE: "Each purpose needs the ones above it.",
    FILE_CHANGED: "The stored file is no longer the one shown here. Reload the page.", FILE_ON_HOLD: "This file is on hold and cannot be processed.", SCHEMA_UNSUPPORTED: "This IFC version cannot be processed. Export the model as IFC4 or IFC2X3.",
    FILE_TOO_LARGE_TO_PROCESS: "The file is above the processing limit of 12 MB.", ADMINISTRATOR_REQUIRED: "Only a project administrator can revoke an authorization.", REASON_REQUIRED: "Give a reason of at least 5 characters.",
    NOT_AUTHORIZED: "This file is not authorized.", REVISION_NOT_FOUND: "This file is no longer in the project. Reload the page.", NO_REPLY: "The server did not answer. Nothing was recorded."
  };
  function when(v) { var d = new Date(v); return isFinite(d) ? d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""; }
  function may(b, scope) { return !!(b && b.authorization && b.authorization.scopes.indexOf(scope) >= 0); }
  function purposes(scopes) { return scopes.length === SCOPES.length ? "all project operations" : SCOPES.filter(function (s) { return scopes.indexOf(s[0]) >= 0; }).map(function (s, i) { return i ? s[1].toLowerCase() : s[1]; }).join(", "); }
  // Files of this project that wait for a person, with the reply that says so.
  function waitingFiles(pid) {
    return ["baseline", "revised"].map(function (role) { var r = stored(role), b = r && body(pid, r); return b && b.status === "WAITING_FOR_AUTHORIZATION" && b.authorization.status !== "RECORD_UNREADABLE" ? { role: role, rev: r, body: b } : null; }).filter(Boolean);
  }
  // The declaration for a file that was chosen but not read yet: name and size only.
  function pendingCard() {
    var f = ui.pending, off = ui.busy ? " disabled" : "";
    return '<form class="in-auth" id="authorize-files" data-pending="1" novalidate><header><h3>Project file authorization</h3><p>This file has not been read. Its content is read, checked and sent only after you confirm.</p></header><div class="in-auth-grid"><div><h4>File</h4><ul class="in-auth-files"><li><strong>' + esc(f.name) + "</strong><span>" + (f.role === "baseline" ? "Baseline" : "Revision") + ", " + size(f.size) + "</span><span>The file identity (SHA-256) is calculated after you confirm.</span></li></ul>" + notices(f) + "</div>" +
      fields(off) + '<label class="in-auth-sure"><input type="checkbox" id="auth-sure" name="confirmed"' + (ui.sure ? " checked" : "") + off + "><span>" + STATEMENT + '</span></label><p class="in-auth-note" id="auth-note" role="alert">' + esc(ui.refused) + '</p><button type="submit" class="btn primary"' + off + ">" + (ui.busy ? "Reading and sending" : f.replaces ? "Authorize and replace the baseline" : "Authorize and send") + '</button> <button type="button" class="btn" data-intake-cancel' + off + ">Cancel</button></form>";
  }
  function notices(f) {
    var out = "";
    if (f.same) { var c = checks[f.pid + "|" + f.same.revision_id], a = c && c.body && c.body.authorization; out += '<div class="in-same" role="status"><p><strong>This file looks already stored.</strong> ' + esc(f.same.original_filename) + " (" + esc(f.same.revision_id) + ") has the same name and size" + (a && a.status === "AUTHORIZED" ? " and is authorized by " + esc(a.by) + " for " + esc(purposes(a.scopes)) : "") + ". If it is the same file, nothing needs to be sent or confirmed again.</p><p><button type=\"button\" class=\"btn\" data-intake-cancel=\"same\">Keep the stored file</button></p></div>"; }
    if (f.replaces) out += '<div class="in-replace" role="status"><p><strong>This replaces the baseline</strong> ' + esc(f.replaces.original_filename) + " (" + esc(f.replaces.revision_id) + "). The new baseline becomes the open one. Earlier comparisons keep their programmes and decisions; open them again from the comparison list.</p></div>";
    return out;
  }
  function fields(off) {
    return '<fieldset><legend>Purpose</legend>' + SCOPES.map(function (s) { return '<label><input type="checkbox" name="scope" value="' + s[0] + '"' + (ui.scopes.indexOf(s[0]) >= 0 ? " checked" : "") + off + "> " + s[1] + "</label>"; }).join("") + "</fieldset></div>" +
      '<label class="in-auth-name">Owner or responsible contributor<input id="auth-name" name="authorized_by" list="auth-names" maxlength="120" autocomplete="name" placeholder="First and last name" value="' + esc(ui.name) + '"' + off + '></label><datalist id="auth-names">' + TEAM.map(function (t) { return '<option value="' + t + '"></option>'; }).join("") + '</datalist><p class="note in-auth-typed">Names are typed declarations and are not independently verified.</p>';
  }
  function card(pid) {
    if (ui.pending && ui.pending.pid === pid) return pendingCard();
    var files = waitingFiles(pid), off = ui.busy ? " disabled" : "";
    if (!files.length) return "";
    return '<form class="in-auth" id="authorize-files" novalidate><header><h3>Project file authorization</h3><p>The content of ' + (files.length > 1 ? "these files is" : "this file is") + ' read after you confirm.</p></header><div class="in-auth-grid"><div><h4>' + (files.length > 1 ? "Files" : "File") + "</h4><ul class=\"in-auth-files\">" +
      files.map(function (f) { var was = f.body.authorization; return "<li><strong>" + esc(f.rev.original_filename) + "</strong><span>" + (f.role === "baseline" ? "Baseline" : "Revision") + ", " + size(f.rev.size_bytes) + "</span>" + (was.status === "REVOKED" ? "<span>Revoked by " + esc(was.by) + ", " + esc(when(was.recorded_utc)) + "</span>" : "") + "<details><summary>File identity</summary><p>SHA-256 <code>" + esc(f.rev.file_sha256) + "</code></p></details></li>"; }).join("") + "</ul></div>" +
      fields(off) +
      '<label class="in-auth-sure"><input type="checkbox" id="auth-sure" name="confirmed"' + (ui.sure ? " checked" : "") + off + "><span>" + STATEMENT + (files.length > 1 ? " This applies to each file listed above." : "") + '</span></label><p class="in-auth-note" id="auth-note" role="alert">' + esc(ui.refused) + '</p><button type="submit" class="btn primary"' + off + ">" + (ui.busy ? "Saving" : "Authorize and continue") + "</button></form>";
  }
  // Who confirmed the file, the earlier entries, and the way back for an administrator.
  function record(r, b) {
    var a = b.authorization, u = ui.undo[r.revision_id] || {}, id = "undo-" + r.revision_id.replace(/\W/g, "-");
    return "<details><summary>Authorization record</summary>" + (a.history.length ? "<ul>" + a.history.map(function (h) { return "<li>" + (h.event === "REVOKED" ? "Revoked" : "Authorized") + " by " + esc(h.by) + ", " + esc(when(h.recorded_utc)) + (h.reason ? ". Reason: " + esc(h.reason) : ". For " + esc(purposes(h.scopes))) + "</li>"; }).join("") + "</ul>" : "<p>Listed by the file owner before this page recorded authorizations.</p>") +
      '<p>SHA-256 <code>' + esc(b.file_sha256) + '</code></p><form class="form in-undo" data-revision="' + esc(r.revision_id) + '" novalidate><label>Project administrator<select id="' + id + '-by" name="revoked_by"><option value="">Choose a name</option>' + TEAM.map(function (t) { return "<option" + (u.by === t ? " selected" : "") + ">" + t + "</option>"; }).join("") + '</select></label><label>Reason<input id="' + id + '-why" name="reason" maxlength="500" value="' + esc(u.why || "") + '"></label><button type="submit" class="btn">Revoke authorization</button><p role="alert">' + esc(u.note || "") + "</p></form></details>";
  }
  async function post(pid, rev, what, fields) {
    try {
      var r = await global.fetch("/v1/ifc/projects/" + encodeURIComponent(pid) + "/revisions/" + encodeURIComponent(rev.revision_id) + "/authorization" + what, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ file_sha256: rev.file_sha256 }, fields)) });
      var b = await r.json().catch(function () { return null; });
      return r.status === 201 ? null : b && b.reason_code || "NO_REPLY";
    } catch (e) { return "NO_REPLY"; }
  }
  function says(code) { return REFUSED[code] || "Nothing was recorded (" + code + ")."; }
  async function authorize() {
    var pid = project(), pending = !!(ui.pending && ui.pending.pid === pid), files = pid && !pending ? waitingFiles(pid) : [], who = ui.name.trim().replace(/\s+/g, " ");
    if (!pending && !files.length || ui.busy) return;
    ui.refused = !/^\S{2,}( \S+)+$/.test(who) ? REFUSED.FULL_NAME_REQUIRED : !ui.scopes.length ? REFUSED.SCOPES_INVALID : !ui.sure ? REFUSED.CONFIRMATION_REQUIRED : "";
    if (ui.refused) { drawCard(pid); var f = doc.getElementById(ui.refused === REFUSED.FULL_NAME_REQUIRED ? "auth-name" : "auth-sure"); if (f) f.focus(); return; }
    if (pending) return deliver(pid, who);
    ui.busy = true; drawCard(pid);
    for (var i = 0; i < files.length; i++) {
      var no = await post(pid, files[i].rev, "", { authorized_by: who, scopes: ui.scopes.slice(), confirmed: true });
      if (no) { ui.refused = (files.length > 1 ? files[i].rev.original_filename + ": " : "") + says(no); break; }
      var k = pid + "|" + files[i].rev.revision_id; if (checks[k]) checks[k].at = 0;
    }
    ui.busy = false; ui.sure = false; tried = {};
    tick();
  }
  async function undo(form) {
    var pid = project(), id = form.dataset.revision, rev = ["baseline", "revised"].map(stored).filter(function (r) { return r && r.revision_id === id; })[0], u = ui.undo[id] = { by: form.elements.revoked_by.value, why: form.elements.reason.value, note: "" };
    if (!pid || !rev) return;
    var no = !u.by ? "ADMINISTRATOR_REQUIRED" : u.why.trim().length < 5 ? "REASON_REQUIRED" : await post(pid, rev, "/revoke", { revoked_by: u.by, reason: u.why });
    if (no) u.note = says(no); else { delete ui.undo[id]; delete checks[pid + "|" + id]; tried = {}; }
    tick();
  }

  /* ---------- sources and messages ---------- */
  var SOURCE = {
    ifc: ["IFC file", ["IFC4 or IFC2X3, up to 12 MB.", "Baseline and revision must come from the same source model, so that the elements keep their GlobalIds."]],
    revit: ["Revit", ["Revit files (.rvt) cannot be opened here. Export them to IFC first.", "In Revit: File, Export, IFC. Choose IFC4 or IFC2x3, and switch on “Export base quantities”.", "Give the structural materials a concrete grade name such as C30/37.", "Export baseline and revision from the same Revit project."]],
    rhino: ["Rhino", ["Rhino files (.3dm) cannot be opened here. Rhino needs an IFC plug-in to export IFC.", "Assign IFC classes (column, beam, slab, wall, footing), storeys and a concrete grade such as C30/37.", "The export must write the quantity “NetVolume”. Keep the same IFC project and GlobalIds for the revision."]],
    speckle: ["Speckle", ["This application has no Speckle connection. It does not ask for a Speckle account or link.", "Create the IFC file from your Speckle version with your usual workflow, then add the file here.", "The check below shows whether storeys, grades and volumes arrived in the IFC file."]]
  };
  var HELP = {
    IFC_HEADER_INVALID: ["This is not a readable IFC file.", ["Export the model again as IFC (.ifc), not zipped."]],
    IFC_TRUNCATED: ["The IFC file is cut off.", ["The end of the file is missing. Export or copy the file again."]],
    IFC_SCHEMA_NOT_FOUND: ["The file does not name its IFC version.", ["Export it again as IFC4 or IFC2X3."]],
    IFC_PROJECT_NOT_FOUND: ["The file contains no IFC project.", ["Export the whole model, not only single elements."]],
    IFC_EMPTY: ["The file is empty.", ["Export the model again."]],
    IFC_TOO_LARGE: ["The file is too large.", ["Export only the structure. The limit is 12 MB."]],
    BASELINE_REQUIRED: ["A baseline is needed first.", ["Add the original model as the baseline. Then add the revision."]],
    SCHEMA_MISMATCH: ["The revision uses another IFC version than the baseline.", ["Export both models with the same IFC version."]],
    PROJECT_MISMATCH: ["The revision has another IFC project ID than the baseline.", ["Export baseline and revision from the same source project, so that project and element IDs stay the same.", "If this is another building, create a new project for it."]],
    RESTORATION_REQUIRES_EXPLICIT_OPERATION: ["This file is an older version that is already stored.", ["Open its saved comparison in the list at the top of the page."]],
    STORE_BUSY: ["Another upload is being stored.", ["Wait a moment and try again."]],
    STORE_CHANGED_RETRY: ["Another upload was stored at the same time.", ["Try again."]],
    SCHEMA_UNSUPPORTED: ["This IFC version cannot be processed.", ["Export the model as IFC4 or IFC2X3."]],
    FILE_TOO_LARGE_TO_PROCESS: ["The file is above the processing limit of 12 MB.", ["Export only the structure, or split the model."]],
    IFC_NOT_READABLE: ["The IFC file could not be read completely.", ["Open it in an IFC viewer to check it, then export it again."]]
  };
  var ISSUE = {
    NO_VOLUME: ["no authored volume (NetVolume)", "They are imported and shown in the model, but their concrete cannot be counted or scheduled. Export the model again with base quantities (Revit: IFC export, “Export base quantities”), so that each element has “NetVolume”, and add the corrected file. Volumes are not estimated from the geometry."],
    // RC14 (W05): with quantity resolution, an element lacks a volume only when it has no valid authored volume and its geometry cannot be measured.
    NO_VOLUME_RESOLVED: ["no volume: no valid authored “NetVolume”, and the geometry cannot be measured reliably", "They are imported and shown in the model, but their concrete cannot be counted or scheduled. Either export the model again with base quantities (Revit: IFC export, “Export base quantities”), or model these elements as one extruded solid each (a profile and a depth), with openings that are extruded solids too, and add the corrected file. Nothing is estimated."],
    NO_GRADE: ["no single concrete strength class in the material name", "Name the material with one class, for example “Concrete C30/37”."],
    CONFLICTING_VOLUME: ["more than one volume", "Keep one “NetVolume” per element."],
    INVALID_VOLUME: ["a volume of zero or less", "Check the geometry of these elements."],
    NO_MATERIAL: ["no material", "Assign a concrete grade such as C30/37."],
    VOLUME_DISCREPANCY: ["an authored volume that differs from the measured geometry by more than 1 %", "The authored volume stays visible and is counted as known, but these elements are left out of the schedule because the file does not agree with itself. Correct the NetVolume or the geometry and import again."],
    NO_RATE: ["a strength class without a declared rate", "Declared rates exist for C30/37 only. Other classes need a declared rate before they can be scheduled."],
    NO_STOREY: ["no storey", "Place these elements on a building storey."],
    KIND_NOT_SUPPORTED: ["a kind that is not scheduled", "Scheduled kinds are footings, columns, walls, beams, slabs and stair flights."],
    DUPLICATE_GLOBAL_ID: ["a repeated GlobalId", "Every element needs its own GlobalId. Export the model again."],
    STOREYS_UNUSABLE: ["storeys without a clear name and height", "Give every storey its own name and height."]
  };
  var FAILURE = {
    IFC_QUANTITY_MISMATCH: "a volume differs between the comparison and the IFC file", VOLUME_DISCREPANCY: "an authored volume differs from the measured geometry by more than 1 %", IFC_STOREYS_UNUSABLE: "two storeys share a name or a height, or one has none",
    ACTIVITIES_REFUSED: "no valid activities could be built from these quantities", STEP_FAILED: "a step of the run stopped. Check the quantities above", NO_SCHEDULABLE_ELEMENTS: "no element of this model can be scheduled",
    REQUESTED_BY_INVALID: "enter your name", OWNER_PERMISSION_NOT_ON_FILE: "a permission of the engine contributors is not on file",
    SCHEDULE_NOT_PROVEN: "the schedule was not proven as the best one, so it was not saved"
  };
  function kind(name) { return String(name || "").replace(/^Ifc/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/ Standard Case$/, "").toLowerCase(); }
  function n(v, d) { return Number(v).toLocaleString("en-GB", { maximumFractionDigits: d || 0 }); }
  function size(v) { return v >= MB ? n(v / MB, 1) + " MB" : n(Math.max(1, v / 1024)) + " kB"; }
  function list(items) { return items && items.length ? "<ul>" + items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : ""; }

  /* ---------- checks before sending ---------- */
  // Returns null when the file may be sent, otherwise [message, what to do, source tab].
  function refuse(name, bytes, head) {
    var ext = (/\.([a-z0-9]+)$/i.exec(name || "") || ["", ""])[1].toLowerCase();
    if (ext === "rvt" || ext === "rfa") return ["This is a Revit file. The application reads IFC only.", SOURCE.revit[1].slice(1), "revit"];
    if (ext === "3dm" || ext === "gh") return ["This is a Rhino file. The application reads IFC only.", SOURCE.rhino[1].slice(1), "rhino"];
    if (ext === "ifczip" || ext === "zip") return ["This file is zipped.", ["Unpack it and add the .ifc file."], "ifc"];
    if (ext === "ifcxml") return ["IFC XML is not supported.", ["Export the model as .ifc."], "ifc"];
    if (ext !== "ifc") return ["This file type is not supported. The application reads IFC only.", ["Export the model as .ifc."], "ifc"];
    if (!bytes) return HELP.IFC_EMPTY.concat("ifc");
    if (bytes > LIMIT) return ["The file has " + size(bytes) + ". Models above 12 MB cannot be processed.", ["Export only the structure, or split the model."], "ifc"];
    var s = /FILE_SCHEMA\s*\(\s*\(\s*'([^']*)'/i.exec(head || "");
    if (s && !/^IFC(2X3|4)$/i.test(s[1])) return ["This file uses " + s[1] + ". Only IFC4 and IFC2X3 can be processed.", ["Export the model as IFC4 or IFC2X3."], "ifc"];
    return null;
  }

  /* ---------- server state ---------- */
  function project() { var id = R.projectIdentifier(); return A.ifcLive() && A.validIfcProjectId(id) ? id : null; }
  // The files of the open comparison. After an upload here: the newest baseline and the newest revision that was added after it.
  function stored(role) {
    if (!ui.fresh) return R.storedLatest(role);
    var h = A.ifcHistoryLast(), all = h && h.project === project() && h.http === 200 && h.body && h.body.history ? h.body.history.revisions.slice().sort(function (x, y) { return y.seq - x.seq; }) : [];
    var base = all.filter(function (r) { return r.role === "baseline"; })[0] || null;
    return role === "baseline" ? base : base && all.filter(function (r) { return r.role === "revised" && r.seq > base.seq; })[0] || null;
  }
  function slot(pid, rev) { return rev ? checks[pid + "|" + rev.revision_id] || null : null; }
  function body(pid, rev) { var c = slot(pid, rev); return c && c.body; }
  // The readiness of one stored file. While the file is not authorized for everything, the question is repeated every few seconds.
  async function check(pid, rev) {
    var k = pid + "|" + rev.revision_id, c = checks[k], b = null, was = c && c.body;
    if (c && (c.pending || was && (was.status === "CHECKED" && was.authorization.scopes.length === SCOPES.length || was.status === "NOT_SUPPORTED" || was.status === "UNREADABLE") || Date.now() - c.at < 4000)) return;
    checks[k] = { pending: true, at: Date.now(), body: was, error: c && c.error };
    try { b = await (await global.fetch("/v1/ifc/projects/" + encodeURIComponent(pid) + "/revisions/" + encodeURIComponent(rev.revision_id) + "/readiness", { cache: "no-store", credentials: "same-origin" })).json(); } catch (e) { b = null; }
    var good = b && b.schema === "pmi-ifc-readiness/1" && b.file_sha256 === rev.file_sha256;
    checks[k] = { at: Date.now(), body: good ? b : null, error: good ? null : b && b.reason_code || "no answer from the server" };
    if (good && was && was.status === "WAITING_FOR_AUTHORIZATION" && b.status === "CHECKED") await A.ifcRevisionMesh(pid, rev.revision_id); // the earlier geometry request was refused
    tick();
  }
  // The open comparison, only when it belongs to exactly these two files.
  function comparison(pid, base, rev) { var c = A.compareLast(); return c && c.project === pid && base && rev && c.pair && c.pair[0] === base.revision_id && c.pair[1] === rev.revision_id ? c : null; }
  function compared(c) { return !!(c && c.http === 201 && c.body && c.body.assessment_id); }
  function generation(c) { var g = A.generationLast(); return g && compared(c) && g.project === c.project && g.assessment === c.body.assessment_id ? g : null; }
  function programmes(c) { var s = A.opsState(), b = s && s.assessment === c.body.assessment_id && s.body; return b && b.status === "OK" ? b : null; }

  /* ---------- steps; state: done, now, wait, warn, fail, todo ---------- */
  function adder(out) { return function (label, state, text, html) { out.push({ label: label, state: state, text: text || "", html: html || "" }); }; }
  function fileSteps(pid, role) {
    var r = stored(role), out = [], add = adder(out), rest = function (l) { l.forEach(function (x) { add(x, "todo"); }); return out; };
    if (!r) return out;
    var c = slot(pid, r), b = c && c.body;
    add("File received", "done", r.original_filename + ", " + size(r.size_bytes));
    add("Conversion to IFC", "done", "Not needed. The file is " + r.ifc_schema + ".");
    if (!b) { add("IFC check", c && c.error ? "fail" : "now", c && c.error ? "The check could not run: " + c.error + ". It is repeated every few seconds." : "Checking"); return rest(["Import", "Quantities"]); }
    if (b.status === "NOT_SUPPORTED" || b.status === "UNREADABLE") { var h = HELP[b.reason_code] || [b.reason_code, []]; add("IFC check", "fail", h[0], list(h[1])); return rest(["Import", "Quantities"]); }
    var a = b.authorization;
    if (a.status === "RECORD_UNREADABLE") { add("Authorization", "fail", "The authorization record cannot be read, so no file of this project is opened."); return rest(["IFC check", "Import", "Quantities"]); }
    if (b.status === "WAITING_FOR_AUTHORIZATION") { add("Authorization", "wait", a.status === "REVOKED" ? "Revoked by " + a.by + ", " + when(a.recorded_utc) + ". Nothing new is computed from this file." : "Confirm the file in the card above.", a.history.length ? record(r, b) : ""); return rest(["IFC check", "Import", "Quantities"]); }
    var t = b.result.totals, m = A.revisionMeshLast(pid, r.revision_id), g = m && m.body;
    add("Authorization", "done", (a.by ? a.by + ", " + when(a.recorded_utc) + ", for " : "Earlier owner record, for ") + purposes(a.scopes) + ".", record(r, b));
    add("IFC check", "done", n(t.elements) + " elements on " + b.result.storeys + (b.result.storeys === 1 ? " storey" : " storeys"));
    if (!m || m.pending) add("Import", "now", "Reading the geometry");
    else if (m.http === 200 && g && g.status === "ok") add("Import", g.geometry_failures ? "warn" : "done", n(g.elements) + " elements with geometry" + (g.geometry_failures ? ", " + n(g.geometry_failures) + " failed" : ""));
    else add("Import", "fail", "The geometry could not be read" + (g && g.reason_code ? " (" + g.reason_code + ")" : "") + ".");
    if (!may(b, "quantities")) add("Quantities", "wait", "Not authorized for this file.");
    // RC14 (W03): known volume (authored NetVolume) and schedulable volume are reported apart; a missing volume is never shown as zero.
    // RC14 (W05): where the volume came from: authored in the file, or measured from the geometry.
    else add("Quantities", !t.ready ? "fail" : b.result.issues.length ? "warn" : "done", t.concrete ? (t.geometry ? "Volume known for " + n(t.known) + " of " + n(t.concrete) + " concrete elements: " + n(t.known_m3, 2) + " m³ (" + n(t.authored_m3, 2) + " m³ authored in the file, " + n(t.geometry_m3, 2) + " m³ measured from the geometry of " + n(t.geometry) + (t.geometry === 1 ? " element" : " elements") + ")" : "Volume read from the file: " + (t.known === undefined ? n(t.concrete_m3, 1) + " m³" : n(t.known_m3, 2) + " m³ on " + n(t.known) + " of " + n(t.concrete) + " concrete elements")) + ". Can be scheduled: " + n(t.ready) + " of " + n(t.concrete) + " elements, " + n(t.concrete_m3, 2) + " m³." + (t.ready < t.concrete ? " The other " + n(t.concrete - t.ready) + " are left out of time and cost, not counted as zero." : "") : "No element with a concrete grade was found", issues(b.result));
    return out;
  }
  function pairSteps(pid) {
    var base = stored("baseline"), rev = stored("revised"), out = [], add = adder(out), names = ["Compare the models", "Map elements to activities", "Create the programme", "Show in the Gantt"];
    var rest = function (from) { names.slice(from).forEach(function (x) { add(x, "todo"); }); return out; };
    if (!base || !rev) return out;
    var c = comparison(pid, base, rev), code = c && c.body && c.body.reason_code, checked = [base, rev].every(function (x) { return may(body(pid, x), "comparison"); });
    if (!compared(c)) {
      if (!checked) return rest(0);
      var over = tried[pid + base.revision_id + rev.revision_id] === "done";
      add(names[0], over ? "fail" : "now", over ? "Not compared: " + (code || "no answer from the server") + "." : "Comparing", over ? '<button type="button" class="btn" data-intake-compare>Try again</button>' : "");
      return rest(1);
    }
    var k = c.body.result && c.body.result.counts || {};
    add(names[0], "done", ["added", "removed", "modified", "unchanged"].filter(function (x) { return k[x]; }).map(function (x) { return n(k[x]) + " " + x; }).join(", "));
    var g = generation(c), run = g && g.body && g.body.run, running = g && (g.running || g.body && g.body.busy), conc = A.concreteLast(), view = conc && conc.http === 200 && conc.body && Array.isArray(conc.body.activities) && conc.assessment === c.body.assessment_id ? conc.body : null, ops = programmes(c);
    if (running) {
      add(names[1], "now", "Part of the programme run");
      add(names[2], "now", (run && run.steps ? run.steps.filter(function (x) { return x.state === "DONE"; }).length + " of " + run.steps.length + " steps done" : "Starting") + ". This can take some minutes.");
      return rest(3);
    }
    if (view) { var b1 = body(pid, rev), left = Math.max(view.not_scheduled.revised.elements, b1 && b1.result ? b1.result.totals.not_ready : 0); add(names[1], left ? "warn" : "done", n(view.activities.length) + " activities" + (left ? ". " + n(left) + (left === 1 ? " structural element of the revision is" : " structural elements of the revision are") + " left out" : ", no element left out")); }
    else add(names[1], "todo", "Part of the programme run");
    if (ops) {
      add(names[2], "done", "Revised finish " + String(ops.programmes.filter(function (p) { return p.key === "revised"; })[0].completion).slice(0, 10));
      add(names[3], "done", "", '<p><a class="btn primary" href="#construction">Open the programme</a></p>');
      return out;
    }
    if (!g || !g.body) { add(names[2], g && g.error ? "fail" : "now", g && g.error ? "The conditions could not be read: " + g.error + "." : "Checking the conditions"); return rest(3); }
    var gate = g.body.ready ? null : (g.body.gates || []).filter(function (x) { return !x.ok; })[0], why = gate ? gate.reason_code : g.error || run && run.state === "FAILED" && run.reason_code;
    if (why === "NO_SCHEDULABLE_ELEMENTS") { add(names[2], "fail", blocked(gate, pid, base, rev)); return rest(3); }
    if (run && run.state === "FAILED" && !gate && !g.error && run.reason_code === "STEP_FAILED") { add(names[2], "fail", stopped(run, pid, base, rev), '<form id="prepare-programme" class="form inline"><button type="submit" class="btn">Run again</button></form>'); return rest(3); }
    if (why === "IFC_OWNER_PERMISSION_MISSING") add(names[2], "wait", "Both files need the purposes “Construction scheduling” and “Cost and time evaluation”. A project administrator can revoke the authorization in the record of a file. Then authorize it again with these purposes.");
    else add(names[2], why ? "fail" : run ? "wait" : "now", why ? "Not created: " + (FAILURE[why] || why) + "." : run ? "The saved programme does not belong to these conditions." : "Starting", gate ? "" :
      why || run || !requester(pid, rev) ? '<form id="prepare-programme" class="form inline">' + (requester(pid, rev) ? "" : '<label>Your name<input id="intake-who" maxlength="120" value="' + esc(ui.name) + '"></label>') + '<button type="submit" class="btn primary">' + (why ? "Try again" : "Create the programme") + "</button></form>" : "");
    return rest(3);
  }
  // RC14 (W03): the blocking condition and what to do, instead of a generic "Try again".
  function lacks(d) { return [[d.no_volume, "without a volume"], [d.no_grade, "without one strength class"], [d.no_rate, "with a class that has no declared rate"], [d.discrepancy, "with an authored volume that differs from the geometry"], [d.kind_not_supported, "of a kind that is not scheduled"]].filter(function (x) { return x[0]; }).map(function (x) { return n(x[0]) + " " + x[1]; }).join(", "); }
  function blocked(gate, pid, base, rev) {
    var d = gate && gate.detail || {}, out = [];
    [["baseline", "baseline"], ["revised", "revision"]].forEach(function (k) { var x = d[k[0]]; if (x && !x.ready) out.push("The " + k[1] + " has no element that can be scheduled" + (lacks(x) ? ": " + lacks(x) : "") + "."); });
    return (out.join(" ") || "No element can be scheduled.") + " Correct the model (see the elements listed above), export it again and add it as a new file. Nothing was estimated.";
  }
  function stopped(run, pid, base, rev) {
    var step = (run.steps || []).filter(function (s) { return s.state === "FAILED"; })[0], name = { IFC_QUANTITIES: "Read the quantities", ACTIVITIES: "Map elements to activities", FINDINGS: "Information findings", SCHEDULE: "Schedule", CHECK: "Check the programme", SAVE: "Save" };
    var left = [base, rev].map(function (x) { var b = x && body(pid, x); return b && b.result && b.result.totals ? b.result.totals.not_ready : 0; }).reduce(function (a, b) { return Math.max(a, b); }, 0);
    return "Not created: the step “" + (step ? name[step.id] || step.id : "unknown") + "” stopped." + (step && step.id === "ACTIVITIES" && left ? " " + n(left) + " elements cannot be scheduled (listed above); if no element is left, correct the model first." : " Run it again; if it stops again, the run record in the programme history names the step.");
  }
  // The programme run is recorded under the name of the person who authorized the revision.
  function requester(pid, rev) { var b = rev && body(pid, rev); return b && b.authorization && b.authorization.status === "AUTHORIZED" ? b.authorization.by : ""; }
  function run(pid, rev) { var who = requester(pid, rev) || ui.name.trim(); return who ? A.generationStart(who, R.generationChanged || tick) : null; }
  function issues(r) {
    var rows = r.issues.map(function (i) {
      var t = (i.code === "NO_VOLUME" && r.resolution === "RESOLVED" ? ISSUE.NO_VOLUME_RESOLVED : ISSUE[i.code]) || [i.code, ""];
      return "<li><strong>" + (i.code === "STOREYS_UNUSABLE" ? "The model has " : n(i.count) + (i.count === 1 ? " element with " : " elements with ")) + esc(t[0]) + "</strong>" + (i.kinds.length ? " (" + esc(i.kinds.map(kind).join(", ")) + ")" : "") + ". " + esc(t[1]) +
        (i.examples.length ? "<br><small>For example: " + esc(i.examples.slice(0, 3).map(function (e) { return (e.name || e.global_id) + (i.code === "NO_RATE" && e.materials.length ? " (" + e.materials.join(", ") + ")" : "") + (i.code === "NO_VOLUME" && e.reason ? " (" + e.reason + ")" : ""); }).join(", ")) + "</small>" : "") + "</li>";
    }).join("");
    return (rows ? '<ul class="in-issues">' + rows + "</ul>" : "") + (r.totals.not_ready ? "<p>Elements that cannot be scheduled are left out of time and cost. They are not counted as zero.</p>" : "") +
      '<details><summary>Elements and quantities by kind</summary><div class="table-wrap"><table class="status"><thead><tr><th>Kind</th><th>Elements</th><th>Can be scheduled</th><th>Concrete, m³</th></tr></thead><tbody>' +
      r.classes.map(function (c) { return "<tr><td>" + esc(kind(c.ifc_class)) + "</td><td>" + n(c.elements) + "</td><td>" + n(c.ready) + "</td><td>" + (c.ready ? n(c.concrete_m3, 2) : "") + "</td></tr>"; }).join("") + "</tbody></table></div></details>";
  }

  /* ---------- page ---------- */
  var WORD = { done: "Done", now: "In progress", wait: "Waiting for you", warn: "Please check", fail: "Problem", todo: "Not started" }, SIGN = { done: "✓", now: "…", wait: "!", warn: "!", fail: "✕", todo: "" };
  function steps(title, l) {
    return l.length ? '<section class="in-track"><h3>' + esc(title) + "</h3><ol>" + l.map(function (s) {
      return '<li class="in-step in-' + s.state + '"><span class="in-sign" aria-hidden="true">' + SIGN[s.state] + "</span><div><strong>" + esc(s.label) + '</strong> <span class="in-word">' + WORD[s.state] + "</span>" + (s.text ? "<p>" + esc(s.text) + "</p>" : "") + (s.state === "todo" ? "" : s.html) + "</div></li>";
    }).join("") + "</ol></section>" : "";
  }
  function status(pid) { return '<div class="in-tracks">' + steps("Baseline", fileSteps(pid, "baseline")) + steps("Revision", fileSteps(pid, "revised")) + steps("Time and cost", pairSteps(pid)) + "</div>"; }
  function sending() {
    if (ui.phase === "reading") return "<p><strong>Reading " + esc(ui.file) + "</strong> after your confirmation.</p>";
    if (ui.phase === "sending") return "<p><strong>Sending " + esc(ui.file) + '</strong></p><progress max="100" value="' + ui.percent + '" aria-label="Upload progress"></progress> ' + ui.percent + " %";
    if (ui.phase === "storing") return "<p><strong>" + esc(ui.file) + " received.</strong> Checking the file header and storing it.</p>";
    if (ui.error) return '<div class="in-error" role="alert"><strong>' + esc(ui.error) + "</strong>" + list(ui.help) + "</div>";
    return ui.note ? '<p class="in-note" role="status">' + esc(ui.note) + "</p>" : "";
  }
  function panel() {
    var pid = project();
    if (!pid) return "";
    if (ui.project !== pid) { var name = ui.name; ui = blank(pid); ui.name = name; }
    var role = ui.role || (stored("baseline") ? "revised" : "baseline"), off = ui.phase ? " disabled" : "";
    var radio = function (v, t) { return '<label><input type="radio" name="intake-role" value="' + v + '"' + (role === v ? " checked" : "") + off + "> " + t + "</label>"; };
    return '<section class="panel" id="intake"><h2>Import a model</h2><div class="in-top"><div><div class="in-sources" role="group" aria-label="Where the model comes from">' +
      Object.keys(SOURCE).map(function (k) { return '<button type="button" class="btn' + (ui.source === k ? " primary" : "") + '" aria-pressed="' + (ui.source === k) + '" data-intake-source="' + k + '">' + SOURCE[k][0] + "</button>"; }).join("") + "</div>" + list(SOURCE[ui.source][1]) + "</div>" +
      '<div><fieldset class="in-role"><legend>This file is the</legend>' + radio("baseline", "baseline, the original model") + radio("revised", "revision, the changed model") + "</fieldset>" + roleHint(role) +
      '<label class="in-drop" id="intake-drop"><input type="file" id="intake-file"' + off + '><strong>Drop an IFC file here</strong><span>or choose a file</span></label><div id="intake-send" aria-live="polite">' + sending() + '</div></div></div><div id="intake-auth">' + card(pid) + '</div><div id="intake-status">' + status(pid) + "</div></section>";
  }
  function roleHint(role) {
    var b = stored("baseline");
    return '<p class="in-hint">' + (b ? (role === "revised" ? "Baseline stored: " + esc(b.original_filename) + ". The next file is added as its revision." : "A baseline is stored (" + esc(b.original_filename) + "). A new baseline replaces it; earlier comparisons are kept.") : "Start with the baseline, the original model. Then add the revision.") + "</p>";
  }
  function redraw() { var p = doc.getElementById("intake"), h = p && panel(); if (h) { p.outerHTML = h; drawn = ""; cardDrawn = ""; } }
  // The card is drawn again only when its files or its message change, so that a typed name and the ticks stay.
  function drawCard(pid) {
    var box = doc.getElementById("intake-auth"), sign = (ui.pending ? "pending:" + ui.pending.name + ui.pending.size + "|" : "") + waitingFiles(pid).map(function (f) { return f.rev.revision_id + f.body.authorization.status; }).join() + "|" + ui.busy + "|" + ui.refused;
    if (!box || sign === cardDrawn) return;
    var f = doc.activeElement, id = f && box.contains(f) ? f.id : "";
    box.innerHTML = card(pid); cardDrawn = sign;
    if (id && doc.getElementById(id)) doc.getElementById(id).focus({ preventScroll: true });
  }
  function say() { var b = doc.getElementById("intake-send"); if (b) b.innerHTML = sending(); }
  // Runs while the panel is open. Only a changed state is drawn, so that a typed name and an opened list stay as they are.
  function tick() {
    var pid = project();
    if (!pid || !doc.getElementById("intake-status")) return;
    if (ui.project !== pid) redraw();
    var base = stored("baseline"), rev = stored("revised"), key = base && rev ? pid + base.revision_id + rev.revision_id : null, c = comparison(pid, base, rev);
    [base, rev].forEach(function (x) { if (x) check(pid, x); });
    // Both files are authorized and readable: compare them once. A comparison that is already open is never replaced, except after a new upload here.
    if (key && !tried[key] && !compared(c) && (ui.fresh || !compared(A.compareLast())) && A.evidenceState() !== "LOADING" && [base, rev].every(function (x) { return may(body(pid, x), "comparison"); })) {
      tried[key] = "run";
      A.compareStoredPair(pid).catch(function () { return null; }).then(function () { tried[key] = "done"; tick(); });
    }
    // The permission for programmes can arrive after the comparison: read the run conditions again.
    var g = generation(c), gate = g && g.body && !g.running && (g.body.gates || []).filter(function (x) { return !x.ok; })[0];
    if (gate && gate.reason_code === "IFC_OWNER_PERMISSION_MISSING" && Date.now() - asked > 5000 && [base, rev].every(function (x) { return may(body(pid, x), "cost_time"); })) { asked = Date.now(); A.generationRead(pid, c.body.assessment_id, tick); }
    // Both files were authorized in this page for programmes and there has been no run yet: the programme is created without another click.
    var id = compared(c) && c.body.assessment_id;
    if (id && !started[id] && g && g.body && g.body.ready && !g.running && !g.body.busy && !g.error && !g.body.run && !programmes(c) && A.opsState() && A.opsState().body && [base, rev].every(function (x) { return requester(pid, x); })) { started[id] = true; run(pid, rev); }
    if (ui.fresh && ui.note && compared(c) && programmes(c)) { ui.note = ""; say(); } // the steps below are complete
    drawCard(pid);
    var box = doc.getElementById("intake-status"), html = status(pid);
    if (html === drawn) return;
    var f = doc.activeElement, id = f && box.contains(f) ? f.id : "", open = Array.from(box.querySelectorAll("details")).map(function (d) { return d.open; });
    box.innerHTML = drawn = html;
    box.querySelectorAll("details").forEach(function (d, i) { d.open = !!open[i]; });
    var e = id && doc.getElementById(id);
    if (e) { e.focus({ preventScroll: true }); if (e.value && e.setSelectionRange) e.setSelectionRange(e.value.length, e.value.length); }
  }

  /* ---------- sending ---------- */
  function send(text) {
    return new Promise(function (done) {
      var x = new global.XMLHttpRequest();
      x.open("POST", "/v1/ifc/revisions"); x.setRequestHeader("Content-Type", "application/json");
      x.upload.onprogress = function (e) { if (e.lengthComputable) { ui.percent = Math.round(e.loaded / e.total * 100); if (e.loaded === e.total) ui.phase = "storing"; say(); } };
      x.onload = function () { var b = null; try { b = JSON.parse(x.responseText); } catch (e) { b = null; } done({ http: x.status, body: b }); };
      x.onerror = function () { done({ http: 0, body: null }); };
      x.send(text);
    });
  }
  // Base64 of bytes that were already read once (after the confirmation).
  function base64(buf) { var b = new Uint8Array(buf), out = "", step = 0x8000; for (var i = 0; i < b.length; i += step) out += String.fromCharCode.apply(null, b.subarray(i, i + step)); return global.btoa(out); }
  function fail(message, help, source) { ui.phase = ""; ui.note = ""; ui.error = message; ui.help = help || []; if (source) ui.source = source; redraw(); tick(); }
  // A file was chosen (field, drop or a model card). Only its name and size are looked at; the declaration card asks for the confirmation.
  function take(file, asRole) {
    var pid = project();
    if (!file || !pid || ui.phase || ui.busy) return false;
    if (ui.project !== pid) { var typed = ui.name; ui = blank(pid); ui.name = typed; }
    var picked = doc.querySelector('input[name="intake-role"]:checked'), role = asRole === "baseline" || asRole === "revised" ? asRole : picked ? picked.value : "baseline";
    ui.role = role; ui.error = ui.note = ""; ui.help = []; ui.file = file.name; ui.pending = null; ui.refused = ""; ui.sure = false;
    var no = refuse(file.name, file.size, "");
    if (no) { fail(no[0] + " Nothing was read or sent.", no[1], no[2]); return false; }
    if (role === "revised" && !stored("baseline")) { fail(HELP.BASELINE_REQUIRED[0] + " Nothing was read or sent.", HELP.BASELINE_REQUIRED[1]); return false; }
    // RC14 (W02): no browser pop-up. A replaced baseline and a file that looks already stored are said in the card itself; nothing is read for this.
    var base = role === "baseline" ? stored("baseline") : null, same = known(pid).filter(function (r) { return r.original_filename === file.name && r.size_bytes === file.size; })[0] || null;
    ui.pending = { pid: pid, file: file, name: file.name, size: file.size, role: role, replaces: base, same: same };
    ui.note = "Confirm the authorization below. The file is read only after you confirm.";
    redraw(); tick();
    var n = doc.getElementById("auth-name"); if (n) n.focus();
    return true;
  }
  // Stored files of this project (name and size only), for the hint that a chosen file may already be stored.
  function known(pid) {
    var h = A.ifcHistoryLast(), all = h && h.project === pid && h.body && h.body.history ? h.body.history.revisions : [];
    return all.length ? all : ["baseline", "revised"].map(stored).filter(Boolean);
  }
  // Cancel: the chosen file is let go without being read.
  function cancel(why) {
    if (!ui.pending || ui.busy) return;
    var kept = why === "same" && ui.pending.same;
    ui.pending = null; ui.sure = false; ui.refused = ""; ui.role = ""; ui.error = ""; ui.help = [];
    ui.note = kept ? "The stored file " + kept.original_filename + " is kept. Nothing was read or sent." : "Cancelled. The file was not read and nothing was sent.";
    redraw(); tick();
  }
  // After the confirmation: read the bytes once, hash them, and send them together with the declaration bound to that SHA-256.
  async function deliver(pid, who) {
    var f = ui.pending, buf, hex, r;
    ui.busy = true; ui.phase = "reading"; ui.file = f.name; say(); drawCard(pid);
    try { buf = await f.file.arrayBuffer(); hex = await A.sha256HexBytes(buf); } catch (e) { ui.busy = false; ui.pending = null; ui.phase = ""; return fail("The file could not be read. Nothing was sent.", ["Close it in other programs and choose it again."]); }
    var declaration = { authorized_by: who, scopes: ui.scopes.slice(), confirmed: true, file_sha256: hex };
    ui.phase = "sending"; ui.percent = 0; ui.note = ""; say();
    try { r = await send(JSON.stringify({ project_id: pid, role: f.role, filename: f.name, content_base64: base64(buf), authorization: declaration })); } catch (e) { r = { http: 0, body: null }; }
    buf = null; ui.busy = false; ui.pending = null; ui.sure = false; ui.refused = "";
    if (ui.project !== pid) return; // another project was opened meanwhile; its own panel starts empty
    if (r.http === 0) return fail("The connection was lost during the upload. It is not known whether the file was stored.", ["Check that the application is running, reload the page and look at the file names before you try again."]);
    if (r.http !== 201 && r.http !== 200) { var code = r.body && r.body.reason_code, h = HELP[code]; return fail((h ? h[0] : REFUSED[code] || "The server refused the file" + (code ? " (" + code + ")" : "") + ".") + " Nothing was stored.", h ? h[1] : []); }
    ui.phase = ""; ui.role = ""; ui.fresh = true; tried = {};
    ui.note = r.http === 200 ? "This file is already stored. Nothing was added. Your authorization was recorded." : "File received and authorized. The check, the comparison and the programme run by themselves.";
    await A.ifcHistory(pid);
    if (project() !== pid) return;
    R.showPage("model"); tick();
  }

  // The panel comes first on the page. The model cards, the comparison and the file store below stay as they were.
  R.model = function () {
    var html = model(), at = html.indexOf('<div class="upload-grid">'), p = at < 0 ? "" : panel();
    drawn = cardDrawn = "";
    return p ? html.slice(0, at) + p + html.slice(at) : html;
  };
  if (doc && doc.addEventListener) {
    doc.addEventListener("click", function (e) {
      var x = e.target && e.target.closest && e.target.closest("[data-intake-cancel]");
      if (x) { e.preventDefault(); cancel(x.getAttribute("data-intake-cancel")); return; }
      // RC15: the one place to choose an IFC file. A model card only opens it with the role set.
      var pick = e.target && e.target.closest && e.target.closest("[data-intake-pick]");
      if (pick) {
        e.preventDefault();
        if (!ui.phase) { ui.role = pick.getAttribute("data-intake-pick") === "revised" ? "revised" : "baseline"; redraw(); }
        var box = doc.getElementById("intake"), inp = doc.getElementById("intake-file");
        if (box && box.scrollIntoView) box.scrollIntoView({ block: "start" });
        if (inp) inp.focus({ preventScroll: true });
        return;
      }
      var t = e.target && e.target.closest && e.target.closest("[data-intake-source],[data-intake-compare]");
      if (!t) return;
      if (t.dataset.intakeSource) { ui.source = t.dataset.intakeSource; ui.error = ""; redraw(); var b = doc.querySelector('[data-intake-source="' + ui.source + '"]'); if (b) b.focus({ preventScroll: true }); } else tried = {};
      tick();
    });
    doc.addEventListener("change", function (e) { var t = e.target; if (t && t.id === "intake-file") { var f = t.files[0]; t.value = ""; take(f); } if (t && t.name === "intake-role") ui.role = t.value; });
    doc.addEventListener("input", function (e) {
      var t = e.target, f = t && t.form;
      if (t && (t.id === "intake-who" || t.id === "auth-name")) { ui.name = t.value; try { global.sessionStorage.setItem("pmi-typed-name", t.value); } catch (x) { /* not kept */ } }
      if (t && t.id === "auth-sure") ui.sure = t.checked;
      if (f && f.id === "authorize-files" && t.name === "scope") { // a purpose includes the ones above it
        var at = SCOPES.map(function (s) { return s[0]; }).indexOf(t.value);
        ui.scopes = SCOPES.slice(0, t.checked ? at + 1 : at).map(function (s) { return s[0]; });
        f.querySelectorAll('input[name="scope"]').forEach(function (x) { x.checked = ui.scopes.indexOf(x.value) >= 0; });
      }
      if (f && f.classList.contains("in-undo")) ui.undo[f.dataset.revision] = { by: f.elements.revoked_by.value, why: f.elements.reason.value, note: "" };
    });
    doc.addEventListener("submit", function (e) {
      var f = e.target, id = f && f.id, pid = project();
      if (id === "authorize-files") { e.preventDefault(); authorize(); }
      else if (f && f.classList && f.classList.contains("in-undo")) { e.preventDefault(); undo(f); }
      else if (id === "prepare-programme" && pid) { e.preventDefault(); run(pid, stored("revised")); tick(); }
    });
    ["dragover", "dragleave", "drop"].forEach(function (k) {
      doc.addEventListener(k, function (e) {
        var box = doc.getElementById("intake-drop"), over = box && e.target && box.contains(e.target);
        if (!box || e.target && e.target.type === "file" && !over) return; // the file fields of the model cards keep their own drop
        e.preventDefault(); // a file dropped beside the field must not replace the page
        box.classList.toggle("in-over", !!over && k === "dragover");
        if (over && k === "drop" && e.dataTransfer) take(e.dataTransfer.files[0]);
      });
    });
    global.setInterval(tick, 1500);
  }
  R.intake = { card: card, authorize: authorize, refuse: refuse, fileSteps: fileSteps, pairSteps: pairSteps, take: take, cancel: cancel, tick: tick, checks: checks, pending: function () { return ui.pending ? { name: ui.pending.name, size: ui.pending.size, role: ui.pending.role } : null; } };
})(window);
