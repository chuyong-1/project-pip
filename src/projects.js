// Your coding projects, from the Claude Code and Codex sessions on this laptop (owner's request, 2026-11-09:
// "pip can access claude and codex chats for code… if i ask whats the status for this project it should tell me
// where it is and where can i further it from there… like remote control… through whatsapp for both").
// Only file names, folders, dates and titles are read here; what a session says stays in that session (the status
// and continue jobs in src/laptop.js ask the session itself, on the laptop).
import fs from "fs";
import os from "os";
import path from "path";
import { similar } from "./messages.js";

const HOME = os.homedir();
const CLAUDE_DIR = path.join(HOME, ".claude", "projects");
const CODEX_DIR = path.join(HOME, ".codex");
export const OWN_FOLDER = path.join(HOME, "Desktop", "my personal");
// Scratch and temporary places are not projects, and neither are the copies Pip fixes itself in (~/.pip-dev, src/dev.js).
const NOT_A_PROJECT = /\\AppData\\|\\Temp\\|\\\.pip-dev\\|scratch|^[A-Za-z]:\\Users\\[^\\]+\\?$/i;

const words = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, " ").trim().split(" ").filter(Boolean);

// The first part of a file (sessions can be many MB; the folder and first request are at the start).
function head(file, bytes = 65536) {
  try {
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    fs.closeSync(fd);
    return buf.subarray(0, n).toString("utf8");
  } catch {
    return "";
  }
}

// The last part of a file.
function tail(file, bytes = 65536) {
  try {
    const size = fs.statSync(file).size;
    const fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(Math.min(bytes, size));
    const n = fs.readSync(fd, buf, 0, buf.length, Math.max(0, size - bytes));
    fs.closeSync(fd);
    return buf.subarray(0, n).toString("utf8");
  } catch {
    return "";
  }
}
const CWD_RE = /"cwd":"((?:[^"\\]|\\.)*)"/g;

// Your first request in a Claude Code session, clipped (your own words; used as the session's title).
function firstAsk(text) {
  for (const line of text.split("\n")) {
    try {
      const e = JSON.parse(line);
      if (e.type !== "user" || e.isMeta) continue;
      const c = e.message?.content;
      const t = typeof c === "string" ? c : Array.isArray(c) ? c.find((b) => b.type === "text")?.text : "";
      if (t && !t.startsWith("<")) return t.replace(/\s+/g, " ").trim().slice(0, 80);
    } catch {}
  }
  return "";
}

function claudeSessions() {
  const out = [];
  let dirs = [];
  try {
    dirs = fs.readdirSync(CLAUDE_DIR);
  } catch {}
  for (const d of dirs) {
    let files = [];
    try {
      files = fs.readdirSync(path.join(CLAUDE_DIR, d)).filter((f) => f.endsWith(".jsonl")).map((f) => path.join(CLAUDE_DIR, d, f));
    } catch {}
    for (const f of files) {
      const st = fs.statSync(f);
      const text = head(f);
      // A session can start in one folder and move to another; Claude Code names its folder after where it works
      // (every character that isn't a letter or digit becomes "-"), so the folder whose name matches wins.
      const found = [...text.matchAll(CWD_RE), ...tail(f).matchAll(CWD_RE)].map((m) => m[1].replace(/\\\\/g, "\\"));
      const cwd = found.find((c) => c.replace(/[^A-Za-z0-9]/g, "-").toLowerCase() === d.toLowerCase()) || found[found.length - 1];
      if (!cwd) continue;
      out.push({ engine: "claude", id: path.basename(f, ".jsonl"), cwd, updated: st.mtimeMs, size: st.size, title: firstAsk(text) });
    }
  }
  return out;
}

