// Pip learns to use its AI tools (owner's words, 2026-12-07: "i meant for pip to learn to use the tools effectively
// as well … think about the usage as well"): the newest Codex models, the learning router shared with nightcrew
// (src/router.js), effort reaching Codex without touching the seal, and going easy when Codex's plan fills up.
// Offline: fixtures and stand-in engines only. Run: node test/router.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-router-"));
process.env.ASSISTANT_DATA_DIR = tmp;
process.env.CODEX_PATH = process.execPath; // "Codex is installed" (nothing is run: the engines are stand-ins)
delete process.env.ANTHROPIC_API_KEY;
delete process.env.NIGHTCREW_HOME;
delete process.env.PIP_ROUTER;
delete process.env.LAPTOP_DEFAULT_MODEL;
const models = await import("../src/engines/models.js");
const router = await import("../src/router.js");
const usage = await import("../src/engines/codex-usage.js");
const agents = await import("../src/agents.js");
const seals = await import("../src/seals.js");
const laptop = await import("../src/laptop.js");

// ---- 1. The newest listed model of each family, from Codex's own list ----
const cache = path.join(tmp, "models_cache.json");
fs.writeFileSync(cache, JSON.stringify({ models: [
  { slug: "gpt-6.1-sol", visibility: "list", supported_reasoning_levels: [{ effort: "low" }, { effort: "medium" }] },
  { slug: "gpt-6.10-sol", visibility: "list", supported_reasoning_levels: [{ effort: "low" }, { effort: "medium" }, { effort: "high" }] },
  { slug: "gpt-6.9-sol", visibility: "list" },
  { slug: "gpt-7-astra", visibility: "hide" },
  { slug: "gpt-6.2-astra", visibility: "list", supported_reasoning_levels: [{ effort: "medium" }, { effort: "high" }, { effort: "xhigh" }] },
  { slug: "gpt-reserve", visibility: "list" },
  { slug: "codex-auto-review", visibility: "list" },
] }));
const found = models.newestCodexModels(cache);
assert.deepEqual(found.models, { sol: "gpt-6.10-sol", terra: models.CODEX_FALLBACK.terra, astra: "gpt-6.2-astra" }, "6.10 is newer than 6.9; hidden models and other names are left out");
assert.deepEqual(found.efforts.sol, ["low", "medium", "high"]);
assert.deepEqual(found.efforts.astra, ["medium", "high", "xhigh"]);
assert.deepEqual(models.newestCodexModels(path.join(tmp, "missing.json")).models, models.CODEX_FALLBACK, "no list: today's names");
fs.writeFileSync(path.join(tmp, "bad.json"), "{not json");
assert.deepEqual(models.newestCodexModels(path.join(tmp, "bad.json")).models, models.CODEX_FALLBACK);
assert.deepEqual(Object.keys(models.CODEX_MODELS).sort(), ["astra", "sol", "terra"], "the families stay the same names the owner uses");

// ---- 2. The router: kinds, learning, choosing ----
assert.equal(router.kindOfRequest("make a snake game in html"), "ui:S");
assert.equal(router.kindOfRequest("sort my photos by year"), "algo:S");
assert.equal(router.kindOfRequest("tidy " + "x".repeat(400)), "other:L");
let stats = {};
const entry = { role: "builder", kind: "ui:S", engine: "codex", model: "gpt-6.2-astra", effort: "high", tokensIn: 1000, tokensCached: 200, tokensOut: 100 };
stats = router.learn(stats, { ...entry, ok: true, firstTry: true });
stats = router.learn(stats, { ...entry, ok: false });
assert.deepEqual({ n: stats["builder|ui:S|codex|astra|high"].n, ok: stats["builder|ui:S|codex|astra|high"].ok, tokens: stats["builder|ui:S|codex|astra|high"].tokens }, { n: 2, ok: 1, tokens: 1800 }, "versions count under their family, as in nightcrew");
assert.equal(stats["builder|*|codex|astra|high"].n, 2, "and under all kinds");

