// Several laptop things at once, and "updates every N minutes" (owner's request, 2026-11-11). Offline: no AI, no jobs
// are really started. Run: node test/parallel.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-parallel-"));
delete process.env.LAPTOP_MAX_JOBS;
const { updatesEvery } = await import("../src/job-progress.js");
const brain = await import("../src/brain.js");
const control = await import("../src/laptop-control.js");

// 1. "updates every N minutes", read from your words.
for (const [text, want] of [
  ["complete the project and give me updates every 10 minutes", 10],
  ["finish it, update me every 5 min", 5],
  ["build the site and send progress every half hour", 30],
  ["carry on with pixelscrive and report every hour", 60],
  ["do it and ping me every 2 hours", 120],
  ["har 15 min update do", 15],
  ["make it, updates every 500 minutes", 120], // capped
  ["status every 1 minute please", 1],
]) assert.equal(updatesEvery(text), want, text);
for (const text of ["make a snake game", "remind me every 10 minutes to drink water", "gym every monday 7am", "back up my files every 30 minutes", "give me updates"]) {
  assert.equal(updatesEvery(text), null, text);
}

// 2. Your words reach the job: a laptop task and a project both get updateEvery; a plain request gets none.
const EMPTY = { message: "", add: [], update: [], complete: [], reopen: [], delete: [], drafts: [], edit_drafts: [], discard_drafts: [], send_drafts: [], laptop: [], remember: [], forget: [], search: null, read_chat: null, find_file: null, mail_question: null, save_file: null, project: null };
function recorder() {
  const did = { laptop: [], project: [] };
  return { did, actions: { laptop: async (action, target, opts = {}) => (did.laptop.push({ action, target, ...opts }), ""), project: async (p) => (did.project.push(p), ""), draft: () => "", requestSend: async () => "" } };
}
{
  const said = "open youtube, and also complete the project and give me updates every 10 minutes";
  const r = recorder();
  await brain.applyPlan({ ...EMPTY, laptop: [{ action: "open", target: "https://youtube.com" }, { action: "task", target: "organise downloads" }], project: { action: "continue", query: "study planner", instruction: "finish it" } }, r.actions, said);
  assert.equal(r.did.laptop.length, 2, "both laptop things are asked for, side by side");
  assert.equal(r.did.laptop[0].updateEvery, undefined, "opening a site has no updates");
  assert.equal(r.did.laptop[1].updateEvery, 10);
  assert.equal(r.did.project[0].updateEvery, 10);
  const r2 = recorder();
  await brain.applyPlan({ ...EMPTY, laptop: [{ action: "task", target: "organise downloads" }], project: { action: "continue", query: "x", instruction: "y" } }, r2.actions, "organise my downloads and carry on with x");
  assert.equal(r2.did.laptop[0].updateEvery, undefined);
  assert.equal(r2.did.project[0].updateEvery, undefined);
}

// 3. What you're asked to confirm says so, and the update text reads well.
assert.match(control.describeLaptop("task", "organise downloads", { updateEvery: 10 }), /updates every 10 min\): “organise downloads”/);
assert.doesNotMatch(control.describeLaptop("task", "organise downloads", {}), /updates every/);
assert.match(control.describeLaptop("project", "carry on with x: finish it", { builder: "sol", project: { updateEvery: 10 } }), /updates every 10 min\)/);
const job = { id: 7, updateEvery: 10, started: Date.now() - 20 * 60000, state: "building", progress: { line: () => "▓▓▓▓░░░░░░ ~40% · writing snake.js · 20 min" } };
let kept = null;
const first = control.timedUpdate(job, null, (l) => (kept = l));
assert.match(first, /Job #7\* · 20 min \(update every 10 min\)\n▓▓▓▓░░░░░░ ~40% · writing snake\.js$/);
assert.match(control.timedUpdate(job, kept), /Still on the same step/);
assert.match(control.timedUpdate({ ...job, progress: null }, null), /\nbuilding$/, "before the first progress, the job's state");

// 4. Three jobs can work at once (LAPTOP_MAX_JOBS changes it).
assert.equal(control.MAX_JOBS, 3);

console.log("All parallel-jobs tests passed.");
process.exit(0);
