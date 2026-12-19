#Requires -Version 5.1
param(
    [Parameter(Mandatory)][string]$Version,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{40}$')][string]$Commit,
    [Parameter(Mandatory)][ValidateSet('master', 'Dev')][string]$Channel,
    [Parameter(Mandatory)][string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$head = & git -C $root rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $head -cne $Commit) { throw 'Release checkout mismatch.' }
$expected = & node (Join-Path $PSScriptRoot 'version.cjs') $root $Channel $Commit
if ($LASTEXITCODE -ne 0 -or $expected -cne $Version) { throw 'Release version mismatch.' }
if (Test-Path -LiteralPath $OutputDirectory) { throw 'Use a new release directory.' }
& (Join-Path $PSScriptRoot 'build.ps1') -IncludeLinux -SkipInstall -SkipRestore -OutputDirectory $OutputDirectory

$files = @(Get-ChildItem -LiteralPath $OutputDirectory -File)
if ($files.Count -ne 2) { throw 'Expected two release packages.' }
foreach ($target in 'windows-x64', 'linux-x64') {
    $packages = @($files | Where-Object Name -clike "nexttodo-v$Version-*-$target.zip")
    if ($packages.Count -ne 1) { throw "Expected one $target package." }
    $zip = $packages[0]
    $sha = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip.FullName).Hash.ToLowerInvariant()
    $manifest = [ordered]@{
        app = 'NextTodo'; version = $Version; channel = $Channel; commit = $Commit
        target = $target; component = 'All'; file = $zip.Name; size = $zip.Length; sha256 = $sha
    }
    # Installed Windows workers look up manifest.json by its exact name.
    $name = if ($target -eq 'windows-x64') { 'manifest.json' } else { 'manifest-linux-x64.json' }
    [IO.File]::WriteAllText("$($zip.FullName).sha256", "$sha  $($zip.Name)`n")
    [IO.File]::WriteAllText((Join-Path $zip.DirectoryName $name), ($manifest | ConvertTo-Json))
}
