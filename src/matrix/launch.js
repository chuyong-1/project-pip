// Starting the Matrix from Pip's own process (docs/MATRIX.md). The simulation runs in a child process
// (tools/matrix.mjs --sim) on its own temporary data folder; only its files come back here, read as data, and
// improve() turns the findings into mistakes, eval candidates and (capped) self-fixes. Nothing here runs Pip's code
// against the fake world: that only happens in the child.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DATA_DIR, formatLocal, readJson, writeJson } from "../store/json.js";
import { setting } from "../settings.js";
import * as usage from "../usage.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const RUNS = path.join(DATA_DIR, "matrix", "runs");
// readJson / writeJson take names inside the data folder.
const STATE = "matrix/state.json";
const LOCK = "matrix/running.json";
const inData = (file) => path.relative(DATA_DIR, file);
const NIGHTLY = 3 * 60 + 30; // 03:30
const NIGHT_ENDS = 6 * 60; // a run that couldn't start by 06:00 waits for the next night
const MAX_MS = 30 * 60_000;
const DAY = 24 * 60 * 60_000;

// Tests swap these: no real process, no real self-fix.
const realDeps = {
  spawn: (cmd, args, opts) => spawn(cmd, args, opts),
  planPct: () => {
    const s = usage.summary(Date.now());
    return Math.max(s.session.pct, s.week.pct);
  },
  improve: async (args) => (await import("./improve.js")).improve(args),
  awake: async (on) => {
    const { keepAwake } = await import("../awake.js");
    const { jobsActive } = await import("../laptop-control.js");
    keepAwake(on || jobsActive());
  },
};
let deps = { ...realDeps };
export const __setMatrixDeps = (d) => (deps = d ? { ...deps, ...d } : { ...realDeps });

// Another run (this process or `npm run matrix`) holds the lock while its process is alive.
function lockHolder() {
  const lock = readJson(LOCK, null);
  if (!lock?.pid) return null;
  try {
    process.kill(lock.pid, 0);
    return lock;
  } catch {
    return null;
  }
}

const jsonl = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// The one line the owner sees (the morning message and the finish notice).
export function matrixText(s) {
  if (!s) return null;
  if (s.error) return `🧪 Matrix: the practice run didn't finish (${s.error}). */matrix last* has what it got.`;
  const mistakes = s.rule + s.wrong + s.meh;
  const tail = !mistakes ? "" : s.fixesStarted ? ` → ${plural(s.fixesStarted, "self-fix", "self-fixes")} started` : s.added ? " → */mistakes*" : " (seen before)";
  return `🧪 Matrix: ${s.fine}/${s.steps} fine, ${plural(mistakes, "mistake")}${tail}`;
}

// Run one simulation and wait for it. record: write new findings to the mistakes store; autofix: let improve() start
// its capped self-fixes (only from Pip's own process, where jobs live).
export async function runAndWait({ days = 1, scenarios = null, seed = Date.now() % 100_000, record = true, autofix = false } = {}) {
  // A new folder per run (local time to the second, then -2, -3… if two start in the same second).
  const now = new Date();
  const base = formatLocal(now, true).replace(/[^\d]/g, "").slice(0, 12) + String(now.getSeconds()).padStart(2, "0");
  let stamp = base;
  for (let n = 2; fs.existsSync(path.join(RUNS, stamp)); n++) stamp = `${base}-${n}`;
  const runDir = path.join(RUNS, stamp);
  fs.mkdirSync(runDir, { recursive: true });
  writeJson(LOCK, { pid: process.pid, at: Date.now(), runDir });
  const log = fs.openSync(path.join(runDir, "child.log"), "a");
  const args = [path.join(ROOT, "tools", "matrix.mjs"), "--sim", runDir, "--days", String(days), "--seed", String(seed)];
  if (scenarios) args.push("--scenarios", String(scenarios));
  // The child never learns where the real data folder is.
  const env = { ...process.env, ASSISTANT_MATRIX_CHILD: "1" };
  delete env.ASSISTANT_DATA_DIR;
  delete env.ASSISTANT_BACKUP_DIR;
  let summary;
  try {
    await deps.awake(true);
    const code = await new Promise((resolve) => {
      const child = deps.spawn(process.execPath, args, { cwd: ROOT, env, stdio: ["ignore", log, log], windowsHide: true });
      const timer = setTimeout(() => child.kill?.(), MAX_MS);
      child.on("error", () => (clearTimeout(timer), resolve(-1)));
      child.on("close", (c) => (clearTimeout(timer), resolve(c)));
    });
    const findings = jsonl(path.join(runDir, "findings.jsonl"));
    const steps = jsonl(path.join(runDir, "transcript.jsonl"));
    const bad = new Set(findings.map((f) => f.step?.id));
    const count = (sev) => findings.filter((f) => f.severity === sev).length;
    summary = { at: Date.now(), runDir, steps: steps.length, fine: steps.filter((s) => !bad.has(s.id)).length, rule: count("rule"), wrong: count("wrong"), meh: count("meh"), added: 0, fixesStarted: 0 };
    if (code !== 0 || !fs.existsSync(path.join(runDir, "report.md"))) summary.error = code === null ? "stopped after 30 minutes" : `exit code ${code}`;
    if (record && findings.length) Object.assign(summary, await deps.improve({ findings, run: stamp, autofix }));
  } catch (e) {
    summary = { at: Date.now(), runDir, steps: 0, fine: 0, rule: 0, wrong: 0, meh: 0, added: 0, fixesStarted: 0, error: String(e?.message || e).slice(0, 200) };
  } finally {
    fs.closeSync(log);
    fs.rmSync(path.join(DATA_DIR, LOCK), { force: true });
    await deps.awake(false).catch(() => {});
  }
  writeJson(inData(path.join(runDir, "summary.json")), summary);
  return summary;
}

