// Checks that / commands are instant, even while an AI request is running. Run: node test/speed.test.js
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-speed-"));
delete process.env.ANTHROPIC_API_KEY;
const core = await import("../src/core.js");
const store = await import("../src/store.js");
store.rememberExchange("hi", "hello!", "terminal");

const t0 = Date.now();
const slow = core.ask("remind me to water the plants tomorrow at 9"); // goes to Claude (several seconds)
const timings = [];
for (const cmd of ["/tasks", "/doctor", "/usage", "? plants", "/memory", "/new", "/help"]) {
  const s = performance.now();
  await core.ask(cmd);
  timings.push(`${cmd}: ${(performance.now() - s).toFixed(1)} ms`);
}
console.log("While the AI request was running:\n  " + timings.join("\n  "));
await slow;
console.log(`(the AI request itself took ${Date.now() - t0} ms)`);
console.log("history after /new:", store.recentHistory(10).length <= 1 ? "cleared ✓" : "NOT cleared");
setTimeout(() => process.exit(0), 8000); // let the background summary finish
