// Laptop control from WhatsApp / the terminal (approved by the owner: "safe actions + yes").
//  Safe, run directly:      findFiles, screenshot, status, lock, cancelShutdown
//  Need the owner's "yes":  power (shutdown/restart/sleep), open (app/website), and laptop jobs (src/jobs/)
// See CLAUDE.md. Callers in core.js decide which ones need the yes; this file only does the work.
// The rest of laptop control lives in smaller files (split on 2026-11-16) and is re-exported at the end of this one,
// so `import * as laptop from "./laptop.js"` still has all of it:
//   src/engines/   one file per agent (claude.js, codex.js, gemini.js), their models and usage limits
//   src/agents.js  which model a job gets, and the agents standing in for each other (runAgents)
//   src/jobs/      run.js (a plain job), project.js (project jobs), selffix.js (Pip fixing itself)
//   src/vscode.js  opening folders in VS Code · src/launch.js  starting a job's result on your screen
// The seals (what each engine may touch, the flags it starts with) stay in src/seals.js.
import { spawn } from "child_process";
import { killTree } from "./kill.js";
import fs from "fs";
import os from "os";
import path from "path";
import { DATA_DIR } from "./store.js";
import { topFolder } from "./projects.js";
import { HOME, RUN_TYPES } from "./seals.js";
import { vscodeTarget, openVscode } from "./vscode.js";
import { findPython, runForOwner } from "./launch.js";
export {
  HOME, OWN_FOLDER, ONLY_OWNER, JOB_SETTINGS, claudeArgs, agySettingsProblem, geminiAllowed, geminiArgs, codexFs, CHROME_PLUGIN,
  pluginNames, codexPlugins, SCREEN_PLUGINS, codexSealArgs, codexExecArgs, codexAppArgs, CODEX_APP_APPROVAL, screenAppDecision,
  answerServerRequest, openRequested, runRequested, runArgs, devSettings,
} from "./seals.js";
export * from "./engines/models.js";
export * from "./engines/limits.js";
export * from "./engines/claude.js";
export * from "./engines/codex.js";
export * from "./engines/gemini.js";
export * from "./agents.js";
export * from "./vscode.js";
export * from "./launch.js";
export * from "./jobs/selffix.js";
export * from "./jobs/project.js";
export * from "./jobs/run.js";

function run(cmd, args, { timeout = 30_000, input, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, cwd, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => killTree(child), timeout);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      code === 0 || out ? resolve(out.trim()) : reject(new Error(err.trim() || `exit code ${code}`));
    });
    child.stdin.end(input || "");
  });
}
const ps = (script, opts) => run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], opts);

// ---- find files on the laptop (fast in-memory name index of your user folders) ----

const SKIP = new Set(["node_modules", ".git", "appdata", "$recycle.bin", ".cache", ".wwebjs_auth", ".wwebjs_cache", ".npm", ".vscode", "__pycache__", "venv", ".venv"]);
let files = []; // { name, lower, path }
let indexing = null;
let indexedAt = 0;

function roots() {
  const base = ["Desktop", "Documents", "Downloads", "Pictures", "Videos", "Music"].map((d) => path.join(HOME, d));
  const oneDrive = path.join(HOME, "OneDrive");
  return [...new Set([...base, oneDrive])].filter((p) => fs.existsSync(p));
}

export function buildFileIndex() {
  if (indexing) return indexing;
  indexing = (async () => {
    const found = [];
    const stack = roots().map((p) => [p, 0]);
    while (stack.length && found.length < 300_000) {
      const [dir, depth] = stack.pop();
      let entries;
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (e.name.startsWith(".") && e.isDirectory()) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (!SKIP.has(e.name.toLowerCase()) && depth < 8) stack.push([full, depth + 1]);
        } else if (e.isFile()) {
          found.push({ name: e.name, lower: e.name.toLowerCase(), path: full });
        }
      }
    }
    files = found;
    indexedAt = Date.now();
    indexing = null;
    return files.length;
  })();
  return indexing;
}

export async function findFiles(query, limit = 8) {
  if (!files.length || Date.now() - indexedAt > 30 * 60_000) await buildFileIndex();
  const words = String(query).toLowerCase().split(/[^\p{L}\p{N}.]+/u).filter(Boolean);
  if (!words.length) return [];
  const hits = files.filter((f) => words.every((w) => f.lower.includes(w)));
  const score = (f) => (words.some((w) => f.lower.startsWith(w)) ? 0 : 1) + f.path.length / 1000;
  hits.sort((a, b) => score(a) - score(b));
  const out = [];
  for (const f of hits.slice(0, limit)) {
    try {
      const st = await fs.promises.stat(f.path);
      out.push({ ...f, size: st.size, modified: st.mtime });
    } catch {}
  }
  return out.sort((a, b) => b.modified - a.modified);
}

export const prettySize = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

// ---- screenshot ----

