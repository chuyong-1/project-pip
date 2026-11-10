// Fast path: common requests recognised by code in a millisecond, with no AI call at all.
//   "did Ling reply?" / "what has mom sent me" / "any messages from Sam" / "check again" → live chat read
//   "remind me to call mom at 6pm" / "remind me in 10 min to stretch" → task + reminder
//   "take a screenshot" / "battery?" / "lock my laptop" → safe laptop actions
//   "any new emails?" → the on-demand Gmail check
//   "thanks" → a quick 😊
// Anything it isn't sure about returns null and goes to Claude as usual, so a miss only costs the normal path.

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
const LOCK = /^lock\s+(?:my\s+|the\s+)?(?:laptop|pc|computer|screen)(?:\s+now)?[.!\s]*$/i;
const MAIL = /^(?:any\s+|check\s+(?:my\s+)?)?(?:new\s+)?(?:e-?mails?|mails?|inbox)(?:\s+now)?\s*\??$/i;
// Only thanks: "ok" / "👍" / "great" are often a yes to something Pip just asked, so those still go to Claude.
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

// What kind of fast request is this? (No side effects.)
export function parseFast(text) {
  const t = String(text || "").trim();
  if (!t || t.startsWith("/") || t.includes("\n") || t.length > 120) return null;
  for (const re of READ_CHAT) {
    const m = t.match(re);
    if (m) {
      const name = clean(m[1]);
      if (!name || name.split(/\s+/).length > 4) return null;
      return { kind: "read_chat", name: PRONOUN.test(name) ? null : name };
    }
  }
  if (WHATS_NEW.test(t)) return { kind: "whats_new" };
  if (CHECK_AGAIN.test(t)) return { kind: "read_chat", name: null, again: true };
  if (SCREENSHOT.test(t)) return { kind: "laptop", action: "screenshot" };
  if (STATUS.test(t)) return { kind: "laptop", action: "status" };
  if (LOCK.test(t)) return { kind: "laptop", action: "lock" };
  if (MAIL.test(t)) return { kind: "mail" };
  const r = parseReminder(t);
  if (r) return { kind: "reminder", ...r };
  if (THANKS.test(t)) return { kind: "thanks" };
  return null;
}
