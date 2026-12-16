/* PMI standalone frontend - envelope validator for INTEGRATION_CONTRACT_R02 sections 2 and 2.1.
 *
 * Status: documentary contract validation. Tested on synthetic fixtures only.
 * Rules:
 *  - Every envelope carries the common fields and all four status_dimensions (R02 2).
 *  - interface_state accepts the D01 label or its machine code (for example NOT ASSESSED or NOT_ASSESSED).
 *    "UNASSESSED" is retired and is not accepted.
 *  - Identity is the backend's model_pair (ordered hashes), checked against the displayed files.
 *    pair_key is a display aid only and never decides validity (R02 IC-05).
 *  - qualification_record is used only when registry_verified is true; false is treated as absent.
 *  - Unavailable envelopes (R02 2.1) must have payload null and no fabricated references.
 *  - Any invalid envelope gives NOT ASSESSED for the view. Null is never shown as zero.
 */
(function (root) {
  "use strict";

  var STATE_LABELS = [
    "NOT ASSESSED", "INPUT REQUIRED", "UNAVAILABLE", "QUALIFICATION PENDING",
    "WITHHELD", "HYPOTHETICAL", "NOT APPROVED", "NOT INTEGRATED", "MAPPING UNRESOLVED", "AUTHORIZED"
  ];
  var EVIDENCE_MODES = ["CONTROLLED_R0_REFERENCE", "QUALIFIED_HYPOTHETICAL", "MODEL_LINKED", "UNAVAILABLE", "NOT_ASSESSED"];
  var DIMS = ["evidence_maturity", "computational_qualification", "operational_availability", "display_and_release_permission"];

  function isStr(v) { return typeof v === "string" && v.length > 0; }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }

  // Accept the label form or the machine code form, and return the label, or null if unknown.
  function toLabel(s) {
    if (typeof s !== "string") return null;
    var label = s.replace(/_/g, " ");
    return STATE_LABELS.indexOf(label) >= 0 ? label : null;
  }

  function fail(errs) {
    return { status: "NOT ASSESSED", reason: "envelope failed validation", errors: errs, data: null };
  }

  /* validateEnvelope(env, displayed)
   *   displayed: { baselineSha256, revisionSha256 } of the files on screen, or null when none are loaded.
   * Returns { status, reason, errors, data }. status is a D01 label or "VALID" for an available,
   * verified envelope, or "NOT ASSESSED" when the envelope is malformed. */
  function validateEnvelope(env, displayed) {
    var errs = [];
    if (!isObj(env)) return fail(["envelope missing or not an object"]);

    if (!isStr(env.output_id)) errs.push("output_id missing");
    if (!Number.isInteger(env.stage) || env.stage < 1 || env.stage > 11) errs.push("stage must be an integer 1..11");
    if (!isStr(env.stage_name)) errs.push("stage_name missing");
    if (!isObj(env.producer) || !isStr(env.producer.owner)) errs.push("producer.owner missing");
    if (!isObj(env.input_identity)) errs.push("input_identity missing");
    if (EVIDENCE_MODES.indexOf(env.evidence_mode) < 0) errs.push("evidence_mode invalid");
    if (!isObj(env.status_dimensions)) errs.push("status_dimensions missing");
    else DIMS.forEach(function (k) { if (!isStr(env.status_dimensions[k])) errs.push("status_dimensions." + k + " missing"); });
    var state = toLabel(env.interface_state);
    if (!state) errs.push("interface_state is not a D01 label or code: " + env.interface_state);
    if (env.qualification_record !== null && !isObj(env.qualification_record)) errs.push("qualification_record must be object or null");
    if (typeof env.synthetic_or_illustrative !== "boolean") errs.push("synthetic_or_illustrative must be boolean");
    if (env.reason_code !== null && !isStr(env.reason_code)) errs.push("reason_code must be string or null");
    if (errs.length) return fail(errs);

    var ii = env.input_identity;

    // 2.1 Unavailable envelopes: no payload, no references, no computed values.
    if (env.evidence_mode === "UNAVAILABLE" || env.payload === null) {
      if (env.payload !== null) errs.push("unavailable envelope must have payload null");
      if (ii.model_pair !== null) errs.push("unavailable envelope must have model_pair null");
      if (ii.fixture_id !== null) errs.push("unavailable envelope must have fixture_id null");
      if (ii.source_manifest_sha256 !== null) errs.push("unavailable envelope must have source_manifest_sha256 null");
      if (!Array.isArray(ii.registry_binding_ids) || ii.registry_binding_ids.length !== 0) errs.push("unavailable envelope must have no registry_binding_ids");
      if (env.qualification_record !== null) errs.push("unavailable envelope must have qualification_record null");
      if (errs.length) return fail(errs);
      return { status: state, reason: env.reason_code || "", errors: [], data: null };
    }

    // Available envelope: identity must match what is displayed.
    if (env.evidence_mode === "NOT_ASSESSED") return fail(["available payload with evidence_mode NOT_ASSESSED"]);
    if (ii.model_pair !== null) {
      var mp = ii.model_pair;
      var hashes = mp && Array.isArray(mp.ordered_model_hashes) ? mp.ordered_model_hashes : null;
      if (!hashes || hashes.length !== 2) return fail(["model_pair.ordered_model_hashes must have two entries"]);
      if (!displayed || !isStr(displayed.baselineSha256) || !isStr(displayed.revisionSha256)) {
        return { status: "WITHHELD", reason: "model pair not loaded in this view", errors: [], data: null };
      }
      if (hashes[0] !== displayed.baselineSha256 || hashes[1] !== displayed.revisionSha256) {
        return { status: "WITHHELD", reason: "model_pair does not match the displayed files", errors: [], data: null };
      }
    }
    // A registry record counts only when verified (R02 2).
    var qualification = (env.qualification_record && env.qualification_record.registry_verified === true) ? env.qualification_record : null;
    return { status: "VALID", reason: "", errors: [], data: env, qualification: qualification };
  }

  /* Canonical JSON for result_sha256 (SEQ R05 6.2): keys sorted recursively,
   * compact separators, UTF-8, ensure_ascii off. Any non-integer number is refused,
   * never rounded. Verified against Claude 4's synthetic vector (de2f7898...4f44). */
  function canonicalJSON(v) {
    if (v === null) return "null";
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "string") return JSON.stringify(v);
    if (typeof v === "number") {
      if (!Number.isInteger(v)) throw new Error("float refused: hash check not performed");
      return String(v);
    }
    if (Array.isArray(v)) return "[" + v.map(canonicalJSON).join(",") + "]";
    if (typeof v === "object") {
      return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canonicalJSON(v[k]); }).join(",") + "}";
    }
    throw new Error("unsupported value in canonical JSON");
  }

  /* Async check of result_ref.result_sha256 against the canonical JSON of the displayed result.
   * Sets envelope.hash_verified only on exact match. Any error leaves it unverified (fail closed). */
  function verifyResultHash(envelope) {
    envelope.hash_verified = false;
    var ref = envelope.result_ref || {};
    if (!ref.result_sha256 || !envelope.result) return Promise.resolve(false);
    var bytes;
    try { bytes = new TextEncoder().encode(canonicalJSON(envelope.result)); } catch (e) { return Promise.resolve(false); }
    return root.crypto.subtle.digest("SHA-256", bytes).then(function (d) {
      var hex = Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
      envelope.hash_verified = hex === ref.result_sha256;
      return envelope.hash_verified;
    }, function () { return false; });
  }

  var api = {
    validateEnvelope: validateEnvelope,
    canonicalJSON: canonicalJSON,
    verifyResultHash: verifyResultHash,
    toLabel: toLabel,
    STATE_LABELS: STATE_LABELS
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PMIValidate = api;
})(typeof window !== "undefined" ? window : globalThis);
