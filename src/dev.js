// Pip improving its own code (owner's request, 2026-11-12: "if i tell on whatsapp chat or pips chat directly that i
// want to add this feature or fix this bug in pip … it should be able to fix the issue on its own, tell me what the
// issue is, and then how it fixed it"; choices: "Ask me first" before it goes live, "Both" a /dev command and a Dev
// tab, "Claude Code" as the engine, Codex when Claude is out of usage; "save its own md file for fixing things so
// it's becoming smarter every time it fixes itself": docs/SELF-FIX.md).
//
// How it stays safe (CLAUDE.md 2e):
// - The work happens in a separate copy of the code (a git worktree in ~/.pip-dev/dev-N, branch pip-dev/N). The
//   running Pip and its folder are never touched while a job works.
// - Pip commits the job's work and runs the tests itself. Once they pass it goes live by itself (owner's request,
//   2026-11-12: "once its fixed it should redeploy itself"); a fix to the safety rules waits for the owner's "ship N".
// - Shipping fast-forwards master and restarts Pip when it's idle (data/restart.flag). tools/ship-check.mjs (run by
//   start.bat before Pip) reverts the update if Pip keeps failing to start; WhatsApp connecting marks it healthy.
// This file only does git and bookkeeping; the job itself runs in src/jobs/selffix.js (runDevJob).
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { killTree } from "./kill.js";
import { DATA_DIR, readJson, writeJson } from "./store/json.js";
import { FAILED_STARTS } from "../tools/ship-check.mjs";

export const OWN_FOLDER = process.env.PIP_OWN_FOLDER || path.join(os.homedir(), "Desktop", "my personal"); // tests use a throwaway repo
export const DEV_ROOT = process.env.PIP_DEV_ROOT || path.join(os.homedir(), ".pip-dev");
export const NOTES = path.join("docs", "SELF-FIX.md");
export const SHIP_FILE = "dev-ship.json"; // in data/, read by tools/ship-check.mjs
const DEV_FILE = "dev.json";
const MAIN = "master";

export const devDir = (id) => path.join(DEV_ROOT, `dev-${id}`);
export const devBranch = (id) => `pip-dev/${id}`;

