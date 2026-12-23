param([string]$Old, [string]$New, [string]$Built, [string]$Part, [string]$Arch = 'x64')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$releases = 'https://github.com/sisyphuslabs/doriterm/releases/download'
$work = Join-Path $env:RUNNER_TEMP 'probe'
$shots = Join-Path $env:GITHUB_WORKSPACE 'shots'
New-Item -ItemType Directory -Force $work, $shots | Out-Null
$clock = [Diagnostics.Stopwatch]::new()
# What the app passes when a person presses Restart to update.
$updateArguments = '--updated', '--force-run'
$env:DORITERM_UPDATES = 'off'
$unproven = 0
$folder = $null
$main = $null
# The app pins its storage to the folder of its first name (apps/desktop/src/config/storage.ts).
$settings = Join-Path $env:APPDATA 'doriface'
$shippedSettings = @()

function Get-Setup([string]$version) {
  $name = "Doriterm-$version-$Arch-setup.exe"
  $file = Join-Path $work $name
  Invoke-WebRequest "$releases/v$version/$name" -OutFile $file
  $sums = (Invoke-WebRequest "$releases/v$version/SHA256SUMS.txt").Content
  if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
  $wanted = ($sums -split "`n" | Where-Object { $_.Trim().EndsWith($name) }).Trim().Split(' ')[0]
  if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $wanted) { throw "$name does not match its checksum" }
  return $file
}
Add-Type -Namespace Probe -Name User32 -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
[DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr window, int id);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr first, IntPtr second);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetDlgItemText(IntPtr window, int id, System.Text.StringBuilder text, int length);
[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr window);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, System.Text.StringBuilder text, int length);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr window, System.Text.StringBuilder text, int length);
'@
# The question with Retry (4) and Cancel (2), the installer's own window has neither.
function Find-Question {
  $window = [IntPtr]::Zero
  while ($true) {
    # $null would become an empty title here, and find nothing.
    $window = [Probe.User32]::FindWindowEx([IntPtr]::Zero, $window, '#32770', [NullString]::Value)
    if ($window -eq [IntPtr]::Zero) { return $null }
    if ([Probe.User32]::GetDlgItem($window, 4) -ne [IntPtr]::Zero -and [Probe.User32]::GetDlgItem($window, 2) -ne [IntPtr]::Zero) { return $window }
  }
}
function Get-Title($window) { $text = [Text.StringBuilder]::new(256); [void][Probe.User32]::GetWindowText($window, $text, 256); return $text.ToString() }
function Show-Windows {
  $window = [IntPtr]::Zero
  while (($window = [Probe.User32]::FindWindowEx([IntPtr]::Zero, $window, [NullString]::Value, [NullString]::Value)) -ne [IntPtr]::Zero) {
    $kind = [Text.StringBuilder]::new(256)
    [void][Probe.User32]::GetClassName($window, $kind, 256)
    $visible = [Probe.User32]::IsWindowVisible($window)
    if ($visible -or "$kind" -eq '#32770') { Write-Host "TOP WINDOW $kind '$(Get-Title $window)' visible $visible" }
  }
}
# Presses a button of the question; whether the press arrived, which closes that window.
function Send-Answer($window, [int]$button) {
  [void][Probe.User32]::PostMessage($window, 0x111, [IntPtr]$button, [IntPtr]::Zero)
  for ($i = 0; $i -lt 100; $i++) {
    if (-not [Probe.User32]::IsWindow($window)) { return $true }
    [Threading.Thread]::Sleep(50)
  }
  return $false
}
function Get-Settings { @(Get-ChildItem $settings -ErrorAction SilentlyContinue | ForEach-Object { $_.Name } | Sort-Object) }
function Test-Settings {
  if ($shippedSettings.Count -eq 0) { return 'MISSED: there were no settings to compare' }
  $marker = Join-Path $settings 'probe-marker.txt'
  $gone = @($shippedSettings | Where-Object { $_ -notin (Get-Settings) })
  if ((Test-Path $marker) -and (Get-Content $marker) -eq 'a setting of the person' -and $gone.Count -eq 0) { return "the settings are there: $($shippedSettings.Count) files and folders of the old version" }
  return "the settings CHANGED: marker $(Test-Path $marker), gone $($gone -join ' ')"
}
function Get-Version { if (Test-Path $main) { (Get-Item $main).VersionInfo.ProductVersion } else { 'GONE' } }
function Test-Uninstalling { $null -ne (Get-Process -Name 'old-uninstaller*', 'Un_*' -ErrorAction SilentlyContinue) }
function Stop-Tree([int]$id) { taskkill /PID $id /T /F 2>&1 | Out-Null }
function Stop-All {
  Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like "$folder\*" -or $_.Name -like 'Doriterm-*-setup.exe' -or $_.Name -like 'old-uninstaller*' } |
    ForEach-Object { Stop-Tree $_.ProcessId }
  Start-Sleep -Seconds 2
}
function Save-Screen([string]$name) {
  $titles = @(Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { "$($_.ProcessName): $($_.MainWindowTitle)" })
  Write-Host "WINDOWS ${name}: $(if ($titles) { $titles -join ' | ' } else { 'none' })"
  try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds
    $image = [Drawing.Bitmap]::new($bounds.Width, $bounds.Height)
    $graphics = [Drawing.Graphics]::FromImage($image)
    $graphics.CopyFromScreen($bounds.Location, [Drawing.Point]::Empty, $bounds.Size)
    $image.Save((Join-Path $shots "$name.png"))
  } catch { Write-Host "no screenshot: $_" }
}
function Show-Folder([string]$when) {
  $files = @(Get-ChildItem $folder -Recurse -File -ErrorAction SilentlyContinue)
  $size = [Math]::Round(($files | Measure-Object Length -Sum).Sum / 1MB)
  Write-Host "FOLDER ${when}: Doriterm.exe $(Get-Version), $($files.Count) files, $size MB"
  Get-ChildItem $folder -ErrorAction SilentlyContinue | Select-Object -First 40 | ForEach-Object {
    $length = if ($_.PSIsContainer) { (Get-ChildItem $_.FullName -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum } else { $_.Length }
    Write-Host "  $($_.Name) $([Math]::Round($length / 1KB)) KB"
  }
}
function Test-Starts([string]$name) {
  if (-not (Test-Path $main)) { return 'does not start: there is no Doriterm.exe' }
  $app = Start-Process $main -ArgumentList '--remote-debugging-port=9333' -PassThru
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    $pages = $null
    try { $pages = Invoke-RestMethod 'http://127.0.0.1:9333/json/list' -TimeoutSec 2 } catch { $pages = $null }
    if ($pages | Where-Object { $_.url -like 'app://*' }) {
      Start-Sleep -Seconds 4
      Save-Screen "$name-start"
      Stop-All
      return 'starts: its page loaded'
    }
    if ($app.HasExited) { return "does not start: it ended with code $($app.ExitCode)" }
  }
  Save-Screen "$name-start"
  Stop-All
  return 'does not start: no page within 60 s'
}
function Write-Result([string]$name, [string]$hit) {
  $line = "RESULT $name | break: $hit | Doriterm.exe $(Get-Version) | $(Test-Starts $name)"
  Write-Host $line
  Add-Content $env:GITHUB_STEP_SUMMARY "- $line"
  if ($hit -like 'MISSED*') { $script:unproven++ }
}
function Wait-Closed { for ($i = 0; $i -lt 40 -and (Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like "$folder\*" }); $i++) { Start-Sleep -Seconds 1 } }
# Uses the app as a person does: a setting, and a terminal that ran a command (probe-person.ts).
function Use-App([string]$mode, [string]$name) {
  $env:PROBE_SHOT = Join-Path $shots "$name-$mode"
  Push-Location (Join-Path $env:GITHUB_WORKSPACE 'apps/desktop')
  $lines = @(bun scripts/update-check/probe-person.ts $mode $main 2>&1 | ForEach-Object { "$_" })
  Pop-Location
  $answer = $lines | Where-Object { $_ -like 'PERSON*' } | Select-Object -Last 1
  if ($null -eq $answer) { $answer = "PERSON ${mode}: FAILED: $($lines | Select-Object -Last 3)" }
  Write-Host $answer
  Wait-Closed
  Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(hc|herdr)' } | ForEach-Object { Write-Host "CORE runs: $($_.Name), in the app's folder: $($_.ExecutablePath -like "$folder\*")" }
  return $answer
}
function Install-Old {
  if ($folder) { Stop-All; Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue }
  $setup = Start-Process $setupOld -ArgumentList '/S' -PassThru
  if (-not $setup.WaitForExit(600000)) { throw "installing $Old did not end" }
  $exe = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Programs') -Recurse -Depth 2 -Filter Doriterm.exe | Select-Object -First 1
  if ($null -eq $exe) { throw "$Old was not installed" }
  $script:folder = $exe.DirectoryName
  $script:main = $exe.FullName
  if (-not (Get-Version).StartsWith($Old)) { throw "expected $Old, found $(Get-Version)" }
  Show-Folder 'before'
}
function Wait-Setup($setup, [int]$minutes) {
  $clock.Restart()
  while (-not $setup.HasExited -and $clock.Elapsed.TotalMinutes -lt $minutes) { [Threading.Thread]::Sleep(50) }
  if ($setup.HasExited) { return "the installer ended with code $($setup.ExitCode)" }
  Stop-Tree $setup.Id
  return "the installer still waited after $minutes minutes and was ended"
}
function Repair([string]$name) {
  $setup = Start-Process $setupNew -PassThru
  $end = Wait-Setup $setup 6
  Start-Sleep -Seconds 5
  Stop-All
  Show-Folder "after the repair of $name"
  $kept = Test-Settings
  if ($kept -like 'MISSED*') { $script:unproven++ }
  $person = if (Test-Path $main) { Use-App 'check' "$name-repaired" } else { 'no app to ask' }
  Write-Result "$name-repaired" "none wanted; $New's installer run again by hand: $end; $kept; $person"
}


