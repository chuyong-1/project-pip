// Terminal app: Pip the mascot on top, your assistant below. Built with Ink (React for terminals).
import fs from "fs";
import React, { useEffect, useRef, useState } from "react";
import { render, Box, Text, useApp, useInput, useStdout } from "ink";
import * as store from "./store.js";
import * as index from "./messages.js";
import { core, status, ask, fetchFile, start, stop, FILES_DIR, FRESH_CHAT } from "./core.js";
import { lines as logLines } from "./console-capture.js";
import * as pip from "./mascot.js";
import * as usage from "./usage.js";
import { noteExit } from "./uptime.js";
import { sceneGrid, overlay, periodAt, skyColor, PERIODS } from "./scene.js";
import * as graph from "./graph.js";
import { commandMenu, suggestCommand } from "./command-list.js";
import { chatTimeline, pickCopy, toClipboard } from "./clipboard.js";
import * as dev from "./dev.js";
import { botsOnline, teamsNow } from "./laptop-control.js";
import { botOfTopic, allBots } from "./bots.js";
import { count as recallCount } from "./recall.js";

const h = React.createElement;
const TEAL = "#2bb5a0";
// The Tab row keeps only the everyday tabs (owner's choice, 2026-11-12: "there are way too many tabs… keep only those
// important": Today, Chat, Tasks, Drafts, Dev). The others still exist and open with a command (/inbox, /apps, /know,
// "? words", /file, /log); Esc goes back to Chat, and Tab from one of them goes on to Chat. Today shows new WhatsApp chats.
const VIEWS = ["today", "chat", "tasks", "drafts", "dev"];
const LABEL = { inbox: "Inbox", today: "Today", chat: "Chat", tasks: "Tasks", drafts: "Drafts", apps: "Apps", graph: "Graph", search: "Search", files: "Files", dev: "Dev", log: "Log" };
// Tabs where ↑↓ pick a row and Enter acts on it (when the input is empty).
const PICKABLE = new Set(["inbox", "tasks", "drafts"]);
const CONFIRM_MS = Number(process.env.PIP_CONFIRM_MINUTES || 15) * 60_000; // an unanswered y/n gives up after this
const PRI = { high: "#ef4444", normal: "#f59e0b", low: "#22c55e" };
const PET_LINES = ["purrrr ♥", "mrow~ ♥", "hehe that tickles!", "best human!", "*happy kneading*"];
const TIPS = [
  "remind me to call mom at 6pm", "tell Sam I'm running late", "#study make flashcards for OS unit 3", "/week",
  "applied to Zomato for SDE intern", "did Ling reply?", "check whatsapp", "/scene night", "/pet", "/help",
  "send me the lease pdf", "any internship interviews?", "/clear", "/apps",
];

// A colour sweep across a word, teal → violet, one colour per letter.
const SWEEP = [[43, 181, 160], [96, 165, 250], [167, 139, 250]];
export function sweep(text) {
  const chars = [...text];
  return chars.map((ch, i) => {
    const t = chars.length > 1 ? (i / (chars.length - 1)) * (SWEEP.length - 1) : 0;
    const a = SWEEP[Math.floor(t)];
    const b = SWEEP[Math.min(SWEEP.length - 1, Math.floor(t) + 1)];
    const mix = (k) => Math.round(a[k] + (b[k] - a[k]) * (t - Math.floor(t)));
    return [ch, `#${[0, 1, 2].map((k) => mix(k).toString(16).padStart(2, "0")).join("")}`];
  });
}
// A small gauge: gauge(40) → "▰▰▱▱▱".
export const gauge = (pct, cells = 5) => {
  const on = Math.max(0, Math.min(cells, Math.round((Math.max(0, Math.min(100, pct)) / 100) * cells)));
  return "▰".repeat(on) + "▱".repeat(cells - on);
};

// ---- text helpers ----

// Columns a character takes in the terminal. Only real emoji (and CJK) are double width: symbols like ✻ ♥ ♪ │ are
// single width, as the terminal draws them. A text symbol turned into an emoji by U+FE0F (e.g. ⚠️) becomes 2.
const WIDE_EMOJI = /\p{Emoji_Presentation}/u;
function charWidth(ch) {
  const cp = ch.codePointAt(0);
  if (cp === 0x200d || (cp >= 0x300 && cp <= 0x36f) || (cp >= 0x1f3fb && cp <= 0x1f3ff)) return 0;
  if (cp === 0xfe0f) return 1; // emoji style: the symbol before it is drawn 2 wide
  if (cp < 0x1100) return 1;
  if (WIDE_EMOJI.test(ch) || (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xff00 && cp <= 0xff60)) return 2;
  return 1;
}
const strWidth = (s) => [...s].reduce((n, c) => n + charWidth(c), 0);

function wrap(text, width) {
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    let w = 0;
    for (const word of para.split(/(\s+)/)) {
      const ww = strWidth(word);
      if (w + ww > width && line.trim()) {
        out.push(line.trimEnd());
        line = "";
        w = 0;
        if (!word.trim()) continue;
      }
      if (ww > width) {
        for (const c of word) {
          if (w + charWidth(c) > width) {
            out.push(line);
            line = "";
            w = 0;
          }
          line += c;
          w += charWidth(c);
        }
      } else {
        line += word;
        w += ww;
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

// WhatsApp formatting → plain terminal text.
const plain = (s) => String(s || "").replace(/\*([^*\n]+)\*/g, "$1").replace(/(^|\s)_([^_\n]+)_/g, "$1$2");

// A line is { text, color?, dim?, bold?, bg? }
const L = (text, style = {}) => ({ text, ...style });

function block(text, width, style, prefix = "  ") {
  return wrap(plain(text), Math.max(10, width - strWidth(prefix))).map((t) => L(prefix + t, style));
}

// ---- views ----

const hhmm = (ts) => new Date(ts).toTimeString().slice(0, 5);

// The prompt line: cursor where you are typing (at the START when empty, before the grey hint),
// scrolled sideways so the cursor always stays visible in long text.
function promptParts({ text, pos }, placeholder, room) {
  if (!text) return [h(Text, { key: "c", inverse: true }, " "), h(Text, { key: "p", dimColor: true }, placeholder)];
  const chars = [...text];
  let start = 0;
  let before = chars.slice(0, pos);
  while (strWidth(before.slice(start).join("")) > room - 12 && start < before.length) start++;
  const shownBefore = (start ? "…" : "") + before.slice(start).join("");
  const at = chars[pos] ?? " ";
  let after = chars.slice(pos + 1).join("");
  const left = room - strWidth(shownBefore) - strWidth(at);
  if (strWidth(after) > left) after = [...after].slice(0, Math.max(0, left - 1)).join("") + "…";
  return [h(Text, { key: "b" }, shownBefore), h(Text, { key: "c", inverse: true }, at), h(Text, { key: "a" }, after)];
}

// One timeline: AI conversation + command replies, in time order, then messages still waiting for an answer.
function chatLines(data, width, local = [], inflight = []) {
  const out = [];
  const timeline = [
    ...data.history.map((h) => ({ ...h, ts: h.ts || store.parseLocal(h.at)?.getTime() || 0, kind: "ai" })),
    ...local.map((l) => ({ ...l, kind: "cmd" })),
  ].sort((a, b) => a.ts - b.ts);
  if (!timeline.length && !inflight.length) {
    out.push(L("Say hi! Type below, or text your “Message yourself” chat on WhatsApp.", { dim: true }));
    out.push(L("Try: remind me to call mom at 6pm · tell Sam I'm running late · /pet", { dim: true }));
  }
  const where = (s) => (s === "whatsapp" ? "WhatsApp" : "here");
  for (const e of timeline) {
    out.push(L(`› you  ${hhmm(e.ts)} · ${where(e.source)}`, { color: "#60a5fa", bold: true }));
    out.push(...block(e.you, width, {}));
    if (e.kind === "ai") out.push(e.who === "haiku" ? L("✦ Claude Haiku", { color: "#c4b5fd", bold: true }) : L("✻ Pip", { color: TEAL, bold: true }));
    out.push(...block(e.reply ?? e.assistant, width, { color: "#d1d5db" }));
    out.push(L(""));
  }
  // Waiting for an answer (hide one that has just been saved to the history, to avoid a double for a split second).
  const answered = new Set(data.history.filter((h) => h.ts).map((h) => h.you));
  const dots = ".".repeat((Date.now() / 400) % 4 | 0);
  for (const m of inflight) {
    if (answered.has(m.text) && data.history.some((h) => h.you === m.text && h.ts >= m.ts)) continue;
    out.push(L(`› you  ${hhmm(m.ts)} · ${where(m.source)}`, { color: "#60a5fa", bold: true }));
    out.push(...block(m.text, width, {}));
    out.push(m.state === "thinking" ? L(`✻ Pip is thinking${dots}`, { color: TEAL }) : L("⏳ queued, Pip will get to it next", { dim: true }));
    out.push(L(""));
  }
  return out;
}

// Days from today to that date (0 = today, 1 = tomorrow, -1 = yesterday).
const dayOffset = (d, now = new Date()) =>
  Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);

// "2026-11-11 15:00" → "tomorrow 15:00", "today 23:59", "Sat 15 Nov 09:00": easier to read than the raw date.
export function friendly(s, now = new Date()) {
  const d = store.parseLocal(s);
  if (!d) return s || "";
  const time = String(s).length > 10 ? ` ${String(s).slice(11, 16)}` : "";
  const off = dayOffset(d, now);
  if (off === 0) return `today${time}`;
  if (off === 1) return `tomorrow${time}`;
  if (off === -1) return `yesterday${time}`;
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}${time}`;
}

// Which group a task goes in on the Tasks view.
export function taskGroup(t, now = new Date()) {
  const d = store.parseLocal(t.due);
  if (!d) return "No date";
  const off = dayOffset(d, now);
  if (off < 0 || (String(t.due).length > 10 && d < now)) return "Overdue";
  if (off === 0) return "Today";
  if (off === 1) return "Tomorrow";
  if (off < 7) return "This week";
  return "Later";
}
const GROUPS = ["Overdue", "Today", "Tomorrow", "This week", "Later", "No date"];
const GROUP_COLOR = { Overdue: "#ef4444", Today: "#f59e0b", Tomorrow: TEAL };

// Open tasks in the order the Tasks tab shows them (by group, then by time): what ↑↓ move through.
export function taskOrder(tasks, now = new Date()) {
  const key = (t) => store.parseLocal(t.due)?.getTime() ?? Infinity;
  const open = tasks.filter((t) => !t.done).sort((a, b) => key(a) - key(b) || a.id - b.id);
  return GROUPS.flatMap((g) => open.filter((t) => taskGroup(t, now) === g));
}

function taskLines(data, width, selId = null) {
  const now = new Date();
  const open = data.tasks.filter((t) => !t.done);
  const key = (t) => store.parseLocal(t.due)?.getTime() ?? Infinity;
  open.sort((a, b) => key(a) - key(b) || a.id - b.id);
  const out = [L(`${open.length} open · ${data.tasks.length - open.length} done   (↑↓ pick · Enter = done · /undo · /remove task N · /clear tasks · or just tell Pip)`, { dim: true })];
  // Today's progress: tasks due today, and how many are done (a little bar to fill up).
  const today = store.formatLocal(now, false);
  const dueToday = data.tasks.filter((t) => String(t.due || "").startsWith(today));
  if (dueToday.length) {
    const doneToday = dueToday.filter((t) => t.done).length;
    const bar = "▰".repeat(doneToday) + "▱".repeat(dueToday.length - doneToday);
    const cheer = doneToday === dueToday.length ? "  all done for today! 🎉" : doneToday ? "  keep going 💪" : "";
    out.push({ parts: [{ text: "Today ", bold: true }, { text: bar.slice(0, 20), color: TEAL }, { text: `  ${doneToday} of ${dueToday.length} done${cheer}`, dim: !cheer }] });
  }
  if (!open.length) out.push(L(""), L("Nothing to do. Nice!", { color: TEAL }));
  for (const g of GROUPS) {
    const list = open.filter((t) => taskGroup(t, now) === g);
    if (!list.length) continue;
    out.push(L(""), L(`${g} (${list.length})`, { bold: true, color: GROUP_COLOR[g], dim: !GROUP_COLOR[g] }));
    for (const t of list) {
      const due = t.due ? `  ${friendly(t.due, now)}` : "";
      // The reminder's time only, when it's on the same day as the task.
      const sameDay = t.remind_at && t.due && t.remind_at.slice(0, 10) === t.due.slice(0, 10);
      const remind = `${t.remind_at ? `  ⏰ ${sameDay ? t.remind_at.slice(11, 16) : friendly(t.remind_at, now)}` : ""}${t.repeat ? `  ↻ ${t.repeat}` : ""}`;
      const sel = t.id === selId;
      out.push({ sel, parts: [
        { text: sel ? "▶ " : "● ", color: sel ? TEAL : PRI[t.priority] || PRI.normal, bold: sel },
        { text: `#${t.id} `, dim: true },
        { text: t.title, bold: true, color: sel ? TEAL : undefined },
        { text: due, color: GROUP_COLOR[g], dim: !GROUP_COLOR[g] },
        { text: remind, dim: true },
        { text: sel ? "   ↵ done" : "", color: TEAL },
      ] });
      if (t.notes) out.push(...block(t.notes, width, { dim: true }, "     "));
    }
  }
  const done = data.tasks.filter((t) => t.done).slice(-5).reverse();
  if (done.length) {
    out.push(L(""), L("Recently done", { dim: true, bold: true }));
    for (const t of done) out.push(L(`  ✓ #${t.id} ${t.title}`, { dim: true }));
  }
  return out;
}

