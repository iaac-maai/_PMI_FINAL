"use strict";
/* Run from folder 43:  node --test backend/test/  (isolated temporary stores only; production store is never touched) */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

const PE = require(path.join(__dirname, "..", "src", "programme_edit.js"));
const { createBackend } = require(path.join(__dirname, "..", "server.js"));

// Reference shape: SEQ_CONNECTED_R01 fixtures/seq_connected_tc01.json, baseline_programme (synthetic fixture).
const BASIS = { origin: "2026-12-14T08:00:00+00:00", horizon: "2026-12-14T11:00:00+00:00", tick_minutes: 5, timezone: "UTC" };
const PROGRAMME = {
  programme_id: "PG-BASE",
  basis: BASIS,
  activities: [
    { id: "A", kind: "productive", duration_minutes: 40, resources: { "CREW-01": 1 }, source_ref: "SRC-A" },
    { id: "B", kind: "productive", duration_minutes: 40, resources: { "CREW-01": 1 }, source_ref: "SRC-B" },
    { id: "H", kind: "elapsed_hold", duration_minutes: 20, resources: {}, source_ref: "SRC-H" },
    { id: "C", kind: "productive", duration_minutes: 20, resources: { "CREW-01": 1 }, source_ref: "SRC-C" },
  ],
  edges: [
    { edge_id: "E-AH", predecessor_id: "A", successor_id: "H", relation: "FS", lag_minutes: 0, lag_basis: "elapsed", lag_calendar_id: null, source_ref: "RULE-E-AH" },
    { edge_id: "E-HC", predecessor_id: "H", successor_id: "C", relation: "FS", lag_minutes: 10, lag_basis: "working", lag_calendar_id: "CAL-UTC-01", source_ref: "RULE-E-HC" },
    { edge_id: "E-BC", predecessor_id: "B", successor_id: "C", relation: "FS", lag_minutes: 0, lag_basis: "elapsed", lag_calendar_id: null, source_ref: "RULE-E-BC" },
  ],
  resources: { "CREW-01": { kind: "renewable", capacity: 1, unit: "worker", calendar: "project", evidence_ref: "RESOURCE-FX-01" } },
  holds: [],
  deadlines: [],
};


function freshStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-pe-"));
  const store = PE.makeStore(dir);
  const sha = PE.programmeDigest(PROGRAMME);
  fs.mkdirSync(path.join(dir, "programmes"), { recursive: true });
  fs.writeFileSync(path.join(dir, "programmes", sha + ".json"), JSON.stringify({ programme: PROGRAMME }, null, 2));
  return { dir, store, sha };
}

function req(sha, edits, save_as) {
  return { base_programme_sha256: sha, edits: edits, save_as: save_as || "proposed_revision" };
}

function storedChild(dir, sha) {
  return JSON.parse(fs.readFileSync(path.join(dir, "proposals", sha + ".json"), "utf8"));
}

// The programme-edit route is off by default in this build (PMI_PROGRAMME_EDIT_ENABLED). Tests of its validation switch it on for
// their own duration; the default stays covered by the "off by default" test in programme_edit.test.js.
function withProgrammeEdit(fn) {
  return async function () {
    const saved = process.env.PMI_PROGRAMME_EDIT_ENABLED;
    process.env.PMI_PROGRAMME_EDIT_ENABLED = "1";
    try { await fn(); } finally { if (saved === undefined) delete process.env.PMI_PROGRAMME_EDIT_ENABLED; else process.env.PMI_PROGRAMME_EDIT_ENABLED = saved; }
  };
}

test("digest excludes programme_id and activity label; a content change alters it", () => {
  const a = PE.programmeDigest(PROGRAMME);
  const renamed = JSON.parse(JSON.stringify(PROGRAMME));
  renamed.programme_id = "OTHER";
  renamed.activities[0].label = "Renamed";
  assert.equal(PE.programmeDigest(renamed), a);
  const changed = JSON.parse(JSON.stringify(PROGRAMME));
  changed.activities[0].duration_minutes = 41;
  assert.notEqual(PE.programmeDigest(changed), a);
});

