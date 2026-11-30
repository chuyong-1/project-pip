// Fast path: common requests recognised by code in a millisecond, with no AI call at all.
//   "did Ling reply?" / "what has mom sent me" / "any messages from Sam" / "check again" → live chat read
//   "remind me to call mom at 6pm" / "remind me in 10 min to stretch" → task + reminder
//   "take a screenshot" / "battery?" / "lock my laptop" → safe laptop actions
//   "any new emails?" → the on-demand Gmail check
//   "thanks" → a quick 😊
// Anything it isn't sure about returns null and goes to Claude as usual, so a miss only costs the normal path.

import { parseUpdateOn } from "./activity.js";

const PRONOUN = /^(?:her|him|them|she|he|they)$/i;
const clean = (name) => String(name || "").replace(/^(?:my|the)\s+/i, "").replace(/[\s?.!]+$/, "").trim();

const READ_CHAT = [
  /^(?:did|has|have)\s+(.+?)\s+(?:reply|replied|respond(?:ed)?|text(?:ed)?|messag(?:e|ed)|sen[dt]|written|wr(?:ote|ite))(?:\s+(?:me|back|anything|yet|anything yet|to me))*\s*\??$/i,
  /^(?:any\s+)?(?:new\s+)?(?:messages?|msgs?|texts?|reply|replies)\s+from\s+(.+?)\s*\??$/i,
  /^what\s+(?:has|did|have)\s+(.+?)\s+(?:sent|send|said|say|texted|text|written|write)(?:\s+(?:me|to me|recently|lately|today))*\s*\??$/i,
  /^(?:show|open|check)\s+(?:me\s+)?(?:my\s+)?(?:chat|messages|msgs)\s+(?:with|from)\s+(.+?)\s*$/i,
];
// "check whatsapp" / "chrck whatsapp" / "any new messages?" / "what's new on whatsapp" / "all over whatsapp" → which
// chats have something new (real miss, 2026-11-10: "All Over whatsapp" opened a chat called "All india boxing group").
const WA = "(?:whats\\s?app|wa)";
const WHATS_NEW = new RegExp(
  `^(?:(?:pls|please)\\s+)?(?:` +
    `(?:check|chek|chck|chrck|cheak|cheack|see|show(?:\\s+me)?|read|go through)\\s+(?:my\\s+)?(?:${WA}(?:\\s+(?:messages|msgs|chats))?|(?:messages|msgs|chats))` +
    `|(?:any(?:thing)?|what'?s|whats|what is)\\s+new\\s+(?:on|in)\\s+(?:my\\s+)?(?:${WA}|chats|messages)` +
    `|any\\s+new\\s+(?:${WA}\\s+)?(?:messages|msgs|texts)` +
    `|(?:all\\s+)?over\\s+(?:my\\s+)?${WA}|${WA}\\s+(?:updates?|check)` +
  `)(?:\\s+(?:please|pls|now))?[\\s?.!]*$`,
  "i",
);
const CHECK_AGAIN = /^(?:check again|are you sure\??(?:\s+check again)?|re-?check|refresh|look again)[.!?\s]*$/i;

