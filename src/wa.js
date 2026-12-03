// WhatsApp side: writing to YOUR self-chat only, sending/downloading files, who-am-I, and indexing chats (read-only).
import pkg from "whatsapp-web.js";
import * as index from "./messages.js";
import * as store from "./store.js";
import { registerSelfChat, isSelfChat, sendToSelf, sendToSoloGroup } from "./whatsapp-guard.js";
import { flushOutbox } from "./outbox.js";
import { ctx, BOT_MARK, BACKFILL, BACKFILL_CHATS, status, changed, log, myIds, sentByBot, selfTests, health, normId } from "./ctx.js";

// ---- writing: only to yourself ----

// Returns true when the message went out. keep: "reminder" / "digest" / "job" — if it can't go out now (WhatsApp
// reconnecting or still starting, or the send failed), it waits in the outbox and goes out late (src/outbox.js).
export async function tellMe(text, { keep = null, meta = null } = {}) {
  if (status.whatsapp === "ready") {
    try {
      const msg = await sendToSelf(ctx.wa, ctx.selfChatId || ctx.myId, `${BOT_MARK} ${text}`);
      if (msg?.id?._serialized) {
        sentByBot.add(msg.id._serialized);
        store.addSessionMsg(msg.id._serialized); // cleared from WhatsApp when you start a fresh chat (/new)
      }
      return true;
    } catch (e) {
      log("Couldn't write to your self-chat:", e.message);
    }
  }
  if (keep) {
    store.addOutbox(keep, text, Date.now(), meta);
    log(`Kept a ${keep} message for later: WhatsApp is ${status.whatsapp === "ready" ? "connected but the send failed" : status.whatsapp}.`);
  }
  return false;
}

// A reply to something you typed in a solo group (a group with only you in it) goes back into that group; the guard
// checks again, right then, that you're still alone there. If not (or the send fails), it goes to your self-chat.
// Only direct replies go to a group: reminders, job updates and everything else always use your self-chat.
export async function replyWhere(chatId, text) {
  if (String(chatId).endsWith("@g.us") && status.whatsapp === "ready") {
    try {
      const msg = await sendToSoloGroup(ctx.wa, chatId, `${BOT_MARK} ${text}`);
      if (msg?.id?._serialized) sentByBot.add(msg.id._serialized);
      return true;
    } catch (e) {
      log("Couldn't reply in that group, using your self-chat:", e.message);
    }
  }
  return tellMe(text);
}

// Sends what the outbox kept, once WhatsApp is back.
export function deliverKept() {
  if (status.whatsapp !== "ready" || !store.loadOutbox().length) return Promise.resolve(0);
  return flushOutbox((text) => tellMe(text));
}

export async function pageDownload(messageId) {
  return ctx.wa.pupPage.evaluate(async (msgId) => {
    const steps = [];
    try {
      const C = window.require("WAWebCollections");
      const msg = C.Msg.get(msgId) || (await C.Msg.getMessagesById([msgId]))?.messages?.[0];
      if (!msg) return { error: "message not found", steps };
      steps.push(`stage=${msg.mediaData?.mediaStage} path=${Boolean(msg.directPath)}`);
      const qpl = { addAnnotations() { return this; }, addPoint() { return this; } };
      const fetchOnce = (type) =>
        window.require("WAWebDownloadManager").downloadManager.downloadAndMaybeDecrypt({
          directPath: msg.directPath,
          encFilehash: msg.encFilehash,
          filehash: msg.filehash,
          mediaKey: msg.mediaKey,
          mediaKeyTimestamp: msg.mediaKeyTimestamp,
          type,
          signal: new AbortController().signal,
          downloadQpl: qpl,
        });
      // A photo WhatsApp stored as a plain file ("Unexpected mimetype application/octet-stream for media type image",
      // seen 2026-11-10) downloads fine when asked for as a document.
      const fetchIt = async () => {
        try {
          return await fetchOnce(msg.type);
        } catch (e) {
          if (!/unexpected mimetype/i.test(String(e?.message || e)) || msg.type === "document") throw e;
          steps.push(`retrying ${msg.type} as a document`);
          return fetchOnce("document");
        }
      };
      let buf;
      try {
        buf = await fetchIt();
        steps.push("direct ok");
      } catch (e) {
        steps.push(`direct failed: ${String(e?.message || e).slice(0, 120)}`);
        try {
          await msg.downloadMedia({ downloadEvenIfExpensive: true, rmrReason: 1, isUserInitiated: true });
          steps.push(`resolved stage=${msg.mediaData?.mediaStage}`);
        } catch (e2) {
          steps.push(`resolve failed: ${String(e2?.message || e2).slice(0, 120)}`);
        }
        buf = await fetchIt();
        steps.push("download after resolve ok");
      }
      return { data: await window.WWebJS.arrayBufferToBase64Async(buf), mimetype: msg.mimetype, filename: msg.filename, steps };
    } catch (e) {
      return { error: String(e?.message || e).slice(0, 200), steps };
    }
  }, messageId);
}

