// The learning router: which Codex model and effort a job gets when the owner names none, learned from how earlier
// job steps went (owner's words, 2026-12-07: "i meant for pip to learn to use the tools effectively as well … think
// about the usage as well").
//
// kindOf, mulberry32, gamma, key, learn and the Thompson-sampling scoring mirror github.com/chuyong-1/nightcrew
// src/router.js (copied, not a dependency). Pip and nightcrew write the same ledger and stats
// (NIGHTCREW_HOME, default ~/.nightcrew: ledger.jsonl and stats.json), so each learns from the other's runs.
// Tests and the Matrix (a temporary data folder) keep theirs inside that folder, never the real one.
import fs from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import { setting } from "./settings.js";

// ---- Mirrors nightcrew src/router.js ----

const keywords = {
  test: /\b(tests?|testing|specs?|fixtures?|assertions?|coverage|pytest)\b/i,
  ui: /\b(ui|ux|frontend|front.end|canvas|buttons?|components?|layouts?|styles?|css|scss|jsx|tsx|html|screens?|widgets?|views?|react)\b/i,
  api: /\b(api|endpoints?|routes?|rest|graphql|http|handlers?|middleware|server)\b/i,
  data: /\b(data|database|sql|sqlite|postgres|schema|migrations?|queries|tables?|datasets?)\b/i,
  cli: /\b(cli|command.line|commands?|terminal|argv|flags?|bin)\b/i,
  config: /\b(config(?:uration)?|settings|package\.json|tsconfig|ya?ml|toml|dockerfile|ci)\b/i,
  docs: /\b(docs?|documentation|readme|markdown|md|guides?)\b/i,
  algo: /\b(algo(?:rithm)?s?|sort(?:ing)?|search|graphs?|trees?|optimization|dynamic programming)\b/i,
};

// Prefer the task's stated purpose, then its owned paths, then supporting detail.
export function kindOf(task) {
  const size = ["S", "M", "L"].includes(task.size) ? task.size : "M";
  for (const field of [task.title, (task.files ?? []).join(" "), task.detail]) {
    const match = Object.entries(keywords).find(([, pattern]) => pattern.test(field ?? ""));
    if (match) return match[0] + ":" + size;
  }
  return "other:" + size;
}

// Pip's jobs are one request in the owner's words: its length stands in for nightcrew's planned size.
export const kindOfRequest = (text) => {
  const t = String(text || "");
  return kindOf({ title: t, size: t.length < 80 ? "S" : t.length < 300 ? "M" : "L" });
};

// Produce repeatable independent routing draws from a 32-bit seed.
export function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), seed | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// Sample a unit-scale gamma with shape >= 1 using Marsaglia and Tsang's method.
function gamma(shape, rng) {
  const d = shape - 1 / 3;
  for (;;) {
    const normal = Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
    const v = (1 + normal / Math.sqrt(9 * d)) ** 3;
    if (v <= 0) continue;
    const u = rng();
    if (u < 1 - 0.0331 * normal ** 4 || Math.log(u) < normal ** 2 / 2 + d * (1 - v + Math.log(v))) return d * v;
  }
}

// Concrete Codex versions (gpt-6.2-astra) count under their family (astra), as in nightcrew; Pip also has sol/terra.
const familyOf = (engine, model) => (engine === "codex" ? String(model).match(/sol|terra|astra/i)?.[0].toLowerCase() ?? model : model);
function key(role, kind, { engine, model, effort }) {
  return [role, kind, engine, familyOf(engine, model), effort ?? ""].join("|");
}

const empty = { n: 0, ok: 0, firstTry: 0, tokens: 0, usd: 0, ms: 0 };

