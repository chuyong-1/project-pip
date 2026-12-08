// What Pip can do with your WhatsApp for you (the actions Claude's plan, the fast path and your commands use):
// find chats, read a chat live, search, what's new, find and save files, write drafts, and send a draft you approved.
// None of these send anything to anyone except sendDraftNow, which only runs after your own yes.
import * as store from "./store.js";
import * as index from "./messages.js";
import * as gmail from "./gmail.js";
import * as cal from "./calendar.js";
import { setting } from "./settings.js";
import { sendApprovedDraft } from "./whatsapp-guard.js";
import { ctx, myIds, core, status, changed, log } from "./ctx.js";
import { refreshChat, digDeeper, recentChats, syncActiveChats } from "./wa.js";
import { saveFile, fetchFile } from "./files.js";
import { privateBlock } from "./private.js";
import { watchDelivery } from "./delivery.js";
import { getPick, usedNote } from "./picks.js";

// Chats whose name appears in the text ("Ling", "Sam Kapoor", "AIML group"…).
export function chatsNamedIn(text) {
  const words = String(text).toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  const seen = new Map();
  for (const w of words) for (const c of index.findChats(w).slice(0, 2)) if (!c.isGroup || words.length > 1) seen.set(c.id, c);
  return [...seen.values()];
}

// ---- replying to someone (owner's choice, 2026-11-09: "Share only when replying") ----
// When YOU ask Pip to reply to someone ("give her a smirk reply", "reply to Ling", "what should I say to Sam?"),
// that one chat's latest messages (up to 8) are given to Claude as data so the draft fits. Nothing else is shared,
// it never happens for forwarded content, and the reply is still only a draft that needs your yes.
const REPLY_INTENT = /\b(?:repl(?:y|ies|ying)|respond|answer (?:her|him|them)|write back|text (?:her|him|them) back|get back to|come ?back|clap ?back|roast|what (?:should|do|can) i (?:say|text|reply|tell|send))\b/i;
// "did Ling reply?", "any reply from Sam?" are questions about the chat (read_chat), not a request to reply.
const ASKING_ABOUT = /\b(?:did|has|have|any|no|got|get) (?:\S+ ){0,3}(?:repl|respon)/i;
const NOT_NAMES = new Set(["her", "him", "them", "she", "his", "they", "reply", "replies", "respond", "answer", "back",
  "give", "send", "text", "write", "message", "smirk", "funny", "witty", "cute", "nice", "short", "sweet", "savage",
  "the", "and", "for", "with", "say", "what", "should", "can", "tell", "this", "that", "chat", "comeback", "roast"]);
export const wantsReply = (text) => !/^\s*[/?]/.test(text) && REPLY_INTENT.test(text) && !ASKING_ABOUT.test(text);

// The chat you last looked at or drafted for — so "her"/"him" means that person.
function rememberLastChat(chat) {
  if (!chat?.id) return;
  const st = store.loadState();
  st.lastChat = { id: chat.id, name: chat.name, at: Date.now() };
  store.saveState(st);
}

function replyTarget(text) {
  const words = new Set(String(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !NOT_NAMES.has(w)));
  const named = chatsNamedIn([...words].join(" ")).filter((c) => !myIds.has(c.id) && index.tokenize(c.name).some((t) => words.has(t)));
  if (named.length) return named[0];
  const last = store.loadState().lastChat;
  return last && Date.now() - last.at < 12 * 3600 * 1000 ? index.chatInfo(last.id) : null;
}

export async function replyContext(text) {
  if (!wantsReply(text) || status.whatsapp !== "ready") return null;
  const chat = replyTarget(text);
  if (!chat) return null;
  const raws = (await refreshChat(chat, 30)).filter((r) => r.body || r.hasMedia).slice(-8);
  if (!raws.length) return null;
  const who = (r) => (r.fromMe ? "Me" : chat.isGroup ? r.notifyName || "Someone" : chat.name);
  const lines = raws.map((r) => {
    const body = r.hasMedia ? `[${r.type || "file"}]${r.body ? ` ${r.body}` : ""}` : r.body;
    return `${who(r)}: ${body.length > 300 ? body.slice(0, 297) + "…" : body}`;
  });
  rememberLastChat(chat);
  log(`Shared the last ${raws.length} messages from ${chat.name} with Claude (you asked to reply).`);
  return { name: chat.name, isGroup: chat.isGroup, count: raws.length, text: lines.join("\n") };
}

