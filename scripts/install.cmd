@echo off
rem Creates .venv with the exact locked Python dependencies. Node needs no packages (no npm dependencies).
setlocal
cd /d "%~dp0.."
py -3.12 -m venv .venv || python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.lock.txt
echo Installed. Start with: scripts\start.cmd
