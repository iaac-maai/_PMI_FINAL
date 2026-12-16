/*
 * Programme edit pathway (Claude 11), per SEQ-to-Gantt R05 §15 (including §15.10) and the lead's decision of
 * 12 December 2026. Reference body shape: SEQ_CONNECTED_R01 fixtures/seq_connected_tc01.json, baseline_programme.
 *
 * What this module does:
 *   - Validates an edit request (shape, operations, identifiers, durations, calendar boundaries, dependencies,
 *     duplicate edges and cycles) in the R05 §15.9 order, with checks 5a and 5b from §15.10.
 *   - Applies accepted edits to a child copy of the baseline programme. The baseline is never modified.
 *   - Duration (C2): writes only duration_manual_override_min and duration_source = "manual_override". The derived
 *     field duration_quantity_derived_min is set once from the baseline duration and never changed by an edit.
 *     duration_effective_min is the engine input. The warning W_MANUAL_OVERRIDE is stored with the revision.
 *   - Start: a proposed start is stored as an explicit lower-bound constraint (start_constraint), never as a
 *     computed start.
 *   - Computes the child programme_sha256 by the R05 §15.9 rule: SHA-256 over canonical JSON with programme_id
 *     removed and label removed from each activity row. Canonical JSON: sorted keys, compact, UTF-8, no ASCII
 *     escaping; non-integer numbers refused (R05 §6.2).
 *   - Stores the child as a proposal under proposals/, never under programmes/ (baselines).
 *   - Recomputation (C3): calls the engine hook. No engine authority is granted in this module, so recomputation
 *     is unavailable and the accepted set is kept as an unassessed draft. The engine is never run here.
 *
 * What this module does NOT do:
 *   - It does not run the scheduling engine and does not relax any engine check.
 *   - It does not invent scheduling rules. Where a rule is not confirmed, the check is reported in
 *     unassessed_checks and the edit stays a draft.
 *   - It does not claim that the stale list is complete when no result index exists.
 *
 * Store layout: programmes/<sha>.json = { programme }. The calendar context (`programme.basis`: origin, horizon,
 * tick_minutes) is inside the programme body, so the digest covers it and a calendar change alters programme_sha256.
 */
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const OPS = ["set_duration", "set_proposed_start", "set_dependency", "set_milestone"];
const SAVE_AS = ["proposed_revision", "draft"];
const REFUSAL = {
  INVALID_REQUEST: "EDIT_INVALID_REQUEST", // not in R05 §15.7; flagged for Claude 4 to add by amendment
  BASE_MISMATCH: "EDIT_BASE_MISMATCH",
  INVALID_DURATION: "EDIT_INVALID_DURATION",
  UNKNOWN_ACTIVITY: "EDIT_UNKNOWN_ACTIVITY",
  CYCLE: "EDIT_CYCLE",
  CALENDAR: "EDIT_CALENDAR_VIOLATION",
  UNSUPPORTED: "EDIT_UNSUPPORTED",
  DUPLICATE_EDGE: "EDIT_DUPLICATE_EDGE", // R05 §15.10 check 5a
  CHAIN_BROKEN: "EDIT_CHAIN_BROKEN", // R05 §15.11: verified violation of a declared serial-chain constraint only
  PROTECTED_EDGE: "EDIT_PROTECTED_EDGE", // R05 §15.11
  PROFILE_UNRESOLVED: "EDIT_PROFILE_UNRESOLVED", // R05 §15.11: missing profile or protected-set evidence
  DRAFT: "DRAFT_UNASSESSED",
  PROPOSAL_CONFLICT: "EDIT_PROPOSAL_CONFLICT", // not in R05 §15.7; flagged for Claude 4 to add by amendment
  RESOURCE: "EDIT_RESOURCE_VIOLATION", // R05 §15.3 bullet 5, §15.7 (check 7)
};
const HEX64 = /^[0-9a-f]{64}$/;
// Milestone editing is not executable on the current engine (R05 §15.8 gap 2). Refused until the engine changes.
const MILESTONE_ENABLED = false;
const MILESTONE_BLOCKED_DETAIL = "milestone editing not executable on the current engine (R05 15.8 item 2)";

// ---------- canonical JSON and digest ----------

