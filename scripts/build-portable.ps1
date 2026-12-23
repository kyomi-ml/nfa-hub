$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Stage = Join-Path $Root 'build\portable-app'
$Zip = Join-Path $Root 'build\payload.zip'
$OutDir = Join-Path $Root 'dist'
$Exe = Join-Path $OutDir 'NFA-Hub.exe'
New-Item -ItemType Directory -Force (Join-Path $Root 'build') | Out-Null
New-Item -ItemType Directory -Force $OutDir | Out-Null
if (Test-Path $Stage) { Remove-Item -LiteralPath $Stage -Recurse -Force }
New-Item -ItemType Directory -Force $Stage | Out-Null
Copy-Item (Join-Path $Root 'src') (Join-Path $Stage 'src') -Recurse
New-Item -ItemType Directory -Force (Join-Path $Stage 'web') | Out-Null
Copy-Item (Join-Path $Root 'web\dist') (Join-Path $Stage 'web\dist') -Recurse
Copy-Item (Join-Path $Root 'package.json') (Join-Path $Stage 'package.json')
Copy-Item (Join-Path $Root 'README.md') (Join-Path $Stage 'README.md')
Copy-Item (Join-Path $Root '.env.example') (Join-Path $Stage '.env.example')
Copy-Item (Join-Path $Root 'start-local.bat') (Join-Path $Stage 'start-local.bat')
Copy-Item (Join-Path $Root 'run-hidden.bat') (Join-Path $Stage 'run-hidden.bat')
Copy-Item (Join-Path $env:ProgramFiles 'nodejs\node.exe') (Join-Path $Stage 'node.exe')
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$tray = Join-Path $OutDir 'NFA-Hub-tray.exe'
& $csc /nologo /target:winexe /out:$tray /win32icon:"$(Join-Path $Root 'assets\app.ico')" /r:System.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll (Join-Path $PSScriptRoot 'tray-launcher.cs')
if ($LASTEXITCODE -ne 0) { throw 'tray csc failed' }
Copy-Item $tray (Join-Path $Stage 'NFA-Hub-tray.exe')
$app = Join-Path $OutDir 'NFA-Hub-App.exe'
& $csc /nologo /target:winexe /out:$app /win32icon:"$(Join-Path $Root 'assets\app.ico')" /r:System.dll /r:System.Windows.Forms.dll (Join-Path $PSScriptRoot 'app-launcher.cs')
if ($LASTEXITCODE -ne 0) { throw 'app launcher csc failed' }
if (Test-Path $Zip) { Remove-Item -LiteralPath $Zip -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($Stage, $Zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)
$launcher = Join-Path $Root 'build\launcher.exe'
& $csc /nologo /target:winexe /out:$launcher /win32icon:"$(Join-Path $Root 'assets\app.ico')" /r:System.dll /r:System.Core.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll (Join-Path $PSScriptRoot 'portable-launcher.cs')
if ($LASTEXITCODE -ne 0) { throw 'csc failed' }
$lb = [System.IO.File]::ReadAllBytes($launcher)
$zb = [System.IO.File]::ReadAllBytes($Zip)
$stream = [System.IO.File]::Create($Exe)
$stream.Write($lb, 0, $lb.Length)
$stream.Write($zb, 0, $zb.Length)
$lenBytes = [BitConverter]::GetBytes([int64]$zb.Length)
$stream.Write($lenBytes, 0, 8)
$stream.Close()
$size = (Get-Item $Exe).Length
Write-Output ('Built ' + $Exe + ' (' + [math]::Round($size/1MB,1) + ' MB); payload ' + [math]::Round($zb.Length/1MB,1) + ' MB')