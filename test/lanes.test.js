// Context lanes: WhatsApp context stays in WhatsApp, Gmail in Gmail, laptop in laptop. No AI calls.
// Run: node test/lanes.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-lanes-"));
const store = await import("../src/store.js");
const { pickLanes, systemFor, SKILLS, LANES } = await import("../src/skills.js");
const brain = await import("../src/brain.js");
const { privateBlock, forAi } = await import("../src/private.js");
const { JOB_SETTINGS } = await import("../src/laptop.js");

// 1. Every skill file loads, and the five areas exist.
assert.deepEqual([...LANES].sort(), ["calendar", "gmail", "laptop", "projects", "tasks", "whatsapp"]);
// The projects area only sees project names, apps and dates (never what a session says).
assert.deepEqual(SKILLS.projects.data, ["your_projects"]);
assert.deepEqual(SKILLS.projects.fields, ["project"]);
for (const s of Object.values(SKILLS)) assert.ok(s.body.length > 100 && s.description, `${s.name} skill is filled in`);

// 2. Code picks the skills a message needs.
const route = [
  ["remind me to pay rent on the 1st at 9am", ["tasks"], ["gmail", "laptop", "whatsapp"]],
  ["any update from rahul about the internship?", ["gmail"], ["laptop", "whatsapp", "tasks"]],
  ["take a screenshot", ["laptop"], ["gmail", "whatsapp", "tasks"]],
  ["give her a smirk reply", ["whatsapp"], ["gmail", "laptop"]],
  ["did ling reply?", ["whatsapp"], ["gmail", "laptop"]],
  ["open vscode and the tic tac toe folder", ["laptop"], ["gmail", "whatsapp"]],
  ["hi pip how are you", [], ["gmail", "laptop", "whatsapp", "tasks"]],
];
for (const [text, must, mustNot] of route) {
  const lanes = pickLanes(text);
  for (const l of must) assert.ok(lanes.includes(l), `"${text}" should load ${l} (got ${lanes})`);
  for (const l of mustNot) assert.ok(!lanes.includes(l), `"${text}" must NOT load ${l} (got ${lanes})`);
}
assert.deepEqual(pickLanes("make it shorter", { lastLanes: ["whatsapp"] }), ["whatsapp"], "follow-ups stay in the same area");
// Real miss (2026-11-10): "open the session on vscode" right after a project status dropped the project.
assert.deepEqual(pickLanes("Open the session on vscode on my laptop", { lastLanes: ["projects"] }), ["laptop", "projects"]);
assert.ok(!pickLanes("give her a smirk reply", { lastLanes: ["gmail"] }).includes("gmail"), "people words don't drag the last area in");
assert.ok(!pickLanes("take a screenshot of my laptop screen now please and send it here to me today", { lastLanes: ["gmail"] }).includes("gmail"), "long messages stand on their own");
assert.ok(pickLanes("yes", { pendingLane: "laptop" }).includes("laptop"), "an answer goes to the question's area");
assert.ok(pickLanes("ping sam about it", { chatNamed: true }).includes("whatsapp"), "naming a chat brings WhatsApp");
// Real misses (nightly reviews, fixed 2026-11-15): each cost a second Claude call because the laptop skill wasn't loaded.
for (const t of ["Take a screnshot", "Take a acreenshot", "Take a acrenshot", "What is the screnshot", // screenshot typos
  "what is my graphics card and cpu", "give me my laptop specs", "how much ram do i have",
  "Artifact of what we askrd What we got What we can make from them", "make a priority chart of our tasks"]) {
  assert.ok(pickLanes(t).includes("laptop"), `"${t}" should load laptop (got ${pickLanes(t)})`);
}

