# Identity records
| Artifact | Identity |
|---|---|
| R01 handover (received) | PMI_SCHEDULING_DECISION_INTELLIGENCE_HANDOVER_R01_20261213.zip, 187841 bytes, SHA-256 5398c202ef1826fbb3ce0aa022b7ee89d79475f3da8a2bf15324486110df66ec |
| R01 orchestration delivery | PMI_SCHEDULING_DECISION_ORCHESTRATION_R01_20261213.zip, 60294 bytes, SHA-256 9d2dd3d7e71b1e67205109a77f1d85c90695b12b2d4ab82ebfb66a1f03e3f5b2 |
| R01.1 (predecessor, integration reference) | PMI_SCHEDULING_DECISION_ORCHESTRATION_R01_1_20261213.zip, 71533 bytes, SHA-256 700ade3bed54ba6747f2a090700d7166b8c99811a50e529f10655cb5476f3eca |
| R01.1.1 (this archive) | its size and SHA-256 cannot be embedded in itself; they are in the delivery report and the sidecar `.sha256.txt` beside the ZIP |
| Engines (external dependency, NOT included) | 29 pmi_core files in `pmi_orchestration/ENGINE_IDENTITIES.sha256`, enforced at run time; set PMI_ENGINES_DIR |
| Information Intelligence R1 (external, NOT included) | package SHA-256 72d202fc099931f77cabe4b5f3271ae43fa93b4c6390797c65328b4106376630; source checkpoint 480b2d48ff0c9c6018cbe40f34d89547397362da; 19 file hashes in `tests/II_R1_IDENTITIES.sha256` (that list's SHA-256 0d4db3c9c0ce709e0fd396667ac2c6b295f5b8122ceb743c7cec29abe5a6b1e4); set PMI_II_R1_DIR for the 4 real-R1 tests |
| Runtime used | CPython 3.12.14, OR-Tools 9.15.6755, tzdata 2026.6, jsonschema 4.26.0, pytest 9.2.0, ifcopenshell 0.9.0.post1 (see evidence/R01_1_1/runtime_environment.txt) |
Neither engine source nor R1 source is redistributed: onward-transfer permission for this archive and its recipients is not established.
