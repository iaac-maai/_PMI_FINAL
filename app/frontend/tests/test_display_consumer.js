// SEQ display decision consumer (SEQ_DISPLAY_DECISION_CONTRACT_R01 section 5). Developer tests on synthetic fixtures only.
// The consumer is PREPARED, NOT WIRED: nothing in the app calls it, so display stays mode 4.
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const crypto = require("crypto");

const APP = path.join(__dirname, "..", "js");
const win = {
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  crypto: {}, TextDecoder, TextEncoder, Uint8Array, Date, Math, JSON, console, btoa,
  document: { createElement: () => ({ innerHTML: "", querySelectorAll: () => [] }) }
};
win.window = win;
const ctx = vm.createContext(win);
const source = fs.readFileSync(path.join(APP, "adapters.js"), "utf8");
vm.runInContext(source, ctx);
const A = ctx.PMIAdapters;

const sha = (s) => crypto.createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex");
const hasher = async (s) => sha(s);

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + (detail !== undefined ? " :: " + JSON.stringify(detail) : "")); }
}

// Synthetic fixture: a computed-looking envelope (SYNTHETIC, not real-project evidence).
const envelope = { mode: "qualified_hypothetical", qualification_ref: "Q-SYN-1", clearance_ref: "C-SYN-1",
  result_ref: { result_id: "R-SYN-1" }, result: { result_id: "R-SYN-1", programme_sha256: "a".repeat(64) } };
const envSha = sha(A.canonicalJson(envelope));
const goodDecision = { contract: "pmi-seq-display-decision/1", decision: "AUTHORIZED", reason_code: null, record_type: "x", record_ids: [],
  evaluated_at_utc: "2026-12-13T08:00:00Z", expired: false, envelope_sha256: envSha, result_id: "R-SYN-1", revision_pair: "r0>r1",
  programme_sha256: "a".repeat(64), audience: "pm" };
const held = { result_id: "R-SYN-1", revision_pair: "r0>r1", programme_sha256: "a".repeat(64), audience: "pm", generation: 3 };
const reply = () => ({ envelope: JSON.parse(JSON.stringify(envelope)), decision: JSON.parse(JSON.stringify(goodDecision)) });
const run = (r, h = held, gen = 3, hs = hasher) => A.consumeDisplayReply(r, h, hs, gen);

