// Saves tasks and bot state as JSON files in the "data" folder.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.ASSISTANT_DATA_DIR || path.join(here, "..", "data");

// In-memory cache: a file is only re-read and re-parsed when it changed on disk (checked by modification time and
// size). Callers get their own copy, so changing it without saving never leaks into the cache.
const cache = new Map(); // file → { mtimeMs, size, data }

function readJson(file, fallback) {
  const full = path.join(DATA_DIR, file);
  try {
    const st = fs.statSync(full);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return structuredClone(hit.data);
    const data = JSON.parse(fs.readFileSync(full, "utf8"));
    cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, data });
    return structuredClone(data);
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const target = path.join(DATA_DIR, file);
  const tmp = target + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, target);
  const st = fs.statSync(target);
  cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, data: structuredClone(value) });
}

// ---- dates ("YYYY-MM-DD" or "YYYY-MM-DD HH:mm", local time) ----

export function parseLocal(str) {
  if (!str) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(str.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  return new Date(+y, +mo - 1, +d, h ? +h : 0, mi ? +mi : 0);
}

export function formatLocal(date, withTime = true) {
  const p = (n) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  return withTime ? `${day} ${p(date.getHours())}:${p(date.getMinutes())}` : day;
}

// ---- tasks ----

export function loadTasks() {
  return readJson("tasks.json", { nextId: 1, tasks: [] });
}

function saveTasks(db) {
  writeJson("tasks.json", db);
}

const FIELDS = ["title", "notes", "due", "remind_at", "priority", "category", "repeat"];
export const REPEATS = ["daily", "weekdays", "weekly", "monthly", "yearly"];

// Next occurrence of a repeating date ("YYYY-MM-DD" or "YYYY-MM-DD HH:mm").
export function nextOccurrence(str, repeat, from = new Date()) {
  const base = parseLocal(str) || new Date(from.getFullYear(), from.getMonth(), from.getDate(), 9, 0);
  const hasTime = !str || str.includes(":");
  const d = new Date(base);
  const advance = () => {
    if (repeat === "daily") d.setDate(d.getDate() + 1);
    else if (repeat === "weekdays") do d.setDate(d.getDate() + 1); while ([0, 6].includes(d.getDay()));
    else if (repeat === "weekly") d.setDate(d.getDate() + 7);
    else if (repeat === "monthly") d.setMonth(d.getMonth() + 1);
    else if (repeat === "yearly") d.setFullYear(d.getFullYear() + 1);
  };
  advance();
  // skip occurrences already in the past (e.g. a daily task finished days late)
  for (let i = 0; i < 400 && d < from && REPEATS.includes(repeat); i++) advance();
  return formatLocal(d, hasTime);
}

export function addTasks(items) {
  const db = loadTasks();
  const created = [];
  for (const item of items) {
    const task = { id: db.nextId++, done: false, reminded: false, created: formatLocal(new Date()) };
    for (const f of FIELDS) task[f] = item[f] ?? null;
    task.priority = task.priority || "normal";
    if (!REPEATS.includes(task.repeat)) task.repeat = null;
    db.tasks.push(task);
    created.push(task);
  }
  saveTasks(db);
  return created;
}

export function updateTask(id, changes) {
  const db = loadTasks();
  const task = db.tasks.find((t) => t.id === id);
  if (!task) return null;
  for (const f of FIELDS) {
    if (changes[f] !== undefined && changes[f] !== null) task[f] = changes[f];
  }
  if (task.repeat === "none" || (task.repeat && !REPEATS.includes(task.repeat))) task.repeat = null;
  if (changes.due || changes.remind_at) task.reminded = false;
  saveTasks(db);
  return task;
}

export function setDone(ids, done = true) {
  const db = loadTasks();
  const changed = db.tasks.filter((t) => ids.includes(t.id));
  for (const t of changed) {
    const wasDone = t.done;
    t.done = done;
    t.completed = done ? formatLocal(new Date()) : null;
    // Repeating task: finishing it schedules the next one.
    if (done && !wasDone && t.repeat && !t.followUp) {
      const next = { ...t, id: db.nextId++, done: false, reminded: false, completed: null, followUp: null, created: formatLocal(new Date()) };
      next.due = nextOccurrence(t.due, t.repeat);
      if (t.remind_at) {
        const shift = (parseLocal(next.due) || new Date()) - (parseLocal(t.due) || new Date());
        next.remind_at = t.due ? formatLocal(new Date(parseLocal(t.remind_at).getTime() + shift)) : null;
      }
      db.tasks.push(next);
      t.followUp = next.id;
      t.nextDue = next.due;
    }
  }
  saveTasks(db);
  return changed;
}

export function deleteTasks(ids) {
  const db = loadTasks();
  const removed = db.tasks.filter((t) => ids.includes(t.id));
  db.tasks = db.tasks.filter((t) => !ids.includes(t.id));
  saveTasks(db);
  return removed;
}

export function openTasks() {
  return loadTasks().tasks.filter((t) => !t.done);
}

// When a reminder should fire: remind_at if set, otherwise due if it has a time.
export function reminderTime(task) {
  if (task.remind_at) return parseLocal(task.remind_at);
  if (task.due && task.due.includes(":")) return parseLocal(task.due);
  return null;
}

export function takeDueReminders(now = new Date()) {
  const db = loadTasks();
  const due = db.tasks.filter((t) => {
    if (t.done || t.reminded) return false;
    const at = reminderTime(t);
    return at && at <= now;
  });
  for (const t of due) t.reminded = true;
  if (due.length) saveTasks(db);
  return due;
}

// ---- bot state (which chat to use, recent conversation, digest date) ----

export function loadState() {
  return readJson("state.json", { chatId: null, history: [], lastDigest: null });
}

export function saveState(state) {
  writeJson("state.json", state);
}

// botText is what you see; forAi (if given) is the version Claude may see later (without other people's messages).
// lanes: which skills the exchange used (["whatsapp"], ["laptop", "tasks"], ["haiku"]…), so other areas can hide it.
export function rememberExchange(userText, botText, source = "whatsapp", who = "pip", forAi = null, lanes = null) {
  const state = loadState();
  const entry = { at: formatLocal(new Date()), ts: Date.now(), you: userText, assistant: botText, source, who };
  if (Array.isArray(lanes)) entry.lanes = lanes;
  if (forAi !== null && forAi !== botText) entry.forAi = forAi;
  state.history.push(entry);
  state.history = state.history.slice(-200); // older exchanges get summarised into summary.md (see brain.js)
  saveState(state);
}

// Short context for Claude: only the last few exchanges.
export function recentHistory(n = 6) {
  return loadState().history.slice(-n);
}

export function trimHistory(keep) {
  const state = loadState();
  state.history = keep > 0 ? state.history.slice(-keep) : [];
  saveState(state);
}

// ---- past conversations (/resume, like Claude Code's) ----
// Starting a fresh chat saves the old conversation in data/sessions/; /resume lists them and /resume N continues one
// (the current conversation is saved first, so nothing is lost). Exchanges keep their area tags and redacted copies,
// so a resumed conversation is exactly as private as it was. The newest 50 are kept.
const SESSIONS_DIR = path.join(DATA_DIR, "sessions");
const MAX_SESSIONS = 50;

export function saveSession(history) {
  const own = (history || []).filter((h) => h && h.you);
  if (!own.length) return null;
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  const first = own.find((h) => !String(h.you).startsWith("/") && !/^\(/.test(h.you)) || own[0];
  const id = `${own[own.length - 1].ts || Date.now()}`;
  const session = { id, started: own[0].at, ended: own[own.length - 1].at, title: String(first.you).replace(/\s+/g, " ").slice(0, 60), count: own.length, history: own };
  fs.writeFileSync(path.join(SESSIONS_DIR, `${id}.json`), JSON.stringify(session));
  const all = listSessions(1000);
  for (const old of all.slice(MAX_SESSIONS)) fs.rmSync(path.join(SESSIONS_DIR, `${old.id}.json`), { force: true });
  return session;
}

// The self-chat text messages of the current session (your typed messages to Pip and Pip's text replies), so /new can
// clear them from WhatsApp (src/whatsapp-guard.js deleteSessionTexts). Only ids; the text itself is in the history.
export function addSessionMsg(id) {
  if (!id) return;
  const state = loadState();
  state.sessionMsgs = [...(state.sessionMsgs || []), id].slice(-3000);
  saveState(state);
}

// The list, emptied (a new session starts with none).
export function takeSessionMsgs() {
  const state = loadState();
  const ids = state.sessionMsgs || [];
  state.sessionMsgs = [];
  saveState(state);
  return ids;
}

// Newest first: [{ id, started, ended, title, count }]
export function listSessions(n = 10) {
  let files = [];
  try {
    files = fs.readdirSync(SESSIONS_DIR).filter((f) => /^\d+\.json$/.test(f));
  } catch {}
  return files
    .map((f) => {
      try {
        const { id, started, ended, title, count } = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, f), "utf8"));
        return { id, started, ended, title, count };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => Number(b.id) - Number(a.id))
    .slice(0, n);
}

// Continue an old conversation: the current one is saved as a session, the chosen one becomes the current one.
export function resumeSession(id) {
  const file = path.join(SESSIONS_DIR, `${id}.json`);
  let session;
  try {
    session = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  const state = loadState();
  saveSession(state.history);
  fs.rmSync(file, { force: true });
  state.history = session.history;
  state.lastLanes = [];
  saveState(state);
  setPending(null);
  return session;
}

// ---- running summary (data/summary.md): what Pip has learned, appended as context fills up ----

const SUMMARY = () => path.join(DATA_DIR, "summary.md");

export function readSummary() {
  try {
    return fs.readFileSync(SUMMARY(), "utf8");
  } catch {
    return "";
  }
}

export function appendSummary(notes) {
  if (!notes.length) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const head = readSummary() ? "" : "# What Pip has learned\n\nAppended automatically when the conversation context fills up. Newest at the bottom.\n";
  fs.appendFileSync(SUMMARY(), `${head}\n## ${formatLocal(new Date())}\n${notes.map((n) => `- ${n}`).join("\n")}\n`);
}

// An open question Pip asked (e.g. "which Sam?"), so your next message can answer it.
// One question is asked at a time; others asked in the same answer wait their turn in `then` (askPending).
// Questions run out: a yes/no after 10 minutes (a late "yes" must not trigger anything), "which one?" after 30.
export const CONFIRM_MAX_AGE = 10 * 60_000;
export const OPEN_MAX_AGE = 30 * 60_000;
export const isConfirm = (p) => String(p?.type || "").startsWith("confirm_");

export function getPending(now = Date.now()) {
  const state = loadState();
  const p = state.pending;
  if (!p) return null;
  const age = now - (parseLocal(p.at)?.getTime() ?? 0);
  if (age > (isConfirm(p) ? CONFIRM_MAX_AGE : OPEN_MAX_AGE)) {
    state.pending = null; // too old: dropped together with anything waiting behind it
    saveState(state);
    return null;
  }
  return p;
}

export function setPending(pending) {
  const state = loadState();
  state.pending = pending ? { ...pending, at: formatLocal(new Date()) } : null;
  saveState(state);
}

// Asks a question without overwriting one already waiting (before 2026-11-10, a second "Send draft?" in the same
// answer replaced the first, so only the last draft could be approved). Yes/no questions go before "which one?"
// questions; otherwise first asked, first answered. `replace`: a question of that type already waiting is updated in
// its place (several laptop actions share one yes). Returns true if this question is the one being asked now.
export function askPending(p, { replace = null } = {}) {
  const cur = getPending();
  if (!cur) {
    setPending(p);
    return true;
  }
  const { then = [], ...first } = cur;
  const list = [first, ...then];
  const at = replace ? list.findIndex((q) => q.type === replace) : -1;
  if (at >= 0) list[at] = { ...p, at: list[at].at };
  else if (isConfirm(p)) list.splice(list.filter(isConfirm).length, 0, p);
  else list.push(p);
  const [head, ...rest] = list;
  const state = loadState();
  // The question being asked keeps its own clock; one that just moved to the front starts a fresh one.
  state.pending = { ...head, at: head.at || formatLocal(new Date()), then: rest.map(({ at: _at, ...q }) => q) };
  saveState(state);
  return head === p || (at === 0 && replace === p.type);
}

// The waiting question of this type (the one being asked, or one waiting its turn).
export function pendingOfType(type) {
  const cur = getPending();
  if (!cur) return null;
  return [cur, ...(cur.then || [])].find((q) => q.type === type) || null;
}

// The current question was answered: the next one waiting (if any) is asked now. Returns it, or null.
export function nextPending() {
  const state = loadState();
  const [next, ...rest] = state.pending?.then || [];
  state.pending = next ? { ...next, then: rest, at: formatLocal(new Date()) } : null;
  saveState(state);
  return state.pending;
}

// ---- long-term memory: facts you asked Pip to remember ----

export function loadMemory() {
  return readJson("memory.json", { nextId: 1, facts: [] });
}

export function remember(text) {
  const db = loadMemory();
  const clean = String(text).trim();
  if (!clean || db.facts.some((f) => f.text.toLowerCase() === clean.toLowerCase())) return null;
  const fact = { id: db.nextId++, text: clean, added: formatLocal(new Date(), false) };
  db.facts.push(fact);
  writeJson("memory.json", db);
  return fact;
}

export function forget(ids) {
  const db = loadMemory();
  const removed = db.facts.filter((f) => ids.includes(f.id));
  db.facts = db.facts.filter((f) => !ids.includes(f.id));
  writeJson("memory.json", db);
  return removed;
}

// Reminders and summaries shown in the dashboard.
// ---- laptop job history: so Pip knows what its jobs already did ("run it", "open the folder") ----

export function recordJob(job) {
  const state = loadState();
  const list = (state.jobs || []).filter((j) => j.id !== job.id);
  state.jobs = [...list, { ...job, at: formatLocal(new Date()) }].slice(-10);
  saveState(state);
}

export function recentJobs() {
  return loadState().jobs || [];
}

// After a restart nothing is running any more: anything still marked running was cut off.
// Returns the jobs that were cut off, so Pip can tell you (and you can /rerun them).
export function markJobsInterrupted() {
  const state = loadState();
  const cut = (state.jobs || []).filter((j) => j.state === "running");
  if (!cut.length) return [];
  state.jobs = state.jobs.map((j) => (j.state === "running" ? { ...j, state: "interrupted (Pip restarted)" } : j));
  saveState(state);
  return cut;
}

export function addNotice(kind, text) {
  const state = loadState();
  state.notices = [...(state.notices || []), { at: formatLocal(new Date()), kind, text }].slice(-50);
  saveState(state);
}

// ---- internship / job applications you logged (see src/apps.js) ----

export function loadApps() {
  return readJson("apps.json", { nextId: 1, apps: [] });
}

export function saveApps(db) {
  writeJson("apps.json", db);
}

// ---- your picks: answers to "which one?" that Pip reuses (see src/picks.js) ----

export function loadPicks() {
  const p = readJson("picks.json", {});
  return { chats: p.chats || {}, projects: p.projects || {}, folders: p.folders || {} };
}

export function savePicks(picks) {
  writeJson("picks.json", picks);
}

// ---- outbox: self-chat messages that couldn't go out yet (see src/outbox.js) ----

const OUTBOX_MAX = 30;

export function loadOutbox() {
  return readJson("outbox.json", []);
}

export function addOutbox(kind, text, at = Date.now(), meta = null) {
  writeJson("outbox.json", [...loadOutbox(), { kind, text, at, ...(meta ? { meta } : {}) }].slice(-OUTBOX_MAX));
}

// Takes everything out (so two deliveries can't send the same message twice).
export function takeOutbox() {
  const items = loadOutbox();
  if (items.length) writeJson("outbox.json", []);
  return items;
}

// Puts back what couldn't go out, ahead of anything kept meanwhile, so the order stays the same.
export function putBackOutbox(items) {
  if (items.length) writeJson("outbox.json", [...items, ...loadOutbox()].slice(-OUTBOX_MAX));
}

// ---- drafts to other people (sent only after the owner approves) ----

export function loadDrafts() {
  return readJson("drafts.json", { nextId: 1, drafts: [] });
}

function saveDrafts(db) {
  writeJson("drafts.json", db);
}

export function addDraft({ chatId, toName, text }) {
  const db = loadDrafts();
  const draft = { id: db.nextId++, chatId, toName, text, status: "pending", created: formatLocal(new Date()) };
  db.drafts.push(draft);
  saveDrafts(db);
  return draft;
}

export function getDraft(id) {
  return loadDrafts().drafts.find((d) => d.id === id) || null;
}

export function editDraft(id, text) {
  const db = loadDrafts();
  const d = db.drafts.find((x) => x.id === id && x.status === "pending");
  if (!d) return null;
  d.text = text;
  saveDrafts(db);
  return d;
}

// Called only from the owner's own action (dashboard click or "send #N" typed by the owner).
export function approveDraft(id) {
  const db = loadDrafts();
  const d = db.drafts.find((x) => x.id === id && x.status === "pending");
  if (!d) return null;
  d.status = "approved";
  d.approvedText = d.text;
  saveDrafts(db);
  return d;
}

// WhatsApp's ✓✓: the sent draft reached their phone (src/delivery.js).
export function markDelivered(id, at) {
  const db = loadDrafts();
  const d = db.drafts.find((x) => x.id === id);
  if (!d) return null;
  d.delivered = at;
  saveDrafts(db);
  return d;
}

export function finishDraft(id, status, error = null) {
  const db = loadDrafts();
  const d = db.drafts.find((x) => x.id === id);
  if (!d) return null;
  d.status = status; // "sent" | "failed" | "discarded"
  d.finished = formatLocal(new Date());
  if (error) d.error = error;
  saveDrafts(db);
  return d;
}

// ---- formatting for WhatsApp ----

const PRI = { high: "🔴", normal: "🟡", low: "🟢" };

export function describeTask(t) {
  let line = `${PRI[t.priority] || "•"} *#${t.id}* ${t.title}`;
  if (t.due) line += ` — due ${t.due}`;
  if (t.remind_at) line += ` (⏰ ${t.remind_at})`;
  if (t.repeat) line += ` ↻ ${t.repeat}`;
  return line;
}

export function taskListText(tasks) {
  if (!tasks.length) return "No open tasks. 🎉";
  const sorted = [...tasks].sort((a, b) => {
    const ad = parseLocal(a.due)?.getTime() ?? Infinity;
    const bd = parseLocal(b.due)?.getTime() ?? Infinity;
    return ad - bd || a.id - b.id;
  });
  return sorted.map(describeTask).join("\n");
}
