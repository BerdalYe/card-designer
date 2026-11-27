<#
  Builds the installer:   dist\CardDesigner-<version>.msi

  Steps (run from anywhere):
    1. cd app ; npm install                (once)
    2. powershell -File installer\build.ps1

  The script packages the app (tools\package.js), downloads the WiX Toolset into installer\.tools on
  the first run (needs the .NET SDK and internet), and compiles installer\Package.wxs.
#>
$ErrorActionPreference = 'Stop'
$repo    = Split-Path $PSScriptRoot -Parent
$app     = Join-Path $repo 'app'
$tools   = Join-Path $PSScriptRoot '.tools'
$version = (Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json).version
$source  = Join-Path $repo 'dist\Card Designer-win32-x64'
$msi     = Join-Path $repo "dist\CardDesigner-$version.msi"

# keep every download inside the project folder
$env:DOTNET_CLI_HOME = Join-Path $tools 'dotnet-home'
$env:NUGET_PACKAGES  = Join-Path $tools 'nuget'
$env:DOTNET_NOLOGO = '1'; $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'; $env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE = '1'

Write-Host '1/3  Packaging the app...'
Push-Location $app
node ..\tools\package.js
if ($LASTEXITCODE) { throw 'packaging failed' }
Pop-Location

Write-Host '2/3  Getting the WiX Toolset (first run only)...'
$wix = Join-Path $tools 'wix.exe'
if (-not (Test-Path $wix)) {
    dotnet tool install wix --version 5.0.2 --tool-path $tools
    if ($LASTEXITCODE) { throw 'could not install WiX' }
}
Push-Location $PSScriptRoot
if (-not (Test-Path (Join-Path $PSScriptRoot '.wix\extensions'))) {
    & $wix extension add WixToolset.UI.wixext/5.0.2
    if ($LASTEXITCODE) { throw 'could not add the WiX UI extension' }
}

Write-Host "3/3  Building $msi ..."
& $wix build Package.wxs -ext WixToolset.UI.wixext -arch x64 -d "SourceDir=$source" -o $msi
if ($LASTEXITCODE) { throw 'MSI build failed' }
Pop-Location
Write-Host ''
Write-Host ("Done: {0}  ({1:N1} MB)" -f $msi, ((Get-Item $msi).Length / 1MB))
