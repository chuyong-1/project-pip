// The pieces of Pip's screen, built from what App knows (src/tui.js): Pip's stage, the status bar, the bots row, the
// job lines, the tab row, the content area, the prompt and the footer. Plain functions of their inputs: no state, no
// keys, nothing sent anywhere. (Split out of App on 2026-12-04, which had grown to 725 lines.)
import React from "react";
import { Box, Text } from "ink";
import * as pip from "../mascot.js";
import { sceneGrid, overlay, periodAt, skyColor, PERIODS } from "../scene.js";
import { lines as logLines } from "../console-capture.js";
import { botOfTopic, allBots } from "../bots.js";
import { botsOnline, teamsNow } from "../laptop-control.js";
import { count as recallCount } from "../recall.js";
import { TEAL, L, plain, wrap, strWidth, charWidth, sweep, gauge, pulseColor, spinner, auroraGround, hhmm } from "./text.js";
import { promptParts, Line, cellsToRow, bubbleBox } from "./render.js";
import { chatLines } from "./chat.js";
import { taskLines } from "./tasks.js";
import { draftLines } from "./drafts.js";
import { todayLines, inboxLines } from "./today.js";
import { graphLines } from "./graph.js";
import { appLines } from "./apps.js";
import { devLines } from "./devtab.js";
import { resultLines, fileLines, qrLines } from "./search.js";

const h = React.createElement;

// The Tab row keeps only the everyday tabs (owner's choice, 2026-11-12: "there are way too many tabs… keep only those
// important": Today, Chat, Tasks, Drafts, Dev). The others still exist and open with a command (/inbox, /apps, /know,
// "? words", /file, /log); Esc goes back to Chat, and Tab from one of them goes on to Chat. Today shows new WhatsApp chats.
export const VIEWS = ["today", "chat", "tasks", "drafts", "dev"];
export const LABEL = { inbox: "Inbox", today: "Today", chat: "Chat", tasks: "Tasks", drafts: "Drafts", apps: "Apps", graph: "Graph", search: "Search", files: "Files", dev: "Dev", log: "Log" };
const ICON = { inbox: "📥", today: "☀️", chat: "💬", tasks: "✅", drafts: "📝", apps: "💼", graph: "🕸️", search: "🔎", files: "📎", dev: "🔧", log: "📜" };
// Tabs where ↑↓ pick a row and Enter acts on it (when the input is empty).
export const PICKABLE = new Set(["inbox", "tasks", "drafts"]);
const TIPS = [
  "remind me to call mom at 6pm", "tell Sam I'm running late", "#study make flashcards for OS unit 3", "/week",
  "applied to Zomato for SDE intern", "did Ling reply?", "check whatsapp", "/scene night", "/pet", "/help",
  "send me the lease pdf", "any internship interviews?", "/clear", "/apps",
];

// What Pip says in its bubble when nothing else is being said.
export function bubbleText(P, status) {
  if (P.bubble) return P.bubble;
  if (status.whatsapp === "qr") return "Scan the QR code to link WhatsApp!";
  if (P.mode === "work" && status.thinking) return "Working hard on it… almost there!";
  if (status.indexing) return `Reading your chats… ${status.indexing.done}/${status.indexing.total}`;
  if (status.thinking) return "Hmm, let me think…";
  if (P.mode === "idle" && P.play % 40 > 5 && P.play % 40 < 12) return "yarn! ♪";
  return null;
}

