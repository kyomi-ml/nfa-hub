@echo off
chcp 65001 >nul
cd /d "%~dp0"
title NFA Hub DEMO
set NFA_CONFIG_DIR=%~dp0.demo-config
set DATA_DIR=%~dp0.demo-data
set NFA_DISABLE_WORKERS=1
set NFA_DISABLE_NETWORK=1
set PORT=3101
set PUBLIC_URL=http://127.0.0.1:3101
set OPEN_BROWSER=1
node scripts\demo-seed.mjs
node src\index.js
if errorlevel 1 pause
