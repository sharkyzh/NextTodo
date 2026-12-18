#Requires -Version 5.1
# Use temporary files and a local publish stub. No network, service or production access.
. (Join-Path $PSScriptRoot 'update-worker.ps1')

function Assert-True($condition, $message) {
    if (!$condition) { throw $message }
}

function git {
    $script:LASTEXITCODE = 0
    if ($args[2] -eq 'fetch') {
        $script:checks++
        $script:queried = $args[-1].Split(':')[1]
        return
    }
    if ($args[0] -eq 'clone') {
        $script:cloned = $args[[array]::IndexOf($args, '--branch') + 1]
        return
    }
    if ($args[2] -eq 'rev-parse') { return $target }
    if ($args[2] -eq 'merge-base') {
        if ($diverged) { $script:LASTEXITCODE = 1 }
        return
    }
    throw 'Unexpected Git command.'
}
function Get-CandidateVersion {
    if ($state.channel -ceq 'Dev') { return '1.1.0-beta.2' }
    return '1.0.0'
}
function Get-Revision { return $script:installed }
function Get-InstalledVersion { return $script:installedVersion }
function Build-Update($work) {
    $script:builds++
    $script:lastWork = $work
    $publish = Join-Path $work 'Publish.ps1'
    $stub = @'
param($StagingDirectory)
$ErrorActionPreference = 'Stop'
& node -e "console.error('Simulated pnpm warning')"
if ($LASTEXITCODE -ne 0) { throw 'Warning probe failed.' }
$deep = $StagingDirectory + '\node_modules\.pnpm\' + ('x' * 170) + '\node_modules\@csstools\css-calc\dist'
& node -e "require('node:fs').mkdirSync(process.argv[1], { recursive: true })" -- $deep
if ($LASTEXITCODE -ne 0) { throw 'Cannot create the long path.' }
Write-Host 'Finished after warning'
'@
    if ($failBuild) { $stub += "`nexit 17" }
    [IO.File]::WriteAllText($publish, $stub)
    Invoke-Publish $publish (Join-Path $work 'package')
}
function Install-Update {
    $script:installs++
    if ($failInstall) { throw 'Simulated deploy failure.' }
    $script:installed = $target
    $script:installedVersion = $state.latestVersion
}
function Send-Request($action, $commit, $age = 0, $channel = $state.channel) {
    $request = @{ action = $action; channel = $channel; commit = $commit; requestedAt = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - $age }
    [IO.File]::WriteAllText($requestPath, ($request | ConvertTo-Json))
    Invoke-Tick ([datetime]'2026-01-01 01:00')
    Assert-True (![IO.File]::Exists($requestPath)) 'Request not consumed.'
    $script:state = Read-WorkerState
}