function codePointCompare(a, b) {
  const A = Array.from(a).map((c) => c.codePointAt(0));
  const B = Array.from(b).map((c) => c.codePointAt(0));
  const n = Math.min(A.length, B.length);
  for (let i = 0; i < n; i++) if (A[i] !== B[i]) return A[i] - B[i];
  return A.length - B.length;
}

// Raw-text ingest check (PMI-LEAD-20261213-SEQ-INTEGRATION-06 §4). JSON.parse discards the literal form, so 41.0 and 41
// parse to the same number and digest the same, while the submitted literal differs. Any number literal outside strings
// that carries a fraction or an exponent is refused here, whatever its value. Returns null when every literal is a plain
// integer, else "NON_CANONICAL_NUMBER". Called on the raw request text before JSON.parse is trusted.
function rawNumberLiteralCheck(text) {
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '"') {
      i++;
      while (i < n && text[i] !== '"') { if (text[i] === "\\") i++; i++; }
      i++;
      continue;
    }
    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      let j = i + 1;
      while (j < n && /[0-9.eE+\-]/.test(text[j])) j++;
      if (/[.eE]/.test(text.slice(i, j))) return "NON_CANONICAL_NUMBER";
      i = j;
      continue;
    }
    i++;
  }
  return null;
}

function canonicalize(v) {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return JSON.stringify(v); // JSON.stringify does not escape non-ASCII
  if (typeof v === "number") {
    if (!Number.isInteger(v)) throw new Error("NON_CANONICAL_NUMBER");
    // Integers beyond 2^53-1 are already rounded by JSON.parse; hashing them would digest a value the engine never saw.
    if (!Number.isSafeInteger(v)) throw new Error("UNSAFE_INTEGER");
    return String(v);
  }
  if (Array.isArray(v)) return "[" + v.map(canonicalize).join(",") + "]";
  if (typeof v === "object") {
    const keys = Object.keys(v).sort(codePointCompare);
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalize(v[k])).join(",") + "}";
  }
  throw new Error("NON_CANONICAL_VALUE");
}