// Drafts waiting for your yes, newest first: what ↑↓ move through on the Drafts tab.
export const draftOrder = (drafts) => drafts.filter((d) => d.status === "pending").reverse();

function draftLines(data, width, selId = null) {
  const pending = draftOrder(data.drafts);
  const out = [L("Nothing is sent to anyone until you say so and press y.  (↑↓ pick · Enter = send, asks y/n · /discard N)", { color: TEAL }), L("")];
  if (!pending.length) out.push(L("No drafts. Try: tell Sam I'll be 10 minutes late", { dim: true }));
  for (const d of pending) {
    const sel = d.id === selId;
    out.push({ sel, parts: [{ text: sel ? "▶ " : "", color: TEAL, bold: true }, { text: `#${d.id} `, dim: true }, { text: `→ ${d.toName}`, bold: true, color: sel ? TEAL : undefined }, { text: `  written ${friendly(d.created)}`, dim: true }, { text: sel ? "   ↵ send (asks y/n)" : "", color: TEAL }] });
    out.push(...block(`“${d.text}”`, width, {}, "   "));
    out.push(L(`   /send ${d.id}   /discard ${d.id}`, { dim: true }), L(""));
  }
  const old = data.drafts.filter((d) => d.status !== "pending").slice(-6).reverse();
  if (old.length) {
    out.push(L("History", { dim: true, bold: true }));
    for (const d of old) {
      const color = d.status === "sent" ? TEAL : d.status === "failed" ? "#ef4444" : undefined;
      // ✓✓ when WhatsApp says it reached their phone (src/delivery.js), ✓ when it's only sent so far.
      const tick = d.status === "sent" ? (d.delivered ? ` ✓✓ delivered ${friendly(d.delivered)}` : " ✓") : "";
      out.push({ parts: [{ text: `  ${d.status}`, color, dim: !color }, { text: tick, color: TEAL }, { text: `  #${d.id} → ${d.toName}: ${d.text}`, dim: true }] });
    }
  }
  return out;
}

// "in 25 min", "in 3 h", "in 2 days" (for the next reminder).
function inTime(d, now = new Date()) {
  const min = Math.round((d - now) / 60000);
  if (min < 1) return "now";
  if (min < 90) return `in ${min} min`;
  if (min < 36 * 60) return `in ${Math.round(min / 60)} h`;
  return `in ${Math.round(min / 1440)} days`;
}
const clipTo = (s, n) => {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return [...t].length > n ? [...t].slice(0, n - 1).join("") + "…" : t;
};

// The Today tab: everything that needs you, on one screen. Built only from what's already on this PC (tasks, drafts,
// applications, the question Pip is waiting on, jobs, and which chats have new messages). No AI.
export function todayLines(data, width, now = new Date(), jobs = []) {
  const out = [L(now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }), { bold: true, color: TEAL })];
  let things = 0;
  const section = (title, color) => out.push(L(""), L(title, { bold: true, color, dim: !color }));
  const open = taskOrder(data.tasks, now);
  const taskRow = (t, color) => ({ parts: [
    { text: "  ● ", color: PRI[t.priority] || PRI.normal },
    { text: `#${t.id} `, dim: true },
    { text: t.title, bold: true },
    { text: t.due ? `  ${friendly(t.due, now)}` : "", color, dim: !color },
    { text: t.remind_at && !t.reminded ? `  ⏰ ${t.remind_at.slice(11, 16)}` : "", dim: true },
  ] });

  if (data.waiting) {
    things++;
    section("❓ Pip is waiting for your answer", "#fbbf24");
    out.push(...block(plain(data.waiting.question).replace(/\s*\(waiting for yes\/no\)\s*$/, ""), width, {}, "  "));
  }
  if (jobs.length) {
    things++;
    section(`🛠️ Working on the laptop (${jobs.length})`, "#fbbf24");
    for (const j of jobs) out.push(L(`  #${j.id} ${j.progress || j.state}`, {}));
  }
  const overdue = open.filter((t) => taskGroup(t, now) === "Overdue");
  if (overdue.length) {
    things++;
    section(`Overdue (${overdue.length})`, GROUP_COLOR.Overdue);
    overdue.slice(0, 4).forEach((t) => out.push(taskRow(t, GROUP_COLOR.Overdue)));
    if (overdue.length > 4) out.push(L(`  …and ${overdue.length - 4} more on the Tasks tab`, { dim: true }));
  }
  const today = open.filter((t) => taskGroup(t, now) === "Today");
  if (today.length) {
    things++;
    section(`Today (${today.length})`, GROUP_COLOR.Today);
    today.slice(0, 6).forEach((t) => out.push(taskRow(t, GROUP_COLOR.Today)));
    if (today.length > 6) out.push(L(`  …and ${today.length - 6} more on the Tasks tab`, { dim: true }));
  }
  const next = open
    .filter((t) => t.remind_at && !t.reminded && store.parseLocal(t.remind_at) > now)
    .sort((a, b) => store.parseLocal(a.remind_at) - store.parseLocal(b.remind_at))[0];
  if (next) {
    out.push(L(""), { parts: [{ text: "⏰ Next reminder: ", bold: true }, { text: next.title }, { text: `  ${inTime(store.parseLocal(next.remind_at), now)} (${friendly(next.remind_at, now)})`, dim: true }] });
  }
  const drafts = draftOrder(data.drafts);
  if (drafts.length) {
    things++;
    section(`📝 Drafts waiting for your yes (${drafts.length})`, "#fbbf24");
    for (const d of drafts.slice(0, 3)) out.push({ parts: [{ text: `  #${d.id} `, dim: true }, { text: `→ ${d.toName}: `, bold: true }, { text: `“${clipTo(d.text, Math.max(20, width - 24 - strWidth(d.toName)))}”` }] });
  }
  const inbox = data.inbox || [];
  if (inbox.length) {
    things++;
    section(`💬 New on WhatsApp (${inbox.length} chat${inbox.length === 1 ? "" : "s"})`, "#60a5fa");
    out.push(L(`  ${clipTo(inbox.slice(0, 5).map((x) => `${x.chat.name} (${x.count})`).join(" · "), width - 4)}`, {}));
    out.push(L("  /inbox to read them", { dim: true }));
  }
  const soon = (data.apps || [])
    .filter((a) => ["interview", "test"].includes(a.status) && a.when && store.parseLocal(a.when) > now)
    .sort((a, b) => store.parseLocal(a.when) - store.parseLocal(b.when));
  if (soon.length) {
    things++;
    section("💼 Coming up", "#f59e0b");
    for (const a of soon.slice(0, 3)) out.push({ parts: [{ text: `  ${a.status === "interview" ? "🎤" : "📝"} ` }, { text: a.company, bold: true }, { text: ` ${a.status}`, dim: true }, { text: `  ${friendly(a.when, now)}`, color: "#f59e0b" }] });
  }
  const tomorrow = open.filter((t) => taskGroup(t, now) === "Tomorrow");
  if (tomorrow.length) {
    section(`Tomorrow (${tomorrow.length})`, GROUP_COLOR.Tomorrow);
    out.push(L(`  ${clipTo(tomorrow.map((t) => t.title).join(" · "), width - 4)}`, { dim: true }));
  }
  if (data.outbox) out.push(L(""), L(`📮 ${data.outbox} message${data.outbox === 1 ? "" : "s"} from Pip waiting for WhatsApp to come back`, { color: "#f59e0b" }));
  if (!things) out.push(L(""), L("All clear: nothing due, nothing waiting for you. 🎉", { color: TEAL }));
  return out;
}

