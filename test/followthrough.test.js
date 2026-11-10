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
