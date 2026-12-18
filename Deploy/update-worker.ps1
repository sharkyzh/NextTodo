#Requires -Version 5.1
# Run as a dedicated non-administrator outside the web service.
$ErrorActionPreference = 'Stop'

function Read-WorkerState {
    if (![IO.File]::Exists($statePath)) {
        return [pscustomobject]@{
            phase = 'idle'; channel = 'master'; current = $null; latest = $null; latestVersion = $null; checkedAt = $null
            automatic = $false; activeAutomatic = $false; lastDay = $null; history = @()
        }
    }
    $saved = [IO.File]::ReadAllText($statePath) | ConvertFrom-Json
    if (!$saved.PSObject.Properties['latestVersion']) {
        $saved | Add-Member -NotePropertyName latestVersion -NotePropertyValue $null
        $saved.latest = $null
        $saved.checkedAt = $null
        if ($saved.phase -notin 'checking', 'building', 'deploying') { $saved.phase = 'idle' }
    }
    if (!$saved.PSObject.Properties['channel']) {
        # The previous worker only tracked Dev. Never reuse its candidate for master.
        $saved | Add-Member -NotePropertyName channel -NotePropertyValue 'master'
        $saved.latest = $null
        $saved.checkedAt = $null
        $saved.automatic = $false
        if ($saved.phase -notin 'checking', 'building', 'deploying') { $saved.phase = 'idle' }
    }
    if ($saved.channel -isnot [string] -or $saved.channel -cnotin 'master', 'Dev') {
        throw 'Invalid update channel.'
    }
    return $saved
}

function Get-Revision($dll) {
    $version = [Diagnostics.FileVersionInfo]::GetVersionInfo($dll).ProductVersion
    if ($version -match '\+([0-9a-f]{40})$') { return $Matches[1] }
    return $null
}

function Get-InstalledVersion {
    return [Diagnostics.FileVersionInfo]::GetVersionInfo($installedDll).ProductVersion.Split('+')[0]
}

function Save-State($phase) {
    $state.phase = $phase
    $json = $state | ConvertTo-Json -Depth 5
    [IO.File]::WriteAllText("$statePath.tmp", $json)
    if ([IO.File]::Exists($statePath)) {
        [IO.File]::Replace("$statePath.tmp", $statePath, "$statePath.previous")
    } else {
        [IO.File]::Move("$statePath.tmp", $statePath)
    }
}

function Complete-Update($result, $automatic) {
    $entry = [ordered]@{
        at = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        commit = $state.latest
        version = $state.latestVersion
        channel = $state.channel
        result = $result
        automatic = $automatic
    }
    $state.history = @(@($entry) + $state.history | Select-Object -First 20)
    Save-State $result
}

function Get-RemoteRevision {
    # Fetch Git objects only. No candidate code runs while checking a version.
    if (![IO.Directory]::Exists($cache)) {
        & git init --bare --quiet $cache
        if ($LASTEXITCODE -ne 0) { throw 'Cannot initialize the local Git cache.' }
    }
    $ref = "refs/heads/$($state.channel)"
    & git -C $cache fetch --quiet --no-tags $remote "+$($ref):$ref"
    if ($LASTEXITCODE -ne 0) { throw "Cannot fetch $ref." }
    $head = & git -C $cache rev-parse --verify $ref
    if ($LASTEXITCODE -ne 0 -or "$head" -cnotmatch '^[0-9a-f]{40}$') {
        throw "Cannot resolve $ref."
    }
    return $head
}

function Get-CandidateVersion($commit) {
    $version = & node (Join-Path $PSScriptRoot 'version.cjs') $cache $state.channel $commit
    if ($LASTEXITCODE -ne 0 -or !$version) { throw 'Cannot read version.json from the selected commit.' }
    return $version
}

function Test-Checkout($work) {
    $source = Join-Path $work 'src'
    $null = & git clone --quiet --no-local --single-branch --no-tags --branch $state.channel -- $cache $source
    if ($LASTEXITCODE -ne 0) { throw "Cannot clone $($state.channel)." }
    $head = & git -C $source rev-parse HEAD
    if ($LASTEXITCODE -ne 0 -or $head -cne $state.latest) { throw 'Branch changed during checkout.' }
    $null = & git -C $source rev-parse --quiet --verify "$($state.current)^{commit}"
    if ($LASTEXITCODE -ne 0) { return $false }
    & git -C $source merge-base --is-ancestor $state.current $head
    if ($LASTEXITCODE -gt 1) { throw 'Cannot verify commit ancestry.' }
    return $LASTEXITCODE -eq 0
}

function Invoke-Publish($scriptPath, $package) {
    # Windows PowerShell 5.1 treats redirected native stderr as errors under Stop.
    # Keep Publish.ps1 strict in its own process and log both streams here.
    $engine = (Get-Process -Id $PID).Path
    $ErrorActionPreference = 'Continue'
    & $engine -NoProfile -NonInteractive -File $scriptPath -StagingDirectory $package 2>&1 |
        ForEach-Object { $_.ToString() }
    if ($LASTEXITCODE -ne 0) { throw "Publish.ps1 failed (exit code $LASTEXITCODE)." }
}