// The Inbox tab: chats where other people wrote in the last day, newest first, with the latest line of each. Read
// from the search index on this PC: nothing is marked as read on WhatsApp, and none of it goes to the AI.
export function inboxLines(items, width, selId = null, connected = true) {
  const out = [L("New from other people, last 24 hours. Reading here never marks them as read.", { dim: true })];
  if (!connected) out.push(L("WhatsApp isn't connected right now, so this is what I saw earlier.", { color: "#f59e0b" }));
  if (!items.length) return [...out, L(""), L("Nothing new. 🎉", { color: TEAL })];
  for (const x of items) {
    const sel = x.chat.id === selId;
    const last = x.last;
    const body = last.hasMedia ? `📎 ${last.filename || last.type}${last.body ? ` — ${last.body}` : ""}` : last.body;
    const who = x.chat.isGroup ? `${last.from}: ` : "";
    out.push(L(""), { sel, parts: [
      { text: sel ? "▶ " : "  ", color: TEAL, bold: true },
      { text: x.chat.name, bold: true, color: sel ? TEAL : "#60a5fa" },
      { text: `  ${x.count} new · ${hhmm(last.ts * 1000)}`, dim: true },
      { text: sel ? "   ↵ open" : "", color: TEAL },
    ] });
    out.push(L(`    ${clipTo(who + body, Math.max(20, width - 6))}`, { color: "#d1d5db" }));
  }
  return out;
}

// The knowledge graph (src/graph.js): what Pip knows and how things connect. With nothing picked, the most connected
// things as little trees; type a name in this tab (or /know name) to explore one.
const KIND_COLOR = { person: "#60a5fa", company: "#f59e0b", course: "#a78bfa", project: "#2dd4bf", place: "#f472b6", task: "#22c55e", date: "#9ca3af", note: "#fbbf24", thing: "#e5e7eb", event: "#fb923c", you: TEAL };
function graphTree(nb, out, { max = 10, kids = 3 } = {}) {
  const k = nb.node.kind;
  out.push({ parts: [{ text: `${graph.ICON[k] || "•"} ` }, { text: nb.node.label, bold: true, color: KIND_COLOR[k] }, { text: k !== "thing" ? `  ${k}` : "", dim: true }] });
  const branches = nb.tree.slice(0, max);
  if (!branches.length) out.push(L("   └─ nothing linked yet", { dim: true }));
  branches.forEach((b, i) => {
    const last = i === branches.length - 1;
    const item = (prefix, x) => ({ parts: [
      { text: prefix, color: "#4b5563" },
      { text: `${x.out ? "" : "← "}${x.rel} ${x.out ? "→ " : ""}`, dim: true },
      { text: `${graph.ICON[x.other?.kind] || "•"} ${x.other?.label || "?"}`, color: KIND_COLOR[x.other?.kind] },
      { text: x.learned ? `  #${x.learned}` : "", dim: true },
    ] });
    out.push(item(`   ${last ? "└" : "├"}─ `, b));
    b.children.slice(0, kids).forEach((c, j) => out.push(item(`   ${last ? " " : "│"}    ${j === Math.min(kids, b.children.length) - 1 ? "└" : "├"}─ `, c)));
  });
}
function safeGraph() {
  try {
    return graph.buildGraph();
  } catch {
    return null;
  }
}
function graphLines(data, focus) {
  const g = data.graph;
  if (!g) return [L("Building the picture…", { dim: true })];
  const out = [];
  if (focus) {
    const nb = graph.neighborhood(focus, g);
    out.push(L(`Exploring “${focus}” · type another name · Esc for the overview · /unlearn N removes a learned link`, { dim: true }), L(""));
    if (!nb) return [...out, L(`I don't know anything about “${focus}” yet.`, { dim: true })];
    graphTree(nb, out, { max: 14, kids: 4 });
    return out;
  }
  const o = graph.overview(g);
  const counts = Object.entries(o.count).map(([k, v]) => ({ text: `${graph.ICON[k] || "•"} ${graph.kindCount(k, v)}  `, color: KIND_COLOR[k] }));
  out.push({ parts: counts.length ? counts : [{ text: "Nothing yet. Tell Pip about your life and it'll start connecting things.", dim: true }] });
  out.push(L(`${o.edges} links · ${o.learned} learned from what you said · type a name to explore it`, { dim: true }));
  for (const hub of o.hubs.slice(0, 6)) {
    out.push(L(""));
    graphTree(graph.neighborhood(hub.label, g), out, { max: 4, kids: 1 });
  }
  const learned = graph.listLearned().slice(-6).reverse();
  if (learned.length) {
    out.push(L(""), L("Learned from what you said (newest first)", { dim: true, bold: true }));
    for (const l of learned) out.push(L(`  #${l.id} ${l.from} —${l.relation}→ ${l.to}`, { dim: true }));
  }
  return out;
}

// Your internship / job applications (src/apps.js), by status.
const APP_ORDER = ["offer", "interview", "test", "applied", "rejected"];
const APP_STYLE = { offer: ["🎉", "#22c55e"], interview: ["🎤", "#f59e0b"], test: ["📝", "#f59e0b"], applied: ["📨", "#9ca3af"], rejected: ["✖", "#6b7280"] };
function appLines(data) {
  const apps = data.apps || [];
  const out = [L("“applied to Zomato for SDE intern” · “interview at Zomato on 20 Nov 10am” · /apps check (email)", { dim: true })];
  if (!apps.length) return [...out, L(""), L("No applications logged yet.", { dim: true })];
  for (const s of APP_ORDER) {
    const list = apps.filter((a) => a.status === s);
    if (!list.length) continue;
    const [icon, color] = APP_STYLE[s];
    out.push(L(""), L(`${icon} ${s[0].toUpperCase()}${s.slice(1)} (${list.length})`, { bold: true, color }));
    for (const a of list) {
      out.push({ parts: [
        { text: `  #${a.id} `, dim: true },
        { text: a.company, bold: s !== "rejected", dim: s === "rejected" },
        { text: a.role ? ` · ${a.role}` : "", dim: true },
        { text: a.when && ["interview", "test"].includes(s) ? `  ${friendly(a.when)}` : "", color },
        { text: `  applied ${friendly(a.applied)}`, dim: true },
      ] });
    }
  }
  return out;
}

// The Dev tab: Pip's self-fixes (src/dev.js). Live progress of a running one, then each fix with what was wrong,
// how it was fixed, its checks and what you can do next. Built from data/dev.json and the running jobs.
const DEV_COLOR = { "ready to ship": "#22c55e", "waiting for your answer": "#fbbf24", "tests failed": "#ef4444", failed: "#ef4444", "rolled back": "#f59e0b", working: TEAL, shipping: TEAL };
export function devLines(data, width, jobs = []) {
  const d = data.dev || { items: [], lessons: 0 };
  const out = [
    L("/dev <what to fix or add> · ship N (make it live) · drop N · /dev #N <answer or change>", { dim: true }),
    L(`📘 ${d.lessons} lesson${d.lessons === 1 ? "" : "s"} learned so far (docs/SELF-FIX.md): each fix reads them first and adds its own.`, { dim: true }),
  ];
  const running = jobs.filter((j) => j.dev);
  for (const j of running) {
    out.push(L(""), L(`🛠️ Self-fix #${j.dev} · job #${j.id} · working now`, { bold: true, color: TEAL }));
    out.push(...block(j.progress || j.state, width, { color: "#e5e7eb" }));
  }
  // Hidden by /clear dev (src/clear.js): finished fixes you tidied away (/dev all still lists them).
  const items = [...(d.items || [])].reverse().filter((x) => !x.hidden && !(x.state === "working" && running.some((j) => j.dev === x.id)));
  if (!items.length && !running.length) return [...out, L(""), L("No self-fixes yet. Try: /dev the /week list skips Sundays", { dim: true })];
  for (const x of items.slice(0, 12)) {
    const color = DEV_COLOR[x.state];
    out.push(L(""), { parts: [
      { text: `${dev.stateIcon(x.state)} #${x.id} `, bold: true, color },
      { text: x.state, color, bold: true },
      { text: x.updated ? `  ${hhmm(x.updated)}` : "", dim: true },
      { text: x.files?.length ? `  · ${x.files.length} file${x.files.length === 1 ? "" : "s"}` : "", dim: true },
    ] });
    out.push(...block(`“${x.title || x.request}”`, width, {}));
    if (x.question && x.state === "waiting for your answer") out.push(...block(`❓ ${x.question}  → /dev #${x.id} your answer`, width, { color: "#fbbf24" }));
    if (x.issue) out.push(...block(`What was wrong: ${x.issue}`, width, { color: "#d1d5db" }));
    if (x.fix) out.push(...block(`How it was fixed: ${x.fix}`, width, { color: "#d1d5db" }));
    if (x.tests) out.push(L(`  Checks: ${x.tests}`, { dim: true }));
    if (x.state === "ready to ship") out.push(L(`  → ship ${x.id} to make it live · drop ${x.id} to throw it away`, { color: "#22c55e" }));
  }
  return out;
}
function safeDev() {
  try {
    return { items: dev.loadDev().items, lessons: dev.lessonCount() };
  } catch {
    return { items: [], lessons: 0 };
  }
}

