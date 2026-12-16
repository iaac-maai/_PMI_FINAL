@echo off
rem Creates .venv (IFC, quantities, Information Intelligence) and .venv-sched (CP-SAT scheduling) from exact lockfiles. Node needs no packages.
setlocal
cd /d "%~dp0.."
py -3.12 -m venv .venv || python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.lock.txt || exit /b 1
py -3.12 -m venv .venv-sched || python -m venv .venv-sched
.venv-sched\Scripts\python.exe -m pip install -r requirements-scheduling.lock.txt || exit /b 1
echo Installed. Start with: scripts\start.cmd