export async function downloadMessageMedia(messageId) {
  const r = await pageDownload(messageId);
  if (r?.data) return { data: r.data, mimetype: r.mimetype || "application/octet-stream", filename: r.filename || null };
  log(`Download failed for ${messageId}: ${r?.error} · steps: ${(r?.steps || []).join(" → ")}`);
  throw new Error(/expired|404|410|not found/i.test(String(r?.error)) ? "WhatsApp no longer has that file (it may have expired)" : `download failed (${r?.error || "unknown"})`);
}

// "download the ML handout and put it in Documents/College" — or the file you just sent to your self-chat ("ATTACHED").

// ---- sending pictures/files to your self-chat ----

// The fix for "Data passed to getter must include an id property": the library builds the outgoing message as
// { id: newKey, ..., ...mediaDetails, ...mediaDetails.toJSON() }, and current WhatsApp Web media details carry an
// empty `id`, which overwrites the message id. We hand the library a clean copy without `id` (or empty fields).
// Only affects how OUR outgoing files are built; installed once per WhatsApp Web page load.
export function installMediaFix() {
  if (window.__pipMediaFix) return "already";
  const original = window.WWebJS?.processMediaData;
  if (typeof original !== "function") return "processMediaData not found";
  window.WWebJS.processMediaData = async (...args) => {
    const details = await original(...args);
    const json = typeof details?.toJSON === "function" ? details.toJSON() : { ...details };
    const clean = {};
    for (const [k, v] of Object.entries(json)) if (k !== "id" && v !== undefined) clean[k] = v;
    return clean;
  };
  window.__pipMediaFix = true;
  return "installed";
}

export async function sendMediaToMe(media, caption, asDocument) {
  // A downloaded chat file comes as a plain { data, mimetype, filename }. The library only treats real MessageMedia as
  // a file; anything else it sends as text, which broke with "e.replace is not a function" (real miss, 2026-11-10).
  if (!(media instanceof pkg.MessageMedia)) media = new pkg.MessageMedia(media.mimetype || "application/octet-stream", media.data, media.filename || null);
  try {
    const r = await ctx.wa.pupPage.evaluate(installMediaFix);
    if (r !== "already") log(`Media fix: ${r}`);
  } catch (e) {
    log("Couldn't install the media fix:", e?.message || e);
  }
  const attempt = async (doc) => {
    const sent = await sendToSelf(ctx.wa, ctx.selfChatId || ctx.myId, media, { sendMediaAsDocument: doc, caption: `${BOT_MARK} ${caption}` });
    if (sent?.id?._serialized) sentByBot.add(sent.id._serialized);
    return sent;
  };
  try {
    return await attempt(asDocument);
  } catch (e) {
    log(`Sending ${asDocument ? "file" : "photo"} failed: ${String(e?.message || e).split("\n")[0]}`);
    if (asDocument) throw e;
    log("Retrying as a document…");
    return attempt(true); // a photo that won't go through as a photo often goes through as a file
  }
}


// ---- early warning: is WhatsApp Web still built the way Pip expects? ----
// Pip uses some of WhatsApp Web's own hidden parts (downloads, the chat list, loading older messages, your ids).
// When WhatsApp updates its site, one can vanish and a feature breaks quietly (2026-11-10: photo downloads). This
// checks they're all still there (read-only: it only looks), so you hear about it before you hit the error.
export const WA_PARTS = {
  "WAWebCollections.Chat": "reading your chats",
  "WAWebCollections.Msg": "finding messages and files",
  "WAWebDownloadManager.downloadManager.downloadAndMaybeDecrypt": "downloading files people sent",
  "WAWebChatLoadMessages.loadEarlierMsgs": "searching further back in a chat",
  "WAWebUserPrefsMeUser.getMaybeMePnUser": "knowing which chat is your own",
  "WAWebUserPrefsMeUser.getMaybeMeLidUser": "knowing which chat is your own",
  "WWebJS.processMediaData": "sending files and screenshots to you",
};
export function checkPartsInPage(paths) {
  const missing = [];
  for (const p of paths) {
    const [mod, ...rest] = p.split(".");
    try {
      let v = mod === "WWebJS" ? window.WWebJS : window.require(mod);
      for (const k of rest) v = v?.[k];
      if (v === undefined || v === null) missing.push(p);
    } catch {
      missing.push(p);
    }
  }
  return missing;
}
export async function checkWhatsAppParts() {
  const missing = await ctx.wa.pupPage.evaluate(checkPartsInPage, Object.keys(WA_PARTS));
  return { missing, broken: [...new Set(missing.map((p) => WA_PARTS[p]))] };
}

