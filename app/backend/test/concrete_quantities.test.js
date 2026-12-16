"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { concreteQuantities } = require("../src/concrete_quantities.js");
const val = (name, v) => ({ material: name ? { entity: "IfcMaterial", Name: name } : null, authored_quantities: v === null ? {} : { Q: { NetVolume: v } }, geometry: { mesh_volume_m3: v } });
const run = (rows) => concreteQuantities({ result: { rows: rows.map((r, i) => ({ global_id: "G" + i, ifc_class: r[0], category: "x", original_values: r[1], revised_values: r[2] })) } });

test("added and removed concrete elements count on their own side only", () => {
  const q = run([["IfcBeam", val("C30/37", 1.5), val("C30/37", 1)], ["IfcSlab", null, val("C30/37", 4)], ["IfcSlab", val("C30/37", 2), null]]);
  assert.deepEqual(q.totals, { baseline_m3: 3.5, revised_m3: 5, baseline_count: 2, revised_count: 2, delta_m3: 1.5 });
  assert.equal(q.status, "AVAILABLE");
});
test("other materials are left out; missing data is unresolved, never zero", () => {
  const q = run([["IfcBeam", val("S355", 1), val("S355", 1)], ["IfcSlab", val("C30/37", 2), val("C30/37", null)], ["IfcColumn", val("C25/30", 1), val("C25/30", 1)]]);
  assert.equal(q.status, "PARTIAL");
  assert.equal(q.elements.length, 1);
  assert.deepEqual(q.unresolved.map((u) => u.global_id), ["G1"]);
  const none = run([["IfcSlab", val(null, null), val(null, null)]]);
  assert.equal(none.status, "UNAVAILABLE");
  assert.equal(none.totals.baseline_m3, null);
});