function Get-Text($window) { $text = [Text.StringBuilder]::new(1024); [void][Probe.User32]::GetDlgItemText($window, 0xFFFF, $text, 1024); return $text.ToString() }
function Find-Refusal {
  $window = [IntPtr]::Zero
  while (($window = [Probe.User32]::FindWindowEx([IntPtr]::Zero, $window, '#32770', [NullString]::Value)) -ne [IntPtr]::Zero) { if ((Get-Text $window) -like '*free space*') { return $window } }
  return $null
}
# The app's files by hash, what Windows has registered for it, and what lies beside it and in the temporary folder.
function Get-State {
  # With -Recurse a missing folder's name would be searched for in all of its parent.
  $files = @($(if (Test-Path $folder) { Get-ChildItem $folder -Recurse -File }) | Sort-Object FullName | ForEach-Object { "FILE $($_.FullName.Substring($folder.Length)) $((Get-FileHash $_.FullName -Algorithm SHA256).Hash)" })
  $keys = @(Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKCU:\Software' -ErrorAction SilentlyContinue | Where-Object { "$($_.GetValue('DisplayName'))$($_.GetValue('InstallLocation'))$($_.GetValue('ShortcutName'))" -like '*Doriterm*' } |
      ForEach-Object { $key = $_; $key.GetValueNames() | Sort-Object | ForEach-Object { "KEY $($key.PSChildName) $_ = $($key.GetValue($_))" } })
  $beside = @(Get-ChildItem (Split-Path $folder) | Sort-Object Name | ForEach-Object { "BESIDE $($_.Name)" })
  $links = @(Get-ChildItem ([Environment]::GetFolderPath('Desktop')), (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs') -Filter '*oriterm*' | Sort-Object FullName | ForEach-Object { "LINK $($_.Name)" })
  $temporary = @(Get-ChildItem $env:TEMP -Filter 'ns*.tmp' | Sort-Object Name | ForEach-Object { "TEMP $($_.Name)" })
  return $files + $keys + $beside + $links + $temporary
}
function Get-App { @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $main -and $_.CommandLine -notmatch '--type=' }) }