// ---- who am I? (phone-number id + hidden LID) ----

export async function learnMyIds() {
  myIds.clear();
  myIds.add(ctx.myId);
  try {
    const ids = await ctx.wa.pupPage.evaluate(() => {
      const U = window.require("WAWebUserPrefsMeUser");
      const C = window.require("WAWebCollections");
      const pn = U.getMaybeMePnUser?.()?._serialized || null;
      const lid = U.getMaybeMeLidUser?.()?._serialized || null;
      const has = (id) => Boolean(id && C.Chat.get(id));
      return { pn, lid, lidChat: has(lid), pnChat: has(pn) };
    });
    for (const id of [ids.pn, ids.lid]) if (id) myIds.add(normId(id));
    // Reply into the chat WhatsApp actually shows as "Message yourself".
    ctx.selfChatId = ids.lid && ids.lidChat ? normId(ids.lid) : ids.pn && ids.pnChat ? normId(ids.pn) : ctx.myId;
  } catch (e) {
    log("Couldn't read my WhatsApp ids:", e?.message || e);
    ctx.selfChatId = ctx.myId;
  }
  for (const id of myIds) registerSelfChat(id);
  index.hideChats([...myIds]); // your self-chat (Pip's own replies) doesn't belong in search results
}

// Sends a harmless test message to your self-chat and checks that Pip sees it as your self-chat.
export async function selfTest() {
  if (status.whatsapp !== "ready") return "WhatsApp isn't connected.";
  health.selfTest = "running…";
  // Matched by its unique text (the "message created" event can arrive before sendMessage returns the id).
  const token = `🧪 Pip self-test ${Date.now().toString(36)} (you can ignore this)`;
  selfTests.add(token);
  await sendToSelf(ctx.wa, ctx.selfChatId, token);
  return "🧪 Self-test sent. Check */doctor* in a few seconds.";
}


// ---- index recent messages from your chats (read-only) ----

export async function readChatList() {
  return ctx.wa.pupPage.evaluate(() => {
    const C = window.require("WAWebCollections");
    return C.Chat.getModelsArray()
      .map((chat) => {
        const id = chat.id._serialized;
        let name = id.split("@")[0];
        try {
          name = chat.formattedTitle || chat.name || chat.contact?.formattedName || chat.contact?.pushname || name;
        } catch {}
        return { id, name, isGroup: id.endsWith("@g.us"), t: chat.t || 0 };
      })
      .sort((a, b) => b.t - a.t);
  });
}

// Loads the last `limit` messages of one chat, the same way WhatsApp Web scrolls up. Changes nothing.
export async function readChatMessages(chatId, limit) {
  return ctx.wa.pupPage.evaluate(
    async (chatId, limit) => {
      const MEDIA = ["image", "video", "document", "audio", "ptt", "sticker"];
      const chat = window.require("WAWebCollections").Chat.get(chatId);
      if (!chat) return [];
      const keep = (m) => !m.isNotification;
      let msgs = chat.msgs.getModelsArray().filter(keep);
      for (let i = 0; msgs.length < limit && i < Math.ceil(limit / 30) + 3; i++) {
        const loaded = await window.require("WAWebChatLoadMessages").loadEarlierMsgs({ chat });
        if (!loaded || !loaded.length) break;
        msgs = [...loaded.filter(keep), ...msgs];
      }
      return msgs.slice(-limit).map((m) => {
        let s = m;
        try {
          s = m.serialize ? m.serialize() : m; // same as the library's getMessageModel
        } catch {}
        const id = s.id?._serialized || (typeof s.id?.toString === "function" ? s.id.toString() : null);
        return {
          id: typeof id === "string" && id !== "[object Object]" ? id : null,
          body: s.type === "chat" ? s.body : s.caption || "",
          t: s.t,
          fromMe: Boolean(s.id?.fromMe),
          type: s.type,
          filename: s.filename || null,
          mimetype: s.mimetype || null,
          notifyName: s.notifyName || null,
          author: s.author?._serialized || null,
          hasMedia: MEDIA.includes(s.type),
        };
      });
    },
    chatId,
    limit,
  );
}