// Add an observation without changing snapshots a caller may still be using. A usage limit (nightcrew marks those
// rows limited) says nothing about how well the choice works: it stays in the ledger but isn't learned.
export function learn(stats = {}, entry) {
  if (entry.limited) return stats;
  const next = { ...stats };
  const { role, kind } = entry;
  const sequence = entry.ok ? 0 : 1 + Object.values(stats).reduce((last, bucket) => Math.max(last, bucket.lastFailure ?? 0), 0);
  for (const scope of new Set([kind, "*"])) {
    const id = key(role, scope, entry);
    const old = stats[id] ?? empty;
    next[id] = {
      ...old, n: old.n + 1, ok: old.ok + Number(Boolean(entry.ok)),
      firstTry: old.firstTry + Number(Boolean(entry.ok && entry.firstTry)),
      tokens: old.tokens + (entry.tokensIn ?? 0) - (entry.tokensCached ?? 0) + (entry.tokensOut ?? 0),
      usd: old.usd + (entry.costUsd ?? 0), ms: old.ms + (entry.ms ?? 0),
    };
    if (!entry.ok) next[id].lastFailure = sequence;
  }
  return next;
}

// Borrow at most four observations from other kinds when this kind has no history.
function evidence(stats, role, kind, choice) {
  const local = stats[key(role, kind, choice)];
  const row = local ?? stats[key(role, "*", choice)] ?? empty;
  const weight = local || !row.n ? 1 : Math.min(1, 4 / row.n);
  return { choice, row, scope: local ? kind : "all kinds", weight };
}

const COST_WEIGHT = 0.22;

// Draw a Beta posterior by dividing independent gamma variates, minus a little for what it costs.
function score({ row, choice, weight, cost }, preferred, scale, typicalCost, rng) {
  const prior = choice === preferred ? 1.9 : 0.1;
  const a = gamma(1 + prior + row.ok * weight, rng);
  const b = gamma(3 - prior + (row.n - row.ok) * weight, rng);
  return a / (a + b) - (COST_WEIGHT * (row.n ? cost : typicalCost)) / scale;
}

// ---- Pip's own choices ----

// A Codex builder, cheapest first. Claude keeps planning and reviewing as before (CLAUDE.md 2b).
const EFFORT_ORDER = ["low", "medium", "high", "xhigh"];
export const BUILDER_CHOICES = [["sol", "low"], ["sol", "medium"], ["astra", "medium"], ["astra", "high"], ["astra", "xhigh"]]
  .map(([model, effort]) => ({ engine: "codex", model, effort }));

// → { engine: "codex", model: "sol" | "astra", effort, why }. makes: the job makes something with code (then the
// starting guess is Astra high, else Sol medium). effortCap: "medium" when Codex's 5-hour window is getting full.
export function chooseBuilder({ kind = "other:M", makes = false, stats = loadStats(), effortCap = null, rng = Math.random, efforts = null } = {}) {
  const cap = EFFORT_ORDER.indexOf(effortCap);
  let allowed = BUILDER_CHOICES.filter((c) => (cap < 0 || EFFORT_ORDER.indexOf(c.effort) <= cap) && (!efforts || efforts(c.model).includes(c.effort)));
  if (!allowed.length) allowed = [BUILDER_CHOICES[1]];
  const want = makes ? { model: "astra", effort: "high" } : { model: "sol", effort: "medium" };
  // Capped below the usual guess: the strongest allowed one of the same model, else the strongest allowed.
  const preferred = allowed.find((c) => c.model === want.model && c.effort === want.effort)
    ?? allowed.filter((c) => c.model === want.model).at(-1) ?? allowed.at(-1);
  // Usage first: an untried choice more than one step costlier than the usual pick isn't tried out on this kind (a
  // folder tidy-up never "explores" Astra xhigh). Once it has a record on this kind of job (Pip's or nightcrew's) it
  // competes normally; a record on other kinds isn't enough (nightcrew's runs are all Astra, on bigger jobs).
  const usual = BUILDER_CHOICES.indexOf(preferred);
  const options = allowed.map((c) => evidence(stats, "builder", kind, c)).filter((o) => (o.scope === kind && o.row.n) || BUILDER_CHOICES.indexOf(o.choice) <= usual + 1);
  const costs = options.map((o) => (o.cost = o.row.n ? o.row.tokens / o.row.n : 0)).filter((c) => c > 0);
  const scale = costs.length ? Math.max(...costs) : 1;
  const typical = costs.reduce((s, c) => s + c, 0) / (costs.length || 1);
  const stream = mulberry32(Math.floor(rng() * 4294967296));
  let best = options[0];
  let highest = -Infinity;
  for (const o of options) {
    const draw = score(o, preferred, scale, typical, stream);
    if (draw > highest) [highest, best] = [draw, o];
  }
  const reason = best.row.n ? `${best.row.ok}/${best.row.n} went well on ${best.scope}` : `${best.choice === preferred ? "the usual pick" : "trying it"} for ${kind}`;
  return { ...best.choice, why: `${best.choice.model} ${best.choice.effort}: ${reason}${cap >= 0 ? ` (effort capped at ${effortCap})` : ""}` };
}

