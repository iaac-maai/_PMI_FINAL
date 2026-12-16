# Final submission audit

Build date: 16 December 2026. Repository: `PMI_FINAL_GITHUB_SUBMISSION`, prepared for sharing by fork and pull request to the IAAC repository `https://github.com/iaac-maai/_PMI_FINAL`.

## Verdict
Repository foundation is clean and passes hygiene checks. It now also carries the **public edition of the integrated application** (see the integration section at the end). Still outstanding: engines, scheduling package, Information Intelligence source, Observatory explorer, project film and public-release clearance for components not owned by Chloe or Nandini. Written public-release clearance from Chloe, Ahmed and Nandini is **not recorded in this repository**; publication is at the repository owner's direction. No reuse licence is granted (see `RIGHTS.md`).

## Release identity
The application is RC15 Global RC3 (16 December 2026); its internal manifest is `RC15_GLOBAL_RC3_20261216.sha256` (SHA-256 `eddd55afe775e57321cc6514647409f2568ba17b4977ed7854405bf9d56c0e0f`, held by the release owner). This repository's own file manifest is `release/SHA256SUMS.txt`. RC6, RC7 and RC8 statements in `release/` remain team-reported. No engine hash list is published (engines not included).

## Test results
Public-edition tests: backend 331 tests, 325 pass, 0 fail, 6 skipped; frontend 24 of 24 scripts. Clean-clone install, launch and test were run on a disposable clone (see `release/VALIDATION_SUMMARY.md`). Historical test counts quoted there are labelled historical.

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
| Restricted data, weights, archives, videos, presentations, IFC, CSV, JSON, DOCX | None present |
| Unverified-functionality claim check | README claims only what the clean-clone run showed (install, launch, tests); no deployed-ML claim |
| Allowlist comparison | Every staged file is in the file table below; no ignored file is hiding |

Edits made to copied documents: one personal local path replaced by a generic statement (`docs/05_FINAL_PRESENTATION/EVIDENCE_INDEX_10_SLIDES.md`); `AGENTS.md` received a reader note; release notes, validation summary and known limitations received short appended sections; broken archive links converted to plain text; `README.md` and `CONTRIBUTING.md` updated for the collaborative fork-and-pull-request workflow. Internal handover discovery notes are not part of this repository.

## Permissions status
| Item | Status |
|---|---|
| Public-release clearance (Chloe, Ahmed, Nandini) | **Pending, not on record** |
| Licence | None chosen; see `RIGHTS.md` |
| Third-party notices | Inventory pending final dependency locks |
| Model weights, Duration V1 package, SYN-03 | Not included; no clearance on record |
| Image conversion | Two supplied PNGs converted to WebP; third image (Observatory poster) not supplied |