const SCREENSHOT = /^(?:(?:take|send|get)\s+(?:me\s+)?)?(?:a\s+)?(?:screenshot|screen ?shot|ss)(?:\s+(?:of\s+)?(?:my\s+)?(?:laptop|screen|pc|desktop))?(?:\s+(?:please|pls|now))?[.!\s]*$/i;
const STATUS = /^(?:how(?:'s| is)\s+my\s+(?:laptop|pc|battery|computer)|(?:laptop\s+|pc\s+)?(?:battery|status)(?:\s+(?:level|status|left))?)\s*\??$/i;
// "whats the status" / "is it done yet?" / "how's the job going": the jobs, when there are any (real use, 2026-11-10:
// asked twice from WhatsApp while a job ran, and each time it went to the AI). Without jobs it goes to Claude.
const JOB_STATUS = /^(?:(?:what'?s|whats|what is)\s+(?:the\s+)?(?:status|progress|update)(?:\s+(?:now|so far|of (?:the|my) jobs?))?|(?:is\s+it|are\s+they|is\s+the\s+job)\s+(?:done|finished|ready)(?:\s+yet)?|how'?s\s+(?:the|my)\s+jobs?\s+going|how\s+(?:is|are)\s+(?:the|my)\s+jobs?\s+going|any\s+(?:news|progress|update)|job\s+(?:status|update|progress)|status\s+(?:of\s+)?(?:the\s+)?jobs?)[\s?.!]*$/i;
// "update?" / "any updates?" / "what's happening" / "what's going on" / "where are we" / "is it live?" (real miss,
// 2026-11-12: "update?" four minutes after self-fix #2 went live became a project status check). Answered from what's
// going on (src/activity.js); with nothing going on, Claude works out what was meant.
const WHATS_GOING_ON = /^(?:(?:any\s+)?updates?|status\s+update|what'?s\s+(?:happening|going\s+on|new\s+with\s+(?:it|the\s+(?:job|fix)))|whats\s+(?:happening|going\s+on)|what\s+is\s+(?:happening|going\s+on)|where\s+are\s+we(?:\s+at)?|how\s+far\s+(?:along\s+)?is\s+it|is\s+(?:it|the\s+fix|the\s+job)\s+(?:live|working|running)(?:\s+yet)?|did\s+(?:it|the\s+fix|the\s+job)\s+(?:finish|go\s+live|ship))[\s?.!]*$/i;
const LOCK = /^lock\s+(?:my\s+|the\s+)?(?:laptop|pc|computer|screen)(?:\s+now)?[.!\s]*$/i;
// "Open the folder os on downloads on vs code" (real miss, 2026-11-13: 29 s of AI planning for a one-action request).
// The folder words ("on downloads", "from my desktop") are dropped: the app finds the project by name anyway.
const OPEN_VSCODE = /^open\s+(?:the\s+)?(?:folder\s+|project\s+)?(.+?)(?:\s+(?:on|in|from)\s+(?:my\s+)?(?:downloads?|desktop|documents?))?\s+(?:on|in|with)\s+(?:vs\s?code|code|visual studio code)[\s.!]*$/i;
const MAIL = /^(?:any\s+|check\s+(?:my\s+)?)?(?:new\s+)?(?:e-?mails?|mails?|inbox)(?:\s+now)?\s*\??$/i;
// Only thanks: "ok" / "👍" / "great" are often a yes to something Pip just asked, so those still go to Claude.
// "who texts me the most on whatsapp" / "who do I talk to most this week" / "my top chats" / "busiest groups".
const WHO_MOST = /^(?:okay\s+|ok\s+|so\s+|hey\s+)?(?:(?:who(?:'s| is)?\s+(?:is\s+)?(?:the\s+)?(?:person|one|people)?\s*(?:who|that)?\s*(?:texts?|messages?|msgs?|chats?|talks?|writes?)\s+(?:to\s+|with\s+)?me\s+(?:the\s+)?most)|(?:who\s+do\s+i\s+(?:text|message|msg|chat\s+with|talk\s+to|talk\s+with)\s+(?:the\s+)?most)|(?:(?:who\s+are\s+|what\s+are\s+|show\s+(?:me\s+)?)?my\s+(?:top|most\s+active)\s+(?:chats|contacts|people))|(?:(?:which\s+(?:are\s+)?(?:my\s+)?|my\s+)?(?:busiest|most\s+active)\s+(?:chats?|groups?)))(?:\s+(?:on|in)\s+(?:whats\s?app|wa))?(?:\s+(today|this\s+week|lately|recently|this\s+month|ever|of\s+all\s+time|all\s+time))?(?:\s+(?:on|in)\s+(?:whats\s?app|wa))?[\s?.!]*$/i;
export function parseWhoMost(t) {
  const m = String(t || "").trim().match(WHO_MOST);
  if (!m) return null;
  const when = (m[1] || "").toLowerCase();
  const days = /today/.test(when) ? 1 : /week|lately|recently/.test(when) ? 7 : /ever|all time/.test(when) ? null : 30;
  return { kind: "who_most", days, mine: /\bdo\s+i\b/i.test(t) };
}
const THANKS = /^(?:thanks|thank you|thx|ty|tysm)(?:\s+(?:pip|so much|a lot))?[!.\s]*$/i;

// ---- reminders ----
const UNIT_MIN = { m: 1, min: 1, mins: 1, minute: 1, minutes: 1, h: 60, hr: 60, hrs: 60, hour: 60, hours: 60 };

// "6pm", "6:30 pm", "18:00" → [hours, minutes] or null when it's ambiguous ("at 6" without am/pm).
function clock(str, tonight) {
  const m = String(str).trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  const ap = (m[3] || "").toLowerCase().replace(/\./g, "");
  if (h > 23 || min > 59) return null;
  if (ap === "pm" && h < 12) h += 12;
  else if (ap === "am" && h === 12) h = 0;
  else if (!ap) {
    if (tonight && h < 12) h += 12;
    else if (h < 13 && !m[2]) return null; // "at 6": morning or evening? let Claude ask
  }
  return [h, min];
}

// Returns { title, at: Date } or null.
export function parseReminder(text, now = new Date()) {
  const t = String(text).trim().replace(/[.!]+$/, "");
  if (!/^remind me\b/i.test(t)) return null;
  let rest = t.replace(/^remind me\s+/i, "");
  let when = null;
  let title = null;

  // "in 10 min to stretch" / "to stretch in 10 min"
  let m = rest.match(/^in\s+(\d{1,3})\s*([a-z]+)\s+(?:to\s+|about\s+)?(.+)$/i) || null;
  if (m && UNIT_MIN[m[2].toLowerCase()]) [when, title] = [new Date(now.getTime() + Number(m[1]) * UNIT_MIN[m[2].toLowerCase()] * 60_000), m[3]];
  if (!when && (m = rest.match(/^(?:to\s+|about\s+)?(.+?)\s+in\s+(\d{1,3})\s*([a-z]+)$/i)) && UNIT_MIN[m[3].toLowerCase()]) {
    [when, title] = [new Date(now.getTime() + Number(m[2]) * UNIT_MIN[m[3].toLowerCase()] * 60_000), m[1]];
  }

  // "to call mom (today|tonight|tomorrow) at 6pm" / "at 6pm (tomorrow) to call mom" / "to call mom tomorrow 6pm"
  if (!when) {
    const DAY = "(today|tonight|tomorrow|tmrw|tmr|kal)";
    const patterns = [
      [new RegExp(`^(?:to\\s+|about\\s+)?(.+?)\\s+(?:${DAY}\\s+)?(?:at\\s+)?(\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm|a\\.m\\.|p\\.m\\.)?)(?:\\s+${DAY})?$`, "i"), 1, 2, 3, 4],
      [new RegExp(`^(?:${DAY}\\s+)?at\\s+(\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm|a\\.m\\.|p\\.m\\.)?)(?:\\s+${DAY})?\\s+(?:to\\s+|about\\s+)(.+)$`, "i"), 4, 1, 2, 3],
    ];
    for (const [re, ti, di1, ci, di2] of patterns) {
      const x = rest.match(re);
      if (!x) continue;
      const day = (x[di1] || x[di2] || "").toLowerCase();
      const c = clock(x[ci], day === "tonight");
      if (!c) return null;
      const d = new Date(now);
      d.setSeconds(0, 0);
      d.setHours(c[0], c[1]);
      if (/tomorrow|tmrw|tmr|kal/.test(day)) d.setDate(d.getDate() + 1);
      else if (!day && d <= now) d.setDate(d.getDate() + 1); // "at 9am" when it's already past 9 → tomorrow
      else if (day && d <= now) return null; // "today at 9am" in the past: let Claude ask
      [when, title] = [d, x[ti]];
      break;
    }
  }
  if (!when || !title) return null;
  title = title.replace(/^(?:to|about)\s+/i, "").trim();
  if (!title || title.split(/\s+/).length > 12) return null; // long or complicated: let Claude handle it
  return { title: title[0].toUpperCase() + title.slice(1), at: when };
}

// Typos (real misses, 2026-11-11: "Take a screnshot", "acreenshot", "acrenshot" went to the AI and took 3–11 s
// instead of 1 s): a word one or two letters off a key word counts as it, so the patterns above still apply.
const KEY_WORDS = ["screenshot", "battery", "status"];
function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}
export function fixTypos(text) {
  return String(text || "").replace(/[a-z]{5,12}/gi, (w) => {
    const low = w.toLowerCase();
    for (const k of KEY_WORDS) {
      if (low === k) return w;
      const d = editDistance(low, k);
      // Long words: up to two letters off. Short ones: one letter missing or extra ("staus"), never a different
      // letter, so real words ("statue") stay what they are.
      const ok = k.length >= 8 ? d <= 2 : d === 1 && low.length !== k.length;
      if (ok && (low[0] === k[0] || low.slice(-2) === k.slice(-2))) return k;
    }
    return w;
  });
}

// "What's on my screen?" (src/see.js): one screenshot that Claude looks at, only when you ask. → the question or "".
const SEE = /^(?:what(?:'s|s| is)\s+(?:on\s+)?(?:my\s+|the\s+)?(?:laptop\s+)?(?:screen|screenshot)(?:\s+(?:showing|show|say))?|what\s+(?:is|does)\s+(?:the|that|this)\s+screenshot(?:\s+(?:show|say))?|describe\s+(?:my\s+|the\s+)?(?:screen|screenshot)|read\s+(?:my\s+|the\s+)?screen|what\s+am\s+i\s+looking\s+at|what(?:'s| is)\s+open\s+on\s+(?:my\s+)?(?:laptop|screen|pc))[\s?.!]*$/i;
const SEE_ASK = /^(?:\/see|look\s+at\s+(?:my\s+|the\s+)?screen(?:\s+and)?|check\s+(?:my\s+|the\s+)?screen(?:\s+and)?)(?:\s+(.+))?$/i;
export function parseSee(text) {
  const t = fixTypos(String(text || "").trim());
  if (!t || t.includes("\n") || t.length > 200) return null;
  if (SEE.test(t)) return "";
  const m = t.match(SEE_ASK);
  if (!m) return null;
  return String(m[1] || "").replace(/^(?:tell\s+me|let\s+me\s+know)\s+/i, "").replace(/[\s.!]+$/, "").trim();
}

// What kind of fast request is this? (No side effects.)
export function parseFast(text) {
  const raw = String(text || "").trim();
  const see = parseSee(raw);
  if (see !== null) return { kind: "see_screen", question: see };
  const fixed = fixTypos(raw);
  // Only the short laptop requests use the corrected words (a typo in a name must stay as typed).
  if (fixed !== raw && !/[\n/]/.test(raw) && raw.length <= 60) {
    if (SCREENSHOT.test(fixed)) return { kind: "laptop", action: "screenshot" };
    if (STATUS.test(fixed)) return { kind: "laptop", action: "status" };
  }
  const t = raw;
  if (!t || t.startsWith("/") || t.includes("\n") || t.length > 120) return null;
  for (const re of READ_CHAT) {
    const m = t.match(re);
    if (m) {
      const name = clean(m[1]);
      if (!name || name.split(/\s+/).length > 4) return null;
      return { kind: "read_chat", name: PRONOUN.test(name) ? null : name };
    }
  }
  const most = parseWhoMost(t);
  if (most) return most;
  if (WHATS_NEW.test(t)) return { kind: "whats_new" };
  if (CHECK_AGAIN.test(t)) return { kind: "read_chat", name: null, again: true };
  const on = parseUpdateOn(t); // "update on the job" / "update for task" / "update on #3" (src/activity.js)
  if (on) return { kind: "update_on", want: on };
  if (JOB_STATUS.test(t) || WHATS_GOING_ON.test(t)) return { kind: "jobs" };
  if (SCREENSHOT.test(t)) return { kind: "laptop", action: "screenshot" };
  if (STATUS.test(t)) return { kind: "laptop", action: "status" };
  if (LOCK.test(t)) return { kind: "laptop", action: "lock" };
  const v = t.match(OPEN_VSCODE);
  if (v && v[1].split(/\s+/).length <= 5) return { kind: "open_vscode", query: clean(v[1]) };
  if (MAIL.test(t)) return { kind: "mail" };
  const r = parseReminder(t);
  if (r) return { kind: "reminder", ...r };
  if (THANKS.test(t)) return { kind: "thanks" };
  return null;
}
