# Installation and launch (public edition)

Verified from this repository on Windows 11 with Node.js 26.13.1 and CPython 3.12. The backend has **no npm dependencies**. Python dependencies are exactly locked in [`requirements.lock.txt`](../../requirements.lock.txt) (no upgrade or re-resolution).

## Install
- Windows: `scripts\install.cmd`
- macOS/Linux (script not yet run on these systems): `scripts/install.sh` (`PYTHON=python3.12` to choose the interpreter)

This creates `.venv/` (IFC, geometry, graph; `requirements.lock.txt`) and `.venv-sched/` (OR-Tools scheduling; `requirements-scheduling.lock.txt`), both git-ignored. `scripts/verify_engines.sh` checks the 29 pinned engines.

## Launch
- Windows: `scripts\start.cmd`
- macOS/Linux: `scripts/start.sh`

Open **http://127.0.0.1:9303/** (set `PMI_BACKEND_PORT` to change the port). The server binds to the local machine only. Runtime data (projects, uploads, audit logs) is written to `runtime_data/` (git-ignored). Configuration templates: [`.env.example`](../../.env.example); no secrets are required.

## Test
`scripts/test.sh` runs the backend suite (`node --test`) and the frontend scripts. Expected result in this build (exit code 0): backend 387 tests, 370 pass, 0 fail, 17 skipped (the protected-artifact tests); frontend 24 of 24 scripts. Skipped tests need protected artifacts that are not published.

## Use
Create or select a project, import a baseline and a revision IFC file (for example `examples/multistorey/ifc/PMI_Multistorey_V1.ifc` and `..._V3.ifc`) and authorize each file with the in-app card, then continue through Spatial View, Model Intelligence, Construction (scheduling and recovery) and Decision. See [PUBLIC_EDITION.md](PUBLIC_EDITION.md).
