# Switches off QuickEdit for the console window this runs in (Pip's window only, not a Windows setting).
# Why: in a classic console window with QuickEdit on, one click or a text selection pauses whatever runs inside until
# you press Esc. Pip froze like that for 15+ minutes on 2026-11-10 (no WhatsApp replies, no restarts). start.bat runs
# this before Pip starts. Harmless in Windows Terminal, which doesn't pause on selection.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -Namespace PipConsole -Name Mode -MemberDefinition @"
[DllImport("kernel32.dll")] public static extern System.IntPtr GetStdHandle(int nStdHandle);
[DllImport("kernel32.dll")] public static extern bool GetConsoleMode(System.IntPtr h, out uint mode);
[DllImport("kernel32.dll")] public static extern bool SetConsoleMode(System.IntPtr h, uint mode);
"@
$STD_INPUT = -10
$QUICK_EDIT = 0x40
$EXTENDED_FLAGS = 0x80 # needed for the QuickEdit change to stick
$h = [PipConsole.Mode]::GetStdHandle($STD_INPUT)
$mode = 0
if ([PipConsole.Mode]::GetConsoleMode($h, [ref] $mode)) {
    [void] [PipConsole.Mode]::SetConsoleMode($h, (($mode -band (-bnot $QUICK_EDIT)) -bor $EXTENDED_FLAGS))
}
