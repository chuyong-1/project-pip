// /clear (owner's request, 2026-11-11: "make sure we have option to clear the history of everything of the tabs in
// pip, not just the screen, or else it will be too bloated"). Clears what has piled up in Pip's tabs, for real (not
// just the screen), after your yes:
//   /clear          the chat (every topic), done tasks, old drafts, finished laptop jobs and the log
//   /clear chat | tasks | drafts | jobs | log      just that one
//   /clear whatsapp   Pip's own texts in your WhatsApp self-chat older than a day (owner's request, 2026-11-13); never
//                   your own messages, photos, files, starred or forwarded ones. Not part of plain /clear or /clear all.
//   /clear apps     rejected applications            /clear saved   saved conversations (/resume)
//   /clear tasks    every task, open ones too (owner's request, 2026-11-12: "an option to clear tasks … so that i can
//                   remove all tasks or remove a specific one like /remove task 1"); /clear done tasks: only finished
//                   ones, as plain /clear does. One task: /remove task N (src/commands.js).
// What it never touches: open tasks, drafts still waiting for your yes, your memory, picks, applications still open,
// the search index of your chats, and WhatsApp itself (only /new and /clear whatsapp delete Pip's own texts there, see CLAUDE.md rule 1).
// The chat is saved for /resume before it's cleared, and the nightly backup (backups/) keeps the last 14 days.
import * as store from "./store.js";
import { core, changed, ctx, status, log, BOT_MARK } from "./ctx.js";
import { deleteOldPipTexts } from "./whatsapp-guard.js";
import { lines as logLines } from "./console-capture.js";
import { startFreshChat } from "./brain.js";
import { listLearned, clearLearned } from "./graph.js";
import { count as recallCount, clearRecall } from "./recall.js";
import { loadDev, saveDevItem } from "./dev.js";

const DEFAULT = ["chat", "tasks", "drafts", "jobs", "log"];
const ALL = [...DEFAULT, "apps", "saved", "graph", "recall"];
const WA_KEEP_SEC = 86400; // /clear whatsapp leaves the last day of Pip's texts
const WORDS = { chat: "chat", chats: "chat", history: "chat", conversation: "chat", tasks: "tasks", task: "tasks", drafts: "drafts", draft: "drafts", jobs: "jobs", job: "jobs", log: "log", logs: "log", apps: "apps", applications: "apps", saved: "saved", sessions: "saved", resume: "saved", whatsapp: "whatsapp", wa: "whatsapp", graph: "graph", knowledge: "graph", learned: "graph", recall: "recall", archive: "recall" };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// What would be cleared, with counts. → [{ key, count, line }]
export function clearPlan(keys = DEFAULT) {
  const state = store.loadState();
  const topics = Object.values(state.topics || {});
  const out = [];
  for (const key of keys) {
    if (key === "chat") {
      const n = (state.history || []).length + topics.reduce((s, t) => s + (t.history || []).length, 0);
      const inTopics = topics.filter((t) => (t.history || []).length).length + ((state.history || []).length ? 1 : 0);
      out.push({ key, count: n, line: `💬 Chat: ${plural(n, "message")}${inTopics > 1 ? ` in ${inTopics} topics` : ""} (saved for /resume first)` });
    } else if (key === "tasks") {
      const n = store.loadTasks().tasks.filter((t) => t.done).length;
      out.push({ key, count: n, line: `✅ Tasks: ${plural(n, "done task")} (open ones stay)` });
    } else if (key === "alltasks") {
      const all = store.loadTasks().tasks;
      const open = all.filter((t) => !t.done).length;
      out.push({ key, count: all.length, line: `✅ Tasks: *all ${plural(all.length, "task")}* (${open} open, ${all.length - open} done)` });
    } else if (key === "drafts") {
      const n = store.loadDrafts().drafts.filter((d) => !["pending", "approved"].includes(d.status)).length;
      out.push({ key, count: n, line: `📝 Drafts: ${plural(n, "sent or discarded draft")} (waiting ones stay)` });
    } else if (key === "jobs") {
      const n = (state.jobs || []).filter((j) => !["running", "waiting for your answer"].includes(j.state)).length;
      out.push({ key, count: n, line: `🛠️ Jobs: ${plural(n, "finished laptop job")} in the list` });
    } else if (key === "log") {
      const n = logLines.length + (state.notices || []).length;
      out.push({ key, count: n, line: `📜 Log: ${plural(n, "line")} on screen and past notices (the log file on the laptop stays)` });
    } else if (key === "apps") {
      const n = store.loadApps().apps.filter((a) => a.status === "rejected").length;
      out.push({ key, count: n, line: `💼 Apps: ${plural(n, "rejected application")} (open ones and offers stay)` });
    } else if (key === "saved") {
      const n = store.listSessions(1000).length;
      out.push({ key, count: n, line: `🗂️ Saved conversations: ${n} (*can't be undone*: /resume won't find them)` });
    } else if (key === "whatsapp") {
      // Counted only when it runs (it has to read the chat), so it always counts as one thing to confirm.
      out.push({ key, count: 1, line: "💚 WhatsApp: my own texts in your self-chat older than a day (*can't be undone*; your messages, photos, files, starred and forwarded ones stay)" });
    } else if (key === "recall") {
      const n = recallCount();
      out.push({ key, count: n, line: `🗂️ Recall: ${plural(n, "earlier exchange")} I look things up in (*can't be undone*)` });
    } else if (key === "graph") {
      const n = listLearned().length;
      out.push({ key, count: n, line: `🕸️ Knowledge graph: ${plural(n, "link")} learned from what you said (what comes from your tasks, apps and picks stays)` });
    }
  }
  return out;
}

