"use strict";
// Concrete volumes for one saved comparison, read from its stored rows. No geometry runs here and nothing is estimated.
// Volume = authored IFC NetVolume (m3). The closed-mesh volume computed by the comparison worker is returned beside it as a check.
// RC14 (W05): when the quantity resolution of the file exists (quantity_resolution.js), each element takes the resolved volume instead:
// the valid authored NetVolume, else the volume of a supported extrusion checked against the geometry kernel. Its source and method go with it.
// An element counts as concrete only when every material named in the IFC is a concrete grade (Cxx/yy) or has category "concrete".
// Elements without a usable material or volume are listed as unresolved, never counted as zero.
const GRADE = /^\s*C\d{2,3}\/\d{2,3}\b/i;
// RC14 (W03): the concrete strength class of one IFC material, as the rate table names it ("C30/37").
// A name that is the class itself, or a concrete material whose name holds exactly one class ("Concrete C30/37"), gives that class.
// Anything else gives null: no class is guessed. The material name itself is kept as the provenance.
const CLASS = /(?:^|[^A-Za-z0-9])(C\d{1,3}\/\d{2,3})(?![A-Za-z0-9\/])/gi;
// Strength classes of normal-weight concrete in EN 206. A token outside this list is not read as a class.
const EN206 = ["C8/10", "C12/15", "C16/20", "C20/25", "C25/30", "C30/37", "C35/45", "C40/50", "C45/55", "C50/60", "C55/67", "C60/75", "C70/85", "C80/95", "C90/105", "C100/115"];
function gradeOf(name, category) {
  const n = String(name || "");
  const found = Array.from(new Set(Array.from(n.matchAll(CLASS)).map(function (m) { return m[1].toUpperCase(); })));
  if (found.some(function (g) { return !EN206.includes(g); })) return null;
  if (found.length !== 1) return null;
  if (isConcreteMaterial(n, category)) return found[0];
  return null;
}
// RC15: the one rule for "this material is concrete", used by the quantities, the readiness and the generation gate. Concrete is: a name that starts with a strength class,
// the category "concrete", or a name that says concrete ("Concrete C30/37" with no category). A concrete material without exactly one class is still concrete: it is reported as NO_GRADE, never left out.
const CONCRETE_WORD = /(?:^|[^A-Za-z])(concrete|beton|hormig[o\u00f3]n)(?![A-Za-z])/i;
function isConcreteMaterial(name, category) {
  return GRADE.test(name || "") || /^\s*concrete\s*$/i.test(category || "") || CONCRETE_WORD.test(name || "");
}
const round = function (v) { return Math.round(v * 1e9) / 1e9; };
const resolution = require("./quantity_resolution.js");
const SOURCE_TEXT = { AUTHORED: "authored IFC NetVolume", GEOMETRY: "measured from the IFC geometry" };

