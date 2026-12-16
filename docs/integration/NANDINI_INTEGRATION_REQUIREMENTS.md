# Integration requirements: Nandini Sunil Rathod (integrated application)

Status: **partly delivered.** See [release/INTEGRATION_STATUS.md](../../release/INTEGRATION_STATUS.md) for what is present. This file defines what must arrive, where it goes, and what evidence is needed before the README may call the application operable.

## Deliverables and target locations
| # | Item | Target | Evidence required on receipt |
|---|---|---|---|
| 1 | Final frontend and backend source | `app/` | Release name, version and archive SHA-256 of the package |
| 2 | Exact computational engines (the **29 pinned R01.1.1 engine files**, unmodified) | `pmi_core/` | 29 of 29 SHA-256 values match the pinned list, recorded **before and after** the tests |
| 3 | Dependency declarations and **lockfiles** | repository root / `app/` | Exact locked versions; no upgrade or re-resolution |
| 4 | Installation scripts | `scripts/` | Run from a clean clone; no secrets; no personal paths |
| 5 | Launch scripts | `scripts/` | Commands and ports documented and tested |
| 6 | Tests and test commands | `tests/` | Commands, counts and skips recorded; same release as the application |
| 7 | Cleared runtime fixtures / demonstration data | `examples/multistorey/` | Licence, hashes and written publication clearance; restricted data excluded |
| 8 | **Decision Intelligence** integration | within `app/` and `pmi_core/` | Which implementation is authoritative; independent acceptance status |
| 9 | Clean-clone execution evidence | `release/VALIDATION_SUMMARY.md` | Fresh clone, documented install, launch, full walkthrough, transcript |
| 10 | Independent verification | `release/VALIDATION_SUMMARY.md` | Verdict tied to the exact delivered identity; verifier is not the implementer |
| 11 | Release identity and manifest | `release/RELEASE_NOTES.md`, `release/SHA256SUMS.txt` | Manifest matches the delivered files exactly |
| 12 | Final screenshots | `docs/03_OPERABLE_PROTOTYPE/` | Taken from the verified build |
| 13 | Final known limitations | `release/KNOWN_LIMITATIONS.md` | Merged with existing limitations |
| 14 | Third-party notices | `release/THIRD_PARTY_NOTICES.md` | Version, upstream URL and licence for each redistributed component |

## Receiving rules
1. Keep the package unopened in a new folder outside the repository; record sender, date, release name and archive SHA-256.
2. Check every file against the delivered manifest; list missing, extra and mismatched files.
3. Establish which files may be transferred and published **before** reading contents; set aside anything unresolved.
4. Keep bytes unchanged (no line-ending conversion of engine files); list path conflicts and decide each one; do not overwrite silently.
5. Do not copy secrets, local settings, restricted datasets, model weights or internal records.
6. Check for absolute or personal paths and broken relative references.
7. Follow the delivered install instructions in a new environment and a clean clone; run all tests; complete the user walkthrough.

## What may be claimed afterwards
- "Operable" only after the clean-clone test passes.
- RC7 live IFC-to-Gantt computation may not be called accepted until its independent verdict is recorded. RC6 remains the accepted fallback within its eligible scope.
- Developer-tested, independently verified, demonstrated and historical claims stay separate.

Tracking: [release/INTEGRATION_STATUS.md](../../release/INTEGRATION_STATUS.md).
