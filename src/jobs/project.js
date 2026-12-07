// ---- project jobs (remote control for your Claude Code and Codex projects, from WhatsApp) ----
// job.project = { mode: "status" | "continue" | "new", name, cwd, engine: "claude" | "codex", sessionId, size,
// github }. A status check is read-only and keeps nothing; continuing works in a copy of the project's session, in
// that project's folder only. Models: what you named, else Codex Sol for Codex projects; for Claude Code projects
// Haiku for a status check (cheapest) and Sonnet to continue. Very long Claude sessions (over 8 MB) aren't reopened
// for a status check (slow and costly); the project's files are read instead.
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { tracker, checkClaims, reportsProblem } from "../job-progress.js";
import { HOME, ONLY_OWNER } from "../seals.js";
import { DANGER_RULES } from "../danger.js";
import { isCodex, modelLabel } from "../engines/models.js";
import { findCodex } from "../engines/codex.js";
import { chooseModels, runAgents, orderFor } from "../agents.js";
import { kindOfRequest } from "../router.js";
import { liveVscode } from "../vscode.js";
import { pythonNote } from "../launch.js";
import { ORIGINALITY, clipText, billFor, whoFor, agentHooks } from "./shared.js";
import { setting } from "../settings.js";

const BIG_SESSION = 8 * 1024 * 1024;
// What a project job is told: a read-only status check, or carrying on / starting the project. Exported for
// test/danger.test.js (every job carries ONLY_OWNER and DANGER_RULES).
export function projectPrompt(pj, { status = false, canResume = false, model } = {}) {
  const plain = "Answer for a WhatsApp message on a phone, in plain everyday words with no jargon (explain a technical word in a few words if you need one).";
  const sealed = "This job only has the laptop: it has no access to the owner's WhatsApp, Gmail or the assistant's data, and must not try to reach them.";
  return status
    ? `The owner is asking from their phone (WhatsApp) about the project "${pj.name}" in ${pj.cwd}.
${canResume ? "You're looking at your own earlier work on it (this conversation)." : "Look at its files (and git history if there is one) to work out where it stands."}
Don't change anything. ${plain}
${ONLY_OWNER}
${DANGER_RULES}
Reply with: what the project is (one line); what's done and working; what's half-done or broken; and the 2–4 best
next steps, each written as something the owner could say to carry on (e.g. "carry on with ${pj.name}: add a login page").
${sealed}`
    : `The owner asked for this from their own WhatsApp chat (or Pip's terminal). ${pj.mode === "new" ? `This is a NEW project in ${pj.cwd} (the folder is empty, with git started).` : `Carry on with the project "${pj.name}" in ${pj.cwd}${canResume ? ", continuing your earlier work on it (this conversation)" : ""}.`}
Work only inside ${pj.cwd}. Do ALL of the work yourself: nobody can answer questions while you work, so pick what most
people would want and say what you picked. Check your work (run it, test it, fix errors) before you finish.
- If you can't finish without the owner (a choice only they can make, a login, a payment), stop and end with one
  line: QUESTION: <one short question>.
- When you're done, commit your work to git with a short message saying what changed.
- The owner may be watching the folder in VS Code: change files in place (no temporary copies elsewhere).
${isCodex(model) ? pythonNote() : ""}
${ORIGINALITY}
${ONLY_OWNER}
${DANGER_RULES}
${sealed}
Finish with a short summary. ${plain} Say what you did, whether it works, and the best next step.

Owner's instruction: ${pj.instruction}`;
}

export function projectModel(project, named = null) {
  if (project.mode === "new") return chooseModels(project.instruction || "build", { builder: named }).builder;
  const codexProject = project.engine === "codex";
  if (named && (isCodex(named) === codexProject)) return named; // a model that can open this kind of session
  if (codexProject) return findCodex() ? "sol" : "sonnet";
  return project.mode === "status" ? "haiku" : "sonnet";
}

