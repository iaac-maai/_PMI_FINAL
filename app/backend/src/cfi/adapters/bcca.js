"use strict";
// BCCA reference adapter. Reads the local derived reference-mapping table at call time (read-only, in memory). Nothing is copied, cached on disk or sent anywhere.
// Values are reference data: they are never labelled observed. Source hash and price date travel with every record.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const csv = require("../csv"), units = require("../units"), policy = require("../policy");
const ATTRIBUTION = "Informacion obtenida del Portal de la Junta de Andalucia";
const COST_LABEL = "BCCA reference-based academic cost estimate; not a contractor quotation or actual project cost";
function pairs(cell) {
  const out = {}; if (!cell) return out;
  String(cell).split("; ").forEach(function (p) { const i = p.lastIndexOf("="); if (i < 1) return; const v = Number(p.slice(i + 1)); if (Number.isFinite(v)) out[p.slice(0, i).trim()] = v; });
  return out;
}
function isoDate(ddmmyy) { const s = String(ddmmyy || "").padStart(6, "0"); if (!/^\d{6}$/.test(s)) return null; const yy = Number(s.slice(4)); return (yy < 70 ? 2000 + yy : 1900 + yy) + "-" + s.slice(2, 4) + "-" + s.slice(0, 2); }
function bool(v) { return String(v).toLowerCase() === "true"; }
function fromRows(rows, meta) {
  const refs = rows.map(function (r) {
    const labour = pairs(r.labour_h_per_unit_by_trade), rates = pairs(r.labour_rates_eur_h), equipRaw = pairs(r.equipment_per_unit), equipment = {};
    Object.keys(equipRaw).forEach(function (k) { const m = /^(.*?)\s*\[(\w+)\]$/.exec(k); if (m && m[2] === "h") equipment[m[1]] = equipRaw[k]; });
    const sum = Object.keys(labour).reduce(function (a, k) { return a + labour[k]; }, 0), declared = Number(r.labour_h_per_unit_total), u = units.normalise(r.bcca_unit);
    const price = Number(r.direct_unit_cost_eur);
    return { source: "BCCA2023", reference_id: r.activity_id + "/" + r.role + "/" + r.bcca_code, activity_key: r.activity_id, role: r.role, code: r.bcca_code, unit: u.unit, unit_status: u.status, unit_raw: r.bcca_unit,
      labour_h_per_unit: labour, labour_rates_eur_h: rates, equipment_h_per_unit: equipment,
      labour_total_check: Number.isFinite(declared) ? (Math.abs(sum - declared) <= 0.0005 + 1e-6 * Math.abs(declared) ? "CONSISTENT" : "INCONSISTENT") : "NOT_DECLARED",
      unit_price_eur: Number.isFinite(price) ? price : null, price_date: isoDate(r.price_date_ddmmyy),
      includes: { formwork: bool(r.includes_formwork), stripping: bool(r.includes_stripping), reinforcement: bool(r.includes_reinforcement), vibration: bool(r.includes_vibration), curing: bool(r.includes_curing), concrete: bool(r.includes_concrete), props: bool(r.includes_props) },
      evidence_status: r.evidence_status, value_kind: "reference", effort_semantics: "labour/equipment effort per item unit; not elapsed duration; not observed productivity",
      source_file: r.source_file, source_sha256: r.source_sha256, attribution: ATTRIBUTION, permission_source: "BCCA2023" };
  });
  return { source: "BCCA2023", references: refs, meta: meta || {}, attribution: ATTRIBUTION, cost_label: COST_LABEL };
}
function loadFile(file, opts) {
  policy.require("BCCA2023", "read_local", opts);
  const buf = fs.readFileSync(file);
  return fromRows(csv.parse(buf.toString("utf8")), { file_sha256: crypto.createHash("sha256").update(buf).digest("hex"), rows: null });
}
function load(opts) {
  const file = (opts && opts.file) || process.env.PMI_CFI_BCCA_MAPPING;
  if (!file || !fs.existsSync(file)) return { source: "BCCA2023", references: [], unavailable: true, reason_code: "BCCA_MAPPING_NOT_CONFIGURED" };
  const r = loadFile(file, opts); r.meta.rows = r.references.length; return r;
}
module.exports = { load: load, loadFile: loadFile, fromRows: fromRows, pairs: pairs, ATTRIBUTION: ATTRIBUTION, COST_LABEL: COST_LABEL };
