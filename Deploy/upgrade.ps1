#Requires -Version 5.1

param(
    [string]$PackagePath,
    [switch]$Delegated,
    [switch]$WhatIf,
    [scriptblock]$ReportProgress
)

$ErrorActionPreference = 'Stop'
$install = 'C:\tools\NextTodo'
$service = 'NextTodo.Api'
$healthUrl = 'http://127.0.0.1:15180/api/health'
$stamp = '\d{8}-\d{6}-\d{3}'
$release = '\d+\.\d+\.\d+(?:-beta\.\d+)?'
$archive = "^nexttodo-(?:v$release-)?$stamp"

function Find-LatestPackage {
    $publish = Join-Path (Split-Path -Parent $PSScriptRoot) 'artifacts/publish'
    $dist = Join-Path $PSScriptRoot 'dist'
    $candidates = @(
        if (Test-Path -LiteralPath $publish) {
            Get-ChildItem -LiteralPath $publish -Directory | Where-Object Name -Match "^$stamp$"
        }
        if (Test-Path -LiteralPath $dist) {
            Get-ChildItem -LiteralPath $dist -File | Where-Object Name -Match "$archive-windows-x64\.zip$"
        }
    )
    if (!$candidates) { throw 'No package found in artifacts/publish or Deploy/dist.' }
    ($candidates | Sort-Object { [regex]::Match($_.Name, $stamp).Value } -Descending | Select-Object -First 1).FullName
}

function Assert-File($root, $relative) {
    $path = Join-Path $root $relative
    if (!(Test-Path -LiteralPath $path -PathType Leaf) -or !(Get-Item -LiteralPath $path).Length) {
        throw "Missing or empty file: $path"
    }
}

function Publish-Progress($step, $recovery, $denied) {
    if (!$ReportProgress) { return }
    # Reporting must never prevent the service from restarting or interrupt rollback.
    try { & $ReportProgress $step $recovery $denied }
    catch { Write-Warning "Cannot report deployment progress: $($_.Exception.Message)" }
}

