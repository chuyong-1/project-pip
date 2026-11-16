// Codex as a laptop-job engine (OpenAI's Codex CLI, signed in with the owner's ChatGPT account).
// Found inside the Codex desktop app (or set CODEX_PATH).
// Its seal, flags and the answers to its app questions come from src/seals.js.
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { record } from "../usage.js";
import { describeCommand, firstSentence } from "../job-progress.js";
import { HOME, codexExecArgs, codexAppArgs, CODEX_APP_APPROVAL, answerServerRequest } from "../seals.js";
import { CODEX_MODELS } from "./models.js";
import { tripwire, callFromItem, tripText } from "../tripwire.js";

// The tripwire (src/tripwire.js, CLAUDE.md 2b): every browser step of a Chrome or screen job, checked by code as it
// starts (its code) and as it ends (its result). The first step that trips it stops the whole job.
const tripped = (job, item, phase) => {
  if (!job || job.tripped) return null;
  const why = tripwire(job, callFromItem(item), phase);
  if (why) {
    job.tripped = why;
    console.log(`Job #${job.id ?? "?"}: tripwire: a browser step ${why}. Stopping the job.`);
  }
  return why;
};

export function findCodex() {
  if (process.env.CODEX_PATH && fs.existsSync(process.env.CODEX_PATH)) return process.env.CODEX_PATH;
  const base = path.join(process.env.LOCALAPPDATA || path.join(HOME, "AppData", "Local"), "OpenAI", "Codex", "bin");
  try {
    for (const d of fs.readdirSync(base)) {
      const exe = path.join(base, d, "codex.exe");
      if (fs.existsSync(exe)) return exe;
    }
  } catch {}
  return null;
}

// ---- Codex runs (sealed by codexSealArgs / codexExecArgs in src/seals.js) ----
// cwd / resume / persist: as for claudeRun ("codex exec fork": continues from a copy of that Codex session). The
// folder it may change is cwd (its workspace); the seal stays the same.
export function codexRun({ prompt, model, readOnly, timeoutMs, job, onEvent, cwd = HOME, resume = null, persist = false }) {
  // A screen job goes through the app-server, so Pip can answer computer use's "Allow Codex to use <app>?".
  if (job?.screen && !resume) return codexAppRun({ prompt, model, readOnly, timeoutMs, job, onEvent, cwd });
  const exe = findCodex();
  if (!exe) throw new Error("Codex isn't installed");
  const args = codexExecArgs({ cwd, resume, persist, modelId: CODEX_MODELS[model], readOnly, chrome: job?.chrome, screen: job?.screen }); // src/seals.js
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    if (job) job.children.add(child);
    let buf = "";
    let err = "";
    let text = "";
    let failure = null;
    let tokens = 0;
    const timer = setTimeout(() => {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on("error", () => {});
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
        const it = ev.item || {};
        if ((ev.type === "item.started" || ev.type === "item.completed") && tripped(job, it, ev.type === "item.started" ? "start" : "end")) {
          spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on("error", () => {});
        }
        if (ev.type === "item.completed" && it.type === "agent_message") {
          text = String(it.text || "");
          onEvent?.({ step: firstSentence(text) });
        }
        // Live progress (src/job-progress.js): what it's doing, files it changed, its own checklist.
        if (ev.type === "item.started" && it.type === "command_execution") onEvent?.({ step: describeCommand(it.command) });
        if (ev.type === "item.completed" && it.type === "file_change") for (const ch of it.changes || []) onEvent?.({ file: ch.path, step: `writing ${path.basename(String(ch.path || ""))}` });
        if (it.type === "todo_list" && Array.isArray(it.items)) {
          const open = it.items.find((x) => !x.completed);
          onEvent?.({ todo: { done: it.items.filter((x) => x.completed).length, total: it.items.length }, step: open ? firstSentence(open.text) : undefined });
        }
        if (ev.type === "turn.completed") tokens += (ev.usage?.input_tokens || 0) + (ev.usage?.output_tokens || 0);
        if (ev.type === "turn.failed" || ev.type === "error") failure = String(ev.error?.message || ev.message || "error").slice(0, 200);
      }
    });
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      job?.children.delete(child);
      if (job?.cancelled) return reject(new Error("stopped by you"));
      if (job?.tripped) return reject(new Error(tripText(job.tripped)));
      // Codex runs on your ChatGPT plan, not your Claude plan: logged for /usage, counted as $0 of the Claude estimate.
      record({ cost: 0, usage: { input_tokens: tokens }, kind: `codex-${model}` });
      if (!text && (failure || code)) {
        const why = failure || err.trim().split("\n").pop() || `exit code ${code}`;
        return reject(new Error(/log ?in|auth|unauthori[sz]ed/i.test(why) ? "Codex isn't signed in (open the Codex app and sign in)" : `Codex stopped: ${why}`.slice(0, 300)));
      }
      resolve({ text: text.trim(), cost: 0, denied: 0, error: failure });
    });
    child.stdin.end(prompt);
  });
}

