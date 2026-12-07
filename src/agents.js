// ---- Three agents that stand in for each other (owner's requests, 2026-11-12: "whenever claude is out of tokens use
// codex for all of the work"; "i have gemini pro as well, we can use 3 ai agents"; "see fallback, if one doesn't then
// switch to the other"; "if the limit runs out wait for the limit to come back and continue") ----
// A job step names its first choice (Claude, Codex or Gemini) and the others stand in, in order, when it's out of
// usage (or isn't set up). An agent that hit its limit is skipped until the time its message gives (else 30 min).
// When every one is out, the job waits until the soonest is back and carries on by itself (up to 12 hours; /stop N
// still stops it). Only usage limits switch: a time limit, the spending cap or a crash are reported as they are.
// Gemini only works inside a project's own folder or a self-fix copy (its file tools reach its whole workspace, so
// never from your home folder, where Pip's data is).
import { findClaude } from "./claude-cli.js";
import { geminiAllowed } from "./seals.js";
import { CLAUDE_MODELS, MODELS, CODEX_MODELS, isCodex, ENGINE_LABEL, engineOf, codexEfforts } from "./engines/models.js";
import { codexPlan, SLOW_AT } from "./engines/codex-usage.js";
import { chooseBuilder, kindOfRequest, recordStep } from "./router.js";
import { outOfUsage, limitedUntil, outUntil, resetTime } from "./engines/limits.js";
import { claudeRun } from "./engines/claude.js";
import { findCodex, codexRun } from "./engines/codex.js";
import { geminiRun, geminiReady } from "./engines/gemini.js";
import { setting } from "./settings.js";

// Which models a job uses (owner's choices, 2026-11-09):
// - "Codex for all laptop jobs": every job runs on Codex Sol unless the owner names a model in their own message
//   ("use astra", "use terra", "use sonnet", "use opus to plan and sonnet to build").
// - With Claude: a job that makes something new with code (an app, game, website, script…) is planned first.
// - If Codex isn't installed, jobs fall back to Claude Sonnet.
// - Which Codex model and effort (owner's choice, 2026-12-07): when the owner's own message names no model, the
//   learning router (src/router.js) picks Codex Sol or Astra and how hard it thinks, from how earlier job steps went
//   (Pip's and nightcrew's). It starts from Astra high for jobs that make something with code, Sol medium for the rest.
//   A model the owner names always wins. PIP_ROUTER=0, or another LAPTOP_DEFAULT_MODEL, turns it off.
const DEFAULT_MODEL = MODELS.includes(setting("LAPTOP_DEFAULT_MODEL")) ? setting("LAPTOP_DEFAULT_MODEL") : "sol";
const MAKES_SOMETHING = /\b(?:build|develop|code|coding|program|app|apps|game|games|website|site|web ?page|script|scripts|bot|tool|project|python|javascript|html|css|react|api|debug|bug|refactor|extension)\b/i;
// The same request asked twice within 10 minutes (the line shown before a job starts, then the job) gets the same pick.
const picked = new Map();
// At 60% of Codex's 5-hour window, nothing thinks harder than medium.
const effortCap = (plan = codexPlan()) => (plan?.fiveHourPct >= SLOW_AT ? "medium" : null);
const EFFORT_ORDER = ["low", "medium", "high", "xhigh"];
export const capEffort = (effort, plan = codexPlan()) => {
  const cap = effortCap(plan);
  return cap && EFFORT_ORDER.indexOf(effort) > EFFORT_ORDER.indexOf(cap) ? cap : effort;
};
function routed(task, { rng, stats } = {}) {
  const key = String(task);
  const old = picked.get(key);
  if (old && Date.now() - old.at < 10 * 60_000 && !rng) return old.pick;
  const c = chooseBuilder({ kind: kindOfRequest(task), makes: MAKES_SOMETHING.test(key), effortCap: effortCap(), efforts: codexEfforts, rng, ...(stats ? { stats } : {}) });
  const pick = { planner: null, builder: c.model, effort: c.effort, why: c.why };
  picked.set(key, { pick, at: Date.now() });
  if (picked.size > 50) picked.delete(picked.keys().next().value);
  return pick;
}

