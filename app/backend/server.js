/*
 * Local display-authorization backend (Claude 11), per the lead's decision of 12 December 2026.
 *
 * - Binds to 127.0.0.1 only. Not for public exposure.
 * - The browser sends an envelope and audience; the backend decides. The browser never grants authorization.
 * - Time is backend-controlled (D2). The clock is injectable for isolated tests only; the default is the host clock.
 *   If the clock gives an invalid time, every decision fails closed (UNVERIFIED).
 * - Registry access goes only through registry/src/registry.js (verify, loadRegistry).
 * - Every decision reports the evaluation timestamp it used.
 *
 * Endpoints:
 *   GET  /v1/health          -> registry load status and the backend clock reading
 *   POST /v1/display-check   -> body { envelope, audience } ; returns { decision, reason_code, record_type, record_ids, evaluated_at_utc }
 */
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const registry = require(path.join(__dirname, "..", "registry", "src", "registry.js"));
const programmeEdit = require(path.join(__dirname, "src", "programme_edit.js"));
const informationIntelligence = require(path.join(__dirname, "src", "information_intelligence.js"));
const graphExport = require(path.join(__dirname, "src", "graph_export.js"));
const iiPersisted = require(path.join(__dirname, "src", "ii_persisted.js"));
const intelligenceGraph = require(path.join(__dirname, "src", "intelligence_graph.js"));
const predictiveWorkspace = require(path.join(__dirname, "src", "predictive_workspace.js"));
const predictiveFeatures = require(path.join(__dirname, "src", "predictive_features.js"));
const cfiService = require(path.join(__dirname, "src", "cfi_service.js"));
const researchInference = require(path.join(__dirname, "src", "research_inference.js"));
const raci = require(path.join(__dirname, "src", "raci.js"));
const ifcReadiness = require(path.join(__dirname, "src", "ifc_readiness.js"));
const fileAuthorization = require(path.join(__dirname, "src", "file_authorization.js"));
const recoveryCost = require(path.join(__dirname, "src", "recovery_cost.js"));
const operations = require(path.join(__dirname, "src", "operations.js"));
const environmentalBridge = require(path.join(__dirname, "src", "environmental_bridge.js"));
const envLookup = require(path.join(__dirname, "src", "environmental_lookup.js"));
const ifcStore = require(path.join(__dirname, "src", "ifc_store.js"));
const ifcCompare = require(path.join(__dirname, "src", "ifc_compare.js"));
const iiIntegration = require(path.join(__dirname, "src", "ii_integration.js"));
const schedulingAdapter = require(path.join(__dirname, "src", "scheduling_adapter.js"));
const schedulingAssessment = require(path.join(__dirname, "src", "scheduling_assessment.js"));
const schedulingInvoke = require(path.join(__dirname, "src", "scheduling_ii_invoke.js"));
const schedulingResults = require(path.join(__dirname, "src", "scheduling_result_store.js"));
const concreteQuantities = require(path.join(__dirname, "src", "concrete_quantities.js"));
const quantityResolution = require(path.join(__dirname, "src", "quantity_resolution.js"));
const activityRegister = require(path.join(__dirname, "src", "activity_register.js"));
const concreteProgramme = require(path.join(__dirname, "src", "concrete_programme.js"));
const concreteGeneration = require(path.join(__dirname, "src", "concrete_generation.js"));
// Information Intelligence R1 package (orchestrator), vendored unmodified from PMI_Information_Intelligence_Integration_R1_20261213.zip
// (sha256 72d202fc…6630; 34 manifest entries verified 13 Dec 2026).
const II_PACKAGE_ROOT = path.join(__dirname, "vendor", "ii_r1");
const ifcDownstream = require(path.join(__dirname, "src", "ifc_downstream.js"));
const CMP_MAX_BODY_BYTES = 64 * 1024;
// Base64 JSON upload: a 50 MB IFC file is about 67 MB as base64, plus JSON framing.
const IFC_MAX_BODY_BYTES = 70 * 1024 * 1024;
const II_MAX_BODY_BYTES = 4 * 1024 * 1024; // changes.json can exceed the programme-edit limit

const DEFAULT_REGISTRY = path.join(__dirname, "..", "registry", "registry_production.json");
const DEFAULT_PROGRAMME_STORE = path.join(__dirname, "data", "store");
const DEFAULT_PROFILE_STORE = path.join(__dirname, "profiles");
const DEFAULT_AUDIT_DIR = path.join(__dirname, "data", "audit");
const SESSION_HEADER = "x-pmi-session-id";

// Declared session identifier, if the caller sends one. It is not authenticated and is logged as declared only.
function declaredSessionId(req) {
  const v = req.headers[SESSION_HEADER];
  return typeof v === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(v) ? v : null;
}

// Draft provenance register (data/store/provenance.json). Missing or unreadable means no entries.
function readProvenance(storeDir) {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(storeDir, "provenance.json"), "utf8"));
    return p && typeof p.entries === "object" && p.entries !== null ? p.entries : {};
  } catch (e) {
    return {};
  }
}
const MAX_BODY_BYTES = 256 * 1024;
const DEFAULT_PORT = 8811; // loopback only; not 8802 (held application), not 8870 (V5 demonstration)
const HEX64 = /^[0-9a-f]{64}$/;

// SEQ display decision contract (R01, pmi-seq-display-decision/1). Helpers for the route below.
const SEQ_DECISION_CONTRACT = "pmi-seq-display-decision/1";
const SEQ_ENVELOPE_KEYS = ["mode", "qualification_ref", "clearance_ref", "result_ref", "result"];
function seqSha256Hex(text) {
  return require("node:crypto").createHash("sha256").update(text, "utf8").digest("hex");
}
function pickKeys(obj, keys) {
  const out = {};
  keys.forEach(function (k) { out[k] = obj[k]; });
  return out;
}
// Reply: exactly two top-level keys. Envelope is returned as received; the decision carries the bindings.
function seqReply(envelope, decision) {
  return { envelope: envelope === undefined ? null : envelope, decision: decision };
}
function seqRefusal(reason, recordType, recordIds, evaluatedAt) {
  return {
    qualification: null,
    applicability: null,
    release: null,
    validity: null,
    contract: SEQ_DECISION_CONTRACT,
    decision: "REFUSED",
    reason_code: reason,
    record_type: recordType,
    record_ids: recordIds,
    evaluated_at_utc: evaluatedAt,
    expired: false,
    envelope_sha256: null,
    result_id: null,
    revision_pair: null,
    programme_sha256: null,
    audience: null,
  };
}

function trustedNow(clock) {
  try {
    const d = clock();
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null;
    return d;
  } catch (e) {
    return null;
  }
}

