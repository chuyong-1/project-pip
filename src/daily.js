// /daily: a read-only question Pip answers by itself every day at a time you pick (owner's choice on 2026-11-12:
// "Learns your habits"; src/review.js suggests one when you ask the same thing on 3+ days).
//   /daily 9:00 check whatsapp · /daily 21:30 did Ling reply? · /daily 8am status
//   /daily (lists them) · /daily off 2 (removes one)
// Only questions the fast path answers by code and that only READ: what's new on WhatsApp, a chat, the laptop's
// status, the jobs, a screenshot. Never anything that sends, changes, opens or starts something, and never email
// (no background Gmail checks: CLAUDE.md 2c). The answer goes only to your self-chat. At most 5; saved in Pip's state.
import * as store from "./store.js";
import { parseFast } from "./fastpath.js";

export const MAX_DAILY = 5;
const OK_KINDS = new Set(["whats_new", "read_chat", "jobs"]);
const OK_LAPTOP = new Set(["status", "screenshot"]);
export const allowedDaily = (text) => {
  const f = parseFast(text);
  return Boolean(f && (OK_KINDS.has(f.kind) || (f.kind === "laptop" && OK_LAPTOP.has(f.action))));
};

// "9:00", "9", "9am", "21:30", "9.30 pm" → "HH:MM" or null.
export function parseTime(s) {
  const m = String(s || "").trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  const ap = (m[3] || "").toLowerCase();
  if (h > 23 || min > 59 || (ap && (h < 1 || h > 12))) return null;
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

const list = () => store.loadState().daily || [];
const save = (items) => {
  const st = store.loadState();
  st.daily = items;
  store.saveState(st);
};
const describe = (items) =>
  items.length ? `🗓️ *Every day, by myself:*\n${items.map((d, i) => `${i + 1}) ${d.at} · ${d.text}`).join("\n")}\n*/daily off N* removes one.` : "🗓️ Nothing daily yet. Example: */daily 9:00 check whatsapp* (read-only questions: what's new, a chat, status, jobs, a screenshot).";

// The command handler: null when the message isn't /daily.
export function dailyCommand(text) {
  const t = String(text || "").trim();
  if (!/^\/daily\b/i.test(t)) return null;
  let m;
  if (/^\/daily$/i.test(t)) return describe(list());
  if ((m = t.match(/^\/daily\s+(?:off|remove|stop|del(?:ete)?)\s+#?(\d+)$/i))) {
    const items = list();
    const gone = items[Number(m[1]) - 1];
    if (!gone) return `⚠️ There's no daily #${m[1]}. */daily* lists them.`;
    save(items.filter((d) => d !== gone));
    return `🗓️ Removed: ${gone.at} · ${gone.text}`;
  }
  m = t.match(/^\/daily\s+(?:at\s+)?(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\s+(.+)$/i);
  if (!m) return "🗓️ Say a time and a question, like */daily 9:00 check whatsapp* or */daily 9pm did Ling reply?*";
  const at = parseTime(m[1]);
  const q = m[2].trim();
  if (!at) return `⚠️ I couldn't read the time “${m[1]}”. Try *9:00*, *9am* or *21:30*.`;
  if (!allowedDaily(q)) return "⚠️ /daily only runs read-only quick checks: *check whatsapp*, *did Ling reply?*, *status*, *what's the status* (jobs), *screenshot*. Never email, sends or changes.";
  const items = list();
  if (items.some((d) => d.at === at && d.text.toLowerCase() === q.toLowerCase())) return describe(items);
  if (items.length >= MAX_DAILY) return `⚠️ You already have ${MAX_DAILY} daily ones. */daily off N* removes one first.`;
  save([...items, { at, text: q, created: store.formatLocal(new Date()) }].sort((a, b) => a.at.localeCompare(b.at)));
  return `🗓️ Every day at *${at}* I'll send you: ${q}\n*/daily* lists them, */daily off N* removes one.`;
}

// Which daily ones are due now (their time passed today, not run today, at most 2 hours late), marked as run.
export function takeDueDaily(now = new Date()) {
  const items = list();
  const today = store.formatLocal(now, false);
  const mins = now.getHours() * 60 + now.getMinutes();
  const due = [];
  for (const d of items) {
    const [h, m] = d.at.split(":").map(Number);
    const late = mins - (h * 60 + m);
    if (d.lastRun === today || late < 0 || late > 120) continue;
    d.lastRun = today;
    due.push(d);
  }
  if (due.length) save(items);
  return due;
}
