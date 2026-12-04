// Terminal app: Pip the mascot on top, your assistant below. Built with Ink (React for terminals).
// This file is the app's state and what the keys and commands do. The rest lives beside it (2026-12-04, App was 725
// lines): what each tab shows and how the screen is put together in src/views/ (layout.js builds the rows), what a
// typed line means and how keys edit the box in src/tui-input.js, and what happens on the core's events in
// src/tui-events.js. Everything in src/views/ is re-exported for callers and tests.
import React, { useRef, useState } from "react";
import { render, Box, useApp, useInput, useStdout } from "ink";
import * as store from "./store.js";
import * as index from "./messages.js";
import { status, ask, fetchFile, start, stop } from "./core.js";
import * as pip from "./mascot.js";
import * as usage from "./usage.js";
import { noteExit } from "./uptime.js";
import { commandMenu } from "./command-list.js";
import { chatTimeline, pickCopy, toClipboard } from "./clipboard.js";
import { plain } from "./views/text.js";
import { taskOrder } from "./views/tasks.js";
import { draftOrder } from "./views/drafts.js";
import { safeGraph } from "./views/graph.js";
import { safeDev } from "./views/devtab.js";
import * as layout from "./views/layout.js";
import { routeCommand, editKey, nextTab, scrollTo } from "./tui-input.js";
import { useCoreEvents } from "./tui-events.js";
import { setting } from "./settings.js";
export * from "./views/text.js";
export * from "./views/render.js";
export * from "./views/chat.js";
export * from "./views/tasks.js";
export * from "./views/drafts.js";
export * from "./views/today.js";
export * from "./views/graph.js";
export * from "./views/apps.js";
export * from "./views/devtab.js";
export * from "./views/search.js";

const h = React.createElement;
const { VIEWS, PICKABLE } = layout;
const CONFIRM_MS = setting("PIP_CONFIRM_MINUTES") * 60_000; // an unanswered y/n gives up after this
const PET_LINES = ["purrrr ♥", "mrow~ ♥", "hehe that tickles!", "best human!", "*happy kneading*"];
const SCENE_LINE = { off: "Plain background it is.", auto: "Following your clock again 🕰️", morning: "Good morning! ☀️", day: "What a nice day ☁️", evening: "Ooh, a sunset 🌇", night: "Look at the stars ✨" };

