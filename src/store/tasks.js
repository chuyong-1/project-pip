// Your tasks and reminders (data/tasks.json), and how they're written in WhatsApp.
import { readJson, writeJson, parseLocal, formatLocal } from "./json.js";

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
