@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
title RallyGrade
set "mode="
if /i "%~1"=="--no-browser" set "mode=--no-browser"
if not exist ".venv\Scripts\python.exe" (
    py -3.12 -m venv .venv || python -m venv .venv || goto fail
)
if not exist ".venv\rallygrade-v1.ready" (
    ".venv\Scripts\python.exe" -m pip install -r requirements.txt || goto fail
    echo ok >.venv\rallygrade-v1.ready
)
".venv\Scripts\python.exe" fetch_model.py || goto fail
".venv\Scripts\python.exe" -B -X utf8 serve.py %mode% 2>startup.log
:finish
if not errorlevel 1 exit /b 0
type startup.log
:fail
echo Startup failed. See README.md. Python 3.12 x64 is recommended.
pause
exit /b 1
