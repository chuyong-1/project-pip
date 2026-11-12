// What's going on right now, in one place (owner's request, 2026-11-12: "i want it to be able to understand what i am
// referring to as well … why not create a temp csv file that tells it whats being done so that it can refer to it
// whenever i ask questions about status"; real miss the same day: "update?" four minutes after self-fix #2 went live
// started a status check of the project instead of saying the fix was live).
//
// Built by code from what Pip already keeps (running and finished laptop jobs, the line, self-fixes, /watch, /daily,
// drafts waiting to be sent, the question Pip is waiting on), so it can't drift from the truth. It's used three ways:
//  1. data/activity.csv: the same rows as a file (rewritten when something changes; kept small: what's active and what
//     ended in the last 12 hours). Never committed, like everything in data/.
//  2. "update?", "what's happening", "is it done?" → answered from it straight away, by code (src/commands.js).
//  3. Every prompt to Claude gets the newest rows as <data name="whats_happening">, so "it", "that one", "the dev one"
//     and "the fix" point at something real. Titles, states and times only: never job results, drafts' text or anyone
//     else's words (CLAUDE.md rule 3, context lanes).
import fs from "fs";
import path from "path";
import * as store from "./store.js";
import { status } from "./ctx.js";
import { loadDev } from "./dev.js";

export const CSV_FILE = path.join(store.DATA_DIR, "activity.csv");
const RECENT_MS = 12 * 3_600_000;
const MAX_ROWS = 15;
const ACTIVE_DEV = /working|waiting|ready|failed|shipping|no changes/i;
const clip = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const hhmm = (ms) => (ms ? new Date(ms).toTimeString().slice(0, 5) : "");
const localMs = (s) => store.parseLocal(s)?.getTime() || 0;

// Where each kind of thing comes from. Swappable for tests.
export function defaultSources() {
  const st = store.loadState();
  return {
    now: Date.now(),
    running: status.jobs || [], // { id, task, state, started, progress, dev }
    queued: status.jobsQueue || [], // { task }
    finished: st.jobs || [], // { id, task, state, at, result }
    dev: loadDev().items || [], // { id, request, title, state, updated, at }
    watch: st.watch || null, // { every, endsAt }
    daily: st.daily || [], // { at, text }
    drafts: store.loadDrafts().drafts.filter((d) => d.status === "pending"), // { id, toName }
    pending: store.getPending(), // { question }
  };
}

// The rows, the most relevant first: what needs you, what's running, then what ended recently.
// Row: { when (ms), kind, id, what, state, next, active }
export function activityRows(src = defaultSources()) {
  const { now } = src;
  const rows = [];
  const running = new Set(src.running.map((j) => Number(j.id)));
  if (src.pending?.question) rows.push({ when: now, kind: "question", id: "", what: clip(src.pending.question, 120), state: "waiting for your answer", next: "answer it (yes/no or your choice)", active: 2 });
  for (const d of src.drafts.slice(-5)) rows.push({ when: d.created ? localMs(d.created) : now, kind: "draft", id: d.id, what: `draft to ${d.toName}`, state: "not sent", next: `send #${d.id} · discard #${d.id}`, active: 2 });
  for (const j of src.finished) {
    if (j.state === "waiting for your answer" && !running.has(Number(j.id))) rows.push({ when: localMs(j.at), kind: "job", id: j.id, what: clip(j.task, 100), state: "asked you something", next: `#${j.id} your answer · /stop ${j.id}`, active: 2 });
  }
  for (const d of src.dev) {
    if (/waiting/i.test(d.state)) rows.push({ when: d.updated || d.at || now, kind: "self-fix", id: d.id, what: clip(d.title || d.request, 100), state: "asked you something", next: `/dev #${d.id} your answer · drop ${d.id}`, active: 2 });
  }
  for (const j of src.running) rows.push({ when: j.started || now, kind: j.dev ? "self-fix" : "job", id: j.dev || j.id, what: clip(j.task, 100), state: clip(j.progress || j.state || "running", 80), next: `/stop ${j.id}`, active: 1 });
  src.queued.forEach((q, i) => rows.push({ when: 0, kind: "job", id: "", what: clip(q.task, 100), state: `waiting in line (#${i + 1})`, next: "starts by itself", active: 1 }));
  if (src.watch?.endsAt > now) rows.push({ when: 0, kind: "watch", id: "", what: `a screenshot every ${src.watch.every} min`, state: `until ${hhmm(src.watch.endsAt)}`, next: "/watch off", active: 1 });
  for (const d of src.dev) {
    if (/waiting/i.test(d.state) || src.running.some((j) => Number(j.dev) === Number(d.id))) continue;
    const when = d.updated || d.at || 0;
    const active = ACTIVE_DEV.test(d.state) && !/live|dropped|rolled back/i.test(d.state);
    if (!active && now - when > RECENT_MS) continue;
    const next = /ready/i.test(d.state) ? `ship ${d.id} · drop ${d.id}` : /failed/i.test(d.state) ? `/dev #${d.id} try again · ship ${d.id} anyway · drop ${d.id}` : `/dev for details`;
    rows.push({ when, kind: "self-fix", id: d.id, what: clip(d.title || d.request, 100), state: d.state, next, active: active ? 1 : 0 });
  }
  for (const j of src.finished) {
    const when = localMs(j.at);
    if (running.has(Number(j.id)) || j.state === "waiting for your answer" || j.state === "continued" || now - when > RECENT_MS) continue;
    rows.push({ when, kind: "job", id: j.id, what: clip(j.task, 100), state: j.state, next: /interrupted|failed|stopped/i.test(j.state) ? `/rerun ${j.id}` : "", active: 0 });
  }
  for (const d of src.daily) rows.push({ when: 0, kind: "daily", id: "", what: clip(d.text, 60), state: `every day at ${d.at}`, next: "/daily", active: 0 });
  return rows.sort((a, b) => b.active - a.active || b.when - a.when).slice(0, MAX_ROWS);
}

