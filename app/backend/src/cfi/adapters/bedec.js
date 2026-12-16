"use strict";
// BEDEC/ITeC resource adapter (local in-memory research processing only).
// Reads the local consolidated reference library tables 02 (items), 03 (resource lines) and, only on explicit opt-in "cost_read", 04 (costs).
// Catalogue text (titles, resource names) is NOT returned. Only codes, classes, units and per-unit effort. Nothing is persisted or shared.
// Double-counting guard: only lines marked "counts_in_item_total" count; percentage (auxiliary) lines are never effort.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const csv = require("../csv"), units = require("../units"), policy = require("../policy");
const CLASS = { labour: "labour", machinery: "machinery", material: "material", auxiliary: "auxiliary" };
function build(items, lines, costs, source) {
  const by = {};
  items.forEach(function (it) { const u = units.normalise(it.unit); by[it.item_code] = { source: source, code: it.item_code, element_family: it.element_family, role: it.role, unit: u.unit, unit_status: u.status, unit_raw: it.unit,
    labour_h_per_unit: {}, machinery_h_per_unit: {}, materials: [], excluded_lines: { traceability_only: 0, percent: 0, unclassified: 0 }, evidence_grade: it.evidence_grade, value_kind: "reference",
    effort_semantics: "labour/machinery effort per item unit; not elapsed duration; not observed productivity", licence_status: it.licence_status, permission_source: source, grade_codes: {} }; });
  lines.forEach(function (l) {
    const it = by[l.item_code]; if (!it) return;
    if (l.cost_roll_up_role !== "counts_in_item_total") { it.excluded_lines.traceability_only++; return; }
    if (l.is_percent_line === "yes") { it.excluded_lines.percent++; return; }
    const cls = CLASS[String(l.resource_class).split(" ")[0]];
    const q = Number(l.qty_per_item_unit_effective);
    if (!cls || !Number.isFinite(q)) { it.excluded_lines.unclassified++; return; }
    if (cls === "labour" && l.unit === "h") it.labour_h_per_unit[l.resource_code] = (it.labour_h_per_unit[l.resource_code] || 0) + q;
    else if (cls === "machinery" && l.unit === "h") it.machinery_h_per_unit[l.resource_code] = (it.machinery_h_per_unit[l.resource_code] || 0) + q;
    else it.materials.push({ resource_code: l.resource_code, unit: l.unit, qty_per_item_unit: q, class: cls });
  });
  if (costs) costs.forEach(function (c) { const it = by[c.item_code]; if (it) { const p = Number(c.direct_cost_exact_eur); it.unit_price_eur = Number.isFinite(p) ? p : null; it.price_state = c.price_state; } });
  return Object.keys(by).map(function (k) { return by[k]; });
}
function read(dir, name) { const f = path.join(dir, name); const b = fs.readFileSync(f); return { rows: csv.parse(b.toString("utf8")), sha256: crypto.createHash("sha256").update(b).digest("hex") }; }
function load(opts) {
  const dir = (opts && opts.dir) || process.env.PMI_CFI_BEDEC_LIBRARY;
  if (!dir || !fs.existsSync(dir)) return { source: "BEDEC2026_05", references: [], unavailable: true, reason_code: "BEDEC_LIBRARY_NOT_CONFIGURED" };
  policy.require("BEDEC2026_05", "read_local", opts);
  const a = read(dir, "02_Catalogue_Items.csv"), b = read(dir, "03_Resource_Productivity_Reference.csv");
  let c = null, cs = null;
  if (policy.decide("BEDEC2026_05", "cost_read", opts).allowed) { const x = read(dir, "04_Cost_Reference.csv"); c = x.rows; cs = x.sha256; }
  return { source: "BEDEC2026_05", references: build(a.rows, b.rows, c, "BEDEC2026_05"), meta: { item_sha256: a.sha256, line_sha256: b.sha256, cost_sha256: cs, cost_read: !!c }, catalogue_text_exposed: false };
}
module.exports = { load: load, build: build };
