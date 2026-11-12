// What's going on (src/activity.js), cleaning the Dev tab (src/clear.js) and your exact words reaching a self-fix.
// Offline. Run: node test/activity.test.js
import assert from "assert";
import fs from "fs";
import os from "os";
import path from "path";

process.env.ASSISTANT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "assistant-activity-"));
const store = await import("../src/store.js");
const activity = await import("../src/activity.js");
const { parseFast } = await import("../src/fastpath.js");
const dev = await import("../src/dev.js");
const { clearDev, clearCommand, DEV_CLEAN } = await import("../src/clear.js");
const { withWords } = await import("../src/laptop-control.js");

const now = new Date(2026, 10, 12, 16, 20).getTime();
const at = (min) => store.formatLocal(new Date(now - min * 60_000));
const src = {
  now,
  running: [{ id: 11, task: "organise my downloads", state: "running", started: now - 5 * 60_000, progress: "moving files · 4 min" }],
  queued: [{ task: "make a quiz app" }],
  finished: [
    { id: 10, task: "Check where the project my personal stands", state: "done", at: at(1) },
    { id: 8, task: "rename the photos", state: "waiting for your answer", at: at(30) },
    { id: 3, task: "too old", state: "done", at: at(24 * 60) },
  ],
  dev: [
    { id: 2, request: "clean the chat on dev also", title: "Add a way to clean the chat", state: "live", updated: now - 4 * 60_000 },
    { id: 1, request: "old fix", state: "live", updated: now - 48 * 3_600_000 },
  ],
  watch: { every: 30, endsAt: now + 2 * 3_600_000 },
  daily: [{ at: "09:00", text: "check whatsapp" }],
  drafts: [{ id: 7, toName: "Sam", created: at(10) }],
  pending: { question: "Send draft #7 to Sam? (waiting for yes/no)" },
};

// 1. The rows: what needs you first, then what's working, then what ended lately; old things left out.
const rows = activity.activityRows(src);
assert.deepEqual(rows.map((r) => `${r.kind}${r.id}`), ["question", "draft7", "job8", "job11", "job", "watch", "job10", "self-fix2", "daily"]);
assert.ok(!rows.some((r) => r.id === 3 || r.id === 1), "older than 12 hours: left out");
assert.equal(rows.find((r) => r.id === 8).next, "#8 your answer · /stop 8");

// 2. The CSV file (data/activity.csv): quoted where needed, rewritten only when it changes.
const csv = activity.toCsv([{ when: now, kind: "job", id: 4, what: 'make "x", then y', state: "done", next: "" }]);
assert.equal(csv, `updated,kind,id,what,state,next\n${store.formatLocal(new Date(now))},job,4,"make ""x"", then y",done,\n`);
activity.writeActivity(rows);
assert.match(fs.readFileSync(activity.CSV_FILE, "utf8"), /^updated,kind,id,what,state,next\n.*question/s);

// 3. "update?" four minutes after self-fix #2 went live (the real miss): answered from it, by code.
for (const t of ["update?", "any updates", "what's happening", "whats going on", "where are we", "is the fix live?", "did it finish?", "Whats the status"]) assert.equal(parseFast(t)?.kind, "jobs", t);
for (const t of ["what's up", "status", "update my resume", "hey how are you"]) assert.notEqual(parseFast(t)?.kind, "jobs", t);
const reply = activity.activityReply(activity.activityRows({ ...src, running: [], queued: [], finished: [src.finished[0]], watch: null, daily: [], drafts: [], pending: null }), now);
assert.match(reply, /^📋 \*What's going on\* \(16:20\)\n\n\*Finished lately\*\n• 🛠️ Job #10 Check where the project my personal stands · \*done\* \(16:19\)\n• 🔧 Self-fix #2 Add a way to clean the chat · \*live\* \(16:16\)\n   \/dev for details$/);
assert.equal(activity.activityReply([], now), null, "nothing going on: Claude works out what was meant");
assert.equal(activity.activityReply(activity.activityRows({ ...src, running: [], queued: [], finished: [], dev: [], watch: null, drafts: [], pending: null }), now), null, "only /daily routines: not an update");

// 4. What Claude sees: titles only in their own lanes (CLAUDE.md 4b); kind, number, state and time elsewhere.
const forLaptop = activity.activityContext(rows, { lanes: ["laptop"] });
assert.match(forLaptop, /16:16 · self-fix #2 · Add a way to clean the chat · live · next: \/dev for details/);
assert.doesNotMatch(forLaptop, /question|Send draft #7/, "the waiting question has its own block");
const forMail = activity.activityContext(rows, { lanes: ["gmail"] });
assert.match(forMail, /16:16 · self-fix #2 · live/);
assert.doesNotMatch(forMail, /clean the chat|organise|downloads|Sam/, "no titles or names outside their lanes");
assert.match(activity.activityContext(rows, { lanes: ["whatsapp"] }), /draft #7 · draft to Sam · not sent/);

// 5. Cleaning the Dev tab (owner's request, 2026-11-12): finished fixes are hidden, not deleted; open ones stay.
for (const d of [
  { id: 1, request: "a", state: "live" },
  { id: 2, request: "b", state: "dropped" },
  { id: 3, request: "c", state: "ready to ship" },
  { id: 4, request: "d", state: "waiting for your answer" },
  { id: 5, request: "e", state: "tests failed" },
]) dev.saveDevItem(d);
for (const t of ["/clear dev", "/clean dev", "clean the dev tab", "clear dev tab", "tidy up the dev tab"]) assert.ok(DEV_CLEAN.test(t), t);
assert.ok(!DEV_CLEAN.test("/clean"), "plain /clean stays the chat (except on the Dev tab, src/tui.js)");
assert.match(clearCommand("clean the dev tab"), /^🧹 Dev tab cleaned: 2 finished self-fixes hidden \(#1, #2\)\. 3 still open stay\. \*\/dev all\* shows everything\.$/);
assert.equal(dev.loadDev().items.length, 5, "nothing deleted (mistakes still know which fixes made them fixed)");
assert.match(clearDev(), /already clean: nothing finished to hide \(3 still open\)/);
const shown = dev.describeDev();
assert.doesNotMatch(shown, /#1 |#2 /);
assert.match(shown, /2 finished ones hidden \(\*\/dev all\* shows them\)/);
assert.match(dev.describeDev(undefined, 30, { all: true }), /#1 live/);

// 6. A self-fix made from your plain words carries those words too (the summary had dropped "on dev").
assert.equal(withWords("Add /clear dev", "/dev add /clear dev"), "Add /clear dev", "already contains the summary: unchanged");
assert.match(withWords("Add a way to clean the chat", "hey i want to add a feature where i can clean the chat on dev also"), /^Add a way to clean the chat\n\nThe owner's exact words \(if the summary above differs from them, go by these\): "hey i want to add a feature where i can clean the chat on dev also"$/);
assert.equal(withWords("x", null), "x");

console.log("All activity tests passed.");