function Start-HealthyApi([switch]$Recovering) {
    if ((Get-Service -Name $service).Status -ne 'Running') {
        Start-Service -Name $service
    }
    if (!$Recovering) { Publish-Progress 'health' }
    $deadline = (Get-Date).AddSeconds(60)
    do {
        try {
            $response = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 3 -MaximumRedirection 0
            if ($response.status -eq 'ok' -and (Get-Service -Name $service).Status -eq 'Running') {
                Write-Host "Healthy: $healthUrl"
                return
            }
        } catch {
            # NSSM can be running while the application is still starting.
        }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    throw "API health check failed: $healthUrl"
}

function Stop-Api {
    if ((Get-Service -Name $service).Status -ne 'Stopped') {
        Stop-Service -Name $service
        (Get-Service -Name $service).WaitForStatus('Stopped', [TimeSpan]::FromSeconds(30))
    }
}

if (!$PackagePath) { $PackagePath = Find-LatestPackage }
$package = Get-Item -LiteralPath $PackagePath
Write-Host "Package: $($package.FullName)"
Write-Host "Target:  $install ($service)"
$temp = $null
try {
    $source = $package.FullName
    if (!$package.PSIsContainer) {
        if ($package.Extension -ne '.zip') { throw 'Expected a publish directory or ZIP file.' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $temp = Join-Path ([IO.Path]::GetTempPath()) "NextTodo-$([guid]::NewGuid())"
        [IO.Compression.ZipFile]::ExtractToDirectory($source, $temp)
        $source = $temp
        Assert-File $source 'manifest.env'
    }

    $backend = Test-Path -LiteralPath (Join-Path $source 'backend') -PathType Container
    $frontend = Test-Path -LiteralPath (Join-Path $source 'frontend') -PathType Container
    if (!$backend -and !$frontend) { throw 'Package contains neither backend nor frontend.' }
    $component = if ($backend -and $frontend) { 'All' } elseif ($backend) { 'Backend' } else { 'Frontend' }
    $manifest = Join-Path $source 'manifest.env'
    if (Test-Path -LiteralPath $manifest) {
        $lines = Get-Content -LiteralPath $manifest
        foreach ($line in 'APP_NAME=NextTodo', 'TARGET=windows-x64', "COMPONENT=$component") {
            if ($lines -notcontains $line) { throw "Invalid manifest. Expected $line" }
        }
    }

    Assert-File $install 'backend/NextTodo.Api.dll'
    Assert-File $install 'backend/appsettings.Production.json'
    if ($backend) {
        foreach ($file in 'NextTodo.Api.dll', 'NextTodo.Api.deps.json', 'NextTodo.Api.runtimeconfig.json') {
            Assert-File $source "backend/$file"
        }
    }
    if ($frontend) {
        Assert-File $source 'frontend/index.html'
        if (Get-ChildItem -LiteralPath (Join-Path $source 'frontend') -File -Recurse -Force -Filter '*.admin-init.txt') {
            throw 'Administrator setup files must not be deployed to the web root.'
        }
        Assert-File $install 'frontend/web.config'
        $html = Get-Content -LiteralPath (Join-Path $source 'frontend/index.html') -Raw
        $assets = [regex]::Matches($html, '(?:src|href)="\/?(assets/[^"]+)"')
        if (!$assets.Count) { throw 'No frontend assets in index.html.' }
        foreach ($asset in $assets) { Assert-File $source "frontend/$($asset.Groups[1].Value)" }
    }

    $status = (Get-Service -Name $service).Status
    if ($status -notin 'Running', 'Stopped') { throw "Unexpected service state: $status" }
    $wasRunning = $status -eq 'Running'
    $manageApi = $backend -or !$wasRunning
    $folders = @(
        if ($manageApi) { 'backend'; 'data' }
        if ($frontend) { 'frontend' }
    )
    foreach ($folder in $folders) {
        $target = Get-Item -LiteralPath (Join-Path $install $folder)
        if (($target.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            (Get-ChildItem -LiteralPath $target.FullName -Force -Recurse -Attributes ReparsePoint | Select-Object -First 1)) {
            throw "Cannot safely back up linked directories or files in $target"
        }
    }

    # Only copy application binaries and static files. Keep NSSM, settings and both web.config files.
    $files = @(
        if ($backend) {
            Get-ChildItem -LiteralPath (Join-Path $source 'backend') -File -Recurse | Where-Object {
                $_.FullName.Substring($source.Length + 1) -match '^backend\\(?:runtimes\\.+|[^\\]+\.(dll|pdb)|NextTodo\.Api\..+\.json)$'
            }
        }
        if ($frontend) {
            $homePage = Get-Item -LiteralPath (Join-Path $source 'frontend/index.html')
            Get-ChildItem -LiteralPath (Join-Path $source 'frontend') -File -Recurse |
                Where-Object { $_.Name -ne 'web.config' -and $_.FullName -ne $homePage.FullName }
            $homePage
        }
    )
    Write-Host "Component: $component. Files: $($files.Count). Service: $status."
    if ($WhatIf) {
        Write-Host "Preview only. Would ZIP $($folders -join ', '), keep the latest 3 backups, update files and check $healthUrl."
        return
    }

    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    if (!$Delegated -and !([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run Upgrade.cmd or use an elevated PowerShell window.'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $backupRoot = Join-Path $install 'backups'
    $timestamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $installed = [Diagnostics.FileVersionInfo]::GetVersionInfo((Join-Path $install 'backend\NextTodo.Api.dll')).ProductVersion
    $prefix = if ($installed -match "^($release)(?:\+.*)?$") { "v$($Matches[1])-" } else { '' }
    $backupName = "nexttodo-$prefix$timestamp.zip"
    $backup = Join-Path $backupRoot $backupName
    $staging = Join-Path $backupRoot ".pending-$timestamp"
    New-Item -ItemType Directory -Path $staging | Out-Null
    $updating = $false
    try {
        if ($backend) {
            Publish-Progress 'stopping'
            Stop-Api
        }
        Publish-Progress 'backup'
        foreach ($folder in $folders) {
            Copy-Item -LiteralPath (Join-Path $install $folder) -Destination $staging -Recurse -Force
        }

        # Keep the snapshot available for rollback until the health check finishes.
        [IO.Compression.ZipFile]::CreateFromDirectory($staging, "$backup.pending")
        Rename-Item -LiteralPath "$backup.pending" -NewName $backupName
        Write-Host "Backup: $backup"
        Get-ChildItem -LiteralPath $backupRoot -File |
            Where-Object Name -Match "$archive\.zip$" |
            Sort-Object { [regex]::Match($_.Name, $stamp).Value } -Descending | Select-Object -Skip 3 |
            Remove-Item -ErrorAction Continue

        Publish-Progress 'install'
        $updating = $true
        foreach ($file in $files) {
            $relative = $file.FullName.Substring($source.Length + 1)
            $dest = Join-Path $install $relative
            [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest)) | Out-Null
            [IO.File]::Copy($file.FullName, $dest, $true)
        }
        Publish-Progress 'restart'
        Start-HealthyApi
        Write-Host 'NextTodo upgrade succeeded.' -ForegroundColor Green
    } catch {
        $failure = $_.Exception.Message
        $cause = $_.Exception.GetBaseException()
        $denied = $cause -is [UnauthorizedAccessException] -or
            ($cause -is [ComponentModel.Win32Exception] -and $cause.NativeErrorCode -eq 5)
        try {
            if ($updating) {
                Write-Warning 'Upgrade failed. Restoring backup...'
                if ($manageApi) { Stop-Api }
                $failed = New-Item -ItemType Directory -Path (Join-Path $backupRoot "failed-$timestamp")
                foreach ($folder in $folders) {
                    Move-Item -LiteralPath (Join-Path $install $folder) -Destination $failed.FullName
                    Copy-Item -LiteralPath (Join-Path $staging $folder) -Destination $install -Recurse -Force
                }
            }
            if ($manageApi -and $wasRunning) { Start-HealthyApi -Recovering }
        } catch {
            Publish-Progress $null 'failed' $denied
            throw "Upgrade failed: $failure. Recovery failed: $($_.Exception.Message). Inspect $backup"
        }
        Publish-Progress $null 'restored' $denied
        throw "Upgrade failed: $failure. Previous state restored."
    } finally {
        Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction Continue
        if (Test-Path -LiteralPath "$backup.pending") {
            Remove-Item -LiteralPath "$backup.pending" -Force -ErrorAction Continue
        }
    }
} finally {
    if ($temp -and (Test-Path -LiteralPath $temp)) {
        Remove-Item -LiteralPath $temp -Recurse -Force
    }
}
