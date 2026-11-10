// "No reply yet" (plan step 10, 2026-11-11): messages you sent through Pip in the last few days that the other person
// hasn't answered, listed in the morning message so nothing you're waiting on slips. Code only: it checks WHETHER they
// wrote back since (from the local chat index), never what anyone wrote, and nothing is sent to anyone; "follow up
// with Sam" is a normal request that gets you a draft to approve. One-to-one chats only. */quiet* turns it off.
import * as store from "./store.js";
import * as index from "./messages.js";

const MIN_AGE_MS = 20 * 3600_000; // give them most of a day first
const MAX_AGE_MS = 4 * 24 * 3600_000; // after a few days it's no longer news
const MAX_SHOWN = 3;

export function waitingOnThem(now = Date.now(), { drafts = store.loadDrafts().drafts, replied = index.repliedSince } = {}) {
  const latest = new Map(); // chat → your newest sent message there
  for (const d of drafts) {
    if (d.status !== "sent" || !d.finished || !d.chatId || d.chatId.endsWith("@g.us")) continue;
    const at = store.parseLocal(d.finished)?.getTime();
    if (!at) continue;
    const prev = latest.get(d.chatId);
    if (!prev || at > prev.at) latest.set(d.chatId, { id: d.id, name: d.toName, chatId: d.chatId, at });
  }
  return [...latest.values()]
    .filter((x) => now - x.at >= MIN_AGE_MS && now - x.at <= MAX_AGE_MS && !replied(x.chatId, Math.floor(x.at / 1000)))
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_SHOWN);
}

export const isQuiet = () => Boolean(store.loadState().quiet);
export function setQuiet(on) {
  const state = store.loadState();
  state.quiet = Boolean(on);
  store.saveState(state);
}

// /quiet: no "no reply yet" lines and no 9 pm list (reminders and the morning message still come). /quiet off undoes
// it. Null for anything else.
export function quietCommand(text) {
  const lower = text.trim().toLowerCase();
  if (lower === "/quiet" || lower === "/quiet on") {
    setQuiet(true);
    return "🤫 Quiet: no “no reply yet” lines and no 9 pm list. Reminders and the morning message still come. */quiet off* to undo.";
  }
  if (lower === "/quiet off" || lower === "/unquiet") {
    setQuiet(false);
    return "🔔 Back on: “no reply yet” lines in the morning and the 9 pm list of tomorrow.";
  }
  return null;
}