const cell = (v) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(rows) {
  const head = "updated,kind,id,what,state,next";
  return [head, ...rows.map((r) => [r.when ? store.formatLocal(new Date(r.when)) : "", r.kind, r.id, r.what, r.state, r.next].map(cell).join(","))].join("\n") + "\n";
}

// Rewrites data/activity.csv (only when it changed). Never throws.
let lastCsv = "";
export function writeActivity(rows = activityRows()) {
  try {
    const csv = toCsv(rows);
    if (csv === lastCsv) return;
    fs.mkdirSync(path.dirname(CSV_FILE), { recursive: true });
    fs.writeFileSync(CSV_FILE, csv);
    lastCsv = csv;
  } catch {}
}

// For Claude: the rows as short lines. "" when nothing's going on. The context lanes stay sealed (CLAUDE.md 4b): what a
// job or self-fix is about shows only when the laptop or projects skill is loaded, who a draft is to only with the
// WhatsApp one; other prompts get kind, number, state and time ("16:16 · self-fix #2 · live"), enough to know what
// "it" is and ask for that skill (need_skills).
const TITLE_LANES = { job: ["laptop", "projects"], "self-fix": ["laptop", "projects"], watch: ["laptop"], daily: ["laptop", "whatsapp"], draft: ["whatsapp"] };
export function activityContext(rows = activityRows(), { lanes = ["laptop", "projects", "whatsapp"] } = {}) {
  const shows = (r) => (TITLE_LANES[r.kind] || []).some((l) => lanes.includes(l));
  return rows
    .filter((r) => r.kind !== "question") // Pip's waiting question has its own block, in its own skill set
    .slice(0, 10)
    .map((r) => `${r.when ? hhmm(r.when) : "--:--"} · ${r.kind}${r.id !== "" ? ` #${r.id}` : ""}${shows(r) ? ` · ${r.what}` : ""} · ${r.state}${r.next ? ` · next: ${r.next}` : ""}`)
    .join("\n");
}

// "update?" / "what's happening": the answer, or null when nothing is going on (Claude then works out what was meant).
export function activityReply(rows = activityRows(), now = Date.now()) {
  if (!rows.length) return null;
  const line = (r) => `• ${r.kind === "self-fix" ? "🔧 Self-fix" : r.kind === "job" ? "🛠️ Job" : r.kind === "draft" ? "📝" : r.kind === "watch" ? "👀 Watching:" : r.kind === "daily" ? "🗓️ Daily:" : "❓"} ${r.id !== "" && r.kind !== "draft" ? `#${r.id} ` : ""}${r.what} · *${r.state}*${r.when && r.kind !== "daily" ? ` (${hhmm(r.when)})` : ""}${r.next ? `\n   ${r.next}` : ""}`;
  const needs = rows.filter((r) => r.active === 2);
  const going = rows.filter((r) => r.active === 1);
  const ended = rows.filter((r) => r.active === 0 && r.kind !== "daily");
  const daily = rows.filter((r) => r.kind === "daily");
  if (!needs.length && !going.length && !ended.length) return null; // only /daily routines: not what "update?" means
  const parts = [`📋 *What's going on* (${hhmm(now)})`];
  if (needs.length) parts.push(`*Needs you*\n${needs.map(line).join("\n")}`);
  if (going.length) parts.push(`*Working now*\n${going.map(line).join("\n")}`);
  if (ended.length) parts.push(`*Finished lately*\n${ended.slice(0, 5).map(line).join("\n")}`);
  if (daily.length) parts.push(daily.map(line).join("\n"));
  return parts.join("\n\n");
}
