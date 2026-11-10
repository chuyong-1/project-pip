# Stops the assistant and its ` hotkey from starting at login.
$startup = [Environment]::GetFolderPath('Startup')
foreach ($name in 'My Personal Assistant.lnk', 'My Personal Assistant Hotkey.lnk') {
    $p = Join-Path $startup $name
    if (Test-Path $p) { Remove-Item $p; Write-Host "Removed $name" }
}
if (Get-ScheduledTask -TaskName 'Pip keep-alive' -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName 'Pip keep-alive' -Confirm:$false
    Write-Host 'Removed the Pip keep-alive task (Pip will no longer be started again by itself)'
}
Write-Host 'Autostart removed. (A hotkey helper that is already running stops at your next sign-out.)'
