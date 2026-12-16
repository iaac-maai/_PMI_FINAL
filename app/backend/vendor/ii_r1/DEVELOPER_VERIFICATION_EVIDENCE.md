# Developer verification evidence (R1) - developer verification only
Source identity: 480b2d48ff0c9c6018cbe40f34d89547397362da. Runtime: Windows 11, Python 3.12.4, jsonschema 4.26.0, ifcopenshell 0.9.0.post1, Streamlit 1.66.1 (reference only).
Command: `python -B -m unittest tests.information_intelligence.test_orchestrator tests.information_intelligence.test_information_intelligence`
Test counts (accurate history): original Information Intelligence + ML admission suite 37 passed (pytest; the ML admission file is not in this package). Earlier reported "49" = 37 + 12 first-version orchestrator tests (superseded). Successor orchestrator suite: 24 tests. Repository total: 61 passed (pytest, system Python).
Clean-extraction result (this package, extracted from the ZIP into a new empty directory, run with the repository .venv Python): see section below.
Other developer evidence: Streamlit AppTest on app.py with Streamlit 1.66.1 (no shim): 0 exceptions, section 1b rendered; an earlier AppTest on Streamlit 1.32 required a harness-only compatibility shim (the installed 1.32 cannot run the existing app.py `width="stretch"` calls). A real pipeline run on a scratch copy (restore and V2->V3 pairs) produced new project/revision assessments and STALE after an IFC swap (pre-hardening version).
Not done: independent computational verification (Claude 5), real-browser verification (Claude 7), integrated product acceptance. AppTest is not product acceptance.

## Clean-extraction verification (13 Dec 2026)
Pre-evidence build of this package (35 files; ZIP SHA-256 e8346c4f184fe80cf01a1509306bf68e0aa409870261f38a964d83044ae90efd) extracted into a new empty directory; the source files are byte-identical to this package (only README/evidence/manifest were added afterwards).
- `python -B -m unittest tests.information_intelligence.test_orchestrator tests.information_intelligence.test_information_intelligence` -> **Ran 51 tests, OK (skipped=4)**. Skips: 2 original optional tests, 1 real-repo-data test (needs `data/changes.json`), 1 presentation-layer test (Streamlit panel not packaged).
- `python -B -m pmi_information_intelligence.cli examples/information_intelligence/example_input.json` -> produced an assessment (exit 0).
- Backend import with `streamlit` blocked: succeeds.
The final R1 ZIP was re-extracted and re-tested after this section was added; its result is reported in the handover message and in the ZIP's SHA-256 listing, not inside this file.
