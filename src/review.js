// Pip reviewing itself, and noticing your habits (owner's choices on 2026-11-12, answering "Which smarter-Pip
// upgrades should I build?": "Nightly self-review" and "Learns your habits").
//
// Nightly self-review: just before the morning message, Pip goes through its answers since the last review, by code
// (no AI), and keeps the likely misses as mistakes (auto: true), the same as a 👎 would: an answer that failed or found
// nothing, "I can't…", something that went wrong, a second AI call because a skill wasn't picked first, a very slow
// answer. The morning message says what it found; */dev mistakes* fixes them, after your yes (CLAUDE.md 4a).
// Your answers' notes only (your words, what Pip did, its redacted answer): never other people's messages.
//
// Habits: Pip notices repeats and offers a shortcut ONCE (it never turns anything on by itself):
//  - 4+ screenshots asked for in 3 hours → "try /watch".
//  - the same read-only question on 3+ different days this week ("check whatsapp", "did Ling reply?", "status") →
//    "/daily 9:00 check whatsapp" (src/daily.js), in the morning message.
import * as store from "./store.js";
import { listTraces, listFeedback, addFeedback, JOB_NEWS } from "./learning.js";

const DAY = 24 * 3_600_000;
const FAILED = /⚠️|couldn[’']?t|no file on the laptop|not found|didn[’']?t find|nothing found|no (?:chat|document|project) (?:called|matching|like)/i;
const CANT = /\b(?:I can(?:'|’|no)t|I'm not able|I am not able|I don't have (?:a way|access)|I'm unable)\b/i;
const NOT_PIP = /usage limit|isn[’']?t connected|isn't signed in/i; // the plan or WhatsApp, not a mistake to fix
export const MAX_PER_NIGHT = 5;
export const SLOW_MS = 15_000;

// The likely misses among these answers. → [{ trace, why }], most serious first, at most MAX_PER_NIGHT.
export function findMisses(traces, { since = 0, noted = new Set() } = {}) {
  const out = [];
  for (const t of traces) {
    if (!t?.ts || t.ts <= since || noted.has(t.ts) || t.via === "command" || String(t.you || "").startsWith("[forwarded]")) continue;
    const answer = String(t.answer || "");
    if (NOT_PIP.test(answer)) continue;
    let why = null;
    let rank = 9;
    if ((t.did || []).some((d) => /went wrong/.test(d))) [why, rank] = ["something went wrong before an answer", 0];
    else if (t.via === "claude" && CANT.test(answer)) [why, rank] = ["I said I couldn't do it", 1];
    else if (FAILED.test(answer) && !JOB_NEWS.test(answer)) [why, rank] = ["it failed or found nothing", 2];
    else if ((t.addedAreas || []).length) [why, rank] = [`needed a second AI call (the ${t.addedAreas.join(" and ")} skill wasn't picked first)`, 3];
    else if (t.via === "claude" && t.ms > SLOW_MS) [why, rank] = [`slow (${Math.round(t.ms / 1000)} s)`, 4];
    if (why) out.push({ trace: t, why, rank });
  }
  return out.sort((a, b) => a.rank - b.rank || b.trace.ts - a.trace.ts).slice(0, MAX_PER_NIGHT).map(({ trace, why }) => ({ trace, why }));
}

// Runs the review (once per morning) and saves the misses. → { reviewed, saved: [{ id, you, why }] }
export function nightlyReview(now = Date.now()) {
  const st = store.loadState();
  const since = st.lastReview || now - DAY;
  const traces = listTraces().filter((t) => t.ts > since && t.ts <= now);
  const noted = new Set(listFeedback().map((e) => e.trace?.ts).filter(Boolean));
  const saved = [];
  for (const m of findMisses(traces, { since, noted })) {
    const e = addFeedback(m.trace, `(nightly review: ${m.why})`, { auto: true });
    if (e) saved.push({ id: e.id, you: String(m.trace.you).slice(0, 60), why: m.why });
  }
  const st2 = store.loadState();
  st2.lastReview = now;
  store.saveState(st2);
  return { reviewed: traces.length, saved };
}

export function reviewText(r) {
  if (!r?.reviewed) return null;
  if (!r.saved.length) return `🔎 _Self-review: I checked my ${r.reviewed} answer${r.reviewed === 1 ? "" : "s"} since yesterday and found nothing to fix._`;
  return `🔎 *Self-review:* I checked my ${r.reviewed} answers since yesterday. ${r.saved.length === 1 ? "One looks" : `${r.saved.length} look`} like ${r.saved.length === 1 ? "a miss" : "misses"}:\n${r.saved.map((s) => `• #${s.id} “${s.you}”: ${s.why}`).join("\n")}\n*/dev mistakes* fixes them (I ask first), */mistakes* shows them all.`;
}

// ---- habits ----
const SCREENSHOT_TIP_EVERY = 7 * DAY;
const isScreenshot = (t) => (t.did || []).some((d) => /screenshot/.test(d)) || /^(?:take|send|get)?\s*(?:me\s+)?(?:a\s+)?screen ?shot/i.test(String(t.you || ""));

// After a screenshot: a /watch tip when you've asked for 4+ in 3 hours (counting this one), once a week at most.
export function screenshotTip(now = Date.now(), { traces = listTraces(), watching = false } = {}) {
  if (watching) return null;
  const recent = traces.filter((t) => t.ts > now - 3 * 3_600_000 && isScreenshot(t));
  if (recent.length + 1 < 4) return null;
  const st = store.loadState();
  if (now - (st.habitTips?.watch || 0) < SCREENSHOT_TIP_EVERY) return null;
  st.habitTips = { ...(st.habitTips || {}), watch: now };
  store.saveState(st);
  const gaps = recent.map((t) => t.ts).concat(now).sort((a, b) => a - b);
  const avg = Math.round((gaps.at(-1) - gaps[0]) / (gaps.length - 1) / 60_000);
  const every = Math.min(120, Math.max(10, Math.round(avg / 5) * 5 || 30));
  return `💡 _That's ${recent.length + 1} screenshots in the last few hours. Say */watch ${every}m* and I'll send one every ${every} minutes by myself (*/watch off* stops it)._`;
}

// Read-only questions /daily can run by itself (src/daily.js decides with the same list).
const DAILY_KINDS = /^(?:instant (?:whats_new|read_chat|laptop|jobs))$/;
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();

// The same read-only question on 3+ different days in the last week → a /daily suggestion (each offered once).
export function dailyTips(now = Date.now(), { traces = listTraces() } = {}) {
  const st = store.loadState();
  const offered = st.habitTips?.daily || [];
  const groups = new Map();
  for (const t of traces) {
    if (t.ts < now - 7 * DAY || t.via !== "instant" || !(t.did || []).some((d) => DAILY_KINDS.test(d))) continue;
    if (isScreenshot(t)) continue; // screenshots get /watch instead
    const k = norm(t.you);
    if (!k || offered.includes(k)) continue;
    const g = groups.get(k) || { text: String(t.you).trim(), days: new Set(), minutes: [] };
    const d = new Date(t.ts);
    g.days.add(store.formatLocal(d, false));
    g.minutes.push(d.getHours() * 60 + d.getMinutes());
    groups.set(k, g);
  }
  const tips = [];
  for (const [k, g] of groups) {
    if (g.days.size < 3) continue;
    const m = g.minutes.sort((a, b) => a - b)[Math.floor(g.minutes.length / 2)];
    const at = Math.round(m / 15) * 15;
    const hh = String(Math.floor(at / 60) % 24).padStart(2, "0");
    const mm = String(at % 60).padStart(2, "0");
    tips.push({ key: k, line: `💡 You asked “${g.text}” on ${g.days.size} days this week, around ${hh}:${mm}. Say */daily ${hh}:${mm} ${g.text}* and I'll send it to you every day by myself.` });
  }
  const shown = tips.slice(0, 2); // the rest wait for another morning
  if (shown.length) {
    st.habitTips = { ...(st.habitTips || {}), daily: [...offered, ...shown.map((t) => t.key)].slice(-50) };
    store.saveState(st);
  }
  return shown.map((t) => t.line);
}
