// Pip remembers your picks (plan step 5, 2026-11-10): when you answer "Which Sam?" with "2" or "Sam Lee", that is
// answered by code (no AI) and kept, so next time "Sam" means Sam Lee and Pip says "as last time" instead of asking.
// The same for "which project?" and for where a kind of file goes ("same" puts a PDF where your last PDF went).
// Only YOUR own typed answers are stored, never anything from chats. Kept in data/picks.json (backed up nightly);
// */picks* lists them and */unpick sam* forgets one.
import * as store from "./store.js";

export const norm = (q) => String(q || "").trim().toLowerCase().replace(/\s+/g, " ");
const KINDS = { chat: "chats", project: "projects", folder: "folders" };

export function rememberPick(kind, query, value) {
  const key = norm(query);
  if (!key || !KINDS[kind]) return;
  const picks = store.loadPicks();
  picks[KINDS[kind]][key] = { ...value, at: store.formatLocal(new Date()) };
  store.savePicks(picks);
}

export function getPick(kind, query) {
  return store.loadPicks()[KINDS[kind]]?.[norm(query)] || null;
}

// "/unpick sam" or "/unpick pdf": forgets that pick, whatever kind it is. Returns what was forgotten.
export function forgetPick(query) {
  const key = norm(query).replace(/^\./, "");
  const picks = store.loadPicks();
  const gone = [];
  for (const [kind, list] of Object.entries(picks)) {
    for (const k of Object.keys(list)) {
      if (k === key || k === `.${key}`) {
        gone.push(describeOne(kind, k, list[k]));
        delete list[k];
      }
    }
  }
  if (gone.length) store.savePicks(picks);
  return gone;
}

function describeOne(kind, key, v) {
  if (kind === "chats") return `“${key}” → ${v.name}`;
  if (kind === "projects") return `project “${key}” → ${v.name}`;
  return `${key.replace(/^\./, "").toUpperCase()} files → ${v.folder}`;
}

export function describePicks() {
  const picks = store.loadPicks();
  const lines = Object.entries(picks).flatMap(([kind, list]) => Object.entries(list).map(([k, v]) => `• ${describeOne(kind, k, v)}`));
  return lines.length
    ? `📌 *Your picks* (I use these instead of asking again)\n${lines.join("\n")}\n*/unpick name* forgets one.`
    : "📌 No picks yet. When I ask “which one?” and you answer, I'll remember it here.";
}

// The note shown when a pick is used, so you always see it and can undo it.
export const usedNote = (query, name) => `_“${norm(query)}” = ${name}, as last time (*/unpick ${norm(query)}* to choose again)._`;
export const savedNote = (query, name) => `_Got it: from now on “${norm(query)}” means ${name} (*/unpick ${norm(query)}* to undo)._`;

// Your answer to numbered options: "2", "#2", "the second one", "2nd", "last", or (part of) a name. → index or -1.
const ORDINALS = [/^(?:first|1st|pehla|pehli|pehle)$/, /^(?:second|2nd|dusra|doosra|dusri)$/, /^(?:third|3rd|teesra|tisra)$/, /^(?:fourth|4th)$/, /^(?:fifth|5th)$/, /^(?:sixth|6th)$/];
export function choose(answer, names) {
  const t = norm(answer).replace(/[.!?]+$/, "");
  if (!t || t.length > 60 || !names?.length) return -1;
  const bare = t.replace(/^(?:the|option|number|no\.?)\s+/, "").replace(/\s+(?:one|wala|wali|vala|vali|please|pls)$/, "").replace(/^#/, "").trim();
  if (/^\d{1,2}$/.test(bare)) {
    const i = Number(bare) - 1;
    return i >= 0 && i < names.length ? i : -1;
  }
  const o = ORDINALS.findIndex((re) => re.test(bare));
  if (o >= 0) return o < names.length ? o : -1;
  if (/^(?:last|last one|aakhri)$/.test(bare)) return names.length - 1;
  const lower = names.map(norm);
  const exact = lower.indexOf(bare);
  if (exact >= 0) return exact;
  if (bare.length < 3) return -1;
  // Part of a name, from the start of a word ("lee" → Sam Lee), and only if exactly one option fits.
  const part = lower.map((n, i) => (n.split(/[\s_-]+/).some((w) => w.startsWith(bare)) || n.startsWith(bare) ? i : -1)).filter((i) => i >= 0);
  return part.length === 1 ? part[0] : -1;
}

// "same" / "same folder" / "wahi": put the file you just sent where the last file of that kind went.
export const SAME_FOLDER = /^(?:same|same place|same folder|same as (?:last time|before)|like last time|wahi|wahin|wahi pe|usi me|usi mein)[\s.!]*$/i;
export const extOf = (name) => (String(name || "").match(/\.([a-z0-9]{1,6})$/i)?.[1] || "").toLowerCase();

// /picks and /unpick name. Null for anything else.
export function picksCommand(text) {
  const t = text.trim();
  if (t.toLowerCase() === "/picks") return describePicks();
  const m = t.match(/^\/unpick\s+(.+)$/i);
  if (!m) return null;
  const gone = forgetPick(m[1]);
  return gone.length ? `📌 Forgot: ${gone.join("; ")}. I'll ask again next time.` : `📌 No pick called “${m[1].trim()}”. */picks* shows them.`;
}
