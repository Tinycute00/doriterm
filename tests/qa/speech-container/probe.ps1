# Runs inside the container. Exit 2: the runtime is there, so the machine proves nothing. Otherwise start.mjs's exit code.
$names = "msvcp140.dll", "vcruntime140.dll", "vcruntime140_1.dll"
$os = Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion"
"$($os.ProductName) $($os.InstallationType) build $($os.CurrentBuildNumber).$($os.UBR)"
$found = @()
$folders = @("$env:windir\System32", "$env:windir\SysWOW64") + @($env:Path -split ";" | Where-Object { $_ })
foreach ($folder in ($folders | Sort-Object -Unique)) {
  foreach ($name in $names) {
    $file = Join-Path $folder $name
    $there = Test-Path -LiteralPath $file
    if ($there) { $found += $file }
    if ($there -or $folder -match "System32$|SysWOW64$") { "$file present: $there" }
  }
}
"PATH folders read: $(@($env:Path -split ';' | Where-Object { $_ }).Count)"
"anywhere on C: (C:\t is the folder under test):"
$all = @(cmd /c "dir /s /b /a C:\msvcp140.dll C:\vcruntime140.dll C:\vcruntime140_1.dll 2>nul")
if ($all) { $all | ForEach-Object { "  $_" } } else { "  none" }
if ($found) { "RUNTIME PRESENT, this machine proves nothing"; exit 2 }
"node $(& C:\t\node.exe --version)"
& C:\t\node.exe C:\t\start.mjs C:\t\speech.node
exit $LASTEXITCODE
