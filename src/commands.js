// Everything you type: your own commands first, then Pip (tasks) or plain Claude Haiku. Plus the actions the AI can use.
import fs from "fs";
import Anthropic from "@anthropic-ai/sdk";
import * as store from "./store.js";
import * as index from "./messages.js";
import * as usage from "./usage.js";
import * as gmail from "./gmail.js";
import { handleMessage, startFreshChat, chatWithHaiku } from "./brain.js";
import { findClaude, warmCount } from "./claude-cli.js";
import { sendApprovedDraft, deleteSessionTexts } from "./whatsapp-guard.js";
import { ctx, myIds, core, useApi, status, changed, log, health, FRESH_CHAT, enqueue, track, untrack, working, commandReply } from "./ctx.js";
import { tellMe, selfTest, refreshChat, digDeeper, recentChats, syncActiveChats } from "./wa.js";
import { saveFile, fetchFile } from "./files.js";
import { listJobs, stopJob, runLaptop, laptopAction, continueJob, projectAction } from "./laptop-control.js";
import { describeProjects } from "./projects.js";
import { addTrace, lastTrace, describeTrace, parseFeedback, addFeedback, likelyMistake, listFeedback } from "./learning.js";
import { mailCheck } from "./mail-bridge.js";
import { parseFast } from "./fastpath.js";
import { answerReminder, isReminderReply } from "./reminders.js";
import { watchDelivery } from "./delivery.js";
import { DEADLINES_ASK, findDeadlines, deadlinesQuestion, parseDeadlinesAnswer, addDeadlines, weekText } from "./deadlines.js";
import * as docsearch from "./docsearch.js";
import { isStudyRequest } from "./study.js";
import { parseApplied, addApp, parseUpdate, applyUpdate, appsText, appsCommand, proposalsFrom } from "./apps.js";
import { setQuiet } from "./followups.js";
import { choose, getPick, rememberPick, forgetPick, describePicks, usedNote, savedNote, SAME_FOLDER, extOf } from "./picks.js";

// ---- other people's words stay out of Claude's memory: see src/private.js ----
import { privateBlock, forDisplay, forAi } from "./private.js";
export { privateBlock, forDisplay, forAi };

// Chats whose name appears in the text ("Ling", "Sam Kapoor", "AIML group"…).
function chatsNamedIn(text) {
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

  // Search your chats. Chats named in the query are re-read LIVE first; if little is found, Pip digs further back.
  async search(query) {
    const named = chatsNamedIn(query);
    for (const c of named.slice(0, 3)) await refreshChat(c, 60).catch(() => {});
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

  draft(to, text) {
    const matches = index.findChats(to);
    const question = `Which chat for "${to}" should get the draft "${text}"?`;
    if (!matches.length) {
      const picked = pickedChat(to);
      return picked ? actions.draftTo(picked, text, usedNote(to, picked.name)) : notFound(to, question, { do: "draft", text });
    }
    if (matches.length > 1) {
      // Picked before? Use that (and say so). Otherwise ask; "2" or "Sam Lee" finishes the draft.
      const picked = pickedChat(to, matches);
      return picked ? actions.draftTo(picked, text, usedNote(to, picked.name)) : askWhichChat(to, matches, question, { do: "draft", text });
    }
    return actions.draftTo(matches[0], text);
  },

  // Still only a draft: nothing goes out without your yes.
  draftTo(chat, text, note = "") {
    rememberLastChat(chat);
    const d = store.addDraft({ chatId: chat.id, toName: chat.name, text });
    core.emit("draft", d);
    return `📝 *Draft #${d.id} to ${d.toName}:*\n“${d.text}”\nNot sent yet. Say *send it* when you're happy (or *discard #${d.id}*).${note ? `\n${note}` : ""}`;
  },
};

// "/apps check": the read-only Gmail helper looks for news about the companies you logged (only now, because you
// typed it). What it found is shown to you (and kept out of Claude's copy of the chat); your yes applies it.
async function appsCheck() {
  const { apps } = store.loadApps();
  const open = apps.filter((a) => !["offer", "rejected"].includes(a.status));
  if (!open.length) return apps.length ? "💼 All your applications are already settled (offer or rejected). */apps* shows them." : appsText();
  ctx.mailBusy = true;
  let updates;
  try {
    updates = await gmail.checkApplications(open.map((a) => a.company));
  } catch (e) {
    return gmail.state.needsAuth ? gmail.SIGN_IN_HELP : `⚠️ Couldn't check Gmail: ${e.message}`;
  } finally {
    ctx.mailBusy = false;
  }
  const known = updates.filter((u) => open.some((a) => a.company.toLowerCase() === String(u.company).toLowerCase()));
  const seen = known.map((u) => `• *${u.company}*: ${u.kind}${u.when ? ` (${u.when})` : ""} · “${String(u.subject).slice(0, 70)}”`).join("\n");
  const props = proposalsFrom(known);
  if (!props.length) {
    return privateBlock(`application email check: ${known.length} email(s), nothing to update`, known.length ? `💼 *In your email:*\n${seen}\nNothing new to update.` : `💼 No news about your ${open.length} open application${open.length === 1 ? "" : "s"} in your email (last 30 days).`);
  }
  const prompt = `💼 *Update ${props.length === 1 ? "this" : "these"}?*\n${props.map((p, i) => `${i + 1}) ${p.line}`).join("\n")}\nReply *yes*, *yes 1 2* for some, or *no*.`;
  store.askPending({ question: `Apply ${props.length} application update(s) found in the user's email? (waiting for yes/no)`, type: "confirm_apps", items: props, prompt });
  return privateBlock(`application email check: ${props.length} update(s) waiting for the user's yes`, `💼 *In your email:*\n${seen}\n\n${prompt}`);
}