// Does the clearing. → the reply
export function doClear(keys) {
  const done = [];
  for (const key of keys) {
    if (key === "chat") {
      // Every topic's conversation is saved for /resume first; the current one also adds what Pip learned to its notes.
      const state = store.loadState();
      let n = 0;
      for (const t of Object.values(state.topics || {})) {
        n += (t.history || []).length;
        store.saveSession(t.history);
        t.history = [];
      }
      store.saveState(state);
      // startFreshChat (the same as /new, minus clearing WhatsApp) also drops the waiting question; keep that one.
      const waiting = store.loadState().pending;
      n += startFreshChat();
      if (waiting) store.saveState({ ...store.loadState(), pending: waiting });
      done.push(`💬 ${plural(n, "chat message")}`);
    } else if (key === "tasks") {
      const ids = store.loadTasks().tasks.filter((t) => t.done).map((t) => t.id);
      store.deleteTasks(ids);
      done.push(`✅ ${plural(ids.length, "done task")}`);
    } else if (key === "alltasks") {
      const ids = store.loadTasks().tasks.map((t) => t.id);
      store.deleteTasks(ids);
      done.push(`✅ ${plural(ids.length, "task")}`);
    } else if (key === "drafts") {
      done.push(`📝 ${plural(store.removeFinishedDrafts(), "old draft")}`);
    } else if (key === "jobs") {
      const state = store.loadState();
      const keep = (state.jobs || []).filter((j) => ["running", "waiting for your answer"].includes(j.state));
      const n = (state.jobs || []).length - keep.length;
      state.jobs = keep;
      store.saveState(state);
      done.push(`🛠️ ${plural(n, "finished job")}`);
    } else if (key === "log") {
      const state = store.loadState();
      const n = logLines.length + (state.notices || []).length;
      logLines.length = 0;
      state.notices = [];
      store.saveState(state);
      done.push(`📜 ${plural(n, "log line")}`);
    } else if (key === "apps") {
      const db = store.loadApps();
      const n = db.apps.filter((a) => a.status === "rejected").length;
      db.apps = db.apps.filter((a) => a.status !== "rejected");
      store.saveApps(db);
      done.push(`💼 ${plural(n, "rejected application")}`);
    } else if (key === "saved") {
      done.push(`🗂️ ${plural(store.clearSessions(), "saved conversation")}`);
    } else if (key === "whatsapp") {
      done.push(clearWhatsApp());
    } else if (key === "recall") {
      done.push(`🗂️ ${plural(clearRecall(), "earlier exchange")}`);
    } else if (key === "graph") {
      done.push(`🕸️ ${plural(clearLearned(), "learned link")}`);
    }
  }
  core.emit("cleared", keys); // the screen drops what it was showing, too
  changed();
  return `🧹 Cleared: ${done.join(" · ")}.`;
}

// Deletes Pip's own old texts from the self-chat, in the background (reading the chat takes a while). → the line for the reply
export function clearWhatsApp() {
  if (status.whatsapp !== "ready") return "💚 WhatsApp isn't connected, so nothing was deleted there";
  setTimeout(async () => {
    const r = await deleteOldPipTexts(ctx.wa, ctx.selfChatId || ctx.myId, { mark: BOT_MARK, olderThanSec: WA_KEEP_SEC }).catch((e) => ({ deleted: 0, skipped: 0, error: e?.message }));
    log(r.error ? `Couldn't clear my old texts from your self-chat: ${r.error}` : `Cleared ${r.deleted} of my old text(s) from your self-chat.`);
  }, 500);
  return "💚 clearing my old texts from your self-chat now";
}

