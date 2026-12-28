@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 22 or newer and try again.
  pause
  exit /b 1
)
node "%~dp0scripts\start.mjs" %*
if errorlevel 1 pause
endlocal
