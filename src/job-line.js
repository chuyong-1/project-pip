// The job line, kept across restarts (owner's request on 2026-11-16: "Save the job line"; asked what Pip should do
// with saved jobs when it comes back, they chose "Depends on how long"). CLAUDE.md 2g.
// Jobs waiting in line (asked for while MAX_JOBS were working, each after the owner's yes) are written to Pip's state
// whenever the line changes. Planned restarts wait until no jobs are left, so a line is only ever cut off by a crash,
// a freeze or the laptop going off. When Pip comes back:
//  - back within 3 minutes of when it was last alive: the line carries on by itself, and Pip says so;
//  - off for longer, or it can't tell for how long: nothing starts. The jobs are put on hold and listed, and wait for
//    the owner's own typed "/line go" (or "/line drop"): a yes from yesterday must not fire by itself today.
// A team's parts are not saved: the team itself lives in memory (CLAUDE.md 2h), so a part alone could never be joined.
// This file only keeps the list; src/laptop-control.js starts the jobs (resumeLine, lineCommand).
import * as store from "./store.js";
import { DOWN_NOTICE_MIN_MS } from "./uptime.js";

export const MAX_HELD = 20;
// What a waiting job needs to start later: exactly what startJob takes, minus the team's callback.
const KEPT = ["planner", "builder", "chrome", "screen", "project", "screenshot", "study", "updateEvery", "dev", "chain"];

export const savable = (q) => Boolean(q && typeof q.task === "string" && q.task.trim() && !q.opts?.onEnd);
export const forDisk = (q) => ({ task: q.task, opts: Object.fromEntries(KEPT.filter((k) => q.opts?.[k] != null).map((k) => [k, q.opts[k]])), at: q.at || Date.now() });
const valid = (list) => (Array.isArray(list) ? list.filter(savable).map(forDisk) : []);

// Rewrites the saved line. `waiting`: everything that should start later, oldest first.
export function saveLine(waiting) {
  const st = store.loadState();
  const items = valid(waiting);
  if (!items.length && !st.jobLine?.length) return items;
  st.jobLine = items;
  store.saveState(st);
  return items;
}
export const savedLine = () => valid(store.loadState().jobLine);

// On hold: kept from before a long time off, started only by the owner's "/line go".
export const heldLine = () => valid(store.loadState().heldLine);
export function holdLine(items) {
  const st = store.loadState();
  st.heldLine = [...valid(st.heldLine), ...valid(items)].slice(-MAX_HELD);
  store.saveState(st);
  return st.heldLine;
}
// Empties the hold and returns what was in it.
export function takeHeld() {
  const st = store.loadState();
  const items = valid(st.heldLine);
  if (st.heldLine) {
    delete st.heldLine;
    store.saveState(st);
  }
  return items;
}

// May the saved line start by itself? Only when Pip knows it was last alive under 3 minutes ago.
export const carriesOn = (aliveAt, now = Date.now()) => Number.isFinite(aliveAt) && aliveAt > 0 && now - aliveAt >= 0 && now - aliveAt < DOWN_NOTICE_MIN_MS;

export const lineList = (items) => items.map((q, i) => `${i + 1}) ${String(q.task).replace(/\s+/g, " ").slice(0, 100)}`).join("\n");
