// Short replies to a reminder, answered by code with no AI (plan step 4, 2026-11-10): within an hour of a reminder,
// "10m", "1h", "30 min", "snooze", "tmrw" / "kal" or "done" act on that reminder's task. Only your own typed words
// reach this (route is never used for forwarded content), and it only ever changes your own tasks.
// Also the 9 pm "tomorrow" list (TOMORROW_TIME).
import * as store from "./store.js";

export const REPLY_WINDOW_MS = 60 * 60_000; // a short reply counts for an hour after the reminder
const MAX_SNOOZE_MIN = 7 * 24 * 60;
export const REMINDER_HINT = "_Reply *10m*, *1h*, *tmrw* or *done*._";

const UNIT = { m: 1, min: 1, mins: 1, minute: 1, minutes: 1, h: 60, hr: 60, hrs: 60, hour: 60, hours: 60 };
const SNOOZE = /^(?:snooze|later|remind me(?: again)?)?\s*(?:in|for)?\s*(\d{1,4})\s*(m|mins?|minutes?|h|hrs?|hours?)(?:\s+(?:later|more|baad|pls|please))?$/;
const SNOOZE_ONLY = /^(?:snooze|later|baad mein|baad me)$/;
const TOMORROW = /^(?:snooze\s+(?:till|until|to)\s+)?(?:tmrw|tmr|tom|tomorrow|tomorow|kal)$/;
const DONE = /^(?:done|did it|finished|completed|ho gaya|ho gya|hogaya|kar liya|kr liya|kar diya|kr diya|✅|☑️)(?:\s*#?(\d+))?$/u;

export function parseReminderReply(text) {
  const t = String(text || "").trim().toLowerCase().replace(/[\s.!]+$/u, "");
  if (!t || t.length > 40) return null;
  let m;
  if ((m = t.match(SNOOZE))) return { kind: "snooze", minutes: Math.min(Number(m[1]) * UNIT[m[2]], MAX_SNOOZE_MIN) };
  if (SNOOZE_ONLY.test(t)) return { kind: "snooze", minutes: 10 };
  if (TOMORROW.test(t)) return { kind: "tomorrow" };
  if ((m = t.match(DONE))) return { kind: "done", id: m[1] ? Number(m[1]) : null };
  return null;
}

// A reminder just went out to you: short replies within the next hour act on these tasks.
export function noteReminder(ids, at = Date.now()) {
  if (!ids?.length) return;
  const state = store.loadState();
  const last = state.lastReminder;
  // Several reminders close together count as one batch ("10m" snoozes them all).
  const keep = last && at - last.at < 2 * 60_000 ? last.ids : [];
  state.lastReminder = { ids: [...new Set([...keep, ...ids])], at };
  store.saveState(state);
}

function recentReminder(now) {
  const last = store.loadState().lastReminder;
  if (!last?.ids?.length || now - last.at > REPLY_WINDOW_MS) return null;
  const open = last.ids.map((id) => store.loadTasks().tasks.find((t) => t.id === id)).filter((t) => t && !t.done);
  return open.length ? open : null;
}

// Does this message answer a recent reminder? (Used to let it skip the line: it's instant.)
export function isReminderReply(text, now = Date.now()) {
  const r = parseReminderReply(text);
  if (!r) return false;
  const tasks = recentReminder(now);
  if (!tasks) return false;
  return r.kind !== "done" || !r.id || tasks.some((t) => t.id === r.id);
}

const clock = (d) => store.formatLocal(d).slice(11);

// Returns the reply, or null when the message isn't a reply to a recent reminder.
export function answerReminder(text, now = Date.now()) {
  if (!isReminderReply(text, now)) return null;
  const r = parseReminderReply(text);
  const tasks = recentReminder(now);
  const names = (list) => list.map((t) => `*#${t.id}* ${t.title}`).join(", ");
  const used = () => {
    const state = store.loadState();
    state.lastReminder = null; // one short reply per reminder
    store.saveState(state);
  };
  if (r.kind === "done") {
    const pick = r.id ? tasks.filter((t) => t.id === r.id) : tasks;
    if (pick.length > 1) return `Which one? ${pick.map((t) => `*done #${t.id}* (${t.title})`).join(" or ")}`;
    const [t] = store.setDone([pick[0].id], true);
    used();
    return `☑️ Done: #${t.id} ${t.title}${t.nextDue ? ` (next: ${t.nextDue})` : ""}`;
  }
  let at;
  if (r.kind === "tomorrow") {
    // Same time tomorrow as the reminder was (9:00 if it had no time).
    const was = store.reminderTime(tasks[0]) || new Date(now);
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    d.setHours(was.getHours(), was.getMinutes(), 0, 0);
    at = d;
  } else {
    at = new Date(now + r.minutes * 60_000);
  }
  for (const t of tasks) store.updateTask(t.id, { remind_at: store.formatLocal(at) });
  used();
  const when = r.kind === "tomorrow" ? `tomorrow at ${clock(at)}` : store.formatLocal(at, false) === store.formatLocal(new Date(now), false) ? `at ${clock(at)}` : `on ${store.formatLocal(at)}`;
  return `⏰ Okay, I'll remind you again ${when}: ${names(tasks)}`;
}

// The 9 pm list: tasks due or reminding tomorrow. Null when there are none (the morning message comes anyway).
export function tomorrowText(now = new Date()) {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  const day = store.formatLocal(d, false);
  const list = store.openTasks().filter((t) => String(t.due || "").startsWith(day) || String(t.remind_at || "").startsWith(day));
  if (!list.length) return null;
  const name = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
  return `🌙 *Tomorrow, ${name}*\n${store.taskListText(list)}`;
}