function materialsOf(values) {
  const m = values && values.material;
  if (!m || typeof m !== "object") return [];
  if (Array.isArray(m.constituent_materials) && m.constituent_materials.length) return m.constituent_materials;
  const found = [];
  const walk = function (v) {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach(walk);
    if (v.entity === "IfcMaterial" && v.Name) found.push({ name: v.Name, category: v.Category || null });
    Object.values(v).forEach(walk);
  };
  walk(m);
  return found;
}
function netVolume(values) {
  const sets = values && values.authored_quantities;
  const hits = [];
  Object.values(sets || {}).forEach(function (s) { if (s && typeof s === "object" && Number.isFinite(s.NetVolume)) hits.push(s.NetVolume); });
  return hits.length === 1 && hits[0] > 0 ? hits[0] : null;
}
// res: the resolved entry of this element in this file (or undefined when no resolution exists, or null when the element is not in it).
function side(values, res) {
  if (!values) return { present: false };
  const mats = materialsOf(values);
  const names = Array.from(new Set(mats.map(function (m) { return m.name; }).filter(Boolean)));
  const concrete = mats.length > 0 && mats.every(function (m) { return isConcreteMaterial(m.name, m.category); });
  const grades = Array.from(new Set(mats.map(function (m) { return gradeOf(m.name, m.category); })));
  const mesh = values.geometry && Number.isFinite(values.geometry.mesh_volume_m3) ? values.geometry.mesh_volume_m3 : null;
  const out = { present: true, concrete: concrete, materials: names, grade: grades.length === 1 && grades[0] ? grades[0] : null, net_volume_m3: netVolume(values), mesh_volume_m3: mesh };
  if (res === undefined) { out.source = out.net_volume_m3 === null ? null : "AUTHORED"; out.method = out.net_volume_m3 === null ? null : SOURCE_TEXT.AUTHORED; return out; }
  // Resolved: the volume, its source and method come from the resolution of the same file; an element it does not list stays unresolved.
  // An authored volume passes through exactly as read (scaled by the file's volume unit); a measured one is rounded to 1e-9 m3.
  out.net_volume_m3 = res && res.source && Number.isFinite(res.volume_m3) && res.volume_m3 > 0 ? (res.source === "AUTHORED" ? res.volume_m3 : round(res.volume_m3)) : null;
  out.source = out.net_volume_m3 === null ? null : res.source;
  out.method = out.net_volume_m3 === null ? null : res.method;
  out.validation = res ? res.validation || null : null;
  out.container = !!(res && res.container); // RC15: no body of its own, quantities are carried by its parts
  out.geometry_check = res ? res.geometry_check || null : null; // RC15: AGREES, DIFFERS or NOT_CHECKED for an authored volume
  out.unresolved = out.net_volume_m3 === null ? (res && res.reason ? res.reason : { authored: null, geometry: null, text: "the element is not in the quantity resolution" }) : null;
  return out;
}
// The resolved entry of one element on one side, or undefined when that file has no resolution.
function resolvedEntry(resolved, which, gid) {
  const f = resolved && resolved[which];
  if (!f) return undefined;
  return f.elements && f.elements[gid] ? f.elements[gid] : null;
}
function sides(row, resolved) {
  return { b: side(row.original_values, resolvedEntry(resolved, "baseline", row.global_id)), r: side(row.revised_values, resolvedEntry(resolved, "revised", row.global_id)) };
}

