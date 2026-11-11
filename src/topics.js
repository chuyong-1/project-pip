// Topics: several conversations in your one "Message yourself" chat (owner's choice, 2026-11-11: "Topic tags in one
// chat"; WhatsApp has only one self-chat). Start a message with a tag and Pip keeps a separate conversation for it:
//   "#study make flashcards for OS unit 3"  → in #study
//   "#study"                                → switch to #study
//   "#main"                                 → back to the main conversation
//   /topics                                 → list them
// Only the conversation is split: your tasks, drafts, memory and what Pip has learned are shared by all topics.
// It's still your own self-chat, so the rules don't change (CLAUDE.md rule 2). "#5 your answer" (a job's question)
// isn't a topic: a tag starts with a letter.
import * as store from "./store.js";

export const MAIN = "main";
const MAIN_NAMES = new Set(["main", "general", "home", "default"]);
const TAG = /^#(\p{L}[\p{L}\p{N}_-]{1,19})(?:\s+([\s\S]*))?$/u;
const MAX_TOPICS = 12;

// "#Study what's due?" → { topic: "study", rest: "what's due?" }; no tag → { topic: null, rest: text }.
export function splitTopic(text) {
  const m = String(text || "").trim().match(TAG);
  if (!m) return { topic: null, rest: String(text || "") };
  const name = m[1].toLowerCase();
  return { topic: MAIN_NAMES.has(name) ? MAIN : name, rest: (m[2] || "").trim() };
}

// A solo group's own topic, from its name: "Pip · Study" → "study", "Work stuff 📁" → "work-stuff". Null when the
// name has nothing usable (then the group just shares the conversation you're in).
export function groupTopic(name) {
  const words = String(name || "").normalize("NFKD").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const rest = words[0] === "pip" && words.length > 1 ? words.slice(1) : words;
  const slug = rest.join("-").slice(0, 20).replace(/-+$/, "");
  if (!/^\p{L}[\p{L}\p{N}_-]{1,19}$/u.test(slug)) return null;
  return MAIN_NAMES.has(slug) ? MAIN : slug;
}

// Runs fn inside a topic's conversation, then goes back to the one you were in. (Solo groups: each group keeps its
// own conversation without changing which topic your self-chat is on.)
export async function inTopic(name, fn) {
  const before = currentTopic();
  if (!name || name === before || !switchTopic(name).ok) return fn();
  try {
    return await fn();
  } finally {
    switchTopic(before);
  }
}

export const currentTopic =(state = store.loadState()) => state.topic || MAIN;
export const topicLabel = (t = currentTopic()) => (t === MAIN ? "" : `#${t}`);

// Switches the conversation: the current one is put aside, the topic's own comes back. → { ok, topic, count, isNew }
export function switchTopic(name) {
  const state = store.loadState();
  const cur = currentTopic(state);
  const topics = state.topics || {};
  if (name === cur) return { ok: true, topic: name, count: state.history.length, isNew: false, same: true };
  const isNew = name !== MAIN && !topics[name];
  if (isNew && Object.keys(topics).filter((t) => t !== MAIN).length + (cur === MAIN ? 0 : 1) >= MAX_TOPICS) {
    return { ok: false, topic: name, reason: `You have ${MAX_TOPICS} topics already. Finish one with */topics* first.` };
  }
  topics[cur] = { history: state.history || [], at: Date.now() };
  const next = topics[name];
  delete topics[name];
  state.history = next?.history || [];
  state.topics = topics;
  state.lastLanes = [];
  if (name === MAIN) delete state.topic;
  else state.topic = name;
  store.saveState(state);
  return { ok: true, topic: name, count: state.history.length, isNew };
}

// What Pip says when you switch.
export function switchedText(r) {
  if (!r.ok) return `🏷️ ${r.reason}`;
  if (r.same) return `🏷️ You're already in ${r.topic === MAIN ? "the main conversation" : `#${r.topic}`}.`;
  if (r.topic === MAIN) return `🏷️ Back to the main conversation${r.count ? ` (${r.count} earlier message${r.count === 1 ? "" : "s"})` : ""}.`;
  return r.isNew
    ? `🏷️ New topic *#${r.topic}*. What you say now stays in this conversation. *#main* to go back, */topics* to see them all.`
    : `🏷️ Back in *#${r.topic}* (${r.count} earlier message${r.count === 1 ? "" : "s"}). *#main* to go back.`;
}

export function topicsText() {
  const state = store.loadState();
  const cur = currentTopic(state);
  const rows = [[cur, state.history.length, true], ...Object.entries(state.topics || {}).map(([t, v]) => [t, (v.history || []).length, false])];
  rows.sort((a, b) => (a[0] === MAIN ? -1 : b[0] === MAIN ? 1 : a[0].localeCompare(b[0])));
  const line = ([t, n, here]) => `${here ? "▶" : "•"} ${t === MAIN ? "main" : `#${t}`} · ${n} message${n === 1 ? "" : "s"}${here ? " (you're here)" : ""}`;
  return `🏷️ *Your topics*\n${rows.map(line).join("\n")}\nStart a message with *#name* to use or make one; *#main* goes back. */topics drop name* removes one.`;
}

// "/topics drop study": forgets that topic's conversation (not the current one). → reply text
export function dropTopic(name) {
  const state = store.loadState();
  const t = String(name || "").replace(/^#/, "").toLowerCase();
  if (!t || t === MAIN) return "🏷️ The main conversation can't be removed (*/new* starts it fresh).";
  if (t === currentTopic(state)) return `🏷️ You're in #${t} now. Switch away first (*#main*), then drop it.`;
  if (!state.topics?.[t]) return `🏷️ No topic called #${t}. */topics* lists them.`;
  delete state.topics[t];
  store.saveState(state);
  return `🏷️ Removed #${t} and its conversation.`;
}

// A topic message or /topics, typed by you. Null for anything else. (A tag with a message after it is handled in
// commands.js route: it switches, then the rest of the message is answered in that topic.)
export function topicsCommand(text) {
  const t = text.trim();
  const lower = t.toLowerCase();
  let m;
  if (lower === "/topics") return topicsText();
  if ((m = t.match(/^\/topics\s+(?:drop|remove|delete)\s+(\S+)$/i))) return dropTopic(m[1]);
  return null;
}