// The file you sent to your self-chat → its dates, as a list waiting for your yes. Null if there's no file.
async function deadlinesFromAttachment() {
  const att = store.loadState().attachment;
  if (!att?.path || !fs.existsSync(att.path)) return "📅 Send me the syllabus or timetable first (PDF, Word, PowerPoint or a text file), then say *add my deadlines*.";
  if (/^image\//.test(att.mimetype || "") || /\.(?:jpe?g|png|webp|heic)$/i.test(att.name)) {
    return "📷 I can't read dates from a photo yet. Send the PDF or Word file of the timetable, or type the dates to me.";
  }
  let text;
  try {
    text = await docsearch.readText(att.path);
  } catch (e) {
    return `⚠️ I couldn't read *${att.name}*: ${e.message}`;
  }
  const items = findDeadlines(text);
  if (!items.length) return `📅 I didn't find any upcoming dates in *${att.name}*. You can type them to me instead.`;
  const { prompt, pending } = deadlinesQuestion(att.name, items);
  store.askPending(pending);
  log(`Found ${items.length} date(s) in ${att.name}; waiting for your yes.`);
  return prompt;
}

// Your answer to a "which one?" question Pip asked (current question only), matched by code: "2", "the second one",
// "Sam Lee". Finishes what you asked and keeps your pick for next time. Null when it isn't an answer to it.
async function answerPick(text, { confirmSend } = {}) {
  const q = store.getPending();
  const p = q?.pick;
  if (!p || store.isConfirm(q)) return null;
  const i = choose(text, p.options.map((o) => o.name));
  if (i < 0) return null;
  const chosen = p.options[i];
  const promoted = store.nextPending();
  rememberPick(p.kind, p.query, p.kind === "chat" ? { id: chosen.id, name: chosen.name } : { name: chosen.name, cwd: chosen.cwd });
  const saved = savedNote(p.query, chosen.name);
  let out;
  if (p.kind === "chat") {
    const chat = index.knownChats().find((c) => c.id === chosen.id) || { id: chosen.id, name: chosen.name };
    out = p.then?.do === "draft" ? actions.draftTo(chat, p.then.text, saved) : await actions.readChatOf(chat, p.then?.count, saved);
  } else {
    out = `${await projectAction({ ...p.then, query: chosen.name, cwd: chosen.cwd }, { confirmSend })}\n${saved}`;
  }
  return promoted && store.getPending()?.question === promoted.question ? `${out}\n\n${promoted.prompt || promoted.question}` : out;
}


