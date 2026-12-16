"use strict";
// Who allowed what for one IFC file of one project. A person confirms it in the browser; receiving a file never counts as permission.
// Each answer is one line in the project's file_authorizations.jsonl, bound to the project and the SHA-256 of the file. Lines are only added.
// The latest line for a file decides. Without one, the list written by AUTHORIZE_IFC.cmd (PMI_GEOMETRY_ALLOWLIST) still counts, so earlier releases stay valid.
// Names are typed, not verified: this is a confirmation for internal use on one PC, not a login.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const SCOPES = ["geometry", "comparison", "quantities", "schedules", "cost_time"];
const ADMINISTRATORS = ["Nandini Rathod", "Chloe Hraibeh", "Ahmed Belahcen"];
const STATEMENT = "I confirm that I am authorized to provide this file for the selected internal PMI project operations.";
const HOLD = /m[a\u00e1]laga|angelo/i; // MALAGA is on HOLD
const MAX_BYTES = 12 * 1024 * 1024;
const LOG = "file_authorizations.jsonl";
const refuse = function (status, code) { return { ok: false, status: status, reason_code: code }; };

// A line that cannot be read stops every permission of the project: a lost revocation must not open a file again.
function events(storeDir, projectId) {
  const f = path.join(storeDir, projectId, LOG);
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map(function (l) { return JSON.parse(l); });
}
function listed(sha) {
  try { return JSON.parse(fs.readFileSync(process.env.PMI_GEOMETRY_ALLOWLIST, "utf8")).allowed.find(function (a) { return a && a.sha256 === sha; }) || null; } catch (e) { return null; }
}
// { scopes, event } for one file. event is null when nothing was confirmed in the browser.
function state(storeDir, projectId, sha) {
  let last = null;
  if (storeDir && projectId) {
    try { last = events(storeDir, projectId).filter(function (e) { return e.file_sha256 === sha; }).pop() || null; } catch (e) { return { scopes: [], event: null, unreadable: true }; }
  }
  if (last) return { scopes: last.event === "AUTHORIZED" ? last.scopes.filter(function (s) { return SCOPES.includes(s); }) : [], event: last };
  const base = SCOPES.slice(0, 3);
  if (!process.env.PMI_GEOMETRY_ALLOWLIST) return { scopes: base, event: null };
  const hit = listed(sha);
  return { scopes: !hit ? [] : hit.programmes === true ? SCOPES.slice() : base, event: null, listed: !!hit };
}
function allowed(storeDir, projectId, sha, scope) { return state(storeDir, projectId, sha).scopes.includes(scope); }
function revoked(storeDir, projectId, sha) { const s = state(storeDir, projectId, sha); return !!s.unreadable || !!s.event && s.event.event === "REVOKED"; }

