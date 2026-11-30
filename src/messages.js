// Private, local index of your WhatsApp messages and file names, for search. Stays in data/messages.jsonl.
// Search uses an inverted index (word → messages), so lookups touch only matching messages, not all of them.
import fs from "fs";
import path from "path";
import { DATA_DIR } from "./store.js";

const FILE = path.join(DATA_DIR, "messages.jsonl");
const docs = []; // internal number → entry
const byId = new Map(); // message id → internal number
const postings = new Map(); // word → array of internal numbers (ascending)
let vocab = null; // sorted words, built lazily for prefix search
const chats = new Map(); // chatId → { id, name, isGroup, t }
const hidden = new Set(); // chats left out of results (your own self-chat)

export function hideChats(ids) {
  for (const id of ids) hidden.add(id);
}

// ---- text normalisation ----

const strip = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
export function tokenize(s) {
  return strip(s).match(/[\p{L}\p{N}]+/gu) || [];
}

function indexDoc(n, entry) {
  const words = new Set(tokenize(`${entry.body} ${entry.filename || ""} ${entry.chatName} ${entry.from}`));
  for (const w of words) {
    let list = postings.get(w);
    if (!list) {
      postings.set(w, (list = []));
      vocab = null;
    }
    list.push(n);
  }
}

function addEntry(entry, persist) {
  if (byId.has(entry.id)) return false;
  const n = docs.length;
  docs.push(entry);
  byId.set(entry.id, n);
  indexDoc(n, entry);
  if (!chats.has(entry.chatId)) chats.set(entry.chatId, { id: entry.chatId, name: entry.chatName, isGroup: entry.isGroup, t: 0 });
  if (persist) {
    writeBuf.push(JSON.stringify(entry));
    if (writeBuf.length >= 2000) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, 1000);
  }
  return true;
}

// Writes are batched: one disk write per ~2000 messages (or per second) instead of one per message.
let writeBuf = [];
let flushTimer = null;
export function flush() {
  clearTimeout(flushTimer);
  flushTimer = null;
  if (!writeBuf.length) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.appendFileSync(FILE, writeBuf.join("\n") + "\n");
  writeBuf = [];
}
process.on("exit", flush);

export function load() {
  try {
    for (const line of fs.readFileSync(FILE, "utf8").split("\n")) {
      if (!line) continue;
      try {
        addEntry(JSON.parse(line), false);
      } catch {}
    }
  } catch {}
  return docs.length;
}

// chat: { id, name, isGroup, t }
export function rememberChat(chat) {
  if (chat?.id) chats.set(chat.id, { id: chat.id, name: chat.name || chat.id.split("@")[0], isGroup: Boolean(chat.isGroup), t: chat.t || 0 });
}

export function chatInfo(id) {
  return chats.get(id) || { id, name: id.split("@")[0], isGroup: id.endsWith("@g.us"), t: 0 };
}

export function knownChats() {
  return [...chats.values()];
}

// raw: { id, body, t, fromMe, type, filename, mimetype, notifyName, author, hasMedia }, chat: { id, name, isGroup }
export function add(raw, chat) {
  if (!raw.id || byId.has(raw.id)) return false;
  const entry = {
    id: raw.id,
    chatId: chat.id,
    chatName: chat.name,
    isGroup: Boolean(chat.isGroup),
    from: raw.fromMe ? "You" : raw.notifyName || (chat.isGroup ? String(raw.author || "").split("@")[0] : chat.name),
    fromMe: Boolean(raw.fromMe),
    ts: raw.t,
    type: raw.type,
    body: String(raw.body || ""),
    hasMedia: Boolean(raw.hasMedia),
    filename: raw.filename || null,
    mimetype: raw.mimetype || null,
  };
  if ((!entry.body && !entry.hasMedia) || entry.body.startsWith("🤖")) return false;
  return addEntry(entry, true);
}

export function count() {
  return docs.length;
}

export function get(id) {
  const n = byId.get(id);
  return n === undefined ? null : docs[n];
}

// ---- search ----

function sortedVocab() {
  if (!vocab) vocab = [...postings.keys()].sort();
  return vocab;
}

