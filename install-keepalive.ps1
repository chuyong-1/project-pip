# Sets up the "Pip keep-alive" scheduled task (owner's choice, 2026-11-10: "Always come back"): every 3 minutes,
# keepalive.ps1 starts Pip again if it isn't running, or restarts it if it froze. Only /quit (or Ctrl+C twice) in Pip's
# screen keeps it off. Runs as you, no admin rights; conhost --headless keeps the check from flashing a window.
# Run:  powershell -ExecutionPolicy Bypass -File install-keepalive.ps1      Undo: remove-autostart.ps1
$keep = Join-Path $PSScriptRoot 'keepalive.ps1'
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$keep`"" -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 3)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'Pip keep-alive' -Description 'Starts Pip again if it stopped or froze (keepalive.ps1). /quit in Pip keeps it off.' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Write-Host "Pip keep-alive is on: every 3 minutes Windows checks Pip is running and starts it if not. /quit in Pip keeps it off."
