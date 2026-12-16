"use strict";
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const s = require("../src/synthetic_demo.js");
const rows = [{ activity_id: "A1", storey: "L01", element_category: "slab", concrete_volume_m3: 40, planned_working_days: 1 }, { activity_id: "A2", storey: "L02", element_category: "column", concrete_volume_m3: 5, planned_working_days: 1 },
  { activity_id: "A3", storey: "L02", element_category: "dome", concrete_volume_m3: 5, planned_working_days: 1 }];
test("synthetic model is hash-pinned, labelled and builds illustrative values", () => {
  const b = s.build(rows);
  assert.strictEqual(b.available, true); assert.match(b.label, /NOT VALIDATED ON REAL CONSTRUCTION DATA/);
  assert.strictEqual(b.provenance.real_construction_measurements, 0); assert.strictEqual(b.activities.length, 2);
  assert.ok(b.activities.every((a) => a.illustrative_days > 0)); assert.ok(b.unavailable.includes("actual MALAGA durations"));
  assert.ok(Object.values(b.isolation).filter((v) => typeof v === "boolean").every((v) => v === false));
  assert.ok(b.grid["4|pump|1"].total_activity_days > b.grid["12|pump|1"].total_activity_days);
  assert.ok(b.grid["8|crane_skip|1"].total_activity_days > b.grid["8|pump|1"].total_activity_days);
});
test("undefined scenario fields fall back to defaults", () => { assert.strictEqual(s.build(rows, { crew: undefined, method: undefined }).available, true); });
test("no programme gives no synthetic values", () => { assert.strictEqual(s.build(null).available, false); });
test("no scheduling, cost, findings or recovery module loads the synthetic demonstration", () => {
  const dir = path.join(__dirname, "..", "src");
  fs.readdirSync(dir).filter((f) => f.endsWith(".js") && f !== "predictive_workspace.js" && f !== "synthetic_demo.js").forEach((f) => {
    assert.ok(!/synthetic_demo/.test(fs.readFileSync(path.join(dir, f), "utf8")), f);
  });
});
test("scenario inputs recalculate and out-of-range scenarios are refused", () => {
  const a = s.build(rows, { crew: 8, vibrators: 2, method: "pump", volume: 1 }), b = s.build(rows, { crew: 4, vibrators: 2, method: "pump", volume: 1 }), c = s.build(rows, { crew: 8, vibrators: 2, method: "crane_skip", volume: 1 });
  assert.ok(b.totals.illustrative_activity_days > a.totals.illustrative_activity_days); assert.ok(c.totals.illustrative_activity_days > a.totals.illustrative_activity_days);
  assert.strictEqual(a.activities[0].default_scenario_days, a.activities[0].illustrative_days);
  assert.strictEqual(s.build(rows, { crew: 99 }).reason_code, "SCENARIO_OUT_OF_RANGE"); assert.strictEqual(s.build(rows, { method: "drone" }).available, false);
  assert.strictEqual(s.build(rows, { volume: 100 }).available, false);
});