export async function sendDraftNow(id) {
  const approved = store.approveDraft(id);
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

// ---- the brain ----

export async function think(text, source, { forwarded = false, confirmSend } = {}) {
  log(`> [${source}${forwarded ? ", forwarded" : ""}] ${text}`);
  status.thinking = true;
  core.emit("thinking", true);
  changed();
  let reply;
  let lanes = null;
  const t0 = Date.now();
  handleMessage.lastTrace = null;
  try {
    // Your send requests: the terminal asks y/n right away; WhatsApp asks you to reply "yes".
    const requestSend = async (id) => {
      const d = store.getDraft(id);
      if (!d || d.status !== "pending") return `⚠️ Draft #${id} isn't waiting to be sent.`;
      if (confirmSend) {
        status.thinking = false;
        core.emit("thinking", false);
        return (await confirmSend(d)) ? (await sendDraftNow(id)).text : `Okay, draft #${id} was not sent.`;
      }
      const prompt = `📤 Send draft #${id} to *${d.toName}*?\n“${d.text}”\nReply *yes* to send it, or *no*.`;
      // Each draft gets its own yes: a second one in the same answer waits its turn instead of replacing the first.
      const now = store.askPending({ question: `Send draft #${id} to ${d.toName}? (waiting for yes/no)`, type: "confirm_send", draftId: id, prompt });
      return now ? prompt : `📝 Draft #${id} to *${d.toName}* is ready too. I'll ask about it after you answer the question above.`;
    };
    const laptopJob = (action, target, models = {}) => laptopAction(action, target, { confirmSend, ...models });
    // Only for your own typed request to reply to someone — never for forwarded content.
    const replyTo = forwarded ? null : await replyContext(text).catch((e) => (log("Couldn't read the chat to reply to:", e?.message || e), null));
    // Which skills the message needs is decided in code (src/skills.js); naming a WhatsApp chat brings in WhatsApp.
    const words = new Set(index.tokenize(text));
    const chatNamed = chatsNamedIn(text).some((c) => index.tokenize(c.name).some((t) => t.length > 2 && words.has(t)));
    const projectJob = (p) => projectAction(p, { confirmSend });
    reply = await handleMessage(text, { ...actions, requestSend, laptop: laptopJob, project: projectJob }, { forwarded, replyTo, hints: { chatNamed } });
    lanes = handleMessage.lastLanes || null;
    if (replyTo) reply += `\n\n_👀 I read ${replyTo.name}'s last ${replyTo.count} messages to write this._`;
  } catch (err) {
    log(err?.stack || err);
    if (err instanceof Anthropic.AuthenticationError) reply = "My Claude API key isn't working. Check the .env file.";
    else if (err instanceof Anthropic.RateLimitError) reply = "I'm being rate limited. Try again in a minute.";
    else if (err instanceof Anthropic.APIError) reply = `Claude had a problem (${err.status}). Try again shortly.`;
    else if (/not logged in|login|auth/i.test(String(err.message))) reply = "Claude Code isn't signed in. Run: claude auth login";
    else if (/limit/i.test(String(err.message))) reply = "I've hit your Claude plan's usage limit. Try again later.";
    else if (/didn't answer within/i.test(String(err.message))) reply = "Claude took too long to answer (I tried twice). Try again in a moment.";
    else reply = "Something went wrong on my side (I tried twice). Try again shortly — /doctor shows what's up.";
  } finally {
    status.thinking = false;
    core.emit("thinking", false);
  }
  // You see everything; Claude's copy of the conversation leaves out other people's messages.
  store.rememberExchange(forwarded ? `[forwarded] ${text}` : text, forDisplay(reply), source, "pip", forAi(reply), lanes);
  // A note of how this answer was made (/why, and for mistakes you flag). Redacted answer only.
  // The exchange just before is kept too (redacted), so a flagged mistake can be replayed with its context.
  const prev = store.recentHistory(2).length === 2 ? store.recentHistory(2)[0] : null;
  const before = prev && prev.who === "pip" ? { you: String(prev.you).slice(0, 300), answer: String(prev.forAi ?? prev.assistant ?? "").slice(0, 300), lanes: prev.lanes || null } : null;
  addTrace({ via: "claude", source, you: forwarded ? `[forwarded] ${text}` : text, ...(handleMessage.lastTrace || { did: ["something went wrong before an answer"] }), before, answer: forAi(reply), ms: Date.now() - t0 });
  reply = forDisplay(reply);
  log(`< ${reply}`);
  changed();
  return reply;
}

// Plain Claude Haiku chat: general questions, no tools, can't change anything.
export async function haiku(text, source) {
  log(`> [${source}, haiku] ${text}`);
  status.thinking = true;
  core.emit("thinking", true);
  changed();
  let reply;
  try {
    reply = await chatWithHaiku(text, { source });
  } catch (err) {
    log(err?.stack || err);
    reply = /limit/i.test(String(err?.message)) ? "I've hit your Claude plan's usage limit. Try again later." : "Claude Haiku couldn't answer right now. Try again shortly.";
  } finally {
    status.thinking = false;
    core.emit("thinking", false);
  }
  store.rememberExchange(text, reply, source, "haiku", null, ["haiku"]); // plain chat is its own area
  addTrace({ via: "haiku", source, you: text, did: ["answered as plain Claude Haiku"], answer: reply });
  log(`< [haiku] ${reply.slice(0, 200)}`);
  changed();
  return reply;
}

export function chatMode() {
  return store.loadState().chatMode === "haiku" ? "haiku" : "pip";
}

export function setChatMode(mode) {
  const state = store.loadState();
  state.chatMode = mode;
  store.saveState(state);
  status.chatMode = mode;
  changed();
}


export async function usageCheck() {
  const alert = usage.checkAlert();
  if (!alert) return;
  store.addNotice("usage", alert);
  core.emit("usage", alert);
  await tellMe(alert);
}


// quick: this message skipped the line (skipsQueue). If it turns out to need Claude after all, it joins the line then,
// so two Claude answers never run at once.
export async function route(text, source, { confirmSend, item, quick = false } = {}) {
  const lower = text.trim().toLowerCase();
  try {
    const prev = lastTrace();
    const why = likelyMistake(text, prev, { pending: store.getPending() });
    if (why && addFeedback(prev, `(noticed: ${why}) you then said: “${text.trim().slice(0, 200)}”`, { auto: true })) log(`Noted a likely mistake: "${prev.you}" (${why}).`);
  } catch (e) {
    log("Couldn't note a likely mistake:", e?.message || e);
  }
  let m;
  if ((m = text.trim().match(/^\/(?:ask|haiku)\s+([\s\S]+)/i))) {
    working(item);
    return haiku(m[1], source);
  }
  if (lower === "/haiku") {
    setChatMode("haiku");
    return commandReply(text, "💬 Now chatting with *Claude Haiku* — ask me anything. Type */pip* to go back to your task assistant.", source);
  }
  if (lower === "/pip") {
    setChatMode("pip");
    return commandReply(text, "🐱 Back to Pip, your task assistant.", source);
  }
  working(item);
  const cmd = await command(text, { confirmSend });
  if (cmd !== null) {
    // /why and 👎 talk about the previous answer, so they don't replace its note.
    if (!/^\/why\b/i.test(lower) && !parseFeedback(text)) addTrace({ via: "command", source, you: text, did: [`ran ${text.trim().split(/\s+/)[0]}`], answer: forAi(cmd) });
    return commandReply(text, forDisplay(cmd), source);
  }
  if (chatMode() !== "haiku") {
    const t0 = Date.now();
    const fast = await fastPath(text, source).catch((e) => (log("Fast path failed, asking Claude:", e?.message || e), null));
    if (fast !== null) {
      addTrace({ via: "instant", source, you: text, did: [`instant ${parseFast(text)?.kind || "answer"}`], answer: forAi(fast), ms: Date.now() - t0 });
      return fast;
    }
  }
  const slow = async () => {
    const reply = chatMode() === "haiku" ? await haiku(text, source) : await think(text, source, { confirmSend });
    await usageCheck();
    return reply;
  };
  if (!quick) return slow();
  const waiting = track(text, source);
  return enqueue(() => (working(waiting), slow())).finally(() => untrack(waiting));
}

// ---- fast path: common requests answered by code in milliseconds, no AI (see src/fastpath.js) ----
// Only for your own typed messages (route is never used for forwarded content), and never while Pip is waiting for
// your yes/no (that answer must stay in order). A "which one?" question waiting doesn't slow quick lookups down: it
// stays waiting for your answer. Anything unclear returns null and goes to Claude as usual.
export async function fastPath(text, source) {
  if (store.isConfirm(store.getPending())) return null;
  const f = parseFast(text);
  if (!f) return null;
  let reply = null;
  let lanes = [];
  if (f.kind === "read_chat") {
    let name = f.name;
    if (!name) {
      const last = store.loadState().lastChat;
      if (!last || Date.now() - last.at > 12 * 3600 * 1000) return null;
      if (f.again && !(store.loadState().lastLanes || []).includes("whatsapp")) return null; // "check again" about something else
      name = last.name;
    } else if (!index.findChats(name).some((c) => !myIds.has(c.id))) return null; // not a chat name: let Claude work it out
    reply = await actions.readChat(name, 12);
    lanes = ["whatsapp"];
  } else if (f.kind === "whats_new") {
    reply = await actions.whatsNew();
    lanes = ["whatsapp"];
  } else if (f.kind === "laptop") {
    reply = await runLaptop(f.action); // screenshot / status / lock: safe actions, no yes needed
    lanes = ["laptop"];
  } else if (f.kind === "mail") {
    reply = await mailCheck();
    lanes = ["gmail"];
  } else if (f.kind === "reminder") {
    const at = store.formatLocal(f.at);
    const [t] = store.addTasks([{ title: f.title, due: at, remind_at: at, notes: null, priority: "normal", category: null, repeat: null }]);
    reply = t ? `⏰ Got it.\n✅ ${store.describeTask(t)}` : null;
    lanes = ["tasks"];
  } else if (f.kind === "thanks") {
    reply = "Anytime! 😊";
  }
  if (reply === null) return null;
  log(`> [${source}, fast] ${text}`);
  store.rememberExchange(text, forDisplay(reply), source, "pip", forAi(reply), lanes);
  const st = store.loadState();
  if (lanes.length) {
    st.lastLanes = lanes;
    store.saveState(st);
  }
  changed();
  return forDisplay(reply);
}

export const HELP = `*Your assistant*
Text me anything to do and I'll make tasks. Also:
• "tell Sam I'm running late" → I draft it, you approve
• "what did Mia say about the deposit" → I search your chats
• "send me the lease pdf" → I find the file
• send your syllabus or timetable, then "add my deadlines" → I list the dates, you say *yes*
• "applied to Zomato for SDE intern", "interview at Zomato on 20 Nov 10am" → */apps* tracks them (*/apps check* looks in your email)
• "make flashcards for OS unit 3" → a study pack from your notes (after your yes)
• "remember my mom is Mama 💕 on WhatsApp" → I'll remember it
• "/ask why is the sky blue?" → normal Claude Haiku answer (*/haiku* to stay in Haiku chat, */pip* to come back)
• "send me my resume from my laptop", "take a screenshot", "how's my battery" → done right away
• "shut down my laptop", "/run organise my downloads" → I ask for your *yes* first
• "make a pixel platformer in a folder called game on my desktop, use opus to plan and sonnet to code, then run it" → a background job (after your yes)
Laptop: */screenshot*  */status*  */lock*  */pc name*  */doc words* (search inside documents)  */get-pc name*  */open x*  */run task*  */jobs* (with progress)  */stop N*  */rerun N*  */shutdown*  */restart*  */sleep*  */cancel*
Email (only when you ask): */mail* (anything new?) · "any update from Rahul?" · "any internship interviews?"
Chats: */chat Ling* (latest messages, checked live)  *? words* (search; digs deeper if needed)
Commands: */doctor* (health check)  */usage*  */new* (fresh chat)  */resume* (earlier chats)  */tasks*  */week* (next 7 days)  */drafts*  */memory*  */picks* (your "which one?" answers I reuse)  */quiet* (no "no reply yet" lines or 9 pm list)  *? words* (instant search)  */file name*  *send #N*  *discard #N*`;

// Your own commands. These never go to the AI, so only you can approve a draft.
// `confirmed` is false for the terminal until you answer the y/n question.
export async function command(text, { confirmSend } = {}) {
  const lower = text.trim().toLowerCase();
  let m;
  if (lower === "/help") return HELP;
  if (lower === "/usage") return usage.describe();
  if (lower === "/doctor") return doctor();
  if (lower === "/selftest") return selfTest();
  if (FRESH_CHAT.test(lower)) {
    const archived = startFreshChat(); // saved for /resume first; learning is saved in the background
    changed();
    // Clear the session that just ended from your WhatsApp self-chat (texts only: never photos, files, forwarded
    // messages or anything from before Pip). Owner's request, 2026-11-09; see deleteSessionTexts.
    const ids = store.takeSessionMsgs();
    let cleaning = "";
    if (ids.length && status.whatsapp === "ready") {
      cleaning = ` I'm clearing the last chat's ${ids.length} message${ids.length === 1 ? "" : "s"} from WhatsApp (it's saved on the laptop: */resume* brings it back here).`;
      setTimeout(async () => {
        const r = await deleteSessionTexts(ctx.wa, ids).catch((e) => ({ deleted: 0, skipped: ids.length, error: e?.message }));
        log(`Cleared ${r.deleted} message(s) of the last session from your self-chat${r.skipped ? ` (${r.skipped} left: not plain texts, starred or already gone)` : ""}.`);
      }, 1500);
    }
    return `✨ Fresh chat!${archived ? " I'm saving what I learned to my notes in the background." : ""}${cleaning} Your tasks, drafts and memory are still here.`;
  }
  // /resume lists past conversations; /resume N continues one (like Claude Code's /resume).
  if ((m = lower.match(/^\/resume(?:\s+#?(\d+))?$/))) {
    const list = store.listSessions(10);
    if (!list.length) return "No earlier conversations yet. A conversation is saved each time you start a fresh chat (*/new*).";
    if (!m[1]) {
      return `🗂️ *Earlier conversations* (newest first)\n${list.map((s, i) => `${i + 1}) ${s.ended} · “${s.title}” · ${s.count} message${s.count === 1 ? "" : "s"}`).join("\n")}\nType */resume N* to continue one. The chat you're in now is saved first.`;
    }
    const pick = list[Number(m[1]) - 1];
    if (!pick) return `There's no conversation #${m[1]}. Type */resume* to see the list.`;
    const s = store.resumeSession(pick.id);
    changed();
    core.emit("resumed", s);
    return s ? `↩️ Back in your conversation from ${s.ended}: “${s.title}” (${s.count} messages). Carry on where you left off.` : "⚠️ Couldn't open that conversation.";
  }
  if (lower === "/tasks") return `*Open tasks*\n${store.taskListText(store.openTasks())}`;
  if (lower === "/drafts") {
    const pending = store.loadDrafts().drafts.filter((d) => d.status === "pending");
    return pending.length ? pending.map((d) => `📝 #${d.id} to ${d.toName}: “${d.text}”`).join("\n") : "No drafts waiting.";
  }
  if ((m = lower.match(/^(?:\/search\s+|\?\s*)(.+)/))) return actions.search(m[1]); // instant, no AI
  if ((m = text.trim().match(/^\/chat\s+(.+?)(?:\s+(\d{1,2}))?$/i))) return actions.readChat(m[1], m[2]); // live, no AI
  if (lower === "/memory") {
    const facts = store.loadMemory().facts;
    return facts.length ? `🧠 *What I remember*\n${facts.map((f) => `#${f.id} ${f.text}`).join("\n")}\n(/forget N to remove)` : "🧠 I don't remember anything yet. Tell me things like “remember I work 9 to 6”.";
  }
  if ((m = lower.match(/^\/forget\s+#?(\d+)$/))) {
    const [f] = store.forget([Number(m[1])]);
    return f ? `🧠 Forgot: ${f.text}` : `⚠️ No memory #${m[1]}.`;
  }
  if ((m = lower.match(/^\/file\s+(.+)/))) return actions.findFile(m[1]);

  // Laptop commands (typed by you). Safe ones run now; the rest ask for your yes.
  if (lower === "/screenshot") return runLaptop("screenshot");
  if (lower === "/status" || lower === "/battery") return runLaptop("status");
  if (lower === "/lock") return runLaptop("lock");
  if (/^(?:\/cancel|cancel\s+(?:the\s+)?(?:shutdown|restart))[\s.!]*$/.test(lower)) return runLaptop("cancel_shutdown");
  if ((m = text.trim().match(/^\/pc\s+(.+)/i))) return runLaptop("find_file", m[1]);
  if ((m = text.trim().match(/^\/doc\s+(.+)/i))) return runLaptop("search_text", m[1]); // text inside documents
  if ((m = text.trim().match(/^\/get-pc\s+(.+)/i))) return runLaptop("send_file", m[1]);
  if ((m = lower.match(/^\/(shutdown|restart|sleep)$/))) return laptopAction(m[1], null, { confirmSend });
  if ((m = text.trim().match(/^\/open\s+(.+)/i))) return laptopAction("open", m[1], { confirmSend });
  if ((m = text.trim().match(/^\/run\s+([\s\S]+)/i))) return laptopAction("task", m[1], { confirmSend });
  if (lower === "/why") return describeTrace(lastTrace());
  // 👎 / "wrong" / "wrong: I wanted …": keep the last answer as a mistake to learn from (see src/learning.js).
  // While Pip is waiting for your answer to a question, "wrong one" is that answer, so only 👎 counts then.
  const fb = parseFeedback(text);
  if (fb && (fb.thumbsDown || !store.getPending())) {
    const t = lastTrace();
    if (!t) return "There's no answer of mine to flag yet.";
    const e = addFeedback(t, fb.note);
    log(`Mistake #${e.id} flagged: "${t.you}"${fb.note ? ` (wanted: ${fb.note})` : ""}`);
    return `📝 Noted as mistake #${e.id}: “${t.you.slice(0, 80)}” (${(t.did || []).join("; ") || "my answer"}).${fb.note ? "" : "\nIf you like, tell me what you wanted: *wrong: …*"}\nI'll use it to get better.`;
  }
  if (lower === "/jobs" || lower === "/job") return listJobs();
  if (lower === "/projects") return describeProjects();
  if (lower === "/projects help") {
    return `💻 *Projects from WhatsApp*
• "status of study planner" → asks that project's own session where it stands and what's next (read-only, no yes needed)
• "carry on with study planner: add a login page" → after your *yes*, continues in a copy of its session
• "start a new project called expense tracker, a web app for my spending, make a github repo" → after your *yes*: folder, git, first version, private GitHub repo
*GitHub, one-time setup on the laptop:* open a terminal and run *winget install GitHub.cli*, then *gh auth login* and sign in.`;
  }
  // "#5 use the blue one": your answer to a job that stopped to ask you something. It continues with your answer.
  if ((m = text.trim().match(/^#(\d+)\s+([\s\S]{1,1000})$/))) return continueJob(Number(m[1]), m[2].trim());
  // /rerun N: start an earlier job again with the same instructions (asks for your yes like any job).
  if ((m = lower.match(/^\/rerun\s+#?(\d+)$/))) {
    const old = store.recentJobs().find((j) => String(j.id) === m[1]);
    if (!old?.task || old.task === "(earlier job)") return `⚠️ I don't have the instructions for job #${m[1]} any more.`;
    return laptopAction("task", old.task, { confirmSend });
  }
  if (lower === "/mail" || lower === "/mail now") return mailCheck(); // only when you ask
  if ((m = lower.match(/^(?:\/stop|stop\s+job|cancel\s+job)\s+#?(\d+)[\s.!]*$/))) return stopJob(Number(m[1]));

  // "10m", "1h", "tmrw" or "done" within an hour of a reminder: that task, by code (src/reminders.js).
  const reminderReply = answerReminder(text);
  if (reminderReply) {
    changed();
    return reminderReply;
  }

  // Your picks (src/picks.js): answers to "which one?" that Pip reuses instead of asking again.
  if (lower === "/picks") return describePicks();
  if ((m = text.trim().match(/^\/unpick\s+(.+)$/i))) {
    const gone = forgetPick(m[1]);
    return gone.length ? `📌 Forgot: ${gone.join("; ")}. I'll ask again next time.` : `📌 No pick called “${m[1].trim()}”. */picks* shows them.`;
  }
  const picked = await answerPick(text, { confirmSend });
  if (picked) {
    changed();
    return picked;
  }
  // "same": the file you just sent goes where your last file of that kind went (saving only adds a file).
  if (SAME_FOLDER.test(lower)) {
    const att = store.loadState().attachment;
    const where = att && getPick("folder", extOf(att.name));
    if (where) return saveFile("ATTACHED", where.folder);
  }
  // "add my deadlines" about the file you just sent (src/deadlines.js): read on this PC, dates found by code, shown to
  // you first; nothing is added until your yes.
  // (A message with its own date, like "add exam on 20 nov", is a normal task: that goes to Claude as before.)
  if (DEADLINES_ASK.test(text.trim()) && text.trim().length < 100 && !/\d/.test(text)) {
    const r = await deadlinesFromAttachment();
    if (r) return r;
  }
  if (lower === "/week") return weekText();
  // "make flashcards for OS unit 3", "practice questions on DBMS": a study pack, decided by code from your own words
  // (src/study.js). It's a laptop job, so it waits for your yes like any job.
  if (isStudyRequest(text) && text.trim().length < 200) return laptopAction("task", text.trim(), { confirmSend });

  // /quiet: no "no reply yet" lines and no 9 pm list (reminders and the morning message still come). /quiet off undoes it.
  if (lower === "/quiet" || lower === "/quiet on") {
    setQuiet(true);
    return "🤫 Quiet: no “no reply yet” lines and no 9 pm list. Reminders and the morning message still come. */quiet off* to undo.";
  }
  if (lower === "/quiet off" || lower === "/unquiet") {
    setQuiet(false);
    return "🔔 Back on: “no reply yet” lines in the morning and the 9 pm list of tomorrow.";
  }

  // Internship / job tracker (src/apps.js), all from your own typed words.
  if (lower === "/apps") return appsText();
  if (lower === "/apps check") return appsCheck();
  if ((m = text.trim().match(/^\/apps\s+(.+)$/i))) {
    const r = appsCommand(m[1].trim());
    if (r) {
      changed();
      return r;
    }
  }
  const applied = parseApplied(text);
  if (applied) {
    const { app, existed } = addApp(applied);
    changed();
    return existed
      ? `💼 You already have ${app.company}${app.role ? ` (${app.role})` : ""} in your list (#${app.id}, ${app.status}). */apps* shows them all.`
      : `💼 Logged #${app.id}: *${app.company}*${app.role ? ` (${app.role})` : ""}, applied today. Good luck! 🍀\n_Tell me when you hear back (“interview at ${app.company} on 20 Nov 10am”). */apps* shows them all._`;
  }
  // "got an interview at Zomato on 20 Nov 10am", "Swiggy rejected me" (not a question, not a "remind me…").
  // Not "tell Zomato HR I'll attend the interview" either: messages to someone are drafts, for Claude as before.
  if (!/\?\s*$/.test(text) && !/^\s*(?:when|what|did|do|does|is|are|any|has|have|remind|kab|kya|tell|reply|message|text|email|mail|write|draft|send|ask|search|find|check)\b/i.test(text) && !/\bremind me\b/i.test(text)) {
    const u = parseUpdate(text);
    if (u) {
      const r = applyUpdate(u.app.id, u.status, u.when);
      changed();
      return u.status === "interview" && !u.when ? `${r}\n_When is it? Tell me (“Zomato interview on 20 Nov 10am”) and I'll remind you._` : r;
    }
  }

  // Your yes/no to "Send draft #N?" or a laptop action (typed by you, never decided by the AI).
  // A question too old has already been dropped by getPending (a late "yes" must not trigger anything).
  // Once one is answered, the next question waiting its turn (store.askPending) is asked.
  const waiting = store.getPending();
  // Shows the question that moved up, if it's still the one being asked.
  const withPromoted = (text, promoted) => (promoted && store.getPending()?.question === promoted.question ? `${text}\n\n${promoted.prompt || promoted.question}` : text);
  const thenNext = (text) => withPromoted(text, store.nextPending());
  if (waiting?.type === "confirm_laptop") {
    if (/^(?:y|yes|yeah|yep|yup|ok|okay|sure|do it|go|go ahead|yes please|confirm)[\s.!]*$/.test(lower)) {
      const promoted = store.nextPending(); // before running, so a question a job asks waits behind it
      const items = waiting.items || [waiting];
      const results = [];
      for (const i of items) results.push(await runLaptop(i.action, i.target, { planner: i.planner, builder: i.builder, chrome: i.chrome, project: i.project, screenshot: i.screenshot, study: i.study }));
      return withPromoted(results.join("\n\n"), promoted);
    }
    if (/^(?:n|no|nope|nah|cancel|stop|don'?t|no thanks)[\s.!]*$/.test(lower)) return thenNext("Okay, I didn't do that.");
  }
  if (waiting?.type === "confirm_apps") {
    const picks = parseDeadlinesAnswer(text, waiting.items.length);
    if (picks && !picks.length) return thenNext("Okay, I left your applications as they were.");
    if (picks) {
      const promoted = store.nextPending();
      const lines = picks.map((i) => waiting.items[i]).map((p) => applyUpdate(p.id, p.status, p.when)).filter(Boolean);
      changed();
      return withPromoted(lines.join("\n"), promoted);
    }
  }
  if (waiting?.type === "confirm_deadlines") {
    const picks = parseDeadlinesAnswer(text, waiting.items.length);
    if (picks && !picks.length) return thenNext("Okay, I didn't add them.");
    if (picks) {
      const promoted = store.nextPending();
      const added = addDeadlines(picks.map((i) => waiting.items[i]));
      changed();
      return withPromoted(`✅ Added ${added.length} task${added.length === 1 ? "" : "s"}:\n${added.map((t) => store.describeTask(t)).join("\n")}\n*/week* shows what's coming up.`, promoted);
    }
  }
  if (waiting?.type === "confirm_send") {
    if (/^(?:y|yes|yeah|yep|yup|ok|okay|sure|do it|go|go ahead|send|send it|yes send it|yes please)[\s.!]*$/.test(lower)) {
      const promoted = store.nextPending(); // before sending, so the next question is up even if this send fails
      return withPromoted((await sendDraftNow(waiting.draftId)).text, promoted);
    }
    if (/^(?:n|no|nope|nah|cancel|stop|don'?t|dont send|no thanks)[\s.!]*$/.test(lower)) return thenNext(`Okay, draft #${waiting.draftId} was not sent.`);
  }
  // Plain-language approval typed by YOU ("send it", "yes send", "ok send the message") → your latest pending draft.
  // Matched here in code, never by the AI, so only your own typed words can approve a draft.
  if (/^(?:(?:ok(?:ay)?|yes|yeah|yep|sure|go ahead|alright)[\s,.!]*)*(?:(?:pls|please)\s+)?(?:send|sent)(?:\s+(?:it|this|that|now|the\s+(?:draft|message|msg|text)))*(?:\s+(?:pls|please|now))*[\s.!]*$/.test(lower)) {
    const pending = store.loadDrafts().drafts.filter((d) => d.status === "pending");
    if (!pending.length) return "There's no draft waiting to be sent.";
    if (pending.length > 1) {
      return `Which one? ${pending.map((d) => `*send #${d.id}* (to ${d.toName}: “${d.text.slice(0, 40)}${d.text.length > 40 ? "…" : ""}”)`).join(" or ")}`;
    }
    const id = pending[0].id;
    if (confirmSend && !(await confirmSend(store.getDraft(id)))) return `Okay, draft #${id} was not sent.`;
    return (await sendDraftNow(id)).text;
  }
  if ((m = lower.match(/^\/?send\s+(?:draft\s+)?#?(\d+)$/))) {
    const id = Number(m[1]);
    if (confirmSend && !(await confirmSend(store.getDraft(id)))) return `Okay, draft #${id} was not sent.`;
    return (await sendDraftNow(id)).text;
  }
  if ((m = lower.match(/^\/?discard\s+(?:draft\s+)?#?(\d+)$/))) {
    const ok = store.finishDraft(Number(m[1]), "discarded");
    changed();
    return ok ? `🗑️ Discarded draft #${m[1]}.` : `⚠️ No draft #${m[1]}.`;
  }
  if ((m = lower.match(/^\/done\s+#?(\d+)$/))) {
    const [t] = store.setDone([Number(m[1])], true);
    changed();
    return t ? `☑️ Done: #${t.id} ${t.title}` : `⚠️ No task #${m[1]}.`;
  }
  if ((m = lower.match(/^\/(?:del|delete)\s+#?(\d+)$/))) {
    const [t] = store.deleteTasks([Number(m[1])]);
    changed();
    return t ? `🗑️ Removed: #${t.id} ${t.title}` : `⚠️ No task #${m[1]}.`;
  }
  return null;
}

// Instant commands: local, quick, no AI. They skip the queue so they never wait behind a Claude request.
// (Sends, yes/no answers, laptop actions that need a yes, /ask and /run stay in the queue to keep order safe.)
export const INSTANT = /^(?:\/(?:help|usage|doctor|tasks|week|apps|quiet|quiet on|quiet off|unquiet|drafts|memory|picks|status|battery|haiku|pip|cancel|jobs?|resume|why)$|\/(?:search|chat|pc|doc|forget|unpick|done|del|delete|discard|stop|resume)\s|\?)/;
export function isInstant(text) {
  const lower = String(text).trim().toLowerCase();
  return INSTANT.test(lower) || FRESH_CHAT.test(lower);
}

// Doesn't wait in line behind a slow Claude answer: instant commands, and the fast path's quick lookups ("did Ling
// reply?", "check whatsapp", "battery?", a screenshot, "remind me in 10 min…"), which code answers without AI. Not
// while Pip is waiting for your yes/no (that answer must stay in order) and not in plain Haiku chat.
export function skipsQueue(text) {
  if (isInstant(text) || isReminderReply(text)) return true;
  const q = store.getPending(); // "2" / "Sam Lee" answering "which one?" is answered by code: no need to wait
  if (q?.pick && !store.isConfirm(q) && choose(text, q.pick.options.map((o) => o.name)) >= 0) return true;
  return chatMode() !== "haiku" && !store.isConfirm(store.getPending()) && parseFast(text) !== null;
}

// Typed in the terminal. Commands run directly; anything else goes to Claude.
export function ask(text, { confirmSend } = {}) {
  if (skipsQueue(text)) return route(text, "terminal", { confirmSend, quick: true });
  const item = track(text, "terminal"); // visible on screen right away
  return enqueue(() => route(text, "terminal", { confirmSend, item })).finally(() => untrack(item));
}


export function doctor() {
  const s = usage.summary();
  const claude = findClaude();
  return [
    "🩺 *Pip health check*",
    `WhatsApp: ${status.whatsapp}${status.name ? ` as ${status.name}` : ""}`,
    `My ids: ${[...myIds].join(", ") || "unknown"}`,
    `Self-chat: ${ctx.selfChatId || "unknown"}`,
    `Last message from your self-chat: ${health.lastSelfMessage || "none yet"}`,
    `Last WhatsApp message seen: ${health.lastAnyMessage || "none yet"}`,
    `Self-test: ${health.selfTest}`,
    `WhatsApp Web parts Pip uses: ${health.waParts || "not checked yet"}`,
    `Watchdog: ${health.watchdog || "all good"}${health.lastWatchdogCheck ? ` (last check ${health.lastWatchdogCheck})` : ""}`,
    `Claude: ${useApi ? "API key" : claude ? `Claude Code (${claude}) · ${warmCount()} ready and waiting` : "Claude Code NOT FOUND"}`,
    `Search index: ${index.count().toLocaleString()} messages${status.indexing ? ` (indexing ${status.indexing.done}/${status.indexing.total})` : ""}`,
    `Plan usage (est.): session ~${Math.round(s.session.pct * 100)}%, week ~${Math.round(s.week.pct * 100)}%`,
    `Chat mode: ${chatMode()}`,
    `Gmail: only when you ask · ${status.mail || "not checked yet"}`,
    `Laptop jobs running: ${status.jobsRunning || 0}`,
    `Mistakes kept to learn from: ${(() => { const f = listFeedback(); const auto = f.filter((e) => e.auto).length; return `${f.length}${auto ? ` (${auto} I noticed myself)` : ""}`; })()}`,
  ].join("\n");
}
