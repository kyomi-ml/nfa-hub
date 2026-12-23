param([string]$Path = 'dist\NFA-Hub.exe')
$ErrorActionPreference = 'Stop'
if (-not $env:WINDOWS_CERT_PFX_BASE64) { Write-Host 'WINDOWS_CERT_PFX_BASE64 is empty — skipping signing'; exit 0 }
$cert = Join-Path $env:RUNNER_TEMP 'nfa-hub-signing.pfx'
[IO.File]::WriteAllBytes($cert, [Convert]::FromBase64String($env:WINDOWS_CERT_PFX_BASE64))
$signtool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $signtool) { throw 'signtool.exe not found' }
foreach ($f in @($Path, (Join-Path (Split-Path $Path) 'NFA-Hub-App.exe'), (Join-Path (Split-Path $Path) 'NFA-Hub-tray.exe')) + @(Get-ChildItem (Join-Path (Split-Path $Path) '*.msi') -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })) {
  if (Test-Path $f) { & $signtool.FullName sign /fd SHA256 /f $cert /p $env:WINDOWS_CERT_PASSWORD /tr 'http://timestamp.digicert.com' /td SHA256 $f; if ($LASTEXITCODE -ne 0) { throw "signtool failed for $f" } }
}
Remove-Item $cert -Force -ErrorAction SilentlyContinue
