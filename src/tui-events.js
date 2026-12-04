// What Pip's screen does when the core says something happened (a WhatsApp message, a draft, a reply, /resume,
// /clear…), plus the timers that keep it fresh and the right size. A React hook for App (src/tui.js), split out of it
// on 2026-12-04.
import { useEffect } from "react";
import { core, status, stop } from "./core.js";
import * as pip from "./mascot.js";
import { noteExit } from "./uptime.js";
import { periodAt } from "./scene.js";

const CLEAR_SCREEN = "\x1b[2J\x1b[3J\x1b[H";

export function useCoreEvents({ stdout, P, reload, setSize, setTick, setView, setScroll, setLocal, setSearch, setFileSearch }) {
  useEffect(() => {
    const addLocal = (e) => setLocal((l) => [...l.slice(-30), e]);
    const on = {
      update: () => reload(),
      incoming: () => {
        reload();
        pip.react(P, "alert", 1500, "Got your WhatsApp message!");
        setView("chat");
        setScroll(0);
      },
      draft: (d) => pip.say(P, `Draft #${d.id} for ${d.toName} is ready ✉`, 5000),
      notice: () => pip.react(P, "alert", 2500, "Reminder! Check your chat ⏰"),
      thinking: (busy) => {
        reload(); // the answer is in the history now: show it straight away
        if (!busy) pip.react(P, "happy", 1600, "Done!");
      },
      fatal: (why) => {
        noteExit(String(why || "I restarted"));
        pip.say(P, why, 5000);
        setTimeout(async () => {
          await stop();
          process.exit(status.exitCode ?? 1); // start.bat restarts the assistant (0: the keep-alive does, in a new window)
        }, 1500);
      },
      usage: (text) => {
        pip.react(P, "alert", 3000, "Heads up: over half my Claude budget used (estimate)!");
        addLocal({ you: "(usage alert)", reply: text, source: "here", ts: Date.now() });
      },
      // Replies to commands (from here or from your phone) go into the chat timeline.
      command: (e) => {
        reload();
        addLocal(e);
      },
      // /resume: the old conversation replaces this one on screen straight away.
      resumed: () => {
        stdout.write(CLEAR_SCREEN);
        reload();
        setLocal([]);
        setView("chat");
        setScroll(0);
      },
      // /clear (src/clear.js): the screen drops what it was showing too, not just the saved data.
      cleared: (keys = []) => {
        stdout.write(CLEAR_SCREEN);
        reload();
        if (keys.includes("chat")) setLocal([]);
        setSearch(null);
        setFileSearch(null);
        setScroll(0);
      },
    };
    for (const [name, fn] of Object.entries(on)) core.on(name, fn);

    const onResize = () => setSize({ cols: stdout.columns, rows: stdout.rows });
    stdout.on("resize", onResize);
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
      stdout.write(CLEAR_SCREEN);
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
      for (const [name, fn] of Object.entries(on)) core.off(name, fn);
    };
  }, []);
}
