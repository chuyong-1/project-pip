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

// 1. Every skill file loads, and the four areas exist.
assert.deepEqual(LANES.sort(), ["gmail", "laptop", "tasks", "whatsapp"]);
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
assert.ok(pickLanes("yes", { pendingLane: "laptop" }).includes("laptop"), "an answer goes to the question's area");
assert.ok(pickLanes("ping sam about it", { chatNamed: true }).includes("whatsapp"), "naming a chat brings WhatsApp");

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
assert.deepEqual(Object.keys(brain.schemaFor(["gmail"]).properties).sort(), ["forget", "mail_question", "message", "need_skills", "remember"]);

// 6. Email answers and document text never stay in Claude's copy of the conversation.
const mail = privateBlock('an email answer about "rahul"', "📧 Rahul wrote: SECRET-EMAIL-BODY");
assert.ok(!forAi(mail).includes("SECRET-EMAIL-BODY"));

// 7. Laptop jobs: no connectors (Gmail) and no access to Pip's data or WhatsApp login.
assert.match(fs.readFileSync(new URL("../src/laptop.js", import.meta.url), "utf8"), /"--strict-mcp-config", "--settings", JOB_SETTINGS/);
const deny = JSON.parse(JOB_SETTINGS).permissions.deny;
assert.ok(deny.some((r) => /^Read\(\/\/c\/Users\/.*my personal\/data\/\*\*\)$/.test(r)), "jobs can't read Pip's data");
assert.ok(deny.some((r) => r.includes(".wwebjs_auth")), "jobs can't read the WhatsApp login");

console.log("All context-lane tests passed.");
