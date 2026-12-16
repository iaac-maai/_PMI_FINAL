# R01.1.1: minimal corrective successor to R01.1

**Defect (reproduced with the real R1):** R01.1 `ii_mapping.classify` expected a flat Information Intelligence output with top-level
`unresolved_mappings`/`source_revision`/`assessment_identity` and an assumed `association_state`/`mapping_state` marker. R1's native
`orchestrator.api_view` has none of these, so R01.1 REFUSED the real output (evidence/R01_1_1/repro_transcript.txt).

**Corrected files (exact):**
- `pmi_orchestration/ii_mapping.py`: rewritten for the native api_view (explicit[] / potential_type_based[] / unresolved at both locations, `result.*`
  fields, requirement/approval status preserved, RIBA duration impact NOT ASSESSED, empty affected_activities = UNRESOLVED, IDs kept separate);
  `check_context()` adds project/revision binding (BOUND / UNBOUND / INCOMPATIBLE).
- `pmi_orchestration/workflow.py`: only the `information_intelligence` call passes the binding and request context, and records `identity.information_intelligence`.
- Supporting: `run_synthetic_demo.py` (dropped the invalid II fixture), tests (`tests/test_orchestration.py` one test corrected; `tests/synthetic.py` mock + binding helpers),
  new `tests/test_ii_integration.py`, `tests/r1_support.py`, `tests/synthetic_ifc.py`, `tests/II_R1_IDENTITIES.sha256`, `evidence_tools/*`, `requirements-r1-tests.txt`, docs.
- Diff: `evidence/R01_1_1/R01_1_to_R01_1_1.diff`. All other R01.1 files are byte-identical.

**API change vs R01.1:** `information_intelligence` takes the native api_view (not the bridge `{status,view}` envelope); new optional request key
`information_intelligence_binding` (needed for `schedule_context_usable`). Response gains `information_intelligence.context_binding` etc.

**Excluded on purpose:** subprocess/CLI interface, extra registry gates and admission fields, recovery-generation status, R1 loader module, any refactoring.

**Predecessor test:** R01.1 `test_ii_mapping_distinctions_and_no_schedule_effect` asserted the wrong contract; original preserved in `evidence/predecessor/`
with `CORRECTION_NOTES.md`. The other 24 R01.1 tests pass unchanged against R01.1.1 (evidence/R01_1_1/original_r01_1_tests_vs_candidate.txt).

**Verification is developer verification only; no independent qualification. Everything remains "Computed draft: not qualified, not approved"; G3-G5 outstanding.**
