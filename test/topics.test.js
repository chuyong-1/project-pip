// Topics in your one self-chat (owner's choice, 2026-11-11: "Topic tags in one chat") and /clear for every tab
// ("make sure we have option to clear the history of everything of the tabs in pip, not just the screen").
// Offline, made-up data. Run: node test/topics.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-topics-"));
const store = await import("../src/store.js");
const tp = await import("../src/topics.js");
const { route, command, skipsQueue, isInstant } = await import("../src/commands.js");
const { clearPlan } = await import("../src/clear.js");
const { core } = await import("../src/ctx.js");
const { lines: logLines } = await import("../src/console-capture.js");

// 1. What counts as a topic tag ("#5 answer" is a job's question, not a topic).
assert.deepEqual(tp.splitTopic("#Study what's due?"), { topic: "study", rest: "what's due?" });
assert.deepEqual(tp.splitTopic("#study"), { topic: "study", rest: "" });
assert.deepEqual(tp.splitTopic("#main"), { topic: "main", rest: "" });
assert.deepEqual(tp.splitTopic("#general hi"), { topic: "main", rest: "hi" });
assert.equal(tp.splitTopic("#5 use the blue one").topic, null);
assert.equal(tp.splitTopic("remind me #later").topic, null, "only at the start");
assert.equal(tp.splitTopic("#a hi").topic, null, "at least 2 letters");

