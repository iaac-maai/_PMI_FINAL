"use strict";
// Route tests for POST /v1/information-intelligence/assess (Claude 11). Uses the delivered package read in place.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createBackend } = require("../server.js");
const ii = require("../src/information_intelligence.js");

const EX = path.join(ii.DEFAULT_PACKAGE_ROOT, "examples", "information_intelligence");
const packageAvailable = fs.existsSync(path.join(ii.DEFAULT_PACKAGE_ROOT, "pmi_information_intelligence", "engine.py")) && fs.existsSync(ii.DEFAULT_PYTHON);

const BLOCKED = "BLOCKED: needs the earlier Information Intelligence package, which was not transferred and whose rights are unresolved";

function withServer(fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ii-test-"));
  const srv = createBackend({ programmeStoreDir: path.join(tmp, "store") });
  return new Promise(function (resolve, reject) {
    srv.listen(0, "127.0.0.1", async function () {
      const port = srv.address().port;
      const post = async (body) => {
        const r = await fetch("http://127.0.0.1:" + port + "/v1/information-intelligence/assess", {
          method: "POST",
          headers: { Host: "127.0.0.1:" + port, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        return { status: r.status, body: await r.json() };
      };
      try { resolve(await fn(post)); } catch (e) { reject(e); } finally {
        srv.close();
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    });
  });
}

test("synthetic chain reproduces the package reference output", { skip: !packageAvailable && BLOCKED }, async () => {
  const changes = JSON.parse(fs.readFileSync(path.join(EX, "synthetic_changes.json"), "utf8"));
  const registers = JSON.parse(fs.readFileSync(path.join(EX, "synthetic_project_registers.json"), "utf8"));
  const expected = JSON.parse(fs.readFileSync(path.join(EX, "integration_expected_output.json"), "utf8"));
  await withServer(async (post) => {
    const r = await post({ changes, registers });
    assert.equal(r.status, 200);
    assert.equal(r.body.status, "ok");
    assert.deepStrictEqual(r.body.assessment, expected);
    assert.match(r.body.label, /NOT INDEPENDENTLY ENGINEERING-QUALIFIED/);
  });
});

test("missing registers are refused, not invented", { skip: !packageAvailable && BLOCKED }, async () => {
  const changes = JSON.parse(fs.readFileSync(path.join(EX, "synthetic_changes.json"), "utf8"));
  await withServer(async (post) => {
    const r = await post({ changes, registers: {} });
    assert.equal(r.status, 422);
    assert.equal(r.body.status, "invalid_input");
    assert.ok(r.body.errors.some((e) => /project_context/.test(e)));
  });
});

test("body without changes or registers objects is refused before the package runs", async () => {
  await withServer(async (post) => {
    const r = await post({ changes: "x" });
    assert.equal(r.status, 422);
    assert.equal(r.body.status, "invalid_input");
  });
});

test("unavailable interpreter reports unavailable and substitutes nothing", async () => {
  const out = await ii.runAssessment({ changes: {}, registers: {} }, {
    // The default package folder is not shipped inside Folder 93; without a package root the route stops earlier (PACKAGE_ROOT_MISSING).
    packageRoot: path.join(__dirname, "..", "vendor", "ii_r1"), python: path.join(os.tmpdir(), "no-such-python.exe") });
  assert.equal(out.httpStatus, 503);
  assert.equal(out.body.status, "unavailable");
  assert.equal(out.body.reason, "INTERPRETER_MISSING");
});