// Recovery options carry one public name, PMI-REC-n. Stored records, engine inputs and their hashes keep the original identifier QD-REC-n.
// The two names meet only here: every JSON reply leaves with the public name, and every request body is read back to the stored one.
const publicNames = function (text) { return text.replace(/\bQD-REC-(?=\d)/g, "PMI-REC-"); };
const storedNames = function (text) { return text === null ? null : text.replace(/\bPMI-REC-(?=\d)/g, "QD-REC-"); };
function sendJson(res, status, obj) {
  const body = publicNames(JSON.stringify(obj));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

// Strict request decode: malformed UTF-8 is refused, never replaced with U+FFFD (Claude 5 finding). Returns null when invalid.
// Reads a JSON body up to a size limit. Anything that is not valid JSON is handed on as null and refused by the caller.
function readJsonBody(req, res, limit, done) {
  if (String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") return sendJson(res, 415, { status: "refused", reason_code: "CONTENT_TYPE_INVALID" });
  const chunks = [];
  let size = 0;
  req.on("data", function (c) { size += c.length; if (size <= limit) chunks.push(c); });
  req.on("error", function () { /* connection closed by client */ });
  req.on("end", function () {
    if (size > limit) return sendJson(res, 413, { status: "refused", reason_code: "BODY_TOO_LARGE" });
    const raw = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
    let body = null;
    try { body = raw === null ? null : JSON.parse(raw); } catch (e) { body = null; }
    done(body);
  });
}
function strictUtf8OrNull(buf) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { return null; }
}

function createBackend(options) {
  const opts = options || {};
  const clock = opts.clock || (() => new Date());
  const registryPath = opts.registryPath || DEFAULT_REGISTRY;
  const staticRoot = opts.staticRoot || null;
  // Programme store: baselines under programmes/, proposals under proposals/. Tests pass a temporary directory.
  // Dependency profiles come from a separate directory. No default is set, so with none supplied every removal is refused.
  // Profiles directory: the identified custody directory (backend/profiles, manifest MANIFEST.json). No profile is
  // admitted there yet, so every removal is refused as EDIT_PROFILE_UNRESOLVED.
  const programmeStore = programmeEdit.makeStore(opts.programmeStoreDir || DEFAULT_PROGRAMME_STORE, opts.profileStoreDir || DEFAULT_PROFILE_STORE);

  // DISPLAY-03 (PMI-LEAD-20261212-DISPLAY-03; lead decision): programme-digest binding is mandatory for computational display.
  // The digest the browser presents must equal the digest the result claims, and that digest must be recomputable from
  // stored programme content. Only baseline programmes (programmes/<sha>.json) carry a full body; proposals store edits,
  // not a body, so they are NOT_RECOMPUTABLE and fail closed. Returns null when bound, else a refusal reason code.
  function programmeGate(envelope, progDigest) {
    if (!progDigest || !HEX64.test(progDigest)) return "PROGRAMME_DIGEST_MISSING";
    const result = envelope && envelope.result;
    if (!result || result.programme_sha256 !== progDigest) return "PROGRAMME_DIGEST_MISMATCH";
    const file = path.join(programmeStore.dir, "programmes", progDigest + ".json");
    if (fs.existsSync(file)) {
      // A stored baseline that cannot be digested (for example an unsafe integer) fails closed, never throws.
      let base = null;
      try { base = programmeStore.loadBase(progDigest); } catch (e) { base = null; }
      return base === null ? "PROGRAMME_CONTENT_MISMATCH" : null;
    }
    const proposal = path.join(programmeStore.dir, "proposals", progDigest + ".json");
    return fs.existsSync(proposal) ? "PROGRAMME_NOT_RECOMPUTABLE" : "PROGRAMME_NOT_FOUND";
  }
  // Audit log (JSON lines, one per state-changing request). Tests pass a temporary store, so audit goes beside it.
  const ifcStoreDir = opts.ifcStoreDir || ifcStore.DEFAULT_IFC_STORE;
  // RC14 (W05): quantities of a stored file are resolved once (authored, else measured from the geometry) and read by every page from the store.
  // The running service also resolves new and newly authorized files in the background; tests resolve only on the routes that need it.
  quantityResolution.useStore(ifcStoreDir);
  const resolveLater = function (projectId, sha) { if (opts.backgroundQuantities) quantityResolution.ensure(ifcStoreDir, projectId, sha).catch(function () { /* the routes resolve again */ }); };
  const auditDir = opts.auditDir || (opts.programmeStoreDir ? path.join(opts.programmeStoreDir, "audit") : DEFAULT_AUDIT_DIR);

  // Lightweight audit record for POST /v1/programme-edit. Logs identifiers and outcomes only: no credentials, no
  // request body, no personal data. Declared session identity is not authentication. A failure to write is reported
  // on stderr and never changes the HTTP response.
  function auditEdit(req, body, out, httpStatus) {
    try {
      const now = trustedNow(clock);
      const baseSha = body && typeof body.base_programme_sha256 === "string" ? body.base_programme_sha256 : null;
      const baselineId = baseSha === BASELINE_PIN.programme_sha256 ? "PG-BASE" : null;
      const projectId = baselineId ? (baselineView(programmeStore.dir).project_id || null) : null;
      let revisionId = null;
      if (out && out.proposal_stored === true && typeof out.programme_sha256 === "string" && /^[0-9a-f]{64}$/.test(out.programme_sha256)) {
        try {
          const rec = JSON.parse(fs.readFileSync(path.join(programmeStore.dir, "proposals", out.programme_sha256 + ".json"), "utf8"));
          revisionId = rec.revision_id || null;
        } catch (e) {
          revisionId = null;
        }
      }
      const entry = {
        timestamp_utc: now ? now.toISOString() : null,
        request_id: crypto.randomUUID(),
        method: req.method,
        endpoint: "/v1/programme-edit",
        http_status: httpStatus,
        project_id: projectId,
        baseline_id: baselineId,
        base_programme_sha256: baseSha,
        revision_id: revisionId,
        resulting_programme_sha256: out && typeof out.programme_sha256 === "string" ? out.programme_sha256 : null,
        declared_session_id: declaredSessionId(req),
        identity_basis: "declared_header_unauthenticated",
        requested_edit_types: body && Array.isArray(body.edits)
          ? body.edits.map(function (e) { return e && typeof e === "object" ? (e.op === "set_dependency" ? "set_dependency:" + e.action : String(e.op)) : "invalid"; })
          : [],
        outcome: out && typeof out.status === "string" ? out.status : "error",
        refusal_code: out && typeof out.refusal_code === "string" ? out.refusal_code : null,
        failed_edit_index: out && typeof out.failed_edit_index === "number" ? out.failed_edit_index : null,
        proposal_stored: out ? out.proposal_stored === true : false,
      };
      fs.mkdirSync(auditDir, { recursive: true });
      fs.appendFileSync(path.join(auditDir, "requests.jsonl"), JSON.stringify(entry) + "\n", "utf8");
    } catch (e) {
      console.error("audit write failed: " + (e && e.message));
    }
  }
  // Reloaded on every request (Claude 5 blocking item 1): a revocation written to the file takes effect at once.
  // Same production checks each time: synthetic records refused, PATHTEST at the canonical path refused.
  function currentRegistry() { return registry.loadRegistry(registryPath); }

  const observatoryDir = (options && options.observatoryDir) || null;
  return http.createServer(function (req, res) {
    const url = req.url.split("?")[0];

    // Host check on every route (DNS-rebinding guard). Only the loopback origin of this server is accepted.
    const hostPort = req.socket.localPort;
    const hostHeader = String(req.headers.host || "");
    if (hostHeader !== "127.0.0.1:" + hostPort && hostHeader !== "localhost:" + hostPort) {
      return sendJson(res, 403, { error: "host not allowed" });
    }

    // Research inference (Predictive Intelligence, mode B). Receives no store and no project: it cannot read or change project results.
    if (researchInference.handle(req, res, url, observatoryDir, sendJson)) return;

    if (url === "/v1/health") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
      const now = trustedNow(clock);
      const reg = currentRegistry();
      return sendJson(res, 200, {
        registry_loaded: reg.ok === true,
        registry_reason: reg.ok === true ? null : reg.reason,
        clock_valid: now !== null,
        evaluated_at_utc: now ? now.toISOString() : null,
      });
    }

    if (url === "/v1/display-check") {
      if (req.method !== "POST") return sendJson(res, 405, { error: "method not allowed" });
      // Host must be the loopback origin of this server (no DNS-rebinding or cross-host use).
      const port = req.socket.localPort;
      const host = String(req.headers.host || "");
      if (host !== "127.0.0.1:" + port && host !== "localhost:" + port) {
        return sendJson(res, 403, { decision: "refuse", reason_code: "UNVERIFIED", error: "host not allowed" });
      }
      // Only JSON bodies. A text/plain cross-origin POST never reaches the verifier.
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.startsWith("application/json")) {
        return sendJson(res, 415, { decision: "refuse", reason_code: "UNVERIFIED", error: "content-type must be application/json" });
      }
      let size = 0;
      const chunks = [];
      let aborted = false;
      req.on("data", function (c) {
        size += c.length;
        if (size > MAX_BODY_BYTES) {
          aborted = true;
          sendJson(res, 413, { error: "body too large" });
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on("end", function () {
        if (aborted) return;
        let body;
        try {
          const rawText = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
          if (rawText === null) return sendJson(res, 400, { decision: "refuse", reason_code: "UNVERIFIED", error: "request is not valid UTF-8" });
          // Raw-text ingest check (SEQ-INTEGRATION-06 §4): 41.0 and similar literals are refused before parsing.
          if (programmeEdit.rawNumberLiteralCheck(rawText)) {
            return sendJson(res, 400, { decision: "refuse", reason_code: "NON_CANONICAL_NUMBER", error: "non-canonical number literal" });
          }
          body = JSON.parse(rawText);
        } catch (e) {
          return sendJson(res, 400, { decision: "refuse", reason_code: "UNVERIFIED", error: "invalid JSON" });
        }
        const now = trustedNow(clock);
        if (now === null) {
          return sendJson(res, 200, { decision: "refuse", reason_code: "UNVERIFIED", record_type: null, record_ids: [], evaluated_at_utc: null });
        }
        const evaluatedAt = now.toISOString();
        const audience = body && typeof body.audience === "string" ? body.audience : null;
        const progDigest = body && typeof body.programme_sha256 === "string" ? body.programme_sha256 : null;
        const gate = programmeGate(body && body.envelope, progDigest);
        const out = gate
          ? { ok: false, reason_code: gate, record_type: null, record_ids: [] }
          : registry.verify(body && body.envelope, audience, evaluatedAt, currentRegistry());
        const authorized = out.ok === true;
        const base = {
          decision: authorized ? "display_authorized" : "refuse",
          reason_code: out.reason_code,
          record_type: out.record_type,
          record_ids: out.record_ids,
          evaluated_at_utc: evaluatedAt,
          note: "Authorization applies at evaluated_at_utc only. Mode 4 is the fallback on any refusal.",
        };
        // PROVISIONAL (COORDINATION-02 §8; lead decision on programme binding PENDING). Off unless PMI_DISPLAY_SHAPE=narrowed.
        // Echoes come only from fields checked by programmeGate and registry.verify, and only when authorized.
        // DISPLAY-03: programme_sha256 is echoed only when the gate passed (the digest was recomputed from stored content).
        if (process.env.PMI_DISPLAY_SHAPE !== "narrowed") return sendJson(res, 200, base);
        const verifiedResult = authorized && body.envelope && body.envelope.result ? body.envelope.result : null;
        return sendJson(res, 200, Object.assign(base, {
          result_id: verifiedResult ? verifiedResult.result_id : null,
          revision_pair: verifiedResult ? verifiedResult.revision_pair : null,
          programme_sha256: authorized ? progDigest : null,
          audience: authorized ? audience : null,
          expired: out.reason_code === "EXPIRED",
        }));
      });
      return;
    }

    // SEQ display decision route (contract SEQ_DISPLAY_DECISION_CONTRACT_R01, pmi-seq-display-decision/1; lead decision
    // PMI-LEAD-20261213-SEQ-INTEGRATION-05 §1). Reply: {envelope, decision}. The envelope is the five-key R05 §6.1 object
    // as received and verified. decision is AUTHORIZED only when the programme gate and the registry both pass; otherwise
    // REFUSED with every binding field null. Browser clocks and browser-supplied decisions are never used.
    if (url === "/v1/seq-display-decision") {
      // Reply shapes (contract §2): success is 200 with exactly {envelope, decision}; every other reply is non-200 with
      // exactly {error} and carries no envelope or decision.
      if (req.method !== "POST") return sendJson(res, 405, { error: "METHOD_NOT_ALLOWED" });
      const port = req.socket.localPort;
      const host = String(req.headers.host || "");
      if (host !== "127.0.0.1:" + port && host !== "localhost:" + port) {
        return sendJson(res, 403, { error: "HOST_NOT_ALLOWED" });
      }
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.startsWith("application/json")) {
        return sendJson(res, 415, { error: "CONTENT_TYPE_NOT_ALLOWED" });
      }
      let size = 0;
      const chunks = [];
      let aborted = false;
      req.on("data", function (c) {
        size += c.length;
        if (size > MAX_BODY_BYTES) {
          aborted = true;
          sendJson(res, 413, { error: "BODY_TOO_LARGE" });
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on("end", function () {
        if (aborted) return;
        let body;
        const rawText = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
        if (rawText === null) return sendJson(res, 400, { error: "BODY_INVALID_UTF8" });
        // Raw-text ingest check (SEQ-INTEGRATION-06 §4): 41.0 and similar literals are refused before parsing.
        if (programmeEdit.rawNumberLiteralCheck(rawText)) return sendJson(res, 422, { error: "NON_CANONICAL_NUMBER" });
        try { body = JSON.parse(rawText); } catch (e) {
          return sendJson(res, 400, { error: "INVALID_JSON" });
        }
        const envelope = body && typeof body === "object" ? body.envelope : undefined;
        const audience = body && typeof body.audience === "string" ? body.audience : null;
        const progDigest = body && typeof body.programme_sha256 === "string" ? body.programme_sha256 : null;
        const now = trustedNow(clock);
        if (now === null) return sendJson(res, 503, { error: "UNVERIFIED" });
        const evaluatedAt = now.toISOString();

        // Malformed envelope: request-shape refusal, non-200, {error} only.
        if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) return sendJson(res, 422, { error: "ENVELOPE_INVALID" });
        if (Object.keys(envelope).sort().join(",") !== SEQ_ENVELOPE_KEYS.slice().sort().join(",")) return sendJson(res, 422, { error: "ENVELOPE_INVALID" });
        // Only the canonical-form step may refuse here (a value the canonical form does not accept).
        let canonicalText;
        try {
          canonicalText = programmeEdit.canonicalize(pickKeys(envelope, SEQ_ENVELOPE_KEYS));
        } catch (e) {
          return sendJson(res, 422, { error: "ENVELOPE_INVALID" });
        }
        const envelopeSha = seqSha256Hex(canonicalText);

        const refuse = function (reason, extra) {
          return sendJson(res, 200, seqReply(envelope, Object.assign(seqRefusal(reason, null, [], evaluatedAt), extra || {})));
        };
        const gate = programmeGate(envelope, progDigest);
        const out = gate
          ? { ok: false, reason_code: gate, record_type: null, record_ids: [] }
          : registry.verify(envelope, audience, evaluatedAt, currentRegistry());
        if (out.ok !== true) {
          return refuse(out.reason_code, { record_type: out.record_type || null, record_ids: out.record_ids || [], expired: out.reason_code === "EXPIRED" });
        }

        // §4 condition on references (Claude 4 decision): qualification_ref and clearance_ref must resolve to records that
        // decided the outcome. Checked by membership in the registry's record_ids.
        const qualId = envelope.qualification_ref && envelope.qualification_ref.qualification_id;
        const clrId = envelope.clearance_ref && envelope.clearance_ref.clearance_id;
        const ids = out.record_ids || [];
        if (!qualId || !clrId || ids.indexOf(qualId) === -1 || ids.indexOf(clrId) === -1) {
          return refuse("NOT_FOUND", { record_type: out.record_type || null, record_ids: ids });
        }

        // §4 conditions 5 and 6: applicability and release must come from the registry and its §3 objects. The current
        // registry does not emit them, so every request is refused here with a stated reason (fail closed).
        if (!out.applicability || !out.release || !out.validity) {
          return refuse("UNVERIFIED", {
            record_type: out.record_type || null,
            record_ids: ids,
            applicability: { determination: null, reason: "APPLICABILITY_AND_RELEASE_NOT_IMPLEMENTED_IN_REGISTRY", record_id: null },
          });
        }
        if (out.applicability.determination !== "ESTABLISHED") {
          return refuse(out.applicability.reason || "UNVERIFIED", { record_type: out.record_type || null, record_ids: ids, applicability: out.applicability });
        }
        if (!out.release || out.release.status !== "PERMITTED") {
          return refuse("CLEARANCE_MISMATCH", { record_type: out.record_type || null, record_ids: ids, release: out.release || null });
        }

        const result = envelope.result;
        return sendJson(res, 200, seqReply(envelope, {
          contract: SEQ_DECISION_CONTRACT,
          decision: "AUTHORIZED",
          reason_code: null,
          record_type: out.record_type,
          record_ids: ids,
          evaluated_at_utc: evaluatedAt,
          expired: false,
          envelope_sha256: envelopeSha,
          result_id: result.result_id,
          revision_pair: result.revision_pair,
          programme_sha256: progDigest,
          audience: audience,
          qualification: out.qualification || null,
          applicability: out.applicability,
          release: out.release,
          validity: out.validity,
        }));
      });
      req.on("error", function () { /* connection closed by client */ });
      return;
    }

    // Read-only baseline view (lead authorisation PMI-LEAD-20261212-GANTT-FINAL-02, routine endpoint).
    // Serves the registered PG-BASE only after its identity is verified against the pinned fixture. Otherwise returns
    // a structured unavailable response. Never substitutes data.
    if (url === "/v1/programme-baseline/PG-BASE") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
      return sendJson(res, 200, baselineView(programmeStore.dir));
    }

    // Information Intelligence assessment (delivered package e18f36e). Stateless: nothing is stored. Body:
    // {changes: <changes.json object>, registers: <registers object>}. Registers the client does not supply are absent
    // and the package reports the unresolved states. Outputs are proposed rules, not independently qualified.
    if (url === "/v1/ifc/revisions") {
      // Preservation only: validates, stores bytes by SHA-256, records history. No geometry or quantity computation runs here.
      // Body: { project_id, role, filename, content_base64, authorization: { authorized_by, scopes, confirmed: true, file_sha256 } }.
      if (req.method !== "POST") return sendJson(res, 405, { error: "method not allowed" });
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.startsWith("application/json")) return sendJson(res, 415, { status: "refused", reason_code: "CONTENT_TYPE_INVALID" });
      let size = 0;
      const chunks = [];
      let tooLarge = false;
      req.on("data", function (c) {
        size += c.length;
        if (size > IFC_MAX_BODY_BYTES) { tooLarge = true; req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", function () {
        if (tooLarge) return;
        let body;
        const rawText = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
        if (rawText === null) return sendJson(res, 400, { status: "refused", reason_code: "BODY_INVALID_UTF8" });
        try { body = JSON.parse(rawText); } catch (e) {
          return sendJson(res, 400, { status: "refused", reason_code: "BODY_INVALID_JSON" });
        }
        if (!body || typeof body !== "object") return sendJson(res, 400, { status: "refused", reason_code: "BODY_INVALID_JSON" });
        // F01: the person's declaration comes first. Without an accepted declaration the content is not decoded, hashed, validated or stored.
        const refused = function (status, code) { return sendJson(res, status, { status: "refused", reason_code: code, computation: "NOT_EXECUTED" }); };
        const d = fileAuthorization.declaration(body.authorization);
        if (!d.ok) return refused(d.status, d.reason_code);
        if (fileAuthorization.onHold(body.filename) && !fileAuthorization.released(d.file_sha256)) return refused(403, "FILE_ON_HOLD");
        const now = trustedNow(clock);
        if (!now) return refused(503, "CLOCK_UNAVAILABLE");
        // Only now is the content read: decoded, size-checked, hashed against the declared SHA-256, checked for HOLD and validated.
        const b64 = body.content_base64;
        if (typeof b64 !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) return refused(400, "CONTENT_BASE64_INVALID");
        const bytes = Buffer.from(b64, "base64");
        if (bytes.length > fileAuthorization.MAX_BYTES) return refused(422, "FILE_TOO_LARGE_TO_PROCESS");
        if (ifcStore.sha256Hex(bytes) !== d.file_sha256) return refused(409, "FILE_CHANGED");
        const v = ifcStore.validateIfcBytes(bytes);
        if (!v.ok) return refused(422, v.reason_code);
        const no = fileAuthorization.processable(body.filename, bytes, v.ifc_schema);
        if (no) return refused(no.status, no.reason_code);
        let r, a;
        try {
          r = ifcStore.storeRevision(ifcStoreDir, {
            project_id: body.project_id, role: body.role, filename: body.filename, bytes: bytes,
          }, now.toISOString());
        } catch (e) {
          return refused(503, "IFC_STORE_UNAVAILABLE");
        }
        if (!r.ok) return refused(r.status, r.reason_code);
        // The declaration is recorded for exactly the stored file (same SHA-256), as the first authorization line of that file.
        try { a = fileAuthorization.record(ifcStoreDir, body.project_id, r.revision, d, now.toISOString()); } catch (e) { a = null; }
        if (!a || !a.ok) return sendJson(res, 503, { status: "refused", reason_code: "AUTHORIZATION_NOT_RECORDED", revision: r.revision, computation: "NOT_EXECUTED" });
        if (r.duplicate) {
          return sendJson(res, 200, {
            status: "DUPLICATE_CONTENT", revision: r.revision, history_length: r.history_length, authorization: a.event,
            note: "Identical content to the current revision. No new revision was created and no assessment was invalidated.",
            computation: { status: "NOT_EXECUTED", reason: "DUPLICATE_CONTENT" },
          });
        }
        resolveLater(body.project_id, r.revision.file_sha256);
        return sendJson(res, 201, {
          status: "stored",
          revision: r.revision,
          history_length: r.history_length,
          authorization: a.event,
          computation: { status: "NOT_EXECUTED", reason: "NO_QUALIFIED_SCOPE_DECISION", note: "Stored only. A valid upload establishes no geometry, quantity or engineering qualification." },
        });
      });
      req.on("error", function () { /* connection closed by client */ });
      return;
    }
    // Project-scoped architectural comparison of two stored revisions (recovered December 3 engine; IFC2X3 only).
    // Body: exactly { baseline_revision_id, revised_revision_id }. Paths, hashes and eligibility are never client-supplied.
    // Both files of a saved comparison must still be authorized for this use.
    const pairAllowed = function (projectId, record, scope) { return [record.baseline, record.revised].every(function (f) { return fileAuthorization.allowed(ifcStoreDir, projectId, f.file_sha256, scope); }); };
    const cmpMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/compare$/);
    if (cmpMatch && req.method === "POST") {
      let projectId;
      try { projectId = decodeURIComponent(cmpMatch[1]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.startsWith("application/json")) return sendJson(res, 415, { status: "refused", reason_code: "CONTENT_TYPE_INVALID" });
      let size = 0;
      const chunks = [];
      let tooLarge = false;
      req.on("data", function (c) {
        size += c.length;
        if (size > CMP_MAX_BODY_BYTES) { tooLarge = true; req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", async function () {
        if (tooLarge) return;
        const rawText = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
        if (rawText === null) return sendJson(res, 400, { status: "refused", reason_code: "BODY_INVALID_UTF8" });
        let body;
        try { body = JSON.parse(rawText); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "BODY_INVALID_JSON" }); }
        const out = await ifcCompare.compareRevisions(ifcStoreDir, projectId, body, trustedNow(clock) ? trustedNow(clock).toISOString() : null);
        if (!out.ok) return sendJson(res, out.status, { status: "refused", reason_code: out.reason_code, execution: { status: "NOT_PERSISTED" } });
        return sendJson(res, out.status, out.record); // 201 = computed now, 200 = this pair was already compared
      });
      req.on("error", function () { /* connection closed by client */ });
      return;
    }
    // Workstream B: stored-input downstream states for a saved comparison. GET only; no body, uploads or declarations.
    const impactMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/impact$/);
    if (impactMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(impactMatch[1]); assessmentId = decodeURIComponent(impactMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const cur = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!cur.ok) return sendJson(res, cur.status, { status: "refused", reason_code: cur.reason_code });
      const curState = ifcStore.comparisonCurrency(ifcStoreDir, projectId, cur.record, ifcCompare.ENGINE_SHAS);
      if (curState.state !== "CURRENT") return sendJson(res, 409, { status: "refused", reason_code: "ASSESSMENT_STALE", current: curState, partial_output: false });
      return ifcDownstream.readDownstream(ifcStoreDir, projectId, assessmentId).then(function (r) {
        if (!r.ok) return sendJson(res, r.status, { status: "refused", reason_code: r.reason_code, partial_output: false });
        return sendJson(res, 200, r.record);
      });
    }
    // Architectural mesh for one side of a saved comparison: GET .../comparisons/:id/mesh?side=baseline|revised.
    const meshMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/mesh$/);
    if (meshMatch && req.method === "GET") {
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(meshMatch[1]); assessmentId = decodeURIComponent(meshMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const side = new URL(req.url, "http://127.0.0.1").searchParams.get("side");
      const m = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (m.ok && !pairAllowed(projectId, m.record, "geometry")) return sendJson(res, 403, { status: "refused", reason_code: "INPUT_NOT_AUTHORIZED" });
      const r = ifcCompare.readMesh(ifcStoreDir, projectId, assessmentId, side);
      if (!r.ok) return sendJson(res, r.status, { status: "refused", reason_code: r.reason_code });
      return sendJson(res, 200, r.record);
    }
    const listMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons$/);
    if (listMatch && req.method === "GET") {
      let projectId;
      try { projectId = decodeURIComponent(listMatch[1]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const r = ifcCompare.listAssessments(ifcStoreDir, projectId);
      if (!r.ok) return sendJson(res, r.status, { status: "refused", reason_code: r.reason_code });
      return sendJson(res, 200, { status: "ok", assessments: r.assessments });
    }
    // Information Intelligence for a stored comparison: computed from the stored record only (no uploads, no client JSON).
    const iiMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/information-intelligence$/);
    if (iiMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(iiMatch[1]); assessmentId = decodeURIComponent(iiMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const iiCur = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!iiCur.ok) return sendJson(res, iiCur.status, { status: "refused", reason_code: iiCur.reason_code });
      const iiState = ifcStore.comparisonCurrency(ifcStoreDir, projectId, iiCur.record, ifcCompare.ENGINE_SHAS);
      if (iiState.state !== "CURRENT") return sendJson(res, 409, { status: "refused", reason_code: "ASSESSMENT_STALE", current: iiState });
      return iiIntegration.readInformationIntelligence(ifcStoreDir, projectId, assessmentId, { packageRoot: II_PACKAGE_ROOT }).then(function (r) {
        return sendJson(res, r.httpStatus, r.body);
      });
    }
    // Imported activity register with its confirmed elements and linked findings (read-only).
    const actMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/activity-register$/);
    if (actMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(actMatch[1]); assessmentId = decodeURIComponent(actMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const a = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!a.ok) return sendJson(res, a.status, { status: "refused", reason_code: a.reason_code });
      const cur = ifcStore.comparisonCurrency(ifcStoreDir, projectId, a.record, ifcCompare.ENGINE_SHAS);
      if (cur.state !== "CURRENT") return sendJson(res, 409, { status: "refused", reason_code: "ASSESSMENT_STALE", current: cur });
      // RC15: a comparison with no imported activity list but a generated concrete programme shows the generated activities (404 before).
      const own = schedulingResults.resultDir(ifcStoreDir, projectId, assessmentId, "concrete");
      const imported = Object.keys(schedulingResults.activityNames(schedulingResults.resultDir(ifcStoreDir, projectId, assessmentId))).length > 0;
      const generated = !imported && schedulingResults.isGenerated(own);
      return iiIntegration.readInformationIntelligence(ifcStoreDir, projectId, assessmentId, { packageRoot: II_PACKAGE_ROOT, persistedOnly: true, recordDir: generated ? own : null }).then(function (i) {
        if (i.httpStatus !== 200 && i.body.reason_code) return sendJson(res, 409, { status: "unavailable", reason_code: i.body.reason_code });
        const r = activityRegister.activityRegister(ifcStoreDir, projectId, a.record, i.httpStatus === 200 ? i.body.view : null, { dir: generated ? own : null, resolved: quantityResolution.forRecord(a.record, ifcStoreDir) });
        return r.ok ? sendJson(res, 200, r.body) : sendJson(res, r.status, { status: "unavailable", reason_code: r.reason_code });
      }).catch(function () { return sendJson(res, 503, { status: "unavailable", reason_code: "ACTIVITY_REGISTER_UNAVAILABLE" }); });
    }
    // Concrete volumes from the stored comparison rows (read-only).
    const qtyMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/concrete-quantities$/);
    if (qtyMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(qtyMatch[1]); assessmentId = decodeURIComponent(qtyMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const q = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!q.ok) return sendJson(res, q.status, { status: "refused", reason_code: q.reason_code });
      const cur = ifcStore.comparisonCurrency(ifcStoreDir, projectId, q.record, ifcCompare.ENGINE_SHAS);
      if (cur.state !== "CURRENT") return sendJson(res, 409, { status: "refused", reason_code: "ASSESSMENT_STALE", current: cur });
      if (!pairAllowed(projectId, q.record, "quantities")) return sendJson(res, 403, { status: "refused", reason_code: "INPUT_NOT_AUTHORIZED" });
      return quantityResolution.ensurePair(ifcStoreDir, projectId, q.record).then(function () {
        sendJson(res, 200, concreteQuantities.concreteQuantities(q.record, quantityResolution.forRecord(q.record, ifcStoreDir)));
      });
    }
    // Saved findings. A generated concrete-only result has its own, computed by R1 for its activities; an imported one uses those of the comparison.
    const readFindings = function (projectId, assessmentId, scope) {
      const own = schedulingResults.resultDir(ifcStoreDir, projectId, assessmentId, "concrete");
      const generated = scope === "concrete" && schedulingResults.isGenerated(own);
      return iiIntegration.readInformationIntelligence(ifcStoreDir, projectId, assessmentId, { packageRoot: II_PACKAGE_ROOT, persistedOnly: true, recordDir: generated ? own : null });
    };
    // Stored scheduling result bound to the comparison and to the Information Intelligence assessment that are current now.
    const loadSchedulingResult = async function (projectId, record, scope) {
      const current = ifcStore.comparisonCurrency(ifcStoreDir, projectId, record, ifcCompare.ENGINE_SHAS);
      if (current.state !== "CURRENT") return { ok: false, status: 409, reason_code: "COMPARISON_" + current.state, current: current };
      const ii = await readFindings(projectId, record.assessment_id, scope);
      if (["II_ASSESSMENT_ALTERED", "II_ASSESSMENT_UNSEALED"].includes(ii.body.reason_code)) return { ok: false, status: 409, reason_code: ii.body.reason_code, current: current };
      const l = schedulingResults.loadResponse(ifcStoreDir, projectId, record, ii.httpStatus === 200 ? ii.body.view : null, scope);
      l.current = current;
      const changed = l.ok && scope === "concrete" ? concreteGeneration.resultProblem(l.provenance) : null;
      if (changed) return { ok: false, status: 409, reason_code: changed, current: current };
      // The engine authorization covers concrete-only work on named comparisons. Whole-building results keep their recorded selections.
      l.live = scope === "concrete" && concreteGeneration.gates(projectId, record.assessment_id, record, ifcStoreDir).ready;
      return l;
    };
    // Explicit recovery selection. Body: { strategy_id, selected_by, basis, response_sha256 }. Baseline and revised are never changed.
    const selMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/(concrete-)?scheduling\/selection$/);
    if (selMatch) {
      if (req.method !== "POST") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(selMatch[1]); assessmentId = decodeURIComponent(selMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const ctype = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      if (ctype !== "application/json") return sendJson(res, 415, { status: "refused", reason_code: "CONTENT_TYPE_INVALID" });
      const chunks = [];
      let size = 0;
      req.on("data", function (c) { size += c.length; if (size <= 8192) chunks.push(c); });
      req.on("error", function () { /* connection closed by client */ });
      req.on("end", async function () {
        if (size > 8192) return sendJson(res, 413, { status: "refused", reason_code: "BODY_TOO_LARGE" });
        try {
          const raw = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
          let body = null;
          try { body = raw === null ? null : JSON.parse(raw); } catch (e) { body = null; }
          // A withheld strategy is refused here, before any comparison or result is read.
          if (body && schedulingResults.isWithheld(body.strategy_id)) return sendJson(res, 403, { status: "refused", reason_code: "STRATEGY_WITHHELD" });
          const rec = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
          if (!rec.ok) return sendJson(res, rec.status, { status: "refused", reason_code: rec.reason_code });
          const scope = selMatch[3] ? "concrete" : "";
          if (!schedulingResults.hasResponse(ifcStoreDir, projectId, assessmentId, scope)) return sendJson(res, 404, { status: "refused", reason_code: "SCHEDULING_RESULT_MISSING" });
          const l = await loadSchedulingResult(projectId, rec.record, scope);
          if (!l.ok) return sendJson(res, l.status, { status: "refused", reason_code: l.reason_code });
          const now = trustedNow(clock);
          // The result is loaded again after the selection runs, so a revision or result change in between is refused.
          const s = await schedulingResults.select(l, body, l.live ? schedulingInvoke.invokeBridge : async function () { return { kind: "DISABLED" }; }, now ? now.toISOString() : null);
          if (!s.ok) return sendJson(res, s.status, { status: "refused", reason_code: s.reason_code });
          const after = await loadSchedulingResult(projectId, rec.record, scope);
          if (!after.ok) return sendJson(res, after.status, { status: "refused", reason_code: after.reason_code });
          return sendJson(res, 200, schedulingResults.view(after, rec.record, after.current));
        } catch (e) { return sendJson(res, 503, { status: "refused", reason_code: "SELECTION_FAILED" }); }
      });
      return;
    }
    // Live generation of the concrete-only programmes. GET: conditions, latest run, log. POST { requested_by }: starts one run (202).
    const genMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/concrete-programme\/generation$/);
    if (genMatch) {
      if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(genMatch[1]); assessmentId = decodeURIComponent(genMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const withRecord = function (fn) {
        const a = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
        if (!a.ok) return sendJson(res, a.status, { status: "refused", reason_code: a.reason_code });
        const cur = ifcStore.comparisonCurrency(ifcStoreDir, projectId, a.record, ifcCompare.ENGINE_SHAS);
        if (cur.state !== "CURRENT") return sendJson(res, 409, { status: "refused", reason_code: "ASSESSMENT_STALE", current: cur });
        return quantityResolution.ensurePair(ifcStoreDir, projectId, a.record).then(function () { return fn(a.record); });
      };
      if (req.method === "GET") return withRecord(function (record) { return sendJson(res, 200, concreteGeneration.status(ifcStoreDir, projectId, record)); });
      if (String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") return sendJson(res, 415, { status: "refused", reason_code: "CONTENT_TYPE_INVALID" });
      const chunks = [];
      let size = 0;
      req.on("data", function (c) { size += c.length; if (size <= 4096) chunks.push(c); });
      req.on("error", function () { /* connection closed by client */ });
      req.on("end", function () {
        if (size > 4096) return sendJson(res, 413, { status: "refused", reason_code: "BODY_TOO_LARGE" });
        let body = null;
        try { body = JSON.parse(storedNames(strictUtf8OrNull(Buffer.concat(chunks)))); } catch (e) { body = null; }
        const who = body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 1 && typeof body.requested_by === "string" ? body.requested_by.trim() : "";
        if (who.length > 200 || !/\p{L}{2}/u.test(who)) return sendJson(res, 400, { status: "refused", reason_code: "REQUESTED_BY_INVALID" });
        return withRecord(function (record) {
          const s = concreteGeneration.start(ifcStoreDir, projectId, record, who, {
            now: function () { const n = trustedNow(clock); return n ? n.toISOString() : null; },
            readIi: function (recordDir, persistedOnly) { return iiIntegration.readInformationIntelligence(ifcStoreDir, projectId, assessmentId, { packageRoot: II_PACKAGE_ROOT, persistedOnly: persistedOnly, recordDir: recordDir }); },
          });
          if (!s.ok) return sendJson(res, s.status, { status: "refused", reason_code: s.reason_code, gates: s.gates || null });
          return sendJson(res, 202, concreteGeneration.status(ifcStoreDir, projectId, record));
        });
      });
      return;
    }
    // Concrete-only activities calculated from the IFC volumes, and their stored scheduling result. Read-only.
    const concMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/(concrete-programme|concrete-scheduling)$/);
    if (concMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(concMatch[1]); assessmentId = decodeURIComponent(concMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const c = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!c.ok) return sendJson(res, c.status, { status: "refused", reason_code: c.reason_code });
      return (async function () {
        const current = ifcStore.comparisonCurrency(ifcStoreDir, projectId, c.record, ifcCompare.ENGINE_SHAS);
        if (current.state !== "CURRENT") return sendJson(res, 409, { status: "refused", reason_code: "ASSESSMENT_STALE", current: current });
        if (concMatch[3] === "concrete-programme") {
          const i = await readFindings(projectId, assessmentId, "concrete");
          const v = concreteProgramme.view(ifcStoreDir, projectId, c.record, i.httpStatus === 200 ? i.body.view : null);
          return v.ok ? sendJson(res, 200, v.body) : sendJson(res, v.status, { status: "unavailable", reason_code: v.reason_code });
        }
        if (!schedulingResults.hasResponse(ifcStoreDir, projectId, assessmentId, "concrete")) return sendJson(res, 200, { status: "UNAVAILABLE", reason_code: "CONCRETE_DATES_NOT_COMPUTED" });
        const l = await loadSchedulingResult(projectId, c.record, "concrete");
        if (!l.ok) return sendJson(res, l.status, { status: "REFUSED", reason_code: l.reason_code });
        return sendJson(res, 200, schedulingResults.view(l, c.record, l.current));
      })().catch(function () { return sendJson(res, 503, { status: "UNAVAILABLE", reason_code: "CONCRETE_PROGRAMME_UNAVAILABLE" }); });
    }
    // Objectives declared by the project manager. GET: current and history. POST: a new version; nothing is replaced.
    const objMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/objectives$/);
    if (objMatch) {
      if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId;
      try { projectId = decodeURIComponent(objMatch[1]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const known = ifcStore.listProjects(ifcStoreDir).projects.some(function (p) { return p.project_id === projectId; });
      if (!known) return sendJson(res, 404, { status: "refused", reason_code: "IFC_PROJECT_NOT_FOUND" });
      const reply = function (o) { return o.ok ? sendJson(res, 200, o.body) : sendJson(res, o.status, { status: "refused", reason_code: o.reason_code, field: o.field }); };
      if (req.method === "GET") return reply(operations.objectives(ifcStoreDir, projectId));
      return readJsonBody(req, res, 32768, function (body) { const now = trustedNow(clock); return reply(operations.saveObjectives(ifcStoreDir, projectId, body, now ? now.toISOString() : null)); });
    }
    // The stored result of the active comparison, or its saved findings when it has no programme yet.
    const currentResult = async function (projectId, assessmentId) {
      const rec = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!rec.ok) return rec;
      const cur = ifcStore.comparisonCurrency(ifcStoreDir, projectId, rec.record, ifcCompare.ENGINE_SHAS);
      if (cur.state !== "CURRENT") return { ok: false, status: 409, reason_code: "ASSESSMENT_STALE", current: cur };
      if (schedulingResults.hasResponse(ifcStoreDir, projectId, assessmentId, "concrete")) {
        const l = await loadSchedulingResult(projectId, rec.record, "concrete");
        return l.ok ? { ok: true, record: rec.record, loaded: l, view: schedulingResults.view(l, rec.record, l.current) } : l;
      }
      const f = await iiIntegration.readInformationIntelligence(ifcStoreDir, projectId, assessmentId, { packageRoot: II_PACKAGE_ROOT, persistedOnly: true });
      if (f.httpStatus !== 200 || !f.body.view || f.body.view.status !== "OK") return { ok: false, status: 409, reason_code: "FINDINGS_NOT_AVAILABLE" };
      return { ok: true, record: rec.record, loaded: { programme: false, iiView: f.body.view, response_sha256: f.body.view.revision.fingerprint }, view: raci.findingsOnly(f.body.view) };
    };
    // One operational record of the active comparison: objectives, programmes, overruns, causes, people, mitigation. Feeds every page.
    const opsMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/(operations|recovery-costs)$/);
    if (opsMatch) {
      const saving = opsMatch[3] === "recovery-costs";
      if (req.method !== (saving ? "POST" : "GET")) return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(opsMatch[1]); assessmentId = decodeURIComponent(opsMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const answer = async function (body) {
        const s = await currentResult(projectId, assessmentId);
        if (!s.ok) return sendJson(res, s.status, { status: "refused", reason_code: s.reason_code, current: s.current });
        if (saving) {
          const now = trustedNow(clock), w = operations.saveCost(ifcStoreDir, s.record, s.loaded, s.view, body, now ? now.toISOString() : null);
          if (!w.ok) return sendJson(res, w.status, { status: "refused", reason_code: w.reason_code });
        }
        const m = raci.matrix(ifcStoreDir, s.record, s.loaded, s.view);
        if (!m.ok) return sendJson(res, m.status, { status: "refused", reason_code: m.reason_code });
        const costing = s.loaded.programme === false ? null : await recoveryCost.compute(s.loaded, s.view);
        const o = operations.compose(ifcStoreDir, s.record, s.loaded, s.view, m.body, costing);
        return o.ok ? sendJson(res, 200, o.body) : sendJson(res, o.status, { status: "refused", reason_code: o.reason_code });
      };
      const failed = function () { return sendJson(res, 503, { status: "refused", reason_code: "OPERATIONS_UNAVAILABLE" }); };
      if (!saving) return answer().catch(failed);
      return readJsonBody(req, res, 8192, function (body) { answer(body).catch(failed); });
    }
    // RACI matrix of the current comparison. GET: rows, cells, history. POST: one assignment or one review status, appended to the history.
    const raciMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/raci$/);
    if (raciMatch) {
      if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(raciMatch[1]); assessmentId = decodeURIComponent(raciMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const answer = async function (body) {
        const rec = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
        if (!rec.ok) return sendJson(res, rec.status, { status: "refused", reason_code: rec.reason_code });
        const cur = ifcStore.comparisonCurrency(ifcStoreDir, projectId, rec.record, ifcCompare.ENGINE_SHAS);
        if (cur.state !== "CURRENT") return sendJson(res, 409, { status: "refused", reason_code: "ASSESSMENT_STALE", current: cur });
        const dated = schedulingResults.hasResponse(ifcStoreDir, projectId, assessmentId, "concrete");
        let l, view;
        if (dated) {
          l = await loadSchedulingResult(projectId, rec.record, "concrete");
          if (!l.ok) return sendJson(res, l.status, { status: "refused", reason_code: l.reason_code });
          view = schedulingResults.view(l, rec.record, l.current);
        } else {
          // No programme yet: the saved findings alone. Their fingerprint is the result the entries are bound to.
          const f = await iiIntegration.readInformationIntelligence(ifcStoreDir, projectId, assessmentId, { packageRoot: II_PACKAGE_ROOT, persistedOnly: true });
          if (f.httpStatus !== 200 || !f.body.view || f.body.view.status !== "OK") return sendJson(res, body === undefined ? 200 : 409, { status: "UNAVAILABLE", reason_code: "RACI_FINDINGS_NOT_AVAILABLE" });
          l = { programme: false, iiView: f.body.view, response_sha256: f.body.view.revision.fingerprint };
          view = raci.findingsOnly(l.iiView);
        }
        const now = trustedNow(clock);
        const out = body === undefined ? raci.matrix(ifcStoreDir, rec.record, l, view) : raci.record(ifcStoreDir, rec.record, l, view, body, now ? now.toISOString() : null);
        return out.ok ? sendJson(res, 200, out.body) : sendJson(res, out.status, { status: "refused", reason_code: out.reason_code });
      };
      const failed = function () { return sendJson(res, 503, { status: "refused", reason_code: "RACI_UNAVAILABLE" }); };
      if (req.method === "GET") return answer(undefined).catch(failed);
      if (String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") return sendJson(res, 415, { status: "refused", reason_code: "CONTENT_TYPE_INVALID" });
      const chunks = [];
      let size = 0;
      req.on("data", function (c) { size += c.length; if (size <= 8192) chunks.push(c); });
      req.on("error", function () { /* connection closed by client */ });
      req.on("end", function () {
        if (size > 8192) return sendJson(res, 413, { status: "refused", reason_code: "BODY_TOO_LARGE" });
        const raw = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
        let body = null;
        try { body = raw === null ? null : JSON.parse(raw); } catch (e) { body = null; }
        answer(body).catch(failed);
      });
      return;
    }
    // Predictive Intelligence, mode A: what the active comparison holds, what a research model would need, and why none is applied. No prediction.
    const scMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/predictive\/scenario$/);
    if (scMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(scMatch[1]); assessmentId = decodeURIComponent(scMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const p = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!p.ok) return sendJson(res, p.status, { status: "refused", reason_code: p.reason_code });
      const q = new URL(req.url, "http://localhost").searchParams;
      const out = predictiveWorkspace.scenario(predictiveFeatures.extract(ifcStoreDir, projectId, assessmentId), { crew: q.get("crew") || undefined, vibrators: q.get("vibrators") || undefined, method: q.get("method") || undefined, volume: q.get("volume") || undefined });
      return sendJson(res, out.available === false && out.reason_code === "SCENARIO_OUT_OF_RANGE" ? 400 : 200, out);
    }
    // Construction Resource & Duration Intelligence (CFI): independent research/scenario capability. Read-only; feeds no schedule, CPM, CP-SAT, recovery, decision or actual cost.
    const cfiMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/predictive\/construction$/);
    if (cfiMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(cfiMatch[1]); assessmentId = decodeURIComponent(cfiMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const p = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!p.ok) return sendJson(res, p.status, { status: "refused", reason_code: p.reason_code });
      const qs = {}; new URL(req.url, "http://localhost").searchParams.forEach(function (v, k) { qs[k] = v; });
      const out = cfiService.handle(ifcStoreDir, projectId, assessmentId, qs, { bedecPricesAllowed: process.env.PMI_CFI_BEDEC_PRICES_ALLOWED === "1" });
      return sendJson(res, out.status, out.body);
    }
    const predMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/predictive$/);
    if (predMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(predMatch[1]); assessmentId = decodeURIComponent(predMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const p = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!p.ok) return sendJson(res, p.status, { status: "refused", reason_code: p.reason_code });
      const cur = ifcStore.comparisonCurrency(ifcStoreDir, projectId, p.record, ifcCompare.ENGINE_SHAS);
      if (cur.state !== "CURRENT") return sendJson(res, 409, { status: "refused", reason_code: "ASSESSMENT_STALE", current: cur });
      return (async function () {
        let floors = null;
        if (schedulingResults.hasResponse(ifcStoreDir, projectId, assessmentId, "concrete")) {
          const l = await loadSchedulingResult(projectId, p.record, "concrete");
          if (l.ok) floors = schedulingResults.concreteFloors(l);
        }
        return sendJson(res, 200, predictiveWorkspace.compose(p.record, floors, "/v1/ifc/projects/" + encodeURIComponent(projectId) + "/comparisons/" + assessmentId, predictiveFeatures.extract(ifcStoreDir, projectId, assessmentId)));
      })().catch(function () { return sendJson(res, 503, { status: "unavailable", reason_code: "PREDICTIVE_VIEW_UNAVAILABLE" }); });
    }
    // Rule-based graph of the current comparison: changes, elements, requirements, concrete activities, recovery options. Computed on each
    // request from the stored findings and programme, so it always follows the active comparison and the latest run. Nothing is stored.
    const graphMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/graph$/);
    if (graphMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(graphMatch[1]); assessmentId = decodeURIComponent(graphMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const g = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!g.ok) return sendJson(res, g.status, { status: "refused", reason_code: g.reason_code });
      return (async function () {
        const load = async function () {
          const l = await loadSchedulingResult(projectId, g.record, "concrete");
          if (!l.ok) return l;
          const selected = schedulingResults.selectedStrategy(l);
          return { ok: true, l: l, selected: selected, key: intelligenceGraph.graphKey(l, g.record, selected) };
        };
        const cur = ifcStore.comparisonCurrency(ifcStoreDir, projectId, g.record, ifcCompare.ENGINE_SHAS);
        if (cur.state !== "CURRENT") return sendJson(res, 409, { status: "refused", reason_code: "ASSESSMENT_STALE", current: cur });
        if (!schedulingResults.hasResponse(ifcStoreDir, projectId, assessmentId, "concrete")) {
          const read = function () { return iiIntegration.readInformationIntelligence(ifcStoreDir, projectId, assessmentId, { packageRoot: II_PACKAGE_ROOT, persistedOnly: true }); };
          const f = await read(), ok = function (x) { return x.httpStatus === 200 && x.body.view && x.body.view.status === "OK"; };
          const saved = ok(f) && iiPersisted.savedAssessment(path.join(ifcStoreDir, projectId, "information_intelligence", assessmentId), f.body.view.revision.fingerprint);
          if (!saved) return sendJson(res, 200, { status: "UNAVAILABLE", reason_code: "CONCRETE_DATES_NOT_COMPUTED" });
          const x = await graphExport.runGraphExport(saved);
          if (x.httpStatus !== 200) return sendJson(res, x.httpStatus, { status: "unavailable", reason_code: x.body.reason || "GRAPH_EXPORT_REFUSED" });
          const made = intelligenceGraph.composeFindings(x.body.graph, f.body.view, g.record);
          if (!made.ok) return sendJson(res, made.status, { status: "refused", reason_code: made.reason_code });
          const still = await read(), now = ifcStore.comparisonCurrency(ifcStoreDir, projectId, g.record, ifcCompare.ENGINE_SHAS);
          if (now.state !== "CURRENT" || schedulingResults.hasResponse(ifcStoreDir, projectId, assessmentId, "concrete") || !ok(still) || still.body.view.revision.fingerprint !== f.body.view.revision.fingerprint) return sendJson(res, 409, { status: "refused", reason_code: "GRAPH_SOURCE_CHANGED" });
          return sendJson(res, 200, made.body);
        }
        const a = await load();
        if (!a.ok) return sendJson(res, a.status, { status: "refused", reason_code: a.reason_code });
        const own = schedulingResults.resultDir(ifcStoreDir, projectId, assessmentId, "concrete");
        const findings = iiPersisted.savedAssessment(schedulingResults.isGenerated(own) ? path.join(own, "information_intelligence") : path.join(ifcStoreDir, projectId, "information_intelligence", assessmentId), a.l.iiView.revision.fingerprint);
        if (!findings) return sendJson(res, 409, { status: "refused", reason_code: "GRAPH_FINDINGS_NOT_VERIFIED" });
        const base = await graphExport.runGraphExport(findings);
        if (base.httpStatus !== 200) return sendJson(res, base.httpStatus, { status: "unavailable", reason_code: base.body.reason || "GRAPH_EXPORT_REFUSED" });
        const built = intelligenceGraph.compose(base.body.graph, a.l, g.record, schedulingResults.elementLinks(a.l), schedulingResults.activityNames(a.l.dir), schedulingResults.isWithheld, a.selected);
        if (!built.ok) return sendJson(res, built.status, { status: "refused", reason_code: built.reason_code });
        // A comparison switch, a new run or a new selection while the graph was being made: this graph is already out of date.
        const b = await load();
        if (!b.ok || b.key !== a.key) return sendJson(res, 409, { status: "refused", reason_code: "GRAPH_SOURCE_CHANGED" });
        return sendJson(res, 200, built.body);
      })().catch(function () { return sendJson(res, 503, { status: "unavailable", reason_code: "GRAPH_UNAVAILABLE" }); });
    }
    const schedMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/scheduling$/);
    if (schedMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(schedMatch[1]); assessmentId = decodeURIComponent(schedMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const sc = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!sc.ok) return sendJson(res, sc.status, { status: "refused", reason_code: sc.reason_code });
      const scCur = ifcStore.comparisonCurrency(ifcStoreDir, projectId, sc.record, ifcCompare.ENGINE_SHAS);
      if (req.headers && req.headers["x-pmi-scheduling-assess"] === "1") {
        // Whole-building computation is outside the engine authorization, also when the engine is on.
        if (schedulingAdapter.ENABLED) return sendJson(res, 403, { status: "REFUSED", reason_code: "SCOPE_NOT_AUTHORIZED" });
        const checkCurrency = function () {
          return ifcStore.comparisonCurrency(ifcStoreDir, projectId, sc.record, ifcCompare.ENGINE_SHAS);
        };
        const readCurrentIi = function () {
          return iiIntegration.readInformationIntelligence(ifcStoreDir, projectId, assessmentId, {
            packageRoot: II_PACKAGE_ROOT, persistedOnly: true,
          });
        };
        const keepResult = function (raw, iiView) {
          const now = trustedNow(clock);
          return schedulingResults.saveResponse(ifcStoreDir, projectId, sc.record, raw, iiView,
            { source_class: "LOCAL_BRIDGE_RUN", executed_by: "Folder 93 scheduling bridge (R01.1.1)", received_utc: now ? now.toISOString() : null });
        };
        return schedulingAssessment.runAssessment(ifcStoreDir, projectId, sc.record, scCur, readCurrentIi, checkCurrency, keepResult)
          .then(function (r) { return sendJson(res, r.httpStatus, r.body); })
          .catch(function () { return sendJson(res, 503, { status: "unavailable", reason_code: "ASSESSMENT_INPUT_UNAVAILABLE" }); });
      }
      // A stored result for this comparison is returned read-only. Nothing is executed on this path.
      if (schedulingResults.hasResponse(ifcStoreDir, projectId, assessmentId)) {
        return loadSchedulingResult(projectId, sc.record).then(function (l) {
          if (!l.ok) return sendJson(res, l.status, { status: l.status === 409 ? "STALE_REFUSED" : "REFUSED", reason_code: l.reason_code, current: l.current || null });
          return sendJson(res, 200, schedulingResults.view(l, sc.record, l.current));
        }).catch(function () { return sendJson(res, 503, { status: "UNAVAILABLE", reason_code: "SCHEDULING_RESULT_UNAVAILABLE" }); });
      }
      const body = schedulingAdapter.schedulingStatus(projectId, sc.record, scCur);
      return sendJson(res, body.status === "STALE_REFUSED" ? 409 : 200, body);
    }
    const oneMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)$/);
    if (oneMatch && req.method === "GET") {
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(oneMatch[1]); assessmentId = decodeURIComponent(oneMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      const r = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!r.ok) return sendJson(res, r.status, { status: "refused", reason_code: r.reason_code });
      return sendJson(res, 200, Object.assign({}, r.record, { current: ifcStore.comparisonCurrency(ifcStoreDir, projectId, r.record, ifcCompare.ENGINE_SHAS) }));
    }
    // Active-project support (P0.1): read-only project list and latest baseline/revised pair. No computation.
    if (url === "/v1/ifc/projects" && req.method === "POST") {
      const ctype = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
      if (ctype !== "application/json") return sendJson(res, 415, { reason_code: "CONTENT_TYPE_INVALID" });
      const chunks = [];
      let size = 0;
      req.on("data", function (chunk) {
        size += chunk.length;
        if (size <= 4096) chunks.push(chunk);
      });
      req.on("error", function () { /* connection closed by client */ });
      req.on("end", function () {
        if (size > 4096) return sendJson(res, 413, { reason_code: "PROJECT_REQUEST_TOO_LARGE" });
        const raw = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
        let body;
        try { body = raw === null ? null : JSON.parse(raw); } catch (e) { body = null; }
        if (!body) return sendJson(res, 400, { reason_code: "BODY_INVALID_JSON" });
        const created = ifcStore.createProject(ifcStoreDir, body.name);
        if (!created.ok) return sendJson(res, created.status, { reason_code: created.reason_code });
        return sendJson(res, 201, { status: "created", project: created.project });
      });
      return;
    }
    if (url === "/v1/ifc/projects" && req.method === "GET") {
      const r = ifcStore.listProjects(ifcStoreDir);
      return sendJson(res, 200, { status: "ok", projects: r.projects });
    }
    // What one stored IFC file offers for a programme: elements, quantities, storeys, grades and gaps. GET only; the file is opened only after its owner released it.
    const readyMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/revisions\/([^/]+)\/readiness$/);
    if (readyMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, revisionId;
      try { projectId = decodeURIComponent(readyMatch[1]); revisionId = decodeURIComponent(readyMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      return ifcReadiness.readiness(ifcStoreDir, projectId, revisionId).then(function (r) {
        return r.ok ? sendJson(res, 200, r.body) : sendJson(res, r.status, { status: "refused", reason_code: r.reason_code });
      }).catch(function () { return sendJson(res, 500, { status: "refused", reason_code: "READINESS_FAILED" }); });
    }
    // Per-revision mesh (visualisation only): runs the single-revision runner on the stored object. GET only.
    const authMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/revisions\/([^/]+)\/authorization(\/revoke)?$/);
    if (authMatch) {
      if (req.method !== "POST") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, revisionId;
      try { projectId = decodeURIComponent(authMatch[1]); revisionId = decodeURIComponent(authMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      return readJsonBody(req, res, 4096, function (body) {
        const l = ifcStore.listRevisions(ifcStoreDir, projectId), rev = l.ok && l.history.revisions.find(function (r) { return r.revision_id === revisionId; });
        if (!rev) return sendJson(res, l.ok ? 404 : l.status, { status: "refused", reason_code: l.ok ? "REVISION_NOT_FOUND" : l.reason_code });
        const now = trustedNow(clock);
        if (!now) return sendJson(res, 503, { status: "refused", reason_code: "CLOCK_UNAVAILABLE" });
        const out = fileAuthorization[authMatch[3] ? "revoke" : "authorize"](ifcStoreDir, projectId, rev, body, now.toISOString());
        if (out.ok && !authMatch[3]) resolveLater(projectId, rev.file_sha256);
        return out.ok ? sendJson(res, 201, { status: "ok", event: out.event }) : sendJson(res, out.status, { status: "refused", reason_code: out.reason_code });
      });
    }
    const revMeshMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/revisions\/([^/]+)\/mesh$/);
    if (revMeshMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let projectId, revisionId;
      try { projectId = decodeURIComponent(revMeshMatch[1]); revisionId = decodeURIComponent(revMeshMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      return ifcStore.revisionMesh(ifcStoreDir, projectId, revisionId, {
        python: process.env.PMI_COMPARE_PYTHON || "python",
        runner: path.join(__dirname, "..", "engine", "run_revision_mesh.py"),
        engineDir: path.join(__dirname, "..", "engine"),
        // IFC4 runner: server configuration only (never client input). Absent = IFC4 stays SCHEMA_UNSUPPORTED.
        ifc4Runner: process.env.PMI_IFC4_MESH_RUNNER || null,
        ifc4RunnerSha256: process.env.PMI_IFC4_MESH_RUNNER_SHA256 || null,
        ifc4EngineDir: process.env.PMI_IFC4_ENGINE_DIR || null,
      }).then(function (r) {
        if (!r.ok) return sendJson(res, r.status, { status: "refused", reason_code: r.reason_code });
        return sendJson(res, 200, r.record);
      });
    }
    // Makes a saved comparison the active one. Only the choice is stored. Refused while programmes are being generated.
    const activeMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/comparisons\/([^/]+)\/activate$/);
    if (activeMatch) {
      if (req.method !== "POST") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      if (String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase() !== "application/json") return sendJson(res, 415, { status: "refused", reason_code: "CONTENT_TYPE_INVALID" });
      req.resume();
      let projectId, assessmentId;
      try { projectId = decodeURIComponent(activeMatch[1]); assessmentId = decodeURIComponent(activeMatch[2]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      if (concreteGeneration.running()) return sendJson(res, 409, { status: "refused", reason_code: "GENERATION_ALREADY_RUNNING" });
      const a = ifcCompare.readAssessment(ifcStoreDir, projectId, assessmentId);
      if (!a.ok) return sendJson(res, a.status, { status: "refused", reason_code: a.reason_code });
      const now = trustedNow(clock);
      let r;
      try { r = ifcStore.activatePair(ifcStoreDir, projectId, a.record, now ? now.toISOString() : null); } catch (e) { return sendJson(res, 503, { status: "refused", reason_code: "STORE_WRITE_FAILED" }); }
      return r.ok ? sendJson(res, 200, r) : sendJson(res, r.status, { status: "refused", reason_code: r.reason_code });
    }
    const pairMatch = url.match(/^\/v1\/ifc\/projects\/([^/]+)\/latest-pair$/);
    if (pairMatch && req.method === "GET") {
      let projectId;
      try { projectId = decodeURIComponent(pairMatch[1]); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      let r;
      try { r = ifcStore.latestPair(ifcStoreDir, projectId); } catch (e) { return sendJson(res, 500, { status: "internal_error", reason_code: "IFC_HISTORY_UNREADABLE" }); }
      if (!r.ok) return sendJson(res, r.status, { status: "refused", reason_code: r.reason_code });
      return sendJson(res, 200, r);
    }
    if (url.startsWith("/v1/ifc/projects/") && url.endsWith("/revisions") && req.method === "GET") {
      let projectId;
      try { projectId = decodeURIComponent(url.slice("/v1/ifc/projects/".length, -"/revisions".length)); } catch (e) { return sendJson(res, 400, { status: "refused", reason_code: "PROJECT_ID_INVALID" }); }
      try {
        const r = ifcStore.listRevisions(ifcStoreDir, projectId);
        if (!r.ok) return sendJson(res, r.status, { status: "refused", reason_code: r.reason_code });
        return sendJson(res, 200, { status: "ok", history: r.history });
      } catch (e) {
        return sendJson(res, 500, { status: "internal_error", reason_code: "IFC_HISTORY_UNREADABLE" });
      }
    }
    if (url === "/v1/information-intelligence/assess") {
      if (req.method !== "POST") return sendJson(res, 405, { error: "method not allowed" });
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.startsWith("application/json")) return sendJson(res, 415, { status: "invalid_input", errors: ["content-type must be application/json"] });
      let size = 0;
      const chunks = [];
      let tooLarge = false;
      req.on("data", function (c) {
        size += c.length;
        if (size > II_MAX_BODY_BYTES) { tooLarge = true; req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", function () {
        if (tooLarge) return;
        let body;
        const rawText = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
        if (rawText === null) return sendJson(res, 400, { status: "invalid_input", errors: ["body is not valid UTF-8"] });
        try { body = JSON.parse(rawText); } catch (e) {
          return sendJson(res, 400, { status: "invalid_input", errors: ["invalid JSON"] });
        }
        if (!body || typeof body !== "object" || !body.changes || typeof body.changes !== "object" || !body.registers || typeof body.registers !== "object") {
          return sendJson(res, 422, { status: "invalid_input", errors: ["body must contain objects changes and registers"] });
        }
        informationIntelligence.runAssessment({ changes: body.changes, registers: body.registers }).then(function (out) {
          sendJson(res, out.httpStatus, out.body);
        });
      });
      req.on("error", function () { /* connection closed by client */ });
      return;
    }

    // Environmental Intelligence bridge, R02 (Claude 11). Body: {evaluation_class, request: <E01 input>}. The dataset and
    // package are server configuration, never client input. Assessed results are stored write-once by assessment_id.
    // GET /v1/environmental/assessments/<id> returns a stored record. Nothing here is display-authorized.
    // Read-only lookup by application project and revision pair (lead decision). No engine run, no write.
    const envPairMatch = url.match(/^\/v1\/environmental\/projects\/([^/]+)\/pairs\/([^/]+)\/([^/]+)$/);
    if (envPairMatch) {
      if (req.method !== "GET") return sendJson(res, 405, { status: "refused", reason_code: "METHOD_NOT_ALLOWED" });
      let pj, pb, pr;
      try { pj = decodeURIComponent(envPairMatch[1]); pb = decodeURIComponent(envPairMatch[2]); pr = decodeURIComponent(envPairMatch[3]); } catch (e) { return sendJson(res, 400, { status: "refused", lookup: "INVALID_IDENTIFIER" }); }
      const hist = ifcStore.listRevisions(ifcStoreDir, pj);
      if (!hist.ok) return sendJson(res, hist.status, { status: "refused", lookup: "INVALID_IDENTIFIER" });
      const out = envLookup.lookupAssessment({ projectId: pj, baselineRevisionId: pb, revisedRevisionId: pr, storeRevisions: hist.history.revisions, storeDir: process.env.PMI_ENV_STORE_DIR || environmentalBridge.DEFAULT_STORE_DIR });
      return sendJson(res, out.httpStatus, out.body);
    }
    if (url.startsWith("/v1/environmental/assessments/") && req.method === "GET") {
      const id = decodeURIComponent(url.slice("/v1/environmental/assessments/".length));
      const out = environmentalBridge.readEnvironmentalAssessment(id);
      return sendJson(res, out.httpStatus, out.body);
    }
    if (url === "/v1/environmental/assess") {
      if (req.method !== "POST") return sendJson(res, 405, { error: "method not allowed" });
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.startsWith("application/json")) return sendJson(res, 415, { status: "invalid_input", errors: ["content-type must be application/json"] });
      let size = 0;
      const chunks = [];
      let tooLarge = false;
      req.on("data", function (c) {
        size += c.length;
        if (size > II_MAX_BODY_BYTES) { tooLarge = true; req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", function () {
        if (tooLarge) return;
        let body;
        const rawText = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
        if (rawText === null) return sendJson(res, 400, { status: "invalid_input", errors: ["body is not valid UTF-8"] });
        try { body = JSON.parse(rawText); } catch (e) {
          return sendJson(res, 400, { status: "invalid_input", errors: ["invalid JSON"] });
        }
        environmentalBridge.runEnvironmentalAssessment(body).then(function (out) {
          sendJson(res, out.httpStatus, out.body);
        });
      });
      req.on("error", function () { /* connection closed by client */ });
      return;
    }

    // Stateless graph export of an assessment object (Claude 11). Input: {assessment: <assess output>}. Output is a
    // STRUCTURED REPRESENTATION ONLY: not a trained GNN, qualification PENDING. Nothing is stored.
    if (url === "/v1/information-intelligence/graph") {
      if (req.method !== "POST") return sendJson(res, 405, { error: "method not allowed" });
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.startsWith("application/json")) return sendJson(res, 415, { status: "invalid_input", errors: ["content-type must be application/json"] });
      let size = 0;
      const chunks = [];
      let tooLarge = false;
      req.on("data", function (c) {
        size += c.length;
        if (size > II_MAX_BODY_BYTES) { tooLarge = true; req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", function () {
        if (tooLarge) return;
        let body;
        const rawText = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
        if (rawText === null) return sendJson(res, 400, { status: "invalid_input", errors: ["body is not valid UTF-8"] });
        try { body = JSON.parse(rawText); } catch (e) {
          return sendJson(res, 400, { status: "invalid_input", errors: ["invalid JSON"] });
        }
        if (!body || typeof body !== "object" || !body.assessment || typeof body.assessment !== "object" || Array.isArray(body.assessment)) {
          return sendJson(res, 422, { status: "invalid_input", errors: ["body must contain an object assessment"] });
        }
        graphExport.runGraphExport(body.assessment).then(function (out) {
          sendJson(res, out.httpStatus, out.body);
        });
      });
      req.on("error", function () { /* connection closed by client */ });
      return;
    }

    // Controlled synthetic model-comparison view: read-only, hash-gated (see modelComparisonR05View). Not display clearance.
    if (url === "/v1/model-comparison/r05-controlled-synthetic") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
      // Loopback host check, as on the display routes (closes the DNS-rebinding path, Claude 5 condition 3).
      const rPort = req.socket.localPort;
      const rHost = String(req.headers.host || "");
      if (rHost !== "127.0.0.1:" + rPort && rHost !== "localhost:" + rPort) {
        return sendJson(res, 403, { error: "HOST_NOT_ALLOWED" });
      }
      // display_permitted is always false: this view is never display clearance (Claude 5 condition 2).
      return sendJson(res, 200, Object.assign({ display_permitted: false }, modelComparisonR05View(R05_RESULT_PATH)));
    }
    // Read-only retrieval of saved programme revisions (drafts) for the pinned baseline. Persistence is the existing
    // programme store (proposals/); no separate database. Only integrity-checked records are listed.
    if (url === "/v1/programme-revisions") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
      const q = new URL(req.url, "http://127.0.0.1").searchParams;
      if (q.get("baseline") !== "PG-BASE") {
        return sendJson(res, 400, { status: "unavailable", reason: "BASELINE_PARAMETER_REQUIRED", revisions: [] });
      }
      const view = baselineView(programmeStore.dir);
      if (view.status !== "available") {
        return sendJson(res, 200, { status: "unavailable", reason: view.reason, baseline: "PG-BASE", revisions: [] });
      }
      const projectFilter = q.get("project_id");
      const includeUnverified = q.get("include_unverified") === "1";
      const provenance = readProvenance(programmeStore.dir);
      const listing = programmeStore.listProposals(BASELINE_PIN.programme_sha256);
      const stale = programmeStore.staleResultIds(BASELINE_PIN.programme_sha256);
      const revisions = listing.records
        .filter(function (r) { return !projectFilter || projectFilter === view.project_id; })
        .filter(function (r) { return includeUnverified || !(provenance[r.programme_sha256] && provenance[r.programme_sha256].excluded_from_stakeholder_listing); })
        .map(function (r) {
          const prov = provenance[r.programme_sha256] || null;
          return {
            provenance: prov ? { origin: prov.origin, author: prov.author, approval_status: prov.approval_status, observed_file_timestamp_utc: prov.observed_file_timestamp_utc, excluded_from_stakeholder_listing: prov.excluded_from_stakeholder_listing === true, exclusion_reason: prov.exclusion_reason || null } : null,
            revision_id: r.revision_id,
            programme_sha256: r.programme_sha256,
            base_programme_sha256: r.parent_programme_sha256,
            programme_id: r.programme.programme_id,
            project_id: view.project_id,
            edits: r.edits,
            status: r.state === "accepted_proposal" ? "accepted" : "draft",
            refusal_code: r.state === "draft_unassessed" ? "DRAFT_UNASSESSED" : null,
            computation: r.computation,
            stale_result_ids: stale.available ? stale.ids : null,
            auto_promotion: r.auto_promotion,
            created_at: r.created_at_utc || null,
            proposal_stored: true,
            label: "SAVED DRAFT — NOT PROMOTED",
          };
        });
      return sendJson(res, 200, {
        status: "available",
        baseline: "PG-BASE",
        base_programme_sha256: BASELINE_PIN.programme_sha256,
        project_id: view.project_id,
        project_filter_applied: projectFilter !== null,
        count: revisions.length,
        skipped_integrity: listing.skipped_integrity,
        revisions: revisions,
        note: "Saved drafts from the programme store. Consequences are NOT ASSESSED unless a result is stored. Browser history is separate.",
      });
    }

    // Programme edit (SEQ R05 §15; lead decision 12 December 2026). Proposals only; baselines are never written.
    // A3 binding (candidate, pending Claude 5 acceptance): read-only identity check of the viewer geometry.
    // Fails closed on any missing file or identity mismatch. display_permitted is always false here; display needs A3 acceptance, A5 and the parent-link ruling.
    if (url === "/v1/viz/r05/binding") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "method not allowed" });
      const VIZ_PINS = {
        "baseline_geometry.json": "7f079e6c756df4ae0053eeea6f4761931f2535351a2b2c450491ec87ffe9e3cb",
        "revised_geometry.json": "1bbbaecf0ac15d2cdf9b18152ff52527570ae27ffd1135690a648e818c6beac1",
        "extraction_summary.json": "b76f6124905be83befbe49df460a0724f6da9a77c9369435f175f73c0898e6eb",
      };
      const SOURCE_PINS = { "baseline.ifc": "07e2ee3771b0525e2ce325fa41b63ad476240c4b49f7acbcf3eab9841aac9dca", "revised.ifc": "1afb5a4f5d9145fc94c9b9cd1b090ba6c20a2f4eac1b95749e17111c13a05ff7" };
      if (!staticRoot) return sendJson(res, 409, { status: "refused", reason_code: "ROOT_UNSET", display_permitted: false });
      const dir = path.join(staticRoot, "fixtures", "viz_r05");
      const files = {};
      let refusal = null;
      for (const name of Object.keys(VIZ_PINS)) {
        let bytes = null;
        try { bytes = fs.readFileSync(path.join(dir, name)); } catch (e) { refusal = refusal || ("MISSING " + name); }
        const sha = bytes ? require("node:crypto").createHash("sha256").update(bytes).digest("hex") : null;
        files[name] = { sha256: sha, pinned: VIZ_PINS[name] };
        if (sha !== VIZ_PINS[name]) refusal = refusal || ("IDENTITY_MISMATCH " + name);
      }
      let summary = null;
      try { summary = JSON.parse(fs.readFileSync(path.join(dir, "extraction_summary.json"), "utf8")); } catch (e) { refusal = refusal || "SUMMARY_UNREADABLE"; }
      if (summary) {
        for (const k of Object.keys(SOURCE_PINS)) {
          const got = summary[k] && summary[k].sha256;
          if (got !== SOURCE_PINS[k]) refusal = refusal || ("SOURCE_MISMATCH " + k);
        }
      }
      // Binding object for the viewer gate. a3_binding and parent_link_ruling are PENDING here: this route never asserts acceptance.
      // They change only when the lead records the acceptance; the viewer refuses unless both read ACCEPTED.
      // Gate values come from the accepted register file (lead-controlled), never hard-coded. Missing or unreadable file fails closed.
      // Exact lead grant text the route accepts as audience authorization (lead acceptance 2026-12-13). Any other string fails.
      const REQUIRED_AUDIENCE_GRANT_REF = "PMI — LEAD GRANT FOR R05 JURY VISUALIZATION (lead directive 2026-12-13): IAAC academic jury, 14 Dec 2026; visualization-only; no public distribution, GitHub publication, engineering computation or qualified result display";
      // Authorization classification (correction, lead 2026-12-13). A test authorization works only in its designated isolated
      // test environment; a production authorization works only in the production runtime with the accepted release identity.
      // Unknown, missing or mismatched classifications fail closed. Removing a test label does not create production authorization.
      const PRODUCTION_RELEASE_ID = "R05-VIZ-A5-2026-12-13";
      const RUNTIME_ENV = process.env.PMI_RUNTIME_ENVIRONMENT || "UNSET";
      const TEST_ENV_ID = process.env.PMI_TEST_ENVIRONMENT_ID || "";
      const REG_PATH = path.join(__dirname, "..", "viz_r05", "display_register.json");
      let REG = { a3_binding: "PENDING", parent_link_ruling: "PENDING", display_permitted: false, final_register_accepted: false };
      try { const r = JSON.parse(fs.readFileSync(REG_PATH, "utf8")); if (r && r.schema === "pmi-viz-display-register/1") REG = r; } catch (e) { /* fail closed: keep defaults */ }
      const authzClassOk = (REG.authorization_class === "PRODUCTION_ACCEPTED" && RUNTIME_ENV === "production" && REG.environment === "production" && REG.production_release_id === PRODUCTION_RELEASE_ID)
        || (REG.authorization_class === "TEST_ISOLATED" && RUNTIME_ENV === "isolated-test" && REG.environment === "isolated-test" && TEST_ENV_ID.length > 0 && REG.test_environment_id === TEST_ENV_ID);
      const BINDING_OBJ = {
        scope: "controlled_synthetic_invented_project",
        display: "visualization_only",
        project_global_id: "0STO4akPrJMfr9CvOv6O2I",
        pair: { baseline: { source_sha256: SOURCE_PINS["baseline.ifc"] }, revised: { source_sha256: SOURCE_PINS["revised.ifc"] } },
        geometry: { baseline_sha256: VIZ_PINS["baseline_geometry.json"], revised_sha256: VIZ_PINS["revised_geometry.json"] },
        extraction_summary_sha256: VIZ_PINS["extraction_summary.json"],
        a3_binding: REG.a3_binding === "ACCEPTED" ? "ACCEPTED" : "PENDING",
        parent_link_ruling: REG.parent_link_ruling === "ACCEPTED" ? "ACCEPTED" : "PENDING",
        authorization_class_ok: authzClassOk,
      };
      // display_permitted is ESTABLISHED here, never granted: all register gates must validate, the served viewer must match the bound identity, and the geometry/source identities above must match.
      let viewerSha = null;
      try { viewerSha = require("node:crypto").createHash("sha256").update(fs.readFileSync(path.join(staticRoot, "js", "viewer.js"))).digest("hex"); } catch (e) { viewerSha = null; }
      const displayPermitted = !refusal && authzClassOk && !("test_label" in REG) && REG.final_register_accepted === true && REG.a3_binding === "ACCEPTED" && REG.parent_link_ruling === "ACCEPTED" && REG.audience_grant_ref === REQUIRED_AUDIENCE_GRANT_REF && typeof REG.bound_viewer_sha256 === "string" && viewerSha === REG.bound_viewer_sha256 && typeof REG.a3_verified_viewer_sha256 === "string" && viewerSha === REG.a3_verified_viewer_sha256;
      const body = { binding: BINDING_OBJ, identity_basis: "R05_VIZ_GEOMETRY", scope: "visualization_only_not_engineering", display_permitted: displayPermitted, display_gates: ["A3_accepted", "A5_recorded", "parent_link_ruled"], files: files, source_fixtures: SOURCE_PINS, source_identity_basis: "source hashes are self-declared in extraction_summary.json (checked at this route); file-level IFC check by Claude 11: baseline 07e2ee37…dca and revised 1afb5a4f…5ff, both 1689 bytes, IfcProject GlobalId 0STO4akPrJMfr9CvOv6O2I" };
      BINDING_OBJ.display_permitted = displayPermitted;
      if (refusal) return sendJson(res, 409, Object.assign({ status: "refused", reason_code: refusal }, body));
      return sendJson(res, 200, Object.assign({ status: "ok" }, body));
    }
    if (url === "/v1/programme-edit") {
      if (process.env.PMI_PROGRAMME_EDIT_ENABLED !== "1") {
        const disabled = { status: "refused", refusal_code: "PROGRAMME_EDIT_DISABLED", error: "programme edit is disabled in this candidate (lead decision); viewing remains available" };
        auditEdit(req, null, disabled, 403);
        return sendJson(res, 403, disabled);
      }
      if (req.method !== "POST") return sendJson(res, 405, { error: "method not allowed" });
      const ctype = String(req.headers["content-type"] || "").toLowerCase();
      if (!ctype.startsWith("application/json")) {
        const refusal415 = { status: "refused", refusal_code: "EDIT_INVALID_REQUEST", error: "content-type must be application/json" };
        auditEdit(req, null, refusal415, 415);
        return sendJson(res, 415, refusal415);
      }
      let size = 0;
      const chunks = [];
      req.on("data", function (c) {
        size += c.length;
        if (size > MAX_BODY_BYTES) { req.destroy(); return; }
        chunks.push(c);
      });
      req.on("end", function () {
        if (size > MAX_BODY_BYTES) {
          const refusal413 = { status: "refused", refusal_code: "EDIT_INVALID_REQUEST", error: "body too large" };
          auditEdit(req, null, refusal413, 413);
          return sendJson(res, 413, refusal413);
        }
        let body;
        const rawText = storedNames(strictUtf8OrNull(Buffer.concat(chunks)));
        if (rawText === null) {
          const refusalUtf8 = { status: "refused", refusal_code: "EDIT_INVALID_REQUEST", error: "request is not valid UTF-8" };
          auditEdit(req, null, refusalUtf8, 400);
          return sendJson(res, 400, refusalUtf8);
        }
        // Raw-text ingest check (SEQ-INTEGRATION-06 §4): 41.0 and similar literals are refused before parsing.
        if (programmeEdit.rawNumberLiteralCheck(rawText)) {
          // refusal_code stays EDIT_INVALID_REQUEST (closed F1 behaviour); the specific reason is in the error text.
          const refusalLiteral = { status: "refused", refusal_code: "EDIT_INVALID_REQUEST", error: "NON_CANONICAL_NUMBER: non-canonical number literal" };
          auditEdit(req, null, refusalLiteral, 400);
          return sendJson(res, 400, refusalLiteral);
        }
        try {
          body = JSON.parse(rawText);
        } catch (e) {
          const refusal400 = { status: "refused", refusal_code: "EDIT_INVALID_REQUEST", error: "invalid JSON" };
          auditEdit(req, null, refusal400, 400);
          return sendJson(res, 400, refusal400);
        }
        const out = programmeEdit.evaluateEdit(body, programmeStore, null);
        auditEdit(req, body, out, 200);
        return sendJson(res, 200, out);
      });
      return;
    }

    // Same-origin static serving (lead decision PMI-LEAD-20261212-INT-02). Read-only, GET only, one configured root.
    if (req.method === "GET" && staticRoot) {
      return serveStatic(res, staticRoot, url);
    }

    return sendJson(res, 404, { error: "not found" });
  });
}

