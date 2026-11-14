// Fast path: what code answers instantly, and — just as important — what it must leave to Claude. No AI calls.
// Run: node test/fastpath.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-fast-"));
const { parseFast, parseReminder } = await import("../src/fastpath.js");

const kind = (t) => parseFast(t)?.kind || null;
// Recognised instantly
assert.deepEqual(parseFast("did ling reply?"), { kind: "read_chat", name: "ling" });
assert.deepEqual(parseFast("has mom texted me back yet"), { kind: "read_chat", name: "mom" });
assert.deepEqual(parseFast("what has Shanvi sent me recently?"), { kind: "read_chat", name: "Shanvi" });
assert.deepEqual(parseFast("any new messages from sam"), { kind: "read_chat", name: "sam" });
assert.deepEqual(parseFast("did she reply?"), { kind: "read_chat", name: null });
assert.equal(parseFast("are you sure? check again").again, true);
assert.equal(kind("take a screenshot"), "laptop");
assert.equal(parseFast("screenshot please").action, "screenshot");
assert.equal(parseFast("how's my battery?").action, "status");
assert.equal(parseFast("lock my laptop").action, "lock");
assert.equal(kind("any new emails?"), "mail");
assert.equal(kind("thanks pip"), "thanks");
// Typos from real use (2026-11-11): instant, not a 3–11 s trip to the AI.
for (const t of ["Take a screnshot", "Take a acreenshot", "Take a acrenshot", "take a sreenshot", "screenshoot pls"]) assert.equal(parseFast(t)?.action, "screenshot", t);
for (const t of ["staus", "battry", "laptop staus?"]) assert.equal(parseFast(t)?.action, "status", t);
// "What's the status" while a job runs (real use, 2026-11-10): the jobs, instantly (fastPath only answers when there
// are jobs; otherwise Claude works out what was meant).
for (const t of ["Whats the status", "what's the status?", "is it done yet?", "any progress?", "job status"]) assert.equal(kind(t), "jobs", t);
assert.equal(kind("how's the job going"), "update_on", "names the job: straight to it (src/activity.js)");
assert.equal(kind("status"), "laptop", "plain status is still the laptop's");
for (const t of ["statue", "Text screnshot to Ling", "what is the screnshot"]) assert.notEqual(parseFast(t)?.kind, "laptop", `not a laptop action: "${t}"`);

// Left to Claude (too open, ambiguous, or more than one request)
for (const t of [
  "ok", "👍", "great", // often a yes to Pip's question
  "give her a smirk reply", "tell sam i'm late", "take a screenshot and send it to ling",
  "did ling reply? also remind me to call mom", "what did sam say about the deposit and the rent?",
  "remind me to call mom at 6", // 6am or 6pm? Claude asks
  "remind me about the meeting tomorrow", // no time
  "remind me to submit assignment 3", // "3" is not a time
  "/screenshot", "lock in, we have exams",
]) assert.equal(parseFast(t), null, `should go to Claude: "${t}"`);

// Reminder times (fixed "now": Monday 2026-11-09 16:00)
const now = new Date(2026, 10, 9, 16, 0);
const at = (t) => {
  const r = parseReminder(t, now);
  return r && `${r.title} @ ${r.at.getDate()}/${r.at.getMonth() + 1} ${String(r.at.getHours()).padStart(2, "0")}:${String(r.at.getMinutes()).padStart(2, "0")}`;
};
assert.equal(at("remind me to call mom at 6pm"), "Call mom @ 9/11 18:00");
assert.equal(at("remind me to call mom tomorrow at 6:30 pm"), "Call mom @ 10/11 18:30");
assert.equal(at("remind me at 9am to go to the gym"), "Go to the gym @ 10/11 09:00"); // 9am already passed today
assert.equal(at("remind me in 10 min to stretch"), "Stretch @ 9/11 16:10");
assert.equal(at("remind me to drink water in 2 hours"), "Drink water @ 9/11 18:00");
assert.equal(at("remind me to take out the trash tonight at 9"), "Take out the trash @ 9/11 21:00");
assert.equal(at("remind me to pay rent 18:00"), "Pay rent @ 9/11 18:00");
assert.equal(at("remind me to call mom today at 9am"), null, "today 9am already passed: Claude asks");

// Through the real command path: a reminder is saved instantly and filed under "tasks"; an unknown name goes to Claude.
{
  const store = await import("../src/store.js");
  const { fastPath } = await import("../src/commands.js");
  const t0 = Date.now();
  const reply = await fastPath("remind me in 10 min to stretch", "test");
  assert.match(reply, /Stretch/);
  assert.ok(Date.now() - t0 < 200, "instant");
  assert.ok(store.loadTasks().tasks.some((t) => t.title === "Stretch" && t.remind_at));
  assert.deepEqual(store.recentHistory(1)[0].lanes, ["tasks"]);
  assert.equal(await fastPath("did zzqx reply?", "test"), null, "not a chat: Claude handles it");
  store.setPending({ question: "Send draft #1? (waiting for yes/no)", type: "confirm_send", draftId: 1 });
  assert.equal(await fastPath("thanks", "test"), null, "while Pip waits for an answer, nothing is short-circuited");
  store.setPending(null);
}

// "Open X in VS Code" (real miss, 2026-11-13: 29 s of AI planning). Parsed by code; the yes-gate still applies.
assert.deepEqual(parseFast("Open the folder os on downloads on vs code"), { kind: "open_vscode", query: "os" });
assert.deepEqual(parseFast("open pixelscrive in vscode"), { kind: "open_vscode", query: "pixelscrive" });
assert.deepEqual(parseFast("open the project freight ai in VS Code"), { kind: "open_vscode", query: "freight ai" });
assert.deepEqual(parseFast("open banao from my desktop in code"), { kind: "open_vscode", query: "banao" });
assert.equal(parseFast("open youtube.com in chrome"), null, "not VS Code: Claude handles it");
assert.equal(parseFast("open the file I sent you yesterday about the exam in vscode"), null, "long: Claude handles it");

console.log("All fast-path tests passed.");
