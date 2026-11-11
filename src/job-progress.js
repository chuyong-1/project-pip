// Live progress for laptop jobs, and checking what a job says it did against the real files.
// Used by src/laptop.js (both engines feed it steps) and src/laptop-control.js (sends the updates to you).
import fs from "fs";
import os from "os";
import path from "path";

const HOME = os.homedir();
const BAR = 10;

// "give me updates every 10 minutes" / "update me every half hour" / "har 15 min update do" → minutes, or null when
// your message doesn't ask for timed updates. Read from YOUR words by code (never chosen by the AI). 1 to 120 minutes.
const UPDATE_WORD = /\b(?:updates?|progress|status|report|ping|tell me|message me|text me|let me know|check ?in|bata(?:o|na|te)?)\b/i;
export function updatesEvery(text) {
  const t = String(text || "");
  if (!UPDATE_WORD.test(t)) return null;
  let min = null;
  let m;
  if ((m = t.match(/\b(?:every|each|har)\s+(\d{1,3})\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|ghante)\b/i))) min = Number(m[1]) * (/^(?:h|g)/i.test(m[2]) ? 60 : 1);
  else if (/\b(?:every|each|har)\s+half(?:\s+an?)?\s+hour\b/i.test(t)) min = 30;
  else if (/\b(?:every|each|har)\s+(?:an?\s+)?(?:hour|ghante)\b|\bhourly\b/i.test(t)) min = 60;
  else if (/\b(?:every|each|har)\s+(?:a\s+)?(?:minute|min)\b/i.test(t)) min = 1;
  if (!min) return null;
  return Math.max(1, Math.min(120, min));
}

// "▓▓▓▓░░░░░░"
export function progressBar(frac) {
  const n = Math.round(Math.max(0, Math.min(1, frac)) * BAR);
  return "▓".repeat(n) + "░".repeat(BAR - n);
}

const short = (p) => path.basename(String(p).replace(/[\\/]+$/, "")) || String(p);
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