// Pinned identity of the authorised demonstration baseline (lead GANTT-FINAL-02 §1; R01C identity record).
const BASELINE_PIN = {
  programme_id: "PG-BASE",
  programme_sha256: "019c285b3927668e5ea6e47db00c874e1906c18b44a516ada8aa81a78867c61d",
  fixture_id: "FX-SEQ-TC-01",
  source_sha256: "2fe325547308b3fbea52d76b4ea1e99122b463062c98bb52171757710ca26492",
  source_bytes: 12804,
  label: "HYPOTHETICAL — NOT APPROVED",
};

function baselineUnavailable(reason) {
  return {
    status: "unavailable",
    reason: reason,
    label: BASELINE_PIN.label,
    real_project_eligible: false,
    note: "No baseline is served. Nothing is substituted.",
  };
}

function baselineView(storeDir) {
  const crypto = require("node:crypto");
  const recordFile = path.join(storeDir, "programmes", BASELINE_PIN.programme_sha256 + ".json");
  const sourceCopy = path.join(storeDir, "source", BASELINE_PIN.source_sha256 + ".json");
  if (!fs.existsSync(recordFile)) return baselineUnavailable("BASELINE_ABSENT");
  if (!fs.existsSync(sourceCopy)) return baselineUnavailable("SOURCE_COPY_ABSENT");
  let rec;
  try {
    rec = JSON.parse(fs.readFileSync(recordFile, "utf8"));
  } catch (e) {
    return baselineUnavailable("RECORD_MALFORMED");
  }
  const src = fs.readFileSync(sourceCopy);
  const srcSha = crypto.createHash("sha256").update(src).digest("hex");
  if (srcSha !== BASELINE_PIN.source_sha256 || src.length !== BASELINE_PIN.source_bytes) return baselineUnavailable("SOURCE_IDENTITY_MISMATCH");
  // Programme digest recomputed from the stored body (also checked by the store on load).
  const digest = programmeEdit.programmeDigest(rec.programme);
  if (digest !== BASELINE_PIN.programme_sha256 || rec.programme_sha256 !== BASELINE_PIN.programme_sha256) {
    return baselineUnavailable("PROGRAMME_IDENTITY_MISMATCH");
  }
  if (rec.programme_id !== BASELINE_PIN.programme_id || rec.programme.programme_id !== BASELINE_PIN.programme_id) {
    return baselineUnavailable("PROGRAMME_ID_MISMATCH");
  }
  if (rec.fixture_id !== BASELINE_PIN.fixture_id || rec.source_sha256 !== BASELINE_PIN.source_sha256 || rec.label !== BASELINE_PIN.label) {
    return baselineUnavailable("RECORD_IDENTITY_MISMATCH");
  }
  if (rec.real_project_eligible !== false || rec.qualification_reference !== "UNAVAILABLE") {
    return baselineUnavailable("QUALIFICATION_STATE_UNEXPECTED");
  }
  const p = rec.programme;
  return {
    status: "available",
    label: rec.label,
    record_type: rec.record_type,
    programme_id: p.programme_id,
    project_id: rec.project_id,
    revisions: rec.revisions,
    base_programme_sha256: digest,
    registered_at_utc: rec.registered_at_utc,
    identity: {
      fixture_id: rec.fixture_id,
      source_sha256: rec.source_sha256,
      source_bytes: rec.source_bytes,
      source_copy_sha256_verified: true,
    },
    evidence: {
      scope: rec.evidence_scope,
      real_project_eligible: false,
      qualification_reference: rec.qualification_reference,
      approvals: rec.approvals,
    },
    assumptions: rec.assumptions,
    basis: p.basis,
    calendar: p.calendar,
    resources: p.resources,
    activities: p.activities,
    edges: p.edges,
    holds: p.holds,
    deadlines: p.deadlines,
    note: "Hypothetical demonstration baseline. Not computationally qualified. Edits create draft revisions with NOT ASSESSED consequences.",
  };
}

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function serveStatic(res, root, urlPath) {
  let rel;
  try {
    rel = decodeURIComponent(urlPath);
  } catch (e) {
    return sendJson(res, 400, { error: "bad path" });
  }
  if (rel === "/" || rel === "") rel = "/index.html";
  const full = path.resolve(root, "." + rel);
  const rootAbs = path.resolve(root);
  // Traversal guard: the resolved file must stay inside the root.
  if (full !== rootAbs && !full.startsWith(rootAbs + path.sep)) {
    return sendJson(res, 403, { error: "forbidden" });
  }
  let stat;
  try {
    stat = fs.statSync(full);
  } catch (e) {
    // RC15: the three team portraits fall back to the folder named by PMI_TEAM_ASSETS (one fixed file name each), so the build can move without them.
    const t = /^\/assets\/team\/(ahmed_belahcen|chloe_hraibeh|nandini_rathod)\.jpeg$/.exec(rel), alt = t && process.env.PMI_TEAM_ASSETS ? path.join(process.env.PMI_TEAM_ASSETS, t[1] + ".jpeg") : null;
    let s2 = null;
    try { s2 = alt ? fs.statSync(alt) : null; } catch (e2) { s2 = null; }
    if (!s2 || !s2.isFile()) return sendJson(res, 404, { error: "not found" });
    res.writeHead(200, { "Content-Type": "image/jpeg", "Content-Length": s2.size, "Cache-Control": "no-store" });
    return fs.createReadStream(alt).pipe(res);
  }
  if (!stat.isFile()) return sendJson(res, 404, { error: "not found" });
  const type = CONTENT_TYPES[path.extname(full).toLowerCase()];
  // Plain-text files are served only from the vendor folder (licence notices), not elsewhere under the root.
  // .txt is served only when the RESOLVED file lies inside <root>/vendor (not the request text, which can contain ..).
  const vendorAbs = path.join(rootAbs, "vendor") + path.sep;
  if (!type || (path.extname(full).toLowerCase() === ".txt" && !full.startsWith(vendorAbs))) return sendJson(res, 404, { error: "not found" });
  res.writeHead(200, { "Content-Type": type, "Content-Length": stat.size, "Cache-Control": "no-store" });
  fs.createReadStream(full).pipe(res);
}

