// Internship / job tracker (plan step 9, 2026-11-11). All by code from your own typed words:
//   "applied to Zomato for SDE intern"            → logged
//   "got an interview at Zomato on 20 Nov 10am"   → Zomato: interview, plus a task with a reminder the evening before
//   "Swiggy rejected me" / "offer from Zomato"    → status updated
//   /apps                                         → your list
//   /apps check                                   → Pip's read-only Gmail helper looks for news about these companies
//                                                   (only when you type it, Primary + Updates only); you see what it
//                                                   found and your "yes" applies it. Emails never change anything alone.
import * as store from "./store.js";
import * as gmail from "./gmail.js";
import { ctx, changed } from "./ctx.js";
import { privateBlock } from "./private.js";
import { dateTimeIn, reminderFor } from "./deadlines.js";

// Messages that mention a company and "interview" but aren't news about it: questions, reminders, messages to people.
const NOT_AN_UPDATE = /^\s*(?:when|what|did|do|does|is|are|any|has|have|remind|kab|kya|tell|reply|message|text|email|mail|write|draft|send|ask|search|find|check)\b/i;

export const STATUSES = ["applied", "test", "interview", "offer", "rejected"];
const ICON = { applied: "📨", test: "📝", interview: "🎤", offer: "🎉", rejected: "✖️" };
const ROLE_WORDS = /\b(?:sde|swe|intern|internship|developer|engineer|analyst|designer|manager|associate|trainee|role|position|ml|ai|data|software|frontend|backend|full ?stack|product|marketing|hr|research|summer|winter)\b/i;
const clean = (s) => String(s || "").replace(/[*_~`<>\n]/g, " ").replace(/\s+/g, " ").replace(/^[\s,.:;-]+|[\s,.:;!-]+$/g, "").trim();
const WHEN_WORDS = /\s+(?:today|yesterday|just now|aaj|kal)\b.*$/i;

// "applied to Zomato for SDE intern", "I just applied at Razorpay as a backend intern", "applied to Google STEP
// internship", "zomato me apply kiya". → { company, role } or null.
export function parseApplied(text) {
  const t = clean(text).replace(WHEN_WORDS, "");
  let m = t.match(/^(?:i\s+)?(?:just\s+|have\s+|'ve\s+|also\s+)?applied\s+(?:to|at|for|in|with)\s+(.{2,80})$/i);
  let rest = m?.[1];
  if (!rest) {
    m = t.match(/^(.{2,60}?)\s+(?:me|mein|pe|par|ko)\s+apply\s+(?:kiya|kar diya|kr diya|kiya hai|kar diya hai|kr dia|kar dia)$/i);
    rest = m?.[1];
  }
  if (!rest) return null;
  let company = rest;
  let role = null;
  const forAs = rest.match(/^(.+?)\s+(?:for|as)\s+(?:the\s+|an?\s+)?(.+)$/i);
  if (forAs) [company, role] = [forAs[1], forAs[2]];
  else {
    const i = rest.search(ROLE_WORDS);
    if (i > 0) [company, role] = [rest.slice(0, i), rest.slice(i)];
  }
  company = clean(company).replace(/^the\s+/i, "");
  role = role ? clean(role).replace(/\s+(?:role|position)$/i, "") : null;
  if (!company || company.length > 50 || /^(?:it|this|that|there|them)$/i.test(company)) return null;
  return { company: company.slice(0, 50), role: role ? role.slice(0, 60) : null };
}

const STATUS_WORDS = [
  ["offer", /\b(?:offer|offered|selected|got (?:the )?(?:job|internship)|hired)\b/i],
  ["rejected", /\b(?:rejected|rejection|not selected|didn'?t (?:get|make) it|turned down|no luck)\b/i],
  ["interview", /\b(?:interview|interviews|hr round|technical round|final round)\b/i],
  ["test", /\b(?:test|oa|online assessment|assessment|coding round|hackerrank|codility|aptitude)\b/i],
];

// The application a message is about: a company you logged, named in it as a whole word.
export function findApp(text, apps = store.loadApps().apps) {
  const t = ` ${String(text).toLowerCase()} `;
  const hits = apps.filter((a) => new RegExp(`[^\\p{L}\\p{N}]${a.company.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\p{L}\\p{N}]`, "u").test(t));
  return hits.sort((a, b) => b.company.length - a.company.length)[0] || null;
}

// "got an interview at Zomato on 20 Nov 10am", "Swiggy rejected me" → { app, status, when } or null.
export function parseUpdate(text, now = new Date()) {
  if (String(text).length > 160 || /^\s*applied\b/i.test(text)) return null;
  const app = findApp(text);
  if (!app) return null;
  const hit = STATUS_WORDS.find(([, re]) => re.test(text));
  if (!hit) return null;
  return { app, status: hit[0], when: ["interview", "test"].includes(hit[0]) ? dateTimeIn(text, now) : null };
}

export function addApp({ company, role }, now = new Date()) {
  const db = store.loadApps();
  const same = db.apps.find((a) => a.company.toLowerCase() === company.toLowerCase() && (a.role || "") === (role || ""));
  if (same) return { app: same, existed: true };
  const app = { id: db.nextId++, company, role, status: "applied", applied: store.formatLocal(now, false), history: [{ status: "applied", at: store.formatLocal(now) }] };
  db.apps.push(app);
  store.saveApps(db);
  return { app, existed: false };
}

const label = (a) => `*${a.company}*${a.role ? ` (${a.role})` : ""}`;
const whenText = (w) => {
  const d = store.parseLocal(w);
  return d ? `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}${w.length > 10 ? ` ${w.slice(11)}` : ""}` : w;
};

// Sets the status (and, for an interview or test with a date, adds a task with a reminder). Returns the reply line.
export function applyUpdate(id, status, when = null, now = new Date()) {
  const db = store.loadApps();
  const app = db.apps.find((a) => a.id === id);
  if (!app || !STATUSES.includes(status)) return null;
  app.status = status;
  if (when) app.when = when;
  app.history = [...(app.history || []), { status, at: store.formatLocal(now), ...(when ? { when } : {}) }];
  store.saveApps(db);
  let task = "";
  if (when && ["interview", "test"].includes(status)) {
    const title = `${status === "interview" ? "Interview" : "Test"}: ${app.company}${app.role ? ` (${app.role})` : ""}`;
    const exists = store.openTasks().some((t) => t.title === title && t.due === when);
    if (!exists) {
      const [t] = store.addTasks([{ title, due: when, remind_at: reminderFor(when, now), category: "career", priority: "high" }]);
      task = `\n✅ Task #${t.id}${t.remind_at ? `, reminder ${t.remind_at.slice(11)} the evening before` : ""}.`;
    }
  }
  const extra = status === "offer" ? " Congratulations! 🎉" : status === "rejected" ? " Their loss. On to the next one 💪" : "";
  return `${ICON[status]} ${label(app)} → *${status}*${when ? ` on ${whenText(when)}` : ""}.${extra}${task}`;
}