// A shell command → what it's doing, in plain words ("writing snake.html", "testing it").
export function describeCommand(cmd) {
  const c = String(cmd || "");
  let m;
  if (/\b(?:npm (?:run )?test|pytest|jest|vitest|node --check|py_compile|unittest|tsc\b|eslint|htmlhint)/i.test(c)) return "testing it";
  if ((m = c.match(/(?:Set-Content|Add-Content|Out-File|New-Item)\b[^;|]*?['"]?([^'";|\s]+\.[a-z0-9]{1,5})['"]?/i))) return `writing ${short(m[1])}`;
  if (/\b(?:npm|pip|pip3|winget|choco|yarn|pnpm)\s+(?:install|add)\b/i.test(c)) return "installing what it needs";
  if ((m = c.match(/\b(?:node|python|py|python3)\s+['"]?([^'"\s]+\.(?:js|mjs|py))/i))) return `running ${short(m[1])} to check it`;
  if (/\b(?:mkdir|md)\b|New-Item\b[^;|]*Directory/i.test(c)) return "making folders";
  if (/\b(?:Get-ChildItem|dir|ls|Get-Content|cat|type|rg|findstr|Select-String|Test-Path)\b/i.test(c)) return "looking at the files";
  if (/\b(?:Remove-Item|del|rm|rmdir)\b/i.test(c)) return "removing files";
  if (/\b(?:Move-Item|Copy-Item|move|copy|robocopy|Rename-Item|ren)\b/i.test(c)) return "moving files";
  return "working on it";
}

// The first sentence of something the job said, without markdown links.
export const firstSentence = (t) =>
  clip(String(t || "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*_]/g, "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s/)[0], 110);

// One job's progress. stages: e.g. ["planning", "building"]. Steps nudge the bar forward inside a stage; a checklist
// from the job itself (Codex's plan / Claude's to-do list) moves it exactly.
export function tracker(stages, base = HOME) {
  const p = { stages, stage: 0, steps: 0, step: "starting", todo: null, files: new Set(), started: Date.now(), changedAt: Date.now() };
  p.next = () => {
    p.stage = Math.min(p.stage + 1, stages.length - 1);
    p.steps = 0;
    p.todo = null;
    p.changedAt = Date.now();
  };
  p.add = ({ step, file, todo } = {}) => {
    if (file) p.files.add(path.resolve(base, String(file)));
    if (todo?.total) p.todo = todo;
    if (step && step !== p.step) {
      p.step = step;
      p.steps++;
      p.changedAt = Date.now();
    }
  };
  p.exact = () => Boolean(p.todo?.total);
  p.frac = () => {
    const per = 1 / stages.length;
    const inside = p.todo?.total ? p.todo.done / p.todo.total : 1 - Math.pow(0.9, p.steps); // never reaches 100% on guesses
    return Math.min(0.97, p.stage * per + per * Math.min(0.95, inside));
  };
  p.minutes = () => Math.max(0, Math.round((Date.now() - p.started) / 60000));
  // "▓▓▓▓░░░░░░ ~40% · writing snake.html · 3 min"
  p.line = () => `${progressBar(p.frac())} ${p.exact() ? "" : "~"}${Math.round(p.frac() * 100)}% · ${stages.length > 1 ? `${stages[p.stage]}: ` : ""}${p.step} · ${p.minutes()} min`;
  return p;
}

// ---- checking a job's claims ----
// Paths the summary mentions: inside backticks, markdown links, or written out (C:\..., Desktop\...). Paths may contain
// spaces ("Tic Tac Toe"), so for a written-out path the longest version that exists wins.
const ROOTS = "(?:[A-Za-z]:[\\\\/]|~[\\\\/]|(?:Desktop|Documents|Downloads|Pictures|Music|Videos|OneDrive)[\\\\/])";
const resolve = (p) => path.resolve(HOME, String(p).trim().replace(/^~[\\/]/, "").replace(/^["']|["']$/g, ""));

export function mentionedPaths(text) {
  const t = String(text || "");
  const found = new Map(); // resolved path → { path, exists }
  const take = (raw) => {
    const p = resolve(raw.replace(/[.,;:!?]+$/, ""));
    if (!found.has(p)) found.set(p, { path: p, exists: fs.existsSync(p) });
  };
  // `C:\...` or [name](C:/...)
  for (const m of t.matchAll(new RegExp(`\`(${ROOTS}[^\`\\n]+)\``, "g"))) take(m[1]);
  for (const m of t.matchAll(new RegExp(`\\]\\((${ROOTS}[^)\\n]+)\\)`, "g"))) take(decodeURI(m[1]));
  // Written out: longest prefix that exists; otherwise, if it names a file (has an extension), that file is claimed.
  const bare = t.replace(/`[^`\n]*`/g, " ").replace(/\]\([^)\n]*\)/g, "] ");
  for (const m of bare.matchAll(new RegExp(`${ROOTS}[^\\n"*<>|\`\\])]+`, "g"))) {
    const seg = m[0].replace(/[\s.,;:!?]+$/, "");
    const cuts = [...seg.matchAll(/(?=\s|$)/g)].map((x) => x.index).filter((i) => i > 3).reverse();
    const hit = cuts.map((i) => seg.slice(0, i).replace(/[.,;:!?]+$/, "")).find((c) => fs.existsSync(resolve(c)));
    if (hit) take(hit);
    else {
      const file = seg.match(/^.*?\.[A-Za-z0-9]{1,5}(?=$|[\s.,;:!?])/);
      if (file && !/\s(?:and|or|with|to|in|at|for|then|so|but|which|that)\s/i.test(file[0])) take(file[0]);
    }
  }
  return [...found.values()];
}

const MAKES = /\b(?:create|make|build|write|save|generate|set ?up|banao|add)\b/i;

// Does the job itself say part of it didn't work? (Real miss, 2026-11-10: "Windows reported an access error, so I
// couldn't confirm…" was still headed "done".) Then the heading says so, whatever the file check found.
const PROBLEM = /\b(?:couldn[’']?t|could not|can[’']?t|cannot|wasn[’']?t able|weren[’']?t able|unable to|not able to|failed|fails|didn[’']?t (?:work|open|start|run|finish)|access (?:error|denied|is denied)|permission denied|blocked|error(?:s)? (?:came up|appeared|occurred)|reported an? (?:access )?error|timed out|isn[’']?t working|not working)\b/i;
const FINE = /\b(?:no errors?|without (?:any )?errors?|fixed (?:the|an?|all)|all (?:checks|tests) passed)\b/gi;
export function reportsProblem(summary) {
  return PROBLEM.test(String(summary || "").replace(FINE, ""));
}

// What Pip adds under a finished job: the files it mentions that really exist, and loud warnings for any it says it
// made that aren't there. A job is never reported as fine on its own word alone.
export function checkClaims(task, summary, touched = []) {
  const ment = mentionedPaths(summary);
  const missing = ment.filter((m) => !m.exists);
  const there = ment.filter((m) => m.exists);
  const touchedThere = [...touched].filter((f) => fs.existsSync(f));
  const lines = [];
  if (missing.length) lines.push(`⚠️ *Couldn't find on the laptop:* ${missing.slice(0, 4).map((m) => m.path).join(", ")}. The job says it made ${missing.length === 1 ? "this" : "these"}, but ${missing.length === 1 ? "it isn't" : "they aren't"} there.`);
  if (there.length) lines.push(`✅ Checked: ${there.length === 1 ? `${short(there[0].path)} is there` : `the ${there.length} files/folders it mentions are there`}.`);
  else if (!missing.length && touchedThere.length) lines.push(`✅ Checked: it changed ${touchedThere.length} file${touchedThere.length === 1 ? "" : "s"} (${touchedThere.slice(0, 3).map(short).join(", ")}${touchedThere.length > 3 ? "…" : ""}).`);
  else if (!missing.length && MAKES.test(task)) lines.push("ℹ️ I couldn't double-check this one: the job didn't name any files. Have a look before relying on it.");
  return { ok: !missing.length, missing: missing.map((m) => m.path), there: there.map((m) => m.path), text: lines.join("\n") };
}
