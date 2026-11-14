// Recall: Pip's own past conversations, found again when they matter (owner's request on 2026-11-14: "find ways to
// make pip smarter, look into hermes and copy from it … see if we can implement rag"). Hermes Agent keeps every
// session in a full-text index and searches it when a new message needs it; this is the same idea, sized for Pip.
//
// What's kept (data/recall.jsonl, on this PC): each exchange that Claude answered: your words, the start of Pip's
// answer as Claude may see it (already redacted: never other people's messages, emails, documents or job results),
// the areas it used, and, when your next message corrected it, your correction. Never forwarded messages (someone
// else's words) and never commands.
// How it's used: for each message, code ranks the kept exchanges by the words they share with it (BM25, the ranking
// search engines use; no AI, no network, a few milliseconds) and the best few that aren't already in the recent
// conversation go into the prompt as <data name="earlier_conversations">, filtered by area like everything else (a
// Gmail question never gets a laptop exchange). Before this, an exchange older than the last 16 was gone from the
// prompt for good; only a one-line note of it might survive.
// /recall words shows you what it finds; /clear recall empties it.
import fs from "fs";
import path from "path";
import { DATA_DIR, formatLocal } from "./store/json.js";
import { stripQuoted, privateBlock } from "./private.js";

const FILE = () => path.join(DATA_DIR, "recall.jsonl");
const MAX = 3000; // exchanges kept (the oldest go first)
const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

// Words that say nothing about what an exchange is about.
const STOP = new Set(("a an the to of in on into for and or but is are was were be been am it its this that these those i me my mine we our you your he she him her they them their " +
  "do does did done have has had will would can could should shall may might must not no yes ok okay please pls with as at by from up out so if then than too very just also " +
  "what which who whom when where why how there here about again now some any all more most other such only own same pip hey hi hello thanks thank get got make made take " +
  "want wanted need needed tell say said show give let like know see go going went one two").split(" "));
const stem = (w) => (w.length > 4 ? w.replace(/(?:ies|ied)$/, "y").replace(/(?:ing|ed|es|s)$/, "") : w);
export const terms = (s) =>
  (String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter((w) => w.length >= 2 && !STOP.has(w))
    .map(stem);

// ---- the archive ----

let docs = null; // [{ ts, at, you, a, lanes, fix? }], oldest first
let forDir = null; // the data folder `docs` was read from (tests switch folders)

const usable = (h) => h && h.you && !/^\s*(?:\[forwarded\]|\/)/.test(h.you) && terms(h.you).length >= 2;
const entryOf = (h) => ({ ts: h.ts || Date.now(), at: h.at || formatLocal(new Date(h.ts || Date.now())), you: clip(String(h.you).replace(/\s+/g, " ").trim(), 400), a: clip(stripQuoted(h.forAi ?? h.assistant ?? "").replace(/\s+/g, " ").trim(), 300), lanes: Array.isArray(h.lanes) ? h.lanes : [] });

// The first time: what's already on this PC (the conversation you're in, your topics and the saved ones).
function backfill() {
  const seen = new Set();
  const out = [];
  const take = (history) => {
    for (const h of history || []) {
      const key = `${h.ts}|${h.you}`;
      if (h.who === "haiku" || !usable(h) || seen.has(key)) continue;
      seen.add(key);
      out.push(entryOf(h));
    }
  };
  try {
    const dir = path.join(DATA_DIR, "sessions");
    for (const f of fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x))) {
      try {
        take(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).history);
      } catch {}
    }
  } catch {}
  try {
    const state = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "state.json"), "utf8"));
    take(state.history);
    for (const t of Object.values(state.topics || {})) take(t.history);
  } catch {}
  return out.sort((a, b) => a.ts - b.ts).slice(-MAX);
}

const writeAll = () => {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE(), docs.map((d) => JSON.stringify(d)).join("\n") + (docs.length ? "\n" : ""));
};

function load() {
  if (docs && forDir === DATA_DIR) return docs;
  forDir = DATA_DIR;
  docs = [];
  let raw = null;
  try {
    raw = fs.readFileSync(FILE(), "utf8");
  } catch {}
  if (raw === null) {
    docs = backfill();
    try {
      writeAll();
    } catch {}
    return docs;
  }
  const byTs = new Map();
  let lines = 0;
  for (const line of raw.split("\n")) {
    if (!line) continue;
    lines++;
    try {
      const d = JSON.parse(line);
      if (d.fixFor) {
        const e = byTs.get(d.fixFor);
        if (e) e.fix = d.fix;
      } else if (d.you && d.ts) {
        docs.push(d);
        byTs.set(d.ts, d);
      }
    } catch {}
  }
  // Tidy up now and then: corrections folded into their exchange, the oldest beyond MAX dropped.
  if (docs.length > MAX || lines > docs.length + 200) {
    docs = docs.slice(-MAX);
    try {
      writeAll();
    } catch {}
  }
  return docs;
}

const append = (obj) => {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(FILE(), JSON.stringify(obj) + "\n");
  } catch (e) {
    console.log("Recall: couldn't save an exchange:", e?.message || e);
  }
};

// Keeps one exchange. answer: Claude's copy of Pip's reply (forAi), never the one with other people's words in it.
// → the entry, or null when it isn't kept (forwarded, a command, nothing to find it by).
export function archive({ you, answer, lanes = [], ts = Date.now() }) {
  const h = { you, forAi: answer, lanes, ts };
  if (!usable(h)) return null;
  const e = entryOf(h);
  load().push(e);
  append(e);
  return e;
}

