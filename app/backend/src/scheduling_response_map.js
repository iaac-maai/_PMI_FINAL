"use strict";
// Response mapping for the scheduling bridge (R01.1.1, Claude 11). Source-only. Pure functions: no I/O, no computation.
// Field paths follow Ahmed's delivered response field map (03_RESPONSE_FIELD_MAP.csv) and Gantt map (05_GANTT_FIELD_MAP.md).
// Rules: a missing or null value is reported as NOT_AVAILABLE, never zero. No ranking. No inferred compliance.
// Labels and statuses are passed through verbatim.

const NOT_AVAILABLE = "NOT_AVAILABLE";
const NOT_ASSESSED = "NOT_ASSESSED";
const LABEL_FALLBACK = "Computed draft: not qualified, not approved";

function get(obj, path) {
  let cur = obj;
  for (const key of path) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = cur[key];
  }
  return cur;
}

function valueOrNA(v) {
  return v === undefined || v === null ? NOT_AVAILABLE : v;
}

// Gantt rows (5 fields used for display). Keeps CP-SAT timing separate from unconstrained CPM criticality.
function mapGanttRows(rows) {
  if (!Array.isArray(rows)) return { status: NOT_AVAILABLE, rows: [] };
  return {
    status: "AVAILABLE",
    rows: rows.map(function (r) {
      return {
        id: valueOrNA(r && r.id),
        kind: valueOrNA(r && r.kind),
        start: valueOrNA(r && r.start),
        finish: valueOrNA(r && r.finish),
        segments: Array.isArray(r && r.segments) ? r.segments : NOT_AVAILABLE,
        predecessors: Array.isArray(r && r.predecessors) ? r.predecessors : NOT_AVAILABLE,
        resources: r && r.resources && typeof r.resources === "object" && !Array.isArray(r.resources) ? r.resources : NOT_AVAILABLE,
        cpm_critical: r && typeof r.cpm_critical === "boolean" ? r.cpm_critical : NOT_AVAILABLE,
        // No duration field is returned; durations are not derived here. Times are ISO-8601 UTC absolute dates, not minutes from a reference.
        cpm_critical_source: "UNCONSTRAINED_CPM",
        input_state: valueOrNA(r && r.input_state),
      };
    }),
  };
}

// One programme side (baseline or revised draft) with its provenance.
function mapProgrammeSide(po) {
  if (!po || typeof po !== "object") return { status: NOT_AVAILABLE };
  return {
    status: valueOrNA(po.status),
    label: valueOrNA(po.label),
    approval_status: valueOrNA(po.approval_status),
    scheduling_proof: valueOrNA(po.scheduling_proof),
    input_fingerprint_sha256: valueOrNA(po.input_fingerprint_sha256),
    input_fingerprint_note: "local fingerprint, NOT the canonical programme digest",
    canonical_programme_identity: {
      status: valueOrNA(get(po, ["canonical_programme_identity", "status"])),
      sha256: valueOrNA(get(po, ["canonical_programme_identity", "sha256"])),
    },
    gantt: mapGanttRows(po.gantt_rows),
  };
}

// Schedule impact: durations as returned. A duration the engine did not return is NOT_AVAILABLE, not zero.
// Field names as in the executed response (schedule_impact.cpm / schedule_impact.cpsat). Units: minutes. delta_minutes is passed through as returned, never recomputed.
function mapOneSolver(sol, solverName) {
  if (!sol || typeof sol !== "object") return { solver: solverName, status: NOT_AVAILABLE };
  return {
    solver: solverName,
    unit: "minutes",
    baseline_makespan_minutes: valueOrNA(sol.baseline_makespan_minutes),
    revised_makespan_minutes: valueOrNA(sol.revised_makespan_minutes),
    delta_minutes: valueOrNA(sol.delta_minutes),
    baseline_completion: valueOrNA(sol.baseline_completion),
    revised_completion: valueOrNA(sol.revised_completion),
    baseline_proof: valueOrNA(sol.baseline_proof),
    revised_proof: valueOrNA(sol.revised_proof),
  };
}
function mapScheduleImpact(si) {
  if (!si || typeof si !== "object") return { status: NOT_AVAILABLE };
  return {
    status: valueOrNA(si.status),
    cpm: mapOneSolver(si.cpm, "CPM (unconstrained)"),
    cpsat: mapOneSolver(si.cpsat, "CP-SAT"),
    cpm_critical_added: Array.isArray(get(si, ["cpm", "critical_added"])) ? si.cpm.critical_added : NOT_AVAILABLE,
    cpm_critical_removed: Array.isArray(get(si, ["cpm", "critical_removed"])) ? si.cpm.critical_removed : NOT_AVAILABLE,
  };
}