function Build-Update($work) {
    $source = Join-Path $work 'src'
    $package = Join-Path $work 'package'
    Invoke-Publish (Join-Path $source 'Publish.ps1') $package
    $dll = Join-Path $package 'backend\NextTodo.Api.dll'
    if ([Diagnostics.FileVersionInfo]::GetVersionInfo($dll).ProductVersion -cne "$($state.latestVersion)+$($state.latest)") {
        throw 'Build version or revision does not match the selected branch.'
    }
}

function Install-Update($work) {
    & (Join-Path $PSScriptRoot 'upgrade.ps1') -PackagePath (Join-Path $work 'package') -Delegated
}

function Invoke-Update($action, $commit, $automatic) {
    $state.activeAutomatic = $automatic
    $state.current = Get-Revision $installedDll
    $state.latest = $null
    $state.latestVersion = $null
    Save-State 'checking'
    $failure = 'checkFailed'
    $work = $null
    try {
        $candidate = Get-RemoteRevision
        $state.latestVersion = Get-CandidateVersion $candidate
        $state.latest = $candidate
        $state.checkedAt = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        if ($state.latest -eq $state.current -and $state.latestVersion -ceq (Get-InstalledVersion)) {
            Save-State 'current'
            return
        }
        if (!$state.current) { Save-State 'unknown'; return }
        if ($action -eq 'check') { Save-State 'available'; return }
        if (!$automatic -and $commit -cne $state.latest) { Save-State 'changed'; return }
        $failure = 'buildFailed'
        Save-State 'building'
        $workPath = Join-Path (Split-Path -Parent $statePath) ("build-" + [guid]::NewGuid())
        $work = (New-Item -ItemType Directory -Path $workPath).FullName
        if (!(Test-Checkout $work)) { Complete-Update 'notForward' $automatic; return }
        Build-Update $work
        if ((Get-Revision $installedDll) -cne $state.current) { throw 'Installation changed during build.' }
        $failure = 'deployFailed'
        Save-State 'deploying'
        Install-Update $work
        $state.current = Get-Revision $installedDll
        if ($state.current -cne $state.latest -or (Get-InstalledVersion) -cne $state.latestVersion) {
            throw 'Unexpected installed version.'
        }
        Complete-Update 'success' $automatic
    } catch {
        Write-Warning $_.Exception.Message
        Complete-Update $failure $automatic
    } finally {
        if ($work -and [IO.Directory]::Exists($work)) {
            try {
                # pnpm's nested paths can exceed Windows PowerShell 5.1's path limit.
                & node -e "require('node:fs').rmSync(process.argv[1], { recursive: true, force: true, maxRetries: 3 })" -- $work
                if ($LASTEXITCODE -ne 0) { throw "Node exited with code $LASTEXITCODE." }
            } catch {
                Write-Warning "Cannot clean up $work. $($_.Exception.Message)"
            }
        }
    }
}

function Invoke-Tick($now) {
    $today = $now.ToString('yyyy-MM-dd')
    if ([IO.File]::Exists($requestPath)) {
        $request = [IO.File]::ReadAllText($requestPath) | ConvertFrom-Json
        $age = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - $request.requestedAt
        Write-Host "$now $($request.actor) $($request.action) $($request.channel)"
        # Keep the request in place until the worker has published the result.
        if ($age -lt 0 -or $age -gt 120 -or $request.channel -isnot [string] -or
            $request.channel -cnotin 'master', 'Dev') {
            Save-State 'expired'
        } elseif ($request.action -eq 'channel') {
            $state.channel = $request.channel
            $state.checkedAt = $null
            Invoke-Update 'check' $null $false
        } elseif ($request.channel -cne $state.channel) {
            Save-State 'expired'
        } elseif ($request.action -in 'enable', 'disable') {
            $state.automatic = $request.action -eq 'enable'
            Save-State $state.phase
        } elseif ($request.action -in 'check', 'install') {
            Invoke-Update $request.action $request.commit $false
        } else {
            Save-State 'expired'
        }
        [IO.File]::Delete($requestPath)
    } elseif ($state.automatic -and $now.Hour -eq 3 -and $now.Minute -eq 0 -and $state.lastDay -ne $today) {
        $state.lastDay = $today
        Invoke-Update 'install' $null $true
    }
}

if ($MyInvocation.InvocationName -eq '.') { return }
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
if (([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run the updater under a non-administrator account.'
}
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'never'
$env:CI = 'true'
$remote = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'origin.txt')).Trim()
if ($remote -cnotmatch '^https://gitea\.do4u\.cn/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
    throw 'Expected a trusted Gitea HTTPS origin without embedded credentials.'
}
$installedDll = 'C:\tools\NextTodo\backend\NextTodo.Api.dll'
$cache = Join-Path $PSScriptRoot 'repository.git'
$statePath = Join-Path $PSScriptRoot 'state.json'
$requestPath = Join-Path $PSScriptRoot 'inbox\request.json'
$lock = [IO.File]::Open((Join-Path $PSScriptRoot 'worker.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    $state = Read-WorkerState
    $state.current = Get-Revision $installedDll
    if ($state.phase -in 'checking', 'building', 'deploying') {
        [IO.File]::Delete($requestPath)
        Complete-Update 'interrupted' $state.activeAutomatic
    } else {
        Save-State $state.phase
    }
    while ($true) {
        if ([IO.File]::Exists($requestPath) -or $state.automatic) {
            Invoke-Tick (Get-Date) *>> (Join-Path $PSScriptRoot 'worker.log')
        }
        Start-Sleep -Seconds 3
    }
} finally {
    $lock.Dispose()
}
