"use strict";
// Rule-based graph of one comparison: model change -> IFC element -> RIBA requirement -> concrete activity -> recovery alternative.
// The findings layer is the unmodified output of the vendored exporter. The programme and recovery layers are added here from the stored,
// verified scheduling result. Every edge names the stored record it comes from. No learning, no inference, nothing written:
// it is not a trained model (the GraphSAGE research model is a separate component and is not used here).
const crypto = require("node:crypto");
const sha = function (t) { return crypto.createHash("sha256").update(t).digest("hex"); };
const LABEL = "RULE-BASED GRAPH. NOT A TRAINED MODEL AND NOT A PREDICTION.";
const ACTIVITY_LAYER = ["Activity", "ProgressRecord", "Milestone"];
const no = function (status, code) { return { ok: false, status: status, reason_code: code }; };

// Identity of everything the graph is made from. It changes with the comparison, the findings, the programme and the selected option.
function graphKey(loaded, record, selected) {
  return sha([record.assessment_id, record.baseline.file_sha256, record.revised.file_sha256, loaded.iiView.revision.fingerprint, loaded.response_sha256, selected || ""].join("|"));
}

// base: exporter graph. links: explicit element-to-activity records. names: activity id -> name. withheld(id): options never shown.
function compose(base, loaded, record, links, names, withheld, selected) {
  const rows = new Map(loaded.response.programme_output.revised_draft.gantt_rows.map(function (r) { return [r.id, r]; }));
  const cpm = new Map(loaded.response.revised.cpm.result.activities.map(function (a) { return [a.id, a]; }));
  const declared = new Map(((loaded.inputs && loaded.inputs.revised.activities) || []).map(function (a) { return [a.id, a]; }));
  const at = function (t) { return Date.parse(t); };

  // Activities of another programme (an imported result uses the findings of the whole building) do not belong in this graph.
  const foreign = new Set(base.nodes.filter(function (n) { return ACTIVITY_LAYER.includes(n.node_type) && !rows.has(n.source_record_id); }).map(function (n) { return n.node_id; }));
  const nodes = new Map(), edges = new Map();
  base.nodes.forEach(function (n) { if (!foreign.has(n.node_id)) nodes.set(n.node_id, Object.assign({}, n, { layer: "FINDINGS" })); });
  const key = function (t, s, d) { return [t, s, d].join("|"); };
  base.edges.forEach(function (e) { if (!foreign.has(e.source) && !foreign.has(e.target)) edges.set(key(e.edge_type, e.source, e.target), Object.assign({}, e, { layer: "FINDINGS" })); });
  const node = function (type, id, label, layer, source, attributes) {
    const nid = type + ":" + id, old = nodes.get(nid);
    if (old) { old.label = label; old.attributes = Object.assign({}, old.attributes, attributes); return; }
    nodes.set(nid, { node_id: nid, node_type: type, source_record_id: id, label: label, layer: layer, provenance: { source: source }, approval_status: "NOT APPROVED", attributes: attributes });
  };
  const edge = function (type, s, d, layer, source, attributes) {
    const k = key(type, s, d);
    if (!nodes.has(s) || !nodes.has(d)) return;
    if (!edges.has(k)) edges.set(k, { edge_id: "EDGE-" + sha(k).slice(0, 12).toUpperCase(), edge_type: type, source: s, target: d, layer: layer, provenance: { source: source }, attributes: attributes || {} });
  };

  const byElement = new Map(), total = new Map();
  links.forEach(function (m) {
    if (!rows.has(m.activity_id)) return;
    const l = byElement.get(m.global_id) || [];
    if (!l.includes(m.activity_id)) { byElement.set(m.global_id, l.concat(m.activity_id)); total.set(m.activity_id, (total.get(m.activity_id) || 0) + 1); }
  });
  // The findings name an activity only through these same links. A different link means the stored records do not belong together.
  const owner = new Map((loaded.iiView.result.potential_requirements || []).map(function (q) { return ["ConstructionRequirement:" + q.requirement_id, q.global_id]; }));
  for (const e of edges.values()) {
    if (e.edge_type === "AFFECTS_ACTIVITY" && !(byElement.get(owner.get(e.source)) || []).includes(e.target.slice("Activity:".length))) return no(409, "GRAPH_LINKS_INCONSISTENT");
  }

  rows.forEach(function (r) {
    const c = cpm.get(r.id);
    node("Activity", r.id, names[r.id] || r.id, "PROGRAMME", "stored scheduling result, revised programme", { start: r.start, finish: r.finish, critical: c ? c.critical : null, float_minutes: c ? c.total_float_minutes : null, elements_total: total.get(r.id) || 0 });
  });
  rows.forEach(function (r) { r.predecessors.forEach(function (p) { edge("PRECEDES", "Activity:" + p, "Activity:" + r.id, "PROGRAMME", "stored scheduling result, declared dependencies"); }); });
  byElement.forEach(function (acts, gid) { acts.forEach(function (a) { edge("BUILT_IN", "IFCElement:" + gid, "Activity:" + a, "PROGRAMME", "explicit element-to-activity record"); }); });
  owner.forEach(function (gid, rid) { (byElement.get(gid) || []).forEach(function (a) { edge("AFFECTS_ACTIVITY", rid, "Activity:" + a, "PROGRAMME", "requirement of an element with an explicit element-to-activity record"); }); });

  ((loaded.response.recovery || {}).alternatives || []).filter(function (a) { return a.status === "COMPUTED" && a.programme_output && !withheld(a.strategy_id); }).forEach(function (a) {
    const id = "RecoveryAlternative:" + a.strategy_id;
    node("RecoveryAlternative", a.strategy_id, a.label || a.strategy_id, "RECOVERY", "stored scheduling result, recovery alternatives", { selected: a.strategy_id === selected, schedule_impact_vs_revised: a.schedule_impact_vs_revised || null });
    (a.modifications_applied || []).forEach(function (m) {
      const d = declared.get(m.activity_id);
      edge("CHANGES_ACTIVITY", id, "Activity:" + m.activity_id, "RECOVERY", "modifications_applied", { operation: m.op, duration_minutes_before: d && Number.isFinite(d.duration_minutes) ? d.duration_minutes : null, duration_minutes_after: Number.isFinite(m.duration_minutes) ? m.duration_minutes : null });
    });
    a.programme_output.gantt_rows.forEach(function (r) {
      const before = rows.get(r.id), earlier = before ? Math.round((at(before.start) - at(r.start)) / 60000) : 0;
      if (earlier) edge("MOVES_START", id, "Activity:" + r.id, "RECOVERY", "stored programme of the alternative", { start_before: before.start, start_after: r.start, earlier_elapsed_minutes: earlier });
    });
  });

  const nl = Array.from(nodes.values()).sort(function (a, b) { return a.node_id < b.node_id ? -1 : 1; }), el = Array.from(edges.values()).sort(function (a, b) { return a.edge_id < b.edge_id ? -1 : 1; });
  const out = function (type, from) { return el.filter(function (e) { return e.edge_type === type && from.includes(e.source); }).map(function (e) { return e.target; }); };
  const uniq = function (l) { return Array.from(new Set(l)); };
  const traces = nl.filter(function (n) { return n.node_type === "ChangedElement"; }).map(function (n) {
    const element = "IFCElement:" + n.source_record_id, requirements = uniq(out("POTENTIALLY_REQUIRES", [n.node_id]).concat(out("REQUIRES", [n.node_id]))), activities = out("BUILT_IN", [element]);
    return { change: n.node_id, element: element, classification: n.label, requirements: requirements, stages: uniq(out("RELATES_TO_STAGE", requirements)).sort(), activities: activities,
      alternatives: uniq(el.filter(function (e) { return e.layer === "RECOVERY" && activities.includes(e.target); }).map(function (e) { return e.source; })) };
  });
  const count = function (list, k) { return list.reduce(function (m, x) { m[x[k]] = (m[x[k]] || 0) + 1; return m; }, {}); };
  return { ok: true, body: {
    status: "ok", schema: "pmi-rule-graph/1", kind: "RULE_BASED", trained_model: false, label: LABEL, magnitude: "NOT_ASSESSED", schedule_effect: "NONE_APPLIED",
    graph_key: graphKey(loaded, record, selected),
    basis: { project_id: record.project_id, assessment_id: record.assessment_id, scope: "CONCRETE_ONLY", baseline_revision_id: record.baseline.revision_id, revised_revision_id: record.revised.revision_id,
      baseline_file_sha256: record.baseline.file_sha256, revised_file_sha256: record.revised.file_sha256, findings_fingerprint: loaded.iiView.revision.fingerprint, response_sha256: loaded.response_sha256,
      source_class: loaded.provenance.source_class, run_id: (loaded.provenance.generation || {}).run_id || null, selected_strategy: selected || null, findings_graph_id: base.graph_identity.graph_id },
    counts: { nodes: nl.length, edges: el.length, nodes_by_type: count(nl, "node_type"), edges_by_type: count(el, "edge_type"), changed_elements_without_activity: traces.filter(function (t) { return !t.activities.length; }).length, nodes_of_another_programme_left_out: foreign.size },
    nodes: nl, edges: el, traces: traces, unresolved: base.unresolved_relationships.filter(function (u) { return u.kind !== "PRECEDES"; }),
  } };
}

// A comparison without a programme: the findings layer alone. No activity, date or option is added.
function composeFindings(base, iiView, record) {
  const loaded = { iiView: iiView, response_sha256: null, inputs: null, provenance: { source_class: null }, response: { programme_output: { revised_draft: { gantt_rows: [] } }, revised: { cpm: { result: { activities: [] } } } } };
  const g = compose(base, loaded, record, [], {}, function () { return true; }, null);
  if (g.ok) g.body.basis.scope = "FINDINGS_ONLY";
  return g;
}

module.exports = { compose, composeFindings, graphKey, LABEL };