// ---- Screen jobs: Codex's app-server, with Pip answering "Allow Codex to use <app>?" ----
function codexAppRun({ prompt, model, readOnly, timeoutMs, job, onEvent, cwd = HOME }) {
  const exe = findCodex();
  if (!exe) throw new Error("Codex isn't installed");
  const allowed = Array.isArray(job?.screen) ? job.screen : [];
  const args = codexAppArgs(readOnly, { chrome: job?.chrome, cwd }); // src/seals.js
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    if (job) job.children.add(child);
    let buf = "";
    let err = "";
    let text = "";
    let failure = null;
    let tokens = 0;
    let seq = 0;
    let settled = false;
    const waiting = new Map();
    const send = (o) => {
      try {
        child.stdin.write(`${JSON.stringify(o)}\n`);
      } catch {}
    };
    const call = (method, params) => new Promise((ok, bad) => {
      const id = ++seq;
      waiting.set(id, { ok, bad });
      send({ id, method, params });
    });
    const kill = () => spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on("error", () => {});
    const finish = (fn) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      job?.children.delete(child);
      record({ cost: 0, usage: { input_tokens: tokens }, kind: `codex-${model}` });
      kill();
      fn();
    };
    const timer = setTimeout(() => finish(() => reject(new Error(`time limit reached (${Math.round(timeoutMs / 60000)} min)`))), timeoutMs);
    const apps = (job && (job.screenApps ||= [])) || [];
    const note = (display, d) => {
      apps.push({ app: display, ok: d.ok });
      console.log(`Job #${job?.id ?? "?"}: Codex asked to use ${display}: ${d.ok ? "allowed" : "refused"} (${d.why}).`);
      onEvent?.({ step: d.ok ? `using ${display}` : `not allowed to use ${display}` });
    };
    child.stdout.on("data", (d) => {
      buf += d;
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        let m;
        try {
          m = JSON.parse(line);
        } catch {
          continue;
        }
        if (m.id != null && !m.method) {
          const w = waiting.get(m.id);
          waiting.delete(m.id);
          if (w) m.error ? w.bad(new Error(String(m.error.message || "app-server error"))) : w.ok(m.result);
          continue;
        }
        if (m.method && m.id != null) {
          send({ id: m.id, ...answerServerRequest(m, allowed, note) });
          continue;
        }
        const p = m.params || {};
        const it = p.item || {};
        if ((m.method === "item/started" || m.method === "item/completed") && tripped(job, it, m.method === "item/started" ? "start" : "end")) {
          finish(() => reject(new Error(tripText(job.tripped))));
          continue;
        }
        if (m.method === "item/completed" && it.type === "agentMessage") {
          text = String(it.text || "");
          onEvent?.({ step: firstSentence(text) });
        }
        if (m.method === "item/started" && it.type === "commandExecution") onEvent?.({ step: describeCommand(it.command) });
        if (m.method === "item/completed" && it.type === "fileChange") for (const ch of it.changes || []) onEvent?.({ file: ch.path, step: `writing ${path.basename(String(ch.path || ""))}` });
        if (m.method === "thread/tokenUsage/updated") tokens = p.tokenUsage?.total?.totalTokens || tokens;
        if (m.method === "error" && !p.willRetry) failure = String(p.error?.message || p.message || "error").slice(0, 200);
        if (m.method === "turn/completed") {
          const t = p.turn || {};
          if (t.status === "failed") failure = String(t.error?.message || failure || "the turn failed").slice(0, 200);
          const final = (t.items || []).filter((i) => i.type === "agentMessage").map((i) => i.text).filter(Boolean).pop();
          if (final) text = String(final);
          finish(() => {
            if (job?.cancelled) return reject(new Error("stopped by you"));
            if (!text && failure) return reject(new Error(/log ?in|auth|unauthori[sz]ed/i.test(failure) ? "Codex isn't signed in (open the Codex app and sign in)" : `Codex stopped: ${failure}`.slice(0, 300)));
            resolve({ text: text.trim(), cost: 0, denied: 0, error: failure });
          });
        }
      }
    });
    child.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    child.on("error", (e) => finish(() => reject(e)));
    child.on("close", (code) => finish(() => {
      if (job?.cancelled) return reject(new Error("stopped by you"));
      reject(new Error(`Codex stopped: ${err.trim().split("\n").filter(Boolean).pop() || `exit code ${code}`}`.slice(0, 300)));
    }));
    (async () => {
      await call("initialize", { clientInfo: { name: "pip", version: "1" }, capabilities: { experimentalApi: true } });
      send({ method: "initialized" });
      const t = await call("thread/start", {
        cwd, model: CODEX_MODELS[model], ephemeral: true,
        // Only MCP questions (the app question) reach Pip; everything else is refused as with "never".
        approvalPolicy: CODEX_APP_APPROVAL,
      });
      const threadId = t?.thread?.id;
      if (!threadId) throw new Error("app-server gave no thread");
      await call("turn/start", { threadId, input: [{ type: "text", text: prompt }] });
    })().catch((e) => finish(() => reject(new Error(`Codex stopped: ${e.message}`.slice(0, 300)))));
  });
}
