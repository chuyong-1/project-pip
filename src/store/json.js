// The base of Pip's saved data: the data folder, reading/writing JSON files (with a small cache), and local dates.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.ASSISTANT_DATA_DIR || path.join(here, "..", "..", "data"); // <project>/data

// In-memory cache: a file is only re-read and re-parsed when it changed on disk (checked by modification time and
// size). Callers get their own copy, so changing it without saving never leaks into the cache.
const cache = new Map(); // file → { mtimeMs, size, data }

export function readJson(file, fallback) {
  const full = path.join(DATA_DIR, file);
  try {
    const st = fs.statSync(full);
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return structuredClone(hit.data);
    const data = JSON.parse(fs.readFileSync(full, "utf8"));
    cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, data });
    return structuredClone(data);
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const target = path.join(DATA_DIR, file);
  const tmp = target + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, target);
  const st = fs.statSync(target);
  cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, data: structuredClone(value) });
}
// ---- dates ("YYYY-MM-DD" or "YYYY-MM-DD HH:mm", local time) ----

export function parseLocal(str) {
  if (!str) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(str.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  return new Date(+y, +mo - 1, +d, h ? +h : 0, mi ? +mi : 0);
}

export function formatLocal(date, withTime = true) {
  const p = (n) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  return withTime ? `${day} ${p(date.getHours())}:${p(date.getMinutes())}` : day;
}
