// Starting things on the owner's screen after a job: a file or folder it named, a script in its own window, Python.
// What may be opened or run is decided in src/seals.js (openRequested / runRequested); this file only starts it.
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { HOME, runArgs } from "./seals.js";

// Python for Codex jobs: inside Codex's sandbox only the real python.exe works ("py" can't see the install and
// "python3" is a Microsoft Store shortcut); real miss 2026-11-10: a job said "Windows blocked Python" and didn't test.
let pythonPath;
export function findPython() {
  if (pythonPath !== undefined) return pythonPath;
  pythonPath = null;
  const base = path.join(process.env.LOCALAPPDATA || path.join(HOME, "AppData", "Local"), "Programs", "Python");
  try {
    const v = fs.readdirSync(base).filter((d) => /^Python3\d+$/i.test(d)).sort((a, b) => Number(b.slice(7)) - Number(a.slice(7)));
    for (const d of v) if (fs.existsSync(path.join(base, d, "python.exe"))) return (pythonPath = path.join(base, d, "python.exe"));
  } catch {}
  return pythonPath;
}
export const pythonNote = () =>
  findPython()
    ? `- Python is installed: run it as plain \`python\` (${findPython()}). Don't use \`py\` or \`python3\`: they don't work in
  your sandbox. To test something that waits for typing (a terminal game), pipe the input in, e.g.
  "1\`n4\`n2\`n5\`n3\`nn" | python game.py`
    : "";

// A .py runs with Python itself (real miss, 2026-11-13: job #19 "opened" tic_tac_toe.py, but this laptop has no app
// set for .py files, so Windows only asked which app to use). Built as one command line, because cmd /k needs the
// outer quotes around "python" "file" kept exactly (cmd drops the first and last quote).
export function pyCommand(p, py = findPython()) {
  return py ? `/c start "" cmd /k ""${py}" "${p}""` : null;
}
export const runForOwner = (p) => {
  const py = /\.pyw?$/i.test(p) ? pyCommand(p) : null;
  const opts = { cwd: path.dirname(p), windowsHide: true, detached: true, stdio: "ignore" };
  const child = py ? spawn("cmd", [py], { ...opts, windowsVerbatimArguments: true }) : spawn("cmd", runArgs(p), opts);
  child.on("error", (e) => console.log(`Couldn't run ${path.basename(p)} for you: ${e?.message || e}`)).unref();
};

export const openForOwner = (p) => (/\.pyw?$/i.test(p) && findPython() ? runForOwner(p) : spawn("cmd", ["/c", "start", "", p], { cwd: path.dirname(p), windowsHide: true, detached: true, stdio: "ignore" }).on("error", (e) => console.log(`Couldn't open ${path.basename(p)} for you: ${e?.message || e}`)).unref());