// All messages containing a word, or (for words of 3+ letters) any word starting with it. Binary search on the vocabulary.
function matches(word, prefix) {
  const exact = postings.get(word) || [];
  if (!prefix || word.length < 3) return new Set(exact);
  const v = sortedVocab();
  let lo = 0;
  let hi = v.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (v[mid] < word) lo = mid + 1;
    else hi = mid;
  }
  const out = new Set(exact);
  for (let i = lo; i < v.length && v[i].startsWith(word) && i - lo < 200; i++) for (const n of postings.get(v[i])) out.add(n);
  return out;
}

// Every word must match (prefixes allowed). If nothing matches all words, fall back to the best partial matches.
// Ranked by: words matched, words found in the chat/sender name, then newest first.
export function search(query, { limit = 20, filesOnly = false } = {}) {
  const words = [...new Set(tokenize(query))];
  if (!words.length) return [];
  const sets = words.map((w) => matches(w, true));
  const order = sets.map((s, i) => i).sort((a, b) => sets[a].size - sets[b].size);

  let hits = [...sets[order[0]]].filter((n) => order.every((i) => sets[i].has(n)));
  let partial = false;
  if (!hits.length && words.length > 1) {
    partial = true;
    const score = new Map();
    for (const s of sets) for (const n of s) score.set(n, (score.get(n) || 0) + 1);
    hits = [...score.keys()].filter((n) => score.get(n) >= Math.max(1, Math.ceil(words.length / 2)));
  }
  if (filesOnly) hits = hits.filter((n) => docs[n].hasMedia);
  if (hidden.size) hits = hits.filter((n) => !hidden.has(docs[n].chatId));

  const rank = (n) => {
    const d = docs[n];
    const nameWords = new Set(tokenize(`${d.chatName} ${d.from}`));
    let s = 0;
    for (let i = 0; i < words.length; i++) if (sets[i].has(n)) s += 10;
    for (const w of words) if (nameWords.has(w)) s += 3;
    return s;
  };
  const ranked = hits.map((n) => ({ n, s: partial || words.length > 1 ? rank(n) : 0, t: docs[n].ts || 0 }));
  ranked.sort((a, b) => b.s - a.s || b.t - a.t);
  return ranked.slice(0, limit).map((r) => docs[r.n]);
}

// Files by name: file-name words first, then captions.
// Common abbreviations, so "machine learning handout" finds "ML_Handout.pdf" and "ml notes" finds "Machine Learning.pdf".
const ABBREV = {
  ml: "machine learning", ai: "artificial intelligence", aiml: "artificial intelligence machine learning", dl: "deep learning",
  nlp: "natural language processing", cv: "computer vision", ds: "data structures", dsa: "data structures algorithms",
  daa: "design analysis algorithms", dbms: "database management system", os: "operating system", cn: "computer networks",
  oops: "object oriented programming", oop: "object oriented programming", se: "software engineering", toc: "theory computation",
  coa: "computer organization architecture", maths: "mathematics", math: "mathematics", ppt: "presentation", hw: "homework",
  asgn: "assignment", assgn: "assignment", qp: "question paper", pyq: "previous year questions", cv_: "resume",
};
const FILLER = new Set(["the", "a", "an", "my", "file", "files", "document", "documents", "doc", "of", "for", "from", "on", "in", "that", "this", "send", "me", "find", "get", "download"]);

// A "concept" matches if ANY of its alternatives matches, and an alternative matches if ALL its words appear.
function concepts(query) {
  const words = tokenize(query).filter((w) => !FILLER.has(w));
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const phraseAbbr = Object.entries(ABBREV).find(([, full]) => {
      const f = full.split(" ");
      return words.slice(i, i + f.length).join(" ") === full;
    });
    if (phraseAbbr) {
      const f = phraseAbbr[1].split(" ");
      out.push([f, [phraseAbbr[0].replace(/_$/, "")]]);
      i += f.length - 1;
    } else if (ABBREV[w]) out.push([[w], ABBREV[w].split(" ")]);
    else out.push([[w]]);
  }
  return out;
}

