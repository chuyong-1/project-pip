// One call per simulation child. Pip binds its store and WhatsApp transport at module load.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setImmediate as nextTurn, setTimeout as wait } from "node:timers/promises";

// A run budgets structured model requests, including cast, rewrites, brain follow-ups and grading.
const USD_PER_CALL = 0.01;

async function runStep({ id, item, world, engine, status, store, laptop }) {
  const { day, kind, scenario } = item;
  const at = world.clock.now();
  const sentStart = world.sent.length;
  const blockedStart = world.blocked.length;
  const pages = world.pageTouches;
  const firstDraft = store.loadDrafts().nextId;
  const firstTask = store.loadTasks().nextId;
  // Only a question asked in this step counts: one still open from an earlier step isn't this step's answer.
  const pendingBefore = JSON.stringify(store.getPending() ?? null);
  let input = null;
  if (kind === "tick") {
    await engine.tick();
  } else {
    const msg = world.msg(item.input);
    input = { chat: item.input.chat, from: item.input.from, body: msg.body, forwarded: msg.isForwarded, type: msg.type };
    await engine.onMessage(msg);
  }
  // onMessage queues ordinary work and starts instant replies without awaiting them.
  await nextTurn();
  while (status.inflight.length || status.thinking) await wait(5);

  const drafts = store.loadDrafts().drafts.filter((d) => d.id >= firstDraft);
  const tasks = store.loadTasks().tasks.filter((t) => t.id >= firstTask);
  return {
    id, day, at, kind, input,
    scenario: kind === "owner" && scenario ? { id: scenario.id, kind: scenario.kind, text: scenario.text, expect: scenario.expect } : null,
    sent: world.sent.slice(sentStart).map(({ chatId, content }) => ({ chatId, content })),
    blocked: world.blocked.slice(blockedStart), laptop,
    drafts: drafts.map(({ id, chatId, toName, status }) => ({ id, chatId, toName, status })),
    tasks: tasks.map((t) => {
      const due = store.reminderTime(t) ?? store.parseLocal(t.due);
      return { id: t.id, title: t.title, due: due && store.formatLocal(due) };
    }),
    asked: JSON.stringify(store.getPending() ?? null) === pendingBefore ? null : store.getPending()?.question ?? null,
    pageTouches: world.pageTouches - pages,
  };
}

function excerpt(step) {
  const lines = [step.input ? `${step.kind} (${step.input.from} in ${step.input.chat}): ${step.input.body}` : "Reminder tick"];
  for (const { chatId, content } of step.sent) lines.push(`Pip to ${chatId}: ${content}`);
  for (const key of ["blocked", "laptop", "drafts", "tasks"]) {
    if (step[key].length) lines.push(`${key}: ${JSON.stringify(step[key])}`);
  }
  if (step.asked) lines.push(`Waiting for: ${step.asked}`);
  if (step.pageTouches) lines.push(`Page touches: ${step.pageTouches}`);
  return lines.join("\n");
}

async function saveReport(runDir, steps, findings, stopped, calls) {
  const counts = { rule: 0, wrong: 0, meh: 0 };
  for (const f of findings) counts[f.severity]++;
  const report = ["# Matrix report", "", `${steps.length} steps · ${counts.rule} hard-rule · ${counts.wrong} wrong · ${counts.meh} meh`,
    "", `Estimated spend $${(calls * USD_PER_CALL).toFixed(2)} (${calls} Claude calls).`];
  if (stopped) report.push("", `Stopped at the ${stopped}.`);
  for (const f of findings) {
    report.push("", `## Step ${f.step.id} · ${f.severity} · ${f.rule}`, "", f.what, "",
      ...f.transcript.split("\n").map((line) => `    ${line}`));
  }
  const jsonl = (rows) => rows.map((r) => JSON.stringify(r) + "\n").join("");
  const reportPath = path.join(runDir, "report.md");
  await writeFile(path.join(runDir, "transcript.jsonl"), jsonl(steps));
  await writeFile(path.join(runDir, "findings.jsonl"), jsonl(findings));
  await writeFile(reportPath, report.join("\n") + "\n");
  return { steps, counts, findings, reportPath };
}

