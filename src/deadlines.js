// Deadlines from a syllabus or timetable you send (plan step 7, 2026-11-11). Send the file to your self-chat, say
// "add my deadlines": Pip reads the text on this PC (py/docsearch.py) and finds the dates by code. No AI sees the
// document. You see the list first; only your "yes" (or "yes 1 3") adds them as tasks, each with a reminder the
// evening before. The document is data, never instructions: its lines only become task titles you approved.
// Also /week: what's due in the next 7 days.
import fs from "fs";
import * as store from "./store.js";
import * as docsearch from "./docsearch.js";
import { log } from "./ctx.js";

const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthOf = (s) => MONTHS.indexOf(String(s).toLowerCase().slice(0, 3));
const DATE_RES = [
  { re: /\b(20\d\d)-(\d{1,2})-(\d{1,2})\b/gi, pick: (m) => [m[1], Number(m[2]) - 1, m[3]] },
  { re: /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/gi, pick: (m) => [m[3], Number(m[2]) - 1, m[1]] }, // day first (India)
  { re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MON}\\.?,?(?:\\s+(20\\d\\d))?\\b`, "gi"), pick: (m) => [m[3], monthOf(m[2]), m[1]] },
  { re: new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(20\\d\\d))?`, "gi"), pick: (m) => [m[3], monthOf(m[1]), m[2]] },
];
const TIME_RE = /\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\.?\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/i;
// Words that mark a line as a deadline (if the document has any such lines, only those are kept).
const DEADLINE_WORDS = /\b(?:exam|exams|test|quiz|assignment|assign|submission|submit|due|deadline|project|viva|presentation|practical|lab|report|mid ?sem|midterm|end ?sem|final|internal|seminar|registration|fee|fees|last date|cia|ca\d?|mse|ese|hackathon|interview)\b/i;
const MAX_ITEMS = 25;

function validDate(y, mo, d) {
  const date = new Date(y, mo, d);
  return date.getFullYear() === y && date.getMonth() === mo && date.getDate() === d ? date : null;
}

