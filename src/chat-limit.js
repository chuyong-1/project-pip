// When Claude's plan usage runs out in the middle of a chat (real miss, 2026-11-11 13:49: "hey open google and search
// for amazon" got only "I've hit your Claude plan's usage limit. Try again later."). Now the reply says when it's back
// (from Claude's own message), what still works without it, and Pip messages you once it's back with what you asked
// meanwhile, WITHOUT running any of it (like after downtime: a late request must not fire by itself).
// Pip's chat isn't switched to another AI: that would send your messages to OpenAI or Google (CLAUDE.md rule 3).
const outage = { until: 0, asked: [], timer: null };
let deps = { tell: async () => {}, now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (t) => clearTimeout(t) };
export const __setLimitDeps = (d) => (deps = { ...deps, ...d }); // tests and commands.js
export const __outage = () => outage; // tests

const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);

// When the limit should be over, from the message ("resets 4:30pm", "try again in 20 minutes", "limit reached|1794470400"),
// or 0 when it doesn't say.
export function limitEndsAt(message, now = deps.now()) {
  const t = String(message || "");
  let m;
  if ((m = t.match(/\|(\d{10})\b/))) return Number(m[1]) * 1000;
  if ((m = t.match(/\b(?:in|after)\s+(\d{1,3})\s*(m|min|mins|minutes?|h|hrs?|hours?)\b/i))) return now + Number(m[1]) * (/^h/i.test(m[2]) ? 3_600_000 : 60_000);
  if ((m = t.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i))) {
    let h = Number(m[1]);
    const ap = m[3]?.toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    const d = new Date(now);
    d.setHours(h, Number(m[2] || 0), 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  return 0;
}

const STILL_WORKS = "Still working without Claude: *screenshot*, *status*, */watch*, */jobs*, *check whatsapp*, *did Ling reply?*, *remind me in 10 min to …*, */tasks*, */remove task N*, *send #N*. Laptop jobs (*/run …*) carry on with Codex.";

// The reply when Claude is out, and the "it's back" message scheduled. `text` is what you asked (kept to list later).
export function limitReply(message, text) {
  const now = deps.now();
  const until = limitEndsAt(message, now) || outage.until;
  if (text && !outage.asked.includes(text)) outage.asked = [...outage.asked, String(text).slice(0, 120)].slice(-5);
  if (until > now && until !== outage.until) {
    outage.until = until;
    if (outage.timer) deps.clearTimeout(outage.timer);
    outage.timer = deps.setTimeout(backAgain, Math.min(until - now + 60_000, 24 * 3_600_000));
  }
  const when = outage.until > now ? ` It should be back at about *${hhmm(outage.until)}*; I'll message you then.` : " Claude didn't say when it's back.";
  return `⏸️ I've hit your Claude plan's usage limit, so I can't answer that right now.${when}\n${STILL_WORKS}`;
}

function backAgain() {
  outage.timer = null;
  const asked = outage.asked;
  outage.until = 0;
  outage.asked = [];
  if (!asked.length) return;
  deps.tell(`✅ Claude's usage should be back now. While it was out you asked:\n${asked.map((a) => `• ${a}`).join("\n")}\nSend any of them again when you're ready (I didn't run them by myself).`).catch(() => {});
}
