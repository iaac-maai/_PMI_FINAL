"use strict";
// Predictive Intelligence, mode B: research inference. Separate from the project on purpose: this module is given no store, project, comparison or
// programme, and imports none. It serves the delivered original Observatory files, and only files listed in the delivery record whose bytes match it.
// Model execution stays with the owner of the model. Until the owner's local mechanism is agreed there is no executor: every inference call is refused.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const BASE = "/v1/research/predictive", ASSETS = "/pmi-observatory/";
const TYPES = { ".mjs": "text/javascript; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".txt": "text/plain; charset=utf-8" };
const NAME = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*(\/[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*)*$/;
const ENTRY = "index.html";
// Research-only start page: the delivered index.html without the four script tags that need the protected files (the three data files, and the original
// controller, which cannot start without them). Built in memory from the checked bytes; the delivered file stays as it is and is still served.
const RESEARCH_ENTRY = "research-only.html";
// Named by the original page, protected by their owner. Never served, even if a file or a delivery record names them; a release of one needs a change here.
const PROTECTED = ["data/model.js", "data/ood_policy.js", "data/examples.js"];
// Released by its owner on 14 December 2026 after the checks C01 to C10: only these exact bytes may be delivered under this name.
const RELEASED = { "data/research.js": "b4c40705426fefe5b76b035cd44ab454ce08aa76576835c1068802d86908298e" };
const NOT_LOADED = PROTECTED.concat("js/app.js");
const MODELS = ["historical-duration-v1", "syn-03"];
const syn03 = require("./research_syn03.js"), duration = require("./research_duration.js");

// delivery.json: { schema: "pmi-observatory-delivery/1", build, source, clearance, files: [{ name, bytes, sha256 }] }. Written by a person from the signed release.
function delivery(dir) {
  if (!dir) return { ok: false, reason_code: "OBSERVATORY_NOT_DELIVERED" };
  let d;
  try { d = JSON.parse(fs.readFileSync(path.join(dir, "delivery.json"), "utf8")); } catch (e) { return { ok: false, reason_code: e.code === "ENOENT" ? "OBSERVATORY_NOT_DELIVERED" : "DELIVERY_RECORD_INVALID" }; }
  const text = function (v) { return typeof v === "string" && v.trim() !== ""; };
  const good = d && d.schema === "pmi-observatory-delivery/1" && text(d.build) && text(d.source) && text(d.clearance) && Array.isArray(d.files) && d.files.length > 0 &&
    new Set(d.files.map(function (f) { return f && f.name; })).size === d.files.length &&
    d.files.every(function (f) { return f && NAME.test(f.name || "") && f.name !== "delivery.json" && !PROTECTED.includes(f.name.toLowerCase()) && (!RELEASED[f.name.toLowerCase()] || RELEASED[f.name.toLowerCase()] === f.sha256) && TYPES[path.extname(f.name)] && Number.isInteger(f.bytes) && /^[0-9a-f]{64}$/.test(f.sha256 || ""); });
  if (!good) return { ok: false, reason_code: "DELIVERY_RECORD_INVALID" };
  return { ok: true, record: d };
}
function readFile(dir, f) {
  let b;
  try { b = fs.readFileSync(path.join(dir, f.name)); } catch (e) { return null; }
  return b.length === f.bytes && crypto.createHash("sha256").update(b).digest("hex") === f.sha256 ? b : null;
}
// The derived page, or null when there is no checked research file or the delivered page does not name each of the four scripts exactly once.
function researchPage(dir, d) {
  const find = function (n) { const f = d.record.files.find(function (x) { return x.name === n; }); return f ? readFile(dir, f) : null; };
  const page = find(ENTRY);
  if (!page || !find("data/research.js") || d.record.files.some(function (f) { return f.name === RESEARCH_ENTRY; })) return null;
  let html = page.toString("utf8");
  for (const n of NOT_LOADED) {
    const parts = html.split('<script src="' + n + '"></script>');
    if (parts.length !== 2) return null;
    html = parts.join("");
  }
  return Buffer.from(html, "utf8");
}

function status(dir) {
  const d = delivery(dir);
  const files = d.ok ? d.record.files.map(function (f) { return { name: f.name, sha256: f.sha256, verified: readFile(dir, f) !== null }; }) : [];
  const ready = d.ok && files.every(function (f) { return f.verified; }) && files.some(function (f) { return f.name === ENTRY; });
  const derived = ready && researchPage(dir, d) !== null;
  return {
    schema: "pmi-research-inference/1", mode: "RESEARCH_INFERENCE", project_bound: false, used_by_project: false,
    observatory: { status: ready ? "READY" : "UNAVAILABLE", reason_code: ready ? null : d.ok ? "OBSERVATORY_FILES_NOT_VERIFIED" : d.reason_code,
      build: d.ok ? d.record.build : null, source: d.ok ? d.record.source : null, clearance: d.ok ? d.record.clearance : null, entry: ready ? ASSETS + (derived ? RESEARCH_ENTRY : ENTRY) : null,
      start: ready ? (derived ? "RESEARCH_ONLY" : "DELIVERED_PAGE") : null, not_loaded: derived ? NOT_LOADED.slice() : [], files: files,
      withheld: PROTECTED.map(function (n) { return { name: n, reason_code: "PROTECTED_DATA_NOT_AVAILABLE" }; }) },
    models: MODELS.map(function (id) { return id === "syn-03" ? syn03.status() : id === "historical-duration-v1" ? duration.status() : { model_id: id, inference: "UNAVAILABLE", reason_code: "OWNER_EXECUTION_NOT_CONFIGURED" }; }),
  };
}

// Returns true when the request belonged to research mode and has been answered.
function handle(req, res, url, dir, sendJson) {
  if (url.startsWith(ASSETS)) {
    if (req.method !== "GET") { sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" }); return true; }
    const d = delivery(dir), name = url.slice(ASSETS.length), f = d.ok ? d.record.files.find(function (x) { return x.name === name; }) : null;
    if (PROTECTED.includes(name.toLowerCase())) { sendJson(res, 503, { status: "unavailable", reason_code: "PROTECTED_DATA_NOT_AVAILABLE" }); return true; }
    if (!d.ok) { sendJson(res, 503, { status: "unavailable", reason_code: d.reason_code }); return true; }
    const derived = name === RESEARCH_ENTRY && !f ? researchPage(dir, d) : null;
    if (!f && !derived) { sendJson(res, 404, { status: "refused", reason_code: "FILE_NOT_IN_DELIVERY" }); return true; }
    const b = derived || readFile(dir, f);
    if (!b) { sendJson(res, 503, { status: "unavailable", reason_code: "FILE_IDENTITY_MISMATCH" }); return true; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(name)], "Content-Length": b.length, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "connect-src 'none'; frame-ancestors 'self'" });
    res.end(b);
    return true;
  }
  if (url !== BASE && !url.startsWith(BASE + "/")) return false;
  if (url === BASE + "/status") { if (req.method === "GET") sendJson(res, 200, status(dir)); else sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" }); return true; }
  const m = url.match(/^\/v1\/research\/predictive\/models\/([a-z0-9-]+)\/(evaluate|inspect)$/);
  if (!m || !MODELS.includes(m[1])) { sendJson(res, 404, { status: "refused", reason_code: "RESEARCH_ROUTE_NOT_FOUND" }); return true; }
  if (req.method !== "POST") { sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" }); return true; }
  if (m[1] === "syn-03" || m[1] === "historical-duration-v1") { const host = m[1] === "syn-03" ? syn03 : duration; // RC15: Ahmed's verified SYN-03 package, only when it is configured and every file matches its pinned SHA-256
    const done = function (r) { sendJson(res, r.status, r.body); };
    if (m[2] === "inspect") { req.resume(); done(host.inspect()); return true; }
    const chunks = []; let size = 0;
    req.on("data", function (c) { size += c.length; if (size <= 4096) chunks.push(c); });
    req.on("end", function () { done(size > 4096 ? { status: 413, body: { status: "refused", reason_code: "BODY_TOO_LARGE" } } : host.evaluate(Buffer.concat(chunks).toString("utf8"))); });
    return true;
  }
  req.resume(); // the body is not read or kept
  sendJson(res, 503, { status: "unavailable", reason_code: "OWNER_EXECUTION_NOT_CONFIGURED", value: null });
  return true;
}
module.exports = { handle, status, delivery, BASE, ASSETS };