// Your message corrected Pip's last answer ("no, I meant the pdf"): the correction is kept with that exchange, so the
// next time something like it comes up, Claude sees what you actually wanted. Only within a few minutes.
export const CORRECTION_WITHIN_MS = 5 * 60_000;
export function correctLast(text, now = Date.now()) {
  const last = load().at(-1);
  const fix = clip(String(text || "").replace(/\s+/g, " ").trim(), 300);
  if (!last || !fix || now - last.ts > CORRECTION_WITHIN_MS) return null;
  last.fix = fix;
  append({ fixFor: last.ts, fix });
  return last;
}

export const count = () => load().length;
export function clearRecall() {
  const n = load().length;
  docs = [];
  writeAll();
  return n;
}

// ---- finding ----

// BM25 over your words, your correction and the start of Pip's answer. An exchange counts only when it shares two of
// the message's words, or one that's rare (so "open it" or "thanks" bring back nothing).
// lanes: null = everything (you looking with /recall); a list = only exchanges those areas may see.
// skip(e) → true for the ones already in the recent conversation. → [{ ...entry, score }], best first
export function search(query, { lanes = null, skip = null, limit = 3 } = {}) {
  const all = load();
  const q = [...new Set(terms(query))];
  if (!q.length || !all.length) return [];
  const visible = (e) => lanes === null || !e.lanes?.length || e.lanes.some((l) => lanes.includes(l));
  const pool = all.filter(visible);
  if (!pool.length) return [];
  const toks = pool.map((e) => terms(`${e.you} ${e.you} ${e.fix || ""} ${e.a}`)); // your words count double
  const df = new Map();
  for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) || 0) + 1);
  const N = pool.length;
  const avg = toks.reduce((s, t) => s + t.length, 0) / N || 1;
  const rare = Math.max(2, Math.ceil(N * 0.05));
  const K = 1.2;
  const B = 0.75;
  const scored = [];
  pool.forEach((e, i) => {
    if (skip?.(e)) return;
    const tf = new Map();
    for (const w of toks[i]) tf.set(w, (tf.get(w) || 0) + 1);
    let score = 0;
    let hits = 0;
    let rareHit = false;
    for (const w of q) {
      const f = tf.get(w);
      if (!f) continue;
      hits++;
      const n = df.get(w) || 1;
      if (n <= rare && w.length >= 4) rareHit = true;
      score += Math.log(1 + (N - n + 0.5) / (n + 0.5)) * ((f * (K + 1)) / (f + K * (1 - B + (B * toks[i].length) / avg)));
    }
    if (hits >= 2 || (hits === 1 && rareHit)) scored.push({ ...e, score: score * (e.fix ? 1.3 : 1) });
  });
  scored.sort((a, b) => b.score - a.score || b.ts - a.ts);
  // The same thing asked several times comes back once (the newest).
  const out = [];
  for (const s of scored) {
    const key = terms(s.you).sort().join(" ");
    const twin = out.findIndex((o) => terms(o.you).sort().join(" ") === key);
    if (twin === -1) out.push(s);
    else if (s.ts > out[twin].ts) out[twin] = { ...s, score: out[twin].score };
    if (out.length >= limit * 2) break;
  }
  return out.slice(0, limit);
}

const COULDNT = /\b(?:can[’']?t|cannot|couldn[’']?t|could not|unable to|not able to)\b|⚠️/i;
const lineOf = (e, answerChars) => `[${e.at}] User: ${clip(e.you, 240)}\nPip: ${clip(e.a, answerChars)}${e.fix ? `\n(the user then corrected this: “${e.fix}”)` : ""}`;

// For the prompt. shown: the exchanges already in the recent conversation (not repeated). → "" when nothing matches.
export function recallContext(query, lanes = [], shown = []) {
  const recent = new Map();
  for (const h of shown) recent.set(String(h.you).replace(/\s+/g, " ").trim().slice(0, 399), h.ts || 0);
  const skip = (e) => {
    const ts = recent.get(e.you.replace(/…$/, "").slice(0, 399));
    return ts !== undefined && Math.abs(ts - e.ts) < 10 * 60_000;
  };
  const found = search(query, { lanes, skip, limit: 3 });
  // An old "I can't…" isn't repeated to Claude as if it were still true (Pip learns new things; the answer was about
  // that day): only that it didn't work then.
  const then = (e) => (COULDNT.test(e.a) ? { ...e, a: "(it didn't work at the time; that may have changed since)" } : e);
  return found.map((e) => lineOf(then(e), 200)).join("\n");
}

// "/recall os assignment": what Pip finds, for you (every area; the result is kept out of Claude's later copy of the
// conversation, so one area's exchanges don't reach another through it). Null for anything else.
export function recallCommand(text) {
  const t = String(text || "").trim();
  if (/^\/recall$/i.test(t)) return `🗂️ I keep ${count()} earlier exchange${count() === 1 ? "" : "s"} to look things up in. */recall words* shows what I find; */clear recall* empties it.`;
  const m = t.match(/^\/recall\s+(.{2,200})$/i);
  if (!m) return null;
  const found = search(m[1], { lanes: null, limit: 5 });
  if (!found.length) return `🗂️ Nothing in our earlier conversations about “${m[1].trim()}”.`;
  return `🗂️ *From our earlier conversations*\n${privateBlock(`${found.length} earlier exchange${found.length === 1 ? "" : "s"}`, found.map((e) => lineOf(e, 300)).join("\n\n"))}`;
}
