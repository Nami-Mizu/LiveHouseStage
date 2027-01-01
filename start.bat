@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul

where node >nul 2>nul
if errorlevel 1 (
  echo [LiveHouseStage] Node.js 26 or newer is required. Install it from https://nodejs.org/
  pause
  exit /b 1
)

if "%~1"=="" (
  node "scripts\start.mjs" web
) else (
  node "scripts\start.mjs" %*
)

set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo [LiveHouseStage] The launcher exited with code %EXIT_CODE%.
  pause
)
exit /b %EXIT_CODE%