// → { planner, builder } (plus effort and why when the router picked). route: { rng, stats } for tests.
export function chooseModels(task, { planner = null, builder = null } = {}, route = {}) {
  planner = MODELS.includes(planner) ? planner : null;
  builder = MODELS.includes(builder) ? builder : null;
  if (!planner && !builder && DEFAULT_MODEL === "sol" && setting("PIP_ROUTER") && findCodex()) return routed(task, route);
  let b = builder || (planner && !isCodex(planner) ? "sonnet" : DEFAULT_MODEL);
  if (isCodex(b) && !findCodex()) b = "sonnet"; // Codex missing: Claude does it
  if (planner) return { planner: isCodex(planner) && !findCodex() ? null : planner, builder: b };
  if (isCodex(b) || b === "haiku") return { planner: null, builder: b }; // Codex plans as it goes; Haiku = keep it cheap
  return { planner: MAKES_SOMETHING.test(String(task)) ? b : null, builder: b };
}

// Waits until `ready()` (one of the agents should be back) or the job is stopped, looking again every 15 seconds.
const pause = (ready, job) =>
  new Promise((resolve) => {
    const check = () => {
      if (job?.cancelled || ready()) {
        clearInterval(timer);
        resolve();
      }
    };
    const timer = setInterval(check, 15_000);
    setTimeout(check, 20);
  });

// ---- Learning from every job step (src/router.js) ----
// opts.step = { role, kind, attempt, why, later }: role is "builder" (a job's build), "planner", "reviewer" (a
// self-fix review) or "fixer" (a self-fix build). The step is written to the shared ledger when it ends; with later,
// the caller judges it (a build that ended with a QUESTION or a failure didn't go well) and calls finishStep.
function stepEntry(opts, engine, model, r, started) {
  const s = opts.step;
  return {
    role: s.role, kind: s.kind || kindOfRequest(opts.job?.task || opts.prompt), engine,
    model: engine === "codex" ? CODEX_MODELS[model] || model : model, effort: engine === "codex" ? opts.effort || "medium" : null,
    why: s.why || null, attempt: s.attempt || 1, tokensIn: r?.tokensIn || 0, tokensCached: r?.tokensCached || 0, tokensOut: r?.tokensOut || 0,
    costUsd: r?.cost || 0, ms: Date.now() - started,
  };
}
export const finishStep = (entry, error = null) => (entry ? recordStep(entry, error) : null);

// A job that can wait (the job line, a self-fix) doesn't start Codex while its 5-hour window is this full; it waits
// for the reset instead of running into the limit halfway. → the reset time, or 0.
function codexFullUntil(job, now = Date.now()) {
  if (!job?.canWait) return 0;
  const plan = codexPlan(now);
  return plan?.fiveHourPct >= setting("PIP_CODEX_WAIT_PCT") && plan.fiveHourResetAt > now ? plan.fiveHourResetAt : 0;
}

