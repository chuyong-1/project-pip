// Finishing what you asked, noticing mistakes, and spotting WhatsApp Web changes (2026-11-10). Offline: no AI.
// Run: node test/followthrough.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-follow-"));
const brain = await import("../src/brain.js");
const learning = await import("../src/learning.js");
const { checkPartsInPage, WA_PARTS } = await import("../src/wa.js");

const EMPTY = { message: "", add: [], update: [], complete: [], reopen: [], delete: [], drafts: [], edit_drafts: [], discard_drafts: [], send_drafts: [], laptop: [], remember: [], forget: [], search: null, read_chat: null, find_file: null, mail_question: null, save_file: null, project: null };
function recorder() {
  const laptop = [];
  return { laptop, actions: { laptop: async (action, target, opts = {}) => (laptop.push({ action, target, ...opts }), ""), draft: () => "", requestSend: async () => "" } };
}

// 1. "make X, open it and take a screenshot": the job takes the screenshot when it's done; no screenshot right now.
{
  const r = recorder();
  const plan = { ...EMPTY, laptop: [{ action: "task", target: "Make a tic tac toe game on the Desktop and open it" }, { action: "screenshot", target: "" }] };
  const reply = await brain.applyPlan(plan, r.actions, "Make a tic tac toe game And open it and take a screenshot");
  assert.deepEqual(r.laptop.map((l) => l.action), ["task"], "no screenshot of the empty screen");
  assert.equal(r.laptop[0].screenshot, true);
  assert.match(reply, /screenshot when it's done/);
}
{
  const r = recorder();
  await brain.applyPlan({ ...EMPTY, laptop: [{ action: "screenshot", target: "" }] }, r.actions, "take a screenshot");
  assert.deepEqual(r.laptop.map((l) => l.action), ["screenshot"], "a plain screenshot still happens now");
  const r2 = recorder();
  await brain.applyPlan({ ...EMPTY, laptop: [{ action: "task", target: "organise my downloads" }] }, r2.actions, "organise my downloads");
  assert.ok(!r2.laptop[0].screenshot, "no screenshot unless you asked");
}

// 1b. Typing into a terminal (real miss 2026-12-04, job #30): no job can, so Pip says so now and starts none.
{
  const { wantsTerminalTyping } = await import("../src/intent.js");
  for (const t of ["on cmd type claude", "type claude in cmd", "open cmd and type claude", "open powershell and type npm test", "in the terminal type git status", "write dir into the command prompt", "type claude on the open cmd window"]) assert.ok(wantsTerminalTyping(t), `terminal typing: ${t}`);
  for (const t of ["open cmd", "mute the volume using a powershell command", "how do i open claude cli?", "type my essay in word", "make a tic tac toe game", "run npm test in my project", "what type of shell is cmd"]) assert.ok(!wantsTerminalTyping(t), `not terminal typing: ${t}`);
  assert.ok(wantsTerminalTyping("open cmd and press claude"), "'press' counts as typing (real miss 2026-12-04, job #31)");
  // The job text Claude writes: it words its way around the owner's (jobs #31 and #32, 2026-12-04).
  const { jobTypesInTerminal } = await import("../src/intent.js");
  for (const t of [
    "On this Windows 11 laptop, open a new visible Command Prompt window that runs the Claude CLI right away, without needing keyboard typing. For example run: start \"\" cmd.exe /k claude",
    "Wait for the Command Prompt window that runs the Claude CLI (opened by job #31) to appear and show Claude's startup prompt. Then focus that window and type 'yes' and press Enter, for example with PowerShell: use WScript.Shell AppActivate on the window and SendKeys 'yes{ENTER}'.",
    "Bring up the Claude window and type yes",
  ]) assert.ok(jobTypesInTerminal(t), `job types into a terminal: ${t.slice(0, 60)}`);
  for (const t of [
    "On this Windows 11 laptop, mute the system speaker volume so no sound plays. Use a PowerShell command or the Windows audio API (for example, send the volume-mute key press to the system).",
    "Make a tic tac toe game on the Desktop and open it",
    "Use PowerShell to list the 10 biggest files in Downloads",
  ]) assert.ok(!jobTypesInTerminal(t), `ordinary job: ${t.slice(0, 60)}`);
  assert.ok(!jobTypesInTerminal("Focus the Claude desktop app window and type hello", { screen: ["claude"] }), "screen control for a named app may type");
  const r4 = recorder();
  await brain.applyPlan({ ...EMPTY, laptop: [{ action: "task", target: "Focus the Claude desktop app window and type hello in the chat box" }] }, r4.actions, "open the claude desktop app and type hello");
  assert.deepEqual(r4.laptop.map((l) => l.action), ["task"], "a screen job in a named app still runs");
  const r3 = recorder();
  await brain.applyPlan({ ...EMPTY, laptop: [{ action: "task", target: "Focus the Claude CLI window and type 'yes' and press Enter with SendKeys." }] }, r3.actions, "and type yes after it shows up");
  assert.deepEqual(r3.laptop, [], "a follow-up without a terminal word is caught from the job text");
  const r = recorder();
  const reply = await brain.applyPlan({ ...EMPTY, message: "On it 🚀 I'll type *claude* into the Command Prompt.", laptop: [{ action: "task", target: "In the open cmd window, type claude and press Enter." }] }, r.actions, "on cmd type claude");
  assert.deepEqual(r.laptop, [], "no job started");
  assert.match(reply, /can't type into a terminal/);
  assert.ok(!/I'll type/.test(reply), "no promise to type");
  const r2 = recorder();
  await brain.applyPlan({ ...EMPTY, laptop: [{ action: "open", target: "cmd" }, { action: "task", target: "Type claude in the Command Prompt window and press Enter" }] }, r2.actions, "open cmd and put claude there");
  assert.deepEqual(r2.laptop.map((l) => l.action), ["open"], "opening cmd still works; the typing job is caught from its own text");
}

// 1b. "Let Sam know I'm late" with two Sams: only the question, no "Telling Sam…" before it (Matrix, 2026-12-07).
{
  const ask = "🤔 Which “Sam” do you mean?\n1) Sam Lee\n2) Sam Ortiz";
  const actions = { draft: async () => ask, requestSend: async () => "" };
  for (const message of ["Telling Sam you'll be late 👍", "Letting Sam know now.", "Sending it to Sam!", "Drafted it for Sam."]) {
    const reply = await brain.applyPlan({ ...EMPTY, message, drafts: [{ to: "Sam", text: "I'm running late" }] }, actions, "let sam know im late");
    assert.equal(reply, ask, message);
  }
  // A line about something else stays, and so does the line when nothing had to be asked.
  const other = await brain.applyPlan({ ...EMPTY, message: "Your dentist is at 3.", drafts: [{ to: "Sam", text: "late" }] }, actions, "let sam know");
  assert.match(other, /dentist/);
  const sure = await brain.applyPlan({ ...EMPTY, message: "Telling Sam now.", drafts: [{ to: "Sam", text: "late" }] }, { draft: async () => "📝 Draft #1 to Sam Lee", requestSend: async () => "" }, "let sam know");
  assert.match(sure, /^Telling Sam now\./);
}

// 2. Likely mistakes, noticed from what you say next.
const now = Date.now();
const prev = (answer, extra = {}) => ({ ts: now - 30_000, via: "claude", you: "x", answer, ...extra });
const lm = (text, p, opts = {}) => learning.likelyMistake(text, p, { now, ...opts });
assert.equal(lm("it should be a pdf", prev("Sent aim3140.png")), "you corrected it");
assert.equal(lm("no i meant Ling", prev("Draft to Lin")), "you corrected it");
assert.equal(lm("Use chrome", prev("I can't search the web myself")), "you corrected it");
assert.equal(lm("pull ml handout from whatsapp", prev("💻 No file on the laptop matching “machine learning”.")), "it failed and you tried again");
assert.equal(lm("no", prev("📤 Send draft #3?"), { pending: { type: "confirm_send" } }), null, "an answer to Pip's question isn't a correction");
assert.equal(lm("it should be a pdf", { ...prev("x"), ts: now - 10 * 60_000 }), null, "too long after");
assert.equal(lm("remind me to call mom at 6pm", prev("📝 Draft #3 to Ling")), null, "a new request isn't a correction");
assert.equal(lm("wrong: I wanted the pdf", prev("x")), null, "your own 👎/wrong is saved by the feedback command instead");
assert.equal(lm("no", prev("📤 Sent draft #7", { via: "command" })), null);
const t = learning.addTrace({ via: "claude", you: "pull up machine learning", answer: "No file on the laptop", did: [] });
assert.ok(learning.addFeedback(t, "noticed", { auto: true }));
assert.equal(learning.addFeedback(t, "noticed again", { auto: true }), null, "the same answer is kept once");
assert.equal(learning.listFeedback()[0].auto, true);

// 3. WhatsApp Web's hidden parts: a missing one is named.
globalThis.window = {
  require: (m) => {
    if (m === "WAWebDownloadManager") throw new Error("not found");
    return { Chat: {}, Msg: {}, loadEarlierMsgs() {}, getMaybeMePnUser() {}, getMaybeMeLidUser() {} };
  },
  WWebJS: { processMediaData() {} },
};
assert.deepEqual(checkPartsInPage(Object.keys(WA_PARTS)), ["WAWebDownloadManager.downloadManager.downloadAndMaybeDecrypt"]);
globalThis.window.WWebJS = {};
assert.ok(checkPartsInPage(Object.keys(WA_PARTS)).includes("WWebJS.processMediaData"));
delete globalThis.window;

console.log("All follow-through tests passed.");