function resultLines(results, empty, width, files) {
  if (!results) return [L(empty, { dim: true })];
  if (!results.items.length) return [L(`Nothing found for “${results.query}”.`, { dim: true })];
  const took = results.ms !== undefined ? ` in ${results.ms < 1 ? results.ms.toFixed(2) : Math.round(results.ms)} ms` : "";
  const out = [L(`${results.items.length} result(s) for “${results.query}”${took}${files ? "   (/get N to fetch a file)" : ""}`, { dim: true }), L("")];
  results.items.forEach((m, i) => {
    out.push(...wrap(index.describe(m), width - 6).map((t, j) => (j ? L(`     ${t}`) : { parts: [{ text: `${String(i + 1).padStart(3)}. `, color: TEAL }, { text: t, color: m.hasMedia ? "#fbbf24" : undefined }] })));
  });
  return out;
}

function fileLines(data, results, width) {
  const out = resultLines(results, "Type part of a file name to find it in your chats. Then /get N.", width, true);
  let saved = [];
  try {
    saved = fs.readdirSync(FILES_DIR).sort().reverse().slice(0, 10);
  } catch {}
  if (saved.length) {
    out.push(L(""), L(`Saved files (${FILES_DIR})`, { dim: true, bold: true }));
    for (const f of saved) out.push(L(`  📎 ${f.replace(/^\d+_/, "")}`, { dim: true }));
  }
  return out;
}

function qrLines() {
  return [
    L("Link WhatsApp: on your phone open WhatsApp → Settings → Linked devices → Link a device, and scan:", { color: TEAL, bold: true }),
    L(""),
    ...status.qr.split("\n").map((t) => L(t)),
  ];
}

// ---- rendering helpers ----

function Line({ line, width }) {
  if (line.parts) {
    return h(Text, { wrap: "truncate" }, ...line.parts.map((p, i) =>
      h(Text, { key: i, color: p.color, dimColor: p.dim, bold: p.bold }, p.text)));
  }
  return h(Text, { wrap: "truncate", color: line.color, dimColor: line.dim, bold: line.bold }, line.text || " ");
}

function cellsToRow(cells, key) {
  // merge runs of equal style to keep the element count small
  const runs = [];
  for (const c of cells) {
    const last = runs[runs.length - 1];
    if (last && last.fg === c.fg && last.bg === c.bg) last.text += c.ch;
    else runs.push({ text: c.ch, fg: c.fg, bg: c.bg });
  }
  return h(Text, { key, wrap: "truncate" }, ...runs.map((r, i) => h(Text, { key: i, color: r.fg, backgroundColor: r.bg }, r.text)));
}

// Speech bubble at most `maxWidth` columns wide; long text wraps onto up to 3 lines instead of being cut off.
function bubbleBox(text, maxWidth) {
  const inner = Math.max(4, maxWidth - 4);
  let rows = wrap(text, inner);
  if (rows.length > 3) {
    rows = rows.slice(0, 3);
    let last = rows[2];
    while (last && strWidth(last) > inner - 1) last = [...last].slice(0, -1).join("");
    rows[2] = last + "…";
  }
  const w = Math.max(...rows.map(strWidth));
  return [`╭${"─".repeat(w + 2)}╮`, ...rows.map((r) => `│ ${r}${" ".repeat(w - strWidth(r))} │`), `╰${"─".repeat(w + 2)}╯`];
}

// ---- the app ----

