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

rem The photo database has no ready-made file for other Node.js versions, so npm install would fail.
node -e "process.exit([20,22,23].includes(+process.versions.node.split('.')[0])?0:1)"
if errorlevel 1 (
  echo [ERROR] This Node.js version does not work with this program yet:
  node -v
  echo Please uninstall it, then install Node.js 22 from:
  echo https://nodejs.org/dist/v22.24.0/node-v22.24.0-x64.msi
  echo Then double-click START_STUDIO.bat again.
  echo.
  echo No printer? You do not need this program. Open the website in Chrome:
  echo https://189weddingstudio.pages.dev/start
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

node apps\local-engine\scripts\needs-build.mjs
if errorlevel 1 (
  echo [BUILD] New version found. Building, please wait ...
  call npm run build
  if errorlevel 1 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

set "APPDIR=%CD%"

rem Printed cards use the same fonts as the screen.
set "PANGOCAIRO_BACKEND=fontconfig"
set "FONTCONFIG_FILE=%APPDIR%\apps\local-engine\fonts\fonts.conf"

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
echo Tip: iPads and phones need a PIN. Set the PINs on this laptop first.
echo.
pause