test("canonical JSON refuses non-integer numbers and orders keys by code point, without ASCII escaping", () => {
  assert.throws(() => PE.canonicalize({ x: 1.5 }), /NON_CANONICAL_NUMBER/);
  assert.throws(() => PE.canonicalize({ x: NaN }), /NON_CANONICAL_NUMBER/);
  assert.throws(() => PE.canonicalize({ x: 9007199254740993 }), /UNSAFE_INTEGER/);
  assert.throws(() => PE.canonicalize({ x: 9007199254740992 }), /UNSAFE_INTEGER/);
  assert.equal(PE.canonicalize({ x: 9007199254740991 }), '{"x":9007199254740991}');
  assert.equal(PE.canonicalize({ b: 1, a: "é" }), '{"a":"é","b":1}');
});

test("set_proposed_start is stored as an explicit lower-bound constraint, never a computed start, and the baseline is unchanged", () => {
  const { dir, store, sha } = freshStore();
  const baseBefore = fs.readFileSync(path.join(dir, "programmes", sha + ".json"), "utf8");
  const out = PE.evaluateEdit(req(sha, [{ op: "set_proposed_start", activity_id: "A", proposed_start_utc: "2026-12-14T09:00:00+00:00" }]), store, null);
  assert.equal(out.status, "draft");
  assert.equal(out.refusal_code, "DRAFT_UNASSESSED");
  assert.notEqual(out.programme_sha256, sha);
  assert.equal(out.proposal_stored, true);
  const rec = storedChild(dir, out.programme_sha256);
  assert.equal(rec.auto_promotion, false);
  assert.equal(rec.programme.parent_programme_sha256, sha);
  assert.equal(rec.programme.activities[0].start_constraint.kind, "proposed_lower_bound");
  assert.equal(rec.programme.activities[0].start_constraint.proposed_start_utc, "2026-12-14T09:00:00+00:00");
  assert.equal(fs.readFileSync(path.join(dir, "programmes", sha + ".json"), "utf8"), baseBefore);
});

test("calendar horizon and tick boundary are enforced against the basis", () => {
  const { store, sha } = freshStore();
  const outside = PE.evaluateEdit(req(sha, [{ op: "set_proposed_start", activity_id: "A", proposed_start_utc: "2026-12-14T12:00:00+00:00" }]), store, null);
  assert.equal(outside.refusal_code, "EDIT_CALENDAR_VIOLATION");
  assert.equal(outside.failed_edit_index, 0);
  const offTick = PE.evaluateEdit(req(sha, [{ op: "set_proposed_start", activity_id: "A", proposed_start_utc: "2026-12-14T08:02:00+00:00" }]), store, null);
  assert.equal(offTick.refusal_code, "EDIT_CALENDAR_VIOLATION");
});

test("set_duration writes only the C2 override fields, leaves the derived field and duration_minutes unchanged, and warns", () => {
  const { dir, store, sha } = freshStore();
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, null);
  assert.equal(out.status, "draft");
  assert.deepEqual(out.warnings.map((w) => w.code), ["W_MANUAL_OVERRIDE"]);
  const a = storedChild(dir, out.programme_sha256).programme.activities[0];
  assert.equal(a.duration_manual_override_min, 45);
  assert.equal(a.duration_source, "manual_override");
  assert.equal(a.duration_effective_min, 45);
  assert.equal(a.duration_quantity_derived_min, 40);
  assert.equal(a.duration_minutes, 40);
});

test("set_duration refuses non-positive, off-tick and unknown-activity durations", () => {
  const { store, sha } = freshStore();
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 0 }]), store, null).refusal_code, "EDIT_INVALID_DURATION");
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 42 }]), store, null).refusal_code, "EDIT_INVALID_DURATION");
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "NOPE", duration_minutes: 45 }]), store, null).refusal_code, "EDIT_UNKNOWN_ACTIVITY");
});

