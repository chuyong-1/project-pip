// What a line typed in Pip's terminal means, and how the keys edit the box. Plain functions, no screen: App
// (src/tui.js) does what they say. Split out of App on 2026-12-04 so they can be tested on their own
// (test/tui-input.test.js) instead of by reading tui.js as text.
import { FRESH_CHAT } from "./ctx.js";
import { PERIODS } from "./scene.js";
import { suggestCommand } from "./command-list.js";

export const TAB_VIEWS = ["chat", "tasks", "drafts", "search", "files", "log", "graph", "today", "inbox", "apps", "dev"];
const LAPTOP_CMD = /^\/(screenshot|status|battery|lock|cancel|pc|doc|get-pc|shutdown|restart|sleep|open|run|jobs?|line|stop|rerun)\b/i;
const ENGINE_CMD = /^\/(send|discard|done|del|delete|remove|rm|watch|unwatch|web|daily|memory|forget|drafts|tasks|ask|haiku|pip|usage|doctor|selftest|chat|resume|why|projects|week|apps|picks|unpick|quiet|unquiet|mail|topics|clear|clean|know|unlearn|recall|bots?|council|team|smart|think|mistakes|answers|forget-answer|dev|ship|drop|matrix|crew|cal|calendar)\b/i;
const CHAT_CMD = /^\/(ask|haiku|pip|smart|think)\b/i; // plain Haiku chat, switching modes, thinking harder
// Commands with longer answers open the chat; quick ones just flash a note.
const LONG_ANSWER = /^\/(memory|usage|doctor|selftest|chat|resume|why|projects|week|apps|picks|mail|topics|clear|clean|know|mistakes|answers|dev|ship|drop|web|jobs|matrix|crew|cal|calendar)\b/i;

// One line from the box → what to do with it: { kind, text, … }. Kinds: empty, quit, fresh, pet, dance, nap, scene,
// undo, copy, help, view, know, graph-focus, search, files, get, engine (the core: commands and everything for Claude),
// unknown (a typo: typo is the closest real command, if any).
export function routeCommand(raw, view = "chat") {
  // On the Dev tab, /clean or /clear means the Dev tab (owner's request, 2026-11-12), not the chat.
  const text = view === "dev" && /^\/(?:clean|clear)$/i.test(String(raw).trim()) ? "/clear dev" : String(raw).trim();
  const lower = text.toLowerCase();
  const is = (kind, more = {}) => ({ kind, text, ...more });
  let m;
  if (!text) return is("empty");
  if (["/quit", "/exit"].includes(lower)) return is("quit");
  if (FRESH_CHAT.test(lower)) return is("fresh");
  if (lower === "/pet") return is("pet");
  if (lower === "/dance") return is("dance");
  // /scene day | night | evening | morning | auto | off: Pip's background (auto follows your clock).
  if ((m = lower.match(/^\/scene(?:\s+(\w+))?$/))) {
    const scene = m[1] || "auto";
    return is("scene", { scene, ok: [...PERIODS, "auto", "off"].includes(scene) });
  }
  if (lower === "/nap") return is("nap");
  if (lower === "/undo") return is("undo");
  if ((m = lower.match(/^\/copy(?:\s+(.+))?$/))) return is("copy", { arg: m[1] });
  if (lower === "/help") return is("help");
  if ((m = lower.match(new RegExp(`^\\/(${TAB_VIEWS.join("|")})$`)))) return is("view", { view: m[1] });
  // The Graph tab: type a name to explore it (or "/know name" from any tab); "/know" alone shows the overview.
  if ((m = text.match(/^\/know(?:\s+(.+))?$/i)) && !/^learned$/i.test(m[1] || "")) return is("know", { focus: m[1] ? m[1].trim() : null });
  if (view === "graph" && !text.startsWith("/") && !text.startsWith("#")) return is("graph-focus", { focus: text });
  if ((m = text.match(/^\/search\s+(.+)/i)) || (view === "search" && !text.startsWith("/"))) return is("search", { query: m ? m[1] : text });
  if ((m = text.match(/^\/files?\s+(.+)/i)) || (view === "files" && !text.startsWith("/"))) return is("files", { query: m ? m[1] : text });
  if ((m = lower.match(/^\/get\s+(\d+)$/))) return is("get", { n: Number(m[1]) });
  // Instant local search: "? words"
  if (text.startsWith("?")) return is("search", { query: text.slice(1).trim() });
  // Commands handled by the engine, and everything else → Claude. (The newer ones — /week, /apps, /picks, /unpick,
  // /quiet, /mail — used to be turned away here as "Unknown command"; they only worked from WhatsApp.)
  const laptop = LAPTOP_CMD.test(text);
  const command = laptop || ENGINE_CMD.test(text);
  if (!text.startsWith("/") || command) {
    const showChat = !command || CHAT_CMD.test(text) || laptop || LONG_ANSWER.test(text);
    return is("engine", { command, showChat });
  }
  // A typo ("/jbos"): the closest real command, ready to go back into the box.
  const word = text.split(" ")[0];
  const typo = suggestCommand(word);
  return is("unknown", { word, typo, fixed: typo ? typo + (text.includes(" ") ? text.slice(text.indexOf(" ")) : "") : null });
}

// A key in the box → [the new { text, pos }, typed] or null when it isn't an editing key. ←/→ move, Ctrl+A/Ctrl+E
// start/end, Ctrl+U clear, Ctrl+W delete word, Backspace deletes before the cursor; pasted line breaks become spaces.
// The position counts characters, so emoji are one step.
export function editKey(ch, key, edit) {
  const c = [...edit.text];
  const p = Math.min(edit.pos, c.length);
  const at = (text, pos) => [{ text, pos }, false];
  if (key.leftArrow) return at(edit.text, Math.max(0, p - 1));
  if (key.rightArrow) return at(edit.text, Math.min(c.length, p + 1));
  if (key.ctrl && ch === "a") return at(edit.text, 0);
  if (key.ctrl && ch === "e") return at(edit.text, c.length);
  if (key.ctrl && ch === "u") return at("", 0);
  if (key.ctrl && ch === "w") {
    let s = p;
    while (s > 0 && c[s - 1] === " ") s--;
    while (s > 0 && c[s - 1] !== " ") s--;
    return at([...c.slice(0, s), ...c.slice(p)].join(""), s);
  }
  if (key.backspace || key.delete) return p === 0 ? at(edit.text, 0) : at([...c.slice(0, p - 1), ...c.slice(p)].join(""), p - 1);
  if (key.ctrl || key.meta || !ch) return null;
  const clean = ch.replace(/\r\n|\r|\n/g, " ").replace(/[\x00-\x1f\x7f]/g, "");
  if (!clean) return null;
  return [{ text: [...c.slice(0, p), ...clean, ...c.slice(p)].join(""), pos: p + [...clean].length }, true];
}

// The next tab for Tab / Shift+Tab. From a view opened by command (/apps, /log…) Tab goes to Chat.
export function nextTab(view, views, back = false) {
  const i = views.indexOf(view);
  return i < 0 ? "chat" : views[(i + (back ? views.length - 1 : 1)) % views.length];
}

// PgUp/PgDn and the mouse wheel: how far up the view is scrolled after moving `step` rows. Chat and Log start at the
// bottom, so up means further back; the other tabs start at the top. PgUp stops at the top (it used to keep counting,
// so coming back down took just as many PgDn presses).
export function scrollTo(from, { up, step, view, max }) {
  const dir = (up ? 1 : -1) * (view === "chat" || view === "log" ? 1 : -1);
  return Math.max(0, Math.min(max, from + dir * step));
}