export async function screenshot() {
  const dir = path.join(DATA_DIR, "screenshots");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `screen-${Date.now()}.jpg`);
  // Captured on the laptop with the node-screenshots library (native screen capture) and saved as JPEG.
  // (A PowerShell capture script gets blocked by Windows Defender, so we don't use one.)
  const { Monitor } = await import("node-screenshots");
  const monitors = Monitor.all();
  const monitor = monitors.find((m) => m.isPrimary()) || monitors[0];
  if (!monitor) throw new Error("no screen found");
  const image = await monitor.captureImage();
  fs.writeFileSync(file, await image.toJpeg());
  if (!fs.existsSync(file)) throw new Error("screenshot failed");
  // keep only the 20 newest screenshots
  const old = fs.readdirSync(dir).filter((f) => f.startsWith("screen-")).sort().slice(0, -20);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}

// ---- status ----

export async function status() {
  let battery = "no battery info";
  let disk = "";
  try {
    const raw = await ps(`$b = Get-CimInstance Win32_Battery | Select-Object -First 1
if ($b) { "$($b.EstimatedChargeRemaining)|$($b.BatteryStatus)" } else { "none" }
$d = Get-PSDrive C; "{0:N1}|{1:N1}" -f ($d.Free/1GB), (($d.Used+$d.Free)/1GB)`);
    const [bat, dsk] = raw.split(/\r?\n/);
    if (bat && bat !== "none") {
      const [pct, st] = bat.split("|").map((x) => x.trim());
      battery = `${pct}%${["2", "6", "7", "8", "9"].includes(st) ? " (charging/plugged in)" : " (on battery)"}`;
    }
    if (dsk) {
      const [free, total] = dsk.split("|").map((x) => x.trim());
      disk = `${free} GB free of ${total} GB`;
    }
  } catch {}
  const up = os.uptime();
  const mem = `${((os.totalmem() - os.freemem()) / 1e9).toFixed(1)} / ${(os.totalmem() / 1e9).toFixed(1)} GB`;
  return `💻 *${os.hostname()}*\n🔋 Battery: ${battery}\n🧠 Memory used: ${mem}\n💾 Disk C: ${disk || "?"}\n⏱️ Up for ${Math.floor(up / 3600)}h ${Math.floor((up % 3600) / 60)}m`;
}

// ---- lock (safe) ----

export async function lock() {
  await run("rundll32.exe", ["user32.dll,LockWorkStation"]);
  return "🔒 Laptop locked.";
}

// ---- need the owner's yes ----

export async function power(kind) {
  if (kind === "shutdown") {
    await run("shutdown.exe", ["/s", "/t", "60", "/c", "Pip: shutting down in 60 seconds. To cancel, say 'cancel shutdown'."]);
    return "⏻ Shutting down in 60 seconds. Say *cancel shutdown* to stop it.";
  }
  if (kind === "restart") {
    await run("shutdown.exe", ["/r", "/t", "60", "/c", "Pip: restarting in 60 seconds. To cancel, say 'cancel shutdown'."]);
    return "🔄 Restarting in 60 seconds. Say *cancel shutdown* to stop it.";
  }
  if (kind === "sleep") {
    setTimeout(() => run("rundll32.exe", ["powrprof.dll,SetSuspendState", "0,1,0"]).catch((e) => console.log("Couldn't put the laptop to sleep:", e?.message || e)), 3000);
    return "😴 Putting the laptop to sleep in 3 seconds (I'll be offline until it wakes).";
  }
  throw new Error(`unknown power action ${kind}`);
}

export async function cancelShutdown() {
  try {
    await run("shutdown.exe", ["/a"]);
    return "✋ Shutdown/restart cancelled.";
  } catch {
    return "There was no shutdown or restart scheduled.";
  }
}

// target: a website, an app name, or "vscode <folder or file>" to open that in VS Code (only inside your home folder,
// and it must exist). Pip opens it itself, on your screen: a background job can't (its sandbox has no screen).
export async function open(target) {
  const t = String(target).trim();
  if (!t) throw new Error("nothing to open");
  const p = vscodeTarget(t);
  if (p) {
    const file = fs.statSync(p).isFile() ? p : null;
    const top = topFolder(file ? path.dirname(p) : p);
    const r = await openVscode(file ? [top, file] : [top]);
    if (r && r.ok === false) throw new Error(`VS Code didn't open ${path.basename(top)} (${r.why})`);
    return `🚀 Opened the whole ${path.basename(top)} folder in VS Code${file ? `, at ${path.basename(file)}` : ""}.`;
  }
  // A script or program: in its own window that stays open, so you can see what it prints.
  const file = path.resolve(t.replace(/^"|"$/g, ""));
  if ((RUN_TYPES.test(file) || (/\.pyw?$/i.test(file) && findPython())) && path.isAbsolute(t.replace(/^"|"$/g, "")) && fs.existsSync(file)) {
    runForOwner(file);
    return `🚀 Started ${path.basename(file)} in its own window (it stays open, so you can see what it prints).`;
  }
  await ps(`Start-Process -FilePath '${t.replace(/'/g, "''")}'`);
  return `🚀 Opened ${t}.`;
}