// 3. A Gmail prompt carries no WhatsApp drafts, laptop jobs, tasks or WhatsApp conversation.
store.addDraft({ chatId: "1@c.us", toName: "Ling", text: "SECRET-DRAFT-TEXT" });
store.recordJob({ id: 9, task: "build SECRET-JOB", state: "done", result: "SECRET-JOB-RESULT" });
store.addTasks([{ title: "SECRET-TASK" }]);
store.rememberExchange("reply to ling", "Draft to Ling: SECRET-CHAT-REPLY", "terminal", "pip", null, ["whatsapp"]);
store.rememberExchange("open spotify", "Opening SECRET-LAPTOP-THING", "terminal", "pip", null, ["laptop"]);
store.rememberExchange("what's 2+2", "SECRET-HAIKU-CHAT", "terminal", "haiku", null, ["haiku"]);
const gmailPrompt = brain.contextFor("any mail from rahul?", { lanes: ["gmail"] });
for (const s of ["SECRET-DRAFT-TEXT", "SECRET-JOB", "SECRET-TASK", "SECRET-CHAT-REPLY", "SECRET-LAPTOP-THING", "SECRET-HAIKU-CHAT", "reply to ling", "open spotify"]) {
  assert.ok(!gmailPrompt.includes(s), `Gmail prompt must not contain ${s}`);
}
assert.match(gmailPrompt, /a whatsapp request — not shown here/);
const laptopPrompt = brain.contextFor("run it", { lanes: ["laptop"] });
assert.ok(laptopPrompt.includes("SECRET-JOB-RESULT") && laptopPrompt.includes("SECRET-LAPTOP-THING"), "laptop sees its own jobs and history");
for (const s of ["SECRET-DRAFT-TEXT", "SECRET-CHAT-REPLY", "SECRET-TASK"]) assert.ok(!laptopPrompt.includes(s), `laptop prompt must not contain ${s}`);
const waPrompt = brain.contextFor("make it shorter", { lanes: ["whatsapp"] });
assert.ok(waPrompt.includes("SECRET-DRAFT-TEXT") && !waPrompt.includes("SECRET-JOB"), "WhatsApp sees drafts, not laptop jobs");

// 4. Instructions too: a Gmail prompt doesn't carry the WhatsApp or laptop skill text.
const sys = systemFor(["gmail"]);
assert.ok(sys.includes("## Skill: gmail") && !sys.includes("## Skill: laptop") && !sys.includes("## Skill: whatsapp"));
assert.ok(systemFor(["gmail"]).length < brain.SYSTEM.length * 0.6, "a one-skill prompt is much smaller than the full one");

// 5. Code-enforced: a plan can only act through the skills that were loaded.
const plan = brain.restrictPlan({ message: "ok", laptop: [{ action: "task", target: "x" }], drafts: [{ to: "a", text: "b" }], mail_question: "q" }, ["gmail"]);
assert.deepEqual(plan.laptop, []);
assert.deepEqual(plan.drafts, []);
assert.equal(plan.mail_question, "q");
assert.deepEqual(Object.keys(brain.schemaFor(["gmail"]).properties).sort(), ["facts", "forget", "mail_question", "message", "need_skills", "remember"]);

// 6. Email answers and document text never stay in Claude's copy of the conversation.
const mail = privateBlock('an email answer about "rahul"', "📧 Rahul wrote: SECRET-EMAIL-BODY");
assert.ok(!forAi(mail).includes("SECRET-EMAIL-BODY"));

// 7. Laptop jobs: no connectors (Gmail) and no access to Pip's data or WhatsApp login.
// (Every Claude job gets JOB_SETTINGS unless it passes stricter ones: self-fixes add to it, see test/dev.test.js.)
// The laptop-job code: src/laptop.js and the files it was split into on 2026-11-16 (engines, agents, jobs…).
const laptopSrc = ["laptop.js", "agents.js", "vscode.js", "launch.js", ...["engines", "jobs"].flatMap((d) => fs.readdirSync(new URL(`../src/${d}/`, import.meta.url)).map((f) => `${d}/${f}`))]
  .map((f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8")).join("\n");
// The flags live in src/seals.js (claudeArgs, review 2026-11-13); claudeRun uses them.
assert.match(laptopSrc, /const args = claudeArgs\(\{ model, readOnly, budgetUsd, resume, persist, settings \}\)/);
{
  const { claudeArgs, DEV_SETTINGS } = await import("../src/seals.js");
  const work = claudeArgs({ model: "sonnet", readOnly: false, budgetUsd: 3 });
  const plan = claudeArgs({ model: "sonnet", readOnly: true, budgetUsd: 1, settings: DEV_SETTINGS });
  assert.ok(work.includes("--strict-mcp-config") && work[work.indexOf("--settings") + 1] === JOB_SETTINGS, "no connectors, the job seal by default");
  assert.deepEqual(work.slice(-2), ["--permission-mode", "auto"]);
  assert.deepEqual(plan.slice(-2), ["--tools", "Read,Glob,Grep"], "planning only looks");
  assert.equal(plan[plan.indexOf("--settings") + 1], DEV_SETTINGS);
  assert.ok(![...work, ...plan].some((a) => /bypass|dangerously/i.test(a)));
  // Nothing in the job files starts Claude Code with its own flags.
  assert.doesNotMatch(laptopSrc, /"--permission-mode"|"--strict-mcp-config"|dangerously|bypassPermissions/);
}
// The seals file is pure: nothing from the rest of Pip, so it can be read (and held for "ship N") on its own.
const sealsSrc = fs.readFileSync(new URL("../src/seals.js", import.meta.url), "utf8");
assert.deepEqual([...sealsSrc.matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]).sort(), ["fs", "os", "path"]);
assert.match(laptopSrc, /function claudeRun\(\{[^}]*settings = JOB_SETTINGS \}\)/);
assert.equal((laptopSrc.match(/settings: (?!DEV_SETTINGS)\w+/g) || []).length, 0, "only self-fixes pass their own settings");
const deny = JSON.parse(JOB_SETTINGS).permissions.deny;
assert.ok(deny.some((r) => /^Read\(\/\/c\/Users\/.*my personal\/data\/\*\*\)$/.test(r)), "jobs can't read Pip's data");
assert.ok(deny.some((r) => r.includes(".wwebjs_auth")), "jobs can't read the WhatsApp login");

