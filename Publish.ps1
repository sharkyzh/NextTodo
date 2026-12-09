#Requires -Version 5.1

$ErrorActionPreference = 'Stop'

$pnpm = (Get-Command pnpm -CommandType Application -TotalCount 1).Source
$dotnet = (Get-Command dotnet -CommandType Application -TotalCount 1).Source
$frontendDirectory = Join-Path $PSScriptRoot 'frontend'
$backendProject = Join-Path $PSScriptRoot 'backend/src/NextTodo.Api/NextTodo.Api.csproj'
$publishDirectory = Join-Path $PSScriptRoot 'artifacts/publish'
$releaseName = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$stagingDirectory = Join-Path $publishDirectory ".pending-$releaseName"
$frontendOutput = Join-Path $stagingDirectory 'frontend'
$backendOutput = Join-Path $stagingDirectory 'backend'

Push-Location -LiteralPath $PSScriptRoot
try {
    New-Item -Path $publishDirectory -ItemType Directory -Force | Out-Null
    New-Item -Path $stagingDirectory -ItemType Directory | Out-Null

    Write-Host 'Installing frontend dependencies...'
    & $pnpm --dir $frontendDirectory install --frozen-lockfile --prod=false
    if ($LASTEXITCODE -ne 0) {
        throw "Frontend dependency installation failed (exit code $LASTEXITCODE)."
    }

    Write-Host 'Building frontend...'
    & $pnpm --dir $frontendDirectory run build --outDir $frontendOutput --no-emptyOutDir
    if ($LASTEXITCODE -ne 0) {
        throw "Frontend build failed (exit code $LASTEXITCODE)."
    }

    Write-Host 'Publishing backend...'
    & $dotnet publish $backendProject --configuration Release --output $backendOutput --self-contained false -p:UseAppHost=false
    if ($LASTEXITCODE -ne 0) {
        throw "Backend publish failed (exit code $LASTEXITCODE)."
    }

    Rename-Item -LiteralPath $stagingDirectory -NewName $releaseName
    $releaseDirectory = Join-Path $publishDirectory $releaseName
    Write-Host "Publish completed: $releaseDirectory"
}
finally {
    Pop-Location
}
