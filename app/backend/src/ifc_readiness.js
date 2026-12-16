"use strict";
// Checks one stored IFC file against what the concrete programme needs, before a comparison or a programme is made. Read-only: nothing is corrected, estimated or stored.
// The file is opened only after a person authorized it for this project (file_authorization.js). The programme run repeats its own checks; this view decides nothing.
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const store = require("./ifc_store.js");
const fileAuthorization = require("./file_authorization.js");
const { CATEGORY } = require("./concrete_generation.js");
const { GRADE, gradeOf, isConcreteMaterial } = require("./concrete_quantities.js");
const resolution = require("./quantity_resolution.js");
const SCHEMAS = ["IFC2X3", "IFC4"], MAX_BYTES = 12 * 1024 * 1024;
const cache = new Map();
const json = function (p) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; } };

function read(file) {
  return new Promise(function (resolve) {
    execFile(process.env.PMI_COMPARE_PYTHON || "python", ["-I", "-B", path.join(__dirname, "ifc_readiness.py"), file],
      { timeout: 120000, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: { PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", SYSTEMROOT: process.env.SYSTEMROOT || "" } },
      function (err, out) { if (err) return resolve(null); try { resolve(JSON.parse(out)); } catch (e) { resolve(null); } });
  });
}

// RC14 (W05): the volume of one element. With a quantity resolution of the file: its resolved volume (authored, else measured from the geometry).
// Without one: the authored NetVolume as before. Returns { v, source, method, code } where code says why there is no volume.
function volumeOf(e, res) {
  if (res === undefined) {
    const v = e.net_volumes;
    if (!v.length) return { v: null, code: "NO_VOLUME" };
    if (v.length > 1) return { v: null, code: "CONFLICTING_VOLUME" };
    if (!(v[0] > 0)) return { v: null, code: "INVALID_VOLUME" };
    return { v: v[0], source: "AUTHORED", method: "authored IFC NetVolume" };
  }
  if (res && res.source && res.volume_m3 > 0) return { v: res.source === "AUTHORED" ? res.volume_m3 : Math.round(res.volume_m3 * 1e9) / 1e9, source: res.source, method: res.method, validation: res.validation };
  return { v: null, code: "NO_VOLUME", reason: res ? res.reason : null };
}
// Every element gets exactly one outcome. "ready" means: concrete, with one storey, one volume, one grade and a declared rate for its kind.
function classify(e, rates, res) {
  if (!e.materials.length) return CATEGORY[e.ifc_class] ? "NO_MATERIAL" : "NOT_CONCRETE";
  if (!e.materials.every(function (m) { return isConcreteMaterial(m.name, m.category); })) return "NOT_CONCRETE";
  if (!CATEGORY[e.ifc_class]) return "KIND_NOT_SUPPORTED";
  // RC14 (W03): the rate is looked up by the strength class read from the material name ("Concrete C30/37" gives C30/37), not by the whole name.
  const q = volumeOf(e, res), grades = Array.from(new Set(e.materials.map(function (m) { return gradeOf(m.name, m.category); })));
  if (q.v === null) return q.code;
  if (res && res.geometry_check === "DIFFERS") return "VOLUME_DISCREPANCY"; // RC15: authored and measured volume disagree by more than 1 %: counted as known, never scheduled
  if (!e.storey) return "NO_STOREY";
  if (grades.length !== 1 || !grades[0]) return "NO_GRADE";
  return rates.some(function (r) { return r.category === CATEGORY[e.ifc_class] && r.grade === grades[0]; }) ? "READY" : "NO_RATE";
}
function summarize(raw, rates, resolved) {
  const group = {}, classes = {}, total = { elements: raw.elements.length, concrete: 0, ready: 0, concrete_m3: 0, known: 0, known_m3: 0, authored: 0, authored_m3: 0, geometry: 0, geometry_m3: 0 };
  const entry = function (e) { return resolved ? resolved.elements[e.global_id] || null : undefined; };
  raw.elements.forEach(function (e) {
    const res = entry(e), q = volumeOf(e, res), k = classify(e, rates, res), c = classes[e.ifc_class] || (classes[e.ifc_class] = { ifc_class: e.ifc_class, elements: 0, ready: 0, concrete_m3: 0 });
    c.elements++;
    if (k !== "NOT_CONCRETE") total.concrete++;
    // Known volume: every concrete element with a volume (authored, or measured from the geometry), whether or not it can be scheduled.
    const known = k !== "NOT_CONCRETE" && q.v !== null;
    if (known) { total.known++; total.known_m3 += q.v; c.known_m3 = (c.known_m3 || 0) + q.v; const t = q.source === "GEOMETRY" ? "geometry" : "authored"; total[t]++; total[t + "_m3"] += q.v; }
    if (k === "READY") { c.ready++; total.ready++; c.concrete_m3 += q.v; total.concrete_m3 += q.v; }
    else if (k !== "NOT_CONCRETE") { const g = group[k] || (group[k] = { code: k, count: 0, examples: [], kinds: [] }); g.count++; if (g.examples.length < 5) g.examples.push({ global_id: e.global_id, name: e.name, materials: e.materials.map(function (m) { return m.name; }), grade: (function () { const x = Array.from(new Set(e.materials.map(function (m) { return gradeOf(m.name, m.category); }))); return x.length === 1 ? x[0] : null; })(), volume_m3: known ? q.v : null, source: known ? q.source : null, reason: q.reason ? q.reason.text || null : null, authored_status: q.reason ? q.reason.authored : null, geometry_status: q.reason ? q.reason.geometry : null }); if (!g.kinds.includes(e.ifc_class)) g.kinds.push(e.ifc_class); }
  });
  const issues = Object.values(group), heights = raw.storeys.map(function (s) { return s.elevation; }), names = raw.storeys.map(function (s) { return s.name; });
  if (raw.duplicate_global_ids.length) issues.push({ code: "DUPLICATE_GLOBAL_ID", count: raw.duplicate_global_ids.length, examples: raw.duplicate_global_ids.slice(0, 5).map(function (g) { return { global_id: g, name: null, materials: [] }; }), kinds: [] });
  if (!raw.storeys.length || names.some(function (n) { return !n; }) || heights.some(function (h) { return !Number.isFinite(h); }) || new Set(heights).size !== heights.length || new Set(names).size !== names.length) issues.push({ code: "STOREYS_UNUSABLE", count: raw.storeys.length, examples: [], kinds: [] });
  const round = function (v) { return Math.round(v * 1e6) / 1e6; };
  total.concrete_m3 = round(total.concrete_m3); total.known_m3 = round(total.known_m3); total.authored_m3 = round(total.authored_m3); total.geometry_m3 = round(total.geometry_m3); total.schedulable_m3 = total.concrete_m3; total.not_ready = total.concrete - total.ready;
  return { totals: total, resolution: resolved ? "RESOLVED" : "NOT_RUN", storeys: raw.storeys.length, classes: Object.values(classes).map(function (c) { c.concrete_m3 = round(c.concrete_m3); c.known_m3 = round(c.known_m3 || 0); return c; }).sort(function (a, b) { return b.elements - a.elements; }), issues: issues };
}

async function readiness(storeDir, projectId, revisionId) {
  const l = store.listRevisions(storeDir, projectId);
  if (!l.ok) return l;
  const r = l.history.revisions.find(function (x) { return x.revision_id === revisionId; });
  if (!r) return { ok: false, status: 404, reason_code: "REVISION_NOT_FOUND" };
  const out = { schema: "pmi-ifc-readiness/1", project_id: projectId, revision_id: revisionId, role: r.role, original_filename: r.original_filename, file_sha256: r.file_sha256, size_bytes: r.size_bytes, ifc_schema: r.ifc_schema, authorization: fileAuthorization.view(storeDir, projectId, r) };
  const body = function (status, extra) { return { ok: true, body: Object.assign(out, { status: status }, extra) }; };
  if (!SCHEMAS.includes(r.ifc_schema)) return body("NOT_SUPPORTED", { reason_code: "SCHEMA_UNSUPPORTED" });
  if (r.size_bytes > MAX_BYTES) return body("NOT_SUPPORTED", { reason_code: "FILE_TOO_LARGE_TO_PROCESS" });
  if (!out.authorization.scopes.includes("geometry")) return body("WAITING_FOR_AUTHORIZATION");
  const rates = json(path.join(process.env.PMI_GENERATION_INPUTS_DIR || "", "rates.json"));
  if (!rates || !Array.isArray(rates.records)) return { ok: false, status: 503, reason_code: "RATES_UNAVAILABLE" };
  // RC14 (W05): volumes are resolved first when the file is authorized for quantities (authored, else measured from the geometry).
  const resolved = out.authorization.scopes.includes("quantities") ? await resolution.ensure(storeDir, projectId, r.file_sha256) : null;
  const key = r.file_sha256 + (resolved ? "|" + resolution.version() : "|authored");
  if (!cache.has(key)) {
    const raw = await read(path.join(storeDir, projectId, "objects", r.file_sha256 + ".ifc"));
    if (!raw || raw.sha256 !== r.file_sha256) return body("UNREADABLE", { reason_code: "IFC_NOT_READABLE" });
    if (cache.size > 30) cache.clear();
    cache.set(key, summarize(raw, rates.records, resolved || undefined));
  }
  const all = cache.get(key);
  if (out.authorization.scopes.includes("quantities")) return body("CHECKED", { result: all });
  return body("CHECKED", { result: { totals: { elements: all.totals.elements }, storeys: all.storeys, classes: [], issues: [] } }); // quantities were not allowed for this file
}
module.exports = { readiness, summarize, classify };
