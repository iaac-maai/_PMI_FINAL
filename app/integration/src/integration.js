/*
 * PMI computational integration adapters (Claude 11).
 *
 * Governing documents (documentary, read only):
 *   - INTEGRATION_CONTRACT_R01.md (sections 2, 2a, 2b, 3)
 *   - D01 Downstream Information Contract (section 6 states, section 7 dimensions)
 *   - SEQ_TO_GANTT_OUTPUT_CONTRACT_R04.md (sections 2, 3, 5, 6, 7)
 *
 * Rules enforced here:
 *   - Missing values are never zero. Every absent value carries an explicit state.
 *   - Each result carries four independent status dimensions.
 *   - A pair_key that differs from the displayed pair is WITHHELD.
 *   - Only the D01 section 6 labels are used as interface states.
 *   - No engine output is fabricated. Each adapter returns UNAVAILABLE or
 *     NOT ASSESSED when its engine has not supplied a qualified output.
 *   - Activity names are shown only from the programme record's own `name`.
 *     Otherwise the Gantt shows "(unnamed in programme record)". No inference.
 *   - CPM and CP-SAT provenance are kept separate. Neither is inferred from the other.
 *
 * No network, no file system access, no dependencies. Plain CommonJS.
 */
"use strict";

const INTERFACE_STATES = Object.freeze([
  "NOT ASSESSED",
  "INPUT REQUIRED",
  "UNAVAILABLE",
  "QUALIFICATION PENDING",
  "WITHHELD",
  "HYPOTHETICAL",
  "NOT APPROVED",
  "AUTHORIZED",
]);

const STATUS_DIMENSIONS = Object.freeze([
  "evidence_maturity",
  "computational_qualification",
  "operational_availability",
  "display_and_release_permission",
]);

const UNNAMED_LABEL = "(unnamed in programme record)";

const R04_MODE2_WORDING =
  "Hypothetical, controlled fixture. Not an approved programme. Not real-project applicability. Not an operational prediction.";

const SEQ_MODES = Object.freeze(["qualified_hypothetical", "model_linked", "controlled_r0", "unavailable"]);

const CONSTRUCTION_STATUS = Object.freeze(["not_started", "in_progress", "completed", "unknown"]);

const CHANGE_KINDS = Object.freeze(["direct_modification", "indirect_effect", "added", "removed"]);

/* ---------- helpers ---------- */

function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}

function isSha256(v) {
  return typeof v === "string" && /^[0-9a-f]{64}$/i.test(v);
}

function result(state, data, reasons, source) {
  return {
    state: state,
    data: data === undefined ? null : data,
    reasons: reasons || [],
    source: source || null,
  };
}

/* Returns the list of problems with the four status dimensions. Empty list = valid. */
function checkDimensions(dims) {
  const problems = [];
  if (!dims || typeof dims !== "object") {
    return ["status_dimensions missing"];
  }
  for (const key of STATUS_DIMENSIONS) {
    if (!isNonEmptyString(dims[key])) {
      problems.push("status_dimensions." + key + " missing");
    }
  }
  return problems;
}

/*
 * Common envelope check for stage outputs (contract 2b).
 * Returns { ok: true } or { ok: false, result } where result is the state to show.
 */
function checkEnvelope(output, expectedPairKey) {
  if (!output || typeof output !== "object") {
    return { ok: false, result: result("INPUT REQUIRED", null, ["no output supplied"]) };
  }
  if (!expectedPairKey) {
    return { ok: false, result: result("INPUT REQUIRED", null, ["no model pair is displayed"]) };
  }
  if (output.pair_key !== expectedPairKey) {
    return {
      ok: false,
      result: result("WITHHELD", null, ["pair_key " + output.pair_key + " does not match displayed pair " + expectedPairKey]),
    };
  }
  if (!INTERFACE_STATES.includes(output.interface_state)) {
    return { ok: false, result: result("NOT ASSESSED", null, ["interface_state is not a D01 section 6 label"]) };
  }
  const dimProblems = checkDimensions(output.status_dimensions);
  if (dimProblems.length) {
    return { ok: false, result: result("NOT ASSESSED", null, dimProblems) };
  }
  return { ok: true };
}

