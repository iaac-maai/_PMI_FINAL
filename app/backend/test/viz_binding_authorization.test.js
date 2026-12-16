"use strict";
// Regression tests for the R05 binding route authorization gate (lead correction 2026-12-13).
// Runs against a TEMPORARY copy of backend, viz_r05 and frontend. Never writes into the 49 or 50 trees.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");

const SRC_TREE = path.join(__dirname, "..", "..");
const SRC_BACKEND = path.join(SRC_TREE, "backend");
const PROD_PORT = 18831;
const TEST_PORT = 18832;
const TEST_ENV_ID = "TEST-E1";

let tmp, children = [], prodBase, testBase;

function sha256(file) { return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"); }

function startServer(port, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["server.js"], {
      cwd: path.join(tmp, "backend"),
      env: Object.assign({}, process.env, { PMI_BACKEND_PORT: String(port), PMI_FRONTEND_ROOT: path.join(tmp, "frontend") }, env),
      stdio: ["ignore", "pipe", "pipe"],
    });
    children.push(child);
    let out = "";
    const timer = setTimeout(() => reject(new Error("server did not start: " + out)), 8000);
    child.stdout.on("data", (d) => { out += d; if (out.includes("listening")) { clearTimeout(timer); resolve(child); } });
    child.stderr.on("data", (d) => { out += d; });
    child.on("exit", (code) => { clearTimeout(timer); reject(new Error("server exited " + code + ": " + out)); });
  });
}

async function getBinding(port) {
  const res = await fetch("http://127.0.0.1:" + port + "/v1/viz/r05/binding");
  const body = await res.json();
  return { code: res.status, body, display: body.display_permitted === true && body.binding && body.binding.display_permitted === true };
}

function writeRegister(obj) {
  fs.writeFileSync(path.join(tmp, "viz_r05", "display_register.json"), JSON.stringify(obj, null, 2), "utf8");
}

function baseProd() {
  return Object.assign({}, prodBase, { authorization_class: "PRODUCTION_ACCEPTED", environment: "production",
    production_release_id: "R05-VIZ-A5-2026-12-13", final_register_accepted: true });
}
function baseTest() {
  const t = Object.assign({}, testBase, { authorization_class: "TEST_ISOLATED", environment: "isolated-test", test_environment_id: TEST_ENV_ID, final_register_accepted: true });
  delete t.production_release_id;
  return t;
}

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-authz-"));
  const skip = (p) => !/[\\/](data|runtime|test|node_modules)([\\/]|$)/.test(p);
  fs.cpSync(SRC_BACKEND, path.join(tmp, "backend"), { recursive: true, filter: skip });
  fs.cpSync(path.join(SRC_TREE, "viz_r05"), path.join(tmp, "viz_r05"), { recursive: true });
  for (const dir of ["registry", "integration"]) {
    if (fs.existsSync(path.join(SRC_TREE, dir))) fs.cpSync(path.join(SRC_TREE, dir), path.join(tmp, dir), { recursive: true });
  }
  fs.cpSync(path.join(SRC_TREE, "frontend"), path.join(tmp, "frontend"), { recursive: true });
  const src = JSON.parse(fs.readFileSync(path.join(SRC_TREE, "viz_r05", "display_register.json"), "utf8"));
  const viewerSha = sha256(path.join(tmp, "frontend", "js", "viewer.js"));
  // Bind the served viewer identity, as recorded by Claude 5's A3 PASS.
  prodBase = Object.assign({}, src, { bound_viewer_sha256: viewerSha, a3_verified_viewer_sha256: viewerSha });
  testBase = prodBase;
  await startServer(PROD_PORT, { PMI_RUNTIME_ENVIRONMENT: "production" });
  await startServer(TEST_PORT, { PMI_RUNTIME_ENVIRONMENT: "isolated-test", PMI_TEST_ENVIRONMENT_ID: TEST_ENV_ID });
});

