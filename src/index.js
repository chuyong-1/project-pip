// Entry point. Opens the terminal app (Pip + your assistant).
// Without an interactive terminal (e.g. logs redirected), it runs headless and just prints logs.
import { claimInstance } from "./instance.js";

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
  const { start, core } = await import("./core.js");
  core.on("fatal", () => process.exit(1)); // start.bat restarts the assistant
  start();
}