// Controlled synthetic model-comparison view (PMI-LEAD-20261213-INTEGRATION-CLOSURE-08 §C). Read-only. The stored R05
// result is hash-checked before it is read, then passed through the existing R05 adapter. Scope: controlled synthetic
// invented-project only; not real-project; not display clearance by itself. Exact display-check binding remains a condition
// (Claude 3, 2026-12-13): this view is hash-bound to result_sha256 only.
const R05_RESULT_PATH = process.env.PMI_R05_RESULT_PATH || path.join(__dirname, "..", "runtime_data", "r05_result_not_provided.json");
const R05_RESULT_SHA256 = "c48f62a94b38c5a4226256f801bd139e7c813b20961743bd072fa9e9b2a1e3aa";
const r05Adapter = require(path.join(__dirname, "..", "integration", "src", "r05_result_adapter.js"));
function modelComparisonR05View(resultPath) {
  let bytes;
  try { bytes = fs.readFileSync(resultPath); } catch (e) { return { status: "unavailable", reason: "RESULT_NOT_FOUND" }; }
  const digest = require("node:crypto").createHash("sha256").update(bytes).digest("hex");
  if (digest !== R05_RESULT_SHA256) return { status: "refused", reason: "RESULT_HASH_MISMATCH", result_sha256: digest };
  let doc;
  const docText = strictUtf8OrNull(bytes);
  if (docText === null) return { status: "refused", reason: "RESULT_NOT_JSON", result_sha256: digest };
  try { doc = JSON.parse(docText); } catch (e) { return { status: "refused", reason: "RESULT_NOT_JSON", result_sha256: digest }; }
  const a = r05Adapter.adaptR05Result(doc);
  return {
    status: a.state === "OK" ? "ok" : "unavailable",
    reasons: a.reasons,
    result_sha256: digest,
    scope: "controlled_synthetic_invented_project",
    not_real_project: true,
    schema_defect: a.schema_defect,
    view: a.view,
    binding: "hash-bound to result_sha256 only; exact display-check binding pending (Claude 3 condition)",
  };
}