// The library's own (read-only) Chat.fetchMessages, called without building a full Chat object.
export async function fetchWithLibrary(chatId, limit) {
  const msgs = await pkg.Chat.prototype.fetchMessages.call({ id: { _serialized: chatId }, client: ctx.wa }, { limit });
  return msgs.map((m) => ({
    id: m.id._serialized,
    body: m.type === "chat" ? m.body : m.body || m._data?.caption || "",
    t: m.timestamp,
    fromMe: m.fromMe,
    type: m.type,
    filename: m._data?.filename || null,
    mimetype: m._data?.mimetype || null,
    notifyName: m._data?.notifyName || null,
    author: m.author || null,
    hasMedia: m.hasMedia,
  }));
}

export async function backfill(attempt = 1) {
  // WhatsApp keeps syncing for a bit after login, so give it time first and retry on failure.
  await new Promise((r) => setTimeout(r, attempt === 1 ? 15_000 : 60_000));
  try {
    const chats = await readChatList();
    chats.forEach(index.rememberChat);
    const todo = chats.filter((c) => !isSelfChat(c.id)).slice(0, BACKFILL_CHATS);
    status.indexing = { done: 0, total: todo.length };
    changed();
    if (BACKFILL > 0) {
      let fails = 0;
      for (const [i, chat] of todo.entries()) {
        try {
          let raws = (await readChatMessages(chat.id, BACKFILL)).filter((r) => r.id);
          if (!raws.length) raws = await fetchWithLibrary(chat.id, BACKFILL);
          let added = 0;
          for (const raw of raws) added += index.add(raw, chat) ? 1 : 0;
          // Counts only: a "Sample:" of the first message used to put other people's words in the log (2026-11-30).
          if (i < 3) log(`Indexing "${chat.name}": ${raws.length} loaded, ${added} new.`);
        } catch (e) {
          if (fails++ < 5) log(`Couldn't index ${chat.name}: ${e?.message || e}`);
        }
        status.indexing.done++;
        status.indexed = index.count();
        changed();
      }
    }
    log(`Indexed ${index.count()} messages from ${todo.length} chats.`);
  } catch (e) {
    log(`Indexing failed (attempt ${attempt}):`, e?.stack || e);
    status.indexing = null;
    changed();
    if (attempt < 4) backfill(attempt + 1);
    return;
  }
  status.indexing = null;
  changed();
}

// ---- keeping the search index current (read-only, no AI) ----

// Reads one chat LIVE from WhatsApp and adds anything new to the index. Returns its messages, oldest first.
export async function refreshChat(chat, limit = 50) {
  if (status.whatsapp !== "ready" || !chat?.id) return [];
  let raws = (await readChatMessages(chat.id, limit)).filter((r) => r.id);
  if (!raws.length) raws = await fetchWithLibrary(chat.id, limit).catch(() => []);
  let added = 0;
  for (const raw of raws) added += index.add(raw, chat) ? 1 : 0;
  if (added) {
    status.indexed = index.count();
    changed();
  }
  return raws;
}

// Every few minutes: catch up on chats that had activity since the last check.
let lastSync = Date.now() / 1000;
export async function syncActiveChats() {
  if (status.whatsapp !== "ready" || status.indexing) return 0;
  const since = lastSync - 60;
  lastSync = Date.now() / 1000;
  const chats = await readChatList();
  chats.forEach(index.rememberChat);
  const active = chats.filter((c) => c.t >= since && !isSelfChat(c.id)).slice(0, 40);
  const before = index.count();
  for (const c of active) await refreshChat(c, 30).catch((e) => console.log(`Couldn't update "${c.name}": ${e?.message || e}`));
  const added = index.count() - before;
  if (added) log(`Auto-update: ${added} new message(s) from ${active.length} chat(s).`);
  return added;
}

// Deep search: load further back in these chats (up to `limit` messages each) so older things become searchable.
export async function digDeeper(chats, limit = 400) {
  const before = index.count();
  for (const c of chats) await refreshChat(c, limit).catch((e) => console.log(`Couldn't dig further in "${c.name}": ${e?.message || e}`));
  return index.count() - before;
}

// The most recently active chats (for a deep search when no chat name was given).
export async function recentChats(n = 25) {
  const chats = await readChatList();
  chats.forEach(index.rememberChat);
  return chats.filter((c) => !isSelfChat(c.id)).slice(0, n);
}
