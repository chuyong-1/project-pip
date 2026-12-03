// Stopping a program Pip started, with everything it started in turn (review 2026-11-13). On Windows, child.kill()
// ends only that one process: when a Claude job hit its 30-minute limit, the builds, dev servers and scripts it had
// started kept running. taskkill /T ends the whole tree.
import { spawn } from "child_process";

export function killTree(child, { spawnFn = spawn, platform = process.platform } = {}) {
  if (!child) return;
  const plain = () => {
    try {
      child.kill();
    } catch {}
  };
  if (platform !== "win32" || !child.pid) return plain();
  spawnFn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on("error", plain);
}

// The same for a process known only by its id (a job saved before a restart).
export function killPid(pid, opts) {
  if (!pid) return;
  const kill = () => {
    try {
      process.kill(pid);
    } catch {}
  };
  killTree({ pid, kill }, opts);
}
