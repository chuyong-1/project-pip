// One Pip at a time. Two copies can't share the WhatsApp login (the second one fails with
// "The browser is already running"), so a second copy just says so and closes.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { DATA_DIR } from "./store.js";

const LOCK = path.join(DATA_DIR, "pip.lock");

// Is that process id a running Node process (so not a stale lock whose id Windows gave to another program)?
function isPip(pid) {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if (e.code !== "EPERM") return false;
  }
  if (process.platform !== "win32") return true;
  try {
    const out = execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8", windowsHide: true, timeout: 5000 });
    return /^"node(\.exe)?"/im.test(out.trim());
  } catch {
    return true; // can't tell: safer to assume it's running than to break its WhatsApp session
  }
}

// Returns the other copy's process id if Pip is already running, otherwise takes the lock and returns 0.
export function claimInstance() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  try {
    const pid = Number(fs.readFileSync(LOCK, "utf8").trim());
    if (pid && pid !== process.pid && isPip(pid)) return pid;
  } catch {}
  fs.writeFileSync(LOCK, String(process.pid));
  process.on("exit", () => {
    try {
      if (fs.readFileSync(LOCK, "utf8").trim() === String(process.pid)) fs.rmSync(LOCK, { force: true });
    } catch {}
  });
  return 0;
}
