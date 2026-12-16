"use strict";
// Read-only access to the existing project store and activity register. Opens files for reading only; writes nothing.
const fs = require("node:fs"), path = require("node:path");
const rd = function (f) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return null; } };
function loadProject(storeDir, projectId, assessmentId) {
  const base = path.join(storeDir, projectId), d = path.join(base, "scheduling", assessmentId, "concrete");
  const register = rd(path.join(d, "revised_concrete_activity_register.json")), programme = rd(path.join(d, "revised_programme.json"));
  if (!Array.isArray(register)) return { available: false, reason_code: "REGISTER_NOT_FOUND" };
  const cls = {};
  const qd = path.join(base, "quantities");
  if (fs.existsSync(qd)) fs.readdirSync(qd).filter(function (f) { return f.endsWith(".json"); }).forEach(function (f) { const q = rd(path.join(qd, f)); if (q && q.elements) Object.keys(q.elements).forEach(function (g) { if (!cls[g]) cls[g] = q.elements[g].ifc_class; }); });
  const acts = register.map(function (r) {
    const counts = {}; (r.global_ids || []).forEach(function (g) { const c = cls[g]; if (c) counts[c] = (counts[c] || 0) + 1; });
    const top = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : 1); })[0] || null;
    return Object.assign({}, r, { ifc_class: top, ifc_class_counts: counts });
  });
  return { available: true, activities: acts, programme: programme };
}
function structure(programme, ids) {
  if (!programme || !Array.isArray(programme.activities)) return { available: false };
  const preds = {}; ids.forEach(function (i) { preds[i] = []; });
  (programme.edges || []).forEach(function (e) { if (preds[e.successor_id]) preds[e.successor_id].push(e.predecessor_id); });
  const level = {}; function lv(i, seen) { if (level[i] !== undefined) return level[i]; if (seen[i]) throw new Error("CYCLE"); seen[i] = 1; let m = 0; (preds[i] || []).forEach(function (p) { m = Math.max(m, 1 + lv(p, seen)); }); level[i] = m; return m; }
  ids.forEach(function (i) { lv(i, {}); });
  return { available: true, predecessors: preds, level: level };
}
module.exports = { loadProject: loadProject, structure: structure };
