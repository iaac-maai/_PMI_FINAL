"use strict";
// Predictive feature compatibility layer. Documents how the new construction features relate to the existing models and ENFORCES separation:
// reference data is never routed into training, and a resource scenario is never presented as a trained-model prediction.
const policy = require("./policy");
const MODELS = [
  { model: "Duration V1 (whole-project research regression)", status: "FROZEN", contract_reviewed: false, note: "Feature contract was intentionally not opened in this stage. Compatibility is therefore NOT asserted. No new feature can be added without a new model version, new manifest and permission." },
  { model: "SYN-03 MLP (nine whole-project inputs)", status: "FROZEN", contract_reviewed: "input names only, by construction (nine whole-project numbers)", note: "Whole-project inputs; activity-level construction features do not map onto its inputs. Not applicable." },
  { model: "GraphSAGE (research graph model)", status: "FROZEN", contract_reviewed: false, note: "Node/edge feature compatibility not assessed here. Candidate node features are listed below for a future, separately versioned architecture." },
  { model: "Activity Duration Estimation demonstration (synthetic, ridge on log days)", status: "FROZEN REFERENCE", contract_reviewed: "behavioural level only", note: "Trained on generated data. It already takes volume and crew. The new layer must not feed it; its output remains a demonstration." },
];
const CANDIDATE_FEATURES = [
  { id: "labour_effort_h_per_unit", use: "node/activity feature", requires: "permission for model use of the source", note: "reference effort per unit; resource intensity" },
  { id: "labour_hours_total", use: "node/activity feature", requires: "as above", note: "quantity x reference effort" },
  { id: "machinery_hours_total", use: "node/activity feature", requires: "as above", note: "equipment effort kept separate from labour" },
  { id: "resource_categories", use: "categorical", requires: "as above", note: "trade / machinery presence" },
  { id: "predecessor_count / sequence_level", use: "graph structure", requires: "none (derived from the project's own programme)", note: "no catalogue data involved" },
  { id: "element_category / ifc_class / storey / material_grade", use: "categorical context", requires: "none (project's own IFC)", note: "no catalogue data involved" },
  { id: "labour_intensity_h_per_m3", use: "derived ratio", requires: "as above", note: "-" },
];
const EVIDENCE = "Reference effort per unit is catalogue information. There are no observed durations, crew records or measured outcomes in any collected dataset, so these features cannot support empirical duration prediction or accuracy claims. They support resource-based scenario calculation only.";
function assertNotForTraining(source) {
  const d = policy.decide(source, "model_training");
  if (!d.allowed) throw new policy.PermissionError(source, "model_training", d.status);
  return d;
}
function envelope(kind, payload) {
  if (kind !== "resource_scenario") throw new Error("only resource scenarios are produced by this layer");
  return Object.assign({ kind: kind, observed_duration: false, trained_model_prediction: null, validated_against_observed_performance: false, evidence_statement: EVIDENCE }, payload);
}
function separate(scenario, modelPrediction) {
  return { resource_scenario: scenario, trained_model_prediction: modelPrediction || null, merged: false, note: "The two are reported side by side and never combined, averaged or substituted." };
}
function compatibilityReport() { return { models: MODELS, candidate_features_for_future_architectures: CANDIDATE_FEATURES, evidence_statement: EVIDENCE, training_with_reference_data: "NOT_AUTHORISED", frozen_models_modified: false }; }
module.exports = { MODELS: MODELS, CANDIDATE_FEATURES: CANDIDATE_FEATURES, EVIDENCE: EVIDENCE, assertNotForTraining: assertNotForTraining, envelope: envelope, separate: separate, compatibilityReport: compatibilityReport };
