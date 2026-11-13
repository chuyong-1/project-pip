// Drafts to other people (data/drafts.json): sent only after your own yes (src/whatsapp-guard.js does the sending).
import { readJson, writeJson, formatLocal } from "./json.js";

// ---- drafts to other people (sent only after the owner approves) ----

export function loadDrafts() {
  return readJson("drafts.json", { nextId: 1, drafts: [] });
}

function saveDrafts(db) {
  writeJson("drafts.json", db);
}

export function addDraft({ chatId, toName, text }) {
  const db = loadDrafts();
  const draft = { id: db.nextId++, chatId, toName, text, status: "pending", created: formatLocal(new Date()) };
  db.drafts.push(draft);
  saveDrafts(db);
  return draft;
}

export function getDraft(id) {
  return loadDrafts().drafts.find((d) => d.id === id) || null;
}

export function editDraft(id, text) {
  const db = loadDrafts();
  const d = db.drafts.find((x) => x.id === id && x.status === "pending");
  if (!d) return null;
  d.text = text;
  saveDrafts(db);
  return d;
}

// Called only from the owner's own action (dashboard click or "send #N" typed by the owner).
// shown: the text the owner was shown when they said yes. If the draft changed since (an edit in a later message),
// nothing is approved (review 2026-11-13: a "yes" to text A could send text B), and the guard then checks the sent
// text is still exactly what was approved.
export function approveDraft(id, shown = undefined) {
  const db = loadDrafts();
  const d = db.drafts.find((x) => x.id === id && x.status === "pending");
  if (!d) return null;
  if (shown !== undefined && shown !== null && d.text !== shown) return null;
  d.status = "approved";
  d.approvedText = shown ?? d.text;
  saveDrafts(db);
  return d;
}

// WhatsApp's ✓✓: the sent draft reached their phone (src/delivery.js).
export function markDelivered(id, at) {
  const db = loadDrafts();
  const d = db.drafts.find((x) => x.id === id);
  if (!d) return null;
  d.delivered = at;
  saveDrafts(db);
  return d;
}

export function finishDraft(id, status, error = null) {
  const db = loadDrafts();
  const d = db.drafts.find((x) => x.id === id);
  if (!d) return null;
  d.status = status; // "sent" | "failed" | "discarded"
  d.finished = formatLocal(new Date());
  if (error) d.error = error;
  saveDrafts(db);
  return d;
}

// /clear drafts: removes sent, failed and discarded drafts. Drafts still waiting for your yes stay. → how many
export function removeFinishedDrafts() {
  const db = loadDrafts();
  const before = db.drafts.length;
  db.drafts = db.drafts.filter((d) => d.status === "pending" || d.status === "approved");
  saveDrafts(db);
  return before - db.drafts.length;
}
