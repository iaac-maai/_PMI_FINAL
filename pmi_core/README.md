# pmi_core/ - the 29 pinned computational engines

The engine files, byte-identical to the pinned release R01.1.1 (listed with SHA-256 in `app/orchestration/pmi_orchestration/ENGINE_IDENTITIES.sha256`, list identity `f06785e7c81def9716ad3848a7eccf364d77757c9de8494101c8c114c56e7263`). The application refuses to compute if any file differs. Do not edit them; `.gitattributes` disables line-ending conversion for this folder.

Verify: `scripts/verify_engines.sh` (expects "29 engine files OK"). The scheduling run uses this folder as `PMI_ENGINES_DIR` (set by `scripts/start.*`).

Rights: published under the consolidated approvals of the PMI contributors of 16 December 2026 (see [release/PUBLICATION_APPROVALS_20261216.md](../release/PUBLICATION_APPROVALS_20261216.md)). Authorship of each engine file is not itemised in this repository; third-party rights, if any, remain with their owners ([RIGHTS.md](../RIGHTS.md)).
