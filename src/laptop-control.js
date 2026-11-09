// Laptop control (owner-approved: "safe actions + yes") and background Claude Code jobs.
import fs from "fs";
import pkg from "whatsapp-web.js";
import * as store from "./store.js";
import * as laptop from "./laptop.js";
import * as docsearch from "./docsearch.js";
import { core, status, changed, log } from "./ctx.js";
import { tellMe, sendMediaToMe } from "./wa.js";
import { privateBlock } from "./private.js";

// ---- laptop control (owner-approved: "safe actions + yes") ----
// Safe actions run straight away. Everything that changes the laptop waits for YOUR yes:
// y/n in the terminal, or "yes" typed by you in your self-chat. Forwarded messages never reach here.

export const SAFE_LAPTOP = new Set(["find_file", "search_text", "send_file", "screenshot", "status", "lock", "cancel_shutdown"]);

export function describeLaptop(action, target, { planner, builder, chrome } = {}) {
  const m = laptop.chooseModels(target, { planner, builder });
  const web = chrome && laptop.isCodex(m.builder) ? ", using your Chrome (Mc Argon)" : "";
  const models = m.planner ? ` (plan: ${laptop.modelLabel(m.planner)} → build: ${laptop.modelLabel(m.builder)}${web})` : ` (${laptop.modelLabel(m.builder)}${web})`;
  return {
    shutdown: "Shut down the laptop (in 60 s)",
    restart: "Restart the laptop (in 60 s)",
    sleep: "Put the laptop to sleep",
    open: `Open ${target} on the laptop`,
    task: `Run a job on the laptop${models}: “${target}”`,
  }[action] || `${action} ${target || ""}`;
}

// ---- background jobs (Claude Code on the laptop) ----
// A job runs on its own so Pip stays free; you get a "plan ready" update and a "done" message in your chat.

export const jobs = new Map();
export const interruptedJobs = store.markJobsInterrupted(); // core.js tells you about these once WhatsApp is ready
let jobSeq = Math.max(0, ...store.recentJobs().map((j) => Number(j.id) || 0)); // job numbers keep counting after a restart
export const MAX_JOBS = 2;

