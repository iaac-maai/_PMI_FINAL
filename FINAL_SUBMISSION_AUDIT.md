# Final submission audit

Build date: 16 December 2026. Repository: `PMI_FINAL_GITHUB_SUBMISSION`, prepared for sharing by fork and pull request to the IAAC repository `https://github.com/iaac-maai/_PMI_FINAL`.

## Verdict
The repository carries the complete functional PMI application (RC15 Global RC3 public edition) under the consolidated publication approvals of 16 December 2026. Protected research artifacts, licensed data and local-only material are excluded and documented. Not claimed: independent verification, macOS/Linux run, a reuse licence.

## Release identity
The application is RC15 Global RC3 (16 December 2026); its internal manifest is `RC15_GLOBAL_RC3_20261216.sha256` (SHA-256 `eddd55afe775e57321cc6514647409f2568ba17b4977ed7854405bf9d56c0e0f`, held by the release owner). This repository's own file manifest is `release/SHA256SUMS.txt`. RC6, RC7 and RC8 statements in `release/` remain team-reported. No engine hash list is published (engines not included).

## Test results
Public-edition tests: backend 387 tests, 370 pass, 0 fail, 17 skipped (the protected-artifact tests); frontend 24 of 24 scripts. One final clean-clone run (install, launch, workflow, tests, exclusions) was performed on the committed tree.

## Hygiene checks run
| Check | Result |
|---|---|
| Secret scan (key, token and credential patterns) | No matches |
| Personal absolute-path scan (Windows, macOS, Linux user directories, cloud-sync folders) | No matches after one removal (see below) |
| Files over 10 MB | None |
| Files over 25 MB | None |
| README links | 25 links, 23 relative, all targets exist: True |
| README images | 2 images, all exist: True |
| Markdown link check, all `.md` files | 0 broken (7 links to source-archive paths converted to plain text) |
| Restricted data, weights, archives, videos, presentations | None present. Included data files are project-owned synthetic IFC models, generated demo datasets, assumptions and contract samples |
| Unverified-functionality claim check | README claims only what the clean-clone run showed (install, launch, tests); no deployed-ML claim |
| Allowlist comparison | Every committed file is in `release/SHA256SUMS.txt`; no ignored file is hiding |

Edits made to copied documents: one personal local path replaced by a generic statement (`docs/05_FINAL_PRESENTATION/EVIDENCE_INDEX_10_SLIDES.md`); `AGENTS.md` received a reader note; release notes, validation summary and known limitations received short appended sections; broken archive links converted to plain text; `README.md` and `CONTRIBUTING.md` updated for the collaborative fork-and-pull-request workflow. Internal handover discovery notes are not part of this repository.

## Permissions status
| Item | Status |
|---|---|
| Public-release clearance (Chloe, Ahmed, Nandini) | Consolidated approvals recorded, see `release/PUBLICATION_APPROVALS_20261216.md` |
| Licence | None chosen; see `RIGHTS.md` |
| Third-party notices | Inventory pending final dependency locks |
| Model weights, Duration V1 package, SYN-03 fitted models | Not included (excluded by the approvals) |
| Image conversion | Two supplied PNGs converted to WebP; third image (Observatory poster) not supplied |

## Unresolved blockers
1. Authorship of some pinned engine files, `pmi_core/schemas/bim.py` and some Information Intelligence R1 files is not itemised; published under the consolidated approvals, to be removed on notice if any is third-party.
2. Independent verification of this build.
3. Confirmation of the third author's name order in `CITATION.cff` and the official submission deadline.

## Copied
Curated documentation from the source repository: specifications, problem and data brief, technical documentation, prototype documentation, Lean Canvas (PDF kept as found), final-presentation evidence documents, blog draft, project overview, Multistorey example README, release documents, AGENTS.md and CONTRIBUTING.md, plus the two README images (AGENTS.md was later rewritten for the collaborative repository).

