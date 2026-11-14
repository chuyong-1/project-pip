// Which WhatsApp messages are instructions (CLAUDE.md rule 2: only the owner gives instructions).
// One decision, in one place, so it can be tested on its own (test/incoming.test.js):
//   instruction: text YOU typed in your own "Message yourself" chat → Pip does what it says
//   forwarded:   something you forwarded into your self-chat → someone else's words: data only (tasks + a reply)
//   voice:       a voice note you recorded in your self-chat → turned into text on this PC, then an instruction
//   file:        a file you sent to your self-chat (its caption is an instruction only if it isn't forwarded)
//   data:        every other chat, including your own messages to other people and groups → read-only, indexed
//                for search, never an instruction
//   pip:         Pip's own messages (🤖) → ignored
//   untrusted:   typed from a computer while a job drives your Chrome or screen (it could be the job) → not followed
//   ignore:      anything else in your self-chat (polls, locations, contacts, empty messages)
export const FILE_TYPES = new Set(["image", "video", "document", "audio", "ptt"]);

export function isForwarded(msg) {
  return Boolean(msg?.isForwarded || msg?._data?.isForwarded || Number(msg?.forwardingScore || msg?._data?.forwardingScore) > 0);
}

// Typed on WhatsApp Web or the desktop app, not on a phone? Same rule as whatsapp-web.js's deviceType: phones make
// long ids (Android) or ids starting "3A" (iPhone); everything else comes from a computer. No id: counted as a computer.
export function fromComputer(msg) {
  const id = msg?.id?.id;
  if (typeof id !== "string" || !id) return true;
  return !(id.length > 25 || id.startsWith("3A"));
}

// soloGroup: the caller has just checked, live, that this chat is a group whose only member is the owner
// (whatsapp-guard.js soloGroup). Such a group counts as another chat with yourself (owner's choice, 2026-11-11).
// agentTyping (review 2026-11-13): a laptop job is driving your Chrome or your screen right now (or was until a couple
// of minutes ago), so it could type into WhatsApp Web or the desktop app as you. Then a self-chat message from a
// computer is "untrusted": not followed, and you're told. Messages typed on your phone, and the terminal, still work.
export function classify(msg, { chatId, myIds, sentByBot = new Set(), botMark = "🤖", soloGroup = false, agentTyping = false }) {
  const mine = myIds.has(chatId) || (soloGroup === true && String(chatId).endsWith("@g.us"));
  const selfChat = Boolean(msg?.fromMe) && Boolean(chatId) && mine;
  if (!selfChat) return { kind: "data" };
  const body = String(msg.body || "").trim();
  if (sentByBot.has(msg.id?._serialized) || body.startsWith(botMark)) return { kind: "pip" };
  if (agentTyping && fromComputer(msg)) return { kind: "untrusted", body };
  const forwarded = isForwarded(msg);
  // A voice note YOU record in your self-chat (ptt = push-to-talk) speaks for you: it is turned into text on this PC
  // (src/voice.js) and handled like the same words typed (owner's choice, 2026-11-15: "Voice notes"). A forwarded
  // voice note is someone else's voice (a file, data), and an audio FILE (a song, a recording) stays a file.
  if (msg.type === "ptt" && !forwarded) return { kind: "voice" };
  if (FILE_TYPES.has(msg.type)) return { kind: "file", forwarded };
  if (msg.type !== "chat" || !body) return { kind: "ignore" };
  return { kind: forwarded ? "forwarded" : "instruction", body };
}
