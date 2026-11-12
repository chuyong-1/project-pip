// HARD RULES (see CLAUDE.md):
//  - Only the owner's own "Message yourself" chat may be written to without asking.
//  - Anyone else only gets a message after the owner approves that exact draft.
//  - Everything else that changes WhatsApp (react, forward, delete, edit, mark seen, archive, status, groups...) is blocked.
// All whatsapp-web.js write methods are switched off here. The only way to send is through
// sendToSelf() and sendApprovedDraft() below, which call the original sendMessage after checking the rules.
import pkg from "whatsapp-web.js";

const READ_ONLY = /^(_|get|fetch|reload|download|is|search|serialize|toJSON)/;
// setDeviceName is called by the library at startup; it only relabels the local browser and is a no-op without options.
const CLIENT_LIFECYCLE = new Set(["constructor", "inject", "initialize", "attachEventListeners", "initWebVersionCache", "destroy", "setDeviceName"]);
const originalSendMessage = pkg.Client.prototype.sendMessage;
const originalDelete = pkg.Message.prototype.delete; // used ONLY by deleteSessionTexts and deleteOldPipTexts below

function lock(cls, allowExtra = new Set()) {
  if (!cls?.prototype) return;
  for (const name of Object.getOwnPropertyNames(cls.prototype)) {
    if (name === "constructor" || allowExtra.has(name) || READ_ONLY.test(name)) continue;
    const desc = Object.getOwnPropertyDescriptor(cls.prototype, name);
    if (typeof desc?.value !== "function") continue;
    cls.prototype[name] = function blocked() {
      const msg = `Blocked WhatsApp action "${cls.name}.${name}" (not allowed by the hard rules)`;
      console.error(msg);
      return Promise.reject(new Error(msg));
    };
  }
}

export function enforceRules() {
  lock(pkg.Client, CLIENT_LIFECYCLE);
  for (const name of ["Message", "Chat", "PrivateChat", "GroupChat", "Channel", "Contact", "PrivateContact", "BusinessContact", "Broadcast", "Poll", "ScheduledEvent"]) {
    lock(pkg[name]);
  }
  assertLocked();
}

// Fails at startup if a library update ever un-blocks a write method.
function assertLocked() {
  const checks = {
    Client: ["sendMessage", "sendSeen", "sendReaction", "setStatus", "archiveChat", "createGroup", "logout", "markChatUnread"],
    Message: ["reply", "react", "forward", "delete", "edit", "star", "pin"],
    Chat: ["sendMessage", "sendSeen", "archive", "delete", "markUnread", "clearMessages"],
  };
  for (const [cls, methods] of Object.entries(checks)) {
    for (const m of methods) {
      if (pkg[cls].prototype[m]?.name !== "blocked") throw new Error(`Hard-rule guard failed: ${cls}.${m} is not blocked`);
    }
  }
}

// ---- the only two ways to send ----

const selfChats = new Set(); // the owner's own chat id(s), learned at login and from their self-chat messages

export function registerSelfChat(id) {
  if (id) selfChats.add(id);
}

export function isSelfChat(id) {
  return selfChats.has(id);
}

const send = (client, chatId, content, options = {}) =>
  originalSendMessage.call(client, chatId, content, { ...options, sendSeen: false }); // never mark chats as read

export async function sendToSelf(client, chatId, content, options) {
  if (!isSelfChat(chatId)) throw new Error("Blocked: sendToSelf only writes to your own chat");
  return send(client, chatId, content, options);
}

// ---- solo groups: extra chats with yourself (owner's choice, 2026-11-11: "Yes, solo groups") ----
// WhatsApp has only one "Message yourself" chat. A group where the owner is the ONLY member works as another one.
// Whether a group is solo is checked live, here, every time: when a message arrives and again right before a reply
// goes out. The moment anyone else is in the group it is an ordinary group again (read-only data, no replies).
const bare = (id) => String(id?._serialized || id || "").replace(/:\d+(?=@)/, "");

// Pure: every member is one of the owner's own ids (phone-number id or hidden LID), and there is at least one.
export function onlyOwner(memberIds, ownerIds = selfChats) {
  const members = (memberIds || []).map(bare).filter(Boolean);
  return members.length > 0 && members.every((m) => ownerIds.has(m) && !m.endsWith("@g.us"));
}

// → { solo, name }. Any doubt (not a group, can't read the members, WhatsApp error) counts as NOT solo.
export async function soloGroup(client, chatId) {
  try {
    if (!String(chatId).endsWith("@g.us")) return { solo: false, name: null };
    const chat = await client.getChatById(chatId); // read-only
    if (!chat?.isGroup || !Array.isArray(chat.participants)) return { solo: false, name: chat?.name || null };
    return { solo: onlyOwner(chat.participants.map((p) => p.id)), name: chat.name || null };
  } catch {
    return { solo: false, name: null };
  }
}

