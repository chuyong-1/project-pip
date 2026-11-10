// A Windows notification on the laptop when WhatsApp has been down for 15+ minutes (plan step 6, 2026-11-10).
// Pip can't warn you on WhatsApp when WhatsApp is what's broken. The text is Pip's own (never anyone's message), and
// it's shown at most once per outage and once an hour.
import { spawn } from "child_process";

export const DOWN_WARN_MS = 15 * 60_000;
const MIN_GAP_MS = 60 * 60_000;

// Pure: given how long WhatsApp has been down and when we last warned, should we warn now?
export function shouldWarnDown({ whatsapp, downSince, warnedThisOutage, lastWarnAt }, now = Date.now()) {
  if (whatsapp === "ready" || !downSince || warnedThisOutage) return false;
  if (now - downSince < DOWN_WARN_MS) return false;
  return !lastWarnAt || now - lastWarnAt >= MIN_GAP_MS;
}

// A balloon notification through Windows' own tools (no extra programs). Fire and forget; never throws.
export function showPopup(title, text) {
  if (process.platform !== "win32") return false;
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const script = [
    "Add-Type -AssemblyName System.Windows.Forms",
    "Add-Type -AssemblyName System.Drawing",
    "$n = New-Object System.Windows.Forms.NotifyIcon",
    "$n.Icon = [System.Drawing.SystemIcons]::Warning",
    `$n.Text = ${q(title)}`,
    "$n.Visible = $true",
    `$n.ShowBalloonTip(15000, ${q(title)}, ${q(text)}, [System.Windows.Forms.ToolTipIcon]::Warning)`,
    "Start-Sleep -Seconds 16",
    "$n.Dispose()",
  ].join("; ");
  try {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export const downText = (status, minutes) =>
  `WhatsApp has been ${status === "qr" ? "waiting to be linked (scan the code in Pip's window)" : status} for ${minutes} minutes, so Pip can't reach your phone. Reminders are kept and will be sent when it's back. Check Pip's window.`;
