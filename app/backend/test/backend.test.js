"use strict";
/* Run from folder 43:  node --test backend/test/
 * Positive end-to-end check uses a TEMPORARY non-synthetic registry file (PATHTEST- identifiers) in the OS temp
 * folder, deleted after the test. The production registry is never written. The production file stays empty.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");

const { createBackend } = require(path.join(__dirname, "..", "server.js"));
const R = require(path.join(__dirname, "..", "..", "registry", "src", "registry.js"));

const FX = "f".repeat(64);
const REV = "PATHTEST-PAIR-1";
const AUD = "PATHTEST-AUDIENCE-1";
const NOW = new Date("2026-12-14T10:00:00Z");
const PE = require(path.join(__dirname, "..", "src", "programme_edit.js"));

// DISPLAY-03 fixture programme (integers only). Its digest is what the result claims and what the store must recompute.
const PROG = { calendar: { working_days: [1, 2, 3, 4, 5] }, activities: [{ id: "A1", duration_minutes: 10 }], dependencies: [] };
const PD = PE.programmeDigest(PROG);
const PROG2 = { calendar: { working_days: [1, 2, 3, 4, 5] }, activities: [{ id: "A1", duration_minutes: 11 }], dependencies: [] };
const PD2 = PE.programmeDigest(PROG2);

function makeStoreDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-disp03-"));
  fs.mkdirSync(path.join(dir, "programmes"), { recursive: true });
  fs.mkdirSync(path.join(dir, "proposals"), { recursive: true });
  for (const k of Object.keys(files || {})) fs.writeFileSync(path.join(dir, k), JSON.stringify(files[k]));
  return dir;
}
const STORE_DIR = makeStoreDir({ ["programmes/" + PD + ".json"]: { programme: PROG } });

function makeResult() {
  return {
    result_id: "PATHTEST-RESULT-1",
    promotion_state: "DIAGNOSTIC_ONLY",
    reason_codes: ["UNPROVEN_OPTIMUM"],
    real_project_eligible: false,
    revision_pair: REV,
    fixture_id: "PATHTEST-FIXTURE-1",
    programme_sha256: PD,
    provenance: { fixture_sha256: FX },
  };
}
const RES = R.canonicalSha256(makeResult());

function pathRegistry() {
  return {
    _label: "TEMPORARY PATH-TEST FIXTURE — deleted after test — not a qualification or clearance",
    accepted_revisions: [{ id: "PATHTEST-ACC-1", revision_pair: REV, accepted_at_utc: "2026-12-01T00:00:00Z", status: "active" }],
    qualifications: [{
      id: "PATHTEST-QUAL-1", qualification_id: "PATHTEST-QUAL-1", fixture_sha256: FX, revision_pair: REV,
      test_evidence_sha256: "1".repeat(64), independent_report_sha256: "2".repeat(64),
      verification: "independently_verified", status: "active",
      valid_from_utc: "2026-12-01T00:00:00Z", expires_utc: "2026-12-31T00:00:00Z",
    }],
    clearances: [{
      id: "PATHTEST-CLR-1", clearance_id: "PATHTEST-CLR-1", qualification_id: "PATHTEST-QUAL-1",
      result_id: "PATHTEST-RESULT-1", result_sha256: RES, permitted_mode: R.MODE2, audience: AUD,
      applicable_scope: "PATHTEST-FIXTURE-1", evidence_owner: "PATHTEST-OWNER", verification: "evidence_owner_cleared",
      status: "active", valid_from_utc: "2026-12-01T00:00:00Z", expires_utc: "2026-12-31T00:00:00Z",
    }],
  };
}

function envelope() {
  return {
    mode: R.MODE2,
    qualification_ref: { qualification_id: "PATHTEST-QUAL-1" },
    clearance_ref: { clearance_id: "PATHTEST-CLR-1" },
    result_ref: { result_id: "PATHTEST-RESULT-1", result_sha256: RES },
    result: makeResult(),
  };
}

function writeTemp(obj) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-backend-"));
  const file = path.join(dir, "registry.json");
  fs.writeFileSync(file, JSON.stringify(obj));
  return { file, dir };
}

function startServer(opts) {
  return new Promise((resolve) => {
    const server = createBackend(Object.assign({ programmeStoreDir: STORE_DIR }, opts));
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function request(port, method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : (typeof body === "string" ? body : JSON.stringify(body));
    const req = http.request({ host: "127.0.0.1", port, method, path: urlPath, headers: { "Content-Type": "application/json" } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
        resolve({ status: res.statusCode, json: json, text: text });
      });
    });
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function clockAt(iso) { return () => new Date(iso); }

test("positive end-to-end: display_authorized through the HTTP backend with a trusted clock", async () => {
  const { file, dir } = writeTemp(pathRegistry());
  try {
    const { server, port } = await startServer({ registryPath: file, clock: clockAt("2026-12-14T10:00:00Z") });
    try {
      const r = await request(port, "POST", "/v1/display-check", { envelope: envelope(), audience: AUD, programme_sha256: PD });
      assert.equal(r.status, 200);
      assert.equal(r.json.decision, "display_authorized");
      assert.equal(r.json.reason_code, null);
      assert.equal(r.json.evaluated_at_utc, "2026-12-14T10:00:00.000Z");
      assert.deepEqual(r.json.record_ids, ["PATHTEST-ACC-1", "PATHTEST-QUAL-1", "PATHTEST-CLR-1"]);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("tampered result is refused over HTTP with RESULT_MISMATCH", async () => {
  const { file, dir } = writeTemp(pathRegistry());
  try {
    const { server, port } = await startServer({ registryPath: file, clock: clockAt("2026-12-14T10:00:00Z") });
    try {
      const env = envelope();
      env.result.promotion_state = "REVIEWABLE";
      const r = await request(port, "POST", "/v1/display-check", { envelope: env, audience: AUD, programme_sha256: PD });
      assert.equal(r.json.decision, "refuse");
      assert.equal(r.json.reason_code, "RESULT_MISMATCH");
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("D2: an invalid backend clock fails closed (UNVERIFIED, evaluated_at null)", async () => {
  const { file, dir } = writeTemp(pathRegistry());
  try {
    const { server, port } = await startServer({ registryPath: file, clock: () => new Date("not a date") });
    try {
      const r = await request(port, "POST", "/v1/display-check", { envelope: envelope(), audience: AUD, programme_sha256: PD });
      assert.equal(r.json.decision, "refuse");
      assert.equal(r.json.reason_code, "UNVERIFIED");
      assert.equal(r.json.evaluated_at_utc, null);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("D2: an expired clock reading is refused as EXPIRED", async () => {
  const { file, dir } = writeTemp(pathRegistry());
  try {
    const { server, port } = await startServer({ registryPath: file, clock: clockAt("2027-02-01T00:00:00Z") });
    try {
      const r = await request(port, "POST", "/v1/display-check", { envelope: envelope(), audience: AUD, programme_sha256: PD });
      assert.equal(r.json.reason_code, "EXPIRED");
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("production default registry (empty) refuses every request with NOT_FOUND", async () => {
  const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z") });
  try {
    const r = await request(port, "POST", "/v1/display-check", { envelope: envelope(), audience: AUD, programme_sha256: PD });
    assert.equal(r.json.decision, "refuse");
    assert.equal(r.json.reason_code, "NOT_FOUND");
    assert.equal(r.json.record_type, "clearance");
  } finally {
    server.close();
  }
});

test("a synthetic registry file is refused at backend startup (production default)", async () => {
  const synth = pathRegistry();
  synth.clearances[0].synthetic = true;
  synth.clearances[0].id = "SYNTH-CLR-X";
  const { file, dir } = writeTemp(synth);
  try {
    const { server, port } = await startServer({ registryPath: file, clock: clockAt("2026-12-14T10:00:00Z") });
    try {
      const h = await request(port, "GET", "/v1/health");
      assert.equal(h.json.registry_loaded, false);
      const r = await request(port, "POST", "/v1/display-check", { envelope: envelope(), audience: AUD, programme_sha256: PD });
      assert.equal(r.json.decision, "refuse");
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("health reports the backend clock reading and registry load state", async () => {
  const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z") });
  try {
    const h = await request(port, "GET", "/v1/health");
    assert.equal(h.status, 200);
    assert.equal(h.json.clock_valid, true);
    assert.equal(h.json.evaluated_at_utc, "2026-12-14T10:00:00.000Z");
  } finally {
    server.close();
  }
});

test("malformed JSON is refused with 400 and UNVERIFIED", async () => {
  const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z") });
  try {
    const r = await request(port, "POST", "/v1/display-check", "{ not json");
    assert.equal(r.status, 400);
    assert.equal(r.json.reason_code, "UNVERIFIED");
  } finally {
    server.close();
  }
});

test("wrong method and unknown path are refused", async () => {
  const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z") });
  try {
    assert.equal((await request(port, "GET", "/v1/display-check")).status, 405);
    assert.equal((await request(port, "POST", "/v1/health", {})).status, 405);
    assert.equal((await request(port, "GET", "/v1/unknown")).status, 404);
  } finally {
    server.close();
  }
});

test("oversized body is refused with 413", async () => {
  const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z") });
  try {
    const big = JSON.stringify({ envelope: { pad: "x".repeat(300 * 1024) }, audience: AUD });
    const r = await new Promise((resolve) => {
      const req = http.request({ host: "127.0.0.1", port, method: "POST", path: "/v1/display-check", headers: { "Content-Type": "application/json" } }, (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      });
      req.on("error", () => resolve(413));
      req.end(big);
    });
    assert.equal(r, 413);
  } finally {
    server.close();
  }
});

test("same-origin static: serves index.html and a js file from the configured root", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-static-"));
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>test</title>");
  fs.writeFileSync(path.join(dir, "app.js"), "console.log(1);");
  try {
    const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z"), staticRoot: dir });
    try {
      const h = await request(port, "GET", "/");
      assert.equal(h.status, 200);
      assert.match(h.text, /<title>test<\/title>/);
      const j = await request(port, "GET", "/app.js");
      assert.equal(j.status, 200);
      assert.match(j.text, /console\.log/);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("same-origin static: path traversal outside the root is refused (403)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-static-"));
  const outside = path.join(path.dirname(dir), "pmi-secret-" + path.basename(dir) + ".txt");
  fs.writeFileSync(outside, "secret");
  try {
    const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z"), staticRoot: dir });
    try {
      const r = await request(port, "GET", "/..%2F" + path.basename(outside));
      assert.equal(r.status, 403);
      assert.doesNotMatch(r.text, /secret/);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { force: true });
  }
});

test("same-origin static: a file type outside the allow-list is not served", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-static-"));
  fs.writeFileSync(path.join(dir, "notes.txt"), "not served");
  try {
    const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z"), staticRoot: dir });
    try {
      assert.equal((await request(port, "GET", "/notes.txt")).status, 404);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("without a configured static root, GET of a page returns 404", async () => {
  const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z") });
  try {
    assert.equal((await request(port, "GET", "/")).status, 404);
  } finally {
    server.close();
  }
});

test("Claude 5 item 1: a revocation written after startup is refused on the next request (no restart)", async () => {
  const { file, dir } = writeTemp(pathRegistry());
  try {
    const { server, port } = await startServer({ registryPath: file, clock: clockAt("2026-12-14T10:00:00Z") });
    try {
      const before = await request(port, "POST", "/v1/display-check", { envelope: envelope(), audience: AUD, programme_sha256: PD });
      assert.equal(before.json.decision, "display_authorized");
      const revoked = pathRegistry();
      revoked.clearances[0].status = "revoked";
      fs.writeFileSync(file, JSON.stringify(revoked));
      const after = await request(port, "POST", "/v1/display-check", { envelope: envelope(), audience: AUD, programme_sha256: PD });
      assert.equal(after.json.decision, "refuse");
      assert.equal(after.json.reason_code, "REVOKED");
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Claude 5 item 2: traversal and encoding variants never serve content outside the root", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-trav-"));
  const root = path.join(base, "root");
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, "index.html"), "<html>inside</html>");
  fs.writeFileSync(path.join(base, "secret.txt"), "TOPSECRET-OUTSIDE");
  try {
    const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z"), staticRoot: root });
    try {
      const attempts = [
        "/..%2Fsecret.txt",
        "/..%2F..%2Fsecret.txt",
        "/%2e%2e/secret.txt",
        "/%2e%2e%2fsecret.txt",
        "/..%5Csecret.txt",
        "/%2e%2e%5csecret.txt",
        "/index.html%00.txt",
        "/%00",
        "/../secret.txt",
      ];
      for (const p of attempts) {
        const r = await request(port, "GET", p);
        assert.ok([400, 403, 404].includes(r.status), p + " returned " + r.status);
        assert.doesNotMatch(r.text, /TOPSECRET/, p + " leaked content");
      }
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("Claude 5 item 2: a HEAD request returns no content and is not served as a page", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-head-"));
  fs.writeFileSync(path.join(dir, "index.html"), "<html>page</html>");
  try {
    const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z"), staticRoot: dir });
    try {
      const r = await request(port, "HEAD", "/");
      assert.equal(r.status, 404, "HEAD returned " + r.status);
      assert.equal(r.text, "");
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Claude 5 non-blocking: a cross-host Host header is refused on the display check", async () => {
  const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z") });
  try {
    const r = await new Promise((resolve, reject) => {
      const data = JSON.stringify({ envelope: envelope(), audience: AUD });
      const req = http.request({ host: "127.0.0.1", port, method: "POST", path: "/v1/display-check",
        headers: { "Content-Type": "application/json", Host: "evil.example" } }, (res) => {
        const chunks = []; res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
      });
      req.on("error", reject); req.end(data);
    });
    assert.equal(r.status, 403);
  } finally {
    server.close();
  }
});

test("Claude 5 non-blocking: a text/plain POST never reaches the verifier (415)", async () => {
  const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z") });
  try {
    const r = await new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, method: "POST", path: "/v1/display-check",
        headers: { "Content-Type": "text/plain" } }, (res) => {
        const chunks = []; res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
      });
      req.on("error", reject); req.end(JSON.stringify({ envelope: envelope(), audience: AUD }));
    });
    assert.equal(r.status, 415);
  } finally {
    server.close();
  }
});

test("Claude 5 note: the Host check applies to health and static routes too (DNS-rebinding guard)", async () => {
  const { server, port } = await startServer({ clock: clockAt("2026-12-14T10:00:00Z") });
  try {
    const r = await new Promise((resolve, reject) => {
      const req = http.request({ host: "127.0.0.1", port, method: "GET", path: "/v1/health", headers: { Host: "evil.example" } }, (res) => {
        res.resume(); res.on("end", () => resolve(res.statusCode));
      });
      req.on("error", reject); req.end();
    });
    assert.equal(r, 403);
  } finally {
    server.close();
  }
});

// Display-check response shape (PROVISIONAL, COORDINATION-02 §8; lead decision on programme binding PENDING).
test("display-check default shape has no echo fields; narrowed flag echoes verified fields only, programme_sha256 echoed when bound", async () => {
  const { file, dir } = writeTemp(pathRegistry());
  const prev = process.env.PMI_DISPLAY_SHAPE;
  try {
    const { server, port } = await startServer({ registryPath: file, clock: clockAt("2026-12-14T10:00:00Z") });
    try {
      delete process.env.PMI_DISPLAY_SHAPE;
      const d = await request(port, "POST", "/v1/display-check", { envelope: envelope(), audience: AUD, programme_sha256: PD });
      assert.equal(d.status, 200);
      assert.equal(d.json.decision, "display_authorized");
      assert.ok(!("result_id" in d.json), "default shape must not echo result_id");

      process.env.PMI_DISPLAY_SHAPE = "narrowed";
      const n = await request(port, "POST", "/v1/display-check", { envelope: envelope(), audience: AUD, programme_sha256: PD });
      assert.equal(n.status, 200);
      assert.equal(n.json.decision, "display_authorized");
      assert.equal(n.json.result_id, makeResult().result_id);
      assert.equal(n.json.revision_pair, REV);
      assert.equal(n.json.audience, AUD);
      assert.equal(n.json.programme_sha256, PD);
      assert.equal(n.json.expired, false);

      const bad = envelope();
      bad.result.promotion_state = "REVIEWABLE";
      const r = await request(port, "POST", "/v1/display-check", { envelope: bad, audience: AUD, programme_sha256: PD });
      assert.equal(r.json.decision, "refuse");
      assert.equal(r.json.result_id, null);
      assert.equal(r.json.audience, null);
      assert.equal(r.json.programme_sha256, null);
      assert.equal(r.json.expired, false);
    } finally {
      server.close();
    }
  } finally {
    if (prev === undefined) delete process.env.PMI_DISPLAY_SHAPE; else process.env.PMI_DISPLAY_SHAPE = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// DISPLAY-03 acceptance matrix (PMI-LEAD-20261212-DISPLAY-03). Programme-digest binding is mandatory for computational display.
async function withDisplay(opts, body, fn) {
  const { file, dir } = writeTemp(opts.registry || pathRegistry());
  try {
    const { server, port } = await startServer({ registryPath: file, clock: opts.clock || clockAt("2026-12-14T10:00:00Z"), programmeStoreDir: opts.store || STORE_DIR });
    try {
      const r = await request(port, "POST", "/v1/display-check", body);
      return await fn(r);
    } finally { server.close(); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test("DISPLAY-03 matching digest: display_authorized, and the narrowed shape echoes the verified digest", async () => {
  const prev = process.env.PMI_DISPLAY_SHAPE;
  process.env.PMI_DISPLAY_SHAPE = "narrowed";
  try {
    await withDisplay({}, { envelope: envelope(), audience: AUD, programme_sha256: PD }, (r) => {
      assert.equal(r.json.decision, "display_authorized");
      assert.equal(r.json.programme_sha256, PD);
    });
  } finally { if (prev === undefined) delete process.env.PMI_DISPLAY_SHAPE; else process.env.PMI_DISPLAY_SHAPE = prev; }
});

test("DISPLAY-03 missing digest: refused PROGRAMME_DIGEST_MISSING", async () => {
  await withDisplay({}, { envelope: envelope(), audience: AUD }, (r) => {
    assert.equal(r.json.decision, "refuse");
    assert.equal(r.json.reason_code, "PROGRAMME_DIGEST_MISSING");
  });
});

test("DISPLAY-03 mismatched digest: body digest differs from the result's digest, refused PROGRAMME_DIGEST_MISMATCH", async () => {
  await withDisplay({}, { envelope: envelope(), audience: AUD, programme_sha256: PD2 }, (r) => {
    assert.equal(r.json.decision, "refuse");
    assert.equal(r.json.reason_code, "PROGRAMME_DIGEST_MISMATCH");
  });
});

test("DISPLAY-03 modified after assessment: result still claims the assessed digest, current programme is edited, refused as MISMATCH", async () => {
  // The result was assessed on PD. The programme is now edited to PD2. A display request for the current programme is refused.
  await withDisplay({ store: makeStoreDir({ ["programmes/" + PD2 + ".json"]: { programme: PROG2 } }) },
    { envelope: envelope(), audience: AUD, programme_sha256: PD2 }, (r) => {
      assert.equal(r.json.decision, "refuse");
      assert.equal(r.json.reason_code, "PROGRAMME_DIGEST_MISMATCH");
    });
});

test("DISPLAY-03 tampered stored programme: content does not hash to its name, refused PROGRAMME_CONTENT_MISMATCH", async () => {
  const dir = makeStoreDir({ ["programmes/" + PD2 + ".json"]: { programme: PROG } });
  const env = envelope();
  env.result.programme_sha256 = PD2;
  await withDisplay({ store: dir }, { envelope: env, audience: AUD, programme_sha256: PD2 }, (r) => {
    assert.equal(r.json.decision, "refuse");
    assert.equal(r.json.reason_code, "PROGRAMME_CONTENT_MISMATCH");
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("DISPLAY-03 proposal digest: no stored body to recompute, refused PROGRAMME_NOT_RECOMPUTABLE", async () => {
  const dir = makeStoreDir({ ["proposals/" + PD2 + ".json"]: { record_type: "programme_proposal" } });
  const env = envelope();
  env.result.programme_sha256 = PD2;
  await withDisplay({ store: dir }, { envelope: env, audience: AUD, programme_sha256: PD2 }, (r) => {
    assert.equal(r.json.reason_code, "PROGRAMME_NOT_RECOMPUTABLE");
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("DISPLAY-03 unknown digest: no stored programme, refused PROGRAMME_NOT_FOUND", async () => {
  const dir = makeStoreDir({});
  const env = envelope();
  env.result.programme_sha256 = PD2;
  await withDisplay({ store: dir }, { envelope: env, audience: AUD, programme_sha256: PD2 }, (r) => {
    assert.equal(r.json.reason_code, "PROGRAMME_NOT_FOUND");
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("DISPLAY-03 reassessment of a modified programme: a new digest with no clearance is refused by the registry", async () => {
  const dir = makeStoreDir({ ["programmes/" + PD2 + ".json"]: { programme: PROG2 } });
  const env = envelope();
  env.result.programme_sha256 = PD2;
  await withDisplay({ store: dir }, { envelope: env, audience: AUD, programme_sha256: PD2 }, (r) => {
    assert.equal(r.json.decision, "refuse");
    assert.notEqual(r.json.reason_code, "PROGRAMME_DIGEST_MISMATCH");
  });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("DISPLAY-03 unavailable backend authorisation: invalid server clock refuses as UNVERIFIED", async () => {
  await withDisplay({ clock: () => new Date("not a date") }, { envelope: envelope(), audience: AUD, programme_sha256: PD }, (r) => {
    assert.equal(r.json.decision, "refuse");
    assert.equal(r.json.reason_code, "UNVERIFIED");
  });
});

test("DISPLAY-03 expired display permission: clearance past expiry, refused EXPIRED and narrowed expired true", async () => {
  const prev = process.env.PMI_DISPLAY_SHAPE;
  process.env.PMI_DISPLAY_SHAPE = "narrowed";
  try {
    const reg = pathRegistry();
    reg.clearances[0].expires_utc = "2026-12-13T00:00:00Z";
    await withDisplay({ registry: reg }, { envelope: envelope(), audience: AUD, programme_sha256: PD }, (r) => {
      assert.equal(r.json.reason_code, "EXPIRED");
      assert.equal(r.json.expired, true);
      assert.equal(r.json.programme_sha256, null);
    });
  } finally { if (prev === undefined) delete process.env.PMI_DISPLAY_SHAPE; else process.env.PMI_DISPLAY_SHAPE = prev; }
});

test("DISPLAY-03 revoked display permission: revoked clearance refused REVOKED", async () => {
  const reg = pathRegistry();
  reg.clearances[0].status = "revoked";
  await withDisplay({ registry: reg }, { envelope: envelope(), audience: AUD, programme_sha256: PD }, (r) => {
    assert.equal(r.json.decision, "refuse");
    assert.equal(r.json.reason_code, "REVOKED");
  });
});
