@echo off
chcp 65001 >nul
cd /d "%~dp0"
title NFA Hub
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден. Нужен Node.js 24+.
  pause
  exit /b 1
)
if exist ".stop" del ".stop" >nul
echo Настройки: %APPDATA%\NFAHub\.env
set OPEN_BROWSER=1
node src\index.js
if errorlevel 1 pause