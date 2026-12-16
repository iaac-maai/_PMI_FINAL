"use strict";
// Source-specific permission model. Statuses are copied from the Phase A/B permission records; nothing is inferred from private or institutional access.
// allowed = true only for an operation the records permit, or that the user instruction of 2026-12-16 allows as in-memory local processing.
// ISOLATED operations run only when the caller opts in by name. Everything else throws PermissionError.
const OPS = ["read_local", "in_memory_features", "scenario_output", "cost_read", "database_ingestion", "derived_retention", "team_sharing", "model_training", "external_ai", "redistribution", "publication"];
const P = "PERMITTED", L = "PROCEEDING_LOCAL_ONLY_P03_UNVERIFIED", I = "ISOLATED_OPT_IN", N = "NOT_AUTHORISED", U = "UNVERIFIED_BLOCKED";
const TABLE = {
  BCCA2023: { read_local: P, in_memory_features: P, scenario_output: P, cost_read: P, database_ingestion: N, derived_retention: N, team_sharing: U, model_training: N, external_ai: N, redistribution: N, publication: U },
  BEDEC2026_05: { read_local: L, in_memory_features: L, scenario_output: L, cost_read: I, database_ingestion: N, derived_retention: N, team_sharing: U, model_training: N, external_ai: N, redistribution: N, publication: U },
  REGISTER_DECLARED: { read_local: P, in_memory_features: P, scenario_output: P, cost_read: P, database_ingestion: P, derived_retention: P, team_sharing: P, model_training: N, external_ai: N, redistribution: P, publication: P },
  FIXTURE: { read_local: P, in_memory_features: P, scenario_output: P, cost_read: P, database_ingestion: P, derived_retention: P, team_sharing: P, model_training: N, external_ai: N, redistribution: P, publication: P },
};
const NOTES = {
  BCCA2023: "Non-commercial IAAC research, local cost calculation, internal PMI integration, scenario comparison, internal jury demonstration (record 2026-12-15). Attribution: 'Informacion obtenida del Portal de la Junta de Andalucia'. Label: 'BCCA reference-based academic cost estimate; not a contractor quotation or actual project cost'.",
  BEDEC2026_05: "ITeC permissions P03-P07 unverified. Local in-memory processing only; no database ingestion, no retention of catalogue rows, no sharing, no training, no publication. Catalogue text is not exposed.",
  REGISTER_DECLARED: "Researcher-declared hypothetical values stored in the project activity register; not catalogue data, not observed.",
  FIXTURE: "Fabricated test fixture, not a construction observation.",
};
class PermissionError extends Error { constructor(source, op, status) { super("PERMISSION_" + status + ": " + source + " / " + op); this.code = "PERMISSION_REFUSED"; this.source = source; this.operation = op; this.status = status; } }
function decide(source, op, opts) {
  const t = TABLE[source]; if (!t || OPS.indexOf(op) < 0) return { allowed: false, status: "UNKNOWN_SOURCE_OR_OPERATION", source: source, operation: op };
  const s = t[op], optIn = (opts && opts.isolated || []).indexOf(op) >= 0;
  const allowed = s === P || s === L || (s === I && optIn);
  return { allowed: allowed, status: s === I && !optIn ? "ISOLATED_NOT_OPTED_IN" : s, source: source, operation: op, note: NOTES[source] };
}
function require_(source, op, opts) { const d = decide(source, op, opts); if (!d.allowed) throw new PermissionError(source, op, d.status); return d; }
module.exports = { decide: decide, require: require_, PermissionError: PermissionError, OPS: OPS, TABLE: TABLE, NOTES: NOTES };