## Excluded
Private hooks and settings, proposed-agent folders, internal provenance and exposure records, contributor messages and handovers, earlier presentation drafts, presentation and study-pack documents, old decks and videos including the raw 154 MB screen recording, screenshot archives, duplicate diagram exports and branding sources, all datasets and raw data, model weights, output dumps, the full research archive, the operational status report, the course syllabus PDF, archives, backups, caches and logs.

## Claude development framework (added on branch `chloe/claude-framework`)
Curated from the original PMI archive's `.CLAUDE` folder; full classification in [docs/claude/CLAUDE_FRAMEWORK_AUDIT.md](docs/claude/CLAUDE_FRAMEWORK_AUDIT.md).

| Item | Result |
|---|---|
| Agents ported | 7, in `.claude/agents/`, revised for the collaborative workflow |
| Skills ported | 14 `pmi-*` skills in `.claude/skills/`, all marked documentation-only except where the text states a rule that needs no code |
| Scripts copied | **None.** None was tested. The original scripts depend on the old archive's manifest, guard and 83-test baseline |
| Excluded | local settings, proposed permissions, old hooks, verifier allowlists, integrity manifests, Playwright skills, credentials, personal paths |
| New root files | `CLAUDE.md`; `AGENTS.md` rewritten for the collaborative repository; `.gitignore` now tracks only reviewed framework files |
| Checks | secret scan: no matches; personal-path scan: no matches; no reference to the old private branch or to a missing manifest outside the audit table; Markdown link check: 0 broken; every skill directory has a `SKILL.md` |
| Tests | The framework is documentation and agent definitions; the application tests are listed in `tests/README.md` |

## Intelligence Observatory visuals (added on branch `chloe/observatory-visuals`)
Authorized by Ahmed Belahcen on 16 December 2026 for six named visual assets only (record kept internally). Source package SHA-256 and manifest entries were verified locally; only the six images were extracted.

| Item | Result |
|---|---|
| Added | six WebP images in `docs/images/observatory/`, `docs/observatory/GALLERY.md`, a README section, rights and notices entries |
| Not copied | source code, build files, models, data, video, test logs, rights matrix, manifest or any other package file |
| Visual boundary check | all six inspected: no fitted parameters, predictions, dataset rows, Cambridge numerical results, protected Jury Edition content, personal paths, third-party imagery or private notices |
| Conversion | WebP quality 88, max width 1600, aspect ratio kept, no crop; each file 83–147 KB |
| Checks | secret and personal-path scan: no matches; Markdown link check: 0 broken; every image has alt text |
| Tests | none run. The Observatory's own verification (reported by its author) was not reproduced here |


## Included files
The authoritative file list with SHA-256 is `release/SHA256SUMS.txt` (verify with `scripts/verify_manifest.sh`); every committed file appears there. Not committed: ignored files (see `.gitignore`).

## Architecture diagram update — 16 December 2026

- Added docs/images/architecture/PMI_System_Architecture_Branded.svg.
- Replaced the README Mermaid architecture chart with the reviewed PMI-branded SVG.
- Preserved the architecture scope disclaimer.
- Historical ML and graph work remain labelled as research evidence only.
- No application code, datasets, model weights, predictions or restricted numerical results were added.
## Application integration — 16 December 2026
- Added `app/`, `pmi_core/` (29 pinned engines), `app/orchestration/` (scheduling), `app/backend/vendor/ii_r1/`, `app/generation_inputs/`, `app/inference/` (interfaces only), `app/predictive_v2|v3/`, `app/observatory_delivery/`, synthetic Multistorey IFC models, `scripts/`, both requirements locks, PUBLIC_EDITION and PUBLICATION_APPROVALS documents; updated README, release documents, installation guide and notices.
- Excluded: protected fitted parameters and evaluation records (Duration V1, SYN-03), Cambridge numerics and the Observatory research-results file, licensed BCCA/BEDEC/ITeC data, MALAGA files, uncleared IFC files, team portraits, credentials, internal authorization and incident records, development backups.
- Existing content preserved unchanged: Observatory visuals, architecture diagram, SPEC, academic documentation, RIGHTS.md, history.