// What a job's result says, short, for Pip's memory of it (the full text went to your chat).
const jobSummary = (text) =>
  String(text || "")
    .replace(/^🛠️ Job #\S+ done[^:\n]*:\s*/u, "")
    .replace(/\n?_cost[^\n]*_\s*$/u, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);

export function jobsChanged() {
  status.jobs = [...jobs.values()].map((j) => ({ id: j.id, task: j.task, state: j.state, started: j.started, progress: j.progress?.line?.() || null }));
  status.jobsRunning = jobs.size;
  changed();
}

// Progress updates: the screen follows live (at most once a second); your chat gets one now and then: the first after
// a minute, then at most every LAPTOP_PROGRESS_MIN minutes (default 2), and only when the job has moved on.
const PROGRESS_EVERY_MS = (Number(process.env.LAPTOP_PROGRESS_MIN) || 2) * 60_000;
function watchProgress(job) {
  let screenAt = 0;
  let chatAt = Date.now() - PROGRESS_EVERY_MS + 60_000;
  let sentStep = null;
  job.onProgress = (p) => {
    const now = Date.now();
    if (now - screenAt >= 1000) {
      screenAt = now;
      jobsChanged();
    }
    if (now - chatAt >= PROGRESS_EVERY_MS && p.step !== sentStep) {
      chatAt = now;
      sentStep = p.step;
      tellMe(`⏳ *Job #${job.id}* · ${p.minutes()} min\n${p.line().replace(/ · \d+ min$/, "")}`);
    }
  };
}

export function announce(text, label) {
  store.addNotice("job", text);
  core.emit("command", { you: label, reply: text, source: "here", ts: Date.now() });
  tellMe(text);
}

export function startJob(task, { planner = null, builder = null, chrome = false } = {}) {
  if (jobs.size >= MAX_JOBS) return `⏳ ${jobs.size} jobs are already running. Wait for one to finish, or */stop N* one (see */jobs*).`;
  const m = laptop.chooseModels(task, { planner, builder });
  const job = { id: ++jobSeq, task, planner: m.planner, builder: m.builder, chrome: Boolean(chrome) && laptop.isCodex(m.builder), state: "starting", started: Date.now(), children: new Set(), cancelled: false };
  jobs.set(job.id, job);
  watchProgress(job);
  jobsChanged();
  log(`Job #${job.id} started: ${task} (planner=${planner || "-"}, builder=${job.builder})`);
  store.recordJob({ id: job.id, task: task.slice(0, 300), state: "running" });
  (async () => {
    try {
      const result = await laptop.runJob(job, (update) => {
        jobsChanged();
        announce(update, `job #${job.id}`);
      });
      log(`Job #${job.id} done: ${jobSummary(result).slice(0, 200)}`);
      if (job.question) {
        // Waiting for you: keep everything needed to carry on ("#N your answer").
        store.recordJob({ id: job.id, task: task.slice(0, 300), state: "waiting for your answer", question: job.question, result: jobSummary(result),
          resume: { task: task.slice(0, 4000), done: jobSummary(result), planner: job.planner, builder: job.builder, chrome: job.chrome } });
      } else {
        store.recordJob({ id: job.id, task: task.slice(0, 300), state: job.check && !job.check.ok ? "done, but files it mentions are missing" : "done", result: jobSummary(result) });
      }
      announce(result, `job #${job.id}`);
    } catch (e) {
      log(`Job #${job.id} failed:`, e?.stack || e);
      store.recordJob({ id: job.id, task: task.slice(0, 300), state: job.cancelled ? "stopped" : "failed", result: job.cancelled ? "" : String(e.message).slice(0, 200) });
      announce(`⚠️ Job #${job.id} ${job.cancelled ? "was stopped" : `failed: ${e.message}`}.`, `job #${job.id}`);
    } finally {
      jobs.delete(job.id);
      jobsChanged();
    }
  })();
  const how = job.planner ? `${laptop.modelLabel(job.planner)} plans, then ${laptop.modelLabel(job.builder)} builds` : `${laptop.modelLabel(job.builder)} is on it`;
  return `🛠️ *Job #${job.id} started* (${how}). I'll message you when it's done; you can keep chatting meanwhile.\n*/jobs* to check · */stop ${job.id}* to cancel`;
}

// "#N your answer": a job that stopped to ask you something carries on with your answer. Your typed reply to its
// question is your go-ahead for that job to continue (same models, same Chrome access); it starts as a new job
// that knows what was already done.
export function continueJob(id, answer) {
  const waiting = store.recentJobs().find((j) => Number(j.id) === Number(id) && j.state === "waiting for your answer" && j.resume);
  if (!waiting) return `⚠️ Job #${id} isn't waiting for an answer.`;
  store.recordJob({ ...waiting, state: "continued", resume: undefined });
  const r = waiting.resume;
  const task = `${r.task}

This continues job #${id}. What it already did: ${r.done}
It asked the owner: “${waiting.question}”
The owner answered: “${answer}”
Carry on from where it stopped; don't redo finished steps.`;
  return startJob(task, { planner: r.planner, builder: r.builder, chrome: r.chrome });
}

export function listJobs() {
  if (!jobs.size) return "No jobs running.";
  return `🛠️ *Running jobs*\n${[...jobs.values()].map((j) => `#${j.id} · ${j.state}\n   ${j.progress?.line?.() || `${Math.round((Date.now() - j.started) / 60000)} min`}\n   ${j.task.slice(0, 120)}`).join("\n")}`;
}

export function stopJob(id) {
  const job = jobs.get(id);
  if (!job) {
    const waiting = store.recentJobs().find((j) => Number(j.id) === id && j.state === "waiting for your answer");
    if (!waiting) return `No running job #${id}.`;
    store.recordJob({ ...waiting, state: "stopped (you didn't continue it)", resume: undefined });
    return `✋ Job #${id} won't continue.`;
  }
  job.cancelled = true;
  job.state = "stopping";
  // Kill Claude Code and anything it started (the whole process tree).
  for (const child of job.children) spawnKill(child.pid);
  jobsChanged();
  return `✋ Stopping job #${id}…`;
}

export function spawnKill(pid) {
  if (!pid) return;
  import("child_process").then(({ spawn }) => spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }).on("error", () => {}));
}

export async function sendLaptopFileToMe(file, caption, asDocument = true) {
  if (status.whatsapp !== "ready") return false;
  await sendMediaToMe(pkg.MessageMedia.fromFilePath(file), caption, asDocument);
  return true;
}


