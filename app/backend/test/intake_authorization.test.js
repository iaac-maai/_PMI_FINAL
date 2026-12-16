"use strict";
// RC14 F01: authorization before IFC processing. A new upload (POST /v1/ifc/revisions) carries the person's confirmed declaration.
// Without an accepted declaration the server does not decode, hash, validate, scan or store the content. Synthetic text only; no engine is run.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
const { createBackend } = require("../server.js"), ifcStore = require("../src/ifc_store.js"), auth = require("../src/file_authorization.js");
const ifc = (schema, extra) => Buffer.from("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('" + (schema || "IFC4") + "'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('0STO4akPrJMfr9CvOv6O2I',$,$,$,$,$,$,$,$);\n" + (extra || "") + "\nENDSEC;\nEND-ISO-10303-21;\n", "latin1");
const ALL = ["geometry", "comparison", "quantities", "schedules", "cost_time"];
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const good = (bytes) => ({ authorized_by: "Test Person", scopes: ALL, confirmed: true, file_sha256: sha(bytes) });

// Counts every step that reads the content: base64 decoding, hashing, IFC validation, HOLD and schema checks, storing.
function watch() {
  const n = { decode: 0, hash: 0, validate: 0, processable: 0, store: 0 }, keep = { from: Buffer.from, sha256Hex: ifcStore.sha256Hex, validateIfcBytes: ifcStore.validateIfcBytes, storeRevision: ifcStore.storeRevision, processable: auth.processable };
  Buffer.from = function (v, enc) { if (enc === "base64") n.decode++; return keep.from.apply(Buffer, arguments); };
  ifcStore.sha256Hex = function () { n.hash++; return keep.sha256Hex.apply(null, arguments); };
  ifcStore.validateIfcBytes = function () { n.validate++; return keep.validateIfcBytes.apply(null, arguments); };
  ifcStore.storeRevision = function () { n.store++; return keep.storeRevision.apply(null, arguments); };
  auth.processable = function () { n.processable++; return keep.processable.apply(null, arguments); };
  n.stop = function () { Buffer.from = keep.from; Object.assign(ifcStore, { sha256Hex: keep.sha256Hex, validateIfcBytes: keep.validateIfcBytes, storeRevision: keep.storeRevision }); auth.processable = keep.processable; };
  return n;
}
async function run(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-intake-")), list = path.join(dir, "list.json"), old = process.env.PMI_GEOMETRY_ALLOWLIST;
  fs.writeFileSync(list, '{"allowed":[]}'); process.env.PMI_GEOMETRY_ALLOWLIST = list;
  const s = createBackend({ ifcStoreDir: path.join(dir, "ifc"), clock: () => new Date("2026-12-15T15:00:00Z") });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const call = async (m, u, b) => { const r = await fetch("http://127.0.0.1:" + s.address().port + u, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) }); return { s: r.status, b: await r.json() }; };
  const p = (await call("POST", "/v1/ifc/projects", { name: "Intake authorization test" })).b.project.project_id;
  const files = () => { const d = path.join(dir, "ifc", p); return fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).sort() : []; };
  const upload = (bytes, authorization, name) => call("POST", "/v1/ifc/revisions", Object.assign({ project_id: p, role: "baseline", filename: name || "model.ifc", content_base64: bytes.toString("base64") }, authorization === undefined ? {} : { authorization }));
  try { await fn({ call, p, files, upload, ifcDir: path.join(dir, "ifc") }); } finally { await new Promise((r) => s.close(r)); if (old === undefined) delete process.env.PMI_GEOMETRY_ALLOWLIST; else process.env.PMI_GEOMETRY_ALLOWLIST = old; fs.rmSync(dir, { recursive: true, force: true }); }
}

test("unauthorized uploads: no declaration or an incomplete one reads nothing and stores nothing", () => run(async ({ p, call, files, upload }) => {
  const bytes = ifc(), before = files(), g = good(bytes);
  const cases = [
    [undefined, 428, "AUTHORIZATION_REQUIRED"], [null, 428, "AUTHORIZATION_REQUIRED"],
    [{ ...g, confirmed: false }, 400, "CONFIRMATION_REQUIRED"], [{ ...g, confirmed: "true" }, 400, "CONFIRMATION_REQUIRED"],
    [{ ...g, authorized_by: "" }, 400, "FULL_NAME_REQUIRED"], [{ ...g, authorized_by: "Test" }, 400, "FULL_NAME_REQUIRED"],
    [{ ...g, scopes: [] }, 400, "SCOPES_INVALID"], [{ ...g, scopes: ["everything"] }, 400, "SCOPES_INVALID"], [{ ...g, scopes: ["geometry", "schedules"] }, 400, "SCOPES_INCOMPLETE"],
    [{ ...g, file_sha256: "not-a-digest" }, 400, "FILE_SHA256_INVALID"], [{ ...g, extra: 1 }, 400, "BODY_INVALID"], [{ authorized_by: "Test Person", scopes: ALL, confirmed: true }, 400, "BODY_INVALID"],
    ["yes", 400, "BODY_INVALID"],
  ];
  for (const [a, status, code] of cases) {
    const n = watch();
    let r;
    try { r = await upload(bytes, a); } finally { n.stop(); }
    assert.equal(r.s, status, JSON.stringify(a)); assert.equal(r.b.reason_code, code, JSON.stringify(a));
    assert.deepEqual([n.decode, n.hash, n.validate, n.processable, n.store], [0, 0, 0, 0, 0], code + ": the content was touched");
    assert.ok(!JSON.stringify(r.b).includes("0STO4akPrJMfr9CvOv6O2I") && !/IFC4/.test(JSON.stringify(r.b)), "no project identity or schema in a refusal");
  }
  assert.deepEqual(files(), before); // no object, no history, no authorization line
  assert.equal((await call("GET", `/v1/ifc/projects/${p}/revisions`)).b.history.revisions.length, 0);
}));

