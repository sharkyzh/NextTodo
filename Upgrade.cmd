@echo off
setlocal
if /i "%~1"=="elevated" goto upgrade
set "NEXTTODO_LAUNCHER=%~f0"
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; Start-Process -FilePath $env:NEXTTODO_LAUNCHER -ArgumentList 'elevated' -Verb RunAs"
if errorlevel 1 pause
exit /b

:upgrade
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Deploy\upgrade.ps1"
set "result=%errorlevel%"
pause
exit /b %result%
