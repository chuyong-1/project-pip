// Usage limits: which agent is out of usage, and until when (CLAUDE.md 2f). runAgents in src/agents.js sets and reads
// these; an agent that hit its limit is skipped until the time its own message gives (else 30 minutes).

export const OUT_OF_USAGE = /usage limit|hit your (?:usage |session |weekly )?limit|(?:5-hour|five-hour|weekly|session|opus|sonnet|daily) limit|out of (?:extra )?usage|rate[ _-]?limit|quota|resource[ _]exhausted|credit balance|too many requests|\b429\b/i;
export const outOfUsage = (text) => OUT_OF_USAGE.test(String(text || "")) && !/time limit reached/i.test(String(text || ""));
export const limitedUntil = { claude: 0, codex: 0, gemini: 0 };
export const outUntil = (engine, now = Date.now()) => (limitedUntil[engine] > now ? limitedUntil[engine] : 0);
export const claudeOutOfUsage = (now = Date.now()) => Boolean(outUntil("claude", now));
export const __setClaudeLimited = (until) => (limitedUntil.claude = until); // tests
export const __setLimited = (engine, until) => (limitedUntil[engine] = until); // tests

// When a limit should be over, from the agent's own message ("resets 4:30pm", "resets at 16:30", "try again in 23
// minutes", "in 2 hours"), else 30 minutes from now. Never sooner than 5 minutes.
export function resetTime(text, now = Date.now()) {
  const t = String(text || "");
  let at = null;
  let m;
  if ((m = t.match(/\b(?:in|after)\s+(\d{1,3})\s*(m|min|mins|minutes?|h|hrs?|hours?)\b/i))) at = now + Number(m[1]) * (/^h/i.test(m[2]) ? 3_600_000 : 60_000);
  else if ((m = t.match(/resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i))) {
    let h = Number(m[1]);
    const ap = m[3]?.toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    const d = new Date(now);
    d.setHours(h, Number(m[2] || 0), 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    at = d.getTime() + 60_000; // a minute's margin
  }
  return Math.max(at ?? now + 30 * 60_000, now + 5 * 60_000);
}
