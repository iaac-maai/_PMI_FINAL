"use strict";
// Tests for the bounded environmental ingest (R02, Claude 11). Synthetic fixtures only. No engine is run; no DEMO-01 artifact is read.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const imp = require("../src/environmental_import.js");

const H = (s) => crypto.createHash("sha256").update(s).digest("hex");
const APP_HASH_B = H("app-baseline"), APP_HASH_R = H("app-revised");
const RES_HASH_B = H("res-baseline"), RES_HASH_R = H("res-revised");

function fixture(opts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "envimp-"));
  const response = {
    assessment_id: "EIA-SYNTH-0001",
    project_id: "PMI-CONTROLLED-INTEGRATED-DEMO-01",
    baseline_revision_id: "REV-SF-BASE",
    revised_revision_id: "REV-SF-REV",
    assessment_status: "PARTIAL",
    comparison: { status: "NOT_COMPARABLE", reasons: ["synthetic"] },
    missing_information: [{ code: "MISSING_QUANTITY", material_id: "REINFORCEMENT", message: "synthetic" }],
    module_version: "1.1.0-rc.2",
    material_contributions: [],
  };
  const files = [];
  const names = [
    ["ALTERNATIVE_A_X/e02_body.json", "ALTERNATIVE_A", "{}"],
    ["ALTERNATIVE_A_X/e02_response.json", "ALTERNATIVE_A", JSON.stringify(response)],
    ["ALTERNATIVE_A_X/assessment_index.json", "ALTERNATIVE_A", "{}"],
    ["ALTERNATIVE_A_X/quantity_evidence.json", "ALTERNATIVE_A", "{}"],
    ["ALTERNATIVE_B_X/e02_body.json", "ALTERNATIVE_B", "{}"],
    ["ALTERNATIVE_B_X/e02_response.json", "ALTERNATIVE_B", "{\"assessment_id\":\"EIA-SYNTH-0002\"}"],
    ["ALTERNATIVE_B_X/assessment_index.json", "ALTERNATIVE_B", "{}"],
    ["ALTERNATIVE_B_X/quantity_evidence.json", "ALTERNATIVE_B", "{}"],
  ];
  for (const [p, role, text] of names) {
    const abs = path.join(dir, p);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
    files.push({ path: p, role: role, sha256: H(text) });
  }
  const manifest = { files: files, designated_alternative: opts && opts.designated !== undefined ? opts.designated : "ALTERNATIVE_A" };
  const correspondence = {
    research_project_id: "PMI-CONTROLLED-INTEGRATED-DEMO-01",
    application_project_id: "Pmxm3j79n2j",
    verified_by: "test", verified_on: "2026-12-13",
    revisions: {
      baseline: { research_revision_id: "REV-SF-BASE", application_revision_id: "REV-0001", research_file_sha256: RES_HASH_B, application_file_sha256: APP_HASH_B },
      revised: { research_revision_id: "REV-SF-REV", application_revision_id: "REV-0002", research_file_sha256: RES_HASH_R, application_file_sha256: APP_HASH_R },
    },
  };
  const storeRevisions = [
    { revision_id: "REV-0001", role: "baseline", file_sha256: APP_HASH_B },
    { revision_id: "REV-0002", role: "revised", file_sha256: APP_HASH_R },
  ];
  return { dir: dir, manifest: manifest, correspondence: correspondence, storeRevisions: storeRevisions, storeDir: path.join(dir, "store"), response: response };
}

function base(f, over) {
  return Object.assign({ manifest: f.manifest, correspondence: f.correspondence, artifactsDir: f.dir, storeRevisions: f.storeRevisions, storeDir: f.storeDir }, over || {});
}

test("refuses without an authorised manifest", () => {
  const f = fixture();
  assert.equal(imp.planImport(base(f, { manifest: null })).refusal, "MANIFEST_MISSING");
});

test("refuses without a verified correspondence record", () => {
  const f = fixture();
  assert.equal(imp.planImport(base(f, { correspondence: null })).refusal, "CORRESPONDENCE_MISSING");
  const c = Object.assign({}, f.correspondence, { verified_by: undefined });
  assert.equal(imp.planImport(base(f, { correspondence: c })).refusal, "CORRESPONDENCE_NOT_VERIFIED");
});

test("refuses when no alternative is designated (no silent selection)", () => {
  const f = fixture({ designated: null });
  assert.equal(imp.planImport(base(f)).refusal, "ALTERNATIVE_NOT_DESIGNATED");
});

test("refuses a file whose hash differs from the manifest", () => {
  const f = fixture();
  fs.writeFileSync(path.join(f.dir, "ALTERNATIVE_A_X/e02_response.json"), "tampered");
  assert.equal(imp.planImport(base(f)).refusal, "ARTIFACT_HASH_MISMATCH");
});

test("refuses when application hashes do not match the stored revisions", () => {
  const f = fixture();
  const sr = [{ revision_id: "REV-0001", role: "baseline", file_sha256: H("other") }, f.storeRevisions[1]];
  assert.equal(imp.planImport(base(f, { storeRevisions: sr })).refusal, "APPLICATION_HASH_MISMATCH");
});

test("refuses labels alone: response identity must match the research correspondence", () => {
  const f = fixture();
  const c = JSON.parse(JSON.stringify(f.correspondence));
  c.research_project_id = "SOME-OTHER-PROJECT";
  assert.equal(imp.planImport(base(f, { correspondence: c })).refusal, "RESEARCH_PROJECT_MISMATCH");
});

test("happy path stores the designated response unchanged, marked IMPORTED, write-once", () => {
  const f = fixture();
  const first = imp.runImport(base(f));
  assert.equal(first.ok, true);
  assert.equal(first.stored, "new");
  const rec = JSON.parse(fs.readFileSync(first.file, "utf8"));
  assert.equal(rec.envelope.provenance, "IMPORTED_PREVIOUSLY_COMPUTED");
  assert.equal(rec.envelope.display_state, "NOT_AUTHORIZED");
  assert.equal(rec.envelope.designated_alternative, "ALTERNATIVE_A");
  assert.equal(rec.application_binding.project_id, "Pmxm3j79n2j");
  assert.equal(rec.application_binding.baseline_revision_id, "REV-0001");
  assert.equal(rec.research_identity.project_id, "PMI-CONTROLLED-INTEGRATED-DEMO-01");
  assert.deepEqual(rec.response, f.response, "response must be stored as delivered");
  assert.equal(rec.response.assessment_status, "PARTIAL");
  assert.equal(rec.response.comparison.status, "NOT_COMPARABLE");
  const again = imp.runImport(base(f));
  assert.equal(again.stored, "unchanged");
});

test("alternative B is never stored when A is designated (no combination)", () => {
  const f = fixture();
  imp.runImport(base(f));
  assert.equal(fs.existsSync(path.join(f.storeDir, "EIA-SYNTH-0002.json")), false);
});
