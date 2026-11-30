// Pip's own state (data/state.json): the recent conversation, notices, laptop job history and other small things.
import { readJson, writeJson, formatLocal, parseLocal } from "./json.js";

// ---- bot state (which chat to use, recent conversation, digest date) ----

export function loadState() {
  return readJson("state.json", { chatId: null, history: [], lastDigest: null });
}

export function saveState(state) {
  writeJson("state.json", state);
}

// botText is what you see; forAi (if given) is the version Claude may see later (without other people's messages).
// lanes: which skills the exchange used (["whatsapp"], ["laptop", "tasks"], ["haiku"]…), so other areas can hide it.
// topic: the topic the message was asked in (src/topics.js). If you've switched topic since, the answer still goes
// into that topic's conversation, not the one you're in now.
export function rememberExchange(userText, botText, source = "whatsapp", who = "pip", forAi = null, lanes = null, topic = null) {
  const state = loadState();
  const entry = { at: formatLocal(new Date()), ts: Date.now(), you: userText, assistant: botText, source, who };
  if (Array.isArray(lanes)) entry.lanes = lanes;
  if (forAi !== null && forAi !== botText) entry.forAi = forAi;
  const here = state.topic || "main";
  if (topic && topic !== here) {
    state.topics = state.topics || {};
    const t = (state.topics[topic] = state.topics[topic] || { history: [] });
    t.history = [...(t.history || []), entry].slice(-200);
    t.at = Date.now();
  } else {
    state.history.push(entry);
    state.history = state.history.slice(-200); // older exchanges get summarised into summary.md (see brain.js)
  }
  saveState(state);
}

// Short context for Claude: only the last few exchanges.
export function recentHistory(n = 6) {
  return loadState().history.slice(-n);
}

export function trimHistory(keep) {
  const state = loadState();
  state.history = keep > 0 ? state.history.slice(-keep) : [];
  saveState(state);
}

// Takes exactly these exchanges out of the conversation (the ones just summarised into summary.md), wherever they
// are now: the conversation you're in, or a topic put aside while the summary was being written. Exchanges that
// arrived meanwhile stay. → how many were removed
export function dropExchanges(list) {
  const key = (h) => `${h.ts}|${h.at}|${h.you}`;
  const gone = new Set((list || []).map(key));
  if (!gone.size) return 0;
  const state = loadState();
  let n = 0;
  const keep = (history) => (history || []).filter((h) => !(gone.has(key(h)) && ++n));
  state.history = keep(state.history);
  for (const t of Object.values(state.topics || {})) t.history = keep(t.history);
  if (n) saveState(state);
  return n;
}
// Reminders and summaries shown in the dashboard.
// ---- laptop job history: so Pip knows what its jobs already did ("run it", "open the folder") ----

export function recordJob(job) {
  const state = loadState();
  const list = (state.jobs || []).filter((j) => j.id !== job.id);
  state.jobs = [...list, { ...job, at: formatLocal(new Date()) }].slice(-10);
  saveState(state);
}

export function recentJobs() {
  return loadState().jobs || [];
}

// A job that asked you something and got no answer for QUESTION_DAYS is closed as "no answer" (2026-11-30: jobs
// from 15–17 Nov were still in every "update?" list two weeks later). Nothing else changes; /rerun N runs it again.
// Returns the jobs it closed.
export const QUESTION_DAYS = 3;
export const NO_ANSWER = `no answer (closed after ${QUESTION_DAYS} days)`;
export function expireOldQuestions(now = Date.now()) {
  const state = loadState();
  const tooOld = (j) => j.state === "waiting for your answer" && (parseLocal(j.at)?.getTime() ?? now) < now - QUESTION_DAYS * 86_400_000;
  const old = (state.jobs || []).filter(tooOld);
  if (!old.length) return [];
  state.jobs = state.jobs.map((j) => (tooOld(j) ? { ...j, state: NO_ANSWER } : j));
  saveState(state);
  return old;
}

// After a restart nothing is running any more: anything still marked running was cut off.
// Returns the jobs that were cut off, so Pip can tell you (and you can /rerun them).
export function markJobsInterrupted() {
  const state = loadState();
  const cut = (state.jobs || []).filter((j) => j.state === "running");
  if (!cut.length) return [];
  state.jobs = state.jobs.map((j) => (j.state === "running" ? { ...j, state: "interrupted (Pip restarted)" } : j));
  saveState(state);
  return cut;
}

export function addNotice(kind, text) {
  const state = loadState();
  state.notices = [...(state.notices || []), { at: formatLocal(new Date()), kind, text }].slice(-50);
  saveState(state);
}
