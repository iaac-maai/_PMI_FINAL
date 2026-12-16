"use strict";
// Controlled synthetic model-comparison view (read-only). Tests the hash gate, the scope labels and the HTTP route.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { createBackend, modelComparisonR05View, R05_RESULT_SHA256 } = require(path.join(__dirname, "..", "server.js"));

const REAL = process.env.PMI_TEST_R05_RESULT || "";

// The controlled R05 result is restricted and stays on the machine that produced it. Only this one check needs its exact bytes.
const HAVE_REAL = (REAL !== "" && fs.existsSync(REAL));
test("the stored controlled synthetic result passes the hash gate and the adapter", { skip: !HAVE_REAL && "BLOCKED: the restricted R05 result is kept only on the machine that produced it" }, () => {
  const r = modelComparisonR05View(REAL);
  assert.equal(r.status, "ok");
  assert.equal(r.result_sha256, R05_RESULT_SHA256);
  assert.equal(r.scope, "controlled_synthetic_invented_project");
  assert.equal(r.not_real_project, true);
  assert.match(r.view.qualification, /controlled synthetic/);
});

test("an altered copy is refused RESULT_HASH_MISMATCH and carries no view", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r05view-"));
  const copy = path.join(dir, "result_r05.json");
  fs.writeFileSync(copy, (HAVE_REAL ? fs.readFileSync(REAL, "utf8") : JSON.stringify({ status: "ok" })) + " ", "utf8"); // any other bytes
  try {
    const r = modelComparisonR05View(copy);
    assert.equal(r.status, "refused");
    assert.equal(r.reason, "RESULT_HASH_MISMATCH");
    assert.equal(r.view, undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a missing file is unavailable RESULT_NOT_FOUND", () => {
  const r = modelComparisonR05View(path.join(os.tmpdir(), "no-such-r05-result.json"));
  assert.equal(r.status, "unavailable");
  assert.equal(r.reason, "RESULT_NOT_FOUND");
});

test("HTTP: display_permitted is false on every reply; a non-loopback Host is refused 403", async () => {
  const server = createBackend({});
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  const port = server.address().port;
  const url = "http://127.0.0.1:" + port + "/v1/model-comparison/r05-controlled-synthetic";
  try {
    const ok = await fetch(url, { method: "GET", headers: { Host: "127.0.0.1:" + port } });
    const okJ = await ok.json();
    assert.equal(okJ.display_permitted, false);
    // fetch does not let a script set Host, so send the non-loopback Host with node:http.
    const bad = await new Promise(function (resolve, reject) {
      const req = require("node:http").get({ host: "127.0.0.1", port: port, path: "/v1/model-comparison/r05-controlled-synthetic", headers: { Host: "evil.example:" + port } }, function (res) {
        let data = ""; res.on("data", function (c) { data += c; }); res.on("end", function () { resolve({ status: res.statusCode, body: JSON.parse(data) }); });
      });
      req.on("error", reject);
    });
    assert.equal(bad.status, 403);
    // The server-wide host check runs before the routes; it refuses first. Its wording is not pinned here.
    assert.equal(typeof bad.body.error, "string");
  } finally { await new Promise(function (r) { server.close(r); }); }
});

test("HTTP: GET returns the view; POST is refused 405", async () => {
  const server = createBackend({});
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  const port = server.address().port;
  const url = "http://127.0.0.1:" + port + "/v1/model-comparison/r05-controlled-synthetic";
  try {
    const g = await fetch(url, { method: "GET", headers: { Host: "127.0.0.1:" + port } });
    assert.equal(g.status, 200);
    const j = await g.json();
    if (HAVE_REAL) {
      assert.equal(j.status, "ok");
      assert.equal(j.result_sha256, R05_RESULT_SHA256);
    } else {
      assert.equal(j.status, "unavailable");
      assert.equal(j.reason, "RESULT_NOT_FOUND");
      assert.equal(j.view, undefined); // absent is reported as absent; nothing is substituted
    }
    const p = await fetch(url, { method: "POST", headers: { "content-type": "application/json", Host: "127.0.0.1:" + port }, body: "{}" });
    assert.equal(p.status, 405);
  } finally { await new Promise(function (r) { server.close(r); }); }
});
