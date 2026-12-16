"use strict";
// Builds the controlled SYNTHETIC responsible-authority fixture (SEQ_RESPONSIBLE_AUTHORITY_RECORD_CONTRACT_R01, Claude 4 owner).
// Every identity is fabricated: SYNTH-AUTH-*, SYNTH-ISSUER-*, SYNTH-VERIFIER-*. display_name carries the SYNTHETIC marker.
// Nothing here is real stakeholder authority, and nothing here is written to registry_production.json.
// Run directly to write responsible_authority_synthetic.json and its evidence file next to this script.
const fs = require("node:fs");
const path = require("node:path");
const R = require(path.join(__dirname, "..", "src", "responsible_authority.js"));

const EVIDENCE_TEXT = "SYNTHETIC evidence document (fabricated). Controlled verification fixture for responsible-authority records.\n";

function baseRecord() {
  const rec = {
    authority_id: "SYNTH-AUTH-0001",
    display_name: "SYNTHETIC reviewer (fabricated label)",
    role: "synthetic_reviewer",
    permitted_scope: ["hypothetical_fixture_only"],
    record_class: "synthetic",
    issued_by: "SYNTH-ISSUER-0001",
    issued_utc: "2026-12-13T00:00:00Z",
    verifier_id: "SYNTH-VERIFIER-0002",
    evidence_sha256: R.sha256Hex(EVIDENCE_TEXT),
    evidence_ref: "fixtures/responsible_authority_evidence_0001.txt",
    expires_utc: "2026-12-31T00:00:00Z",
    revoked: false,
    revoked_utc: null,
    custody_state: "REGISTERED",
    technical_verification: "VERIFIED",
    applicability_determination: "ESTABLISHED",
  };
  rec.record_sha256 = R.recordSha256(rec);
  return rec;
}

// Applies overrides, then recomputes record_sha256 so a negative case fails only on its own rule.
// Pass {rehash:false} in the overrides' sibling to keep a stale hash on purpose (hash tamper case).
function variant(overrides, opts) {
  const rec = Object.assign(baseRecord(), overrides);
  if (opts && opts.keepHash) return rec;
  Object.keys(rec).forEach(function (k) { if (rec[k] === undefined) delete rec[k]; });
  rec.record_sha256 = R.recordSha256(rec);
  return rec;
}

const NOW = "2026-12-14T08:00:00Z";

module.exports = { EVIDENCE_TEXT, NOW, baseRecord, variant };

if (require.main === module) {
  const dir = __dirname;
  fs.writeFileSync(path.join(dir, "responsible_authority_evidence_0001.txt"), EVIDENCE_TEXT, "utf8");
  const out = { contract: "pmi-seq-responsible-authority/1", synthetic: true, not_production: true,
    note: "Fabricated SYNTH- identities for controlled verification. Confers no authority.",
    evaluation_time_utc: NOW, records: [baseRecord()] };
  fs.writeFileSync(path.join(dir, "responsible_authority_synthetic.json"), JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log("wrote fixture; record_sha256", out.records[0].record_sha256);
}
