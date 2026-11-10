// Learning from mistakes (owner's request, 2026-11-10: "keep improving further").
//  - Every answer leaves a short note of how it was made: your words, the areas used, the Claude calls (pre-started or
//    fresh, time, tokens) and what Pip did. /why shows the last one.
//  - Reply 👎 or "wrong" (optionally "wrong: I wanted …") and that answer is saved as a mistake. `npm run feedback`
//    replays every saved mistake against today's Pip, so a fix can be checked and turned into an eval.
// Kept in data/ on this PC. Only your own words and Pip's (redacted) answers: never other people's messages.
import fs from "fs";
import path from "path";
import { DATA_DIR, formatLocal } from "./store.js";

const TRACES = path.join(DATA_DIR, "traces.jsonl");
const FEEDBACK = path.join(DATA_DIR, "feedback.jsonl");
const KEEP_TRACES = 300;

const readLines = (file) => {
  try {
    return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};
const clip = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};

export function addTrace(t) {
  const entry = { at: formatLocal(new Date()), ts: Date.now(), ...t, you: clip(t.you, 500), answer: clip(t.answer, 400) };
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(TRACES, JSON.stringify(entry) + "\n");
    const all = readLines(TRACES);
    if (all.length > KEEP_TRACES + 100) fs.writeFileSync(TRACES, all.slice(-KEEP_TRACES).map((x) => JSON.stringify(x)).join("\n") + "\n");
  } catch {}
  return entry;
}

export const lastTrace = () => readLines(TRACES).pop() || null;

const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const LANE_NAMES = { tasks: "tasks", whatsapp: "WhatsApp", gmail: "Gmail", laptop: "laptop", projects: "projects" };

// /why: how the last answer was made, in plain words.
export function describeTrace(t) {
  if (!t) return "I haven't answered anything since I started keeping notes.";
  const areas = (t.areas || []).map((a) => LANE_NAMES[a] || a);
  const lines = [`🔍 *How I handled:* “${clip(t.you, 120)}” (${t.at})`];
  if (t.via === "claude") {
    lines.push(`• Areas I looked at: ${areas.length ? areas.join(", ") : "none (just the basics)"}${t.addedAreas?.length ? `, then I asked for ${t.addedAreas.map((a) => LANE_NAMES[a] || a).join(", ")} too` : ""}`);
    if (t.sharedChat) lines.push(`• I read your chat with ${t.sharedChat} to write the reply (you asked me to reply)`);
    const calls = t.calls || [];
    if (calls.length) {
      const total = calls.reduce((a, c) => a + c.ms, 0);
      lines.push(`• Claude Haiku: ${calls.length} call${calls.length > 1 ? "s" : ""}, ${secs(total)} (${calls.map((c) => `${c.via}, ${c.in.toLocaleString()} tokens in / ${c.out} out`).join("; ")})`);
    }
    if (t.proofreadFixed) lines.push(`• My proofreader corrected ${t.proofreadFixed} draft${t.proofreadFixed > 1 ? "s" : ""} before you saw it`);
  } else {
    lines.push(`• ${{ instant: "Answered instantly by code (no AI)", command: "A command (no AI)", haiku: "Plain Claude Haiku chat (no tools)" }[t.via] || t.via}`);
  }
  if (t.did?.length) lines.push(`• What I did: ${t.did.join("; ")}`);
  if (t.ms) lines.push(`• Total time: ${secs(t.ms)}`);
  lines.push("If that was wrong, reply 👎 or *wrong: what you wanted* and I'll keep it to learn from.");
  return lines.join("\n");
}

// "👎", "wrong", "that's wrong", "not what I asked", "galat" (optionally followed by what you wanted).
// Words after it only count after a colon, comma or dash ("wrong: I wanted…"), so "wrong number called me" isn't one.
const FEEDBACK_RE = /^\s*(?:👎+|wrong|that'?s wrong|that was wrong|you got (?:it|that) wrong|not what i (?:asked|meant|wanted)(?: for)?|bad answer|galat(?: hai)?)\s*(?:[.!]*\s*$|[:,–—-]\s*([\s\S]*)$)/i;
export function parseFeedback(text) {
  const t = String(text || "").trim();
  if (t.length > 400) return null;
  const m = t.match(FEEDBACK_RE);
  if (!m) return null;
  return { note: (m[1] || "").trim(), thumbsDown: t.startsWith("👎") };
}

// auto: noticed by Pip (see likelyMistake), not flagged by you.
export function addFeedback(trace, note = "", { auto = false } = {}) {
  const all = readLines(FEEDBACK);
  if (auto && all.some((e) => e.trace?.ts && e.trace.ts === trace?.ts)) return null; // already noted
  const entry = { id: (all.at(-1)?.id || 0) + 1, at: formatLocal(new Date()), note: clip(note, 400), ...(auto ? { auto: true } : {}), trace };
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(FEEDBACK, JSON.stringify(entry) + "\n");
  } catch {}
  return entry;
}

export const listFeedback = () => readLines(FEEDBACK);

// ---- noticing mistakes without a 👎 ----
// You've corrected Pip in words far more often than with 👎 ("it should be a pdf", "no I meant Ling", "use chrome"
// after "I can't search the web"). When your next message, within 3 minutes, reads like a correction, or follows an
// answer that failed, the previous answer is kept as a likely mistake (auto: true) for npm run feedback. Silent: it
// changes nothing about the reply. Never while Pip was waiting for your answer: "no" to "Send draft #3?" is an answer.
const CORRECTION = /^(?:no+\b|nope\b|nah\b|nahi\b|not (?:that|this|the)\b|wrong one\b|i (?:said|meant|wanted|asked(?: for)?)\b|it should(?:'?ve| have)? be(?:en)?\b|it'?s (?:a|an|in|on|from|called)\b|that'?s not\b|you (?:didn'?t|did not|missed|forgot|got)\b|try again\b|still (?:not|no|wrong|nothing)\b|again\??$|use \S+(?: instead)?\s*$|instead\b|are you sure\b|it'?s there\b|it exists\b|check again\b)/i;
const FAILED = /⚠️|couldn[’']?t|can[’']?t|cannot|no file|not found|didn[’']?t find|nothing found|no (?:chat|document|project) (?:called|matching|like)|isn[’']?t connected/i;
export const LIKELY_WITHIN_MS = 3 * 60_000;
export function likelyMistake(text, prev, { pending = null, now = Date.now() } = {}) {
  const t = String(text || "").trim();
  if (!prev?.ts || pending || now - prev.ts > LIKELY_WITHIN_MS || t.startsWith("/") || parseFeedback(t)) return null;
  if (prev.via === "command" && !FAILED.test(prev.answer || "")) return null; // "send it" → "Sent" and then "no": not about that
  if (CORRECTION.test(t)) return "you corrected it";
  if (FAILED.test(prev.answer || "") && t.split(/\s+/).length <= 12) return "it failed and you tried again";
  return null;
}
