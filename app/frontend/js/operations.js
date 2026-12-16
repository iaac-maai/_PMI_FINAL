/* Operational workflow pages: project objectives, operational Gantt, constraints, forecast, mitigation and decision record.
 * Everything shown comes from GET .../objectives and GET .../comparisons/<CMP>/operations. No date, cost or status is computed here. */
(function (global, doc) {
  "use strict";
  var A = global.PMIAdapters, R = global.PMIRender, esc = R.esc;
  var ui = { project: null, draft: null, comparison: null, option: null, activity: null, costs: {}, note: "", costNote: "" };
  var MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DAY = 86400000;

  /* ---------- text ---------- */
  function day(v) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(v || ""); return m ? +m[3] + " " + MONTH[m[2] - 1] + " " + m[1] : "Not declared"; }
  function at(v) { return Number.isFinite(Date.parse(v)) ? day(new Date(v).toISOString()) + " " + new Date(v).toISOString().slice(11, 16) : "Not computed"; }
  function tag(status) {
    var t = { EXCEEDED: "EXCEEDED", WITHIN: "WITHIN" }[status] || "NOT ASSESSED";
    return '<span class="ops-tag ops-' + t.toLowerCase().replace(" ", "-") + '">' + t + "</span>";
  }
  function shortActivity(a) { return String(a.label || a.activity_id).replace(/^Concrete placement /, "").replace(/ \(concrete-only package\)$/, "").replace(/^([a-z]+) (\S+)(.*)$/, "$2 $1$3"); }
  function optionText(label) { return String(label || "").split(": ").pop().replace(/->/g, "→"); }
  function people(list) {
    return (list || []).map(function (p) { return p.role + (p.names && p.names.length ? " (" + p.names.join(", ") + ")" : ""); }).join(", ") || "Unassigned";
  }
  function table(head, rows, extra) {
    return '<div class="table-wrap" tabindex="0"><table class="status ops-table ' + (extra || "") + '"><thead><tr>' + head.map(function (h) { return '<th scope="col">' + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" + rows.join("") + "</tbody></table></div>";
  }
  function programmeOf(b, key) { return b.programmes.filter(function (p) { return p.key === key; })[0] || null; }
  function programmeName(p) { return p.key.indexOf("option:") === 0 ? "Option " + p.key.slice(7) : p.label; }

  /* ---------- state ---------- */
  function objectivesSlot() {
    var id = R.projectIdentifier(), slot = A.objectives();
    if (ui.project !== id) { ui.project = id; ui.draft = null; ui.note = ""; }
    if (id && (!slot || slot.project !== id)) { A.objectivesLoad(id); slot = A.objectives(); }
    return slot && slot.project === id ? slot : null;
  }
  function record() {
    var s = A.opsState(), key = s && s.assessment ? s.project + "|" + s.assessment : null;
    if (key && ui.comparison !== key) { ui.comparison = key; ui.option = null; ui.activity = null; ui.costs = {}; ui.costNote = ""; }
    return s;
  }
  // The third programme in the Gantt: the one the person chose to show, otherwise the selected one. Nothing is recommended here.
  function compared(b) {
    if (ui.option === "none") return null;
    return ui.option && programmeOf(b, ui.option) || programmeOf(b, "proposed");
  }
  function shownProgrammes(b) {
    var other = compared(b);
    return [programmeOf(b, "baseline"), programmeOf(b, "revised")].concat(other ? [other] : []);
  }
  function waiting(s) {
    if (!s) return A.compareLast() && A.compareLast().body ? '<p class="loading" role="status">Loading the operational record</p>' :
      '<p class="note">No comparison is open. Upload a baseline and a revised model in <a href="#model">Model Intelligence</a>.</p>';
    if (s.pending) return '<p class="loading" role="status">Loading the operational record</p>';
    return s.error ? '<p class="warning" role="alert">' + esc(s.error) + "</p>" : "";
  }
  function message(s) { return s && s.message ? '<p class="flash" role="status">' + esc(s.message) + "</p>" : ""; }

  /* ---------- project setup ---------- */
  var FIELDS = [["project_start", "Project start", "date"], ["target_completion", "Project target completion", "date"], ["concrete_finish_target", "Structure deadline", "date"],
    ["budget_total_eur", "Total project budget (EUR)", "number"], ["budget_concrete_eur", "Structural works budget (EUR)", "number"]];
  var EXTRA = [["extra_days_stage_3", "Extra days for Stage 3 if a revision leaves requirements open"], ["extra_days_stage_4", "Extra days for Stage 4 if a revision leaves requirements open"]], LINK = "stage_5_follows_concrete";
  var STAGES = ["Strategic Definition", "Preparation and Briefing", "Concept Design", "Spatial Coordination", "Technical Design", "Manufacturing and Construction", "Handover", "Use"];
  // Values typed in the onboarding are offered for checking. They are saved only by a person.
  function startDraft(body) {
    var c = body.current, p = A.activeProject() || {}, d = { entered_by: "", stakeholders: [], stages: STAGES.map(function (x, i) { return { stage: String(i), start: "", finish: "" }; }) };
    FIELDS.forEach(function (f) { d[f[0]] = c && c[f[0]] !== null ? String(c[f[0]]) : ""; });
    EXTRA.forEach(function (f) { d[f[0]] = c && c[f[0]] !== null ? String(c[f[0]]) : ""; });
    d[LINK] = c && c[LINK] !== null ? String(c[LINK]) : "";
    if (c) {
      d.stages = c.stages.map(function (s) { return Object.assign({}, s); });
      d.stakeholders = c.stakeholders.map(function (s) { return Object.assign({}, s); });
      return d;
    }
    var b = p.baseline || {}, s = p.stakeholders || {}, ISO = /^\d{4}-\d\d-\d\d$/;
    if (ISO.test(b.startDate || "")) d.project_start = b.startDate;
    if (ISO.test(b.completionDate || "")) d.target_completion = b.completionDate;
    if (b.currency === "EUR" && /^\d+(\.\d+)?$/.test(b.budget || "")) d.budget_total_eur = b.budget;
    // "Engineer" does not say which discipline, so its role stays open.
    [["projectManager", "Project manager"], ["architect", "Architect"], ["engineer", ""], ["contractor", "Contractor"], ["client", "Client"]].forEach(function (x) {
      if (s[x[0]]) d.stakeholders.push({ name: s[x[0]], role: x[1] });
    });
    d.copied = !!(d.project_start || d.target_completion || d.budget_total_eur || d.stakeholders.length);
    return d;
  }
  function setupForm(body) {
    var d = ui.draft && ui.draft.touched ? ui.draft : (ui.draft = startDraft(body)), V = function (v) { return ' value="' + esc(v) + '"'; };
    return '<form id="ops-objectives-form" class="form ops-form" novalidate>' +
      (d.copied ? '<p class="note">Copied from the setup in this browser. Check the values, then save them.</p>' : "") +
      '<div class="ops-fields">' + FIELDS.map(function (f) {
        return "<label>" + f[1] + '<input name="' + f[0] + '" type="' + f[2] + '"' + (f[2] === "number" ? ' min="0" step="0.01" inputmode="decimal"' : "") + V(d[f[0]]) + "></label>";
      }).join("") + "</div>" +
      R.disclosure("RIBA stage timelines", table(["Stage", "Start", "Deadline"], d.stages.map(function (s, i) {
        return '<tr><th scope="row">' + i + " · " + STAGES[i] + '</th><td><input type="date" aria-label="Stage ' + i + ' start" name="stage_start_' + i + '"' + V(s.start) +
          '></td><td><input type="date" aria-label="Stage ' + i + ' deadline" name="stage_finish_' + i + '"' + V(s.finish) + "></td></tr>";
      })) +
      '<p class="note">Stages 0 to 2 keep these dates. Stages 3, 4 and 5 are assessed. Stages 6 and 7 keep their length and move when the stage before them moves.</p><div class="ops-fields"><label>Does the rest of Stage 5 wait for the structural works?<select name="' + LINK + '">' +
      [["", "Not declared: Stage 5 is not assessed"], ["true", "Yes, a delay moves Stage 5 by the same days"], ["false", "No, it is independent"]].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === d[LINK] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></label>" +
      EXTRA.map(function (f) { return "<label>" + f[1] + '<input name="' + f[0] + '" type="number" min="0" max="730" step="1" inputmode="numeric"' + V(d[f[0]]) + "></label>"; }).join("") + '</div><p class="note">Leave the extra days empty when no agreed duration exists. Then no delay is calculated for that stage.</p>', d.stages.some(function (s) { return s.start || s.finish; })) +
      "<h3>Stakeholders</h3>" + (d.stakeholders.length ? table(["Name or organization", "Role", ""], d.stakeholders.map(function (s, i) {
        return '<tr><td><input aria-label="Stakeholder ' + (i + 1) + ' name" name="person_name_' + i + '" maxlength="120"' + V(s.name) + '></td><td><select aria-label="Stakeholder ' + (i + 1) + ' role" name="person_role_' + i + '"><option value="">Choose a role</option>' +
          body.roles.map(function (r) { return "<option" + (r === s.role ? " selected" : "") + ">" + esc(r) + "</option>"; }).join("") + '</select></td><td><button type="button" class="btn" data-ops="remove-person" data-index="' + i + '">Remove</button></td></tr>';
      })) : '<p class="note">No stakeholder is named.</p>') +
      '<div class="actions"><button type="button" class="btn" id="ops-add-person" data-ops="add-person">Add stakeholder</button></div>' +
      '<p class="note">Responsibilities per requirement are assigned in <a href="#raci">Responsibilities (RACI)</a>.</p>' +
      '<label>Your name<input name="entered_by" maxlength="120" autocomplete="off"' + V(d.entered_by) + "></label>" +
      '<p id="ops-objectives-message" class="note" role="status" aria-live="polite">' + esc(ui.note) + "</p>" +
      '<button type="submit" class="btn primary">Save objectives</button></form>';
  }
  function setup() {
    var s = objectivesSlot();
    if (!s || s.pending) return '<p class="loading" role="status">Loading the project objectives</p>';
    if (s.error) return '<p class="warning" role="alert">' + esc(s.error) + "</p>";
    var b = s.body, c = b.current, eur = function (v) { return v === null ? "Not declared" : R.money(v); };
    var summary = c ? '<p class="note">Version ' + b.version + ", saved by " + esc(b.entered_by) + ", " + esc(at(b.recorded_utc)) + " UTC.</p>" +
      '<dl class="kv">' + [["Project start", day(c.project_start)], ["Target completion", day(c.target_completion)], ["Structure deadline", day(c.concrete_finish_target)], ["Total budget", eur(c.budget_total_eur)], ["Structural works budget", eur(c.budget_concrete_eur)],
        ["RIBA stages with dates", c.stages.filter(function (x) { return x.start || x.finish; }).length + " of 8"],
        ["Stakeholders", c.stakeholders.map(function (x) { return x.name + " (" + x.role + ")"; }).join(", ") || "None named"]].map(function (x) { return "<dt>" + x[0] + "</dt><dd>" + esc(x[1]) + "</dd>"; }).join("") + "</dl>" :
      "<p><strong>No objectives are saved yet.</strong> Enter a deadline or a budget, and PMI checks every programme against it.</p>";
    var history = b.history.length ? R.disclosure("Objectives history", table(["Version", "Saved (UTC)", "By", "Target completion", "Structure deadline", "Total budget", "Structural works budget"], b.history.map(function (h) {
      var o = h.objectives;
      return "<tr><td>" + [h.version, at(h.recorded_utc), h.entered_by, day(o.target_completion), day(o.concrete_finish_target), eur(o.budget_total_eur), eur(o.budget_concrete_eur)].map(esc).join("</td><td>") + "</td></tr>";
    }))) : "";
    return message(s) + summary + R.disclosure(c ? "Change objectives" : "Declare objectives", setupForm(b), !c || !!(ui.draft && ui.draft.touched)) + history + '<p class="fine">' + esc(b.notice) + "</p>";
  }
  // Target and budget of the project status: the saved objectives, never an assumption. Progress on site has no source yet.
  function facts() {
    var s = A.objectives(), c = s && s.project === R.projectIdentifier() && s.body && s.body.current;
    return '<div class="project-facts">' + [["Target", c && c.target_completion && day(c.target_completion)], ["Budget", c && c.budget_total_eur !== null && R.money(c.budget_total_eur)], ["Actual progress", null]].map(function (x) {
      return "<div><strong>" + x[0] + "</strong><br>" + esc(x[1] || "Not supplied") + "</div>";
    }).join("") + "</div>";
  }
  function readDraft(form) {
    var d = ui.draft, v = function (n) { var f = form.elements[n]; return f ? String(f.value) : ""; };
    if (!d) return null;
    FIELDS.forEach(function (f) { d[f[0]] = v(f[0]); });
    EXTRA.forEach(function (f) { d[f[0]] = v(f[0]); });
    d[LINK] = v(LINK);
    d.entered_by = v("entered_by");
    d.stages.forEach(function (s, i) { s.start = v("stage_start_" + i); s.finish = v("stage_finish_" + i); });
    d.stakeholders.forEach(function (s, i) { s.name = v("person_name_" + i); s.role = v("person_role_" + i); });
    d.touched = true;
    return d;
  }
  function fieldName(f) {
    var m = /^(stages|stakeholders)\.(\d+)$/.exec(f || ""), hit = FIELDS.concat(EXTRA, [[LINK, "the Stage 5 link"]]).filter(function (x) { return x[0] === f; })[0];
    return m ? (m[1] === "stages" ? "RIBA Stage " + m[2] : "stakeholder " + (+m[2] + 1)) : hit ? hit[1] : "the form";
  }
  async function saveObjectives(form) {
    var d = readDraft(form), slot = A.objectives(), bad = null;
    if (!d || !slot || slot.saving) return;
    var say = function (t) { ui.note = t; var box = doc.getElementById("ops-objectives-message"); if (box) box.textContent = t; };
    // A half-typed date reads as empty. It must not be saved as "not declared".
    Array.prototype.forEach.call(form.elements, function (x) { if (!bad && x.validity && !x.validity.valid) bad = x; });
    if (bad) { var fold = bad.closest && bad.closest("details"); if (fold) fold.open = true; bad.focus(); return say("Check " + (bad.getAttribute("aria-label") || fieldName(bad.name)) + ". Nothing was saved."); }
    if (!/\p{L}{2}/u.test(d.entered_by)) return say("Enter your name before saving.");
    var num = function (v) { return v === "" ? null : Number(v); };
    say("Saving…");
    var r = await A.objectivesSave({ project_start: d.project_start, target_completion: d.target_completion, concrete_finish_target: d.concrete_finish_target, budget_total_eur: num(d.budget_total_eur), budget_concrete_eur: num(d.budget_concrete_eur),
      extra_days_stage_3: num(d.extra_days_stage_3), extra_days_stage_4: num(d.extra_days_stage_4), stage_5_follows_concrete: d[LINK] === "" ? null : d[LINK] === "true",
      stages: d.stages.map(function (s) { return { stage: s.stage, start: s.start, finish: s.finish }; }), stakeholders: d.stakeholders.map(function (s) { return { name: s.name.trim(), role: s.role }; }) }, d.entered_by);
    if (r.superseded) return;
    if (r.ok || r.reloaded) { ui.draft = null; ui.note = ""; return draw("setup", true); }
    say(r.code === "OBJECTIVES_INVALID" ? "Check " + fieldName(r.field) + ". Nothing was saved." : r.code === "OBJECTIVES_NO_CHANGE" ? "Nothing changed." : "Nothing was saved. Reason: " + (r.code || "unknown") + ".");
  }

  /* ---------- Gantt ---------- */
  var W = 1140, L = 290, KIND = ["baseline", "revised", "option"];
  function scale(range) { return function (t) { return L + (t - range[0]) / (range[1] - range[0]) * (W - L - 12); }; }
  function deadlines(d) {
    return [["project_start", "Project start", d.project_start, 0], ["concrete_finish_target", "Structure deadline", d.concrete_finish_target, DAY], ["stage_5_finish", "Stage 5 deadline", d.stages[5].finish, DAY], ["target_completion", "Target completion", d.target_completion, DAY]]
      .filter(function (x) { return x[2]; }).map(function (x) { return { id: x[0], label: x[1], date: x[2], t: Date.parse(x[2]) + x[3] }; });
  }
  function axis(out, x, range, top, height) {
    var days = Math.round((range[1] - range[0]) / DAY), step = Math.max(1, Math.ceil(days / 9));
    for (var i = 0; i <= days; i += step) {
      var t = range[0] + i * DAY, iso = new Date(t).toISOString(), month = MONTH[+iso.slice(5, 7) - 1];
      out.push('<line class="grid" x1="' + x(t) + '" x2="' + x(t) + '" y1="' + top + '" y2="' + height + '"/>');
      if (i < days) out.push('<text class="axis" x="' + (x(t) + 3) + '" y="' + (top - 4) + '">' + esc(+iso.slice(8, 10) + " " + month + (days > 120 ? " " + iso.slice(2, 4) : "")) + "</text>");
    }
  }
  // Labels of the deadline lines stand on separate lines so that close dates stay readable.
  function marks(out, x, list, height) {
    list.forEach(function (m, i) {
      var p = x(m.t), late = p > 860, y = 12 + i * 14;
      out.push('<line class="ops-deadline' + (m.id === "project_start" ? " ops-start" : "") + '" x1="' + p + '" x2="' + p + '" y1="' + y + '" y2="' + height + '"/><text class="ops-deadline-text" text-anchor="' + (late ? "end" : "start") + '" x="' + (p + (late ? -4 : 4)) + '" y="' + y + '">' + esc(m.label + " · " + day(m.date)) + "</text>");
    });
  }
  function projectTimeline(d, shown) {
    var dates = [], lines = deadlines(d), stages = d.stages.filter(function (s) { return s.start || s.finish; });
    stages.forEach(function (s) { if (s.start) dates.push(Date.parse(s.start)); if (s.finish) dates.push(Date.parse(s.finish) + DAY); });
    lines.forEach(function (m) { dates.push(m.t); });
    if (!dates.length) return '<p class="note">No project or RIBA dates are declared. <a href="#pm">Declare objectives</a> in Project Management to place the stages and deadlines here.</p>';
    shown.forEach(function (p) { dates.push(Date.parse(p.start), Date.parse(p.completion)); if (p.riba) p.riba.stages.forEach(function (s) { if (s.finish) dates.push(Date.parse(s.finish) + DAY); }); });
    var lo = Math.floor(Math.min.apply(null, dates) / DAY) * DAY, hi = Math.ceil(Math.max.apply(null, dates) / DAY) * DAY + DAY, pad = Math.ceil((hi - lo) / DAY * 0.02) * DAY, range = [lo - pad, hi + pad], x = scale(range);
    var top = 30 + lines.length * 14, lane = 8 + Math.max(1, shown.length) * 12, H = top + stages.length * lane + shown.length * 24 + 8, y = top;
    var out = ['<svg class="gantt ops-gantt" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Declared RIBA stages, project deadlines and computed programmes">'];
    axis(out, x, range, top, H);
    stages.forEach(function (s) {
      var a = s.start ? Date.parse(s.start) : null, b = s.finish ? Date.parse(s.finish) + DAY : null, late = s.information_check && s.information_check.status === "EXCEEDED";
      out.push('<text class="label" x="8" y="' + (y + 16) + '">' + esc("Stage " + s.stage + " · " + s.name) + "</text>");
      // Original first, then the revised and the shown alternative. A moved deadline is outlined and named in days.
      [null].concat(shown.slice(1)).forEach(function (p, k) {
        var r = p && p.riba ? p.riba.stages[+s.stage] : null, from = r ? r.start && Date.parse(r.start) : a, to = r ? r.finish && Date.parse(r.finish) + DAY : b, top = y + 4 + k * 12, moved = r && r.finish_shift_days > 0;
        if (p && !r) return;
        var open = r && r.status === "NOT_ASSESSED", title = "<title>" + esc((p ? programmeName(p) : "Original") + ", Stage " + s.stage + ": " + day(r ? r.start : s.start) + " to " + day(r ? r.finish : s.finish) + (r ? ". " + r.reason : "")) + "</title>";
        var cls = (k ? "ops-riba-" + KIND[k] : "ops-stage") + (moved ? " ops-over" : "") + (open ? " ops-unknown" : "");
        if (from && to) out.push('<rect class="' + cls + '" x="' + x(from) + '" y="' + top + '" width="' + Math.max(3, x(to) - x(from)) + '" height="9" rx="2">' + title + "</rect>");
        else if (from || to) out.push('<circle class="' + cls + '" cx="' + x(from || to) + '" cy="' + (top + 5) + '" r="4">' + title + "</circle>");
        var note = moved ? "+" + r.finish_shift_days + (r.finish_shift_days === 1 ? " day" : " days") : open ? "Not assessed" : !k && late ? "Ends after its information is needed" : "", edge = x(to || from), end = edge > 940;
        if (note) out.push('<text class="' + (open && !moved ? "ops-sub" : "ops-over-text") + '" text-anchor="' + (end ? "end" : "start") + '" x="' + (end ? x(from || to) - 5 : edge + 5) + '" y="' + (top + 9) + '">' + note + "</text>");
      });
      y += lane;
    });
    shown.forEach(function (p, i) {
      var late = p.checks.some(function (c) { return c.status === "EXCEEDED" && c.over_minutes; });
      out.push('<text class="label" x="8" y="' + (y + 16) + '">' + esc("Structure · " + (p.key === "proposed" ? "Selected proposal" : programmeName(p))) + '</text><rect class="ops-bar ops-' + KIND[i] + (late ? " ops-over" : "") + '" x="' + x(Date.parse(p.start)) + '" y="' + (y + 5) + '" width="' + Math.max(3, x(Date.parse(p.completion)) - x(Date.parse(p.start))) + '" height="13"><title>' +
        esc(programmeName(p) + ": " + at(p.start) + " to " + at(p.completion) + " UTC") + "</title></rect>");
      y += 24;
    });
    marks(out, x, lines, H);
    return out.join("") + "</svg>";
  }
  function activityChart(b, shown) {
    var ids = [], t = [], by = shown.map(function (p) { var m = {}; p.activities.forEach(function (a) { m[a.activity_id] = a; if (ids.indexOf(a.activity_id) < 0) ids.push(a.activity_id); t.push(Date.parse(a.start), Date.parse(a.finish)); }); return m; });
    var range = [Math.floor(Math.min.apply(null, t) / DAY) * DAY, Math.ceil(Math.max.apply(null, t) / DAY) * DAY];
    // A deadline close to the works extends the axis. Distant ones stay in the project timeline.
    var all = deadlines(b.declared), near = all.filter(function (m) { return m.t >= range[0] - 10 * DAY && m.t <= range[1] + 10 * DAY; });
    near.forEach(function (m) { range = [Math.min(range[0], m.t), Math.max(range[1], m.t)]; });
    range[1] += DAY;
    var x = scale(range), stages = b.declared.stages.filter(function (s) { return (s.start || s.finish) && (!s.start || Date.parse(s.start) < range[1]) && (!s.finish || Date.parse(s.finish) + DAY > range[0]); });
    var rowH = 14 * shown.length + 20, top = 30 + near.length * 14, body = top + stages.length * 18 + 4, H = body + ids.length * rowH + 6, row = {};
    ids.forEach(function (id, i) { row[id] = body + i * rowH; });
    var out = ['<svg class="gantt ops-gantt" viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="Activities: ' + esc(shown.map(programmeName).join(", ")) + '">'];
    axis(out, x, range, top, H);
    stages.forEach(function (s, i) {
      var a = s.start ? Math.max(range[0], Date.parse(s.start)) : range[0], e = s.finish ? Math.min(range[1], Date.parse(s.finish) + DAY) : range[1], y = top + i * 18;
      out.push('<text class="axis" x="8" y="' + (y + 12) + '">' + esc("RIBA Stage " + s.stage + " · " + s.name) + '</text><rect class="ops-stage" x="' + x(a) + '" y="' + (y + 2) + '" width="' + Math.max(2, x(e) - x(a)) + '" height="12"><title>' + esc("Stage " + s.stage + " declared: " + day(s.start) + " to " + day(s.finish)) + "</title></rect>");
    });
    // Dependencies and the chain that brings the delay are drawn for the revised programme.
    var revised = by[1], late = shown[1].activities.filter(function (a) { return a.exceeds.length; }), picked = revised[ui.activity];
    var chain = (picked && picked.exceeds.length ? picked : late[late.length - 1] || { cause: [] }).cause;
    ids.forEach(function (id, i) {
      var mine = by.map(function (m) { return m[id] || null; }), a = mine[1] || mine[2] || mine[0], open = a.requirements.filter(function (q) { return q.open; }).length, past = mine.some(function (m) { return m && m.exceeds.length; }), y = row[id], chosen = id === ui.activity;
      var bits = [!mine[1] ? "Removed" : a.change === "ADDED" ? "Added" : a.change === "MODIFIED" ? "Modified" : "", a.critical ? "Critical path" : "", open ? open + " requirements open" + (a.responsible.length ? "" : ", no responsible") : ""].filter(Boolean).join(" · ");
      out.push('<g role="button" tabindex="0" id="ops-act-' + i + '" data-ops-activity="' + esc(id) + '" aria-pressed="' + chosen + '" class="ops-act' + (chosen ? " selected" : "") + '" aria-label="' + esc(shortActivity(a) + (bits ? ", " + bits : "") + (past ? ", past a deadline" : "")) + '"><title>' +
        esc(shown.map(function (p, n) { return mine[n] ? programmeName(p) + ": " + at(mine[n].start) + " to " + at(mine[n].finish) : ""; }).filter(Boolean).join("\n")) + "</title>");
      out.push('<rect class="hit" x="0" y="' + y + '" width="' + W + '" height="' + rowH + '"/><text class="label" x="8" y="' + (y + 16) + '">' + esc(shortActivity(a)) + '</text><text class="ops-sub' + (a.change || !mine[1] ? " ops-changed" : "") + '" x="8" y="' + (y + 31) + '">' + esc(bits) + "</text>");
      mine.forEach(function (m, k) {
        if (!m) return;
        var top = y + 7 + k * 14, over = m.exceeds.length > 0, right = x(Date.parse(m.finish)), end = right > W - 110;
        m.segments.forEach(function (g) {
          var s = Date.parse(g.start || g[0]), e = Date.parse(g.finish || g[1]);
          out.push('<rect class="ops-bar ops-' + KIND[k] + (m.change ? " ops-mark" : "") + (over ? " ops-over" : "") + '" x="' + x(s) + '" y="' + top + '" width="' + Math.max(3, x(e) - x(s)) + '" height="11"/>');
        });
        if (over) out.push('<text class="ops-over-text" text-anchor="' + (end ? "end" : "start") + '" x="' + (end ? x(Date.parse(m.start)) - 8 : right + 5) + '" y="' + (top + 10) + '">Past deadline</text>');
      });
      out.push("</g>");
    });
    shown[1].activities.forEach(function (a) {
      a.predecessors.forEach(function (p) {
        var from = revised[p], hot = chain.indexOf(p) >= 0 && chain.indexOf(a.activity_id) >= 0;
        if (!from) return;
        var x1 = x(Date.parse(from.finish)), x2 = x(Date.parse(a.start));
        out.push('<path class="dep' + (hot ? " ops-cause" : "") + '" d="M' + x1 + " " + (row[p] + 26) + " H" + Math.max(x1 + 3, x2 - 5) + " V" + (row[a.activity_id] + 26) + " H" + x2 + '"/>');
      });
    });
    marks(out, x, near, H);
    var far = all.filter(function (m) { return near.indexOf(m) < 0; });
    return out.join("") + "</svg>" + (far.length ? '<p class="fine">Outside this time window, see the project timeline: ' + esc(far.map(function (m) { return m.label + " " + day(m.date); }).join(", ")) + ".</p>" : "");
  }
  function activityRecord(b, shown) {
    if (!ui.activity) return '<p class="note">Select an activity to see its dates, the cause of a delay, its information requirements and the responsible people.</p>';
    var names = {}, labels = {}, parts = [];
    b.programmes.forEach(function (p) { p.activities.forEach(function (a) { names[a.activity_id] = shortActivity(a); }); });
    b.programmes[0].checks.forEach(function (c) { labels[c.id] = c.label; });
    shown.forEach(function (p) { var a = p.activities.filter(function (z) { return z.activity_id === ui.activity; })[0]; if (a) parts.push({ p: p, a: a }); });
    if (!parts.length) return "";
    var a = (parts.filter(function (z) { return z.p.key === "revised"; })[0] || parts[parts.length - 1]).a;
    var rows = parts.map(function (z) {
      var n = z.a.shift_minutes;
      return '<tr><th scope="row">' + esc(programmeName(z.p)) + "</th><td>" + esc(at(z.a.start)) + "</td><td>" + esc(at(z.a.finish)) + "</td><td>" + esc(z.p.key === "baseline" ? "–" : n === null ? "Not in the baseline" : n === 0 ? "No change" : (n > 0 ? "+" : "") + R.duration(n)) + "</td><td>" +
        (z.a.exceeds.length ? tag("EXCEEDED") + " " + esc(z.a.exceeds.map(function (e) { return labels[e] || e; }).join(", ") + ", up to " + R.duration(z.a.exceeds_by_minutes) + " after that day ends") : "None exceeded") + "</td><td>" + esc(z.a.cause.map(function (c) { return names[c] || c; }).join(" → ") || "–") + "</td></tr>";
    });
    var req = a.requirements.length ? table(["Information requirement", "Review before (UTC)", "Status", "Responsible", "Accountable"], a.requirements.map(function (q) {
      return "<tr><td>" + [q.label, q.review_before ? at(q.review_before) : "Not computed", q.review_status + (q.open ? " (open)" : ""), people(q.responsible), people(q.accountable)].map(esc).join("</td><td>") + "</td></tr>";
    })) : '<p class="note">No information requirement is recorded for this activity.</p>';
    return "<h3>" + esc(shortActivity(a)) + "</h3>" + table(["Programme", "Start (UTC)", "Finish (UTC)", "Finish against baseline", "Deadlines", "Changed activities that bring the delay"], rows) + req +
      '<p class="ops-links"><a href="#raci">Assign people in RACI</a>' + R.showInGraph("Activity:" + ui.activity) + '<a href="#decision">Recovery options</a></p>';
  }
  function ribaCell(r) {
    var tagged = r.finish_shift_days ? tag("EXCEEDED") + "<strong> by " + r.finish_shift_days + (r.finish_shift_days === 1 ? " day" : " days") + "</strong>" : r.status === "NOT_ASSESSED" ? tag("NOT_ASSESSED") : r.status === "ASSESSED" ? tag("WITHIN") : "Unchanged";
    return "<td>" + esc(r.start || r.finish ? day(r.start) + " to " + day(r.finish) : "Not declared") + "<br>" + tagged + "<br><small>" + esc(r.reason) + "</small></td>";
  }
  // Stages 3 to 5 are assessed; the others follow the declaration. Requirements, people and review dates come from the findings and RACI.
  function ribaTable(b, shown) {
    var with_ = shown.slice(1).filter(function (p) { return p.riba; });
    if (!with_.length) return '<p class="note">Declare the stages in <a href="#pm">Project Management</a> to compare the original, revised and proposed RIBA timelines.</p>';
    var rows = b.declared.stages.map(function (s, i) {
      return s.start || s.finish || s.assessed ? '<tr><th scope="row">' + esc(s.stage + " · " + s.name) + "</th><td>" + esc(s.start || s.finish ? day(s.start) + " to " + day(s.finish) : "Not declared") + "</td>" + with_.map(function (p) { return ribaCell(p.riba.stages[i]); }).join("") + "</tr>" : "";
    });
    rows.push('<tr><th scope="row">Project finish</th><td>' + esc(day(b.declared.target_completion)) + "</td>" + with_.map(function (p) { var f = p.riba.project_finish; return "<td>" + esc(f.date ? day(f.date) : "Not computed") + "<br>" + tag(f.status) + (f.over_days ? "<strong> by " + f.over_days + (f.over_days === 1 ? " day" : " days") + "</strong>" : "") + "<br><small>" + esc(f.reason) + "</small></td>"; }).join("") + "</tr>");
    var need = b.declared.stages.filter(function (s) { return s.assessed; }).map(function (s) {
      return "<h4>" + esc("Stage " + s.stage + " · " + s.name) + "</h4>" + (s.requirements.length ? "<p>" + tag(s.information_check.status) + " " + esc(s.information_check.reason) + "</p>" + table(["Open requirement", "Review before (UTC)", "Activities", "Responsible", "Accountable"], s.requirements.map(function (q) {
        return "<tr><td>" + [q.label, q.review_before ? at(q.review_before) : "Not computed", q.activities.length, people(q.responsible), people(q.accountable)].map(esc).join("</td><td>") + "</td></tr>";
      })) : '<p class="note">No open requirement.</p>');
    }).join("");
    return table(["RIBA stage", "Original"].concat(with_.map(programmeName)), rows) + R.disclosure("Affected requirements and people, Stages 3 to 5", need + '<p class="ops-links"><a href="#raci">Open RACI</a><a href="#predictive">Findings and graph</a></p>');
  }
  function timeline(label, svg) { return '<div class="timeline" tabindex="0" role="region" aria-label="' + label + '"><div class="timeline-inner">' + svg + "</div></div>" + (svg.indexOf("<svg") === 0 ? R.computedNote : ""); }
  function gantt() {
    var s = record(), wait = waiting(s);
    if (wait) {
      var slot = objectivesSlot(), o = slot && slot.body && slot.body.current;
      return wait + (o && !s ? timeline("Project timeline", projectTimeline(Object.assign({}, o, { stages: o.stages.map(function (x, i) { return Object.assign({ name: STAGES[i] }, x); }) }), [])) : "");
    }
    var b = s.body;
    if (b.status !== "OK") return message(s) + "<p><strong>Programme not computed.</strong> Only the declared dates are shown.</p>" + timeline("Project timeline", projectTimeline(b.declared, [])) + requirements(b);
    var shown = shownProgrammes(b), other = shown[2], choices = b.programmes.filter(function (p) { return p.key !== "baseline" && p.key !== "revised"; });
    return message(s) + (choices.length ? '<div class="ops-choice" role="group" aria-label="Alternative programme shown"><span>Alternative shown:</span>' + [{ key: "none" }].concat(choices).map(function (p) {
      var on = p.key === "none" ? !other : other === p;
      return '<button type="button" id="ops-show-' + esc(p.key.replace(/\W/g, "-")) + '" class="btn' + (on ? " primary" : "") + '" aria-pressed="' + on + '" data-ops="show-option" data-option="' + esc(p.key) + '">' + esc(p.key === "none" ? "None" : p.key === "proposed" ? "Selected proposal (" + b.decision.selected + ")" : p.key.slice(7)) + "</button>";
    }).join("") + "</div>" : "") +
      '<p class="ops-key"><span class="ops-swatch ops-baseline"></span>Baseline <span class="ops-swatch ops-revised"></span>Revised' + (other ? ' <span class="ops-swatch ops-option"></span>' + esc(programmeName(other)) : "") + ' <span class="ops-swatch ops-stage"></span>Declared RIBA stage <span class="ops-swatch ops-over"></span>Past a deadline <span class="ops-line"></span>Chain that brings the delay (revised)</p>' +
      "<h3>RIBA timeline: original, revised" + (other ? " and " + (other.key === "proposed" ? "proposed" : "alternative") : "") + "</h3>" + timeline("RIBA timeline", projectTimeline(b.declared, shown)) + ribaTable(b, shown) +
      "<h3>Structural works</h3>" + timeline("Structural works", activityChart(b, shown)) +
      '<div id="ops-activity" aria-live="polite">' + activityRecord(b, shown) + "</div>" + requirements(b) +
      '<p class="fine">' + esc(b.forecast.label + ": " + b.forecast.engines.join(", ")) + ". Times are UTC. NOT APPROVED.</p>";
  }
  function requirements(b) {
    var q = b.requirements;
    return '<p class="ops-req"><strong>' + esc(q.open) + "</strong> information requirements open, <strong>" + esc(q.without_responsible) + "</strong> without a responsible role" + (q.next_review ? ". Next review before " + esc(at(q.next_review)) + " UTC" : "") + '. <a href="#raci">Open RACI</a></p>';
  }

  /* ---------- constraints, forecast, mitigation, decision ---------- */
  function money(c) { return c.id.indexOf("budget") === 0; }
  function over(c) { return c.over_eur ? " by " + R.money(c.over_eur) : c.over_days ? " by " + c.over_days + (c.over_days === 1 ? " day" : " days") : c.over_minutes ? " by " + R.duration(c.over_minutes) : ""; }
  function constraints() {
    var s = record(), wait = waiting(s);
    if (wait) return wait;
    if (s.body.status !== "OK") return "<p>" + tag("NOT_ASSESSED") + " Programme not computed. No deadline or budget can be checked.</p>";
    var shown = shownProgrammes(s.body), checked = function (c, i) { return shown.some(function (p) { return p.checks[i].status !== "NOT_ASSESSED"; }); };
    // A limit that no computed programme can be checked against is named in one sentence. It never appears as kept.
    var left = shown[0].checks.filter(function (c, i) { return c.declared !== null && c.declared !== undefined && !checked(c, i); });
    if (!left.length && !shown[0].checks.some(checked)) return "<p>No deadline or budget is declared for this project, so none is checked.</p>";
    return (shown[0].checks.some(checked) ? table(["Constraint", "Declared"].concat(shown.map(programmeName)), shown[0].checks.map(function (c, i) {
      return !checked(c, i) ? "" : '<tr><th scope="row">' + esc(c.label) + "</th><td>" + esc(c.declared === null || c.declared === undefined ? "Not declared" : money(c) ? R.money(c.declared) : day(c.declared)) + "</td>" + shown.map(function (p) {
        var k = p.checks[i];
        return "<td>" + (k.status === "NOT_ASSESSED" ? "<strong>Not assessed</strong>" : tag(k.status)) + (k.status === "EXCEEDED" ? "<strong>" + esc(over(k)) + "</strong>" : "") + "<br>" + esc(k.computed === null ? "Not computed" : money(k) ? R.money(k.computed) : at(k.computed)) + "<br><small>" + esc(k.reason) + "</small></td>";
      }).join("") + "</tr>";
    })) : "") + (left.length ? "<p><strong>Not assessed</strong></p><ul>" + left.map(function (c) { return "<li>" + esc(c.label + ", " + (money(c) ? R.money(c.declared) : day(c.declared)) + ". " + c.reason) + "</li>"; }).join("") + "</ul>" : "") + '<p class="fine">Computed times and costs cover the structural works, with declared rates and crews.</p>';
  }
  function projectFinish(r) { var f = r && r.project_finish; return !f ? tag("NOT_ASSESSED") : esc(f.date ? day(f.date) : "Not declared") + "<br>" + tag(f.status) + (f.over_days ? " by " + f.over_days + (f.over_days === 1 ? " day" : " days") : ""); }
  function signedMoney(v) { return v === 0 ? "No difference" : (v > 0 ? "+" : "−") + R.money(Math.abs(v)); }
  function breaches(p) {
    var list = p.checks.filter(function (c) { return c.status === "EXCEEDED"; });
    if (list.length) return list.map(function (c) { return tag("EXCEEDED") + " " + esc(c.label + over(c)); }).join("<br>");
    return p.checks.some(function (c) { return c.status === "WITHIN" && c.id !== "stage_5_start"; }) ? tag("WITHIN") + " No assessed limit is exceeded" : tag("NOT_ASSESSED") + " No deadline or budget can be assessed";
  }
  function objectiveRows(b, list) {
    return (list || b.mitigation.objectives).map(function (o) {
      var names = o.programme_keys.map(function (k) { return k.slice(7); });
      return '<tr data-ops-objective="' + esc(o.objective) + '"><th scope="row">' + esc(o.label) + "</th><td>" + (o.status !== "ASSESSED" ? tag("NOT_ASSESSED") : "<strong>" + esc(names.length ? names.join(" and ") + (names.length > 1 ? " (equal)" : "") : "No option") + "</strong>" + o.limits_exceeded.map(function (x) { return "<br><small>" + esc(x.programme_key.slice(7) + " still exceeds: " + x.checks.join(", ")) + "</small>"; }).join("")) + "</td><td>" + esc(o.reason) + "</td><td>" + esc(o.method) + "</td></tr>";
    });
  }
  function forecast() {
    var s = record(), wait = waiting(s);
    if (wait) return wait;
    var b = s.body, f = b.forecast, model = "<p><strong>Trained model: not used for these dates.</strong> " + esc(f.trained_model.reasons.join(" ")) + "</p>";
    if (b.status !== "OK") return "<p>" + tag("NOT_ASSESSED") + " Programme not computed. There is no completion forecast.</p>" + requirements(b) + model;
    return "<p><strong>" + esc(f.label) + "</strong> · " + esc(f.engines.join(", ")) + "</p>" + table(["Programme", "Completion (UTC)", "Time recovered", "Project finish", "Deadlines and budgets"], b.programmes.map(function (p) {
      return '<tr><th scope="row">' + esc(programmeName(p)) + "</th><td>" + esc(at(p.completion)) + "</td><td>" + esc(p.recovered_minutes === null ? "–" : R.duration(p.recovered_minutes)) + "</td><td>" + projectFinish(p.riba) + "</td><td>" + breaches(p) + "</td></tr>";
    })) + (b.mitigation ? "<h3>Mitigation</h3>" + table(["Priority", "Option", "Reason", "Method"], objectiveRows(b)) : "") + model +
      '<ul class="fine">' + f.limits.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + '</ul><p class="ops-links"><a href="#construction">Operational Gantt</a><a href="#decision">Compare options</a></p>';
  }
  function mitigation() {
    var s = record(), wait = waiting(s);
    if (wait) return wait;
    var b = s.body, m = b.mitigation;
    if (b.status !== "OK" || !m) return "<p>" + tag("NOT_ASSESSED") + " Programme not computed. There are no recovery options.</p>";
    var brief = function (o, id) { var c = o.checks.filter(function (k) { return k.id === id; })[0]; return tag(c.status) + (c.status === "EXCEEDED" ? esc(over(c)) : c.status === "NOT_ASSESSED" ? "<br><small>" + esc(c.reason) + "</small>" : ""); };
    var options = m.options.map(function (o) {
      return "<tr" + (o.selected ? ' class="ops-selected"' : "") + '><th scope="row">' + esc(o.strategy_id) + (o.selected ? " · selected" : "") + "<br><small>" + esc(optionText(o.label)) + "</small></th><td>" + esc(R.duration(o.elapsed_minutes)) + "</td><td>" + esc(at(o.completion)) + "</td><td>" + esc(R.duration(o.recovered_minutes)) + "</td><td>" +
        (o.cost.eur === null ? tag("NOT_ASSESSED") + "<br><small>" + esc(o.cost.reason) + "</small>" : esc(R.money(o.cost.eur)) + "<br><small>" + esc(o.cost.basis) + "</small>") + "</td><td>" + (o.cost_difference_eur === null ? "–" : "<strong>" + esc(signedMoney(o.cost_difference_eur)) + "</strong>") + "</td><td>" + projectFinish(o.riba) + "</td><td>" + brief(o, "budget_concrete_booked") + "</td><td>" + brief(o, "concrete_finish_target") + "</td></tr>";
    });
    var forms = m.options.map(function (o) {
      var d = ui.costs[o.strategy_id] || {}, x = o.declared_extra_cost;
      return '<form class="form inline ops-cost-form" data-strategy="' + esc(o.strategy_id) + '" novalidate><strong>' + esc(o.strategy_id) + "</strong>" + (x ? "<span>" + esc("Entered: " + R.money(x.eur) + " by " + x.entered_by + ". " + x.basis) + "</span>" : "") +
        '<label>Additional cost in this scenario (EUR)<input name="eur" type="number" min="0" step="0.01" value="' + esc(d.eur || "") + '"></label><label>Basis (10 characters or more)<input name="basis" maxlength="500" value="' + esc(d.basis || "") + '"></label><label>Your name<input name="who" maxlength="120" value="' + esc(d.who || "") + '"></label><button type="submit" class="btn">Save cost</button></form>';
    }).join("");
    return message(s) + (options.length ? "" : '<p class="note">No feasible recovery option is computed for this comparison.</p>') + table(["Priority", "Option", "Reason", "Method"], objectiveRows(b)) +
      (options.length ? table(["Option", "Duration", "Completion (UTC)", "Time recovered", "Computed cost", "Against revised", "Project finish", "Structural works budget", "Structure deadline"], options) + costBasis(b) +
        '<p id="ops-cost-message" class="note" role="status" aria-live="polite">' + esc(ui.costNote) + "</p>" + R.disclosure("Add a user-supplied cost scenario", '<p class="note">A scenario adds your own amount to the computed cost, for example for mobilization. It never changes the computed cost or the priorities above.</p>' +
          (m.scenario_objectives.length ? table(["Priority in the scenario", "Option", "Reason", "Method"], objectiveRows(b, m.scenario_objectives)) + table(["Option", "Computed cost", "Scenario cost"], m.options.map(function (o) { return "<tr><th scope=\"row\">" + esc(o.strategy_id) + "</th><td>" + esc(o.cost.eur === null ? "Not assessed" : R.money(o.cost.eur)) + "</td><td>" + (o.scenario_cost.eur === null ? tag("NOT_ASSESSED") + " " : esc(R.money(o.scenario_cost.eur)) + "<br>") + "<small>" + esc(o.scenario_cost.reason || o.scenario_cost.basis) + "</small></td></tr>"; })) : "") + forms, Object.keys(ui.costs).length > 0) : "") +
      '<p class="fine">' + esc(m.decision_contract.id + " is not installed. " + m.decision_contract.reason) + " Carbon is NOT ASSESSED. An option is chosen only in the form below.</p>";
  }
  function costBasis(b) {
    var k = b.mitigation.costing, name = function (x) { return x.toLowerCase().replace(/_/g, " "); };
    if (!k || k.status !== "COMPUTED") return "";
    var res = Object.keys(k.rates_eur_per_hour), base = k.programmes.revised;
    var rows = b.programmes.filter(function (p) { return k.programmes[p.key]; }).map(function (p) {
      var c = k.programmes[p.key];
      return '<tr><th scope="row">' + esc(programmeName(p)) + "</th>" + res.map(function (r) { var h = c.booked_hours[r] || 0, d = p.key.indexOf("option:") === 0 ? h - (base.booked_hours[r] || 0) : 0; return "<td>" + esc(h + " h") + (d ? " <small>(" + esc((d > 0 ? "+" : "−") + Math.abs(d)) + ")</small>" : "") + "<br><small>needed " + esc(c.needed_hours[r] || 0) + " h</small></td>"; }).join("") + "<td>" + esc(R.money(c.material_eur)) + "</td><td>" + esc(R.money(c.booked_eur)) + "</td><td>" + esc(R.money(c.direct_eur)) + "</td></tr>";
    });
    return R.disclosure("How the cost is computed", "<p>" + esc(k.method) + " Engine: " + esc(k.engine) + ". " + esc(k.rates_source) + "</p>" + table(["Programme"].concat(res.map(function (r) { return "Booked " + name(r) + ", EUR " + k.rates_eur_per_hour[r] + "/h"; }), ["Material", "Cost with booked time", "Cost with needed time only"]), rows) +
      "<p>The needed time does not depend on the crew size. A larger crew changes the booked time, so the cost can fall or rise.</p><p>Not included: " + esc(k.excluded.join(", ")) + ".</p>");
  }
  function costEffect(id) {
    var s = A.opsState(), m = s && s.body && s.body.mitigation, o = m && m.options.filter(function (x) { return x.strategy_id === id; })[0];
    return !o || o.cost_difference_eur === null ? "Cost effect unavailable" : o.cost_difference_eur === 0 ? "Same cost" : R.money(Math.abs(o.cost_difference_eur)) + (o.cost_difference_eur > 0 ? " more" : " less") + " (booked time)";
  }
  async function saveCost(form) {
    var id = form.dataset.strategy, d = draftCost(form), n = Number(d.eur), s = A.opsState();
    var say = function (t) { ui.costNote = t; var box = doc.getElementById("ops-cost-message"); if (box) box.textContent = t; };
    if (s && s.saving) return;
    if (d.eur.trim() === "" || !form.elements.eur.validity.valid || !Number.isFinite(n) || n < 0) return say(id + ": enter the additional cost in EUR. Enter 0 only if the option has no extra cost.");
    if (d.basis.trim().length < 10) return say(id + ": state where the amount comes from, in 10 characters or more.");
    if (!/\p{L}{2}/u.test(d.who)) return say(id + ": enter your name.");
    say("Saving…");
    var r = await A.recoveryCostSave(id, n, d.basis, d.who);
    if (r.superseded) return;
    if (r.ok || r.reloaded) { if (r.ok) delete ui.costs[id]; ui.costNote = ""; return draw("mitigation"); }
    say(id + ": nothing was saved." + (r.code ? " Reason: " + r.code + "." : ""));
  }
  function draftCost(f) { return ui.costs[f.dataset.strategy] = { eur: f.elements.eur.value, basis: f.elements.basis.value, who: f.elements.who.value }; }
  function decision() {
    var s = record(), wait = waiting(s);
    if (wait) return wait;
    var d = s.body.decision;
    if (!d || s.body.status !== "OK") return '<p class="note">Programme not computed, so no option can be selected.</p>';
    return (d.selected ? "<p><strong>Selected for review: " + esc(d.selected) + "</strong>, by " + esc(d.selected_by) + ", " + esc(at(d.recorded_utc)) + " UTC. " + R.badge("NOT APPROVED") + "<br>Reason: " + esc(d.basis) + "</p>" : '<p><strong>No option is selected.</strong> <a href="#decision">Compare the options</a></p>') +
      (d.history.length ? R.disclosure("Decision history", table(["Recorded (UTC)", "Option", "By", "Reason"], d.history.map(function (h) { return "<tr><td>" + [at(h.recorded_utc), h.strategy_id || "None", h.selected_by, h.basis].map(esc).join("</td><td>") + "</td></tr>"; }))) : "");
  }
  function overview() {
    var s = record(), wait = waiting(s), b = s && s.body;
    if (wait) return wait;
    if (b.status !== "OK") return "<p>" + tag("NOT_ASSESSED") + " Programme not computed.</p>" + requirements(b);
    var p = programmeOf(b, "proposed"), list = [programmeOf(b, "baseline"), programmeOf(b, "revised")].concat(p ? [p] : []);
    return table(["Programme", "Completion (UTC)", "Deadlines and budgets"], list.map(function (x) { return '<tr><th scope="row">' + esc(programmeName(x)) + "</th><td>" + esc(at(x.completion)) + "</td><td>" + breaches(x) + "</td></tr>"; })) + requirements(b) +
      '<p class="ops-links"><a href="#pm">Project objectives</a><a href="#construction">Operational Gantt</a><a href="#decision">Recovery options</a></p>';
  }

  /* ---------- pages ---------- */
  var VIEWS = { setup: ["pm", "Project setup and objectives", setup], gantt: ["programme", "Operational Gantt", gantt], constraints: ["programme", "Deadlines and budgets", constraints],
    forecast: ["predictive", "Completion forecast and mitigation", forecast], mitigation: ["strategies", "Mitigation: cost, time and balance", mitigation], decision: ["decision", "Selected option", decision], overview: ["summary", "Project status against objectives", overview], sequence: ["programme", "Construction sequence", function () { return global.PMISequence ? global.PMISequence.view() : ""; }], facts: ["pm", "", facts] };
  var PAGES = { "Overview": ["overview"], "Construction Intelligence": ["gantt", "sequence", "constraints"], "Predictive Intelligence": ["forecast"], "Decision Intelligence": ["mitigation"], "Project Management": ["setup", "gantt", "constraints", "decision"] };
  function page(title) {
    var p = A.activeProject();
    if (!p || A.mode() !== "live" || p.source !== "backend" && !A.compareLast()) return "";
    return (PAGES[title] || []).map(function (k) { return R.panel(VIEWS[k][0], VIEWS[k][1], null, '<div data-ops-view="' + k + '">' + VIEWS[k][2]() + "</div>"); }).join("");
  }
  function draw(view, fresh) {
    var slot = doc.querySelector('[data-ops-view="' + view + '"]');
    if (!slot) return;
    var list = function (q) { return Array.prototype.slice.call(slot.querySelectorAll(q)); };
    var f = doc.activeElement, id = f && slot.contains(f) && f.id, scroll = list(".timeline").map(function (t) { return t.scrollLeft; }), open = list("details").map(function (d) { return d.open; });
    slot.innerHTML = VIEWS[view][2]();
    var now = list("details");
    if (!fresh && now.length === open.length) now.forEach(function (d, i) { d.open = open[i]; });
    list(".timeline").forEach(function (t, i) { t.scrollLeft = scroll[i] || 0; });
    if (id && doc.getElementById(id)) doc.getElementById(id).focus({ preventScroll: true });
  }
  A.opsChanged = function (what) { (what === "objectives" ? ["setup", "gantt", "facts"] : ["gantt", "sequence", "constraints", "forecast", "mitigation", "decision", "overview"]).forEach(function (v) { draw(v); });
    doc.querySelectorAll("[data-ops-cost]").forEach(function (x) { x.textContent = costEffect(x.getAttribute("data-ops-cost")); }); };
  function pick(id) { ui.activity = ui.activity === id ? null : id; draw("gantt"); }
  doc.addEventListener("click", function (e) {
    var t = e.target && e.target.closest && e.target.closest("[data-ops], [data-ops-activity]");
    if (!t) return;
    if (t.hasAttribute("data-ops-activity")) return pick(t.getAttribute("data-ops-activity"));
    if (t.dataset.ops === "show-option") { ui.option = t.dataset.option; draw("gantt"); return draw("constraints"); }
    var form = t.closest("form"), d = form && readDraft(form);
    if (!d) return;
    if (t.dataset.ops === "add-person") d.stakeholders.push({ name: "", role: "" });
    if (t.dataset.ops === "remove-person") d.stakeholders.splice(+t.dataset.index, 1);
    draw("setup");
  });
  doc.addEventListener("keydown", function (e) {
    var t = e.target && e.target.closest && e.target.closest("g[data-ops-activity]");
    if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(t.getAttribute("data-ops-activity")); }
  });
  function typed(e) {
    var f = e.target && e.target.form;
    if (f && f.id === "ops-objectives-form") readDraft(f);
    if (f && f.classList && f.classList.contains("ops-cost-form")) draftCost(f);
  }
  doc.addEventListener("input", typed);
  doc.addEventListener("change", typed);
  doc.addEventListener("submit", function (e) {
    var f = e.target;
    if (f && f.id === "ops-objectives-form") { e.preventDefault(); saveObjectives(f); }
    if (f && f.classList && f.classList.contains("ops-cost-form")) { e.preventDefault(); saveCost(f); }
  });
  global.PMIOperations = { page: page, views: { setup: setup, gantt: gantt, constraints: constraints, forecast: forecast, mitigation: mitigation, decision: decision, overview: overview, facts: facts }, costEffect: costEffect, pick: pick, show: function (key) { ui.option = key; } };
})(window, document);
