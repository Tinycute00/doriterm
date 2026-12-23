# Installs the published app and copies its dictation addon: install.ps1 <version> <x64|arm64> <folder>
param([string]$Version, [string]$Arch, [string]$Into)
$ErrorActionPreference = "Stop"
$name = "Doriterm-$Version-$Arch-setup.exe"
$setup = Join-Path $env:RUNNER_TEMP $name
curl.exe -fsSL -o $setup "$env:RELEASES/v$Version/$name"
if ($LASTEXITCODE -ne 0) { throw "download of $name failed" }
$line = (curl.exe -fsSL "$env:RELEASES/v$Version/SHA256SUMS.txt") | Where-Object { $_ -match "[ *]$([regex]::Escape($name))$" }
$expected = ($line -split "\s+")[0]
$hash = (Get-FileHash $setup).Hash.ToLower()
if (-not $expected -or $hash -ne $expected) { throw "$name is not the published file" }
"v$Version $Arch installer sha256 $hash, as published"
$done = Start-Process $setup -ArgumentList "/S" -Wait -PassThru
if ($done.ExitCode -ne 0) { throw "installer exit $($done.ExitCode)" }
$app = "$env:LOCALAPPDATA\Programs\@dorifacedesktop"
$installed = (Get-Item "$app\Doriterm.exe").VersionInfo.ProductVersion
if (-not "$installed".StartsWith($Version)) { throw "installed is $installed, not $Version" }
New-Item -ItemType Directory $Into | Out-Null
Copy-Item -LiteralPath "$app\resources\native\speech.node" $Into
"v$Version installed ($installed), speech.node sha256 $((Get-FileHash "$Into\speech.node").Hash.ToLower())"
