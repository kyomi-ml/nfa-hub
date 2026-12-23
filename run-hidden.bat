@echo off
chcp 65001 >nul
cd /d "%~dp0"
set OPEN_BROWSER=0
if exist "%~dp0.stop" del "%~dp0.stop" >nul
:loop
"%~dp0node.exe" "%~dp0src\index.js" >> "%~dp0server-out.log" 2>> "%~dp0server-err.log"
if exist "%~dp0.stop" (
  del "%~dp0.stop" >nul
  exit /b
)
ping -n 4 127.0.0.1 >nul
goto loop
