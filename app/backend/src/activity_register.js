"use strict";
// Construction activity register of one saved comparison: the imported activities, their confirmed elements, the concrete volume of
// those elements and the Information Intelligence findings linked to them. Read-only. No dates are produced here.
const fs = require("node:fs");
const path = require("node:path");
const store = require("./scheduling_result_store.js");
const { concreteQuantities } = require("./concrete_quantities.js");

// RC15: an imported delivery keeps its activity list beside the comparison; a programme generated in the application keeps it in its own
// "concrete" folder. opts.dir names the folder to read (the generated one when the comparison has no imported list); opts.resolved is the quantity resolution.
function activityRegister(storeDir, projectId, record, view, opts) {
  const dir = opts && opts.dir ? opts.dir : store.resultDir(storeDir, projectId, record.assessment_id);
  const names = store.activityNames(dir);
  if (!Object.keys(names).length) return { ok: false, status: 404, reason_code: "ACTIVITY_REGISTER_MISSING" };
  if (!view || view.status !== "OK" || !view.result) return { ok: false, status: 409, reason_code: "II_ASSESSMENT_UNAVAILABLE" };
  let inputs = null;
  try { inputs = JSON.parse(fs.readFileSync(path.join(opts && opts.dir ? opts.dir : path.join(storeDir, projectId), "scheduling_inputs.json"), "utf8")); } catch (e) { inputs = null; }
  const sides = inputs && inputs.baseline && inputs.revised && inputs.baseline.revision_id === record.baseline.revision_id && inputs.revised.revision_id === record.revised.revision_id ? inputs : null;
  // Work packages split one registered activity into sequential parts. Elements and findings stay with the registered activity:
  // no record assigns them to single packages, and repeating them on every package would count them several times.
  const parts = function (side, id) { return sides ? sides[side].activities.filter(function (x) { return x.id === id || (x.work_package_of === id && !names[x.id]); }) : []; };
  const declared = function (side, id) { const p = parts(side, id); return p.length ? p.reduce(function (n, x) { return n + x.duration_minutes; }, 0) : null; };
  const volume = new Map(concreteQuantities(record, opts && opts.resolved).elements.map(function (e) { return [e.global_id, e]; }));
  const changed = new Set(record.result.rows.filter(function (r) { return !["unchanged", "metadata_only"].includes(r.category); }).map(function (r) { return r.global_id; }));
  const req = new Map((view.result.potential_requirements || []).map(function (q) { return [q.requirement_id, q]; }));
  const rows = Object.keys(names).map(function (id) {
    const gids = view.activity_associations.explicit.filter(function (x) { return x.activity_id === id; }).map(function (x) { return x.global_id; });
    const sum = function (k) { const v = gids.map(function (g) { const e = volume.get(g); return e ? e[k] : null; }).filter(Number.isFinite); return v.length ? Math.round(v.reduce(function (a, b) { return a + b; }, 0) * 1e6) / 1e6 : null; };
    const impacts = (view.result.riba_impacts || []).filter(function (r) { const q = req.get(r.requirement_id); return r.activity_id === id && q && gids.includes(q.global_id); });
    return { activity_id: id, name: names[id] || null, elements: gids.length, changed_elements: gids.filter(function (g) { return changed.has(g); }).length,
      baseline_concrete_m3: sum("baseline_m3"), revised_concrete_m3: sum("revised_m3"),
      declared_baseline_minutes: declared("baseline", id), declared_revised_minutes: declared("revised", id),
      work_packages: parts("revised", id).filter(function (x) { return x.id !== id; }).map(function (x) { return { id: x.id, declared_minutes: x.duration_minutes }; }),
      riba: [3, 4, 5].map(function (s) { return { stage: s, findings: impacts.filter(function (r) { return r.riba_stage === s; }).length }; }) };
  });
  const linked = rows.reduce(function (n, r) { return n + r.riba.reduce(function (m, s) { return m + s.findings; }, 0); }, 0);
  return { ok: true, body: { schema: "pmi-activity-register/1", project_id: projectId, assessment_id: record.assessment_id, classification: "HYPOTHETICAL",
    activities: rows, riba_findings: (view.result.riba_impacts || []).length, riba_findings_linked: linked, schedule_effect: "NONE_APPLIED" } };
}
module.exports = { activityRegister };
