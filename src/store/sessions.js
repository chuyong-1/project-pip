// Past conversations (/new saves one, /resume brings it back), the texts to clear from WhatsApp on /new, and what Pip
// has learned (data/summary.md).
import fs from "fs";
import path from "path";
import { DATA_DIR, formatLocal } from "./json.js";
import { loadState, saveState } from "./state.js";
import { setPending } from "./questions.js";

// ---- past conversations (/resume, like Claude Code's) ----
// Starting a fresh chat saves the old conversation in data/sessions/; /resume lists them and /resume N continues one
// (the current conversation is saved first, so nothing is lost). Exchanges keep their area tags and redacted copies,
// so a resumed conversation is exactly as private as it was. The newest 50 are kept.
const SESSIONS_DIR = path.join(DATA_DIR, "sessions");
const MAX_SESSIONS = 50;

export function saveSession(history) {
  const own = (history || []).filter((h) => h && h.you);
  if (!own.length) return null;
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  const first = own.find((h) => !String(h.you).startsWith("/") && !/^\(/.test(h.you)) || own[0];
  const id = `${own[own.length - 1].ts || Date.now()}`;
  const session = { id, started: own[0].at, ended: own[own.length - 1].at, title: String(first.you).replace(/\s+/g, " ").slice(0, 60), count: own.length, history: own };
  fs.writeFileSync(path.join(SESSIONS_DIR, `${id}.json`), JSON.stringify(session));
  const all = listSessions(1000);
  for (const old of all.slice(MAX_SESSIONS)) fs.rmSync(path.join(SESSIONS_DIR, `${old.id}.json`), { force: true });
  return session;
}

// The self-chat text messages of the current session (your typed messages to Pip and Pip's text replies), so /new can
// clear them from WhatsApp (src/whatsapp-guard.js deleteSessionTexts). Only ids; the text itself is in the history.
export function addSessionMsg(id) {
  if (!id) return;
  const state = loadState();
  state.sessionMsgs = [...(state.sessionMsgs || []), id].slice(-3000);
  saveState(state);
}

// The list, emptied (a new session starts with none).
export function takeSessionMsgs() {
  const state = loadState();
  const ids = state.sessionMsgs || [];
  state.sessionMsgs = [];
  saveState(state);
  return ids;
}

// Newest first: [{ id, started, ended, title, count }]
export function listSessions(n = 10) {
  let files = [];
  try {
    files = fs.readdirSync(SESSIONS_DIR).filter((f) => /^\d+\.json$/.test(f));
  } catch {}
  return files
    .map((f) => {
      try {
        const { id, started, ended, title, count } = JSON.parse(fs.readFileSync(path.join(SESSIONS_DIR, f), "utf8"));
        return { id, started, ended, title, count };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => Number(b.id) - Number(a.id))
    .slice(0, n);
}

// Continue an old conversation: the current one is saved as a session, the chosen one becomes the current one.
export function resumeSession(id) {
  const file = path.join(SESSIONS_DIR, `${id}.json`);
  let session;
  try {
    session = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  const state = loadState();
  saveSession(state.history);
  fs.rmSync(file, { force: true });
  state.history = session.history;
  state.lastLanes = [];
  saveState(state);
  setPending(null);
  return session;
}
// ---- running summary (data/summary.md): what Pip has learned, appended as context fills up ----

const SUMMARY = () => path.join(DATA_DIR, "summary.md");

export function readSummary() {
  try {
    return fs.readFileSync(SUMMARY(), "utf8");
  } catch {
    return "";
  }
}

export function appendSummary(notes) {
  if (!notes.length) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const head = readSummary() ? "" : "# What Pip has learned\n\nAppended automatically when the conversation context fills up. Newest at the bottom.\n";
  fs.appendFileSync(SUMMARY(), `${head}\n## ${formatLocal(new Date())}\n${notes.map((n) => `- ${n}`).join("\n")}\n`);
}

// /clear saved: removes the saved conversations (/resume can't bring them back after this). → how many were removed
export function clearSessions() {
  const all = listSessions(1000);
  for (const s of all) fs.rmSync(path.join(SESSIONS_DIR, `${s.id}.json`), { force: true });
  return all.length;
}