// No chat has that name: offer the closest ones ("Aditya Rai" → "Aditya Mausaju"?) and remember the question, so a
// reply like "the first one" or "Aditya Mausaju" finishes what you asked.
// then: what to do once you pick ({ do: "draft", text } or { do: "read", count }). Your answer ("2", "Sam Lee") is
// matched by code and kept as a pick (src/picks.js), so next time Pip doesn't ask again.
function notFound(name, question, then) {
  const near = index.suggestChats(name);
  if (!near.length) return `⚠️ I couldn't find a chat called “${name}”. Try their name as it's saved in WhatsApp.`;
  const names = near.map((c) => c.name);
  const prompt = `🤔 No chat called “${name}”. Did you mean:\n${names.map((n, i) => `${i + 1}) ${n}`).join("\n")}`;
  store.askPending({ question: `${question} No chat is called that exactly. Options: ${names.map((n, i) => `${i + 1}) ${n}`).join(", ")}`, prompt, pick: { kind: "chat", query: name, options: near.map((c) => ({ id: c.id, name: c.name })), then } });
  return prompt;
}

// Several chats match: ask which, and remember the question so "2" or "Sam Lee" finishes what you asked.
function askWhichChat(name, matches, question, then) {
  const top = matches.slice(0, 6);
  const prompt = `🤔 Which “${name}” do you mean?\n${top.map((c, i) => `${i + 1}) ${c.name}`).join("\n")}`;
  store.askPending({ question: `${question} Options: ${top.map((c, i) => `${i + 1}) ${c.name}`).join(", ")}`, prompt, pick: { kind: "chat", query: name, options: top.map((c) => ({ id: c.id, name: c.name })), then } });
  return prompt;
}

// The chat you picked last time for this name, if it is still one of the matches (or still exists).
function pickedChat(name, matches) {
  const p = getPick("chat", name);
  if (!p) return null;
  if (matches) return matches.find((c) => c.id === p.id) || null;
  return index.knownChats().find((c) => c.id === p.id) || null;
}

// Not a chat name: "all", "whatsapp", "everyone"… (real miss, 2026-11-10: "All Over whatsapp" opened "All india
// boxing group"). These mean the what's-new overview.
export const EVERYONE = /^(?:(?:all|every)\s*(?:over\s+)?(?:my\s+)?(?:whats\s?app|wa|chats?|messages?|msgs?|groups?)?|everyone|everybody|everything|anyone|anybody|whats\s?app|wa|chats?|(?:my\s+)?(?:whats\s?app\s+)?(?:chats?|messages?|inbox)|new|anything(?: new)?|unread)$/i;

// ---- actions the AI plan can trigger (none of them send to other people) ----

