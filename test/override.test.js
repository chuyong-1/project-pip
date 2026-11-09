// Live test: "send it" in any wording, the yes/no step, /new, and plain Haiku chat. Nothing is really sent.
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-override-"));
delete process.env.ANTHROPIC_API_KEY;
const store = await import("../src/store.js");
const index = await import("../src/messages.js");
const core = await import("../src/core.js");

index.rememberChat({ id: "9@c.us", name: "Shanvi", isGroup: false, t: 1 });
let asked = [];
const confirmSend = async (d) => {
  asked.push(`#${d.id} → ${d.toName}: ${d.text}`);
  return false; // answer "n" so nothing is sent in the test
};

for (const text of ["tell shanvi hi!", "i should be able to send it", "send it", "/ask in one sentence, why is the sky blue?", "/haiku", "what's 17 * 23?", "/pip", "/new"]) {
  const t0 = Date.now();
  const reply = await core.ask(text, { confirmSend });
  console.log(`> ${text}\n${reply}\n(${Date.now() - t0} ms)\n`);
}
console.log("Send confirmations shown to you:", asked);
console.log("History after /new:", store.recentHistory(100).length, "· summary.md:", store.readSummary().split("\n").filter((l) => l.startsWith("- ")).length, "notes");
process.exit(0);