test("set_dependency add creates an FS edge with source_ref; duplicate and cycle are refused (checks 5a and 5-cycle)", () => {
  const { dir, store, sha } = freshStore();
  const ok = PE.evaluateEdit(req(sha, [{ op: "set_dependency", action: "add", predecessor_id: "B", successor_id: "H", relation: "FS", lag_minutes: 0 }]), store, null);
  assert.equal(ok.status, "draft");
  const edges = storedChild(dir, ok.programme_sha256).programme.edges;
  const added = edges.find((e) => e.predecessor_id === "B" && e.successor_id === "H");
  assert.ok(added.source_ref.length > 0);
  assert.equal(added.lag_minutes, 0);
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "set_dependency", action: "add", predecessor_id: "A", successor_id: "H", relation: "FS", lag_minutes: 0 }]), store, null).refusal_code, "EDIT_DUPLICATE_EDGE");
  // A -> H -> C exists, so C -> A would close a cycle.
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "set_dependency", action: "add", predecessor_id: "C", successor_id: "A", relation: "FS", lag_minutes: 0 }]), store, null).refusal_code, "EDIT_CYCLE");
});

test("set_dependency refuses non-FS relations, non-zero lag and unknown endpoints; removal without a resolved profile is EDIT_PROFILE_UNRESOLVED", () => {
  const { store, sha } = freshStore();
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "set_dependency", action: "add", predecessor_id: "B", successor_id: "H", relation: "SS", lag_minutes: 0 }]), store, null).refusal_code, "EDIT_UNSUPPORTED");
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "set_dependency", action: "add", predecessor_id: "B", successor_id: "H", relation: "FS", lag_minutes: 5 }]), store, null).refusal_code, "EDIT_UNSUPPORTED");
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "set_dependency", action: "add", predecessor_id: "B", successor_id: "NOPE", relation: "FS", lag_minutes: 0 }]), store, null).refusal_code, "EDIT_UNKNOWN_ACTIVITY");
  const rem = PE.evaluateEdit(req(sha, [{ op: "set_dependency", action: "remove", predecessor_id: "B", successor_id: "C", relation: "FS", lag_minutes: 0 }]), store, null);
  assert.equal(rem.refusal_code, "EDIT_PROFILE_UNRESOLVED");
  assert.notEqual(rem.refusal_code, "EDIT_CHAIN_BROKEN");
});

test("milestone edits are refused as EDIT_UNSUPPORTED until the engine supports them (R05 15.8 item 2)", () => {
  const { store, sha } = freshStore();
  const out = PE.evaluateEdit(req(sha, [{ op: "set_milestone", activity_id: "H", date_utc: "2026-12-14T09:00:00+00:00" }]), store, null);
  assert.equal(out.status, "refused");
  assert.equal(out.refusal_code, "EDIT_UNSUPPORTED");
  assert.equal(out.proposal_stored, false);
});

test("atomic: a failing later operation refuses the whole set and stores nothing", () => {
  const { dir, store, sha } = freshStore();
  const out = PE.evaluateEdit(req(sha, [
    { op: "set_duration", activity_id: "A", duration_minutes: 45 },
    { op: "set_duration", activity_id: "NOPE", duration_minutes: 45 },
  ]), store, null);
  assert.equal(out.status, "refused");
  assert.equal(out.refusal_code, "EDIT_UNKNOWN_ACTIVITY");
  assert.equal(out.failed_edit_index, 1);
  assert.equal(out.proposal_stored, false);
  assert.equal(fs.existsSync(path.join(dir, "proposals")), false);
});

