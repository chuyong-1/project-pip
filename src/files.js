// Finding WhatsApp files, downloading them, and saving them safely on the laptop.
import fs from "fs";
import os from "os";
import path from "path";
import * as store from "./store.js";
import * as index from "./messages.js";
import { here, FILES_DIR, changed, log } from "./ctx.js";
import { downloadMessageMedia, sendMediaToMe } from "./wa.js";
import { rememberPick, extOf } from "./picks.js";

// ---- saving WhatsApp files on the laptop (owner-approved: no yes needed, but safe limits) ----
// Only inside your user folder · never Pip's own folder, system or hidden folders · never overwrites · never runs it.

export const HOME = os.homedir();
export const OWN_FOLDER = path.resolve(here, "..");
export const FOLDER_ALIASES = { desktop: "Desktop", documents: "Documents", docs: "Documents", document: "Documents", downloads: "Downloads", download: "Downloads", pictures: "Pictures", photos: "Pictures", images: "Pictures", videos: "Videos", music: "Music" };
export const cleanName = (s) => String(s || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/^\.+/, "").trim().slice(0, 150) || "file";

export function resolveFolder(folder) {
  let f = String(folder || "").trim().replace(/^["'“”]+|["'“”.]+$/g, "");
  if (!f) f = "Downloads";
  let full;
  if (path.isAbsolute(f) || /^[a-z]:/i.test(f)) full = path.resolve(f);
  else {
    const parts = f.split(/[\\/]+/).filter(Boolean);
    const alias = FOLDER_ALIASES[parts[0].toLowerCase()];
    full = path.resolve(HOME, alias || parts[0], ...parts.slice(1));
  }
  const rel = path.relative(HOME, full);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("I can only save inside your user folder (Desktop, Documents, Downloads, …)");
  if (full.toLowerCase().startsWith(OWN_FOLDER.toLowerCase())) throw new Error("that's Pip's own folder");
  if (/(^|[\\/])(appdata|start menu|startup)([\\/]|$)/i.test(rel) || rel.split(/[\\/]/).some((p) => p.startsWith("."))) {
    throw new Error("that's a system or hidden folder");
  }
  return full;
}

export function uniquePath(dir, name) {
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  let target = path.join(dir, name);
  for (let i = 1; fs.existsSync(target); i++) target = path.join(dir, `${stem} (${i})${ext}`);
  return target;
}

export function mediaName(media, entry, wanted) {
  const ext = "." + ((media.mimetype || "").split("/")[1]?.split(";")[0] || "bin").replace("jpeg", "jpg");
  const original = entry?.filename || media.filename || `${entry?.type || "file"}-${entry?.ts || Date.now()}${ext}`;
  if (!wanted) return cleanName(original);
  const w = cleanName(wanted);
  return path.extname(w) ? w : w + (path.extname(original) || ext);
}

export function saveBuffer(buffer, name, folder) {
  const dir = resolveFolder(folder);
  fs.mkdirSync(dir, { recursive: true });
  const target = uniquePath(dir, cleanName(name));
  fs.writeFileSync(target, buffer, { flag: "wx" }); // "wx" = fail rather than overwrite
  return target;
}

// Downloads a message's file. The library's downloadMedia() breaks on the current WhatsApp Web (its "resolve" step
// throws), so we go straight to WhatsApp Web's download-and-decrypt; the resolve step is only a fallback. Read-only.

// Where this kind of file went (".pdf" → "Documents/College"), so next time "same" puts it there (src/picks.js).
function rememberFolder(target, folder) {
  const ext = extOf(target);
  if (ext && folder) rememberPick("folder", ext, { folder: String(folder) });
}

// Files you sent together wait in line: the newest is "the file you just sent" (state.attachment), the older ones
// wait in state.moreAttachments instead of being thrown away, and come up one by one as each is saved.
export function addAttachment(state, att) {
  if (state.attachment) state.moreAttachments = [...(state.moreAttachments || []), state.attachment];
  state.attachment = att;
}

// The current file is gone: the next waiting one (newest first) takes its place. Files that vanished are skipped.
export function promoteWaiting(state) {
  const waiting = state.moreAttachments || [];
  state.attachment = undefined;
  while (waiting.length && !state.attachment) {
    const next = waiting.pop();
    if (fs.existsSync(next.path)) state.attachment = next;
  }
  if (!state.attachment) delete state.attachment;
  if (waiting.length) state.moreAttachments = waiting;
  else delete state.moreAttachments;
}

export async function saveFile(query, folder, filename = null) {
  try {
    if (/^attached$/i.test(String(query).trim())) {
      const att = store.loadState().attachment;
      if (!att || !fs.existsSync(att.path)) return "📥 I don't have a file from you waiting. Send it to your chat first.";
      const target = saveBuffer(fs.readFileSync(att.path), filename ? mediaName({ mimetype: att.mimetype }, { filename: att.name }, filename) : att.name, folder);
      fs.rmSync(att.path, { force: true });
      const state = store.loadState();
      delete state.attachment;
      promoteWaiting(state);
      store.saveState(state);
      rememberFolder(target, folder);
      changed();
      const more = (state.attachment ? 1 : 0) + (state.moreAttachments?.length || 0);
      return `💾 Saved *${path.basename(target)}* to\n${target}${more ? `\n📥 ${more} more file${more === 1 ? "" : "s"} from you waiting (next: *${state.attachment.name}*).` : ""}`;
    }
    const hits = index.findFiles(query, 5);
    if (!hits.length) return `📎 No file matching “${query}” in your chats.`;
    const { entry: best, media } = await downloadFirst(hits);
    const target = saveBuffer(Buffer.from(media.data, "base64"), mediaName(media, best, filename), folder);
    const others = hits.filter((m) => m !== best).map((m, i) => `${i + 2}. ${m.filename || m.type} · ${m.chatName}`).join("\n");
    rememberFolder(target, folder);
    changed();
    return `💾 Saved *${path.basename(target)}* (from ${best.chatName}) to\n${target}${others ? `\nNot the right one? Other matches:\n${others}` : ""}`;
  } catch (e) {
    log("Save file failed:", e?.stack || e);
    return `⚠️ Couldn't save that: ${e.message}`;
  }
}

// A file YOU sent to your self-chat: keep it in data/inbox until you say where it goes.
// Caption = your instruction ("save to Desktop/mario"). Forwarded files: the caption is someone else's → just ask.

// What to call a file in a message ("aim3140 handout.pdf", or "the image from Ml_Lab_proj" when it has no name).
export const fileLabel = (e) => e.filename || `the ${e.type === "ptt" ? "voice note" : e.type || "file"} from ${e.chatName}`;

// Downloads the first of these chat files that WhatsApp still gives us. A file that won't download (expired, or a
// photo WhatsApp mislabels) is skipped for the next match instead of failing the whole request (real miss,
// 2026-11-10: the ML handout request stopped at a photo that wouldn't download). → { entry, media, skipped }
export async function downloadFirst(entries, max = 3, download = downloadMessageMedia) {
  const skipped = [];
  let lastErr = null;
  for (const entry of entries.slice(0, max)) {
    try {
      return { entry, media: await download(entry.id), skipped };
    } catch (e) {
      lastErr = e;
      skipped.push(entry);
      log(`Skipping ${fileLabel(entry)}: ${e.message}`);
    }
  }
  throw lastErr || new Error("no file to download");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A file you sent to your self-chat, downloaded with a few tries and a short wait between them (real miss,
// 2026-11-11: 20 photos sent at once all failed once with "r: r" from WhatsApp Web, and nothing was retried). The
// library's downloadMedia() is tried first, then Pip's own download straight through WhatsApp Web. Throws the last
// error when every try failed. The options are for tests.
export async function downloadSent(msg, { tries = 4, waitMs = 1500, download = downloadMessageMedia } = {}) {
  let lastErr = null;
  for (let i = 1; i <= tries; i++) {
    try {
      const media = await msg.downloadMedia();
      if (media?.data) return media;
      lastErr = new Error("WhatsApp gave no file data");
    } catch (e) {
      lastErr = e;
    }
    try {
      const media = await download(msg.id._serialized);
      if (media?.data) return media;
    } catch (e) {
      lastErr = e;
    }
    log(`Download of your file failed (try ${i} of ${tries}): ${lastErr?.message || lastErr}`);
    if (i < tries) await sleep(waitMs * i);
  }
  throw lastErr || new Error("download failed");
}

// What to call a file you sent that couldn't be downloaded: its name, or its kind and the time you sent it.
export function sentLabel(msg) {
  const name = msg._data?.filename;
  if (name) return `*${name}*`;
  const kind = msg.type === "ptt" || msg.type === "audio" ? "voice note" : msg.type === "image" ? "photo" : msg.type === "video" ? "video" : "file";
  const at = msg.timestamp ? new Date(msg.timestamp * 1000).toTimeString().slice(0, 5) : "";
  return `the ${kind}${at ? ` you sent at ${at}` : ""}`;
}

// Tells you which files couldn't be downloaded, in ONE message even when many fail together (20 photos at once).
// Labels are collected for `waitMs`, then sent. Returns report(label).
export function failureReporter(tell, waitMs = 3000) {
  let labels = [];
  let timer = null;
  return (label) => {
    labels.push(label);
    if (timer) return;
    timer = setTimeout(() => {
      const list = labels;
      labels = [];
      timer = null;
      const text = list.length === 1
        ? `⚠️ I couldn't download ${list[0]} from WhatsApp after a few tries. Please send it again.`
        : `⚠️ I couldn't download ${list.length} files from WhatsApp after a few tries:\n${list.map((l) => `• ${l}`).join("\n")}\nPlease send them again.`;
      Promise.resolve(tell(text)).catch((e) => log("Couldn't tell you about failed downloads:", e?.message || e));
    }, waitMs);
  };
}

// Sends a chat file to your self-chat. Given several matches (best first), one that won't download is skipped.
export async function fetchFile(messageIdOrEntries) {
  const entries = (Array.isArray(messageIdOrEntries) ? messageIdOrEntries : [index.get(messageIdOrEntries)]).filter(Boolean);
  if (!entries.length) return "⚠️ That file isn't in the index.";
  let entry = entries[0];
  let skipped = [];
  try {
    const got = await downloadFirst(entries);
    ({ entry, skipped } = got);
    const media = got.media;
    const ext = (media.mimetype || "").split("/")[1]?.split(";")[0] || "bin";
    const base = (entry.filename || media.filename || `${entry.type}-${entry.ts}.${ext}`).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    fs.mkdirSync(FILES_DIR, { recursive: true });
    const saved = path.join(FILES_DIR, `${entry.ts}_${base}`);
    fs.writeFileSync(saved, Buffer.from(media.data, "base64"));
    media.filename = base;
    await sendMediaToMe(media, base, true);
    changed();
    const skip = skipped.length ? `\n(${skipped.map(fileLabel).join(", ")} wouldn't download, so I sent the next match.)` : "";
    return `📎 Sent *${base}* to your chat (from ${entry.chatName}).\nSaved: ${saved}${skip}`;
  } catch (e) {
    log("File fetch failed:", e?.stack || e);
    return `⚠️ Couldn't get “${fileLabel(entry)}”: ${e.message}`;
  }
}

// Only ever called from YOUR action: "send #N" typed by you (terminal or self-chat), after you confirm.
