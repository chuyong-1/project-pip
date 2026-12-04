// Estimates how much of your Claude plan Pip is using, from Pip's own Claude calls.
// IMPORTANT: this is an ESTIMATE. Anthropic doesn't publish plan limits in dollars or tokens, and your own Claude chats
// share the same plan but aren't counted here. Tune the budgets in .env to match what you see in Claude's usage page.
import fs from "fs";
import path from "path";
import { DATA_DIR, loadState, saveState } from "./store.js";
import { setting } from "./settings.js";

const FILE = path.join(DATA_DIR, "usage.jsonl");
// What Pip may spend (at API list prices) per 5-hour session and per week before it counts as "100%". Rough guesses.
const BUDGET_5H = setting("PLAN_5H_BUDGET_USD");
const BUDGET_WEEK = setting("PLAN_WEEK_BUDGET_USD");
const ALERT_AT = 0.5;
const H5 = 5 * 3600 * 1000;
const WEEK = 7 * 24 * 3600 * 1000;

// Claude Haiku 5.5 list prices (USD per million tokens) for API-key mode, where the CLI's cost figure isn't available.
const PRICE = { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 };

let entries = null;
function load() {
  if (entries) return entries;
  entries = [];
  try {
    for (const line of fs.readFileSync(FILE, "utf8").split("\n")) {
      if (line) try { entries.push(JSON.parse(line)); } catch {}
    }
  } catch {}
  return entries;
}

export function costFromUsage(u = {}) {
  return ((u.input_tokens || 0) * PRICE.input + (u.output_tokens || 0) * PRICE.output +
    (u.cache_creation_input_tokens || 0) * PRICE.cacheWrite + (u.cache_read_input_tokens || 0) * PRICE.cacheRead) / 1e6;
}

export function record({ cost, usage, kind = "call" }) {
  const e = { ts: Date.now(), cost: Number(cost) || costFromUsage(usage), in: usage?.input_tokens || 0, out: usage?.output_tokens || 0, kind };
  load().push(e);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(FILE, JSON.stringify(e) + "\n");
  } catch {}
  if (entries.length > 5000) entries.splice(0, entries.length - 5000);
}

// The screen asks for this 5× a second; it's recalculated at most every 2 s (or right after a new call is recorded).
let summaryCache = null;
export function summary(now = Date.now()) {
  if (summaryCache && now - summaryCache.at < 2000 && summaryCache.count === load().length) return summaryCache.value;
  const all = load();
  let s5 = { cost: 0, calls: 0 };
  let sw = { cost: 0, calls: 0 };
  for (const e of all) {
    const age = now - e.ts;
    if (age < WEEK) (sw.cost += e.cost), sw.calls++;
    if (age < H5) (s5.cost += e.cost), s5.calls++;
  }
  const value = {
    session: { ...s5, pct: s5.cost / BUDGET_5H, budget: BUDGET_5H },
    week: { ...sw, pct: sw.cost / BUDGET_WEEK, budget: BUDGET_WEEK },
  };
  summaryCache = { at: now, count: all.length, value };
  return value;
}

const pct = (x) => `${Math.round(x * 100)}%`;

const FEATURE = (kind) =>
  kind === "gmail" ? "Gmail checks" : String(kind).startsWith("laptop-") ? `Laptop jobs (${kind.slice(7)})` : "Chat & tasks";

// Where the usage goes (this week), and what Gmail checks will cost per day at the current rate.
export function breakdown(now = Date.now()) {
  const week = load().filter((e) => now - e.ts < WEEK);
  const by = {};
  for (const e of week) {
    const k = FEATURE(e.kind);
    by[k] = by[k] || { calls: 0, cost: 0 };
    by[k].calls++;
    by[k].cost += e.cost;
  }
  const gmail = week.filter((e) => e.kind === "gmail");
  const avgGmail = gmail.length ? gmail.reduce((a, e) => a + e.cost, 0) / gmail.length : 0.006;
  return { by, avgGmail, gmailCalls: gmail.length };
}

export function describe() {
  const s = summary();
  const b = breakdown();
  const lines = Object.entries(b.by)
    .sort((x, y) => y[1].cost - x[1].cost)
    .map(([k, v]) => `• ${k}: ${v.calls} calls, ~${pct(v.cost / BUDGET_WEEK)} of the week`);
  const perQuestion = (b.avgGmail / BUDGET_WEEK) * 100;
  return `📊 *Claude plan usage by Pip (estimate)*
5-hour session: ~${pct(s.session.pct)} (${s.session.calls} calls)
This week: ~${pct(s.week.pct)} (${s.week.calls} calls)
${lines.length ? `*This week by feature*\n${lines.join("\n")}` : "No calls this week yet."}
*Gmail:* only checked when you ask; each question ≈ ${perQuestion < 0.1 ? "<0.1" : perQuestion.toFixed(1)}% of a week's budget (${b.gmailCalls ? "measured" : "estimated"} ~$${b.avgGmail.toFixed(4)}).
_Estimate from Pip's own Claude calls only; your other Claude chats aren't counted. Tune PLAN_5H_BUDGET_USD / PLAN_WEEK_BUDGET_USD in .env._`;
}

// Returns an alert message the first time usage crosses 50% in a window, otherwise null.
export function checkAlert(now = Date.now()) {
  const s = summary(now);
  const state = loadState();
  const alerts = state.usageAlerts || {};
  const out = [];
  if (s.session.pct >= ALERT_AT && (!alerts.session || now - alerts.session > H5)) {
    alerts.session = now;
    out.push(`5-hour session ~${pct(s.session.pct)}`);
  }
  if (s.week.pct >= ALERT_AT && (!alerts.week || now - alerts.week > WEEK)) {
    alerts.week = now;
    out.push(`this week ~${pct(s.week.pct)}`);
  }
  if (!out.length) return null;
  state.usageAlerts = alerts;
  saveState(state);
  return `⚠️ *Heads up: Pip has used over half of its Claude plan budget* (${out.join(", ")}). This is an estimate. I'll keep working, but you may want to go easy for a bit. Type */usage* for details.`;
}
