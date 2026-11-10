// Entry point. Opens the terminal app (Pip + your assistant).
// Without an interactive terminal (e.g. logs redirected), it runs headless and just prints logs.
import { claimInstance } from "./instance.js";

// Run React (the screen) in its normal mode, not developer mode. Developer mode records a timing entry on every
// redraw (5 a second), which piled up to over a million and kept growing (found 2026-11-10). Set before the screen's
// code loads (it's imported further down). The clean-up below is a backstop in case anything still records them.
process.env.NODE_ENV ??= "production";
setInterval(() => {
  try {
    performance.clearMeasures();
    performance.clearMarks();
  } catch {}
}, 10 * 60_000).unref();

const other = claimInstance();
if (other) {
  // Exit code 0 so start.bat doesn't keep retrying.
  console.log(`\n  Pip is already running in another window (process ${other}).`);
  console.log("  Press ` (backtick) to bring it up. This window will close in a few seconds.\n");
  setTimeout(() => process.exit(0), 6000);
} else if (process.stdin.isTTY && process.stdout.isTTY) {
  const { capture } = await import("./console-capture.js");
  capture(); // keep log output from breaking the screen; see the Log view
  const { runTui } = await import("./tui.js");
  runTui();
} else {
  const { start, core, status } = await import("./core.js");
  const { noteExit } = await import("./uptime.js");
  // start.bat restarts the assistant (exit code 0 for "new window": the keep-alive starts it in a fresh window)
  core.on("fatal", (why) => (noteExit(String(why || "I restarted")), process.exit(status.exitCode ?? 1)));
  start();
}