module.exports = { createBackend, DEFAULT_PORT, DEFAULT_REGISTRY, MAX_BODY_BYTES, modelComparisonR05View, R05_RESULT_SHA256 };

// Run directly: listen on loopback only.
if (require.main === module) {
  const port = Number(process.env.PMI_BACKEND_PORT || DEFAULT_PORT);
  // Isolated stores for a separate instance. Each variable is optional; unset = the existing default (unchanged).
  // PMI_IFC_STORE_DIR, PMI_PROGRAMME_STORE_DIR, PMI_PROFILE_STORE_DIR, PMI_AUDIT_DIR, PMI_REGISTRY_PATH.
  createBackend({
    staticRoot: process.env.PMI_FRONTEND_ROOT || null,
    ifcStoreDir: process.env.PMI_IFC_STORE_DIR || undefined,
    programmeStoreDir: process.env.PMI_PROGRAMME_STORE_DIR || undefined,
    profileStoreDir: process.env.PMI_PROFILE_STORE_DIR || undefined,
    auditDir: process.env.PMI_AUDIT_DIR || undefined,
    registryPath: process.env.PMI_REGISTRY_PATH || undefined,
    observatoryDir: process.env.PMI_OBSERVATORY_DIR || undefined,
    backgroundQuantities: true,
  }).listen(port, "127.0.0.1", function () {
    console.log("PMI display-check backend listening on http://127.0.0.1:" + port);
    // RC14 (W05): stored files authorized for quantities that have no resolution yet are resolved one after another, in the background.
    const dir = process.env.PMI_IFC_STORE_DIR || ifcStore.DEFAULT_IFC_STORE;
    (async function () {
      for (const p of (ifcStore.listProjects(dir).projects || [])) {
        const l = ifcStore.listRevisions(dir, p.project_id);
        for (const r of (l.ok ? l.history.revisions : [])) { try { await quantityResolution.ensure(dir, p.project_id, r.file_sha256); } catch (e) { /* resolved again on use */ } }
      }
    })();
  });
}