$setupOld = Get-Setup $Old
$setupNew = $Built
Write-Host "BUILT $(Split-Path $Built -Leaf), $([Math]::Round((Get-Item $Built).Length / 1MB)) MB"
$visible = @('--updated', '--force-run')
$silent = @('--updated', '/S', '--force-run')
$cases = @(
  @{ name = '500-visible'; free = 500; refused = $true; arguments = $visible },
  @{ name = '250-visible'; free = 250; refused = $true; arguments = $visible },
  @{ name = '500-silent-while-the-app-still-quits'; free = 500; refused = $true; arguments = $silent; quitting = $true },
  @{ name = '250-silent'; free = 250; refused = $true; arguments = $silent },
  @{ name = '500-silent-on-quit'; free = 500; refused = $true; arguments = @('--updated', '/S'); start = $false },
  @{ name = 'just-below-the-limit-visible'; limit = -8; refused = $true; arguments = $visible },
  @{ name = 'just-above-the-limit-visible'; limit = 25; refused = $false; arguments = $visible },
  @{ name = 'just-above-the-limit-silent'; limit = 25; refused = $false; arguments = $silent },
  @{ name = 'whole-disk-visible'; whole = $true; refused = $false; arguments = $visible },
  @{ name = 'whole-disk-silent'; whole = $true; refused = $false; arguments = $silent }
)
# "window" answers the question that matters most and has a machine of its own. The other part shows the window once as
# well, because only it names the limit.
$first = '500-visible', '250-visible'
$cases = @($cases | Where-Object { $_.name -eq '500-visible' -or ($_.name -in $first) -eq ($Part -eq 'window') })
Write-Host "CASES of ${Part}: $(($cases | ForEach-Object { $_.name }) -join ', ')"
$failed = 0
# What the installer itself says it needs, from the first message.
$needs = $null
Install-Old
$prepared = Use-App 'prepare' 'old'
foreach ($case in $cases) {
  $name = $case.name
  Write-Host "== $name"
  if (-not (Get-Version).StartsWith($Old)) { Install-Old }
  Stop-All
  $before = Get-State
  $problems = @()
  if ($case.limit) {
    if ($null -eq $needs) { $problems += 'MISSED: no message named the limit' }
    $case.free = [int]$needs + $case.limit
  }
  if ($case.quitting) { $app = Start-Process $main -PassThru; Start-Sleep -Seconds 8 }
  $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($folder))
  $filler = Join-Path $env:LOCALAPPDATA 'probe-filler.bin'
  if (-not $case.whole) {
    $stream = [IO.File]::Create($filler)
    $stream.SetLength([Math]::Max([long]0, [long]($drive.AvailableFreeSpace - $case.free * 1MB)))
    $stream.Close()
  }
  $start = [Math]::Round($drive.AvailableFreeSpace / 1MB)
  if (-not $case.whole -and [Math]::Abs($start - $case.free) -gt $(if ($case.limit) { 6 } else { 50 })) { $problems += "MISSED: $start MB were free" }
  $least = $start
  $said = $null
  try {
    $setup = Start-Process $setupNew -ArgumentList $case.arguments -PassThru
    [void]$setup.Handle
    $clock.Restart()
    while (-not $setup.HasExited -and $clock.Elapsed.TotalMinutes -lt 4) {
      $least = [Math]::Min($least, [Math]::Round($drive.AvailableFreeSpace / 1MB))
      if ($case.quitting -and $clock.Elapsed.TotalSeconds -gt 6 -and -not $app.HasExited) { Stop-Tree $app.Id }
      $window = Find-Refusal
      if ($null -ne $window -and $null -eq $said) {
        $said = Get-Text $window
        Write-Host "MESSAGE '$(Get-Title $window)': $said"
        if ($said -match 'needs (\d+) MB') { $needs = $Matches[1] }
        Save-Screen "$name-message"
        [void][Probe.User32]::PostMessage($window, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
      }
      [Threading.Thread]::Sleep(20)
    }
    $code = if ($setup.HasExited) { $setup.ExitCode } else { Stop-Tree $setup.Id; 'none, it did not end' }
    $came = $false
    for ($i = 0; $i -lt 30 -and -not $came; $i++) { $came = (Get-App).Count -gt 0; Start-Sleep -Seconds 1 }
    if ($came) { Start-Sleep -Seconds 8 }
    Save-Screen "$name-after"
    $stayed = (Get-App).Count -gt 0
  } finally { Remove-Item $filler -Force -ErrorAction SilentlyContinue }
  Stop-All
  Show-Folder 'after'
  $wantStart = $case.start -ne $false
  if ($came -ne $wantStart -or $stayed -ne $wantStart) { $problems += "the app came by itself: $came, and stayed: $stayed" }
  if ($case.refused) {
    $different = @(Compare-Object $before (Get-State) | ForEach-Object { "$($_.SideIndicator) $($_.InputObject)" })
    Write-Host "COMPARED $($before.Count) entries, $($different.Count) differ"
    $different | Select-Object -First 20 | ForEach-Object { Write-Host "  $_" }
    if ($different.Count -gt 0) { $problems += "$($different.Count) entries changed" }
    if ($code -ne 112) { $problems += "exit code $code" }
    if (-not (Get-Version).StartsWith($Old)) { $problems += "version $(Get-Version)" }
    if (($case.arguments -contains '/S') -ne ($null -eq $said)) { $problems += "message: $said" }
    if ($null -ne $said -and $said -notlike '*MB of free space on C:\*Nothing was changed.*') { $problems += "message: $said" }
  } else {
    if ($code -ne 0) { $problems += "exit code $code" }
    if ($null -ne $said) { $problems += 'it was refused' }
    if (-not (Get-Version).StartsWith($New)) { $problems += "version $(Get-Version)" }
  }
  $runs = Test-Starts $name
  if ($runs -notlike 'starts*') { $problems += $runs }
  $person = Use-App 'check' $name
  if ($person -notlike '*the setting is there*') { $problems += $person }
  $line = "RESULT $(if ($problems) { 'FAILED' } else { 'PASS' }) $name | $start MB free, $least MB at the lowest | exit code $code | $(Get-Version) | came by itself: $came | $runs | $person$(if ($problems) { " | PROBLEMS: $($problems -join '; ')" })"
  Write-Host $line
  Add-Content $env:GITHUB_STEP_SUMMARY "- $line"
  if ($problems) { $failed++ }
}
if ($Part -eq 'window') {
  if ($failed -gt 0) { throw "$failed case(s) failed" }
  exit 0
}
Write-Host '== what Windows says when no volume is known'
Add-Type -Namespace Probe -Name Kernel32 -MemberDefinition @'
[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern int GetVolumePathNameW(string folder, System.Text.StringBuilder volume, int length);
[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern int GetDiskFreeSpaceExW(string folder, out long free, IntPtr total, IntPtr all);
'@
# The installer takes an answer of 0 as "unknown" and goes on; any other answer would be another drive's number.
$free = [long]0
$answer = [Probe.Kernel32]::GetDiskFreeSpaceExW('', [ref]$free, [IntPtr]::Zero, [IntPtr]::Zero)
$line = "RESULT $(if ($answer -eq 0) { 'PASS' } else { 'FAILED' }) no-volume-is-unknown | the free space of '' : answer $answer, $free bytes"
Write-Host $line
Add-Content $env:GITHUB_STEP_SUMMARY "- $line"
if ($answer -ne 0) { $failed++ }
foreach ($path in "$folder\none\app", 'Q:\app', '\\nohost.invalid\share\app', '::odd??') {
  $volume = [Text.StringBuilder]::new(1024)
  $answer = [Probe.Kernel32]::GetVolumePathNameW($path, $volume, 1024)
  Write-Host "VOLUME of '$path': answer $answer, '$volume'"
}
Write-Host '== first installs, with no Doriterm on the machine'
# The first message names what a first install needs; the updates above need less.
$needs = $null
$firstInstalls = @(
  @{ name = 'first-install-500-visible'; free = 500; refused = $true; arguments = @() },
  @{ name = 'first-install-500-silent'; free = 500; refused = $true; arguments = @('/S') },
  @{ name = 'first-install-just-below-the-limit-silent'; limit = -8; refused = $true; arguments = @('/S') },
  @{ name = 'first-install-just-above-the-limit-silent'; limit = 25; refused = $false; arguments = @('/S') },
  @{ name = 'first-install-just-above-the-limit-visible'; limit = 25; refused = $false; arguments = @() }
)
foreach ($case in $firstInstalls) {
  $name = $case.name
  Write-Host "== $name"
  $problems = @()
  Stop-All
  $uninstaller = Get-ChildItem $folder -Filter 'Uninstall*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($uninstaller) { Start-Process $uninstaller.FullName -ArgumentList '/S' -Wait }
  for ($i = 0; $i -lt 60 -and ((Test-Path $folder) -or (Test-Uninstalling)); $i++) { Start-Sleep -Seconds 1 }
  if (Test-Path $folder) { $problems += 'MISSED: the old one was not uninstalled'; Remove-Item $folder -Recurse -Force }
  if ($case.limit) {
    if ($null -eq $needs) { $problems += 'MISSED: no message named the limit' }
    $case.free = [int]$needs + $case.limit
  }
  $before = Get-State
  $stream = [IO.File]::Create($filler)
  $stream.SetLength([Math]::Max([long]0, [long]($drive.AvailableFreeSpace - $case.free * 1MB)))
  $stream.Close()
  $start = [Math]::Round($drive.AvailableFreeSpace / 1MB)
  if ([Math]::Abs($start - $case.free) -gt $(if ($case.limit) { 6 } else { 50 })) { $problems += "MISSED: $start MB were free" }
  $said = $null
  try {
    $setup = if ($case.arguments) { Start-Process $setupNew -ArgumentList $case.arguments -PassThru } else { Start-Process $setupNew -PassThru }
    [void]$setup.Handle
    $clock.Restart()
    while (-not $setup.HasExited -and $clock.Elapsed.TotalMinutes -lt 4) {
      $window = Find-Refusal
      if ($null -ne $window -and $null -eq $said) {
        $said = Get-Text $window
        Write-Host "MESSAGE '$(Get-Title $window)': $said"
        if ($said -match 'needs (\d+) MB') { $needs = $Matches[1] }
        Save-Screen "$name-message"
        [void][Probe.User32]::PostMessage($window, 0x10, [IntPtr]::Zero, [IntPtr]::Zero)
      }
      [Threading.Thread]::Sleep(20)
    }
    $code = if ($setup.HasExited) { $setup.ExitCode } else { Stop-Tree $setup.Id; 'none, it did not end' }
  } finally { Remove-Item $filler -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 5
  Stop-All
  $left = Test-Path $folder
  if ($case.refused) {
    $different = @(Get-State | Where-Object { $_ -notin $before })
    $different | Select-Object -First 20 | ForEach-Object { Write-Host "  new: $_" }
    if ($code -ne 112) { $problems += "exit code $code" }
    if ($left -or $different.Count -gt 0) { $problems += "something is left: folder $left, $($different.Count) entries" }
    if (($case.arguments -contains '/S') -ne ($null -eq $said)) { $problems += "message: $said" }
    $end = 'nothing to start'
  } else {
    if ($code -ne 0) { $problems += "exit code $code" }
    if ($null -ne $said) { $problems += 'it was refused' }
    if (-not (Get-Version).StartsWith($New)) { $problems += "version $(Get-Version)" }
    $end = Test-Starts $name
    if ($end -notlike 'starts*') { $problems += $end }
  }
  $line = "RESULT $(if ($problems) { 'FAILED' } else { 'PASS' }) $name | needs $needs MB, $start MB free | exit code $code | a folder is there: $left | $(Get-Version) | $end$(if ($problems) { " | PROBLEMS: $($problems -join '; ')" })"
  Write-Host $line
  Add-Content $env:GITHUB_STEP_SUMMARY "- $line"
  if ($problems) { $failed++ }
}
if ($failed -gt 0) { throw "$failed case(s) failed" }
exit 0
