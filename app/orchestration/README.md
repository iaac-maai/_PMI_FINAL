# PMI scheduling and Decision Intelligence orchestration, R01.1.1 (PROVISIONAL)

Written for: Chloe Hraibeh, Codex 1, Claude 4, Claude 11, Claude 12, Claude 5.

Thin orchestration around the unmodified existing engines. It contains no scheduling algorithm. **The request/response
interface is provisional** and pending compatibility confirmation from Claude 4, Claude 12 and the application team.

## Not included (by design)
Engine source is NOT in this archive. Onward transfer of engine source was not confirmed. Point `PMI_ENGINES_DIR` at an
`engines/` directory from the R01 handover. `pmi_orchestration/ENGINE_IDENTITIES.sha256` lists the 29 pmi_core files used and is enforced at run time. Also excluded: Information Intelligence R1 source, ii_orchestrator_bridge.py, DEMO-01 execution,
FX-SEQ-TC-01, deferred bridge tests, any rate table.

## Run
    python -m venv .venv ; pip install -r requirements.txt     (tested: CPython 3.12.14, OR-Tools 9.15.6755)
    set PMI_ENGINES_DIR=<path to R01 engines directory>
    python -I -B -m pytest -p no:cacheprovider -q tests
    python -I -B run_synthetic_demo.py OUTDIR

## Entry points (pmi_orchestration)
- `assess(request, *, registry, registry_origin, time_limit=10.0, engines_dir=None)`: baseline + revised CPM (`calculate`) and CP-SAT (`solve`), schedule impact,
  declared-cost integration, optional Information Intelligence classification, optional declared recovery strategies,
  draft programme output (`pmi_core.schedule_result` + Gantt rows). `registry` is a trusted `ControlledRegistry` supplied by the
  application (88 PENDING approvals, engine contract). The tests use a clearly named SYNTHETIC registry; production must inject its own.
- `select_strategy(response, selection)`: explicit selection only; no automatic choice, scoring or ranking.
- `is_stale(response, request)`: input-digest comparison.
- Input programme shape: see `tests/synthetic.py`. Missing durations, states, calendars, capacities or provenance return
  `INPUTS_UNRESOLVED` with paths; engines do not run for that side; nothing is defaulted.

## Status semantics (response.statuses, kept separate)
scheduling: COMPUTED / PARTIAL / UNAVAILABLE_INPUTS / INFEASIBLE / INVALID_OR_REFUSED; cost: COMPUTED_DIRECT_DECLARED_ONLY /
PARTIAL_UNAVAILABLE_COMPONENTS / UNAVAILABLE; recovery: NOT_EVALUATED / EVALUATED; selection: UNRESOLVED_SELECTION / SELECTED;
top-level REFUSED for identity/pin failures; STALE_OR_INCOMPATIBLE from `select_strategy`; qualification always PENDING; approval
always NOT_APPROVED. CP-SAT `proof` distinguishes PROVEN_OPTIMAL from FEASIBLE_NOT_PROVEN_OPTIMAL. A missing cost never affects scheduling status.

## Known limitations
- Only synthetic inputs were executed. No real or controlled-case (DEMO-01) result is claimed. G3-G5 outstanding. Every output is
  "Computed draft: not qualified, not approved"; `programme_id` is null.
- Cost: only declared per-activity `reference_cost_eur` is summed. `estimate_operation` is wired (`cost.operation_estimate`) but
  returns UNAVAILABLE without a declared quantity/unit/reference/crew/machines; no rate table exists, so it was never executed.
  Resource cost and carbon are always UNAVAILABLE.
- Recovery: no strategies are generated. Only caller-declared modifications (duration, capacity, activity resources, add/remove edge,
  each with input_state and evidence_ref) are applied to a copy of the revised programme and run through the existing engines.
  The supplied decision_fixture_reference is fixture-bound and was not used. No scores, weights or rankings exist.
- Information Intelligence (R01.1.1): consumes R1's native api_view. CONFIRMED = activity_associations.explicit[] (basis EXPLICIT_ELEMENT_ACTIVITY_RECORD) for a declared
  activity; POTENTIAL = potential_type_based[]; UNRESOLVED preserved from both locations. Correspondence only: nothing alters durations, resources, dependencies, cost or approvals;
  RIBA duration impact stays NOT ASSESSED. Project/revision binding is caller-asserted. R1 source is not included (external dependency, see IDENTITIES.md).
- CPM supports FS only; CP-SAT supports only features accepted by the existing engine. Engine strength/reservation/split features are not exposed.
- Original tests not run: the pre-recompute validator test depends on the excluded FX-SEQ-TC-01 fixture; test_bridge.py is deferred.
- `input_fingerprint_pin` compares the orchestration-local fingerprint, which is NOT Claude 12's canonical programme digest (passed through as unverified); Claude 12's builders were run separately (evidence/pin_builder_transcript.txt) and are structural checks only.
- Developer verification only; no independent verification.

See INTEGRATION_HANDOVER_CLAUDE11.md and CHANGES_R01_1.md. Tests need PMI_ENGINES_DIR set.

R01.1.1 additionally: tests need PMI_II_R1_DIR (+ requirements-r1-tests.txt) for the 4 real-R1 tests; they are reported SKIPPED when absent. See CHANGES_R01_1_1.md.
