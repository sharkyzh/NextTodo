#Requires -Version 5.1

param(
    [ValidateSet('Release', 'Debug')]
    [string]$Configuration = 'Release',
    [ValidateSet('Frontend', 'Backend', 'All')]
    [string]$Component = 'All',
    [switch]$SkipInstall,
    [switch]$SkipRestore,
    [string]$StagingDirectory
)

$ErrorActionPreference = 'Stop'

$version = & node (Join-Path $PSScriptRoot 'Deploy/version.cjs')
if ($LASTEXITCODE -ne 0 -or !$version) { throw 'Cannot resolve the NextTodo version.' }
Write-Host "Publishing NextTodo v$version"

$buildFrontend = $Component -in @('Frontend', 'All')
$buildBackend = $Component -in @('Backend', 'All')
if ($buildFrontend) {
    $pnpm = (Get-Command pnpm -CommandType Application -TotalCount 1).Source
}
if ($buildBackend) {
    $dotnet = (Get-Command dotnet -CommandType Application -TotalCount 1).Source
}
$frontendDirectory = Join-Path $PSScriptRoot 'frontend'
$backendProject = Join-Path $PSScriptRoot 'backend/src/NextTodo.Api/NextTodo.Api.csproj'
$publishRelease = [string]::IsNullOrWhiteSpace($StagingDirectory)
if ($publishRelease) {
    $publishDirectory = Join-Path $PSScriptRoot 'artifacts/publish'
    $releaseName = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
    $StagingDirectory = Join-Path $publishDirectory ".pending-$releaseName"
} else {
    $StagingDirectory = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($StagingDirectory)
}
$frontendOutput = Join-Path $StagingDirectory 'frontend'
$backendOutput = Join-Path $StagingDirectory 'backend'

Push-Location -LiteralPath $PSScriptRoot
try {
    New-Item -Path $StagingDirectory -ItemType Directory | Out-Null

    if ($buildFrontend -and -not $SkipInstall) {
        Write-Host 'Installing frontend dependencies...'
        & $pnpm --dir $frontendDirectory install --frozen-lockfile --prod=false
        if ($LASTEXITCODE -ne 0) {
            throw "Frontend dependency installation failed (exit code $LASTEXITCODE)."
        }
    }

    if ($buildFrontend) {
        Write-Host 'Building frontend...'
        & $pnpm --dir $frontendDirectory run build --outDir $frontendOutput --no-emptyOutDir
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $frontendOutput 'index.html') -PathType Leaf) -or
            -not (Test-Path -LiteralPath (Join-Path $frontendOutput 'help/index.html') -PathType Leaf)) {
            throw "Frontend build failed (exit code $LASTEXITCODE)."
        }
    }

    if ($buildBackend) {
        Write-Host 'Publishing backend...'
        $publishArguments = @('publish', $backendProject, '--configuration', $Configuration,
            '--output', $backendOutput, '--self-contained', 'false', '-p:UseAppHost=false')
        # Avoid overwriting assemblies loaded by a running development server.
        $publishArguments += "-p:OutputPath=bin/Package/$Configuration/", "-p:NextTodoVersion=$version"
        if ($SkipRestore) {
            $publishArguments += '--no-restore'
        }
        & $dotnet @publishArguments
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath (Join-Path $backendOutput 'NextTodo.Api.dll') -PathType Leaf)) {
            throw "Backend publish failed (exit code $LASTEXITCODE)."
        }
    }

    foreach ($name in 'LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.frontend.txt', 'THIRD_PARTY_NOTICES.backend.txt') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $StagingDirectory
    }
    if (Get-ChildItem -LiteralPath $StagingDirectory -File -Recurse -Force -Filter '*.admin-init.txt') {
        throw 'Administrator setup files must not be included in a release.'
    }
    @{ version = $version } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $StagingDirectory 'version.json') -Encoding ASCII
    if ($publishRelease) {
        Rename-Item -LiteralPath $StagingDirectory -NewName $releaseName
        $releaseDirectory = Join-Path $publishDirectory $releaseName
        Write-Host "Publish completed: $releaseDirectory"
    }
}
finally {
    Pop-Location
}
