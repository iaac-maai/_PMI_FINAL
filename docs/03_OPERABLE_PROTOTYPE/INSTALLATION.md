# Installation and launch (public edition)

Verified from this repository on Windows 11 with Node.js 26.13.1 and CPython 3.12. The backend has **no npm dependencies**. Python dependencies are exactly locked in [`requirements.lock.txt`](../../requirements.lock.txt) (no upgrade or re-resolution).

## Install
- Windows: `scripts\install.cmd`
- macOS/Linux (script not yet run on these systems): `scripts/install.sh` (`PYTHON=python3.12` to choose the interpreter)

This creates `.venv/` (git-ignored) from the lockfile.

## Launch
- Windows: `scripts\start.cmd`
- macOS/Linux: `scripts/start.sh`

Open **http://127.0.0.1:9303/** (set `PMI_BACKEND_PORT` to change the port). The server binds to the local machine only. Runtime data (projects, uploads, audit logs) is written to `runtime_data/` (git-ignored). Configuration templates: [`.env.example`](../../.env.example); no secrets are required.

## Test
`scripts/test.sh` runs the backend suite (`node --test`) and the frontend scripts. Expected result in this build: backend 331 tests, 325 pass, 0 fail, 6 skipped (they need restricted inputs that are not published); frontend 24 of 24 scripts pass (two report SKIPPED parts for unpublished samples).

## Use
Create or select a project, import a baseline and a revision IFC file and authorize each file with the in-app card, then continue through Spatial View and Model Intelligence. No IFC model is bundled; see [PUBLIC_EDITION.md](PUBLIC_EDITION.md).