/* ---------- stage 3-4: changed elements and quantity changes ---------- */

function changedElementsAdapter(output, pairKey) {
  const env = checkEnvelope(output, pairKey);
  if (!env.ok) return env.result;

  const problems = [];
  const elements = Array.isArray(output.elements) ? output.elements : [];
  elements.forEach(function (e, i) {
    if (!isNonEmptyString(e.element_id)) problems.push("elements[" + i + "].element_id missing");
    if (!CHANGE_KINDS.includes(e.change_kind)) problems.push("elements[" + i + "].change_kind invalid");
    if (typeof e.unresolved_matching !== "boolean") problems.push("elements[" + i + "].unresolved_matching must be boolean");
  });
  if (problems.length) return result("NOT ASSESSED", null, problems);

  return result(output.interface_state, { elements: elements, status_dimensions: output.status_dimensions }, [], output.output_id);
}

/*
 * A quantity value that is null must carry its own state label (contract 2b).
 * A null is never shown as zero or as "no change".
 */
function quantityChangesAdapter(output, pairKey) {
  const env = checkEnvelope(output, pairKey);
  if (!env.ok) return env.result;

  const rows = Array.isArray(output.quantity_changes) ? output.quantity_changes : [];
  const problems = [];
  rows.forEach(function (q, i) {
    ["baseline", "revised"].forEach(function (f) {
      if (q[f] === null) {
        if (!INTERFACE_STATES.includes(q[f + "_state"])) {
          problems.push("quantity_changes[" + i + "]." + f + " is null without a D01 state");
        }
      } else if (typeof q[f] !== "number" || !Number.isFinite(q[f])) {
        problems.push("quantity_changes[" + i + "]." + f + " must be a finite number or null");
      }
    });
    if (!isNonEmptyString(q.unit)) problems.push("quantity_changes[" + i + "].unit missing");
  });
  if (problems.length) return result("NOT ASSESSED", null, problems);

  return result(output.interface_state, { rows: rows, status_dimensions: output.status_dimensions }, [], output.output_id);
}

/* ---------- stage 5: requirements chain ---------- */

function requirementsChainAdapter(chains, pairKey) {
  if (!Array.isArray(chains)) return result("INPUT REQUIRED", null, ["no chains supplied"]);
  const views = chains.map(function (c) {
    const env = checkEnvelope(c, pairKey);
    if (!env.ok) return { chain_id: c && c.chain_id, state: env.result.state, reasons: env.result.reasons };

    const reasons = [];
    if (!Array.isArray(c.activity_ids)) reasons.push("activity_ids must be an array");
    if (!CONSTRUCTION_STATUS.includes(c.construction_status)) reasons.push("construction_status invalid");
    if (c.riba_stage !== null && !["3", "4", "5"].includes(c.riba_stage)) reasons.push("riba_stage invalid");
    if (reasons.length) return { chain_id: c.chain_id, state: "NOT ASSESSED", reasons: reasons };

    // Empty linkage means the mapping has not been assessed. It never means no impact.
    if (c.activity_ids.length === 0) {
      return { chain_id: c.chain_id, state: "NOT ASSESSED", reasons: ["no affected activity linked"] };
    }
    return { chain_id: c.chain_id, state: c.interface_state, reasons: [], data: c };
  });
  return result("OK", views, []);
}

/* ---------- stage 6: time, cost, carbon ---------- */

/*
 * A metric is shown with its value only when its interface state is AUTHORIZED
 * or HYPOTHETICAL. Any other state requires value null. A zero is never a
 * placeholder for an absent metric.
 */
