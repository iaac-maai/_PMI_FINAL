// IFC upload and revision history (contract R01, Claude 11): developer tests with a STUB transport.
// Only the held tests change IFC_LIVE in memory. Live tests use the unchanged adapter with stub fetch.
// Synthetic bytes only. No real project data is used.
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const SRC = path.join(__dirname, "..", "js", "adapters.js");
const source = fs.readFileSync(SRC, "utf8");

function makeSandbox(src) {
  const calls = [];
  const win = {
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    crypto: {}, TextDecoder, TextEncoder, Uint8Array, Date, Math, JSON, console, btoa,
    document: { createElement: () => ({ innerHTML: "", querySelectorAll: () => [] }) },
    fetch: async function () { throw new Error("no stub installed"); }
  };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(src, ctx);
  return { A: ctx.PMIAdapters, win, calls };
}

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + (detail !== undefined ? " :: " + JSON.stringify(detail) : "")); }
}
function jsonReply(status, body) { return { status: status, ok: status >= 200 && status < 300, json: async () => body }; }
const tick = () => new Promise((r) => setImmediate(r));

(async () => {
  // Part 1 disables IFC upload in memory.
  const LIVE_TOKEN = "var IFC_LIVE = true;";
  const occurrences = source.split(LIVE_TOKEN).length - 1;
  check("test copy: IFC_LIVE declaration matched exactly once", occurrences === 1, { occurrences });
  const served = makeSandbox(source.replace(LIVE_TOKEN, "var IFC_LIVE = false;"));
  let servedFetches = 0;
  served.win.fetch = async function () { servedFetches++; return jsonReply(201, {}); };
  const bytes = new Uint8Array([73, 83, 79, 45, 49, 0, 255]);
  const h1 = await served.A.ifcUpload("P-1", "baseline", "m.ifc", bytes);
  const h2 = await served.A.ifcHistory("P-1");
  const h3 = await served.A.ifcHistory("bad.id");
  check("gate disabled: upload is held and makes no request", h1.held === true && h1.http === -1, h1);
  check("gate disabled: history is held and makes no request", h2.held === true && served.A.ifcHistoryLast().held === true, h2);
  check("gate disabled: invalid project id also makes no request", servedFetches === 0 && h3.held === true, { servedFetches, h3 });
  check("gate disabled: IFC_LIVE reads false", served.A.ifcLive() === false);
  // Programme-edit write path (lead decision, candidate recovery): held, no request, nothing recorded.
  const pe = await served.A.postProgrammeEdit([{ op: "set_dependency", action: "add", predecessor_id: "A", successor_id: "B", relation: "FS", lag_minutes: 0 }]);
  check("gate disabled: programme-edit POST is held and makes no request", pe.held === true && servedFetches === 0, { pe, servedFetches });
  check("gate disabled: the programme-edit source constant is false in the served build", /var PROGRAMME_EDIT_LIVE = false;/.test(source));
  check("gate disabled: programme edit reports unavailable", served.A.programmeEditAvailable() === false);
  check("mode: default is live project", served.A.mode() === "live");
  check("mode: research is accepted, unknown values are ignored", served.A.setMode("research") === "research" && served.A.setMode("mode-2") === "research" && served.A.setMode("live") === "live");

  // Part 2 uses the operational adapter.
  const L = makeSandbox(source);
  check("operational adapter: IFC_LIVE reads true", L.A.ifcLive() === true);
  const recorded = [];
  let respond = null;
  L.win.fetch = function (url, opts) { recorded.push({ url: url, opts: opts }); return respond(url, opts); };

  // Upload: baseline stored (201).
  respond = async () => jsonReply(201, { status: "stored",
    revision: { seq: 1, role: "baseline", file_sha256: "a".repeat(64), size_bytes: 7, original_filename: "m.ifc",
      ifc_schema: "IFC4", ifc_project_global_id: "3x", uploaded_utc: "2026-12-13T09:00:00Z", parent_file_sha256: null, engine_revision_id: null },
    history_length: 1, computation: { status: "NOT_EXECUTED", reason: "NO_QUALIFIED_SCOPE_DECISION", note: "n" } });
  const up = await L.A.ifcUpload("P-1", "baseline", "m.ifc", bytes);
  const reqBody = JSON.parse(recorded[0].opts.body);
  check("live upload: POST to /v1/ifc/revisions with the contract body", recorded[0].url === "/v1/ifc/revisions" && recorded[0].opts.method === "POST"
    && reqBody.project_id === "P-1" && reqBody.role === "baseline" && reqBody.filename === "m.ifc"
    && Buffer.from(reqBody.content_base64, "base64").equals(Buffer.from(bytes)), recorded[0]);
  check("live upload: 201 stored keeps computation NOT_EXECUTED and project label", up.http === 201 && up.body.status === "stored"
    && up.body.computation.status === "NOT_EXECUTED" && up.project === "P-1", up);

  // Duplicate of the same bytes: contract defines no duplicate refusal, so the server's answer (a new revision) is shown as returned.
  respond = async () => jsonReply(201, { status: "stored",
    revision: { seq: 2, role: "baseline", file_sha256: "a".repeat(64), size_bytes: 7, original_filename: "m.ifc",
      ifc_schema: "IFC4", ifc_project_global_id: "3x", uploaded_utc: "2026-12-13T09:01:00Z", parent_file_sha256: "a".repeat(64), engine_revision_id: null },
    history_length: 2, computation: { status: "NOT_EXECUTED", reason: "NO_QUALIFIED_SCOPE_DECISION", note: "n" } });
  const dup = await L.A.ifcUpload("P-1", "baseline", "m.ifc", bytes);
  check("duplicate bytes: frontend does not dedupe; server answer (seq 2) is returned unchanged", dup.http === 201 && dup.body.revision.seq === 2, dup);

  // Revised without baseline: 422 with literal reason.
  respond = async () => jsonReply(422, { status: "refused", reason_code: "BASELINE_REQUIRED", computation: "NOT_EXECUTED" });
  const rev = await L.A.ifcUpload("P-9", "revised", "r.ifc", bytes);
  check("refusal: 422 BASELINE_REQUIRED is kept literally, not stored", rev.http === 422 && rev.body.reason_code === "BASELINE_REQUIRED", rev);

  // Structured 400 and 415.
  respond = async () => jsonReply(400, { status: "refused", reason_code: "PROJECT_ID_INVALID" });
  const bad = await L.A.ifcUpload("P-9", "baseline", "r.ifc", bytes);
  check("refusal: 400 reason literal", bad.http === 400 && bad.body.reason_code === "PROJECT_ID_INVALID", bad);
  respond = async () => jsonReply(415, { status: "refused", reason_code: "CONTENT_TYPE_INVALID" });
  const ct = await L.A.ifcUpload("P-9", "baseline", "r.ifc", bytes);
  check("refusal: 415 reason literal", ct.http === 415 && ct.body.reason_code === "CONTENT_TYPE_INVALID", ct);

  // Network failure.
  respond = async () => { throw new Error("offline"); };
  const net = await L.A.ifcUpload("P-9", "baseline", "r.ifc", bytes);
  check("network failure: http 0, no body", net.http === 0 && net.body === null, net);

  // History: stored list for P-1.
  respond = async (url) => jsonReply(200, { status: "ok", history: { schema: "pmi-ifc-revisions/1", project_id: "P-1",
    revisions: [{ seq: 1, role: "baseline", original_filename: "m.ifc", file_sha256: "a".repeat(64), parent_file_sha256: null, engine_revision_id: null }] } });
  const hist = await L.A.ifcHistory("P-1");
  const histCall = recorded[recorded.length - 1];
  check("history: GET v1/ifc/projects/<id>/revisions, no body", histCall.url === "v1/ifc/projects/P-1/revisions" && histCall.opts.method === "GET" && histCall.opts.body === undefined, histCall);
  check("history: list is labelled with its project", hist.http === 200 && hist.project === "P-1" && hist.body.history.revisions.length === 1, hist);

  // Unknown project: empty list, not an error.
  respond = async () => jsonReply(200, { status: "ok", history: { schema: "pmi-ifc-revisions/1", project_id: "P-NEW", revisions: [] } });
  const empty = await L.A.ifcHistory("P-NEW");
  check("history: unknown project returns an empty list", empty.http === 200 && empty.body.history.revisions.length === 0, empty);

  // Damaged history: 500 literal.
  respond = async () => jsonReply(500, { status: "refused", reason_code: "IFC_HISTORY_UNREADABLE" });
  const dmg = await L.A.ifcHistory("P-DMG");
  check("history: 500 IFC_HISTORY_UNREADABLE kept literally", dmg.http === 500 && dmg.body.reason_code === "IFC_HISTORY_UNREADABLE", dmg);

  // Invalid project id: refused locally, no request.
  const before = recorded.length;
  const inv = await L.A.ifcHistory("P 1");
  check("history: invalid project id is refused locally with no request", inv.local_refusal === "PROJECT_ID_INVALID" && recorded.length === before, inv);

  // Project switching: an older P-A reply that arrives after a newer P-B request must not replace P-B.
  let releaseA;
  respond = (url) => {
    if (url.indexOf("P-A") !== -1) return new Promise((res) => { releaseA = () => res(jsonReply(200, { status: "ok", history: { project_id: "P-A", revisions: [{ seq: 1, role: "baseline", original_filename: "a.ifc", file_sha256: "b".repeat(64) }] } })); });
    return Promise.resolve(jsonReply(200, { status: "ok", history: { project_id: "P-B", revisions: [] } }));
  };
  const pa = L.A.ifcHistory("P-A");
  const pb = await L.A.ifcHistory("P-B");
  releaseA();
  await pa;
  await tick();
  const shown = L.A.ifcHistoryLast();
  check("project switching: late reply for P-A does not replace the latest P-B history", shown.project === "P-B" && shown.body.history.project_id === "P-B", shown);

  // A stub reply with no history object must not render as success.
  respond = async () => jsonReply(200, { status: "ok" });
  const noHist = await L.A.ifcHistory("P-X");
  check("history: 200 without a history object is not treated as stored data", noHist.body.history === undefined);

  // Programme edit, in-memory copy with the write path enabled (test only): a 403 PROGRAMME_EDIT_DISABLED reply makes the control unavailable.
  const PE_TOKEN = "var PROGRAMME_EDIT_LIVE = false;";
  check("test copy: PROGRAMME_EDIT_LIVE declaration matched exactly once", source.split(PE_TOKEN).length - 1 === 1);
  const PE = makeSandbox(source.replace(PE_TOKEN, "var PROGRAMME_EDIT_LIVE = true;"));
  check("programme edit in test copy: available before any reply", PE.A.programmeEditAvailable() === true);
  PE.win.fetch = async function () { return jsonReply(403, { status: "refused", reason_code: "PROGRAMME_EDIT_DISABLED" }); };
  const denied = await PE.A.postProgrammeEdit([{ op: "set_dependency", action: "add", predecessor_id: "A", successor_id: "B", relation: "FS", lag_minutes: 0 }]);
  check("programme edit: 403 PROGRAMME_EDIT_DISABLED is kept literally and the control becomes unavailable", denied.http === 403
    && denied.body.reason_code === "PROGRAMME_EDIT_DISABLED" && PE.A.programmeEditAvailable() === false, denied);

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("FAIL unexpected error :: " + e.message); process.exit(1); });
