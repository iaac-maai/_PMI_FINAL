// Synthetic-fixture tests for app/js/validate.js against INTEGRATION_CONTRACT_R02 sections 2 and 2.1.
// No project data. All hashes and identities are synthetic.
const assert = require("assert");
const V = require("../js/validate.js");

const BASE = "a".repeat(64), REV = "b".repeat(64);
const DISP = { baselineSha256: BASE, revisionSha256: REV };
const dims = () => ({ evidence_maturity: "synthetic", computational_qualification: "QUALIFICATION PENDING", operational_availability: "none", display_and_release_permission: "test only" });

const available = () => ({
  output_id: "3-SYN-1", stage: 3, stage_name: "Changed elements", producer: { owner: "Claude 12", implementation_version: "t" },
  input_identity: { model_pair: { ordered_model_hashes: [BASE, REV], revision_ids: ["R0", "R1"] }, fixture_id: null,
    source_manifest_sha256: null, registry_binding_ids: [], pair_key: "display-only" },
  evidence_mode: "QUALIFIED_HYPOTHETICAL", status: "OK", status_dimensions: dims(), interface_state: "QUALIFICATION PENDING",
  qualification_record: null, synthetic_or_illustrative: true, reason_code: null, payload: { elements: [] }
});

const unavailable = () => ({
  output_id: "10-unavailable", stage: 10, stage_name: "Impact", producer: { owner: "Claude 11", implementation_version: null },
  input_identity: { model_pair: null, fixture_id: null, source_manifest_sha256: null, registry_binding_ids: [], pair_key: null },
  evidence_mode: "UNAVAILABLE", status: null,
  status_dimensions: { evidence_maturity: "NOT ASSESSED", computational_qualification: "NOT ASSESSED", operational_availability: "UNAVAILABLE", display_and_release_permission: "NOT APPROVED" },
  interface_state: "UNAVAILABLE", qualification_record: null, synthetic_or_illustrative: false, reason_code: "NO_QUALIFIED_OUTPUT", payload: null
});

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("PASS " + name); };

t("available envelope with matching model_pair is VALID", () => {
  assert.strictEqual(V.validateEnvelope(available(), DISP).status, "VALID");
});
t("model_pair hash mismatch gives WITHHELD", () => {
  const e = available(); e.input_identity.model_pair.ordered_model_hashes = [BASE, "c".repeat(64)];
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "WITHHELD");
});
t("no displayed pair gives WITHHELD for a pair-bound envelope", () => {
  assert.strictEqual(V.validateEnvelope(available(), null).status, "WITHHELD");
});
t("pair_key is display-only: a wrong pair_key alone does not withhold", () => {
  const e = available(); e.input_identity.pair_key = "something-else";
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "VALID");
});
t("missing status dimension gives NOT ASSESSED", () => {
  const e = available(); delete e.status_dimensions.display_and_release_permission;
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("UNASSESSED is retired: rejected as an interface state", () => {
  const e = available(); e.interface_state = "UNASSESSED";
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("machine code NOT_ASSESSED is accepted and mapped to its label", () => {
  assert.strictEqual(V.toLabel("NOT_ASSESSED"), "NOT ASSESSED");
  const e = unavailable(); e.interface_state = "NOT_ASSESSED";
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("valid unavailable envelope gives its UNAVAILABLE state with null payload", () => {
  assert.strictEqual(V.validateEnvelope(unavailable(), DISP).status, "UNAVAILABLE");
});
t("unavailable envelope with a fabricated payload is rejected", () => {
  const e = unavailable(); e.payload = { x: 1 };
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("unavailable envelope with a fabricated model reference is rejected", () => {
  const e = unavailable(); e.input_identity.model_pair = { ordered_model_hashes: [BASE, REV], revision_ids: ["R0", "R1"] };
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("unavailable envelope with a qualification record is rejected", () => {
  const e = unavailable(); e.qualification_record = { qualification_id: "Q", registry_verified: true };
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("qualification_record with registry_verified false is treated as absent", () => {
  const e = available(); e.qualification_record = { qualification_id: "Q", registry_verified: false };
  const r = V.validateEnvelope(e, DISP);
  assert.strictEqual(r.status, "VALID");
  assert.strictEqual(r.qualification, null);
});
t("qualification_record verified is passed through", () => {
  const e = available(); e.qualification_record = { qualification_id: "Q", registry_verified: true };
  assert.strictEqual(V.validateEnvelope(e, DISP).qualification.qualification_id, "Q");
});
t("stage outside 1..11 is rejected", () => {
  const e = available(); e.stage = 12;
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("invalid evidence_mode is rejected", () => {
  const e = available(); e.evidence_mode = "MODEL_LINKED_VERIFIED";
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("available payload with evidence_mode NOT_ASSESSED is rejected", () => {
  const e = available(); e.evidence_mode = "NOT_ASSESSED";
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("non-boolean synthetic flag is rejected", () => {
  const e = available(); e.synthetic_or_illustrative = "yes";
  assert.strictEqual(V.validateEnvelope(e, DISP).status, "NOT ASSESSED");
});
t("canonical JSON hash vector (R05 6.2) still matches", () => {
  const crypto = require("crypto");
  const obj = { result_id: "RES-SYNTH-1", promotion_state: "DIAGNOSTIC_ONLY", real_project_eligible: false,
    reason_codes: ["UNPROVEN_OPTIMUM"], revision_pair: "R01C-SYNTH", provenance: { fixture_sha256: "f".repeat(64) } };
  const h = crypto.createHash("sha256").update(Buffer.from(V.canonicalJSON(obj), "utf8")).digest("hex");
  assert.strictEqual(h, "de2f7898f0429a9f6066862146c7dbddd442402854fb5baee559457409c34f44");
});
console.log(n + " R02 validator synthetic tests passed");
