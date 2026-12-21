@echo off
cd /d "%~dp0"
set "PORT=8123"
node server/start.cjs
if errorlevel 1 pause
