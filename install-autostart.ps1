# At every Windows login: start the assistant (minimised) and the ` hotkey that shows/hides it.
# Run:  powershell -ExecutionPolicy Bypass -File install-autostart.ps1
# Prefer Ctrl+` instead of plain `:  ... -File install-autostart.ps1 -Key ctrl-backtick
param([ValidateSet('backtick', 'ctrl-backtick')] [string] $Key = 'backtick')

$startup = [Environment]::GetFolderPath('Startup')
$shell = New-Object -ComObject WScript.Shell

$s = $shell.CreateShortcut((Join-Path $startup 'My Personal Assistant.lnk'))
$s.TargetPath = Join-Path $PSScriptRoot 'start.bat'
$s.WorkingDirectory = $PSScriptRoot
$s.WindowStyle = 7  # minimised
$s.Save()

$h = $shell.CreateShortcut((Join-Path $startup 'My Personal Assistant Hotkey.lnk'))
$h.TargetPath = 'powershell.exe'
$h.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot 'hotkey.ps1')`" -Key $Key"
$h.WorkingDirectory = $PSScriptRoot
$h.WindowStyle = 7
$h.Save()

# Keep-alive: starts Pip again if it stopped or froze (see install-keepalive.ps1).
& (Join-Path $PSScriptRoot 'install-keepalive.ps1')

Write-Host "Done. At login the assistant starts minimised, and pressing $(if ($Key -eq 'backtick') { '`' } else { 'Ctrl+`' }) shows/hides it."
Write-Host "To undo, run remove-autostart.ps1"
