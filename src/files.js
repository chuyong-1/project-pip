// Finding WhatsApp files, downloading them, and saving them safely on the laptop.
import fs from "fs";
import os from "os";
import path from "path";
import * as store from "./store.js";
import * as index from "./messages.js";
import { here, FILES_DIR, changed, log } from "./ctx.js";
import { downloadMessageMedia, sendMediaToMe } from "./wa.js";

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

export async function saveFile(query, folder, filename = null) {
  try {
    if (/^attached$/i.test(String(query).trim())) {
      const att = store.loadState().attachment;
      if (!att || !fs.existsSync(att.path)) return "📥 I don't have a file from you waiting. Send it to your chat first.";
      const target = saveBuffer(fs.readFileSync(att.path), filename ? mediaName({ mimetype: att.mimetype }, { filename: att.name }, filename) : att.name, folder);
      fs.rmSync(att.path, { force: true });
      const state = store.loadState();
      delete state.attachment;
      store.saveState(state);
      changed();
      return `💾 Saved *${path.basename(target)}* to\n${target}`;
    }
    const hits = index.findFiles(query, 5);
    if (!hits.length) return `📎 No file matching “${query}” in your chats.`;
    const best = hits[0];
    const media = await downloadMessageMedia(best.id);
    const target = saveBuffer(Buffer.from(media.data, "base64"), mediaName(media, best, filename), folder);
    const others = hits.slice(1).map((m, i) => `${i + 2}. ${m.filename || m.type} · ${m.chatName}`).join("\n");
    changed();
    return `💾 Saved *${path.basename(target)}* (from ${best.chatName}) to\n${target}${others ? `\nNot the right one? Other matches:\n${others}` : ""}`;
  } catch (e) {
    log("Save file failed:", e?.stack || e);
    return `⚠️ Couldn't save that: ${e.message}`;
  }
}

// A file YOU sent to your self-chat: keep it in data/inbox until you say where it goes.
// Caption = your instruction ("save to Desktop/mario"). Forwarded files: the caption is someone else's → just ask.

export async function fetchFile(messageId) {
  const entry = index.get(messageId);
  if (!entry) return "⚠️ That file isn't in the index.";
  try {
    const media = await downloadMessageMedia(messageId);
    const ext = (media.mimetype || "").split("/")[1]?.split(";")[0] || "bin";
    const base = (entry.filename || media.filename || `${entry.type}-${entry.ts}.${ext}`).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_");
    fs.mkdirSync(FILES_DIR, { recursive: true });
    const saved = path.join(FILES_DIR, `${entry.ts}_${base}`);
    fs.writeFileSync(saved, Buffer.from(media.data, "base64"));
    media.filename = base;
    await sendMediaToMe(media, base, true);
    changed();
    return `📎 Sent *${base}* to your chat (from ${entry.chatName}).\nSaved: ${saved}`;
  } catch (e) {
    log("File fetch failed:", e?.stack || e);
    return `⚠️ Couldn't get “${entry.filename || "that file"}”: ${e.message}`;
  }
}

// Only ever called from YOUR action: "send #N" typed by you (terminal or self-chat), after you confirm.
