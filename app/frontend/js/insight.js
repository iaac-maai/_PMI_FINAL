/* Predictive Intelligence, active project: one page that answers what changed, what it does to time and cost, which activities need attention and what can be done.
 * Every figure comes from GET .../operations, the stored comparison and the stored concrete quantities. Here they are only subtracted, grouped and named.
 * Colours: blue baseline, light blue revised without an identified schedule impact, red an identified schedule impact, amber missing information, green a proposed mitigation.
 * Red needs a computed reason: a later finish, a missed declared deadline, or new or longer work that moves the finish of the programme. Changed work alone is not red. No probability, score or delay is made here.
 * All money is on one basis: material plus booked crew and pump time, structural works only. The same programme view is used by pages.js on the other pages. */
(function (global) {
  "use strict";
  var A = global.PMIAdapters, R = global.PMIRender, doc = global.document, esc = R.esc;
  var MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DAY = 86400000, MIN = 60000;
  var ui = { key: null, activity: null, option: null, only: null, choose: null, who: "", why: "", note: "", noteHtml: "", busy: false };
  var view3d = null, turn = 0;

  /* ---------- words ---------- */
  var ms = Date.parse;
  function iso(v) { return new Date(v).toISOString(); }
  function day(v, short) { if (!v) return ""; var t = iso(v); return +t.slice(8, 10) + " " + MONTH[+t.slice(5, 7) - 1] + (short ? "" : " " + t.slice(0, 4)); }
  function at(v) { return v ? day(v) + ", " + iso(v).slice(11, 16) : ""; }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  // Calendar time between two dates. Working time uses R.duration.
  // RC14 (F02): minutes are kept also when there are whole days (1,545 min reads "1 day 1 h 45 min", not "1 day 1 h").
  function span(min) {
    var n = Math.abs(Math.round(min)), d = Math.floor(n / 1440), h = Math.floor(n % 1440 / 60), m = n % 60, out = [];
    if (d) out.push(plural(d, "day"));
    if (h) out.push(h + " h");
    if (m) out.push(m + " min");
    return out.join(" ") || "0 min";
  }
  function signed(v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + R.money(Math.abs(v)); }
  function whole(v) { return (v > 0 ? "+" : v < 0 ? "−" : "") + "EUR " + Math.round(Math.abs(v)).toLocaleString("en-GB"); }
  var KIND = { footing: ["footing", "footings"], column: ["column", "columns"], wall: ["wall", "walls"], beam: ["beam", "beams"], slab: ["slab", "slabs"], stair_flight: ["stair flight", "stair flights"], stair: ["stair flight", "stair flights"] };
  // "Concrete placement column L04 C30/37 (concrete-only package)" reads as "L04 columns". Parts of one storey keep their number.
  function title(a) {
    var m = /^Concrete placement (\w+) (\S+) \S+(.*?)(?: \(concrete-only package\))?$/.exec(a.label || ""), part = /-P(\d+)$/.exec(a.activity_id || "");
    if (!m) return a.label || a.activity_id;
    var floor = m[2], kind = (KIND[m[1]] || [m[1], m[1] + "s"])[a.element_ids && a.element_ids.length === 1 ? 0 : 1], n = part ? +part[1] : 1;
    return (floor.toLowerCase() === "foundations" && kind === "footings" ? "Foundation footings" : floor + " " + kind) + (n > 1 || a.parts > 1 ? ", part " + n : "");
  }
  function topic(label) { return String(label || "").replace(/ potentially required$/, ""); }
  function crew(label) { return String(label || "").split(": ").pop().replace(/^declared hypothetical: /, "").replace(/ concrete /g, " ").replace(/->/g, "→").replace(/^./, function (c) { return c.toUpperCase(); }); }
  function people(list) { return (list || []).map(function (p) { return p.role + (p.names && p.names.length ? " (" + p.names.join(", ") + ")" : ""); }).join(", "); }
  function optionId(key) { return key.slice(7); }

  /* ---------- analysis: plain data, no HTML ---------- */
  function work(a) { return a ? a.segments.reduce(function (n, s) { return n + (ms(s.finish || s.end || s[1]) - ms(s.start || s[0])) / MIN; }, 0) : 0; }
  function programmeOf(b, key) { return b.programmes.filter(function (p) { return p.key === key; })[0] || null; }
  function stagesOf(b, id) {
    var out = {};
    b.declared.stages.forEach(function (s) { s.requirements.forEach(function (q) { if (q.activities.some(function (x) { return (x.activity_id || x) === id; })) (out[q.requirement_type] = out[q.requirement_type] || []).push(s.stage); }); });
    return out;
  }
  function analyse(b, rows) {
    var base = programmeOf(b, "baseline"), rev = programmeOf(b, "revised"), was = {}, changed = {}, parts = {}, labels = {};
    base.activities.forEach(function (a) { was[a.activity_id] = a; });
    (rows || []).forEach(function (r) { if (r.category !== "unchanged" && r.category !== "metadata_only") changed[r.global_id] = r.category; });
    base.checks.forEach(function (c) { labels[c.id] = c.label; });
    var group = function (a) { return a.activity_id.replace(/-P\d+$/, ""); };
    rev.activities.forEach(function (a) { parts[group(a)] = (parts[group(a)] || 0) + 1; });
    // Work that a revision splits into more parts is judged as a whole, or the new part would look like new work.
    var sum = function (p, g) { var l = p.activities.filter(function (a) { return group(a) === g; }); return { n: l.length, work: l.reduce(function (k, a) { return k + work(a); }, 0) }; };
    var late = ms(rev.completion) - ms(base.completion);
    var list = rev.activities.map(function (a) {
      var o = was[a.activity_id], now = work(a), before = work(o), why = [], open = a.requirements.filter(function (q) { return q.open; }), end = ms(a.finish);
      a = Object.assign({}, a, { parts: parts[group(a)] });
      var g0 = sum(base, group(a)), g1 = sum(rev, group(a)), split = g0.n > 0 && g0.n !== g1.n;
      // New, split or longer work is an impact only when it lies after the baseline finish, or on the critical path of a programme that finishes later.
      var grows = split ? g1.work > g0.work : o ? now > before : a.change === "ADDED", after = end > ms(base.completion), moves = grows && (after || a.critical && late > 0), k = moves ? "schedule" : "change";
      if (split && g1.work > g0.work) why.push({ kind: k, text: "This work is now done in " + plural(g1.n, "part") + " instead of " + g0.n + ". Together they take " + R.duration(g1.work - g0.work) + " longer than in the baseline (" + R.duration(g0.work) + " → " + R.duration(g1.work) + ")." });
      if (!split && a.change === "ADDED") why.push({ kind: k, text: "New work in the revision: " + R.duration(now) + " of working time" + (after ? ", after the baseline finish of " + day(base.completion) : moves ? ", on the critical path" : "") + "." });
      if (!split && o && now > before) why.push({ kind: k, text: "Takes " + R.duration(now - before) + " longer than in the baseline (" + R.duration(before) + " → " + R.duration(now) + ")." });
      if (a.shift_minutes > 0) why.push({ kind: "schedule", text: "Finishes " + span(a.shift_minutes) + " later than in the baseline" + (now <= before ? ", because earlier work moved" : "") + "." });
      if (a.exceeds.length) why.push({ kind: "deadline", text: "Finishes after a declared deadline: " + a.exceeds.map(function (e) { return labels[e] || e; }).join(", ") + "." });
      if (open.length) why.push({ kind: "information", text: plural(open.length, "information topic") + " still open. " + (a.responsible.length ? "" : "No responsible person is assigned.") });
      var schedule = why.some(function (w) { return w.kind === "schedule" || w.kind === "deadline"; });
      return { id: a.activity_id, title: title(a), now: a, before: o || null, work: now, work_before: before, added: !split && a.change === "ADDED", split: split, removed: false, why: why, open: open, stages: stagesOf(b, a.activity_id), critical: a.critical,
        changed: a.element_ids.filter(function (g) { return changed[g]; }), state: schedule ? "impact" : open.length ? "information" : "clear", affected: why.length > 0 };
    });
    base.activities.forEach(function (a) {
      if (!rev.activities.some(function (x) { return x.activity_id === a.activity_id; }))
        list.push({ id: a.activity_id, title: title(a), now: null, before: a, work: 0, work_before: work(a), added: false, removed: true, why: [], open: [], stages: {}, critical: false, changed: a.element_ids.filter(function (g) { return changed[g]; }), state: "removed", affected: false });
    });
    var money = function (p) { return p.booked_cost && p.booked_cost.status === "COMPUTED" ? p.booked_cost.eur : null; }, cb = money(base), cr = money(rev);
    var options = (b.mitigation ? b.mitigation.options : []).map(function (o) { return optionOf(b, o, rev, list); });
    return { base: base, rev: rev, activities: list, affected: list.filter(function (a) { return a.affected; }), attention: list.filter(function (a) { return a.state === "impact" || a.state === "information"; }), delay_minutes: (ms(rev.completion) - ms(base.completion)) / MIN,
      cost: cb === null || cr === null ? null : { before: cb, after: cr, difference: Math.round((cr - cb) * 100) / 100, needed_before: base.cost.eur, needed_after: rev.cost.eur }, options: options };
  }
  // What one option does to each activity: the crew change itself, and the activities that must have their information ready earlier.
  function optionOf(b, o, rev, list) {
    var p = programmeOf(b, o.programme_key), by = {}, effects = {};
    rev.activities.forEach(function (a) { by[a.activity_id] = a; });
    p.activities.forEach(function (a) {
      var r = by[a.activity_id], saved = work(r) - work(a), earlier = r ? (ms(r.start) - ms(a.start)) / MIN : 0, row = list.filter(function (x) { return x.id === a.activity_id; })[0];
      effects[a.activity_id] = { now: a, saved: saved, earlier: earlier, crew: saved !== 0, coordinate: earlier > 0 && !!row && row.open.length > 0 };
    });
    var ids = Object.keys(effects);
    return { id: o.strategy_id, key: o.programme_key, crew: crew(o.label), completion: o.completion, recovered: o.recovered_minutes, cost: o.cost, cost_difference: o.cost_difference_eur, checks: o.checks, selected: o.selected, effects: effects,
      changed: ids.filter(function (i) { return effects[i].crew; }), coordinate: ids.filter(function (i) { return effects[i].coordinate; }) };
  }

  /* ---------- state ---------- */
  function current() {
    var c = A.compareLast(), s = A.opsState && A.opsState(), b = s && s.body;
    var key = c && c.body ? c.project + "|" + c.body.assessment_id + "|" + (b && b.binding ? b.binding.response_sha256 : "") : null;
    if (ui.key !== key) { ui = { key: key, activity: null, option: null, only: null, choose: null, who: ui.who, why: "", note: "", noteHtml: "", busy: false }; close3d(); }
    return { compare: c, slot: s, body: b };
  }
  function quantities() {
    var q = A.quantitiesLast && A.quantitiesLast(), c = A.compareLast(), b = q && q.http === 200 && !q.pending && q.body;
    return b && b.totals && c && c.body && b.assessment_id === c.body.assessment_id && Number.isFinite(b.totals.delta_m3) ? b : null;
  }
  // Decision Intelligence opens with the recommended strategy in the programme, the other pages with the selected one.
  function shownOption(m, b, kind) {
    var first = kind === "decision" ? R.insight.recommend(b, m) : null;
    var want = ui.option === "none" ? null : ui.option || (b.decision && b.decision.selected ? "option:" + b.decision.selected : first && first.option ? first.option.key : null);
    return m.options.filter(function (o) { return o.key === want; })[0] || null;
  }

  /* ---------- overview ---------- */
  function counts(c) { return c.body.result && c.body.result.counts || {}; }
  function whole1(v) { return Number(v).toLocaleString("en-GB"); }
  function changeText(c) {
    var n = counts(c), out = [["added", "adds"], ["modified", "changes"], ["removed", "removes"]].filter(function (x) { return n[x[0]]; }).map(function (x) { return x[1] + " " + whole1(n[x[0]]); }), last = out.pop();
    return last ? "The revision " + (out.length ? out.join(", ") + " and " : "") + last + (last.slice(-2) === " 1" ? " element." : " elements.") : "The revision changes no element.";
  }
  function tile(tone, label, value, text) {
    return '<article class="pi-tile pi-' + tone + '"><h3>' + label + '</h3><p class="pi-number">' + value + "</p><p>" + text + "</p></article>";
  }
  // RC14 (W05): how the known volumes were obtained, for the tile text.
  function basisText(q) {
    var n = 0;
    ["baseline", "revised"].forEach(function (k) { var g = q.by_source && q.by_source[k] && q.by_source[k].GEOMETRY; if (g) n = Math.max(n, g.count); });
    return n ? "authored NetVolume, and measured from the geometry for " + plural(n, "element") : "authored NetVolume";
  }
  function quantityTile(q, changed) {
    if (!q) return "";
    var t = q.totals, share = t.baseline_m3 > 0 ? t.delta_m3 / t.baseline_m3 * 100 : null, f = function (v) { return Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); };
    var gaps = q.unresolved && q.unresolved.length ? " " + plural(q.unresolved.length, "element") + " could not be counted." : "";
    // RC14 (W03): this tile is the change of the known volume. The volumes themselves are named in its text; an uncounted element is never shown as zero.
    if (t.delta_m3 === null) return tile("warn", "Change in structural volume", "Unknown", esc("No element has a volume in the IFC files, authored or measurable from the geometry." + gaps));
    if (changed) return tile("warn", "Change in structural volume", "Incomplete", esc("Known volume " + f(t.baseline_m3) + " m³ in the baseline, " + f(t.revised_m3) + " m³ in the revision (" + basisText(q) + ")." + gaps + " " + plural(changed, "of them is a changed element", "of them are changed elements") + ", so the change in volume is not known."));
    return tile(gaps ? "warn" : "info", "Change in structural volume", (t.delta_m3 > 0 ? "+" : t.delta_m3 < 0 ? "−" : "") + f(t.delta_m3) + "<small> m³</small>",
      esc((share === null ? "" : (share > 0 ? "+" : share < 0 ? "−" : "") + f(share) + " %. ") + "Known volume " + f(t.baseline_m3) + " m³ in the baseline, " + f(t.revised_m3) + " m³ in the revision (" + basisText(q) + ")." + (gaps ? gaps + " Their volume is not in these figures." : "")));
  }
  // RC14 (W05): the basis of the cost figure. The tile shows the booked cost; the direct cost (declared price per m3 x volume) is named beside it.
  // Nothing is recomputed here: both come from the stored programmes.
  function costBasis(cost) {
    var direct = typeof cost.needed_before === "number" && typeof cost.needed_after === "number" ? " Direct cost at the declared price per m³: " + R.money(cost.needed_before) + " → " + R.money(cost.needed_after) + " (" + whole(Math.round((cost.needed_after - cost.needed_before) * 100) / 100) + ")." : "";
    return "Booked cost: material plus crew and pump time as scheduled." + direct;
  }
  function informationTile(b) {
    var q = b.requirements;
    return tile(q.open ? "warn" : "good", "Information still needed", q.open + "<small> " + (q.open === 1 ? "topic" : "topics") + "</small>",
      q.open ? esc((q.without_responsible ? (q.without_responsible === q.open ? "Nobody is responsible yet." : q.without_responsible + " without a responsible person.") : "All have a responsible person.") + (q.next_review ? " First needed by " + day(q.next_review) + "." : "")) : "No open requirement.");
  }
  // Elements that no figure on this page contains, and whether both programmes describe the same work.
  function coverage() {
    var c = A.compareLast(), v = A.concreteLast && A.concreteLast(), b = v && v.http === 200 && v.body && c && c.body && v.assessment === c.body.assessment_id ? v.body : null, q = quantities();
    // RC14 (W04): changed elements (added, modified, removed) that could not be counted. Their effect is missing from time, cost and volume change.
    var changed = q && q.unresolved ? q.unresolved.filter(function (u) { return u.category === "added" || u.category === "modified" || u.category === "removed"; }).length : 0;
    return { uncounted: q && q.unresolved ? q.unresolved.length : 0, changed: changed, unscheduled: b ? Math.max(b.not_scheduled.baseline.elements, b.not_scheduled.revised.elements) : 0, uneven: !!b && b.comparable === false };
  }
  function coverageNote(k) {
    var out = [];
    if (k.uneven) out.push("The two programmes do not contain the same work: some elements could be scheduled in one model only. Their difference in time and cost is not only the effect of the revision.");
    if (k.uncounted) out.push(plural(k.uncounted, "element has", "elements have") + " no usable material or volume in the IFC files and " + (k.uncounted === 1 ? "is" : "are") + " in none of these figures.");
    if (k.unscheduled) out.push(plural(k.unscheduled, "more element") + " could not be scheduled, because the storey, the kind or a rate for the grade is missing.");
    return out.length ? '<div class="warning" role="status"><p>' + out.map(esc).join("</p><p>") + '</p><p><a href="#model">See the elements in the model check</a></p></div>' : "";
  }
  function overview(b, m, c) {
    var k = coverage();
    if (k.changed) {
      // RC14 (W04): the programmes are computed, but only for elements with a known volume. "No change" would be read as "the revision changes nothing".
      var part = function (x, y) { return esc("Baseline " + x + ", revised " + y + ". Elements with a known volume only."); };
      return '<section class="panel pi-overview" data-section="summary"><p class="pi-lead">' + esc(changeText(c) + " " + plural(k.changed, "changed element has", "changed elements have") + " no volume, so the effect of the revision on time, cost and volume is not known. The programmes below cover only the elements with a known volume.") + "</p>" + coverageNote(k) + '<div class="pi-tiles">' +
        tile("warn", "Finish of the structural works", "Incomplete", part(day(m.base.completion), day(m.rev.completion))) + (m.cost ? tile("warn", "Cost of the structural works", "Incomplete", part(R.money(m.cost.before), R.money(m.cost.after))) : "") + informationTile(b) + quantityTile(quantities(), k.changed) + "</div></section>";
    }
    if (k.uneven) {
      var both = function (x, y) { return esc("Baseline " + x + ", revised " + y + ". Not the same work, so no difference is shown."); };
      return '<section class="panel pi-overview" data-section="summary"><p class="pi-lead">' + esc(changeText(c) + " The effect on time and cost cannot be read from these two programmes.") + "</p>" + coverageNote(k) + '<div class="pi-tiles">' +
        tile("info", "Finish of the structural works", "Not comparable", both(day(m.base.completion), day(m.rev.completion))) + (m.cost ? tile("info", "Cost of the structural works", "Not comparable", both(R.money(m.cost.before), R.money(m.cost.after))) : "") + informationTile(b) + quantityTile(quantities()) + "</div></section>";
    }
    var late = m.delay_minutes, cost = m.cost, red = m.attention.length;
    var head = changeText(c) + " " + (late > 0 ? "The structural works finish " + span(late) + " later" : late < 0 ? "The structural works finish " + span(late) + " earlier" : "The structural works finish at the same time") +
      (cost ? cost.difference > 0 ? " and cost more." : cost.difference < 0 ? " and cost less." : " at the same cost." : ".") + (red ? " " + red + " of " + m.activities.length + " activities need attention." : " No activity needs attention.");
    return '<section class="panel pi-overview" data-section="summary"><p class="pi-lead">' + esc(head) + '</p><div class="pi-tiles">' +
      tile(late > 0 ? "bad" : late < 0 ? "good" : "info", "Finish of the structural works", late ? (late > 0 ? "+" : "−") + esc(span(late)).replace(/ (days?|h|min)/g, "<small> $1</small>") : "No change", esc(late ? day(m.base.completion) + " → " + day(m.rev.completion) + ", against the baseline. Calendar time." : "Still " + day(m.rev.completion) + ", as in the baseline.")) +
      (cost ? tile(cost.difference > 0 ? "bad" : cost.difference < 0 ? "good" : "info", "Cost of the structural works", esc(whole(cost.difference)), esc(R.money(cost.before) + " → " + R.money(cost.after) + ", against the baseline. " + costBasis(cost))) : "") +
      informationTile(b) + quantityTile(quantities()) + "</div>" + coverageNote(k) + "</section>";
  }

  /* ---------- Gantt ---------- */
  var W = 1180, L = 214;
  function gantt(b, m, opt) {
    var rows = m.activities.filter(function (a) { return !ui.only || a.affected || opt && opt.effects[a.id] && (opt.effects[a.id].crew || opt.effects[a.id].coordinate); });
    if (!rows.length) return '<p class="note">No activity is affected.</p>';
    var t = [ms(m.base.start), ms(m.rev.start), ms(m.base.completion), ms(m.rev.completion)].concat(opt ? [ms(opt.completion)] : []), lo = Math.floor(Math.min.apply(null, t) / DAY) * DAY, hi = Math.ceil(Math.max.apply(null, t) / DAY) * DAY;
    var d = b.declared, lines = [["Structure deadline", d.concrete_finish_target], ["Stage 5 deadline", d.stages[5].finish], ["Target completion", d.target_completion]].filter(function (x) { return x[1] && ms(x[1]) + DAY >= lo && ms(x[1]) + DAY <= hi + 10 * DAY; });
    lines.forEach(function (x) { hi = Math.max(hi, ms(x[1]) + DAY); });
    var days = Math.round((hi - lo) / DAY), x = function (v) { return L + (v - lo) / (hi - lo) * (W - L - 14); }, r1 = function (v) { return Math.round(v * 10) / 10; };
    var finishes = [["Baseline finish", m.base.completion, "pi-f-base"], ["Revised finish", m.rev.completion, m.delay_minutes > 0 ? "pi-f-late" : "pi-f-rev"]].concat(opt ? [["With " + opt.id, opt.completion, "pi-f-opt"]] : []).concat(lines.map(function (z) { return [z[0], iso(ms(z[1]) + DAY), "pi-f-dead"]; }));
    var top = 24 + finishes.length * 15, rowH = opt ? 50 : 36, H = top + rows.length * rowH + 4, out = ['<svg class="gantt pi-gantt" viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="Construction activities: baseline, revised' + (opt ? " and " + esc(opt.id) : "") + '">'];
    var step = Math.max(1, Math.ceil(days / 16));
    for (var i = 0; i <= days; i += step) {
      out.push('<line class="grid" x1="' + r1(x(lo + i * DAY)) + '" x2="' + r1(x(lo + i * DAY)) + '" y1="' + top + '" y2="' + H + '"/>');
      if (i < days) out.push('<text class="axis" x="' + r1(x(lo + i * DAY) + 3) + '" y="' + (top - 5) + '">' + esc(day(lo + i * DAY, true)) + "</text>");
    }
    var bar = function (a, cls, y, h) { return a.segments.map(function (s) { var p = x(ms(s.start || s[0])), q = x(ms(s.finish || s.end || s[1])); return '<rect class="' + cls + '" x="' + r1(p) + '" y="' + y + '" width="' + r1(Math.max(4, q - p)) + '" height="' + h + '" rx="2"/>'; }).join(""); };
    var tag = function (a, text, y, cls) { var p = x(ms(a.finish)), end = p + text.length * 6.4 > W - 16; return text ? '<text class="pi-tag ' + (cls || "") + '" text-anchor="' + (end ? "end" : "start") + '" x="' + r1(end ? x(ms(a.start)) - 6 : p + 6) + '" y="' + y + '">' + esc(text) + "</text>" : ""; };
    rows.forEach(function (a, n) {
      var y = top + n * rowH, on = ui.activity === a.id, e = opt && opt.effects[a.id], said = [];
      if (a.removed) said.push("Removed"); if (a.added) said.push("New"); if (a.split) said.push("split");
      if (a.before && a.now && a.now.shift_minutes > 0) said.push("+" + span(a.now.shift_minutes));
      if (a.now && a.now.exceeds.length) said.push("past deadline");
      if (a.open.length) said.push(plural(a.open.length, "topic") + " open");
      out.push('<g role="button" tabindex="0" id="pi-act-' + n + '" data-pi-activity="' + esc(a.id) + '" aria-pressed="' + on + '" class="pi-act' + (on ? " selected" : "") + '" aria-label="' + esc(a.title + (a.affected ? ", " + STATE[a.state].toLowerCase() + ": " + a.why.map(function (w) { return w.text; }).join(" ") : ", no identified impact") + (a.critical ? " On the critical path." : "")) + '">' +
        '<rect class="hit" x="0" y="' + y + '" width="' + W + '" height="' + rowH + '"/>' + (a.state === "impact" || a.open.length ? '<rect class="pi-flag' + (a.state === "impact" ? "" : " pi-flag-info") + '" x="0" y="' + (y + 4) + '" width="4" height="' + (rowH - 8) + '"/>' : "") +
        '<text class="label" x="12" y="' + (y + 16) + '">' + esc(a.title) + '</text><text class="pi-sub" x="12" y="' + (y + 30) + '">' + esc(a.critical ? "Critical path" : "") + "</text>");
      if (a.before) out.push(bar(a.before, "pi-base", y + 5, 7));
      if (a.now) out.push(bar(a.now, a.state === "impact" ? "pi-red" : a.state === "information" ? "pi-amber" : "pi-blue", y + 15, 13), tag(a.now, said.join(" · "), y + 26, a.state === "impact" ? "pi-tag-red" : a.state === "information" ? "pi-tag-info" : ""));
      else out.push(tag(a.before, said.join(" · "), y + 12));
      if (e) {
        var both = e.crew && e.coordinate, text = [e.crew ? "crew change, " + (e.saved > 0 ? "−" : "+") + R.duration(Math.abs(e.saved)) : "", e.coordinate ? "information needed " + span(e.earlier) + " earlier" : ""].filter(Boolean).join(" · ");
        out.push(bar(e.now, e.crew ? "pi-green" : e.coordinate ? "pi-amber" : "pi-same", y + 32, both ? 6 : 12), both ? bar(e.now, "pi-amber", y + 38, 6) : "", tag(e.now, text, y + 42));
      }
      out.push("</g>");
    });
    finishes.forEach(function (f, n) {
      var p = r1(x(ms(f[1]))), y = 11 + n * 15, left = p > W - 260;
      out.push('<line class="pi-finish ' + f[2] + '" x1="' + p + '" x2="' + p + '" y1="' + (y - 8) + '" y2="' + H + '"/><text class="pi-finish-text" text-anchor="' + (left ? "end" : "start") + '" x="' + (p + (left ? -5 : 5)) + '" y="' + y + '">' + esc(f[0] + " · " + (f[2] === "pi-f-dead" ? day(ms(f[1]) - DAY) : at(f[1]))) + "</text>");
    });
    return '<div class="timeline" tabindex="0" role="region" aria-label="Programme"><div class="timeline-inner">' + out.join("") + "</svg></div></div>";
  }
  var STATE = { impact: "Schedule impact", information: "Information missing", clear: "No identified schedule impact", removed: "Removed" };
  function legend(m, opt) {
    var has = function (f) { return m.activities.some(f); }, item = function (cls, text) { return '<li><span class="pi-swatch ' + cls + '"></span>' + text + "</li>"; };
    return '<ul class="pi-legend">' + item("pi-base", "Baseline") + (has(function (a) { return a.state === "clear"; }) ? item("pi-blue", "Revised, no schedule impact") : "") + (has(function (a) { return a.state === "impact"; }) ? item("pi-red", "Schedule impact") : "") +
      (has(function (a) { return a.state === "information"; }) ? item("pi-amber", "Information or an earlier decision needed") : "") + (opt ? (opt.changed.length ? item("pi-green", "Proposed mitigation") : "") + item("pi-same", "Proposed, unchanged work") : "") + "</ul>";
  }
  function programme(b, m, opt) {
    if (ui.only === null) ui.only = m.activities.length > 20 && m.affected.length > 0; // a long programme opens with the affected work; one click shows all of it
    var button = function (key, text, on) { return '<button type="button" class="btn' + (on ? " primary" : "") + '" id="pi-show-' + esc(key.replace(/\W/g, "-")) + '" aria-pressed="' + on + '" data-pi="option" data-key="' + esc(key) + '">' + esc(text) + "</button>"; };
    var effect = opt ? '<p class="pi-effect" role="status"><strong>If ' + esc(opt.id) + " is used:</strong> " + esc((opt.recovered > 0 ? "the works finish " + span(opt.recovered) + " earlier, on " + day(opt.completion) : "the finish does not move") +
      (opt.cost_difference === null ? "" : ", and the cost changes by " + signed(opt.cost_difference) + " against the revised programme") + ". " + plural(opt.changed.length, "activity gets", "activities get") + " a different crew." + (opt.coordinate.length ? " " + plural(opt.coordinate.length, "activity needs its", "activities need their") + " information earlier." : "")) + "</p>" : "";
    return '<section class="panel" data-section="programme" id="pi-programme"><header class="panel-head"><h2>Programme: what is affected</h2><div class="pi-controls"><div class="basis-switch" role="group" aria-label="Activities shown">' +
      '<button type="button" class="btn' + (ui.only ? "" : " primary") + '" id="pi-all" aria-pressed="' + !ui.only + '" data-pi="all">All ' + m.activities.length + ' activities</button><button type="button" class="btn' + (ui.only ? " primary" : "") + '" id="pi-only" aria-pressed="' + ui.only + '" data-pi="only">Only affected (' + m.affected.length + ')</button></div></div></header>' +
      (m.options.length ? '<div class="pi-option-bar" role="group" aria-label="Mitigation shown"><span>Mitigation shown</span>' + button("none", "None", !opt) + m.options.map(function (o) { return button(o.key, o.id + (o.selected ? " (selected)" : ""), opt === o); }).join("") + "</div>" : "") +
      effect + legend(m, opt) + gantt(b, m, opt) + R.computedNote + '<div id="pi-detail" aria-live="polite">' + detail(b, m) + "</div></section>";
  }

  /* ---------- one activity ---------- */
  function names(ids) {
    var c = A.compareLast(), map = {}, rows = c && c.body && c.body.result && c.body.result.rows || [];
    rows.forEach(function (r) { map[r.global_id] = r.revised_name || r.original_name || ""; });
    return ids.map(function (g) { return { id: g, name: map[g] || "" }; });
  }
  function detail(b, m) {
    var a = m.activities.filter(function (x) { return x.id === ui.activity; })[0];
    if (!a) return '<p class="note pi-hint">Select an activity to see why it is marked, what it depends on, the information it needs, what can be done and its elements in the 3D model.</p>';
    var x = a.now || a.before, els = names(x.element_ids), known = els.filter(function (e) { return e.name; }), types = Object.keys(a.stages), all = ["3", "4", "5"].filter(function (s) { return types.some(function (t) { return a.stages[t].indexOf(s) >= 0; }); });
    var line = function (k, v) { return v ? "<dt>" + k + "</dt><dd>" + v + "</dd>" : ""; }, dates = a.now ? esc(at(a.now.start) + " to " + at(a.now.finish)) : "Not in the revised programme";
    var near = function (id, when) { var z = m.activities.filter(function (q) { return q.id === id; })[0]; return z ? '<button type="button" class="link-btn" data-pi-activity="' + esc(id) + '" data-stay="1">' + esc(z.title) + "</button>" + (when && z.now ? " <small>finishes " + esc(at(z.now.finish)) + "</small>" : "") : esc(id); };
    var before = a.now ? a.now.predecessors.map(function (p) { return near(p, true); }).join("<br>") : "", next = a.now ? m.activities.filter(function (z) { return z.now && z.now.predecessors.indexOf(a.id) >= 0; }).map(function (z) { return near(z.id); }).join(", ") : "";
    var cause = a.now ? (a.now.cause || []).filter(function (c) { return c !== a.id; }).map(function (c) { return near(c); }).join(" → ") : "", risk = a.why.length ? "<ul class=\"pi-topics\">" + a.why.map(function (w) { return "<li>" + esc(w.text) + "</li>"; }).join("") + "</ul>" : "";
    var options = m.options.map(function (o) {
      var e = o.effects[a.id];
      return '<li><button type="button" class="link-btn" data-pi="option" data-key="' + esc(o.key) + '">' + esc(o.id) + "</button> " + esc(o.crew + ". " + (e && e.crew ? "This activity: " + (e.saved > 0 ? "−" : "+") + R.duration(Math.abs(e.saved)) + ". " : "") + (e && e.earlier > 0 ? "It starts " + span(e.earlier) + " earlier. " : "") + (o.recovered > 0 ? "Whole programme: " + span(o.recovered) + " earlier." : "The programme does not finish earlier.")) + "</li>";
    }).join("");
    return '<div class="pi-detail"><div><header class="pi-detail-head"><h3>' + esc(a.title) + '</h3><button type="button" class="btn" data-pi="close">Close</button></header>' +
      '<div class="pi-why pi-why-' + a.state + '"><strong>' + STATE[a.state] + "</strong> " + (risk ? risk : a.removed ? "This work is no longer in the revised model." : "No open information requirement either.") + "</div><dl class=\"kv\">" +
      line("IFC elements", esc(plural(els.length, "element") + (a.changed.length ? ", " + a.changed.length + " changed in the revision" : "")) + '<details><summary>Show elements</summary><ul class="pi-elements">' + els.map(function (e) { return "<li>" + (e.name ? esc(e.name) + " " : "") + "<code>" + esc(e.id) + "</code></li>"; }).join("") + "</ul></details>") +
      line("Planned time", dates) + line("Starts after", before || (a.now ? "Nothing, it is the first work" : "")) + line("Delay comes from", cause) + line("Holds up", next) + line("Critical path", a.now ? (a.critical ? "Yes. A delay here moves the finish" : "No") : "") +
      line("Missing information", a.open.length ? "<ul class=\"pi-topics\">" + a.open.map(function (q) { return "<li>" + esc(topic(q.label)) + (a.stages[q.requirement_type] ? " <small>Stage " + esc(a.stages[q.requirement_type].join(", ")) + "</small>" : "") + "</li>"; }).join("") + "</ul>" : "Nothing open") +
      line("RIBA stage", "Work in Stage 5" + (all.length ? ". Information due in Stage " + esc(all.join(", ")) : "")) +
      line("Responsible", a.now && a.open.length ? esc(people(a.now.responsible) || "Not assigned") + (a.now.accountable.length ? "<br>Accountable: " + esc(people(a.now.accountable)) : "") + ' · <a href="#raci">Open RACI</a>' : "") +
      line("Information needed by", a.open.length && a.now.review_before ? esc(at(a.now.review_before)) + " <small>when the work starts</small>" : "") +
      line("Mitigation available", options ? '<ul class="pi-topics">' + options + "</ul>" : "") + "</dl>" +
      '<p class="ops-links">' + R.showInGraph("Activity:" + a.id) + "</p></div>" +
      '<div class="pi-model"><div id="pi-3d" class="viewer-slot"></div><p class="note" id="pi-3d-note">Loading the model.</p></div></div>';
  }

  /* ---------- 3D: the stored geometry of the open comparison ---------- */
  function close3d() { turn++; if (view3d) { view3d.view.dispose(); view3d = null; } }
  function paint3d(a) {
    var ids = {}, x = a.now || a.before, drawn = 0;
    x.element_ids.forEach(function (g) { ids[g] = true; });
    var color = a.state === "impact" ? 0xd92d20 : a.state === "information" ? 0xc98500 : 0x173dc9;
    view3d.view.paint(function (g) { if (ids[g]) drawn++; return { color: ids[g] ? color : 0xb8c0d0, opacity: ids[g] ? 1 : 0.22 }; });
    var n = doc.getElementById("pi-3d-note");
    if (n) n.textContent = a.title + ": " + drawn + " of " + plural(x.element_ids.length, "element") + " shown. Select another element to open its activity.";
  }
  async function show3d(m) {
    var slot = doc.getElementById("pi-3d"), a = m && m.activities.filter(function (x) { return x.id === ui.activity; })[0];
    if (!slot || !a) return;
    var c = A.compareLast(), side = a.now ? "revised" : "baseline", key = ui.key + "|" + side;
    if (view3d && view3d.key === key) { slot.replaceWith(view3d.host); paint3d(a); return; }
    close3d();
    var my = turn, note = function (t) { var n = doc.getElementById("pi-3d-note"); if (my === turn && n) n.textContent = t; }, got;
    try { got = await Promise.all([import("./cmp_viewer.js"), A.compareMesh(c.project, c.body.assessment_id, side)]); } catch (e) { return note("The 3D viewer could not load."); }
    slot = doc.getElementById("pi-3d");
    if (my !== turn || !slot) return;
    var M = got[0], r = got[1], ok = r.http === 200 && r.body && M.validateMeshPayload(r.body, { assessment_id: c.body.assessment_id, project_id: c.project, side: side, revision_id: c.body[side] && c.body[side].revision_id });
    if (!ok || !ok.ok) return note("The 3D model is not available for this comparison.");
    var v = M.createView(slot, { onSelect: function (p) {
      var now = analysed(), hit = now && now.activities.filter(function (z) { return (z.now || z.before).element_ids.indexOf(p.globalId) >= 0; })[0];
      if (hit) pick(hit.id, true); else note("This element is not part of the programme.");
    } });
    var items = Object.keys(r.body.meshes).map(function (g) { return { globalId: g, side: side, category: "element", color: 0xb8c0d0, mesh: r.body.meshes[g] }; });
    v.setScene({ baseline: side === "baseline" ? items : [], revised: side === "revised" ? items : [] }, side);
    view3d = { view: v, host: slot, key: key };
    var latest = analysed(), sel = latest && latest.activities.filter(function (z) { return z.id === ui.activity; })[0];
    if (sel) paint3d(sel);
  }

  /* ---------- mitigation ---------- */
  function costNotes(b, m) {
    var k = b.mitigation.costing;
    if (!m.cost) return "";
    return R.disclosure("How the cost is counted", '<p>Every cost uses <strong>booked crew time</strong>: the material, plus the crew and the pump for the whole scheduled time. So the programmes and the strategies can be compared.</p>' +
      '<p>The technical records also contain a <strong>needed time only</strong> cost. It counts only the productive hours, so it is lower. The two must not be subtracted from each other.</p><div class="table-wrap"><table class="status"><thead><tr><th>Programme</th><th>Booked crew time</th><th>Needed time only</th></tr></thead><tbody>' +
      [["Baseline", m.cost.before, m.cost.needed_before], ["Revised", m.cost.after, m.cost.needed_after]].concat(m.options.map(function (o) { return [o.id, o.cost.eur, k && k.programmes && k.programmes[o.key] ? k.programmes[o.key].direct_eur : null]; })).map(function (r) { return '<tr><th scope="row">' + esc(r[0]) + "</th><td>" + esc(r[1] === null ? "" : R.money(r[1])) + "</td><td>" + esc(r[2] === null || r[2] === undefined ? "" : R.money(r[2])) + "</td></tr>"; }).join("") +
      "</tbody></table></div><p>A larger crew does not change the needed time, so the options have the same cost as the revised programme in the last column.</p>" + (k && k.excluded ? "<p>Not included: " + esc(k.excluded.join(", ")) + ".</p>" : "") + "<p>The rates and crew sizes are declared project assumptions. They are hypothetical, not BEDEC prices, and nobody has approved them. Check them before a real decision.</p>");
  }
  function chooser(m) {
    var o = m.options.filter(function (x) { return x.id === ui.choose; })[0];
    return '<div id="pi-chooser">' + (ui.noteHtml ? '<div class="flash" role="status">' + ui.noteHtml + "</div>" : "") + (!o ? "" : '<form id="pi-select-form" class="form pi-select" novalidate><h3>Select ' + esc(o.id) + " for review</h3><p class=\"note\">" + esc(o.crew) + '. The baseline and revised programmes stay as they are. This is a proposal, not an approval.</p><div class="sign-off"><label>Your name<input name="who" maxlength="120" autocomplete="off" value="' + esc(ui.who) + '"></label><label>Reason<input name="why" maxlength="1000" value="' + esc(ui.why) + '"></label><div><button type="submit" class="btn primary"' + (ui.busy ? " disabled" : "") + ">" + (ui.busy ? "Saving" : "Confirm selection") + '</button> <button type="button" class="btn" data-pi="cancel">Cancel</button></div></div><p id="pi-select-note" class="note" role="status">' + esc(ui.note) + "</p></form>") + "</div>";
  }
  async function choose(form) {
    var id = ui.choose, key = ui.key;
    ui.who = form.elements.who.value; ui.why = form.elements.why.value;
    var say = function (t) { ui.note = t; var n = doc.getElementById("pi-select-note"); if (n) n.textContent = t; };
    if (ui.busy) return;
    if (!/\p{L}{2}/u.test(ui.who)) return say("Enter your name.");
    if (ui.why.trim().length < 10) return say("Give a reason of at least 10 characters.");
    if (A.scheduleBasis() !== "concrete") A.setScheduleBasis("concrete"); // the options of this page belong to the structural programme
    ui.busy = true; ui.note = ""; ui.noteHtml = ""; refresh();
    var r = await A.schedulingSelect(id, ui.who, ui.why);
    ui.busy = false;
    if (ui.key !== key) return;
    if (r.http === 200 && r.body && r.body.status === "RESULT") { ui.choose = null; ui.why = ""; ui.option = null; ui.noteHtml = "<p>" + esc(id) + " is selected for review. It is not approved.</p>"; }
    else { var code = r.body && r.body.reason_code; ui.noteHtml = "<p>Nothing was saved.</p>" + (R.selectionMessage ? R.selectionMessage(code) : esc(code || "")); }
    refresh();
  }

  /* ---------- information chain ---------- */
  function step(label, html, cls) { return '<li class="pi-step ' + (cls || "") + '"><span>' + label + "</span>" + html + "</li>"; }
  function chain(b, m, c) {
    var list = m.activities.filter(function (a) { return a.open.length; }), best = m.options.filter(function (o) { return o.recovered > 0; });
    var linked = {}; list.forEach(function (a) { a.open.forEach(function (q) { linked[q.requirement_type] = true; }); });
    var loose = {}; b.declared.stages.forEach(function (s) { s.requirements.forEach(function (q) { if (!linked[q.requirement_type]) (loose[q.requirement_type] = loose[q.requirement_type] || { label: q.label, stages: [] }).stages.push(s.stage); }); });
    if (!list.length && !Object.keys(loose).length) return "";
    var flows = list.map(function (a) {
      var x = a.now, all = ["3", "4", "5"].filter(function (s) { return Object.keys(a.stages).some(function (t) { return a.stages[t].indexOf(s) >= 0; }); }), n = a.changed.length, kinds = {};
      (c.body.result.rows || []).forEach(function (r) { if (a.changed.indexOf(r.global_id) >= 0) kinds[r.category] = (kinds[r.category] || 0) + 1; });
      var soon = best.map(function (o) { var e = o.effects[a.id]; return e && e.earlier > 0 ? o.id + ": needed " + span(e.earlier) + " earlier" : ""; }).filter(Boolean);
      return '<ol class="pi-chain">' + step("Model change", esc(Object.keys(kinds).map(function (k) { return kinds[k] + " " + k.replace(/_/g, " "); }).join(", ") || "No direct change")) + step("Elements", esc(a.title) + "<small>" + plural(n || x.element_ids.length, "element") + "</small>") +
        step("Information needed", "<details><summary>" + plural(a.open.length, "topic") + "</summary><ul>" + a.open.map(function (q) { return "<li>" + esc(topic(q.label)) + "</li>"; }).join("") + "</ul></details>", "pi-need") + step("RIBA stage", esc(all.join(", ") || "Not linked")) +
        step("Activity", '<button type="button" class="link-btn" data-pi-activity="' + esc(a.id) + '" data-jump="1">' + esc(a.title) + "</button><small>starts " + esc(day(x.start)) + "</small>") +
        step("Responsible", people(x.responsible) ? esc(people(x.responsible)) : '<a href="#raci">Assign someone</a>', people(x.responsible) ? "" : "pi-need") +
        step("If mitigated", soon.length ? soon.map(function (t) { return "<small>" + esc(t) + "</small>"; }).join("") : "<small>No earlier need</small>") + "</ol>";
    }).join("");
    var rest = Object.keys(loose).map(function (k) { return "<li>" + esc(topic(loose[k].label)) + " <small>Stage " + esc(loose[k].stages.join(", ")) + "</small></li>"; }).join("");
    return '<section class="panel" data-section="riba" id="pi-chain"><header class="panel-head"><h2>Information to settle</h2></header><p class="note">Rules read the model change and name the information that may be missing. They give no delay, cost or probability.</p>' + flows + (rest ? "<h3>Not linked to an activity</h3><ul>" + rest + "</ul>" : "") + "</section>";
  }

  /* ---------- page ---------- */
  function noProgramme(b, c) {
    return '<section class="panel pi-overview" data-section="summary"><p class="pi-lead">' + esc(changeText(c)) + (A.generationLast && A.generationLast() && A.generationLast().running ? ' The programme is being generated now (about 4 to 7 minutes); this page fills in when it is saved.' : ' The programme is not generated yet.') + '</p><div class="pi-tiles">' + quantityTile(quantities()) + informationTile(b) +
      '</div><p><a class="btn primary" href="#model">Continue the model import</a></p><p class="note">Time, cost and mitigation appear here after the programme is generated.</p></section>' + chain(b, { activities: [], options: [] }, c);
  }
  // One page holds one of these layouts. pages.js adds the ones for the other pages.
  var layouts = { predictive: function (b, m, opt, c) { return overview(b, m, c) + programme(b, m, opt) + R.insight.teaser(b, m) + chain(b, m, c); } };
  function analysed() { var s = current(); return s.body && s.body.status === "OK" ? analyse(s.body, s.compare.body.result && s.compare.body.result.rows) : null; }
  function body(kind) {
    var s = current();
    if (!s.compare || !s.compare.body || !s.compare.body.assessment_id) return "";
    if (!s.slot || s.slot.pending) return '<p class="loading" role="status">Loading the results</p>';
    if (!s.body) return '<p class="warning" role="alert">' + esc(s.slot.error || "The results could not be read.") + "</p>";
    if (s.body.status !== "OK") return noProgramme(s.body, s.compare);
    var m = analysed();
    return layouts[kind || "predictive"](s.body, m, shownOption(m, s.body, kind), s.compare);
  }
  function html(kind, name) {
    var c = A.compareLast();
    if (!c || !c.body || !c.body.assessment_id) return "";
    var f = function (x) { return x && x.original_filename || ""; };
    return '<header class="page-head pi-head"><h1>' + esc(name || "Predictive Intelligence") + '<span class="dot">.</span></h1><p class="lede">' + esc(f(c.body.baseline) + " → " + f(c.body.revised)) + " · Structural works</p></header>" +
      '<div id="pi-body" data-kind="' + esc(kind || "predictive") + '">' + (R.filterRole ? R.filterRole(body(kind)) : body(kind)) + "</div>";
  }
  function refresh(keep) {
    var slot = doc.getElementById("pi-body");
    if (!slot) return;
    var f = doc.activeElement, id = f && slot.contains(f) && f.id, scroll = Array.from(slot.querySelectorAll(".timeline")).map(function (t) { return t.scrollLeft; }), open = Array.from(slot.querySelectorAll("details")).map(function (d) { return d.open; });
    if (view3d) view3d.host.remove();
    slot.innerHTML = R.filterRole ? R.filterRole(body(slot.dataset.kind)) : body(slot.dataset.kind);
    var now = slot.querySelectorAll("details");
    if (keep && now.length === open.length) now.forEach(function (d, i) { d.open = open[i]; });
    slot.querySelectorAll(".timeline").forEach(function (t, i) { t.scrollLeft = scroll[i] || 0; });
    if (id && doc.getElementById(id)) doc.getElementById(id).focus({ preventScroll: true });
    if (ui.activity) show3d(analysed()); else close3d();
  }
  function pick(id, stay) {
    ui.activity = !stay && ui.activity === id ? null : id;
    if (ui.only && ui.activity) { var m = analysed(), a = m && m.activities.filter(function (x) { return x.id === id; })[0]; if (a && !a.affected) ui.only = false; }
    refresh();
  }
  function jump(id) { var n = doc.getElementById(id); if (n && n.scrollIntoView) n.scrollIntoView({ block: "start", behavior: "smooth" }); }

  if (doc.addEventListener) {
    doc.addEventListener("click", function (e) {
      var t = e.target && e.target.closest && e.target.closest("[data-pi], [data-pi-activity]");
      if (!t) return;
      if (t.hasAttribute("data-pi-activity")) { pick(t.getAttribute("data-pi-activity"), !!(t.dataset.jump || t.dataset.stay)); if (t.dataset.jump) jump("pi-detail"); return; }
      var k = t.dataset.pi;
      if (k === "only" || k === "all") ui.only = k === "only";
      if (k === "close") ui.activity = null;
      if (k === "option") ui.option = t.dataset.key;
      if (k === "choose") { ui.choose = t.dataset.id; ui.note = ui.noteHtml = ""; }
      if (k === "cancel") { ui.choose = null; ui.note = ui.noteHtml = ""; }
      refresh(k !== "close");
      if (t.dataset.jump) jump("pi-programme");
      if (k === "choose") { var w = doc.querySelector("#pi-select-form input"); if (w) w.focus(); }
    });
    doc.addEventListener("keydown", function (e) {
      var t = e.target && e.target.closest && e.target.closest("g[data-pi-activity]");
      if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(t.getAttribute("data-pi-activity")); }
    });
    doc.addEventListener("input", function (e) { var f = e.target && e.target.form; if (f && f.id === "pi-select-form") { ui.who = f.elements.who.value; ui.why = f.elements.why.value; } });
    doc.addEventListener("submit", function (e) { if (e.target && e.target.id === "pi-select-form") { e.preventDefault(); choose(e.target); } });
  }
  // The operations record arrives after the page. A page change removes the 3D view with its slot.
  var before = A.opsChanged;
  A.opsChanged = function (what) { if (before) before(what); if (what === "operations") refresh(true); };
  var root = doc.getElementById && doc.getElementById("workspace");
  if (root && global.MutationObserver) new global.MutationObserver(function () { if (view3d && !view3d.host.isConnected && !doc.getElementById("pi-body")) close3d(); else if (doc.getElementById("pi-3d") && ui.activity && !doc.getElementById("pi-3d").firstChild && !view3d) show3d(analysed()); }).observe(root, { childList: true });
  R.insight = { layouts: layouts, tile: tile, overview: overview, programme: programme, chooser: chooser, costNotes: costNotes, chain: chain, quantities: quantities, coverage: coverage, changeText: changeText, words: { day: day, at: at, plural: plural, signed: signed, whole: whole, crew: crew, topic: topic, ms: ms }, current: current, analysed: analysed, jump: jump,
    html: html, refresh: refresh, analyse: analyse, pick: pick, span: span, title: title, state: function () { return ui; } };
})(window);
