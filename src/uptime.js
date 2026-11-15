// Pip staying on (owner's choice, 2026-11-10: "Always come back"). Pip writes a heartbeat every 30 s; keepalive.ps1,
// run every 3 minutes by a Windows scheduled task, starts Pip again when it isn't running and restarts it when the
// heartbeat stops (frozen). Only /quit (or Ctrl+C twice) in Pip's own screen stops it for real: data/stopped.flag.
// When Pip comes back after being off, it tells you for how long and what you sent it meanwhile.
import fs from "fs";
import os from "os";
import path from "path";
import { DATA_DIR } from "./store.js";

export const HEARTBEAT = path.join(DATA_DIR, "heartbeat.json");
export const EXIT_NOTE = path.join(DATA_DIR, "exit.json");
export const STOPPED = path.join(DATA_DIR, "stopped.flag");
const EVERY_MS = 30_000;
export const DOWN_NOTICE_MIN_MS = 3 * 60_000; // a quick restart for an update isn't worth a message

const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};

// What happened since this Pip's previous run: { from, to, why } when it was off for a while, else null.
// Call once at start, BEFORE the first heartbeat of this run.
export function previousDowntime(now = Date.now(), { bootAt = now - os.uptime() * 1000 } = {}) {
  const beat = readJson(HEARTBEAT);
  if (!beat?.at || beat.pid === process.pid) return null;
  const exit = readJson(EXIT_NOTE);
  const from = exit?.at && exit.at >= beat.at - EVERY_MS * 2 ? exit.at : beat.at;
  if (now - from < DOWN_NOTICE_MIN_MS) return null;
  let why;
  if (exit?.at && exit.at >= beat.at - EVERY_MS * 2) why = exit.why;
  else if (bootAt > beat.at) why = "the laptop was off or restarted";
  else why = "my window was closed, or I froze";
  return { from, to: now, why };
}

// When the previous run was last known to be alive (its last heartbeat, or its exit note): null when there's no
// telling. For the saved job line (src/job-line.js). Call once at start, BEFORE the first heartbeat of this run.
export function lastSeenAlive() {
  const beat = readJson(HEARTBEAT);
  if (!beat?.at || beat.pid === process.pid) return null;
  const exit = readJson(EXIT_NOTE);
  return exit?.at && exit.at >= beat.at - EVERY_MS * 2 ? exit.at : beat.at;
}

export function startHeartbeat() {
  const beat = () => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(HEARTBEAT, JSON.stringify({ at: Date.now(), pid: process.pid }));
    } catch {}
  };
  fs.rmSync(STOPPED, { force: true }); // started again (any way): you want it on
  beat();
  return setInterval(beat, EVERY_MS).unref();
}

// Why Pip is closing (shown when it comes back). stopped: you quit on purpose, so keepalive leaves it off.
export function noteExit(why, { stopped = false } = {}) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(EXIT_NOTE, JSON.stringify({ at: Date.now(), why }));
    if (stopped) fs.writeFileSync(STOPPED, `You stopped Pip at ${new Date().toISOString()}. start.bat (or the \` key) starts it again.`);
  } catch {}
}

const hhmm = (t) => {
  const d = new Date(t);
  const p = (x) => String(x).padStart(2, "0");
  const today = new Date().toDateString() === d.toDateString();
  return `${today ? "" : `${p(d.getDate())}/${p(d.getMonth() + 1)} `}${p(d.getHours())}:${p(d.getMinutes())}`;
};

// "⚠️ I was off from 12:02 to 12:40 (my window was closed, or I froze)." plus what you sent meanwhile.
// missed: your own typed texts in the self-chat from while Pip was off. They're listed, never run: a late "yes" or
// "send it" must not fire on its own.
export function describeDowntime(down, missed = []) {
  const mins = Math.round((down.to - down.from) / 60000);
  const span = mins >= 90 ? `${Math.round(mins / 60)} h` : `${mins} min`;
  let text = `⚠️ I was off from ${hhmm(down.from)} to ${hhmm(down.to)} (${span}): ${down.why}. Everything's saved.`;
  if (missed.length) {
    const shown = missed.slice(-5).map((m) => `• “${m.length > 80 ? m.slice(0, 77) + "…" : m}”`).join("\n");
    text += `\nWhile I was off you sent:\n${shown}${missed.length > 5 ? `\n(and ${missed.length - 5} more)` : ""}\nI didn't do ${missed.length === 1 ? "it" : "them"}. Send again if you still want ${missed.length === 1 ? "it" : "them"}.`;
  }
  return text;
}
