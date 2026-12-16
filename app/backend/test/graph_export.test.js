"use strict";
// Route tests for POST /v1/information-intelligence/graph (Claude 11). Uses the vendored exporter (not modified).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createBackend } = require("../server.js");
const ge = require("../src/graph_export.js");
const ii = require("../src/information_intelligence.js");

const EX = path.join(ge.DEFAULT_PACKAGE_ROOT, "examples", "graph");
const packageAvailable = fs.existsSync(path.join(ge.DEFAULT_PACKAGE_ROOT, "pmi_graph_intelligence", "builder.py")) && fs.existsSync(process.env.PMI_GRAPH_PYTHON || ii.DEFAULT_PYTHON); // same choice as graph_export.js
const SKIP = !packageAvailable && "vendored exporter or interpreter not present";

function withServer(fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "graph-test-"));
  const srv = createBackend({ programmeStoreDir: path.join(tmp, "store") });
  return new Promise(function (resolve, reject) {
    srv.listen(0, "127.0.0.1", async function () {
      const port = srv.address().port;
      const post = async (body, raw) => {
        const r = await fetch("http://127.0.0.1:" + port + "/v1/information-intelligence/graph", {
          method: "POST",
          headers: { Host: "127.0.0.1:" + port, "Content-Type": "application/json" },
          body: raw !== undefined ? raw : JSON.stringify(body),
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

test("synthetic assessment reproduces the exporter's committed graph", { skip: SKIP }, async () => {
  const assessment = JSON.parse(fs.readFileSync(path.join(EX, "synthetic_full_assessment.json"), "utf8"));
  const expected = JSON.parse(fs.readFileSync(path.join(EX, "synthetic_full_assessment_graph_expected.json"), "utf8"));
  await withServer(async (post) => {
    const r = await post({ assessment });
    assert.equal(r.status, 200);
    assert.equal(r.body.status, "ok");
    assert.deepStrictEqual(r.body.graph, expected);
    assert.equal(r.body.label, ge.GRAPH_LABEL);
    assert.match(r.body.label, /NOT A TRAINED GNN/);
  });
});

test("body without an assessment object is refused before the exporter runs", async () => {
  await withServer(async (post) => {
    const r1 = await post({});
    assert.equal(r1.status, 422);
    assert.equal(r1.body.status, "invalid_input");
    const r2 = await post({ assessment: [] });
    assert.equal(r2.status, 422);
  });
});

test("invalid JSON is refused with 400", async () => {
  await withServer(async (post) => {
    const r = await post(null, "{not json");
    assert.equal(r.status, 400);
  });
});

test("wrong source schema is refused, not converted", { skip: SKIP }, async () => {
  await withServer(async (post) => {
    const r = await post({ assessment: { schema_version: "wrong/0.0.0" } });
    assert.equal(r.status, 422);
    assert.equal(r.body.status, "invalid_input");
    assert.ok(r.body.errors.length > 0);
  });
});

test("missing package root is reported as unavailable, nothing substituted", async () => {
  const out = await ge.runGraphExport({}, { packageRoot: path.join(os.tmpdir(), "no-such-graph-package-root") });
  assert.equal(out.httpStatus, 503);
  assert.equal(out.body.status, "unavailable");
  assert.equal(out.body.reason, "PACKAGE_ROOT_MISSING");
  assert.equal(out.body.label, "NOT ASSESSED");
});
