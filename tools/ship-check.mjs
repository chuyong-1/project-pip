// Runs before every restart of Pip (start.bat's loop). After "ship N" (a self-fix, src/dev.js) Pip restarts on the new code;
// if that code can't start, start.bat keeps starting it again. This counts those starts, and on the third one
// (two failed) puts back the version from before the self-fix with "git revert" (an undo commit: nothing is lost).
// Pip marks the update good as soon as WhatsApp connects (src/dev.js afterStart deletes data/dev-ship.json).
// Kept on purpose to plain Node and git, with nothing from src/: it must work even when src/ is broken.
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const root = process.env.PIP_OWN_FOLDER || path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // tests: a throwaway repo
const file = path.join(process.env.ASSISTANT_DATA_DIR || path.join(root, "data"), "dev-ship.json");
export const FAILED_STARTS = 2;

// What to do on this start: "none" (no ship waiting, or it was already undone), "count" (let it try), "rollback".
export function decide(ship) {
  if (!ship || ship.rolledBack) return "none";
  return (ship.starts || 0) + 1 > FAILED_STARTS ? "rollback" : "count";
}

function main() {
  let ship;
  try {
    ship = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return;
  }
  const what = decide(ship);
  if (what === "none") return;
  ship.starts = (ship.starts || 0) + 1;
  if (what === "rollback") {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    try {
      git("revert", "--no-edit", `${ship.prev}..${ship.sha}`);
      ship.rolledBack = true;
      ship.revertedAt = Date.now();
      console.log(`Pip: self-fix #${ship.id} kept Pip from starting, so it was undone (git revert). Starting the previous version.`);
    } catch (e) {
      try {
        git("revert", "--abort");
      } catch {}
      ship.rolledBack = false;
      ship.rollbackError = String(e?.stderr || e?.message || e).slice(0, 300);
      console.log(`Pip: couldn't undo self-fix #${ship.id} by itself: ${ship.rollbackError}`);
    }
  }
  fs.writeFileSync(file, JSON.stringify(ship, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.log(`Pip: ship check skipped (${e?.message || e}).`);
  }
}
