#Requires -Version 5.1
[CmdletBinding(DefaultParameterSetName = 'Credential')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Credential')]
    [PSCredential]$Credential,
    [Parameter(Mandatory, ParameterSetName = 'CurrentUser')]
    [switch]$CurrentUser,
    [Parameter(Mandatory, ParameterSetName = 'Check')]
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
$taskName = 'NextTodo Update Worker'
$root = 'C:\tools\NextTodo\updater'
try {
    $task = Get-ScheduledTask -TaskPath '\' | Where-Object TaskName -eq $taskName
} catch {
    if (!$CheckOnly) { throw }
    Write-Warning "Cannot query Task Scheduler for $taskName. $($_.Exception.Message)"
    return
}
if ($CheckOnly) {
    if (!$task) {
        Write-Warning "$taskName was not found. Check Task Scheduler if already installed."
        if (Test-Path -LiteralPath "$root\update-worker.ps1") {
            Write-Warning "Existing worker files found in $root. Check the task and files before reinstalling."
        } else {
            Write-Host 'First setup: prepare the account, updater\inbox and permissions per Deploy\README.md.'
            Write-Host 'From the repository root in Windows PowerShell, choose one after setup:'
            Write-Host '  .\Deploy\install-update-worker.ps1 -CurrentUser  # At logon, no password'
            Write-Host '  .\Deploy\install-update-worker.ps1 -Credential (Get-Credential)  # Elevated, dedicated account at startup'
        }
        return
    }
    if ($task.State -ne 'Running') {
        Write-Warning "$taskName is $($task.State). Check Task Scheduler and the last run result."
        return
    }
    try {
        $state = [IO.File]::ReadAllText("$root\state.json") | ConvertFrom-Json
        if ($state.channel -isnot [string] -or $state.channel -cnotin 'master', 'Dev') {
            throw 'Missing or invalid channel in state.json. Check the installed worker version.'
        }
        # Match the API's sharing violation probe without creating a missing lock.
        try {
            $probe = [IO.File]::Open("$root\worker.lock", 'Open', 'Read', 'ReadWrite')
            $probe.Dispose()
            Write-Warning "$taskName is running but worker.lock is not held."
        } catch [IO.IOException] {
            if (($_.Exception.HResult -band 0xffff) -ne 32) { throw }
            Write-Host "$taskName is running ($($state.channel)). Verify API access at /admin/updates."
        }
    } catch {
        Write-Warning "Cannot verify $taskName in $root. $($_.Exception.Message)"
    }
    return
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]$identity
if (!$CurrentUser -and (!$Credential -or !$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))) {
    throw 'Run the dedicated account installation in an elevated PowerShell window with -Credential.'
}
if ($task) {
    throw 'Task already registered. Do not overwrite an existing worker.'
}
$origin = & git -C $PSScriptRoot remote get-url origin
if ($LASTEXITCODE -ne 0 -or $origin -cnotmatch '^https://gitea\.do4u\.cn/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
    throw 'Expected a trusted Gitea HTTPS origin without embedded credentials.'
}
if (!(Test-Path -LiteralPath "$root\inbox" -PathType Container)) {
    throw 'Prepare updater and inbox permissions first. See Deploy/README.md.'
}
foreach ($name in 'update-worker.ps1', 'upgrade.ps1', 'version.cjs', 'origin.txt') {
    if (Test-Path -LiteralPath "$root\$name") { throw "Already exists: $root\$name" }
}
foreach ($name in 'update-worker.ps1', 'upgrade.ps1', 'version.cjs') {
    [IO.File]::Copy((Join-Path $PSScriptRoot $name), "$root\$name")
}
[IO.File]::WriteAllText("$root\origin.txt", $origin)
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -WorkingDirectory $root -Argument (
    '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "' + $root + '\update-worker.ps1"')
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
if ($CurrentUser) {
    $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null
} else {
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -RunLevel Limited -User $Credential.UserName -Password $Credential.GetNetworkCredential().Password | Out-Null
}
Start-ScheduledTask -TaskName $taskName
Write-Host 'Worker task registered. Check /admin/updates and confirm that Check for updates is available.'