// A command, with its output (never throws). Long ones (npm test) get a time limit.
export function sh(cmd, args, cwd, { timeoutMs = 120_000, shell = false } = {}) {
  return new Promise((resolve) => {
    const c = spawn(cmd, args, { cwd, windowsHide: true, shell, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const timer = setTimeout(() => {
      out += `\n(stopped after ${Math.round(timeoutMs / 60000)} min)`;
      killTree(c);
    }, timeoutMs);
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (out += d));
    c.on("error", (e) => (clearTimeout(timer), resolve({ code: -1, out: String(e.message) })));
    c.on("close", (code) => (clearTimeout(timer), resolve({ code, out: out.trim() })));
  });
}
const git = (args, cwd = OWN_FOLDER, opts) => sh("git", args, cwd, opts);

// ---- the record of self-fixes (data/dev.json) ----
// { id, request, state, model, engine, at, files, stat, issue, fix, tests, session, question }
// states: working · waiting for your answer · ready to ship · tests failed · no changes · failed · shipping · live ·
//         rolled back · dropped

export function loadDev() {
  return readJson(DEV_FILE, { items: [] });
}
export function devItem(id) {
  return loadDev().items.find((d) => Number(d.id) === Number(id)) || null;
}
export function saveDevItem(item) {
  const all = loadDev();
  const old = all.items.find((d) => Number(d.id) === Number(item.id));
  const merged = { ...old, ...item, updated: Date.now() };
  all.items = [...all.items.filter((d) => Number(d.id) !== Number(item.id)), merged].sort((a, b) => a.id - b.id).slice(-30);
  writeJson(DEV_FILE, all);
  return merged;
}

// ---- the separate copy ----

// The copy for self-fix N: made from master the first time, reused when the job continues after asking you something.
// node_modules is the copy's OWN copy of Pip's (review 2026-11-13). It used to be a junction to Pip's folder: a job
// writing through ~/.pip-dev/dev-N/node_modules (an edit, an npm install) changed the code the running Pip loads,
// including the WhatsApp library the guard wraps, and since node_modules isn't in git, no diff, review or undo saw it.
const isLink = (p) => {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};
export async function copyModules(dir, from = path.join(OWN_FOLDER, "node_modules")) {
  const mods = path.join(dir, "node_modules");
  if (isLink(mods)) fs.rmdirSync(mods); // an old copy's junction: removes only the link, never what it points to
  if (fs.existsSync(mods) || !fs.existsSync(from)) return;
  if (process.platform === "win32") {
    // robocopy: fast with many small files. /XJ: never follows a junction inside. Exit codes below 8 mean it worked.
    const r = await sh("robocopy", [from, mods, "/E", "/XJ", "/MT:16", "/R:1", "/W:1", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"], dir, { timeoutMs: 10 * 60_000 });
    if (r.code === null || r.code < 0 || r.code >= 8) throw new Error(`couldn't copy node_modules for the copy: ${r.out.split("\n").pop()}`);
  } else {
    await fs.promises.cp(from, mods, { recursive: true, verbatimSymlinks: true });
  }
}

export async function prepareWorktree(id) {
  const dir = devDir(id);
  if (!fs.existsSync(path.join(dir, ".git"))) {
    fs.mkdirSync(DEV_ROOT, { recursive: true });
    const r = await git(["worktree", "add", "-q", "-b", devBranch(id), dir, MAIN]);
    if (r.code !== 0) throw new Error(`couldn't make a copy of my code: ${r.out.split("\n").pop()}`);
  }
  await copyModules(dir);
  return dir;
}

// Removes a copy and its branch. A junction left by an older copy goes first (only the link), so nothing deletes
// through it into Pip's own node_modules.
export async function removeWorktree(id, { keepBranch = false } = {}) {
  const dir = devDir(id);
  const mods = path.join(dir, "node_modules");
  try {
    if (isLink(mods)) fs.rmdirSync(mods);
  } catch {}
  await git(["worktree", "remove", "--force", dir]);
  await git(["worktree", "prune"]);
  try {
    if (!isLink(mods)) fs.rmSync(dir, { recursive: true, force: true }); // what git left (the ignored node_modules copy)
  } catch {}
  if (!keepBranch) await git(["branch", "-D", devBranch(id)]);
}

// What the job should know before it starts: the lessons so far and the latest changes.
export function readNotes(dir) {
  try {
    return fs.readFileSync(path.join(dir, NOTES), "utf8");
  } catch {
    return "";
  }
}
export async function recentLog(dir, n = 12) {
  return (await git(["log", "--oneline", `-${n}`], dir)).out;
}

// "ISSUE: … / FIX: … / TESTS: … / QUESTION: …" at the end of the job's answer. Missing parts stay empty.
export function parseReport(text) {
  const t = String(text || "");
  const grab = (label) => {
    const m = t.match(new RegExp(`^\\s*\\**${label}:?\\**:?\\s*([\\s\\S]*?)(?=^\\s*\\**(?:ISSUE|FIX|TESTS|QUESTION)\\b|$(?![\\s\\S]))`, "im"));
    return m ? m[1].trim().replace(/\s+/g, " ").slice(0, 700) : "";
  };
  const rest = t.replace(/^\s*\**(?:ISSUE|FIX|TESTS|QUESTION)\b[\s\S]*$/im, "").trim();
  return { issue: grab("ISSUE"), fix: grab("FIX"), tests: grab("TESTS"), question: grab("QUESTION"), summary: rest.slice(0, 1500) };
}

// After the job: Pip commits what changed (the job itself never commits), and lists it.
export async function commitWork(dir, id, request) {
  await git(["add", "-A"], dir);
  const staged = await git(["diff", "--cached", "--name-only"], dir);
  if (staged.out) await git(["commit", "-q", "-m", `Pip dev #${id}: ${String(request).replace(/\s+/g, " ").slice(0, 70)}`], dir);
  const files = (await git(["diff", "--name-only", `${MAIN}...HEAD`], dir)).out.split("\n").filter(Boolean);
  const stat = (await git(["diff", "--shortstat", `${MAIN}...HEAD`], dir)).out;
  return { files, stat };
}

// The change so far (for a reviewer), clipped so a huge diff can't swamp it.
export async function diffText(dir, max = 60_000) {
  const d = (await git(["diff", `${MAIN}...HEAD`], dir)).out;
  return d.length > max ? `${d.slice(0, max)}\n… (diff clipped: ${d.length - max} more characters; read the files for the rest)` : d;
}

// Only the lessons that matter reach a self-fix (context management, owner's request 2026-11-12: "find ways to manage
// context … and implement it"): the intro, the lessons that share words with the request, then the newest, at most
// `max` of them. Older ones stay in the file; the job is told how many it didn't see.
const LESSON_STOP = new Set("the a an to of in on for and or is it this that be with as at by from not when pip what next time cause fix".split(" "));
const lessonWords = (s) => new Set(String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 2 && !LESSON_STOP.has(w)));
export function selectLessons(text, request, max = 12) {
  const parts = String(text || "").split(/^## Lessons\s*$/m);
  if (parts.length < 2) return text;
  const lessons = parts[1].split(/\n(?=- \*\*)/).map((s) => s.trim()).filter((s) => s.startsWith("- **"));
  if (lessons.length <= max) return text;
  const want = lessonWords(request);
  const score = (l) => [...lessonWords(l)].filter((w) => want.has(w)).length;
  const keep = new Set(lessons.map((l, i) => ({ i, s: score(l) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, Math.ceil(max / 2)).map((x) => x.i));
  for (let i = 0; i < lessons.length && keep.size < max; i++) keep.add(i); // then the newest
  const shown = lessons.filter((_, i) => keep.has(i));
  return `${parts[0]}## Lessons\n\n${shown.join("\n")}\n\n(${lessons.length - shown.length} older lessons not shown: read docs/SELF-FIX.md if you need them.)\n`;
}

// Files whose change needs the evals too (CLAUDE.md: "After changing a skill or src/brain.js, run npm test and npm
// run evals").
export const needsEvals = (files) => files.some((f) => /^(?:src\/brain\.js|skills\/)/.test(f.replace(/\\/g, "/")));

// Pip checks the work itself (the job's own "tests pass" isn't taken on trust): lint, the tests and, when the
// brain or a skill changed, the evals (skipped while Claude is out of usage: they need Haiku).
export async function runChecks(dir, files, { claudeOk = true } = {}) {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const steps = [["lint", ["run", "lint"]], ["tests", ["test"]]];
  if (needsEvals(files) && claudeOk) steps.push(["evals", ["run", "evals"]]);
  const out = [];
  for (const [name, args] of steps) {
    const r = await sh(npm, args, dir, { timeoutMs: 10 * 60_000, shell: true });
    const tail = r.out.split("\n").filter((l) => l.trim()).slice(-6).join("\n");
    out.push({ name, ok: r.code === 0, tail, out: r.out.slice(-4000) }); // tail for you; out for the next round
    if (r.code !== 0) break;
  }
  const ok = out.every((s) => s.ok);
  const skipped = needsEvals(files) && !claudeOk ? " (evals skipped: Claude is out of usage)" : "";
  return { ok, steps: out, line: `${out.map((s) => `${s.name} ${s.ok ? "✅" : "❌"}`).join(" · ")}${skipped}` };
}

// ---- going live ----

// Going live by itself (owner's request, 2026-11-12: "once its fixed it should redeploy itself"): a self-fix that
// passed its checks ships straight away (runDevJob in src/jobs/selffix.js), unless it changes the safety rules or the
// machinery that undoes a bad update: those still wait for the owner's "ship N". PIP_DEV_AUTOSHIP=0 turns it off.
// Review 2026-11-13: the list used to stop at the guard files, so a self-fix could loosen the code that seals laptop
// jobs and self-fixes (src/laptop.js), the yes-gates (core.js, answers.js, store/questions.js), forwarded-message
// limits (brain.js), the Gmail filter, the sealed helpers' flags, the folder checks or the dependencies, and go live
// without "ship N". Every file that enforces a CLAUDE.md rule is on it now. The job seals moved out of laptop.js into
// src/seals.js, which is always held; the job files (laptop.js and what it was split into on 2026-11-16: engines and
// job flow, touched by most job fixes) are held only when
// their diff touches a line that starts an engine or applies a seal (heldFiles below). tools/run-tests.mjs decides what
// "the tests pass" means, so it's held too.
const SAFETY_FILES = new RegExp(
  "^(?:CLAUDE\\.md|docs/RULES-DETAIL\\.md|AGENTS\\.md|start\\.bat|keepalive\\.ps1|install-keepalive\\.ps1|\\.gitignore|package(?:-lock)?\\.json|" +
    "tools/ship-check\\.mjs|tools/run-tests\\.mjs|src/(?:" +
    ["whatsapp-guard\\.js", "incoming\\.js", "gmail-guard\\.mjs", "job-guard\\.mjs", "dev\\.js", "seals\\.js", "laptop-control\\.js",
      "core\\.js", "brain\\.js", "commands\\.js", "answers\\.js", "actions\\.js", "files\\.js", "gmail\\.js", "claude-cli\\.js",
      "web\\.js", "see\\.js", "private\\.js", "recall\\.js", "bots\\.js", "job-line\\.js", "tripwire\\.js", "danger\\.js", "intent\\.js", "skills\\.js", "kill\\.js", "store/drafts\\.js", "store/questions\\.js"].join("|") +
    "))$",
);
export const autoShipOn = () => process.env.PIP_DEV_AUTOSHIP !== "0";
export const safetyFiles = (files = []) => files.map((f) => String(f).replace(/\\/g, "/")).filter((f) => SAFETY_FILES.test(f));

// A changed line in a job file (JOB_FILES below) that starts an engine, passes its flags or applies a seal (or one of the job's
// working folder / read-only settings): a self-fix touching one waits for "ship N" like a safety file.
export const RISKY_LAPTOP_LINE = new RegExp(
  ["spawn", "execFile", "--permission-mode", "dangerous", "bypass", "--settings", "--tools", "sandbox", "strict-mcp", "--mode",
    "--enable", "--disable", "approval", "seals", "JOB_SETTINGS", "DEV_SETTINGS", "claudeArgs", "codexExecArgs", "codexAppArgs",
    "codexSealArgs", "geminiArgs", "codexFs", "guardHook", "NEVER_APPS", "screenAppDecision", "answerServerRequest", "runRequested",
    "openRequested", "runForOwner", "openForOwner", "geminiAllowed", "homeOrder", "orderFor", "readOnly", "cwd", "RUN_TYPES",
    // …and the lines that decide whether a self-fix goes live by itself
    "heldFiles", "safetyFiles", "autoShipOn", "dev.ship", "runChecks", "checks.ok", "reviewOk", "const good"]
    .map((t) => t.replace(/[-]/g, "\\-")).join("|"),
);
// The changed lines (+/-, not the file headers) of a unified diff that match.
export const riskyLines = (diff) => String(diff || "").split("\n").filter((l) => /^[+-](?![+-]{2} )/.test(l) && RISKY_LAPTOP_LINE.test(l));
// The job files: src/laptop.js and everything it was split into on 2026-11-16 (the engines, the agents standing in
// for each other, the jobs, VS Code and what Pip starts on your screen). A new file in src/engines or src/jobs counts.
export const JOB_FILES = /^src\/(?:laptop|agents|vscode|launch)\.js$|^src\/(?:engines|jobs)\/[^/]+\.m?js$/;
// What makes a self-fix wait for "ship N": its safety files, plus each job file whose diff touches a risky line.
export async function heldFiles(dir, files = []) {
  const held = safetyFiles(files);
  for (const f of files.map((f) => String(f).replace(/\\/g, "/")).filter((f) => JOB_FILES.test(f))) {
    const d = await git(["diff", `${MAIN}...HEAD`, "--", f], dir);
    // Can't read the diff: hold it (fails safe).
    if (d.code !== 0 || riskyLines(d.out).length) held.push(f);
  }
  return held;
}

// "ship N": put the self-fix into Pip's own folder and restart when idle. Only from the owner's own typed message.
// Refuses when Pip's folder has uncommitted changes (someone's working on it on the laptop) or isn't on master.
export async function ship(id, { anyway = false } = {}) {
  const item = devItem(id);
  if (!item) return { ok: false, text: `⚠️ There's no self-fix #${id}. */dev* lists them.` };
  if (!["ready to ship", "tests failed"].includes(item.state)) return { ok: false, text: `⚠️ Self-fix #${id} is ${item.state}: nothing to ship.` };
  if (item.state === "tests failed" && !anyway) return { ok: false, text: `⚠️ Self-fix #${id} failed its checks, so I won't ship it. Say *ship ${id} anyway* if you're sure, or */dev #${id} fix the failing tests*.` };
  const dir = devDir(id);
  if (!fs.existsSync(dir)) return { ok: false, text: `⚠️ The copy for self-fix #${id} is gone.` };
  const branch = (await git(["rev-parse", "--abbrev-ref", "HEAD"])).out;
  if (branch !== MAIN) return { ok: false, text: `⚠️ My folder is on the branch ${branch}, not ${MAIN}: ship it from the laptop.` };
  const dirty = (await git(["status", "--porcelain", "--untracked-files=no"])).out;
  if (dirty) return { ok: false, text: `⚠️ My folder has changes that aren't committed (someone's working on it on the laptop), so I didn't ship #${id}. Commit or undo those first.` };
  // master moved on since the job started: replay the fix on top, and check again.
  const behind = (await git(["merge-base", "--is-ancestor", MAIN, devBranch(id)])).code !== 0;
  if (behind) {
    const rb = await git(["rebase", MAIN], dir);
    if (rb.code !== 0) {
      await git(["rebase", "--abort"], dir);
      return { ok: false, text: `⚠️ Self-fix #${id} clashes with changes made since it started. Ask again with */dev* so it starts from the latest code.` };
    }
    const checks = await runChecks(dir, item.files || []);
    if (!checks.ok && !anyway) return { ok: false, text: `⚠️ After catching up with the latest code, #${id} fails its checks (${checks.line}). Not shipped.` };
  }
  const prev = (await git(["rev-parse", "HEAD"])).out;
  const ff = await git(["merge", "--ff-only", devBranch(id)]);
  if (ff.code !== 0) return { ok: false, text: `⚠️ Couldn't put #${id} in place: ${ff.out.split("\n").pop()}` };
  const sha = (await git(["rev-parse", "HEAD"])).out;
  // Two fixes going live before Pip got to restart: one restart for both, and an undo would take back both (from the
  // version before the first one), so a broken pair can't leave half of it in place.
  const pending = readJson(SHIP_FILE, null);
  const together = pending && !pending.rolledBack && !pending.starts ? pending : null;
  const ids = [...(together ? together.ids || [together.id] : []), Number(id)];
  writeJson(SHIP_FILE, { id: Number(id), ids, prev: together ? together.prev : prev, sha, at: Date.now(), starts: 0 });
  fs.writeFileSync(path.join(DATA_DIR, "restart.flag"), `dev ship #${ids.join(", #")}`);
  saveDevItem({ id, state: "shipping", prev, sha });
  return { ok: true, text: `🚀 Shipping self-fix #${id} (${item.files?.length || 0} file${item.files?.length === 1 ? "" : "s"}). I'll restart as soon as I'm idle and tell you when I'm back. If the new version can't start, I go back to the old one by myself.` };
}

// Called once WhatsApp is connected after a start: was this start the one after "ship N"? Then the update works:
// say so and tidy up its copy. If tools/ship-check.mjs had to undo it, say that instead.
// healthy (review 2026-11-13): WhatsApp connecting used to be the only proof, so a fix that broke reading or answering
// your messages still counted as good. Now core.js passes a check (a self-chat round trip and the instruction rule);
// if it fails, the update is marked as failed and Pip restarts, so tools/ship-check.mjs undoes it.
export async function afterStart({ healthy = null } = {}) {
  const s = readJson(SHIP_FILE, null);
  if (!s) return null;
  const ids = s.ids || [s.id];
  const names = ids.map((i) => `#${i}`).join(" and ");
  const one = ids.length === 1;
  if (!s.rolledBack && healthy) {
    let h;
    try {
      h = await healthy();
    } catch (e) {
      h = { ok: false, why: String(e?.message || e) };
    }
    if (h?.inconclusive) return null; // WhatsApp went away mid-check: the next start checks again (and counts)
    if (!h?.ok) {
      writeJson(SHIP_FILE, { ...s, starts: Math.max(s.starts || 0, FAILED_STARTS), healthFailed: String(h?.why || "the health check failed").slice(0, 200) });
      fs.writeFileSync(path.join(DATA_DIR, "restart.flag"), `self-fix ${names} failed its health check`);
      return `⚠️ Self-fix ${names} started, but my health check failed (${String(h?.why || "no reason given").slice(0, 120)}), so I'm undoing ${one ? "it" : "them"} and restarting on the version before.`;
    }
  }
  fs.rmSync(path.join(DATA_DIR, SHIP_FILE), { force: true });
  if (s.rolledBack) {
    for (const i of ids) saveDevItem({ id: i, state: "rolled back" });
    const item = devItem(ids[0]);
    if (s.healthFailed) return `⚠️ Self-fix ${names} started but failed my health check (${s.healthFailed}), so I went back to the version before ${one ? "it" : "them"} (an "undo" commit, nothing lost). ${one ? "Its copy is" : "Their copies are"} kept in ${DEV_ROOT} for a look.`;
    return `⚠️ Self-fix ${names} made me fail to start ${s.starts - 1} times, so I went back to the version before ${one ? "it" : "them"} (an "undo" commit, nothing lost). ${one ? "Its copy is" : "Their copies are"} kept in ${DEV_ROOT} for a look. Try again with */dev*${one && item?.request ? ` “${(item.title || item.request).slice(0, 60)}”` : ""}.`;
  }
  const fixes = [];
  for (const i of ids) {
    saveDevItem({ id: i, state: "live" });
    await removeWorktree(i, { keepBranch: false }).catch((e) => console.log(`Couldn't remove self-fix #${i}'s copy:`, e?.message || e));
    const item = devItem(i);
    if (item?.fix) fixes.push(`${one ? "" : `#${i}: `}${item.fix}`);
  }
  return `✅ Self-fix ${names} ${one ? "is" : "are"} live and I'm back.${fixes.length ? `\n${fixes.join("\n")}` : ""}`;
}

// "drop N": throw a self-fix away (its copy and branch). Never touches what's live.
export async function drop(id) {
  const item = devItem(id);
  if (!item) return `⚠️ There's no self-fix #${id}.`;
  if (["live", "shipping"].includes(item.state)) return `⚠️ Self-fix #${id} is already ${item.state}; dropping it now wouldn't undo it.`;
  await removeWorktree(id).catch((e) => console.log(`Couldn't remove self-fix #${id}'s copy:`, e?.message || e));
  saveDevItem({ id, state: "dropped" });
  return `🗑️ Dropped self-fix #${id}. Nothing of it went live.`;
}

// The lessons in docs/SELF-FIX.md ("- **2026-11-12 · …**" entries under "## Lessons").
export function lessonCount(dir = OWN_FOLDER) {
  const text = readNotes(dir);
  const lessons = text.split(/^## Lessons\s*$/m)[1] || "";
  return (lessons.match(/^- \*\*/gm) || []).length;
}

const STATE_ICON = { working: "🛠️", "waiting for your answer": "❓", "ready to ship": "📦", "tests failed": "❌", "no changes": "➖", failed: "⚠️", shipping: "🚀", live: "✅", "rolled back": "↩️", dropped: "🗑️" };
export const stateIcon = (s) => STATE_ICON[s] || "•";

// /dev with nothing after it: the self-fixes, newest first.
// Hidden ones (/clear dev, src/clear.js) are left out unless all is true (/dev all).
export function describeDev(items = loadDev().items, n = 8, { all = false } = {}) {
  const head = `🔧 *Pip's self-fixes* · ${lessonCount()} lesson${lessonCount() === 1 ? "" : "s"} learned so far`;
  const hidden = all ? 0 : items.filter((d) => d.hidden).length;
  if (!all) items = items.filter((d) => !d.hidden);
  if (!items.length && hidden) return `${head}\nNothing open: ${hidden} finished one${hidden === 1 ? " is" : "s are"} hidden (*/dev all* shows them). Tell me what to fix or add: */dev …*`;
  if (!items.length) return `${head}\nNone yet. Tell me what to fix or add: */dev the /week list skips Sundays* (I ask for your yes first; once it's fixed and my checks pass, it goes live by itself).`;
  const rows = [...items].reverse().slice(0, n).map((d) => {
    const next = d.state === "ready to ship" ? ` · *ship ${d.id}* / *drop ${d.id}*` : d.state === "waiting for your answer" ? ` · reply */dev #${d.id} …*` : "";
    return `${stateIcon(d.state)} #${d.id} ${d.state}${next}\n   “${String(d.title || d.request).slice(0, 80)}”${d.files?.length ? ` · ${d.files.length} file${d.files.length === 1 ? "" : "s"}` : ""}`;
  });
  return `${head}\n${rows.join("\n")}${hidden ? `\n_${hidden} finished one${hidden === 1 ? "" : "s"} hidden (*/dev all* shows them)._` : ""}`;
}
