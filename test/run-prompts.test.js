// What a laptop job is told (src/jobs/run.js plannerPrompt / builderPrompt), checked on the prompts themselves rather
// than on how the source reads. Offline: nothing runs. Run: node test/run-prompts.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-prompts-"));
const { plannerPrompt, builderPrompt } = await import("../src/jobs/run.js");
const { DANGER_RULES } = await import("../src/danger.js");
const { ONLY_OWNER, OWN_FOLDER } = await import("../src/seals.js");

const job = (extra = {}) => ({ id: 1, task: "make a snake game on the desktop and open it", children: new Set(), ...extra });

// Every prompt: the owner's task, only the owner gives instructions, the danger list, never Pip's own folder.
for (const p of [plannerPrompt(job()), builderPrompt(job(), "sol", null), builderPrompt(job(), "sonnet", "1. do it")]) {
  assert.match(p, /Task: make a snake game on the desktop and open it/);
  assert.ok(p.includes(ONLY_OWNER), "who gives instructions");
  assert.ok(p.includes(DANGER_RULES), "what still needs the owner");
  assert.ok(p.includes(OWN_FOLDER), "Pip's own folder is named as off limits");
  assert.match(p, /no access to the owner's WhatsApp, Gmail or the assistant's data/);
}
assert.match(plannerPrompt(job()), /You are the PLANNER[\s\S]*You can read files but not change anything/);
assert.match(builderPrompt(job(), "sonnet", "1. make index.html"), /Follow this plan \(written by the planner\):\n1\. make index\.html$/);

// Codex names results on OPEN: lines (it can't open windows); Claude Code opens them itself.
assert.match(builderPrompt(job(), "sol", null), /OPEN: C:\\full\\path/);
assert.match(builderPrompt(job(), "sol", null), /a step its sandbox blocks/);
assert.doesNotMatch(builderPrompt(job(), "sonnet", null), /OPEN: C:\\/);
assert.match(builderPrompt(job(), "sonnet", null), /Claude Code blocks/);

// Chrome: none unless the job has it; read-only unless the owner's words asked to act; never payment or WhatsApp Web.
assert.doesNotMatch(builderPrompt(job(), "sol", null), /^CHROME:/m);
const read = builderPrompt(job({ chrome: "read" }), "sol", null);
assert.match(read, /^CHROME:[\s\S]*READ-ONLY\. This job may only LOOK/m);
assert.match(read, /Gmail: you may read \(no drafts, replies or sends in this job\)/);
const act = builderPrompt(job({ chrome: "act" }), "sol", null);
assert.doesNotMatch(act, /READ-ONLY/);
assert.match(act, /Gmail: you may read, draft and reply or send what the owner asked for/);
for (const p of [read, act]) assert.match(p, /Never open payment, checkout, banking[\s\S]*Never open WhatsApp Web/);

// The screen: only when the job has it, naming only the apps allowed; never WhatsApp, banking, passwords.
assert.doesNotMatch(builderPrompt(job(), "sol", null), /^SCREEN:/m);
const screen = builderPrompt(job({ screen: ["claude"] }), "sol", null);
assert.match(screen, /^SCREEN:[\s\S]*allows only claude/m);
assert.match(screen, /never these: WhatsApp[\s\S]*Never type passwords/);

// A job may stop and ask with one QUESTION: line.
assert.match(builderPrompt(job(), "sol", null), /QUESTION: <one short, clear question>/);

console.log("run-prompts.test.js passed");
process.exit(0);
