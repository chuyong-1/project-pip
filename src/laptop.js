// Laptop control from WhatsApp / the terminal (approved by the owner: "safe actions + yes").
//  Safe, run directly:      findFiles, screenshot, status, lock
//  Need the owner's "yes":  runTask (Claude Code with tools), power (shutdown/restart/sleep), open (app/website)
// See CLAUDE.md. Callers in core.js decide which ones need the yes; this file only does the work.
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { DATA_DIR } from "./store.js";
import { findClaude } from "./claude-cli.js";
import { record } from "./usage.js";

const HOME = os.homedir();

function run(cmd, args, { timeout = 30_000, input, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, cwd, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), timeout);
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
    setTimeout(() => run("rundll32.exe", ["powrprof.dll,SetSuspendState", "0,1,0"]).catch(() => {}), 3000);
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

export async function open(target) {
  const t = String(target).trim();
  if (!t) throw new Error("nothing to open");
  await ps(`Start-Process -FilePath '${t.replace(/'/g, "''")}'`);
  return `🚀 Opened ${t}.`;
}

// ---- Claude Code jobs on the laptop ----
// One run of Claude Code (`claude -p`). Planning runs READ-ONLY (it can look at files but not change anything);
// building runs in Claude Code's "auto" permission mode, where its own safety checks still apply.
// Every run has a spending cap and a time limit, and can be cancelled through `job.cancel()`.

export const MODELS = ["haiku", "sonnet", "opus"];
const OWN_FOLDER = path.join(HOME, "Desktop", "my personal");

const ORIGINALITY = `If the owner asks for something "like" or "similar to" an existing commercial game, app or character
(e.g. a Mario-style platformer), make an ORIGINAL one in the same genre: original name, hero, enemies, art, levels and
music. Do not copy the existing game's name, characters, sprites, music or level layouts.`;

// Laptop jobs are sealed off from WhatsApp and Gmail (context lanes, CLAUDE.md):
// - --strict-mcp-config: no connectors at all, so a job can't open Gmail or anything else you've connected;
// - permission rules: no reading, editing or shell access to Pip's data (your WhatsApp index, chats, tasks, Gmail
//   state), its WhatsApp login (.wwebjs_auth) or .env. Tested: Read, Bash and PowerShell attempts are refused.
const claudePath = (p) => "//" + p.replace(/\\/g, "/").replace(/^([A-Za-z]):/, (_, d) => d.toLowerCase());
const SEALED = ["data", ".wwebjs_auth", ".env"].map((p) => claudePath(path.join(OWN_FOLDER, p)));
export const JOB_SETTINGS = JSON.stringify({
  permissions: {
    deny: [
      ...SEALED.flatMap((p) => [`Read(${p}${p.endsWith(".env") ? "" : "/**"})`, `Edit(${p}${p.endsWith(".env") ? "" : "/**"})`]),
      "Bash(*my personal*data*)", "Bash(*my personal/data*)", "Bash(*wwebjs_auth*)", "Bash(*my personal*.env*)",
      "PowerShell(*my personal*data*)", "PowerShell(*wwebjs_auth*)", "PowerShell(*my personal*.env*)",
    ],
  },
});

function claudeRun({ prompt, model, readOnly, budgetUsd, timeoutMs, job }) {
  const exe = findClaude();
  if (!exe) throw new Error("Claude Code isn't installed");
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  const args = ["-p", "--output-format", "json", "--model", model, "--effort", "medium", "--no-session-persistence",
    "--max-budget-usd", String(budgetUsd), "--strict-mcp-config", "--settings", JOB_SETTINGS];
  if (readOnly) args.push("--tools", "Read,Glob,Grep"); // planning: look, don't touch
  else args.push("--permission-mode", "auto");
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { env, cwd: HOME, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    if (job) job.children.add(child);
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`time limit reached (${Math.round(timeoutMs / 60000)} min)`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", () => {
      clearTimeout(timer);
      job?.children.delete(child);
      if (job?.cancelled) return reject(new Error("stopped by you"));
      let result;
      try {
        result = JSON.parse(out);
      } catch {
        return reject(new Error(`Claude Code didn't finish: ${String(out || err).slice(0, 300)}`));
      }
      record({ cost: result.total_cost_usd, usage: result.usage, kind: `laptop-${model}` });
      resolve({
        text: String(result.result || "").trim(),
        cost: Number(result.total_cost_usd) || 0,
        denied: result.permission_denials?.length || 0,
        error: result.is_error ? result.subtype || "error" : null,
      });
    });
    child.stdin.end(prompt);
  });
}