const sh = (cmd, args, cwd) =>
  new Promise((resolve) => {
    const c = spawn(cmd, args, { cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    c.stdout.on("data", (d) => (out += d));
    c.stderr.on("data", (d) => (out += d));
    c.on("error", (e) => resolve({ code: -1, out: String(e.message) }));
    c.on("close", (code) => resolve({ code, out: out.trim() }));
  });
const hasGh = async () => (await sh("gh", ["--version"], HOME)).code === 0;

export async function runProjectJob(job, onUpdate) {
  const pj = job.project;
  const model = job.builder;
  const status = pj.mode === "status";
  const progress = tracker([status ? "checking" : "working"], pj.cwd);
  job.progress = progress;
  let live = null;
  const onEvent = (ev) => {
    progress.add(ev);
    if (ev.file) live?.show(ev.file);
    job.onProgress?.(progress);
  };
  if (pj.mode === "new") {
    // The folder and git are set up by Pip itself (after your yes); then the job does the first work in it.
    fs.mkdirSync(pj.cwd, { recursive: true });
    await sh("git", ["init", "-q"], pj.cwd);
    onEvent({ step: `made the folder ${path.basename(pj.cwd)}` });
  }
  // Watch it work: the project's whole folder opens in VS Code and changed files show up there as they're written.
  if (!status) live = liveVscode(pj.cwd);
  // Reopen the session only if this kind of model can (Claude ↔ Claude, Codex ↔ Codex) and it isn't huge.
  const canResume = pj.sessionId && isCodex(model) === (pj.engine === "codex") && !(status && pj.engine === "claude" && pj.size > BIG_SESSION);
  const prompt = projectPrompt(pj, { status, canResume, model });
  job.state = `${status ? "checking" : "working on"} ${pj.name} with ${modelLabel(model)}`;
  const opts = { prompt, model, readOnly: status, job, onEvent, cwd: pj.cwd, resume: canResume ? pj.sessionId : null, persist: !status && canResume };
  const timeoutMs = (status ? 10 : 30) * 60_000;
  const b = await runAgents({ ...opts, timeoutMs, budgetUsd: status ? 0.5 : setting("LAPTOP_BUILD_BUDGET_USD") || 3, ...(status ? {} : { step: { role: "builder", kind: kindOfRequest(pj.instruction || job.task) } }) }, { order: orderFor(model), ...agentHooks(job, onUpdate) });
  job.session = b.session || null; // the kept copy of the session, so an answer carries on in it
  let summary = b.text || "(no summary)";
  const q = summary.match(/^\s*QUESTION:\s*(.+)$/im);
  job.question = q ? q[1].trim().slice(0, 400) : null;
  summary = summary.replace(/^\s*QUESTION:.*$/gim, "").replace(/^\s*OPEN:.*$/gim, "").trim() || "(no summary)";
  const bill = billFor(b);
  const who = b.switched ? whoFor(b, model) : `${modelLabel(model)}${canResume ? `, from its ${pj.engine === "codex" ? "Codex" : "Claude Code"} session` : ""}`;
  if (status) {
    const note = !canResume && pj.sessionId ? `\n_(Read from the project's files${pj.size > BIG_SESSION ? ": its session is too long to reopen for a quick check" : ""}.)_` : "";
    return `💻 *${pj.name}* — where it stands (${who}):\n${clipText(summary, 3000)}${note}\n_${bill}_`;
  }
  if (job.question) {
    return `❓ *Job #${job.id} (${pj.name}) needs you* · ${progress.minutes()} min:\n${clipText(summary, 1500)}\n\n*${job.question}*\nReply *#${job.id} your answer* to continue, or */stop ${job.id}*.\n_${bill}_`;
  }
  // GitHub: only for a new project you asked a repo for. Private; Pip runs it after the job (your yes covered it).
  let gh = "";
  if (pj.mode === "new" && pj.github) {
    if (!(await hasGh())) gh = "\n⚠️ I couldn't make the GitHub repo: GitHub's tool isn't set up on the laptop yet (see */projects help*).";
    else {
      await sh("git", ["add", "-A"], pj.cwd);
      await sh("git", ["commit", "-q", "-m", "First version"], pj.cwd);
      const r = await sh("gh", ["repo", "create", path.basename(pj.cwd), "--private", "--source", pj.cwd, "--push"], pj.cwd);
      gh = r.code === 0 ? `\n🐙 Private GitHub repo made and pushed: ${(r.out.match(/https:\/\/github\.com\/\S+/) || [""])[0]}` : `\n⚠️ The GitHub repo didn't work: ${r.out.split("\n").pop().slice(0, 200)}`;
    }
  }
  const check = checkClaims(pj.instruction || "", summary, progress.files);
  job.check = check;
  return `🛠️ *${pj.name}*: job #${job.id} ${!check.ok ? "finished, but something's missing" : reportsProblem(summary) ? "finished, but it hit a problem" : "done"} (${who}) · ${progress.minutes()} min:\n${clipText(summary, 3000)}${check.text ? `\n${check.text}` : ""}${gh}\n📁 ${pj.cwd}\n_${bill}_`;
}