const fullName = function (v) { const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : ""; return t.length <= 120 && /^\p{L}[\p{L}.'\u2019-]*( \p{L}[\p{L}.'\u2019-]*)+$/u.test(t) ? t : null; };
const exact = function (b, keys) { return b && typeof b === "object" && !Array.isArray(b) && Object.keys(b).sort().join() === keys.slice().sort().join(); };
function add(storeDir, rev, projectId, fields, now) {
  const e = Object.assign({ schema: "pmi-file-authorization/1", event_id: "AUT-" + crypto.randomBytes(8).toString("hex"), project_id: projectId, revision_id: rev.revision_id, role: rev.role,
    original_filename: rev.original_filename, file_sha256: rev.file_sha256, method: "BROWSER_CONFIRMATION", name_check: "TYPED_NOT_VERIFIED", recorded_utc: now }, fields);
  fs.appendFileSync(path.join(storeDir, projectId, LOG), JSON.stringify(e) + "\n");
  return { ok: true, status: 201, event: e };
}
// The declaration alone, before any byte of the file is read: confirmation, full name, purposes in order. Returns { ok, who, scopes } or a refusal.
function declared(body) {
  if (body.confirmed !== true) return refuse(400, "CONFIRMATION_REQUIRED");
  const who = fullName(body.authorized_by), scopes = Array.isArray(body.scopes) ? SCOPES.filter(function (s) { return body.scopes.includes(s); }) : [];
  if (!who) return refuse(400, "FULL_NAME_REQUIRED");
  if (!scopes.length || body.scopes.some(function (s) { return !SCOPES.includes(s); })) return refuse(400, "SCOPES_INVALID");
  // Each operation needs the one before it: no comparison without geometry, no schedule without quantities.
  if (SCOPES.slice(0, scopes.length).some(function (s, i) { return s !== scopes[i]; })) return refuse(400, "SCOPES_INCOMPLETE");
  return { ok: true, who: who, scopes: scopes };
}
// Checks of the file itself. Run only after the declaration was accepted.
function onHold(filename) { return HOLD.test(filename || ""); }
// RC15: a HOLD is released only for exact files named by SHA-256 in generation_inputs/hold_release.json (server configuration, never from a request).
// Every other file whose name or content carries the HOLD words stays refused.
function released(sha) {
  const d = process.env.PMI_GENERATION_INPUTS_DIR; if (!d || !/^[0-9a-f]{64}$/.test(sha || "")) return false;
  try { const j = JSON.parse(fs.readFileSync(path.join(d, "hold_release.json"), "utf8")); return j.schema === "pmi-hold-release/1" && Array.isArray(j.releases) && j.releases.some(function (r) { return r && r.sha256 === sha; }); } catch (e) { return false; }
}
function processable(filename, bytes, schema) {
  // Names inside STEP files may be escaped (\\X2\\00E1\\X0\\ is an accented a).
  if (!released(crypto.createHash("sha256").update(bytes).digest("hex")) && (onHold(filename) || HOLD.test(bytes.toString("latin1").replace(/\\X2\\00E1\\X0\\|\\S\\a|\\X\\E1/gi, "a")))) return refuse(403, "FILE_ON_HOLD");
  if (!["IFC2X3", "IFC4"].includes(schema)) return refuse(422, "SCHEMA_UNSUPPORTED");
  if (bytes.length > MAX_BYTES) return refuse(422, "FILE_TOO_LARGE_TO_PROCESS");
  return null;
}
// The declaration that came with a new upload (POST /v1/ifc/revisions). Checked before the content is decoded, hashed or read.
// body: { authorized_by, scopes, confirmed: true, file_sha256 }, where file_sha256 is the digest the browser computed after the confirmation.
function declaration(body) {
  if (body === undefined || body === null) return refuse(428, "AUTHORIZATION_REQUIRED");
  if (!exact(body, ["authorized_by", "scopes", "confirmed", "file_sha256"])) return refuse(400, "BODY_INVALID");
  const d = declared(body);
  if (!d.ok) return d;
  if (typeof body.file_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(body.file_sha256)) return refuse(400, "FILE_SHA256_INVALID");
  return Object.assign(d, { file_sha256: body.file_sha256 });
}
// Records the declaration of a new upload for the stored revision (method BROWSER_CONFIRMATION, bound to the SHA-256).
function record(storeDir, projectId, rev, d, now) {
  return add(storeDir, rev, projectId, { event: "AUTHORIZED", by: d.who, scopes: d.scopes, statement: STATEMENT, declared_before_reading: true }, now);
}
// body: { authorized_by, scopes, confirmed: true, file_sha256 }. The SHA-256 shows that the person answered for exactly this file.
// For a file stored by an earlier release without a declaration, or after a revocation.
function authorize(storeDir, projectId, rev, body, now) {
  if (!exact(body, ["authorized_by", "scopes", "confirmed", "file_sha256"])) return refuse(400, "BODY_INVALID");
  if (body.file_sha256 !== rev.file_sha256) return refuse(409, "FILE_CHANGED");
  const d = declared(body);
  if (!d.ok) return d;
  let bytes;
  try { bytes = fs.readFileSync(path.join(storeDir, projectId, "objects", rev.file_sha256 + ".ifc")); } catch (e) { return refuse(500, "OBJECT_MISSING"); }
  if (crypto.createHash("sha256").update(bytes).digest("hex") !== rev.file_sha256) return refuse(409, "FILE_CHANGED");
  const no = processable(rev.original_filename, bytes, rev.ifc_schema);
  if (no) return no;
  return add(storeDir, rev, projectId, { event: "AUTHORIZED", by: d.who, scopes: d.scopes, statement: STATEMENT }, now);
}
// body: { revoked_by, reason, file_sha256 }. New processing stops; results that were already computed stay stored.
function revoke(storeDir, projectId, rev, body, now) {
  if (!exact(body, ["revoked_by", "reason", "file_sha256"])) return refuse(400, "BODY_INVALID");
  if (body.file_sha256 !== rev.file_sha256) return refuse(409, "FILE_CHANGED");
  if (!ADMINISTRATORS.includes(body.revoked_by)) return refuse(403, "ADMINISTRATOR_REQUIRED");
  const why = typeof body.reason === "string" ? body.reason.trim() : "";
  if (why.length < 5 || why.length > 500) return refuse(400, "REASON_REQUIRED");
  if (!state(storeDir, projectId, rev.file_sha256).scopes.length) return refuse(409, "NOT_AUTHORIZED");
  return add(storeDir, rev, projectId, { event: "REVOKED", by: body.revoked_by, scopes: [], reason: why }, now);
}
// What the page shows for one file.
function view(storeDir, projectId, rev) {
  const s = state(storeDir, projectId, rev.file_sha256), e = s.event;
  let log = [];
  try { log = events(storeDir, projectId).filter(function (x) { return x.file_sha256 === rev.file_sha256; }).map(function (x) { return { event: x.event, by: x.by, recorded_utc: x.recorded_utc, scopes: x.scopes, reason: x.reason || null }; }).reverse(); } catch (x) { log = []; }
  return { scopes: s.scopes, status: s.unreadable ? "RECORD_UNREADABLE" : e ? e.event : s.scopes.length ? "LISTED" : "WAITING", by: e ? e.by : null, recorded_utc: e ? e.recorded_utc : null, history: log };
}
module.exports = { SCOPES, ADMINISTRATORS, STATEMENT, MAX_BYTES, state, allowed, revoked, authorize, revoke, view, declaration, onHold, released, processable, record };