// Files by name, smartly: ranks by how many parts of your description match the file name (best), the caption, or the
// chat it was sent in; understands abbreviations; partial matches still show up, best first, newest first.
export function findFiles(name, limit = 10) {
  const cs = concepts(name);
  if (!cs.length) return [];
  const wantsDoc = /\b(pdf|docx?|pptx?|xlsx?|document|handout|notes|assignment|syllabus|resume|cv)\b/i.test(name) && !/\b(photo|pic|pics|picture|image|img|screenshot|ss)\b/i.test(name);
  const has = (tokens, alt) => alt.every((w) => tokens.some((t) => t.startsWith(w)));
  const scored = [];
  for (const d of docs) {
    if (!d.hasMedia || hidden.has(d.chatId)) continue;
    const fileT = tokenize(d.filename || "");
    const capT = tokenize(d.body || "");
    const chatT = tokenize(`${d.chatName} ${d.from}`);
    let score = 0;
    let strong = 0;
    for (const alts of cs) {
      if (alts.some((a) => has(fileT, a))) (score += 2), strong++;
      else if (alts.some((a) => has(capT, a))) (score += 1.5), strong++;
      else if (alts.some((a) => has(chatT, a))) score += 0.5;
    }
    if (!strong) continue; // at least one part must match the file name or caption
    // "ml handout" / "the pdf" means a document: a photo whose caption says "ML handout" must not beat the real
    // handout pdf (real miss, 2026-11-10).
    if (wantsDoc && d.type === "document") score += 1.5;
    scored.push({ d, score });
  }
  scored.sort((a, b) => b.score - a.score || (b.d.ts || 0) - (a.d.ts || 0));
  return scored.slice(0, limit).map((s) => s.d);
}

// "What's new on WhatsApp?": chats with messages from other people since `sinceSec` (unix seconds), newest first.
// Read from the local index only (nothing is marked as read). → [{ chat, count, last }]
// Who you talk to (src/graph.js): per chat, how many messages you and they wrote since sinceSec, the last one, and in
// groups who else writes (their display names and counts). Counts and names only, never message text. Cached until the
// index grows.
let statsCache = { n: -1, since: 0, out: [] };
export function peopleStats(sinceSec = Math.floor(Date.now() / 1000) - 90 * 86_400) {
  if (statsCache.n === docs.length && Math.abs(statsCache.since - sinceSec) < 3600) return statsCache.out;
  const per = new Map();
  for (const d of docs) {
    if (hidden.has(d.chatId) || !(d.ts >= sinceSec)) continue;
    let e = per.get(d.chatId);
    if (!e) per.set(d.chatId, (e = { chat: chatInfo(d.chatId), mine: 0, theirs: 0, last: 0, authors: new Map() }));
    if (d.fromMe) e.mine++;
    else {
      e.theirs++;
      if (d.isGroup && d.from) e.authors.set(d.from, (e.authors.get(d.from) || 0) + 1);
    }
    if (d.ts > e.last) e.last = d.ts;
  }
  statsCache = { n: docs.length, since: sinceSec, out: [...per.values()] };
  return statsCache.out;
}

// "who texts me the most?" (real miss, 2026-11-16: Pip said it doesn't keep a count, but the index has every message
// it has seen). Counts and names only, from Pip's own copy of your chats, never message text. days: 1, 7, 30 or null
// (everything Pip has); mine: rank by what YOU sent ("who do I text most"); skip: your own ids (your self-chat).
export function whoTalksMost({ days = 30, mine = false, skip = new Set(), now = Date.now() } = {}) {
  const since = days ? Math.floor(now / 1000) - days * 86_400 : 0;
  const rows = peopleStats(since).filter((e) => !skip.has(e.chat.id) && !/status@broadcast|@newsletter|@broadcast/.test(e.chat.id));
  const score = (e) => (mine ? e.mine : e.theirs);
  const label = (e) => (/^\d{6,}$/.test(e.chat.name) ? (e.chat.isGroup ? "a group with no name saved" : `+${e.chat.name}`) : e.chat.name);
  const people = rows.filter((e) => !e.chat.isGroup && score(e)).sort((a, b) => score(b) - score(a)).slice(0, 5);
  const groups = rows.filter((e) => e.chat.isGroup && score(e)).sort((a, b) => score(b) - score(a)).slice(0, 3);
  let first = Infinity;
  for (const d of docs) if (d.ts < first) first = d.ts;
  const span = days === 1 ? "today" : days ? `the last ${days} days` : Number.isFinite(first) ? `since ${new Date(first * 1000).toDateString().slice(4, 10)}` : "so far";
  if (!people.length && !groups.length) return `💬 I haven't seen any WhatsApp messages ${days ? `in ${span}` : "yet"}.`;
  const n = (x, one) => `${x} ${one}${x === 1 ? "" : "s"}`;
  const lines = [`💬 *${mine ? "Who you text most" : "Who texts you most"}* (${span})`];
  people.forEach((e, i) => lines.push(`${i + 1}. *${label(e)}*: ${n(e.theirs, "message")} from them · ${e.mine} from you`));
  if (groups.length) {
    lines.push("", "*Busiest groups*");
    groups.forEach((e, i) => {
      const top = [...e.authors.entries()].sort((a, b) => b[1] - a[1])[0];
      lines.push(`${i + 1}. *${label(e)}*: ${n(e.theirs, "message")}${top ? ` (most from ${top[0]})` : ""} · ${e.mine} from you`);
    });
  }
  lines.push("", "Counted from the messages Pip has seen. Say *this week*, *today* or *ever* for another time.");
  return lines.join("\n");
}