function concreteQuantities(record, resolved) {
  if (resolved === undefined) resolved = resolution.forRecord(record);
  const classes = {}, elements = [], unresolved = [];
  const total = { baseline_m3: 0, revised_m3: 0, baseline_count: 0, revised_count: 0 };
  const bySource = { baseline: {}, revised: {} };
  record.result.rows.forEach(function (row) {
    const s = sides(row, resolved), b = s.b, r = s.r;
    const named = (b.present && b.materials.length) || (r.present && r.materials.length);
    if (named && !(b.present && b.concrete) && !(r.present && r.concrete)) return; // named, and not concrete on either side
    const bad = [["baseline", b], ["revised", r]].filter(function (x) { return x[1].present && (!x[1].materials.length || (x[1].concrete && x[1].net_volume_m3 === null)); });
    // RC14 (W03): the closed-mesh volume of the comparison is kept beside an uncounted element as a geometry check. It is shown, never counted or scheduled.
    const why = bad.map(function (x) { return x[1].unresolved; }).filter(Boolean)[0] || null;
    if (bad.length && bad.every(function (x) { return x[1].container; })) return; // RC15: a container (for example a stair made of flights) is not a missing quantity; its parts are counted
    if (bad.length) { unresolved.push({ global_id: row.global_id, ifc_class: row.ifc_class, category: row.category, sides: bad.map(function (x) { return x[0]; }), reason: bad.some(function (x) { return !x[1].materials.length; }) ? "NO_MATERIAL" : resolved && (resolved.baseline || resolved.revised) ? "NO_RESOLVED_VOLUME" : "NO_AUTHORED_VOLUME",
      reason_text: bad.some(function (x) { return !x[1].materials.length; }) ? "no material in the IFC file" : why ? "no valid authored NetVolume (" + String(why.authored || "missing").toLowerCase() + ") and the geometry cannot be measured: " + (why.text || String(why.geometry || "not measured").toLowerCase().replace(/_/g, " ")) : "material or authored NetVolume not usable",
      authored_status: why ? why.authored : null, geometry_status: why ? why.geometry : null,
      grade: (b.present && b.grade) || (r.present && r.grade) || null, baseline_mesh_m3: b.present ? b.mesh_volume_m3 : null, revised_mesh_m3: r.present ? r.mesh_volume_m3 : null }); return; }
    const bv = b.present && b.concrete ? b.net_volume_m3 : null, rv = r.present && r.concrete ? r.net_volume_m3 : null;
    const c = classes[row.ifc_class] || (classes[row.ifc_class] = { ifc_class: row.ifc_class, baseline_m3: 0, revised_m3: 0, baseline_count: 0, revised_count: 0 });
    [[bv, "baseline"], [rv, "revised"]].forEach(function (x) {
      if (x[0] === null) return;
      c[x[1] + "_m3"] += x[0]; c[x[1] + "_count"]++; total[x[1] + "_m3"] += x[0]; total[x[1] + "_count"]++;
      const src = (x[1] === "baseline" ? b : r).source || "AUTHORED", t = bySource[x[1]][src] || (bySource[x[1]][src] = { count: 0, m3: 0 });
      t.count++; t.m3 = round(t.m3 + x[0]);
    });
    elements.push({ global_id: row.global_id, ifc_class: row.ifc_class, category: row.category, baseline_m3: bv, revised_m3: rv,
      baseline_mesh_m3: b.present ? b.mesh_volume_m3 : null, revised_mesh_m3: r.present ? r.mesh_volume_m3 : null,
      baseline_source: bv === null ? null : b.source, revised_source: rv === null ? null : r.source,
      baseline_method: bv === null ? null : b.method, revised_method: rv === null ? null : r.method,
      materials: Array.from(new Set((b.materials || []).concat(r.materials || []))) });
  });
  // Nothing counted while elements are unresolved: the total is unknown, not zero.
  const unknown = !elements.length && unresolved.length > 0;
  const close = function (o) { return Object.assign({}, o, { baseline_m3: round(o.baseline_m3), revised_m3: round(o.revised_m3), delta_m3: round(o.revised_m3 - o.baseline_m3) }); };
  return {
    schema: "pmi-concrete-quantities/1", project_id: record.project_id, assessment_id: record.assessment_id,
    baseline: record.baseline, revised: record.revised, unit: "m3",
    basis: resolved && (resolved.baseline || resolved.revised) ? "per GlobalId: authored IFC NetVolume where valid, otherwise the volume of a supported extruded solid measured from the IFC geometry and checked against the geometry kernel (net, openings deducted)" : "authored IFC NetVolume per GlobalId",
    check_basis: "closed-mesh volume from the stored comparison (approximate)",
    resolution: { baseline: resolved && resolved.baseline ? "RESOLVED" : "NOT_RUN", revised: resolved && resolved.revised ? "RESOLVED" : "NOT_RUN", resolver_sha256: resolved && (resolved.baseline || resolved.revised) ? resolution.version() : null },
    by_source: bySource,
    scope: "concrete volume only; reinforcement and formwork excluded; not an approved take-off", real_project_eligible: false,
    status: unknown ? "UNAVAILABLE" : unresolved.length ? "PARTIAL" : "AVAILABLE",
    totals: unknown ? Object.assign({}, total, { baseline_m3: null, revised_m3: null, delta_m3: null }) : close(total), by_class: Object.values(classes).sort(function (a, b) { return a.ifc_class < b.ifc_class ? -1 : 1; }).map(close),
    elements: elements, unresolved: unresolved,
  };
}
module.exports = { concreteQuantities, side, sides, resolvedEntry, GRADE, gradeOf, isConcreteMaterial, SOURCE_TEXT };
