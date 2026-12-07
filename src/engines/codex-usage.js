// How full your ChatGPT plan's Codex windows are (5-hour and weekly), read from Codex's own session files: each Codex
// run writes its plan's rate limits there. Mirrors codexPlanUsage in github.com/chuyong-1/nightcrew src/usage.js.
// Used to go easy on Codex (src/agents.js): at 60% of the 5-hour window jobs think at medium effort at most; at 85%
// jobs that can wait (the job line, self-fixes) wait for the reset; at 80% of the week a job's first message says so.
import fs from "fs";
import os from "os";
import path from "path";
import * as zlib from "zlib";

export const SLOW_AT = 60;
export const WEEK_WARN_AT = 80;

// The newest session file, by modification time.
function newestSession(dir) {
  let newest = null;
  const dirs = [dir];
  while (dirs.length) {
    const current = dirs.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) dirs.push(file);
      if (!entry.isFile() || !/\.jsonl(?:\.zst)?$/.test(entry.name)) continue;
      const mtime = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
      if (mtime != null && (!newest || mtime > newest.mtime || (mtime === newest.mtime && file > newest.file))) newest = { file, mtime };
    }
  }
  return newest?.file ?? null;
}

// A window whose reset has passed counts as empty again.
function windowUsage(w, minutes, now) {
  if (!w || (w.window_minutes != null && w.window_minutes !== minutes)) return {};
  const resetAt = w.resets_at == null ? null : w.resets_at * 1000;
  return { resetAt, pct: resetAt != null && resetAt <= now ? 0 : w.used_percent };
}

// → { fiveHourPct, weekPct, fiveHourResetAt, weekResetAt, seenAt } or null when there's nothing to read.
export function codexPlanUsage({ sessionsDir = path.join(os.homedir(), ".codex", "sessions"), now = Date.now() } = {}) {
  const file = newestSession(sessionsDir);
  if (!file) return null;
  let content;
  try {
    const data = fs.readFileSync(file);
    content = (file.endsWith(".zst") ? zlib.zstdDecompressSync(data) : data).toString("utf8");
  } catch {
    return null;
  }
  for (let end = content.length; end > 0; ) {
    const start = content.lastIndexOf("\n", end - 1) + 1;
    const line = content.slice(start, end);
    end = start - 1;
    if (!line.includes('"rate_limits"')) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const limits = event?.payload?.rate_limits;
    if (!limits || (limits.limit_id && limits.limit_id !== "codex") || (!limits.primary && !limits.secondary)) continue;
    const primary = windowUsage(limits.primary, 300, now);
    const secondary = windowUsage(limits.secondary, 10080, now);
    return { fiveHourPct: primary.pct ?? null, weekPct: secondary.pct ?? null, fiveHourResetAt: primary.resetAt ?? null, weekResetAt: secondary.resetAt ?? null, seenAt: Date.parse(event.timestamp) || null };
  }
  return null;
}

// Read at most once a minute (it walks Codex's session folders). Tests swap it with __setCodexPlan.
let cached = null;
let fake = undefined;
export const __setCodexPlan = (plan) => {
  fake = plan;
  cached = null;
};
export function codexPlan(now = Date.now()) {
  if (fake !== undefined) return typeof fake === "function" ? fake(now) : fake;
  if (cached && now - cached.at < 60_000) return cached.plan;
  let plan = null;
  try {
    plan = codexPlanUsage({ now });
  } catch {}
  cached = { at: now, plan };
  return plan;
}

const when = (ms) => {
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toTimeString().slice(0, 5) : `${d.toDateString().slice(0, 3)} ${d.toTimeString().slice(0, 5)}`;
};

// The /usage lines for Codex.
export function codexPlanText(plan = codexPlan()) {
  if (!plan) return "*Codex (ChatGPT plan):* no usage seen yet (it shows after the first Codex job).";
  const part = (pct, reset) => (pct == null ? "?" : `${Math.round(pct)}%${reset ? ` (resets ${when(reset)})` : ""}`);
  return `*Codex (ChatGPT plan, from Codex itself):* 5-hour ${part(plan.fiveHourPct, plan.fiveHourResetAt)} · week ${part(plan.weekPct, plan.weekResetAt)}`;
}
