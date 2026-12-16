# Integration status

Repository restructuring is complete. Final application integration and clean-clone verification are in progress.

Last updated: 16 December 2026.

| Component | Owner | Current status | Required evidence |
|---|---|---|---|
| Repository and academic documentation | Chloe | In progress | Final audit |
| Integrated application | Nandini | Public edition staged on branch `nandini/pmi-final-app-rc3` (not pushed) | Contributor publication clearance; independent verification of this copy |
| Intelligence Observatory | Ahmed | Awaiting authoritative package | Build, identity and rights |
| Project film | Ahmed | Raw recording available | Clean 16:9 export |
| Public-release clearance | Team | Chloe: project-level written approval (16 Dec); Nandini: approval for her own contributions (16 Dec); Ahmed: six Observatory visuals only. Engines, scheduling package and Information Intelligence R1 source await Ahmed and other rights holders | Written confirmation per component |

## Notes
- `app/`, `pmi_core/`, `scripts/` and both requirements locks now hold the public edition (application, 29 pinned engines, scheduling orchestration, Information Intelligence R1, synthetic demo models, tests) with documented install, launch and test commands.
- Tests: backend 387 tests, 370 pass, 0 fail, 17 skipped (the protected-artifact tests); frontend 24 of 24 scripts; clean-clone result in `VALIDATION_SUMMARY.md`.
- The research-positioning and computational-workflow images were supplied as PNG and converted to WebP without alteration of content. The Observatory poster image (`pmi-ai-observatory-poster.webp`) has not been supplied.
- The operational status report (14 December 2026) is an internal document and is not included.
- Consolidated publication approvals of Chloe, Ahmed and Nandini are recorded ([PUBLICATION_APPROVALS_20261216.md](PUBLICATION_APPROVALS_20261216.md)). Public visibility is not a licence: no reuse right is granted, see [RIGHTS.md](../RIGHTS.md).

Requirements: [Nandini](../docs/integration/NANDINI_INTEGRATION_REQUIREMENTS.md), [Ahmed](../docs/integration/AHMED_INTEGRATION_REQUIREMENTS.md).


## Update, 16 December 2026 (application staged)
`app/`, `scripts/`, `tests/` (pointer), `requirements.lock.txt` and `pmi_core/` (engines withheld) are populated from the frozen RC15 Global RC3 release. Install, launch and tests documented in [INSTALLATION.md](../docs/03_OPERABLE_PROTOTYPE/INSTALLATION.md). Public-release clearance from Chloe, Ahmed and Nandini remains pending.
