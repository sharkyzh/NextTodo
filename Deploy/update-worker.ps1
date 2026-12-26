#Requires -Version 5.1
# Run as a dedicated non-administrator outside the web service.
$ErrorActionPreference = 'Stop'

function Read-WorkerState {
    if (![IO.File]::Exists($statePath)) {
        return [pscustomobject]@{
            phase = 'idle'; channel = 'master'; current = $null; latest = $null; latestVersion = $null; checkedAt = $null
            source = 'github'; release = $null; automatic = $false; activeAutomatic = $false; lastDay = $null; history = @()
        }
    }
    $saved = [IO.File]::ReadAllText($statePath) | ConvertFrom-Json
    if ($saved.source -cne 'github') {
        $saved | Add-Member -NotePropertyName source -NotePropertyValue 'github' -Force
        $saved | Add-Member -NotePropertyName release -NotePropertyValue $null -Force
        $saved | Add-Member -NotePropertyName latestVersion -NotePropertyValue $null -Force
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

function Get-ProductVersion($dll) {
    return [Diagnostics.FileVersionInfo]::GetVersionInfo($dll).ProductVersion
}

function Get-Revision($dll) {
    $version = Get-ProductVersion $dll
    if ($version -match '\+([0-9a-f]{40})$') { return $Matches[1] }
    return $null
}

function Get-InstalledVersion {
    return (Get-ProductVersion $installedDll).Split('+')[0]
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

function Complete-Update($result, $automatic, $checkError = $null) {
    $entry = [ordered]@{
        at = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        commit = $state.latest
        version = $state.latestVersion
        channel = $state.channel
        result = $result
        automatic = $automatic
    }
    if ($checkError) { $entry.checkError = $checkError }
    $state.history = @(@($entry) + $state.history | Select-Object -First 20)
    Save-State $result
}

$repository = 'sharkyzh/NextTodo'
$releaseRoot = "https://github.com/$repository/releases/download"
$activePhases = 'checking', 'downloading', 'verifying', 'deploying'

function Stop-UpdateCheck($code, $diagnostic, $limit = $null, $retryAt = $null) {
    $exception = [InvalidOperationException]::new("GitHub check failed ($code): $diagnostic")
    $exception.Data['checkError'] = @{ code = $code; limit = $limit; retryAt = $retryAt }
    throw $exception
}

function Stop-GitHubRequest($path, $failure) {
    $response = $failure.Exception.Response
    $status = [int]$response.StatusCode
    $headers = $response.Headers
    $code = 'unknown'
    $limit = $remaining = $reset = $retryAfter = $retryAt = $null
    if ($headers) {
        if ($headers['X-RateLimit-Limit'] -match '^[1-9]\d{0,8}$') { $limit = [int]$headers['X-RateLimit-Limit'] }
        if ($headers['X-RateLimit-Remaining'] -match '^\d{1,9}$') { $remaining = [int]$headers['X-RateLimit-Remaining'] }
        if ($headers['X-RateLimit-Reset'] -match '^\d{1,10}$') { $reset = [long]$headers['X-RateLimit-Reset'] }
        if ($headers['Retry-After'] -match '^\d{1,5}$') { $retryAfter = [int]$headers['Retry-After'] }
    }
    if ($status -in 403, 429) {
        # Use the body only for classification. It may contain the caller's IP.
        $detail = $failure.ErrorDetails.Message
        if (!$detail) {
            try {
                $reader = [IO.StreamReader]::new($response.GetResponseStream())
                try { $detail = $reader.ReadToEnd() } finally { $reader.Dispose() }
            } catch { $detail = '' }
        }
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        if ($remaining -eq 0 -or $detail -match 'API rate limit exceeded') {
            $code = 'rateLimit'
            if ($reset -gt $now -and $reset -le ($now + 86400)) { $retryAt = $reset }
        } elseif ($status -eq 429 -or $retryAfter -or $detail -match 'secondary rate limit|abuse detection') {
            $code = 'throttled'
        } else {
            $code = 'forbidden'
        }
        if ($retryAfter -and $retryAfter -le 86400) { $retryAt = $now + $retryAfter }
    } elseif ($status -eq 401) { $code = 'unauthorized' }
    elseif ($status -eq 408 -or $failure.Exception.Status -eq 'Timeout') { $code = 'timeout' }
    elseif ($status -ge 500) { $code = 'unavailable' }
    elseif (!$response -and $failure.Exception -is [Net.WebException]) { $code = 'network' }

    $diagnostic = "GET $path HTTP=$status transport=$($failure.Exception.Status) limit=$limit remaining=$remaining reset=$reset retryAfter=$retryAfter"
    if ($code -ne 'rateLimit') { $limit = $null }
    Stop-UpdateCheck $code $diagnostic $limit $retryAt
}

function Get-GitHubJson($path) {
    $headers = @{ Accept = 'application/vnd.github+json'; 'User-Agent' = 'NextTodo-Updater' }
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Headers $headers -TimeoutSec 30 -MaximumRedirection 0 -Uri "https://api.github.com/repos/$repository/$path"
    } catch {
        if ($path -eq 'releases/latest' -and $_.Exception.Response.StatusCode -eq 404) { return $null }
        Stop-GitHubRequest $path $_
    }
    try {
        $result = [Text.Encoding]::UTF8.GetString($response.RawContentStream.ToArray()) | ConvertFrom-Json
    } catch {
        Stop-UpdateCheck 'metadata' "GET $path returned invalid JSON."
    }
    return $result
}

function Get-ChannelRelease($channel) {
    if ($channel -ceq 'master') {
        $release = Get-GitHubJson 'releases/latest'
        if ($release -and !$release.draft -and !$release.prerelease -and $release.tag_name -cmatch '^v\d+\.\d+\.\d+$') {
            return $release
        }
        return $null
    }
    # GitHub lists newest releases first. Compare the numeric Beta suffix within
    # a page so a slower earlier workflow cannot displace a more recent push.
    $page = 1
    do {
        $items = @(Get-GitHubJson "releases?per_page=100&page=$page")
        $beta = $items | Where-Object {
            !$_.draft -and $_.prerelease -and $_.tag_name -cmatch '^v\d+\.\d+\.\d+-beta\.[1-9]\d*$'
        } | Sort-Object { [version]($_.tag_name.Substring(1).Replace('-beta.', '.')) } -Descending |
            Select-Object -First 1
        if ($beta) { return $beta }
        $page++
    } while ($items.Count -eq 100)
    return $null
}

function Get-ReleaseAsset($release, $pattern) {
    $assets = @($release.assets | Where-Object { $_.name -cmatch $pattern -and $_.state -eq 'uploaded' })
    if ($assets.Count -ne 1 -or $assets[0].size -le 0 -or $assets[0].digest -cnotmatch '^sha256:[0-9a-f]{64}$') {
        Stop-UpdateCheck 'asset' "Missing or ambiguous release asset or digest on $($release.tag_name) ($pattern)."
    }
    return $assets[0]
}

function Get-Candidate {
    $release = Get-ChannelRelease $state.channel
    if (!$release) { return $null }
    $tag = $release.tag_name
    $zip = Get-ReleaseAsset $release ("^nexttodo-" + [regex]::Escape($tag) + '-\d{8}-\d{6}-\d{3}-windows-x64\.zip$')
    $metadata = Get-ReleaseAsset $release '^manifest\.json$'
    $ref = Get-GitHubJson "git/ref/tags/$tag"
    if ($ref.object.type -ne 'commit' -or $ref.object.sha -cnotmatch '^[0-9a-f]{40}$') { Stop-UpdateCheck 'metadata' "Invalid release tag $tag." }
    $notes = [string]$release.body
    return [pscustomobject]@{
        version = $tag.Substring(1); commit = $ref.object.sha
        file = $zip.name; size = [long]$zip.size; sha256 = $zip.digest.Substring(7)
        manifestHash = $metadata.digest.Substring(7)
        publishedAt = ([DateTimeOffset]$release.published_at).ToUnixTimeSeconds()
        notes = $notes.Substring(0, [Math]::Min($notes.Length, 8000))
    }
}

function Test-ForwardRelease {
    $installed = (Get-InstalledVersion) -split '-beta\.'
    $next = $state.latestVersion -split '-beta\.'
    if ([version]$next[0] -lt [version]$installed[0]) { return $false }
    if ($next[0] -eq $installed[0] -and $next.Count -eq 2 -and $installed.Count -eq 2 -and [int]$next[1] -lt [int]$installed[1]) {
        return $false
    }
    if ($state.current -ceq $state.latest) { return $true }
    $comparison = Get-GitHubJson "compare/$($state.current)...$($state.latest)?per_page=1"
    return $comparison.status -eq 'ahead' -and $comparison.merge_base_commit.sha -ceq $state.current
}

function Save-PackageStream($stream, $path) {
    $output = [IO.File]::Open($path, 'CreateNew', 'Write')
    try {
        $buffer = New-Object byte[] 65536
        $timer = [Diagnostics.Stopwatch]::StartNew()
        while (($count = $stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
            if ($output.Position + $count -gt $state.release.size) { throw 'Package exceeds the published size.' }
            $output.Write($buffer, 0, $count)
            if ($timer.ElapsedMilliseconds -ge 500) {
                $state.progress.downloadedBytes = $output.Position
                Save-State 'downloading'
                $timer.Restart()
            }
        }
        $state.progress.downloadedBytes = $output.Position
    } finally {
        $output.Dispose()
    }
}

function Save-ReleaseAsset($name, $path) {
    # Only use fixed GitHub release URLs, never links from request files or notes.
    $url = "$releaseRoot/v$($state.latestVersion)/$name"
    if ($name -ceq 'manifest.json') {
        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $path -TimeoutSec 300 -MaximumRedirection 5
        return
    }
    $request = [Net.WebRequest]::CreateHttp($url)
    $request.UserAgent = 'NextTodo-Updater'
    $request.MaximumAutomaticRedirections = 5
    $request.Timeout = $request.ReadWriteTimeout = 300000
    $response = $request.GetResponse()
    try {
        Save-PackageStream $response.GetResponseStream() $path
    } finally {
        $response.Dispose()
    }
}

function Assert-Package($work) {
    $candidate = $state.release
    $metadata = Join-Path $work 'manifest.json'
    $zip = Join-Path $work 'release.zip'
    if ((Get-FileHash -LiteralPath $metadata -Algorithm SHA256).Hash -ne $candidate.manifestHash) {
        throw 'GitHub manifest digest mismatch.'
    }
    $info = [IO.File]::ReadAllText($metadata) | ConvertFrom-Json
    if ($info.app -cne 'NextTodo' -or $info.target -cne 'windows-x64' -or $info.component -cne 'All' -or
        $info.version -cne $state.latestVersion -or $info.channel -cne $state.channel -or $info.commit -cne $state.latest -or
        $info.file -cne $candidate.file -or $info.sha256 -cne $candidate.sha256 -or $info.size -ne $candidate.size) {
        throw 'Unexpected release manifest.'
    }
    if ((Get-Item -LiteralPath $zip).Length -ne $candidate.size -or
        (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $candidate.sha256) {
        throw 'GitHub package size or SHA256 mismatch.'
    }
    $package = Join-Path $work 'package'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $package)
    $lines = [IO.File]::ReadAllLines((Join-Path $package 'manifest.env'))
    foreach ($line in 'APP_NAME=NextTodo', 'CONFIGURATION=Release', 'COMPONENT=All', 'TARGET=windows-x64', "VERSION=$($state.latestVersion)") {
        if ($lines -cnotcontains $line) { throw "Invalid ZIP manifest. Expected $line" }
    }
    $version = [IO.File]::ReadAllText((Join-Path $package 'version.json')) | ConvertFrom-Json
    $dll = Join-Path $package 'backend\NextTodo.Api.dll'
    if ($version.version -cne $state.latestVersion -or !(Test-Path -LiteralPath "$package\frontend\index.html" -PathType Leaf) -or
        (Get-ProductVersion $dll) -cne "$($state.latestVersion)+$($state.latest)") {
        throw 'The packaged application does not match the release.'
    }
}

function Install-Update($work) {
    & (Join-Path $PSScriptRoot 'upgrade.ps1') -PackagePath (Join-Path $work 'package') -Delegated -ReportProgress {
        param($step, $recovery, $denied)
        if ($step) { $state.progress.step = $step }
        if ($recovery) { $state.progress.recovery = $recovery }
        if ($denied) { $state.progress.accessDenied = $true }
        Save-State 'deploying'
    }
}

function Invoke-Update($action, $commit, $automatic, $sha256) {
    $state.activeAutomatic = $automatic
    $state.current = Get-Revision $installedDll
    $state.latest = $null
    $state.latestVersion = $null
    $state.release = $null
    $state | Add-Member -NotePropertyName progress -Force -NotePropertyValue $null
    if ($action -eq 'install') {
        $state.progress = [pscustomobject]@{ downloadedBytes = 0; step = $null; recovery = $null; accessDenied = $false }
    }
    Save-State 'checking'
    $failure = 'checkFailed'
    $work = $null
    try {
        $candidate = Get-Candidate
        $state.checkedAt = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        if (!$candidate) { Save-State 'noRelease'; return }
        $state.release = $candidate
        $state.latestVersion = $candidate.version
        $state.latest = $candidate.commit
        if ($state.latest -eq $state.current -and $state.latestVersion -ceq (Get-InstalledVersion)) {
            Save-State 'current'
            return
        }
        if (!$state.current) { Save-State 'unknown'; return }
        if (!(Test-ForwardRelease)) { Save-State 'notForward'; return }
        if ($action -eq 'check') { Save-State 'available'; return }
        if (!$automatic -and ($commit -cne $state.latest -or $sha256 -cne $candidate.sha256)) {
            Save-State 'changed'
            return
        }
        $failure = 'downloadFailed'
        Save-State 'downloading'
        $workPath = Join-Path (Split-Path -Parent $statePath) ("download-" + [guid]::NewGuid())
        $work = (New-Item -ItemType Directory -Path $workPath).FullName
        Save-ReleaseAsset 'manifest.json' (Join-Path $work 'manifest.json')
        Save-ReleaseAsset $candidate.file (Join-Path $work 'release.zip')
        $failure = 'verifyFailed'
        Save-State 'verifying'
        Assert-Package $work
        if ((Get-Revision $installedDll) -cne $state.current) { throw 'Installation changed during download.' }
        $failure = 'deployFailed'
        Save-State 'deploying'
        Install-Update $work
        $state.progress.step = 'confirmVersion'
        Save-State 'deploying'
        $state.current = Get-Revision $installedDll
        if ($state.current -cne $state.latest -or (Get-InstalledVersion) -cne $state.latestVersion) {
            throw 'Unexpected installed version.'
        }
        Complete-Update 'success' $automatic
    } catch {
        $checkError = $_.Exception.Data['checkError']
        if ($failure -eq 'checkFailed' -and !$checkError) {
            Write-Warning "Update check failed at line $($_.InvocationInfo.ScriptLineNumber): $($_.Exception.GetType().Name)"
        } else {
            Write-Warning $_.Exception.Message
        }
        Complete-Update $failure $automatic $checkError
    } finally {
        if ($work -and $work -ceq $workPath -and [IO.Directory]::Exists($work)) {
            Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction Continue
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
            Invoke-Update $request.action $request.commit $false $request.sha256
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
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$installedDll = 'C:\tools\NextTodo\backend\NextTodo.Api.dll'
$statePath = Join-Path $PSScriptRoot 'state.json'
$requestPath = Join-Path $PSScriptRoot 'inbox\request.json'
$lock = [IO.File]::Open((Join-Path $PSScriptRoot 'worker.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    $state = Read-WorkerState
    $state.current = Get-Revision $installedDll
    if ($state.phase -in $activePhases -or $state.phase -eq 'building') {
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