function sha256Hex(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

// R05 §15.9: programme_id and each activity's label are excluded from the digest.
function programmeDigest(programme) {
  const stripped = JSON.parse(JSON.stringify(programme));
  delete stripped.programme_id;
  if (Array.isArray(stripped.activities)) {
    stripped.activities.forEach(function (a) { delete a.label; });
  }
  return sha256Hex(canonicalize(stripped));
}

// ---------- graph helpers ----------

// True if 'to' is reachable from 'from' along successor edges.
function reachable(edges, from, to) {
  const seen = new Set([from]);
  const stack = [from];
  while (stack.length) {
    const cur = stack.pop();
    if (cur === to) return true;
    for (const e of edges) {
      if (e.predecessor_id === cur && !seen.has(e.successor_id)) {
        seen.add(e.successor_id);
        stack.push(e.successor_id);
      }
    }
  }
  return false;
}

// ---------- validation ----------

function refuse(code, detail) {
  return { status: "refused", refusal_code: code, detail: detail || null };
}

function parseUtc(s) {
  if (typeof s !== "string") return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

function validateRequestShape(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "body must be an object";
  if (typeof body.base_programme_sha256 !== "string" || !HEX64.test(body.base_programme_sha256)) return "base_programme_sha256 must be 64 lowercase hex";
  if (!Array.isArray(body.edits) || body.edits.length === 0) return "edits must be a non-empty array";
  if (body.edits.length > 200) return "too many edits";
  if (!SAVE_AS.includes(body.save_as)) return "save_as must be proposed_revision or draft";
  return null;
}

// Returns a problem string, or null when inside the horizon and on a tick boundary.
function checkCalendar(basis, t, unassessed) {
  if (!basis) {
    unassessed.push("calendar_not_supplied");
    return null;
  }
  const origin = parseUtc(basis.origin);
  const horizon = parseUtc(basis.horizon);
  if (origin === null || horizon === null) return "basis origin or horizon is invalid";
  if (t < origin || t > horizon) return "outside the basis horizon";
  if (!Number.isInteger(basis.tick_minutes) || basis.tick_minutes <= 0) return "basis tick is invalid";
  if ((t - origin) % (basis.tick_minutes * 60000) !== 0) return "not on a tick boundary";
  unassessed.push("working_windows_not_checked");
  return null;
}

// R05 §15.9 check 7 (validator side, per Claude 12's spec R01C_EDIT_VALIDATOR_SPEC_RESOURCE_AND_CALENDAR.md).
// Demand must be a positive integer, the resource must be declared, and demand must not exceed capacity.
// Overlap between activities sharing a resource is the engine's job and is reported unassessed, never passed.
// capacity_by_date needs a dated schedule, so it is reported unassessed. Returns a refusal object or null.
// Open points for Claude 4: undeclared resource -> EDIT_RESOURCE_VIOLATION and non-integer demand -> EDIT_INVALID_REQUEST
// are the spec's proposals, not yet confirmed.
function checkResources(programme, unassessed) {
  const resources = programme.resources || {};
  for (const act of programme.activities || []) {
    const demands = act.resources || {};
    for (const rid of Object.keys(demands)) {
      const d = demands[rid];
      if (!Number.isInteger(d) || d <= 0) {
        return refuse(REFUSAL.INVALID_REQUEST, "activity " + act.id + ": demand for " + rid + " must be a positive integer");
      }
      const res = resources[rid];
      if (!res) return refuse(REFUSAL.RESOURCE, "activity " + act.id + ": resource " + rid + " is not declared");
      if (res.capacity_by_date) {
        unassessed.push("resource_capacity_by_date_not_applied");
        continue;
      }
      if (!Number.isInteger(res.capacity) || res.capacity < 0) {
        return refuse(REFUSAL.INVALID_REQUEST, "resource " + rid + " capacity must be a non-negative integer");
      }
      if (d > res.capacity) {
        return refuse(REFUSAL.RESOURCE, "activity " + act.id + ": demand " + d + " for " + rid + " exceeds capacity " + res.capacity);
      }
    }
  }
  unassessed.push("resource_overlap_not_checked");
  return null;
}

function findActivity(work, id) {
  return work.activities.find((a) => a.id === id) || null;
}

// Dependency removal (lead decision, programme dependency editing). Permitted only where the programme body
// declares its profile (dependency_profile) and that profile permits removal. Protected edges are never removable.
//   - Profile unresolved, not declared, or prospective identifier: refused as EDIT_PROFILE_UNRESOLVED.
//   - Removing a protected (mandatory) edge: refused as EDIT_PROTECTED_EDGE.
//   - Removing a consecutive pair on a declared serial path: refused as EDIT_CHAIN_BROKEN (verified violation).
//   - Otherwise: refused as EDIT_UNSUPPORTED until the connectivity and reachability check (R05 15.11 item 4) exists.
// Identifiers that are prospective only (pmi-b0, E3 extract; not verified against the profile records). They are
// never hard-coded as protected. Removal touching them is refused as EDIT_PROFILE_UNRESOLVED until verified.
const UNVERIFIED_PROSPECTIVE_IDS = ["SET-OUT", "PLACE-COMPACT"];

function removeEdge(work, edit, profile) {
  if (!profile || typeof profile !== "object" || typeof profile.profile_id !== "string") {
    return refuse(REFUSAL.PROFILE_UNRESOLVED, "removal refused: no controlled profile record resolved for this programme");
  }
  const idx = work.edges.findIndex((e) => e.predecessor_id === edit.predecessor_id && e.successor_id === edit.successor_id);
  if (idx < 0) return refuse(REFUSAL.UNSUPPORTED, "edge not present");
  if (UNVERIFIED_PROSPECTIVE_IDS.includes(edit.predecessor_id) || UNVERIFIED_PROSPECTIVE_IDS.includes(edit.successor_id)) {
    return refuse(REFUSAL.PROFILE_UNRESOLVED, "identifier is prospective and not verified against the profile records");
  }
  const isProtected = (profile.protected_edges || []).some((p) => p.predecessor_id === edit.predecessor_id && p.successor_id === edit.successor_id);
  if (isProtected) {
    return refuse(REFUSAL.PROTECTED_EDGE, "edge is a protected dependency of profile " + profile.profile_id + " and cannot be removed");
  }
  // Declared serial path: removing a consecutive pair breaks the declared serial-chain constraint (verified violation).
  const path = profile.serial_chain && Array.isArray(profile.serial_chain.path) ? profile.serial_chain.path : null;
  if (path) {
    for (let i = 0; i + 1 < path.length; i++) {
      if (path[i] === edit.predecessor_id && path[i + 1] === edit.successor_id) {
        return refuse(REFUSAL.CHAIN_BROKEN, "removal breaks the declared serial chain of profile " + profile.profile_id);
      }
    }
  }
  // No removal is accepted until the connectivity and reachability validation (R05 15.11 item 4) exists.
  // Removal can orphan activities, so it stays closed rather than being accepted as a draft.
  return refuse(REFUSAL.UNSUPPORTED, "removal refused: connectivity and reachability validation is not yet implemented (R05 15.11 item 4)");
}
// Apply one edit to the working copy. Returns null on success, or a refusal object.
function applyOne(work, edit, basis, unassessed, warnings, profile) {
  if (!edit || typeof edit !== "object") return refuse(REFUSAL.INVALID_REQUEST, "edit must be an object");
  if (!OPS.includes(edit.op)) return refuse(REFUSAL.UNSUPPORTED, "operation not in R05 §15.1: " + String(edit.op));

  if (edit.op === "set_milestone") {
    if (!MILESTONE_ENABLED) return refuse(REFUSAL.UNSUPPORTED, MILESTONE_BLOCKED_DETAIL);
    return refuse(REFUSAL.UNSUPPORTED, MILESTONE_BLOCKED_DETAIL);
  }

  if (edit.op === "set_duration") {
    const act = findActivity(work, edit.activity_id);
    if (!act) return refuse(REFUSAL.UNKNOWN_ACTIVITY, "activity " + edit.activity_id);
    if (!Number.isInteger(edit.duration_minutes) || edit.duration_minutes <= 0) {
      return refuse(REFUSAL.INVALID_DURATION, "duration must be a positive integer number of minutes");
    }
    if (basis && Number.isInteger(basis.tick_minutes) && basis.tick_minutes > 0) {
      if (edit.duration_minutes % basis.tick_minutes !== 0) {
        return refuse(REFUSAL.INVALID_DURATION, "duration must be a multiple of tick_minutes " + basis.tick_minutes);
      }
    } else {
      unassessed.push("tick_rule_not_checked");
    }
    // C2: the derived field is set once from the baseline duration and never changed by an edit.
    if (act.duration_quantity_derived_min === undefined) act.duration_quantity_derived_min = act.duration_minutes;
    act.duration_manual_override_min = edit.duration_minutes;
    act.duration_source = "manual_override";
    act.duration_effective_min = edit.duration_minutes;
    warnings.push({ code: "W_MANUAL_OVERRIDE", activity_id: act.id });
    return null;
  }

  if (edit.op === "set_proposed_start") {
    const act = findActivity(work, edit.activity_id);
    if (!act) return refuse(REFUSAL.UNKNOWN_ACTIVITY, "activity " + edit.activity_id);
    const t = parseUtc(edit.proposed_start_utc);
    if (t === null) return refuse(REFUSAL.CALENDAR, "proposed_start_utc must be an ISO UTC time");
    const cal = checkCalendar(basis, t, unassessed);
    if (cal) return refuse(REFUSAL.CALENDAR, cal);
    // Explicit lower-bound constraint, not a computed start (fixture note; supplement §3.1, §5).
    act.start_constraint = { kind: "proposed_lower_bound", proposed_start_utc: edit.proposed_start_utc };
    return null;
  }

  // set_dependency
  if (edit.action !== "add" && edit.action !== "remove") return refuse(REFUSAL.INVALID_REQUEST, "dependency action must be add or remove");
  if (edit.relation !== "FS") return refuse(REFUSAL.UNSUPPORTED, "only FS dependencies are supported");
  if (!Number.isInteger(edit.lag_minutes)) return refuse(REFUSAL.INVALID_REQUEST, "lag_minutes must be an integer");
  if (!findActivity(work, edit.predecessor_id) || !findActivity(work, edit.successor_id)) {
    return refuse(REFUSAL.UNKNOWN_ACTIVITY, "dependency endpoint missing");
  }
  if (edit.action === "remove") return removeEdge(work, edit, profile);
  if (edit.lag_minutes !== 0) {
    return refuse(REFUSAL.UNSUPPORTED, "non-zero lag refused in the serial profile (profile identity not confirmed)");
  }
  // Check 5a: duplicate edge.
  if (work.edges.some((e) => e.predecessor_id === edit.predecessor_id && e.successor_id === edit.successor_id)) {
    return refuse(REFUSAL.DUPLICATE_EDGE, "edge already present");
  }
  // Cycle check (R05 15.3 / 15.9 check 5).
  if (edit.predecessor_id === edit.successor_id || reachable(work.edges, edit.successor_id, edit.predecessor_id)) {
    return refuse(REFUSAL.CYCLE, "new edge closes a cycle");
  }
  work.edges.push({
    edge_id: "E-" + edit.predecessor_id + "-" + edit.successor_id,
    predecessor_id: edit.predecessor_id,
    successor_id: edit.successor_id,
    relation: "FS",
    lag_minutes: 0,
    lag_basis: "elapsed",
    lag_calendar_id: null,
    source_ref: "PROGRAMME-EDIT:" + edit.predecessor_id + ">" + edit.successor_id,
  });
  return null;
}

// ---------- store ----------

// profilesDir: a separate directory of dependency profiles, each stored as <digest>.json. Null means none are
// available, so every removal is refused. Its custody is for the lead to designate.
function makeStore(dir, profilesDir) {
  const programmesDir = path.join(dir, "programmes");
  const proposalsDir = path.join(dir, "proposals");
  const assessmentsDir = path.join(dir, "assessments");
  const resultsFile = path.join(dir, "results.json");
  return {
    dir,
    loadProfile(sha) {
      if (!profilesDir || typeof sha !== "string" || !HEX64.test(sha)) return null;
      const file = path.join(profilesDir, sha + ".json");
      if (!fs.existsSync(file)) return null;
      let profile;
      try {
        profile = JSON.parse(fs.readFileSync(file, "utf8"));
        // Integrity: the stored profile must still hash to its name.
        if (sha256Hex(canonicalize(profile)) !== sha) return null;
      } catch (e) {
        return null; // malformed or non-canonical profile: treated as unresolved, never thrown into the edit path
      }
      return profile;
    },
    loadBase(sha) {
      if (!HEX64.test(sha)) return null;
      const file = path.join(programmesDir, sha + ".json");
      if (!fs.existsSync(file)) return null;
      let stored;
      try {
        stored = JSON.parse(fs.readFileSync(file, "utf8"));
        if (!stored || typeof stored.programme !== "object" || stored.programme === null) return null;
        // Integrity: the stored baseline must still hash to its name.
        if (programmeDigest(stored.programme) !== sha) return null;
      } catch (e) {
        return null; // malformed or non-canonical baseline: refused as EDIT_BASE_MISMATCH, never thrown
      }
      return { programme: stored.programme, basis: stored.programme.basis || null };
    },
    saveProposal(record) {
      fs.mkdirSync(proposalsDir, { recursive: true });
      const file = path.join(proposalsDir, record.programme_sha256 + ".json");
      // Never overwrite an existing proposal with different content. Identical content is idempotent.
      const text = JSON.stringify(record, null, 2);
      if (fs.existsSync(file)) {
        if (fs.readFileSync(file, "utf8") !== text) return { stored: false, reason: "PROPOSAL_EXISTS_DIFFERENT" };
        return { stored: true, reason: "already_stored" };
      }
      fs.writeFileSync(file, text, "utf8");
      return { stored: true, reason: "written" };
    },
    // Read-only listing of stored proposals for one baseline. Each record is integrity-checked: its programme body must
    // hash to its stored programme_sha256 and to its file name. Records that fail are skipped and counted.
    listProposals(baseSha) {
      const out = { records: [], skipped_integrity: 0 };
      if (!HEX64.test(baseSha) || !fs.existsSync(proposalsDir)) return out;
      for (const name of fs.readdirSync(proposalsDir).filter((n) => n.endsWith(".json")).sort()) {
        let r;
        try {
          r = JSON.parse(fs.readFileSync(path.join(proposalsDir, name), "utf8"));
        } catch (e) {
          out.skipped_integrity++;
          continue;
        }
        if (!r || typeof r !== "object" || r.parent_programme_sha256 !== baseSha || !r.programme) continue;
        let ok = false;
        try {
          ok = programmeDigest(r.programme) === r.programme_sha256 && name === r.programme_sha256 + ".json";
        } catch (e) {
          ok = false;
        }
        if (!ok) {
          out.skipped_integrity++;
          continue;
        }
        out.records.push(r);
      }
      return out;
    },
    // Assessment records (R05 §18.3): append-only per revision. The latest record is the revision's state.
    appendAssessment(sha, rec) {
      if (!HEX64.test(sha)) return;
      fs.mkdirSync(assessmentsDir, { recursive: true });
      const file = path.join(assessmentsDir, sha + ".json");
      const list = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
      list.push(rec);
      fs.writeFileSync(file, JSON.stringify(list, null, 2), "utf8");
    },
    readAssessments(sha) {
      if (!HEX64.test(sha)) return [];
      const file = path.join(assessmentsDir, sha + ".json");
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
    },
    // R05 §18.4: an accepted edit marks the parent's current assessment stale, keeping the prior result as evidence.
    markParentStale(parentSha, triggeringSha) {
      const list = this.readAssessments(parentSha);
      const last = list[list.length - 1];
      if (!last || last.state !== "current") return false;
      this.appendAssessment(parentSha, {
        state: "stale",
        prior_result_id: last.result_id,
        prior_programme_sha256: parentSha,
        triggered_by_programme_sha256: triggeringSha,
        result_id: null,
      });
      return true;
    },
    staleResultIds(baseSha) {
      if (!fs.existsSync(resultsFile)) return { available: false, ids: [] };
      const idx = JSON.parse(fs.readFileSync(resultsFile, "utf8"));
      const rows = Array.isArray(idx.results) ? idx.results : [];
      return { available: true, ids: rows.filter((r) => r.programme_sha256 === baseSha).map((r) => r.result_id) };
    },
  };
}

// ---------- evaluation ----------

// engine: optional { recompute(child, basis) } -> { available: boolean, reason: string }.
// Default: no engine authority granted, so recomputation is unavailable and the set stays a draft.
function evaluateEditUnsafe(body, store, engine) {
  const shapeProblem = validateRequestShape(body);
  if (shapeProblem) return refuse(REFUSAL.INVALID_REQUEST, shapeProblem);

  const loaded = store.loadBase(body.base_programme_sha256);
  if (!loaded) return refuse(REFUSAL.BASE_MISMATCH, "base programme not found in the store, or failed its integrity check");

  // The engine reads calendar context from request["basis"]. If a request basis is sent, it must equal the
  // programme-body basis exactly, otherwise the digest and the calculation could disagree (Claude 4, seq_schedule.py).
  if (body.basis !== undefined) {
    let same = false;
    try {
      same = canonicalize(body.basis) === canonicalize(loaded.programme.basis === undefined ? null : loaded.programme.basis);
    } catch (e) {
      return refuse(REFUSAL.INVALID_REQUEST, "request basis is not canonical JSON");
    }
    if (!same) return refuse(REFUSAL.BASE_MISMATCH, "request basis differs from the programme-body basis");
  }

  const basis = loaded.basis;
  // The profile is a separate record, referenced by its own digest. It is never read from the programme body.
  const profile = loaded.programme.dependency_profile_sha256 === undefined
    ? null
    : store.loadProfile(loaded.programme.dependency_profile_sha256);
  const unassessed = [];
  const warnings = [];
  const work = JSON.parse(JSON.stringify(loaded.programme));
  work.activities = work.activities || [];
  work.edges = work.edges || [];

  // Atomic: the set is applied to a working copy only. The first failure stops the set and nothing is stored.
  for (let i = 0; i < body.edits.length; i++) {
    const problem = applyOne(work, body.edits[i], basis, unassessed, warnings, profile);
    if (problem) {
      return Object.assign(problem, {
        status: "refused",
        failed_edit_index: i,
        programme_sha256: null,
        stale_result_ids: [],
        stale_index_available: null,
        proposal_stored: false,
      });
    }
  }

  // R05 §13.3 / supplement §4 checks 6 and 7: precedence and resource capacity depend on a recomputed schedule. They
  // cannot be asserted here, so any edit that changes timing or demand records them as unassessed (never passed).
  const changesTiming = body.edits.some(function (e) {
    return e && (e.op === "set_duration" || e.op === "set_proposed_start" || (e.op === "set_dependency" && e.action === "add"));
  });
  if (changesTiming) unassessed.push("precedence_not_computed");

  // Resource check (R05 §15.9 check 7) on the edited programme. A refusal stores nothing.
  const resourceRefusal = checkResources(work, unassessed);
  if (resourceRefusal) {
    return Object.assign(resourceRefusal, {
      failed_edit_index: null,
      programme_sha256: null,
      stale_result_ids: [],
      stale_index_available: null,
      proposal_stored: false,
    });
  }

  // Child record: differs from the parent by content; carries parent hash and revision_id (R05 §15.9).
  const revisionId = sha256Hex(body.base_programme_sha256 + canonicalize(body.edits)).slice(0, 16);
  const child = Object.assign({}, work, {
    parent_programme_sha256: body.base_programme_sha256,
    revision_id: revisionId,
  });
  const childSha = programmeDigest(child);
  if (childSha === body.base_programme_sha256) {
    return refuse(REFUSAL.UNSUPPORTED, "edit produced no change");
  }

  // Recomputation (C3): through the existing SEQ pipeline, CPM and CP-SAT labelled separately. None is authorised here.
  let computation;
  if (engine && typeof engine.recompute === "function") {
    computation = engine.recompute(child, basis);
  } else {
    computation = { available: false, reason: "ENGINE_RECOMPUTATION_NOT_AUTHORIZED" };
  }

  const stale = store.staleResultIds(body.base_programme_sha256);
  // Engine unavailable: kept as an unassessed draft (lead decision). Engine refusal: EDIT_UNSUPPORTED or draft.
  const accepted = computation.available === true;
  const record = {
    record_type: "programme_proposal",
    state: accepted ? "accepted_proposal" : "draft_unassessed",
    parent_programme_sha256: body.base_programme_sha256,
    programme_sha256: childSha,
    revision_id: revisionId,
    save_as: body.save_as,
    auto_promotion: false, // pmi-b0 requirement 6: proposals are never promoted automatically
    edits: body.edits,
    warnings: warnings,
    unassessed_checks: Array.from(new Set(unassessed)).sort(),
    computation: { state: accepted ? "available" : "unavailable", reason: computation.reason || null },
    programme: child,
  };
  const saved = store.saveProposal(record);

  // R05 §18.3 / §18.4: record this revision's assessment state; an accepted edit marks the parent's current result stale.
  // F3: the same digest with different content (for example a different save_as) is a conflict, not a draft.
  if (saved.stored === false) {
    return Object.assign(refuse(REFUSAL.PROPOSAL_CONFLICT, "a different proposal is already stored for this programme digest"), {
      failed_edit_index: null,
      programme_sha256: null,
      stale_result_ids: [],
      stale_index_available: null,
      proposal_stored: false,
    });
  }
  // F2: only a newly written record creates an assessment record; an identical resubmission does not.
  if (saved.reason === "written") {
    store.appendAssessment(childSha, accepted
      ? { state: "current", result_id: computation.result_id || null, programme_sha256: childSha, parent_programme_sha256: body.base_programme_sha256 }
      : { state: "unavailable", reason: computation.reason || null, result_id: null, programme_sha256: childSha, parent_programme_sha256: body.base_programme_sha256 });
    if (accepted) store.markParentStale(body.base_programme_sha256, childSha);
  }

  return {
    status: accepted ? "accepted" : "draft",
    programme_sha256: childSha,
    refusal_code: accepted ? null : REFUSAL.DRAFT,
    stale_result_ids: stale.ids,
    stale_index_available: stale.available,
    computation: record.computation,
    warnings: warnings,
    unassessed_checks: record.unassessed_checks,
    proposal_stored: saved.stored,
    note: "The baseline is unchanged. Results for the base hash are stale until recomputed under programme_sha256 (R05 §15.5).",
  };
}

// Public entry point. Malformed values (for example non-integer numbers, which canonical JSON refuses) must refuse the
// request, never throw into the HTTP handler (independent review F1, Claude 3).
function evaluateEdit(body, store, engine) {
  try {
    return evaluateEditUnsafe(body, store, engine);
  } catch (e) {
    return Object.assign(refuse(REFUSAL.INVALID_REQUEST, "request could not be canonicalised: " + (e && e.message ? e.message : "error")), {
      failed_edit_index: null,
      programme_sha256: null,
      stale_result_ids: [],
      stale_index_available: null,
      proposal_stored: false,
    });
  }
}

module.exports = {
  REFUSAL,
  OPS,
  canonicalize,
  rawNumberLiteralCheck,
  programmeDigest,
  makeStore,
  evaluateEdit,
  validateRequestShape,
};