export const actions = {
  // Download a WhatsApp file (or the one you just sent) and save it in a folder on the laptop.
  saveFile(query, folder, filename) {
    return saveFile(query, folder, filename);
  },

  // Questions about your Gmail (read-only).
  async mail(question) {
    try {
      return privateBlock(`an email answer about "${String(question).slice(0, 80)}"`, `📧 ${await gmail.askMail(question)}`);
    } catch (e) {
      return gmail.state.needsAuth ? gmail.SIGN_IN_HELP : `⚠️ Couldn't check Gmail: ${e.message}`;
    }
  },

  // Questions about your Google Calendar (read-only; src/calendar.js). Shown to you, kept out of Claude's copy.
  async calendar(question) {
    if (!setting("PIP_CALENDAR")) return "📅 The calendar is off (PIP_CALENDAR=0).";
    try {
      return privateBlock(`a calendar answer about "${String(question).slice(0, 80)}"`, `📅 ${await cal.askCalendar(question)}`);
    } catch (e) {
      return cal.errorText(e);
    }
  },

  // "add the OS quiz on Friday 10am to my calendar": checked by code, then shown as the exact event with a yes/no.
  // Nothing is added until your typed yes (src/answers.js, confirm_calendar).
  calendarAdd(raw) {
    if (!setting("PIP_CALENDAR")) return "📅 The calendar is off (PIP_CALENDAR=0).";
    const ev = cal.normalizeEvent(raw);
    if (ev.error) return `🤔 ${ev.error}`;
    const prompt = cal.addQuestion(ev);
    const asked = store.askPending({ type: "confirm_calendar", question: `Add "${ev.title}" (${cal.whenText(ev)}) to the calendar? (waiting for yes/no)`, prompt, event: ev });
    return asked ? prompt : `📅 “${ev.title}” (${cal.whenText(ev)}) is next in line: I'll ask about it after the question before it.`;
  },

  // Search your chats. Chats named in the query are re-read LIVE first; if little is found, Pip digs further back.
  async search(query) {
    const named = chatsNamedIn(query);
    for (const c of named.slice(0, 3)) await refreshChat(c, 60).catch((e) => log(`Couldn't re-read "${c.name}" before searching:`, e?.message || e));
    let hits = index.search(query, { limit: 8 });
    let deeper = false;
    if (hits.length < 3 && status.whatsapp === "ready") {
      await digDeeper(named.length ? named.slice(0, 3) : await recentChats(25), named.length ? 600 : 300);
      hits = index.search(query, { limit: 8 });
      deeper = true;
    }
    const note = deeper ? " (also searched further back in WhatsApp)" : "";
    if (!hits.length) return `🔎 Nothing found for “${query}”${note}.`;
    return privateBlock(
      `${hits.length} message(s) found for "${query}"`,
      `🔎 *${hits.length === 8 ? "Latest 8" : hits.length} result(s) for “${query}”*${note}\n${hits.map(index.describe).join("\n")}`,
    );
  },

  // "Check WhatsApp" / "anything new on WhatsApp?" / "all over whatsapp": which chats have new messages from other
  // people since you last asked (at most the last day), with the latest line of each. Read-only: catches up on active
  // chats first, never marks anything as read. Shown to you; Claude only gets the count and chat names.
  async whatsNew() {
    if (status.whatsapp === "ready") await syncActiveChats().catch((e) => log("Catch-up before what's new failed:", e?.message || e));
    const st = store.loadState();
    const now = Math.floor(Date.now() / 1000);
    const since = Math.max(now - 24 * 3600, Math.min(st.lastWhatsNew || 0, now - 3 * 3600)); // at least the last 3 hours
    st.lastWhatsNew = now;
    store.saveState(st);
    const list = index.recentActivity(since, 8);
    const p = (x) => String(x).padStart(2, "0");
    const hhmm = (t) => `${p(new Date(t * 1000).getHours())}:${p(new Date(t * 1000).getMinutes())}`;
    const sinceLabel = now - since > 20 * 3600 ? "the last day" : `${hhmm(since)}`;
    if (!list.length) return `💬 Nothing new on WhatsApp since ${sinceLabel}.${status.whatsapp === "ready" ? "" : " (WhatsApp isn't connected right now, so this is from what I saw earlier.)"}`;
    const lines = list.map(({ chat, count, last }) => {
      const text = last.hasMedia ? `📎 ${last.filename || last.type}${last.body ? ` — ${last.body}` : ""}` : last.body;
      const who = chat.isGroup ? `${last.from}: ` : "";
      return `• *${chat.name}* (${count} new, ${hhmm(last.ts)})\n   ${who}${text.length > 90 ? text.slice(0, 87) + "…" : text}`;
    });
    return privateBlock(
      `new WhatsApp messages since ${sinceLabel} in ${list.length} chat(s): ${list.map((x) => x.chat.name).join(", ")}`,
      `💬 *New on WhatsApp since ${sinceLabel}*\n${lines.join("\n")}\nSay */chat name* to open one.`,
    );
  },

  // "What has Ling sent me recently?" / "did Ling reply?" / "check again" — reads that chat LIVE from WhatsApp.
  async readChat(name, count = 12) {
    if (EVERYONE.test(String(name || "").trim())) return actions.whatsNew(); // "all", "whatsapp", "everyone"
    const matches = index.findChats(name).filter((c) => !c.isSelf);
    if (!matches.length) {
      const picked = pickedChat(name);
      return picked ? actions.readChatOf(picked, count, usedNote(name, picked.name)) : notFound(name, `Check which chat for "${name}"?`, { do: "read", count });
    }
    if (matches.length > 1 && index.findChats(name).filter((c) => c.name.toLowerCase() === String(name).toLowerCase()).length !== 1) {
      const picked = pickedChat(name, matches);
      return picked ? actions.readChatOf(picked, count, usedNote(name, picked.name)) : askWhichChat(name, matches, `Check which chat for "${name}"?`, { do: "read", count });
    }
    return actions.readChatOf(matches[0], count);
  },

  async readChatOf(chat, count = 12, note = "") {
    rememberLastChat(chat);
    if (status.whatsapp !== "ready") return "⚠️ WhatsApp isn't connected right now, so I can't check that chat.";
    const n = Math.min(Math.max(Number(count) || 12, 3), 40);
    const raws = (await refreshChat(chat, Math.max(n, 30))).filter((r) => r.body || r.hasMedia).slice(-n);
    if (!raws.length) return `💬 No messages in your chat with ${chat.name}.`;
    const p = (x) => String(x).padStart(2, "0");
    const when = (t) => {
      const d = new Date(t * 1000);
      return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
    };
    const who = (r) => (r.fromMe ? "You" : chat.isGroup ? r.notifyName || String(r.author || "").split("@")[0] : chat.name);
    const lines = raws.map((r) => {
      const text = r.hasMedia ? `📎 ${r.filename || r.type}${r.body ? ` — ${r.body}` : ""}` : r.body;
      return `[${when(r.t)}] ${who(r)}: ${text.length > 200 ? text.slice(0, 197) + "…" : text}`;
    });
    const last = raws[raws.length - 1];
    const lastTheirs = [...raws].reverse().find((r) => !r.fromMe);
    const summary = `${raws.length} latest messages from the chat with ${chat.name}${lastTheirs ? `; their last message was at ${when(lastTheirs.t)}` : ""}${last.fromMe ? "; the last message was yours" : ""}`;
    return `${privateBlock(summary, `💬 *Latest in your chat with ${chat.name}* (checked live just now)\n${lines.join("\n")}`)}${note ? `\n${note}` : ""}`;
  },

  async findFile(name) {
    let hits = index.findFiles(name, 5);
    if (!hits.length && status.whatsapp === "ready") {
      const named = chatsNamedIn(name);
      await digDeeper(named.length ? named.slice(0, 3) : await recentChats(25), named.length ? 600 : 300);
      hits = index.findFiles(name, 5);
    }
    if (!hits.length) return `📎 No file matching “${name}” in your chats (I also searched further back).`;
    const result = await fetchFile(hits); // best match first; one that won't download is skipped for the next
    const sentName = (result.match(/Sent \*(.+?)\*/) || [])[1];
    const others = hits.filter((m) => !sentName || (m.filename || "") !== sentName).slice(0, 4).map((m) => `• ${index.describe(m)}`).join("\n");
    return `${result}${others ? `\nOther matches:\n${others}` : ""}`;
  },

  // send: your own words asked to send it (src/danger.js wantsSendNow, by code), so it goes straight out. When the
  // chat is unclear Pip still asks which one first; your pick then sends it.
  async draft(to, text, { send = false } = {}) {
    const matches = index.findChats(to);
    const question = `Which chat for "${to}" should get the ${send ? "message" : "draft"} "${text}"?`;
    if (!matches.length) {
      const picked = pickedChat(to);
      return picked ? actions.draftTo(picked, text, usedNote(to, picked.name), { send }) : notFound(to, question, { do: "draft", text, send });
    }
    if (matches.length > 1) {
      // Picked before? Use that (and say so). Otherwise ask; "2" or "Sam Lee" finishes it.
      const picked = pickedChat(to, matches);
      return picked ? actions.draftTo(picked, text, usedNote(to, picked.name), { send }) : askWhichChat(to, matches, question, { do: "draft", text, send });
    }
    return actions.draftTo(matches[0], text, "", { send });
  },

  // A draft that waits for your "send it", or (send) one that goes out right now, through the guard as always.
  async draftTo(chat, text, note = "", { send = false } = {}) {
    rememberLastChat(chat);
    const d = store.addDraft({ chatId: chat.id, toName: chat.name, text });
    core.emit("draft", d);
    if (send) return `${(await sendDraftNow(d.id, { shown: d.text })).text}${note ? `\n${note}` : ""}`;
    return `📝 *Draft #${d.id} to ${d.toName}:*\n“${d.text}”\nNot sent yet. Say *send it* when you're happy (or *discard #${d.id}*).${note ? `\n${note}` : ""}`;
  },
};

