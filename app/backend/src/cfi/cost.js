"use strict";
// Cost scenarios. Three separate bases are reported side by side and never summed: reference unit price, resource-based cost from declared (or labelled reference) rates, and the register's hypothetical rate.
const units = require("./units"), policy = require("./policy");
function costScenario(effort, reference, opts) {
  const o = opts || {}, out = { kind: "cost_scenario", bases: [], excluded: ["materials (not priced in the resource-based basis)", "reinforcement", "formwork", "overheads, profit, taxes"], note: "Reference-based; not a quotation and not an actual project cost." };
  if (!effort || !effort.ok) { out.status = "UNAVAILABLE"; out.reason_code = effort ? effort.reason : "NO_EFFORT"; return out; }
  const q = effort.quantity;
  // (1) reference unit price
  if (reference && reference.unit_price_eur !== null && reference.unit_price_eur !== undefined) {
    const d = policy.decide(reference.permission_source || reference.source, "cost_read", o.policy);
    if (!d.allowed) out.bases.push({ basis: "reference_unit_price", status: "NOT_PERMITTED", permission: d.status });
    else if (!units.compatible(effort.unit, reference.unit).ok) out.bases.push({ basis: "reference_unit_price", status: "UNIT_INCOMPATIBLE" });
    else out.bases.push({ basis: "reference_unit_price", status: "OK", amount_eur: reference.unit_price_eur * q, unit_price_eur: reference.unit_price_eur, price_date: reference.price_date || null, source: reference.source,
      label: reference.source === "BCCA2023" ? "BCCA reference-based academic cost estimate; not a contractor quotation or actual project cost" : "reference price; isolated; not a quotation", attribution: reference.attribution || null });
  } else out.bases.push({ basis: "reference_unit_price", status: "UNAVAILABLE", reason_code: "NO_REFERENCE_PRICE" });
  // (2) resource-based
  const lab = effort.labour_hours_by_trade, rates = o.labour_rates_eur_h || null, useRef = o.use_reference_rates === true && reference && reference.labour_rates_eur_h;
  const rt = rates || (useRef ? reference.labour_rates_eur_h : null);
  if (!rt) out.bases.push({ basis: "resource_based", status: "UNAVAILABLE", reason_code: "LABOUR_RATES_NOT_DECLARED" });
  else {
    const comp = {}, miss = []; let total = 0;
    Object.keys(lab).forEach(function (t) { if (!(rt[t] >= 0)) miss.push(t); else { comp[t] = lab[t] * rt[t]; total += comp[t]; } });
    const eq = {}, eqMiss = []; Object.keys(effort.machinery_hours_by_item).forEach(function (n) { const r = o.equipment_rates_eur_h && o.equipment_rates_eur_h[n]; if (!(r >= 0)) eqMiss.push(n); else { eq[n] = effort.machinery_hours_by_item[n] * r; total += eq[n]; } });
    out.bases.push({ basis: "resource_based", status: miss.length ? "INCOMPLETE" : "OK", amount_eur: miss.length ? null : total, labour_components_eur: comp, equipment_components_eur: eq, missing_labour_rates: miss, missing_equipment_rates: eqMiss, rates_origin: rates ? "caller-declared" : "reference labour rates (BCCA mapping), labelled reference" });
  }
  // (3) register hypothetical
  if (o.hypothetical_unit_cost_eur !== undefined && o.hypothetical_unit_cost_eur !== null) out.bases.push({ basis: "register_hypothetical_rate", status: "OK", amount_eur: o.hypothetical_unit_cost_eur * q, label: "researcher-declared hypothetical; not BEDEC/BCCA" });
  out.status = out.bases.some(function (b) { return b.status === "OK"; }) ? "OK" : "UNAVAILABLE";
  return out;
}
module.exports = { costScenario: costScenario };
