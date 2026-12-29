# Puts ffmpeg beside Orion. It comes straight from its Windows publisher and is checked against the checksum given there.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$env:PSModulePath = "$PSHOME\Modules"          # not the modules of a newer PowerShell that started the installer
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$address = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
$folder = Join-Path $PSScriptRoot 'ffmpeg'
if (Test-Path "$folder\ffprobe.exe") { exit 0 }

$work = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid())
try {
    New-Item -ItemType Directory $work | Out-Null
    Invoke-WebRequest $address -OutFile "$work\ffmpeg.zip" -UseBasicParsing
    Invoke-WebRequest "$address.sha256" -OutFile "$work\sha256.txt" -UseBasicParsing
    $expected = (Get-Content "$work\sha256.txt" -Raw).Trim().Split()[0]
    if ((Get-FileHash "$work\ffmpeg.zip" -Algorithm SHA256).Hash -ne $expected) { throw 'The download is damaged.' }
    Expand-Archive "$work\ffmpeg.zip" "$work\files"
    New-Item -ItemType Directory -Force $folder | Out-Null
    # ffprobe last: having it means everything is there
    foreach ($name in 'LICENSE', 'ffmpeg.exe', 'ffprobe.exe') {
        Get-ChildItem "$work\files" -Recurse -File -Filter $name | Select-Object -First 1 | Copy-Item -Destination $folder
    }
} catch {
    Write-Output "$_"
    exit 1
} finally {
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
