#Requires -Version 5.1

param(
    [ValidateSet('Release', 'Debug')]
    [string]$Configuration = 'Release',
    [ValidateSet('Frontend', 'Backend', 'All')]
    [string]$Component = 'All',
    # Accepted for compatibility with Nexus. Each build uses a fresh directory.
    [switch]$NonInteractive,
    [switch]$SkipInstall,
    [switch]$SkipRestore,
    [switch]$KeepStaging,
    [string]$OutputDirectory,
    [switch]$IncludeLinux
)

$ErrorActionPreference = 'Stop'
if ($IncludeLinux -and $Component -ne 'All') {
    throw 'Linux packaging requires the full application (-Component All).'
}
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$outputRoot = if ([string]::IsNullOrWhiteSpace($OutputDirectory)) {
    Join-Path $PSScriptRoot 'dist'
} else {
    $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
}
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$stagingRoot = Join-Path $outputRoot "staging-$timestamp"

Write-Host "Building NextTodo ($Component, $Configuration) in $stagingRoot"
& (Join-Path $repositoryRoot 'Publish.ps1') -StagingDirectory $stagingRoot `
    -Component $Component -Configuration $Configuration -SkipInstall:$SkipInstall -SkipRestore:$SkipRestore

$version = (Get-Content -Raw -LiteralPath (Join-Path $stagingRoot 'version.json') | ConvertFrom-Json).version

if ($Component -in @('Backend', 'All')) {
    $backend = Join-Path $stagingRoot 'backend'
    if ($env:GITHUB_ACTIONS -eq 'true') {
        $product = [Diagnostics.FileVersionInfo]::GetVersionInfo((Join-Path $backend 'NextTodo.Api.dll')).ProductVersion
        if ($product -cne "$version+$env:GITHUB_SHA") { throw 'Unexpected API version or commit.' }
    }
    foreach ($file in 'web.config', 'NextTodo.Api.runtimeconfig.json', 'NextTodo.Api.deps.json', 'appsettings.json') {
        if (-not (Test-Path -LiteralPath (Join-Path $backend $file) -PathType Leaf)) {
            throw "Missing backend file: $file"
        }
    }

    # Only ship base settings. Environment overrides belong on the server.
    Get-ChildItem -LiteralPath $backend -File -Filter 'appsettings.*.json' | Remove-Item -Force
    $settings = Get-Content -LiteralPath (Join-Path $backend 'appsettings.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($settings.Jwt.SigningKey) {
        throw 'Refusing to package a JWT signing key from appsettings.json.'
    }
    $localData = Get-ChildItem -LiteralPath $backend -Force -Recurse |
        Where-Object { $_.Name -match '^(data(-backup-.*)?|attachments|.*\.db(-wal|-shm)?)$' }
    if ($localData) {
        throw 'Refusing to package local data found in the backend output.'
    }
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
function Write-Package($directory, $target) {
    $packageName = "nexttodo-v$version-$timestamp-$target.zip"
    $packagePath = Join-Path $outputRoot $packageName
@"
APP_NAME=NextTodo
VERSION=$version
BUILD_ID=$timestamp
CONFIGURATION=$Configuration
COMPONENT=$Component
TARGET=$target
BUILD_TIME=$(Get-Date -Format o)
"@ | Set-Content -LiteralPath (Join-Path $directory 'manifest.env') -Encoding ASCII

    # Only give the archive its final name after compression succeeds.
    $pendingArchive = "$packagePath.pending"
    [IO.Compression.ZipFile]::CreateFromDirectory($directory, $pendingArchive)
    Rename-Item -LiteralPath $pendingArchive -NewName $packageName
    Write-Host "Package created: $packagePath" -ForegroundColor Green
}

if ($IncludeLinux) {
    if (-not (Test-Path -LiteralPath (Join-Path $backend 'runtimes/linux-x64/native/libe_sqlite3.so') -PathType Leaf)) {
        throw 'Missing Linux x64 SQLite library.'
    }
    # Reuse the portable publish output before adding Windows deployment files.
    $linuxRoot = (New-Item -ItemType Directory -Path "$stagingRoot-linux").FullName
    $linuxBackend = New-Item -ItemType Directory -Path (Join-Path $linuxRoot 'backend')
    Get-ChildItem -LiteralPath $backend -Force | Where-Object Name -ne 'web.config' |
        Copy-Item -Destination $linuxBackend.FullName -Recurse
    foreach ($name in 'frontend', 'version.json', 'LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md',
            'THIRD_PARTY_NOTICES.frontend.txt', 'THIRD_PARTY_NOTICES.backend.txt') {
        Copy-Item -LiteralPath (Join-Path $stagingRoot $name) -Destination $linuxRoot -Recurse
    }
    foreach ($name in 'DEPLOY-LINUX.md', 'DEPLOY-LINUX.en.md', 'nexttodo.service', 'compose.yaml', 'nginx.conf', 'site.inc') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot "linux/$name") -Destination $linuxRoot
    }
    Write-Package $linuxRoot 'linux-x64'
    if (-not $KeepStaging) { Remove-Item -LiteralPath $linuxRoot -Recurse -Force }
}

if ($Component -in @('Backend', 'All')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'appsettings.Production.json.example') -Destination $stagingRoot
}
if ($Component -in @('Frontend', 'All')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'templates/frontend.web.config') `
        -Destination (Join-Path $stagingRoot 'frontend/web.config')
}
foreach ($name in 'DEPLOY-WINDOWS.md', 'DEPLOY-WINDOWS.en.md') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $stagingRoot
}
if ($Component -eq 'All') {
    # For manual installation only. Online upgrades never execute scripts from the ZIP.
    $scripts = New-Item -ItemType Directory -Path (Join-Path $stagingRoot 'Deploy')
    foreach ($name in 'install-update-worker.ps1', 'update-worker.ps1', 'upgrade.ps1') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $scripts.FullName
    }
}
Write-Package $stagingRoot 'windows-x64'
if (-not $KeepStaging) { Remove-Item -LiteralPath $stagingRoot -Recurse -Force }
