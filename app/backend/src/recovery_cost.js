"use strict";
// Comparable concrete cost of the baseline, the revised programme and every recovery option, computed by the pinned estimate_operation.
// Rates: the component rates behind the declared price per m3 (Ahmed's register, hypothetical, fixed hash). One boundary for all programmes:
// material, booked crew time and booked pump time. A crew change can lower or raise the cost; nothing is assumed in advance.
// Any failed check leaves the cost not assessed.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const adapter = require("./scheduling_adapter.js");
const COMPONENTS = "81c17216423e0193323201458ea4f75599b7d96f68b5ceaaaf315f3b13303001", LABEL = "HYPOTHETICAL crew change, durations recalculated: ";
const EXCLUDED = ["mobilization and demobilization", "restart and construction joints", "availability of the larger crew", "supervision and overheads", "overtime", "formwork, reinforcement, curing and carbon"];
const sha = function (p) { try { return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"); } catch (e) { return null; } };
const json = function (p) { return JSON.parse(fs.readFileSync(p, "utf8")); };
const none = function (code) { return { status: "NOT_ASSESSED", reason_code: code, programmes: {} }; };

// Volumes, durations and crews of every programme. Crew changes come from the declared inputs and must carry the label of the stored option.
function inputs(loaded, assumptions) {
  const register = function (s) { return json(path.join(loaded.dir, s + "_concrete_activity_register.json")); };
  const row = function (a, crew, minutes) { return { id: a.activity_id, category: a.element_category, volume_m3: a.concrete_volume_m3, duration_minutes: minutes, crew: crew }; };
  const plain = function (r) { return r.map(function (a) { return row(a, a.declared_crew_HYPOTHETICAL, a.duration_minutes); }); };
  const revised = register("revised"), out = { baseline: plain(register("baseline")), revised: plain(revised) };
  for (const a of loaded.response.recovery.alternatives) {
    const d = (assumptions.recovery_declarations || []).find(function (x) { return x.strategy_id === a.strategy_id; });
    if (a.status !== "COMPUTED" || !d) continue;
    if (a.label !== LABEL + d.label || !(a.modifications_applied || []).every(function (m) { return m.op === "set_activity_duration"; })) throw new Error("CREW_CHANGE_NOT_MATCHED");
    const minutes = new Map(a.modifications_applied.map(function (m) { return [m.activity_id, m.duration_minutes]; }));
    out["option:" + a.strategy_id] = revised.map(function (r) {
      const crew = structuredClone(r.declared_crew_HYPOTHETICAL);
      d.crew_changes.forEach(function (c) { if (c.category === r.element_category) crew[c.kind][c.trade] = c.new_count; });
      return row(r, crew, minutes.has(r.activity_id) ? minutes.get(r.activity_id) : r.duration_minutes);
    });
  }
  return out;
}
function work(python, orchestration, engines, body) {
  return new Promise(function (resolve) {
    let out = "", child, done = false;
    const end = function (v) { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(function () { if (child) child.kill(); end(none("COST_STEP_TIMEOUT")); }, 60000);
    try { child = spawn(python, ["-I", "-B", path.join(__dirname, "recovery_cost_worker.py"), orchestration], { windowsHide: true, env: { PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", SYSTEMROOT: process.env.SYSTEMROOT || "", PMI_ENGINES_DIR: engines } }); } catch (e) { return end(none("PYTHON_NOT_STARTED")); }
    child.stdout.on("data", function (d) { out += d; });
    child.stderr.on("data", function () { /* not returned */ });
    child.stdin.on("error", function () { /* the close event reports it */ });
    child.on("error", function () { end(none("PYTHON_NOT_STARTED")); });
    child.on("close", function () { try { const r = JSON.parse(out); end(r.ok ? r : none(r.reason_code)); } catch (e) { end(none("COST_STEP_FAILED")); } });
    child.stdin.end(JSON.stringify(body));
  });
}

const cache = new Map();
async function compute(loaded, view) {
  const dir = process.env.PMI_GENERATION_INPUTS_DIR || "", csv = path.join(dir, "HYPOTHETICAL_ASSUMPTION_REGISTER.csv"), declared = path.join(dir, "assumptions.json");
  const python = process.env.PMI_SCHEDULING_PYTHON || "", orchestration = process.env.PMI_ORCHESTRATION_DIR || "", engines = process.env.PMI_ENGINES_DIR || "";
  if (!adapter.ENABLED || !dir || !fs.existsSync(python) || !orchestration || !engines) return none("COST_ENGINE_NOT_CONFIGURED");
  if (sha(csv) !== COMPONENTS) return none("COST_RATES_IDENTITY_MISMATCH");
  const key = [loaded.projectId, loaded.assessmentId, loaded.response_sha256, sha(declared)].join("|");
  if (cache.has(key)) return cache.get(key);
  let programmes;
  try { programmes = inputs(loaded, json(declared)); } catch (e) { return none(e.message === "CREW_CHANGE_NOT_MATCHED" ? e.message : "COST_INPUTS_INCOMPLETE"); }
  const r = await work(python, orchestration, engines, { components: csv, programmes: programmes });
  if (!r.ok) return r;
  // The cost for the needed time must be the cost the scheduling result already carries.
  const cost = view.result.cost, same = function (a, b) { return typeof b === "number" && Math.abs(a - b) < 0.011; };
  if (!same(r.programmes.baseline.direct_eur, cost.baseline_total_eur) || !same(r.programmes.revised.direct_eur, cost.revised_total_eur)) return none("COST_DOES_NOT_RECONCILE");
  const out = { status: "COMPUTED", reason_code: null, method: "Material + booked crew time + booked pump time. Booked time is the scheduled duration times the declared crew. The same for every programme.",
    engine: "estimate_operation (pinned, unmodified)", rates_eur_per_hour: r.rates_eur_per_hour, material_eur_per_m3: r.material_eur_per_m3, rates_source: "Component rates behind the declared price per m3, Ahmed Belahcen, 14 December 2026. HYPOTHETICAL, NOT APPROVED.",
    rates_sha256: COMPONENTS, excluded: EXCLUDED, programmes: r.programmes };
  if (cache.size > 20) cache.clear();
  cache.set(key, out);
  return out;
}
module.exports = { compute, inputs };
