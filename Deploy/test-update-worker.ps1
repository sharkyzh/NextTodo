#Requires -Version 5.1
# Simulate GitHub, DLL metadata and the service. Use real ZIPs, hashes and state files.
. (Join-Path $PSScriptRoot 'update-worker.ps1')
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Assert-True($condition, $message) {
    if (!$condition) { throw $message }
}

function New-Fixture($channel, $version, $commit, $product = "$version+$commit") {
    $dir = Join-Path $testRoot ([guid]::NewGuid().ToString())
    $source = Join-Path $dir 'package'
    [void][IO.Directory]::CreateDirectory("$source\backend")
    [void][IO.Directory]::CreateDirectory("$source\frontend")
    [IO.File]::WriteAllText("$source\backend\NextTodo.Api.dll", $product)
    [IO.File]::WriteAllText("$source\frontend\index.html", 'NextTodo')
    [IO.File]::WriteAllLines("$source\manifest.env", @(
        'APP_NAME=NextTodo', 'CONFIGURATION=Release', 'COMPONENT=All', 'TARGET=windows-x64', "VERSION=$version"
    ))
    [IO.File]::WriteAllText("$source\version.json", (@{ version = $version } | ConvertTo-Json))
    $file = "nexttodo-v$version-20261218-112233-444-windows-x64.zip"
    $zip = Join-Path $dir $file
    [IO.Compression.ZipFile]::CreateFromDirectory($source, $zip)
    $hash = (Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant()
    $size = (Get-Item -LiteralPath $zip).Length
    $manifest = @{
        app = 'NextTodo'; version = $version; channel = $channel; commit = $commit
        component = 'All'; target = 'windows-x64'; file = $file; sha256 = $hash; size = $size
    }
    [IO.File]::WriteAllText("$dir\manifest.json", ($manifest | ConvertTo-Json))
    $metaHash = (Get-FileHash -LiteralPath "$dir\manifest.json").Hash.ToLowerInvariant()
    $script:folders[$version] = $dir
    $script:tags["v$version"] = $commit
    return [pscustomobject]@{
        tag_name = "v$version"; draft = $false; prerelease = ($channel -ceq 'Dev')
        published_at = '2026-12-18T03:22:33Z'; body = 'Test release'
        assets = @(
            @{ name = ($file -replace 'windows-x64', 'linux-x64'); digest = "sha256:$hash"; state = 'uploaded'; size = $size },
            @{ name = 'manifest-linux-x64.json'; digest = "sha256:$metaHash"; state = 'uploaded'; size = 300 },
            @{ name = $file; digest = "sha256:$hash"; state = 'uploaded'; size = $size },
            @{ name = 'manifest.json'; digest = "sha256:$metaHash"; state = 'uploaded'; size = 300 }
        )
    }
}

$requestGitHub = ${function:Get-GitHubJson}
function Invoke-WebRequest {
    if (!$requestError) { throw 'Unexpected network request.' }
    throw $requestError
}
function Get-GitHubJson($path) {
    if ($requestError) { & $requestGitHub $path; return }
    if ($path -eq 'releases/latest') { $script:checks++; return $stable }
    if ($path -like 'releases?per_page=*') { $script:checks++; return $releases }
    if ($path -like 'git/ref/tags/*') {
        return @{ object = @{ type = 'commit'; sha = $tags[$path.Split('/')[-1]] } }
    }
    if ($path -like 'compare/*') {
        $status = if ($diverged) { 'diverged' } else { 'ahead' }
        return @{ status = $status; merge_base_commit = @{ sha = $state.current } }
    }
    throw "Unexpected request: $path"
}
function Get-ProductVersion($dll) { return [IO.File]::ReadAllText($dll) }
function Save-ReleaseAsset($name, $path) {
    $script:downloads++
    $script:lastWork = Split-Path -Parent $path
    if ($failDownload) { throw 'Simulated download failure.' }
    $source = Join-Path $folders[$state.latestVersion] $name
    if ($name -eq 'manifest.json') {
        [IO.File]::Copy($source, $path)
    } else {
        $inputFile = [IO.File]::OpenRead($source)
        try { Save-PackageStream $inputFile $path } finally { $inputFile.Dispose() }
        Assert-True ($state.progress.downloadedBytes -eq $state.release.size) 'ZIP byte count is incorrect.'
    }
    if ($name -eq $corrupt) { [IO.File]::AppendAllText($path, 'bad') }
}
function Install-Update($work) {
    $script:installs++
    if ($failInstall) { throw 'Simulated deployment failure.' }
    [IO.File]::Copy("$work\package\backend\NextTodo.Api.dll", $installedDll, $true)
}
function Send-Request($action, $commit = $state.latest, $age = 0, $channel = $state.channel, $sha256 = $state.release.sha256) {
    $request = @{ action = $action; channel = $channel; commit = $commit; sha256 = $sha256
        requestedAt = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - $age }
    [IO.File]::WriteAllText($requestPath, ($request | ConvertTo-Json))
    Invoke-Tick ([datetime]'2026-01-01 01:00')
    Assert-True (![IO.File]::Exists($requestPath)) 'Request not consumed.'
    $script:state = Read-WorkerState
}

$testRoot = Join-Path ([IO.Path]::GetTempPath()) ("NextTodo-test-" + [guid]::NewGuid())
$testRoot = (New-Item -ItemType Directory -Path $testRoot).FullName
try {
    $statePath = Join-Path $testRoot 'state.json'
    $requestPath = Join-Path $testRoot 'request.json'
    $installedDll = Join-Path $testRoot 'installed.dll'
    [IO.File]::WriteAllText($installedDll, ('0.9.0+' + 'a' * 40))
    $state = Read-WorkerState
    $state.release = @{ size = 4 }
    $state | Add-Member -NotePropertyName progress -NotePropertyValue ([pscustomobject]@{ downloadedBytes = 0 })
    $stream = [pscustomobject]@{ reads = 0 }
    $stream | Add-Member ScriptMethod Read {
        param($buffer, $offset, $length)
        $this.reads++
        if ($this.reads -eq 1) {
            Start-Sleep -Milliseconds 550
            return 2
        }
        if ($this.reads -eq 2) {
            $partial = Read-WorkerState
            Assert-True ($partial.phase -eq 'downloading' -and $partial.progress.downloadedBytes -eq 2) 'Missing partial progress.'
            return 2
        }
        return 0
    }
    Save-PackageStream $stream "$testRoot\partial.zip"
    Assert-True ($state.progress.downloadedBytes -eq 4) 'Final bytes not counted.'
    $oversized = [IO.MemoryStream]::new([byte[]](1,2,3,4,5))
    try {
        Save-PackageStream $oversized "$testRoot\oversized.zip"
        throw 'Oversized download accepted.'
    } catch {
        if ($_.Exception.Message -ne 'Package exceeds the published size.') { throw }
    } finally {
        $oversized.Dispose()
    }
    $state.release = $null
    $state.progress = $null
    Save-State 'idle'
    $downloads = $installs = $checks = 0
    $folders = @{}
    $tags = @{}
    $three = [datetime]'2026-01-02 03:00'
    Invoke-Tick $three
    Assert-True ($state.channel -ceq 'master' -and $checks -eq 0) 'Expected stable, manual by default.'
    Send-Request 'check'
    Assert-True ($state.phase -eq 'noRelease') 'Missing release treated as an update.'
    $reset = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 120
    $headers = @{ 'X-RateLimit-Remaining' = '0'; 'X-RateLimit-Limit' = '60'; 'X-RateLimit-Reset' = "$reset" }
    $requestError = [Exception]::new('Private error text')
    $requestError | Add-Member NoteProperty Response ([pscustomobject]@{ StatusCode = 403; Headers = $headers })
    $log = Send-Request 'check' 3>&1 | Out-String
    $issue = $state.history[0].checkError
    Assert-True ($state.phase -eq 'checkFailed' -and $issue.code -eq 'rateLimit' -and $issue.limit -eq 60 -and $issue.retryAt -eq $reset) 'GitHub quota not reported.'
    Assert-True ($log -match 'GET releases/latest HTTP=403' -and $log -match 'remaining=0' -and $log -notmatch 'Private') 'Missing or unsafe diagnostics.'
    $headers['X-RateLimit-Remaining'] = '42'
    Send-Request 'check'
    $issue = $state.history[0].checkError
    Assert-True ($issue.code -eq 'forbidden' -and !$issue.retryAt) 'Ordinary 403 treated as a rate limit.'
    $headers['Retry-After'] = '30'
    Send-Request 'check'
    $issue = $state.history[0].checkError
    Assert-True ($issue.code -eq 'throttled' -and [Math]::Abs($issue.retryAt - $state.history[0].at - 30) -le 1) 'Retry-After ignored.'
    $requestError = [Net.WebException]::new('timeout', [Net.WebExceptionStatus]::Timeout)
    Send-Request 'check'
    Assert-True ($state.history[0].checkError.code -eq 'timeout') 'Timeout not reported.'
    $requestError = [Exception]::new('Private error text')
    $response = [pscustomobject]@{ StatusCode = 403; Headers = @{ 'X-RateLimit-Reset' = 'bad' } }
    $response | Add-Member ScriptMethod GetResponseStream {
        return [IO.MemoryStream]::new([Text.Encoding]::UTF8.GetBytes('{"message":"API rate limit exceeded for 192.0.2.1"}'))
    }
    $requestError | Add-Member NoteProperty Response $response
    $log = Send-Request 'check' 3>&1 | Out-String
    $issue = $state.history[0].checkError
    Assert-True ($issue.code -eq 'rateLimit' -and !$issue.retryAt -and !$issue.limit) 'Missing headers should not manufacture a reset or quota.'
    Assert-True ($log -notmatch '192.0.2.1' -and [IO.File]::ReadAllText($statePath) -notmatch '192.0.2.1') 'Private GitHub response leaked.'
    $response.StatusCode = 401
    Send-Request 'check'
    Assert-True ($state.history[0].checkError.code -eq 'unauthorized') 'Authentication failure not reported.'
    $response.StatusCode = 503
    Send-Request 'check'
    Assert-True ($state.history[0].checkError.code -eq 'unavailable') 'GitHub outage not reported.'
    $requestError = [Net.WebException]::new('DNS', [Net.WebExceptionStatus]::NameResolutionFailure)
    Send-Request 'check'
    Assert-True ($state.history[0].checkError.code -eq 'network') 'Connection failure not reported.'
    $requestError = $null
    $stable = New-Fixture 'master' '0.9.1' ('b' * 40)
    $stable.assets = @()
    Send-Request 'check'
    Assert-True ($state.history[0].checkError.code -eq 'asset') 'Missing release assets not reported.'
    $stable = New-Fixture 'master' '1.0.0' ('b' * 40)
    Send-Request 'check'
    Assert-True ($state.history[-1].checkError.retryAt -eq $reset) 'Check error history lost after retry.'
    Assert-True ($state.phase -eq 'available' -and $state.latestVersion -eq '1.0.0' -and $downloads -eq 0) 'Check must only fetch metadata.'
    Assert-True ($state.release.file -clike '*-windows-x64.zip') 'Expected the Windows package in a multi-platform release.'
    Send-Request 'install' -age 150
    Assert-True ($state.phase -eq 'expired') 'Expired request accepted.'
    Send-Request 'install' -sha256 ('a' * 64)
    Assert-True ($state.phase -eq 'changed' -and $downloads -eq 0) 'Unconfirmed digest downloaded.'
    Send-Request 'install' ('c' * 40)
    Assert-True ($state.phase -eq 'changed' -and $downloads -eq 0) 'Unconfirmed commit downloaded.'
    $failDownload = $true
    Send-Request 'install'
    Assert-True ($state.phase -eq 'downloadFailed' -and !$installs -and ![IO.Directory]::Exists($lastWork)) 'Download failure not isolated.'
    $failDownload = $false
    foreach ($file in 'manifest.json', $state.release.file) {
        $corrupt = $file
        Send-Request 'install'
        Assert-True ($state.phase -eq 'verifyFailed' -and !$installs) 'Corrupt asset installed.'
    }
    $corrupt = $null
    $stable = New-Fixture 'master' '1.0.1' ('c' * 40) 'wrong-build'
    Send-Request 'check'
    Send-Request 'install'
    Assert-True ($state.phase -eq 'verifyFailed' -and !$installs) 'Incorrect DLL installed.'
    $stable = New-Fixture 'master' '1.0.2' ('d' * 40)
    Send-Request 'check'
    $failInstall = $true
    Send-Request 'install'
    Assert-True ($state.phase -eq 'deployFailed' -and $state.current -ne $state.latest) 'Failed deployment marked installed.'
    Assert-True ($state.progress.downloadedBytes -eq $state.release.size) 'Download progress lost on failure.'
    Send-Request 'check'
    Assert-True ($null -eq $state.progress) 'Previous installation progress leaked into a new check.'
    $failInstall = $false
    Send-Request 'install'
    Assert-True ($state.phase -eq 'success' -and $installs -eq 2 -and ![IO.Directory]::Exists($lastWork)) 'Manual install failed.'
    Send-Request 'enable'
    Send-Request 'channel' -channel 'DEV'
    Assert-True ($state.channel -ceq 'master' -and $state.phase -eq 'expired') 'Invalid channel accepted.'
    $draft = New-Fixture 'Dev' '2.0.0-beta.1' ('e' * 40)
    $draft.draft = $true
    $releases = @($draft, $stable,
        (New-Fixture 'Dev' '1.1.0-beta.9' ('e' * 40)),
        (New-Fixture 'Dev' '1.1.0-beta.10' ('f' * 40)))
    Send-Request 'channel' -channel 'Dev'
    Assert-True ($state.latestVersion -eq '1.1.0-beta.10' -and $state.automatic) 'Incorrect Beta selected.'
    Send-Request 'install' -channel 'master'
    Assert-True ($state.phase -eq 'expired' -and $installs -eq 2) 'Stale channel request installed.'
    $before = $checks
    Invoke-Tick ($three.AddMinutes(-1))
    Assert-True ($checks -eq $before) 'Early automatic check.'
    Invoke-Tick $three
    Invoke-Tick ($three.AddSeconds(10))
    Assert-True ($checks -eq ($before + 1) -and $state.phase -eq 'success' -and $installs -eq 3) 'Expected one automatic install.'
    Assert-True ($state.history[0].automatic -and $state.history[0].channel -ceq 'Dev') 'Missing Beta update history.'
    Invoke-Tick ($three.AddDays(1))
    Assert-True ($state.phase -eq 'current' -and $installs -eq 3) 'Repeated installation.'
    Send-Request 'channel' -channel 'master'
    Assert-True ($state.phase -eq 'notForward') 'Older version accepted.'
    $stable = New-Fixture 'master' '1.1.0' ('1' * 40)
    $diverged = $true
    Send-Request 'install'
    Assert-True ($state.phase -eq 'notForward' -and $installs -eq 3) 'Divergent version installed.'
    $stable = New-Fixture 'master' '1.1.0' ('f' * 40)
    Send-Request 'check'
    Assert-True ($state.phase -eq 'available') 'Stable promotion at the same commit hidden.'
    Send-Request 'disable'
    Invoke-Tick ($three.AddDays(2))
    Assert-True ($installs -eq 3) 'Disable ignored.'
    $state.PSObject.Properties.Remove('source')
    Save-State 'available'
    $state = Read-WorkerState
    Assert-True (!$state.latest -and !$state.release -and $state.history.Count -gt 0) 'Legacy candidate reused or history lost.'
    Write-Host 'Updater checks passed.'
} finally {
    if ((Split-Path -Leaf $testRoot) -match '^NextTodo-test-[0-9a-f-]{36}$') {
        Remove-Item -LiteralPath $testRoot -Recurse -Force
    }
}
