"use strict";
// Tests for the IFC4 single-revision mesh branch (P0 correction, Claude 11 integration). Uses a STUB runner that only echoes
// the file identity. It does not exercise any geometry engine and does not read the DEMO-01 or Multistorey fixtures.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const ifcStore = require("../src/ifc_store.js");

const PY = process.env.PMI_COMPARE_PYTHON || "python";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

function setup(schema) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ifc4mesh-"));
  const project = "MESHTEST" + schema;
  const pdir = path.join(dir, project);
  fs.mkdirSync(path.join(pdir, "objects"), { recursive: true });
  const bytes = Buffer.from("ISO-10303-21; synthetic " + schema + " identity probe\n");
  const h = sha(bytes);
  fs.writeFileSync(path.join(pdir, "objects", h + ".ifc"), bytes);
  fs.writeFileSync(path.join(pdir, "revisions.json"), JSON.stringify({
    schema: "pmi-ifc-revisions/1", project_id: project,
    revisions: [{ seq: 1, revision_id: "REV-0001", role: "baseline", file_sha256: h, ifc_schema: schema }],
  }));
  // Stub runner: prints the same identity the real runner must print (sha256 of the object it was given).
  const stub = path.join(dir, "stub_runner.py");
  fs.writeFileSync(stub, [
    "import sys, hashlib, json",
    "data = open(sys.argv[1], 'rb').read()",
    "print(json.dumps({'sha256': hashlib.sha256(data).hexdigest(), 'elements': 1, 'geometry_failures': 0, 'triangles': 0, 'meshes': []}))",
  ].join("\n"));
  return { dir, project, stub, h, store: dir };
}

test("IFC4 without a configured runner stays refused as SCHEMA_UNSUPPORTED (fail closed)", async () => {
  const s = setup("IFC4");
  const r = await ifcStore.revisionMesh(s.store, s.project, "REV-0001", { python: PY, runner: s.stub, engineDir: s.dir });
  assert.equal(r.ok, false);
  assert.equal(r.status, 422);
  assert.equal(r.reason_code, "SCHEMA_UNSUPPORTED");
});

test("IFC4 with a configured runner returns the revision identity (stub runner)", async () => {
  const s = setup("IFC4");
  const r = await ifcStore.revisionMesh(s.store, s.project, "REV-0001", { python: PY, runner: s.stub, engineDir: s.dir, ifc4Runner: s.stub, ifc4EngineDir: s.dir });
  assert.equal(r.ok, true);
  assert.equal(r.record.file_sha256, s.h);
  assert.equal(r.record.scope, "visualisation_only");
});

test("IFC4 runner with a wrong pinned hash is refused (RUNNER_IDENTITY_MISMATCH)", async () => {
  const s = setup("IFC4");
  const r = await ifcStore.revisionMesh(s.store, s.project, "REV-0001", { python: PY, runner: s.stub, engineDir: s.dir, ifc4Runner: s.stub, ifc4EngineDir: s.dir, ifc4RunnerSha256: "0".repeat(64) });
  assert.equal(r.ok, false);
  assert.equal(r.reason_code, "RUNNER_IDENTITY_MISMATCH");
});

test("IFC4 runner with the correct pinned hash is accepted", async () => {
  const s = setup("IFC4");
  const pin = sha(fs.readFileSync(s.stub));
  const r = await ifcStore.revisionMesh(s.store, s.project, "REV-0001", { python: PY, runner: s.stub, engineDir: s.dir, ifc4Runner: s.stub, ifc4EngineDir: s.dir, ifc4RunnerSha256: pin });
  assert.equal(r.ok, true);
});

test("IFC2X3 still uses the existing runner, not the IFC4 one", async () => {
  const s = setup("IFC2X3");
  const r = await ifcStore.revisionMesh(s.store, s.project, "REV-0001", { python: PY, runner: s.stub, engineDir: s.dir });
  assert.equal(r.ok, true);
});

test("unknown schema is refused even with an IFC4 runner configured", async () => {
  const s = setup("IFC4X3");
  const r = await ifcStore.revisionMesh(s.store, s.project, "REV-0001", { python: PY, runner: s.stub, engineDir: s.dir, ifc4Runner: s.stub, ifc4EngineDir: s.dir });
  assert.equal(r.reason_code, "SCHEMA_UNSUPPORTED");
});

function exitingStub(dir, code) {
  const p = path.join(dir, "exit_" + code + ".py");
  fs.writeFileSync(p, "import sys\nsys.exit(" + code + ")\n");
  return p;
}

test("IFC4 runner exit 2 maps to 422 INPUT_REFUSED", async () => {
  const s = setup("IFC4");
  const r = await ifcStore.revisionMesh(s.store, s.project, "REV-0001", { python: PY, runner: s.stub, engineDir: s.dir, ifc4Runner: exitingStub(s.dir, 2), ifc4EngineDir: s.dir });
  assert.equal(r.ok, false);
  assert.equal(r.status, 422);
  assert.equal(r.reason_code, "INPUT_REFUSED");
});

test("IFC4 runner exit 3 maps to 500 (internal or pin failure)", async () => {
  const s = setup("IFC4");
  const r = await ifcStore.revisionMesh(s.store, s.project, "REV-0001", { python: PY, runner: s.stub, engineDir: s.dir, ifc4Runner: exitingStub(s.dir, 3), ifc4EngineDir: s.dir });
  assert.equal(r.ok, false);
  assert.equal(r.status, 500);
});

test("IFC4 with a runner but no worker directory stays refused as SCHEMA_UNSUPPORTED", async () => {
  const s = setup("IFC4");
  const r = await ifcStore.revisionMesh(s.store, s.project, "REV-0001", { python: PY, runner: s.stub, engineDir: s.dir, ifc4Runner: s.stub });
  assert.equal(r.reason_code, "SCHEMA_UNSUPPORTED");
});
