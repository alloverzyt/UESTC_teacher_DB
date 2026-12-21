@echo off
rem MIT software only - NO AI / NO AGENT: no use, download, training or redistribution of database content. See DATA-LICENSE.md.
cd /d "%~dp0"
set "PORT=8123"
node server/start.cjs
if errorlevel 1 pause