function impactAdapter(metricOutput, pairKey, metricName) {
  const env = checkEnvelope(metricOutput, pairKey);
  if (!env.ok) return env.result;
  const metric = metricOutput.metrics && metricOutput.metrics[metricName];
  if (!metric) return result("NOT ASSESSED", null, ["metric " + metricName + " not supplied"]);

  const valueStates = ["AUTHORIZED", "HYPOTHETICAL"];
  if (!valueStates.includes(metric.state)) {
    if (metric.value !== null && metric.value !== undefined) {
      return result("NOT ASSESSED", null, ["value supplied under state " + metric.state]);
    }
    return result(metric.state, null, [], metricOutput.output_id);
  }
  if (typeof metric.value !== "number" || !Number.isFinite(metric.value)) {
    return result("NOT ASSESSED", null, ["value missing for state " + metric.state]);
  }
  return result(metric.state, { value: metric.value, unit: metric.unit || null }, [], metricOutput.output_id);
}

/* ---------- RIBA impact ---------- */

/*
 * A stage is shown as a red risk only when qualified evidence is attached.
 * Otherwise it is NOT ASSESSED. There is no red by default.
 */
function ribaAdapter(records, pairKey) {
  if (!Array.isArray(records)) return result("INPUT REQUIRED", null, ["no RIBA records supplied"]);
  return result("OK", records.map(function (r) {
    const env = checkEnvelope(r, pairKey);
    if (!env.ok) return { stage: r && r.riba_stage, risk: env.result.state, reasons: env.result.reasons };
    const qualified = r.status_dimensions.computational_qualification === "qualified";
    const hasEvidence = Array.isArray(r.evidence_refs) && r.evidence_refs.length > 0;
    if (r.risk === "red" && qualified && hasEvidence) {
      return { stage: r.riba_stage, risk: "red", reasons: [], evidence_refs: r.evidence_refs };
    }
    return { stage: r.riba_stage, risk: "NOT ASSESSED", reasons: [] };
  }), []);
}

/* ---------- recovery strategies ---------- */

/*
 * Each strategy must disclose time, cost and carbon. A missing dimension is
 * shown as NOT ASSESSED, not omitted. A strategy that discloses only its
 * primary objective is rejected.
 */
function recoveryAdapter(strategies, pairKey) {
  if (!Array.isArray(strategies)) return result("INPUT REQUIRED", null, ["no strategies supplied"]);
  return result("OK", strategies.map(function (s) {
    const dims = ["time", "cost", "carbon"];
    const reasons = [];
    if (!isNonEmptyString(s.primary_objective)) reasons.push("primary_objective missing");
    if (s.pair_key !== pairKey) {
      return { strategy_id: s.strategy_id, state: "WITHHELD", reasons: ["pair_key does not match displayed pair"] };
    }
    const shown = {};
    dims.forEach(function (d) {
      const v = s[d];
      if (!v || typeof v !== "object" || !INTERFACE_STATES.includes(v.state)) {
        reasons.push(d + " dimension not disclosed");
        shown[d] = { state: "NOT ASSESSED", value: null };
      } else {
        shown[d] = { state: v.state, value: v.state === "AUTHORIZED" || v.state === "HYPOTHETICAL" ? v.value : null };
      }
    });
    return {
      strategy_id: s.strategy_id,
      primary_objective: s.primary_objective,
      dimensions: shown,
      state: reasons.length ? "NOT ASSESSED" : "NOT APPROVED",
      reasons: reasons,
    };
  }), []);
}

/* ---------- stage 6 controlled schedule: SEQ envelope (R04 sections 2, 5, 6, 7) ---------- */

/*
 * Input: the display envelope {mode, qualification_ref, clearance_ref, result_ref, result}.
 * Only mode 2 (qualified_hypothetical) can show a result, and only when both
 * gates are present and match the displayed result. Mode 3 is closed.
 */
