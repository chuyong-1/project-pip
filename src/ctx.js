// Shared state and helpers for Pip's engine: events, status, the work queue, messages in flight.
import path from "path";
import { EventEmitter } from "events";
import { fileURLToPath } from "url";
import * as store from "./store.js";
import * as index from "./messages.js";
import { enforceRules } from "./whatsapp-guard.js";

// HARD RULE: switch off every WhatsApp write method before anything else runs (see CLAUDE.md / whatsapp-guard.js).
// Every engine module imports ctx.js first, so the guard is always on.
enforceRules();

export const ctx = { wa: null, myId: null, selfChatId: null, mailBusy: false };
export const here = path.dirname(fileURLToPath(import.meta.url));
export const FILES_DIR = path.join(store.DATA_DIR, "files");
export const BOT_MARK = "🤖";
export const DIGEST_TIME = (process.env.DIGEST_TIME ?? "08:00").trim();
export const TOMORROW_TIME = (process.env.TOMORROW_TIME ?? "21:00").trim(); // the 9 pm "tomorrow" list (empty = off)
export const BACKFILL = Number(process.env.BACKFILL_PER_CHAT ?? 100);
export const BACKFILL_CHATS = Number(process.env.BACKFILL_CHATS ?? 300);

export const core = new EventEmitter();
export const useApi = Boolean(process.env.ANTHROPIC_API_KEY);

export const status = {
  whatsapp: "starting", // starting | offline (no internet yet: waiting to start, src/core.js) | qr | ready | disconnected
  name: null,
  mode: useApi ? "API · Haiku" : "Pro plan · Haiku",
  qr: null, // QR code drawn as text
  indexed: index.load(),
  indexing: null, // { done, total }
  thinking: false,
  chatMode: store.loadState().chatMode === "haiku" ? "haiku" : "pip",
  inflight: [], // your messages that are waiting for / getting an answer: { id, text, source, ts, state }
};

export const changed = () => core.emit("update");
export const log = (...args) => console.log(...args);

export const myIds = new Set(); // every id that means "me": phone-number id and hidden LID
export const sentByBot = new Set();
export const selfTests = new Set();
export const health = { lastSelfMessage: null, lastAnyMessage: null, lastReplyError: null, selfTest: "not run" };

// "7616…:12@lid" → "7616…@lid" (drop the device part)
export const normId = (id) => String(id || "").replace(/:\d+(?=@)/, "");
export const chatIdOf = (msg) => {
  const remote = typeof msg.id?.remote === "object" ? msg.id.remote?._serialized : msg.id?.remote;
  return normId(remote || (msg.fromMe ? msg.to : msg.from));
};

// Fresh-chat phrases: "/new", "clear my screen", "new chat", "start fresh"… ("/clear" on its own used to mean this too;
// since 2026-11-11 it clears old things from every tab, after your yes: src/clear.js.)
export const FRESH_CHAT = /^(?:\/new|(?:please\s+)?clear(?:\s+(?:the|my|this))?\s+(?:screen|chat|terminal|history)|new\s+chat|start\s+(?:a\s+)?(?:fresh|new|over)(?:\s+chat)?|fresh\s+(?:start|chat))[\s.!]*$/;

// One job at a time, in order. A job that hangs (a WhatsApp call that never returns: they have no time limit) used to
// hold up every later message for good, while the heartbeat kept saying Pip was fine (review 2026-11-13). After
// QUEUE_STUCK_MS the line moves on without it; it can still finish later.
export const QUEUE_STUCK_MS = Number(process.env.PIP_QUEUE_STUCK_MS) || 10 * 60_000;
let queue = Promise.resolve();
export function enqueue(job, { stuckMs = QUEUE_STUCK_MS } = {}) {
  const run = queue.then(job);
  run.catch((e) => log("Error:", e?.stack || e));
  // The line's turn ends when the job does, or once it has run for stuckMs (counted from when it started).
  queue = queue.then(
    () =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          health.queueStuck = `${new Date().toTimeString().slice(0, 5)}: a message took over ${Math.round(stuckMs / 60_000)} min; the line moved on`;
          log(`A queued job has been running for over ${Math.round(stuckMs / 60_000)} minutes: moving the line on without it.`);
          resolve();
        }, stuckMs);
        run.catch(() => {}).finally(() => {
          clearTimeout(timer);
          resolve();
        });
      }),
  );
  return run;
}

// ---- messages in flight: shown on screen the moment you send them, until the answer arrives ----

let inflightSeq = 0;
export function track(text, source) {
  const item = { id: ++inflightSeq, text, source, ts: Date.now(), state: "queued" };
  status.inflight.push(item);
  changed();
  return item;
}
export function untrack(item) {
  if (!item) return;
  status.inflight = status.inflight.filter((x) => x !== item);
  changed();
}
export function working(item) {
  if (item) item.state = "thinking";
  changed();
}

// Command replies aren't part of the AI conversation history, so tell the screen about them directly.
export function commandReply(text, reply, source) {
  core.emit("command", { you: text, reply, source, ts: Date.now() });
  return reply;
}