test("bypass attempts: authorizing a file that was never stored, a declaration for other bytes, a held file name", () => run(async ({ p, call, files, upload }) => {
  const bytes = ifc(), before = files();
  // The per-file authorization route cannot bring in a new file.
  const n = watch();
  try {
    const r = await call("POST", `/v1/ifc/projects/${p}/revisions/REV-0001/authorization`, good(bytes));
    assert.equal(r.s, 404); assert.equal(r.b.reason_code, "REVISION_NOT_FOUND");
    // A HOLD file name is refused from the name alone, before the content is decoded.
    const h = await upload(bytes, good(bytes), "Malaga_tower.ifc");
    assert.equal(h.s, 403); assert.equal(h.b.reason_code, "FILE_ON_HOLD");
    assert.deepEqual([n.decode, n.hash, n.validate, n.processable, n.store], [0, 0, 0, 0, 0]);
  } finally { n.stop(); }
  // A declaration for other bytes: decoded and hashed only after the declaration was accepted, then refused; nothing is validated or stored.
  const m = watch();
  let r;
  try { r = await upload(bytes, good(ifc("IFC4", "#9=IFCWALL('W9',$,$,$,$,$,$,$,$);"))); } finally { m.stop(); }
  assert.equal(r.s, 409); assert.equal(r.b.reason_code, "FILE_CHANGED");
  assert.deepEqual([m.decode > 0, m.hash > 0, m.validate, m.processable, m.store], [true, true, 0, 0, 0]); // the counters do see reading
  // HOLD by content and an unsupported schema: refused after the declaration, before anything is stored.
  const held = ifc("IFC4", "#2=IFCSITE('x',$,'M\\X2\\00E1\\X0\\laga');"), x3 = ifc("IFC4X3");
  assert.equal((await upload(held, good(held))).b.reason_code, "FILE_ON_HOLD");
  assert.equal((await upload(x3, good(x3))).b.reason_code, "SCHEMA_UNSUPPORTED");
  assert.deepEqual(files(), before);
  assert.equal((await call("GET", `/v1/ifc/projects/${p}/revisions`)).b.history.revisions.length, 0);
}));

test("the file size limit is checked before the content is hashed", () => run(async ({ files, upload }) => {
  const big = Buffer.concat([ifc(), Buffer.alloc(12 * 1024 * 1024, 0x20)]), before = files(), n = watch();
  let r;
  try { r = await upload(big, good(big)); } finally { n.stop(); }
  assert.equal(r.s, 422); assert.equal(r.b.reason_code, "FILE_TOO_LARGE_TO_PROCESS");
  assert.deepEqual([n.hash, n.validate, n.store], [0, 0, 0]);
  assert.deepEqual(files(), before);
}));

test("an authorized upload is stored and its declaration is recorded for exactly that file", () => run(async ({ p, call, upload, ifcDir }) => {
  const bytes = ifc(), r = await upload(bytes, good(bytes));
  assert.equal(r.s, 201); assert.equal(r.b.status, "stored");
  assert.equal(r.b.revision.file_sha256, sha(bytes)); assert.equal(r.b.authorization.file_sha256, sha(bytes));
  assert.equal(r.b.authorization.event, "AUTHORIZED"); assert.equal(r.b.authorization.by, "Test Person"); assert.equal(r.b.authorization.name_check, "TYPED_NOT_VERIFIED");
  assert.equal(r.b.authorization.method, "BROWSER_CONFIRMATION"); assert.equal(r.b.authorization.statement, auth.STATEMENT); assert.equal(r.b.authorization.declared_before_reading, true);
  assert.deepEqual(auth.state(ifcDir, p, sha(bytes)).scopes, ALL);
  const lines = fs.readFileSync(path.join(ifcDir, p, "file_authorizations.jsonl"), "utf8").trim().split("\n");
  assert.equal(lines.length, 1);
  // Purposes stay separate: a declaration for geometry only opens nothing further.
  const v2 = ifc("IFC4", "#3=IFCBEAM('B1',$,$,$,$,$,$,$,$);");
  const r2 = await call("POST", "/v1/ifc/revisions", { project_id: p, role: "revised", filename: "rev.ifc", content_base64: v2.toString("base64"), authorization: { ...good(v2), scopes: ["geometry"] } });
  assert.equal(r2.s, 201);
  assert.deepEqual(ALL.map((s) => auth.allowed(ifcDir, p, sha(v2), s)), [true, false, false, false, false]);
  // The same file again: no new revision, and the new declaration is recorded for the stored file.
  const d = await call("POST", "/v1/ifc/revisions", { project_id: p, role: "revised", filename: "rev.ifc", content_base64: v2.toString("base64"), authorization: good(v2) });
  assert.equal(d.s, 200); assert.equal(d.b.status, "DUPLICATE_CONTENT"); assert.equal(d.b.authorization.file_sha256, sha(v2));
  assert.equal((await call("GET", `/v1/ifc/projects/${p}/revisions`)).b.history.revisions.length, 2);
}));
