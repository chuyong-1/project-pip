// VS Code on the owner's screen: opening a project's whole folder, and showing a job's changes there as they're
// written (CLAUDE.md 2d). Pip opens it itself: a background job can't (its sandbox has no screen).
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { HOME } from "./seals.js";
import { topFolder } from "./projects.js";
import { setting } from "./settings.js";

// "vscode <folder or file>" as an open target: only inside your home folder, and it must exist.
const VSCODE = /^(?:vs ?code|code|visual studio code)\s*[:,-]?\s+(.+)$/i;
export function findVscode() {
  const local = path.join(process.env.LOCALAPPDATA || path.join(HOME, "AppData", "Local"), "Programs", "Microsoft VS Code", "bin", "code.cmd");
  return fs.existsSync(local) ? local : "code";
}
export function vscodeTarget(target) {
  const m = String(target || "").trim().match(VSCODE);
  if (!m) return null;
  const p = path.resolve(HOME, m[1].trim().replace(/^["']|["']$/g, ""));
  const rel = path.relative(HOME, p);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("I only open folders inside your user folder in VS Code");
  if (!fs.existsSync(p)) throw new Error(`there's no ${p}`);
  return p;
}
// VS Code always gets the project's whole folder (topFolder); a file opens inside that folder's window.
// The whole command goes to cmd as ONE quoted line ("/s /c" + verbatim): with separate arguments, cmd stripped the
// quotes when both VS Code's path and the folder had spaces, so "Desktop\Tic Tac Toe" never opened while Pip said it
// did (real miss, 2026-11-10). Resolves { ok, why } once VS Code's launcher answers, so failures are reported.
export function vscodeCommandLine(args, exe = findVscode()) {
  const q = (a) => `"${String(a).replace(/"/g, "")}"`;
  return `"${[exe, ...args].map(q).join(" ")}"`;
}
let launchVscode = (args) =>
  new Promise((resolve) => {
    let settled = false;
    let err = "";
    const done = (ok, why = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok, why });
    };
    const timer = setTimeout(() => done(true), 20_000); // still starting up: it's on its way
    timer.unref?.();
    const child = spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", vscodeCommandLine(args)], { cwd: HOME, windowsHide: true, windowsVerbatimArguments: true, stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => done(false, e.message));
    child.on("exit", (code) => done(code === 0, err.trim().split(/\r?\n/)[0] || `exit code ${code}`));
  });
export const __setVscodeLauncher = (fn) => (launchVscode = fn); // tests
// Opens these in VS Code: [folder] or [folder, file]. Resolves { ok, why }.
export const openVscode = (args) => launchVscode(args);

// Live view (owner's request, 2026-11-10: "it should be able to work on it from there and i should be able to see the
// live changes"): while a project job works, VS Code shows the project's whole folder and each file the job changes
// opens there as it's written (VS Code shows edits to open files straight away). At most one jump every 4 seconds
// and 12 files per job, only files inside that folder. PIP_VSCODE_LIVE=0 turns it off. Your yes to the job covers it.
export function liveVscode(dir) {
  if (!setting("PIP_VSCODE_LIVE")) return null;
  const top = topFolder(dir);
  Promise.resolve(launchVscode([top])).then((r) => r && r.ok === false && console.log(`Couldn't open ${top} in VS Code: ${r.why}`));
  const shown = new Set();
  let last = 0;
  let next = null;
  let timer = null;
  const show = (file) => {
    if (!file) return;
    const f = path.resolve(dir, String(file));
    const rel = path.relative(top, f);
    if (rel.startsWith("..") || path.isAbsolute(rel) || /(?:^|[\\/])(?:node_modules|\.git)(?:[\\/]|$)/.test(rel)) return;
    if (shown.has(f.toLowerCase()) || shown.size >= 12) return;
    shown.add(f.toLowerCase());
    next = f;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (next && fs.existsSync(next)) Promise.resolve(launchVscode([top, next])).catch((e) => console.log("Couldn't show the changed file in VS Code:", e?.message || e));
      last = Date.now();
    }, Math.max(1000, last + 4000 - Date.now()));
    timer.unref?.();
  };
  return { top, show, shown };
}
