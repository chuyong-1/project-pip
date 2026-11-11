// Which WhatsApp messages are instructions (CLAUDE.md rule 2: only the owner gives instructions).
// One decision, in one place, so it can be tested on its own (test/incoming.test.js):
//   instruction: text YOU typed in your own "Message yourself" chat → Pip does what it says
//   forwarded:   something you forwarded into your self-chat → someone else's words: data only (tasks + a reply)
//   file:        a file you sent to your self-chat (its caption is an instruction only if it isn't forwarded)
//   data:        every other chat, including your own messages to other people and groups → read-only, indexed
//                for search, never an instruction
//   pip:         Pip's own messages (🤖) → ignored
//   ignore:      anything else in your self-chat (polls, locations, contacts, empty messages)
export const FILE_TYPES = new Set(["image", "video", "document", "audio", "ptt"]);

export function isForwarded(msg) {
  return Boolean(msg?.isForwarded || msg?._data?.isForwarded || Number(msg?.forwardingScore || msg?._data?.forwardingScore) > 0);
}

// soloGroup: the caller has just checked, live, that this chat is a group whose only member is the owner
// (whatsapp-guard.js soloGroup). Such a group counts as another chat with yourself (owner's choice, 2026-11-11).
export function classify(msg, { chatId, myIds, sentByBot = new Set(), botMark = "🤖", soloGroup = false }) {
  const mine = myIds.has(chatId) || (soloGroup === true && String(chatId).endsWith("@g.us"));
  const selfChat = Boolean(msg?.fromMe) && Boolean(chatId) && mine;
  if (!selfChat) return { kind: "data" };
  const body = String(msg.body || "").trim();
  if (sentByBot.has(msg.id?._serialized) || body.startsWith(botMark)) return { kind: "pip" };
  const forwarded = isForwarded(msg);
  if (FILE_TYPES.has(msg.type)) return { kind: "file", forwarded };
  if (msg.type !== "chat" || !body) return { kind: "ignore" };
  return { kind: forwarded ? "forwarded" : "instruction", body };
}