// Cost: declared-direct only. Null or missing amounts stay NOT_AVAILABLE. Carbon is not derived here.
function mapCost(ci) {
  if (!ci || typeof ci !== "object") return { status: NOT_ASSESSED, reason: "no cost response" };
  return {
    status: valueOrNA(ci.status),
    scope: valueOrNA(ci.scope),
    baseline_total_eur: valueOrNA(ci.baseline_total_eur),
    revised_total_eur: valueOrNA(ci.revised_total_eur),
    difference_eur: valueOrNA(ci.difference_eur),
    carbon_status: NOT_ASSESSED,
  };
}

// Recovery alternatives. Shown side by side in the order returned. No ranking, no compliance inferred.
function mapRecovery(rec) {
  if (!rec || typeof rec !== "object") return { status: NOT_AVAILABLE, alternatives: [] };
  const alts = Array.isArray(rec.alternatives) ? rec.alternatives : [];
  return {
    status: valueOrNA(rec.status),
    ranking: "NOT_PERFORMED",
    // Shown in the order returned. score and ranking are engine fields and are deliberately not mapped: no ordering or "best" is rendered.
    alternatives: alts.map(function (a) {
      return {
        strategy_id: valueOrNA(a && a.strategy_id),
        label: valueOrNA(a && a.label),
        classification: valueOrNA(a && a.classification),
        feasibility: valueOrNA(a && a.feasibility),
        input_fingerprint_sha256: valueOrNA(a && a.input_fingerprint_sha256),
        status: valueOrNA(a && a.status),
        schedule_impact_vs_baseline: mapScheduleImpact(a && a.schedule_impact_vs_baseline),
        schedule_impact_vs_revised: mapScheduleImpact(a && a.schedule_impact_vs_revised),
        cost_impact_vs_baseline: mapCost(a && a.cost_impact_vs_baseline),
        cost_impact_vs_revised: mapCost(a && a.cost_impact_vs_revised),
        programme: a && a.programme_output ? mapProgrammeSide(a.programme_output) : { status: NOT_AVAILABLE },
        // Render policy for the panel. Not an engine output: no budget, duration or carbon constraint has been assessed.
        render_policy: { budget_eur_70000: NOT_ASSESSED, duration_60_days: NOT_ASSESSED, carbon_10_percent: NOT_ASSESSED },
      };
    }),
  };
}

// Activity changes between the two programmes, as returned by the engine (schedule_impact.activity_changes).
function mapActivityChanges(si) {
  const rows = si && Array.isArray(si.activity_changes) ? si.activity_changes : null;
  if (!rows) return NOT_AVAILABLE;
  return rows.map(function (r) { return { activity_id: valueOrNA(r && r.activity_id), change: valueOrNA(r && r.change), details: r && r.details !== undefined ? r.details : NOT_AVAILABLE }; });
}