// 2. Switching keeps each topic's conversation apart; your tasks are shared.
store.rememberExchange("hello main", "hi!", "terminal", "pip", null, []);
let r = await route("#study", "terminal");
assert.match(r, /New topic \*#study\*/);
assert.equal(tp.currentTopic(), "study");
assert.equal(store.recentHistory(10).length, 0, "a new topic starts empty");
store.rememberExchange("study question", "study answer", "terminal", "pip", null, []);
r = await route("#main", "terminal");
assert.match(r, /Back to the main conversation \(1 earlier message\)/);
assert.deepEqual(store.recentHistory(10).map((h) => h.you), ["hello main"]);
r = await route("#study", "terminal");
assert.match(r, /Back in \*#study\* \(1 earlier message\)/);
assert.deepEqual(store.recentHistory(10).map((h) => h.you), ["study question"]);
assert.match(await route("#study", "terminal"), /already in #study/);

// 3. "#study <message>": switches, answers there, and the reply says which topic.
r = await route("#study /tasks", "terminal");
assert.match(r, /^🏷️ _#study_\n\*Open tasks\*/);
r = await route("#main /tasks", "terminal");
assert.doesNotMatch(r, /🏷️/, "no label in the main conversation");
assert.equal(skipsQueue("#study did ling reply?"), false, "a topic switch keeps its place in line");

// 4. An answer still lands in the topic it was asked in, even if you switched meanwhile.
assert.equal(tp.currentTopic(), "main");
store.rememberExchange("late question", "late answer", "whatsapp", "pip", null, [], "study");
assert.ok(!store.recentHistory(10).some((h) => h.you === "late question"), "not in main");
await route("#study", "terminal");
assert.ok(store.recentHistory(10).some((h) => h.you === "late question"), "in #study");

// 5. /topics lists them; /topics drop removes one (never the one you're in, never main).
let t = await command("/topics");
assert.match(t, /▶ #study · 2 messages \(you're here\)/);
assert.match(t, /• main · 1 message/);
assert.ok(isInstant("/topics"));
await route("#work", "terminal");
await route("#main", "terminal");
assert.match(await command("/topics drop work"), /Removed #work/);
assert.match(await command("/topics drop main"), /can't be removed/);
await route("#study", "terminal");
assert.match(await command("/topics drop study"), /Switch away first/);
await route("#main", "terminal");

// 6. /clear: shows what goes, asks first, keeps open things, clears every topic's chat (saved for /resume first).
const [open, finished] = store.addTasks([{ title: "Open one" }, { title: "Done one" }]);
store.setDone([finished.id], true);
const waitingDraft = store.addDraft({ chatId: "sam@c.us", toName: "Sam", text: "hi" });
const old = store.addDraft({ chatId: "mia@c.us", toName: "Mia", text: "bye" });
store.finishDraft(old.id, "sent");
store.recordJob({ id: 1, task: "old job", state: "done" });
store.recordJob({ id: 2, task: "waiting job", state: "waiting for your answer" });
logLines.push("12:00:00  something happened");
store.addNotice("reminder", "old reminder");
const plan = clearPlan();
assert.deepEqual(plan.map((p) => p.key), ["chat", "tasks", "drafts", "jobs", "log"]);
assert.match(plan[0].line, /3 messages in 2 topics/);

r = await command("/clear");
assert.match(r, /Clear these\?\*\n💬 Chat: 3 messages in 2 topics/);
assert.match(r, /Stays: open tasks, waiting drafts, your memory/);
assert.equal(store.getPending().type, "confirm_clear");
assert.equal(store.loadTasks().tasks.length, 2, "nothing cleared before your yes");
assert.match(await command("no"), /kept everything/);
assert.equal(store.loadTasks().tasks.length, 2);

await command("/clear");
r = await command("yes");
assert.match(r, /🧹 Cleared: 💬 3 chat messages · ✅ 1 done task · 📝 1 old draft · 🛠️ 1 finished job · 📜 \d+ log lines/);
assert.deepEqual(store.loadTasks().tasks.map((x) => x.id), [open.id], "open tasks stay");
assert.deepEqual(store.loadDrafts().drafts.map((d) => d.id), [waitingDraft.id], "waiting drafts stay");
assert.deepEqual(store.recentJobs().map((j) => j.id), [2], "a job waiting for you stays");
assert.equal(store.recentHistory(10).length, 0);
assert.equal((store.loadState().topics.study.history || []).length, 0, "every topic's chat");
assert.ok("study" in store.loadState().topics, "the topic itself stays");
assert.equal(logLines.length, 0);
assert.ok(store.listSessions(10).length >= 1, "the chat was saved for /resume first");

// /clear one thing; /clear saved (the saved conversations); nothing to clear.
await command("/clear saved");
assert.match(store.getPending().prompt, /Saved conversations: \d+ \(\*can't be undone\*/);
assert.match(await command("yes"), /saved conversation/);
assert.equal(store.listSessions(10).length, 0);
assert.match(await command("/clear done tasks"), /Nothing to clear there/, "finished ones only: none left");
// /clear tasks: every task, open ones too (owner's request, 2026-11-12), after a yes.
store.addTasks([{ title: "second open one" }]);
r = await command("/clear tasks");
assert.match(r, /all 2 tasks\* \(2 open, 0 done\)/);
assert.doesNotMatch(r, /Stays: open tasks/);
assert.equal(store.loadTasks().tasks.length, 2, "nothing removed before your yes");
assert.match(await command("yes"), /🧹 Cleared: ✅ 2 tasks/);
assert.equal(store.loadTasks().tasks.length, 0);
// /remove task N: one (or a few) at once, no question; a wrong number says so.
const [t1, t2, t3] = store.addTasks([{ title: "buy milk" }, { title: "call mum" }, { title: "pay rent" }]);
assert.equal(await command(`/remove task ${t1.id}`), `🗑️ Removed: #${t1.id} buy milk`);
r = await command(`/remove tasks ${t2.id}, ${t3.id} and 99`);
assert.match(r, new RegExp(`Removed: #${t2.id} call mum\\n🗑️ Removed: #${t3.id} pay rent\\n⚠️ No task #99\\.`));
assert.equal(store.loadTasks().tasks.length, 0);
assert.match(await command("/remove task"), /Which one\? \*\/remove task 3\*/);
assert.match(await command("/del 42"), /No task #42/);
// In words: the same yes/no question (never straight to the AI, which once "remembered" to wipe them on its own).
store.addTasks([{ title: "keep me" }]);
for (const phrase of ["clear the tasks", "remove all my tasks", "Delete all tasks please"]) {
  assert.match(await command(phrase), /Clear these\?\*\n✅ Tasks: \*all 1 task\*/, phrase);
  assert.match(await command("no"), /kept everything/);
}
assert.equal(store.loadTasks().tasks.length, 1);
assert.doesNotMatch(String(await command("clear the task")), /Clear these/, "one task, unnamed: not a wipe");
assert.match(await command("/clear banana"), /I can clear: chat, tasks, drafts, jobs, log, apps, saved, graph or whatsapp/);

// A question waiting behind /clear is kept (clearing the chat doesn't drop it).
store.setPending(null);
store.rememberExchange("x", "y", "terminal", "pip", null, []);
await command("/clear chat");
store.askPending({ question: "Which Sam? Options: 1) Sam Lee", prompt: "🤔 Which Sam?" });
r = await command("yes");
assert.match(r, /Cleared: 💬 1 chat message[\s\S]*Which Sam/);
assert.equal(store.getPending()?.prompt, "🤔 Which Sam?");

// /clean: wipes the chat at once (no question), says so, saves it for /resume, and leaves tasks alone.
store.addTasks([{ title: "stays" }]);
const tasksBefore = store.loadTasks().tasks.length;
let cleared = 0;
core.on("cleared", (keys) => keys.includes("chat") && cleared++);
assert.match(await command("/clean"), /nothing saved/);
assert.equal(cleared, 1, "the screen is cleared even when nothing is stored");
store.rememberExchange("hello", "hi", "terminal", "pip", null, []);
r = await command("/clean");
assert.match(r, /Chat cleared: 1 message/);
assert.equal(store.recentHistory(10).length, 0);
assert.equal(store.loadTasks().tasks.length, tasksBefore);

console.log("topic and clear tests passed");
