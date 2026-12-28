@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
if exist "%~dp0runtime\node.exe" (
  set "NODE_EXE=%~dp0runtime\node.exe"
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Node.js was not found. Install Node.js 22 or newer, or use the portable package that includes runtime\node.exe.
    pause
    exit /b 1
  )
  set "NODE_EXE=node"
)
"%NODE_EXE%" "%~dp0scripts\start.mjs" %*
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" pause
endlocal & exit /b %EXIT_CODE%
