// The Today and Inbox views.
import * as store from "../store.js";
import { L, block, plain, strWidth, hhmm, inTime, clipTo, TEAL, PRI } from "./text.js";
import { friendly, taskGroup, taskOrder, GROUP_COLOR } from "./tasks.js";
import { draftOrder } from "./drafts.js";

// The Today tab: everything that needs you, on one screen. Built only from what's already on this PC (tasks, drafts,
// applications, the question Pip is waiting on, jobs, and which chats have new messages). No AI.
export function todayLines(data, width, now = new Date(), jobs = []) {
  const out = [L(now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }), { bold: true, color: TEAL })];
  let things = 0;
  const section = (title, color) => out.push(L(""), L(title, { bold: true, color, dim: !color }));
  const open = taskOrder(data.tasks, now);
  const taskRow = (t, color) => ({ parts: [
    { text: "  ● ", color: PRI[t.priority] || PRI.normal },
    { text: `#${t.id} `, dim: true },
    { text: t.title, bold: true },
    { text: t.due ? `  ${friendly(t.due, now)}` : "", color, dim: !color },
    { text: t.remind_at && !t.reminded ? `  ⏰ ${t.remind_at.slice(11, 16)}` : "", dim: true },
  ] });

  if (data.waiting) {
    things++;
    section("❓ Pip is waiting for your answer", "#fbbf24");
    out.push(...block(plain(data.waiting.question).replace(/\s*\(waiting for yes\/no\)\s*$/, ""), width, {}, "  "));
  }
  if (jobs.length) {
    things++;
    section(`🛠️ Working on the laptop (${jobs.length})`, "#fbbf24");
    for (const j of jobs) out.push(L(`  #${j.id} ${j.progress || j.state}`, {}));
  }
  const overdue = open.filter((t) => taskGroup(t, now) === "Overdue");
  if (overdue.length) {
    things++;
    section(`Overdue (${overdue.length})`, GROUP_COLOR.Overdue);
    overdue.slice(0, 4).forEach((t) => out.push(taskRow(t, GROUP_COLOR.Overdue)));
    if (overdue.length > 4) out.push(L(`  …and ${overdue.length - 4} more on the Tasks tab`, { dim: true }));
  }
  const today = open.filter((t) => taskGroup(t, now) === "Today");
  if (today.length) {
    things++;
    section(`Today (${today.length})`, GROUP_COLOR.Today);
    today.slice(0, 6).forEach((t) => out.push(taskRow(t, GROUP_COLOR.Today)));
    if (today.length > 6) out.push(L(`  …and ${today.length - 6} more on the Tasks tab`, { dim: true }));
  }
  const next = open
    .filter((t) => t.remind_at && !t.reminded && store.parseLocal(t.remind_at) > now)
    .sort((a, b) => store.parseLocal(a.remind_at) - store.parseLocal(b.remind_at))[0];
  if (next) {
    out.push(L(""), { parts: [{ text: "⏰ Next reminder: ", bold: true }, { text: next.title }, { text: `  ${inTime(store.parseLocal(next.remind_at), now)} (${friendly(next.remind_at, now)})`, dim: true }] });
  }
  const drafts = draftOrder(data.drafts);
  if (drafts.length) {
    things++;
    section(`📝 Drafts waiting for your yes (${drafts.length})`, "#fbbf24");
    for (const d of drafts.slice(0, 3)) out.push({ parts: [{ text: `  #${d.id} `, dim: true }, { text: `→ ${d.toName}: `, bold: true }, { text: `“${clipTo(d.text, Math.max(20, width - 24 - strWidth(d.toName)))}”` }] });
  }
  const inbox = data.inbox || [];
  if (inbox.length) {
    things++;
    section(`💬 New on WhatsApp (${inbox.length} chat${inbox.length === 1 ? "" : "s"})`, "#60a5fa");
    out.push(L(`  ${clipTo(inbox.slice(0, 5).map((x) => `${x.chat.name} (${x.count})`).join(" · "), width - 4)}`, {}));
    out.push(L("  /inbox to read them", { dim: true }));
  }
  const soon = (data.apps || [])
    .filter((a) => ["interview", "test"].includes(a.status) && a.when && store.parseLocal(a.when) > now)
    .sort((a, b) => store.parseLocal(a.when) - store.parseLocal(b.when));
  if (soon.length) {
    things++;
    section("💼 Coming up", "#f59e0b");
    for (const a of soon.slice(0, 3)) out.push({ parts: [{ text: `  ${a.status === "interview" ? "🎤" : "📝"} ` }, { text: a.company, bold: true }, { text: ` ${a.status}`, dim: true }, { text: `  ${friendly(a.when, now)}`, color: "#f59e0b" }] });
  }
  const tomorrow = open.filter((t) => taskGroup(t, now) === "Tomorrow");
  if (tomorrow.length) {
    section(`Tomorrow (${tomorrow.length})`, GROUP_COLOR.Tomorrow);
    out.push(L(`  ${clipTo(tomorrow.map((t) => t.title).join(" · "), width - 4)}`, { dim: true }));
  }
  if (data.outbox) out.push(L(""), L(`📮 ${data.outbox} message${data.outbox === 1 ? "" : "s"} from Pip waiting for WhatsApp to come back`, { color: "#f59e0b" }));
  if (!things) out.push(L(""), L("All clear: nothing due, nothing waiting for you. 🎉", { color: TEAL }));
  return out;
}

// The Inbox tab: chats where other people wrote in the last day, newest first, with the latest line of each. Read
// from the search index on this PC: nothing is marked as read on WhatsApp, and none of it goes to the AI.
export function inboxLines(items, width, selId = null, connected = true) {
  const out = [L("New from other people, last 24 hours. Reading here never marks them as read.", { dim: true })];
  if (!connected) out.push(L("WhatsApp isn't connected right now, so this is what I saw earlier.", { color: "#f59e0b" }));
  if (!items.length) return [...out, L(""), L("Nothing new. 🎉", { color: TEAL })];
  for (const x of items) {
    const sel = x.chat.id === selId;
    const last = x.last;
    const body = last.hasMedia ? `📎 ${last.filename || last.type}${last.body ? ` — ${last.body}` : ""}` : last.body;
    const who = x.chat.isGroup ? `${last.from}: ` : "";
    out.push(L(""), { sel, parts: [
      { text: sel ? "▶ " : "  ", color: TEAL, bold: true },
      { text: x.chat.name, bold: true, color: sel ? TEAL : "#60a5fa" },
      { text: `  ${x.count} new · ${hhmm(last.ts * 1000)}`, dim: true },
      { text: sel ? "   ↵ open" : "", color: TEAL },
    ] });
    out.push(L(`    ${clipTo(who + body, Math.max(20, width - 6))}`, { color: "#d1d5db" }));
  }
  return out;
}