// /matrix and the nightly run: refuse or start in the background. → { started, text }
export function startMatrix({ manual = true, busy = false, notify = async () => {}, days, scenarios, seed } = {}) {
  const holder = lockHolder();
  if (holder) return { started: false, text: `🧪 The Matrix is already running (since ${new Date(holder.at).toTimeString().slice(0, 5)}). I'll tell you what it finds.` };
  if (!manual && busy) return { started: false, text: "🧪 Not now: I'm busy. The Matrix waits until I'm idle." };
  let pct = 0;
  try {
    pct = deps.planPct();
  } catch {}
  if (pct >= 0.5) return { started: false, text: `🧪 Not now: I've used about ${Math.round(pct * 100)}% of your plan estimate, and the Matrix only runs under 50%.` };
  runAndWait({ days, scenarios, seed, record: true, autofix: true })
    .then((s) => notify(matrixText(s)))
    .catch(() => {});
  return { started: true, text: "🧪 The Matrix is running: a simulated day in a fake WhatsApp with made-up people, nothing real. I'll tell you what it finds; */matrix last* shows the report." };
}

// The newest run's report, for /matrix last.
export function lastReport() {
  const dir = newestRun((d) => fs.existsSync(path.join(d, "report.md")));
  if (!dir) return "🧪 No Matrix report yet. */matrix* runs one.";
  const text = fs.readFileSync(path.join(dir, "report.md"), "utf8");
  return text.length > 3500 ? text.slice(0, 3500) + `\n…(the rest is in ${path.join(dir, "report.md")})` : text;
}

function newestRun(ok) {
  if (!fs.existsSync(RUNS)) return null;
  const dirs = fs.readdirSync(RUNS).sort().reverse().map((d) => path.join(RUNS, d));
  return dirs.find(ok) || null;
}

// The morning message's line: the last run, if it finished in the past day.
export function matrixLine(now = Date.now()) {
  const dir = newestRun((d) => fs.existsSync(path.join(d, "summary.json")));
  const s = dir && readJson(inData(path.join(dir, "summary.json")), null);
  if (!s || !Number.isFinite(s.at) || now - s.at > DAY) return null;
  return matrixText(s);
}

// 03:30–06:00, once a night, never inside a Matrix child, PIP_MATRIX=0 turns it off.
export function nightlyDue(now = new Date()) {
  if (!setting("PIP_MATRIX") || process.env.ASSISTANT_MATRIX_CHILD) return false;
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < NIGHTLY || minutes >= NIGHT_ENDS) return false;
  return readJson(STATE, {})?.lastNightly !== formatLocal(now, false);
}

// Called from Pip's tick: starts the nightly run when it's due and Pip is idle; the night counts once it started.
export function maybeNightly({ now = new Date(), busy = false, notify } = {}) {
  if (!nightlyDue(now) || busy) return false;
  const r = startMatrix({ manual: false, busy, notify });
  if (r.started) writeJson(STATE, { ...readJson(STATE, {}), lastNightly: formatLocal(now, false) });
  return r.started;
}