// Information Intelligence associations as classified by the orchestration. Qualitative only: no delay is derived.
// A RIBA impact is placed on an activity only when that activity has an explicit confirmed element record for the requirement's
// own element. Everything else stays in unmapped_riba_impacts.
function mapInformation(ii) {
  if (!ii || typeof ii !== "object" || ii.status !== "CLASSIFIED") return { status: valueOrNA(ii && ii.status), by_activity: {}, unmapped_riba_impacts: [] };
  const confirmed = Array.isArray(ii.confirmed) ? ii.confirmed : [];
  const items = ii.requirements && Array.isArray(ii.requirements.items) ? ii.requirements.items : [];
  const reqById = new Map(items.map(function (q) { return [q.requirement_id, q]; }));
  const links = new Set(confirmed.map(function (c) { return c.activity_id + "|" + c.global_id; }));
  const by = Object.create(null);
  const slot = function (id) { return by[id] || (by[id] = { global_ids: [], riba_impacts: [] }); };
  confirmed.forEach(function (c) { const s = slot(c.activity_id); if (!s.global_ids.includes(c.global_id)) s.global_ids.push(c.global_id); });
  const unmapped = [];
  (Array.isArray(ii.riba_impacts) ? ii.riba_impacts : []).forEach(function (r) {
    const q = reqById.get(r.requirement_id);
    const row = { impact_id: valueOrNA(r.impact_id), riba_stage: r.riba_stage, requirement_id: valueOrNA(r.requirement_id),
      requirement_type: valueOrNA(q && q.requirement_type), discipline: valueOrNA(q && q.discipline), global_id: valueOrNA(q && q.global_id),
      duration_impact: "NOT_ASSESSED" };
    if (r.activity_id && q && links.has(r.activity_id + "|" + q.global_id)) slot(r.activity_id).riba_impacts.push(row);
    else unmapped.push(row);
  });
  return {
    status: "CLASSIFIED",
    binding: valueOrNA(get(ii, ["context_binding", "status"])),
    label: valueOrNA(ii.label),
    by_activity: Object.assign({}, by),
    unmapped_riba_impacts: unmapped,
    schedule_effect: "NONE_APPLIED",
  };
}

// Proposed programme after an explicit selection (select_strategy output). Separate object; baseline and revised are never replaced.
function mapSelection(out) {
  const p = out && out.proposed_updated_programme;
  if (!out || out.status !== "SELECTED" || !p) return null;
  return Object.assign(mapProgrammeSide(p), { strategy_id: valueOrNA(p.strategy_id), overwrites_existing_programme: p.overwrites_existing_programme, qualification_status: valueOrNA(p.qualification_status) });
}

// Overall response. Environmental overall status is PARTIAL and NOT_COMPARABLE for DEMO-01 (lead decision).
function mapSchedulingResponse(resp) {
  if (!resp || typeof resp !== "object") return { status: NOT_AVAILABLE, label: LABEL_FALLBACK };
  return {
    status: valueOrNA(resp.status),
    label: valueOrNA(resp.label) === NOT_AVAILABLE ? LABEL_FALLBACK : resp.label,
    approval_status: valueOrNA(resp.approval_status),
    provenance: {
      assessment_id: valueOrNA(resp.assessment_id),
      project_id: valueOrNA(resp.project_id),
      contract_status: valueOrNA(resp.contract_status),
      statuses: resp.statuses && typeof resp.statuses === "object" ? resp.statuses : NOT_AVAILABLE,
    },
    baseline: mapProgrammeSide(get(resp, ["programme_output", "baseline"])),
    revised: mapProgrammeSide(get(resp, ["programme_output", "revised_draft"])),
    schedule_impact: mapScheduleImpact(resp.schedule_impact),
    activity_changes: mapActivityChanges(resp.schedule_impact),
    information: mapInformation(resp.information_intelligence),
    cost: mapCost(resp.cost_impact),
    recovery: mapRecovery(resp.recovery),
    environmental: { status: "PARTIAL", comparability: "NOT_COMPARABLE", carbon_10_percent: NOT_ASSESSED },
    selection: { status: valueOrNA(get(resp, ["statuses", "selection"])), selected_strategy: NOT_AVAILABLE },
    proposed_updated_programme: NOT_AVAILABLE,
  };
}

// Stale handling. currency is the output of ifcStore.comparisonCurrency; a non-CURRENT comparison is never displayed as current.
function applyStaleness(mapped, currency) {
  if (!currency || currency.state !== "CURRENT") {
    return Object.assign({}, mapped, { display_state: "STALE_OR_UNAVAILABLE", current: currency || null });
  }
  return Object.assign({}, mapped, { display_state: "CURRENT" });
}

module.exports = { mapSchedulingResponse, mapInformation, mapSelection, applyStaleness, mapGanttRows, mapCost, mapRecovery, NOT_AVAILABLE, NOT_ASSESSED };
