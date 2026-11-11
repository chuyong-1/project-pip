// Your tasks and reminders (data/tasks.json), and how they're written in WhatsApp.
import { readJson, writeJson, parseLocal, formatLocal, normalizeWhen } from "./json.js";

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

// due / remind_at kept as "YYYY-MM-DD[ HH:mm]". A date that can't be read is left out and named in `unread` on the
// returned copy (not saved), so Pip asks instead of keeping a reminder that would never fire.
function setDates(task, from, { keepNull = false } = {}) {
  const unread = [];
  for (const f of ["due", "remind_at"]) {
    if (from[f] === undefined || (keepNull && from[f] === null)) continue;
    const v = normalizeWhen(from[f]);
    if (v === undefined) unread.push(String(from[f]));
    else task[f] = v;
  }
  return unread;
}
const withUnread = (task, unread) => (unread.length ? { ...task, unread } : task);
const toId = (x) => (typeof x === "string" && /^\s*#?\d+\s*$/.test(x) ? Number(x.replace("#", "")) : x);
const toIds = (ids) => (Array.isArray(ids) ? ids : [ids]).map(toId);

export function addTasks(items) {
  const db = loadTasks();
  const created = [];
  for (const item of items) {
    const task = { id: db.nextId++, done: false, reminded: false, created: formatLocal(new Date()) };
    for (const f of FIELDS) task[f] = item[f] ?? null;
    task.title = String(task.title || "").trim() || "Untitled task";
    task.due = task.remind_at = null;
    const unread = setDates(task, item);
    task.priority = ["high", "normal", "low"].includes(task.priority) ? task.priority : "normal";
    if (!REPEATS.includes(task.repeat)) task.repeat = null;
    db.tasks.push(task);
    created.push(withUnread(task, unread));
  }
  saveTasks(db);
  return created;
}

export function updateTask(id, changes) {
  const db = loadTasks();
  const task = db.tasks.find((t) => t.id === toId(id));
  if (!task) return null;
  for (const f of FIELDS) {
    if (f === "due" || f === "remind_at") continue;
    if (changes[f] !== undefined && changes[f] !== null) task[f] = changes[f];
  }
  const unread = setDates(task, changes, { keepNull: true }); // null = unchanged, "" = cleared
  if (task.repeat === "none" || (task.repeat && !REPEATS.includes(task.repeat))) task.repeat = null;
  if (changes.due || changes.remind_at) task.reminded = false;
  saveTasks(db);
  return withUnread(task, unread);
}

// The next one of a repeating task. Its reminder moves with it, even when there's no due date ("remind me every day
// at 8pm": before, the next one lost its 8 pm reminder and got a made-up 9:00 due time instead). A repeating task with
// no date at all gets just the next day, never a time (so no reminder appears out of nowhere).
export function nextOf(t, now = new Date()) {
  const due = t.due ? nextOccurrence(t.due, t.repeat, now) : t.remind_at ? null : nextOccurrence(formatLocal(now, false), t.repeat, now);
  const r = parseLocal(t.remind_at);
  const d0 = parseLocal(t.due);
  const d1 = parseLocal(due);
  const remind_at = !r ? null : d0 && d1 ? formatLocal(new Date(r.getTime() + (d1 - d0))) : nextOccurrence(t.remind_at, t.repeat, now);
  return { due, remind_at };
}

export function setDone(ids, done = true) {
  const db = loadTasks();
  const want = toIds(ids);
  const changed = db.tasks.filter((t) => want.includes(t.id));
  for (const t of changed) {
    const wasDone = t.done;
    t.done = done;
    t.completed = done ? formatLocal(new Date()) : null;
    // Repeating task: finishing it schedules the next one.
    if (done && !wasDone && t.repeat && !t.followUp) {
      const next = { ...t, id: db.nextId++, done: false, reminded: false, completed: null, followUp: null, created: formatLocal(new Date()), ...nextOf(t) };
      delete next.nextDue;
      db.tasks.push(next);
      t.followUp = next.id;
      t.nextDue = next.due || next.remind_at;
    }
  }
  saveTasks(db);
  return changed;
}

export function deleteTasks(ids) {
  const db = loadTasks();
  const want = toIds(ids);
  const removed = db.tasks.filter((t) => want.includes(t.id));
  db.tasks = db.tasks.filter((t) => !want.includes(t.id));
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

// A repeating reminder you didn't mark done comes back at its next time (it used to fire once and then never again,
// so "remind me every day at 8pm to take my meds" stopped after day one). Once that next time has come, the task moves
// on to it: the latest one due, never one message per missed day (e.g. after the laptop was off for a week).
export function rollRepeating(t, now = new Date()) {
  if (t.done || !t.reminded || !REPEATS.includes(t.repeat) || t.followUp) return false;
  const at = reminderTime(t);
  if (!at) return false;
  let cur = at;
  for (let i = 0; i < 1000; i++) {
    const next = parseLocal(nextOccurrence(formatLocal(cur), t.repeat, cur));
    if (!next || next <= cur || next > now) break;
    cur = next;
  }
  if (cur.getTime() === at.getTime()) return false;
  const shift = cur - at;
  for (const f of ["due", "remind_at"]) {
    const d = parseLocal(t[f]);
    if (d) t[f] = formatLocal(new Date(d.getTime() + shift), String(t[f]).includes(":"));
  }
  t.reminded = false;
  return true;
}

export function takeDueReminders(now = new Date()) {
  const db = loadTasks();
  let rolled = false;
  for (const t of db.tasks) rolled = rollRepeating(t, now) || rolled;
  const due = db.tasks.filter((t) => {
    if (t.done || t.reminded) return false;
    const at = reminderTime(t);
    return at && at <= now;
  });
  for (const t of due) t.reminded = true;
  if (due.length || rolled) saveTasks(db);
  return due;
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
