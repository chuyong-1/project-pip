// Claude Code as a laptop-job engine. Its flags and settings come from src/seals.js (claudeArgs); nothing here
// starts it with flags of its own.
// ---- Claude Code jobs on the laptop ----
// One run of Claude Code (`claude -p`). Planning runs READ-ONLY (it can look at files but not change anything);
// building runs in Claude Code's "auto" permission mode, where its own safety checks still apply.
// Every run has a spending cap and a time limit, and can be cancelled through `job.cancel()`.
import { spawn } from "child_process";
import path from "path";
import { killTree } from "../kill.js";
import { findClaude } from "../claude-cli.js";
import { record } from "../usage.js";
import { describeCommand, firstSentence } from "../job-progress.js";
import { HOME, JOB_SETTINGS, claudeArgs } from "../seals.js";

// Claude Code's steps → live progress: files it writes, commands it runs, its to-do list.
function claudeStep(block, onEvent) {
  if (block.type === "text" && block.text?.trim()) return onEvent({ step: firstSentence(block.text) });
  if (block.type !== "tool_use") return;
  const i = block.input || {};
  if (/^(?:Write|Edit|MultiEdit|NotebookEdit)$/.test(block.name) && (i.file_path || i.notebook_path)) {
    const f = i.file_path || i.notebook_path;
    return onEvent({ file: f, step: `writing ${path.basename(String(f))}` });
  }
  if (/^(?:Bash|PowerShell)$/.test(block.name)) return onEvent({ step: describeCommand(i.command) });
  if (block.name === "TodoWrite" && Array.isArray(i.todos)) {
    const open = i.todos.find((t) => t.status !== "completed");
    return onEvent({ todo: { done: i.todos.filter((t) => t.status === "completed").length, total: i.todos.length }, step: open ? firstSentence(open.content) : undefined });
  }
  if (/^(?:Read|Glob|Grep|LS)$/.test(block.name)) return onEvent({ step: "looking at the files" });
}

// cwd: the folder to work in (a project's own folder for project jobs). resume: continue from a copy of that Claude
// Code session (--fork-session: the original is never changed). persist: keep the copy as a session you can open in
// the app (continuing work) or not (a quick status check).
export function claudeRun({ prompt, model, readOnly, budgetUsd, timeoutMs, job, onEvent, cwd = HOME, resume = null, persist = false, settings = JOB_SETTINGS }) {
  const exe = findClaude();
  if (!exe) throw new Error("Claude Code isn't installed");
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  const args = claudeArgs({ model, readOnly, budgetUsd, resume, persist, settings }); // src/seals.js
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { env, cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    if (job) job.children.add(child);
    let buf = "";
    let err = "";
    let result = null;
    const timer = setTimeout(() => {
      killTree(child);
      reject(new Error(`time limit reached (${Math.round(timeoutMs / 60000)} min)`));
    }, timeoutMs);
    child.stdout.on("data", (d) => {
      buf += d;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        let ev;
        try {
          ev = JSON.parse(line);
        } catch {
          continue;
        }
        if (ev.type === "result") result = ev;
        else if (ev.type === "assistant" && onEvent) for (const b of ev.message?.content || []) claudeStep(b, onEvent);
      }
    });
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", () => {
      clearTimeout(timer);
      job?.children.delete(child);
      if (job?.cancelled) return reject(new Error("stopped by you"));
      if (!result) {
        try {
          result = JSON.parse(buf);
        } catch {
          return reject(new Error(`Claude Code didn't finish: ${String(buf || err).slice(0, 300)}`));
        }
      }
      record({ cost: result.total_cost_usd, usage: result.usage, kind: `laptop-${model}` });
      resolve({
        text: String(result.result || "").trim(),
        cost: Number(result.total_cost_usd) || 0,
        denied: result.permission_denials?.length || 0,
        error: result.is_error ? result.subtype || "error" : null,
        session: result.session_id || null,
      });
    });
    child.stdin.end(prompt);
  });
}
