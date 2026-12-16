"use strict";
// Stub-level tests for the information-intelligence bridge's stdout handling (Claude 5 / Codex 3 finding). A fake child stands in for the
// worker; no Python runs. Split multibyte characters must decode intact; the byte cap counts raw bytes.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const { EventEmitter } = require("node:events");
const I = require(path.join(__dirname, "..", "src", "information_intelligence.js"));

const MAX = 8 * 1024 * 1024;

function fakeChild(onKill) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.stdin = new EventEmitter();
  child.stdin.end = function () {};
  child.kill = function () { if (onKill) onKill(); };
  return child;
}

function runWithFake(emitFn, onKill) {
  I.setSpawnForTest(function () {
    const child = fakeChild(onKill);
    setImmediate(function () { emitFn(child); });
    return child;
  });
  const opts = { python: process.execPath, packageRoot: os.tmpdir() };
  return I.runAssessment({ changes: [], registries: {} }, opts).finally(function () { I.setSpawnForTest(null); });
}

const okPayload = Buffer.from(JSON.stringify({ status: "ok", assessment: { note: "Café" } }), "utf8");

test("split multibyte character across two stdout chunks decodes intact", async function () {
  const at = okPayload.indexOf(Buffer.from("é")) + 1; // split inside the two-byte sequence
  assert.ok(at > 0);
  const res = await runWithFake(function (child) {
    child.stdout.emit("data", okPayload.subarray(0, at));
    child.stdout.emit("data", okPayload.subarray(at));
    child.emit("close", 0);
  });
  assert.equal(res.httpStatus, 200);
  assert.equal(res.body.assessment.note, "Café");
});

test("control: unsplit stdout is unchanged", async function () {
  const res = await runWithFake(function (child) {
    child.stdout.emit("data", okPayload);
    child.emit("close", 0);
  });
  assert.equal(res.httpStatus, 200);
  assert.equal(res.body.assessment.note, "Café");
});

test("byte cap: exactly MAX_OUTPUT_BYTES is not refused as too large", async function () {
  let killed = false;
  const res = await runWithFake(function (child) {
    child.stdout.emit("data", Buffer.alloc(MAX, 0x61)); // not JSON, so BRIDGE_FAILED, but not OUTPUT_TOO_LARGE
    child.emit("close", 0);
  }, function () { killed = true; });
  assert.notEqual(res.body.reason, "OUTPUT_TOO_LARGE");
  assert.equal(killed, false);
});

test("byte cap: one byte above MAX_OUTPUT_BYTES is refused OUTPUT_TOO_LARGE and the child is killed", async function () {
  let killed = false;
  const res = await runWithFake(function (child) {
    child.stdout.emit("data", Buffer.alloc(MAX + 1, 0x61));
    child.emit("close", 0);
  }, function () { killed = true; });
  assert.equal(res.httpStatus, 500);
  assert.equal(res.body.reason, "OUTPUT_TOO_LARGE");
  assert.equal(killed, true);
});

test("byte cap counts bytes: multibyte text above MAX bytes is refused although it is below MAX UTF-16 units", async function () {
  // 'é' is 2 bytes in UTF-8 and 1 UTF-16 unit. Half the bytes make MAX/2+1 characters: 1 unit each, total bytes > MAX.
  const chars = Math.floor(MAX / 2) + 1;
  const res = await runWithFake(function (child) {
    child.stdout.emit("data", Buffer.from("é".repeat(chars), "utf8"));
    child.emit("close", 0);
  });
  assert.equal(res.body.reason, "OUTPUT_TOO_LARGE");
});

test("malformed UTF-8 on stdout is refused (MALFORMED_OUTPUT), never replaced", async function () {
  const res = await runWithFake(function (child) {
    child.stdout.emit("data", Buffer.from([0x7b, 0x22, 0x73, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d])); // invalid UTF-8 byte
    child.emit("close", 0);
  });
  assert.equal(res.httpStatus, 500);
  assert.equal(res.body.reason, "MALFORMED_OUTPUT");
});

test("success response without the required assessment object is refused (MALFORMED_WORKER_RESPONSE), not returned", async function () {
  const res = await runWithFake(function (child) {
    child.stdout.emit("data", Buffer.from(JSON.stringify({ status: "ok" }), "utf8"));
    child.emit("close", 0);
  });
  assert.equal(res.httpStatus, 500);
  assert.equal(res.body.reason, "MALFORMED_WORKER_RESPONSE");
  assert.equal(res.body.status, "internal_error");
});
