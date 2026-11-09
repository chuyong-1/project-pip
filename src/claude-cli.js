// Subscription mode: asks Claude through the Claude Code CLI, signed in with your Claude plan. No API key needed.
// HARD RULE: cheapest model only (Haiku).
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { record } from "./usage.js";

const MODEL = "haiku";

export function findClaude() {
  const candidates = [
    process.env.CLAUDE_PATH,
    path.join(os.homedir(), ".local", "bin", "claude.exe"),
    process.env.APPDATA && path.join(process.env.APPDATA, "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function runCli(system, prompt, extraArgs) {
  const exe = findClaude();
  if (!exe) throw new Error("Claude Code CLI not found. Install it with: npm install -g @anthropic-ai/claude-code");

  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // make sure the CLI uses your subscription login

  const args = [
    "-p",
    "--output-format", "json",
    ...extraArgs,
    "--system-prompt", system,
    "--tools", "", // no tools: Claude can only answer, never act
    "--model", MODEL,
    "--effort", "medium",
    "--no-session-persistence",
    "--setting-sources", "",
    "--strict-mcp-config",
  ];

  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { env, cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let out = "";
    let err = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      let result;
      try {
        result = JSON.parse(out);
      } catch {
        if (timedOut) return reject(new Error(`Claude didn't answer within ${TIMEOUT_MS / 1000} s`));
        return reject(new Error(`Claude Code exited with code ${code}: ${(err || out).slice(0, 500)}`));
      }
      record({ cost: result.total_cost_usd, usage: result.usage }); // for the plan-usage estimate
      if (result.is_error) return reject(new Error(`Claude Code error: ${result.result || result.subtype || err}`.slice(0, 500)));
      resolve(result);
    });
    child.stdin.end(prompt);
  });
}

// One automatic retry for hiccups (timeouts, crashes, a garbled or missing answer). Never for sign-in or usage-limit
// problems: retrying those can't help and would only burn your plan.
const TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_MS) || 90_000;
const NO_RETRY = /not logged in|log ?in|auth|limit|rate|quota|credit|billing/i;
export async function withRetry(fn, { tries = 2, waitMs = 1500, label = "Claude" } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= tries || NO_RETRY.test(String(e?.message))) throw e;
      console.log(`${label} call failed (${String(e?.message).slice(0, 120)}); retrying once…`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

// Structured plan (JSON matching `schema`).
export async function askViaCli(system, prompt, schema) {
  return withRetry(async () => {
    const result = await runCli(system, prompt, ["--json-schema", JSON.stringify(schema)]);
    if (!result.structured_output) throw new Error(`Claude Code error: no structured answer (${result.subtype || "unknown"})`);
    return result.structured_output;
  });
}

// Plain text answer (normal Claude Haiku chat).
export async function askPlainViaCli(system, prompt) {
  return withRetry(async () => String((await runCli(system, prompt, [])).result || "").trim());
}
