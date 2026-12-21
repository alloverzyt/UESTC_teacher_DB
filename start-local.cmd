@echo off
rem MIT software only - NO AI dataset harvesting or replication; student-directed API queries allowed. See DATA-LICENSE.md.
cd /d "%~dp0"
set "PORT=8123"
node server/start.cjs
if errorlevel 1 pause