// A reply into a solo group. Re-checked at this very moment; throws if anyone else is in the group now.
export async function sendToSoloGroup(client, chatId, content, options) {
  if (!(await soloGroup(client, chatId)).solo) throw new Error("Blocked: that group isn't only you any more");
  return send(client, chatId, content, options);
}

// ---- the ways to delete (owner's requests, 2026-11-09 and 2026-11-13): only these two functions ----
// When the owner starts a fresh chat (/new), the texts of the session that just ended are removed from their own
// "Message yourself" chat so it doesn't fill up (the session is saved on the laptop first, for /resume). Every
// message is re-checked here before it goes: it must be in the owner's self-chat, sent from the owner's own account,
// a plain text message (never a photo, file or voice note), not forwarded and not starred, and on the list of ids Pip
// recorded during that session. "Delete for me", so no "message deleted" placeholders are left. Nothing else can
// delete anything.
// The one check every delete goes through: in the owner's self-chat, sent from the owner's own account, a plain text
// message (never a photo, file or voice note), not forwarded and not starred.
const norm = (id) => String(id || "").replace(/:\d+(?=@)/, ""); // same rule as chatIdOf in ctx.js: device suffixes dropped
function deletable(msg) {
  const remote = typeof msg?.id?.remote === "object" ? msg.id.remote?._serialized : msg?.id?.remote;
  const inSelfChat = isSelfChat(norm(remote || msg?.to));
  return Boolean(msg && msg.fromMe && inSelfChat && msg.type === "chat" && !msg.hasMedia && !msg.isStarred && !(msg.isForwarded || msg._data?.isForwarded));
}

export async function deleteSessionTexts(client, ids, { pauseMs = 150, deleteFn = originalDelete } = {}) {
  let deleted = 0;
  let skipped = 0;
  for (const id of ids) {
    try {
      const msg = await client.getMessageById(id);
      if (!deletable(msg)) {
        skipped++;
        continue;
      }
      await deleteFn.call(msg, false); // false = delete for me (tests pass a recorder instead)
      deleted++;
      if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
    } catch {
      skipped++;
    }
  }
  return { deleted, skipped };
}

// ---- the second delete (owner's request, 2026-11-13: "deletes old messages sent by pip on whatsapp chat to clear its
// own chat"; only after their yes on /clear whatsapp) ----
// Pip's own texts in the owner's self-chat that are older than `olderThanSec` and start with Pip's mark, found by
// reading the chat, so it also reaches texts the session list lost (a restart, more than 3000, an old session). Same
// per-message check as above, plus "starts with Pip's mark and has a WhatsApp Web message id": the owner's own typed messages are never touched.
export async function deleteOldPipTexts(client, chatId, { mark, olderThanSec = 86400, limit = 5000, pauseMs = 150, nowSec = Date.now() / 1000, deleteFn = originalDelete } = {}) {
  if (!mark) throw new Error("Blocked: deleteOldPipTexts needs Pip's mark");
  if (!isSelfChat(norm(chatId))) throw new Error("Blocked: deleteOldPipTexts only works in your own chat");
  const chat = await client.getChatById(chatId); // read-only
  const msgs = await chat.fetchMessages({ limit }); // read-only
  let deleted = 0;
  let skipped = 0;
  for (const msg of msgs) {
    try {
      const old = Number(msg?.timestamp) > 0 && nowSec - Number(msg.timestamp) >= olderThanSec;
      // Pip's own sends: its mark AND an id made by WhatsApp Web ("3EB0…", which Pip's sends have). A text the owner typed on
      // their phone, even one starting with the same mark, has another kind of id and is kept (fails safe: no match, no delete).
      const pips = typeof msg?.body === "string" && msg.body.startsWith(mark) && /^[^_]*_[^_]*_3EB0/i.test(String(msg?.id?._serialized || ""));
      if (!old || !pips || !deletable(msg)) {
        skipped++;
        continue;
      }
      await deleteFn.call(msg, false);
      deleted++;
      if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
    } catch {
      skipped++;
    }
  }
  return { deleted, skipped };
}

// `draft` must come from the drafts store with status "approved", set only by the owner's own action.
export async function sendApprovedDraft(client, draft) {
  if (!draft || draft.status !== "approved" || !draft.chatId || !draft.approvedText) {
    throw new Error("Blocked: draft has not been approved by you");
  }
  if (draft.approvedText !== draft.text) throw new Error("Blocked: draft changed after approval");
  return send(client, draft.chatId, draft.text);
}