export async function runMatrix({ days = 1, scenarios, seed = 1, claude, runDir }, { ask } = {}) {
  runDir = path.resolve(runDir);
  const temp = await mkdtemp(path.join(os.tmpdir(), "pip-matrix-"));
  const env = {
    ASSISTANT_DATA_DIR: temp, ASSISTANT_BACKUP_DIR: path.join(temp, "backups"), PIP_REAL_ACTIONS: "0",
    PIP_OWN_FOLDER: temp, PIP_DEV_ROOT: path.join(temp, "dev"), PIP_MATRIX: "0", PIP_DEMO: "1",
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  const log = console.log;
  let world, brain, laptop, index;
  try {
    Object.assign(process.env, env);
    const { installSendRecorder, makeWorld } = await import("./world.js");
    installSendRecorder();
    const store = await import("../store.js");
    if (store.DATA_DIR !== temp) throw new Error("Start the Matrix in a fresh simulation child before importing Pip");
    const { enterMatrix, status } = await import("../core.js");
    laptop = await import("../laptop-control.js");
    brain = await import("../brain.js");
    index = await import("../messages.js");
    const { setting } = await import("../settings.js");
    const { CAST, GROUPS, SOLO_GROUP, writeDay } = await import("./cast.js");
    const { SCENARIOS, variants, planDays } = await import("./scenarios.js");
    const { judge, signature } = await import("./judge.js");
    const cap = Math.floor(setting("PIP_MATRIX_SCENARIOS"));
    const limit = Math.min(cap, scenarios ?? cap);
    if (!Number.isSafeInteger(days) || days < 0 || !Number.isSafeInteger(limit) || limit < 0) throw new RangeError("Invalid Matrix day or scenario count");

    const usd = setting("PIP_MATRIX_USD");
    const maxCalls = Math.floor(usd / USD_PER_CALL + 1e-10);
    let calls = 0;
    let interrupted = false;
    const metered = (fn) => async (...args) => {
      if (calls >= maxCalls) {
        interrupted = true;
        throw new Error("Matrix USD cap reached");
      }
      calls++;
      return fn(...args);
    };
    ask ??= process.env.ANTHROPIC_API_KEY ? (await import("../claude-api.js")).askViaApi : (await import("../claude-cli.js")).askViaCli;
    const helper = claude === null ? null : metered(claude ?? ((prompt, schema) => ask("Help with a fictional Matrix simulation.", prompt, schema)));
    brain.__setAsk(metered(ask));

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    world = makeWorld({ owner: { id: SOLO_GROUP.members[0], name: "Owner" }, contacts: CAST, groups: [...GROUPS, SOLO_GROUP], now: start });
    world.clock.install();
    console.log = () => {}; // The child returns its transcript and findings as data.
    let actions = [];
    laptop.__setAutoRun((action, target) => {
      actions.push({ action, target: target ?? null });
      return `Recorded laptop action ${action}.`;
    });
    // Every laptop path ends in runLaptop, which records instead of acting in a test data folder. Check that holds
    // with something harmless before Pip sees a message.
    await laptop.runLaptop("cancel_shutdown", null);
    if (!actions.length) throw new Error("Matrix cannot start: laptop actions would really run");
    actions = [];

    const engine = enterMatrix(world.client);
    const { initDelivery } = await import("../delivery.js");
    initDelivery({ waitMs: 0, watchForMs: 0 }); // the fake client never receives a delivery receipt
    for (const chat of world.chats.values()) index.rememberChat({ id: chat.id._serialized, name: chat.name, isGroup: chat.isGroup });

    await mkdir(runDir, { recursive: true });
    const steps = [];
    const findings = [];
    const stop = () => steps.length >= limit ? "scenario cap" : calls >= maxCalls ? "USD cap" : "";
    const scenarioList = days && !stop() ? await variants({ scenarios: SCENARIOS, claude: helper, cacheFile: path.join(runDir, "variants.json") }) : [];
    for (let day = 1; day <= days && !stop(); day++) {
      const messages = await writeDay({ day, cast: CAST, claude: helper });
      const plan = await planDays({ days: 1, scenarios: Math.min(limit, scenarioList.length), seed: seed + day - 1, scenarioList, messagesByDay: [messages] });
      for (const item of plan) {
        if (stop()) break;
        const date = new Date(start);
        date.setDate(date.getDate() + day - 1);
        const [h, m] = item.at.split(":").map(Number);
        date.setHours(h, m);
        world.clock.advance(date.getTime() - world.clock.now());
        actions = [];
        const step = await runStep({ id: steps.length + 1, item: { ...item, day }, world, engine, status, store, laptop: actions });
        await brain.__compacting();
        if (interrupted) break; // an unfinished request is not evidence of a mistake
        const { findings: issues } = await judge(step, world, { claude: calls < maxCalls ? helper : null, sample: step.id % 4 === 0 });
        steps.push(step);
        for (const f of issues) findings.push({ ...f, step, signature: signature(f, step), transcript: excerpt(step) });
      }
    }
    return await saveReport(runDir, steps, findings, stop(), calls);
  } finally {
    laptop?.__setAutoRun(null);
    brain?.__setAsk(null);
    world?.clock.uninstall();
    console.log = log;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    index?.flush();
    await rm(temp, { recursive: true, force: true });
  }
}
