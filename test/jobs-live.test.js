// Live test of laptop jobs (uses a little of your Claude plan). Run: node test/jobs-live.test.js
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-jobs-"));
delete process.env.ANTHROPIC_API_KEY;
const core = await import("../src/core.js");
const laptop = await import("../src/laptop.js");

const asked = [];
const no = async (item) => (asked.push(item.title), false);

// 1 + 2: does Pip pick up the models only when you name them? (answered "no", so nothing runs)
await core.ask('open a folder on desktop called "mario", make a game similar to mario pixelated, use opus for planning sonnet for implementing the code and run it', { confirmSend: no });
await core.ask("make a tiny to-do web app in a folder called todo on my desktop", { confirmSend: no });
console.log("Confirmations you'd be asked:\n - " + asked.join("\n - "));

// 3: a real two-step job (Haiku plans read-only, Haiku builds) on a throwaway folder
const dir = path.join(os.homedir(), "Desktop", "pip-job-test");
const job = { id: 99, task: `Create a folder called pip-job-test on my Desktop (${dir}) containing hello.txt with the text: hi from Pip`, planner: "haiku", builder: "haiku", children: new Set() };
const t0 = Date.now();
const updates = [];
const result = await laptop.runJob(job, (u) => updates.push(u));
console.log(`\nUpdate: ${updates[0]?.split("\n")[0]}\n${result}\n(${Math.round((Date.now() - t0) / 1000)} s)`);
console.log("File created:", fs.existsSync(path.join(dir, "hello.txt")) ? `yes → "${fs.readFileSync(path.join(dir, "hello.txt"), "utf8").trim()}"` : "NO");
fs.rmSync(dir, { recursive: true, force: true });
console.log("Test folder removed.");
process.exit(0);
