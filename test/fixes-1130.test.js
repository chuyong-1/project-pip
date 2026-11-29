// Fixes from the 2026-11-30 bug sweep. Offline: no AI, no WhatsApp. Run: node test/fixes-1130.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

// A pretend home with one Claude Code project in it, so "open … in VS Code" has something real to find.
// Not under the system temp folder: Pip ignores projects in \Temp\ (NOT_A_PROJECT). Removed when the test ends.
const home = fs.mkdtempSync(path.join(path.dirname(fileURLToPath(import.meta.url)), ".home-"));
process.on("exit", () => fs.rmSync(home, { recursive: true, force: true }));
const proj = path.join(home, "Downloads", "os");
fs.mkdirSync(proj, { recursive: true });
const sessions = path.join(home, ".claude", "projects", proj.replace(/[^A-Za-z0-9]/g, "-"));
fs.mkdirSync(sessions, { recursive: true });
fs.writeFileSync(path.join(sessions, "s1.jsonl"), JSON.stringify({ type: "user", cwd: proj, message: { content: "make an os" } }) + "\n");
process.env.USERPROFILE = home;
process.env.HOME = home;
process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-fixes-"));

const store = await import("../src/store.js");
const { projectAction } = await import("../src/laptop-control.js");
const learning = await import("../src/learning.js");
const review = await import("../src/review.js");

// 1. "open the os folder in vs code" opens it (after your yes); it used to start a status check instead.
{
  store.setPending(null);
  const reply = await projectAction({ action: "open", query: "os" }, {});
  assert.doesNotMatch(reply, /Checking/, "no status check");
  const p = store.getPending();
  assert.ok(p, "it asks for your yes");
  assert.match(JSON.stringify(p), /vscode/i, "the yes is for opening VS Code");
  assert.match(JSON.stringify(p).replace(/\\\\/g, "\\"), new RegExp(proj.replace(/[\\]/g, "\\\\")), "on that project's folder");
  store.setPending(null);
}

// 2. Passing on a job's news isn't Pip's mistake, even when the job's report says "couldn't".
{
  const now = Date.now();
  const prev = (answer) => ({ ts: now - 30_000, via: "claude", you: "hey give me a status", answer });
  const jobNews = "Here's the latest 👀 Job #25 is waiting on you. Claude's computer-use access isn't approved yet, so it couldn't read the page.";
  assert.equal(learning.likelyMistake("status of my laptop", prev(jobNews), { now }), null);
  assert.equal(learning.likelyMistake("pull ml handout from whatsapp", prev("💻 No file on the laptop matching “ml”."), { now }), "it failed and you tried again", "a real miss still counts");
  const traces = [
    { ts: now - 1000, via: "claude", you: "status?", answer: jobNews, did: [] },
    { ts: now - 2000, via: "claude", you: "find my resume", answer: "I couldn't find it", did: [] },
  ];
  const misses = review.findMisses(traces, { since: 0 });
  assert.deepEqual(misses.map((m) => m.trace.you), ["find my resume"], "the nightly review skips job news too");
}

// 3. WhatsApp's browser starts without QUIC (141 failed starts with ERR_QUIC_PROTOCOL_ERROR, 2026-11-24..27).
assert.match(fs.readFileSync(new URL("../src/core.js", import.meta.url), "utf8"), /"--disable-quic"/);

// 4. The chat index log shows counts only, never a sample of someone's message.
assert.doesNotMatch(fs.readFileSync(new URL("../src/wa.js", import.meta.url), "utf8"), /Sample: \$\{/);

console.log("fixes-1130: all passed");