export function appsText() {
  const { apps } = store.loadApps();
  if (!apps.length) return "💼 No applications logged yet. Tell me when you apply: *applied to Zomato for SDE intern*.";
  const order = ["offer", "interview", "test", "applied", "rejected"];
  const groups = order.map((s) => [s, apps.filter((a) => a.status === s)]).filter(([, l]) => l.length);
  const lines = groups.map(([s, l]) => `${ICON[s]} *${s[0].toUpperCase()}${s.slice(1)}* (${l.length})\n${l.map((a) => `#${a.id} ${a.company}${a.role ? ` · ${a.role}` : ""}${a.when && ["interview", "test"].includes(s) ? ` · ${whenText(a.when)}` : ""} · applied ${a.applied}`).join("\n")}`);
  return `💼 *Your applications* (${apps.length})\n${lines.join("\n")}\n_Tell me news like “interview at Zomato on 20 Nov 10am”, or */apps check* to look in your email._`;
}

// "/apps 3 rejected", "/apps 3 interview 20 nov 10am", "/apps remove 3"
export function appsCommand(rest, now = new Date()) {
  let m;
  if ((m = rest.match(/^(?:remove|delete|del)\s+#?(\d+)$/i))) {
    const db = store.loadApps();
    const a = db.apps.find((x) => x.id === Number(m[1]));
    if (!a) return `⚠️ No application #${m[1]}.`;
    db.apps = db.apps.filter((x) => x !== a);
    store.saveApps(db);
    return `🗑️ Removed ${label(a)} from your applications.`;
  }
  if ((m = rest.match(/^#?(\d+)\s+(applied|test|interview|offer|rejected)\b\s*(.*)$/i))) {
    return applyUpdate(Number(m[1]), m[2].toLowerCase(), m[3] ? dateTimeIn(m[3], now) : null, now) || `⚠️ No application #${m[1]}.`;
  }
  return null;
}

// What the Gmail helper found → only real changes to companies you logged, as a list waiting for your yes.
export function proposalsFrom(updates, apps = store.loadApps().apps) {
  const out = [];
  for (const u of updates || []) {
    const app = apps.find((a) => a.company.toLowerCase() === String(u.company || "").toLowerCase());
    if (!app || !STATUSES.includes(u.kind)) continue; // "other", or a company you didn't log: shown, not applied
    const when = u.when && /^\d{4}-\d\d-\d\d(?: \d\d:\d\d)?$/.test(u.when) ? u.when : null;
    if (app.status === u.kind && (!when || app.when === when)) continue;
    if (out.some((p) => p.id === app.id)) continue;
    out.push({ id: app.id, status: u.kind, when, line: `${label(app)} → ${u.kind}${when ? ` on ${whenText(when)}` : ""}` });
  }
  return out;
}

// "/apps check": the read-only Gmail helper looks for news about the companies you logged (only now, because you
// typed it). What it found is shown to you (and kept out of Claude's copy of the chat); your yes applies it.
export async function appsCheck() {
  const { apps } = store.loadApps();
  const open = apps.filter((a) => !["offer", "rejected"].includes(a.status));
  if (!open.length) return apps.length ? "💼 All your applications are already settled (offer or rejected). */apps* shows them." : appsText();
  ctx.mailBusy = true;
  let updates;
  try {
    updates = await gmail.checkApplications(open.map((a) => a.company));
  } catch (e) {
    return gmail.state.needsAuth ? gmail.SIGN_IN_HELP : `⚠️ Couldn't check Gmail: ${e.message}`;
  } finally {
    ctx.mailBusy = false;
  }
  const known = updates.filter((u) => open.some((a) => a.company.toLowerCase() === String(u.company).toLowerCase()));
  const seen = known.map((u) => `• *${u.company}*: ${u.kind}${u.when ? ` (${u.when})` : ""} · “${String(u.subject).slice(0, 70)}”`).join("\n");
  const props = proposalsFrom(known);
  if (!props.length) {
    return privateBlock(`application email check: ${known.length} email(s), nothing to update`, known.length ? `💼 *In your email:*\n${seen}\nNothing new to update.` : `💼 No news about your ${open.length} open application${open.length === 1 ? "" : "s"} in your email (last 30 days).`);
  }
  const prompt = `💼 *Update ${props.length === 1 ? "this" : "these"}?*\n${props.map((p, i) => `${i + 1}) ${p.line}`).join("\n")}\nReply *yes*, *yes 1 2* for some, or *no*.`;
  store.askPending({ question: `Apply ${props.length} application update(s) found in the user's email? (waiting for yes/no)`, type: "confirm_apps", items: props, prompt });
  return privateBlock(`application email check: ${props.length} update(s) waiting for the user's yes`, `💼 *In your email:*\n${seen}\n\n${prompt}`);
}

// Your typed messages about applications: /apps, /apps check, /apps 3 offer, "applied to X", "interview at X on…".
// Null when the message isn't about one (questions, reminders and messages to people go to Claude as before).
export async function appsMessage(text) {
  const t = text.trim();
  const lower = t.toLowerCase();
  let m;
  if (lower === "/apps") return appsText();
  if (lower === "/apps check") return appsCheck();
  if ((m = t.match(/^\/apps\s+(.+)$/i))) {
    const r = appsCommand(m[1].trim());
    if (r) {
      changed();
      return r;
    }
  }
  const applied = parseApplied(t);
  if (applied) {
    const { app, existed } = addApp(applied);
    changed();
    return existed
      ? `💼 You already have ${app.company}${app.role ? ` (${app.role})` : ""} in your list (#${app.id}, ${app.status}). */apps* shows them all.`
      : `💼 Logged #${app.id}: *${app.company}*${app.role ? ` (${app.role})` : ""}, applied today. Good luck! 🍀\n_Tell me when you hear back (“interview at ${app.company} on 20 Nov 10am”). */apps* shows them all._`;
  }
  // "got an interview at Zomato on 20 Nov 10am", "Swiggy rejected me" (not a question, not a "remind me…").
  // Not "tell Zomato HR I'll attend the interview" either: messages to someone are drafts, for Claude as before.
  if (/\?\s*$/.test(t) || NOT_AN_UPDATE.test(t) || /\bremind me\b/i.test(t)) return null;
  const u = parseUpdate(t);
  if (!u) return null;
  const r = applyUpdate(u.app.id, u.status, u.when);
  changed();
  return u.status === "interview" && !u.when ? `${r}\n_When is it? Tell me (“Zomato interview on 20 Nov 10am”) and I'll remind you._` : r;
}