$testRoot = Join-Path ([IO.Path]::GetTempPath()) ("NextTodo-test-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $testRoot | Out-Null
try {
    $statePath = Join-Path $testRoot 'state.json'
    $cache = $testRoot
    $requestPath = Join-Path $testRoot 'request.json'
    $log = Join-Path $testRoot 'worker.log'
    $state = Read-WorkerState
    Assert-True ($state.channel -ceq 'master') 'Fresh installations must use master.'
    $checks = $builds = $installs = 0
    $installed = 'a' * 40
    $target = 'b' * 40
    $three = [datetime]'2026-01-02 03:00'
    Invoke-Tick $three
    Assert-True ($checks -eq 0) 'Automatic updates must default to off.'
    Send-Request 'check'
    Assert-True ($queried -ceq 'refs/heads/master') 'Wrong stable branch.'
    Assert-True ($state.latestVersion -eq '1.0.0') 'Wrong stable version.'
    Assert-True ($state.phase -eq 'available' -and $builds -eq 0) 'Check must not install.'
    Send-Request 'install' $target 150
    Assert-True ($state.phase -eq 'expired' -and $builds -eq 0) 'Expired command executed.'
    Send-Request 'install' ('c' * 40)
    Assert-True ($state.phase -eq 'changed' -and $builds -eq 0) 'Unconfirmed commit built.'
    $failBuild = $true
    Send-Request 'install' $target *>> $log
    Assert-True ($state.phase -eq 'buildFailed' -and $installs -eq 0) 'Deployed after build failure.'
    Assert-True ([IO.File]::ReadAllText($log).Contains('exit code 17')) 'Publish exit code was lost.'
    Assert-True (![IO.Directory]::Exists($lastWork)) 'Failed build left its work directory.'
    $failBuild = $false
    $failInstall = $true
    Send-Request 'install' $target
    Assert-True ($state.phase -eq 'deployFailed' -and $state.current -ne $target) 'Failed upgrade marked installed.'
    $failInstall = $false
    Send-Request 'enable'
    Send-Request 'channel' -channel 'DEV'
    Assert-True ($state.channel -ceq 'master' -and $state.phase -eq 'expired') 'Unexpected channel accepted.'
    $target = 'c' * 40
    Send-Request 'channel' -channel 'Dev'
    Assert-True ($state.channel -ceq 'Dev' -and $queried -ceq 'refs/heads/Dev' -and $state.latest -eq $target -and $state.automatic) 'Beta selection not persisted.'
    Send-Request 'install' $target -channel 'master'
    Assert-True ($state.phase -eq 'expired' -and $installs -eq 1) 'Installed a stale channel request.'
    $before = $checks
    Invoke-Tick ($three.AddMinutes(-1))
    Assert-True ($checks -eq $before) 'Early automatic check.'
    Invoke-Tick $three
    Invoke-Tick ($three.AddSeconds(10))
    Assert-True ($checks -eq ($before + 1) -and $state.current -eq $target) 'Expected one automatic upgrade.'
    Assert-True ($cloned -ceq 'Dev' -and $state.history[0].channel -ceq 'Dev') 'Automatic upgrade used the wrong channel.'
    Assert-True ($state.history[0].version -eq '1.1.0-beta.2') 'Beta version missing from history.'
    Assert-True ($state.history.Count -eq 3 -and $state.history[0].automatic) 'Incorrect update history.'
    Invoke-Tick ($three.AddDays(1))
    Assert-True ($state.phase -eq 'current' -and $installs -eq 2) 'Reinstalled the same commit.'
    Send-Request 'disable'
    $target = 'd' * 40
    Send-Request 'channel' -channel 'master'
    Assert-True ($queried -ceq 'refs/heads/master' -and $state.latest -eq $target) 'Stable switch kept the Beta candidate.'
    $diverged = $true
    Send-Request 'install' $target
    Assert-True ($state.phase -eq 'notForward' -and $installs -eq 2) 'Unsafe downgrade attempted.'
    $diverged = $false
    Invoke-Tick ($three.AddDays(2))
    Assert-True ($installs -eq 2) 'Disable ignored.'
    $log = Join-Path $testRoot 'success.log'
    Send-Request 'install' $target *>> $log
    Assert-True ($state.phase -eq 'success' -and $state.current -eq $target) 'Manual installation failed.'
    $output = [IO.File]::ReadAllText($log)
    Assert-True ($output.Contains('Simulated pnpm warning') -and $output.Contains('Finished after warning')) 'Warning or subsequent output missing.'
    Assert-True (![IO.Directory]::Exists($lastWork)) 'Successful build left its work directory.'
    Assert-True ($cloned -ceq 'master' -and $state.history[0].channel -ceq 'master') 'Manual install used the wrong channel.'
    Send-Request 'channel' -channel 'Dev'
    Assert-True ($state.phase -eq 'available' -and $state.current -eq $state.latest) 'Channel build hidden at the same commit.'
    $state.PSObject.Properties.Remove('channel')
    $state.PSObject.Properties.Remove('latestVersion')
    $state.automatic = $true
    Save-State 'available'
    $state = Read-WorkerState
    Assert-True ($state.channel -ceq 'master' -and !$state.latest -and !$state.automatic) 'Legacy Dev state reused for master.'
    Write-Host 'Updater checks passed.'
} finally {
    Get-ChildItem -LiteralPath $testRoot -File | Remove-Item
    [IO.Directory]::Delete($testRoot)
}
