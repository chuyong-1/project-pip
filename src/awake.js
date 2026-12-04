// The laptop stays awake while jobs run (owner's choice, 2026-11-12: "Awake while jobs run": remote work stopped
// whenever Windows put the laptop to sleep). A small hidden PowerShell asks Windows not to sleep (the same request a
// video player makes) and lets go as soon as the last job ends, when Pip stops, or if Pip dies (it checks Pip is still
// there every 30 s). The screen can still turn off, and closing the lid still sleeps unless that's changed in
// Windows' own power settings. Nothing here changes a setting. PIP_KEEP_AWAKE=0 turns it off.
import { spawn } from "child_process";
import { killTree } from "./kill.js";
import { setting } from "./settings.js";

let child = null;
let spawner = spawn; // tests

// ES_CONTINUOUS | ES_SYSTEM_REQUIRED (0x80000001): "don't sleep while this runs". Cleared when the process ends.
export const holdScript = (parentPid) => `
$sig = '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
$k = Add-Type -MemberDefinition $sig -Name PipAwake -Namespace Pip -PassThru
while (Get-Process -Id ${Number(parentPid)} -ErrorAction SilentlyContinue) {
  [void]$k::SetThreadExecutionState([uint32]2147483649)
  Start-Sleep -Seconds 30
}`;

export function keepAwake(on) {
  if (process.platform !== "win32" || !setting("PIP_KEEP_AWAKE")) return false;
  if (on && !child) {
    try {
      child = spawner("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", holdScript(process.pid)], { windowsHide: true, stdio: "ignore" });
      child.on?.("exit", () => (child = null));
      child.on?.("error", () => (child = null));
    } catch {
      child = null;
    }
  } else if (!on && child) {
    try {
      killTree(child);
    } catch {}
    child = null;
  }
  return Boolean(child);
}

export const isAwakeHeld = () => Boolean(child);
export const __setSpawner = (fn) => (spawner = fn);
process.on?.("exit", () => keepAwake(false));
