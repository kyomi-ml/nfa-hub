$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Root = Split-Path -Parent $PSScriptRoot
$wix = Join-Path $Root 'build\wix314'
if (-not (Test-Path (Join-Path $wix 'candle.exe'))) {
  $zip = Join-Path $Root 'build\wix314.zip'
  New-Item -ItemType Directory -Force (Join-Path $Root 'build') | Out-Null
  Invoke-WebRequest -Uri 'https://github.com/wixtoolset/wix3/releases/download/wix3141rtm/wix314-binaries.zip' -OutFile $zip
  if (Test-Path $wix) { Remove-Item -LiteralPath $wix -Recurse -Force }
  New-Item -ItemType Directory -Force $wix | Out-Null
  tar.exe -xf $zip -C $wix
  if ($LASTEXITCODE -ne 0) { throw 'wix extract failed' }
  Remove-Item -LiteralPath $zip -Force
}
$version = (Get-Content (Join-Path $Root 'package.json') -Raw | ConvertFrom-Json).version
$msi = Join-Path $Root "dist\NFA-Hub-$version.msi"
$obj = Join-Path $Root 'build\nfa-hub.wixobj'
Push-Location $Root
try {
  Get-ChildItem (Join-Path $Root 'dist') -Filter 'NFA-Hub-*.msi' -ErrorAction SilentlyContinue | Remove-Item -Force
  Get-ChildItem (Join-Path $Root 'dist') -Filter 'NFA-Hub-*.wixpdb' -ErrorAction SilentlyContinue | Remove-Item -Force
  & (Join-Path $wix 'candle.exe') -arch x64 "-dProductVersion=$version" -out $obj 'installer\nfa-hub.wxs'
  if ($LASTEXITCODE -ne 0) { throw 'candle failed' }
  & (Join-Path $wix 'light.exe') -b $Root -sice:ICE69 -sice:ICE91 -out $msi $obj
  if ($LASTEXITCODE -ne 0) { throw 'light failed' }
  Write-Output ('Built ' + $msi + ' (' + [math]::Round((Get-Item $msi).Length / 1MB, 1) + ' MB)')
} finally { Pop-Location }
