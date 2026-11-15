// Does Claude's prompt cache make Pip faster? Sends the same everyday messages through Pip's real answer path, in a
// throwaway data folder (nothing of yours is read or changed, nothing is sent on WhatsApp), and prints the time and
// tokens of every Claude call. Uses a little of your Claude plan (Haiku, ~6 messages per run).
//   node tools/cache-bench.mjs off     the cache off (Pip's setting from 2026-11-09 to 2026-11-15)
//   node tools/cache-bench.mjs 5m      the cache on, 5-minute lifetime (Pip's default since 2026-11-15)
// Prints one JSON line at the end, for comparing runs.
import fs from "fs";
import os from "os";
import path from "path";

const mode = process.argv[2] || "off";
process.env.PIP_PROMPT_CACHE = mode === "5m" ? "5m" : "0";
process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), `assistant-cache-${mode}-`));
delete process.env.ANTHROPIC_API_KEY;

// Everyday questions that go to Claude Haiku (none that code answers by itself, none that wake think-harder).
const MESSAGES = [
  "explain LL(1) parsing in two lines",
  "how many days until christmas",
  "tell me a fun fact about cats",
  "give me 3 quick dinner ideas",
  "how do I say thank you in japanese",
  "what's a good name for a study group",
  "what is the capital of australia",
  "give me a one line motivation quote",
];

const core = await import("../src/core.js");
const TRACES = path.join(process.env.ASSISTANT_DATA_DIR, "traces.jsonl");
// Pip's own trace of each answer holds its Claude calls (time, tokens, cache use).
const lastCalls = () => {
  try {
    return JSON.parse(fs.readFileSync(TRACES, "utf8").trim().split("\n").pop()).calls || [];
  } catch {
    return [];
  }
};
await new Promise((r) => setTimeout(r, 4000)); // let the pre-started Claudes come up, as in the running Pip

const rows = [];
for (const text of MESSAGES) {
  const before = fs.existsSync(TRACES) ? fs.statSync(TRACES).size : 0;
  const t0 = Date.now();
  await core.ask(text);
  const ms = Date.now() - t0;
  const calls = fs.existsSync(TRACES) && fs.statSync(TRACES).size > before ? lastCalls() : [];
  const sum = (k) => calls.reduce((n, c) => n + (c[k] || 0), 0);
  rows.push({ text, ms, calls: calls.length, via: calls.map((c) => c.via).join("+"), in: sum("in"), cacheRead: sum("cacheRead"), cacheWrite: sum("cacheWrite"), out: sum("out"), claudeMs: sum("ms") });
  console.log(`${String(ms).padStart(6)} ms  claude ${String(sum("ms")).padStart(5)} ms  in ${sum("in")} (read ${sum("cacheRead")}, written ${sum("cacheWrite")})  ${calls.map((c) => c.via).join("+")}  · ${text}`);
}
const ms = rows.map((r) => r.claudeMs).filter(Boolean).sort((a, b) => a - b);
const tot = (k) => rows.reduce((n, r) => n + r[k], 0);
console.log(JSON.stringify({ mode, claudeMsMedian: ms[ms.length >> 1], claudeMsMean: Math.round(ms.reduce((a, b) => a + b, 0) / (ms.length || 1)), in: tot("in"), cacheRead: tot("cacheRead"), cacheWrite: tot("cacheWrite"), out: tot("out"), rows: rows.length }));
setTimeout(() => process.exit(0), 3000);
