// The Tasks view, and the date words the other views share ("tomorrow 15:00", Overdue / Today / Later).
import * as store from "../store.js";
import { L, block, TEAL, PRI } from "./text.js";

// Days from today to that date (0 = today, 1 = tomorrow, -1 = yesterday).
export const dayOffset = (d, now = new Date()) =>
  Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);

// "2026-11-11 15:00" → "tomorrow 15:00", "today 23:59", "Sat 15 Nov 09:00": easier to read than the raw date.
export function friendly(s, now = new Date()) {
  const d = store.parseLocal(s);
  if (!d) return s || "";
  const time = String(s).length > 10 ? ` ${String(s).slice(11, 16)}` : "";
  const off = dayOffset(d, now);
  if (off === 0) return `today${time}`;
  if (off === 1) return `tomorrow${time}`;
  if (off === -1) return `yesterday${time}`;
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}${time}`;
}

// Which group a task goes in on the Tasks view.
export function taskGroup(t, now = new Date()) {
  const d = store.parseLocal(t.due);
  if (!d) return "No date";
  const off = dayOffset(d, now);
  if (off < 0 || (String(t.due).length > 10 && d < now)) return "Overdue";
  if (off === 0) return "Today";
  if (off === 1) return "Tomorrow";
  if (off < 7) return "This week";
  return "Later";
}
export const GROUPS = ["Overdue", "Today", "Tomorrow", "This week", "Later", "No date"];
export const GROUP_COLOR = { Overdue: "#ef4444", Today: "#f59e0b", Tomorrow: TEAL };

// Open tasks in the order the Tasks tab shows them (by group, then by time): what ↑↓ move through.
export function taskOrder(tasks, now = new Date()) {
  const key = (t) => store.parseLocal(t.due)?.getTime() ?? Infinity;
  const open = tasks.filter((t) => !t.done).sort((a, b) => key(a) - key(b) || a.id - b.id);
  return GROUPS.flatMap((g) => open.filter((t) => taskGroup(t, now) === g));
}

export function taskLines(data, width, selId = null) {
  const now = new Date();
  const open = data.tasks.filter((t) => !t.done);
  const key = (t) => store.parseLocal(t.due)?.getTime() ?? Infinity;
  open.sort((a, b) => key(a) - key(b) || a.id - b.id);
  const out = [L(`${open.length} open · ${data.tasks.length - open.length} done   (↑↓ pick · Enter = done · /undo · /remove task N · /clear tasks · or just tell Pip)`, { dim: true })];
  // Today's progress: tasks due today, and how many are done (a little bar to fill up).
  const today = store.formatLocal(now, false);
  const dueToday = data.tasks.filter((t) => String(t.due || "").startsWith(today));
  if (dueToday.length) {
    const doneToday = dueToday.filter((t) => t.done).length;
    const bar = "▰".repeat(doneToday) + "▱".repeat(dueToday.length - doneToday);
    const cheer = doneToday === dueToday.length ? "  all done for today! 🎉" : doneToday ? "  keep going 💪" : "";
    out.push({ parts: [{ text: "Today ", bold: true }, { text: bar.slice(0, 20), color: TEAL }, { text: `  ${doneToday} of ${dueToday.length} done${cheer}`, dim: !cheer }] });
  }
  if (!open.length) out.push(L(""), L("Nothing to do. Nice!", { color: TEAL }));
  for (const g of GROUPS) {
    const list = open.filter((t) => taskGroup(t, now) === g);
    if (!list.length) continue;
    out.push(L(""), L(`${g} (${list.length})`, { bold: true, color: GROUP_COLOR[g], dim: !GROUP_COLOR[g] }));
    for (const t of list) {
      const due = t.due ? `  ${friendly(t.due, now)}` : "";
      // The reminder's time only, when it's on the same day as the task.
      const sameDay = t.remind_at && t.due && t.remind_at.slice(0, 10) === t.due.slice(0, 10);
      const remind = `${t.remind_at ? `  ⏰ ${sameDay ? t.remind_at.slice(11, 16) : friendly(t.remind_at, now)}` : ""}${t.repeat ? `  ↻ ${t.repeat}` : ""}`;
      const sel = t.id === selId;
      out.push({ sel, parts: [
        { text: sel ? "▶ " : "● ", color: sel ? TEAL : PRI[t.priority] || PRI.normal, bold: sel },
        { text: `#${t.id} `, dim: true },
        { text: t.title, bold: true, color: sel ? TEAL : undefined },
        { text: due, color: GROUP_COLOR[g], dim: !GROUP_COLOR[g] },
        { text: remind, dim: true },
        { text: sel ? "   ↵ done" : "", color: TEAL },
      ] });
      if (t.notes) out.push(...block(t.notes, width, { dim: true }, "     "));
    }
  }
  const done = data.tasks.filter((t) => t.done).slice(-5).reverse();
  if (done.length) {
    out.push(L(""), L("Recently done", { dim: true, bold: true }));
    for (const t of done) out.push(L(`  ✓ #${t.id} ${t.title}`, { dim: true }));
  }
  return out;
}
