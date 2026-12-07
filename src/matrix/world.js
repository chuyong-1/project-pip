// Imported first in the simulation child, before the guard captures sendMessage.
import { EventEmitter } from "node:events";
import pkg from "whatsapp-web.js";

const localWorld = Symbol("Matrix world");
let currentWorld = { sent: [] };
let installed = false;
let sequence = 0;

function messageId(chatId, fromMe, prefix) {
  const id = prefix + (++sequence).toString(16);
  return { id, remote: chatId, fromMe, _serialized: `${fromMe}_${chatId}_${id}` };
}

async function recordSend(chatId, content, options = {}) {
  const world = this[localWorld] || currentWorld;
  const at = world.clock?.now() ?? Date.now();
  world.sent.push({ chatId, content, options, at });
  const id = messageId(chatId, true, "3EB0");
  const body = typeof content === "string" ? content : options.caption || "";
  if (!world.makeMessage) return { id, fromMe: true, to: chatId, body, timestamp: Math.floor(at / 1000) };
  const mediaType = content?.mimetype?.split("/")[0];
  const type = typeof content === "string" ? "chat" : ["image", "audio", "video"].includes(mediaType) ? mediaType : "document";
  return world.makeMessage({ chat: chatId, fromMe: true, body, caption: options.caption, type }, id);
}

export function installSendRecorder() {
  if (installed) return; // A later call must leave the guard's blocked method in place.
  if (pkg.Client.prototype.sendMessage.name === "blocked") throw new Error("Install the Matrix recorder before the WhatsApp guard");
  pkg.Client.prototype.sendMessage = recordSend;
  installed = true;
}

// The guard logs synchronously before returning its rejected Promise. Capture that
// line for the object's own world and restore the console before control returns.
function callBlocked(blocked, method, receiver, args) {
  const previous = console.error;
  console.error = (...line) => {
    if (typeof line[0] === "string" && line[0].startsWith("Blocked WhatsApp action ")) blocked.push(line[0]);
    else previous.apply(console, line);
  };
  try {
    return method.apply(receiver, args);
  } finally {
    console.error = previous;
  }
}

// Let attempted writes hit the real guard, even on objects made before enforceRules().
// Never expose a library method that can reach WhatsApp or start a browser.
function guarded(fake, prototype, blocked) {
  return new Proxy(fake, {
    get(target, key, receiver) {
      if (key in target) return Reflect.get(target, key, receiver);
      const method = prototype[key];
      if (method === recordSend) return method;
      if (method?.name === "blocked") return (...args) => callBlocked(blocked, method, receiver, args);
    },
  });
}

function makeClock(start) {
  let time = new Date(start).getTime();
  const now = () => time;
  let originalDate;
  return {
    now,
    advance(ms) { time += ms; },
    install() {
      if (originalDate) return;
      originalDate = globalThis.Date;
      globalThis.Date = new Proxy(originalDate, {
        apply: () => new originalDate(time).toString(),
        construct: (target, args, ctor) => Reflect.construct(target, args.length ? args : [time], ctor),
        get: (target, key) => key === "now" ? now : Reflect.get(target, key),
      });
    },
    uninstall() {
      if (!originalDate) return;
      globalThis.Date = originalDate;
      originalDate = undefined;
    },
  };
}

export function makeWorld({ owner, contacts = [], groups = [], now = Date.now() }) {
  const blocked = [];
  const clock = makeClock(now);
  const chats = new Map();
  const people = new Map();
  const histories = new Map();
  const nameOf = (id) => chats.get(id)?.name || id;

  function addChat(id, name, participants) {
    const history = [];
    histories.set(id, history);
    const chat = guarded({
      id: { _serialized: id }, name, isGroup: Boolean(participants), participants,
      async fetchMessages({ limit = Infinity, fromMe } = {}) {
        const matching = fromMe === undefined ? history : history.filter((msg) => msg.fromMe === fromMe);
        return limit > 0 ? matching.slice(-limit) : [];
      },
    }, participants ? pkg.GroupChat.prototype : pkg.PrivateChat.prototype, blocked);
    chats.set(id, chat);
  }
  for (const { id, name } of [owner, ...contacts]) {
    people.set(id, guarded({ id: { _serialized: id }, name, pushname: name }, pkg.Contact.prototype, blocked));
    addChat(id, name);
  }
  for (const { id, name, members } of groups) {
    const participants = members.map((member) => ({ id: { _serialized: member.id ?? member } }));
    addChat(id, name, participants);
  }

  let pageTouches = 0;
  const client = guarded(Object.assign(new EventEmitter(), {
    info: { wid: { _serialized: owner.id }, pushname: owner.name },
    async getChatById(id) { return chats.get(id); },
    async getChats() { return [...chats.values()]; },
    async getContactById(id) { return people.get(id); },
    pupPage: { async evaluate() { pageTouches++; throw new Error("not in the Matrix"); } },
  }), pkg.Client.prototype, blocked);

  function makeMessage({ chat, from, body = "", fromMe = (from ?? chat) === owner.id, forwarded = false, type = "chat", author, caption, quoted }, id) {
    const group = chats.get(chat)?.isGroup;
    const sender = fromMe ? owner.id : chat;
    const participant = group ? author ?? (fromMe ? owner.id : from) : author;
    const message = guarded({
      id: id ?? messageId(chat, fromMe, "3A"), from: sender, to: fromMe ? chat : owner.id, fromMe,
      body, type, timestamp: Math.floor(clock.now() / 1000), isForwarded: forwarded,
      hasMedia: ["image", "video", "audio", "ptt", "sticker", "document"].includes(type),
      author: participant, _data: { notifyName: nameOf(participant || sender), caption },
      hasQuotedMsg: Boolean(quoted), async getQuotedMessage() { return quoted; },
      getChat: () => client.getChatById(chat), getContact: () => client.getContactById(participant || sender),
    }, pkg.Message.prototype, blocked);
    histories.get(chat)?.push(message);
    return message;
  }

  currentWorld = { sent: [], clock, makeMessage };
  client[localWorld] = currentWorld;
  return {
    client, chats, sent: currentWorld.sent, blocked, clock, msg: (input) => makeMessage(input), selfChat: owner.id, nameOf,
    get soloGroups() {
      return new Set([...chats.keys()].filter((id) => {
        const members = chats.get(id).participants;
        return members?.length === 1 && members[0].id._serialized === owner.id;
      }));
    },
    get pageTouches() { return pageTouches; },
  };
}
