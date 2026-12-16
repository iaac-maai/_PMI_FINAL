"use strict";
// Isolated ingestion and persistence tests (Claude 11). Temporary store directories; no engine is run.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
const crypto = require("node:crypto");
const S = require(path.join(__dirname, "..", "src", "ifc_store.js"));

function ifcText(schema, projectGuid, extra) {
  return [
    "ISO-10303-21;", "HEADER;", "FILE_SCHEMA(('" + (schema || "IFC4") + "'));", "ENDSEC;", "DATA;",
    "#1=IFCPROJECT('" + (projectGuid || "0STO4akPrJMfr9CvOv6O2I") + "',$,$,$,$,$,$,$,$);",
    extra || "", "ENDSEC;", "END-ISO-10303-21;", "",
  ].join("\n");
}
function tmpStore() { return fs.mkdtempSync(path.join(os.tmpdir(), "pmi-ifc-")); }
const BASE = Buffer.from(ifcText("IFC4", "0STO4akPrJMfr9CvOv6O2I", "#2=IFCWALL('W1',$,$,$,$,$,$,$,$);"), "latin1");
const REV = Buffer.from(ifcText("IFC4", "0STO4akPrJMfr9CvOv6O2I", "#2=IFCWALL('W1',$,$,$,$,$,$,$,$);\n#3=IFCWALL('W2',$,$,$,$,$,$,$,$);"), "latin1");

test("valid baseline is stored; original bytes preserved under their SHA-256; history seq 1", function () {
  const dir = tmpStore();
  const r = S.storeRevision(dir, { project_id: "P1", role: "baseline", filename: "base.ifc", bytes: BASE }, "2026-12-13T10:00:00Z");
  assert.equal(r.ok, true);
  assert.equal(r.revision.seq, 1);
  assert.equal(r.revision.file_sha256, crypto.createHash("sha256").update(BASE).digest("hex"));
  assert.equal(r.revision.parent_file_sha256, null);
  assert.equal(r.revision.engine_revision_id, null);
  const stored = fs.readFileSync(path.join(dir, "P1", "objects", r.revision.file_sha256 + ".ifc"));
  assert.ok(stored.equals(BASE), "stored bytes are exactly the uploaded bytes");
});

test("revised upload without a baseline is refused BASELINE_REQUIRED (422)", function () {
  const r = S.storeRevision(tmpStore(), { project_id: "P2", role: "revised", filename: "rev.ifc", bytes: REV }, "t");
  assert.deepEqual([r.ok, r.status, r.reason_code], [false, 422, "BASELINE_REQUIRED"]);
});

test("revised upload links to the latest baseline as parent; history has both", function () {
  const dir = tmpStore();
  const b = S.storeRevision(dir, { project_id: "P3", role: "baseline", filename: "base.ifc", bytes: BASE }, "t1");
  const v = S.storeRevision(dir, { project_id: "P3", role: "revised", filename: "rev.ifc", bytes: REV }, "t2");
  assert.equal(v.ok, true);
  assert.equal(v.revision.parent_file_sha256, b.revision.file_sha256);
  assert.equal(v.revision.seq, 2);
  const h = S.listRevisions(dir, "P3").history;
  assert.equal(h.revisions.length, 2);
  assert.equal(h.schema, "pmi-ifc-revisions/1");
});

test("invalid inputs are refused with closed reason codes", function () {
  const dir = tmpStore();
  const cases = [
    [Buffer.alloc(0), "IFC_EMPTY"],
    [Buffer.from("not a step file"), "IFC_HEADER_INVALID"],
    [Buffer.from("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nEND-ISO-10303-21;\n"), "IFC_SCHEMA_NOT_FOUND"],
    [Buffer.from(ifcText("IFC4").replace("ENDSEC;\nEND-ISO-10303-21;", "")), "IFC_TRUNCATED"],
    [Buffer.from("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n"), "IFC_PROJECT_NOT_FOUND"],
  ];
  for (const [bytes, code] of cases) {
    const r = S.storeRevision(dir, { project_id: "P4", role: "baseline", filename: "x.ifc", bytes: bytes }, "t");
    assert.equal(r.ok, false, code);
    assert.equal(r.status, 422);
    assert.equal(r.reason_code, code);
  }
  assert.equal(fs.existsSync(path.join(dir, "P4", "revisions.json")), false, "refused uploads write no history");
});

test("oversized upload is refused IFC_TOO_LARGE", function () {
  const big = Buffer.alloc(S.MAX_IFC_BYTES + 1, 0x20);
  const r = S.storeRevision(tmpStore(), { project_id: "P5", role: "baseline", filename: "big.ifc", bytes: big }, "t");
  assert.equal(r.reason_code, "IFC_TOO_LARGE");
});

test("malformed parameters are refused with 400 codes", function () {
  const dir = tmpStore();
  assert.equal(S.storeRevision(dir, { project_id: "../escape", role: "baseline", filename: "a.ifc", bytes: BASE }, "t").reason_code, "PROJECT_ID_INVALID");
  assert.equal(S.storeRevision(dir, { project_id: "P6", role: "approved", filename: "a.ifc", bytes: BASE }, "t").reason_code, "ROLE_INVALID");
  assert.equal(S.storeRevision(dir, { project_id: "P6", role: "baseline", filename: "", bytes: BASE }, "t").reason_code, "FILENAME_INVALID");
  assert.equal(S.storeRevision(dir, { project_id: "P6", role: "baseline", filename: "a\u0001.ifc", bytes: BASE }, "t").reason_code, "FILENAME_INVALID");
  assert.equal(S.storeRevision(dir, { project_id: "P6", role: "baseline", filename: "a".repeat(256), bytes: BASE }, "t").reason_code, "FILENAME_INVALID");
  assert.equal(S.storeRevision(dir, { project_id: "P6", role: "baseline", filename: "C:\\dir\\sub\\model.ifc", bytes: BASE }, "t").revision.original_filename, "model.ifc");
});

