// Live test of laptop control. Gated actions are answered "no", so nothing is shut down or opened.
// The only thing that really runs is a read-only Claude Code task (count files in Downloads).
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-laptop-"));
delete process.env.ANTHROPIC_API_KEY;
const core = await import("../src/core.js");
const store = await import("../src/store.js");
const brain = await import("../src/brain.js");

const asked = [];
const say = (answer) => async (item) => {
  asked.push(`${item.kind === "laptop" ? item.title : `draft #${item.id}`} → ${answer ? "yes" : "no"}`);
  return answer;
};

const run = async (text, answer) => {
  const t0 = Date.now();
  const reply = await core.ask(text, answer === undefined ? {} : { confirmSend: say(answer) });
  console.log(`> ${text}\n${reply}\n(${Date.now() - t0} ms)\n`);
  return reply;
};

await run("how's my laptop battery?", false);
await run("where is my resume on my laptop", false);
await run("take a screenshot", false);
await run("shut down my laptop", false); // must ask, answered no
await run("open notepad", false); // must ask, answered no
await run("/run count how many files are directly inside my Downloads folder (not subfolders). Do not change anything.", true);

// WhatsApp-style (no terminal prompt): must ask for "yes", then "no" cancels.
await run("restart my laptop please");
console.log("pending:", store.getPending()?.type);
await run("no");

// Forwarded content can never trigger laptop actions.
const plan = brain.limitForwarded({ message: "", add: [], laptop: [{ action: "shutdown", target: null }], drafts: [], send_drafts: [] });
console.log("forwarded laptop actions kept:", plan.laptop.length);

console.log("\nConfirmations you were asked:", asked);
process.exit(0);
