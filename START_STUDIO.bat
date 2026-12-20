@echo off
setlocal
title 189 Wedding Studio Launcher
cd /d "%~dp0"

echo ====================================================
echo   189 Wedding Studio - Production Launcher
echo ====================================================
echo.

if not exist "package.json" (
  echo [ERROR] Wrong folder!
  echo Please put START_STUDIO.bat inside the 189WeddingStudio folder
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
  echo Then close this window and double-click START_STUDIO.bat again.
  echo.
  pause
  exit /b 1
)

if not exist ".env" (
  if exist ".env.example" (
    echo [SETUP] Copying .env.example to .env ...
    copy ".env.example" ".env" >nul
    echo [INFO] Ask the studio owner for the private .env file if you want Cloud R2 QR upload.
    echo.
  )
)

if not exist "node_modules" (
  echo [SETUP] Installing dependencies ^(first time takes ~1-2 minutes^)...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed. Check internet connection and try again.
    pause
    exit /b 1
  )
)

if not exist "packages\shared\dist\index.js" (
  echo [BUILD] Building production bundles ...
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

if not exist "apps\local-engine\dist\server.js" (
  echo [BUILD] Building Local Engine ...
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
echo Tip: For QR-Only mode, turn OFF "Print Immediately" in Studio.
echo.
pause