// shown: the draft's text as the owner saw it when they said yes (null: they typed "send #N" themselves).
export async function sendDraftNow(id, { shown = null } = {}) {
  const cur = store.getDraft(id);
  if (shown !== null && cur?.status === "pending" && cur.text !== shown) {
    return { ok: false, changed: true, text: `⚠️ Draft #${id} changed after I asked you, so I didn't send it. It now says:
“${cur.text}”
Say *send #${id}* if this is the one.` };
  }
  const approved = store.approveDraft(id, shown);
  if (!approved) return { ok: false, text: `⚠️ Draft #${id} isn't waiting to be sent.` };
  try {
    const msg = await sendApprovedDraft(ctx.wa, approved);
    store.finishDraft(id, "sent");
    // Proof it went (src/delivery.js): the exact text, and WhatsApp's ✓✓ if it reaches their phone within a few
    // seconds; otherwise you're told when it does (or after 2 minutes, that it hasn't yet).
    const delivered = await watchDelivery(msg?.id?._serialized, { draftId: id, toName: approved.toName, ack: msg?.ack ?? 0 });
    const tick = delivered ? `✓✓ delivered ${store.formatLocal(new Date()).slice(11)}` : "✓ sent, I'll tell you when it's delivered";
    return { ok: true, text: `📤 Sent draft #${id} to *${approved.toName}* (${tick}):\n“${approved.text}”` };
  } catch (e) {
    store.finishDraft(id, "failed", e.message);
    return { ok: false, text: `⚠️ Draft #${id} failed to send: ${e.message}` };
  } finally {
    changed();
  }
}
