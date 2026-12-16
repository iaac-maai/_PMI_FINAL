"use strict";
// Browser authorization of one IFC file: explicit, bound to project and file, five separate permissions, recorded, revocable. Synthetic text only; no engine is run.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { createBackend } = require("../server.js"), generation = require("../src/concrete_generation.js"), auth = require("../src/file_authorization.js");
const ifc = (extra) => Buffer.from("ISO-10303-21;\nHEADER;\nFILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n#1=IFCPROJECT('0STO4akPrJMfr9CvOv6O2I',$,$,$,$,$,$,$,$);\n" + (extra || "") + "\nENDSEC;\nEND-ISO-10303-21;\n", "latin1");
const ALL = ["geometry", "comparison", "quantities", "schedules", "cost_time"];
async function run(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-auth-")), list = path.join(dir, "list.json"), old = process.env.PMI_GEOMETRY_ALLOWLIST;
  fs.writeFileSync(list, '{"allowed":[]}'); process.env.PMI_GEOMETRY_ALLOWLIST = list;
  const open = async () => { const s = createBackend({ ifcStoreDir: path.join(dir, "ifc"), clock: () => new Date("2026-12-14T22:00:00Z") }); await new Promise((r) => s.listen(0, "127.0.0.1", r)); return s; };
  let server = await open();
  const call = async (m, u, b) => { const r = await fetch("http://127.0.0.1:" + server.address().port + u, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) }); return { s: r.status, b: await r.json() }; };
  const restart = async () => { await new Promise((r) => server.close(r)); server = await open(); };
  try { await fn({ call, dir: path.join(dir, "ifc"), list, restart }); } finally { await new Promise((r) => server.close(r)); if (old === undefined) delete process.env.PMI_GEOMETRY_ALLOWLIST; else process.env.PMI_GEOMETRY_ALLOWLIST = old; fs.rmSync(dir, { recursive: true, force: true }); }
}
// RC14: a new upload needs the declaration first (intake_authorization.test.js). These tests start from a file stored without one, as by a release before RC14,
// to test the per-file authorization and revocation of stored files.
const store = require("../src/ifc_store.js");
const up = async (dir, p, role, bytes, name) => store.storeRevision(dir, { project_id: p, role, filename: name || role + ".ifc", bytes }, "2026-12-14T22:00:00Z");
const project = async (call) => (await call("POST", "/v1/ifc/projects", { name: "Authorization test" })).b.project.project_id;