export function recentActivity(sinceSec, limit = 8) {
  const per = new Map();
  for (let i = docs.length - 1; i >= 0; i--) {
    const d = docs[i];
    if (d.fromMe || hidden.has(d.chatId) || !(d.ts >= sinceSec)) continue;
    const e = per.get(d.chatId);
    if (!e) per.set(d.chatId, { chat: chatInfo(d.chatId), count: 1, last: d });
    else {
      e.count++;
      if (d.ts > e.last.ts) e.last = d;
    }
  }
  return [...per.values()].sort((a, b) => b.last.ts - a.last.ts).slice(0, limit);
}

// Contact/chat lookup for drafts: exact name → whole-word match → prefix → contains. People before groups, recent first.
export function findChats(name) {
  const q = tokenize(name).join(" ");
  if (!q) return [];
  const qWords = q.split(" ");
  const all = knownChats().filter((c) => !hidden.has(c.id));
  const norm = (c) => tokenize(c.name).join(" ");
  const tiers = [
    all.filter((c) => norm(c) === q),
    all.filter((c) => qWords.every((w) => tokenize(c.name).includes(w))),
    all.filter((c) => qWords.every((w) => tokenize(c.name).some((t) => t.startsWith(w)))),
    all.filter((c) => norm(c).includes(q)),
    // Typos and spelling variants: "mausaji" finds "Aditya Mausaju", "shanvy" finds "Shanvi".
    all.filter((c) => qWords.every((w) => tokenize(c.name).some((t) => close(w, t)))),
  ];
  const found = tiers.find((t) => t.length) || [];
  return found.sort((a, b) => Number(a.isGroup) - Number(b.isGroup) || (b.t || 0) - (a.t || 0));
}

// Is word a close to word b? One typo allowed for 4+ letters, two for 8+ (short names must match exactly).
export const similar = (a, b) => close(a, b);
function close(a, b) {
  if (a === b) return true;
  const max = a.length >= 8 ? 2 : a.length >= 4 ? 1 : 0;
  if (!max || Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] <= max;
}

// No chat matches the whole name: chats matching ANY word of it, for a "did you mean…?" ("Aditya Rai" → chats with
// "Aditya" or "Rai" in the name). Most recent first.
export function suggestChats(name, limit = 5) {
  const words = tokenize(name).filter((w) => w.length >= 3);
  if (!words.length) return [];
  return knownChats()
    .filter((c) => !hidden.has(c.id) && !c.isSelf && words.some((w) => tokenize(c.name).some((t) => t.startsWith(w) || close(w, t))))
    .sort((a, b) => (b.t || 0) - (a.t || 0))
    .slice(0, limit);
}

export function describe(m) {
  const d = new Date(m.ts * 1000);
  const p = (n) => String(n).padStart(2, "0");
  const when = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  const what = m.hasMedia ? `📎 ${m.filename || m.type}${m.body ? ` — ${m.body}` : ""}` : m.body;
  const text = what.length > 160 ? what.slice(0, 157) + "..." : what;
  return `[${when}] ${m.chatName}${m.isGroup ? ` · ${m.from}` : m.fromMe ? " · You" : ""}: ${text}`;
}

// Did anyone else write in this chat since then? (Only whether, never what: used for "no reply yet" in the morning
// message, src/followups.js.)
export function repliedSince(chatId, sinceSec) {
  for (let i = docs.length - 1; i >= 0; i--) {
    const d = docs[i];
    if (d.chatId === chatId && !d.fromMe && d.ts >= sinceSec) return true;
  }
  return false;
}