export async function runLaptop(action, target, opts = {}) {
  try {
    switch (action) {
      case "search_text": {
        // Python full-text index: finds documents by what's written INSIDE them.
        const hits = await docsearch.search(target || "", 6);
        if (!hits.length) return `📄 No document on the laptop mentions “${target}”.`;
        // Document text is shown to you but not kept in Claude's copy of the conversation.
        return privateBlock(`${hits.length} document(s) on the laptop mentioning "${target}"`, `📄 *Documents mentioning “${target}”*\n${hits
          .map((d, i) => `${i + 1}. *${d.name}*\n   “${d.snippet.replace(/[«»]/g, "*").slice(0, 160)}”\n   ${d.path}`)
          .join("\n")}\nSay “send me <name> from my laptop” to get one.`);
      }
      case "find_file": {
        const hits = await laptop.findFiles(target || "");
        if (!hits.length) return `💻 No file on the laptop matching “${target}”.`;
        return `💻 *Files on the laptop matching “${target}”*\n${hits.map((f, i) => `${i + 1}. ${f.name} (${laptop.prettySize(f.size)})\n   ${f.path}`).join("\n")}\nSay “send me <name> from my laptop” to get one.`;
      }
      case "send_file": {
        const [f] = await laptop.findFiles(target || "", 1);
        if (!f) return `💻 No file on the laptop matching “${target}”.`;
        if (f.size > 90e6) return `💻 Found ${f.name}, but it's ${laptop.prettySize(f.size)} — too big to send on WhatsApp.\n${f.path}`;
        const ok = await sendLaptopFileToMe(f.path, f.name);
        return ok ? `📎 Sent *${f.name}* (${laptop.prettySize(f.size)}) to your chat.\n${f.path}` : `💻 Found it: ${f.path} (WhatsApp isn't connected, so I couldn't send it).`;
      }
      case "screenshot": {
        const file = await laptop.screenshot();
        try {
          const ok = await sendLaptopFileToMe(file, "Screenshot", false);
          return ok ? "📸 Screenshot sent to your chat." : "📸 WhatsApp isn't connected, so I couldn't send the screenshot.";
        } finally {
          fs.rmSync(file, { force: true }); // never keep screenshots on disk
        }
      }
      case "status":
        return await laptop.status();
      case "lock":
        return await laptop.lock();
      case "cancel_shutdown":
        return await laptop.cancelShutdown();
      case "shutdown":
      case "restart":
      case "sleep":
        return await laptop.power(action);
      case "open":
        return await laptop.open(target);
      case "task":
        return startJob(target, opts); // runs in the background; Pip messages you when done
      default:
        return `⚠️ I don't know how to “${action}” on the laptop.`;
    }
  } catch (e) {
    log(`Laptop ${action} failed:`, e?.stack || e);
    return `⚠️ Laptop ${action} failed: ${e.message}`;
  }
}

export async function laptopAction(action, target, { confirmSend, planner = null, builder = null, chrome = false } = {}) {
  const opts = { planner, builder, chrome };
  if (SAFE_LAPTOP.has(action)) return runLaptop(action, target, opts);
  const label = describeLaptop(action, target, opts);
  if (confirmSend) {
    status.thinking = false;
    core.emit("thinking", false);
    return (await confirmSend({ kind: "laptop", title: label })) ? runLaptop(action, target, opts) : "Okay, I didn't do that.";
  }
  // Several actions in one answer ("open VS Code and make the folder"): one yes approves them all, in order.
  // (applyPlan clears the pending question first, so a waiting one here was asked in this same answer.)
  const prev = store.getPending();
  const items = [...(prev?.type === "confirm_laptop" ? prev.items || [prev] : []), { action, target, planner, builder, chrome, label }];
  const question = items.length > 1 ? `Do these ${items.length} things on the laptop: ${items.map((i, n) => `${n + 1}) ${i.label}`).join("; ")}` : `Confirm on the laptop: ${label}`;
  store.setPending({ question: `${question} (waiting for yes/no)`, type: "confirm_laptop", items });
  return items.length > 1
    ? `🖥️ *And then: ${label}?*\nOne *yes* does all ${items.length}, in order. *no* cancels them.`
    : `🖥️ *${label}?*\nReply *yes* to go ahead, or *no*.`;
}

// Warn once when Pip's estimated plan usage passes 50% (5-hour session or week): self-chat + Pip's screen.
