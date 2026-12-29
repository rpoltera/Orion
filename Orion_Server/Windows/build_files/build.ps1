# Makes dist\orion-server-setup.exe. Needs Node.js, Inno Setup 6, and Source_Code\build and Source_Code\node_modules made for Windows.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$winsw = @{ Address = 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe'; Sha256 = '05B82D46AD331CC16BDC00DE5C6332C1EF818DF8CEEFCD49C726553209B3A0DA' }
$app = Resolve-Path "$PSScriptRoot\..\..\..\Source_Code"
$staging = "$PSScriptRoot\staging"

Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory "$staging\App" | Out-Null
foreach ($part in 'server', 'build', 'assets', 'node_modules', 'package.json', 'LICENSE') { Copy-Item "$app\$part" "$staging\App" -Recurse }
Copy-Item "$PSScriptRoot\orion-service.xml", "$PSScriptRoot\service.ps1", "$PSScriptRoot\get-ffmpeg.ps1", "$PSScriptRoot\NOTICE.txt" $staging
Copy-Item "$app\assets\icon.ico" "$staging\orion.ico"
Copy-Item (Get-Command node.exe).Source $staging

Invoke-WebRequest $winsw.Address -OutFile "$staging\orion-service.exe" -UseBasicParsing
$found = (Get-FileHash "$staging\orion-service.exe" -Algorithm SHA256).Hash
if ($found -ne $winsw.Sha256) { throw "WinSW is not the file this was made for: $found" }

$version = (Get-Content "$app\server\version.json" -Raw | ConvertFrom-Json).version
& "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe" /Q "/DVersion=$version" "$PSScriptRoot\orion.iss"
if ($LASTEXITCODE -ne 0) { throw 'The installer could not be made.' }
