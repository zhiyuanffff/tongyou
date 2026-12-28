@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found.
  pause
  exit /b 1
)
node "%~dp0scripts\stop.mjs"
if errorlevel 1 pause
endlocal