after(() => {
  for (const c of children) { try { c.kill(); } catch (e) { /* already exited */ } }
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

// 1. Test authorization in its isolated test environment permits the intended test.
test("TEST_ISOLATED authorization permits display in its designated isolated test environment", async () => {
  writeRegister(baseTest());
  const r = await getBinding(TEST_PORT);
  assert.strictEqual(r.code, 200);
  assert.strictEqual(r.display, true);
});

// 2. The same test authorization in the production environment is refused.
test("the same TEST_ISOLATED authorization is refused in the production environment", async () => {
  writeRegister(baseTest());
  const r = await getBinding(PROD_PORT);
  assert.strictEqual(r.display, false);
});

// 3. Missing or unknown classifications are refused.
test("missing authorization classification is refused", async () => {
  const reg = baseProd(); delete reg.authorization_class;
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});
test("unknown authorization classification is refused in both environments", async () => {
  const reg = baseProd(); reg.authorization_class = "SCRATCH";
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
  const reg2 = baseTest(); reg2.authorization_class = "SCRATCH";
  writeRegister(reg2);
  assert.strictEqual((await getBinding(TEST_PORT)).display, false);
});
test("PENDING_PRODUCTION_ACCEPTANCE (the current production register state) is refused", async () => {
  const reg = baseProd(); reg.authorization_class = "PENDING_PRODUCTION_ACCEPTANCE";
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});

// 4. Removing or modifying the test label does not establish production authorization.
test("removing the test label from a TEST_ISOLATED record does not make it a production authorization", async () => {
  const reg = baseTest(); delete reg.test_label;
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});
test("changing the classification of a test record to PRODUCTION_ACCEPTED does not grant production display in the test environment", async () => {
  const reg = baseTest(); reg.authorization_class = "PRODUCTION_ACCEPTED";
  writeRegister(reg);
  assert.strictEqual((await getBinding(TEST_PORT)).display, false);
});
test("a test_label on a production record refuses display", async () => {
  const reg = baseProd(); reg.test_label = "TEST AUTHORIZATION ONLY";
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});

// 5. Valid production authorization permits display only when all gates are satisfied.
test("valid production authorization permits display in the production runtime", async () => {
  writeRegister(baseProd());
  const r = await getBinding(PROD_PORT);
  assert.strictEqual(r.display, true);
});
test("production release identity mismatch is refused", async () => {
  const reg = baseProd(); reg.production_release_id = "R05-VIZ-OTHER";
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});
test("production authorization with final_register_accepted false is refused", async () => {
  const reg = baseProd(); reg.final_register_accepted = false;
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});
test("production authorization with an arbitrary audience reference is refused", async () => {
  const reg = baseProd(); reg.audience_grant_ref = "any text";
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});
test("production authorization with a wrong bound viewer identity is refused", async () => {
  const reg = baseProd(); reg.bound_viewer_sha256 = "0".repeat(64); reg.a3_verified_viewer_sha256 = "0".repeat(64);
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});
test("production authorization with A3 PENDING is refused", async () => {
  const reg = baseProd(); reg.a3_binding = "PENDING";
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});
test("production authorization with parent-link PENDING is refused", async () => {
  const reg = baseProd(); reg.parent_link_ruling = "PENDING";
  writeRegister(reg);
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
});

// 6. Existing refusal cases remain effective.
test("missing authorization record fails closed", async () => {
  fs.unlinkSync(path.join(tmp, "viz_r05", "display_register.json"));
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
  assert.strictEqual((await getBinding(TEST_PORT)).display, false);
  writeRegister(baseProd());
});
test("invalid authorization JSON fails closed", async () => {
  fs.writeFileSync(path.join(tmp, "viz_r05", "display_register.json"), "{not json", "utf8");
  assert.strictEqual((await getBinding(PROD_PORT)).display, false);
  writeRegister(baseProd());
});
test("modified geometry bytes are refused with 409", async () => {
  const geo = path.join(tmp, "frontend", "fixtures", "viz_r05", "baseline_geometry.json");
  const original = fs.readFileSync(geo);
  try {
    writeRegister(baseProd());
    fs.writeFileSync(geo, Buffer.concat([original, Buffer.from(" ")]));
    const r = await getBinding(PROD_PORT);
    assert.strictEqual(r.code, 409);
    assert.strictEqual(r.display, false);
  } finally {
    fs.writeFileSync(geo, original);
  }
});
