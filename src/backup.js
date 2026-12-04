// Nightly safety copy of Pip's data: tasks, drafts, memory, conversation state, learned notes, usage and the chat
// index go into backups/YYYY-MM-DD/ (on this PC only, next to data/). The last 14 days are kept.
// The document index (docsearch.db) is skipped: it's big and rebuilds itself.
// Also keeps the log file from growing forever (over 5 MB → moved to assistant.old.log).
import fs from "fs";
import path from "path";
import * as store from "./store.js";

export const FILES = ["tasks.json", "drafts.json", "memory.json", "picks.json", "apps.json", "state.json", "summary.md", "usage.jsonl", "messages.jsonl", "feedback.jsonl"];
const KEEP_DAYS = 14;
const LOG_MAX = 5 * 1024 * 1024;
export const BACKUP_DIR = process.env.ASSISTANT_BACKUP_DIR || path.join(store.DATA_DIR, "..", "backups");

const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD, local time

// Makes today's backup if there isn't one yet. Returns the folder it wrote, or null.
export function backupIfDue() {
  const dir = path.join(BACKUP_DIR, today());
  if (fs.existsSync(dir)) return null;
  fs.mkdirSync(dir, { recursive: true });
  for (const f of FILES) {
    const src = path.join(store.DATA_DIR, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, f));
  }
  // Keep the newest KEEP_DAYS backups.
  const days = fs.readdirSync(BACKUP_DIR).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  for (const old of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) fs.rmSync(path.join(BACKUP_DIR, old), { recursive: true, force: true });
  // Log rotation.
  const log = path.join(store.DATA_DIR, "assistant.log");
  try {
    if (fs.statSync(log).size > LOG_MAX) fs.renameSync(log, path.join(store.DATA_DIR, "assistant.old.log"));
  } catch {}
  return dir;
}
