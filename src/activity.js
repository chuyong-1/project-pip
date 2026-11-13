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
import { privateBlock } from "./private.js";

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
  for (const j of src.running) rows.push({ when: j.started || now, kind: j.dev ? "self-fix" : "job", id: j.dev || j.id, job: j.id, what: clip(String(j.task || "").replace(/^Self-fix #\d+:\s*/, ""), 100), state: clip(j.progress || j.state || "running", 80), next: `/stop ${j.id}`, active: 1 });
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
    if (/^Self-fix #\d+/.test(String(j.task || ""))) continue; // the self-fix's own row says it (it was listed twice)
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

// ---- "update?" → "update on which one?" (owner's request, 2026-11-13: "when i ask for updates it should be able to
// ask for which update, job or anything, and then tell me") ----
// One thing going on: its details straight away. Several: a numbered list (your tasks too) and you pick one with its
// number, "all", or a word ("the job", "fix", "tasks"); the pick is remembered for 10 minutes. "update on the job",
// "update on the fix", "update on my tasks", "update on #3" skip the question. Your own things only, by code.
const PICK_MS = 10 * 60_000;
const ICON = { "self-fix": "🔧", job: "🛠️", draft: "📝", question: "❓", watch: "👀", tasks: "✅" };
const NAME = (o) => ({ "self-fix": `Self-fix #${o.id}`, job: o.id !== "" ? `Job #${o.id}` : "Job in line", draft: `Draft #${o.id}`, question: "My question to you", watch: "Watching the laptop", tasks: "Your tasks" })[o.kind] || o.kind;

function tasksOption(now) {
  const open = store.loadTasks().tasks.filter((t) => !t.done);
  if (!open.length) return null;
  // Overdue: its due time has passed (a date alone counts at the end of that day).
  const dueAt = (t) => {
    const d = store.parseLocal(t.due);
    return d ? d.getTime() + (String(t.due).includes(":") ? 0 : 24 * 3_600_000 - 1) : Infinity;
  };
  const overdue = open.filter((t) => t.due && dueAt(t) < now).length;
  return { kind: "tasks", id: "", what: "", state: `${open.length} open${overdue ? `, ${overdue} overdue` : ""}`, when: 0 };
}

export function updateOptions(src = defaultSources()) {
  const rows = activityRows(src).filter((r) => r.kind !== "daily");
  const t = tasksOption(src.now);
  return (t ? [...rows, t] : rows).slice(0, 8);
}
const optionLine = (o) => `${ICON[o.kind] || "•"} ${NAME(o)}${o.what && !["draft", "question"].includes(o.kind) ? ` · ${clip(o.what, 60)}` : o.kind === "draft" ? ` · ${o.what}` : ""} · ${o.state}`;

// The full story of one thing.
export function detailFor(o, src = defaultSources()) {
  if (o.kind === "self-fix") {
    const d = src.dev.find((x) => Number(x.id) === Number(o.id)) || {};
    const run = src.running.find((j) => Number(j.dev) === Number(o.id));
    const lines = [`🔧 *Self-fix #${o.id}* · ${run ? clip(run.progress || run.state, 100) : d.state || o.state}${d.updated && !run ? ` (${hhmm(d.updated)})` : ""}`, `“${clip(d.request || o.what, 300)}”`];
    if (d.question && /waiting/i.test(d.state || "")) lines.push(`❓ ${clip(d.question, 300)}\nReply */dev #${o.id} your answer*`);
    if (d.issue) lines.push(`*What was wrong:* ${clip(d.issue, 400)}`);
    if (d.fix) lines.push(`*How it was fixed:* ${clip(d.fix, 400)}`);
    if (d.tests) lines.push(`*Checks:* ${d.tests}`);
    if (d.files?.length) lines.push(`*Files:* ${d.files.slice(0, 6).join(", ")}${d.files.length > 6 ? "…" : ""}`);
    if (run) lines.push(`*/stop ${run.id}* cancels it.`);
    else if (/ready/i.test(d.state || "")) lines.push(`*ship ${o.id}* makes it live · *drop ${o.id}* throws it away`);
    return lines.join("\n");
  }
  if (o.kind === "job") {
    if (o.id === "") return `🛠️ *A job waiting in line:* ${o.what}\nIt starts by itself when one of the running jobs finishes.`;
    const run = src.running.find((j) => Number(j.id) === Number(o.id));
    if (run) return `🛠️ *Job #${o.id}* · working now\n“${clip(run.task, 300)}”\n${clip(run.progress || run.state, 200)}\n*/stop ${o.id}* cancels it.`;
    const j = src.finished.find((x) => Number(x.id) === Number(o.id)) || {};
    const head = `🛠️ *Job #${o.id}* · ${j.state || o.state}${j.at ? ` (${j.at.slice(11)})` : ""}\n“${clip(j.task || o.what, 300)}”`;
    const next = j.state === "waiting for your answer" ? `\nReply *#${o.id} your answer*, or */stop ${o.id}*.` : /interrupted|failed|stopped/i.test(j.state || "") ? `\n*/rerun ${o.id}* tries it again.` : "";
    // A job's result can quote files or pages: shown to you, kept out of Claude's later copy.
    return j.result ? `${head}\n${privateBlock(`the result of job #${o.id}`, `*Result:* ${clip(j.result, 700)}`)}${next}` : `${head}${next}`;
  }
  if (o.kind === "tasks") {
    const open = store.loadTasks().tasks.filter((t) => !t.done);
    return open.length ? `✅ *Your tasks* (${open.length} open)\n${store.taskListText(open)}\n*/done N* · */remove task N* · or tell me what to change` : "✅ No open tasks.";
  }
  if (o.kind === "draft") return `📝 *Draft #${o.id}* · ${o.what}, not sent yet.\n*send #${o.id}* · *discard #${o.id}* · */drafts* shows the text`;
  if (o.kind === "question") return `❓ I'm waiting for your answer: ${src.pending?.prompt || o.what}`;
  if (o.kind === "watch") return `👀 Watching the laptop: ${o.what}, ${o.state}. */watch off* stops it.`;
  return optionLine(o);
}

// "update?": the details when there's one thing, else "which one?" (remembered for your answer). null: nothing at all.
// kind: what your words named ("job update?" → "job"). Real miss, 2026-11-13: "Job update?" with one job working
// listed it among stopped and finished ones; a job that's working now is the one you mean.
export function askWhichUpdate(src = defaultSources(), { kind = null } = {}) {
  let opts = updateOptions(src);
  if (kind) {
    const same = opts.filter((o) => o.kind === kind);
    const working = kind === "job" ? same.filter((o) => src.running.some((j) => Number(j.id) === Number(o.id))) : [];
    if (working.length === 1) return detailFor(working[0], src);
    if (same.length) opts = working.length ? working : same;
  }
  if (!opts.length) return null;
  if (opts.length === 1) return detailFor(opts[0], src);
  const st = store.loadState();
  st.updatePick = { at: src.now, options: opts.map(({ kind, id, what, state }) => ({ kind, id, what, state })) };
  store.saveState(st);
  return `📋 *Update on which one?*\n${opts.map((o, i) => `${i + 1}) ${optionLine(o)}`).join("\n")}\nReply with the number, or *all*.`;
}

const WORDS = [
  [/\b(?:self[- ]?fix|fix|dev)\b/, "self-fix"],
  [/\bjobs?\b/, "job"],
  [/\btasks?\b|\bto-?dos?\b/, "tasks"],
  [/\bdrafts?\b/, "draft"],
  [/\bwatch|screenshots?\b/, "watch"],
  [/\bquestion\b/, "question"],
];
const kindIn = (t) => WORDS.find(([re]) => re.test(t))?.[1] || null;

// Your answer to "update on which one?": a number, "all", or a short word. null when it isn't one (or it's too late).
export function answerUpdatePick(text, src = defaultSources()) {
  const st = store.loadState();
  const p = st.updatePick;
  if (!p || src.now - p.at > PICK_MS || src.pending) return null;
  const t = String(text || "").trim().toLowerCase().replace(/[.!?]+$/, "").replace(/^(?:on the|on|the|my)\s+/, "");
  let picked = null;
  if (/^(?:all|everything|all of them|both)$/.test(t)) picked = p.options;
  else if (/^#?\d{1,2}$/.test(t)) {
    const o = p.options[Number(t.replace("#", "")) - 1];
    if (o) picked = [o];
  } else if (t.split(/\s+/).length <= 3 && kindIn(t)) picked = p.options.filter((o) => o.kind === kindIn(t)).slice(0, 1);
  if (!picked?.length) return null;
  st.updatePick = null;
  store.saveState(st);
  return picked.map((o) => detailFor(o, src)).join("\n\n");
}

// "update on the job" / "update on the fix" / "status of my tasks" / "update on #3" / "how's job 11 going". → { kind, id }
const UPDATE_ON = /^(?:(?:any|an|the)\s+)?(?:updates?|status|progress|news)\s+(?:on|for|about|of)\s+(?:the\s+|my\s+)?(?:(self[- ]?fix|fix|dev|jobs?|tasks?|to-?dos?|drafts?|watch|question)\s*)?(?:#\s*|no\.?\s*)?(\d{1,4})?[\s?.!]*$|^how(?:'s|\s+is)\s+(?:the\s+|my\s+)?(self[- ]?fix|fix|job|task)\s*(?:#\s*)?(\d{1,4})?\s+(?:going|doing|coming along)[\s?.!]*$/i;
export function parseUpdateOn(text) {
  const m = String(text || "").trim().match(UPDATE_ON);
  if (!m) return null;
  const word = (m[1] || m[3] || "").toLowerCase();
  const id = m[2] || m[4] || "";
  if (!word && !id) return null;
  return { kind: word ? kindIn(word) : null, id: id ? Number(id) : "" };
}

// The details for "update on …": the newest of that kind (or that number). null: nothing like it.
export function updateOn(want, src = defaultSources()) {
  const opts = updateOptions(src);
  let o = opts.find((x) => (!want.kind || x.kind === want.kind) && (want.id === "" || Number(x.id) === want.id));
  if (!o && want.id !== "") {
    // Older than what's on the list: look it up directly.
    if (want.kind !== "job" && src.dev.some((d) => Number(d.id) === want.id)) o = { kind: "self-fix", id: want.id, what: "", state: "" };
    else if (want.kind !== "self-fix" && src.finished.some((j) => Number(j.id) === want.id)) o = { kind: "job", id: want.id, what: "", state: "" };
  }
  if (!o && want.kind === "tasks") o = { kind: "tasks", id: "" };
  if (!o) return null;
  return detailFor(o, src);
}
