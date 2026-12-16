<div align="center">

# PMI — Project Management Intelligence

**Turning architectural model revisions into traceable, human-governed project-management decisions.**

IAAC · Master in AI for Architecture and the Built Environment · MaAI01 Operable Futures · 2026–2027

</div>

> **PMI is an active collaborative repository.** Work is shared by fork and pull request to the IAAC repository, and the integrations listed under [Integration status](#21-integration-status) are still being contributed. See [CONTRIBUTING.md](CONTRIBUTING.md).

<p align="center">
  <img src="docs/images/pmi-research-positioning.webp" alt="PMI research positioning across four construction lifecycle stages, with Stage 02, Procurement and Off-Site Manufacturing, as the primary research focus" width="100%">
</p>

> **The integrated PMI application (final release candidate RC15 Global RC3) is included in [`app/`](app/) with its 29 pinned engines in [`pmi_core/`](pmi_core/), the scheduling orchestration (CPM, CP-SAT, recovery strategies), Information Intelligence R1, Construction Reference, Environmental and Decision Intelligence integration, synthetic demonstration models and the tests.** Install with `scripts/install` and launch with `scripts/start`. Trained research artifacts (Duration V1, SYN-03), licensed catalogue data (BCCA/BEDEC/ITeC), Cambridge results and MALAGA files are not published; their code interfaces and reproduction instructions are. See [PUBLIC_EDITION.md](docs/03_OPERABLE_PROTOTYPE/PUBLIC_EDITION.md), [approvals](release/PUBLICATION_APPROVALS_20261216.md) and [Integration status](#21-integration-status).

## 2. Research context and lifecycle position
PMI began in **Stage 02, Procurement and Off-Site Manufacturing**, with upstream design information and downstream site execution as connected contexts. It does not track suppliers or factory production. Operation and end-of-life are outside the current scope.

## 3. Problem
Architectural revisions travel through disconnected models, drawings, spreadsheets, schedules and messages. A changed element can alter quantities, information obligations, durations, procurement and completion, but these consequences are rarely assessed together. The difficulty is not detecting a change; it is tracing that change to the decisions needed to manage it.

## 4. Target users
Project managers, architects, BIM coordinators, construction planners, quantity surveyors and information managers. PMI supports professional judgement. It does not replace contractual authority, structural engineering, approved construction methods or commercial estimates.

## 5. What PMI does
- Compares two IFC model revisions at element level.
- Translates supported changes into concrete quantities.
- Links changes to potential information requirements (RIBA Stages 3 to 5).
- Computes time and **hypothetical** direct-cost consequences from declared assumptions.
- Compares recovery alternatives under explicit constraints.
- Lets a person choose, producing a **separate proposed programme** while baseline and revised programmes are preserved.

## 6. Computational workflow
<p align="center">
  <img src="docs/images/pmi-computational-workflow.webp" alt="Four panels: the fragmented workflow; the PMI computational workflow from baseline and revised IFC to a separate proposed programme; the evolution of the AI methodology; the human decision-making loop" width="100%">
</p>

The methodology moved from an AI-first ambition (predict duration and cost) to a **hybrid**: statistical learning investigated where evidence supports it, deterministic computation where physical quantities and explicit constraints govern, and human judgement for the final decision. Details: [methodology](docs/02_TECHNICAL_DOCUMENTATION/METHODOLOGY.md) and [pipeline evolution](docs/02_TECHNICAL_DOCUMENTATION/PIPELINE_EVOLUTION.md).

### Project film
A cleaned project-film export is **awaiting integration**. No video is stored in this repository. See [docs/media](docs/media/README.md) for the status and the scope note that will accompany it.

## Intelligence Observatory

<p align="center">
  <img src="docs/images/observatory/observatory-poster.webp" alt="Intelligence Observatory poster: a schematic row of PMI components colour-coded as learned, deterministic or human" width="900">
</p>

The Intelligence Observatory, developed by Ahmed Belahcen, translates PMI’s research into a seven-chapter visual environment. This public gallery uses the protected-content-free Submission Edition and distinguishes learned models, deterministic computation and human decisions without publishing protected numerical artifacts.

[Explore the Intelligence Observatory visual gallery](docs/observatory/GALLERY.md)

| Living Architecture | Where Is AI? |
|---|---|
| <img src="docs/images/observatory/01-living-architecture.webp" alt="Observatory Living Architecture chapter: the research question beside a procedural wireframe building" width="100%"> | <img src="docs/images/observatory/07-where-is-ai.webp" alt="Observatory Where Is AI chapter: learned, deterministic and human components of PMI shown schematically" width="100%"> |

## 7. The six intelligence areas
| Area | Role | Reported state |
|---|---|---|
| Model Intelligence | IFC revision comparison | Controlled prototype |
| Construction Intelligence | Concrete quantities and activities | Controlled prototype |
| Information Intelligence | RIBA-linked potential requirements | Developer-tested rules |
| Predictive Intelligence | Duration and graph research | Research; awaiting integration |
| Decision Intelligence | Recovery alternatives and human choice | Controlled prototype |
| Project Management | Programmes and decision record | Controlled prototype |

Environmental assessment is a separate research workstream, not an integrated seventh module. See [intelligence modules](docs/02_TECHNICAL_DOCUMENTATION/INTELLIGENCE_MODULES.md).

## 8. Where is AI in PMI?
| Category | What belongs here | What may and may not be claimed |
|---|---|---|
| **Learned intelligence** | **Duration V1 MLP**, only if its authorised package is later supplied | Frozen model; synthetic inputs only; unit and application limitations apply. **Not supplied here, so nothing is claimed as running.** |
| **Recorded historical research** | Cambridge GraphSAGE; Ridge regression; other historical experiments | Retrospective evidence, including negative findings. **No live-inference claim.** |
| **Not included unless independently verified** | SYN-03 results; unapproved model weights; generalised duration or cost prediction | **Excluded.** The supplied material contains none of these. |
| **Deterministic computation** | IFC parsing; geometry and quantity extraction; revision comparison; rule-based activities; CPM; declared-cost calculations; CP-SAT optimisation | Explicit, inspectable methods. **Not machine learning.** |
| **Human intelligence** | Validating assumptions; selecting constraints; interpreting outputs; evaluating recovery options; choosing the final action | PMI proposes; a person decides. |

No operational machine learning is established in the accepted application scope.

## 9. Architecture overview
![PMI system architecture](docs/images/architecture/PMI_System_Architecture_Branded.svg)

This is the intended architecture, not a claim that every connection executes live. Rhino, Revit and Speckle are interoperability research context. See [architecture](docs/02_TECHNICAL_DOCUMENTATION/ARCHITECTURE.md).

## 10. Current implementation status
| Item | Status |
|---|---|
| Documentation, specifications, integration contracts | In this repository |
| Integrated application, 29 engines, scheduling, tests | **Included** (RC15 Global RC3 public edition) |
| RC6 (imported computed programmes) | Reported independently accepted within eligible scope (team-reported; not re-verified here) |
| RC7 (live IFC-to-Gantt) | Not accepted; integration in progress |
| Operational machine learning | Not established |

## 11. Demonstration scenarios
A controlled, synthetic **Multistorey** example compares two revisions against a common V1 baseline: V1 to V2 (structural modifications) and V1 to V3 (an additional floor). See [Multistorey example](examples/multistorey/README.md) and the [demo guide](docs/03_OPERABLE_PROTOTYPE/DEMO_GUIDE.md).

## 12. Results (team-reported, controlled, not re-run here)
These are team-reported figures from the controlled Multistorey scenarios. They are demonstration results, not physical validation, and not approved construction programmes. Concrete only; reinforcement and formwork are excluded; costs are hypothetical.

| Metric | V1 to V2 | V1 to V3 |
|---|---|---|
| Concrete increase | 10.580 m³ (+5.2%) | 61.154 m³ (+30.1%) |
| Aggregate working-time increase | 90 min | 975 min |
| Hypothetical direct-cost increase | €1,849.96 | €11,515.58 |
| Completion, baseline to revised | 11 Mar 2027 to 11 Mar 2027 | 11 Mar 2027 to 16 Mar 2027 |
| Linked information findings | 330 | 390 |

Baseline: about 202.902 m³ concrete, 3,165 min aggregate working time, €37,646.45 hypothetical direct cost. Recovery cost is **not established**, so no option is called cost-optimal. Aggregate working time is not the same as elapsed completion. Source: [project overview](docs/PROJECT_OVERVIEW.md).

## 13. AI versus non-AI baseline
Historical duration research compared a small multilayer perceptron with Ridge regression and a mean baseline. Under the reported grouped evaluation, Ridge was ahead of the MLP on mean MAE and RMSE; this does not establish general superiority, and the data limitations prevent a defensible claim of generalisable live prediction. For these reasons the prototype uses explicit rules, CPM, CP-SAT and human decisions. No numerical tables are reproduced here; see [AI and non-AI methods](docs/02_TECHNICAL_DOCUMENTATION/AI_AND_NON_AI_METHODS.md).

## 14. Installation status
**Install:** `scripts\install.cmd` (Windows) or `scripts/install.sh` (creates `.venv` from `requirements.lock.txt` and `.venv-sched` from `requirements-scheduling.lock.txt`); **launch:** `scripts\start.cmd` or `scripts/start.sh`, then open http://127.0.0.1:9303/. Requires Node.js (no npm packages) and Python 3.12. Verify the engines with `scripts/verify_engines.sh` and the repository with `scripts/verify_manifest.sh`. Synthetic Multistorey IFC models are in `examples/multistorey/ifc/`. Details: [installation](docs/03_OPERABLE_PROTOTYPE/INSTALLATION.md), [public edition](docs/03_OPERABLE_PROTOTYPE/PUBLIC_EDITION.md).

## 15. Testing and verification status
- Public-edition tests (`scripts/test.sh`, exit code 0 on a clean clone): backend 387 tests, 370 pass, 0 fail, 17 skipped (the protected-artifact tests); frontend 24 of 24 scripts. Skipped tests need protected or restricted artifacts that are not published. Run by the release owner; independent verification of this exact build is pending.
- Historical reports (for example 37 repository tests for Information Intelligence, 38 for Graph R2) belong to different scopes and must not be summed. See the [validation summary](release/VALIDATION_SUMMARY.md).
- An independent review confirmed the eligible files are unchanged from the frozen release candidate; the public edition is a subset and carries its own manifest (`release/SHA256SUMS.txt`).
- Claim levels are kept apart: developer-tested, independently verified, demonstrated, historical.

## 16. Known limitations
Synthetic, concrete-only scenarios; hypothetical durations and costs; no engineering approval; no validation on a built project; no supplier or factory tracking; recovery cost not established. Full list: [KNOWN_LIMITATIONS](release/KNOWN_LIMITATIONS.md).

## 17. Repository structure
```text
README.md  AGENTS.md  CLAUDE.md  CONTRIBUTING.md  RIGHTS.md  CITATION.cff
.claude/     reviewed Claude Code framework: subagents and pmi-* skills
SPEC/        specifications, constitution, data contracts, acceptance criteria
app/         PMI application, public edition: backend, frontend, engine, orchestration (scheduling), inference interfaces, registry, tests
pmi_core/    the 29 pinned computational engines (byte-identical, hash-checked)
scripts/     install, start and test scripts
tests/       pointer to the tests that live beside the code in app/
requirements.lock.txt   exact Python dependency lock
examples/    synthetic Multistorey IFC models (V1-V3) and documentation
docs/        academic deliverables, images, media status, integration requirements
release/     release notes, validation, limitations, notices, integration status
```

## 18. Academic deliverables
| Deliverable | Location |
|---|---|
| Problem and data brief | [docs/01_PROBLEM_AND_DATA_BRIEF](docs/01_PROBLEM_AND_DATA_BRIEF/PROBLEM_AND_DATA_BRIEF.md) |
| Technical documentation | [docs/02_TECHNICAL_DOCUMENTATION](docs/02_TECHNICAL_DOCUMENTATION/README.md) |
| Operable prototype | [docs/03_OPERABLE_PROTOTYPE](docs/03_OPERABLE_PROTOTYPE/README.md) (application pending) |
| Lean Canvas | [docs/04_LEAN_CANVAS](docs/04_LEAN_CANVAS/README.md) |
| Final presentation | [docs/05_FINAL_PRESENTATION](docs/05_FINAL_PRESENTATION/README.md) |
| IAAC blog post (draft) | [docs/BLOG_POST](docs/BLOG_POST/BLOG_POST_DRAFT.md) |

## 19. Team and contributions
Project leads and authors: **Chloe Hraibeh**, **Ahmed Belahcen** and **Nandini Sunil Rathod**.

| Contributor | Area (proposed; each contributor to confirm) |
|---|---|
| Chloe Hraibeh | Problem framing, academic documentation, repository, presentation |
| Ahmed Belahcen | Predictive research, Intelligence Observatory, project film |
| Nandini Sunil Rathod | Integrated application, engines, runtime, Decision Intelligence integration |

## 20. Citation and rights
Cite using [CITATION.cff](CITATION.cff). This is an academic research project; copyright belongs to the contributors and **no reuse licence is granted yet**. Third-party data and models keep their original terms, and public visibility is not a grant of reuse. See [RIGHTS.md](RIGHTS.md) and [third-party notices](release/THIRD_PARTY_NOTICES.md).

## 21. Integration status
| Component | Owner | Current status | Required evidence |
|---|---|---|---|
| Repository and academic documentation | Chloe | In progress | Final audit |
| Integrated application | Nandini | Included as public edition (RC15 Global RC3) with engines, scheduling, Information Intelligence R1 and tests; protected research artifacts excluded | Independent verification of this build |
| Intelligence Observatory | Ahmed | Source included (`app/observatory_delivery/`) and six authorised visuals; research-results file not published | `data/research.js` clearance |
| Project film | Ahmed | Raw recording available | Clean 16:9 export |
| Public-release clearance | Team | Consolidated written approvals of Chloe, Ahmed and Nandini recorded 16 Dec ([record](release/PUBLICATION_APPROVALS_20261216.md)) | None further, apart from the exclusions listed there |

Details: [release/INTEGRATION_STATUS.md](release/INTEGRATION_STATUS.md).

## AI-assisted development framework

Contributors may use Claude Code with the reviewed framework in this repository. It supports how the code is written; it is not part of the application and the application does not depend on it.

- **Subagents** in [`.claude/agents/`](.claude/agents/): seven specialists (BIM and Speckle, construction planning, AI and decision science, data and backend, frontend, research, and an independent verifier), each limited to the files a contributor names.
- **Repeatable PMI skills** in [`.claude/skills/`](.claude/skills/): fourteen `pmi-*` methodology guides (evidence rules, provenance, planning and cost conventions, commit and pull-request procedure). Most are **documentation-only** until the code they describe is integrated here.
- **Spec-driven development guidance:** work starts from [`SPEC/`](SPEC/) and the rules in [AGENTS.md](AGENTS.md) and [CLAUDE.md](CLAUDE.md), and states acceptance criteria before building.
- **Independent-verification separation:** implementers do not accept their own work. The verifier agent reproduces evidence in a read-only role and does not approve engineering decisions.

The agents do not prove that the application works. Application functionality is shown only by tests and the clean-clone check. See [docs/claude/CLAUDE_FRAMEWORK_AUDIT.md](docs/claude/CLAUDE_FRAMEWORK_AUDIT.md) for what was ported and what was left out.