// Cleaning the Dev tab (owner's request, 2026-11-12: "i asked it to be able to clean the dev tab… it cleans the chat
// instead"; self-fix #2 had built a chat wipe from a summary that dropped "on dev"). /clear dev, /clean dev, "clean the
// dev tab", or /clean while on the Dev tab: finished self-fixes (live, dropped, rolled back, no changes, failed) are
// HIDDEN from the Dev tab and /dev, not deleted: /mistakes still knows which mistakes they fixed, and /dev all shows
// everything. Fixes still working, waiting for you, ready to ship or with failed tests stay. No question: nothing is lost.
const FINISHED_DEV = /^(?:live|dropped|rolled back|no changes|failed)$/;
export const DEV_CLEAN = /^(?:\/)?(?:clear|clean|tidy)\s+(?:up\s+)?(?:the\s+|my\s+)?dev(?:\s+tab)?[\s.!]*$/i;
export function clearDev() {
  const done = loadDev().items.filter((x) => !x.hidden && FINISHED_DEV.test(x.state));
  for (const x of done) saveDevItem({ id: x.id, hidden: true, updated: x.updated });
  core.emit("cleared", ["dev"]);
  changed();
  const left = loadDev().items.filter((x) => !x.hidden).length;
  if (!done.length) return `🧹 The Dev tab is already clean: nothing finished to hide${left ? ` (${left} still open)` : ""}.`;
  return `🧹 Dev tab cleaned: ${plural(done.length, "finished self-fix", "finished self-fixes")} hidden (${done.map((x) => `#${x.id}`).join(", ")}).${left ? ` ${left} still open stay.` : ""} */dev all* shows everything.`;
}

// "/clean": wipes the chat (every topic) right away, no question, and says so. Only the chat: tasks, drafts, memory and
// WhatsApp stay as they are, and the chat is saved for /resume first, so it's tidy, not lost (owner's request, 2026-11-12).
export function cleanCommand(text) {
  if (!/^\/clean[\s.!]*$/i.test(text.trim())) return null;
  const n = clearPlan(["chat"])[0].count;
  // Nothing stored, but the screen may still show command replies (they aren't kept in the history): drop those too.
  if (!n) {
    core.emit("cleared", ["chat"]);
    return "🧹 The chat is clear: there was nothing saved in my conversation memory.";
  }
  doClear(["chat"]);
  return `🧹 Chat cleared: ${plural(n, "message")} wiped from my conversation memory and the chat. It's saved for */resume*; your tasks, drafts and memory are untouched.`;
}

// "/clear", "/clear tasks drafts", "/clear all". Asks first (your yes is read in src/answers.js). Null for anything else.
export function clearCommand(text) {
  if (DEV_CLEAN.test(String(text || "").trim())) return clearDev();
  // Said in words ("clear the tasks", "remove all my tasks", "delete all tasks"): the same question as /clear tasks,
  // decided by code so the AI never wipes the list on its own.
  if (/^(?:please\s+)?(?:clear|remove|delete|wipe)\s+(?:all\s+(?:of\s+)?)?(?:the\s+|my\s+)?(?:existing\s+)?tasks?(?:\s+list)?(?:\s+please)?[\s.!]*$/i.test(text.trim()) && !/^(?:clear|remove|delete|wipe)\s+(?:the\s+|my\s+)?task[\s.!]*$/i.test(text.trim())) text = "/clear tasks";
  if (/^\/clean\s+(?:my\s+)?(?:whatsapp|wa)[\s.!]*$/i.test(text.trim())) text = "/clear whatsapp"; // /clean whatsapp, like /clean dev
  const m = text.trim().match(/^\/clear(?:\s+(.+))?$/i);
  if (!m) return null;
  const words = (m[1] || "").toLowerCase().split(/[\s,]+/).filter(Boolean);
  let keys = DEFAULT;
  if (words.includes("all") || words.includes("everything")) keys = words.includes("saved") ? ALL : [...DEFAULT, "apps"];
  else if (words.length) {
    keys = [...new Set(words.map((w) => WORDS[w]).filter(Boolean))];
    if (!keys.length) return `🧹 I can clear: chat, tasks, drafts, jobs, log, apps, saved, graph or whatsapp. E.g. */clear tasks*, or */clear* for the usual ones.`;
    // Naming tasks means all of them; "done"/"finished" keeps it to the finished ones.
    if (keys.includes("tasks") && !words.some((w) => /^(done|finished|completed|old)$/.test(w))) keys = keys.map((k) => (k === "tasks" ? "alltasks" : k));
  }
  const plan = clearPlan(keys).filter((p) => p.count > 0);
  if (!plan.length) return "🧹 Nothing to clear there. It's already tidy.";
  const stays = keys.includes("alltasks") ? "waiting drafts, your memory, picks and open applications" : "open tasks, waiting drafts, your memory, picks and open applications";
  const prompt = `🧹 *Clear these?*\n${plan.map((p) => p.line).join("\n")}\nStays: ${stays}.${keys.includes("whatsapp") ? "" : " WhatsApp itself isn't touched."}\nReply *yes* to clear, or *no*.`;
  store.askPending({ question: `Clear ${plan.map((p) => p.key).join(", ")}? (waiting for yes/no)`, type: "confirm_clear", keys: plan.map((p) => p.key), prompt });
  return prompt;
}
