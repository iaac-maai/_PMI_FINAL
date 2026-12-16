# Integration handover for Claude 11 — orchestration R01.1.1 (PROVISIONAL interface)

**R01.1.1 vs R01.1 (the only API change):** `information_intelligence` now takes R1's NATIVE `orchestrator.api_view(...)` dict (R01.1 wrongly expected a flat
assessment-output dict and refused the real thing). Add the optional-but-needed `information_intelligence_binding` = {project_id, baseline_revision_id, revised_revision_id,
baseline_file_sha256, revised_file_sha256[, revision_fingerprint]} asserted by the backend from its stored revisions. Result `information_intelligence.status`:
CLASSIFIED (check `context_binding.status`: BOUND | UNBOUND -> `schedule_context_usable=false`), INCOMPATIBLE_CONTEXT (no correspondence used), UNAVAILABLE (R1 status not OK),
REFUSED (not an api_view). The binding is caller-asserted (a consistency check, not admission). The R1 `{status:"ok",view}` bridge envelope is NOT accepted: pass `view`'s api_view only.
II output never changes scheduling, cost, fingerprints or statuses. Everything else in this document is unchanged from R01.1.


Written for: Claude 11 (application backend integration). Developer-verified on synthetic inputs only; recipient execution NOT claimed.

**Entry point (Python):** `from pmi_orchestration import assess, select_strategy, is_stale`
`assess(request: dict, *, registry, registry_origin, time_limit=10.0, engines_dir=None) -> dict` (JSON-serialisable; never raises for
bad inputs, refusals are returned). `select_strategy(response, selection) -> dict`. `is_stale(response, request) -> bool`.
Also `pmi_orchestration.recovery.select_strategy`. Python-only (no HTTP); the Node app must call it via a subprocess/worker of its own.

**Environment:** `PMI_ENGINES_DIR` = directory containing `pmi_core/` from the R01 handover `engines/` (or pass `engines_dir`).
No default fallback: missing dir -> `ENGINE_DIRECTORY_MISSING`; any of the 29 pmi_core files differing from
`pmi_orchestration/ENGINE_IDENTITIES.sha256` -> `ENGINE_IDENTITY_MISMATCH` (lists files). Nothing is imported before the check passes.
Engine source is NOT in this archive. Dependencies (`requirements.txt`): ortools==9.15.6755, tzdata==2026.6, jsonschema, pytest.
Tested CPython 3.12.14. No other environment variables.

**Registry:** `registry` must be a trusted `pmi_core.optimization.ControlledRegistry` built by the application (88 PENDING approvals,
engine contract); never from request JSON. `registry_origin="production"` (caller attestation, not verifiable here) or
`"synthetic_test"` (accepted only if every input_state is `hypothetical_fixture`). None/undeclared -> refused. Tests build a SYNTHETIC registry; never ship that.

**Minimal invocation** (`registry` = your application's authorized ControlledRegistry object):

    set PMI_ENGINES_DIR=<R01 engines dir>
    from pmi_orchestration import assess
    resp = assess(json.load(open("examples/synthetic_request.json")), registry=app_registry, registry_origin="production")
    print(resp["status"], resp["statuses"])

Local demo with the synthetic test registry only: `python -I -B run_synthetic_demo.py OUTDIR`.

**Request:** see `examples/synthetic_request.json` (SYNTHETIC). Keys: `project_id`, `assessment_id`, `input_provenance`, `baseline`, `revised`
(programme: project_id, revision_id, role baseline|revised, basis{timezone,origin,horizon,tick_minutes}, calendar, resources, activities
[id,kind,duration_minutes (minutes),resources,source_ref,input_state,reference_cost_eur?], edges [FS only], deadlines), optional
`information_intelligence` (native R1 api_view) + `information_intelligence_binding`, `recovery_strategies` (declared modifications only), `input_fingerprint_pin`,
`canonical_programme_pin`, `controlled_case_id` (always refused). Old `programme_pin` is rejected as ambiguous.

**Response:** `status` (COMPUTED_DRAFT | PARTIAL_OR_UNRESOLVED | REFUSED), `statuses` {scheduling, cost, recovery, selection,
programme_validation, qualification=PENDING, approval=NOT_APPROVED} (kept separate; missing cost never changes `scheduling`),
`identity` {input_fingerprint, canonical_programme_identity, execution_authorization, qualification, approval}, `input_fingerprints`,
`baseline`/`revised` {status, unresolved_inputs, cpm{...engine result}, cpsat{status, proof, result}, cost}, `schedule_impact`, `cost_impact`,
`information_intelligence` {status, context_binding, confirmed (activity_associations.explicit[]), potential (potential_type_based[]), unresolved (+ unresolved_element_mappings, unresolved_requirement_mappings), requirements, riba_impacts, identities}, `recovery` {alternatives[], selection, proposed_updated_programme=null until
select_strategy}, `programme_output.{baseline,revised_draft}` {gantt_rows[], unified_schedule (pmi-schedule/1), canonical_programme_identity},
`registry_origin`, `errors`.

**Refusals / errors (all return JSON):** `status=REFUSED`, `refusal{code,reasons,...}`, `errors[]`. Codes: ENGINE_DIRECTORY_MISSING,
ENGINE_IDENTITY_MISMATCH, ENGINE_DIRECTORY_CONFLICT, CONTROLLED_CASE_EXECUTION_NOT_AUTHORIZED, MISSING_PRODUCTION_REGISTRY,
REGISTRY_ORIGIN_UNDECLARED, SYNTHETIC_REGISTRY_NOT_PERMITTED, IDENTITY_OR_PIN_REFUSED. Per-side: `INPUTS_UNRESOLVED` (paths listed, engines not run),
`ENGINE_NOT_SUCCESSFUL` (engine code/diagnostic preserved: INFEASIBLE, CYCLE, ...). Selection: UNRESOLVED_SELECTION, REFUSED, STALE_OR_INCOMPATIBLE, SELECTED.
Stale handling: persist `input_fingerprints`; recompute with `is_stale`; pass `expected_input_fingerprints|expected_revisions|expected_project_id|expected_strategy_fingerprint` to select_strategy.

**Outputs:** machine-readable in the response; examples in `evidence/synthetic_outputs/` (baseline/revised programme with `gantt_rows`, impact, cost, recovery, selected programme).

**Contract assumptions to confirm (not agreed PMI contract):** whole request/response shape; durations in minutes; FS-only edges; ISO-8601
timestamps with offset; fingerprint = orchestration-local SHA-256 of canonical JSON (NOT Claude 12's canonical digest, which is only passed through as
unverified); the II binding fields are this module's proposal (R1 has no scheduling-side binding concept); persistence/invalidation is the app's job.
