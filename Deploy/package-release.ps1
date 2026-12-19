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
& (Join-Path $PSScriptRoot 'build.ps1') -SkipInstall -SkipRestore -OutputDirectory $OutputDirectory

$files = @(Get-ChildItem -LiteralPath $OutputDirectory -File)
if ($files.Count -ne 1 -or $files[0].Name -cnotlike "nexttodo-v$Version-*-windows-x64.zip") {
    throw 'Unexpected build output.'
}
$zip = $files[0]
$sha = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip.FullName).Hash.ToLowerInvariant()
$manifest = [ordered]@{
    app = 'NextTodo'; version = $Version; channel = $Channel; commit = $Commit
    target = 'windows-x64'; component = 'All'; file = $zip.Name; size = $zip.Length; sha256 = $sha
}
[IO.File]::WriteAllText("$($zip.FullName).sha256", "$sha  $($zip.Name)" + [Environment]::NewLine)
[IO.File]::WriteAllText((Join-Path $zip.DirectoryName 'manifest.json'), ($manifest | ConvertTo-Json))