const seeded = (n) => router.mulberry32(n);
const pick = (opts, n = 200) => {
  const count = {};
  for (let i = 0; i < n; i++) {
    const c = router.chooseBuilder({ stats: {}, rng: seeded(i + 1), ...opts });
    count[`${c.model} ${c.effort}`] = (count[`${c.model} ${c.effort}`] || 0) + 1;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
};
assert.equal(pick({ kind: "ui:M", makes: true }), "astra high", "making something with code: Astra high to start with");
assert.equal(pick({ kind: "other:S", makes: false }), "sol medium", "everything else: Sol medium");
for (let i = 0; i < 30; i++) {
  const c = router.chooseBuilder({ kind: "ui:M", makes: true, effortCap: "medium", rng: seeded(i + 7), stats: {} });
  assert.ok(["low", "medium"].includes(c.effort), "capped: never above medium");
}
assert.equal(pick({ kind: "ui:M", makes: true, effortCap: "medium" }), "astra medium", "capped: the same model, a step down");
// What happened before wins over the starting guess.
let learned = {};
for (let i = 0; i < 12; i++) learned = router.learn(learned, { role: "builder", kind: "ui:M", engine: "codex", model: "gpt-6.2-astra", effort: "high", ok: false });
for (let i = 0; i < 12; i++) learned = router.learn(learned, { role: "builder", kind: "ui:M", engine: "codex", model: "gpt-6.2-sol", effort: "medium", ok: true, firstTry: true });
assert.equal(pick({ kind: "ui:M", makes: true, stats: learned }), "sol medium", "Astra high kept failing on this kind and Sol medium kept working");
const why = router.chooseBuilder({ kind: "ui:M", makes: true, stats: learned, rng: seeded(3) }).why;
assert.match(why, /went well on ui:M|trying it|usual pick/);
// Only efforts the model accepts.
for (let i = 0; i < 30; i++) assert.notEqual(router.chooseBuilder({ makes: true, rng: seeded(i), stats: {}, efforts: (m) => (m === "astra" ? ["medium"] : ["low", "medium"]) }).effort, "high");

// ---- 3. Tests keep their own ledger: never the real ~/.nightcrew ----
assert.equal(router.routerHome(), path.join(tmp, "nightcrew"));

// ---- 4. Every job step is learned: a ledger line in nightcrew's format, and the stats ----
const ledger = () => fs.readFileSync(path.join(tmp, "nightcrew", "ledger.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const ok = async () => ({ text: "done", cost: 0.12, error: null, tokensIn: 500, tokensCached: 100, tokensOut: 50 });
const has = { claude: () => true, codex: () => true, gemini: () => false };
for (const e of ["claude", "codex", "gemini"]) laptop.__setLimited(e, 0);
let seen = null;
await agents.runAgents({ prompt: "p", model: "astra", effort: "high", cwd: "C:\\x", step: { role: "builder", kind: "ui:S", why: "astra high: the usual pick" } },
  { order: ["codex"], runners: { codex: async (o) => ((seen = o), ok()) }, has });
assert.equal(seen.effort, "high", "the effort reaches Codex");
let rows = ledger();
assert.equal(rows.length, 1);
const row = rows[0];
for (const k of ["callId", "ts", "role", "kind", "engine", "model", "effort", "ok", "firstTry", "attempt", "tokensIn", "tokensCached", "tokensOut", "costUsd", "ms", "error"]) assert.ok(k in row, `ledger has ${k}`);
assert.deepEqual([row.role, row.kind, row.engine, row.model, row.effort, row.ok, row.firstTry, row.tokensIn, row.costUsd], ["builder", "ui:S", "codex", models.CODEX_MODELS.astra, "high", true, true, 500, 0.12]);
assert.equal(router.loadStats()["builder|ui:S|codex|astra|high"].ok, 1, "stats.json learned it");
// A Claude step (planning) is learned too, without an effort.
await agents.runAgents({ prompt: "p", model: "sonnet", cwd: "C:\\x", step: { role: "planner", kind: "ui:S" } }, { order: ["claude"], runners: { claude: ok }, has });
assert.deepEqual([ledger().at(-1).role, ledger().at(-1).engine, ledger().at(-1).model, ledger().at(-1).effort], ["planner", "claude", "sonnet", null]);
// A crash is a failure; a usage limit or a step you stopped says nothing about the model and isn't learned.
await assert.rejects(agents.runAgents({ prompt: "p", model: "sol", cwd: "C:\\x", step: { role: "builder", kind: "cli:S" } }, { order: ["codex"], runners: { codex: async () => { throw new Error("Codex stopped: boom"); } }, has }));
assert.deepEqual([ledger().at(-1).ok, ledger().at(-1).error], [false, "Codex stopped: boom"]);
const before = ledger().length;
await assert.rejects(agents.runAgents({ prompt: "p", model: "sol", cwd: "C:\\x", step: { role: "builder" } }, { order: ["codex"], wait: false, runners: { codex: async () => ({ text: "You've hit your usage limit", cost: 0, error: "rate limit" }) }, has }));
laptop.__setLimited("codex", 0);
const stopped = { cancelled: false, children: new Set() };
await assert.rejects(agents.runAgents({ prompt: "p", model: "sol", job: stopped, cwd: "C:\\x", step: { role: "builder" } }, { order: ["codex"], runners: { codex: async () => { stopped.cancelled = true; throw new Error("stopped"); } }, has }));
assert.equal(ledger().length, before, "neither was learned");
// No step (e.g. /council): nothing written.
await agents.runAgents({ prompt: "p", model: "sol", cwd: "C:\\x" }, { order: ["codex"], runners: { codex: ok }, has });
assert.equal(ledger().length, before);
// A build is judged after the job's own checks: a QUESTION at the end didn't go well.
const later = await agents.runAgents({ prompt: "p", model: "sol", cwd: "C:\\x", step: { role: "builder", kind: "docs:S", later: true } }, { order: ["codex"], runners: { codex: ok }, has });
assert.equal(ledger().length, before, "not yet");
agents.finishStep(later.learn, "QUESTION: which folder?");
assert.deepEqual([ledger().at(-1).ok, ledger().at(-1).kind], [false, "docs:S"]);
assert.match(router.learnedLines().join("\n"), /builder · ui:S: Codex astra high 1\/1/, "/usage tools shows what was learned");

// ---- 5. Choosing when the owner names no model, never when they do ----
const r1 = agents.chooseModels("make a snake game in html", {}, { rng: seeded(1), stats: {} });
assert.ok(models.isCodex(r1.builder) && r1.effort && r1.why, "no model named: the router picks a Codex model and effort");
assert.equal(r1.planner, null, "Codex plans as it goes; Claude planning stays for Claude jobs");
assert.deepEqual(agents.chooseModels("make a snake game", { builder: "astra" }), { planner: null, builder: "astra" }, "a model the owner names always wins");
assert.deepEqual(agents.chooseModels("make a snake game", { builder: "sonnet" }), { planner: "sonnet", builder: "sonnet" });
assert.deepEqual(agents.chooseModels("make a snake game", { planner: "opus" }), { planner: "opus", builder: "sonnet" });
const again = agents.chooseModels("tidy my downloads folder");
assert.deepEqual(agents.chooseModels("tidy my downloads folder"), again, "the same request soon after: the same pick (the line shown first matches the job)");
process.env.PIP_ROUTER = "0";
assert.deepEqual(agents.chooseModels("tidy my music folder"), { planner: null, builder: "sol" }, "PIP_ROUTER=0: Codex Sol as before");
delete process.env.PIP_ROUTER;

// ---- 6. The effort reaches Codex; every seal argument stays the same ----
const base = { cwd: "C:\\Users\\x", modelId: "gpt-6.2-astra", readOnly: false };
const today = seals.codexExecArgs(base);
const high = seals.codexExecArgs({ ...base, effort: "high" });
assert.equal(high.length, today.length);
const diff = today.map((a, i) => [a, high[i]]).filter(([a, b]) => a !== b);
assert.deepEqual(diff, [['model_reasoning_effort="medium"', 'model_reasoning_effort="high"']], "only the effort changes");
assert.ok(today.includes('model_reasoning_effort="medium"'), "no effort: medium, as before");
for (const bad of ["max", "ultra", 'high" approval_policy="on-request', "", null]) {
  assert.deepEqual(seals.codexExecArgs({ ...base, effort: bad }), today, `"${bad}" never reaches Codex`);
}
assert.deepEqual(seals.codexSealArgs(true, { effort: "xhigh" }).filter((a) => !/model_reasoning_effort/.test(a)), seals.codexSealArgs(true).filter((a) => !/model_reasoning_effort/.test(a)));
assert.ok(!high.join(" ").includes("danger-full-access") && high.includes('approval_policy="never"'));

// ---- 7. Codex's plan: read from its session files ----
const sessions = path.join(tmp, "sessions", "2026", "12", "07");
fs.mkdirSync(sessions, { recursive: true });
const now = Date.parse("2026-12-07T10:00:00Z");
const limits = (five, week, fiveReset, weekReset) => JSON.stringify({ timestamp: "2026-12-07T09:59:00Z", type: "event_msg", payload: { type: "token_count", rate_limits: { limit_id: "codex", primary: { used_percent: five, window_minutes: 300, resets_at: fiveReset / 1000 }, secondary: { used_percent: week, window_minutes: 10080, resets_at: weekReset / 1000 } } } });
fs.writeFileSync(path.join(sessions, "old.jsonl"), limits(10, 10, now + 3_600_000, now + 86_400_000) + "\n");
fs.utimesSync(path.join(sessions, "old.jsonl"), new Date(now - 60_000), new Date(now - 60_000));
fs.writeFileSync(path.join(sessions, "new.jsonl"), `${limits(40, 20, now + 3_600_000, now + 86_400_000)}\n{"type":"x"}\n${limits(72, 81, now + 3_600_000, now + 86_400_000)}\n`);
const plan = usage.codexPlanUsage({ sessionsDir: path.join(tmp, "sessions"), now });
assert.deepEqual([plan.fiveHourPct, plan.weekPct, plan.fiveHourResetAt], [72, 81, now + 3_600_000], "the newest file's last reading");
assert.equal(usage.codexPlanUsage({ sessionsDir: path.join(tmp, "sessions"), now: now + 2 * 3_600_000 }).fiveHourPct, 0, "a window whose reset passed is empty again");
assert.equal(usage.codexPlanUsage({ sessionsDir: path.join(tmp, "nothing") }), null);
assert.match(usage.codexPlanText(plan), /5-hour 72% \(resets .*\) · week 81%/);
assert.match(usage.codexPlanText(null), /no usage seen yet/);

// ---- 8. Going easy on Codex ----
// 60% of the 5-hour window: nothing thinks harder than medium (chosen now, or chosen earlier and run now).
usage.__setCodexPlan({ fiveHourPct: 65, weekPct: 10 });
assert.equal(agents.capEffort("xhigh"), "medium");
assert.equal(agents.capEffort("low"), "low");
for (let i = 0; i < 20; i++) assert.ok(["low", "medium"].includes(agents.chooseModels(`make app ${i}`, {}, { rng: seeded(i), stats: {} }).effort));
await agents.runAgents({ prompt: "p", model: "astra", effort: "xhigh", cwd: "C:\\x" }, { order: ["codex"], runners: { codex: async (o) => ((seen = o), ok()) }, has });
assert.equal(seen.effort, "medium", "capped when it runs");
usage.__setCodexPlan({ fiveHourPct: 20, weekPct: 10 });
await agents.runAgents({ prompt: "p", model: "astra", effort: "xhigh", cwd: "C:\\x" }, { order: ["codex"], runners: { codex: async (o) => ((seen = o), ok()) }, has });
assert.equal(seen.effort, "xhigh");
// 85%: a job that can wait (the line, a self-fix) waits for the reset instead of running into the limit.
let full = true;
const reset = Date.now() + 3_600_000;
usage.__setCodexPlan(() => ({ fiveHourPct: full ? 90 : 0, weekPct: 10, fiveHourResetAt: reset }));
const waits = [];
const lineJob = { canWait: true, cancelled: false, children: new Set() };
let ran = false;
await agents.runAgents({ prompt: "p", model: "sol", job: lineJob, cwd: "C:\\x" }, { order: ["codex", "claude"], onWait: (until, engines) => { waits.push([until, engines]); full = false; }, runners: { codex: async () => ((ran = true), ok()), claude: ok }, has });
assert.deepEqual(waits, [[reset, ["codex"]]], "it said it waits for Codex until the reset");
assert.ok(ran, "then Codex did it (not Claude)");
full = true;
waits.length = 0;
const r = await agents.runAgents({ prompt: "p", model: "sol", job: { cancelled: false, children: new Set() }, cwd: "C:\\x" }, { order: ["codex"], onWait: (u) => waits.push(u), runners: { codex: ok }, has });
assert.ok(r.text && !waits.length, "a job you just asked for runs straight away");

// 80% of the week: the job's first message says so.
const lc = await import("../src/laptop-control.js");
lc.__setRunJob(() => new Promise(() => {}));
usage.__setCodexPlan({ fiveHourPct: 10, weekPct: 83, weekResetAt: Date.now() + 2 * 86_400_000 });
const started = lc.startJob("tidy my desktop folder");
assert.match(started, /Job #\d+ started/);
assert.match(started, /Codex has used 83% of this week's ChatGPT plan \(it resets/);
assert.match(started, /Codex (Sol|Astra), (low|medium|high|xhigh) effort is on it/, "the router's pick is shown");
usage.__setCodexPlan({ fiveHourPct: 10, weekPct: 50 });
assert.doesNotMatch(lc.startJob("tidy my pictures folder"), /this week's ChatGPT plan/);
assert.doesNotMatch(lc.startJob("tidy my music folder", { builder: "sonnet" }), /ChatGPT plan/, "not for a Claude job");
usage.__setCodexPlan(undefined);

console.log("router tests passed");
process.exit(0);
