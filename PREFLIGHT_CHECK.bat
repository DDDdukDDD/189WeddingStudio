@echo off
setlocal
title 189 Wedding Studio - Pre-Event Check
cd /d "%~dp0"

echo ====================================================
echo   189 Wedding Studio - Pre-Event Check
echo ====================================================
echo.

if not exist "apps\local-engine\scripts\preflight-check.mjs" (
  echo [ERROR] Wrong folder!
  echo Please put PREFLIGHT_CHECK.bat inside the 189WeddingStudio folder
  echo ^(the folder that contains "apps" and "package.json"^).
  echo Do NOT double-click it directly inside Downloads.
  echo.
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed on this computer.
  echo Please install Node.js LTS from https://nodejs.org/
  echo Then close this window and double-click PREFLIGHT_CHECK.bat again.
  echo.
  pause
  exit /b 1
)

node apps\local-engine\scripts\preflight-check.mjs
echo.
pause
