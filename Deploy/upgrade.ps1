#Requires -Version 5.1

param(
    [string]$PackagePath,
    [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
$install = 'C:\tools\NextTodo'
$service = 'NextTodo.Api'
$healthUrl = 'http://127.0.0.1:15180/api/health'

function Find-LatestPackage {
    $publish = Join-Path (Split-Path -Parent $PSScriptRoot) 'artifacts/publish'
    $dist = Join-Path $PSScriptRoot 'dist'
    $stamp = '\d{8}-\d{6}-\d{3}'
    $candidates = @(
        if (Test-Path -LiteralPath $publish) {
            Get-ChildItem -LiteralPath $publish -Directory | Where-Object Name -Match "^$stamp$"
        }
        if (Test-Path -LiteralPath $dist) {
            Get-ChildItem -LiteralPath $dist -File | Where-Object Name -Match "^nexttodo-$stamp-windows-x64\.zip$"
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

function Start-HealthyApi {
    if ((Get-Service -Name $service).Status -ne 'Running') {
        Start-Service -Name $service
    }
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
            Get-ChildItem -LiteralPath (Join-Path $source 'frontend') -File -Recurse |
                Where-Object Name -NotIn 'web.config', 'index.html'
            Get-Item -LiteralPath (Join-Path $source 'frontend/index.html')
        }
    )
    Write-Host "Component: $component. Files: $($files.Count). Service: $status."
    if ($WhatIf) {
        Write-Host "Preview only. Would back up $($folders -join ', '), update files and check $healthUrl."
        return
    }

    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    if (!([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run Upgrade.cmd or use an elevated PowerShell window.'
    }
    $backup = Join-Path $install "backups\$(Get-Date -Format 'yyyyMMdd-HHmmss-fff')"
    New-Item -ItemType Directory -Path $backup | Out-Null
    Write-Host "Backup: $backup"
    $updating = $false
    try {
        if ($backend) { Stop-Api }
        foreach ($folder in $folders) {
            Copy-Item -LiteralPath (Join-Path $install $folder) -Destination $backup -Recurse -Force
        }

        $updating = $true
        foreach ($file in $files) {
            $relative = $file.FullName.Substring($source.Length + 1)
            $dest = Join-Path $install $relative
            [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest)) | Out-Null
            [IO.File]::Copy($file.FullName, $dest, $true)
        }
        Start-HealthyApi
        Write-Host 'NextTodo upgrade succeeded.' -ForegroundColor Green
    } catch {
        $failure = $_.Exception.Message
        try {
            if ($updating) {
                Write-Warning 'Upgrade failed. Restoring backup...'
                if ($manageApi) { Stop-Api }
                $failed = New-Item -ItemType Directory -Path (Join-Path $backup 'failed')
                foreach ($folder in $folders) {
                    Move-Item -LiteralPath (Join-Path $install $folder) -Destination $failed.FullName
                    Copy-Item -LiteralPath (Join-Path $backup $folder) -Destination $install -Recurse -Force
                }
            }
            if ($manageApi -and $wasRunning) { Start-HealthyApi }
        } catch {
            throw "Upgrade failed: $failure. Recovery failed: $($_.Exception.Message). Inspect $backup"
        }
        throw "Upgrade failed: $failure. Previous state restored."
    }
} finally {
    if ($temp -and (Test-Path -LiteralPath $temp)) {
        Remove-Item -LiteralPath $temp -Recurse -Force
    }
}