// Everything Pip shows, read fresh from disk (the reads are cached).
function loadData() {
  const state = store.loadState();
  return {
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

  const reload = () => (dataRef.current = loadData());
  if (!dataRef.current) reload();
  const P = pipRef.current;
  useCoreEvents({ stdout, P, reload, setSize, setTick, setView, setScroll, setLocal, setSearch, setFileSearch });

  const typing = Date.now() - typingRef.current < 1500;
  const stageW = size.cols - 1;
  pip.step(P, { maxX: Math.max(0, Math.min(stageW - pip.W - 24, 70)), thinking: status.thinking, working: Boolean(status.indexing || status.jobsRunning), typing });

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

  function showSearch(query) {
    if (!query) return;
    setView("search");
    const t0 = performance.now();
    const items = index.search(query, { limit: 50 });
    const ms = performance.now() - t0;
    setSearch({ query, items, ms });
    return say(`Found ${items.length} in ${Math.max(1, Math.round(ms))} ms ⚡`, 2500);
  }

  // A typed line: what it means is decided in src/tui-input.js (routeCommand); this does it.
  async function submit(raw) {
    const r = routeCommand(raw, view);
    if (r.kind === "empty") return;
    const { text } = r;
    setHistory((hs) => [...hs.slice(-50), text]);
    setHistPos(-1);
    setScroll(0);

    switch (r.kind) {
      case "quit":
        return quit();
      case "fresh":
        process.stdout.write("\x1b[2J\x1b[3J\x1b[H"); // clear the screen and scrollback
        setLocal([]);
        setView("chat");
        await ask("/new"); // instant: learning is saved in the background; the reply arrives as a "command" event
        reload();
        return pip.react(P, "happy", 1800, "Fresh chat! ✨");
      case "pet":
        return pip.react(P, "pet", 2600, PET_LINES[Math.floor(Math.random() * PET_LINES.length)]);
      case "dance":
        return pip.react(P, "happy", 3500, "♪ nya nya ♪");
      case "nap":
        return pip.react(P, "sleep", 6000, "zzz… (press any key)");
      case "scene":
        if (!r.ok) return note("Try /scene morning · day · evening · night · auto · off");
        store.saveState({ ...store.loadState(), scene: r.scene });
        reload();
        return pip.react(P, "happy", 2000, SCENE_LINE[r.scene]);
      case "undo": {
        // The task you just finished with Enter on the Tasks tab is open again.
        const t = undoRef.current;
        if (!t) return note("Nothing to undo. (/undo brings back a task you finished with Enter on the Tasks tab.)");
        store.setDone([t.id], false);
        undoRef.current = null;
        reload();
        return note(`↩️ #${t.id} ${t.title} is open again.`);
      }
      case "copy": {
        // A reply's clean text onto the Windows clipboard (src/clipboard.js). Only this PC; nothing is sent anywhere.
        const pick = pickCopy(r.arg, chatTimeline(dataRef.current.history, local, store.parseLocal));
        if (pick.error) return note(pick.error);
        if (!(await toClipboard(pick.text))) return note("⚠️ Couldn't reach the clipboard. Shift+drag still selects text on the screen.");
        return say(`Copied ${pick.what} 📋 (Ctrl+V to paste)`, 2500);
      }
      case "help":
        setView("chat");
        return note("/new · /resume · #topic · /topics · /clear · /week · /apps · /jobs · Tab: views · ? words · /memory · /picks · /quiet · /send N · /done N · /copy · /pet · /quit");
      case "view":
        return setView(r.view);
      case "know":
        setView("graph");
        return setGraphFocus(r.focus);
      case "graph-focus":
        return setGraphFocus(r.focus);
      case "search":
        return showSearch(r.query);
      case "files": {
        setView("files");
        const items = index.findFiles(r.query, 30);
        setFileSearch({ query: r.query, items });
        return say(items.length ? `${items.length} file(s) found. /get N` : "No files by that name 🤔", 2500);
      }
      case "get": {
        const item = fileSearch?.items[r.n - 1];
        if (!item) return note(`No file #${r.n} in the last file search.`);
        say("Fetching that file…", 3000);
        const reply = await fetchFile(item.id);
        note(plain(reply).split("\n")[0]);
        return pip.react(P, reply.startsWith("⚠️") ? "alert" : "happy", 1500);
      }
      case "engine": {
        // Show the chat for conversation and for commands with longer answers; quick ones just flash a note.
        if (r.showChat) setView("chat");
        const reply = await ask(text, { confirmSend });
        reload();
        if (r.command && !r.showChat && view !== "chat") note(plain(reply).split("\n")[0]);
        return;
      }
      default:
        // A typo ("/jbos"): the closest real command goes into the box, ready for Enter.
        if (r.fixed) setInput(r.fixed);
        return note(r.typo ? `No command ${r.word}. Did you mean ${r.typo}? It's in the box: press Enter.` : `Unknown command ${r.word}. Type / to see them all.`);
    }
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
      // Enter is a keypress, not your words, and easy to hit by accident: it still asks y/n first (typing "send #N"
      // or "send it" sends straight away since 2026-11-30, "Send without asking").
      if (!(await confirmSend(row.draft))) return note(`Okay, draft #${row.id} was not sent.`);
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

  // Scrolling by step rows (PgUp/PgDn 8, the wheel 3) from where the view really is.
  function scrollBy(up, step) {
    const from = followRef.current ? shownScrollRef.current : Math.min(scroll, maxScrollRef.current);
    followRef.current = false;
    setScroll(scrollTo(from, { up, step, view, max: maxScrollRef.current }));
  }

  useInput((ch, key) => {
    // The mouse (owner, 2026-11-13: "when i scroll wheel up i cant scroll up to the chat instead it just picks the last
    // thing i typed"): on the full screen, Windows Terminal turned the wheel into ↑/↓, which is the history of what you
    // typed. Pip now asks for real mouse events (runTui): the wheel scrolls, clicks are ignored. Shift+drag still selects.
    const mouse = /^\[<(\d+);\d+;\d+[Mm]$/.exec(ch || "");
    if (mouse) {
      const btn = Number(mouse[1]);
      if (btn === 64 || btn === 65) scrollBy(btn === 64, 3);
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
      setView(nextTab(view, VIEWS, key.shift));
      return setScroll(0);
    }
    if (key.escape) {
      setInput("");
      // In the Graph tab, Esc goes back from one thing to the overview first.
      if (view === "graph" && graphFocus) return setGraphFocus(null);
      return setView("chat");
    }
    if (key.pageUp || key.pageDown) return scrollBy(key.pageUp, 8);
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
      return void submit(text).catch((e) => note(`Error: ${e.message}`));
    }
    const edited = editKey(ch, key, editRef.current);
    if (!edited) return;
    if (edited[1]) typingRef.current = Date.now();
    setEdit(edited[0]);
  });

  // ---- the screen (built in src/views/layout.js) ----
  // One column spare: writing into the very last column makes some Windows terminals wrap the line.
  const cols = Math.max(30, size.cols - 1);
  const width = cols - 2;
  const data = dataRef.current;
  const stage = layout.stageRows(P, { cols, rows: size.rows, typing, scene: data.scene || "auto", status });
  const hud = layout.hudRows({ rows: size.rows, cols, topic: data.topic });
  const jobs = layout.jobRows(status.jobs || []);
  const waiting = confirm ? null : layout.waitingRow(data.waiting);
  const menu = layout.menuRows(confirm ? [] : commandMenu(edit.text));
  // Rows: stage + status + tabs + content + prompt (3) + footer, plus one spare row. Filling the very last row makes
  // the terminal scroll, which leaves bits of old frames on screen.
  const contentH = Math.max(3, size.rows - stage.length - 1 - hud.length - jobs.length - 1 - 3 - 1 - 1 - (waiting ? 1 : 0) - menu.length);
  const lines = layout.viewLines(view, { data, width, local, status, picked, graphFocus, search, fileSearch });
  const { visible, maxScroll, shown } = layout.visibleLines(lines, { view, height: contentH, scroll, follow: followRef.current });
  maxScrollRef.current = maxScroll;
  shownScrollRef.current = shown;

  return h(Box, { flexDirection: "column", width: cols },
    ...stage,
    layout.statusBar({ status, data, usage: usage.summary() }),
    ...hud,
    ...jobs,
    layout.tabRow({ view, cols, data }),
    layout.contentBox(visible, { height: contentH, width }),
    ...(waiting ? [waiting] : []),
    ...menu,
    layout.promptBox({ confirm, edit, view, status, cols }),
    layout.footer({ flash, view }));
}

export function runTui() {
  // Full screen, like vim or htop: Pip draws on the terminal's alternate screen, which has no scrollback, so old frames
  // no longer pile up above it (owner, 2026-11-10: "why can i scroll infinitely"). The normal screen comes back when
  // Pip closes. PgUp/PgDn scroll the chat inside Pip. PIP_ALT_SCREEN=0 turns this off.
  if (process.stdout.isTTY && setting("PIP_ALT_SCREEN")) {
    // Mouse wheel events (SGR mode) instead of ↑/↓ keys, so the wheel scrolls the chat. PIP_MOUSE=0 turns this off.
    const mouse = setting("PIP_MOUSE");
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