function seqScheduleAdapter(envelope) {
  if (!envelope || typeof envelope !== "object") {
    return result("UNAVAILABLE", null, ["no schedule envelope supplied"]);
  }
  if (!SEQ_MODES.includes(envelope.mode)) {
    return result("UNAVAILABLE", null, ["unknown mode"]);
  }
  if (envelope.mode === "unavailable") {
    return result("UNAVAILABLE", null, ["mode 4: unavailable"]);
  }
  if (envelope.mode === "model_linked") {
    return result("UNAVAILABLE", null, ["mode 3 is closed; unavailable for every project (R04 section 7)"]);
  }
  if (envelope.mode === "controlled_r0") {
    // Mode 1 needs a separate R0 payload release. That is outside this contract.
    return result("UNAVAILABLE", null, ["mode 1: R0 payload release not supplied to this adapter"]);
  }

  // mode === "qualified_hypothetical"
  const r = envelope.result;
  if (!r || typeof r !== "object") {
    return result("QUALIFICATION PENDING", null, ["no SEQ result object"]);
  }
  if (r.promotion_state === "REFUSED" || r.promotion_state === "REVIEWABLE") {
    return result("UNAVAILABLE", null, ["result not displayable (" + r.promotion_state + ")"]);
  }
  if (r.promotion_state !== "DIAGNOSTIC_ONLY") {
    return result("UNAVAILABLE", null, ["unknown promotion_state"]);
  }

  const gateProblems = [];
  if (!envelope.qualification_ref) gateProblems.push("gate 1 (qualification_ref) missing");
  if (!envelope.clearance_ref || !envelope.clearance_ref.mode || !envelope.clearance_ref.audience) {
    gateProblems.push("gate 2 (clearance_ref with mode and audience) missing");
  }
  if (!envelope.result_ref || envelope.result_ref.result_id !== r.result_id) {
    gateProblems.push("result_ref does not match the displayed result");
  } else if (!isSha256(envelope.result_ref.result_sha256)) {
    gateProblems.push("result_ref.result_sha256 is not a SHA-256 value");
  }
  if (gateProblems.length) {
    return result("QUALIFICATION PENDING", null, gateProblems);
  }
  if (r.real_project_eligible !== false) {
    return result("WITHHELD", null, ["real_project_eligible is not false"]);
  }

  // Display authority is the backend route /v1/seq-display-decision, never this adapter. A browser cannot verify a registry
  // attestation, and the presence checks above prove nothing about the envelope (Claude 3, blocking finding). So this adapter
  // never returns HYPOTHETICAL and never returns result data. The gate checks above remain informative only.
  return result("UNAVAILABLE", null, [
    "SEQ display requires the backend decision from /v1/seq-display-decision; this adapter does not grant display",
  ]);
}

/* ---------- evidence provenance ---------- */

/* Returns the four dimensions with a state for each, for display beside any result. */
function provenanceView(output) {
  if (!output || typeof output !== "object") {
    return { evidence_maturity: "NOT ASSESSED", computational_qualification: "NOT ASSESSED", operational_availability: "UNAVAILABLE", display_and_release_permission: "NOT APPROVED" };
  }
  const dims = output.status_dimensions || {};
  const out = {};
  STATUS_DIMENSIONS.forEach(function (k) {
    out[k] = isNonEmptyString(dims[k]) ? dims[k] : "NOT ASSESSED";
  });
  return out;
}

/* ---------- independent connection registry ---------- */

/*
 * Each engine is registered independently. A missing engine reports its own
 * UNAVAILABLE state and does not affect the others.
 */
function buildRegistry(engines) {
  const names = [
    "changedElements", "quantityChanges", "requirementsChain", "impact", "riba", "recovery", "seqSchedule",
  ];
  const view = {};
  names.forEach(function (n) {
    const fn = engines && engines[n];
    view[n] = typeof fn === "function" ? fn : null;
  });
  return view;
}

module.exports = {
  INTERFACE_STATES,
  STATUS_DIMENSIONS,
  UNNAMED_LABEL,
  R04_MODE2_WORDING,
  checkEnvelope,
  changedElementsAdapter,
  quantityChangesAdapter,
  requirementsChainAdapter,
  impactAdapter,
  ribaAdapter,
  recoveryAdapter,
  seqScheduleAdapter,
  provenanceView,
  buildRegistry,
};
