$ErrorActionPreference = 'Stop'
$dest = Join-Path $env:LOCALAPPDATA 'Programs\NFAHub'
foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) { $l = Join-Path $dir 'NFA Hub.lnk'; if (Test-Path $l) { Remove-Item $l -Force } }
if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
Write-Output 'Программа удалена. Настройки в AppData и данные в LocalAppData оставлены — удали их вручную, если нужно.'
