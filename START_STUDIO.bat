@echo off
setlocal
title 189 Wedding Studio Launcher
cd /d "%~dp0"

echo ====================================================
echo   189 Wedding Studio - Production Launcher
echo ====================================================
echo.

if not exist ".env" (
  echo [SETUP] Copying .env.example to .env ...
  copy ".env.example" ".env" >nul
)

if not exist "node_modules" (
  echo [SETUP] Installing dependencies ...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

if not exist "apps\local-engine\dist\server.js" (
  echo [BUILD] Building production bundles ...
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

if not exist "apps\operator-ui\dist\index.html" (
  echo [BUILD] Building Operator UI ...
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

set "APPDIR=%CD%"

echo [1/2] Starting Local Engine on port 3001 ...
start "189 Wedding Studio Engine 3001" /D "%APPDIR%" cmd /k "node apps\local-engine\dist\server.js"

echo [2/2] Starting Operator UI on port 5173 ...
start "189 Wedding Studio UI 5173" /D "%APPDIR%" cmd /k "npm --workspace=apps/operator-ui run preview -- --host --port 5173 --strictPort"

echo.
echo Waiting 3 seconds for servers to start...
ping -n 4 127.0.0.1 >nul
start "" "http://localhost:5173"

echo.
echo Ready! Close the two server windows when the event finishes.
echo Open Settings then Print Calibration Test before guests arrive.
echo.
pause
