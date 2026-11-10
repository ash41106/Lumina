@echo off
title Lumina - Multi-Supplier Intelligence
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get version 22.13 or newer from https://nodejs.org and run this again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies, first run only...
  call npm install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

echo Starting Lumina (app + API)...
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:5173"
node dev.mjs
pause
