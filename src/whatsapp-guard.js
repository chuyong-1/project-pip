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

// `draft` must come from the drafts store with status "approved", set only by the owner's own action.
export async function sendApprovedDraft(client, draft) {
  if (!draft || draft.status !== "approved" || !draft.chatId || !draft.approvedText) {
    throw new Error("Blocked: draft has not been approved by you");
  }
  if (draft.approvedText !== draft.text) throw new Error("Blocked: draft changed after approval");
  return send(client, draft.chatId, draft.text);
}
