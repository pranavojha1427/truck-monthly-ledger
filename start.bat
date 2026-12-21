@echo off
title Truck Monthly Ledger
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing dependencies for the first time...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo Building application UI...
  call npm run build
  if errorlevel 1 (
    echo Failed to build UI.
    pause
    exit /b 1
  )
)

echo Starting Truck Monthly Ledger at http://localhost:3456 ...
start "" "http://localhost:3456"
call npm start
pause
