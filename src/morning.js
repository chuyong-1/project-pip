// The morning message (DIGEST_TIME, 08:00 by default): comes every day, even with nothing on your list, so silence
// never looks the same as Pip being broken. Built by code from Pip's own files only: your tasks, your unsent drafts,
// laptop jobs and Pip's health, plus today's Google Calendar events (src/calendar.js, owner's choice 2026-12-08). No email (Gmail is read only when you ask) and no guessing from other people's chats.
// It goes to your self-chat only (CLAUDE.md rule 1), and is kept and sent late if WhatsApp is away (src/outbox.js).
import fs from "fs";
import * as store from "./store.js";
import { BACKUP_DIR } from "./backup.js";
import * as usage from "./usage.js";
import { openMistakes } from "./learning.js";
import { matrixLine } from "./matrix/launch.js";

const MORE_AFTER = 5; // other open tasks listed before "+N more"
const DAY = 24 * 3600_000;
const datePart = (s) => String(s || "").slice(0, 10);

function lastBackupDay() {
  try {
    return fs.readdirSync(BACKUP_DIR).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1) || null;
  } catch {
    return null;
  }
}

// Pure: everything it needs is passed in (tested in test/morning.test.js).
// waitingOn: messages you sent that have no reply yet, [{ id, name, at }] (src/followups.js; names only).
// mistakes: how many of Pip's saved mistakes aren't fixed yet (src/learning.js openMistakes).
// review: the self-review line (src/review.js reviewText); tips: habit suggestions (src/review.js dailyTips).
export function morningText({ now = new Date(), tasks = [], drafts = [], jobs = [], whatsapp = "ready", waParts = "", backupDay = null, weekPct = null, waitingOn = [], mistakes = 0, review = null, tips = [], matrix = null, calendar = null } = {}) {
  const today = store.formatLocal(now, false);
  const yesterday = store.formatLocal(new Date(now.getTime() - DAY), false);
  const open = tasks.filter((t) => !t.done);
  const isToday = (t) => datePart(t.due) === today || datePart(t.remind_at) === today;
  const isOverdue = (t) => !isToday(t) && t.due && datePart(t.due) < today;
  const todays = open.filter(isToday);
  const overdue = open.filter(isOverdue);
  const others = open.filter((t) => !isToday(t) && !isOverdue(t));
  const day = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });

  const parts = [`☀️ *Good morning!* ${day}`];
  // Today's calendar events (fetched by src/calendar.js before this is built; null when there are none or it's off).
  if (calendar) parts.push(calendar);
  if (todays.length) parts.push(`*Today*\n${store.taskListText(todays)}`);
  if (overdue.length) parts.push(`*Overdue*\n${store.taskListText(overdue)}`);
  if (others.length) {
    const shown = store.taskListText(others).split("\n");
    parts.push(`*Also open*\n${shown.slice(0, MORE_AFTER).join("\n")}${shown.length > MORE_AFTER ? `\n…and ${shown.length - MORE_AFTER} more (*/tasks*)` : ""}`);
  }
  if (!open.length) parts.push("Nothing on your list today. 🎉");

  const unsent = drafts.filter((d) => d.status === "pending");
  if (unsent.length) {
    const list = unsent.slice(-4).map((d) => `#${d.id} to ${d.toName}`).join(", ");
    parts.push(`📝 *${unsent.length === 1 ? "1 draft" : `${unsent.length} drafts`} not sent:* ${list}${unsent.length > 4 ? ", …" : ""}. Say *send #N* or *discard #N* (*/drafts* shows them).`);
  }

  if (waitingOn.length) {
    const ago = (at) => new Date(at).toLocaleDateString("en-GB", { weekday: "short" });
    parts.push(`⏳ *No reply yet*\n${waitingOn.map((w) => `• ${w.name} (your message on ${ago(w.at)})`).join("\n")}\nSay *follow up with ${waitingOn[0].name}* for a polite nudge to approve, or */quiet* to stop these.`);
  }

  const recent = jobs.filter((j) => j.at && now - (store.parseLocal(j.at)?.getTime() ?? 0) < DAY);
  const waiting = recent.filter((j) => j.state === "waiting for your answer");
  const running = recent.filter((j) => j.state === "running");
  const ended = recent.filter((j) => !waiting.includes(j) && !running.includes(j) && j.state !== "continued");
  const jobLine = (j) => `#${j.id} ${String(j.task || "").replace(/\s+/g, " ").slice(0, 60)}`;
  const jobLines = [
    ...waiting.map((j) => `❓ ${jobLine(j)}: waiting for your answer (*#${j.id} your answer*)`),
    ...running.map((j) => `⏳ ${jobLine(j)}: still running`),
    ...ended.map((j) => `${/^done$/.test(j.state) ? "✅" : "⚠️"} ${jobLine(j)}: ${j.state}`),
  ];
  if (jobLines.length) parts.push(`🖥️ *Laptop jobs since yesterday*\n${jobLines.slice(0, 6).join("\n")}${jobLines.length > 6 ? "\n…see */jobs*" : ""}`);

  if (review) parts.push(review);
  if (tips.length) parts.push(tips.join("\n"));
  // The self-review already names its new ones; this line counts every open one.
  if (mistakes) parts.push(`🧠 *${mistakes === 1 ? "1 mistake" : `${mistakes} mistakes`} of mine not fixed yet.* */mistakes* shows ${mistakes === 1 ? "it" : "them"}, */dev mistakes* fixes ${mistakes === 1 ? "it" : "them"} (I ask first).`);
  // The last Matrix practice run (docs/MATRIX.md), if one finished in the past day.
  if (matrix) parts.push(matrix);

  const ok = [];
  const warn = [];
  if (whatsapp === "ready") ok.push("WhatsApp connected");
  else warn.push(`WhatsApp is ${whatsapp}`);
  if (/^changed/.test(waParts)) warn.push(`WhatsApp Web ${waParts}`);
  if (backupDay === today || backupDay === yesterday) ok.push(`backup ${backupDay === today ? "done today" : "done yesterday"}`);
  else warn.push(backupDay ? `last backup was ${backupDay}` : "no backup yet");
  if (typeof weekPct === "number") ok.push(`AI use this week ~${Math.round(weekPct * 100)}%`);
  parts.push(warn.length ? `⚠️ *Pip:* ${warn.join(" · ")}${ok.length ? ` (${ok.join(" · ")})` : ""}` : `🟢 _Pip is OK: ${ok.join(" · ")}_`);

  return parts.join("\n\n");
}

// Gathers today's numbers from Pip's own files.
export function buildMorning({ now = new Date(), whatsapp = "ready", waParts = "", waitingOn = [], review = null, tips = [], calendar = null } = {}) {
  let weekPct = null;
  try {
    weekPct = usage.summary(now.getTime()).week.pct;
  } catch {}
  let mistakes = 0;
  try {
    mistakes = openMistakes().length;
  } catch {}
  let matrix = null;
  try {
    matrix = matrixLine(now.getTime());
  } catch {}
  return morningText({ now, tasks: store.loadTasks().tasks, drafts: store.loadDrafts().drafts, jobs: store.recentJobs(), whatsapp, waParts, backupDay: lastBackupDay(), weekPct, waitingOn, mistakes, review, tips, matrix, calendar });
}