(async () => {
  // Canonical serialization and the provisional vector from Claude 4 (reproduced here; Claude 5 still to confirm).
  const unavailable = { mode: "unavailable", qualification_ref: null, clearance_ref: null, result_ref: null, result: null };
  check("canonical serialization matches the provisional vector string",
    A.canonicalJson(unavailable) === '{"clearance_ref":null,"mode":"unavailable","qualification_ref":null,"result":null,"result_ref":null}');
  check("provisional vector hash reproduces", sha(A.canonicalJson(unavailable)) === "4899cbc7ca4e1a5b2793941a52d616977bcf827f02817eaf2d3eb16f6ea3a621");
  let threw = false; try { A.canonicalJson({ x: 1.5 }); } catch (e) { threw = true; }
  check("non-integer number is refused by canonicalization", threw);
  threw = false; try { A.canonicalJson({ x: NaN }); } catch (e) { threw = true; }
  check("NaN is refused by canonicalization", threw);
  threw = false; try { A.canonicalJson({ x: 9007199254740992 }); } catch (e) { threw = true; }
  check("unsafe integer (2^53) is refused by canonicalization", threw);
  check("largest safe integer is accepted", A.canonicalJson({ x: 9007199254740991 }) === '{"x":9007199254740991}');
  check("keys are ordered by code point", A.canonicalJson({ "\uFF5E": 1, "\u{1F600}": 2, "a": 3 }) === '{"a":3,"\uFF5E":1,"\u{1F600}":2}');

  // Two-key reply rule
  let extraKey = reply(); extraKey.extra = 1;
  const oExtra = await run(extraKey);
  check("reply with a third top-level key fails closed", oExtra.display === false, oExtra);
  let noDecision = reply(); delete noDecision.decision;
  const oNoDec = await run(noDecision);
  check("reply missing decision fails closed", oNoDec.display === false, oNoDec);
  // Positive case
  let o = await run(reply());
  check("matching AUTHORIZED reply, held values and hash: display", o.display === true, o);

  // Negative cases: each must fail closed
  const cases = [
    ["missing envelope", (r) => { delete r.envelope; return r; }],
    ["missing decision", (r) => { delete r.decision; return r; }],
    ["extra envelope key", (r) => { r.envelope.extra = 1; return r; }],
    ["wrong contract version", (r) => { r.decision.contract = "pmi-seq-display-decision/2"; return r; }],
    ["decision REFUSED", (r) => { r.decision.decision = "REFUSED"; return r; }],
    ["expired", (r) => { r.decision.expired = true; return r; }],
    ["changed envelope (hash mismatch)", (r) => { r.envelope.mode = "changed"; return r; }],
    ["changed envelope_sha256", (r) => { r.decision.envelope_sha256 = "0".repeat(64); return r; }],
    ["result_id mismatch", (r) => { r.decision.result_id = "R-OTHER"; return r; }],
    ["revision_pair mismatch", (r) => { r.decision.revision_pair = "r9>r10"; return r; }],
    ["programme digest mismatch", (r) => { r.decision.programme_sha256 = "b".repeat(64); return r; }],
    ["programme digest null", (r) => { r.decision.programme_sha256 = null; return r; }],
    ["audience mismatch", (r) => { r.decision.audience = "other"; return r; }],
  ];
  for (const [name, mut] of cases) {
    o = await run(mut(reply()));
    check("fails closed: " + name, o.display === false, o);
  }
  o = await run(reply(), held, 4);
  check("stale generation fails closed", o.display === false, o);
  o = await run(reply(), null);
  check("no held values fails closed", o.display === false, o);
  o = await run(reply(), held, 3, async () => "0".repeat(64));
  check("hasher returning a different hash fails closed", o.display === false, o);
  o = await run(reply(), held, 3, async () => { throw new Error("no crypto"); });
  check("hash unavailable fails closed", o.display === false, o);

  // ---- Race tests (Claude 7 C/3 R03, Codex 3): replies arrive out of order against the live displayCheck ----
  const pending = [];
  win.fetch = function () {
    let res; const p = new Promise(function (r) { res = r; });
    pending.push(res);
    return p.then(function (obj) { return { ok: true, json: async function () { return obj; } }; });
  };
  const raceEnv = { mode: "qualified_hypothetical", programme_sha256: "c".repeat(64), result_ref: { result_id: "R-RACE" },
    result: { result_id: "R-RACE", programme_sha256: "c".repeat(64) } };
  const raceReply = (decision, extra) => Object.assign({ decision: decision, result_id: "R-RACE", revision_pair: "r0>r1",
    programme_sha256: "c".repeat(64), audience: "pm", evaluated_at_utc: "2026-12-13T09:00:00Z", expired: false }, extra || {});
  const cached = () => ctx.PMIAdapters._displayDecisions[A.displayKeyOf(raceEnv, "pm")];

  // S1 cross-generation: old request A, role change, newer request B authorized, then old A authorized
  const pA = A.displayCheck(raceEnv, "pm");
  A.setRole("reviewer");
  const pB = A.displayCheck(raceEnv, "pm");
  pending[1](raceReply("display_authorized"));
  await pB;
  const afterB = cached() && cached().authorized;
  pending[0](raceReply("display_authorized"));
  await pA;
  check("S1: old-generation authorized reply does not overwrite the newer cached decision", afterB === true && cached().authorized === true && cached().generation === A._displayGen, cached());
  // Re-check the same key: the stored record must still be the newer one, and it must not be the obsolete reply's record
  check("S1: the newer decision keeps the current generation", cached().generation === A._displayGen);

  // S2 same generation: B (newer) refused on expiry, then A (older) authorized
  const pA2 = A.displayCheck(raceEnv, "pm");
  const pB2 = A.displayCheck(raceEnv, "pm");
  pending[3](raceReply("EXPIRED", { expired: true }));
  await pB2;
  pending[2](raceReply("display_authorized"));
  await pA2;
  check("S2: older authorized reply does not override the newer expiry refusal", cached().authorized === false && cached().expired === true, cached());

  // S3 transport refusal stays fail closed
  win.fetch = function () { return Promise.reject(new Error("net")); };
  const tr = await A.displayCheck(raceEnv, "pm");
  check("S3: transport refusal is recorded as refused", tr.authorized === false && cached().authorized === false);

  // ---- requestDisplayDecision (route /v1/seq-display-decision; live flag off => never authorized) ----
  ctx.crypto = require("crypto").webcrypto;
  check("live authorized display is off", A.liveAuthorizedDisplay() === false);
  const rEnv = { mode: "qualified_hypothetical", qualification_ref: { qualification_id: "Q-SYN" }, clearance_ref: { clearance_id: "C-SYN" },
    result_ref: { result_id: "R-ROUTE" }, result: { result_id: "R-ROUTE", revision_pair: "r0>r1", programme_sha256: "d".repeat(64) } };
  const rEnvSha = sha(A.canonicalJson(rEnv));
  const routeDec = { contract: "pmi-seq-display-decision/1", decision: "AUTHORIZED", reason_code: null, record_type: "x", record_ids: [],
    evaluated_at_utc: "2026-12-13T09:00:00Z", expired: false, envelope_sha256: rEnvSha, result_id: "R-ROUTE", revision_pair: "r0>r1",
    programme_sha256: "d".repeat(64), audience: "pm" };
  win.fetch = async function (url, opts) {
    const b = JSON.parse(opts.body);
    if (b.audience !== "pm" || b.programme_sha256 !== "d".repeat(64)) throw new Error("body not as expected");
    return { status: 200, ok: true, json: async () => ({ envelope: rEnv, decision: routeDec }) };
  };
  let rec = await A.requestDisplayDecision(rEnv, "pm");
  check("AUTHORIZED reply verified but live flag off: not authorized", rec.authorized === false && rec.bound === true, rec);
  check("note states fail closed with live flag off", /fail closed/.test(rec.note || ""), rec);
  win.fetch = async function () { return { status: 422, ok: false, json: async () => ({ error: "ENVELOPE_INVALID" }) }; };
  rec = await A.requestDisplayDecision(rEnv, "pm");
  check("non-200 route reply is refused with its error", rec.authorized === false && /ENVELOPE_INVALID/.test(rec.error || ""), rec);
  win.fetch = async function () { return { status: 200, ok: true, json: async () => ({ envelope: rEnv, decision: Object.assign({}, routeDec, { decision: "REFUSED", reason_code: "NOT_FOUND", programme_sha256: null, envelope_sha256: rEnvSha }) }) }; };
  rec = await A.requestDisplayDecision(rEnv, "pm");
  check("REFUSED reply keeps its reason code and is not authorized", rec.authorized === false && rec.reason_code === "NOT_FOUND", rec);
  win.fetch = function () { return Promise.reject(new Error("net")); };
  rec = await A.requestDisplayDecision(rEnv, "pm");
  check("route unreachable is refused", rec.authorized === false && /not reachable/.test(rec.error || ""), rec);

  // ---- information assessment (POST v1/information-intelligence/assess; stateless; proposed rules) ----
  // Submission is held (lead directive): no request may leave the browser, and the held state is recorded.
  let fetchCalls = 0;
  win.fetch = async function () { fetchCalls++; return { status: 200, ok: true, json: async () => ({}) }; };
  const ii = await A.postInformationAssessment({ a: 1 }, { b: 2 });
  check("assessment submission is held: no fetch is made", fetchCalls === 0 && A.liveAssessmentSubmit() === false, fetchCalls);
  check("assessment held state is recorded as http -1 with held true", ii.http === -1 && ii.held === true && A.iiResult().held === true, ii);
  check("synthetic example is not loaded by default", A.iiSynthetic() === null);

  // ---- IFC upload (contract R01): project identifier, request body, held submission ----
  check("project identifier accepts letters, digits, underscore and hyphen", A.validIfcProjectId("P-DEMO_01") === true);
  check("project identifier refuses dots, spaces and empty values", A.validIfcProjectId("P.1") === false && A.validIfcProjectId("P 1") === false && A.validIfcProjectId("") === false);
  check("project identifier refuses 65 characters", A.validIfcProjectId("a".repeat(65)) === false);
  const sample = new Uint8Array([0, 1, 2, 250, 251, 252, 65, 66]);
  const body = JSON.parse(A.ifcRequestBody("P-1", "baseline", "m.ifc", sample));
  check("IFC request body carries project, role, filename and base64 bytes", body.project_id === "P-1" && body.role === "baseline" && body.filename === "m.ifc"
    && Buffer.from(body.content_base64, "base64").equals(Buffer.from(sample)), body);
  let ifcFetches = 0;
  const heldWin = { ...win };
  heldWin.window = heldWin;
  vm.runInNewContext(source.replace("var IFC_LIVE = true;", "var IFC_LIVE = false;"), heldWin);
  const heldAdapter = heldWin.PMIAdapters;
  heldWin.fetch = async function () { ifcFetches++; return { status: 201, ok: true, json: async () => ({}) }; };
  const heldUpload = await heldAdapter.ifcUpload("P-1", "baseline", "m.ifc", sample);
  check("IFC upload is held: no fetch is made and the state is recorded", ifcFetches === 0 && heldUpload.held === true && heldAdapter.ifcLive() === false, heldUpload);

  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})();
