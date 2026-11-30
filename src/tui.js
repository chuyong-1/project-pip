// Terminal app: Pip the mascot on top, your assistant below. Built with Ink (React for terminals).
import React, { useEffect, useRef, useState } from "react";
import { render, Box, Text, useApp, useInput, useStdout } from "ink";
import * as store from "./store.js";
import * as index from "./messages.js";
import { core, status, ask, fetchFile, start, stop, FRESH_CHAT } from "./core.js";
import { lines as logLines } from "./console-capture.js";
import * as pip from "./mascot.js";
import * as usage from "./usage.js";
import { noteExit } from "./uptime.js";
import { sceneGrid, overlay, periodAt, skyColor, PERIODS } from "./scene.js";
import { commandMenu, suggestCommand } from "./command-list.js";
import { chatTimeline, pickCopy, toClipboard } from "./clipboard.js";
import { botsOnline, teamsNow } from "./laptop-control.js";
import { botOfTopic, allBots } from "./bots.js";
import { count as recallCount } from "./recall.js";

// The views (what each tab shows) and the text helpers live in src/views/ since 2026-11-16; this file is the app
// itself: its state, the keys, and how the screen is put together. Everything is re-exported for callers and tests.
import { TEAL, L, plain, wrap, strWidth, charWidth, sweep, gauge, pulseColor, spinner, auroraGround, hhmm } from "./views/text.js";
import { promptParts, Line, cellsToRow, bubbleBox } from "./views/render.js";
import { chatLines } from "./views/chat.js";
import { taskLines, taskOrder } from "./views/tasks.js";
import { draftLines, draftOrder } from "./views/drafts.js";
import { todayLines, inboxLines } from "./views/today.js";
import { graphLines, safeGraph } from "./views/graph.js";
import { appLines } from "./views/apps.js";
import { devLines, safeDev } from "./views/devtab.js";
import { resultLines, fileLines, qrLines } from "./views/search.js";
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
// The Tab row keeps only the everyday tabs (owner's choice, 2026-11-12: "there are way too many tabs… keep only those
// important": Today, Chat, Tasks, Drafts, Dev). The others still exist and open with a command (/inbox, /apps, /know,
// "? words", /file, /log); Esc goes back to Chat, and Tab from one of them goes on to Chat. Today shows new WhatsApp chats.
const VIEWS = ["today", "chat", "tasks", "drafts", "dev"];
const LABEL = { inbox: "Inbox", today: "Today", chat: "Chat", tasks: "Tasks", drafts: "Drafts", apps: "Apps", graph: "Graph", search: "Search", files: "Files", dev: "Dev", log: "Log" };
// Tabs where ↑↓ pick a row and Enter acts on it (when the input is empty).
const PICKABLE = new Set(["inbox", "tasks", "drafts"]);
const CONFIRM_MS = Number(process.env.PIP_CONFIRM_MINUTES || 15) * 60_000; // an unanswered y/n gives up after this
const PET_LINES = ["purrrr ♥", "mrow~ ♥", "hehe that tickles!", "best human!", "*happy kneading*"];
const TIPS = [
  "remind me to call mom at 6pm", "tell Sam I'm running late", "#study make flashcards for OS unit 3", "/week",
  "applied to Zomato for SDE intern", "did Ling reply?", "check whatsapp", "/scene night", "/pet", "/help",
  "send me the lease pdf", "any internship interviews?", "/clear", "/apps",
];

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
    const laptopCmd = /^\/(screenshot|status|battery|lock|cancel|pc|doc|get-pc|shutdown|restart|sleep|open|run|jobs?|line|stop|rerun)\b/i.test(text);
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
  // The ground glows like a faint aurora, drifting slowly (and a touch brighter while Pip thinks).
  stage.push(h(Text, { key: "ground", wrap: "truncate" },
    ...auroraGround(cols, Date.now()).map((p, i) => h(Text, { key: i, color: p.color, bold: Boolean(status.thinking) }, p.text))));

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
  const waDot = { ready: ["●", "#22c55e"], qr: ["●", "#f59e0b"], starting: ["○", "#f59e0b"], offline: ["○", "#ef4444"], disconnected: ["●", "#ef4444"] }[status.whatsapp] || ["○", "#f59e0b"];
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
    h(Text, { dimColor: true }, " │ "),
    h(Text, { color: "#9ca3af" }, hhmm(Date.now())),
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
    : h(Box, { borderStyle: "round", borderColor: status.thinking ? pulseColor() : "#4b5563", paddingX: 1 },
        h(Text, { wrap: "truncate" },
          // While Pip thinks, the border breathes teal → violet and the prompt mark becomes a spinner.
          h(Text, { color: status.thinking ? pulseColor() : haikuMode ? "#c4b5fd" : TEAL, bold: true }, status.thinking ? `${spinner()} ` : haikuMode ? "✦ " : "› "),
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