// Pip's stage: aura line + 7 sprite rows + the aurora ground. A short or narrow window drops the aura line, then swaps
// the big sprite for a one-line Pip, so the chat keeps room.
export function stageRows(P, { cols, rows, typing, scene = "auto", status }) {
  const catGrid = pip.pixels(pip.pose(P, { typing }));
  const aura = pip.aura(P);
  const bubble = bubbleText(P, status);
  const showSprite = rows >= 22 && cols >= 50;
  const showAura = showSprite && rows >= 30;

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
  if (showSprite && scene !== "off") {
    // Pip in its little world (src/scene.js): the scene fills the whole stage, Pip on top, then the aura and the
    // speech bubble written over it (the bubble on a solid box so it's always easy to read).
    const auraRows = showAura ? 1 : 0;
    const period = PERIODS.includes(scene) ? scene : periodAt();
    const world = overlay(sceneGrid(cols, pip.H + auraRows * 2, P.frame, { period }), catGrid, P.x, auraRows * 2);
    const grid = pip.toCells(world);
    const write = (r, x, text, fg, bg) => {
      if (!grid[r]) return;
      for (const ch of text) {
        const w = charWidth(ch);
        if (x < 0 || x + w > cols) break;
        const back = bg || grid[r][x]?.bg || grid[r][x]?.fg;
        grid[r][x] = { ch, fg, bg: back };
        if (w === 2) grid[r][x + 1] = { ch: "", fg, bg: back };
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
    grid.forEach((row, y) => stage.push(h(Box, { key: y, height: 1, width: cols, overflow: "hidden" }, cellsToRow(row, "s"))));
  } else if (showSprite) {
    if (showAura) stage.push(h(Text, { key: "aura", color: aura?.color, wrap: "truncate" }, " ".repeat(Math.min(P.x + 13, cols - 4)) + (aura?.text || " ")));
    pip.toCells(catGrid).forEach((row, y) => {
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
  // The ground glows like a faint aurora, drifting slowly (and a touch brighter while Pip thinks).
  stage.push(h(Text, { key: "ground", wrap: "truncate" },
    ...auroraGround(cols, Date.now()).map((p, i) => h(Text, { key: i, color: p.color, bold: Boolean(status.thinking) }, p.text))));
  return stage;
}

// The bots row (2026-11-14): who's on the team right now (● there, ◐ out of usage for now, ○ not set up), the bot
// you're talking to, teams at work and how much Pip can recall. Left out in a short window, where every row counts.
export function hudRows({ rows, cols, topic }) {
  if (rows < 26 || cols < 70) return [];
  const speaking = botOfTopic(topic);
  let online = [];
  let working = [];
  let kept = 0;
  try {
    online = botsOnline();
    working = teamsNow();
    kept = recallCount();
  } catch {}
  return [h(Text, { key: "hud", wrap: "truncate" },
    h(Text, { color: "#a78bfa", bold: true }, " ⬡ bots "),
    ...online.flatMap((b) => [
      h(Text, { key: b.name + "d", color: !b.ready ? "#6b7280" : b.out ? "#f59e0b" : "#22c55e" }, !b.ready ? " ○" : b.out ? " ◐" : " ●"),
      h(Text, { key: b.name, dimColor: !b.ready }, ` ${b.label}${b.out ? " (resting)" : b.note ? ` (${b.note})` : ""}`),
    ]),
    h(Text, { dimColor: true }, " │ "),
    h(Text, { color: speaking ? "#c4b5fd" : undefined, dimColor: !speaking }, speaking ? `talking to @${speaking}` : "@coder @study @coach @writer"),
    ...working.map((t) => h(Text, { key: "team" + t.id, color: "#fbbf24" }, ` │ 👥 team #${t.id} ${gauge((t.done / t.total) * 100, t.total)} ${t.done}/${t.total} parts`)),
    h(Text, { dimColor: true }, ` │ 🗂️ ${kept} past chats to recall · /council · /team`))];
}

// Status bar (plan % is an estimate from Pip's own Claude calls — the bigger of the 5-hour and weekly figures).
export function statusBar({ status, data, usage }) {
  const planPct = Math.round(Math.max(usage.session.pct, usage.week.pct) * 100);
  const waDot = { ready: ["●", "#22c55e"], qr: ["●", "#f59e0b"], starting: ["○", "#f59e0b"], offline: ["○", "#ef4444"], disconnected: ["●", "#ef4444"] }[status.whatsapp] || ["○", "#f59e0b"];
  const speaking = botOfTopic(data.topic);
  return h(Text, { wrap: "truncate" },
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
    h(Text, { dimColor: true }, " │ "),
    h(Text, { color: "#9ca3af" }, hhmm(Date.now())),
  );
}

// Running jobs: one live line each, with the progress bar ("🛠️ #5 ▓▓▓▓░░░░░░ ~40% · writing snake.html · 3 min").
export function jobRows(jobs = []) {
  return jobs.slice(0, 2).map((j) =>
    h(Text, { key: `job${j.id}`, wrap: "truncate" },
      h(Text, { color: "#fbbf24", bold: true }, ` 🛠️ #${j.id} `),
      h(Text, { color: "#e5e7eb" }, j.progress || `${j.state} · ${Math.round((Date.now() - j.started) / 60000)} min`)));
}

// The counts on the tabs.
export function badges(data) {
  return {
    tasks: data.tasks.filter((t) => !t.done).length,
    drafts: data.drafts.filter((d) => d.status === "pending").length,
    apps: (data.apps || []).filter((a) => !["offer", "rejected"].includes(a.status)).length,
    inbox: (data.inbox || []).length,
    dev: (data.dev?.items || []).filter((d) => ["ready to ship", "waiting for your answer"].includes(d.state)).length,
  };
}

// The tab row: little icons when there's room. A view opened by command (/apps, /log…) shows after the row while
// you're on it, with how to leave it.
export function tabRow({ view, cols, data }) {
  const badge = badges(data);
  const icons = cols >= 118;
  const shownTabs = VIEWS.includes(view) ? VIEWS : [...VIEWS, view];
  return h(Text, { wrap: "truncate" }, " ", ...shownTabs.map((v, i) => {
    const active = v === view;
    const label = ` ${icons ? `${ICON[v]} ` : ""}${LABEL[v]}${badge[v] ? ` ${badge[v]}` : ""} `;
    return h(Text, { key: v, bold: active, color: active ? "#06201c" : v === "drafts" && badge.drafts ? "#fbbf24" : "#9ca3af", backgroundColor: active ? TEAL : undefined }, (i === VIEWS.length ? "  " : "") + label);
  }), h(Text, { dimColor: true }, !VIEWS.includes(view) ? "  Esc ↩ back" : cols >= 100 ? "   Tab ⇥ to switch · /inbox /apps /know /log for more" : ""));
}

// The question Pip is waiting on (e.g. asked on WhatsApp): always in sight above the prompt, with how to answer.
export function waitingRow(w) {
  if (!w) return null;
  return h(Text, { key: "waiting", wrap: "truncate" },
    h(Text, { color: "#fbbf24", bold: true }, " ❓ Waiting for you: "),
    h(Text, {}, plain(w.question).replace(/\s*\(waiting for yes\/no\)\s*$/, "")),
    h(Text, { dimColor: true }, String(w.type || "").startsWith("confirm_") ? "  · type yes or no" : "  · type your answer"),
    w.then?.length ? h(Text, { dimColor: true }, `  · ${w.then.length} more after this`) : null);
}

// Typing a command: the matching ones, with a few words each, right above the box (Tab finishes the first).
export function menuRows(menu) {
  return menu.map((c, i) =>
    h(Text, { key: "menu" + i, wrap: "truncate" },
      h(Text, { color: i ? "#9ca3af" : TEAL, bold: !i }, (i ? "   " : " ⇥ ") + c.cmd.padEnd(12)),
      h(Text, { dimColor: true }, " " + c.desc)));
}

// The lines of the tab you're on (the QR code takes over while WhatsApp needs linking).
export function viewLines(view, { data, width, local, status, picked, graphFocus, search, fileSearch }) {
  if (status.qr) return qrLines();
  if (view === "chat") return chatLines(data, width, local, status.inflight);
  if (view === "today") return todayLines(data, width, new Date(), status.jobs || []);
  if (view === "inbox") return inboxLines(data.inbox || [], width, picked.inbox, status.whatsapp === "ready");
  if (view === "tasks") return taskLines(data, width, picked.tasks);
  if (view === "drafts") return draftLines(data, width, picked.drafts);
  if (view === "apps") return appLines(data);
  if (view === "graph") return graphLines(data, graphFocus);
  if (view === "search") return resultLines(search, "Type words to search all your chats (stays on this PC).", width, false);
  if (view === "files") return fileLines(data, fileSearch, width);
  if (view === "dev") return devLines(data, width, status.jobs || []);
  return logLines.slice(-300).flatMap((t) => wrap(t, width).map((x) => L(x, { dim: true })));
}

// Which lines are in sight. Chat and Log start at the bottom (PgUp goes back in time); the other tabs start at the top
// (PgDn goes on). While you move with ↑↓ the picked row is kept in sight.
export function visibleLines(lines, { view, height, scroll, follow }) {
  const anchorBottom = view === "chat" || view === "log";
  const maxScroll = Math.max(0, lines.length - height);
  let s = Math.min(scroll, maxScroll);
  const selAt = follow && !anchorBottom ? lines.findIndex((l) => l.sel) : -1;
  if (selAt >= 0) s = Math.max(0, Math.min(maxScroll, selAt < s + 1 ? selAt - 2 : selAt > s + height - 3 ? selAt - height + 3 : s));
  const visible = anchorBottom ? lines.slice(Math.max(0, lines.length - height - s), lines.length - s) : lines.slice(s, s + height);
  return { visible, maxScroll, shown: s };
}

export function contentBox(visible, { height, width }) {
  return h(Box, { flexDirection: "column", height, paddingX: 1, overflow: "hidden" },
    ...visible.map((line, i) => h(Line, { key: i, line, width })));
}

// The grey words in the empty box: what this tab does, or a different idea every few seconds.
export function placeholderFor(view, haikuMode, now = Date.now()) {
  const tip = TIPS[Math.floor(now / 9000) % TIPS.length];
  return { search: "Search your chats…", files: "Find a file by name…", graph: "Type a name to explore (a person, company, course, project…)",
    inbox: "↑↓ pick a chat, Enter opens it… or tell Pip: reply to Sam", tasks: "↑↓ pick a task, Enter marks it done… or tell Pip a new one",
    drafts: "↑↓ pick a draft, Enter sends it (asks y/n)… or tell Pip: make it shorter",
    dev: "/dev what to fix or add in Pip… · ship N · drop N · /dev #N your answer" }[view] ||
    (haikuMode ? "Ask Claude Haiku anything… (/pip to go back)" : `Tell Pip what you need… try: ${tip}`);
}

// The prompt box, or the y/n question in its place.
export function promptBox({ confirm, edit, view, status, cols }) {
  const haikuMode = status.chatMode === "haiku";
  if (confirm) {
    return h(Box, { borderStyle: "round", borderColor: "#fbbf24", paddingX: 1 },
      confirm.draft.kind === "laptop"
        // [y/n] goes first: a long title is cut off at the right edge, and the key hint went with it (2026-11-12).
        ? h(Text, { wrap: "truncate" }, h(Text, { bold: true }, "Press y or n · "), h(Text, { color: "#fbbf24", bold: true }, `🖥️ ${confirm.draft.title}?`))
        : h(Text, { wrap: "truncate" }, h(Text, { bold: true }, "Press y or n · "), h(Text, { color: "#fbbf24", bold: true }, `Send draft #${confirm.draft.id} to ${confirm.draft.toName}? `),
          h(Text, {}, `“${confirm.draft.text}”`)));
  }
  return h(Box, { borderStyle: "round", borderColor: status.thinking ? pulseColor() : "#4b5563", paddingX: 1 },
    h(Text, { wrap: "truncate" },
      // While Pip thinks, the border breathes teal → violet and the prompt mark becomes a spinner.
      h(Text, { color: status.thinking ? pulseColor() : haikuMode ? "#c4b5fd" : TEAL, bold: true }, status.thinking ? `${spinner()} ` : haikuMode ? "✦ " : "› "),
      ...promptParts(edit, placeholderFor(view, haikuMode), Math.max(10, cols - 8))));
}

export function footer({ flash, view }) {
  return h(Text, { dimColor: true, wrap: "truncate" },
    flash ? ` ${flash}`
      : PICKABLE.has(view) ? ` ↑↓ pick · ↵ ${{ inbox: "open the chat", tasks: "mark done", drafts: "send (asks y/n)" }[view]} · ⇥ next tab · Esc chat · type / for commands`
      : " ↵ send · ⇥ tabs · /inbox /apps /know /log for more · type / for commands · ↑↓ history · wheel or PgUp/PgDn scrolls · /quit");
}