test("schema or project mismatch against the baseline is refused", function () {
  const dir = tmpStore();
  S.storeRevision(dir, { project_id: "P7", role: "baseline", filename: "b.ifc", bytes: BASE }, "t");
  const wrongSchema = Buffer.from(ifcText("IFC2X3", "0STO4akPrJMfr9CvOv6O2I"), "latin1");
  const wrongProject = Buffer.from(ifcText("IFC4", "OTHERPROJECTGUID00000"), "latin1");
  assert.equal(S.storeRevision(dir, { project_id: "P7", role: "revised", filename: "r.ifc", bytes: wrongSchema }, "t").reason_code, "SCHEMA_MISMATCH");
  assert.equal(S.storeRevision(dir, { project_id: "P7", role: "revised", filename: "r.ifc", bytes: wrongProject }, "t").reason_code, "PROJECT_MISMATCH");
});

test("identical bytes to the current revision return the existing revision (D1) and write an audit line", function () {
  const dir = tmpStore();
  S.storeRevision(dir, { project_id: "P8", role: "baseline", filename: "a.ifc", bytes: BASE, uploader: "tester" }, "t1");
  const d = S.storeRevision(dir, { project_id: "P8", role: "baseline", filename: "a-copy.ifc", bytes: BASE, uploader: "tester" }, "t2");
  assert.equal(d.duplicate, true);
  assert.equal(fs.readdirSync(path.join(dir, "P8", "objects")).length, 1);
  assert.equal(S.listRevisions(dir, "P8").history.revisions.length, 1);
  const audit = fs.readFileSync(path.join(dir, "P8", "upload_attempts.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(audit[0].outcome, "DUPLICATE_CONTENT");
  assert.equal(audit[0].project_id, "P8");
  assert.equal(audit[0].uploader, "tester");
  assert.equal(audit[0].attempt_utc, "t2");
  assert.equal(audit[0].matched_revision_id, "REV-0001");
});

test("a held revisions.lock refuses the upload with STORE_BUSY and leaves history unchanged", function () {
  const dir = tmpStore();
  S.storeRevision(dir, { project_id: "P9", role: "baseline", filename: "b.ifc", bytes: BASE }, "t1");
  fs.writeFileSync(path.join(dir, "P9", "revisions.lock"), "held");
  const r = S.storeRevision(dir, { project_id: "P9", role: "revised", filename: "r.ifc", bytes: REV }, "t2");
  assert.equal(r.ok, false);
  assert.equal(r.reason_code, "STORE_BUSY");
  assert.equal(S.listRevisions(dir, "P9").history.revisions.length, 1);
  fs.unlinkSync(path.join(dir, "P9", "revisions.lock"));
});

test("concurrent uploads from separate processes allocate unique sequence numbers and lose no revision", function (t, done) {
  const { execFile } = require("node:child_process");
  const dir = tmpStore();
  S.storeRevision(dir, { project_id: "P10", role: "baseline", filename: "b.ifc", bytes: BASE }, "t0");
  const modPath = path.join(__dirname, "..", "src", "ifc_store.js");
  const worker = [
    "const S=require(" + JSON.stringify(modPath) + ");",
    "const b=Buffer.from(process.argv[3],'base64');",
    "const out=[];for(let i=0;i<8;i++){const r=S.storeRevision(process.argv[2],{project_id:'P10',role:'revised',filename:'r.ifc',bytes:Buffer.from(b.toString('latin1').replace('DATA;','DATA;\\n#9'+i+process.pid+'=IFCWALL(\\'X\\',$,$,$,$,$,$,$,$);'),'latin1')},'t'+i);out.push(r.ok?(r.duplicate?'DUPLICATE_CONTENT':'ok'):r.reason_code);}",
    "console.log(JSON.stringify(out));",
  ].join("\n");
  const wf = path.join(dir, "worker.js");
  fs.writeFileSync(wf, worker);
  const b64 = REV.toString("base64");
  let pending = 3, results = [];
  for (let p = 0; p < 3; p++) {
    execFile(process.execPath, [wf, dir, b64], function (err, stdout) {
      if (err) return done(err);
      results = results.concat(JSON.parse(stdout));
      if (--pending === 0) {
        const h = S.listRevisions(dir, "P10").history.revisions;
        const seqs = h.map(function (r) { return r.seq; });
        assert.equal(new Set(seqs).size, seqs.length, "duplicate sequence numbers");
        assert.deepEqual(seqs, seqs.map(function (_, i) { return i + 1; }));
        const okCount = results.filter(function (x) { return x === "ok"; }).length;
        assert.equal(h.length, 1 + okCount, "a stored revision was lost");
        const allowed = ["ok", "STORE_BUSY", "STORE_CHANGED_RETRY", "DUPLICATE_CONTENT"];
        assert.deepEqual(results.filter(function (x) { return allowed.indexOf(x) < 0; }), [], "unexpected outcomes");
        assert.equal(fs.existsSync(path.join(dir, "P10", "revisions.lock")), false);
        done();
      }
    });
  }
});

test("listRevisions rejects an invalid project id", function () {
  assert.equal(S.listRevisions(tmpStore(), "..").reason_code, "PROJECT_ID_INVALID");
});
