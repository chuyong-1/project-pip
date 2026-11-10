# Keeps Pip on (owner's choice, 2026-11-10: "Always come back"). Run every 3 minutes by the "Pip keep-alive"
# scheduled task (install-autostart.ps1 sets it up, remove-autostart.ps1 removes it). Each run:
#   - Pip stopped on purpose (/quit, or Ctrl+C twice, in Pip's screen: data\stopped.flag) -> leave it off.
#   - Pip isn't running -> start start.bat (minimised). At most 4 starts an hour, so a Pip that can't start never loops.
#   - Pip is running but its heartbeat (data\heartbeat.json, written every 30 s) is over 10 minutes old on two runs in
#     a row -> it's frozen: end it, and start.bat brings it straight back. Runs after the laptop slept don't count.
# Only Pip itself is ever ended: the process in data\pip.lock, checked to be node running src\index.js.
param([switch] $DryRun) # -DryRun: say what it would do, change nothing (for tests)

$ErrorActionPreference = 'SilentlyContinue'
$root = $PSScriptRoot
$data = Join-Path $root 'data'
$log = Join-Path $data 'keepalive.log'
function Note([string] $m) {
    Add-Content -Path $log -Value "$(Get-Date -Format s) $m" -Encoding utf8
    if ($DryRun) { Write-Output $m }
}
if (-not (Test-Path $data)) { exit }
if (Test-Path (Join-Path $data 'stopped.flag')) { if ($DryRun) { Write-Output 'stopped on purpose: leaving it off' }; exit }

$statePath = Join-Path $data 'keepalive.json'
$st = [ordered]@{ lastRun = 0; strikes = 0; launcherWait = 0; starts = @() }
if (Test-Path $statePath) {
    try {
        $j = Get-Content $statePath -Raw | ConvertFrom-Json
        $st.lastRun = [double] $j.lastRun
        $st.strikes = [int] $j.strikes
        $st.launcherWait = [int] $j.launcherWait
        $st.starts = @($j.starts | ForEach-Object { [double] $_ })
    } catch {}
}
$now = [double] [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$sinceLastRun = $now - $st.lastRun # long gap = the laptop was asleep or off, so a stale heartbeat proves nothing
$st.lastRun = $now
function Save { $st | ConvertTo-Json | Set-Content -Path $statePath -Encoding utf8 }

# Is Pip running? The process in pip.lock, if it's node running src\index.js.
$pipPid = 0
try { $pipPid = [int] (Get-Content (Join-Path $data 'pip.lock') -Raw).Trim() } catch {}
$proc = $null
if ($pipPid) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$pipPid" | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'src[\\/]index\.js' }
}

if ($proc) {
    $st.launcherWait = 0
    $beat = $null
    try { $beat = Get-Content (Join-Path $data 'heartbeat.json') -Raw | ConvertFrom-Json } catch {}
    $age = if ($beat.at) { $now - [double] $beat.at } else { 0 }
    if ($age -gt 10 * 60000 -and $sinceLastRun -lt 6 * 60000 -and [int] $beat.pid -eq $pipPid) { $st.strikes++ } else { $st.strikes = 0 }
    if ($st.strikes -ge 2) {
        Note "Pip (process $pipPid) hasn't checked in for $([math]::Round($age / 60000)) min: it's frozen, restarting it."
        if (-not $DryRun) { & taskkill.exe /pid $pipPid /T /F | Out-Null } # start.bat sees it stop and starts it again
        $st.strikes = 0
    } elseif ($DryRun) { Write-Output 'running fine' }
    Save
    exit
}
$st.strikes = 0

# Not running. If start.bat is already open it's about to start Pip again (it waits 10 s after a crash): leave it.
$launcher = @(Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -like "*$root*start.bat*" })
if ($launcher.Count) {
    # Normally start.bat brings Pip back within ~10 s. Still no Pip on the next check means its window is stuck (real
    # miss, 2026-11-10: a text selection in the window paused start.bat itself), so close that window and start afresh.
    $st.launcherWait = [int] $st.launcherWait + 1
    if ($st.launcherWait -lt 2) {
        if ($DryRun) { Write-Output 'start.bat is already bringing it back' }
        Save
        exit
    }
    Note "start.bat has been open without Pip for two checks: its window is stuck, closing it to start afresh."
    if (-not $DryRun) { foreach ($l in $launcher) { & taskkill.exe /pid $l.ProcessId /T /F | Out-Null } }
}
$st.launcherWait = 0

$st.starts = @($st.starts | Where-Object { $now - $_ -lt 3600000 })
if ($st.starts.Count -ge 4) {
    if ($st.starts.Count -eq 4) { Note 'Pip has been started 4 times this hour and keeps stopping. Leaving it off; check data\assistant.log.' }
    $st.starts += $now # count it once, so the note above is written only once an hour
    Save
    exit
}
$st.starts += $now
$lastSeen = ''
try {
    $b = Get-Content (Join-Path $data 'heartbeat.json') -Raw | ConvertFrom-Json
    if ([double] $b.at -gt 0) {
        $lastSeen = " (last sign of life $([DateTimeOffset]::FromUnixTimeMilliseconds([long] $b.at).LocalDateTime.ToString('HH:mm:ss', [Globalization.CultureInfo]::InvariantCulture)))"
    }
} catch {}
Note "Pip wasn't running$lastSeen`: starting it."
if (-not $DryRun) {
    $bat = Join-Path $root 'start.bat'
    # Started by Explorer, like a double-click: Pip isn't part of this scheduled task (Windows can end a task's
    # processes when the task ends), and it opens in Windows Terminal, which shows Pip's emoji and drawing characters.
    # (Started through WMI it landed in the classic console, where they all showed as "?": real miss, 2026-11-10.)
    Start-Process -FilePath explorer.exe -ArgumentList "`"$bat`""
    $started = $false
    for ($i = 0; $i -lt 20 -and -not $started; $i++) {
        Start-Sleep -Milliseconds 500
        $started = [bool] (Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -like "*$root*start.bat*" })
    }
    if (-not $started) {
        # Backup: WMI (classic console window, minimised, still outside this task).
        Note "Explorer didn't start Pip; starting it in a classic console window instead."
        $si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16] 7 }
        $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = "cmd.exe /c `"`"$bat`"`""; CurrentDirectory = $root; ProcessStartupInformation = $si }
        if ($r.ReturnValue -ne 0) {
            Note "Couldn't start Pip through WMI either (code $($r.ReturnValue)); starting it directly."
            Start-Process -FilePath $bat -WorkingDirectory $root -WindowStyle Minimized
        }
    }
}
Save
