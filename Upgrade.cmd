@echo off
setlocal
if /i "%~1"=="elevated" goto upgrade
set "NEXTTODO_LAUNCHER=%~f0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
    "$ErrorActionPreference = 'Stop';" ^
    "$root = Split-Path -Parent $env:NEXTTODO_LAUNCHER;" ^
    "$release = Get-Date -Format 'yyyyMMdd-HHmmss-fff';" ^
    "$staging = Join-Path $root ('artifacts\publish\.pending-' + $release);" ^
    "& (Join-Path $root 'Publish.ps1') -StagingDirectory $staging;" ^
    "Rename-Item -LiteralPath $staging -NewName $release;" ^
    "Start-Process -FilePath $env:NEXTTODO_LAUNCHER -ArgumentList 'elevated', $release -Verb RunAs"
if not errorlevel 1 exit /b 0
pause
exit /b 1

:upgrade
if "%~2"=="" exit /b 1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Deploy\upgrade.ps1" -PackagePath "%~dp0artifacts\publish\%~2"
set "result=%errorlevel%"
if "%result%"=="0" powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0Deploy\install-update-worker.ps1" -CheckOnly
pause
exit /b %result%