export function App() {
  const { exit } = useApp();
  const { stdout } = useStdout();
  const [size, setSize] = useState({ cols: stdout.columns || 100, rows: stdout.rows || 32 });
  const [, setTick] = useState(0);
  const [view, setView] = useState("chat");
  // The prompt: text + cursor position (in characters, emoji-safe)
  // Kept in a ref too, so Enter always submits what is really typed (even if you press it a split second after typing).
  const [edit, setEditState] = useState({ text: "", pos: 0 });
  const editRef = useRef(edit);
  const setEdit = (v) => {
    const next = typeof v === "function" ? v(editRef.current) : v;
    editRef.current = next;
    setEditState(next);
  };
  const setInput = (t) => setEdit({ text: t, pos: [...t].length });
  const [history, setHistory] = useState([]);
  const [histPos, setHistPos] = useState(-1);
  const [scroll, setScroll] = useState(0);
  const maxScrollRef = useRef(0); // how far up the current view can go (PgUp stops at the top)
  const [confirm, setConfirm] = useState(null);
  const [search, setSearch] = useState(null);
  const [fileSearch, setFileSearch] = useState(null);
  const [graphFocus, setGraphFocus] = useState(null); // the name being explored in the Graph tab
  const [flash, setFlash] = useState(null);
  const [local, setLocal] = useState([]); // replies to commands like /memory (shown in Chat, not sent to Claude)
  const pipRef = useRef(pip.createPip());
  const dataRef = useRef(null);
  const typingRef = useRef(0);
  const ctrlCRef = useRef(0); // first Ctrl+C press (quit needs two)
  const [picked, setPicked] = useState({}); // the row ↑↓ chose on each pickable tab: { tasks: id, drafts: id, inbox: chatId }
  const followRef = useRef(false); // keep the picked row in sight (until you scroll with PgUp/PgDn)
  const shownScrollRef = useRef(0); // where the view is really scrolled to right now
  const undoRef = useRef(null); // the task you last finished with Enter (for /undo)

  const reload = () => {
    const state = store.loadState();
    dataRef.current = {
      tasks: store.loadTasks().tasks,
      drafts: store.loadDrafts().drafts,
      history: state.history,
      apps: store.loadApps().apps,
      dev: safeDev(), // self-fixes (src/dev.js)
      waiting: store.getPending(), // the question Pip is waiting on (asked on WhatsApp too)
      outbox: store.loadOutbox().length, // messages kept until WhatsApp is back (src/outbox.js)
      quiet: Boolean(state.quiet),
      topic: state.topic || null, // the topic you're in (src/topics.js); null = the main conversation
      scene: state.scene || "auto", // Pip's background (src/scene.js): auto follows the clock; /scene to change
      graph: safeGraph(), // the knowledge graph (src/graph.js), rebuilt with the rest (reads are cached)
      inbox: index.recentActivity(Math.floor(Date.now() / 1000) - 24 * 3600, 12), // chats with new messages (local index)
    };
  };
  if (!dataRef.current) reload();

  useEffect(() => {
    const onResize = () => setSize({ cols: stdout.columns, rows: stdout.rows });
    stdout.on("resize", onResize);
    const P = pipRef.current;
    const onUpdate = () => reload();
    const onIncoming = (text) => {
      reload();
      pip.react(P, "alert", 1500, "Got your WhatsApp message!");
      setView("chat");
      setScroll(0);
    };
    const onDraft = (d) => pip.say(P, `Draft #${d.id} for ${d.toName} is ready ✉`, 5000);
    const onNotice = () => pip.react(P, "alert", 2500, "Reminder! Check your chat ⏰");
    const onThinking = (on) => {
      reload(); // the answer is in the history now: show it straight away
      if (!on) pip.react(P, "happy", 1600, "Done!");
    };
    const onFatal = (why) => {
      noteExit(String(why || "I restarted"));
      pip.say(P, why, 5000);
      setTimeout(async () => {
        await stop();
        process.exit(status.exitCode ?? 1); // start.bat restarts the assistant (0: the keep-alive does, in a new window)
      }, 1500);
    };
    core.on("update", onUpdate);
    core.on("incoming", onIncoming);
    core.on("draft", onDraft);
    core.on("notice", onNotice);
    core.on("thinking", onThinking);
    core.on("fatal", onFatal);
    const onUsage = (text) => {
      pip.react(P, "alert", 3000, "Heads up: over half my Claude budget used (estimate)!");
      setLocal((l) => [...l.slice(-30), { you: "(usage alert)", reply: text, source: "here", ts: Date.now() }]);
    };
    core.on("usage", onUsage);
    // Replies to commands (from here or from your phone) go into the chat timeline.
    const onCommand = (e) => {
      reload();
      setLocal((l) => [...l.slice(-30), e]);
    };
    core.on("command", onCommand);
    // /resume: the old conversation replaces this one on screen straight away.
    const onResumed = () => {
      stdout.write("\x1b[2J\x1b[3J\x1b[H");
      reload();
      setLocal([]);
      setView("chat");
      setScroll(0);
    };
    core.on("resumed", onResumed);
    // /clear (src/clear.js): the screen drops what it was showing too, not just the saved data.
    const onCleared = (keys = []) => {
      stdout.write("\x1b[2J\x1b[3J\x1b[H");
      reload();
      if (keys.includes("chat")) setLocal([]);
      setSearch(null);
      setFileSearch(null);
      setScroll(0);
    };
    core.on("cleared", onCleared);
    // Windows doesn't always report window resizes, so ask for the real size every half second.
    // On a change, wipe the screen once so no pieces of the old, bigger layout are left behind.
    let last = { cols: stdout.columns, rows: stdout.rows };
    const sizeTimer = setInterval(() => {
      let cols = stdout.columns;
      let rows = stdout.rows;
      try {
        const [c, r] = stdout.getWindowSize?.() || [];
        if (c > 0 && r > 0) [cols, rows] = [c, r];
      } catch {}
      if (cols === last.cols && rows === last.rows) return;
      last = { cols, rows };
      try {
        stdout.columns = cols;
        stdout.rows = rows;
      } catch {}
      stdout.write("\x1b[2J\x1b[3J\x1b[H");
      stdout.emit("resize");
    }, 500);
    const timer = setInterval(() => setTick((t) => t + 1), 200);
    const slow = setInterval(reload, 1500); // safety net: the chat never lags more than 1.5 s behind (reads are cached)
    // A hello that fits the time of day.
    const hello = { morning: "Good morning! Ready when you are ☀️", day: "Hi! I'm Pip, your assistant ✻", evening: "Good evening! How was your day? 🌇", night: "Hi, night owl! I'm here ✨" }[periodAt()];
    pip.say(P, hello, 5000);
    return () => {
      clearInterval(timer);
      clearInterval(sizeTimer);
      clearInterval(slow);
      stdout.off("resize", onResize);
      core.off("update", onUpdate);
      core.off("incoming", onIncoming);
      core.off("draft", onDraft);
      core.off("notice", onNotice);
      core.off("thinking", onThinking);
      core.off("fatal", onFatal);
      core.off("usage", onUsage);
      core.off("command", onCommand);
      core.off("resumed", onResumed);
      core.off("cleared", onCleared);
    };
  }, []);

  const P = pipRef.current;
  const typing = Date.now() - typingRef.current < 1500;
  const stageW = size.cols - 1;
  pip.step(P, { maxX: Math.max(0, Math.min(stageW - pip.W - 24, 70)),thinking: status.thinking, working: Boolean(status.indexing || status.jobsRunning), typing });

  const say = (text, ms) => pip.say(P, text, ms);
  const note = (text) => {
    setFlash(text);
    setTimeout(() => setFlash((f) => (f === text ? null : f)), 4000);
  };

  // Quitting on purpose: Pip stays off until you start it again (keepalive.ps1 leaves it alone).
  async function quit() {
    noteExit("you quit", { stopped: true });
    say("Bye for now! 👋", 2000);
    await stop();
    exit();
    setTimeout(() => process.exit(0), 200);
  }

  // The y/n question. Unanswered, it gives up after CONFIRM_MS as a no (2026-11-12: one sat on screen for 9 hours,
  // Pip counted as busy the whole time, so nothing else ran and it never restarted onto new code).
  function askYesNo(draft) {
    return new Promise((resolve) => {
      const c = { draft, resolve: (yes) => (clearTimeout(c.timer), resolve(yes)) };
      c.timer = setTimeout(() => {
        setConfirm((cur) => (cur === c ? null : cur));
        c.resolve(false);
        note(`⏱️ No answer in ${Math.max(1, Math.round(CONFIRM_MS / 60000))} minutes, so I didn't ${draft.kind === "laptop" ? "start it" : "send it"}. Ask again when you're ready.`);
      }, CONFIRM_MS);
      setConfirm(c);
    });
  }
  function confirmSend(draft) {
    if (draft?.kind === "laptop") {
      setView("chat");
      return askYesNo(draft);
    }
    if (!draft || draft.status !== "pending") return Promise.resolve(true); // core reports the error
    setView("drafts");
    return askYesNo(draft);
  }

  async function submit(raw) {
    // On the Dev tab, /clean or /clear means the Dev tab (owner's request, 2026-11-12), not the chat.
    const text = view === "dev" && /^\/(?:clean|clear)$/i.test(raw.trim()) ? "/clear dev" : raw.trim();
    if (!text) return;
    setHistory((hs) => [...hs.slice(-50), text]);
    setHistPos(-1);
    setScroll(0);
    const lower = text.toLowerCase();
    let m;

    if (["/quit", "/exit"].includes(lower)) return quit();
    if (FRESH_CHAT.test(lower)) {
      process.stdout.write("\x1b[2J\x1b[3J\x1b[H"); // clear the screen and scrollback
      setLocal([]);
      setView("chat");
      await ask("/new"); // instant: learning is saved in the background; the reply arrives as a "command" event
      reload();
      return pip.react(P, "happy", 1800, "Fresh chat! ✨");
    }
    if (lower === "/pet") return pip.react(P, "pet", 2600, PET_LINES[Math.floor(Math.random() * PET_LINES.length)]);
    if (lower === "/dance") return pip.react(P, "happy", 3500, "♪ nya nya ♪");
    // /scene day | night | evening | morning | auto | off: Pip's background (auto follows your clock).
    if ((m = lower.match(/^\/scene(?:\s+(\w+))?$/))) {
      const pickScene = m[1] || "auto";
      if (![...PERIODS, "auto", "off"].includes(pickScene)) return note("Try /scene morning · day · evening · night · auto · off");
      store.saveState({ ...store.loadState(), scene: pickScene });
      reload();
      const line = { off: "Plain background it is.", auto: "Following your clock again 🕰️", morning: "Good morning! ☀️", day: "What a nice day ☁️", evening: "Ooh, a sunset 🌇", night: "Look at the stars ✨" }[pickScene];
      return pip.react(P, "happy", 2000, line);
    }
    if (lower === "/nap") return pip.react(P, "sleep", 6000, "zzz… (press any key)");
    // /undo: the task you just finished with Enter on the Tasks tab is open again.
    if (lower === "/undo") {
      const t = undoRef.current;
      if (!t) return note("Nothing to undo. (/undo brings back a task you finished with Enter on the Tasks tab.)");
      store.setDone([t.id], false);
      undoRef.current = null;
      reload();
      return note(`↩️ #${t.id} ${t.title} is open again.`);
    }
    // /copy: a reply's clean text onto the Windows clipboard (src/clipboard.js). Only this PC; nothing is sent anywhere.
    if ((m = lower.match(/^\/copy(?:\s+(.+))?$/))) {
      const pick = pickCopy(m[1], chatTimeline(dataRef.current.history, local, store.parseLocal));
      if (pick.error) return note(pick.error);
      const ok = await toClipboard(pick.text);
      if (!ok) return note("⚠️ Couldn't reach the clipboard. Shift+drag still selects text on the screen.");
      return say(`Copied ${pick.what} 📋 (Ctrl+V to paste)`, 2500);
    }
    if (lower === "/help") {
      setView("chat");
      return note("/new · /resume · #topic · /topics · /clear · /week · /apps · /jobs · Tab: views · ? words · /memory · /picks · /quiet · /send N · /done N · /copy · /pet · /quit");
    }
    const viewCmd = lower.match(/^\/(chat|tasks|drafts|search|files|log|graph|today|inbox|apps|dev)$/);
    if (viewCmd) {
      setScroll(0);
      return setView(viewCmd[1]);
    }
    // The Graph tab: type a name to explore it (or "/know name" from any tab); "/know" alone shows the overview.
    if ((m = text.match(/^\/know(?:\s+(.+))?$/i)) && !/^learned$/i.test(m[1] || "")) {
      setView("graph");
      setGraphFocus(m[1] ? m[1].trim() : null);
      setScroll(0);
      return;
    }
    if (view === "graph" && !text.startsWith("/") && !text.startsWith("#")) {
      setGraphFocus(text);
      setScroll(0);
      return;
    }

    if ((m = text.match(/^\/search\s+(.+)/i)) || (view === "search" && !text.startsWith("/"))) {
      const q = m ? m[1] : text;
      setView("search");
      const t0 = performance.now();
      const items = index.search(q, { limit: 50 });
      const ms = performance.now() - t0;
      setSearch({ query: q, items, ms });
      return say(`Found ${items.length} in ${Math.max(1, Math.round(ms))} ms ⚡`, 2500);
    }
    if ((m = text.match(/^\/files?\s+(.+)/i)) || (view === "files" && !text.startsWith("/"))) {
      const q = m ? m[1] : text;
      setView("files");
      const items = index.findFiles(q, 30);
      setFileSearch({ query: q, items });
      return say(items.length ? `${items.length} file(s) found. /get N` : "No files by that name 🤔", 2500);
    }
    if ((m = lower.match(/^\/get\s+(\d+)$/))) {
      const item = fileSearch?.items[Number(m[1]) - 1];
      if (!item) return note(`No file #${m[1]} in the last file search.`);
      say("Fetching that file…", 3000);
      const reply = await fetchFile(item.id);
      note(plain(reply).split("\n")[0]);
      return pip.react(P, reply.startsWith("⚠️") ? "alert" : "happy", 1500);
    }

    // Instant local search: "? words"
    if (text.startsWith("?")) {
      const q = text.slice(1).trim();
      if (!q) return;
      const t0 = performance.now();
      const items = index.search(q, { limit: 50 });
      setView("search");
      setSearch({ query: q, items, ms: performance.now() - t0 });
      return say(`Found ${items.length} in ${Math.max(1, Math.round(performance.now() - t0))} ms ⚡`, 2500);
    }

    // Commands handled by the engine, and everything else → Claude. (The newer ones — /week, /apps, /picks, /unpick,
    // /quiet, /mail — used to be turned away here as "Unknown command"; they only worked from WhatsApp.)
    const laptopCmd = /^\/(screenshot|status|battery|lock|cancel|pc|doc|get-pc|shutdown|restart|sleep|open|run|jobs?|stop|rerun)\b/i.test(text);
    const engineCmd = laptopCmd || /^\/(send|discard|done|del|delete|remove|rm|watch|unwatch|web|daily|memory|forget|drafts|tasks|ask|haiku|pip|usage|doctor|selftest|chat|resume|why|projects|week|apps|picks|unpick|quiet|unquiet|mail|topics|clear|clean|know|unlearn|recall|bots?|council|team|smart|think|mistakes|answers|forget-answer|dev|ship|drop)\b/i.test(text);
    const chatCmd = /^\/(ask|haiku|pip|smart|think)\b/i.test(text); // plain Haiku chat, switching modes, thinking harder
    if (!text.startsWith("/") || engineCmd) {
      // Show the chat for conversation and for commands with longer answers; quick ones just flash a note.
      const showChat = !engineCmd || chatCmd || laptopCmd || /^\/(memory|usage|doctor|selftest|chat|resume|why|projects|week|apps|picks|mail|topics|clear|clean|know|mistakes|answers|dev|ship|drop|web|jobs)\b/i.test(text);
      if (showChat) setView("chat");
      const reply = await ask(text, { confirmSend });
      reload();
      if (engineCmd && !showChat && view !== "chat") note(plain(reply).split("\n")[0]);
      return;
    }
    // A typo ("/jbos"): the closest real command goes into the box, ready for Enter.
    const word = text.split(" ")[0];
    const typo = suggestCommand(word);
    if (typo) setInput(typo + (text.includes(" ") ? text.slice(text.indexOf(" ")) : ""));
    note(typo ? `No command ${word}. Did you mean ${typo}? It's in the box: press Enter.` : `Unknown command ${word}. Type / to see them all.`);
  }

  // The rows ↑↓ move through on the tab you're on, and what Enter does with the picked one.
  function pickRows() {
    const d = dataRef.current;
    if (view === "tasks") return taskOrder(d.tasks).map((t) => ({ id: t.id, task: t }));
    if (view === "drafts") return draftOrder(d.drafts).map((x) => ({ id: x.id, draft: x }));
    if (view === "inbox") return (d.inbox || []).map((x) => ({ id: x.chat.id, chat: x.chat }));
    return [];
  }
  async function act(row) {
    if (row.task) {
      // Finished: the next row is picked, and /undo brings this one back.
      const rows = pickRows();
      const at = rows.findIndex((r) => r.id === row.id);
      store.setDone([row.id], true);
      undoRef.current = { id: row.id, title: row.task.title };
      setPicked((p) => ({ ...p, tasks: (rows[at + 1] || rows[at - 1])?.id ?? null }));
      reload();
      pip.react(P, "happy", 1500, "One down! ✔");
      return note(`☑️ Done: #${row.id} ${row.task.title}   (/undo to bring it back)`);
    }
    if (row.draft) {
      // The same path as typing /send N: you still get the y/n question before anything goes out.
      await ask(`/send ${row.id}`, { confirmSend });
      return reload();
    }
    if (row.chat) {
      setView("chat");
      setScroll(0);
      await ask(`/chat ${row.chat.name}`, { confirmSend });
      return reload();
    }
  }

  useInput((ch, key) => {
    // The mouse (owner, 2026-11-13: "when i scroll wheel up i cant scroll up to the chat instead it just picks the last
    // thing i typed"): on the full screen, Windows Terminal turned the wheel into ↑/↓, which is the history of what you
    // typed. Pip now asks for real mouse events (runTui): the wheel scrolls, clicks are ignored. Shift+drag still selects.
    const mouse = /^\[<(\d+);\d+;\d+[Mm]$/.exec(ch || "");
    if (mouse) {
      const btn = Number(mouse[1]);
      if (btn === 64 || btn === 65) {
        const from = followRef.current ? shownScrollRef.current : Math.min(scroll, maxScrollRef.current);
        followRef.current = false;
        const dir = (btn === 64 ? 1 : -1) * (view === "chat" || view === "log" ? 1 : -1);
        setScroll(Math.max(0, Math.min(maxScrollRef.current, from + dir * 3)));
      }
      return;
    }
    pip.poke(P);
    // Ctrl+C twice to quit: once is easy to press by accident (e.g. copying text), and Pip should stay on.
    if (key.ctrl && ch === "c") {
      if (Date.now() - (ctrlCRef.current || 0) < 3000) return quit();
      ctrlCRef.current = Date.now();
      return note("Press Ctrl+C again to quit Pip (it stays off until you start it). Or type /quit.");
    }

    if (confirm) {
      if (ch?.toLowerCase() === "y") {
        confirm.resolve(true);
        setConfirm(null);
        say(confirm.draft.kind === "laptop" ? "On it! 💪" : `Sending to ${confirm.draft.toName}… 📤`, 2500);
      } else if (ch?.toLowerCase() === "n" || key.escape) {
        confirm.resolve(false);
        setConfirm(null);
        say("Okay, not sent.", 2000);
      }
      return;
    }

    // Typing a command ("/dr"): Tab finishes it from the menu instead of switching tabs.
    const menu = commandMenu(editRef.current.text);
    if (key.tab && menu.length && !key.shift) return setInput(menu[0].cmd + (menu[0].arg ? " " : ""));
    // On a pickable tab with an empty box: ↑↓ choose a row, Enter acts on it.
    const rows = !editRef.current.text && PICKABLE.has(view) ? pickRows() : null;
    if (rows && (key.upArrow || key.downArrow)) {
      if (!rows.length) return;
      const at = rows.findIndex((r) => r.id === picked[view]);
      const to = at < 0 ? (key.downArrow ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + (key.downArrow ? 1 : -1)));
      followRef.current = true;
      return setPicked((p) => ({ ...p, [view]: rows[to].id }));
    }
    if (rows && key.return) {
      const row = rows.find((r) => r.id === picked[view]);
      if (!row) return note(rows.length ? "Pick a row with ↑↓ first, then Enter." : "Nothing here to pick.");
      return void act(row).catch((e) => note(`Error: ${e.message}`));
    }
    if (key.tab) {
      const i = VIEWS.indexOf(view);
      setView(i < 0 ? "chat" : VIEWS[(i + (key.shift ? VIEWS.length - 1 : 1)) % VIEWS.length]); // from /apps, /log…: Chat
      setScroll(0);
      return;
    }
    if (key.escape) {
      setInput("");
      // In the Graph tab, Esc goes back from one thing to the overview first.
      if (view === "graph" && graphFocus) return setGraphFocus(null);
      setView("chat");
      return;
    }
    // PgUp stops at the top of the chat: it used to keep counting, so coming back down took just as many PgDn presses.
    // Chat and Log start at the bottom (PgUp goes back in time); the other tabs start at the top (PgDn goes on).
    if (key.pageUp || key.pageDown) {
      const from = followRef.current ? shownScrollRef.current : Math.min(scroll, maxScrollRef.current);
      followRef.current = false;
      const dir = (key.pageUp ? 1 : -1) * (view === "chat" || view === "log" ? 1 : -1);
      return setScroll(Math.max(0, Math.min(maxScrollRef.current, from + dir * 8)));
    }
    if (key.upArrow) {
      if (!history.length) return;
      const pos = histPos < 0 ? history.length - 1 : Math.max(0, histPos - 1);
      setHistPos(pos);
      return setInput(history[pos]);
    }
    if (key.downArrow) {
      if (histPos < 0) return;
      const pos = histPos + 1;
      if (pos >= history.length) {
        setHistPos(-1);
        return setInput("");
      }
      setHistPos(pos);
      return setInput(history[pos]);
    }
    if (key.return) {
      const text = editRef.current.text;
      setInput("");
      submit(text).catch((e) => note(`Error: ${e.message}`));
      return;
    }
    // Editing: ←/→ move, Ctrl+A/Ctrl+E start/end, Ctrl+U clear, Ctrl+W delete word, Backspace deletes before the cursor.
    const edits = (fn) => setEdit((e) => fn([...e.text], e.pos));
    if (key.leftArrow) return edits((c, p) => ({ text: c.join(""), pos: Math.max(0, p - 1) }));
    if (key.rightArrow) return edits((c, p) => ({ text: c.join(""), pos: Math.min(c.length, p + 1) }));
    if (key.ctrl && ch === "a") return edits((c) => ({ text: c.join(""), pos: 0 }));
    if (key.ctrl && ch === "e") return edits((c) => ({ text: c.join(""), pos: c.length }));
    if (key.ctrl && ch === "u") return setEdit({ text: "", pos: 0 });
    if (key.ctrl && ch === "w") {
      return edits((c, p) => {
        let s = p;
        while (s > 0 && c[s - 1] === " ") s--;
        while (s > 0 && c[s - 1] !== " ") s--;
        return { text: [...c.slice(0, s), ...c.slice(p)].join(""), pos: s };
      });
    }
    if (key.backspace || key.delete) {
      return edits((c, p) => (p === 0 ? { text: c.join(""), pos: 0 } : { text: [...c.slice(0, p - 1), ...c.slice(p)].join(""), pos: p - 1 }));
    }
    if (key.ctrl || key.meta) return;
    if (ch) {
      typingRef.current = Date.now();
      // pasted text: turn line breaks into spaces instead of gluing words together
      const clean = ch.replace(/\r\n|\r|\n/g, " ").replace(/[\x00-\x1f\x7f]/g, "");
      if (clean) edits((c, p) => ({ text: [...c.slice(0, p), ...clean, ...c.slice(p)].join(""), pos: p + [...clean].length }));
    }
  });

  // ---- layout ----
  // One column spare: writing into the very last column makes some Windows terminals wrap the line.
  const cols = Math.max(30, size.cols - 1);
  const width = cols - 2;
  const data = dataRef.current;
  const pendingDrafts = data.drafts.filter((d) => d.status === "pending").length;
  const openTasks = data.tasks.filter((t) => !t.done).length;

  // Stage: aura line + 7 sprite rows + ground
  const catGrid = pip.pixels(pip.pose(P, { typing }));
  const cells = pip.toCells(catGrid);
  const aura = pip.aura(P);
  let bubble = P.bubble;
  if (!bubble && status.whatsapp === "qr") bubble = "Scan the QR code to link WhatsApp!";
  if (!bubble && P.mode === "work" && status.thinking) bubble = "Working hard on it… almost there!";
  if (!bubble && status.indexing) bubble = `Reading your chats… ${status.indexing.done}/${status.indexing.total}`;
  if (!bubble && status.thinking) bubble = "Hmm, let me think…";
  if (!bubble && P.mode === "idle" && P.play % 40 > 5 && P.play % 40 < 12) bubble = "yarn! ♪";
  // Short or narrow window: drop the aura line, then swap the big sprite for a one-line Pip, so the chat keeps room.
  const showSprite = size.rows >= 22 && cols >= 50;
  const showAura = showSprite && size.rows >= 30;

  // Bubble: on whichever side of Pip has room (right preferred), never wider than that side.
  const rightRoom = cols - (P.x + pip.W) - 1; // a 1-column gap after Pip
  const leftRoom = P.x - 1; // a 1-column gap before Pip
  const need = bubble ? strWidth(bubble) + 4 : 0;
  let side = null;
  if (bubble && rightRoom >= 12 && (rightRoom >= need || rightRoom >= leftRoom)) side = "right";
  else if (bubble && leftRoom >= 12) side = "left";
  const bubbleRows = side ? bubbleBox(bubble, Math.min(60, side === "right" ? rightRoom : leftRoom)) : null;
  const bubbleW = bubbleRows ? strWidth(bubbleRows[0]) : 0;
  const bubbleTop = 1;

  const stage = [];
  const sceneMode = data.scene || "auto";
  if (showSprite && sceneMode !== "off") {
    // Pip in its little world (src/scene.js): the scene fills the whole stage, Pip on top, then the aura and the
    // speech bubble written over it (the bubble on a solid box so it's always easy to read).
    const auraRows = showAura ? 1 : 0;
    const period = PERIODS.includes(sceneMode) ? sceneMode : periodAt();
    const world = overlay(sceneGrid(cols, pip.H + auraRows * 2, P.frame, { period }), catGrid, P.x, auraRows * 2);
    const rows = pip.toCells(world);
    const write = (r, x, text, fg, bg) => {
      if (!rows[r]) return;
      for (const ch of text) {
        const w = charWidth(ch);
        if (x < 0 || x + w > cols) break;
        const back = bg || rows[r][x]?.bg || rows[r][x]?.fg;
        rows[r][x] = { ch, fg, bg: back };
        if (w === 2) rows[r][x + 1] = { ch: "", fg, bg: back };
        x += w;
      }
    };
    if (auraRows && aura?.text?.trim()) {
      const lead = aura.text.length - aura.text.trimStart().length;
      write(0, Math.min(P.x + 13, cols - 4) + lead, aura.text.trim(), aura.color, skyColor(period, 1, pip.H + 2));
    }
    if (bubbleRows) {
      const bx = side === "right" ? P.x + pip.W + 1 : Math.max(0, P.x - bubbleW - 1);
      bubbleRows.forEach((line, i) => write(auraRows + bubbleTop + i, bx, line, "#e5e7eb", "#1b1e27"));
    }
    rows.forEach((row, y) => stage.push(h(Box, { key: y, height: 1, width: cols, overflow: "hidden" }, cellsToRow(row, "s"))));
  } else if (showSprite) {
    if (showAura) stage.push(h(Text, { key: "aura", color: aura?.color, wrap: "truncate" }, " ".repeat(Math.min(P.x + 13, cols - 4)) + (aura?.text || " ")));
    cells.forEach((row, y) => {
      const bubbleLine = bubbleRows && y >= bubbleTop && y < bubbleTop + bubbleRows.length ? bubbleRows[y - bubbleTop] : null;
      const parts = [];
      if (bubbleLine && side === "left") {
        const leftX = Math.max(0, P.x - bubbleW - 1);
        parts.push(h(Text, { key: "pad" }, " ".repeat(leftX)));
        parts.push(h(Text, { key: "b", color: "#e5e7eb" }, bubbleLine));
        parts.push(h(Text, { key: "pad2" }, " ".repeat(Math.max(1, P.x - leftX - bubbleW))));
      } else {
        parts.push(h(Text, { key: "pad" }, " ".repeat(P.x)));
      }
      parts.push(cellsToRow(row, "s"));
      if (bubbleLine && side === "right") parts.push(h(Text, { key: "b", color: "#e5e7eb" }, " " + bubbleLine));
      stage.push(h(Box, { key: y, height: 1, width: cols, overflow: "hidden" }, ...parts));
    });
  } else {
    stage.push(h(Text, { key: "mini", wrap: "truncate" },
      h(Text, { color: "#9ca3af", bold: true }, " =^.^= Pip"),
      h(Text, { color: "#e5e7eb" }, bubble ? `  “${bubble}”` : "")));
  }
  stage.push(h(Text, { key: "ground", color: "#374151" }, "▔".repeat(cols)));

  const speaking = botOfTopic(data.topic);
  // The bots row (2026-11-14): who's on the team right now (● there, ◐ out of usage for now, ○ not set up), the bot
  // you're talking to, teams at work and how much Pip can recall. Left out in a short window, where every row counts.
  const hudRows = [];
  if (size.rows >= 26 && cols >= 70) {
    let online = [];
    let working = [];
    let kept = 0;
    try {
      online = botsOnline();
      working = teamsNow();
      kept = recallCount();
    } catch {}
    hudRows.push(h(Text, { key: "hud", wrap: "truncate" },
      h(Text, { color: "#a78bfa", bold: true }, " ⬡ bots "),
      ...online.flatMap((b) => [
        h(Text, { key: b.name + "d", color: !b.ready ? "#6b7280" : b.out ? "#f59e0b" : "#22c55e" }, !b.ready ? " ○" : b.out ? " ◐" : " ●"),
        h(Text, { key: b.name, dimColor: !b.ready }, ` ${b.label}${b.out ? " (resting)" : b.note ? ` (${b.note})` : ""}`),
      ]),
      h(Text, { dimColor: true }, " │ "),
      h(Text, { color: speaking ? "#c4b5fd" : undefined, dimColor: !speaking }, speaking ? `talking to @${speaking}` : "@coder @study @coach @writer"),
      ...working.map((t) => h(Text, { key: "team" + t.id, color: "#fbbf24" }, ` │ 👥 team #${t.id} ${gauge((t.done / t.total) * 100, t.total)} ${t.done}/${t.total} parts`)),
      h(Text, { dimColor: true }, ` │ 🗂️ ${kept} past chats to recall · /council · /team`)));
  }

  // Status bar (plan % is an estimate from Pip's own Claude calls — the bigger of the 5-hour and weekly figures)
  const u = usage.summary();
  const planPct = Math.round(Math.max(u.session.pct, u.week.pct) * 100);
  const waDot = { ready: ["●", "#22c55e"], qr: ["●", "#f59e0b"], starting: ["○", "#f59e0b"], disconnected: ["●", "#ef4444"] }[status.whatsapp];
  const statusBar = h(Text, { wrap: "truncate" },
    h(Text, { color: TEAL, bold: true }, " ✻ "),
    ...sweep("My Assistant").map(([ch, color], i) => h(Text, { key: "b" + i, color, bold: true }, ch)),
    h(Text, {}, " "),
    h(Text, { dimColor: true }, " │ "),
    h(Text, { color: waDot[1] }, waDot[0]),
    h(Text, {}, ` WhatsApp ${status.whatsapp === "ready" ? status.name : status.whatsapp === "qr" ? "· scan QR" : status.whatsapp}`),
    // Messages kept while WhatsApp was away (they go out, marked late, when it's back) and /quiet: near the front, so
    // a narrow window never cuts them off.
    data.outbox ? h(Text, { color: "#f59e0b" }, ` · 📮 ${data.outbox} waiting to send`) : null,
    data.quiet ? h(Text, { dimColor: true }, " · 🤫 quiet") : null,
    speaking ? h(Text, { color: "#c4b5fd", bold: true }, ` · ${allBots()[speaking].icon} @${speaking}`) : data.topic ? h(Text, { color: "#c4b5fd", bold: true }, ` · 🏷️ #${data.topic}`) : null,
    h(Text, { dimColor: true }, " │ "),
    h(Text, {}, status.mode),
    h(Text, { color: "#c4b5fd", bold: true }, status.chatMode === "haiku" ? "  ✦ Haiku chat" : ""),
    h(Text, { dimColor: true }, " │ "),
    h(Text, {}, status.indexing ? `indexing ${status.indexing.done}/${status.indexing.total}` : `${(status.indexed || 0).toLocaleString()} msgs searchable`),
    h(Text, { dimColor: true }, " │ "),
    h(Text, { color: planPct >= 80 ? "#ef4444" : planPct >= 50 ? "#f59e0b" : TEAL }, gauge(planPct)),
    h(Text, { color: planPct >= 50 ? "#f59e0b" : undefined, dimColor: planPct < 50 }, ` plan ~${planPct}% (est.)`),
  );

  // Running jobs: one live line each, with the progress bar ("🛠️ #5 ▓▓▓▓░░░░░░ ~40% · writing snake.html · 3 min").
  const jobRows = (status.jobs || []).slice(0, 2).map((j) =>
    h(Text, { key: `job${j.id}`, wrap: "truncate" },
      h(Text, { color: "#fbbf24", bold: true }, ` 🛠️ #${j.id} `),
      h(Text, { color: "#e5e7eb" }, j.progress || `${j.state} · ${Math.round((Date.now() - j.started) / 60000)} min`)));

  // Tabs
  const openApps = (data.apps || []).filter((a) => !["offer", "rejected"].includes(a.status)).length;
  const readyFixes = (data.dev?.items || []).filter((d) => ["ready to ship", "waiting for your answer"].includes(d.state)).length;
  const badge = { tasks: openTasks, drafts: pendingDrafts, apps: openApps, inbox: (data.inbox || []).length, dev: readyFixes };
  // Little icons on the tabs when there's room for them.
  const ICON = { inbox: "📥", today: "☀️", chat: "💬", tasks: "✅", drafts: "📝", apps: "💼", graph: "🕸️", search: "🔎", files: "📎", dev: "🔧", log: "📜" };
  const icons = cols >= 118;
  // A view opened by command (/apps, /log…) shows after the row while you're on it, with how to leave it.
  const shownTabs = VIEWS.includes(view) ? VIEWS : [...VIEWS, view];
  const tabs = h(Text, { wrap: "truncate" }, " ", ...shownTabs.map((v, i) => {
    const active = v === view;
    const label = ` ${icons ? `${ICON[v]} ` : ""}${LABEL[v]}${badge[v] ? ` ${badge[v]}` : ""} `;
    return h(Text, { key: v, bold: active, color: active ? "#06201c" : v === "drafts" && badge.drafts ? "#fbbf24" : "#9ca3af", backgroundColor: active ? TEAL : undefined }, (i === VIEWS.length ? "  " : "") + label);
  }), h(Text, { dimColor: true }, !VIEWS.includes(view) ? "  Esc ↩ back" : cols >= 100 ? "   Tab ⇥ to switch · /inbox /apps /know /log for more" : ""));

  // Main content
  // Rows: stage + status + tabs + content + prompt (3) + footer, plus one spare row. Filling the very last row makes
  // the terminal scroll, which leaves bits of old frames on screen.
  // The question Pip is waiting on (e.g. asked on WhatsApp): always in sight above the prompt, with how to answer.
  const w = data.waiting;
  const waitingRow = w && !confirm
    ? h(Text, { key: "waiting", wrap: "truncate" },
        h(Text, { color: "#fbbf24", bold: true }, " ❓ Waiting for you: "),
        h(Text, {}, plain(w.question).replace(/\s*\(waiting for yes\/no\)\s*$/, "")),
        h(Text, { dimColor: true }, String(w.type || "").startsWith("confirm_") ? "  · type yes or no" : "  · type your answer"),
        w.then?.length ? h(Text, { dimColor: true }, `  · ${w.then.length} more after this`) : null)
    : null;
  // Typing a command: the matching ones, with a few words each, right above the box (Tab finishes the first).
  const menu = confirm ? [] : commandMenu(edit.text);
  const menuRows = menu.map((c, i) =>
    h(Text, { key: "menu" + i, wrap: "truncate" },
      h(Text, { color: i ? "#9ca3af" : TEAL, bold: !i }, (i ? "   " : " ⇥ ") + c.cmd.padEnd(12)),
      h(Text, { dimColor: true }, " " + c.desc)));
  const contentH = Math.max(3, size.rows - stage.length - 1 - hudRows.length - jobRows.length - 1 - 3 - 1 - 1 - (waitingRow ? 1 : 0) - menuRows.length);
  let lines;
  if (status.qr) lines = qrLines();
  else if (view === "chat") lines = chatLines(data, width, local, status.inflight);
  else if (view === "today") lines = todayLines(data, width, new Date(), status.jobs || []);
  else if (view === "inbox") lines = inboxLines(data.inbox || [], width, picked.inbox, status.whatsapp === "ready");
  else if (view === "tasks") lines = taskLines(data, width, picked.tasks);
  else if (view === "drafts") lines = draftLines(data, width, picked.drafts);
  else if (view === "apps") lines = appLines(data);
  else if (view === "graph") lines = graphLines(data, graphFocus);
  else if (view === "search") lines = resultLines(search, "Type words to search all your chats (stays on this PC).", width, false);
  else if (view === "files") lines = fileLines(data, fileSearch, width);
  else if (view === "dev") lines = devLines(data, width, status.jobs || []);
  else lines = logLines.slice(-300).flatMap((t) => wrap(t, width).map((x) => L(x, { dim: true })));

  const anchorBottom = view === "chat" || view === "log";
  const maxScroll = Math.max(0, lines.length - contentH);
  maxScrollRef.current = maxScroll;
  let s = Math.min(scroll, maxScroll);
  // Keep the picked row in sight while you move with ↑↓.
  const selAt = followRef.current && !anchorBottom ? lines.findIndex((l) => l.sel) : -1;
  if (selAt >= 0) s = Math.max(0, Math.min(maxScroll, selAt < s + 1 ? selAt - 2 : selAt > s + contentH - 3 ? selAt - contentH + 3 : s));
  shownScrollRef.current = s;
  const visible = anchorBottom
    ? lines.slice(Math.max(0, lines.length - contentH - s), lines.length - s)
    : lines.slice(s, s + contentH);
  const content = h(Box, { flexDirection: "column", height: contentH, paddingX: 1, overflow: "hidden" },
    ...visible.map((line, i) => h(Line, { key: i, line, width })));

  // Prompt
  const haikuMode = status.chatMode === "haiku";
  // The empty prompt shows a different idea every few seconds, so you find out what Pip can do.
  const tip = TIPS[Math.floor(Date.now() / 9000) % TIPS.length];
  const placeholder = { search: "Search your chats…", files: "Find a file by name…", graph: "Type a name to explore (a person, company, course, project…)",
    inbox: "↑↓ pick a chat, Enter opens it… or tell Pip: reply to Sam", tasks: "↑↓ pick a task, Enter marks it done… or tell Pip a new one",
    drafts: "↑↓ pick a draft, Enter sends it (asks y/n)… or tell Pip: make it shorter",
    dev: "/dev what to fix or add in Pip… · ship N · drop N · /dev #N your answer" }[view] ||
    (haikuMode ? "Ask Claude Haiku anything… (/pip to go back)" : `Tell Pip what you need… try: ${tip}`);
  const promptBox = confirm
    ? h(Box, { borderStyle: "round", borderColor: "#fbbf24", paddingX: 1 },
        confirm.draft.kind === "laptop"
          // [y/n] goes first: a long title is cut off at the right edge, and the key hint went with it (2026-11-12).
          ? h(Text, { wrap: "truncate" }, h(Text, { bold: true }, "Press y or n · "), h(Text, { color: "#fbbf24", bold: true }, `🖥️ ${confirm.draft.title}?`))
          : h(Text, { wrap: "truncate" }, h(Text, { bold: true }, "Press y or n · "), h(Text, { color: "#fbbf24", bold: true }, `Send draft #${confirm.draft.id} to ${confirm.draft.toName}? `),
            h(Text, {}, `“${confirm.draft.text}”`)))
    : h(Box, { borderStyle: "round", borderColor: status.thinking ? "#f59e0b" : "#4b5563", paddingX: 1 },
        h(Text, { wrap: "truncate" }, h(Text, { color: haikuMode ? "#c4b5fd" : TEAL, bold: true }, haikuMode ? "✦ " : "› "),
          ...promptParts(edit, placeholder, Math.max(10, cols - 8))));

  const footer = h(Text, { dimColor: true, wrap: "truncate" },
    flash ? ` ${flash}`
      : PICKABLE.has(view) ? ` ↑↓ pick · ↵ ${{ inbox: "open the chat", tasks: "mark done", drafts: "send (asks y/n)" }[view]} · ⇥ next tab · Esc chat · type / for commands`
      : " ↵ send · ⇥ tabs · /inbox /apps /know /log for more · type / for commands · ↑↓ history · wheel or PgUp/PgDn scrolls · /quit");

  return h(Box, { flexDirection: "column", width: cols },
    ...stage, statusBar, ...hudRows, ...jobRows, tabs, content, ...(waitingRow ? [waitingRow] : []), ...menuRows, promptBox, footer);
}

export function runTui() {
  // Full screen, like vim or htop: Pip draws on the terminal's alternate screen, which has no scrollback, so old frames
  // no longer pile up above it (owner, 2026-11-10: "why can i scroll infinitely"). The normal screen comes back when
  // Pip closes. PgUp/PgDn scroll the chat inside Pip. PIP_ALT_SCREEN=0 turns this off.
  if (process.stdout.isTTY && process.env.PIP_ALT_SCREEN !== "0") {
    // Mouse wheel events (SGR mode) instead of ↑/↓ keys, so the wheel scrolls the chat. PIP_MOUSE=0 turns this off.
    const mouse = process.env.PIP_MOUSE !== "0";
    process.stdout.write(`\x1b[?1049h\x1b[2J\x1b[H${mouse ? "\x1b[?1000h\x1b[?1006h" : ""}`);
    process.on("exit", () => {
      try {
        process.stdout.write(`${mouse ? "\x1b[?1000l\x1b[?1006l" : ""}\x1b[?1049l`);
      } catch {}
    });
  }
  start();
  render(h(App), { exitOnCtrlC: false, patchConsole: false });
}
