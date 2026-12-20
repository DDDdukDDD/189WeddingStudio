@echo off
setlocal
title 189 Wedding Studio - Pre-Event Check
cd /d "%~dp0"
node apps\local-engine\scripts\preflight-check.mjs
echo.
pause
