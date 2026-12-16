/*
 * Demonstration baseline loader (Claude 11), per PMI-LEAD-20261212-GANTT-FINAL-02 section 1 and the pre-load
 * identity record SEQ_CONNECTED_R01C\R01C_DEMONSTRATION_BASELINE_IDENTITY_RECORD.md.
 *
 * Registers FX-SEQ-TC-01 as a HYPOTHETICAL — NOT APPROVED demonstration baseline in the backend programme store.
 * It is not computational qualification, engineering approval, or real-project authorisation.
 *
 * - Reads the source fixture read-only and checks its byte count and SHA-256 before use.
 * - Copies the source byte-for-byte into <store>/source/ so the original is never modified.
 * - Builds the programme body as fixture.baseline_programme plus the top-level fixture.basis (the engine reads
 *   programme.basis). The label and status are kept in the store wrapper, outside the digested body.
 * - Refuses to overwrite an existing baseline with different content.
 * - Reads the record back through makeStore().loadBase(), which checks the digest, and reports the result.
 *
 * Usage: node src/load_demo_baseline.js [storeDir]
 */
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { programmeDigest, makeStore } = require("./programme_edit.js");

const SOURCE = process.env.PMI_DEMO_BASELINE_SOURCE || "";
const SOURCE_SHA256 = "2fe325547308b3fbea52d76b4ea1e99122b463062c98bb52171757710ca26492";
const SOURCE_BYTES = 12804;
const LABEL = "HYPOTHETICAL — NOT APPROVED";
const DEFAULT_STORE = path.join(__dirname, "..", "data", "store");

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function main() {
  const storeDir = path.resolve(process.argv[2] || DEFAULT_STORE);
  const raw = fs.readFileSync(SOURCE); // read-only
  if (raw.length !== SOURCE_BYTES) throw new Error("source byte count mismatch: " + raw.length);
  const sha = sha256Buffer(raw);
  if (sha !== SOURCE_SHA256) throw new Error("source SHA-256 mismatch: " + sha);

  const fixture = JSON.parse(raw.toString("utf8"));
  if (fixture.fixture_id !== "FX-SEQ-TC-01") throw new Error("unexpected fixture_id");
  if (fixture.scope !== "hypothetical_fixture_only" || fixture.real_project_eligible !== false) {
    throw new Error("fixture scope is not hypothetical_fixture_only");
  }

  const programme = Object.assign({}, fixture.baseline_programme, { basis: fixture.basis });
  const digest = programmeDigest(programme);

  const sourceCopyDir = path.join(storeDir, "source");
  const sourceCopy = path.join(sourceCopyDir, SOURCE_SHA256 + ".json");
  const programmesDir = path.join(storeDir, "programmes");
  const recordFile = path.join(programmesDir, digest + ".json");
  fs.mkdirSync(sourceCopyDir, { recursive: true });
  fs.mkdirSync(programmesDir, { recursive: true });

  if (!fs.existsSync(sourceCopy)) fs.writeFileSync(sourceCopy, raw); // byte-identical copy
  else if (!fs.readFileSync(sourceCopy).equals(raw)) throw new Error("existing source copy differs");

  const record = {
    record_type: "demonstration_baseline",
    label: LABEL,
    status: "controlled_hypothetical_demonstration",
    fixture_id: "FX-SEQ-TC-01",
    programme_id: programme.programme_id,
    project_id: fixture.project_id,
    revisions: fixture.revisions.map((r) => r.revision_id),
    source_path: SOURCE,
    source_copy_path: sourceCopy,
    source_sha256: SOURCE_SHA256,
    source_bytes: SOURCE_BYTES,
    programme_sha256: digest,
    qualification_reference: "UNAVAILABLE",
    evidence_scope: fixture.scope,
    real_project_eligible: false,
    approvals: { total: fixture.approval_snapshot.rows.length, pending: fixture.approval_snapshot.rows.filter((r) => r.status === "PENDING").length },
    registered_at_utc: new Date().toISOString(),
    assumptions: {
      calendar_id: "CAL-UTC-01",
      timezone: "UTC",
      basis: fixture.basis,
      resources: fixture.baseline_programme.resources,
      note: "Fixture-level test activities. Not a real construction programme. No SET-OUT or PLACE-COMPACT activity.",
    },
    programme: programme,
  };
  const text = JSON.stringify(record, null, 2);
  if (fs.existsSync(recordFile)) {
    if (fs.readFileSync(recordFile, "utf8") !== text) throw new Error("baseline exists with different content: " + digest);
    console.log("already registered, identical content: " + digest);
  } else {
    fs.writeFileSync(recordFile, text, "utf8");
    console.log("registered: " + digest);
  }

  // Read back through the store's own integrity check.
  const store = makeStore(storeDir, null);
  const loaded = store.loadBase(digest);
  if (!loaded) throw new Error("read-back failed the store integrity check");
  console.log(JSON.stringify({
    label: LABEL,
    programme_id: programme.programme_id,
    programme_sha256: digest,
    source_sha256: SOURCE_SHA256,
    source_bytes: SOURCE_BYTES,
    registered_record: recordFile,
    registered_at_utc: JSON.parse(fs.readFileSync(recordFile, "utf8")).registered_at_utc,
    read_back: "ok",
  }, null, 2));
}

main();
