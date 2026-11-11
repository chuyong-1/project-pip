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

// Also reads what an AI sends instead (seconds "…15:00:00", a "T", milliseconds, a UTC "Z" or an offset, which is
// turned into local time). An impossible date (30 Feb, 25:99) is null instead of quietly rolling over into another
// day: before, "2026-11-20 15:00:00" was unreadable, so that reminder never fired.
export function parseLocal(str) {
  if (!str) return null;
  const s = String(str).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi, , zone] = m;
  if (h && (+h > 23 || +mi > 59)) return null;
  if (zone) {
    const t = new Date(s.replace(" ", "T"));
    return Number.isNaN(t.getTime()) ? null : t;
  }
  const date = new Date(+y, +mo - 1, +d, h ? +h : 0, mi ? +mi : 0);
  return date.getMonth() === +mo - 1 && date.getDate() === +d ? date : null;
}

// A date the way Pip keeps it ("YYYY-MM-DD", or "YYYY-MM-DD HH:mm" when it has a time). null for none ("" or null),
// undefined when it can't be read (so the caller can say so instead of keeping a date that never fires).
export function normalizeWhen(str) {
  if (str === null || str === undefined || String(str).trim() === "") return null;
  const d = parseLocal(str);
  if (!d) return undefined;
  return formatLocal(d, /\d[ T]\d{2}:\d{2}/.test(String(str)));
}

export function formatLocal(date, withTime = true) {
  const p = (n) => String(n).padStart(2, "0");
  const day = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  return withTime ? `${day} ${p(date.getHours())}:${p(date.getMinutes())}` : day;
}