function codexSessions() {
  const out = [];
  let index = [];
  try {
    index = fs.readFileSync(path.join(CODEX_DIR, "session_index.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  } catch {}
  const files = [];
  const walk = (dir) => {
    let items = [];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {}
    for (const it of items) it.isDirectory() ? walk(path.join(dir, it.name)) : it.name.endsWith(".jsonl") && files.push(path.join(dir, it.name));
  };
  walk(path.join(CODEX_DIR, "sessions"));
  for (const s of index) {
    const f = files.find((x) => x.includes(s.id));
    if (!f) continue;
    let cwd = null;
    try {
      cwd = JSON.parse(head(f, 32768).split("\n")[0])?.payload?.cwd || null;
    } catch {}
    if (!cwd) continue;
    const st = fs.statSync(f);
    out.push({ engine: "codex", id: s.id, cwd, updated: Date.parse(s.updated_at) || st.mtimeMs, size: st.size, title: String(s.thread_name || "").slice(0, 80) });
  }
  return out;
}

// [{ name, cwd, sessions: [{ engine, id, updated, size, title }] (newest first), updated }], newest project first.
export function listProjects() {
  const byFolder = new Map();
  for (const s of [...claudeSessions(), ...codexSessions()]) {
    if (NOT_A_PROJECT.test(s.cwd + "\\")) continue;
    const key = path.resolve(s.cwd).toLowerCase();
    if (!byFolder.has(key)) byFolder.set(key, { name: path.basename(s.cwd), cwd: path.resolve(s.cwd), sessions: [] });
    byFolder.get(key).sessions.push(s);
  }
  // Codex keeps quick chats in Documents\Codex\<date>\<slug>: name those by their title instead.
  const all = [...byFolder.values()].map((p) => {
    p.sessions.sort((a, b) => b.updated - a.updated);
    p.updated = p.sessions[0].updated;
    if (/\\Documents\\Codex\\\d{4}-\d{2}-\d{2}\\/i.test(p.cwd) && p.sessions[0].title) p.name = p.sessions[0].title;
    p.own = path.resolve(p.cwd).toLowerCase() === OWN_FOLDER.toLowerCase();
    return p;
  });
  return all.sort((a, b) => b.updated - a.updated);
}

// The project closest to what you describe ("study planner", "the os one", "my portfolio site").
export function findProject(query, projects = listProjects()) {
  const q = words(query).filter((w) => !["the", "my", "project", "app", "one", "repo", "code", "codebase", "for", "of", "status", "pip"].includes(w) || words(query).length === 1);
  if (!q.length) return { best: projects[0] || null, others: projects.slice(1, 4), sure: false };
  const score = (p) => {
    const name = [...words(p.name), ...(p.own ? ["pip", "assistant"] : [])];
    const flat = words(p.name).join("");
    const titles = p.sessions.flatMap((s) => words(s.title));
    let s = 0;
    if (q.join("") === flat) s += 100;
    else if (similar(q.join(""), flat)) s += 60; // "study planer" → StudyPlanner
    for (const w of q) {
      if (name.includes(w)) s += 30;
      else if (flat.includes(w) && w.length >= 3) s += 20;
      else if (name.some((n) => similar(w, n))) s += 15;
      if (titles.includes(w)) s += 5;
    }
    return s + Math.max(0, 3 - (Date.now() - p.updated) / 86_400_000 / 10); // a little nudge for recent ones
  };
  const ranked = projects.map((p) => ({ p, s: score(p) })).filter((x) => x.s >= 15).sort((a, b) => b.s - a.s);
  if (!ranked.length) return { best: null, others: projects.slice(0, 4), sure: false };
  const sure = ranked.length === 1 || ranked[0].s >= ranked[1].s + 10;
  return { best: ranked[0].p, others: ranked.slice(1, 4).map((x) => x.p), sure };
}

const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const label = (s) => (s.engine === "codex" ? "Codex" : "Claude Code");

export function describeProjects(list = listProjects(), n = 10) {
  if (!list.length) return "I couldn't find any Claude Code or Codex projects on the laptop yet.";
  return `💻 *Your projects* (newest first)\n${list.slice(0, n).map((p, i) => `${i + 1}) *${p.name}* · ${label(p.sessions[0])} · ${ago(p.updated)}\n   ${p.cwd}`).join("\n")}\nAsk *"status of <project>"*, *"carry on with <project>: <what to do>"* or *"start a new project …"*.`;
}

export const projectLabel = (p) => `${p.name} (${label(p.sessions[0])}, last worked on ${ago(p.updated)})`;

// The whole folder a project lives in, for VS Code (owner's request, 2026-11-10: "open the whole folder, not just
// the singular folder"): the highest folder above it that is itself a project or a git repo, e.g. pixelscrive\Ocr →
// pixelscrive, banao\problem → banao. It never goes up to your user folder or Downloads/Desktop/Documents themselves.
export function topFolder(dir, list = listProjects()) {
  let best = path.resolve(dir);
  const roots = new Set(list.map((p) => path.resolve(p.cwd).toLowerCase()));
  for (let d = path.dirname(best); d !== path.dirname(d); d = path.dirname(d)) {
    const rel = path.relative(HOME, d);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || rel.split(path.sep).length < 2) break;
    if (roots.has(d.toLowerCase()) || fs.existsSync(path.join(d, ".git"))) best = d;
  }
  return best;
}

// Where a new project goes: "in downloads" / "on my desktop" / "in documents", otherwise ~/Projects.
export function newProjectFolder(name, where = "") {
  // Letters, digits, dots, dashes and underscores only, so it also works as a GitHub repo name.
  const clean = String(name || "new-project").replace(/[^A-Za-z0-9._ -]+/g, " ").trim().replace(/[\s-]+/g, "-").replace(/^[.-]+|[.-]+$/g, "").slice(0, 60) || "new-project";
  const base = /download/i.test(where) ? "Downloads" : /desktop/i.test(where) ? "Desktop" : /document/i.test(where) ? "Documents" : "Projects";
  let dir = path.join(HOME, base, clean);
  for (let i = 2; fs.existsSync(dir); i++) dir = path.join(HOME, base, `${clean}-${i}`);
  return dir;
}