test("unknown base hash is refused as EDIT_BASE_MISMATCH", () => {
  const { store } = freshStore();
  const out = PE.evaluateEdit(req("f".repeat(64), [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, null);
  assert.equal(out.refusal_code, "EDIT_BASE_MISMATCH");
});

test("a baseline that fails its integrity check is not used", () => {
  const { dir, store, sha } = freshStore();
  const tampered = JSON.parse(JSON.stringify(PROGRAMME));
  tampered.activities[0].duration_minutes = 999;
  fs.writeFileSync(path.join(dir, "programmes", sha + ".json"), JSON.stringify({ programme: tampered }));
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, null);
  assert.equal(out.refusal_code, "EDIT_BASE_MISMATCH");
});

test("malformed requests are refused as EDIT_INVALID_REQUEST, and operations outside R05 15.1 as EDIT_UNSUPPORTED", () => {
  const { store, sha } = freshStore();
  assert.equal(PE.evaluateEdit(req("nothex", [{ op: "set_duration" }]), store, null).refusal_code, "EDIT_INVALID_REQUEST");
  assert.equal(PE.evaluateEdit(req(sha, []), store, null).refusal_code, "EDIT_INVALID_REQUEST");
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }], "publish"), store, null).refusal_code, "EDIT_INVALID_REQUEST");
  assert.equal(PE.evaluateEdit(req(sha, [{ op: "reschedule_everything" }]), store, null).refusal_code, "EDIT_UNSUPPORTED");
});

test("stale results are listed when a result index exists, and flagged unavailable when it does not", () => {
  const { dir, store, sha } = freshStore();
  const edit = [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }];
  const none = PE.evaluateEdit(req(sha, edit), store, null);
  assert.equal(none.stale_index_available, false);
  assert.deepEqual(none.stale_result_ids, []);
  fs.writeFileSync(path.join(dir, "results.json"), JSON.stringify({ results: [
    { result_id: "R-1", programme_sha256: sha },
    { result_id: "R-2", programme_sha256: "e".repeat(64) },
  ] }));
  const some = PE.evaluateEdit(req(sha, edit), store, null);
  assert.equal(some.stale_index_available, true);
  assert.deepEqual(some.stale_result_ids, ["R-1"]);
});

test("a supplied engine that is available yields accepted, not draft", () => {
  const { store, sha } = freshStore();
  const engine = { recompute: () => ({ available: true, reason: null }) };
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, engine);
  assert.equal(out.status, "accepted");
  assert.equal(out.refusal_code, null);
});

// Store with a programme that declares (or omits) a dependency profile. Profile ids here are test fixtures only.
function storeWithProfile(profile, extraEdges, extraActivities) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-pe-prof-"));
  const profilesDir = path.join(dir, "profiles");
  fs.mkdirSync(profilesDir, { recursive: true });
  const store = PE.makeStore(dir, profilesDir);
  const prog = JSON.parse(JSON.stringify(PROGRAMME));
  if (profile !== undefined) {
    // The profile is a separate record, referenced by its own digest (Claude 5 blocking item 1).
    const psha = require("node:crypto").createHash("sha256").update(PE.canonicalize(profile), "utf8").digest("hex");
    fs.writeFileSync(path.join(profilesDir, psha + ".json"), JSON.stringify(profile, null, 2));
    prog.dependency_profile_sha256 = psha;
  }
  if (extraEdges) prog.edges = prog.edges.concat(extraEdges);
  if (extraActivities) prog.activities = prog.activities.concat(extraActivities);
  const sha = PE.programmeDigest(prog);
  fs.mkdirSync(path.join(dir, "programmes"), { recursive: true });
  fs.writeFileSync(path.join(dir, "programmes", sha + ".json"), JSON.stringify({ programme: prog }, null, 2));
  return { dir, store, sha };
}

function removal(sha, pred, succ) {
  return req(sha, [{ op: "set_dependency", action: "remove", predecessor_id: pred, successor_id: succ, relation: "FS", lag_minutes: 0 }]);
}

