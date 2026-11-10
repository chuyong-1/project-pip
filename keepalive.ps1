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
$st = [ordered]@{ lastRun = 0; strikes = 0; starts = @() }
if (Test-Path $statePath) {
    try {
        $j = Get-Content $statePath -Raw | ConvertFrom-Json
        $st.lastRun = [double] $j.lastRun
        $st.strikes = [int] $j.strikes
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
$launcher = Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" | Where-Object { $_.CommandLine -like "*$root*start.bat*" }
if ($launcher) { if ($DryRun) { Write-Output 'start.bat is already bringing it back' }; Save; exit }

$st.starts = @($st.starts | Where-Object { $now - $_ -lt 3600000 })
if ($st.starts.Count -ge 4) {
    if ($st.starts.Count -eq 4) { Note 'Pip has been started 4 times this hour and keeps stopping. Leaving it off; check data\assistant.log.' }
    $st.starts += $now # count it once, so the note above is written only once an hour
    Save
    exit
}
$st.starts += $now
Note 'Pip wasn''t running: starting it.'
if (-not $DryRun) { Start-Process -FilePath (Join-Path $root 'start.bat') -WorkingDirectory $root -WindowStyle Minimized }
Save
