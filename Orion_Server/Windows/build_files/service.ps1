# The Windows service of Orion:  service.ps1 install | stop | remove
param([Parameter(Mandatory)][ValidateSet('install', 'stop', 'remove')][string]$Do)
$ErrorActionPreference = 'Stop'
$env:PSModulePath = "$PSHOME\Modules"          # not the modules of a newer PowerShell that started the installer
$service = 'Orion'
$data = Join-Path $env:ProgramData 'Orion'
$program = Join-Path $PSScriptRoot 'orion-service.exe'
# An account with few rights: it reads what every user of this computer may read.
$account = 'NT AUTHORITY\LocalService'
$ports = 3001, 3010

function Test-Installed { [bool](Get-Service $service -ErrorAction SilentlyContinue) }
function Stop-Orion { if (Test-Installed) { Stop-Service $service -Force } }
function Invoke-Checked([string]$Name, [string[]]$Words) {
    & $Name @Words | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "$Name $($Words[0]) failed with $LASTEXITCODE" }
}

function Install-Orion {
    New-Item -ItemType Directory -Force (Join-Path $data 'logs') | Out-Null
    # The accounts of the viewers are in here: only administrators, Windows and Orion may read it.
    Invoke-Checked icacls.exe @($data, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-19:(OI)(CI)M', '/Q')
    if (-not (Test-Installed)) {
        Invoke-Checked $program @('install')
        Invoke-Checked sc.exe @('config', $service, 'obj=', $account)      # only at first: the owner may choose another
    }
    Remove-NetFirewallRule -Name $service -ErrorAction SilentlyContinue
    New-NetFirewallRule -Name $service -DisplayName 'Orion Media Server' -Direction Inbound -Protocol TCP -LocalPort $ports -Profile Private, Domain -Action Allow | Out-Null
    Start-Service $service
}

function Remove-Orion {
    Stop-Orion
    if (Test-Installed) { Invoke-Checked $program @('uninstall') }
    Remove-NetFirewallRule -Name $service -ErrorAction SilentlyContinue
}

try {
    switch ($Do) { 'install' { Install-Orion } 'stop' { Stop-Orion } 'remove' { Remove-Orion } }
} catch {
    Write-Output "$_"
    exit 1
}
