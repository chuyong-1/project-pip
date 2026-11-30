// Subscription mode: asks Claude through the Claude Code CLI, signed in with your Claude plan. No API key needed.
// HARD RULE: cheapest model only (Haiku), except one message you ask Pip to think harder about (CLAUDE.md rule 3: Sonnet).
import { spawn } from "child_process";
import { killTree } from "./kill.js";
import fs from "fs";
import os from "os";
import path from "path";
import { record } from "./usage.js";

const MODEL = "haiku";
// How hard Haiku thinks before it answers (its thinking is most of an answer's output, so most of the wait).
// PIP_EFFORT=low|medium|high; anything else is medium. Measured with the evals before changing the default.
const EFFORT = ["low", "medium", "high"].includes(process.env.PIP_EFFORT) ? process.env.PIP_EFFORT : "medium";

export function findClaude() {
  const candidates = [
    process.env.CLAUDE_PATH,
    path.join(os.homedir(), ".local", "bin", "claude.exe"),
    process.env.APPDATA && path.join(process.env.APPDATA, "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

// Environment for every Claude Code call: your subscription login (never an API key) and a 5-minute prompt cache.
// History: Claude Code's default 1-hour cache costs double to write and was almost never read back (Pip's messages
// are spread out), so it was switched off on 2026-11-09 ($0.0011 → $0.0005 per message at list prices). The 5-minute
// cache is cheaper to write (1.25×) and the start of every system prompt (core rules, ~3,200 tokens) is the same for
// every skill set, so any message within 5 minutes of the last one reads it back at 0.1×. Measured on 2026-11-15
// (owner: "why not use caching for faster responses?", tools/cache-bench.mjs, 2 runs each way, 8 Haiku messages):
// about 0.25 s faster per message in a burst (2.87 s → 2.59 s on average) and ~45% less input in a burst; 58% of real
// messages come within 5 minutes of the one before, so on average a bit cheaper, never double.
// PIP_PROMPT_CACHE=0 turns it off; =1 uses Claude Code's own default (1 hour).
function cliEnv() {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY; // make sure the CLI uses your subscription login
  const cache = process.env.PIP_PROMPT_CACHE;
  if (cache === "0") env.DISABLE_PROMPT_CACHING = "1";
  else if (cache !== "1") env.CLAUDE_CODE_PROMPT_CACHE_TTL = "5m";
  return env;
}

// How each Claude call went (for /why): pre-started or fresh, time, tokens. Read and cleared with takeCalls().
const calls = [];
const noteCall = (via, t0, usage = {}) =>
  calls.push({ via, ms: Date.now() - t0, in: (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0), out: usage.output_tokens || 0,
    ...(usage.cache_read_input_tokens ? { cacheRead: usage.cache_read_input_tokens } : {}), ...(usage.cache_creation_input_tokens ? { cacheWrite: usage.cache_creation_input_tokens } : {}) });
export const takeCalls = () => calls.splice(0, calls.length);

function runCli(system, prompt, extraArgs, model = MODEL) {
  const t0 = Date.now();
  const exe = findClaude();
  if (!exe) throw new Error("Claude Code CLI not found. Install it with: npm install -g @anthropic-ai/claude-code");

  const env = cliEnv();

  const args = [
    "-p",
    "--output-format", "json",
    ...extraArgs,
    "--system-prompt", system,
    "--tools", "", // no tools: Claude can only answer, never act
    "--model", model,
    "--effort", EFFORT,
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
      killTree(child);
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
      noteCall(model === MODEL ? "fresh start" : `fresh start, ${model}`, t0, result.usage);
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

// ---- pre-started Claude (speed) ----
// Starting Claude Code costs ~1.5 s (process, sign-in, setup) before it even reads the question. So a process is
// started AHEAD of time and waits; the next plan request goes straight into it (~80 ms overhead instead of ~1.5 s).
// Each pre-started process answers exactly ONE message and then exits, so nothing carries over between messages
// (no shared conversation: the context lanes stay sealed). A fresh one is started behind it.
// A process is fixed to one area set: its system prompt is that set's instructions (core + chosen skills) and its
// answer format has only that set's fields. Sending every area's format to every message cost ~1,400 extra input and
// ~370 extra output tokens per message (measured 2026-11-09). At most MAX_WARM wait at once (each is a Claude Code
// process in memory): the core one ("hi pip", questions) always, plus the area set used most recently.
const WARM_MAX_AGE_MS = 10 * 60_000; // refreshed every 10 minutes so a stale sign-in never bites
const MAX_WARM = 3; // core + your two most-used area sets (2026-11-10: with only one, 14 of 17 calls started cold)
const warm = new Map(); // key (system + schema) → process; oldest first
let pinnedKey = null;
// model: Haiku (MODEL) unless said; Sonnet for the area sets that act (Sonnet for actions, 2026-11-30, src/brain.js),
// so those messages don't pay a cold start. The same key with another model is another waiting process.
const warmKey = (system, schema, model = MODEL) => JSON.stringify(model === MODEL ? [system, schema] : [system, schema, model]);

function spawnWarm(system, schema, model = MODEL) {
  const exe = findClaude();
  if (!exe) return null;
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
    "--system-prompt", system, "--tools", "", "--model", model, "--effort", EFFORT, "--no-session-persistence",
    "--setting-sources", "", "--strict-mcp-config", "--json-schema", JSON.stringify(schema)];
  const child = spawn(exe, args, { env: cliEnv(), cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const w = { child, born: Date.now(), dead: false, onResult: null, buf: "", system, schema, model };
  child.stdout.on("data", (d) => {
    w.buf += d;
    const lines = w.buf.split("\n");
    w.buf = lines.pop();
    for (const line of lines) {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (ev.type === "result" && w.onResult) w.onResult(ev);
    }
  });
  child.stderr.on("data", () => {});
  child.stdin.on("error", () => {});
  child.on("error", () => (w.dead = true));
  child.on("close", () => {
    w.dead = true;
    w.onResult?.({ is_error: true, result: "Claude Code closed before answering" });
    for (const [k, v] of warm) if (v === w) warm.delete(k);
  });
  return w;
}

// Start (or refresh) a waiting Claude for these instructions + answer format. Cheap to call often.
// pin: this one always stays (the core set); otherwise the oldest unpinned one makes room.
export function prewarm(system, schema, { pin = false, model = MODEL } = {}) {
  const key = warmKey(system, schema, model);
  if (pin) pinnedKey = key;
  const w = warm.get(key);
  if (w && !w.dead && Date.now() - w.born < WARM_MAX_AGE_MS) {
    warm.delete(key);
    warm.set(key, w); // most recently wanted goes last
    return;
  }
  if (w) {
    warm.delete(key);
    w.child.stdin.end();
  }
  const fresh = spawnWarm(system, schema, model);
  if (!fresh) return;
  warm.set(key, fresh);
  while (warm.size > MAX_WARM) {
    const old = [...warm.keys()].find((k) => k !== pinnedKey && k !== key);
    if (!old) break;
    warm.get(old).child.stdin.end();
    warm.delete(old);
  }
}

// Which area sets to keep waiting (core first, pinned), chosen by brain.js from what you use most. Others are let go,
// and a refresh timer restarts any that would go stale, so one is ready even after a quiet 10 minutes.
let wanted = new Map(); // key → { system, schema }
let refreshTimer = null;
export function keepWarm(list) {
  wanted = new Map(list.map((x) => [warmKey(x.system, x.schema, x.model), x]));
  if (list[0]) pinnedKey = warmKey(list[0].system, list[0].schema, list[0].model);
  for (const [k, w] of warm) {
    if (wanted.has(k)) continue;
    warm.delete(k);
    w.child.stdin.end();
  }
  for (const x of wanted.values()) prewarm(x.system, x.schema, { model: x.model });
  if (!refreshTimer) {
    refreshTimer = setInterval(() => {
      for (const [k, x] of wanted) {
        const w = warm.get(k);
        if (w && !w.dead && Date.now() - w.born < WARM_MAX_AGE_MS - 90_000) continue;
        if (w) {
          warm.delete(k);
          w.child.stdin.end();
        }
        prewarm(x.system, x.schema, { model: x.model });
      }
    }, 60_000);
    refreshTimer.unref();
  }
}
const isWanted = (key) => !wanted.size || wanted.has(key); // before keepWarm is first called: old behaviour

// How many are waiting (for /doctor and tests).
export const warmCount = () => [...warm.values()].filter((w) => !w.dead).length;

// Use the waiting Claude if there is one; null means "no warm process, go the normal way".
function askWarm(system, prompt, schema, model = MODEL) {
  const key = warmKey(system, schema, model);
  const w = warm.get(key);
  if (!w || w.dead || Date.now() - w.born > WARM_MAX_AGE_MS) return null;
  warm.delete(key); // one message per process
  if (isWanted(key)) setTimeout(() => prewarm(system, schema, { model }), 500); // the next one starts warming behind it
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      killTree(w.child);
      reject(new Error(`Claude didn't answer within ${TIMEOUT_MS / 1000} s`));
    }, TIMEOUT_MS);
    w.onResult = (result) => {
      w.onResult = null;
      clearTimeout(timer);
      w.child.stdin.end(); // done: this process exits
      if (!result.is_error) record({ cost: result.total_cost_usd, usage: result.usage });
      if (!result.is_error) noteCall(model === MODEL ? "pre-started" : `pre-started, ${model}`, t0, result.usage);
      if (result.is_error) return reject(new Error(`Claude Code error: ${result.result || result.subtype}`.slice(0, 500)));
      if (!result.structured_output) return reject(new Error(`Claude Code error: no structured answer (${result.subtype || "unknown"})`));
      resolve(result.structured_output);
    };
    w.child.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: prompt } }) + "\n");
  });
}