const TEST_PROFILE = {
  profile_id: "TEST-PROFILE",
  removal_permitted: true,
  protected_edges: [{ predecessor_id: "H", successor_id: "C" }],
  serial_chain: { path: ["A", "H", "C"] },
};

test("removal with no declared profile is refused as EDIT_PROFILE_UNRESOLVED (missing evidence)", () => {
  const { store, sha } = storeWithProfile(undefined);
  const out = PE.evaluateEdit(removal(sha, "B", "C"), store, null);
  assert.equal(out.status, "refused");
  assert.equal(out.refusal_code, "EDIT_PROFILE_UNRESOLVED");
  assert.equal(out.proposal_stored, false);
});

test("removal of a protected edge is refused as EDIT_PROTECTED_EDGE", () => {
  const { store, sha } = storeWithProfile(TEST_PROFILE);
  assert.equal(PE.evaluateEdit(removal(sha, "H", "C"), store, null).refusal_code, "EDIT_PROTECTED_EDGE");
});

test("removal that breaks the declared serial path is refused as EDIT_CHAIN_BROKEN (verified violation)", () => {
  const { store, sha } = storeWithProfile(TEST_PROFILE);
  assert.equal(PE.evaluateEdit(removal(sha, "A", "H"), store, null).refusal_code, "EDIT_CHAIN_BROKEN");
});

const NON_SERIAL_PROFILE = Object.assign({}, TEST_PROFILE);
delete NON_SERIAL_PROFILE.serial_chain;

test("a permitted removal outside a serial profile is still refused until the connectivity check exists (fail-closed)", () => {
  const { dir, store, sha } = storeWithProfile(NON_SERIAL_PROFILE);
  const out = PE.evaluateEdit(removal(sha, "B", "C"), store, null);
  assert.equal(out.status, "refused");
  assert.equal(out.refusal_code, "EDIT_UNSUPPORTED");
  assert.match(out.detail, /connectivity and reachability/);
  assert.equal(fs.existsSync(path.join(dir, "proposals")), false);
});

test("an inline dependency_profile in the programme body is ignored: removal without a controlled profile record is refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-pe-inline-"));
  const store = PE.makeStore(dir, path.join(dir, "profiles"));
  const prog = JSON.parse(JSON.stringify(PROGRAMME));
  prog.dependency_profile = NON_SERIAL_PROFILE;
  const sha = PE.programmeDigest(prog);
  fs.mkdirSync(path.join(dir, "programmes"), { recursive: true });
  fs.writeFileSync(path.join(dir, "programmes", sha + ".json"), JSON.stringify({ programme: prog }));
  const out = PE.evaluateEdit(removal(sha, "B", "C"), store, null);
  assert.equal(out.refusal_code, "EDIT_PROFILE_UNRESOLVED");
});

test("a malformed profile file is refused cleanly as EDIT_PROFILE_UNRESOLVED instead of throwing", () => {
  const { dir, store, sha } = storeWithProfile(NON_SERIAL_PROFILE);
  const psha = JSON.parse(fs.readFileSync(path.join(dir, "programmes", sha + ".json"), "utf8")).programme.dependency_profile_sha256;
  fs.writeFileSync(path.join(dir, "profiles", psha + ".json"), "{ not json");
  const out = PE.evaluateEdit(removal(sha, "B", "C"), store, null);
  assert.equal(out.status, "refused");
  assert.equal(out.refusal_code, "EDIT_PROFILE_UNRESOLVED");
});

test("a malformed baseline file is refused cleanly as EDIT_BASE_MISMATCH instead of throwing", () => {
  const { dir, store, sha } = storeWithProfile(undefined);
  fs.writeFileSync(path.join(dir, "programmes", sha + ".json"), "{ not json");
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, null);
  assert.equal(out.refusal_code, "EDIT_BASE_MISMATCH");
});

