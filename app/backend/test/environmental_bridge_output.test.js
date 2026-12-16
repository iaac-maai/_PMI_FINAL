"use strict";
// Stub-level tests for the bridge's stdout handling (Claude 5 / Codex 3 finding): a multibyte UTF-8 character split across
// chunks must decode intact, and the byte cap counts raw bytes. A fake child stands in for the engine; no Python runs.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const os = require("node:os");
const { EventEmitter } = require("node:events");
const B = require(path.join(__dirname, "..", "src", "environmental_bridge.js"));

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
  B.setSpawnForTest(function () {
    const child = fakeChild(onKill);
    setImmediate(function () { emitFn(child); });
    return child;
  });
  const cfg = { packageRoot: os.tmpdir(), python: process.execPath };
  return B.runEngine(cfg, {}, {}).finally(function () { B.setSpawnForTest(null); });
}

test("a multibyte UTF-8 character split across two stdout chunks decodes intact", async () => {
  const body = Buffer.from(JSON.stringify({ status: "ok", note: "café" }), "utf8");
  const at = body.indexOf(Buffer.from([0xc3])); // first byte of é
  assert.ok(at > 0);
  const r = await runWithFake(function (child) {
    child.stdout.emit("data", body.subarray(0, at + 1)); // splits inside é
    child.stdout.emit("data", body.subarray(at + 1));
    child.emit("close", 0);
  });
  assert.equal(r.status, "ok");
  assert.equal(r.note, "café");
});

test("a text with no split is unchanged (control)", async () => {
  const body = Buffer.from(JSON.stringify({ status: "ok", note: "naïve" }), "utf8");
  const r = await runWithFake(function (child) {
    child.stdout.emit("data", body);
    child.emit("close", 0);
  });
  assert.equal(r.note, "naïve");
});

test("malformed UTF-8 on stdout is refused as MALFORMED_OUTPUT, not replaced with U+FFFD", async () => {
  const bad = Buffer.concat([Buffer.from('{"status":"ok","note":"caf'), Buffer.from([0xff, 0xfe]), Buffer.from('"}')]);
  const r = await runWithFake(function (child) {
    child.stdout.emit("data", bad);
    child.emit("close", 0);
  });
  assert.equal(r.status, "engine_error");
  assert.equal(r.detail, "MALFORMED_OUTPUT");
});

// Builds a valid JSON object whose UTF-8 byte length is exactly `total` bytes.
function jsonOfBytes(total) {
  const head = '{"status":"ok","pad":"';
  const tail = '"}';
  return Buffer.from(head + "a".repeat(total - head.length - tail.length) + tail, "utf8");
}

function emitInChunks(child, buf) {
  const CH = 64 * 1024;
  for (let i = 0; i < buf.length; i += CH) child.stdout.emit("data", buf.subarray(i, Math.min(i + CH, buf.length)));
  child.emit("close", 0);
}

test("byte cap: output of exactly MAX_OUTPUT_BYTES is not refused as too large", async () => {
  const buf = jsonOfBytes(B.MAX_OUTPUT_BYTES);
  assert.equal(buf.length, B.MAX_OUTPUT_BYTES);
  const r = await runWithFake(function (child) { emitInChunks(child, buf); });
  assert.notEqual(r.detail, "OUTPUT_TOO_LARGE");
  assert.equal(r.status, "ok");
});

test("byte cap: output one byte above MAX_OUTPUT_BYTES is refused OUTPUT_TOO_LARGE and the child is killed", async () => {
  const buf = jsonOfBytes(B.MAX_OUTPUT_BYTES + 1);
  let killed = false;
  const r = await runWithFake(function (child) { emitInChunks(child, buf); }, function () { killed = true; });
  assert.equal(r.status, "engine_error");
  assert.equal(r.detail, "OUTPUT_TOO_LARGE");
  assert.equal(killed, true);
});

test("byte cap counts bytes, not UTF-16 units: multibyte text at the same character count is refused above the byte cap", async () => {
  // 3-byte characters: a string of N characters is 3N bytes but only N UTF-16 units. Build a body above the byte cap
  // whose character length is below it.
  const head = '{"status":"ok","pad":"';
  const tail = '"}';
  const chars = Math.floor((B.MAX_OUTPUT_BYTES + 3) / 3); // > cap in bytes, and < cap in code units
  const buf = Buffer.from(head + "€".repeat(chars) + tail, "utf8");
  assert.ok(buf.length > B.MAX_OUTPUT_BYTES);
  assert.ok((head + "€".repeat(chars) + tail).length < B.MAX_OUTPUT_BYTES);
  const r = await runWithFake(function (child) { emitInChunks(child, buf); });
  assert.equal(r.detail, "OUTPUT_TOO_LARGE");
});