## Unresolved blockers
1. Nandini's authoritative integrated application, 29 pinned engine hashes, tests and clean-clone evidence.
2. Ahmed's Observatory package, predictive status table, rights statement, cleaned video and poster.
3. Written publication clearance.
4. Confirmation of contribution attribution and of the third author's name order in `CITATION.cff`.
5. Official submission deadline (listed as awaiting Chloe's confirmation in the source readiness notes).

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
| File | Bytes |
|---|---|
| `.claude/agents/pmi-ai-decision-science-specialist.md` | 2234 |
| `.claude/agents/pmi-bim-speckle-specialist.md` | 1932 |
| `.claude/agents/pmi-construction-planning-specialist.md` | 2218 |
| `.claude/agents/pmi-data-backend-engineer.md` | 1771 |
| `.claude/agents/pmi-frontend-engineer.md` | 1535 |
| `.claude/agents/pmi-independent-verifier.md` | 3116 |
| `.claude/agents/pmi-research-specialist.md` | 2094 |
| `.claude/skills/pmi-ai-decision-science/SKILL.md` | 2751 |
| `.claude/skills/pmi-autonomous-workflow/SKILL.md` | 2314 |
| `.claude/skills/pmi-change-impact/SKILL.md` | 2038 |
| `.claude/skills/pmi-commit-procedure/SKILL.md` | 2247 |
| `.claude/skills/pmi-construction-planning/SKILL.md` | 2499 |
| `.claude/skills/pmi-cost-resources/SKILL.md` | 2489 |
| `.claude/skills/pmi-data-engineering/SKILL.md` | 2283 |
| `.claude/skills/pmi-frontend-visualization/SKILL.md` | 1943 |
| `.claude/skills/pmi-ifc-speckle/SKILL.md` | 2654 |
| `.claude/skills/pmi-production-readiness/SKILL.md` | 2382 |
| `.claude/skills/pmi-project-context/SKILL.md` | 3407 |
| `.claude/skills/pmi-provenance-check/SKILL.md` | 1971 |
| `.claude/skills/pmi-regression-runner/SKILL.md` | 1913 |
| `.claude/skills/pmi-research-methodology/SKILL.md` | 2804 |
| `.env.example` | 367 |
| `.gitattributes` | 86 |
| `.gitignore` | 1998 |
| `AGENTS.md` | 3105 |
| `CITATION.cff` | 927 |
| `CLAUDE.md` | 1637 |
| `CONTRIBUTING.md` | 2045 |
| `FINAL_SUBMISSION_AUDIT.md` | 9986 |
| `README.md` | 15051 |
| `RIGHTS.md` | 1912 |
| `SPEC/ACCEPTANCE CRITERIA/ACCEPTANCE_CRITERIA.md` | 9610 |
| `SPEC/CONSTITUTION/mission.md` | 3413 |
| `SPEC/CONSTITUTION/roadmap.md` | 4206 |
| `SPEC/CONSTITUTION/tech_stack.md` | 4499 |
| `SPEC/DATA_CONTRACTS/DATA_CONTRACTS.md` | 21266 |
| `SPEC/FEATURES/FEATURE_SPECIFICATIONS.md` | 1257 |
| `app/README.md` | 378 |
| `docs/01_PROBLEM_AND_DATA_BRIEF/PROBLEM_AND_DATA_BRIEF.md` | 7256 |
| `docs/02_TECHNICAL_DOCUMENTATION/AI_AND_NON_AI_METHODS.md` | 1171 |
| `docs/02_TECHNICAL_DOCUMENTATION/ARCHITECTURE.md` | 1536 |
| `docs/02_TECHNICAL_DOCUMENTATION/BIM_INTEROPERABILITY.md` | 1430 |
| `docs/02_TECHNICAL_DOCUMENTATION/DATA_PROVENANCE.md` | 1268 |
| `docs/02_TECHNICAL_DOCUMENTATION/ETHICS_AND_RESPONSIBILITY.md` | 917 |
| `docs/02_TECHNICAL_DOCUMENTATION/HARNESS_ENGINEERING.md` | 1442 |
| `docs/02_TECHNICAL_DOCUMENTATION/INDEPENDENT_VERIFICATION.md` | 1168 |
| `docs/02_TECHNICAL_DOCUMENTATION/INTELLIGENCE_MODULES.md` | 1549 |
| `docs/02_TECHNICAL_DOCUMENTATION/METHODOLOGY.md` | 1348 |
| `docs/02_TECHNICAL_DOCUMENTATION/PIPELINE_EVOLUTION.md` | 1229 |
| `docs/02_TECHNICAL_DOCUMENTATION/PREDICTIVE_AND_ENVIRONMENTAL_RESEARCH.md` | 1447 |
| `docs/02_TECHNICAL_DOCUMENTATION/README.md` | 2294 |
| `docs/02_TECHNICAL_DOCUMENTATION/SCHEDULING_AND_COST.md` | 1021 |
| `docs/02_TECHNICAL_DOCUMENTATION/SCIENTIFIC_LIMITATIONS.md` | 825 |
| `docs/02_TECHNICAL_DOCUMENTATION/SDD_AND_GAP_REPORT.md` | 2600 |
| `docs/03_OPERABLE_PROTOTYPE/DEMO_GUIDE.md` | 1152 |
| `docs/03_OPERABLE_PROTOTYPE/INSTALLATION.md` | 1068 |
| `docs/03_OPERABLE_PROTOTYPE/KNOWN_LIMITATIONS.md` | 547 |
| `docs/03_OPERABLE_PROTOTYPE/README.md` | 659 |
| `docs/03_OPERABLE_PROTOTYPE/RUNTIME_REQUIREMENTS.md` | 719 |
| `docs/03_OPERABLE_PROTOTYPE/USER_GUIDE.md` | 931 |
| `docs/04_LEAN_CANVAS/MA AI Canvas-PMI.pdf` | 367971 |
| `docs/04_LEAN_CANVAS/README.md` | 402 |
| `docs/05_FINAL_PRESENTATION/EVIDENCE_INDEX_10_SLIDES.md` | 2991 |
| `docs/05_FINAL_PRESENTATION/EVIDENCE_REGISTER.md` | 2333 |
| `docs/05_FINAL_PRESENTATION/README.md` | 1539 |
| `docs/BLOG_POST/BLOG_POST_DRAFT.md` | 2675 |
| `docs/PROJECT_OVERVIEW.md` | 20303 |
| `docs/README.md` | 1582 |
| `docs/claude/CLAUDE_FRAMEWORK_AUDIT.md` | 14306 |
| `docs/images/observatory/01-living-architecture.webp` | 102232 |
| `docs/images/observatory/04-living-graph.webp` | 82854 |
| `docs/images/observatory/06-computational-city.webp` | 115284 |
| `docs/images/observatory/07-where-is-ai.webp` | 118190 |
| `docs/images/observatory/observatory-poster.webp` | 115202 |
| `docs/images/observatory/submission-edition-contact-sheet.webp` | 146738 |
| `docs/images/pmi-computational-workflow.webp` | 214156 |
| `docs/images/pmi-research-positioning.webp` | 183060 |
| `docs/integration/AHMED_INTEGRATION_REQUIREMENTS.md` | 2587 |
| `docs/integration/NANDINI_INTEGRATION_REQUIREMENTS.md` | 3429 |
| `docs/media/README.md` | 1053 |
| `docs/observatory/GALLERY.md` | 4277 |
| `examples/multistorey/README.md` | 1591 |
| `pmi_core/README.md` | 324 |
| `release/INTEGRATION_STATUS.md` | 1551 |
| `release/KNOWN_LIMITATIONS.md` | 1130 |
| `release/RELEASE_NOTES.md` | 970 |
| `release/SHA256SUMS.txt` | 8717 |
| `release/THIRD_PARTY_NOTICES.md` | 1183 |
| `release/VALIDATION_SUMMARY.md` | 1447 |
| `scripts/README.md` | 312 |
| `tests/README.md` | 297 |

## Architecture diagram update — 16 December 2026

- Added docs/images/architecture/PMI_System_Architecture_Branded.svg.
- Replaced the README Mermaid architecture chart with the reviewed PMI-branded SVG.
- Preserved the architecture scope disclaimer.
- Historical ML and graph work remain labelled as research evidence only.
- No application code, datasets, model weights, predictions or restricted numerical results were added.
## Application integration — 16 December 2026
- Added `app/` (public edition of RC15 Global RC3), `scripts/`, `requirements.lock.txt`, `docs/03_OPERABLE_PROTOTYPE/PUBLIC_EDITION.md`; updated README, release documents, installation guide and third-party notices.
- Excluded: protected fitted parameters, restricted third-party data (BCCA, BEDEC/ITeC, Cambridge numerics), IFC files, MALAGA files, team portraits, credentials, development backups and internal coordination records.
- Withheld pending rights holders: the 29 pinned engines, scheduling package, Information Intelligence R1 source, operations contract samples.
- Existing content preserved unchanged: Observatory visuals, architecture diagram, SPEC, academic documentation, RIGHTS.md, history.