test("a referenced profile whose content no longer matches its digest is not used: removal is refused as EDIT_PROFILE_UNRESOLVED", () => {
  const { dir, store, sha } = storeWithProfile(NON_SERIAL_PROFILE);
  const psha = JSON.parse(fs.readFileSync(path.join(dir, "programmes", sha + ".json"), "utf8")).programme.dependency_profile_sha256;
  fs.writeFileSync(path.join(dir, "profiles", psha + ".json"), JSON.stringify(Object.assign({}, NON_SERIAL_PROFILE, { removal_permitted: false, protected_edges: [] })));
  assert.equal(PE.evaluateEdit(removal(sha, "B", "C"), store, null).refusal_code, "EDIT_PROFILE_UNRESOLVED");
});

test("in a declared serial profile, a non-consecutive removal is refused as EDIT_UNSUPPORTED until the connectivity check exists", () => {
  const { store, sha } = storeWithProfile(TEST_PROFILE);
  const out = PE.evaluateEdit(removal(sha, "B", "C"), store, null);
  assert.equal(out.status, "refused");
  assert.equal(out.refusal_code, "EDIT_UNSUPPORTED");
  assert.match(out.detail, /connectivity and reachability/);
});

test("removal is refused when the profile does not permit removal", () => {
  const { store, sha } = storeWithProfile(Object.assign({}, TEST_PROFILE, { removal_permitted: false }));
  assert.equal(PE.evaluateEdit(removal(sha, "B", "C"), store, null).refusal_code, "EDIT_UNSUPPORTED");
});

test("removal touching the unverified prospective identifiers is refused as EDIT_PROFILE_UNRESOLVED, even with a profile", () => {
  const { store, sha } = storeWithProfile(
    TEST_PROFILE,
    [{ edge_id: "E-SO", predecessor_id: "SET-OUT", successor_id: "PLACE-COMPACT", relation: "FS", lag_minutes: 0, lag_basis: "elapsed", lag_calendar_id: null, source_ref: "TEST" }],
    [
      { id: "SET-OUT", kind: "productive", duration_minutes: 20, resources: {}, source_ref: "TEST-SO" },
      { id: "PLACE-COMPACT", kind: "productive", duration_minutes: 20, resources: {}, source_ref: "TEST-PC" },
    ]
  );
  assert.equal(PE.evaluateEdit(removal(sha, "SET-OUT", "PLACE-COMPACT"), store, null).refusal_code, "EDIT_PROFILE_UNRESOLVED");
});

test("a request basis that differs from the programme-body basis is refused as EDIT_BASE_MISMATCH; an equal one is accepted", () => {
  const { store, sha } = freshStore();
  const edit = [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }];
  const diff = Object.assign({}, BASIS, { tick_minutes: 10 });
  const bad = PE.evaluateEdit(Object.assign(req(sha, edit), { basis: diff }), store, null);
  assert.equal(bad.status, "refused");
  assert.equal(bad.refusal_code, "EDIT_BASE_MISMATCH");
  const good = PE.evaluateEdit(Object.assign(req(sha, edit), { basis: BASIS }), store, null);
  assert.equal(good.status, "draft");
});

test("route: POST /v1/programme-edit refuses non-JSON and returns a draft for a valid request against an isolated store", withProgrammeEdit(async () => {
  const { dir, sha } = freshStore();
  const server = createBackend({ programmeStoreDir: dir });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  try {
    const plain = await fetch("http://127.0.0.1:" + port + "/v1/programme-edit", { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" });
    assert.equal(plain.status, 415);
    const ok = await fetch("http://127.0.0.1:" + port + "/v1/programme-edit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }])),
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.status, "draft");
    assert.equal(body.proposal_stored, true);
  } finally {
    await new Promise((r) => server.close(r));
  }
}));

// R05 §18.3 / §18.4 assessment records and supplement §4 checks 6 and 7 (recorded as unassessed, never passed).
test("each draft revision gets an unavailable assessment record; the baseline gets none", () => {
  const { store, sha } = freshStore();
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, null);
  assert.equal(out.status, "draft");
  const recs = store.readAssessments(out.programme_sha256);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].state, "unavailable");
  assert.equal(store.readAssessments(sha).length, 0);
});