// opts as for claudeRun (prompt, readOnly, cwd, job, onEvent, timeoutMs, budgetUsd, resume, persist, settings), plus
// effort (Codex) and step (above). order: engines to try, first choice first. Resolves like claudeRun, plus
// { engine, switched } (and learn, the step's entry, with step.later).
// onSwitch(from, to) tells the owner once per switch; onWait(untilMs) when everyone is out and the job waits.
export async function runAgents(opts, { order = ["claude", "codex", "gemini"], onSwitch = () => {}, onWait = () => {}, wait = true, maxWaitMs = 12 * 3_600_000, runners = {}, has = {}, models = {} } = {}) {
  const RUN = { claude: claudeRun, codex: codexRun, gemini: geminiRun, ...runners };
  const HAS = { claude: () => Boolean(findClaude()), codex: () => Boolean(findCodex()), gemini: () => geminiReady() && geminiAllowed(opts.cwd), ...has };
  const MODEL = { claude: CLAUDE_MODELS.includes(opts.model) ? opts.model : "sonnet", codex: isCodex(opts.model) ? opts.model : "sol", gemini: models.gemini || "gemini", ...models };
  const giveUpAt = Date.now() + maxWaitMs;
  const first = order[0];
  let last = first;
  const tried = new Set(); // turned out not to be set up: not tried again in this step
  const ready = (e) => !tried.has(e) && HAS[e]();
  const full = first === "codex" && wait ? codexFullUntil(opts.job) : 0;
  if (full && ready("codex")) {
    onWait(full, ["codex"]);
    await pause(() => !codexFullUntil(opts.job), opts.job);
  }
  for (;;) {
    for (const e of order) {
      if (opts.job?.cancelled) throw new Error("stopped by you");
      if (!ready(e) || outUntil(e)) continue;
      const before = last;
      if (e !== last) {
        onSwitch(last, e);
        last = e;
      }
      const run = { ...opts, model: MODEL[e], ...(e === first ? {} : { resume: null, persist: false }) };
      if (e === "codex") run.effort = capEffort(opts.effort || "medium");
      const started = Date.now();
      const learnStep = (r, error) => {
        if (!opts.step || opts.job?.cancelled) return null;
        const entry = stepEntry(run, e, MODEL[e], r, started);
        return opts.step.later && !error ? entry : finishStep(entry, error) && null;
      };
      let r;
      try {
        r = await RUN[e](run);
      } catch (err) {
        // Not set up after all (Gemini not signed in, settings Pip won't run with): the next one carries on.
        if (err?.unavailable && !opts.job?.cancelled) {
          console.log(`${ENGINE_LABEL[e]} skipped: ${String(err.message).slice(0, 160)}`);
          tried.add(e);
          last = before;
          continue;
        }
        if (opts.job?.cancelled || !outOfUsage(err?.message)) {
          learnStep(null, String(err?.message || err)); // a usage limit says nothing about the model, so it isn't learned
          throw err;
        }
        limitedUntil[e] = resetTime(err.message);
        continue;
      }
      if (r.error && outOfUsage(`${r.text} ${r.error}`) && !opts.job?.cancelled) {
        limitedUntil[e] = resetTime(`${r.text} ${r.error}`);
        continue;
      }
      if (!r.error) limitedUntil[e] = 0;
      const learned = learnStep(r, r.error);
      return { ...r, engine: e, switched: e !== first, ...(learned ? { learn: learned } : {}) };
    }
    const usable = order.filter(ready);
    if (!usable.length) throw new Error(`none of ${order.map((e) => ENGINE_LABEL[e]).join(", ")} is set up on the laptop`);
    const back = Math.min(...usable.map((e) => outUntil(e) || Date.now()));
    if (!wait || back > giveUpAt) throw new Error(`${usable.map((e) => ENGINE_LABEL[e]).join(", ")} ${usable.length === 1 ? "is" : "are all"} out of usage${wait ? " for more than 12 hours" : ""}`);
    onWait(back, usable);
    await pause(() => usable.some((e) => !outUntil(e)), opts.job);
  }
}

// Claude first, then Codex (and Gemini where it may work). Kept for the callers and tests that came before.
export function claudeOrCodex(opts, { onSwitch = () => {}, run = claudeRun, codex = codexRun, hasCodex = () => Boolean(findCodex()), wait = false } = {}) {
  return runAgents(opts, { order: ["claude", "codex"], onSwitch: () => onSwitch(), wait, runners: { claude: run, codex }, has: { claude: () => true, codex: hasCodex } });
}

// What a job tells you when another agent takes over, or when all of them are out and it waits.
export const switchText = (job, from, to) => `🔁 Job #${job.id}: ${ENGINE_LABEL[from]} ${outUntil(from) ? "is out of usage right now" : "isn't available"}, so ${ENGINE_LABEL[to]} is carrying on with it.`;
export const waitText = (job, until, engines = null) => `⏸️ Job #${job.id}: ${engines?.length === 1 ? `${ENGINE_LABEL[engines[0]]} is out of usage${engines[0] === "codex" ? " (this job works in your home folder, where only Codex's sandbox keeps Pip's data sealed, so it waits for Codex)" : ""}.` : "Claude, Codex and Gemini are all out of usage."} I'll carry on by myself at about ${new Date(until).toTimeString().slice(0, 5)}, when the first one is back (the laptop stays awake). */stop ${job.id}* cancels it.`;
// A plain job (from your home folder): Codex-first ones wait for Codex, never stand-ins (owner's choice, 2026-11-13).
export const homeOrder = (model) => (isCodex(model) ? ["codex"] : orderFor(model));
// The usual order for a job whose first choice is this model.
export const orderFor = (model) => ({ claude: ["claude", "codex", "gemini"], codex: ["codex", "claude", "gemini"], gemini: ["gemini", "claude", "codex"] })[engineOf(model)];
