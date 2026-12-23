param([string]$Source = (Join-Path $PSScriptRoot '..\dist\NFA-Hub.exe'))
$ErrorActionPreference = 'Stop'
$Source = (Resolve-Path $Source).Path
$dest = Join-Path $env:LOCALAPPDATA 'Programs\NFAHub'
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item $Source (Join-Path $dest 'NFA-Hub.exe') -Force
$tray = Join-Path (Split-Path $Source) 'NFA-Hub-tray.exe'
if (Test-Path $tray) { Copy-Item $tray (Join-Path $dest 'NFA-Hub-tray.exe') -Force }
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'NFA Hub.lnk'))
$lnk.TargetPath = Join-Path $dest 'NFA-Hub.exe'
$lnk.WorkingDirectory = $dest
$lnk.IconLocation = (Join-Path $dest 'NFA-Hub.exe') + ',0'
$lnk.Description = 'NFA Hub — локальный радар'
$lnk.Save()
$desk = $ws.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'NFA Hub.lnk'))
$desk.TargetPath = Join-Path $dest 'NFA-Hub.exe'
$desk.WorkingDirectory = $dest
$desk.IconLocation = (Join-Path $dest 'NFA-Hub.exe') + ',0'
$desk.Save()
Write-Output ('Установлено в ' + $dest); Write-Output 'Ярлыки созданы в меню Пуск и на рабочем столе.'
