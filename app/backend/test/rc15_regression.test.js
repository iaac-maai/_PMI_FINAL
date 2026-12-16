"use strict";
// RC15 regression for verification\RC14_INCREMENTAL.md, finding 2 (concrete material without the optional category) and the discrepancy gate.
const test = require("node:test"), assert = require("node:assert/strict");
const { gradeOf, isConcreteMaterial, side } = require("../src/concrete_quantities.js");
const { classify } = require("../src/ifc_readiness.js");
const RATES = [{ category: "slab", grade: "C30/37" }, { category: "column", grade: "C30/37" }];
const el = function (material, extra) { return Object.assign({ global_id: "G1", ifc_class: "IfcSlab", name: "S", storey: "L1", net_volumes: [6], materials: [material] }, extra || {}); };
const RES = { source: "AUTHORED", volume_m3: 6, method: "x", validation: "v", geometry_check: "AGREES" };

test("finding 2: 'Concrete C30/37' is concrete with or without the optional category, with the same grade and the same outcome", function () {
  for (const category of [null, "", undefined, "concrete", "Concrete"]) {
    const m = { name: "Concrete C30/37", category };
    assert.equal(isConcreteMaterial(m.name, m.category), true, String(category));
    assert.equal(gradeOf(m.name, m.category), "C30/37", String(category));
    assert.equal(classify(el(m), RATES, RES), "READY", "category " + String(category));
  }
  assert.equal(classify(el({ name: "C30/37", category: null }), RATES, RES), "READY");
  assert.equal(classify(el({ name: "Beton C30/37", category: null }), RATES, RES), "READY");
});
test("finding 2: a concrete material without exactly one class is reported, never left out", function () {
  for (const name of ["Concrete C30/37XYZ", "Concrete C30/37 and C35/45", "Concrete C31/37", "Concrete", "Concrete C30/370"]) {
    assert.equal(gradeOf(name, null), null, name);
    assert.equal(classify(el({ name, category: null }), RATES, RES), "NO_GRADE", name);
  }
  assert.equal(gradeOf("Concrete C30/37-A", null), "C30/37");
});
test("finding 2: materials that are not concrete stay out, and mixed lists are not concrete", function () {
  assert.equal(classify(el({ name: "Steel S355", category: "steel" }), RATES, RES), "NOT_CONCRETE");
  assert.equal(classify(el({ name: "Brick", category: null }), RATES, RES), "NOT_CONCRETE");
  assert.equal(classify(el({ name: "Prestressing steel", category: null }), RATES, RES), "NOT_CONCRETE");
  const e = el({ name: "Concrete C30/37", category: null }); e.materials.push({ name: "Steel S355", category: "steel" });
  assert.equal(classify(e, RATES, RES), "NOT_CONCRETE");
  const v = side({ material: { constituent_materials: [{ name: "Concrete C30/37", category: null }] }, authored_quantities: {} }, RES);
  assert.equal(v.concrete, true); assert.equal(v.grade, "C30/37");
});
test("discrepancy gate: an authored volume that differs from the geometry is known but not schedulable", function () {
  assert.equal(classify(el({ name: "Concrete C30/37", category: "concrete" }), RATES, Object.assign({}, RES, { geometry_check: "DIFFERS" })), "VOLUME_DISCREPANCY");
  assert.equal(classify(el({ name: "Concrete C30/37", category: "concrete" }), RATES, Object.assign({}, RES, { geometry_check: "NOT_CHECKED" })), "READY");
});
