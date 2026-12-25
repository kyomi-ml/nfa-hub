@echo off
chcp 65001 >nul
cd /d "%~dp0"
set OPEN_BROWSER=0
if exist "%~dp0.stop" del "%~dp0.stop" >nul
:loop
call :rotate "%~dp0server-out.log"
call :rotate "%~dp0server-err.log"
"%~dp0node.exe" "%~dp0src\index.js" >> "%~dp0server-out.log" 2>> "%~dp0server-err.log"
if exist "%~dp0.stop" (
  del "%~dp0.stop" >nul
  exit /b
)
ping -n 4 127.0.0.1 >nul
goto loop

:rotate
set "LOG=%~1"
if not exist "%LOG%" exit /b 0
for %%A in ("%LOG%") do if %%~zA GTR 5242880 (
  if exist "%LOG%.1" del /q "%LOG%.1" >nul
  move /Y "%LOG%" "%LOG%.1" >nul
)
exit /b 0
