// When nightcrew works on Pip's own code (the job and its queue: src/jobs/crew.js; owner's choice, 2026-12-07).
// A new run starts 00:30–05:00 when Pip is idle and something is in line, once a night; a run a usage limit paused
// carries on in that window once the limit has reset. Never when Codex's week is past WEEK_WARN_AT (the rest is the
// owner's) or its 5-hour window is past PIP_CODEX_WAIT_PCT. /crew shows the line; /crew now starts it at once.
import * as dev from "./dev.js";
import { startJob, jobs, queue } from "./laptop-control.js";
import { crewState, saveCrewState, crewGoal, queueForCrew, MAX_ITEMS } from "./jobs/crew.js";
import { codexPlan, WEEK_WARN_AT } from "./engines/codex-usage.js";
import { formatLocal } from "./store/json.js";
import { setting } from "./settings.js";

const START = 30; // 00:30
const END = 5 * 60; // 05:00 (the Matrix starts at 03:30 once Pip is idle)

// Why Codex can't take a run now, or null.
export function crewWhyNot(plan = codexPlan()) {
  if (plan?.weekPct >= WEEK_WARN_AT) return `Codex has used ${plan.weekPct}% of this week, so the rest is left for you`;
  if (plan?.fiveHourPct >= setting("PIP_CODEX_WAIT_PCT")) return `Codex's 5-hour window is ${plan.fiveHourPct}% used`;
  return null;
}

const running = () => [...jobs.values()].some((j) => j.dev?.crew) || queue.some((j) => j.opts?.dev?.crew);

// A paused run whose copy was dropped (drop N) is forgotten; its self-fixes go back in line.
// A queued self-fix the owner shipped anyway or dropped meanwhile leaves the line too.
function liveState() {
  const s = crewState();
  const settled = (id) => ["live", "shipping", "dropped"].includes(dev.devItem(id)?.state);
  if (s.queue.some((q) => settled(q.id))) {
    s.queue = s.queue.filter((q) => !settled(q.id));
    saveCrewState(s);
  }
  if (s.active && (!dev.devItem(s.active.devId) || ["dropped", "live", "shipping"].includes(dev.devItem(s.active.devId).state))) {
    s.active = null;
    saveCrewState(s);
  }
  return s;
}

export function crewDue(now = new Date()) {
  if (!setting("PIP_CREW") || process.env.ASSISTANT_MATRIX_CHILD) return false;
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < START || minutes >= END) return false;
  const s = liveState();
  if (s.active) return !(s.active.waitingUntil > now.getTime());
  return s.queue.length > 0 && s.lastNight !== formatLocal(now, false);
}

// Start (or carry on) a run. → the text for the owner.
export function startCrew({ now = new Date(), manual = false, plan = codexPlan(now.getTime()) } = {}) {
  if (running()) return "🌙 nightcrew is already working. */jobs* shows it.";
  const s = liveState();
  if (!s.active && !s.queue.length) return "🌙 Nothing is in line for nightcrew. */crew #N* puts a self-fix in line.";
  const why = crewWhyNot(plan);
  if (why) return `🌙 Not now: ${why}.`;
  let d;
  if (s.active) {
    const item = dev.devItem(s.active.devId);
    d = { id: s.active.devId, request: item.request, title: item.title, model: "astra", crew: { ids: s.active.ids } };
  } else {
    const items = s.queue.slice(0, MAX_ITEMS);
    const id = Math.max(0, ...dev.loadDev().items.map((x) => Number(x.id) || 0)) + 1;
    const title = `nightcrew on ${items.map((q) => `#${q.id}`).join(", ")}: ${items.map((q) => q.title.slice(0, 50)).join("; ")}`.slice(0, 200);
    d = { id, request: crewGoal(items), title, model: "astra", crew: { ids: items.map((q) => q.id) } };
    dev.saveDevItem({ id, request: d.request, title, state: "working", model: "astra", at: Date.now(), crew: d.crew.ids }); // keeps the number
  }
  if (!manual) saveCrewState({ ...liveState(), lastNight: formatLocal(now, false) });
  const started = startJob(`Self-fix #${d.id}: ${d.title}`.slice(0, 600), { dev: d });
  return manual ? started : `🌙 nightcrew started on ${d.crew.ids.map((i) => `#${i}`).join(", ")} (self-fix #${d.id}).`;
}

// From Pip's tick (src/core.js). → true when it started one.
export function maybeCrew({ now = new Date(), busy = false, log = console.log } = {}) {
  if (busy || !crewDue(now)) return false;
  const r = startCrew({ now });
  log(r.split("\n")[0]);
  return /started/.test(r);
}

const when = (ms) => new Date(ms).toTimeString().slice(0, 5);

export function describeCrew() {
  const s = liveState();
  const out = ["🌙 *nightcrew* takes on self-fixes too big for a quick fix: Claude plans and reviews, GPT Astra builds, 00:30–05:00 when I'm idle. Nothing goes live without your *ship*."];
  const job = [...jobs.values()].find((j) => j.dev?.crew);
  if (job) out.push(`*Working now:* self-fix #${job.dev.id} on ${job.dev.crew.ids.map((i) => `#${i}`).join(", ")} · ${job.progress?.line?.() || job.state}`);
  else if (s.active) out.push(`*Paused:* self-fix #${s.active.devId} on ${s.active.ids.map((i) => `#${i}`).join(", ")}${s.active.waitingUntil ? `, until ${when(s.active.waitingUntil)}` : ""}`);
  out.push(s.queue.length ? `*In line:*\n${s.queue.map((q) => `• #${q.id} ${q.title.slice(0, 80)}`).join("\n")}` : "*In line:* nothing");
  if (s.last) out.push(`*Last:* self-fix #${s.last.devId} on ${s.last.ids.map((i) => `#${i}`).join(", ")} (${s.last.status}, ${s.last.files} files changed, ${formatLocal(new Date(s.last.at))})`);
  const why = crewWhyNot();
  if (why) out.push(`_Codex now: ${why}._`);
  if (!setting("PIP_CREW")) out.push("_It's off (PIP_CREW=0): only */crew now* starts it._");
  out.push("*/crew #N* puts self-fix N in line · */crew now* starts now · */crew drop N* takes one out");
  return out.join("\n");
}

// /crew, /crew #N, /crew now, /crew drop N. → text, or null when it isn't a /crew command.
export function crewCommand(lower) {
  let m;
  if (lower === "/crew") return describeCrew();
  if (lower === "/crew now") return startCrew({ manual: true });
  if ((m = lower.match(/^\/crew\s+drop\s+#?(\d+)$/))) {
    const s = crewState();
    const id = Number(m[1]);
    if (!s.queue.some((q) => q.id === id)) return `🌙 #${id} isn't in line.`;
    saveCrewState({ ...s, queue: s.queue.filter((q) => q.id !== id) });
    return `🌙 Took #${id} out of nightcrew's line.`;
  }
  if ((m = lower.match(/^\/crew\s+#?(\d+)$/))) {
    const item = dev.devItem(Number(m[1]));
    if (!item) return `⚠️ There's no self-fix #${m[1]}. */dev* lists them.`;
    if (item.crew) return `🌙 #${item.id} is nightcrew's own work. */dev #${item.id} <what to change>* carries it on.`;
    if (["working", "shipping", "live", "dropped"].includes(item.state)) return `⚠️ Self-fix #${item.id} is ${item.state}, so nightcrew won't take it.`;
    return queueForCrew(item, { manual: true }).replace("It's too big for a quick fix, so nightcrew", "In line: nightcrew");
  }
  return null;
}
