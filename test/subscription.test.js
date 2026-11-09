// Live test of the AI through your Claude subscription (uses a little of your plan). Run: node test/subscription.test.js
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-live-"));
delete process.env.ANTHROPIC_API_KEY;
const { handleMessage } = await import("../src/brain.js");
const store = await import("../src/store.js");

const actions = {
  draft: (to, text) => `[draft to ${to}] ${text}`,
  search: (q) => `[search] ${q}`,
  findFile: async (name) => `[file] ${name}`,
};

for (const text of [
  "dentist thursday 3pm, buy milk, and finish the report by friday",
  "got the milk",
  "tell Sam I'll be 10 minutes late",
  "what did Mia say about the deposit?",
  "send me the lease pdf",
]) {
  const t0 = Date.now();
  console.log(`> ${text}\n${await handleMessage(text, actions)}\n--- ${Date.now() - t0} ms\n`);
}
console.log("Open tasks:\n" + store.taskListText(store.openTasks()));