// ---- The shared ledger and stats ----

// Tests and the Matrix run on a temporary data folder: they keep their own, never the real one.
export function routerHome() {
  if (setting("NIGHTCREW_HOME")) return setting("NIGHTCREW_HOME");
  const data = setting("ASSISTANT_DATA_DIR");
  return data ? path.join(data, "nightcrew") : path.join(os.homedir(), ".nightcrew");
}

export function loadStats() {
  try {
    return JSON.parse(fs.readFileSync(path.join(routerHome(), "stats.json"), "utf8")) || {};
  } catch {
    return {};
  }
}

// Whole snapshots only (nightcrew may be reading at the same time).
function saveStats(stats) {
  const dest = path.join(routerHome(), "stats.json");
  const tmp = `${dest}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(stats, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, dest);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

// One finished job step: a ledger line in nightcrew's format, and the stats learn from it. entry: role, kind, engine,
// model, effort, attempt, tokensIn, tokensCached, tokensOut, costUsd, ms, why; error: null when it went well.
export function recordStep(entry, error = null) {
  const row = { callId: randomUUID(), ts: Date.now(), runId: "pip", ...entry, error: error ? String(error).slice(0, 300) : null, ok: !error, firstTry: !error && (entry.attempt ?? 1) === 1 };
  try {
    const home = routerHome();
    fs.mkdirSync(home, { recursive: true });
    const file = path.join(home, "ledger.jsonl");
    const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
    const last = size ? fs.readFileSync(file).subarray(size - 1) : null;
    fs.appendFileSync(file, (last && last[0] !== 10 ? "\n" : "") + JSON.stringify(row) + "\n");
    saveStats(learn(loadStats(), row));
  } catch (e) {
    console.log(`Router: couldn't record a job step (${String(e?.message || e).slice(0, 120)})`);
  }
  return row;
}

// For /usage tools: what has been learned, the best few per kind and role (Pip's and nightcrew's runs together).
export function learnedLines(stats = loadStats(), { top = 2 } = {}) {
  const groups = {};
  for (const [id, row] of Object.entries(stats)) {
    const [role, kind, engine, model, effort] = id.split("|");
    if (kind === "*" || !row?.n) continue;
    (groups[`${role} · ${kind}`] ??= []).push({ label: [engine === "codex" ? `Codex ${model}` : model, effort].filter(Boolean).join(" "), row });
  }
  const rate = (r) => (r.ok + 1) / (r.n + 2);
  return Object.keys(groups).sort().map((g) => {
    const best = groups[g].sort((a, b) => rate(b.row) - rate(a.row) || b.row.n - a.row.n).slice(0, top);
    return `• ${g}: ${best.map(({ label, row }) => `${label} ${row.ok}/${row.n}${row.tokens ? ` (~${Math.round(row.tokens / row.n / 1000)}k tokens)` : ""}`).join(", ")}`;
  });
}