test("an accepted edit marks the parent's current assessment stale and keeps the prior result as evidence", () => {
  const { store, sha } = freshStore();
  store.appendAssessment(sha, { state: "current", result_id: "R-PARENT", programme_sha256: sha });
  const engine = { recompute: () => ({ available: true, reason: null, result_id: "R-CHILD" }) };
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, engine);
  assert.equal(out.status, "accepted");
  const parent = store.readAssessments(sha);
  assert.deepEqual(parent.map((r) => r.state), ["current", "stale"]);
  assert.equal(parent[1].prior_result_id, "R-PARENT");
  const child = store.readAssessments(out.programme_sha256);
  assert.equal(child[0].state, "current");
  assert.equal(child[0].result_id, "R-CHILD");
});

test("timing edits record precedence and resource capacity as unassessed, never as passed", () => {
  const { store, sha } = freshStore();
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, null);
  assert.ok(out.unassessed_checks.includes("precedence_not_computed"));
  assert.ok(out.unassessed_checks.includes("resource_overlap_not_checked"));
});

// Independent review (Claude 3) findings F1, F2, F3.
test("F1: a non-integer value refuses the request as EDIT_INVALID_REQUEST and does not throw", () => {
  const { store, sha } = freshStore();
  // A stray non-integer field reaches canonical JSON (the crash path); it must not throw.
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45, note: 1.5 }]), store, null);
  assert.equal(out.status, "refused");
  assert.equal(out.refusal_code, "EDIT_INVALID_REQUEST");
  assert.equal(out.proposal_stored, false);
});

test("F1 route: a float in the request body gets a structured refusal and the server keeps answering", withProgrammeEdit(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-pe-route-"));
  const store = PE.makeStore(dir);
  fs.mkdirSync(path.join(dir, "programmes"), { recursive: true });
  fs.writeFileSync(path.join(dir, "programmes", PE.programmeDigest(PROGRAMME) + ".json"), JSON.stringify({ programme: PROGRAMME }));
  const srv = createBackend({ programmeStoreDir: dir });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  try {
    const body = JSON.stringify({ base_programme_sha256: PE.programmeDigest(PROGRAMME), save_as: "draft", edits: [{ op: "set_duration", activity_id: "A", duration_minutes: 40, note: 1.5 }] });
    const r = await fetch("http://127.0.0.1:" + port + "/v1/programme-edit", {
      method: "POST",
      headers: { Host: "127.0.0.1:" + port, "Content-Type": "application/json" },
      body: body,
    });
    const j = await r.json();
    assert.equal(j.refusal_code, "EDIT_INVALID_REQUEST");
    // The server still answers after the malformed request.
    const health = await fetch("http://127.0.0.1:" + port + "/v1/health", { headers: { Host: "127.0.0.1:" + port } });
    assert.equal(health.status, 200);
  } finally {
    srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}));

test("F2: an identical resubmission does not append a second assessment record", () => {
  const { store, sha } = freshStore();
  const edits = [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }];
  const first = PE.evaluateEdit(req(sha, edits, "draft"), store, null);
  const second = PE.evaluateEdit(req(sha, edits, "draft"), store, null);
  assert.equal(first.programme_sha256, second.programme_sha256);
  assert.equal(store.readAssessments(first.programme_sha256).length, 1);
});

test("F3: the same edits with a different save_as are refused as EDIT_PROPOSAL_CONFLICT, not returned as a draft", () => {
  const { store, sha } = freshStore();
  const edits = [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }];
  PE.evaluateEdit(req(sha, edits, "draft"), store, null);
  const conflict = PE.evaluateEdit(req(sha, edits, "proposed_revision"), store, null);
  assert.equal(conflict.status, "refused");
  assert.equal(conflict.refusal_code, "EDIT_PROPOSAL_CONFLICT");
  assert.equal(conflict.proposal_stored, false);
});