const money = (n) => `$${n.toFixed(2)}`;
const clipText = (s, n) => (s.length > n ? s.slice(0, n) + "…" : s);

// A whole job: optional planning step (e.g. Opus), then the building step (e.g. Sonnet), which also runs/launches
// the result when asked. `onUpdate(text)` is called with progress messages for your WhatsApp chat.
export async function runJob(job, onUpdate = () => {}) {
  const builder = MODELS.includes(job.builder) ? job.builder : "haiku";
  const planner = MODELS.includes(job.planner) ? job.planner : null;
  const big = builder !== "haiku" || planner;
  const buildBudget = Number(process.env.LAPTOP_BUILD_BUDGET_USD) || (big ? 3 : 0.25);
  const planBudget = Number(process.env.LAPTOP_PLAN_BUDGET_USD) || 1;
  let cost = 0;
  let plan = null;

  if (planner) {
    job.state = `planning with ${planner}`;
    const p = await claudeRun({
      job,
      model: planner,
      readOnly: true,
      budgetUsd: planBudget,
      timeoutMs: 10 * 60_000,
      prompt: `You are the PLANNER for a task on the owner's Windows laptop (home folder: ${HOME}).
The owner asked for this from their own WhatsApp chat and confirmed it. You can read files but not change anything.
Write a concise, concrete implementation plan for the builder: where to create files, the file structure, the key
pieces and how they fit together, and exactly how to run/launch the result. Prefer approaches that need nothing
installed (e.g. a game as a single self-contained HTML file with JavaScript and a <canvas>).
${ORIGINALITY}
Never plan changes inside "${OWN_FOLDER}" (the assistant's own files).
This job only has the laptop: it has no access to the owner's WhatsApp, Gmail or the assistant's data, and must not try to reach them.
Output only the plan.

Task: ${job.task}`,
    });
    cost += p.cost;
    if (p.error || !p.text) throw new Error(`planning failed (${p.error || "no plan"})`);
    plan = p.text;
    onUpdate(`🧠 Job #${job.id}: plan ready (${planner}, ≈${money(p.cost)}). Now building with ${builder}…\n_${clipText(plan.replace(/\s+/g, " "), 300)}_`);
  }

  job.state = `building with ${builder}`;
  const b = await claudeRun({
    job,
    model: builder,
    readOnly: false,
    budgetUsd: buildBudget,
    timeoutMs: (big ? 30 : 5) * 60_000,
    prompt: `You are working on the owner's Windows laptop (home folder: ${HOME}) because the owner asked for this from
their own WhatsApp chat and confirmed it. Do the task completely. If the task says to run, open or launch the result,
do that at the end (e.g. open an HTML file in the default browser with: start "" "<path to file>").
${ORIGINALITY}
Never change anything inside "${OWN_FOLDER}" (the assistant's own files) unless the task names it.
This job only has the laptop: it has no access to the owner's WhatsApp, Gmail or the assistant's data, and must not try to reach them.
Finish with a short summary for a WhatsApp message: what you made, where the files are, how to open/run it again.
No long logs.

Task: ${job.task}${plan ? `\n\nFollow this plan (written by the planner):\n${plan}` : ""}`,
  });
  cost += b.cost;
  const denied = b.denied ? `\n_(${b.denied} step(s) were blocked by Claude Code's safety checks)_` : "";
  const failed = b.error ? `\n⚠️ It stopped early (${b.error === "error_max_budget_usd" ? `spending cap of ${money(buildBudget)} reached` : b.error}).` : "";
  return `🛠️ Job #${job.id} done${planner ? ` (planned by ${planner}, built by ${builder})` : ""}:\n${clipText(b.text || "(no summary)", 3000)}${failed}${denied}\n_cost ≈ ${money(cost)}_`;
}

// Simple one-step task (kept for small requests): Haiku, small cap, 5 minutes.
export async function runTask(task) {
  return runJob({ id: "-", task, builder: "haiku", children: new Set() });
}
