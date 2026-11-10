// Smoke test: everyday messages through Pip's real front door (route), offline. Claude is replaced by a stand-in
// that returns an empty plan, and WhatsApp isn't connected, so nothing is sent anywhere. Each message must get a
// normal reply: no crash, no "Something went wrong". Run: node test/smoke.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-smoke-"));
delete process.env.ANTHROPIC_API_KEY;
const store = await import("../src/store.js");
const brain = await import("../src/brain.js");
const { route } = await import("../src/commands.js");
const { status } = await import("../src/ctx.js");

const asked = [];
brain.__setAsk(async (system, prompt) => {
  asked.push(prompt);
  return { situation: null, message: "Okay!", add: [], update: [], complete: [], reopen: [], delete: [], drafts: [], edit_drafts: [], discard_drafts: [], send_drafts: [], laptop: [], remember: [], forget: [], need_skills: [], search: null, read_chat: null, find_file: null, mail_question: null, save_file: null, project: null };
});
status.whatsapp = "disconnected";

const messages = [
  "hi pip", "/help", "/doctor", "/tasks", "/drafts", "/memory", "/jobs", "/job", "/why", "/usage", "/projects",
  "check whatsapp", "anything new on whatsapp?", "did sam reply?", "what has mom sent me", "check again",
  "? deadline", "/search deadline", "/chat Sam", "/file lease", "send me the ml handout",
  "remind me in 10 min to stretch", "remind me to call mom at 6pm", "thanks",
  "yes", "no", "send it", "send #9", "discard #9", "/done 99", "/del 99", "/forget 99",
  "#5 use the blue one", "/stop 5", "/rerun 5", "/resume", "wrong", "👎", "wrong: I wanted the pdf",
  "it should be a pdf", "/cancel", "tell sam i'm late", "google the best laptops and tell me",
];
for (const text of messages) {
  let reply;
  try {
    reply = await route(text, "test");
  } catch (e) {
    assert.fail(`"${text}" crashed: ${e?.stack || e}`);
  }
  assert.equal(typeof reply, "string", `"${text}" gave no reply`);
  assert.ok(reply.trim().length, `"${text}" gave an empty reply`);
  assert.doesNotMatch(reply, /Something went wrong|TypeError|ReferenceError|undefined is not|is not a function/i, `"${text}" → ${reply.slice(0, 200)}`);
}

// Nothing was sent or started: no draft sent, no job, nothing pending a yes that you didn't ask for.
assert.ok(!store.loadDrafts().drafts.some((d) => d.status === "sent"), "nothing sent");
assert.ok(!(store.loadState().jobs || []).length, "no job started");
// Every prompt carries your words as the one instruction.
for (const p of asked) assert.equal((p.match(/<user_message>/g) || []).length, 1);

console.log(`All smoke tests passed (${messages.length} messages).`);
process.exit(0);