// 7b. Codex jobs: same seal, enforced by Windows for Codex's sandbox account (owner chose "Codex for all laptop jobs").
{
  const L = await import("../src/laptop.js");
  const seal = L.codexSealArgs(false).join(" ");
  // .env only when it exists: Windows makes a missing one as a folder (it did on 2026-11-09, so .env was ignored).
  assert.equal(seal.includes('my personal/.env"="deny"'), fs.existsSync(path.join(os.homedir(), "Desktop", "my personal", ".env")));
  for (const p of ["my personal/data", "my personal/.wwebjs_auth", "/.ssh", "/.claude"]) assert.ok(new RegExp(`${p.replace(/[.]/g, "\\.")}"="deny"`).test(seal), `Codex can't read ${p}`);
  assert.match(seal, /my personal"="read"/, "Codex can't change Pip's own folder");
  // Review 2026-11-13: Pip's backups are sealed too, and a home-folder job can't change things that run later as you,
  // Codex's own settings or the self-fix copies; a self-fix still works in its own copy.
  assert.match(seal, /my personal\/backups"="deny"/);
  for (const p of ["/.codex", "/Start Menu", "/WindowsPowerShell", "/.pip-dev"]) assert.ok(new RegExp(`${p.replace(/[.]/g, "\\.")}"="read"`).test(seal), `Codex can't change ${p}`);
  assert.ok(!/\.pip-dev"="read"/.test(L.codexSealArgs(false, { cwd: path.join(os.homedir(), ".pip-dev", "dev-4") }).join(" ")), "a self-fix can change its copy");
  assert.deepEqual(L.pluginNames('[plugins."a@x"]\n[plugins.b]\n[plugins]\nc = { enabled = true }\n"d@y".enabled = true\n[other]\nplugins."e".enabled = true'), ["a@x", "b", "c", "d@y", "e"], "every spelling of a plugin is switched off");
  // A home-folder job that started on Codex waits for Codex; Claude-first ones still fall back (owner, 2026-11-13).
  assert.deepEqual(L.homeOrder("sol"), ["codex"]);
  assert.deepEqual(L.homeOrder("sonnet"), ["claude", "codex", "gemini"]);
  // Claude jobs: the same places, plus the guard hook before every file or shell step.
  const jd = JSON.parse(JOB_SETTINGS);
  for (const p of ["my personal/backups/**", "/.ssh/**", "/.codex/**"]) assert.ok(jd.permissions.deny.some((r) => r.startsWith("Read(") && r.endsWith(`${p})`)), `Claude jobs can't read ${p}`);
  assert.ok(jd.permissions.deny.some((r) => /^Edit\(.*\/Desktop\/my personal\/\*\*\)$/.test(r)), "Claude jobs can't change Pip's own folder");
  assert.match(jd.hooks.PreToolUse[0].hooks[0].command, /job-guard\.mjs" job$/);
  assert.match(jd.hooks.PreToolUse[0].matcher, /Bash/);
  assert.match(seal, /approval_policy="never"/);
  assert.match(seal, /mcp_servers=\{\}/, "Codex jobs get no connectors");
  // Models: named ones win; otherwise Codex, model and effort picked by the learning router (test/router.test.js), or
  // Sonnet if Codex is missing.
  const picked = L.chooseModels("build a game");
  if (L.findCodex()) assert.ok(L.isCodex(picked.builder) && ["low", "medium", "high", "xhigh"].includes(picked.effort), "Codex, with an effort");
  else assert.equal(picked.builder, "sonnet");
  assert.deepEqual(L.chooseModels("x", { builder: "astra" }), L.findCodex() ? { planner: null, builder: "astra" } : { planner: null, builder: "sonnet" });
  assert.deepEqual(L.chooseModels("build a snake game", { builder: "sonnet" }), { planner: "sonnet", builder: "sonnet" });
  assert.deepEqual(L.chooseModels("delete the happy folder", { builder: "sonnet" }), { planner: null, builder: "sonnet" }, "no planning step for simple jobs");
  assert.deepEqual(L.chooseModels("x", { builder: "haiku" }), { planner: null, builder: "haiku" });
  // Pip only opens what a Codex job names when the task asked for it, inside your home folder, never Pip's folder,
  // and never programs that would run with your full rights.
  const home = os.homedir();
  const said = `Done.\nOPEN: ${home}\\Desktop\nOPEN: ${home}\\Desktop\\my personal\\package.json\nOPEN: C:\\Windows\\notepad.exe`;
  assert.deepEqual(L.openRequested("build it and open it", said), [path.join(home, "Desktop")]);
  assert.deepEqual(L.openRequested("build it", said), [], "nothing opens unless the task asked");
}

// 7c. Contact names survive typos (real misses: "mausaji" for "Aditya Mausaju").
{
  const idx = await import("../src/messages.js");
  idx.rememberChat({ id: "a1@c.us", name: "Aditya Mausaju", isGroup: false });
  idx.rememberChat({ id: "s1@c.us", name: "Shanvi", isGroup: false });
  assert.equal(idx.findChats("mausaji")[0]?.name, "Aditya Mausaju");
  assert.equal(idx.findChats("aditya mausaji")[0]?.name, "Aditya Mausaju");
  assert.equal(idx.findChats("shanvy")[0]?.name, "Shanvi");
  assert.equal(idx.findChats("aditya rai").length, 0, "no wrong person for a different surname");
  assert.equal(idx.suggestChats("aditya rai")[0]?.name, "Aditya Mausaju", "…but it's offered as a 'did you mean'");
  assert.equal(idx.findChats("sam").length, 0, "short names must match exactly");
}

// 8. Each request gets ONLY its own areas' answer format and instructions (no every-area format: that cost ~1,400
//    extra tokens a message). Checked on what handleMessage really sends.
{
  const cli = fs.readFileSync(new URL("../src/claude-cli.js", import.meta.url), "utf8");
  assert.match(cli, /DISABLE_PROMPT_CACHING/, "prompt cache is off for Pip's calls");
  assert.ok(!/WARM_SYSTEM|pip_instructions/.test(cli), "pre-started Claudes take the real per-area instructions as their system prompt");
  const sent = [];
  brain.__setAsk(async (system, prompt, schema, opts) => (sent.push({ system, schema, opts }), { message: "ok", need_skills: [] }));
  const noActions = new Proxy({}, { get: () => async () => "" });
  await brain.handleMessage("hi pip how are you", noActions);
  assert.deepEqual(Object.keys(sent[0].schema.properties).sort(), ["facts", "forget", "message", "need_skills", "remember"], "small talk gets the core format only");
  assert.ok(!/## Skill: /.test(sent[0].system), "small talk gets no area instructions");
  assert.equal(sent[0].opts?.warm, true, "plan requests use the pre-started Claudes");
  sent.length = 0;
  await brain.handleMessage("remind me to call mom tomorrow at 6pm", noActions);
  const keys = Object.keys(sent[0].schema.properties);
  assert.ok(keys.includes("add") && !keys.includes("drafts") && !keys.includes("laptop") && !keys.includes("mail_question"), "a reminder gets the tasks format only");
  assert.ok(/## Skill: tasks/.test(sent[0].system) && !/## Skill: (whatsapp|gmail|laptop)/.test(sent[0].system));
  brain.__setAsk(null);
}

console.log("All context-lane tests passed.");
