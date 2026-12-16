/* Network view of the rule-based graph of the open comparison: changes, requirements, RIBA stages, activities and recovery options.
 * Choosing a node shows what the stored traces connect to it. Nothing is inferred: counts are counts of stored links. */
(function (global) {
  "use strict";
  var R = global.PMIRender, esc = R.esc, chosen = { key: null, id: null };
  var COLUMNS = [["change", "Model changes"], ["type", "Information requirements"], ["stage", "RIBA stages"], ["activity", "Activities"], ["option", "Recovery options"]];
  var words = function (s) { s = String(s || "").replace(/_/g, " ").toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
  var cut = function (s, n) { return s.length > n ? s.slice(0, n - 1) + "…" : s; };

  function model(g) {
    var nodes = new Map(g.nodes.map(function (n) { return [n.node_id, n]; })), items = new Map(), order = {};
    COLUMNS.forEach(function (c) { order[c[0]] = []; });
    function add(kind, id, label, full) { if (!items.has(id)) { items.set(id, { id: id, kind: kind, label: label, full: full || label, traces: [] }); order[kind].push(id); } return items.get(id); }
    g.nodes.filter(function (n) { return n.node_type === "Activity"; }).sort(function (a, b) { return String((a.attributes || {}).start).localeCompare(String((b.attributes || {}).start)) || a.node_id.localeCompare(b.node_id); }).forEach(function (n) {
      add("activity", n.node_id, String(n.source_record_id).replace(/^CONC-/, "").replace(/-/g, " "), n.label); });
    g.nodes.filter(function (n) { return n.node_type === "RecoveryAlternative"; }).forEach(function (n) { var t = add("option", n.node_id, n.source_record_id, n.label); t.selected = (n.attributes || {}).selected === true; });
    g.traces.forEach(function (t, i) {
      var e = nodes.get(t.element), cls = (e && e.attributes && (e.attributes.ifc_type || e.attributes.ifc_class)) || String(e && e.label || "").split(" ")[0] || "Element";
      var group = "Change:" + t.classification + ":" + cls, mine = new Set([group]);
      add("change", group, words(t.classification) + " " + cls.replace(/^Ifc/, "").toLowerCase(), words(t.classification) + " " + cls);
      (t.requirements || []).forEach(function (r) { var n = nodes.get(r), type = n && n.attributes && n.attributes.requirement_type || n && n.label; if (type) { add("type", "Type:" + type, words(type)); mine.add("Type:" + type); } });
      (t.stages || []).forEach(function (s) { var n = nodes.get(s); add("stage", s, "Stage " + (n ? n.source_record_id : s), n && n.label); mine.add(s); });
      (t.activities || []).concat(t.alternatives || []).forEach(function (a) { if (items.has(a)) mine.add(a); });
      mine.forEach(function (id) { items.get(id).traces.push(i); });
    });
    order.stage.sort();
    return { items: items, order: order, total: g.traces.length };
  }

  // Lines between neighbouring kinds, with the number of changed elements that run through both ends.
  function links(m) {
    var out = [];
    [["change", "type"], ["type", "stage"], ["change", "activity"], ["activity", "option"]].forEach(function (pair) {
      m.order[pair[0]].forEach(function (a) { m.order[pair[1]].forEach(function (b) {
        var s = new Set(m.items.get(b).traces), n = m.items.get(a).traces.filter(function (i) { return s.has(i); }).length;
        if (n) out.push({ a: a, b: b, n: n });
      }); });
    });
    return out;
  }

  // picked: node id shown as chosen. The same graph always gives the same picture.
  R.graphNetwork = function (g) {
    if (!g.traces.length) return "";
    var m = model(g), pick = chosen.key === g.graph_key && m.items.has(chosen.id) ? chosen.id : null;
    var active = new Set(pick ? m.items.get(pick).traces : g.traces.map(function (_, i) { return i; }));
    var columns = COLUMNS.filter(function (c) { return m.order[c[0]].length; });
    var W = 1180, gap = W / columns.length, bw = Math.min(194, gap - 34), bh = 42, step = 50, top = 34, tall = Math.max.apply(null, columns.map(function (c) { return m.order[c[0]].length; })), H = top + tall * step + 6, pos = new Map();
    columns.forEach(function (c, x) { var ids = m.order[c[0]], off = (tall - ids.length) * step / 2; ids.forEach(function (id, y) { pos.set(id, { x: x * gap + (gap - bw) / 2, y: top + off + y * step }); }); });
    var reach = function (id) { return m.items.get(id).traces.filter(function (i) { return active.has(i); }).length; };
    var lit = function (id) { return id === pick || !pick || (reach(id) > 0 && m.items.get(id).kind !== m.items.get(pick).kind); };
    var lines = links(m).map(function (l) {
      var p = pos.get(l.a), q = pos.get(l.b), x1 = p.x + bw, y1 = p.y + bh / 2, x2 = q.x, y2 = q.y + bh / 2, c = (x1 + x2) / 2, on = pick && lit(l.a) && lit(l.b);
      return '<path class="net-link' + (on ? " on" : pick ? " off" : "") + '" d="M' + x1 + " " + y1 + " C" + c + " " + y1 + " " + c + " " + y2 + " " + x2 + " " + y2 + '" stroke-width="' + Math.min(5, 1 + 4 * l.n / m.total).toFixed(1) + '"/>';
    }).join("");
    var boxes = columns.map(function (c) { return m.order[c[0]].map(function (id) {
      var n = m.items.get(id), p = pos.get(id), k = reach(id), sub = n.traces.length ? k + (pick ? " of " + n.traces.length : "") + (n.traces.length === 1 ? " element" : " elements") : "no changed element";
      return '<g role="button" tabindex="0" data-net="' + esc(id) + '" aria-pressed="' + (id === pick) + '" aria-label="' + esc(n.full + ", " + sub + (n.selected ? ", selected option" : "")) + '" class="net-node ' + c[0] + (id === pick ? " picked" : lit(id) ? "" : " off") + (n.traces.length ? "" : " idle") + '" transform="translate(' + p.x + " " + p.y + ')"><title>' + esc(n.full) +
        '</title><rect width="' + bw + '" height="' + bh + '" rx="8"/><text x="11" y="18">' + esc(cut(n.label, 27)) + '</text><text class="sub" x="11" y="33">' + esc(sub) + (n.selected ? " · selected" : "") + "</text></g>"; }).join(""); }).join("");
    var heads = columns.map(function (c, x) { return '<text class="net-head" x="' + (x * gap + (gap - bw) / 2) + '" y="18">' + c[1] + "</text>"; }).join("");
    return '<div class="net" data-key="' + esc(g.graph_key) + '"><p class="note">Choose a box to see what it is linked to. Numbers count changed elements.</p>' +
      '<div class="net-scroll" tabindex="0" role="region" aria-label="Network of the open comparison"><svg viewBox="0 0 ' + W + " " + H + '" role="group" aria-label="Rule-based graph">' + heads + lines + boxes + "</svg></div>" + detail(g, m, pick, active) + "</div>";
  };
  function detail(g, m, pick, active) {
    if (!pick) return '<p class="net-detail">' + m.total + " changed elements in this comparison.</p>";
    var n = m.items.get(pick), raw = g.nodes.find(function (x) { return x.node_id === pick; }), a = raw && raw.attributes || {}, open = [];
    var utc = function (t) { return t ? String(t).slice(0, 16).replace("T", " ") : "not available"; }, facts = "";
    if (n.kind === "activity") {
      facts = "Revised start (UTC) " + utc(a.start) + (a.critical === true ? ". On the critical path." : ".");
      var before = g.edges.filter(function (e) { return e.edge_type === "PRECEDES" && e.target === pick; }).length, after = g.edges.filter(function (e) { return e.edge_type === "PRECEDES" && e.source === pick; }).length;
      facts += " " + before + " before it, " + after + " after it.";
      open.push(["activity", raw.source_record_id, "Open in Construction"]);
    }
    if (n.kind === "option") {
      facts = g.edges.filter(function (e) { return e.edge_type === "MOVES_START" && e.source === pick; }).length + " activities start at another time, " + g.edges.filter(function (e) { return e.edge_type === "CHANGES_ACTIVITY" && e.source === pick; }).length + " with a changed crew.";
      open.push(["option", raw.source_record_id, "Open in Decision"]);
    }
    if (n.kind === "type") open.push(["requirement", pick.slice(5), "Open its responsibilities"]);
    if (n.kind === "change") open.push(["change", pick.split(":")[1], "Open in Model"]);
    var list = Array.from(active).map(function (i) { return g.traces[i]; });
    return '<div class="net-detail" aria-live="polite"><h3>' + esc(n.full) + "</h3><p>" + active.size + " of " + m.total + " changed elements. " + esc(facts) + '</p><div class="actions">' +
      open.map(function (o) { return '<button type="button" class="btn primary" data-graph-open="' + o[0] + '" data-value="' + esc(o[1]) + '">' + o[2] + "</button>"; }).join("") + '<button type="button" class="btn" data-net="">Show everything</button></div>' +
      (list.length ? "<details><summary>Changed elements (" + list.length + ')</summary><div class="net-elements">' + list.map(function (t) { var e = g.nodes.find(function (x) { return x.node_id === t.element; });
        return '<button type="button" class="link-btn" data-net-element="' + esc(t.element) + '">' + esc(e ? e.label : t.element) + "</button>"; }).join("") + "</div></details>" : "") + "</div>";
  }
  R.graphChoose = function (id, key) { chosen = { key: key, id: id || null }; };
  R.graphChosen = function () { return chosen; };
})(window);
