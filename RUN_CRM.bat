@echo off
setlocal EnableDelayedExpansion
title NexusCRM Enterprise - Launcher
cd /d "%~dp0"
where node >nul 2>nul || ( echo [ERROR] Node.js 18+ not found. Install the LTS version from https://nodejs.org/ & pause & exit /b 1 )
where npm >nul 2>nul || ( echo [ERROR] npm not found. Reinstall Node.js LTS and ensure it is on PATH. & pause & exit /b 1 )

echo [1/4] Installing backend packages (first run only)...
if not exist backend\node_modules (
  pushd backend
  call npm.cmd install
  if errorlevel 1 ( popd & echo [ERROR] Backend npm install failed. & pause & exit /b 1 )
  popd
)

echo [2/4] Connecting to MySQL and preparing the database...
pushd backend
call npm.cmd run bootstrap
if errorlevel 1 ( popd & echo [ERROR] MySQL setup failed. Check the credentials and permissions. & pause & exit /b 1 )
popd

echo [3/4] Installing frontend packages (first run only)...
if not exist frontend\node_modules (
  pushd frontend
  call npm.cmd install
  if errorlevel 1 ( popd & echo [ERROR] Frontend npm install failed. & pause & exit /b 1 )
  popd
)

echo [4/4] Starting Node.js API (port 5000) and React app (port 5173)...
start "NexusCRM API" /D "%~dp0backend" cmd /k npm.cmd start
timeout /t 3 /nobreak >nul
start "" http://127.0.0.1:5173
cd frontend
call npm.cmd run dev
endlocal