// Resource check (R05 §15.9 check 7; Claude 12 spec R01C_EDIT_VALIDATOR_SPEC_RESOURCE_AND_CALENDAR.md).
function withResources(resources) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmi-pe-res-"));
  const store = PE.makeStore(dir);
  const programme = JSON.parse(JSON.stringify(PROGRAMME));
  programme.resources = resources;
  const sha = PE.programmeDigest(programme);
  fs.mkdirSync(path.join(dir, "programmes"), { recursive: true });
  fs.writeFileSync(path.join(dir, "programmes", sha + ".json"), JSON.stringify({ programme: programme }));
  return { store, sha };
}

test("check 7: an undeclared resource on an activity is refused as EDIT_RESOURCE_VIOLATION", () => {
  const { store, sha } = withResources({});
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, null);
  assert.equal(out.refusal_code, "EDIT_RESOURCE_VIOLATION");
  assert.equal(out.proposal_stored, false);
});

test("check 7: demand above declared capacity is refused as EDIT_RESOURCE_VIOLATION", () => {
  const { store, sha } = withResources({ "CREW-01": { kind: "renewable", capacity: 0, unit: "worker", calendar: "project", evidence_ref: "RESOURCE-FX-01" } });
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, null);
  assert.equal(out.refusal_code, "EDIT_RESOURCE_VIOLATION");
});

test("check 7: a passing resource check is reported with overlap as unassessed, never as a full pass", () => {
  const { store, sha } = freshStore();
  const out = PE.evaluateEdit(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), store, null);
  assert.equal(out.status, "draft");
  assert.ok(out.unassessed_checks.includes("resource_overlap_not_checked"));
});

test("check 7: a non-integer demand is refused as EDIT_INVALID_REQUEST", () => {
  const { store, sha } = withResources({ "CREW-01": { kind: "renewable", capacity: 1, unit: "worker", calendar: "project", evidence_ref: "RESOURCE-FX-01" } });
  const dir = store.dir;
  const programme = JSON.parse(fs.readFileSync(path.join(dir, "programmes", sha + ".json"), "utf8")).programme;
  programme.activities[0].resources = { "CREW-01": "1" };
  const sha2 = PE.programmeDigest(programme);
  fs.writeFileSync(path.join(dir, "programmes", sha2 + ".json"), JSON.stringify({ programme: programme }));
  const out = PE.evaluateEdit(req(sha2, [{ op: "set_duration", activity_id: "B", duration_minutes: 45 }]), store, null);
  assert.equal(out.refusal_code, "EDIT_INVALID_REQUEST");
});

test("route: programme-edit is off by default and stores nothing", async () => {
  const saved = process.env.PMI_PROGRAMME_EDIT_ENABLED;
  delete process.env.PMI_PROGRAMME_EDIT_ENABLED;
  const { dir, sha } = freshStore();
  const before = fs.readdirSync(dir, { recursive: true }).sort();
  const server = createBackend({ programmeStoreDir: dir });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const r = await fetch("http://127.0.0.1:" + server.address().port + "/v1/programme-edit", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign(req(sha, [{ op: "set_duration", activity_id: "A", duration_minutes: 45 }]), { basis: BASIS })) });
    assert.equal(r.status, 403);
    assert.equal((await r.json()).refusal_code, "PROGRAMME_EDIT_DISABLED");
    // Only the audit line of the refused request is written.
    assert.deepEqual(fs.readdirSync(dir, { recursive: true }).filter((n) => !n.startsWith("audit")).sort(), before);
    assert.equal(fs.readFileSync(path.join(dir, "audit", "requests.jsonl"), "utf8").trim().split("\n").length, 1);
  } finally {
    await new Promise((r) => server.close(r));
    if (saved !== undefined) process.env.PMI_PROGRAMME_EDIT_ENABLED = saved;
  }
});
