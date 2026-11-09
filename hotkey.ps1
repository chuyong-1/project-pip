# Press the backtick key (`) anywhere in Windows to show / hide your assistant. Starts it if it isn't running.
# Run hidden:  powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File hotkey.ps1
# Use Ctrl+` instead (so you can still type backticks):  ... -File hotkey.ps1 -Key ctrl-backtick
param([ValidateSet('backtick', 'ctrl-backtick')] [string] $Key = 'backtick')

$ErrorActionPreference = 'Stop'
$mutex = New-Object System.Threading.Mutex($false, 'Local\PipAssistantHotkey')
if (-not $mutex.WaitOne(0)) { exit } # already running

Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class PipHotkey {
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, uint mods, uint vk);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hWnd, uint min, uint max);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
    delegate bool EnumProc(IntPtr h, IntPtr p);

    [StructLayout(LayoutKind.Sequential)]
    public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }

    static IntPtr Find(string title) {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate (IntPtr h, IntPtr p) {
            if (!IsWindowVisible(h)) return true;
            var sb = new StringBuilder(512);
            GetWindowText(h, sb, 512);
            if (sb.ToString().StartsWith(title)) { found = h; return false; }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static void Run(uint mods, string title, string starter) {
        const uint MOD_NOREPEAT = 0x4000, VK_OEM_3 = 0xC0, WM_HOTKEY = 0x0312;
        if (!RegisterHotKey(IntPtr.Zero, 1, mods | MOD_NOREPEAT, VK_OEM_3))
            throw new Exception("Couldn't register the hotkey. Another program may already use it.");
        MSG msg;
        while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) {
            if (msg.message != WM_HOTKEY) continue;
            IntPtr w = Find(title);
            if (w == IntPtr.Zero) {
                Process.Start(new ProcessStartInfo(starter) { UseShellExecute = true, WorkingDirectory = System.IO.Path.GetDirectoryName(starter) });
            } else if (GetForegroundWindow() == w && !IsIconic(w)) {
                ShowWindow(w, 6);  // minimise
            } else {
                ShowWindow(w, 9);  // restore
                SetForegroundWindow(w);
            }
        }
    }
}
"@

$mods = if ($Key -eq 'ctrl-backtick') { 0x2 } else { 0x0 }
[PipHotkey]::Run($mods, 'Pip - My Assistant', (Join-Path $PSScriptRoot 'start.bat'))
