// Outbox: important self-chat messages (reminders, the morning summary, job results) that couldn't go out because
// WhatsApp was reconnecting, still starting, or the send failed. They wait in data/outbox.json and go out, marked late,
// as soon as WhatsApp is back, so nothing is silently lost (before 2026-11-10 a reminder due during a reconnect was
// marked done and never reached your phone).
// Only ever writes to your own self-chat (CLAUDE.md rule 1). Nothing in here is run as a command: it is Pip's own text.
import * as store from "./store.js";
import { log } from "./ctx.js";
import { noteReminder } from "./reminders.js";

const MAX_AGE_MS = 3 * 24 * 3600_000; // older than 3 days: no longer useful, dropped
const LATE_AFTER_MS = 60_000; // under a minute late isn't worth a note

export function lateLabel(at, now = Date.now()) {
  if (now - at < LATE_AFTER_MS) return "";
  const full = store.formatLocal(new Date(at)); // "YYYY-MM-DD HH:mm"
  const sameDay = full.slice(0, 10) === store.formatLocal(new Date(now), false);
  return `🕒 _Late: this was due ${sameDay ? `at ${full.slice(11)}` : `on ${full}`}, but WhatsApp wasn't connected._\n`;
}

let flushing = false;

// send(text) → true when it went out. Sends kept messages oldest first; stops at the first failure and keeps the rest.
export async function flushOutbox(send, now = Date.now()) {
  if (flushing) return 0;
  flushing = true;
  try {
    const items = store.takeOutbox();
    const fresh = items.filter((i) => now - i.at < MAX_AGE_MS);
    if (fresh.length < items.length) log(`Outbox: dropped ${items.length - fresh.length} message(s) older than 3 days.`);
    let sent = 0;
    for (const [i, item] of fresh.entries()) {
      let ok = false;
      try {
        ok = await send(`${lateLabel(item.at, now)}${item.text}`);
      } catch {
        ok = false;
      }
      if (!ok) {
        store.putBackOutbox(fresh.slice(i));
        break;
      }
      sent++;
      // A late reminder: "10m", "tmrw" or "done" count from when you actually got it.
      if (item.meta?.taskIds?.length) noteReminder(item.meta.taskIds, now);
    }
    if (sent) log(`Outbox: delivered ${sent} message(s) that couldn't go out earlier.`);
    return sent;
  } finally {
    flushing = false;
  }
}
