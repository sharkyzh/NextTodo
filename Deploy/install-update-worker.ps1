#Requires -Version 5.1
#Requires -RunAsAdministrator
param(
    [Parameter(Mandatory)]
    [PSCredential]$Credential
)

$ErrorActionPreference = 'Stop'
$taskName = 'NextTodo Update Worker'
$root = 'C:\tools\NextTodo\updater'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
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
    '-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "' + $root + '\update-worker.ps1"')
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -RunLevel Limited -User $Credential.UserName -Password $Credential.GetNetworkCredential().Password | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host 'Worker task registered. Check /admin/updates and confirm that Check for updates is available.'