// Structured plan (JSON matching `schema`). Uses the pre-started Claude when one is waiting for this schema.
// warm: true for plan requests (they use and refill the waiting Claudes); one-off checks and summaries go the normal way.
// model: "sonnet" for a message you asked Pip to think harder about (the waiting Claudes are Haiku, so it starts fresh).
export async function askViaCli(system, prompt, schema, { warm: useWarm = false, model = MODEL } = {}) {
  // Another model (Sonnet) goes the normal way unless a waiting one was asked for (Sonnet for actions keeps one warm).
  if (model !== MODEL && !useWarm) {
    return withRetry(async () => {
      const result = await runCli(system, prompt, ["--json-schema", JSON.stringify(schema)], model);
      if (!result.structured_output) throw new Error(`Claude Code error: no structured answer (${result.subtype || "unknown"})`);
      return result.structured_output;
    });
  }
  const viaWarm = useWarm ? askWarm(system, prompt, schema, model) : null;
  // No Claude was waiting for this area set: start one now so the next message in this area is fast.
  if (useWarm && !viaWarm && isWanted(warmKey(system, schema, model))) prewarm(system, schema, { model });
  if (viaWarm) {
    try {
      return await viaWarm;
    } catch (e) {
      if (NO_RETRY.test(String(e?.message))) throw e;
      console.log(`Pre-started Claude failed (${String(e?.message).slice(0, 100)}); asking normally…`);
    }
  }
  return withRetry(async () => {
    const result = await runCli(system, prompt, ["--json-schema", JSON.stringify(schema)], model);
    if (!result.structured_output) throw new Error(`Claude Code error: no structured answer (${result.subtype || "unknown"})`);
    return result.structured_output;
  });
}

// Plain text answer (normal Claude Haiku chat).
// model: "sonnet" only where your own words asked Pip to think harder (the council's chair, src/bots.js).
export async function askPlainViaCli(system, prompt, { model = MODEL } = {}) {
  return withRetry(async () => String((await runCli(system, prompt, [], model)).result || "").trim());
}
