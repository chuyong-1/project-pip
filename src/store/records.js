// Small lists, each in its own file: what you asked Pip to remember, your applications, your picks, and the outbox.
import { readJson, writeJson, formatLocal } from "./json.js";

// ---- long-term memory: facts you asked Pip to remember ----

export function loadMemory() {
  return readJson("memory.json", { nextId: 1, facts: [] });
}

export function remember(text) {
  const db = loadMemory();
  const clean = String(text).trim();
  if (!clean || db.facts.some((f) => f.text.toLowerCase() === clean.toLowerCase())) return null;
  const fact = { id: db.nextId++, text: clean, added: formatLocal(new Date(), false) };
  db.facts.push(fact);
  writeJson("memory.json", db);
  return fact;
}

export function forget(ids) {
  const db = loadMemory();
  const removed = db.facts.filter((f) => ids.includes(f.id));
  db.facts = db.facts.filter((f) => !ids.includes(f.id));
  writeJson("memory.json", db);
  return removed;
}
// ---- internship / job applications you logged (see src/apps.js) ----

export function loadApps() {
  return readJson("apps.json", { nextId: 1, apps: [] });
}

export function saveApps(db) {
  writeJson("apps.json", db);
}

// ---- your picks: answers to "which one?" that Pip reuses (see src/picks.js) ----

export function loadPicks() {
  const p = readJson("picks.json", {});
  return { chats: p.chats || {}, projects: p.projects || {}, folders: p.folders || {} };
}

export function savePicks(picks) {
  writeJson("picks.json", picks);
}

// ---- outbox: self-chat messages that couldn't go out yet (see src/outbox.js) ----

const OUTBOX_MAX = 30;

export function loadOutbox() {
  return readJson("outbox.json", []);
}

export function addOutbox(kind, text, at = Date.now(), meta = null) {
  writeJson("outbox.json", [...loadOutbox(), { kind, text, at, ...(meta ? { meta } : {}) }].slice(-OUTBOX_MAX));
}

// Takes everything out (so two deliveries can't send the same message twice).
export function takeOutbox() {
  const items = loadOutbox();
  if (items.length) writeJson("outbox.json", []);
  return items;
}

// Puts back what couldn't go out, ahead of anything kept meanwhile, so the order stays the same.
export function putBackOutbox(items) {
  if (items.length) writeJson("outbox.json", [...items, ...loadOutbox()].slice(-OUTBOX_MAX));
}