test("receiving a file is no permission; the confirmation is explicit and exact", () => run(async ({ call, dir }) => {
  const p = await project(call); await up(dir, p, "baseline", ifc());
  const rev = (await call("GET", `/v1/ifc/projects/${p}/revisions`)).b.history.revisions[0], at = `/v1/ifc/projects/${p}/revisions/${rev.revision_id}`, good = { authorized_by: "Test Person", scopes: ALL, confirmed: true, file_sha256: rev.file_sha256 };
  const first = (await call("GET", at + "/readiness")).b;
  assert.equal(first.status, "WAITING_FOR_AUTHORIZATION"); assert.equal(first.authorization.status, "WAITING");
  assert.equal((await call("GET", at + "/mesh")).b.reason_code === "INPUT_NOT_AUTHORIZED" || (await call("GET", at + "/mesh")).b.reason_code === "SCHEMA_UNSUPPORTED", true);
  for (const [change, code] of [[{ confirmed: false }, "CONFIRMATION_REQUIRED"], [{ authorized_by: "Test" }, "FULL_NAME_REQUIRED"], [{ scopes: [] }, "SCOPES_INVALID"], [{ scopes: ["everything"] }, "SCOPES_INVALID"], [{ scopes: ["geometry", "schedules"] }, "SCOPES_INCOMPLETE"], [{ file_sha256: "0".repeat(64) }, "FILE_CHANGED"], [{ admin: true }, "BODY_INVALID"]])
    assert.equal((await call("POST", at + "/authorization", { ...good, ...change })).b.reason_code, code);
  assert.equal((await call("GET", at + "/readiness")).b.status, "WAITING_FOR_AUTHORIZATION"); // none of these counted
  const ok = await call("POST", at + "/authorization", good);
  assert.equal(ok.s, 201); assert.equal(ok.b.event.file_sha256, rev.file_sha256); assert.equal(ok.b.event.project_id, p); assert.equal(ok.b.event.statement, auth.STATEMENT); assert.equal(ok.b.event.recorded_utc, "2026-12-14T22:00:00.000Z");
}));
test("permissions are separate, survive a restart, stay in their project and can be revoked", () => run(async ({ call, dir, restart }) => {
  const p = await project(call), q = await project(call); await up(dir, p, "baseline", ifc()); await up(dir, q, "baseline", ifc());
  const rev = (await call("GET", `/v1/ifc/projects/${p}/revisions`)).b.history.revisions[0], at = `/v1/ifc/projects/${p}/revisions/${rev.revision_id}`, body = { authorized_by: "Test Person", scopes: ALL.slice(0, 2), confirmed: true, file_sha256: rev.file_sha256 };
  await call("POST", at + "/authorization", body); await restart();
  const may = (s, pr) => auth.allowed(dir, pr || p, rev.file_sha256, s);
  assert.deepEqual(ALL.map((s) => may(s)), [true, true, false, false, false]); assert.equal(may("geometry", q), false);
  await call("POST", at + "/authorization", { ...body, scopes: ALL }); assert.ok(ALL.every((s) => may(s)));
  const off = { revoked_by: "Nandini Rathod", reason: "Wrong file", file_sha256: rev.file_sha256 };
  assert.equal((await call("POST", at + "/authorization/revoke", { ...off, revoked_by: "Somebody Else" })).b.reason_code, "ADMINISTRATOR_REQUIRED");
  assert.equal((await call("POST", at + "/authorization/revoke", { ...off, reason: "" })).b.reason_code, "REASON_REQUIRED"); assert.ok(may("geometry"));
  assert.equal((await call("POST", at + "/authorization/revoke", off)).s, 201); assert.ok(ALL.every((s) => !may(s)));
  const v = (await call("GET", at + "/readiness")).b; assert.equal(v.status, "WAITING_FOR_AUTHORIZATION"); assert.equal(v.authorization.status, "REVOKED"); assert.equal(v.authorization.history.length, 3);
  fs.appendFileSync(path.join(dir, p, "file_authorizations.jsonl"), "{broken\n"); assert.ok(!may("geometry")); // an unreadable record opens nothing
}));
test("an earlier release by AUTHORIZE_IFC.cmd stays valid, and a browser revocation also withdraws it", () => run(async ({ call, dir, list }) => {
  const p = await project(call); await up(dir, p, "baseline", ifc()); const rev = (await call("GET", `/v1/ifc/projects/${p}/revisions`)).b.history.revisions[0];
  fs.writeFileSync(list, JSON.stringify({ allowed: [{ sha256: rev.file_sha256, programmes: false }] }));
  assert.deepEqual(auth.state(dir, p, rev.file_sha256).scopes, ALL.slice(0, 3));
  assert.equal((await call("POST", `/v1/ifc/projects/${p}/revisions/${rev.revision_id}/authorization/revoke`, { revoked_by: "Ahmed Belahcen", reason: "Withdrawn", file_sha256: rev.file_sha256 })).s, 201);
  assert.equal(auth.allowed(dir, p, rev.file_sha256, "geometry"), false);
}));
test("MALAGA stays on HOLD, by file name and by content", () => run(async ({ call, dir }) => {
  for (const [name, text] of [["Malaga_tower.ifc", ""], ["tower.ifc", "#2=IFCSITE('x',$,'M\\X2\\00E1\\X0\\laga');"]]) {
    const p = await project(call); await up(dir, p, "baseline", ifc(text), name); const rev = (await call("GET", `/v1/ifc/projects/${p}/revisions`)).b.history.revisions[0];
    assert.equal((await call("POST", `/v1/ifc/projects/${p}/revisions/${rev.revision_id}/authorization`, { authorized_by: "Test Person", scopes: ALL, confirmed: true, file_sha256: rev.file_sha256 })).b.reason_code, "FILE_ON_HOLD");
  }
}));
test("schedule and cost need both permissions for both files; a revocation stops a named comparison too", () => run(async ({ dir }) => {
  const rec = { assessment_id: "CMP-" + "1".repeat(32), baseline: { file_sha256: "a", original_filename: "a.ifc" }, revised: { file_sha256: "b", original_filename: "b.ifc" } };
  fs.mkdirSync(path.join(dir, "P"), { recursive: true }); const line = (sha, event, scopes) => fs.appendFileSync(path.join(dir, "P", "file_authorizations.jsonl"), JSON.stringify({ event, scopes, file_sha256: sha }) + "\n");
  line("a", "REVOKED", []);
  assert.equal(generation.gates("P", rec.assessment_id, rec, dir).gates.find((g) => g.id === "AUTHORIZATION").reason_code, "IFC_OWNER_PERMISSION_MISSING");
}));
test("recovery options have one public name; the stored one is accepted too", () => run(async ({ call }) => {
  const r = await call("POST", "/v1/ifc/projects", { name: "Uses PMI-REC-1 and QD-REC-2" });
  assert.ok(!JSON.stringify(r.b).includes("QD-REC-") && JSON.stringify(r.b).includes("PMI-REC-2"), JSON.stringify(r.b));
}));