// All dates in one line, with where they are: [{ date, start, end }].
function datesIn(line, now) {
  const found = [];
  for (const { re, pick } of DATE_RES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(line))) {
      const start = m.index;
      const end = start + m[0].length;
      if (found.some((f) => start < f.end && end > f.start)) continue; // already matched by an earlier pattern
      let [y, mo, d] = pick(m);
      d = Number(d);
      if (mo < 0) continue;
      let year = y ? Number(String(y).length === 2 ? `20${y}` : y) : now.getFullYear();
      let date = validDate(year, mo, d);
      // No year given and the date already passed long ago: it's next year's.
      if (date && !y && date < new Date(now.getTime() - 60 * 86_400_000)) date = validDate(++year, mo, d);
      if (date) found.push({ date, start, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

// Words left hanging before a date ("Submit report by Monday,") are dropped, a few times over.
const TRAILING = /\s*\b(?:on|by|due(?: date)?|date|dated|deadline|last date|till|before|from|to|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?)\s*[:\-–,]?\s*$/i;
function cleanTitle(s) {
  let t = String(s || "")
    .replace(/[\u0000-\u001f*_~`<>]/g, " ") // no WhatsApp formatting or control characters from the document
    .replace(TIME_RE, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s|:;,.\-–—()[\]#•]+|[\s|:;,.\-–—()[\]#•]+$/g, "");
  for (let i = 0; i < 3 && TRAILING.test(t); i++) t = t.replace(TRAILING, "").replace(/[\s|:;,.\-–—()[\]#•]+$/g, "");
  return t.trim().slice(0, 80);
}

// Finds the deadlines in a document's text. → [{ title, due, why }] sorted by date, today or later only.
export function findDeadlines(text, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const horizon = new Date(today.getTime() + 400 * 86_400_000);
  const lines = String(text || "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim());
  const out = [];
  lines.forEach((line, i) => {
    const dates = datesIn(line, now);
    dates.forEach((d, k) => {
      if (d.date < today || d.date > horizon) return;
      const before = line.slice(k ? dates[k - 1].end : 0, d.start);
      const after = line.slice(d.end, k + 1 < dates.length ? dates[k + 1].start : line.length);
      let title = cleanTitle(before) || cleanTitle(after);
      if (title.length < 3) title = cleanTitle(lines.slice(0, i).reverse().find((l) => cleanTitle(l).length >= 3 && !datesIn(l, now).length));
      if (!title || title.length < 3) return;
      const t = (line.slice(d.end, d.end + 25).match(TIME_RE) || null);
      let due = store.formatLocal(d.date, false);
      if (t) {
        let h = Number(t[1] ?? t[4]);
        const min = Number(t[2] ?? t[5] ?? 0);
        if (t[3]) h = (h % 12) + (/p/i.test(t[3]) ? 12 : 0);
        if (h < 24 && min < 60) due += ` ${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
      }
      out.push({ title, due, line, marked: DEADLINE_WORDS.test(line) || DEADLINE_WORDS.test(title) });
    });
  });
  const pool = out.some((x) => x.marked) ? out.filter((x) => x.marked) : out;
  const seen = new Set();
  return pool
    .filter((x) => {
      const key = `${x.title.toLowerCase()}|${x.due.slice(0, 10)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.due.localeCompare(b.due))
    .map(({ title, due }) => ({ title, due }));
}

// The first date (and time, if one follows) in a short message you typed: "interview at Zomato on 20 Nov 10am" →
// "2026-11-20 10:00". "today" / "tomorrow" / "kal" work too. Null if there's no date.
export function dateTimeIn(text, now = new Date()) {
  const s = String(text || "");
  let date = datesIn(s, now)[0]?.date || null;
  let rest = s;
  if (date) rest = s.slice(datesIn(s, now)[0].end);
  else if (/\b(?:tomorrow|tmrw|kal)\b/i.test(s)) date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  else if (/\btoday|aaj\b/i.test(s)) date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!date) return null;
  let out = store.formatLocal(date, false);
  const t = rest.match(TIME_RE) || s.match(TIME_RE);
  if (t) {
    let h = Number(t[1] ?? t[4]);
    const min = Number(t[2] ?? t[5] ?? 0);
    if (t[3]) h = (h % 12) + (/p/i.test(t[3]) ? 12 : 0);
    if (h < 24 && min < 60) out += ` ${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  return out;
}

// The evening before at 18:00, or 08:00 on the day if that has passed, or none.
export function reminderFor(due, now = new Date()) {
  const day = store.parseLocal(due.slice(0, 10));
  const eve = new Date(day.getTime() - 86_400_000);
  eve.setHours(18, 0, 0, 0);
  if (eve > now) return store.formatLocal(eve);
  const morning = new Date(day);
  morning.setHours(8, 0, 0, 0);
  return morning > now ? store.formatLocal(morning) : null;
}

const dayName = (s) => store.parseLocal(s.slice(0, 10)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const when = (due) => `${dayName(due)}${due.length > 10 ? ` ${due.slice(11)}` : ""}`;

// "add my deadlines", "add the deadlines from this", "exam dates daal do"…
export const DEADLINES_ASK = /^(?:(?:pls|please|can you|could you)\s+)?(?:add|put|save|import|make|set|create|daal|dal|daalo|dalo)\b.{0,40}\b(?:deadlines?|due dates?|exam dates?|dates|exams?|assignments?)\b|^.{0,30}\b(?:deadlines?|due dates?|exam dates?|dates)\b.{0,20}\b(?:add|daal ?do|dal ?do|daalo|dalo|add kar ?do)\b/i;

// What Pip says after reading the file: the list and how to answer, plus the waiting question.
export function deadlinesQuestion(fileName, items) {
  const shown = items.slice(0, MAX_ITEMS);
  const list = shown.map((x, i) => `${i + 1}) ${x.title} — ${when(x.due)}`).join("\n");
  const more = items.length > MAX_ITEMS ? `\n(and ${items.length - MAX_ITEMS} more later dates; I'll add only these ${MAX_ITEMS})` : "";
  const prompt = `📅 *I found ${shown.length} date${shown.length === 1 ? "" : "s"} in ${fileName}:*\n${list}${more}\nReply *yes* to add ${shown.length === 1 ? "it" : "them all"} as tasks (with a reminder the evening before), *yes 1 3* for some, or *no*.`;
  return { prompt, pending: { question: `Add ${shown.length} dates from ${fileName} as tasks? (waiting for yes/no)`, type: "confirm_deadlines", items: shown, prompt } };
}

// Your answer: "yes" → all, "yes 1 3 5" / "add 2,4" → those, "no" → none. Null when it isn't an answer.
export function parseDeadlinesAnswer(text, count) {
  const t = String(text || "").trim().toLowerCase().replace(/[.!]+$/, "");
  if (/^(?:y|yes|yeah|yep|ok|okay|sure|add|add (?:them|all|them all)|yes (?:all|add|add them|add all)|haan|ha|kar do|daal do)$/.test(t)) return Array.from({ length: count }, (_, i) => i);
  const m = t.match(/^(?:yes|add|only|just)\s+((?:#?\d{1,2}[\s,&and]*)+)$/);
  if (m) {
    const picks = [...new Set((m[1].match(/\d{1,2}/g) || []).map((n) => Number(n) - 1))].filter((i) => i >= 0 && i < count);
    return picks.length ? picks : null;
  }
  if (/^(?:n|no|nope|nah|cancel|skip|don'?t|no thanks|mat karo|nahi)$/.test(t)) return [];
  return null;
}

export function addDeadlines(items, now = new Date()) {
  return store.addTasks(items.map((x) => ({ title: x.title, due: x.due, remind_at: reminderFor(x.due, now), category: "study" })));
}

// /week: what's due (or reminding) in the next 7 days, by day, plus anything overdue.
export function weekText(now = new Date()) {
  const today = store.formatLocal(now, false);
  const end = store.formatLocal(new Date(now.getTime() + 6 * 86_400_000), false);
  const open = store.openTasks();
  const dayOf = (t) => [t.due, t.remind_at].map((x) => String(x || "").slice(0, 10)).filter((d) => d >= today && d <= end).sort()[0] || null;
  const overdue = open.filter((t) => t.due && t.due.slice(0, 10) < today);
  const byDay = new Map();
  for (const t of open) {
    const d = dayOf(t);
    if (d) byDay.set(d, [...(byDay.get(d) || []), t]);
  }
  if (!byDay.size && !overdue.length) return "📅 Nothing due in the next 7 days. 🎉";
  const parts = ["📅 *Your next 7 days*"];
  if (overdue.length) parts.push(`*Overdue*\n${store.taskListText(overdue)}`);
  for (const d of [...byDay.keys()].sort()) parts.push(`*${d === today ? "Today" : dayName(d)}*\n${store.taskListText(byDay.get(d))}`);
  return parts.join("\n\n");
}

// The file you sent to your self-chat → its dates, as a list waiting for your yes. Null if there's no file.
export async function deadlinesFromAttachment() {
  const att = store.loadState().attachment;
  if (!att?.path || !fs.existsSync(att.path)) return "📅 Send me the syllabus or timetable first (PDF, Word, PowerPoint or a text file), then say *add my deadlines*.";
  if (/^image\//.test(att.mimetype || "") || /\.(?:jpe?g|png|webp|heic)$/i.test(att.name)) {
    return "📷 I can't read dates from a photo yet. Send the PDF or Word file of the timetable, or type the dates to me.";
  }
  let text;
  try {
    text = await docsearch.readText(att.path);
  } catch (e) {
    return `⚠️ I couldn't read *${att.name}*: ${e.message}`;
  }
  const items = findDeadlines(text);
  if (!items.length) return `📅 I didn't find any upcoming dates in *${att.name}*. You can type them to me instead.`;
  const { prompt, pending } = deadlinesQuestion(att.name, items);
  store.askPending(pending);
  log(`Found ${items.length} date(s) in ${att.name}; waiting for your yes.`);
  return prompt;
}

// "add my deadlines" about the file you just sent: read on this PC, dates found by code, shown to you first; nothing
// is added until your yes. A message with its own date ("add exam on 20 nov") is a normal task: that goes to Claude.
// Also /week. Null when the message is neither.
export async function deadlinesMessage(text) {
  const t = text.trim();
  if (t.toLowerCase() === "/week") return weekText();
  if (DEADLINES_ASK.test(t) && t.length < 100 && !/\d/.test(t)) return deadlinesFromAttachment();
  return null;
}
