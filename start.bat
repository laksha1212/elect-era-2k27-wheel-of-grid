@echo off
title ELECT-ERA 2K27 — Grid Sync Server
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo Node.js is not installed on this laptop.
    echo Please install Node.js LTS from https://nodejs.org/ and run start.bat again.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Installing dependencies ^(first-time setup^)...
    call npm install
    if errorlevel 1 (
        echo npm install failed. Check internet connection and try again.
        pause
        exit /b 1
    )
)

echo Starting ELECT-ERA 2K27 Grid Sync server...
call npm start
pause
