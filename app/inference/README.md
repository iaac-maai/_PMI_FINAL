# app/inference/ - research-model interfaces (artifacts not published)

`syn03/` holds the SYN-03 component interface (`component.js`, `inference.js`, `schema.json`). The fitted models, development fixtures and evidence records are protected and are **not** published. Duration V1 has no files here: its weights, preprocessing and baselines are protected; the adapter is `app/backend/src/research_duration.js`.

To reproduce locally with a package you are entitled to use: place the owner's package (including its `PACKAGE_SHA256SUMS.txt`) in a folder and set `PMI_SYN03_DIR` (or `PMI_DURATION_V1_DIR`) and, for display, `PMI_SYN03_JURY_DISPLAY=1` / `PMI_DURATION_V1_JURY_DISPLAY=1`. Every file is hash-pinned; one changed byte refuses everything. Without a package the routes answer 503 and no number is shown. Outputs are research outputs, not forecasts, and never feed schedule, cost or decisions.
